# Wrocław Budget Explorer — Specification

## Goal

Build a decoupled two-part solution for exploring the Wrocław municipal budget PDF (currently the 2027 draft budget, 252 pages):

1. **Part 1 — PDF Extractor (`extractor/`)**: A Python CLI (`uv` + `pymupdf` / `pdfplumber`) that parses any future revision of the same budget PDF format without hardcoded page numbers, reconciles extracted sums against every declared total in the document, and writes a single validated JSON dataset (`web/public/data/budget.json`).
2. **Part 2 — Web Visualizer (`web/`)**: A Polish-language static Vite + React + TypeScript web application driven entirely by `budget.json`, featuring interactive Sankey flows and multi-view drill-downs across all major budget annexes.

When the city council publishes a revised budget PDF, re-running a single extractor command regenerates `budget.json` and updates the entire visualization automatically.

---

## Architecture & Repository Layout

```text
.
├── AGENTS.md
├── docs/agents/
├── .scratch/budget-explorer/spec.md
├── extractor/                          # Part 1: Python PDF -> JSON pipeline (uv)
│   ├── pyproject.toml
│   ├── src/budzet_extractor/
│   │   ├── cli.py                      # CLI entrypoint: budzet-extract <pdf> -o <json>
│   │   ├── section_locator.py          # Header-based dynamic page range discovery
│   │   ├── parsers/                    # One focused parser per annex/table format
│   │   │   ├── revenues.py             # Załącznik nr 1 (Dochody)
│   │   │   ├── expenditures.py         # Załącznik nr 2 (Wydatki)
│   │   │   ├── capital_projects.py     # Załącznik nr 3 (Wydatki majątkowe)
│   │   │   ├── grants.py               # Załącznik nr 4 (Dotacje)
│   │   │   ├── districts.py            # Załącznik nr 9 (Rady Osiedli)
│   │   │   ├── financing.py            # Załącznik nr 16 (Przychody i Rozchody)
│   │   │   ├── comparison_prev.py      # Wykonanie 2026 w warunkach porównywalnych
│   │   │   ├── debt.py                 # Stan zobowiązań Miasta
│   │   │   ├── current_tasks.py        # Wykaz zadań bieżących (jednostki + UM)
│   │   │   ├── schools.py              # Wykaz zadań placówek oświatowych (217)
│   │   │   ├── capital_tasks.py        # Wykaz zadań majątkowych (jednostki + UM)
│   │   │   └── multiyear.py            # Wykaz zadań w programach wieloletnich (osiedla)
│   │   ├── validator.py                # Mathematical reconciliation & integrity checks
│   │   └── schema.py                   # Pydantic/dataclass models & JSON serialization
│   └── tests/                          # Unit + integration tests against the real PDF
└── web/                                # Part 2: Static Vite + React + TS app (pnpm)
    ├── public/data/budget.json         # Generated artifact (replaced on PDF update)
    └── src/
        ├── types/budget.ts             # TypeScript types matching JSON schema
        ├── views/                      # Sankey + multi-view explorers
        └── components/                 # Reusable Sankey, drill-down tables, filters
```

---

## Extracted Dataset Scope & Reconciliation Rules

All monetary amounts in JSON are stored in **PLN** (numeric, exact to 2 decimal places / grosze; multi-year program rows originally in `tyś. zł` are converted to PLN by `× 1000` with `unitPrecision: 1000` noted in metadata).

