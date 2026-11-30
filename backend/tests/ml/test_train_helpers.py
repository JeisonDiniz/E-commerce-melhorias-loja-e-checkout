"""Testes dos itens 2 (feriados no horizonte) e 6 (agregação robusta de métricas)."""
import math

import pandas as pd
import pytest

from app.ml.holidays import build_brazilian_retail_holidays
from app.ml.train import aggregate_category_metrics, holiday_years


def test_feriados_cobrem_o_horizonte_de_previsao():
    dates = pd.Series(pd.to_datetime(["2024-01-01", "2025-12-20"]))
    years = holiday_years(dates, forecast_periods=30)
    assert years.start == 2024
    assert 2026 in years and 2027 in years  # pelo menos ano_max + 2

    holidays = build_brazilian_retail_holidays(years, include_national=False)
    assert (holidays["ds"].dt.year == 2026).any()


def test_calendario_novo_tem_eventos_e_nao_duplica_natal():
    df = build_brazilian_retail_holidays(range(2025, 2026))
    nomes = set(df["holiday"])
    for evento in ("dia_dos_pais", "dia_das_criancas", "carnaval", "cyber_monday"):
        assert evento in nomes
    assert df.loc[df["holiday"] == "carnaval", "ds"].iloc[0] == pd.Timestamp("2025-03-04")
    assert df.loc[df["holiday"] == "dia_dos_pais", "ds"].iloc[0] == pd.Timestamp("2025-08-10")
    # nenhum feriado nacional cai dentro da janela de um evento comercial
    eventos = df[~df["holiday"].str.startswith("feriado_")]
    cobertos = {
        e.ds + pd.Timedelta(days=o)
        for e in eventos.itertuples()
        for o in range(int(e.lower_window), int(e.upper_window) + 1)
    }
    nacionais = df[df["holiday"].str.startswith("feriado_")]
    assert not nacionais["ds"].isin(cobertos).any()


def test_agregacao_ignora_nan():
    agg = aggregate_category_metrics([
        {"mae": 1.0, "mape": 10.0, "wape": 20.0, "n_test": 10},
        {"mae": 3.0, "mape": float("nan"), "wape": float("nan"), "n_test": 10},
    ])
    assert agg["mae"] == pytest.approx(2.0)
    assert agg["mape"] == pytest.approx(10.0)
    assert not math.isnan(agg["wape"])


def test_agregacao_lista_vazia_tem_mensagem_clara():
    with pytest.raises(ValueError, match="histórico suficiente"):
        aggregate_category_metrics([])
