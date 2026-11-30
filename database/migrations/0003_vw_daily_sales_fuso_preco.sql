-- Recria a view vw_daily_sales (módulo de ML) com duas correções:
--   1. sale_date no fuso America/Sao_Paulo (antes usava o fuso da sessão, UTC);
--   2. price = preço efetivamente vendido (média ponderada de order_items.unit_price),
--      em vez do preço de tabela atual da variante.
-- Rode uma única vez:
--   psql -U postgres -d ecommerce_ml -f database/migrations/0003_vw_daily_sales_fuso_preco.sql

DROP VIEW IF EXISTS vw_daily_sales;

CREATE VIEW vw_daily_sales AS
SELECT
    oi.variant_id,
    pv.sku,
    pv.size,
    pv.color,
    -- Preço efetivamente vendido no dia (média ponderada por quantidade),
    -- não o preço de tabela atual da variante: captura promoções/reajustes.
    ROUND(SUM(oi.quantity * oi.unit_price) / NULLIF(SUM(oi.quantity), 0), 2) AS price,
    p.category_id,
    p.gender,
    p.season,
    -- Dia no fuso da loja: sem o AT TIME ZONE, o corte do dia seguia o fuso
    -- da sessão (UTC) e vendas entre 21h e 0h caíam no dia seguinte.
    (o.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS sale_date,
    SUM(oi.quantity)                       AS units_sold,
    SUM(oi.quantity * oi.unit_price)       AS revenue
FROM order_items oi
JOIN orders o            ON o.id = oi.order_id
JOIN product_variants pv ON pv.id = oi.variant_id
JOIN products p          ON p.id = pv.product_id
WHERE o.status <> 'cancelado'
GROUP BY oi.variant_id, pv.sku, pv.size, pv.color,
         p.category_id, p.gender, p.season, (o.created_at AT TIME ZONE 'America/Sao_Paulo')::date;