| Section in PDF | Dynamic Header Match | Key Hierarchy | Reconciliation Check |
|---|---|---|---|
| **Załącznik nr 1** (Dochody) | `PLAN DOCHODÓW MIASTA NA \d{4} ROK` | Top category → Sub-group → Line item (`dzial`, `rozdzial`, `paragraf`) + `biezace`/`majatkowe` × `gmina`/`powiat` | Sum of 7 top categories == `DOCHODY OGÓŁEM` (`9 078 060 000,00`); children == parent for every group |
| **Załącznik nr 2** (Wydatki) | `PLAN WYDATKÓW MIASTA NA \d{4} ROK` | `Dział` → `Rozdział` (incl. 10 numbered reserves in `75818`) → `biezace`/`majatkowe` → economic groups (`transfery`, `swiadczenia`, `wynagrodzenia`, `statutowe`, `obsluga_dlugu`, `inwestycje`, `wklady_spolki`) × `gmina`/`powiat` × `wlasne`/`zlecone` | Sum of Działy == `WYDATKI OGÓŁEM` (`10 284 760 000,00`); sum of Rozdziały == Dział; sum of categories == Rozdział |
| **Załącznik nr 16** (Przychody i Rozchody) | `PRZYCHODY I ROZCHODY` | `przychody[]`, `rozchody[]` by paragraf + breakdown notes | `Dochody + (Przychody - Rozchody) == Wydatki` (`9 078 060 000 + 1 206 700 000 == 10 284 760 000`) |
| **Załącznik nr 3** (Wydatki majątkowe) | `PLAN WYDATKÓW MAJĄTKOWYCH MIASTA` | `Dział` → `Rozdział` → Project + funding (`miasto`, `ue`, `panstwo`, `inne`) | Sum of projects == Rozdział == Dział == `WYDATKI RAZEM` (`1 779 095 000,00`) == sum of `WYDATKI MAJĄTKOWE` in Zał. 2 |
| **Załącznik nr 4** (Dotacje) | `ZESTAWIENIE DOTACJI UDZIELANYCH` | `biezace` / `inwestycyjne` → `Dział` → `Rozdział` × (`sektor_publiczny`/`poza_sektorem`) × (`podmiotowe`/`celowe`) | Sum == `RAZEM DOTACJE` (`1 513 321 139,00`) |
| **Załącznik nr 9** (Rady Osiedli) | `ŚRODKI NA ZADANIA REALIZOWANE PRZEZ RADY OSIEDLI` | 48 osiedla + `pozostale` + `program_wspolpracy` | Sum == `RAZEM` (`8 427 364`) |
| **Wykonanie 2026** (YoY) | `Informacja o przewidywanym wykonaniu wydatków za \d{4} rok` | `Dział` → `Rozdział` → `biezace` / `majatkowe` | Sum of Działy == `WYDATKI OGÓŁEM` (`9 542 285 967`, tolerance ±2 zł for PDF integer rounding) |
| **Stan zobowiązań** | `INFORMACJA O STANIE ZOBOWIĄZAŃ MIASTA` | Total debt + EBI / domestic / art. 72 / overdue | Sum of items == `ZOBOWIĄZANIA OGÓŁEM` (`4 231 255 850,38`) |
| **Zadania bieżące** (Jednostki + UM) | `Wykaz zadań bieżących realizowanych przez (jednostki\|komórki)` | `scope` (`jednostki`/`urzad`) → `Departament` → `Jednostka/Komórka` → Task (`code`, `name`, `amount`, `cel`, `opis`) | Sum of tasks == `Razem` per unit/department |
| **Placówki oświatowe** | `WYKAZ ZADAŃ REALIZOWANYCH PRZEZ PLACÓWKI OŚWIATOWE` | 217 schools/preschools with `EDU/01..08`, `EDU/ZP01..03`, `total`, `wages` | Column sums == `RAZEM` row (`2 466 437 739` total, `2 082 190 568` wages) |
| **Zadania majątkowe** (Jednostki + UM) | `Wykaz zadań majątkowych realizowanych przez (jednostki\|komórki)` | `scope` → `Departament` → `Jednostka/Komórka` → Task (`code`, `name`, `amount`) | Sum of tasks == unit subtotal == department subtotal |
| **Programy wieloletnie** | `WYKAZ ZADAŃ UJĘTYCH W PROGRAMACH WIELOLETNICH` | Sector → Program (`WPI/xxx`) → optional Subprogram → Project (`unit`, `osiedla[]`, yearly `2027..2030+` own/other) | Sum of projects == program yearly totals (within ±2 tys. zł rounding) |

---

## JSON Schema (`budget.json`)

```ts
export interface BudgetDataset {
  meta: {
    schemaVersion: "1.0.0";
    city: string;                 // "Wrocław"
    year: number;                 // 2027
    comparisonYear: number;       // 2026
    sourceFile: string;
    extractedAt: string;          // ISO-8601
    pages: number;
    validation: {
      passed: boolean;
      checks: Array<{
        section: string;
        description: string;
        expected: number;
        actual: number;
        diff: number;
        passed: boolean;
      }>;
    };
  };
  summary: {
    revenuesTotal: number;
    revenuesCurrent: number;
    revenuesCapital: number;
    expendituresTotal: number;
    expendituresCurrent: number;
    expendituresCapital: number;
    deficit: number;              // expendituresTotal - revenuesTotal
    inflowsTotal: number;         // przychody
    outflowsTotal: number;        // rozchody
    prevYearExpendituresTotal: number;
    debtTotal: number;
    debtAsOf: string;             // e.g. "2026-09-30"
  };
  revenues: {
    totals: RevenueAmounts;
    categories: RevenueCategory[];
  };
  expenditures: {
    totals: ExpenditureAmounts;
    dzialy: ExpenditureDzial[];
  };
  financing: {
    przychody: FinancingItem[];
    rozchody: FinancingItem[];
    przychodyTotal: number;
    rozchodyTotal: number;
    deficit: number;
  };
  capitalProjects: {
    totals: CapitalFunding;
    dzialy: CapitalDzial[];
  };
  grants: {
    totals: GrantBreakdown;
    biezace: GrantSection;
    inwestycyjne: GrantSection;
  };
  districts: {
    total: number;
    osiedla: Array<{ name: string; dzial: string; rozdzial: string; amount: number }>;
    pozostale: Array<{ name: string; dzial: string; rozdzial: string; amount: number }>;
    programWspolpracy: Array<{ name: string; dzial: string; rozdzial: string; amount: number }>;
  };
  prevYearComparison: {
    year: number;
    total: number;
    currentTotal: number;
    capitalTotal: number;
    dzialy: PrevYearDzial[];
  };
  debt: {
    asOf: string;
    total: number;
    items: Array<{ label: string; amount: number; children?: Array<{ label: string; amount: number }> }>;
  };
  currentTasks: TaskGroup[];      // Jednostki organizacyjne + Komórki UM
  schools: {
    columns: Array<{ code: string; label: string }>;
    items: SchoolRow[];
    totals: Record<string, number> & { total: number; wages: number };
  };
  capitalTasks: CapitalTaskGroup[];
  multiyearPrograms: {
    years: number[];              // [2027, 2028, 2029, 2030]
    unitPrecision: 1000;          // source values in tyś. zł, stored in PLN
    programs: MultiyearProgram[];
  };
}
```

