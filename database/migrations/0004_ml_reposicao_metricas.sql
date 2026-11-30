-- Melhorias do módulo de ML (previsão de estoque):
--   * ml_model_metrics.wape        — WAPE além de MAE/MAPE;
--   * ml_predictions.granularity   — diária (Prophet) ou mensal (Random Forest);
--   * restock_suggestions.*        — valores usados na política de ponto de
--     pedido, exibidos ao gestor na tela de sugestões.
-- Rode uma única vez:
--   psql -U postgres -d ecommerce_ml -f database/migrations/0004_ml_reposicao_metricas.sql

ALTER TABLE ml_model_metrics
    ADD COLUMN IF NOT EXISTS wape NUMERIC(8, 3);

ALTER TABLE ml_predictions
    ADD COLUMN IF NOT EXISTS granularity VARCHAR(10) NOT NULL DEFAULT 'daily'
        CHECK (granularity IN ('daily', 'weekly', 'monthly'));

-- Previsões já gravadas pelo Random Forest eram mensais.
UPDATE ml_predictions SET granularity = 'monthly' WHERE model_type = 'random_forest';

ALTER TABLE restock_suggestions
    ADD COLUMN IF NOT EXISTS forecast_demand  NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS current_stock    INTEGER,
    ADD COLUMN IF NOT EXISTS in_transit       INTEGER,
    ADD COLUMN IF NOT EXISTS reserved         INTEGER,
    ADD COLUMN IF NOT EXISTS safety_stock     NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS reorder_point    NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS days_of_coverage NUMERIC(8, 1),
    ADD COLUMN IF NOT EXISTS lead_time_days   INTEGER,
    ADD COLUMN IF NOT EXISTS notes            TEXT;
