import { useMemo } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  CalendarRange,
  MapPin,
  Search,
} from "lucide-react";
import type { BudgetDataset, MultiyearTask } from "../types/budget";
import {
  formatPct,
  formatPlnCompact,
  formatPlnExact,
  getDzialColor,
  sourceLabels,
  titleCaseDzial,
} from "../utils/format";
import {
  buildHashUrl,
  matchBySlug,
  slugifyPl,
  type HashRoute,
  type NavigateFn,
} from "../utils/urlState";

type SubTab = "annual" | "multiyear";
type FundingFilter = "all" | "eu" | "state";
type AnnualSortKey = "name" | "dzial" | "cityBudget" | "euFunds" | "stateBudget" | "total";
type MultiyearSortKey = "name" | "unit" | "osiedle" | "after" | "total" | `year:${string}`;

const ANNUAL_SORT_KEYS: ReadonlySet<string> = new Set([
  "name",
  "dzial",
  "cityBudget",
  "euFunds",
  "stateBudget",
  "total",
]);

interface InvestmentsViewProps {
  data: BudgetDataset;
  route: HashRoute;
  navigate: NavigateFn;
}

function SortIcon({ active, desc }: { active: boolean; desc: boolean }) {
  if (!active) return <ArrowUpDown className="h-3 w-3 opacity-50" />;
  return desc ? (
    <ArrowDown className="h-3 w-3 text-sky-600" />
  ) : (
    <ArrowUp className="h-3 w-3 text-sky-600" />
  );
}

