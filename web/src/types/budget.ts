export interface ValidationCheck {
  section: string;
  description: string;
  expected: number;
  actual: number;
  diff: number;
  tolerance: number;
  passed: boolean;
}

export interface ValidationReport {
  passed: boolean;
  checks: ValidationCheck[];
}

export interface BudgetMeta {
  schemaVersion: string;
  city: string;
  year: number;
  comparisonYear: number | null;
  sourceFile: string;
  sourceUrl?: string | null;
  extractedAt: string;
  pages: number;
  validation: ValidationReport;
}

export interface BudgetSummary {
  revenuesTotal: number;
  revenuesCurrent: number;
  revenuesCapital: number;
  expendituresTotal: number;
  expendituresCurrent: number;
  expendituresCapital: number;
  deficit: number;
  inflowsTotal: number;
  outflowsTotal: number;
  prevYearExpendituresTotal: number;
  debtTotal: number;
  debtAsOf: string;
}

export interface RevenueAmounts {
  total: number;
  currentGmina: number;
  currentPowiat: number;
  capitalGmina: number;
  capitalPowiat: number;
}

export interface RevenueLineItem {
  name: string;
  dzial: string | null;
  rozdzial: string | null;
  paragraf: string | null;
  amounts: RevenueAmounts;
  details: RevenueLineItem[];
}

export interface RevenueSubgroup {
  name: string;
  amounts: RevenueAmounts;
  items: RevenueLineItem[];
}

export interface RevenueCategory {
  id: string;
  name: string;
  amounts: RevenueAmounts;
  subgroups: RevenueSubgroup[];
  items: RevenueLineItem[];
}

export interface RevenuesData {
  totals: RevenueAmounts;
  currentTotal: number;
  capitalTotal: number;
  categories: RevenueCategory[];
}

export interface ExpenditureAmounts {
  total: number;
  gminaOwn: number;
  gminaDelegated: number;
  powiatOwn: number;
  powiatDelegated: number;
}

export interface ExpenditureCategoryItem {
  kind: "current" | "capital";
  group: string;
  label: string;
  amounts: ExpenditureAmounts;
  children: ExpenditureCategoryItem[];
}

export interface ExpenditureReserveItem {
  index: number;
  name: string;
  amounts: ExpenditureAmounts;
  currentTotal: number;
  capitalTotal: number;
  categories: ExpenditureCategoryItem[];
}

export interface ExpenditureRozdzial {
  code: string;
  name: string;
  amounts: ExpenditureAmounts;
  currentAmounts: ExpenditureAmounts;
  capitalAmounts: ExpenditureAmounts;
  categories: ExpenditureCategoryItem[];
  reserves: ExpenditureReserveItem[];
}

export interface ExpenditureDzial {
  code: string;
  name: string;
  amounts: ExpenditureAmounts;
  currentAmounts: ExpenditureAmounts;
  capitalAmounts: ExpenditureAmounts;
  rozdzialy: ExpenditureRozdzial[];
}

export interface ExpendituresData {
  totals: ExpenditureAmounts;
  currentTotals: ExpenditureAmounts;
  capitalTotals: ExpenditureAmounts;
  economicGroups: Record<string, ExpenditureAmounts>;
  dzialy: ExpenditureDzial[];
}

export interface FinancingNote {
  label: string;
  amount: number;
}

export interface FinancingItem {
  paragraf: string;
  name: string;
  amount: number;
}

export interface FinancingData {
  przychody: FinancingItem[];
  rozchody: FinancingItem[];
  przychodyNotes: FinancingNote[];
  rozchodyNotes: FinancingNote[];
  przychodyTotal: number;
  rozchodyTotal: number;
  deficit: number;
}

export interface CapitalFunding {
  total: number;
  cityBudget: number;
  euFunds: number;
  stateBudget: number;
  otherSources: number;
}

export interface CapitalProjectItem {
  name: string;
  funding: CapitalFunding;
}

export interface CapitalRozdzial {
  code: string;
  name: string;
  funding: CapitalFunding;
  projects: CapitalProjectItem[];
}

export interface CapitalDzial {
  code: string;
  name: string;
  funding: CapitalFunding;
  rozdzialy: CapitalRozdzial[];
}

export interface CapitalProjectsData {
  totals: CapitalFunding;
  dzialy: CapitalDzial[];
}

export interface GrantBreakdown {
  total: number;
  publicPodmiotowe: number;
  publicCelowe: number;
  nonPublicPodmiotowe: number;
  nonPublicCelowe: number;
}