---

## Web Application Views (Polish UI)

Top-level navigation tabs with persistent KPI summary strip (Dochody, Wydatki, Deficyt, Inwestycje, Zmiana r/r vs 2026, Zadłużenie):

1. **Przepływy (Sankey)** — Primary interactive multi-column Sankey diagram (`d3-sankey`):
   - **Left → Center → Right flow**: Źródła dochodów (PIT, CIT, podatki lokalne, opłaty, majątek, usługi, dotacje, fundusze UE + Deficyt netto) → **Budżet Miasta (10,28 mld zł)** → **Wydatki wg Działów** (Oświata, Transport, Gospodarka komunalna, Mieszkalnictwo, Administracja, Pomoc społeczna, Rodzina, Kultura, Sport, Obsługa długu, Bezpieczeństwo, Pozostałe) → optionally 4th column (**Bieżące vs Majątkowe** or **Rodzaj wydatku**: wynagrodzenia / zadania statutowe / transfery / inwestycje / obsługa długu).
   - **Click any node to drill down**:
     - Clicking a Revenue category opens a detail Sankey / breakdown down to sub-groups & `Paragraf` line items.
     - Clicking an Expenditure `Dział` drills into its `Rozdziały` → economic categories (`wynagrodzenia`, `statutowe`, `transfery`, `inwestycje`, etc.) + 2026 YoY delta + linked capital projects.
   - **Filter toggles**: Gmina / Powiat / Razem; Bieżące / Majątkowe / Razem; % of budget vs PLN formatting (`mld` / `mln` / exact `zł`).
2. **Wydatki i porównanie r/r (2026 vs 2027)** — Expandable Dział → Rozdział tree table with search, YoY change (`zł` & `%`), share of budget, Bieżące/Majątkowe split bar, and Gmina/Powiat breakdown.
3. **Inwestycje i Programy Wieloletnie** — Capital spending explorer combining Zał. 3 (funding mix: Miasto / UE / Państwo / Inne with stacked Sankey or bar breakdown) and Multi-year Programs (2027–2030+ timeline + filter by **Osiedle** and implementing unit like `Spółka WI`, `ZDiUM`, `ZIM`, `ZZK`, `ZZM`, `MPK`).
4. **Zadania i Jednostki (Budżet zadaniowy)** — Searchable explorer across all organizational units (`MPK/ZDiUM/ZZK/MOPS/ZZM/...`) and City Hall departments (`Wydziały`/`Biura`) showing both current tasks (with full `Cel` & `Opis` on click) and capital tasks.
5. **Oświata (217 placówek)** — Searchable, sortable table & comparison charts for all 217 preschools, schools, and educational institutions (total budget, wage share %, building & admin costs, category filter: Przedszkola / ZSP / Szkoły Podstawowe / Licea / Zespoły Szkół / Poradnie / MDK).
6. **Osiedla (Rady Osiedli + Inwestycje osiedlowe)** — Unified view per Wrocław **osiedle** combining its direct Rada Osiedla allocation (Zał. 9) with all multi-year capital investments tagged to that osiedle (2027–2030+).

---

## Re-running on a New PDF

```zsh
# 1. Replace or add the updated PDF, then run the extractor:
cd extractor
uv run budzet-extract ../<nowy_budzet>.pdf -o ../web/public/data/budget.json

# 2. The web app automatically renders the updated data (no code edits required):
cd ../web
pnpm dev   # or pnpm build
```
