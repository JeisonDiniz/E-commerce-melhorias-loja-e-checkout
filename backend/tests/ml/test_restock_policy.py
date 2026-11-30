"""Testes da política de reposição (item 8), reconciliação (item 9) e fallback (item 11)."""
import pandas as pd
import pytest

from app.ml import restock_policy as rp


def test_z_do_nivel_de_servico():
    assert rp.z_from_service_level(0.95) == pytest.approx(1.645, abs=1e-3)


def test_ponto_de_pedido_e_sugestao():
    d = rp.compute_restock(
        forecast_demand=30, period_days=30, sigma_period=0, lead_time_days=15, z=1.65,
        current_stock=10, in_transit=0, max_quantity=50,
    )
    assert d.daily_demand == pytest.approx(1.0)
    assert d.reorder_point == pytest.approx(15.0)
    assert d.should_restock
    assert d.suggested_quantity == 40  # max_quantity - posição
    assert d.days_of_coverage == pytest.approx(10.0)


def test_estoque_de_seguranca_usa_sigma_diario():
    d = rp.compute_restock(
        forecast_demand=30, period_days=30, sigma_period=30 ** 0.5 * 2, lead_time_days=16, z=1.0,
        current_stock=100, max_quantity=100,
    )
    # sigma diário = 2 → SS = 1 * 2 * sqrt(16) = 8
    assert d.safety_stock == pytest.approx(8.0)
    assert d.reorder_point == pytest.approx(24.0)
    assert not d.should_restock


def test_em_transito_evita_sugestao():
    d = rp.compute_restock(
        forecast_demand=30, period_days=30, sigma_period=0, lead_time_days=15, z=1.65,
        current_stock=5, in_transit=20, max_quantity=50,
    )
    assert d.stock_position == 25
    assert not d.should_restock


def test_sugestao_minima_de_uma_unidade():
    d = rp.compute_restock(
        forecast_demand=30, period_days=30, sigma_period=0, lead_time_days=15, z=0,
        current_stock=15, max_quantity=15,
    )
    assert d.suggested_quantity == 1


def test_min_quantity_e_piso_do_ponto_de_pedido():
    d = rp.compute_restock(
        forecast_demand=0, period_days=30, sigma_period=0, lead_time_days=15, z=1.65,
        current_stock=3, min_quantity=5, max_quantity=20,
    )
    assert d.reorder_point == 5
    assert d.suggested_quantity == 17


def test_sigma_do_intervalo_com_fallback_poisson():
    assert rp.sigma_from_interval(None, None, 16) == pytest.approx(4.0)
    assert rp.sigma_from_interval(0, 2 * 1.2816, 10) == pytest.approx(1.0, rel=1e-3)


def test_reconciliacao_top_down_preserva_proporcao():
    rf = pd.DataFrame({
        "variant_id": ["a", "b", "c"],
        "category_id": ["casacos", "casacos", "bones"],
        "predicted_quantity": [10.0, 30.0, 5.0],
    })
    out = rp.reconcile_top_down(rf, {"casacos": 80.0}).set_index("variant_id")
    assert out.loc["a", "reconciled_quantity"] == pytest.approx(20.0)
    assert out.loc["b", "reconciled_quantity"] == pytest.approx(60.0)
    assert out.loc["a", "forecast_source"] == "prophet+rf"
    # categoria sem total do Prophet mantém o RF
    assert out.loc["c", "reconciled_quantity"] == pytest.approx(5.0)
    assert out.loc["c", "forecast_source"] == "rf"


def test_reconciliacao_com_rf_zerado_mantem_rf():
    rf = pd.DataFrame({"variant_id": ["a"], "category_id": ["x"], "predicted_quantity": [0.0]})
    out = rp.reconcile_top_down(rf, {"x": 50.0})
    assert out["reconciled_quantity"].iloc[0] == 0.0
    assert out["forecast_source"].iloc[0] == "rf"


def test_fallback_variantes_sem_historico():
    known = pd.DataFrame({
        "variant_id": ["a", "b", "c"],
        "category_id": ["cam", "cam", "cam"],
        "size": ["M", "M", "G"],
        "predicted_quantity": [10.0, 20.0, 4.0],
    })
    new = pd.DataFrame({
        "variant_id": ["n1", "n2", "n3"],
        "category_id": ["cam", "cam", "outra"],
        "size": ["M", "PP", "M"],
        "min_quantity": [5, 5, 7],
    })
    out = rp.fallback_demand_for_new_variants(new, known).set_index("variant_id")
    assert out.loc["n1", "predicted_quantity"] == 15.0
    assert out.loc["n2", "predicted_quantity"] == 10.0  # mediana da categoria
    assert out.loc["n3", "predicted_quantity"] == 7.0  # min_quantity
