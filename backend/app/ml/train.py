"""
Orquestra o treinamento dos dois modelos, avalia contra os critérios de
aceitação do TCC e (opcionalmente) grava previsões/métricas/sugestões no Postgres.

Uso (a partir de backend/, com o venv ativado):

    # Modo offline: só calcula métricas com o CSV da Etapa 6, não toca no banco.
    python -m app.ml.train --source csv

    # Modo produção: lê a view vw_daily_sales do Postgres e grava
    # ml_model_metrics + ml_predictions + restock_suggestions.
    python -m app.ml.train --source db

Critérios de aceitação (definidos no projeto de pesquisa do TCC):
    Prophet:       MAE < 5.0 unidades  | MAPE < 7.00%
    Random Forest: MAE < 3.0 unidades  | MAPE < 5.00%

Fluxo da reposição (ver restock_policy.py):
    Prophet (total da categoria no horizonte)
        └─ distribuído entre as variantes na proporção do Random Forest
              └─ ponto de pedido + estoque de segurança por variante
                    └─ restock_suggestions (sempre 'pendente' — o gestor decide)
"""
import argparse
import asyncio
import calendar
import math
import uuid
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sqlalchemy import insert, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal, engine
from app.ml import features, prophet_model, random_forest_model, restock_policy
from app.ml.holidays import build_brazilian_retail_holidays
from app.models.enums import ModelType, SuggestionStatus
from app.models.ml import MLModelMetric, MLPrediction, RestockSuggestion

ARTIFACTS_DIR = Path(__file__).resolve().parent / "artifacts"

ACCEPTANCE_THRESHOLDS = {
    ModelType.prophet: {"mae": 5.0, "mape": 7.0},
    ModelType.random_forest: {"mae": 3.0, "mape": 5.0},
}


def _print_metric_report(model_name: str, model_type: ModelType, metrics: dict) -> None:
    thresholds = ACCEPTANCE_THRESHOLDS[model_type]
    mae_ok = metrics["mae"] < thresholds["mae"]
    mape_ok = metrics["mape"] < thresholds["mape"]
    status = "OK" if (mae_ok and mape_ok) else "ABAIXO DO ESPERADO"
    print(
        f"[{model_name}] MAE={metrics['mae']:.3f} (limite {thresholds['mae']}) | "
        f"MAPE={metrics['mape']:.2f}% (limite {thresholds['mape']}%) | "
        f"WAPE={metrics.get('wape', float('nan')):.2f}% | "
        f"n_test={metrics['n_test']} -> {status}"
    )


def holiday_years(sale_dates: pd.Series, forecast_periods: int) -> range:
    """
    Anos para os quais o calendário de datas comerciais é gerado: do
    primeiro ano do histórico até o ano que contém o último dia previsto
    (último dia + forecast_periods) — e no mínimo ano_max + 2, para que
    previsões que entram no ano seguinte não percam Black Friday/Natal.
    """
    first_year = int(sale_dates.min().year)
    last_forecast_year = int((sale_dates.max() + pd.Timedelta(days=forecast_periods)).year)
    last_year = max(last_forecast_year, int(sale_dates.max().year) + 2)
    return range(first_year, last_year + 1)


def aggregate_category_metrics(per_category_metrics: list[dict]) -> dict:
    """
    Média ponderada (por n_test) das métricas por categoria. Categorias com
    métrica nan (ex.: nenhum dia com venda > 0 no teste) ficam fora daquela
    média, mas continuam contando nas demais.
    """
    if not per_category_metrics:
        raise ValueError(
            "Nenhuma categoria tem histórico suficiente para avaliar o Prophet "
            "(é preciso ao menos 1 ano + o horizonte de validação)."
        )

    def _weighted(key: str) -> float:
        pairs = [
            (m[key], m["n_test"])
            for m in per_category_metrics
            if m.get(key) is not None and not math.isnan(m[key]) and m["n_test"] > 0
        ]
        if not pairs:
            return float("nan")
        values, weights = zip(*pairs)
        return float(np.average(values, weights=weights))

    return {
        "mae": _weighted("mae"),
        "mape": _weighted("mape"),
        "wape": _weighted("wape"),
        "n_test": sum(m["n_test"] for m in per_category_metrics),
        "n_categories": len(per_category_metrics),
    }


# ---------------------------------------------------------------------------
# Prophet
# ---------------------------------------------------------------------------


