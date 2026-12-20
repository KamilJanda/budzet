import { Fragment, useMemo } from "react";
import { ArrowUpDown, ChevronRight, GraduationCap, Search } from "lucide-react";
import type { BudgetDataset } from "../types/budget";
import { formatPct, formatPlnCompact, formatPlnExact } from "../utils/format";
import {
  matchBySlug,
  slugifyPl,
  type HashRoute,
  type NavigateFn,
} from "../utils/urlState";

type SortKey = "total" | "wages" | "wageShare" | "building" | "name";

interface SchoolsViewProps {
  data: BudgetDataset;
  route: HashRoute;
  navigate: NavigateFn;
}

export function SchoolsView({ data, route, navigate }: SchoolsViewProps) {
  const { schools } = data;
  const query = route.params.get("q") ?? "";
  const rawCat = route.params.get("kategoria") ?? "all";
  const rawSort = route.params.get("sort");
  const sortKey: SortKey =
    rawSort === "wages" || rawSort === "wageShare" || rawSort === "building" || rawSort === "name"
      ? rawSort
      : "total";
  const sortDesc = route.params.get("dir") !== "asc";
  const rawSchool = route.params.get("placowka") ?? route.segments[0];
  const expandedIdx = rawSchool && /^\d+$/.test(rawSchool) ? Number(rawSchool) : null;

  const hasBuilding = schools.columns.some((c) => c.code === "EDU/ZP02");

  const categoryStats = useMemo(() => {
    const map = new Map<string, { count: number; total: number; wages: number }>();
    for (const s of schools.items) {
      const cur = map.get(s.category) ?? { count: 0, total: 0, wages: 0 };
      cur.count += 1;
      cur.total += s.total;
      cur.wages += s.wages;
      map.set(s.category, cur);
    }
    return Array.from(map.entries())
      .map(([name, st]) => ({ name, ...st }))
      .sort((a, b) => b.total - a.total);
  }, [schools.items]);

  const category =
    rawCat === "all"
      ? "all"
      : matchBySlug(categoryStats, rawCat, (c) => c.name)?.name ?? "all";

  const updateUrl = (
    overrides: {
      q?: string;
      category?: string;
      sort?: SortKey;
      desc?: boolean;
      expanded?: number | null;
    },
    replace = false,
  ) => {
    const nextQ = overrides.q !== undefined ? overrides.q : query;
    const nextCat = overrides.category !== undefined ? overrides.category : category;
    const nextSort = overrides.sort ?? sortKey;
    const nextDesc = overrides.desc !== undefined ? overrides.desc : sortDesc;
    const nextExp = overrides.expanded !== undefined ? overrides.expanded : expandedIdx;
    navigate(
      "schools",
      [],
      {
        q: nextQ || null,
        kategoria: nextCat !== "all" ? slugifyPl(nextCat) : null,
        sort: nextSort !== "total" ? nextSort : null,
        dir: !nextDesc ? "asc" : null,
        placowka: nextExp !== null ? nextExp : null,
      },
      { replace },
    );
  };

  const setQuery = (v: string) => updateUrl({ q: v }, true);
  const setCategory = (v: string) => updateUrl({ category: v });
  const setExpandedIdx = (v: number | null) => updateUrl({ expanded: v }, true);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = schools.items.filter((s) => {
      if (category !== "all" && s.category !== category) return false;
      if (!q) return true;
      return s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q);
    });
    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "total") cmp = a.total - b.total;
      else if (sortKey === "wages") cmp = a.wages - b.wages;
      else if (sortKey === "wageShare")
        cmp = (a.total ? a.wages / a.total : 0) - (b.total ? b.wages / b.total : 0);
      else if (sortKey === "building") cmp = (a.values["EDU/ZP02"] ?? 0) - (b.values["EDU/ZP02"] ?? 0);
      else cmp = a.name.localeCompare(b.name, "pl");
      return sortDesc ? -cmp : cmp;
    });
    return list;
  }, [schools.items, query, category, sortKey, sortDesc]);

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) updateUrl({ desc: !sortDesc }, true);
    else updateUrl({ sort: k, desc: k !== "name" }, true);
  };

  return (
    <div className="space-y-4">
      {/* Summary & Category cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setCategory("all")}
          className={`rounded-xl border p-3.5 text-left shadow-xs transition ${
            category === "all"
              ? "border-sky-500 bg-sky-50/60"
              : "border-slate-200/90 bg-white hover:border-slate-300"
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Wszystkie placówki</span>
            <GraduationCap className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-1 text-lg font-bold text-slate-900 font-mono-num">
            {formatPlnCompact(schools.grandTotal)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {schools.items.length} placówek • Płace {formatPct(schools.grandWages, schools.grandTotal)}
          </div>
        </button>

        {categoryStats.slice(0, 7).map((cat) => (
          <button
            key={cat.name}
            type="button"
            onClick={() => setCategory(category === cat.name ? "all" : cat.name)}
            className={`rounded-xl border p-3.5 text-left shadow-xs transition ${
              category === cat.name
                ? "border-sky-500 bg-sky-50/60"
                : "border-slate-200/90 bg-white hover:border-slate-300"
            }`}
          >
            <div className="truncate text-xs font-medium text-slate-600">{cat.name}</div>
            <div className="mt-1 text-base font-bold text-slate-900 font-mono-num">
              {formatPlnCompact(cat.total)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {cat.count} placówek • Płace {formatPct(cat.wages, cat.total)}
            </div>
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Szukaj szkoły, przedszkola, LO, ZSP (np. SP nr 45, Przedszkole nr 12)..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-400 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="text-xs text-slate-500">
            Wyświetlono <strong className="text-slate-900">{filtered.length}</strong> placówek •
            Łącznie{" "}
            <strong className="font-mono-num text-slate-900">
              {formatPlnCompact(filtered.reduce((a, s) => a + s.total, 0))}
            </strong>
          </div>
        </div>

        <div className="max-h-[600px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="py-2.5 pr-3 pl-4 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("name")}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Placówka <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 pr-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("total")}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Budżet bieżący <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 pr-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("wages")}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Wynagrodzenia <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 pr-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("wageShare")}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    % płac <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                {hasBuilding && (<th className="py-2.5 pr-4 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("building")}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Budynek (EDU/ZP02) <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((s) => {
                const isOpen = expandedIdx === s.index;
                const wagePct = s.total > 0 ? (s.wages / s.total) * 100 : 0;
                return (
                  <Fragment key={s.index}>
                    <tr
                      onClick={() => setExpandedIdx(isOpen ? null : s.index)}
                      className="cursor-pointer transition hover:bg-slate-50/90"
                    >
                      <td className="py-2.5 pr-3 pl-4">
                        <div className="flex items-center gap-2">
                          <ChevronRight
                            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition ${
                              isOpen ? "rotate-90" : ""
                            }`}
                          />
                          <div>
                            <div className="font-medium text-slate-900">{s.name}</div>
                            <div className="text-[10.5px] text-slate-400">{s.category}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono-num font-bold text-slate-900">
                        {formatPlnCompact(s.total)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono-num text-indigo-700">
                        {formatPlnCompact(s.wages)}
                      </td>
                      <td className="py-2.5 pr-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full bg-indigo-500"
                              style={{ width: `${Math.min(100, wagePct)}%` }}
                            />
                          </div>
                          <span className="font-mono-num text-slate-700">
                            {formatPct(s.wages, s.total)}
                          </span>
                        </div>
                      </td>
                      {hasBuilding && (<td className="py-2.5 pr-4 text-right font-mono-num text-slate-600">
                        {formatPlnCompact(s.values["EDU/ZP02"] ?? 0)}
                      </td>)}
                    </tr>
                    {isOpen && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={5} className="px-8 py-3">
                          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                            {schools.columns.map((col) => {
                              const val = s.values[col.code] ?? 0;
                              if (val <= 0) return null;
                              return (
                                <div
                                  key={col.code}
                                  className="rounded-lg border border-slate-200 bg-white p-2.5 text-[11px]"
                                >
                                  <div className="font-mono text-[10px] font-semibold text-sky-700">
                                    {col.code}
                                  </div>
                                  <div className="text-slate-600">{col.label}</div>
                                  <div className="mt-1 font-mono-num text-xs font-bold text-slate-900">
                                    {formatPlnExact(val)}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
