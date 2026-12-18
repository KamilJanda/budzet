import { useEffect, useMemo, useRef } from "react";
import { ArrowUpRight, MapPin, Search } from "lucide-react";
import type { BudgetDataset, MultiyearTask } from "../types/budget";
import { CopyLinkButton } from "../components/CopyLinkButton";
import { formatPlnCompact, formatPlnExact } from "../utils/format";
import {
  buildFullShareUrl,
  buildHashUrl,
  matchBySlug,
  slugifyPl,
  type HashRoute,
  type NavigateFn,
} from "../utils/urlState";

interface DistrictsViewProps {
  data: BudgetDataset;
  route: HashRoute;
  navigate: NavigateFn;
}

interface EnrichedDistrict {
  name: string;
  slug: string;
  councilAmount: number;
  investTotalAllYears: number;
  investCurrentYear: number;
  projects: Array<MultiyearTask & { programCode: string; programName: string }>;
}

type DistrictSort = "invest" | "council" | "name";

export function DistrictsView({ data, route, navigate }: DistrictsViewProps) {
  const query = route.params.get("q") ?? "";
  const rawSort = route.params.get("sort");
  const sortBy: DistrictSort =
    rawSort === "council" || rawSort === "name" ? rawSort : "invest";

  const budgetYearStr = String(data.meta.year);
  const selectedRowRef = useRef<HTMLAnchorElement | null>(null);

  const enriched = useMemo<EnrichedDistrict[]>(() => {
    const projectMap = new Map<
      string,
      Array<MultiyearTask & { programCode: string; programName: string }>
    >();

    for (const p of data.multiyearPrograms.programs) {
      const tasks = [...p.tasks, ...p.subprograms.flatMap((s) => s.tasks)];
      for (const t of tasks) {
        for (const os of t.osiedla) {
          const arr = projectMap.get(os) ?? [];
          arr.push({ ...t, programCode: p.code, programName: p.name });
          projectMap.set(os, arr);
        }
      }
    }

    return data.districts.osiedla.map((d) => {
      const projects = (projectMap.get(d.name) ?? []).sort(
        (a, b) => b.totalAllYears - a.totalAllYears,
      );
      const investTotalAllYears = projects.reduce((a, p) => a + p.totalAllYears, 0);
      const investCurrentYear = projects.reduce((a, p) => {
        const y = p.byYear[budgetYearStr];
        return a + (y ? y.own + y.other : 0);
      }, 0);
      return {
        name: d.name,
        slug: slugifyPl(d.name),
        councilAmount: d.amount,
        investTotalAllYears,
        investCurrentYear,
        projects,
      };
    });
  }, [data.districts.osiedla, data.multiyearPrograms.programs, budgetYearStr]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? enriched.filter(
          (e) => e.name.toLowerCase().includes(q) || e.slug.includes(slugifyPl(q)),
        )
      : [...enriched];
    list.sort((a, b) => {
      if (sortBy === "invest") return b.investTotalAllYears - a.investTotalAllYears;
      if (sortBy === "council") return b.councilAmount - a.councilAmount;
      return a.name.localeCompare(b.name, "pl");
    });
    return list;
  }, [enriched, query, sortBy]);

  const rawDistrictParam = route.segments[0] ?? route.params.get("osiedle");

  const active = useMemo(() => {
    const matchedAll = matchBySlug(enriched, rawDistrictParam, (e) => e.name);
    if (matchedAll) return matchedAll;
    return filtered[0] ?? enriched[0] ?? null;
  }, [enriched, filtered, rawDistrictParam]);

  // Scroll deep-linked osiedle into view in the sidebar list
  useEffect(() => {
    if (rawDistrictParam && selectedRowRef.current) {
      selectedRowRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [rawDistrictParam]);

  const buildParams = (next: { q?: string; sort?: DistrictSort }) => {
    const nextQ = next.q !== undefined ? next.q : query;
    const nextSort = next.sort !== undefined ? next.sort : sortBy;
    return {
      q: nextQ || null,
      sort: nextSort !== "invest" ? nextSort : null,
    };
  };

  const selectDistrict = (d: EnrichedDistrict) => {
    navigate("districts", [d.slug], buildParams({}));
  };

  const maxInvest = Math.max(...enriched.map((e) => e.investTotalAllYears), 1);

  return (
    <div className="space-y-4">
      {/* Top summary cards */}
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Środki na działalność {data.districts.osiedla.length} Rad Osiedli (Zał. 9)
          </div>
          <div className="mt-1 text-lg font-bold text-slate-900 font-mono-num">
            {formatPlnExact(data.districts.osiedlaTotal)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Razem Zał. 9 (z Programem współpracy): {formatPlnExact(data.districts.total)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Program współpracy z Radami Osiedli
          </div>
          <div className="mt-1 text-lg font-bold text-sky-700 font-mono-num">
            {formatPlnExact(data.districts.programWspolpracy.reduce((a, i) => a + i.amount, 0))}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {data.districts.programWspolpracy.map((p) => p.name.replace(/^-\s*/, "")).join(" • ")}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Osiedla z przypisanymi inwestycjami wieloletnimi
          </div>
          <div className="mt-1 text-lg font-bold text-emerald-700 font-mono-num">
            {enriched.filter((e) => e.projects.length > 0).length} / {enriched.length} osiedli
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Połączone dane z Zał. 9 oraz Programów Wieloletnich
          </div>
        </div>
      </div>

      {/* Two-column osiedle explorer */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs lg:col-span-5">
          <div className="space-y-2 border-b border-slate-200 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) =>
                  navigate(
                    "districts",
                    rawDistrictParam && active ? [active.slug] : [],
                    buildParams({ q: e.target.value }),
                    { replace: true },
                  )
                }
                placeholder="Znajdź swoje osiedle (np. Krzyki, Leśnica, Ołbin, Nadodrze)..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs focus:border-sky-400 focus:bg-white focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1 text-[11px]">
              <span className="mr-1 text-slate-400">Sortuj:</span>
              {(
                [
                  ["invest", "Inwestycje wieloletnie"],
                  ["council", "Budżet Rady Osiedla"],
                  ["name", "A–Z"],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() =>
                    navigate(
                      "districts",
                      rawDistrictParam && active ? [active.slug] : [],
                      buildParams({ sort: k }),
                      { replace: true },
                    )
                  }
                  className={`rounded-md px-2 py-0.5 font-medium transition ${
                    sortBy === k
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[580px] divide-y divide-slate-100 overflow-y-auto">
            {filtered.map((d) => {
              const isSel = active?.name === d.name;
              const barW = (d.investTotalAllYears / maxInvest) * 100;
              const href = buildHashUrl("districts", [d.slug], buildParams({}));
              return (
                <a
                  key={d.name}
                  ref={isSel ? selectedRowRef : null}
                  href={href}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    selectDistrict(d);
                  }}
                  className={`block w-full px-4 py-2.5 text-left transition ${
                    isSel ? "bg-emerald-50/80" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-semibold ${
                        isSel ? "text-emerald-950" : "text-slate-800"
                      }`}
                    >
                      {d.name}
                    </span>
                    <span className="shrink-0 font-mono-num text-xs font-bold text-emerald-700">
                      {d.investTotalAllYears > 0 ? formatPlnCompact(d.investTotalAllYears) : "—"}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-3 text-[11px] text-slate-400">
                    <span>
                      Rada Osiedla:{" "}
                      <strong className="font-mono-num text-slate-600">
                        {formatPlnExact(d.councilAmount)}
                      </strong>
                    </span>
                    <span>{d.projects.length} inwestycji</span>
                  </div>
                  {d.investTotalAllYears > 0 && (
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${Math.max(2, barW)}%` }}
                      />
                    </div>
                  )}
                </a>
              );
            })}
          </div>
        </div>

        {/* Selected Osiedle Detail */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:col-span-7">
          {active ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                      <MapPin className="h-3 w-3" />
                      Osiedle Wrocławia
                    </span>
                    <CopyLinkButton
                      compact
                      label="Kopiuj link do osiedla"
                      url={buildFullShareUrl("districts", [active.slug])}
                      title={`Skopiuj bezpośredni link do osiedla ${active.name}`}
                    />
                    {active.projects.length > 0 && (
                      <a
                        href={buildHashUrl("investments", [], {
                          tryb: "wieloletnie",
                          osiedle: active.slug,
                        })}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)
                            return;
                          e.preventDefault();
                          navigate("investments", [], {
                            tryb: "wieloletnie",
                            osiedle: active.slug,
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-sky-300 hover:bg-white hover:text-sky-700"
                      >
                        <span>W tabeli WPI</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <h3 className="mt-2 text-lg font-bold text-slate-900">{active.name}</h3>
                </div>
                <div className="flex gap-4 text-right">
                  <div>
                    <div className="text-[11px] text-slate-400">Rada Osiedla ({data.meta.year})</div>
                    <div className="text-sm font-bold text-slate-900 font-mono-num">
                      {formatPlnExact(active.councilAmount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Inwestycje wieloletnie</div>
                    <div className="text-sm font-bold text-emerald-700 font-mono-num">
                      {formatPlnCompact(active.investTotalAllYears)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4">
                <div className="mb-2.5 flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span>
                    Zaplanowane inwestycje na terenie osiedla ({active.projects.length})
                  </span>
                  <span className="font-mono-num text-slate-500">
                    W samym {data.meta.year} r.: {formatPlnCompact(active.investCurrentYear)}
                  </span>
                </div>

                {active.projects.length > 0 ? (
                  <div className="max-h-[500px] space-y-2 overflow-y-auto pr-1">
                    {active.projects.map((p, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="font-semibold text-slate-900">{p.name}</div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              <span className="font-mono font-semibold text-slate-600">
                                {p.programCode}
                              </span>{" "}
                              • {p.programName} • Realizuje: <strong>{p.unit || "—"}</strong>
                            </div>
                          </div>
                          <div className="shrink-0 text-right font-mono-num font-bold text-emerald-700">
                            {formatPlnCompact(p.totalAllYears)}
                          </div>
                        </div>

                        <div className="mt-2 flex flex-wrap gap-2 text-[10.5px]">
                          {data.multiyearPrograms.years.map((yr) => {
                            const c = p.byYear[String(yr)];
                            const v = c ? c.own + c.other : 0;
                            if (v <= 0) return null;
                            return (
                              <span
                                key={yr}
                                className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono-num text-slate-700"
                              >
                                {yr}: <strong>{formatPlnCompact(v)}</strong>
                              </span>
                            );
                          })}
                          {p.afterLastYearOwn > 0 && (
                            <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono-num text-slate-600">
                              {data.multiyearPrograms.afterYearLabel}:{" "}
                              <strong>{formatPlnCompact(p.afterLastYearOwn)}</strong>
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                    Brak inwestycji w Programach Wieloletnich przypisanych imiennie do tego osiedla
                    (zadania ogólnomiejskie i liniowe są oznaczone jako „Na terenie miasta Wrocławia”).
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