def run_prophet(
    df: pd.DataFrame, forecast_periods: int, stockout_days: pd.DataFrame
) -> tuple[dict, dict[str, pd.DataFrame], dict[str, str]]:
    horizon = max(forecast_periods, settings.ML_RESTOCK_HORIZON_DAYS)
    holidays_df = build_brazilian_retail_holidays(holiday_years(df["sale_date"], horizon))
    category_series = features.build_category_series(df)
    category_series = features.censor_category_series(category_series, df, stockout_days)

    per_category_metrics = []
    forecasts: dict[str, pd.DataFrame] = {}
    modes: dict[str, str] = {}

    for category_id, series in category_series.items():
        mode = prophet_model.choose_seasonality_mode(series, settings.ML_PROPHET_LOW_VOLUME_THRESHOLD)
        modes[category_id] = mode
        tuned = prophet_model.tune_and_evaluate(series, holidays_df, mode, horizon_days=30)
        params = None
        if tuned is not None:
            params, eval_metrics = tuned
            per_category_metrics.append(eval_metrics)

        full_model = prophet_model.fit_full(series, holidays_df, mode, params)
        forecasts[category_id] = prophet_model.forecast_future(
            full_model, last_history_date=series["ds"].max(), periods=horizon
        )
        prophet_model.save_model(full_model, ARTIFACTS_DIR / f"prophet_{category_id}.json")

    return aggregate_category_metrics(per_category_metrics), forecasts, modes


# ---------------------------------------------------------------------------
# Random Forest
# ---------------------------------------------------------------------------


def run_random_forest(df: pd.DataFrame, stockout_days: pd.DataFrame) -> tuple[dict, dict, pd.DataFrame]:
    monthly_df = features.build_variant_month_table(df)
    monthly_df = features.flag_stockout_months(monthly_df, stockout_days, settings.ML_STOCKOUT_MIN_DAYS_PER_MONTH)
    with_lags = features.add_lag_features(monthly_df)

    # Meses com ruptura relevante não servem de alvo: a venda baixa foi
    # falta de estoque (demanda censurada). Eles continuam alimentando os
    # lags dos meses seguintes.
    usable = with_lags[~with_lags["stockout_month"]]
    train_df, test_df = features.split_train_test_by_month(usable, test_months=4)

    winner, eval_metrics, all_results = random_forest_model.train_and_select(train_df, test_df)
    eval_metrics = {**eval_metrics, "model_kind": winner}

    full_model = random_forest_model.fit(usable, winner)
    joblib.dump(full_model, ARTIFACTS_DIR / "random_forest.joblib")

    next_rows = features.build_next_month_rows(monthly_df)
    next_rows["predicted_quantity"] = full_model.predict(next_rows)
    lower, upper = full_model.predict_interval(next_rows)
    next_rows["confidence_lower"] = lower
    next_rows["confidence_upper"] = upper
    return eval_metrics, all_results, next_rows


# ---------------------------------------------------------------------------
# Reposição: Prophet → RF → política
# ---------------------------------------------------------------------------


def build_restock_forecast(rf_rows: pd.DataFrame, prophet_forecasts: dict[str, pd.DataFrame]) -> pd.DataFrame:
    """
    Demanda prevista por variante no horizonte de reposição (H dias):
      1. RF mensal convertido para H dias (proporcional aos dias do mês alvo);
      2. reconciliado top-down com o total do Prophet da categoria em H dias;
      3. sigma do período a partir do intervalo p10–p90 do RF, escalado pelo
         mesmo fator da reconciliação.
    """
    horizon = settings.ML_RESTOCK_HORIZON_DAYS
    rows = rf_rows.copy()
    days_in_month = rows["target_date"].apply(lambda d: calendar.monthrange(d.year, d.month)[1])
    to_horizon = horizon / days_in_month
    rows["predicted_quantity"] = rows["predicted_quantity"] * to_horizon
    rows["confidence_lower"] = rows["confidence_lower"] * to_horizon
    rows["confidence_upper"] = rows["confidence_upper"] * to_horizon

    category_totals = {
        category_id: float(fc.head(horizon)["yhat"].sum()) for category_id, fc in prophet_forecasts.items()
    }
    reconciled = restock_policy.reconcile_top_down(rows, category_totals)
    reconciled["sigma_period"] = [
        restock_policy.sigma_from_interval(lo * f, up * f, q)
        for lo, up, f, q in zip(
            reconciled["confidence_lower"],
            reconciled["confidence_upper"],
            reconciled["scale_factor"],
            reconciled["reconciled_quantity"],
        )
    ]
    return reconciled


