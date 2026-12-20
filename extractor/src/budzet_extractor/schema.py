"""Pydantic schema for the validated municipal budget JSON dataset."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


def _to_camel(s: str) -> str:
    parts = s.split("_")
    return parts[0] + "".join(w.capitalize() for w in parts[1:])


class CamelModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=_to_camel,
        populate_by_name=True,
    )


# ---------------------------------------------------------------------------
# Metadata & Validation
# ---------------------------------------------------------------------------


class ValidationCheck(CamelModel):
    section: str
    description: str
    expected: float
    actual: float
    diff: float
    tolerance: float = 0.01
    passed: bool


class ValidationReport(CamelModel):
    passed: bool
    checks: list[ValidationCheck] = Field(default_factory=list)


class BudgetMeta(CamelModel):
    schema_version: str = "1.0.0"
    city: str = "Wrocław"
    year: int
    comparison_year: int | None = None
    source_file: str
    source_url: str | None = None
    extracted_at: str
    pages: int
    validation: ValidationReport


class BudgetSummary(CamelModel):
    revenues_total: float
    revenues_current: float
    revenues_capital: float
    expenditures_total: float
    expenditures_current: float
    expenditures_capital: float
    deficit: float
    inflows_total: float
    outflows_total: float
    prev_year_expenditures_total: float
    debt_total: float
    debt_as_of: str


# ---------------------------------------------------------------------------
# Zał. 1 — Dochody (Revenues)
# ---------------------------------------------------------------------------


class RevenueAmounts(CamelModel):
    total: float = 0.0
    current_gmina: float = 0.0
    current_powiat: float = 0.0
    capital_gmina: float = 0.0
    capital_powiat: float = 0.0

    @property
    def current_total(self) -> float:
        return round(self.current_gmina + self.current_powiat, 2)

    @property
    def capital_total(self) -> float:
        return round(self.capital_gmina + self.capital_powiat, 2)


class RevenueLineItem(CamelModel):
    name: str
    dzial: str | None = None
    rozdzial: str | None = None
    paragraf: str | None = None
    amounts: RevenueAmounts
    details: list[RevenueLineItem] = Field(default_factory=list)


class RevenueSubgroup(CamelModel):
    name: str
    amounts: RevenueAmounts
    items: list[RevenueLineItem] = Field(default_factory=list)


class RevenueCategory(CamelModel):
    id: str
    name: str
    amounts: RevenueAmounts
    subgroups: list[RevenueSubgroup] = Field(default_factory=list)
    items: list[RevenueLineItem] = Field(default_factory=list)


class RevenuesData(CamelModel):
    totals: RevenueAmounts
    current_total: float
    capital_total: float
    categories: list[RevenueCategory]


# ---------------------------------------------------------------------------
# Zał. 2 — Wydatki (Expenditures)
# ---------------------------------------------------------------------------


class ExpenditureAmounts(CamelModel):
    total: float = 0.0
    gmina_own: float = 0.0
    gmina_delegated: float = 0.0
    powiat_own: float = 0.0
    powiat_delegated: float = 0.0


class ExpenditureCategoryItem(CamelModel):
    kind: Literal["current", "capital"]
    group: str
    label: str
    amounts: ExpenditureAmounts
    children: list[ExpenditureCategoryItem] = Field(default_factory=list)


class ExpenditureReserveItem(CamelModel):
    index: int
    name: str
    amounts: ExpenditureAmounts
    current_total: float = 0.0
    capital_total: float = 0.0
    categories: list[ExpenditureCategoryItem] = Field(default_factory=list)


class ExpenditureRozdzial(CamelModel):
    code: str
    name: str
    amounts: ExpenditureAmounts
    current_amounts: ExpenditureAmounts = Field(default_factory=ExpenditureAmounts)
    capital_amounts: ExpenditureAmounts = Field(default_factory=ExpenditureAmounts)
    categories: list[ExpenditureCategoryItem] = Field(default_factory=list)
    reserves: list[ExpenditureReserveItem] = Field(default_factory=list)


class ExpenditureDzial(CamelModel):
    code: str
    name: str
    amounts: ExpenditureAmounts
    current_amounts: ExpenditureAmounts = Field(default_factory=ExpenditureAmounts)
    capital_amounts: ExpenditureAmounts = Field(default_factory=ExpenditureAmounts)
    rozdzialy: list[ExpenditureRozdzial] = Field(default_factory=list)


class ExpendituresData(CamelModel):
    totals: ExpenditureAmounts
    current_totals: ExpenditureAmounts
    capital_totals: ExpenditureAmounts
    economic_groups: dict[str, ExpenditureAmounts] = Field(default_factory=dict)
    dzialy: list[ExpenditureDzial]


# ---------------------------------------------------------------------------
# Zał. 16 — Przychody i Rozchody (Financing)
# ---------------------------------------------------------------------------


class FinancingNote(CamelModel):
    label: str
    amount: float


class FinancingItem(CamelModel):
    paragraf: str
    name: str
    amount: float


class FinancingData(CamelModel):
    przychody: list[FinancingItem]
    rozchody: list[FinancingItem]
    przychody_notes: list[FinancingNote] = Field(default_factory=list)
    rozchody_notes: list[FinancingNote] = Field(default_factory=list)
    przychody_total: float
    rozchody_total: float
    deficit: float


# ---------------------------------------------------------------------------
# Zał. 3 — Wydatki majątkowe (Capital Projects)
# ---------------------------------------------------------------------------


class CapitalFunding(CamelModel):
    total: float = 0.0
    city_budget: float = 0.0
    eu_funds: float = 0.0
    state_budget: float = 0.0
    other_sources: float = 0.0


class CapitalProjectItem(CamelModel):
    name: str
    funding: CapitalFunding


class CapitalRozdzial(CamelModel):
    code: str
    name: str
    funding: CapitalFunding
    projects: list[CapitalProjectItem] = Field(default_factory=list)


class CapitalDzial(CamelModel):
    code: str
    name: str
    funding: CapitalFunding
    rozdzialy: list[CapitalRozdzial] = Field(default_factory=list)


class CapitalProjectsData(CamelModel):
    totals: CapitalFunding
    dzialy: list[CapitalDzial]


# ---------------------------------------------------------------------------
# Zał. 4 — Dotacje (Grants)
# ---------------------------------------------------------------------------


class GrantBreakdown(CamelModel):
    total: float = 0.0
    public_podmiotowe: float = 0.0
    public_celowe: float = 0.0
    non_public_podmiotowe: float = 0.0
    non_public_celowe: float = 0.0


class GrantRozdzial(CamelModel):
    code: str
    name: str
    amounts: GrantBreakdown


class GrantDzial(CamelModel):
    code: str
    name: str
    amounts: GrantBreakdown
    rozdzialy: list[GrantRozdzial] = Field(default_factory=list)


class GrantSection(CamelModel):
    totals: GrantBreakdown
    dzialy: list[GrantDzial]


class GrantsData(CamelModel):
    totals: GrantBreakdown
    biezace: GrantSection
    inwestycyjne: GrantSection


# ---------------------------------------------------------------------------
# Zał. 9 — Rady Osiedli (District Councils)
# ---------------------------------------------------------------------------


class DistrictItem(CamelModel):
    name: str
    dzial: str
    rozdzial: str
    amount: float


class DistrictsData(CamelModel):
    total: float
    osiedla_total: float
    osiedla: list[DistrictItem]
    pozostale: list[DistrictItem]
    program_wspolpracy: list[DistrictItem]


# ---------------------------------------------------------------------------
# Wykonanie 2026 w warunkach porównywalnych (YoY Comparison)
# ---------------------------------------------------------------------------


class PrevYearRozdzial(CamelModel):
    code: str
    name: str
    total: float
    current: float = 0.0
    capital: float = 0.0


class PrevYearDzial(CamelModel):
    code: str
    name: str
    total: float
    current: float = 0.0
    capital: float = 0.0
    rozdzialy: list[PrevYearRozdzial] = Field(default_factory=list)


class PrevYearComparisonData(CamelModel):
    year: int
    basis_label: str | None = None
    total: float
    current_total: float
    capital_total: float
    dzialy: list[PrevYearDzial]


# ---------------------------------------------------------------------------
# Stan zobowiązań Miasta (Debt)
# ---------------------------------------------------------------------------


class DebtSubItem(CamelModel):
    label: str
    amount: float


class DebtItem(CamelModel):
    label: str
    amount: float
    children: list[DebtSubItem] = Field(default_factory=list)


class DebtData(CamelModel):
    as_of: str
    as_of_label: str
    total: float
    items: list[DebtItem]
    footnote: str | None = None


# ---------------------------------------------------------------------------
# Wykaz zadań bieżących (Current Task-based Budget)
# ---------------------------------------------------------------------------


class CurrentTask(CamelModel):
    index: int
    code: str
    name: str
    amount: float
    cel: str = ""
    opis: str = ""


class TaskUnit(CamelModel):
    scope: Literal["jednostki", "urzad"]
    department: str
    unit: str
    declared_total: float | None = None
    computed_total: float = 0.0
    tasks: list[CurrentTask] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Placówki oświatowe (217 Schools)
# ---------------------------------------------------------------------------


class SchoolColumn(CamelModel):
    code: str
    label: str


class SchoolRow(CamelModel):
    index: int
    name: str
    category: str
    values: dict[str, float]
    total: float
    wages: float


class SchoolsData(CamelModel):
    columns: list[SchoolColumn]
    items: list[SchoolRow]
    totals: dict[str, float]
    grand_total: float
    grand_wages: float


# ---------------------------------------------------------------------------
# Wykaz zadań majątkowych (Capital Tasks by Unit)
# ---------------------------------------------------------------------------


class CapitalTaskItem(CamelModel):
    index: int
    code: str
    name: str
    amount: float


class CapitalTaskUnit(CamelModel):
    scope: Literal["jednostki", "urzad"]
    department: str
    unit: str
    declared_total: float
    tasks: list[CapitalTaskItem] = Field(default_factory=list)


class CapitalTaskDepartment(CamelModel):
    scope: Literal["jednostki", "urzad"]
    department: str
    declared_total: float
    units: list[CapitalTaskUnit] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Programy wieloletnie (Multi-year Programs with Osiedla)
# ---------------------------------------------------------------------------


class MultiyearYearAmount(CamelModel):
    own: float = 0.0
    other: float = 0.0


class MultiyearTask(CamelModel):
    index: str
    name: str
    unit: str
    by_year: dict[str, MultiyearYearAmount] = Field(default_factory=dict)
    after_last_year_own: float = 0.0
    total_all_years: float = 0.0
    osiedle_raw: str = ""
    osiedla: list[str] = Field(default_factory=list)
    city_wide: bool = False


class MultiyearSubprogram(CamelModel):
    code: str
    name: str
    by_year: dict[str, MultiyearYearAmount] = Field(default_factory=dict)
    after_last_year_own: float = 0.0
    total_all_years: float = 0.0
    tasks: list[MultiyearTask] = Field(default_factory=list)


class MultiyearProgram(CamelModel):
    sector: str
    code: str
    name: str
    by_year: dict[str, MultiyearYearAmount] = Field(default_factory=dict)
    after_last_year_own: float = 0.0
    total_all_years: float = 0.0
    subprograms: list[MultiyearSubprogram] = Field(default_factory=list)
    tasks: list[MultiyearTask] = Field(default_factory=list)


class MultiyearProgramsData(CamelModel):
    years: list[int]
    after_year_label: str
    unit_precision: int = 1000
    programs: list[MultiyearProgram]


# ---------------------------------------------------------------------------
# Root Dataset
# ---------------------------------------------------------------------------


class BudgetDataset(CamelModel):
    meta: BudgetMeta
    summary: BudgetSummary
    revenues: RevenuesData
    expenditures: ExpendituresData
    financing: FinancingData
    capital_projects: CapitalProjectsData
    grants: GrantsData
    districts: DistrictsData
    prev_year_comparison: PrevYearComparisonData
    debt: DebtData
    current_tasks: list[TaskUnit]
    schools: SchoolsData
    capital_tasks: list[CapitalTaskDepartment]
    multiyear_programs: MultiyearProgramsData
