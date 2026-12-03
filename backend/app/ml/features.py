"""
Carregamento e engenharia de features a partir do histórico de vendas.

Duas fontes de dados são suportadas, produzindo o MESMO formato de saída
(colunas normalizadas), para que o restante do pipeline seja agnóstico à
origem dos dados:

  - `load_daily_sales_from_csv`: lê `database/seed/output/sales_history.csv`
    (gerado na Etapa 6) — usado para desenvolvimento/teste dos modelos sem
    precisar do Postgres no ar.
  - `load_daily_sales_from_db`: consulta a view `vw_daily_sales` (Postgres)
    — usado em produção, já traz `variant_id`/`category_id` reais (UUID),
    necessários para gravar as previsões com as FKs corretas.

Depois de carregado, dois agregados são construídos:
  - `build_category_series`: série diária por categoria (entrada do Prophet).
  - `build_variant_month_table` + `add_lag_features`: tabela variante×mês
    com features defasadas (entrada do Random Forest).

No modo db, `build_stockout_days` reconstrói os dias de ruptura a partir de
`inventory_movements` para tratar a demanda censurada nos dois modelos.
"""
from pathlib import Path

import numpy as np
import pandas as pd
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

CSV_DEFAULT_PATH = Path(__file__).resolve().parents[3] / "database" / "seed" / "output" / "sales_history.csv"

STATIC_COLS = ["category_id", "gender", "season", "size", "color", "price"]
LAG_COLS = ["lag_1", "lag_2", "lag_3", "roll_3", "roll_6", "same_month_last_year", "past_mean"]


def load_daily_sales_from_csv(path: Path | str = CSV_DEFAULT_PATH) -> pd.DataFrame:
    df = pd.read_csv(path, parse_dates=["sale_date"])
    return df.rename(columns={"sku": "variant_id", "category_slug": "category_id"})[
        ["variant_id", "category_id", "gender", "season", "size", "color", "price", "sale_date", "units_sold", "revenue"]
    ]


async def load_daily_sales_from_db(session: AsyncSession) -> pd.DataFrame:
    result = await session.execute(text("SELECT * FROM vw_daily_sales"))
    rows = [dict(r._mapping) for r in result]
    df = pd.DataFrame(rows)
    df["sale_date"] = pd.to_datetime(df["sale_date"])
    df["variant_id"] = df["variant_id"].astype(str)
    df["category_id"] = df["category_id"].astype(str)
    df["price"] = df["price"].astype(float)
    return df[["variant_id", "category_id", "gender", "season", "size", "color", "price", "sale_date", "units_sold", "revenue"]]


def build_category_series(df: pd.DataFrame) -> dict[str, pd.DataFrame]:
    """
    Uma série diária (ds, y) por categoria, com datas faltantes preenchidas
    com 0 vendas. Cada série começa na PRIMEIRA venda da própria categoria
    (não na primeira venda global): antes disso a categoria não existia, e
    zeros artificiais nesse trecho distorceriam tendência e sazonalidade.
    """
    series: dict[str, pd.DataFrame] = {}
    global_end = df["sale_date"].max()

    for category_id, group in df.groupby("category_id"):
        full_range = pd.date_range(group["sale_date"].min(), global_end, freq="D")
        daily = group.groupby("sale_date")["units_sold"].sum().reindex(full_range, fill_value=0)
        series[category_id] = pd.DataFrame({"ds": full_range, "y": daily.values.astype(float)})

    return series


def last_complete_period(df: pd.DataFrame) -> pd.Period:
    """
    Último mês-calendário COMPLETO do histórico. Se o histórico termina no
    meio do mês (ex.: dia 14), esse mês ainda está em andamento e não pode
    virar alvo de treino — teria "poucas vendas" só por estar incompleto.
    """
    last_day = df["sale_date"].max()
    last_period = last_day.to_period("M")
    if last_day.normalize() < last_period.to_timestamp(how="end").normalize():
        return last_period - 1
    return last_period


def build_variant_month_table(df: pd.DataFrame) -> pd.DataFrame:
    """
    Agrega vendas por (variante, mês-calendário), com duas garantias:

      - Grade completa: cada variante tem uma linha para TODO mês desde a
        sua primeira venda até o último mês completo, com units_sold = 0
        nos meses sem venda. Sem isso, os meses zerados simplesmente não
        existiam e o modelo superestimava itens de baixo giro.
      - Só meses completos: o mês corrente (incompleto) é descartado — ver
        `last_complete_period`.

    Atributos estáticos (categoria/gênero/estação/tamanho/cor) vêm da venda
    mais recente; o preço é a média dos preços praticados pela variante.
    """
    df = df.copy()
    df["month_period"] = df["sale_date"].dt.to_period("M")
    last_period = last_complete_period(df)
    df = df[df["month_period"] <= last_period]
    if df.empty:
        raise ValueError("Nenhum mês completo no histórico de vendas")

    units = df.groupby(["variant_id", "month_period"])["units_sold"].sum()

    static = df.sort_values("sale_date").groupby("variant_id")[STATIC_COLS[:-1]].last()
    static["price"] = df.groupby("variant_id")["price"].mean()
    first_period = df.groupby("variant_id")["month_period"].min()

    grid = [
        (variant_id, period)
        for variant_id, start in first_period.items()
        for period in pd.period_range(start, last_period, freq="M")
    ]
    agg = pd.DataFrame(grid, columns=["variant_id", "month_period"])
    agg["units_sold"] = (
        units.reindex(pd.MultiIndex.from_frame(agg[["variant_id", "month_period"]]), fill_value=0).to_numpy()
    )
    agg = agg.merge(static.reset_index(), on="variant_id", how="left")
    return _add_month_features(agg)