_IN_TRANSIT_SQL = """
-- Heurística de "em trânsito": sugestões APROVADAS para as quais ainda não
-- houve nenhuma movimentação de ENTRADA da variante depois da aprovação.
-- Quando a mercadoria chega, o gestor lança a entrada (POST /inventory/movements)
-- e a sugestão deixa de contar como em trânsito.
SELECT s.variant_id::text AS variant_id, SUM(s.suggested_quantity) AS in_transit
FROM restock_suggestions s
WHERE s.status = 'aprovada'
  AND NOT EXISTS (
      SELECT 1 FROM inventory_movements m
      WHERE m.variant_id = s.variant_id
        AND m.movement_type = 'entrada'
        AND m.created_at > s.reviewed_at
  )
GROUP BY s.variant_id
"""

_VARIANTS_SQL = """
SELECT pv.id::text AS variant_id, p.category_id::text AS category_id, pv.size::text AS size,
       COALESCE(i.quantity, 0) AS quantity, COALESCE(i.min_quantity, 0) AS min_quantity,
       COALESCE(i.max_quantity, 100) AS max_quantity
FROM product_variants pv
JOIN products p ON p.id = pv.product_id
LEFT JOIN inventory i ON i.variant_id = pv.id
WHERE pv.active AND p.active
"""


