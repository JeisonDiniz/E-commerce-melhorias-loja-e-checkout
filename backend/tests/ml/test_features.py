"""Testes das features (itens 3, 4 e 5) — DataFrames pequenos, sem banco."""
import numpy as np
import pandas as pd

from app.ml import features


def _sales(rows):
    df = pd.DataFrame(rows, columns=["variant_id", "category_id", "sale_date", "units_sold"])
    df["sale_date"] = pd.to_datetime(df["sale_date"])
    for col, value in {"gender": "unissex", "season": "o_ano_todo", "size": "M", "color": "preto", "price": 100.0}.items():
        df[col] = value
    df["revenue"] = df["units_sold"] * df["price"]
    return df


def test_mes_incompleto_e_descartado():
    df = _sales([
        ("A", "cat", "2025-01-10", 5),
        ("A", "cat", "2025-02-28", 5),
        ("A", "cat", "2025-03-14", 1),  # março incompleto
    ])
    assert features.last_complete_period(df) == pd.Period("2025-02", "M")
    table = features.build_variant_month_table(df)
    assert table["month_period"].max() == pd.Period("2025-02", "M")


def test_mes_completo_e_mantido():
    df = _sales([("A", "cat", "2025-01-10", 5), ("A", "cat", "2025-02-28", 3)])
    assert features.last_complete_period(df) == pd.Period("2025-02", "M")


def test_previsao_mira_o_mes_corrente_quando_incompleto():
    df = _sales([
        ("A", "cat", "2025-01-10", 5),
        ("A", "cat", "2025-02-28", 5),
        ("A", "cat", "2025-03-14", 1),
    ])
    rows = features.build_next_month_rows(features.build_variant_month_table(df))
    assert rows["target_period"].iloc[0] == "2025-03"


def test_grade_completa_com_zeros():
    df = _sales([
        ("A", "cat", "2025-01-05", 4),
        ("A", "cat", "2025-04-05", 2),
        ("B", "cat", "2025-03-05", 1),
        ("B", "cat", "2025-04-30", 1),
    ])
    table = features.build_variant_month_table(df).set_index(["variant_id", "month_period"])["units_sold"]
    assert table[("A", pd.Period("2025-02", "M"))] == 0
    assert table[("A", pd.Period("2025-03", "M"))] == 0
    # B começa na própria primeira venda (março), não em janeiro
    assert ("B", pd.Period("2025-01", "M")) not in table.index
    assert len(table) == 4 + 2


def test_serie_da_categoria_comeca_na_primeira_venda_dela():
    df = _sales([
        ("A", "velha", "2025-01-01", 1),
        ("A", "velha", "2025-01-10", 1),
        ("B", "nova", "2025-01-08", 2),
    ])
    series = features.build_category_series(df)
    assert series["velha"]["ds"].min() == pd.Timestamp("2025-01-01")
    assert series["nova"]["ds"].min() == pd.Timestamp("2025-01-08")
    assert series["nova"]["ds"].max() == pd.Timestamp("2025-01-10")
    assert series["nova"]["y"].tolist() == [2, 0, 0]


def test_lags_usam_apenas_o_passado():
    monthly = pd.DataFrame({
        "variant_id": ["A"] * 4,
        "month_period": pd.period_range("2025-01", periods=4, freq="M"),
        "units_sold": [10, 20, 30, 40],
    })
    out = features.add_lag_features(monthly)
    last = out.iloc[-1]
    assert last["lag_1"] == 30 and last["lag_2"] == 20 and last["lag_3"] == 10
    assert last["past_mean"] == 20  # média de 10, 20, 30 — sem o próprio mês
    assert out.iloc[0]["lag_1"] == 0


def test_ruptura_reconstruida_a_partir_do_saldo_atual():
    movements = pd.DataFrame({
        "variant_id": ["A", "A"],
        "movement_type": ["saida", "entrada"],
        "quantity": [5, 10],
        "movement_date": pd.to_datetime(["2025-01-02", "2025-01-04"]),
        "current_quantity": [10, 10],
    })
    days = features.build_stockout_days(movements, pd.Timestamp("2025-01-05"))
    # saldo: 02→0 (zerou com a saída), 03→0, 04→10, 05→10
    assert set(days["date"]) == {pd.Timestamp("2025-01-02"), pd.Timestamp("2025-01-03")}


def test_ruptura_ignora_variante_com_saldo_reconstruido_negativo():
    # B recebeu 30 e hoje tem só 5, mas não há saídas registradas: andando
    # para trás, o saldo antes da entrada seria -25 (livro-razão incompleto),
    # então não dá para inferir quando a variante zerou.
    movements = pd.DataFrame({
        "variant_id": ["A", "A", "B", "B"],
        "movement_type": ["saida", "entrada", "saida", "entrada"],
        "quantity": [5, 10, 1, 30],
        "movement_date": pd.to_datetime(["2025-01-02", "2025-01-04", "2025-01-01", "2025-01-04"]),
        "current_quantity": [10, 10, 5, 5],
    })
    days = features.build_stockout_days(movements, pd.Timestamp("2025-01-05"))
    assert set(days["variant_id"]) == {"A"}
    assert days.attrs["inconsistent_variants"] == 1


def test_censura_marca_nan_no_prophet():
    sales = _sales([("A", "cat", "2025-01-01", 9), ("B", "cat", "2025-01-01", 1)])
    series = {"cat": pd.DataFrame({"ds": pd.date_range("2025-01-01", periods=3), "y": [10.0, 0.0, 5.0]})}
    stockout = pd.DataFrame({"variant_id": ["A"], "date": [pd.Timestamp("2025-01-02")]})
    out = features.censor_category_series(series, sales, stockout)
    assert np.isnan(out["cat"]["y"].iloc[1])
    assert out["cat"]["y"].iloc[0] == 10.0
