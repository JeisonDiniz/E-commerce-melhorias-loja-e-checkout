"""
Prophet — análise macro de série temporal por categoria.

Objetivo (conforme o TCC): capturar sazonalidade semanal, mensal/anual e de
datas comerciais para indicar os melhores períodos de venda por categoria,
apoiando decisões de compra antecipada (ex: comprar casacos antes do inverno).

v2:
  - avaliação por validação cruzada de origem móvel
    (`prophet.diagnostics.cross_validation`) em vez de um holdout único;
  - pequeno grid de `changepoint_prior_scale` × `seasonality_prior_scale`
    escolhido pelo menor WAPE dentro da validação cruzada;
  - categorias de baixíssimo volume usam modo aditivo (limiar configurável);
  - dias com ruptura de estoque chegam com y = NaN (demanda censurada) — o
    Prophet ignora esses pontos no ajuste;
  - modelos salvos com `prophet.serialize.model_to_json`.
"""
import itertools
import logging
from pathlib import Path

import numpy as np
import pandas as pd
from prophet import Prophet
from prophet.diagnostics import cross_validation
from prophet.serialize import model_to_json

logging.getLogger("cmdstanpy").setLevel(logging.WARNING)
logging.getLogger("prophet").setLevel(logging.WARNING)

MODEL_VERSION = "prophet-v2"

PARAM_GRID = {
    "changepoint_prior_scale": [0.05, 0.5],
    "seasonality_prior_scale": [1.0, 10.0],
}
DEFAULT_PARAMS = {"changepoint_prior_scale": 0.05, "seasonality_prior_scale": 10.0}


def error_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict:
    """
    MAE, MAPE e WAPE. MAPE só considera pontos com venda > 0 (evita divisão
    por zero); WAPE = soma|erro| / soma(real) é a métrica padrão para
    demanda intermitente, pois pondera pelo volume.
    """
    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.asarray(y_pred, dtype=float)
    valid = ~np.isnan(y_true)
    y_true, y_pred = y_true[valid], y_pred[valid]
    if len(y_true) == 0:
        return {"mae": float("nan"), "mape": float("nan"), "wape": float("nan")}

    abs_err = np.abs(y_true - y_pred)
    mask = y_true > 0
    mape = float(np.mean(abs_err[mask] / y_true[mask]) * 100) if mask.any() else float("nan")
    total = y_true.sum()
    wape = float(abs_err.sum() / total * 100) if total > 0 else float("nan")
    return {"mae": float(abs_err.mean()), "mape": mape, "wape": wape}


def choose_seasonality_mode(daily_df: pd.DataFrame, low_volume_threshold: float) -> str:
    """Multiplicativo para séries com volume; aditivo para as de baixíssimo giro."""
    mean_volume = float(np.nanmean(daily_df["y"].to_numpy(dtype=float))) if len(daily_df) else 0.0
    return "additive" if mean_volume < low_volume_threshold else "multiplicative"


def _build_model(holidays_df: pd.DataFrame, seasonality_mode: str = "multiplicative", **params) -> Prophet:
    return Prophet(
        weekly_seasonality=True,
        yearly_seasonality=True,
        daily_seasonality=False,
        seasonality_mode=seasonality_mode,
        holidays=holidays_df,
        interval_width=0.8,
        **{**DEFAULT_PARAMS, **params},
    )


def tune_and_evaluate(
    daily_df: pd.DataFrame,
    holidays_df: pd.DataFrame,
    seasonality_mode: str,
    horizon_days: int = 30,
    initial_days: int = 365,
    period_days: int = 90,
) -> tuple[dict, dict] | None:
    """
    Validação cruzada de origem móvel: treina com `initial_days`, prevê os
    próximos `horizon_days`, avança `period_days` e repete. Para cada
    combinação do grid, calcula as métricas sobre todas as janelas e
    mantém a de menor WAPE. Retorna (melhores_parâmetros, métricas) ou None
    se o histórico for curto demais.
    """
    daily_df = daily_df.sort_values("ds").reset_index(drop=True)
    # O Prophet descarta dias com y nulo (ex.: censurados por ruptura), então o
    # span precisa ser medido só sobre os dias com valor observado.
    observed = daily_df.loc[daily_df["y"].notna(), "ds"]
    if observed.empty:
        return None
    span = (observed.max() - observed.min()).days
    if span < initial_days + horizon_days:
        return None

    best: tuple[dict, dict] | None = None
    keys = list(PARAM_GRID)
    for values in itertools.product(*PARAM_GRID.values()):
        params = dict(zip(keys, values))
        model = _build_model(holidays_df, seasonality_mode, **params)
        model.fit(daily_df[["ds", "y"]])
        try:
            cv = cross_validation(
                model,
                initial=f"{initial_days} days",
                period=f"{period_days} days",
                horizon=f"{horizon_days} days",
                disable_tqdm=True,
            )
        except ValueError:
            # Histórico insuficiente para gerar janelas de validação.
            return None
        metrics = error_metrics(cv["y"].to_numpy(), np.clip(cv["yhat"].to_numpy(), 0, None))
        metrics["n_test"] = int(cv["y"].notna().sum())
        score = metrics["wape"] if not np.isnan(metrics["wape"]) else metrics["mae"]
        if best is None or score < best[1]["_score"]:
            best = (params, {**metrics, "_score": score})

    params, metrics = best
    metrics.pop("_score")
    return params, metrics


def fit_full(
    daily_df: pd.DataFrame, holidays_df: pd.DataFrame, seasonality_mode: str = "multiplicative", params: dict | None = None
) -> Prophet:
    """Reajusta o modelo com TODO o histórico — versão usada para prever o futuro real."""
    model = _build_model(holidays_df, seasonality_mode, **(params or {}))
    model.fit(daily_df[["ds", "y"]])
    return model


def forecast_future(model: Prophet, last_history_date: pd.Timestamp, periods: int = 30) -> pd.DataFrame:
    """Retorna apenas as linhas de previsão POSTERIORES ao histórico conhecido."""
    future = model.make_future_dataframe(periods=periods)
    forecast = model.predict(future)
    forecast = forecast[forecast["ds"] > last_history_date].copy()
    for col in ("yhat", "yhat_lower", "yhat_upper"):
        forecast[col] = forecast[col].clip(lower=0)
    return forecast[["ds", "yhat", "yhat_lower", "yhat_upper"]].reset_index(drop=True)


def save_model(model: Prophet, path: Path) -> None:
    path.write_text(model_to_json(model), encoding="utf-8")
