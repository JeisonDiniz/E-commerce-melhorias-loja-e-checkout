"""
Política de reposição: ponto de pedido + estoque de segurança.

Substitui a regra antiga `necessário = previsto * 1.3`. Todas as funções aqui
são PURAS (sem banco, sem I/O) para serem testáveis isoladamente — o
`train.py` só monta as entradas e grava o resultado.

    demanda_diaria     = previsão do período / dias do período
    estoque_seguranca  = z * sigma_demanda_diaria * sqrt(lead_time_dias)
    ponto_pedido       = max(demanda_diaria * lead_time_dias + estoque_seguranca, min_quantity)
    nivel_alvo         = max(demanda_diaria * (lead_time_dias + dias_periodo) + estoque_seguranca, min_quantity),
                         limitado a max_quantity
    posicao_estoque    = estoque_atual + em_transito - reservado
    se posicao_estoque <= ponto_pedido: sugerir (nivel_alvo - posicao_estoque), mínimo 1

O nível-alvo cobre o prazo do fornecedor + o período de revisão: compra o
que a previsão diz que vai vender até a próxima revisão. A versão anterior
completava SEMPRE até `max_quantity`, o que sugeria ~200 unidades mesmo com
demanda prevista zero (estoque parado). Com demanda zero, o alvo cai para o
`min_quantity` cadastrado pelo gestor.

Lembrete da regra de negócio: o resultado é apenas uma SUGESTÃO (nasce
`pendente`); a decisão de compra é sempre do gestor humano.
"""
import math
from dataclasses import asdict, dataclass
from statistics import NormalDist

import numpy as np
import pandas as pd

# Conversão de intervalo de confiança simétrico em desvio-padrão: o
# intervalo p10–p90 de uma normal tem largura de 2 * 1.2816 sigmas.
_P10_P90_WIDTH_IN_SIGMAS = 2 * NormalDist().inv_cdf(0.9)


def z_from_service_level(service_level: float) -> float:
    """Nível de serviço (probabilidade de NÃO romper no lead time) → fator z. Ex.: 0.95 → 1.645."""
    if not 0 < service_level < 1:
        raise ValueError("Nível de serviço deve estar entre 0 e 1 (exclusivo)")
    return NormalDist().inv_cdf(service_level)


def sigma_from_interval(lower: float | None, upper: float | None, fallback_mean: float) -> float:
    """
    Desvio-padrão da demanda do PERÍODO a partir do intervalo p10–p90 do
    modelo. Sem intervalo, assume ruído Poisson (sigma = sqrt(média)).
    """
    if lower is None or upper is None or any(map(_is_nan, (lower, upper))) or upper <= lower:
        return math.sqrt(max(fallback_mean, 0.0))
    return (upper - lower) / _P10_P90_WIDTH_IN_SIGMAS


def _is_nan(value) -> bool:
    return isinstance(value, float) and math.isnan(value)


@dataclass
class RestockDecision:
    forecast_demand: float  # demanda prevista no período (unidades)
    daily_demand: float
    safety_stock: float
    reorder_point: float
    stock_position: float  # estoque + em trânsito - reservado
    current_stock: int
    in_transit: int
    reserved: int
    days_of_coverage: float | None  # posição de estoque / demanda diária
    suggested_quantity: int  # 0 = não precisa repor

    @property
    def should_restock(self) -> bool:
        return self.suggested_quantity > 0

    def as_dict(self) -> dict:
        return asdict(self)


def compute_restock(
    *,
    forecast_demand: float,
    period_days: int,
    sigma_period: float,
    lead_time_days: int,
    z: float,
    current_stock: int,
    in_transit: int = 0,
    reserved: int = 0,
    max_quantity: int = 100,
    min_quantity: int = 0,
) -> RestockDecision:
    """
    Aplica a política de ponto de pedido. `sigma_period` é o desvio-padrão
    da demanda do período inteiro; convertido para diário assumindo dias
    independentes (sigma_diario = sigma_periodo / sqrt(dias)).

    O ponto de pedido nunca fica abaixo de `min_quantity` (o mínimo que o
    gestor já cadastrou em `inventory`).
    """
    if period_days <= 0:
        raise ValueError("period_days deve ser positivo")

    forecast_demand = max(float(forecast_demand), 0.0)
    daily_demand = forecast_demand / period_days
    sigma_daily = max(float(sigma_period), 0.0) / math.sqrt(period_days)

    safety_stock = z * sigma_daily * math.sqrt(lead_time_days)
    reorder_point = max(daily_demand * lead_time_days + safety_stock, float(min_quantity))
    stock_position = current_stock + in_transit - reserved
    days_of_coverage = stock_position / daily_demand if daily_demand > 0 else None

    suggested = 0
    if stock_position <= reorder_point:
        # Repõe até cobrir lead time + período de revisão (nunca abaixo do
        # mínimo cadastrado). O máximo cadastrado limita o alvo; se ele já
        # está abaixo do ponto de pedido (cadastro desatualizado), o limite
        # sobe até cobrir o ponto de pedido.
        order_up_to = max(daily_demand * (lead_time_days + period_days) + safety_stock, float(min_quantity))
        cap = max(float(max_quantity), reorder_point)
        target = min(order_up_to, cap)
        suggested = max(1, math.ceil(target - stock_position))

    return RestockDecision(
        forecast_demand=round(forecast_demand, 2),
        daily_demand=round(daily_demand, 4),
        safety_stock=round(safety_stock, 2),
        reorder_point=round(reorder_point, 2),
        stock_position=float(stock_position),
        current_stock=int(current_stock),
        in_transit=int(in_transit),
        reserved=int(reserved),
        days_of_coverage=round(days_of_coverage, 1) if days_of_coverage is not None else None,
        suggested_quantity=int(suggested),
    )


