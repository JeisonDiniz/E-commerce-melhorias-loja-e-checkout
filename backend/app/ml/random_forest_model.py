"""
Random Forest — predição de demanda por variante (categoria, tamanho, cor e
preço como features), conforme especificado no TCC. Usa Pipeline do
scikit-learn para que o mesmo objeto encapsule pré-processamento (one-hot
das categóricas) e o modelo — evitando "treinar de um jeito, servir de outro".

v2:
  - sem vazamento: as features de "popularidade" são defasadas (lag_1..3,
    médias móveis de 3/6 meses e mesmo mês do ano anterior), calculadas só
    com meses ANTERIORES ao alvo (ver features.add_lag_features);
  - intervalo de confiança p10–p90: percentis das previsões das árvores
    individuais (`estimators_`) no Random Forest, ou modelos quantílicos no
    HistGradientBoosting;
  - dois candidatos (Random Forest e HistGradientBoosting com perda
    Poisson) são comparados no mesmo holdout temporal e o de menor WAPE é
    mantido — o nome do vencedor vai para `notes` da métrica.
"""
from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from app.ml.prophet_model import error_metrics

MODEL_VERSION = "random-forest-v2"

CATEGORICAL_FEATURES = ["category_id", "gender", "season", "size", "color"]
LAG_FEATURES = ["lag_1", "lag_2", "lag_3", "roll_3", "roll_6", "same_month_last_year", "past_mean"]
NUMERIC_FEATURES = ["price", "month_sin", "month_cos", "months_active", *LAG_FEATURES]
FEATURE_COLUMNS = CATEGORICAL_FEATURES + NUMERIC_FEATURES
TARGET_COLUMN = "units_sold"

CANDIDATES = ("random_forest", "hist_gb_poisson")


def _preprocessor(dense: bool = False) -> ColumnTransformer:
    return ColumnTransformer(
        transformers=[
            (
                "categorical",
                OneHotEncoder(handle_unknown="ignore", sparse_output=not dense),
                CATEGORICAL_FEATURES,
            ),
            ("numeric", "passthrough", NUMERIC_FEATURES),
        ]
    )


def build_pipeline(kind: str = "random_forest", random_state: int = 42, **kwargs) -> Pipeline:
    if kind == "random_forest":
        regressor = RandomForestRegressor(
            n_estimators=300, max_depth=12, min_samples_leaf=2, random_state=random_state, n_jobs=-1
        )
        return Pipeline(steps=[("preprocess", _preprocessor()), ("model", regressor)])
    regressor = HistGradientBoostingRegressor(random_state=random_state, max_iter=300, learning_rate=0.05, **kwargs)
    return Pipeline(steps=[("preprocess", _preprocessor(dense=True)), ("model", regressor)])


@dataclass
class DemandModel:
    """Modelo pontual + forma de obter o intervalo p10–p90."""

    kind: str
    pipeline: Pipeline
    quantile_pipelines: dict[str, Pipeline] = field(default_factory=dict)

    def predict(self, rows_df: pd.DataFrame) -> np.ndarray:
        return np.clip(self.pipeline.predict(rows_df[FEATURE_COLUMNS]), 0, None)

    def predict_interval(self, rows_df: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
        X = rows_df[FEATURE_COLUMNS]
        if self.kind == "random_forest":
            Xt = self.pipeline.named_steps["preprocess"].transform(X)
            per_tree = np.stack([tree.predict(Xt) for tree in self.pipeline.named_steps["model"].estimators_])
            lower, upper = np.percentile(per_tree, [10, 90], axis=0)
        else:
            lower = self.quantile_pipelines["p10"].predict(X)
            upper = self.quantile_pipelines["p90"].predict(X)
        lower, upper = np.clip(lower, 0, None), np.clip(upper, 0, None)
        return np.minimum(lower, upper), np.maximum(lower, upper)


def fit(train_df: pd.DataFrame, kind: str = "random_forest") -> DemandModel:
    X, y = train_df[FEATURE_COLUMNS], train_df[TARGET_COLUMN]
    if kind == "random_forest":
        pipeline = build_pipeline("random_forest")
        pipeline.fit(X, y)
        return DemandModel(kind, pipeline)

    pipeline = build_pipeline("hist_gb_poisson", loss="poisson")
    pipeline.fit(X, y)
    quantiles = {}
    for name, q in (("p10", 0.1), ("p90", 0.9)):
        qp = build_pipeline("hist_gb_quantile", loss="quantile", quantile=q)
        qp.fit(X, y)
        quantiles[name] = qp
    return DemandModel(kind, pipeline, quantiles)


def evaluate(model: DemandModel, test_df: pd.DataFrame) -> dict:
    predictions = model.predict(test_df)
    y_true = test_df[TARGET_COLUMN].to_numpy(dtype=float)
    metrics = error_metrics(y_true, predictions)
    metrics["rmse"] = float(np.sqrt(np.mean((y_true - predictions) ** 2)))
    metrics["n_test"] = len(test_df)
    return metrics


def train_and_select(train_df: pd.DataFrame, test_df: pd.DataFrame) -> tuple[str, dict, dict[str, dict]]:
    """
    Treina cada candidato no mesmo split temporal e escolhe o de menor
    WAPE. Retorna (vencedor, métricas_do_vencedor, métricas_de_todos).
    """
    results = {kind: evaluate(fit(train_df, kind), test_df) for kind in CANDIDATES}

    def _score(m: dict) -> float:
        return m["wape"] if not np.isnan(m["wape"]) else m["mae"]

    winner = min(results, key=lambda k: _score(results[k]))
    return winner, results[winner], results
