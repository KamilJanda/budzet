"""Unit and integration tests for the Wrocław municipal budget PDF extractor."""

from __future__ import annotations

from pathlib import Path

import pytest

from budzet_extractor.pdf_utils import parse_pln
from budzet_extractor.pipeline import extract_budget

REPO_ROOT = Path(__file__).resolve().parents[2]
SAMPLE_PDF = REPO_ROOT / "Projekt_budzetu_Miasta_na_2027_zalaczniki_wersja_tekstowa.pdf"


def test_parse_pln_formats() -> None:
    assert parse_pln("9 078 060 000,00") == 9_078_060_000.00
    assert parse_pln("1 693 778") == 1_693_778.00
    assert parse_pln("668 500 zł") == 668_500.00
    assert parse_pln("1.799.037.072 zł") == 1_799_037_072.00
    assert parse_pln("330.000") == 330_000.00
    assert parse_pln("-") == 0.0
    assert parse_pln("") == 0.0
    assert parse_pln(None) == 0.0


@pytest.fixture(scope="module")
def dataset():
    if not SAMPLE_PDF.is_file():
        pytest.skip(f"Sample PDF not present: {SAMPLE_PDF}")
    return extract_budget(SAMPLE_PDF)


def test_all_reconciliation_checks_pass(dataset) -> None:
    failed = [c for c in dataset.meta.validation.checks if not c.passed]
    assert dataset.meta.validation.passed, f"Failed checks: {failed}"
    assert len(dataset.meta.validation.checks) >= 25


def test_metadata_and_budget_identity(dataset) -> None:
    assert dataset.meta.year == 2027
    assert dataset.meta.comparison_year == 2026
    assert dataset.meta.pages == 252
    assert dataset.summary.revenues_total == 9_078_060_000.00
    assert dataset.summary.expenditures_total == 10_284_760_000.00
    assert dataset.summary.deficit == 1_206_700_000.00
    assert round(dataset.summary.revenues_total + dataset.summary.deficit, 2) == dataset.summary.expenditures_total


def test_revenues_structure(dataset) -> None:
    assert len(dataset.revenues.categories) == 7
    assert dataset.revenues.current_total == 8_668_530_000.00
    assert dataset.revenues.capital_total == 409_530_000.00
    own = dataset.revenues.categories[0]
    assert own.id == "dochody_wlasne"
    assert own.amounts.total == 8_244_569_213.18
    # Verify lettered sub-items under 'wpływy z czynszów' reconciled cleanly
    maj = next(s for s in own.subgroups if "majątku" in s.name)
    assert round(sum(i.amounts.total for i in maj.items), 2) == maj.amounts.total


def test_expenditures_and_reserves_75818(dataset) -> None:
    assert len(dataset.expenditures.dzialy) == 25
    assert dataset.expenditures.capital_totals.total == 1_779_095_000.00
    assert dataset.expenditures.capital_totals.total == dataset.capital_projects.totals.total

    r75818 = next(r for d in dataset.expenditures.dzialy for r in d.rozdzialy if r.code == "75818")
    assert len(r75818.reserves) == 10
    assert round(sum(res.amounts.total for res in r75818.reserves), 2) == r75818.amounts.total


def test_financing_grants_districts_debt(dataset) -> None:
    assert dataset.financing.przychody_total == 1_799_037_072.00
    assert dataset.financing.rozchody_total == 592_337_072.00
    assert dataset.grants.totals.total == 1_513_321_139.00
    assert len(dataset.districts.osiedla) == 48
    assert dataset.districts.total == 8_427_364.00
    assert dataset.debt.as_of == "2026-09-30"
    assert dataset.debt.total == 4_231_255_850.38


def test_tasks_schools_and_multiyear(dataset) -> None:
    assert len(dataset.current_tasks) == 118
    all_ct = [t for u in dataset.current_tasks for t in u.tasks]
    assert len(all_ct) >= 570
    # Verify Cel and Opis were extracted cleanly
    assert sum(1 for t in all_ct if t.cel) > 500
    assert sum(1 for t in all_ct if t.opis) > 500

    assert len(dataset.schools.items) == 217
    assert dataset.schools.grand_total == 2_466_437_739.00
    assert dataset.schools.grand_wages == 2_082_190_568.00

    assert sum(len(u.tasks) for d in dataset.capital_tasks for u in d.units) == 185

    assert dataset.multiyear_programs.years == [2027, 2028, 2029, 2030]
    assert len(dataset.multiyear_programs.programs) == 31
    all_my = [t for p in dataset.multiyear_programs.programs for t in p.tasks] + [
        t for p in dataset.multiyear_programs.programs for s in p.subprograms for t in s.tasks
    ]
    assert len(all_my) >= 600
    assert all(t.osiedla or t.city_wide or not t.osiedle_raw for t in all_my)

    # Regression: Pilczyce-Kozanów-Popowice Płn. must never be misassigned to Gądów-Popowice Płd.
    for t in all_my:
        raw_low = t.osiedle_raw.lower()
        if any(k in raw_low for k in ("pilczyce", "pliczyce", "kozanów", "koaznów")):
            assert "Pilczyce-Kozanów-Popowice Płn." in t.osiedla, f"Missed Pilczyce on {t.osiedle_raw!r}"
            if "gądów" not in raw_low:
                assert "Gądów-Popowice Płd." not in t.osiedla, f"Misassigned to Gądów on {t.osiedle_raw!r}"

    # Regression: WPI/110 #7 (VI LO) belongs to Pilczyce-Kozanów-Popowice Płn.
    wpi110 = next(p for p in dataset.multiyear_programs.programs if p.code == "WPI/110")
    t7 = next(t for t in wpi110.tasks if t.index == "7")
    assert t7.osiedla == ["Pilczyce-Kozanów-Popowice Płn."]

    # Regression: multi-osiedle rows with abbreviations/typos must keep all listed osiedla
    by_raw = {t.osiedle_raw: t.osiedla for t in all_my}
    assert set(by_raw["Gajowice/Powst ańców Śl."]) == {"Gajowice", "Powstańców Śląskich"}
    assert set(by_raw["Gądów-Pop.Płd Szczepin Stare Miasto"]) == {
        "Gądów-Popowice Płd.",
        "Szczepin",
        "Stare Miasto",
    }
    assert set(by_raw["Karłowice Różanka Kleczków"]) == {"Karłowice-Różanka", "Kleczków"}
    assert set(by_raw["Żerniki Jerzmanowo- Jarnołtów, Strachowice- Osiniec Zacisze,Zalesie"]) == {
        "Żerniki",
        "Jerzmanowo-Jarnołtów-Strachowice-Osiniec",
        "Zacisze-Zalesie-Szczytniki",
    }


def test_rzeszow_budget_reconciles() -> None:
    pdf = next(REPO_ROOT.glob("*Rzeszow*.pdf"), None)
    if pdf is None:
        pytest.skip("Rzeszów PDF not present")
    ds = extract_budget(pdf)
    assert [c for c in ds.meta.validation.checks if not c.passed] == []
    assert (ds.meta.city, ds.meta.year) == ("Rzeszów", 2027)
    assert ds.summary.revenues_total == 2_828_363_298
    assert ds.summary.expenditures_total == 2_934_929_199
    assert ds.summary.deficit == 106_565_901