def _add_month_features(df: pd.DataFrame) -> pd.DataFrame:
    df["month_num"] = df["month_period"].dt.month
    df["month_sin"] = np.sin(2 * np.pi * df["month_num"] / 12)
    df["month_cos"] = np.cos(2 * np.pi * df["month_num"] / 12)
    return df


def split_train_test_by_month(monthly_df: pd.DataFrame, test_months: int = 4) -> tuple[pd.DataFrame, pd.DataFrame]:
    """
    Split TEMPORAL (não aleatório): os últimos `test_months` meses do
    histórico viram o conjunto de teste, simulando a situação real de
    "prever demanda dos próximos meses com base nos meses anteriores" —
    evita vazamento de informação do futuro para o passado.
    """
    periods = sorted(monthly_df["month_period"].unique())
    if len(periods) <= test_months:
        raise ValueError("Histórico curto demais para separar meses de teste")

    train_periods = set(periods[:-test_months])
    train_df = monthly_df[monthly_df["month_period"].isin(train_periods)].copy()
    test_df = monthly_df[~monthly_df["month_period"].isin(train_periods)].copy()
    return train_df, test_df


def add_lag_features(monthly_df: pd.DataFrame) -> pd.DataFrame:
    """
    Features de "popularidade" calculadas SÓ com o passado de cada variante
    (substituem `historical_avg_monthly_units`, que incluía o próprio mês
    alvo no treino — vazamento):

      lag_1, lag_2, lag_3      vendas de 1, 2 e 3 meses atrás
      roll_3, roll_6           média dos últimos 3/6 meses até t-1
      same_month_last_year     vendas do mesmo mês do ano anterior (t-12)
      past_mean                média de todos os meses anteriores
      months_active            meses desde a primeira venda da variante

    Pressupõe a grade completa variante×mês (meses sem venda = 0). Valores
    inexistentes (início do histórico) viram 0.
    """
    df = monthly_df.sort_values(["variant_id", "month_period"]).reset_index(drop=True)
    g = df.groupby("variant_id")["units_sold"]
    shifted = g.shift(1)
    by_variant = shifted.groupby(df["variant_id"])

    df["lag_1"] = shifted
    df["lag_2"] = g.shift(2)
    df["lag_3"] = g.shift(3)
    df["roll_3"] = by_variant.transform(lambda s: s.rolling(3, min_periods=1).mean())
    df["roll_6"] = by_variant.transform(lambda s: s.rolling(6, min_periods=1).mean())
    df["past_mean"] = by_variant.transform(lambda s: s.expanding().mean())
    df["same_month_last_year"] = g.shift(12)
    df["months_active"] = df.groupby("variant_id").cumcount()
    df[LAG_COLS] = df[LAG_COLS].fillna(0)
    return df


def build_next_month_rows(monthly_df: pd.DataFrame) -> pd.DataFrame:
    """
    Uma linha por variante para o mês seguinte ao último mês COMPLETO do
    histórico — é o que o modelo treinado em produção usa para prever a
    demanda do próximo período. Se o histórico termina no meio de um mês, o
    alvo é esse mesmo mês (cheio), coerente com o descarte dele no treino.
    As features defasadas saem do mesmo `add_lag_features` do treino: a
    linha futura entra com units_sold = NaN e só herda o passado.
    """
    base = monthly_df[["variant_id", "month_period", "units_sold", *STATIC_COLS]]
    next_period = monthly_df["month_period"].max() + 1

    latest = monthly_df.sort_values("month_period").groupby("variant_id").last().reset_index()
    future = latest[["variant_id", *STATIC_COLS]].copy()
    future["month_period"] = next_period
    future["units_sold"] = np.nan

    extended = add_lag_features(pd.concat([base, future], ignore_index=True))
    rows = _add_month_features(extended[extended["month_period"] == next_period].copy())
    rows["target_period"] = str(next_period)
    rows["target_date"] = next_period.to_timestamp()
    return rows.drop(columns=["units_sold"]).reset_index(drop=True)


# ---------------------------------------------------------------------------
# Ruptura de estoque (demanda censurada) — só no modo --source db
# ---------------------------------------------------------------------------

_MOVEMENTS_SQL = """
SELECT m.variant_id::text AS variant_id, m.movement_type::text AS movement_type, m.quantity,
       (m.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS movement_date,
       i.quantity AS current_quantity
FROM inventory_movements m
LEFT JOIN inventory i ON i.variant_id = m.variant_id
"""


