import { Fragment, useEffect, useMemo, useState } from "react";
import { ArrowUpDown, ChevronRight, GitFork, Search, TrendingDown, TrendingUp } from "lucide-react";
import type { BudgetDataset, ExpenditureDzial, PrevYearDzial } from "../types/budget";
import {
  formatDeltaPct,
  formatPct,
  formatPlnCompact,
  formatPlnExact,
  getDzialColor,
  titleCaseDzial,
} from "../utils/format";
import { buildHashUrl, type HashRoute, type NavigateFn } from "../utils/urlState";

type SortKey = "total" | "yoyDiff" | "yoyPct" | "capital" | "code";

interface ExpendituresViewProps {
  data: BudgetDataset;
  route: HashRoute;
  navigate: NavigateFn;
}

export function ExpendituresView({ data, route, navigate }: ExpendituresViewProps) {
  const query = route.params.get("q") ?? "";
  const rawSort = route.params.get("sort");
  const sortKey: SortKey =
    rawSort === "yoyDiff" || rawSort === "yoyPct" || rawSort === "capital" || rawSort === "code"
      ? rawSort
      : "total";
  const sortDesc = route.params.get("dir") !== "asc";
  const urlDzial = route.segments[0] ?? route.params.get("dzial");

  const [expandedDzial, setExpandedDzial] = useState<Set<string>>(
    () => new Set([urlDzial || "801"]),
  );
  const [expandedRozdzial, setExpandedRozdzial] = useState<Set<string>>(() => {
    const r = route.params.get("rozdzial");
    return r ? new Set([r]) : new Set();
  });

  useEffect(() => {
    if (urlDzial) {
      setExpandedDzial((prev) => (prev.has(urlDzial) ? prev : new Set([...prev, urlDzial])));
    }
    const r = route.params.get("rozdzial");
    if (r) {
      setExpandedRozdzial((prev) => (prev.has(r) ? prev : new Set([...prev, r])));
    }
  }, [urlDzial, route.params]);

  const updateParams = (
    overrides: { q?: string; sort?: SortKey; desc?: boolean; dzial?: string | null },
    replace = true,
  ) => {
    const nextQ = overrides.q !== undefined ? overrides.q : query;
    const nextSort = overrides.sort ?? sortKey;
    const nextDesc = overrides.desc !== undefined ? overrides.desc : sortDesc;
    const nextDzial = overrides.dzial !== undefined ? overrides.dzial : urlDzial;
    navigate(
      "expenditures",
      nextDzial ? [nextDzial] : [],
      {
        q: nextQ || null,
        sort: nextSort !== "total" ? nextSort : null,
        dir: !nextDesc ? "asc" : null,
      },
      { replace },
    );
  };

  const setQuery = (v: string) => updateParams({ q: v }, true);

  const prevMap = useMemo(() => {
    const m = new Map<string, PrevYearDzial>();
    for (const d of data.prevYearComparison.dzialy) m.set(d.code, d);
    return m;
  }, [data.prevYearComparison.dzialy]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const mapped = data.expenditures.dzialy.map((dz) => {
      const prev = prevMap.get(dz.code);
      const prevTotal = prev?.total ?? 0;
      const yoyDiff = dz.amounts.total - prevTotal;
      const yoyPct = prevTotal > 0 ? (yoyDiff / prevTotal) * 100 : 0;
      const filteredRozdzialy = q
        ? dz.rozdzialy.filter(
            (r) =>
              r.code.includes(q) ||
              r.name.toLowerCase().includes(q) ||
              dz.code.includes(q) ||
              dz.name.toLowerCase().includes(q),
          )
        : dz.rozdzialy;
      return { dz, prev, prevTotal, yoyDiff, yoyPct, filteredRozdzialy };
    });

    const filtered = q
      ? mapped.filter(
          (m) =>
            m.dz.code.includes(q) ||
            m.dz.name.toLowerCase().includes(q) ||
            m.filteredRozdzialy.length > 0,
        )
      : mapped;

    filtered.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "total") cmp = a.dz.amounts.total - b.dz.amounts.total;
      else if (sortKey === "yoyDiff") cmp = a.yoyDiff - b.yoyDiff;
      else if (sortKey === "yoyPct") cmp = a.yoyPct - b.yoyPct;
      else if (sortKey === "capital") cmp = a.dz.capitalAmounts.total - b.dz.capitalAmounts.total;
      else cmp = a.dz.code.localeCompare(b.dz.code);
      return sortDesc ? -cmp : cmp;
    });

    return filtered;
  }, [data.expenditures.dzialy, prevMap, query, sortKey, sortDesc]);

  const topMovers = useMemo(() => {
    const all = data.expenditures.dzialy.map((dz) => {
      const prev = prevMap.get(dz.code)?.total ?? 0;
      return { dz, prev, diff: dz.amounts.total - prev };
    });
    const growing = [...all].sort((a, b) => b.diff - a.diff).slice(0, 3);
    const shrinking = [...all].filter((x) => x.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, 3);
    return { growing, shrinking };
  }, [data.expenditures.dzialy, prevMap]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) updateParams({ desc: !sortDesc }, true);
    else updateParams({ sort: key, desc: key !== "code" }, true);
  };

  const toggleDzial = (code: string) => {
    setExpandedDzial((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
    updateParams({ dzial: expandedDzial.has(code) ? null : code }, true);
  };

  const toggleRoz = (code: string) => {
    setExpandedRozdzial((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const prevYear = data.prevYearComparison.year;

  return (
    <div className="space-y-4">
      {/* Top movers strip */}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
            <TrendingUp className="h-4 w-4" />
            Największy wzrost wydatków ({prevYear} → {data.meta.year})
          </div>
          <div className="mt-2.5 space-y-1.5">
            {topMovers.growing.map(({ dz, prev, diff }) => (
              <div key={dz.code} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-slate-700">
                  <span className="mr-1.5 font-mono text-slate-400">{dz.code}</span>
                  {titleCaseDzial(dz.name)}
                </span>
                <span className="shrink-0 font-mono-num font-semibold text-indigo-700">
                  +{formatPlnCompact(diff)} ({formatDeltaPct(dz.amounts.total, prev)})
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700">
            <TrendingDown className="h-4 w-4" />
            Największe spadki wydatków ({prevYear} → {data.meta.year})
          </div>
          <div className="mt-2.5 space-y-1.5">
            {topMovers.shrinking.map(({ dz, prev, diff }) => (
              <div key={dz.code} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-slate-700">
                  <span className="mr-1.5 font-mono text-slate-400">{dz.code}</span>
                  {titleCaseDzial(dz.name)}
                </span>
                <span className="shrink-0 font-mono-num font-semibold text-rose-700">
                  {formatPlnCompact(diff)} ({formatDeltaPct(dz.amounts.total, prev)})
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Main expandable table */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Szukaj działu lub rozdziału (np. 801, transport, rezerwy)..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-400 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <button
              type="button"
              onClick={() => setExpandedDzial(new Set(data.expenditures.dzialy.map((d) => d.code)))}
              className="rounded-md border border-slate-200 px-2.5 py-1 hover:bg-slate-50"
            >
              Rozwiń wszystkie
            </button>
            <button
              type="button"
              onClick={() => {
                setExpandedDzial(new Set());
                setExpandedRozdzial(new Set());
              }}
              className="rounded-md border border-slate-200 px-2.5 py-1 hover:bg-slate-50"
            >
              Zwiń
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="py-2.5 pr-3 pl-4 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("code")}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Dział / Rozdział
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 pr-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("total")}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Plan {data.meta.year}
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 pr-3 text-right font-medium">{data.prevYearComparison.basisLabel ?? `Wyk. ${prevYear}`}</th>
                <th className="py-2.5 pr-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("yoyDiff")}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Zmiana r/r
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 pr-3 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("capital")}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Majątkowe
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 pr-4 font-medium w-44">Struktura (bież. / majątk.)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ dz, prev, prevTotal, yoyDiff, filteredRozdzialy }) => {
                const isOpen = expandedDzial.has(dz.code) || query.trim().length > 0;
                const capPct = dz.amounts.total > 0 ? (dz.capitalAmounts.total / dz.amounts.total) * 100 : 0;
                const prevRozMap = new Map(prev?.rozdzialy.map((r) => [r.code, r]) ?? []);

                return (
                  <Fragment key={dz.code}>
                    <tr
                      onClick={() => toggleDzial(dz.code)}
                      className="cursor-pointer bg-white transition hover:bg-slate-50/90"
                    >
                      <td className="py-2.5 pr-3 pl-4">
                        <div className="flex items-center gap-2">
                          <ChevronRight
                            className={`h-4 w-4 shrink-0 text-slate-400 transition ${
                              isOpen ? "rotate-90" : ""
                            }`}
                          />
                          <span
                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: getDzialColor(dz.code) }}
                          />
                          <span className="font-mono text-[11px] font-semibold text-slate-400">
                            {dz.code}
                          </span>
                          <span className="font-semibold text-slate-900">
                            {titleCaseDzial(dz.name)}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            ({dz.rozdzialy.length})
                          </span>
                          <a
                            href={buildHashUrl("sankey", ["dzial", dz.code])}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)
                                return;
                              e.preventDefault();
                              navigate("sankey", ["dzial", dz.code]);
                            }}
                            title={`Otwórz przepływ Sankey dla działu ${dz.code}`}
                            className="ml-1 inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 transition hover:border-sky-300 hover:text-sky-700"
                          >
                            <GitFork className="h-2.5 w-2.5" />
                            Sankey
                          </a>
                        </div>
                      </td>
                      <td
                        className="py-2.5 pr-3 text-right font-mono-num font-bold text-slate-900"
                        title={formatPlnExact(dz.amounts.total, true)}
                      >
                        {formatPlnCompact(dz.amounts.total)}
                        <div className="text-[10px] font-normal text-slate-400">
                          {formatPct(dz.amounts.total, data.summary.expendituresTotal)}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono-num text-slate-500">
                        {prevTotal > 0 ? formatPlnCompact(prevTotal) : "—"}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono-num">
                        {prevTotal > 0 ? (
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              yoyDiff > 0
                                ? "bg-indigo-50 text-indigo-700"
                                : yoyDiff < 0
                                  ? "bg-rose-50 text-rose-700"
                                  : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {formatDeltaPct(dz.amounts.total, prevTotal)}
                          </span>
                        ) : (
                          <span className="text-slate-400">nowy</span>
                        )}
                        {prevTotal > 0 && (
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            {yoyDiff >= 0 ? "+" : ""}
                            {formatPlnCompact(yoyDiff)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono-num text-emerald-700">
                        {dz.capitalAmounts.total > 0 ? formatPlnCompact(dz.capitalAmounts.total) : "—"}
                      </td>
                      <td className="py-2.5 pr-4">
                        <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="bg-sky-500"
                            style={{ width: `${100 - capPct}%` }}
                            title={`Bieżące: ${formatPlnCompact(dz.currentAmounts.total)}`}
                          />
                          <div
                            className="bg-emerald-500"
                            style={{ width: `${capPct}%` }}
                            title={`Majątkowe: ${formatPlnCompact(dz.capitalAmounts.total)}`}
                          />
                        </div>
                        <div className="mt-1 flex justify-between text-[10px] text-slate-400">
                          <span>Gmina {formatPct(dz.amounts.gminaOwn + dz.amounts.gminaDelegated, dz.amounts.total, 0)}</span>
                          <span>Powiat {formatPct(dz.amounts.powiatOwn + dz.amounts.powiatDelegated, dz.amounts.total, 0)}</span>
                        </div>
                      </td>
                    </tr>

                    {isOpen &&
                      filteredRozdzialy.map((roz) => {
                        const prevR = prevRozMap.get(roz.code);
                        const rDiff = roz.amounts.total - (prevR?.total ?? 0);
                        const rOpen = expandedRozdzial.has(roz.code);
                        const rCapPct =
                          roz.amounts.total > 0
                            ? (roz.capitalAmounts.total / roz.amounts.total) * 100
                            : 0;

                        return (
                          <Fragment key={roz.code}>
                            <tr
                              onClick={() => toggleRoz(roz.code)}
                              className="cursor-pointer bg-slate-50/60 transition hover:bg-sky-50/40"
                            >
                              <td className="py-2 pr-3 pl-11">
                                <div className="flex items-center gap-1.5">
                                  <ChevronRight
                                    className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition ${
                                      rOpen ? "rotate-90" : ""
                                    }`}
                                  />
                                  <span className="font-mono text-[11px] text-slate-400">
                                    {roz.code}
                                  </span>
                                  <span className="font-medium text-slate-700">{roz.name}</span>
                                </div>
                              </td>
                              <td className="py-2 pr-3 text-right font-mono-num font-semibold text-slate-800">
                                {formatPlnCompact(roz.amounts.total)}
                              </td>
                              <td className="py-2 pr-3 text-right font-mono-num text-slate-500">
                                {prevR ? formatPlnCompact(prevR.total) : "—"}
                              </td>
                              <td className="py-2 pr-3 text-right font-mono-num text-[11px]">
                                {prevR && prevR.total > 0 ? (
                                  <span
                                    className={
                                      rDiff >= 0 ? "text-indigo-700" : "text-rose-700"
                                    }
                                  >
                                    {formatDeltaPct(roz.amounts.total, prevR.total)}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-2 pr-3 text-right font-mono-num text-emerald-700">
                                {roz.capitalAmounts.total > 0
                                  ? formatPlnCompact(roz.capitalAmounts.total)
                                  : "—"}
                              </td>
                              <td className="py-2 pr-4">
                                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70">
                                  <div className="bg-sky-400" style={{ width: `${100 - rCapPct}%` }} />
                                  <div className="bg-emerald-500" style={{ width: `${rCapPct}%` }} />
                                </div>
                              </td>
                            </tr>

                            {rOpen && (
                              <tr className="bg-white">
                                <td colSpan={6} className="py-2.5 pr-6 pl-16">
                                  <RozdzialDetail roz={roz} />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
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

function RozdzialDetail({ roz }: { roz: ExpenditureDzial["rozdzialy"][number] }) {
  if (roz.reserves.length > 0) {
    return (
      <div className="space-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 text-xs">
        <div className="font-semibold text-slate-700">
          Szczegółowy wykaz rezerw ({roz.reserves.length} pozycji):
        </div>
        {roz.reserves.map((res) => (
          <div key={res.index} className="flex items-center justify-between gap-4 border-t border-slate-200/60 pt-1.5">
            <span className="text-slate-700">
              <strong className="mr-1 font-mono text-slate-500">{res.index}.</strong>
              {res.name}
            </span>
            <span className="shrink-0 font-mono-num font-semibold text-slate-900">
              {formatPlnExact(res.amounts.total)}
            </span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {roz.categories.map((cat, idx) => (
        <div
          key={idx}
          className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-2.5 text-[11.5px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`font-semibold ${
                cat.kind === "capital" ? "text-emerald-800" : "text-slate-800"
              }`}
            >
              {cat.label}
            </span>
            <span className="shrink-0 font-mono-num font-bold text-slate-900">
              {formatPlnCompact(cat.amounts.total)}
            </span>
          </div>
          {cat.children.length > 0 && (
            <div className="mt-1.5 space-y-1 border-t border-slate-200/70 pt-1.5 text-[11px] text-slate-600">
              {cat.children.map((ch, j) => (
                <div key={j} className="flex justify-between gap-2">
                  <span>• {ch.label}</span>
                  <span className="shrink-0 font-mono-num font-medium text-slate-700">
                    {formatPlnCompact(ch.amounts.total)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
