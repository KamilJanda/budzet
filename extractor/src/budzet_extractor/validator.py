"""Automated mathematical reconciliation and integrity validation."""

from __future__ import annotations

from .schema import (
    CapitalProjectsData,
    CapitalTaskDepartment,
    DebtData,
    DistrictsData,
    ExpendituresData,
    FinancingData,
    GrantsData,
    MultiyearProgramsData,
    PrevYearComparisonData,
    RevenuesData,
    SchoolsData,
    TaskUnit,
    ValidationCheck,
    ValidationReport,
)


def _check(
    section: str,
    description: str,
    expected: float,
    actual: float,
    tolerance: float = 0.01,
) -> ValidationCheck:
    diff = round(expected - actual, 2)
    return ValidationCheck(
        section=section,
        description=description,
        expected=round(expected, 2),
        actual=round(actual, 2),
        diff=diff,
        tolerance=tolerance,
        passed=abs(diff) <= tolerance,
    )


def validate_all(
    revenues: RevenuesData,
    expenditures: ExpendituresData,
    financing: FinancingData,
    capital_projects: CapitalProjectsData,
    grants: GrantsData,
    districts: DistrictsData,
    prev_year: PrevYearComparisonData,
    debt: DebtData,
    current_tasks: list[TaskUnit],
    schools: SchoolsData,
    capital_tasks: list[CapitalTaskDepartment],
    multiyear: MultiyearProgramsData,
) -> ValidationReport:
    """Run all section and cross-section reconciliation checks."""
    checks: list[ValidationCheck] = []

    # 1. Cross-section budget identity: Dochody + Deficyt == Wydatki
    checks.append(
        _check(
            "Budżet ogółem",
            "Dochody + Deficyt (Przychody - Rozchody) == Wydatki ogółem",
            expenditures.totals.total,
            round(revenues.totals.total + financing.deficit, 2),
        )
    )

    # 2. Cross-section: Zał. 3 Capital Projects == Zał. 2 Wydatki Majątkowe
    checks.append(
        _check(
            "Wydatki majątkowe",
            "Zał. 3 WYDATKI RAZEM == Zał. 2 WYDATKI MAJĄTKOWE",
            expenditures.capital_totals.total,
            capital_projects.totals.total,
        )
    )

    # 3. Zał. 1 Revenues
    rev_cat_sum = sum(c.amounts.total for c in revenues.categories)
    checks.append(
        _check(
            "Zał. 1 (Dochody)",
            "Suma 7 kategorii == DOCHODY OGÓŁEM",
            revenues.totals.total,
            rev_cat_sum,
        )
    )
    checks.append(
        _check(
            "Zał. 1 (Dochody)",
            "Bieżące + Majątkowe == DOCHODY OGÓŁEM",
            revenues.totals.total,
            revenues.current_total + revenues.capital_total,
        )
    )
    for cat in revenues.categories:
        child_sum = sum(s.amounts.total for s in cat.subgroups) + sum(i.amounts.total for i in cat.items)
        checks.append(
            _check(
                "Zał. 1 (Dochody)",
                f"Podkategorie '{cat.name[:40]}' == suma kategorii",
                cat.amounts.total,
                child_sum,
            )
        )

    # 4. Zał. 2 Expenditures
    exp_dz_sum = sum(d.amounts.total for d in expenditures.dzialy)
    checks.append(
        _check(
            "Zał. 2 (Wydatki)",
            "Suma Działów == WYDATKI OGÓŁEM",
            expenditures.totals.total,
            exp_dz_sum,
        )
    )
    checks.append(
        _check(
            "Zał. 2 (Wydatki)",
            "Suma Bieżące + Majątkowe == WYDATKI OGÓŁEM",
            expenditures.totals.total,
            expenditures.current_totals.total + expenditures.capital_totals.total,
        )
    )
    econ_sum = sum(v.total for v in expenditures.economic_groups.values())
    checks.append(
        _check(
            "Zał. 2 (Wydatki)",
            "Suma grup ekonomicznych == WYDATKI OGÓŁEM",
            expenditures.totals.total,
            econ_sum,
        )
    )
    max_dz_diff = max(
        (abs(d.amounts.total - sum(r.amounts.total for r in d.rozdzialy)) for d in expenditures.dzialy),
        default=0.0,
    )
    checks.append(
        _check(
            "Zał. 2 (Wydatki)",
            "Maksymalna rozbieżność Rozdziały vs Dział (wszystkie działy)",
            0.0,
            max_dz_diff,
        )
    )

    # 5. Zał. 16 Financing
    checks.append(
        _check(
            "Zał. 16 (Finansowanie)",
            "Suma paragrafów Przychody == Przychody Razem",
            financing.przychody_total,
            sum(i.amount for i in financing.przychody),
        )
    )
    checks.append(
        _check(
            "Zał. 16 (Finansowanie)",
            "Suma paragrafów Rozchody == Rozchody Razem",
            financing.rozchody_total,
            sum(i.amount for i in financing.rozchody),
        )
    )

    # 6. Zał. 3 Capital Projects
    cap_proj_sum = sum(
        p.funding.total for d in capital_projects.dzialy for r in d.rozdzialy for p in r.projects
    )
    checks.append(
        _check(
            "Zał. 3 (Inwestycje)",
            "Suma wszystkich zadań majątkowych == WYDATKI RAZEM",
            capital_projects.totals.total,
            cap_proj_sum,
        )
    )

    # 7. Zał. 4 Grants
    checks.append(
        _check(
            "Zał. 4 (Dotacje)",
            "Dotacje bieżące + inwestycyjne == RAZEM DOTACJE",
            grants.totals.total,
            grants.biezace.totals.total + grants.inwestycyjne.totals.total,
        )
    )
    checks.append(
        _check(
            "Zał. 4 (Dotacje)",
            "Suma działów (bieżące + inwestycyjne) == RAZEM DOTACJE",
            grants.totals.total,
            sum(d.amounts.total for d in grants.biezace.dzialy)
            + sum(d.amounts.total for d in grants.inwestycyjne.dzialy),
        )
    )

    # 8. Zał. 9 Rady Osiedli
    dist_sum = (
        sum(x.amount for x in districts.osiedla)
        + sum(x.amount for x in districts.pozostale)
        + sum(x.amount for x in districts.program_wspolpracy)
    )
    checks.append(
        _check(
            "Zał. 9 (Rady Osiedli)",
            "Suma osiedli + pozostałe + program współpracy == RAZEM",
            districts.total,
            dist_sum,
        )
    )

    # 9. Wykonanie roku poprzedniego (tolerance 2 zł for integer rounding in PDF)
    checks.append(
        _check(
            f"Wykonanie {prev_year.year}",
            "Suma Działów == WYDATKI OGÓŁEM",
            prev_year.total,
            sum(d.total for d in prev_year.dzialy),
            tolerance=2.0,
        )
    )
    checks.append(
        _check(
            f"Wykonanie {prev_year.year}",
            "Bieżące + Majątkowe == WYDATKI OGÓŁEM (zaokrąglenie w PDF)",
            prev_year.total,
            prev_year.current_total + prev_year.capital_total,
            tolerance=2.0,
        )
    )

    # 10. Stan zobowiązań
    checks.append(
        _check(
            "Stan zobowiązań",
            "Suma pozycji == ZOBOWIĄZANIA OGÓŁEM",
            debt.total,
            sum(i.amount for i in debt.items),
        )
    )

    # 11. Wykaz zadań bieżących
    ct_max_diff = max(
        (abs((u.declared_total or 0.0) - u.computed_total) for u in current_tasks if u.declared_total is not None),
        default=0.0,
    )
    checks.append(
        _check(
            "Zadania bieżące",
            f"Suma zadań == Razem dla wszystkich {len(current_tasks)} jednostek i komórek UM",
            0.0,
            ct_max_diff,
        )
    )

    # 12. Placówki oświatowe
    checks.append(
        _check(
            "Placówki oświatowe",
            f"Suma {len(schools.items)} placówek == RAZEM wydatki bieżące",
            schools.grand_total,
            sum(s.total for s in schools.items),
        )
    )
    checks.append(
        _check(
            "Placówki oświatowe",
            f"Suma {len(schools.items)} placówek == RAZEM wynagrodzenia",
            schools.grand_wages,
            sum(s.wages for s in schools.items),
        )
    )

    # 13. Wykaz zadań majątkowych
    cap_t_max_diff = 0.0
    for d in capital_tasks:
        cap_t_max_diff = max(cap_t_max_diff, abs(d.declared_total - sum(u.declared_total for u in d.units)))
        for u in d.units:
            cap_t_max_diff = max(cap_t_max_diff, abs(u.declared_total - sum(t.amount for t in u.tasks)))
    checks.append(
        _check(
            "Zadania majątkowe",
            "Suma zadań == suma jednostek == suma departamentów",
            0.0,
            cap_t_max_diff,
        )
    )

    # 14. Programy wieloletnie — verify all non-city-wide osiedla matched canonical list
    all_my_tasks = [t for p in multiyear.programs for t in p.tasks] + [
        t for p in multiyear.programs for s in p.subprograms for t in s.tasks
    ]
    unmatched_count = sum(1 for t in all_my_tasks if t.osiedle_raw and not t.osiedla and not t.city_wide)
    checks.append(
        _check(
            "Programy wieloletnie",
            f"Wszystkie osiedla znormalizowane ({len(all_my_tasks)} zadań)",
            0.0,
            float(unmatched_count),
            tolerance=0.0,
        )
    )

    return ValidationReport(
        passed=all(c.passed for c in checks),
        checks=checks,
    )