def reconcile_top_down(
    variant_df: pd.DataFrame,
    category_totals: dict[str, float],
    min_factor: float = 0.5,
    max_factor: float = 2.0,
) -> pd.DataFrame:
    """
    Reconciliação top-down Prophet → Random Forest.

    `variant_df` precisa das colunas `variant_id`, `category_id` e
    `predicted_quantity` (previsão do RF por variante). Para cada categoria
    com total previsto pelo Prophet no horizonte, distribui esse total entre
    as variantes na PROPORÇÃO prevista pelo RF — assim a sazonalidade do
    Prophet (inverno, Black Friday, Natal) chega à sugestão por SKU, e o RF
    continua decidindo QUAIS variantes vendem mais.

    O fator Prophet/RF é limitado a [`min_factor`, `max_factor`]: se os dois
    modelos discordam mais que isso, um deles está errado (ex.: Prophet
    extrapolando uma tendência) e a reconciliação não pode zerar ou
    multiplicar por dezenas a demanda de uma categoria inteira.

    Retorna uma cópia com `reconciled_quantity`, `scale_factor` e
    `forecast_source` ("prophet+rf", "prophet+rf:limitado" quando o fator
    bateu no limite, ou "rf" quando não há total do Prophet ou a soma do RF
    na categoria é zero — nesse caso mantém o RF).
    """
    out = variant_df.copy()
    out["reconciled_quantity"] = out["predicted_quantity"].astype(float)
    out["scale_factor"] = 1.0
    out["forecast_source"] = "rf"

    rf_sum = out.groupby("category_id")["predicted_quantity"].sum()
    for category_id, total in category_totals.items():
        if total is None or _is_nan(total) or category_id not in rf_sum.index:
            continue
        rf_total = float(rf_sum[category_id])
        mask = out["category_id"] == category_id
        if rf_total <= 0:
            continue
        raw_factor = float(total) / rf_total
        factor = min(max(raw_factor, min_factor), max_factor)
        out.loc[mask, "reconciled_quantity"] = out.loc[mask, "predicted_quantity"].astype(float) * factor
        out.loc[mask, "scale_factor"] = factor
        out.loc[mask, "forecast_source"] = "prophet+rf" if factor == raw_factor else "prophet+rf:limitado"
    return out


def fallback_demand_for_new_variants(
    new_variants: pd.DataFrame, known_predictions: pd.DataFrame
) -> pd.DataFrame:
    """
    Variantes ativas SEM histórico de venda não entram nos modelos. Para que
    também possam receber sugestão, usa:
      1. mediana da previsão das variantes da mesma categoria + tamanho;
      2. senão, mediana da categoria;
      3. senão, `min_quantity` da variante (o que o gestor cadastrou).

    `new_variants`: variant_id, category_id, size, min_quantity.
    `known_predictions`: variant_id, category_id, size, predicted_quantity.
    """
    by_cat_size = known_predictions.groupby(["category_id", "size"])["predicted_quantity"].median()
    by_cat = known_predictions.groupby("category_id")["predicted_quantity"].median()

    quantities, sources = [], []
    for _, r in new_variants.iterrows():
        key = (r["category_id"], r["size"])
        if key in by_cat_size.index and not np.isnan(by_cat_size[key]):
            quantities.append(float(by_cat_size[key]))
            sources.append("fallback:categoria+tamanho")
        elif r["category_id"] in by_cat.index:
            quantities.append(float(by_cat[r["category_id"]]))
            sources.append("fallback:categoria")
        else:
            quantities.append(float(r.get("min_quantity", 0) or 0))
            sources.append("fallback:min_quantity")

    out = new_variants.copy()
    out["predicted_quantity"] = quantities
    out["forecast_source"] = sources
    return out