export interface GrantRozdzial {
  code: string;
  name: string;
  amounts: GrantBreakdown;
}

export interface GrantDzial {
  code: string;
  name: string;
  amounts: GrantBreakdown;
  rozdzialy: GrantRozdzial[];
}

export interface GrantSection {
  totals: GrantBreakdown;
  dzialy: GrantDzial[];
}

export interface GrantsData {
  totals: GrantBreakdown;
  biezace: GrantSection;
  inwestycyjne: GrantSection;
}

export interface DistrictItem {
  name: string;
  dzial: string;
  rozdzial: string;
  amount: number;
}

export interface DistrictsData {
  total: number;
  osiedlaTotal: number;
  osiedla: DistrictItem[];
  pozostale: DistrictItem[];
  programWspolpracy: DistrictItem[];
}

export interface PrevYearRozdzial {
  code: string;
  name: string;
  total: number;
  current: number;
  capital: number;
}

export interface PrevYearDzial {
  code: string;
  name: string;
  total: number;
  current: number;
  capital: number;
  rozdzialy: PrevYearRozdzial[];
}

export interface PrevYearComparisonData {
  year: number;
  basisLabel?: string | null;
  total: number;
  currentTotal: number;
  capitalTotal: number;
  dzialy: PrevYearDzial[];
}

export interface DebtSubItem {
  label: string;
  amount: number;
}

export interface DebtItem {
  label: string;
  amount: number;
  children: DebtSubItem[];
}

export interface DebtData {
  asOf: string;
  asOfLabel: string;
  total: number;
  items: DebtItem[];
  footnote: string | null;
}

export interface CurrentTask {
  index: number;
  code: string;
  name: string;
  amount: number;
  cel: string;
  opis: string;
}

export interface TaskUnit {
  scope: "jednostki" | "urzad";
  department: string;
  unit: string;
  declaredTotal: number | null;
  computedTotal: number;
  tasks: CurrentTask[];
}

export interface SchoolColumn {
  code: string;
  label: string;
}

export interface SchoolRow {
  index: number;
  name: string;
  category: string;
  values: Record<string, number>;
  total: number;
  wages: number;
}

export interface SchoolsData {
  columns: SchoolColumn[];
  items: SchoolRow[];
  totals: Record<string, number>;
  grandTotal: number;
  grandWages: number;
}

export interface CapitalTaskItem {
  index: number;
  code: string;
  name: string;
  amount: number;
}

export interface CapitalTaskUnit {
  scope: "jednostki" | "urzad";
  department: string;
  unit: string;
  declaredTotal: number;
  tasks: CapitalTaskItem[];
}

export interface CapitalTaskDepartment {
  scope: "jednostki" | "urzad";
  department: string;
  declaredTotal: number;
  units: CapitalTaskUnit[];
}

export interface MultiyearYearAmount {
  own: number;
  other: number;
}

export interface MultiyearTask {
  index: string;
  name: string;
  unit: string;
  byYear: Record<string, MultiyearYearAmount>;
  afterLastYearOwn: number;
  totalAllYears: number;
  osiedleRaw: string;
  osiedla: string[];
  cityWide: boolean;
}

export interface MultiyearSubprogram {
  code: string;
  name: string;
  byYear: Record<string, MultiyearYearAmount>;
  afterLastYearOwn: number;
  totalAllYears: number;
  tasks: MultiyearTask[];
}

export interface MultiyearProgram {
  sector: string;
  code: string;
  name: string;
  byYear: Record<string, MultiyearYearAmount>;
  afterLastYearOwn: number;
  totalAllYears: number;
  subprograms: MultiyearSubprogram[];
  tasks: MultiyearTask[];
}

export interface MultiyearProgramsData {
  years: number[];
  afterYearLabel: string;
  unitPrecision: number;
  programs: MultiyearProgram[];
}

export interface BudgetDataset {
  meta: BudgetMeta;
  summary: BudgetSummary;
  revenues: RevenuesData;
  expenditures: ExpendituresData;
  financing: FinancingData;
  capitalProjects: CapitalProjectsData;
  grants: GrantsData;
  districts: DistrictsData;
  prevYearComparison: PrevYearComparisonData;
  debt: DebtData;
  currentTasks: TaskUnit[];
  schools: SchoolsData;
  capitalTasks: CapitalTaskDepartment[];
  multiyearPrograms: MultiyearProgramsData;
}