async def load_stock_movements_from_db(session: AsyncSession) -> pd.DataFrame:
    """Movimentações de estoque + saldo atual da variante, para reconstruir o saldo diário."""
    result = await session.execute(text(_MOVEMENTS_SQL))
    df = pd.DataFrame([dict(r._mapping) for r in result])
    if df.empty:
        return pd.DataFrame(columns=["variant_id", "movement_type", "quantity", "movement_date", "current_quantity"])
    df["movement_date"] = pd.to_datetime(df["movement_date"])
    return df


def build_stockout_days(movements: pd.DataFrame, end_date: pd.Timestamp) -> pd.DataFrame:
    """
    Reconstrói o saldo de fim de dia por variante andando PARA TRÁS a partir
    do saldo atual (`inventory.quantity`): saldo(d) = atual - efeitos
    posteriores a d. Assim não depende do estoque inicial ter sido lançado
    como movimento.

    Efeito de cada movimento: entrada/devolução somam, saída subtrai. O
    `ajuste` grava o saldo absoluto (ver inventory_service) e o valor
    anterior não fica registrado, então ajustes entram com efeito 0 — uma
    aproximação documentada.

    Saldo NEGATIVO é fisicamente impossível: significa que o livro-razão
    está incompleto (estoque inicial não lançado, ajustes sem valor
    anterior...) e o saldo reconstruído fica deslocado por um valor
    desconhecido. Nesses casos não dá para saber quando a variante de fato
    zerou, então ela é ignorada (nenhum dia censurado) em vez de ter quase
    todo o histórico marcado como ruptura — o que apagava a maior parte da
    série do Prophet e distorcia a previsão. A quantidade de variantes
    ignoradas fica em `attrs["inconsistent_variants"]` do resultado.

    Retorna (variant_id, date) dos dias com saldo == 0.
    """
    if movements.empty:
        result = pd.DataFrame(columns=["variant_id", "date"])
        result.attrs["inconsistent_variants"] = 0
        return result

    sign = movements["movement_type"].map({"entrada": 1, "devolucao": 1, "saida": -1}).fillna(0)
    movements = movements.assign(effect=sign * movements["quantity"])

    out = []
    inconsistent = 0
    for variant_id, group in movements.groupby("variant_id"):
        days = pd.date_range(group["movement_date"].min(), end_date, freq="D")
        daily_effect = group.groupby("movement_date")["effect"].sum().reindex(days, fill_value=0)
        current = float(group["current_quantity"].fillna(0).iloc[0])
        after = daily_effect[::-1].cumsum()[::-1].shift(-1, fill_value=0)
        balance = current - after
        if (balance < 0).any():
            inconsistent += 1
            continue
        out.extend((variant_id, d) for d in balance[balance <= 0].index)
    result = pd.DataFrame(out, columns=["variant_id", "date"])
    result.attrs["inconsistent_variants"] = inconsistent
    return result


def censor_category_series(
    series: dict[str, pd.DataFrame],
    sales_df: pd.DataFrame,
    stockout_days: pd.DataFrame,
    share_threshold: float = 0.3,
) -> dict[str, pd.DataFrame]:
    """
    Marca y = NaN (o Prophet ignora) nos dias em que as variantes em ruptura
    respondem por >= `share_threshold` da demanda histórica da categoria —
    nesses dias a venda baixa foi falta de estoque, não falta de demanda.
    """
    if stockout_days.empty:
        return series

    share = sales_df.groupby(["category_id", "variant_id"])["units_sold"].sum()
    share = (share / share.groupby(level=0).transform("sum")).rename("share").reset_index()

    so = stockout_days.merge(share, on="variant_id", how="inner")
    censored = so.groupby(["category_id", "date"])["share"].sum()
    censored = censored[censored >= share_threshold].reset_index()

    out = {}
    for category_id, df in series.items():
        df = df.copy()
        days = censored.loc[censored["category_id"] == category_id, "date"]
        df.loc[df["ds"].isin(days), "y"] = np.nan
        out[category_id] = df
    return out


def flag_stockout_months(monthly_df: pd.DataFrame, stockout_days: pd.DataFrame, min_days: int) -> pd.DataFrame:
    """Adiciona `stockout_month` = True quando a variante ficou >= `min_days` dias zerada no mês."""
    monthly_df = monthly_df.copy()
    if stockout_days.empty:
        monthly_df["stockout_month"] = False
        return monthly_df

    counts = (
        stockout_days.assign(month_period=stockout_days["date"].dt.to_period("M"))
        .groupby(["variant_id", "month_period"])
        .size()
        .rename("stockout_days")
        .reset_index()
    )
    monthly_df = monthly_df.merge(counts, on=["variant_id", "month_period"], how="left")
    monthly_df["stockout_month"] = monthly_df["stockout_days"].fillna(0) >= min_days
    return monthly_df.drop(columns=["stockout_days"])