async def persist_results(
    session: AsyncSession,
    prophet_metrics: dict,
    prophet_forecasts: dict[str, pd.DataFrame],
    prophet_modes: dict[str, str],
    rf_metrics: dict,
    rf_rows: pd.DataFrame,
) -> None:
    now = datetime.now(timezone.utc)
    n_additive = sum(1 for m in prophet_modes.values() if m == "additive")

    await session.execute(
        insert(MLModelMetric),
        [
            {
                "id": uuid.uuid4(),
                "model_type": ModelType.prophet,
                "model_version": prophet_model.MODEL_VERSION,
                "mae": prophet_metrics["mae"],
                "mape": prophet_metrics["mape"],
                "wape": prophet_metrics["wape"],
                "rmse": None,
                "training_samples": prophet_metrics["n_test"],
                "trained_at": now,
                "notes": (
                    f"Média ponderada entre {prophet_metrics['n_categories']} categorias "
                    f"(validação cruzada de origem móvel, horizonte 30 dias; {n_additive} em modo aditivo)."
                ),
            },
            {
                "id": uuid.uuid4(),
                "model_type": ModelType.random_forest,
                "model_version": random_forest_model.MODEL_VERSION,
                "mae": rf_metrics["mae"],
                "mape": rf_metrics["mape"],
                "wape": rf_metrics["wape"],
                "rmse": rf_metrics["rmse"],
                "training_samples": rf_metrics["n_test"],
                "trained_at": now,
                "notes": f"Holdout dos últimos 4 meses; modelo escolhido: {rf_metrics['model_kind']} (menor WAPE).",
            },
        ],
    )

    # --- Previsões Prophet (macro, por categoria, diária) ---
    prophet_rows = [
        {
            "id": uuid.uuid4(),
            "model_type": ModelType.prophet,
            "variant_id": None,
            "category_id": category_id,
            "prediction_date": r["ds"].date(),
            "predicted_quantity": round(float(r["yhat"]), 2),
            "confidence_lower": round(float(r["yhat_lower"]), 2),
            "confidence_upper": round(float(r["yhat_upper"]), 2),
            "model_version": prophet_model.MODEL_VERSION,
            "generated_at": now,
            "granularity": "daily",
        }
        for category_id, forecast_df in prophet_forecasts.items()
        for _, r in forecast_df.iterrows()
    ]
    if prophet_rows:
        await session.execute(insert(MLPrediction), prophet_rows)

    # --- Previsões Random Forest (por variante, mês alvo) ---
    prediction_id_by_variant: dict[str, uuid.UUID] = {}
    rf_prediction_rows = []
    for _, r in rf_rows.iterrows():
        prediction_id = uuid.uuid4()
        prediction_id_by_variant[str(r["variant_id"])] = prediction_id
        rf_prediction_rows.append(
            {
                "id": prediction_id,
                "model_type": ModelType.random_forest,
                "variant_id": r["variant_id"],
                "category_id": None,
                "prediction_date": r["target_date"].date(),
                "predicted_quantity": round(float(r["predicted_quantity"]), 2),
                "confidence_lower": round(float(r["confidence_lower"]), 2),
                "confidence_upper": round(float(r["confidence_upper"]), 2),
                "model_version": random_forest_model.MODEL_VERSION,
                "generated_at": now,
                "granularity": "monthly",
            }
        )
    if rf_prediction_rows:
        await session.execute(insert(MLPrediction), rf_prediction_rows)
    await session.flush()

    # --- Demanda no horizonte de reposição (Prophet → RF) + fallback ---
    restock_df = build_restock_forecast(rf_rows, prophet_forecasts)
    variants = pd.DataFrame([dict(r._mapping) for r in await session.execute(text(_VARIANTS_SQL))])
    in_transit = {r.variant_id: int(r.in_transit) for r in await session.execute(text(_IN_TRANSIT_SQL))}

    if not variants.empty:
        known = restock_df[["variant_id", "category_id", "size", "reconciled_quantity"]].rename(
            columns={"reconciled_quantity": "predicted_quantity"}
        )
        new_variants = variants[~variants["variant_id"].isin(set(restock_df["variant_id"].astype(str)))]
        if not new_variants.empty:
            fb = restock_policy.fallback_demand_for_new_variants(new_variants, known)
            fb = fb.rename(columns={"predicted_quantity": "reconciled_quantity"})
            fb["sigma_period"] = np.sqrt(fb["reconciled_quantity"].clip(lower=0))
            fb["scale_factor"] = 1.0
            restock_df = pd.concat([restock_df, fb[["variant_id", "category_id", "size", "reconciled_quantity",
                                                    "sigma_period", "scale_factor", "forecast_source"]]],
                                   ignore_index=True)
        stock = variants.set_index("variant_id")
    else:
        stock = pd.DataFrame(columns=["quantity", "min_quantity", "max_quantity"])

    # --- Sugestões (apenas sugestão — aprovação humana obrigatória) ---
    # Se a variante já tem uma sugestão PENDENTE (de um treino anterior que o
    # gestor ainda não revisou), ela é atualizada em vez de criar outra.
    pending_result = await session.execute(
        select(RestockSuggestion).where(RestockSuggestion.status == SuggestionStatus.pendente)
    )
    pending_by_variant = {str(s.variant_id): s for s in pending_result.scalars().all()}

    z = restock_policy.z_from_service_level(settings.ML_RESTOCK_SERVICE_LEVEL)
    lead_time = settings.ML_RESTOCK_LEAD_TIME_DAYS
    horizon = settings.ML_RESTOCK_HORIZON_DAYS

    suggestion_rows, updated = [], 0
    needed_variants: set[str] = set()
    for _, r in restock_df.iterrows():
        variant_id = str(r["variant_id"])
        if variant_id not in stock.index:
            continue  # variante inativa/removida
        inv = stock.loc[variant_id]
        decision = restock_policy.compute_restock(
            forecast_demand=float(r["reconciled_quantity"]),
            period_days=horizon,
            sigma_period=float(r["sigma_period"]),
            lead_time_days=lead_time,
            z=z,
            current_stock=int(inv["quantity"]),
            in_transit=in_transit.get(variant_id, 0),
            # Reservado = 0: o estoque já é baixado na criação do pedido
            # (order_service → apply_movement), então pedidos pendentes não
            # estão mais em `inventory.quantity`.
            reserved=0,
            max_quantity=int(inv["max_quantity"]),
            min_quantity=int(inv["min_quantity"]),
        )
        if not decision.should_restock:
            continue
        needed_variants.add(variant_id)

        source = r["forecast_source"]
        notes = (
            f"Previsão usada: {source}"
            + (f" (fator Prophet/RF {float(r['scale_factor']):.2f})" if source.startswith("prophet+rf") else "")
            + f"; horizonte {horizon}d, lead time {lead_time}d, nível de serviço {settings.ML_RESTOCK_SERVICE_LEVEL:.0%}."
        )
        values = {
            "suggested_quantity": decision.suggested_quantity,
            "based_on_prediction_id": prediction_id_by_variant.get(variant_id),
            "forecast_demand": decision.forecast_demand,
            "current_stock": decision.current_stock,
            "in_transit": decision.in_transit,
            "reserved": decision.reserved,
            "safety_stock": decision.safety_stock,
            "reorder_point": decision.reorder_point,
            "days_of_coverage": decision.days_of_coverage,
            "lead_time_days": lead_time,
            "notes": notes,
        }

        pending = pending_by_variant.get(variant_id)
        if pending is not None:
            for key, value in values.items():
                setattr(pending, key, value)
            pending.created_at = now
            updated += 1
            continue

        suggestion_rows.append(
            {"id": uuid.uuid4(), "variant_id": variant_id, "status": SuggestionStatus.pendente,
             "reviewed_by": None, "reviewed_at": None, "created_at": now, **values}
        )

    if suggestion_rows:
        await session.execute(insert(RestockSuggestion), suggestion_rows)

    # Pendentes de treinos anteriores que a previsão atual já não justifica
    # são removidas: ninguém as revisou ainda (nenhuma decisão humana se
    # perde) e, se ficassem, o gestor poderia aprovar uma compra obsoleta.
    # Aprovadas/rejeitadas nunca são tocadas.
    stale = [s for v, s in pending_by_variant.items() if v not in needed_variants]
    for suggestion in stale:
        await session.delete(suggestion)
    await session.commit()

    await invalidate_prediction_cache()

    print(f"\n{len(prophet_rows)} previsões Prophet + {len(rf_prediction_rows)} previsões Random Forest gravadas.")
    print(
        f"{len(suggestion_rows)} sugestões de reposição criadas, {updated} pendentes atualizadas e "
        f"{len(stale)} pendentes obsoletas removidas (status: pendente, aguardando aprovação humana)."
    )