export function InvestmentsView({ data, route, navigate }: InvestmentsViewProps) {
  const rawTryb = route.params.get("tryb") ?? route.segments[0];
  const subTab: SubTab =
    rawTryb === "wieloletnie" || rawTryb === "multiyear" ? "multiyear" : "annual";
  const query = route.params.get("q") ?? "";
  const rawZrodlo = route.params.get("zrodlo");
  const fundingFilter: FundingFilter =
    rawZrodlo === "eu" || rawZrodlo === "state" ? rawZrodlo : "all";
  const rawUnit = route.params.get("jednostka") ?? "all";
  const rawSector = route.params.get("sektor") ?? "all";
  const rawOsiedle = route.params.get("osiedle") ?? "all";

  const rawSort = route.params.get("sort");
  const validYearSet = useMemo(
    () => new Set(data.multiyearPrograms.years.map(String)),
    [data.multiyearPrograms.years],
  );

  const annualSortKey: AnnualSortKey =
    subTab === "annual" && rawSort && ANNUAL_SORT_KEYS.has(rawSort)
      ? (rawSort as AnnualSortKey)
      : "total";

  const multiyearSortKey = useMemo<MultiyearSortKey>(() => {
    if (subTab !== "multiyear" || !rawSort) return "total";
    if (
      rawSort === "name" ||
      rawSort === "unit" ||
      rawSort === "osiedle" ||
      rawSort === "after" ||
      rawSort === "total"
    ) {
      return rawSort;
    }
    if (validYearSet.has(rawSort)) return `year:${rawSort}`;
    if (rawSort.startsWith("year:") && validYearSet.has(rawSort.slice(5))) {
      return rawSort as `year:${string}`;
    }
    return "total";
  }, [subTab, rawSort, validYearSet]);

  const sortDesc = route.params.get("dir") !== "asc";

  // Flatten Zał. 3 projects
  const annualProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data.capitalProjects.dzialy.flatMap((d) =>
      d.rozdzialy.flatMap((r) =>
        r.projects.map((p) => ({
          dzialCode: d.code,
          dzialName: titleCaseDzial(d.name),
          rozdzialCode: r.code,
          rozdzialName: r.name,
          ...p,
        })),
      ),
    );
    const filtered = list.filter((p) => {
      if (fundingFilter === "eu" && p.funding.euFunds <= 0) return false;
      if (fundingFilter === "state" && p.funding.stateBudget <= 0) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.dzialName.toLowerCase().includes(q) ||
        p.rozdzialName.toLowerCase().includes(q) ||
        p.dzialCode.includes(q)
      );
    });
    filtered.sort((a, b) => {
      let cmp = 0;
      if (annualSortKey === "name") cmp = a.name.localeCompare(b.name, "pl");
      else if (annualSortKey === "dzial")
        cmp = `${a.dzialCode}-${a.rozdzialCode}`.localeCompare(`${b.dzialCode}-${b.rozdzialCode}`);
      else if (annualSortKey === "cityBudget") cmp = a.funding.cityBudget - b.funding.cityBudget;
      else if (annualSortKey === "euFunds") cmp = a.funding.euFunds - b.funding.euFunds;
      else if (annualSortKey === "stateBudget") cmp = a.funding.stateBudget - b.funding.stateBudget;
      else cmp = a.funding.total - b.funding.total;
      if (cmp === 0) cmp = b.funding.total - a.funding.total;
      return sortDesc ? -cmp : cmp;
    });
    return filtered;
  }, [data.capitalProjects.dzialy, query, fundingFilter, annualSortKey, sortDesc]);

  // Flatten Multiyear tasks with program metadata
  const allMultiyearTasks = useMemo(() => {
    const out: Array<
      MultiyearTask & { programCode: string; programName: string; sector: string; subprogram?: string }
    > = [];
    for (const p of data.multiyearPrograms.programs) {
      for (const t of p.tasks) {
        out.push({ ...t, programCode: p.code, programName: p.name, sector: p.sector });
      }
      for (const s of p.subprograms) {
        for (const t of s.tasks) {
          out.push({
            ...t,
            programCode: p.code,
            programName: p.name,
            sector: p.sector,
            subprogram: s.name,
          });
        }
      }
    }
    return out;
  }, [data.multiyearPrograms.programs]);

  const multiyearFilters = useMemo(() => {
    const units = Array.from(new Set(allMultiyearTasks.map((t) => t.unit).filter(Boolean))).sort();
    const sectors = Array.from(new Set(allMultiyearTasks.map((t) => t.sector).filter(Boolean))).sort();
    const osiedla = Array.from(new Set(allMultiyearTasks.flatMap((t) => t.osiedla))).sort((a, b) =>
      a.localeCompare(b, "pl"),
    );
    return { units, sectors, osiedla };
  }, [allMultiyearTasks]);

  const selectedUnit =
    rawUnit === "all"
      ? "all"
      : matchBySlug(multiyearFilters.units, rawUnit, (x) => x) ?? "all";
  const selectedSector =
    rawSector === "all"
      ? "all"
      : matchBySlug(multiyearFilters.sectors, rawSector, (x) => x) ?? "all";
  const selectedOsiedle =
    rawOsiedle === "all"
      ? "all"
      : matchBySlug(multiyearFilters.osiedla, rawOsiedle, (x) => x) ?? "all";

  const updateUrl = (
    overrides: {
      subTab?: SubTab;
      query?: string;
      fundingFilter?: FundingFilter;
      unit?: string;
      sector?: string;
      osiedle?: string;
      sort?: string | null;
      desc?: boolean;
    },
    replace = false,
  ) => {
    const nextTab = overrides.subTab ?? subTab;
    const nextQ = overrides.query !== undefined ? overrides.query : query;
    const nextFund = overrides.fundingFilter ?? fundingFilter;
    const nextUnit = overrides.unit ?? selectedUnit;
    const nextSector = overrides.sector ?? selectedSector;
    const nextOs = overrides.osiedle ?? selectedOsiedle;
    const tabChanged = overrides.subTab !== undefined && overrides.subTab !== subTab;
    const currentSortStr =
      subTab === "annual"
        ? annualSortKey
        : multiyearSortKey.startsWith("year:")
          ? multiyearSortKey.slice(5)
          : multiyearSortKey;
    const nextSort =
      overrides.sort !== undefined ? overrides.sort : tabChanged ? "total" : currentSortStr;
    const nextDesc =
      overrides.desc !== undefined ? overrides.desc : tabChanged ? true : sortDesc;
    navigate(
      "investments",
      [],
      {
        tryb: nextTab === "multiyear" ? "wieloletnie" : null,
        q: nextQ || null,
        zrodlo: nextTab === "annual" && nextFund !== "all" ? nextFund : null,
        jednostka: nextTab === "multiyear" && nextUnit !== "all" ? nextUnit : null,
        sektor: nextTab === "multiyear" && nextSector !== "all" ? slugifyPl(nextSector) : null,
        osiedle: nextTab === "multiyear" && nextOs !== "all" ? slugifyPl(nextOs) : null,
        sort: nextSort && nextSort !== "total" ? nextSort : null,
        dir: !nextDesc ? "asc" : null,
      },
      { replace },
    );
  };

  const setSubTab = (v: SubTab) => updateUrl({ subTab: v });
  const setQuery = (v: string) => updateUrl({ query: v }, true);
  const setFundingFilter = (v: FundingFilter) => updateUrl({ fundingFilter: v }, true);
  const setSelectedUnit = (v: string) => updateUrl({ unit: v });
  const setSelectedSector = (v: string) => updateUrl({ sector: v });
  const setSelectedOsiedle = (v: string) => updateUrl({ osiedle: v });

  const toggleAnnualSort = (key: AnnualSortKey) => {
    if (annualSortKey === key) {
      updateUrl({ sort: key, desc: !sortDesc }, true);
    } else {
      const defaultDesc = key !== "name" && key !== "dzial";
      updateUrl({ sort: key, desc: defaultDesc }, true);
    }
  };

  const toggleMultiyearSort = (key: MultiyearSortKey) => {
    const paramKey = key.startsWith("year:") ? key.slice(5) : key;
    if (multiyearSortKey === key) {
      updateUrl({ sort: paramKey, desc: !sortDesc }, true);
    } else {
      const defaultDesc = key !== "name" && key !== "unit" && key !== "osiedle";
      updateUrl({ sort: paramKey, desc: defaultDesc }, true);
    }
  };

  const filteredMultiyear = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = allMultiyearTasks.filter((t) => {
      if (selectedUnit !== "all" && t.unit !== selectedUnit) return false;
      if (selectedSector !== "all" && t.sector !== selectedSector) return false;
      if (selectedOsiedle !== "all" && !t.osiedla.includes(selectedOsiedle)) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.programCode.toLowerCase().includes(q) ||
        t.programName.toLowerCase().includes(q) ||
        t.unit.toLowerCase().includes(q) ||
        t.osiedla.some((o) => o.toLowerCase().includes(q))
      );
    });
    const yearAmount = (t: MultiyearTask, yr: string) => {
      const c = t.byYear[yr];
      return c ? c.own + c.other : 0;
    };
    const osiedleSortLabel = (t: MultiyearTask) =>
      t.osiedla.length > 0 ? t.osiedla.join(", ") : t.cityWide ? "zzz_ogolnomiejskie" : "zzzz";

    list.sort((a, b) => {
      let cmp = 0;
      if (multiyearSortKey === "name") cmp = a.name.localeCompare(b.name, "pl");
      else if (multiyearSortKey === "unit") cmp = (a.unit || "zzz").localeCompare(b.unit || "zzz", "pl");
      else if (multiyearSortKey === "osiedle")
        cmp = osiedleSortLabel(a).localeCompare(osiedleSortLabel(b), "pl");
      else if (multiyearSortKey === "after") cmp = a.afterLastYearOwn - b.afterLastYearOwn;
      else if (multiyearSortKey.startsWith("year:")) {
        const yr = multiyearSortKey.slice(5);
        cmp = yearAmount(a, yr) - yearAmount(b, yr);
      } else {
        cmp = a.totalAllYears - b.totalAllYears;
      }
      if (cmp === 0) cmp = b.totalAllYears - a.totalAllYears;
      return sortDesc ? -cmp : cmp;
    });
    return list;
  }, [allMultiyearTasks, query, selectedUnit, selectedSector, selectedOsiedle, multiyearSortKey, sortDesc]);

  // Yearly totals bar chart for filtered multiyear tasks
  const yearlyChart = useMemo(() => {
    const years = data.multiyearPrograms.years.map(String);
    const cols = years.map((yr) => {
      let own = 0;
      let other = 0;
      for (const t of filteredMultiyear) {
        const entry = t.byYear[yr];
        if (entry) {
          own += entry.own;
          other += entry.other;
        }
      }
      return { label: yr, own, other, total: own + other };
    });
    const afterTotal = filteredMultiyear.reduce((a, t) => a + t.afterLastYearOwn, 0);
    cols.push({
      label: data.multiyearPrograms.afterYearLabel,
      own: afterTotal,
      other: 0,
      total: afterTotal,
    });
    const maxVal = Math.max(...cols.map((c) => c.total), 1);
    return { cols, maxVal };
  }, [filteredMultiyear, data.multiyearPrograms]);

  const capTotals = data.capitalProjects.totals;
  const hasFunding =
    capTotals.cityBudget + capTotals.euFunds + capTotals.stateBudget + capTotals.otherSources > 0;

  return (
    <div className="space-y-4">
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          <button
            type="button"
            onClick={() => setSubTab("annual")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              subTab === "annual"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            Plan {data.meta.year} ({sourceLabels(data.meta.city).capital} • {formatPlnCompact(capTotals.total)})
          </button>
          {data.multiyearPrograms.years.length > 0 && (
          <button
            type="button"
            onClick={() => setSubTab("multiyear")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              subTab === "multiyear"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <CalendarRange className="h-3.5 w-3.5" />
            Programy wieloletnie ({data.multiyearPrograms.years[0]}–
            {data.multiyearPrograms.years[data.multiyearPrograms.years.length - 1]}+ •{" "}
            {allMultiyearTasks.length} zadań)
          </button>
          )}
        </div>
      </div>

      {subTab === "annual" ? (
        <>
          {/* Funding Mix Card */}
          {hasFunding && (
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Źródła finansowania wydatków majątkowych w {data.meta.year} r.
              </h3>
              <span className="font-mono-num text-sm font-bold text-slate-900">
                {formatPlnExact(capTotals.total)}
              </span>
            </div>

            <div className="mt-3 flex h-4 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="bg-emerald-600"
                style={{ width: `${(capTotals.cityBudget / capTotals.total) * 100}%` }}
                title={`Budżet Miasta: ${formatPlnCompact(capTotals.cityBudget)}`}
              />
              <div
                className="bg-blue-600"
                style={{ width: `${(capTotals.euFunds / capTotals.total) * 100}%` }}
                title={`Fundusze Europejskie: ${formatPlnCompact(capTotals.euFunds)}`}
              />
              <div
                className="bg-amber-500"
                style={{ width: `${(capTotals.stateBudget / capTotals.total) * 100}%` }}
                title={`Budżet Państwa: ${formatPlnCompact(capTotals.stateBudget)}`}
              />
              <div
                className="bg-purple-500"
                style={{ width: `${(capTotals.otherSources / capTotals.total) * 100}%` }}
                title={`Inne źródła: ${formatPlnCompact(capTotals.otherSources)}`}
              />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              {[
                { label: "Budżet Miasta", val: capTotals.cityBudget, dot: "bg-emerald-600" },
                { label: "Fundusze Europejskie", val: capTotals.euFunds, dot: "bg-blue-600" },
                { label: "Budżet Państwa", val: capTotals.stateBudget, dot: "bg-amber-500" },
                { label: "Inne źródła", val: capTotals.otherSources, dot: "bg-purple-500" },
              ].map((s) => (
                <div key={s.label} className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${s.dot}`} />
                  <div>
                    <div className="text-slate-500">{s.label}</div>
                    <div className="font-mono-num font-semibold text-slate-900">
                      {formatPlnCompact(s.val)} ({formatPct(s.val, capTotals.total)})
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          )}

          {/* Search & Table */}
          <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <div className="relative w-full max-w-md">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Szukaj inwestycji (np. tramwaj, szkoła, most, MPK, ZZK)..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-400 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                {hasFunding && (
                  [
                    ["all", "Wszystkie"],
                    ["eu", "Z funduszami UE"],
                    ["state", "Z budżetu Państwa"],
                  ] as const
                ).map(([v, lbl]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setFundingFilter(v)}
                    className={`rounded-lg border px-2.5 py-1 font-medium transition ${
                      fundingFilter === v
                        ? "border-sky-500 bg-sky-50 text-sky-700"
                        : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
                <span className="ml-2 text-slate-400">
                  {annualProjects.length} zadań (
                  {formatPlnCompact(annualProjects.reduce((a, p) => a + p.funding.total, 0))})
                </span>
              </div>
            </div>

            <div className="max-h-[600px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th className="py-2.5 pr-3 pl-4 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleAnnualSort("name")}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                          annualSortKey === "name" ? "font-semibold text-slate-900" : ""
                        }`}
                      >
                        Zadanie inwestycyjne
                        <SortIcon active={annualSortKey === "name"} desc={sortDesc} />
                      </button>
                    </th>
                    <th className="py-2.5 pr-3 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleAnnualSort("dzial")}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                          annualSortKey === "dzial" ? "font-semibold text-slate-900" : ""
                        }`}
                      >
                        Dział
                        <SortIcon active={annualSortKey === "dzial"} desc={sortDesc} />
                      </button>
                    </th>
                    {hasFunding && (<th className="py-2.5 pr-3 text-right font-medium">
                      <button
                        type="button"
                        onClick={() => toggleAnnualSort("cityBudget")}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                          annualSortKey === "cityBudget" ? "font-semibold text-slate-900" : ""
                        }`}
                      >
                        Budżet Miasta
                        <SortIcon active={annualSortKey === "cityBudget"} desc={sortDesc} />
                      </button>
                    </th>)}
                    {hasFunding && (<th className="py-2.5 pr-3 text-right font-medium">
                      <button
                        type="button"
                        onClick={() => toggleAnnualSort("euFunds")}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                          annualSortKey === "euFunds" ? "font-semibold text-slate-900" : ""
                        }`}
                      >
                        Środki UE
                        <SortIcon active={annualSortKey === "euFunds"} desc={sortDesc} />
                      </button>
                    </th>)}
                    {hasFunding && (<th className="py-2.5 pr-3 text-right font-medium">
                      <button
                        type="button"
                        onClick={() => toggleAnnualSort("stateBudget")}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                          annualSortKey === "stateBudget" ? "font-semibold text-slate-900" : ""
                        }`}
                      >
                        Budżet Państwa
                        <SortIcon active={annualSortKey === "stateBudget"} desc={sortDesc} />
                      </button>
                    </th>)}
                    <th className="py-2.5 pr-4 text-right font-medium">
                      <button
                        type="button"
                        onClick={() => toggleAnnualSort("total")}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                          annualSortKey === "total" ? "font-semibold text-slate-900" : ""
                        }`}
                      >
                        Ogółem
                        <SortIcon active={annualSortKey === "total"} desc={sortDesc} />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {annualProjects.map((p, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/80">
                      <td className="py-2.5 pr-3 pl-4">
                        <div className="font-medium text-slate-900">{p.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {p.rozdzialCode} • {p.rozdzialName}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium text-slate-700"
                          style={{ backgroundColor: `${getDzialColor(p.dzialCode)}18` }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: getDzialColor(p.dzialCode) }}
                          />
                          {p.dzialCode}
                        </span>
                      </td>
                      {hasFunding && (<td className="py-2.5 pr-3 text-right font-mono-num text-slate-600">
                        {p.funding.cityBudget > 0 ? formatPlnCompact(p.funding.cityBudget) : "—"}
                      </td>)}
                      {hasFunding && (<td className="py-2.5 pr-3 text-right font-mono-num text-blue-700">
                        {p.funding.euFunds > 0 ? formatPlnCompact(p.funding.euFunds) : "—"}
                      </td>)}
                      {hasFunding && (<td className="py-2.5 pr-3 text-right font-mono-num text-amber-700">
                        {p.funding.stateBudget > 0 ? formatPlnCompact(p.funding.stateBudget) : "—"}
                      </td>)}
                      <td className="py-2.5 pr-4 text-right font-mono-num font-bold text-slate-900">
                        {formatPlnCompact(p.funding.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Multiyear timeline + filters */}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs lg:col-span-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Harmonogram nakładów wieloletnich (wybrane zadania:{" "}
                  {formatPlnCompact(filteredMultiyear.reduce((a, t) => a + t.totalAllYears, 0))})
                </h3>
                <div className="flex items-center gap-3 text-[11px] text-slate-500">
                  <span className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600" /> Środki własne
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-xs bg-sky-500" /> Środki pozostałe (UE / BP)
                  </span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-5 items-end gap-3 h-44 pt-4">
                {yearlyChart.cols.map((c) => {
                  const totalPct = (c.total / yearlyChart.maxVal) * 100;
                  const ownPct = c.total > 0 ? (c.own / c.total) * 100 : 100;
                  return (
                    <div key={c.label} className="flex h-full flex-col items-center justify-end gap-1.5">
                      <div className="text-[11px] font-bold text-slate-700 font-mono-num">
                        {formatPlnCompact(c.total)}
                      </div>
                      <div
                        className="flex w-full max-w-20 flex-col justify-end overflow-hidden rounded-t-lg bg-slate-100 transition-all"
                        style={{ height: `${Math.max(4, totalPct)}%` }}
                      >
                        {c.other > 0 && (
                          <div
                            className="w-full bg-sky-500"
                            style={{ height: `${100 - ownPct}%` }}
                            title={`Środki pozostałe: ${formatPlnCompact(c.other)}`}
                          />
                        )}
                        <div
                          className="w-full bg-emerald-600"
                          style={{ height: `${ownPct}%` }}
                          title={`Środki własne: ${formatPlnCompact(c.own)}`}
                        />
                      </div>
                      <div className="text-xs font-semibold text-slate-600">{c.label}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
              <h3 className="text-sm font-semibold text-slate-900">Filtry programów wieloletnich</h3>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">Szukaj</label>
                <div className="relative mt-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Nazwa, WPI/..., ulica..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-2.5 pl-8 text-xs focus:border-sky-400 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">Sektor</label>
                <select
                  value={selectedSector}
                  onChange={(e) => setSelectedSector(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                >
                  <option value="all">Wszystkie sektory ({multiyearFilters.sectors.length})</option>
                  {multiyearFilters.sectors.map((s) => (
                    <option key={s} value={s}>
                      {titleCaseDzial(s)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">
                  Jednostka realizująca
                </label>
                <select
                  value={selectedUnit}
                  onChange={(e) => setSelectedUnit(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                >
                  <option value="all">Wszystkie jednostki ({multiyearFilters.units.length})</option>
                  {multiyearFilters.units.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">Osiedle</label>
                <select
                  value={selectedOsiedle}
                  onChange={(e) => setSelectedOsiedle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                >
                  <option value="all">Wszystkie osiedla ({multiyearFilters.osiedla.length})</option>
                  {multiyearFilters.osiedla.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Multiyear Tasks Table */}
          <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-medium text-slate-500">
              Wyświetlono <strong className="text-slate-900">{filteredMultiyear.length}</strong>{" "}
              zadań (wartości w PDF podane w tys. zł, przeliczone na pełne PLN)
            </div>
            <div className="max-h-[580px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th className="py-2.5 pr-3 pl-4 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleMultiyearSort("name")}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                          multiyearSortKey === "name" ? "font-semibold text-slate-900" : ""
                        }`}
                      >
                        Zadanie / Program
                        <SortIcon active={multiyearSortKey === "name"} desc={sortDesc} />
                      </button>
                    </th>
                    <th className="py-2.5 pr-3 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleMultiyearSort("unit")}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                          multiyearSortKey === "unit" ? "font-semibold text-slate-900" : ""
                        }`}
                      >
                        Jednostka
                        <SortIcon active={multiyearSortKey === "unit"} desc={sortDesc} />
                      </button>
                    </th>
                    <th className="py-2.5 pr-3 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleMultiyearSort("osiedle")}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                          multiyearSortKey === "osiedle" ? "font-semibold text-slate-900" : ""
                        }`}
                      >
                        Osiedle
                        <SortIcon active={multiyearSortKey === "osiedle"} desc={sortDesc} />
                      </button>
                    </th>
                    {data.multiyearPrograms.years.map((yr) => {
                      const yKey: MultiyearSortKey = `year:${yr}`;
                      return (
                        <th key={yr} className="py-2.5 pr-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleMultiyearSort(yKey)}
                            className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                              multiyearSortKey === yKey ? "font-semibold text-slate-900" : ""
                            }`}
                          >
                            {yr}
                            <SortIcon active={multiyearSortKey === yKey} desc={sortDesc} />
                          </button>
                        </th>
                      );
                    })}
                    <th className="py-2.5 pr-2 text-right font-medium whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleMultiyearSort("after")}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                          multiyearSortKey === "after" ? "font-semibold text-slate-900" : ""
                        }`}
                      >
                        {data.multiyearPrograms.afterYearLabel}
                        <SortIcon active={multiyearSortKey === "after"} desc={sortDesc} />
                      </button>
                    </th>
                    <th className="py-2.5 pr-4 text-right font-medium whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleMultiyearSort("total")}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                          multiyearSortKey === "total" ? "font-semibold text-slate-900" : ""
                        }`}
                      >
                        Razem
                        <SortIcon active={multiyearSortKey === "total"} desc={sortDesc} />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMultiyear.map((t, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/80">
                      <td className="py-2.5 pr-3 pl-4 max-w-md">
                        <div className="font-medium text-slate-900">{t.name}</div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          <span className="font-mono font-semibold text-slate-500">
                            {t.programCode}
                          </span>{" "}
                          • {t.programName}
                          {t.subprogram ? ` › ${t.subprogram}` : ""}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap font-medium text-slate-700">
                        {t.unit || "—"}
                      </td>
                      <td className="py-2.5 pr-3">
                        {t.osiedla.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {t.osiedla.map((o) => (
                              <a
                                key={o}
                                href={buildHashUrl("districts", [slugifyPl(o)])}
                                onClick={(e) => {
                                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)
                                    return;
                                  e.preventDefault();
                                  navigate("districts", [slugifyPl(o)]);
                                }}
                                title={`Przejdź do widoku osiedla ${o}`}
                                className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 transition hover:bg-emerald-100 hover:text-emerald-900"
                              >
                                <MapPin className="h-2.5 w-2.5" />
                                {o}
                              </a>
                            ))}
                          </div>
                        ) : t.cityWide ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] text-slate-500">
                            Ogólnomiejskie
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      {data.multiyearPrograms.years.map((yr) => {
                        const cell = t.byYear[String(yr)];
                        const v = cell ? cell.own + cell.other : 0;
                        return (
                          <td
                            key={yr}
                            className="py-2.5 pr-2 text-right font-mono-num text-slate-600"
                          >
                            {v > 0 ? formatPlnCompact(v) : "—"}
                          </td>
                        );
                      })}
                      <td className="py-2.5 pr-2 text-right font-mono-num text-slate-500">
                        {t.afterLastYearOwn > 0 ? formatPlnCompact(t.afterLastYearOwn) : "—"}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono-num font-bold text-slate-900">
                        {formatPlnCompact(t.totalAllYears)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
