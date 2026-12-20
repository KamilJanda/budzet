import { useMemo, useState } from "react";
import { Building, ChevronDown, ChevronRight, HandCoins, Landmark, Search } from "lucide-react";
import type { BudgetDataset } from "../types/budget";
import { CopyLinkButton } from "../components/CopyLinkButton";
import { formatPct, formatPlnCompact, formatPlnExact, sourceLabels, titleCaseDzial } from "../utils/format";
import {
  buildFullShareUrl,
  matchBySlug,
  slugifyPl,
  type HashRoute,
  type NavigateFn,
} from "../utils/urlState";

type SubMode = "current" | "capital" | "grants";

interface TasksViewProps {
  data: BudgetDataset;
  route: HashRoute;
  navigate: NavigateFn;
}

export function TasksView({ data, route, navigate }: TasksViewProps) {
  const rawTryb = route.params.get("tryb") ?? route.segments[0];
  const mode: SubMode =
    rawTryb === "majatkowe" || rawTryb === "capital"
      ? "capital"
      : rawTryb === "dotacje" || rawTryb === "grants"
        ? "grants"
        : "current";
  const rawZakres = route.params.get("zakres");
  const scopeFilter: "all" | "jednostki" | "urzad" =
    rawZakres === "jednostki" || rawZakres === "urzad" ? rawZakres : "all";
  const query = route.params.get("q") ?? "";
  const rawUnitParam = route.params.get("jednostka") ?? (mode === "current" ? route.segments[1] : undefined);
  const [expandedTaskKey, setExpandedTaskKey] = useState<string | null>(null);

  const updateUrl = (
    overrides: {
      mode?: SubMode;
      scopeFilter?: "all" | "jednostki" | "urzad";
      query?: string;
      unitSlug?: string | null;
    },
    replace = false,
  ) => {
    const nextMode = overrides.mode ?? mode;
    const nextScope = overrides.scopeFilter ?? scopeFilter;
    const nextQ = overrides.query !== undefined ? overrides.query : query;
    const nextUnit = overrides.unitSlug !== undefined ? overrides.unitSlug : rawUnitParam ?? null;
    navigate(
      "tasks",
      [],
      {
        tryb:
          nextMode === "capital"
            ? "majatkowe"
            : nextMode === "grants"
              ? "dotacje"
              : null,
        zakres: nextMode !== "grants" && nextScope !== "all" ? nextScope : null,
        jednostka: nextMode === "current" && nextUnit ? nextUnit : null,
        q: nextMode !== "grants" && nextQ ? nextQ : null,
      },
      { replace },
    );
  };

  const setMode = (v: SubMode) => updateUrl({ mode: v, unitSlug: null });
  const setScopeFilter = (v: "all" | "jednostki" | "urzad") =>
    updateUrl({ scopeFilter: v }, true);
  const setQuery = (v: string) => updateUrl({ query: v }, true);

  const filteredCurrentUnits = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.currentTasks
      .filter((u) => {
        if (scopeFilter !== "all" && u.scope !== scopeFilter) return false;
        if (!q) return true;
        if (u.unit.toLowerCase().includes(q) || u.department.toLowerCase().includes(q)) return true;
        return u.tasks.some(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            t.code.toLowerCase().includes(q) ||
            t.cel.toLowerCase().includes(q) ||
            t.opis.toLowerCase().includes(q),
        );
      })
      .sort((a, b) => (b.declaredTotal ?? b.computedTotal) - (a.declaredTotal ?? a.computedTotal));
  }, [data.currentTasks, scopeFilter, query]);

  const activeUnit = useMemo(() => {
    if (!filteredCurrentUnits.length) return null;
    if (rawUnitParam) {
      const found = matchBySlug(filteredCurrentUnits, rawUnitParam, (u) => u.unit);
      if (found) return found;
    }
    return filteredCurrentUnits[0];
  }, [filteredCurrentUnits, rawUnitParam]);

  const filteredCapitalUnits = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.capitalTasks
      .filter((d) => scopeFilter === "all" || d.scope === scopeFilter)
      .flatMap((d) => d.units)
      .filter((u) => {
        if (!q) return true;
        return (
          u.unit.toLowerCase().includes(q) ||
          u.department.toLowerCase().includes(q) ||
          u.tasks.some(
            (t) => t.name.toLowerCase().includes(q) || t.code.toLowerCase().includes(q),
          )
        );
      })
      .sort((a, b) => b.declaredTotal - a.declaredTotal);
  }, [data.capitalTasks, scopeFilter, query]);

  const grants = data.grants;

  return (
    <div className="space-y-4">
      {/* Mode bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          <button
            type="button"
            onClick={() => setMode("current")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              mode === "current" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Building className="h-3.5 w-3.5" />
            Zadania bieżące ({data.currentTasks.length} jednostek)
          </button>
          <button
            type="button"
            onClick={() => setMode("capital")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              mode === "capital" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Landmark className="h-3.5 w-3.5" />
            Zadania majątkowe wg jednostek
          </button>
          <button
            type="button"
            onClick={() => setMode("grants")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              mode === "grants" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <HandCoins className="h-3.5 w-3.5" />
            Dotacje ({sourceLabels(data.meta.city).grants} • {formatPlnCompact(grants.totals.total)})
          </button>
        </div>

        {mode !== "grants" && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Szukaj jednostki, kodu lub opisu zadania..."
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-2.5 pl-8 text-xs focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
              {(
                [
                  ["all", "Wszystkie"],
                  ["jednostki", "Jednostki"],
                  ["urzad", "Urząd Miejski"],
                ] as const
              ).map(([v, lbl]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setScopeFilter(v)}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    scopeFilter === v
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {mode === "current" && (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Left sidebar: units ranked by budget */}
          <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs lg:col-span-4">
            <div className="border-b border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700">
              Jednostki i wydziały ({filteredCurrentUnits.length})
            </div>
            <div className="max-h-[620px] divide-y divide-slate-100 overflow-y-auto">
              {filteredCurrentUnits.map((u) => {
                const key = `${u.scope}::${u.unit}`;
                const isSelected = activeUnit && `${activeUnit.scope}::${activeUnit.unit}` === key;
                const amt = u.declaredTotal ?? u.computedTotal;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      updateUrl({ unitSlug: slugifyPl(u.unit) });
                      setExpandedTaskKey(null);
                    }}
                    className={`flex w-full items-start justify-between gap-2 px-4 py-2.5 text-left transition ${
                      isSelected ? "bg-sky-50/90" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div
                        className={`truncate text-xs font-semibold ${
                          isSelected ? "text-sky-900" : "text-slate-800"
                        }`}
                      >
                        {u.unit}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-400">
                        {u.department} • {u.tasks.length} zadań
                      </div>
                    </div>
                    <span className="shrink-0 font-mono-num text-xs font-bold text-slate-900">
                      {formatPlnCompact(amt)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right detail pane: tasks with Cel & Opis */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-8">
            {activeUnit ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600">
                        {activeUnit.scope === "jednostki"
                          ? "Jednostka organizacyjna Miasta"
                          : "Komórka Urzędu Miejskiego"}
                      </span>
                      <CopyLinkButton
                        compact
                        label="Kopiuj link"
                        url={buildFullShareUrl("tasks", [], {
                          jednostka: slugifyPl(activeUnit.unit),
                        })}
                      />
                    </div>
                    <h3 className="mt-1.5 text-base font-bold text-slate-900">{activeUnit.unit}</h3>
                    <p className="text-xs text-slate-500">{activeUnit.department}</p>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-bold text-slate-900 font-mono-num">
                      {formatPlnCompact(activeUnit.declaredTotal ?? activeUnit.computedTotal)}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono-num">
                      {formatPlnExact(activeUnit.declaredTotal ?? activeUnit.computedTotal)}
                    </div>
                  </div>
                </div>

                <div className="mt-3 max-h-[520px] space-y-2 overflow-y-auto pr-1">
                  {activeUnit.tasks
                    .slice()
                    .sort((a, b) => b.amount - a.amount)
                    .map((t) => {
                      const tKey = `${activeUnit.unit}-${t.index}-${t.code}`;
                      const isExp = expandedTaskKey === tKey || query.trim().length > 2;
                      return (
                        <div
                          key={tKey}
                          className="rounded-xl border border-slate-200/80 bg-slate-50/50 transition hover:border-slate-300"
                        >
                          <button
                            type="button"
                            onClick={() => setExpandedTaskKey(isExp ? null : tKey)}
                            className="flex w-full items-start justify-between gap-3 p-3 text-left"
                          >
                            <div className="flex items-start gap-2">
                              {isExp ? (
                                <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                              ) : (
                                <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                              )}
                              <div>
                                <div className="text-xs font-semibold text-slate-900">{t.name}</div>
                                <div className="mt-0.5 text-[11px] font-mono text-slate-400">
                                  {t.code || `#${t.index}`}
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 font-mono-num text-xs font-bold text-slate-900">
                              {formatPlnExact(t.amount)}
                            </span>
                          </button>

                          {isExp && (t.cel || t.opis) && (
                            <div className="space-y-2 border-t border-slate-200/70 bg-white px-4 py-3 text-xs leading-relaxed text-slate-700 rounded-b-xl">
                              {t.cel && (
                                <div>
                                  <span className="font-semibold text-sky-800">Cel: </span>
                                  {t.cel}
                                </div>
                              )}
                              {t.opis && (
                                <div>
                                  <span className="font-semibold text-slate-800">Opis: </span>
                                  {t.opis}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </>
            ) : (
              <div className="flex h-64 items-center justify-center text-xs text-slate-400">
                Brak jednostek pasujących do wyszukiwania.
              </div>
            )}
          </div>
        </div>
      )}

      {mode === "capital" && (
        <div className="grid gap-3 md:grid-cols-2">
          {filteredCapitalUnits.map((u, idx) => (
            <div
              key={`${u.scope}-${u.unit}-${idx}`}
              className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div>
                  <div className="text-sm font-bold text-slate-900">{u.unit}</div>
                  <div className="text-[11px] text-slate-400">{u.department}</div>
                </div>
                <span className="shrink-0 font-mono-num text-sm font-bold text-emerald-700">
                  {formatPlnCompact(u.declaredTotal)}
                </span>
              </div>
              <div className="mt-2.5 max-h-64 space-y-1.5 overflow-y-auto text-xs">
                {u.tasks
                  .slice()
                  .sort((a, b) => b.amount - a.amount)
                  .map((t) => (
                    <div key={t.index} className="flex items-start justify-between gap-3">
                      <span className="text-slate-700">
                        {t.code && (
                          <span className="mr-1.5 font-mono text-[11px] text-slate-400">
                            {t.code}
                          </span>
                        )}
                        {t.name}
                      </span>
                      <span className="shrink-0 font-mono-num font-semibold text-slate-900">
                        {formatPlnCompact(t.amount)}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {mode === "grants" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                label: "Spoza sektora fin. publ. — podmiotowe",
                val: grants.totals.nonPublicPodmiotowe,
                hint: "głównie szkoły i przedszkola niepubliczne",
              },
              {
                label: "Spoza sektora fin. publ. — celowe",
                val: grants.totals.nonPublicCelowe,
                hint: "NGO, sport, żłobki, pomoc społeczna",
              },
              {
                label: "Sektor fin. publ. — podmiotowe",
                val: grants.totals.publicPodmiotowe,
                hint: "m.in. instytucje kultury (teatry, muzea)",
              },
              {
                label: "Sektor fin. publ. — celowe",
                val: grants.totals.publicCelowe,
                hint: "porozumienia JST, inwestycje",
              },
            ].map((c) => (
              <div key={c.label} className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-xs">
                <div className="text-[11px] font-medium text-slate-500">{c.label}</div>
                <div className="mt-1 text-base font-bold text-slate-900 font-mono-num">
                  {formatPlnCompact(c.val)}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  {formatPct(c.val, grants.totals.total)} • {c.hint}
                </div>
              </div>
            ))}
          </div>

          {(
            [
              ["Dotacje na zadania bieżące", grants.biezace],
              ["Dotacje na zadania inwestycyjne", grants.inwestycyjne],
            ] as const
          ).map(([heading, sec]) => (
            <div key={heading} className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">{heading}</h3>
                <span className="font-mono-num text-sm font-bold text-slate-900">
                  {formatPlnExact(sec.totals.total)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-medium">Dział</th>
                      <th className="py-2 pr-3 text-right font-medium">Publ. podmiot.</th>
                      <th className="py-2 pr-3 text-right font-medium">Publ. celowe</th>
                      <th className="py-2 pr-3 text-right font-medium">Spoza SFP podm.</th>
                      <th className="py-2 pr-3 text-right font-medium">Spoza SFP cel.</th>
                      <th className="py-2 text-right font-medium">Razem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sec.dzialy
                      .slice()
                      .sort((a, b) => b.amounts.total - a.amounts.total)
                      .map((d) => (
                        <tr key={d.code} className="hover:bg-slate-50">
                          <td className="py-2 pr-3 font-medium text-slate-800">
                            <span className="mr-1.5 font-mono text-slate-400">{d.code}</span>
                            {titleCaseDzial(d.name)}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono-num text-slate-600">
                            {d.amounts.publicPodmiotowe > 0
                              ? formatPlnCompact(d.amounts.publicPodmiotowe)
                              : "—"}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono-num text-slate-600">
                            {d.amounts.publicCelowe > 0
                              ? formatPlnCompact(d.amounts.publicCelowe)
                              : "—"}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono-num text-indigo-700">
                            {d.amounts.nonPublicPodmiotowe > 0
                              ? formatPlnCompact(d.amounts.nonPublicPodmiotowe)
                              : "—"}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono-num text-sky-700">
                            {d.amounts.nonPublicCelowe > 0
                              ? formatPlnCompact(d.amounts.nonPublicCelowe)
                              : "—"}
                          </td>
                          <td className="py-2 text-right font-mono-num font-bold text-slate-900">
                            {formatPlnCompact(d.amounts.total)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
