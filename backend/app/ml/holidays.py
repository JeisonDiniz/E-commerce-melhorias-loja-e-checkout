"""
Calendário de datas comerciais brasileiras relevantes para moda/e-commerce,
no formato exigido pelo parâmetro `holidays` do Prophet
(colunas: holiday, ds, lower_window, upper_window — em dias).

Reflete o MESMO calendário usado para gerar o dataset sintético (Etapa 6),
o que é intencional: em um cenário real, esse calendário viria do
conhecimento de negócio do gestor da loja; aqui, como controlamos a geração
dos dados, podemos fornecer ao Prophet exatamente os eventos que de fato
influenciam a demanda — uma prática recomendada (curar o calendário de
feriados/eventos comerciais) e não um "vazamento" de informação, pois o
Prophet ainda precisa aprender a MAGNITUDE do efeito a partir dos dados.

Além das datas comerciais, os feriados nacionais oficiais (biblioteca
`holidays`, a mesma usada por `Prophet.add_country_holidays("BR")`) são
incluídos — exceto os que caem dentro da janela de um evento comercial já
listado (ex.: 25/12 dentro da janela do Natal), para não modelar o mesmo
efeito duas vezes. Usar o DataFrame em vez de `add_country_holidays`
permite justamente essa deduplicação.
"""
import pandas as pd


def _nth_weekday(year: int, month: int, weekday: int, n: int) -> pd.Timestamp:
    """n-ésimo `weekday` (0=segunda … 6=domingo) do mês."""
    first = pd.Timestamp(year=year, month=month, day=1)
    first_match = first + pd.Timedelta(days=(weekday - first.weekday()) % 7)
    return first_match + pd.Timedelta(weeks=n - 1)


def _second_sunday_of_may(year: int) -> pd.Timestamp:
    return _nth_weekday(year, 5, 6, 2)


def _second_sunday_of_august(year: int) -> pd.Timestamp:
    return _nth_weekday(year, 8, 6, 2)


def _last_friday_of_november(year: int) -> pd.Timestamp:
    last_of_nov = pd.Timestamp(year=year, month=11, day=30)
    offset = (last_of_nov.weekday() - 4) % 7
    return last_of_nov - pd.Timedelta(days=offset)


def _easter(year: int) -> pd.Timestamp:
    """Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher)."""
    a, b, c = year % 19, year // 100, year % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month = (h + l - 7 * m + 114) // 31
    day = ((h + l - 7 * m + 114) % 31) + 1
    return pd.Timestamp(year=year, month=month, day=day)


def build_retail_events(years: range) -> pd.DataFrame:
    rows = []
    for year in years:
        black_friday = _last_friday_of_november(year)
        rows.append({"holiday": "black_friday", "ds": black_friday, "lower_window": -1, "upper_window": 1})
        rows.append({"holiday": "cyber_monday", "ds": black_friday + pd.Timedelta(days=3), "lower_window": 0, "upper_window": 0})
        rows.append({"holiday": "natal", "ds": pd.Timestamp(year, 12, 19), "lower_window": -4, "upper_window": 5})
        rows.append({"holiday": "dia_das_maes", "ds": _second_sunday_of_may(year), "lower_window": -3, "upper_window": 0})
        rows.append({"holiday": "dia_dos_pais", "ds": _second_sunday_of_august(year), "lower_window": -3, "upper_window": 0})
        rows.append({"holiday": "dia_dos_namorados", "ds": pd.Timestamp(year, 6, 12), "lower_window": -2, "upper_window": 0})
        rows.append({"holiday": "dia_das_criancas", "ds": pd.Timestamp(year, 10, 12), "lower_window": -3, "upper_window": 0})
        rows.append({"holiday": "volta_as_aulas", "ds": pd.Timestamp(year, 1, 26), "lower_window": -6, "upper_window": 15})
        # Carnaval = terça-feira 47 dias antes da Páscoa; efeito do sábado à quarta de cinzas.
        rows.append({"holiday": "carnaval", "ds": _easter(year) - pd.Timedelta(days=47), "lower_window": -3, "upper_window": 1})
    return pd.DataFrame(rows)


def _national_holidays(years: range) -> pd.DataFrame:
    try:
        from holidays import country_holidays
    except ImportError:  # dependência transitiva do Prophet; sem ela, só as datas comerciais
        return pd.DataFrame(columns=["holiday", "ds", "lower_window", "upper_window"])

    br = country_holidays("BR", years=list(years))
    rows = [
        {"holiday": f"feriado_{name}".lower().replace(" ", "_"), "ds": pd.Timestamp(day), "lower_window": 0, "upper_window": 0}
        for day, name in sorted(br.items())
    ]
    return pd.DataFrame(rows, columns=["holiday", "ds", "lower_window", "upper_window"])


def build_brazilian_retail_holidays(years: range, include_national: bool = True) -> pd.DataFrame:
    events = build_retail_events(years)
    if not include_national:
        return events

    national = _national_holidays(years)
    if national.empty:
        return events

    covered: set[pd.Timestamp] = set()
    for _, e in events.iterrows():
        for offset in range(int(e["lower_window"]), int(e["upper_window"]) + 1):
            covered.add(e["ds"] + pd.Timedelta(days=offset))
    national = national[~national["ds"].isin(covered)]
    return pd.concat([events, national], ignore_index=True)
