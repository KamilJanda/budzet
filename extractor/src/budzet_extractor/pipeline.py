"""End-to-end PDF -> BudgetDataset extraction pipeline."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import pymupdf

from .parsers.capital_projects import parse_capital_projects
from .parsers.capital_tasks import parse_capital_tasks
from .parsers.comparison_prev import parse_prev_year_comparison
from .parsers.current_tasks import parse_current_tasks
from .parsers.debt import parse_debt
from .parsers.districts import parse_districts
from .parsers.expenditures import parse_expenditures
from .parsers.financing import parse_financing
from .parsers.grants import parse_grants
from .parsers.multiyear import parse_multiyear_programs
from .parsers.revenues import parse_revenues
from .parsers.schools import parse_schools
from .rzeszow import extract_rzeszow, is_rzeszow_budget
from .schema import BudgetDataset, BudgetMeta, BudgetSummary
from .section_locator import locate_sections
from .validator import validate_all


def extract_budget(pdf_path: str | Path, source_url: str | None = None) -> BudgetDataset:
    """Extract and validate a complete BudgetDataset from a supported municipal budget PDF."""
    path = Path(pdf_path)
    if not path.is_file():
        raise FileNotFoundError(f"PDF file not found: {path}")

    doc = pymupdf.open(str(path))
    try:
        if is_rzeszow_budget(doc):
            return extract_rzeszow(doc, path.name, source_url)

        pages = len(doc)
        sm = locate_sections(doc)

        revenues = parse_revenues(doc, sm.revenues)
        expenditures = parse_expenditures(doc, sm.expenditures)
        financing = parse_financing(doc, sm.financing)
        capital_projects = parse_capital_projects(doc, sm.capital_projects)
        grants = parse_grants(doc, sm.grants)
        districts = parse_districts(doc, sm.districts)
        prev_year = parse_prev_year_comparison(
            doc,
            sm.prev_year_comparison,
            year=sm.comparison_year or (sm.year - 1),
        )
        debt = parse_debt(doc, sm.debt)

        current_tasks = parse_current_tasks(doc, sm.current_tasks_units, "jednostki") + parse_current_tasks(
            doc, sm.current_tasks_office, "urzad"
        )
        schools = parse_schools(doc, sm.schools)
        capital_tasks = parse_capital_tasks(doc, sm.capital_tasks_units, "jednostki") + parse_capital_tasks(
            doc, sm.capital_tasks_office, "urzad"
        )

        canonical_osiedla = [item.name for item in districts.osiedla]
        multiyear = parse_multiyear_programs(doc, sm.multiyear_programs, canonical_osiedla)
    finally:
        doc.close()

    validation = validate_all(
        revenues=revenues,
        expenditures=expenditures,
        financing=financing,
        capital_projects=capital_projects,
        grants=grants,
        districts=districts,
        prev_year=prev_year,
        debt=debt,
        current_tasks=current_tasks,
        schools=schools,
        capital_tasks=capital_tasks,
        multiyear=multiyear,
    )

    summary = BudgetSummary(
        revenues_total=revenues.totals.total,
        revenues_current=revenues.current_total,
        revenues_capital=revenues.capital_total,
        expenditures_total=expenditures.totals.total,
        expenditures_current=expenditures.current_totals.total,
        expenditures_capital=expenditures.capital_totals.total,
        deficit=round(expenditures.totals.total - revenues.totals.total, 2),
        inflows_total=financing.przychody_total,
        outflows_total=financing.rozchody_total,
        prev_year_expenditures_total=prev_year.total,
        debt_total=debt.total,
        debt_as_of=debt.as_of,
    )

    meta = BudgetMeta(
        city="Wrocław",
        year=sm.year,
        comparison_year=prev_year.year,
        source_file=path.name,
        source_url=source_url,
        extracted_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        pages=pages,
        validation=validation,
    )

    return BudgetDataset(
        meta=meta,
        summary=summary,
        revenues=revenues,
        expenditures=expenditures,
        financing=financing,
        capital_projects=capital_projects,
        grants=grants,
        districts=districts,
        prev_year_comparison=prev_year,
        debt=debt,
        current_tasks=current_tasks,
        schools=schools,
        capital_tasks=capital_tasks,
        multiyear_programs=multiyear,
    )