async def invalidate_prediction_cache() -> None:
    """
    Apaga as chaves `prediction:*` do Redis ao fim de um treino gravado no
    banco, para a API não servir previsões do treino anterior até o TTL
    expirar. Falha de Redis não derruba o treino (o cache é só otimização).
    """
    from app.core.redis_client import redis_client

    try:
        keys = [key async for key in redis_client.scan_iter(match="prediction:*")]
        if keys:
            await redis_client.delete(*keys)
        print(f"Cache Redis invalidado ({len(keys)} chaves prediction:*).")
    except Exception as exc:  # noqa: BLE001
        print(f"Aviso: não foi possível invalidar o cache Redis ({exc}).")


async def main(source: str, forecast_periods: int) -> None:
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

    session: AsyncSession | None = None
    stockout_days = pd.DataFrame(columns=["variant_id", "date"])
    if source == "csv":
        print("Carregando histórico de vendas do CSV sintético (modo offline, sem gravação no banco)...")
        df = features.load_daily_sales_from_csv()
        print("(modo csv: sem inventory_movements — tratamento de ruptura de estoque desativado)")
    else:
        print("Carregando histórico de vendas de vw_daily_sales (Postgres)...")
        session = AsyncSessionLocal()
        df = await features.load_daily_sales_from_db(session)
        movements = await features.load_stock_movements_from_db(session)
        stockout_days = features.build_stockout_days(movements, df["sale_date"].max())
        print(f"{len(stockout_days):,} dias variante×data com ruptura de estoque identificados.")
        inconsistent = stockout_days.attrs.get("inconsistent_variants", 0)
        if inconsistent:
            print(
                f"Aviso: {inconsistent} variantes com livro-razão de estoque inconsistente (saldo reconstruído "
                "negativo) ficaram sem tratamento de ruptura."
            )

    print(f"{len(df):,} registros de venda carregados ({df['sale_date'].min().date()} a {df['sale_date'].max().date()})\n")

    print("Treinando Prophet (uma série por categoria, validação cruzada + grid)...")
    prophet_metrics, prophet_forecasts, prophet_modes = run_prophet(df, forecast_periods, stockout_days)
    _print_metric_report("Prophet", ModelType.prophet, prophet_metrics)

    print("\nTreinando Random Forest x HistGradientBoosting (demanda por variante/mês)...")
    rf_metrics, rf_all, rf_rows = run_random_forest(df, stockout_days)
    for kind, m in rf_all.items():
        print(f"  candidato {kind}: MAE={m['mae']:.3f} | MAPE={m['mape']:.2f}% | WAPE={m['wape']:.2f}%")
    print(f"  -> escolhido: {rf_metrics['model_kind']}")
    _print_metric_report("Random Forest", ModelType.random_forest, rf_metrics)

    if session is not None:
        print("\nGravando métricas, previsões e sugestões de reposição no Postgres...")
        await persist_results(session, prophet_metrics, prophet_forecasts, prophet_modes, rf_metrics, rf_rows)
        await session.close()
        await engine.dispose()
    else:
        print("\nModo offline (--source csv): nada foi gravado no banco. Rode com --source db para persistir.")


def cli() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=["csv", "db"], default="csv")
    parser.add_argument("--forecast-periods", type=int, default=30, help="Dias de previsão futura do Prophet")
    args = parser.parse_args()
    asyncio.run(main(args.source, args.forecast_periods))


if __name__ == "__main__":
    cli()
