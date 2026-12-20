import { useMemo, useState } from "react";
import { ArrowLeft, ChevronRight, Filter, Info, Layers, Sparkles } from "lucide-react";
import type {
  BudgetDataset,
  ExpenditureAmounts,
  ExpenditureCategoryItem,
  ExpenditureDzial,
  RevenueAmounts,
  RevenueCategory,
  RevenueLineItem,
  RevenueSubgroup,
} from "../types/budget";
import {
  SankeyDiagram,
  type SankeyLinkInput,
  type SankeyNodeInput,
} from "../components/SankeyDiagram";
import { CopyLinkButton } from "../components/CopyLinkButton";
import {
  ECON_GROUP_META,
  REVENUE_COLORS,
  formatDeltaPct,
  formatPct,
  formatPlnCompact,
  formatPlnExact,
  getDzialColor,
  sourceLabels,
  titleCaseDzial,
} from "../utils/format";
import { slugifyPl, type HashRoute, type NavigateFn } from "../utils/urlState";

type ScopeFilter = "all" | "gmina" | "powiat";
type KindFilter = "all" | "current" | "capital";
type FourthColMode = "economic" | "kind" | "none";

type DrillSelection =
  | null
  | { type: "revenue_subgroup"; subgroupName: string; label: string; slug: string }
  | { type: "revenue_category"; categoryId: string; label: string }
  | { type: "revenue_pit_cit"; which: "pit" | "cit" }
  | { type: "deficit" }
  | { type: "dzial"; code: string }
  | { type: "other_dzialy"; codes: string[] };

interface SankeyViewProps {
  data: BudgetDataset;
  route: HashRoute;
  navigate: NavigateFn;
}

function pickRevAmount(a: RevenueAmounts, scope: ScopeFilter, kind: KindFilter): number {
  const cg = scope === "powiat" ? 0 : kind === "capital" ? 0 : a.currentGmina;
  const cp = scope === "gmina" ? 0 : kind === "capital" ? 0 : a.currentPowiat;
  const kg = scope === "powiat" ? 0 : kind === "current" ? 0 : a.capitalGmina;
  const kp = scope === "gmina" ? 0 : kind === "current" ? 0 : a.capitalPowiat;
  return Math.round((cg + cp + kg + kp) * 100) / 100;
}

function pickExpAmount(a: ExpenditureAmounts, scope: ScopeFilter): number {
  if (scope === "gmina") return Math.round((a.gminaOwn + a.gminaDelegated) * 100) / 100;
  if (scope === "powiat") return Math.round((a.powiatOwn + a.powiatDelegated) * 100) / 100;
  return a.total;
}

function pickDzialAmount(d: ExpenditureDzial, scope: ScopeFilter, kind: KindFilter): number {
  if (kind === "current") return pickExpAmount(d.currentAmounts, scope);
  if (kind === "capital") return pickExpAmount(d.capitalAmounts, scope);
  return pickExpAmount(d.amounts, scope);
}

function collectLeaves(
  cats: ExpenditureCategoryItem[],
  scope: ScopeFilter,
  kind: KindFilter,
  out: Record<string, number>,
): void {
  for (const cat of cats) {
    if (kind !== "all" && cat.kind !== kind) continue;
    if (cat.children.length > 0) {
      collectLeaves(cat.children, scope, kind, out);
    } else {
      const v = pickExpAmount(cat.amounts, scope);
      if (v > 0) {
        out[cat.group] = (out[cat.group] ?? 0) + v;
      }
    }
  }
}

function getDzialEconBreakdown(
  d: ExpenditureDzial,
  scope: ScopeFilter,
  kind: KindFilter,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of d.rozdzialy) {
    if (r.reserves.length > 0) {
      for (const res of r.reserves) {
        collectLeaves(res.categories, scope, kind, out);
      }
    } else {
      collectLeaves(r.categories, scope, kind, out);
    }
  }
  return out;
}

export function SankeyView({ data, route, navigate }: SankeyViewProps) {
  const rawScope = route.params.get("szczebel");
  const scope: ScopeFilter =
    rawScope === "gmina" || rawScope === "powiat" ? rawScope : "all";

  const rawKind = route.params.get("typ");
  const kind: KindFilter =
    rawKind === "current" || rawKind === "biezace"
      ? "current"
      : rawKind === "capital" || rawKind === "majatkowe"
        ? "capital"
        : "all";

  const rawFourth = route.params.get("kol4");
  const fourthCol: FourthColMode =
    rawFourth === "kind" || rawFourth === "none" ? rawFourth : "economic";

  const rawTop = Number(route.params.get("top"));
  const topN = [8, 10, 14, 25].includes(rawTop) ? rawTop : 10;

  const filterParams = (overrides?: {
    scope?: ScopeFilter;
    kind?: KindFilter;
    fourthCol?: FourthColMode;
    topN?: number;
  }) => {
    const s = overrides?.scope ?? scope;
    const k = overrides?.kind ?? kind;
    const f = overrides?.fourthCol ?? fourthCol;
    const t = overrides?.topN ?? topN;
    return {
      szczebel: s !== "all" ? s : null,
      typ: k === "current" ? "biezace" : k === "capital" ? "majatkowe" : null,
      kol4: f !== "economic" ? f : null,
      top: t !== 10 ? t : null,
    };
  };

  // Resolve drill-down selection from URL hash segments:
  // #/przeplywy/dzial/801 | #/przeplywy/deficyt | #/przeplywy/dochody/pit | #/przeplywy/pozostale
  const drill = useMemo<DrillSelection>(() => {
    const [seg0, seg1] = route.segments;
    if (!seg0) return null;
    const s0 = seg0.toLowerCase();
    if (s0 === "deficyt" || s0 === "deficit") return { type: "deficit" };
    if (s0 === "dzial" && seg1) {
      const found = data.expenditures.dzialy.find((d) => d.code === seg1);
      if (found) return { type: "dzial", code: found.code };
    }
    if (s0 === "pozostale" && seg1) {
      return { type: "other_dzialy", codes: seg1.split(",").filter(Boolean) };
    }
    if (s0 === "dochody" && seg1) {
      const s1 = seg1.toLowerCase();
      if (s1 === "pit" || s1 === "cit") return { type: "revenue_pit_cit", which: s1 };
      const ownCat = data.revenues.categories.find((c) => c.id === "dochody_wlasne");
      const subMatch = ownCat?.subgroups.find(
        (sub) => slugifyPl(sub.name) === slugifyPl(seg1) || sub.name.toLowerCase().includes(s1),
      );
      if (subMatch) {
        return {
          type: "revenue_subgroup",
          subgroupName: subMatch.name,
          label: subMatch.name,
          slug: slugifyPl(subMatch.name),
        };
      }
      const catMatch = data.revenues.categories.find(
        (c) => c.id === s1 || slugifyPl(c.name) === slugifyPl(seg1),
      );
      if (catMatch) {
        return { type: "revenue_category", categoryId: catMatch.id, label: catMatch.name };
      }
    }
    return null;
  }, [route.segments, data]);

  const navigateDrill = (next: DrillSelection) => {
    const params = filterParams();
    if (!next) {
      navigate("sankey", [], params);
    } else if (next.type === "deficit") {
      navigate("sankey", ["deficyt"], params);
    } else if (next.type === "dzial") {
      navigate("sankey", ["dzial", next.code], params);
    } else if (next.type === "other_dzialy") {
      navigate("sankey", ["pozostale", next.codes.join(",")], params);
    } else if (next.type === "revenue_pit_cit") {
      navigate("sankey", ["dochody", next.which], params);
    } else if (next.type === "revenue_subgroup") {
      navigate("sankey", ["dochody", next.slug], params);
    } else if (next.type === "revenue_category") {
      navigate("sankey", ["dochody", next.categoryId], params);
    }
  };

  const setScope = (v: ScopeFilter) =>
    navigate("sankey", route.segments, filterParams({ scope: v }), { replace: true });
  const setKind = (v: KindFilter) =>
    navigate("sankey", route.segments, filterParams({ kind: v }), { replace: true });
  const setFourthCol = (v: FourthColMode) =>
    navigate("sankey", route.segments, filterParams({ fourthCol: v }), { replace: true });
  const setTopN = (v: number) =>
    navigate("sankey", route.segments, filterParams({ topN: v }), { replace: true });

  // Build top-level Sankey graph
  const mainGraph = useMemo(() => {
    const nodes: SankeyNodeInput[] = [];
    const links: SankeyLinkInput[] = [];

    const ownCat = data.revenues.categories.find((c) => c.id === "dochody_wlasne");
    const revSources: Array<{
      id: string;
      label: string;
      value: number;
      color: string;
      drill: DrillSelection;
    }> = [];

    // Break down Dochody własne into PIT, CIT, Podatki lokalne, Opłaty, Majątek, Usługi, Pozostałe
    if (ownCat) {
      for (const sub of ownCat.subgroups) {
        const low = sub.name.toLowerCase();
        if (low.includes("udział w podatkach")) {
          const pitItem = sub.items.find((i) => i.name.toLowerCase().includes("fizycznych"));
          const citItem = sub.items.find((i) => i.name.toLowerCase().includes("prawnych"));
          if (pitItem) {
            revSources.push({
              id: "rev-pit",
              label: "Udział w PIT",
              value: pickRevAmount(pitItem.amounts, scope, kind),
              color: REVENUE_COLORS.pit,
              drill: { type: "revenue_pit_cit", which: "pit" },
            });
          }
          if (citItem) {
            revSources.push({
              id: "rev-cit",
              label: "Udział w CIT",
              value: pickRevAmount(citItem.amounts, scope, kind),
              color: REVENUE_COLORS.cit,
              drill: { type: "revenue_pit_cit", which: "cit" },
            });
          }
        } else if (low.includes("podatków")) {
          revSources.push({
            id: "rev-podatki",
            label: "Podatki lokalne",
            value: pickRevAmount(sub.amounts, scope, kind),
            color: REVENUE_COLORS.podatki,
            drill: {
              type: "revenue_subgroup",
              subgroupName: sub.name,
              label: "Podatki lokalne",
              slug: slugifyPl(sub.name),
            },
          });
        } else if (low.includes("opłat")) {
          revSources.push({
            id: "rev-oplaty",
            label: "Opłaty lokalne",
            value: pickRevAmount(sub.amounts, scope, kind),
            color: REVENUE_COLORS.oplaty,
            drill: {
              type: "revenue_subgroup",
              subgroupName: sub.name,
              label: "Opłaty lokalne",
              slug: slugifyPl(sub.name),
            },
          });
        } else if (low.includes("majątku")) {
          revSources.push({
            id: "rev-majatek",
            label: "Dochody z majątku",
            value: pickRevAmount(sub.amounts, scope, kind),
            color: REVENUE_COLORS.majatek,
            drill: {
              type: "revenue_subgroup",
              subgroupName: sub.name,
              label: "Dochody z majątku",
              slug: slugifyPl(sub.name),
            },
          });
        } else if (low.includes("usług")) {
          revSources.push({
            id: "rev-uslugi",
            label: "Dochody z usług",
            value: pickRevAmount(sub.amounts, scope, kind),
            color: REVENUE_COLORS.uslugi,
            drill: {
              type: "revenue_subgroup",
              subgroupName: sub.name,
              label: "Dochody z usług",
              slug: slugifyPl(sub.name),
            },
          });
        } else {
          revSources.push({
            id: "rev-poz-wlasne",
            label: "Pozostałe dochody własne",
            value: pickRevAmount(sub.amounts, scope, kind),
            color: REVENUE_COLORS.pozostale_wlasne,
            drill: {
              type: "revenue_subgroup",
              subgroupName: sub.name,
              label: "Pozostałe dochody własne",
              slug: slugifyPl(sub.name),
            },
          });
        }
      }
    }

    // Add remaining 6 top-level revenue categories
    const shortCatLabel: Record<string, string> = {
      subwencja_ogolna: "Subwencja ogólna",
      dotacje_budzet_panstwa: "Dotacje z budżetu państwa",
      srodki_europejskie: "Fundusze Europejskie",
      dotacje_porozumienia_jst: "Porozumienia z JST",
      dotacje_fundusze: "Środki z funduszy celowych",
      srodki_inne_zrodla: "Inne źródła",
    };

    for (const cat of data.revenues.categories) {
      if (cat.id === "dochody_wlasne") continue;
      const val = pickRevAmount(cat.amounts, scope, kind);
      if (val <= 0) continue;
      revSources.push({
        id: `rev-${cat.id}`,
        label: shortCatLabel[cat.id] ?? cat.name,
        value: val,
        color: REVENUE_COLORS[cat.id] ?? "#64748b",
        drill: { type: "revenue_category", categoryId: cat.id, label: shortCatLabel[cat.id] ?? cat.name },
      });
    }

    const totalRevFiltered = revSources.reduce((acc, r) => acc + r.value, 0);

    // Expenditure Działy
    const dzialEntries = data.expenditures.dzialy
      .map((d) => ({
        dzial: d,
        value: pickDzialAmount(d, scope, kind),
      }))
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value);

    const totalExpFiltered = dzialEntries.reduce((acc, d) => acc + d.value, 0);
    const hubTotal = Math.max(totalRevFiltered, totalExpFiltered);

    // Balancing node (Deficyt / Bilansowanie) so left side == right side cleanly
    const gap = Math.round((totalExpFiltered - totalRevFiltered) * 100) / 100;
    if (gap > 1) {
      revSources.push({
        id: "rev-deficit",
        label: scope === "all" && kind === "all" ? "Deficyt (kredyty / nadwyżka)" : "Finansowanie / bilansowanie",
        value: gap,
        color: REVENUE_COLORS.deficit,
        drill: { type: "deficit" },
      });
    }

    // Sort revenue sources descending (keep deficit at bottom)
    const nonDef = revSources.filter((r) => r.id !== "rev-deficit").sort((a, b) => b.value - a.value);
    const defItem = revSources.find((r) => r.id === "rev-deficit");
    const orderedRev = defItem ? [...nonDef, defItem] : nonDef;

    const hubId = "hub-budget";
    nodes.push({
      id: hubId,
      label: `Budżet ${data.meta.year}`,
      color: "#0f172a",
      clickable: false,
    });

    for (const r of orderedRev) {
      if (r.value <= 0) continue;
      nodes.push({
        id: r.id,
        label: r.label,
        color: r.color,
        clickable: true,
        meta: { drill: r.drill },
      });
      links.push({ source: r.id, target: hubId, value: r.value });
    }

    // Group smaller Działy into "Pozostałe działy" when topN < total
    const shownDzialy = topN >= dzialEntries.length ? dzialEntries : dzialEntries.slice(0, topN);
    const hiddenDzialy = topN >= dzialEntries.length ? [] : dzialEntries.slice(topN);

    // Track 4th column nodes dynamically
    const fourthNodesMap = new Map<string, SankeyNodeInput>();

    const addDzialOutflows = (nodeId: string, dzList: ExpenditureDzial[]) => {
      if (fourthCol === "none") return;

      if (fourthCol === "kind") {
        let cur = 0;
        let cap = 0;
        for (const d of dzList) {
          cur += kind === "capital" ? 0 : pickExpAmount(d.currentAmounts, scope);
          cap += kind === "current" ? 0 : pickExpAmount(d.capitalAmounts, scope);
        }
        if (cur > 0) {
          fourthNodesMap.set("kind-current", {
            id: "kind-current",
            label: "Wydatki bieżące",
            color: "#3b82f6",
          });
          links.push({ source: nodeId, target: "kind-current", value: cur });
        }
        if (cap > 0) {
          fourthNodesMap.set("kind-capital", {
            id: "kind-capital",
            label: "Wydatki majątkowe",
            color: "#10b981",
          });
          links.push({ source: nodeId, target: "kind-capital", value: cap });
        }
      } else {
        const merged: Record<string, number> = {};
        for (const d of dzList) {
          const br = getDzialEconBreakdown(d, scope, kind);
          for (const [k, v] of Object.entries(br)) {
            merged[k] = (merged[k] ?? 0) + v;
          }
        }
        for (const [grp, val] of Object.entries(merged)) {
          if (val <= 0) continue;
          const meta = ECON_GROUP_META[grp] ?? {
            shortLabel: grp,
            label: grp,
            color: "#94a3b8",
            kind: "current" as const,
          };
          const targetId = `econ-${grp}`;
          if (!fourthNodesMap.has(targetId)) {
            fourthNodesMap.set(targetId, {
              id: targetId,
              label: meta.shortLabel,
              sublabel: meta.label,
              color: meta.color,
            });
          }
          links.push({ source: nodeId, target: targetId, value: val });
        }
      }
    };

    for (const item of shownDzialy) {
      const nodeId = `dz-${item.dzial.code}`;
      nodes.push({
        id: nodeId,
        label: titleCaseDzial(item.dzial.name),
        sublabel: `Dział ${item.dzial.code} • ${item.dzial.rozdzialy.length} rozdziałów`,
        color: getDzialColor(item.dzial.code),
        clickable: true,
        meta: { drill: { type: "dzial", code: item.dzial.code } satisfies DrillSelection },
      });
      links.push({ source: hubId, target: nodeId, value: item.value });
      addDzialOutflows(nodeId, [item.dzial]);
    }

    if (hiddenDzialy.length > 0) {
      const hiddenSum = hiddenDzialy.reduce((acc, x) => acc + x.value, 0);
      const otherId = "dz-other";
      nodes.push({
        id: otherId,
        label: `Pozostałe działy (${hiddenDzialy.length})`,
        sublabel: hiddenDzialy.map((x) => `${x.dzial.code} ${titleCaseDzial(x.dzial.name)}`).slice(0, 4).join(", "),
        color: "#94a3b8",
        clickable: true,
        meta: {
          drill: {
            type: "other_dzialy",
            codes: hiddenDzialy.map((x) => x.dzial.code),
          } satisfies DrillSelection,
        },
      });
      links.push({ source: hubId, target: otherId, value: hiddenSum });
      addDzialOutflows(
        otherId,
        hiddenDzialy.map((x) => x.dzial),
      );
    }

    // Add surplus outflow if revenues > expenditures under narrow filter (e.g. Gmina-only)
    if (gap < -1) {
      nodes.push({
        id: "exp-surplus",
        label: "Nadwyżka (przepływ do części powiatowej)",
        color: "#cbd5e1",
      });
      links.push({ source: hubId, target: "exp-surplus", value: Math.abs(gap) });
    }

    for (const fn of fourthNodesMap.values()) {
      nodes.push(fn);
    }

    const headers =
      fourthCol === "none"
        ? ["Źródła finansowania", "Budżet Miasta", "Wydatki wg działów"]
        : [
            "Źródła finansowania",
            "Budżet Miasta",
            "Wydatki wg działów",
            fourthCol === "economic" ? "Rodzaj wydatku" : "Bieżące / Majątkowe",
          ];

    return { nodes, links, hubTotal, headers };
  }, [data, scope, kind, fourthCol, topN]);

  const handleNodeClick = (node: SankeyNodeInput) => {
    const targetDrill = node.meta?.drill as DrillSelection | undefined;
    if (targetDrill) {
      navigateDrill(targetDrill);
    }
  };

  return (
    <div className="space-y-4">
      {/* Controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Filter className="h-3.5 w-3.5" />
            <span>Szczebel:</span>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
              {(
                [
                  ["all", "Razem"],
                  ["gmina", "Gmina"],
                  ["powiat", "Powiat"],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setScope(val)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    scope === val
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <span>Typ:</span>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
              {(
                [
                  ["all", "Wszystkie"],
                  ["current", "Bieżące"],
                  ["capital", "Majątkowe"],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setKind(val)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    kind === val
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Layers className="h-3.5 w-3.5" />
            <span>4. kolumna:</span>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
              {(
                [
                  ["economic", "Rodzaj wydatku"],
                  ["kind", "Bieżące/Majątk."],
                  ["none", "Ukryj"],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setFourthCol(val)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    fourthCol === val
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span>Działy:</span>
          {[8, 10, 14, 25].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setTopN(n)}
              className={`rounded-md border px-2 py-1 text-xs font-medium transition ${
                topN === n
                  ? "border-sky-500 bg-sky-50 text-sky-700"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {n === 25 ? "Wszystkie" : `Top ${n}`}
            </button>
          ))}
        </div>
      </div>

      {/* Main Sankey or Drill-down */}
      {drill === null ? (
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Przepływ środków w budżecie {data.meta.city} na {data.meta.year} rok
              </h2>
              <p className="text-xs text-slate-500">
                Najedź na węzeł lub wstęgę, aby podświetlić przepływ.{" "}
                <span className="font-medium text-sky-700">
                  Kliknij dowolne źródło dochodów, deficyt lub dział wydatków, aby wejść w szczegóły.
                </span>
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-medium text-sky-700">
              <Sparkles className="h-3.5 w-3.5" />
              Bilans: {formatPlnCompact(mainGraph.hubTotal)}
            </div>
          </div>

          <SankeyDiagram
            nodes={mainGraph.nodes}
            links={mainGraph.links}
            totalReference={mainGraph.hubTotal}
            height={topN >= 14 ? 680 : 580}
            columnHeaders={mainGraph.headers}
            onNodeClick={handleNodeClick}
          />
        </div>
      ) : (
        <DrilldownPanel
          data={data}
          drill={drill}
          scope={scope}
          kind={kind}
          onBack={() => navigateDrill(null)}
          onSelectDzial={(code) => navigateDrill({ type: "dzial", code })}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Interactive Drill-down Panel
// ---------------------------------------------------------------------------

interface DrilldownPanelProps {
  data: BudgetDataset;
  drill: Exclude<DrillSelection, null>;
  scope: ScopeFilter;
  kind: KindFilter;
  onBack: () => void;
  onSelectDzial: (code: string) => void;
}

function DrilldownPanel({
  data,
  drill,
  scope,
  kind,
  onBack,
  onSelectDzial,
}: DrilldownPanelProps) {
  const src = sourceLabels(data.meta.city);
  if (drill.type === "dzial") {
    const dzial = data.expenditures.dzialy.find((d) => d.code === drill.code);
    if (!dzial) return null;
    const prevDzial = data.prevYearComparison.dzialy.find((d) => d.code === drill.code);
    const capDzial = data.capitalProjects.dzialy.find((d) => d.code === drill.code);
    const dzTotal = pickDzialAmount(dzial, scope, kind);
    const dzColor = getDzialColor(dzial.code);

    // Build Dział -> Rozdziały -> Economic Groups Sankey
    const nodes: SankeyNodeInput[] = [
      {
        id: "root",
        label: `${dzial.code} ${titleCaseDzial(dzial.name)}`,
        color: dzColor,
      },
    ];
    const links: SankeyLinkInput[] = [];
    const econNodes = new Map<string, SankeyNodeInput>();

    const sortedRoz = [...dzial.rozdzialy]
      .map((r) => ({
        roz: r,
        val:
          kind === "current"
            ? pickExpAmount(r.currentAmounts, scope)
            : kind === "capital"
              ? pickExpAmount(r.capitalAmounts, scope)
              : pickExpAmount(r.amounts, scope),
      }))
      .filter((x) => x.val > 0)
      .sort((a, b) => b.val - a.val);

    const topRoz = sortedRoz.slice(0, 12);
    const restRoz = sortedRoz.slice(12);

    const pushRozOutflows = (rozNodeId: string, rozList: typeof dzial.rozdzialy) => {
      const grouped: Record<string, number> = {};
      for (const r of rozList) {
        if (r.reserves.length > 0) {
          for (const res of r.reserves) collectLeaves(res.categories, scope, kind, grouped);
        } else {
          collectLeaves(r.categories, scope, kind, grouped);
        }
      }
      for (const [grp, val] of Object.entries(grouped)) {
        if (val <= 0) continue;
        const m = ECON_GROUP_META[grp] ?? {
          shortLabel: grp,
          label: grp,
          color: "#94a3b8",
          kind: "current" as const,
        };
        const eid = `e-${grp}`;
        if (!econNodes.has(eid)) {
          econNodes.set(eid, { id: eid, label: m.shortLabel, sublabel: m.label, color: m.color });
        }
        links.push({ source: rozNodeId, target: eid, value: val });
      }
    };

    for (const item of topRoz) {
      const rid = `r-${item.roz.code}`;
      nodes.push({
        id: rid,
        label: item.roz.name,
        sublabel: `Rozdział ${item.roz.code}`,
        color: dzColor,
      });
      links.push({ source: "root", target: rid, value: item.val });
      pushRozOutflows(rid, [item.roz]);
    }

    if (restRoz.length > 0) {
      const restVal = restRoz.reduce((a, b) => a + b.val, 0);
      nodes.push({
        id: "r-other",
        label: `Pozostałe rozdziały (${restRoz.length})`,
        color: "#94a3b8",
      });
      links.push({ source: "root", target: "r-other", value: restVal });
      pushRozOutflows(
        "r-other",
        restRoz.map((x) => x.roz),
      );
    }

    for (const en of econNodes.values()) nodes.push(en);

    return (
      <div className="space-y-4">
        <Breadcrumb
          trail={[`Budżet ${data.meta.year}`, `Dział ${dzial.code}: ${titleCaseDzial(dzial.name)}`]}
          onBack={onBack}
        />

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className="inline-flex rounded-md px-2 py-0.5 text-xs font-bold text-white font-mono-num"
                  style={{ backgroundColor: dzColor }}
                >
                  Dział {dzial.code}
                </span>
                <h2 className="text-lg font-bold text-slate-900">{titleCaseDzial(dzial.name)}</h2>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span>
                  Udział w budżecie:{" "}
                  <strong className="text-slate-800">
                    {formatPct(dzial.amounts.total, data.summary.expendituresTotal)}
                  </strong>
                </span>
                <span>•</span>
                <span>
                  Bieżące: <strong>{formatPlnCompact(dzial.currentAmounts.total)}</strong>
                </span>
                <span>•</span>
                <span>
                  Majątkowe: <strong className="text-emerald-700">{formatPlnCompact(dzial.capitalAmounts.total)}</strong>
                </span>
                {prevDzial && (
                  <>
                    <span>•</span>
                    <span>
                      vs {data.prevYearComparison.year}:{" "}
                      <strong
                        className={
                          dzial.amounts.total >= prevDzial.total ? "text-indigo-700" : "text-rose-700"
                        }
                      >
                        {formatDeltaPct(dzial.amounts.total, prevDzial.total)} (
                        {formatPlnCompact(dzial.amounts.total - prevDzial.total)})
                      </strong>
                    </span>
                  </>
                )}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xl font-bold text-slate-900 font-mono-num">
                {formatPlnCompact(dzTotal)}
              </div>
              <div className="text-xs text-slate-500 font-mono-num">
                {formatPlnExact(dzTotal, true)}
              </div>
            </div>
          </div>

          <SankeyDiagram
            nodes={nodes}
            links={links}
            totalReference={dzTotal}
            height={Math.max(360, Math.min(620, topRoz.length * 42 + 120))}
            columnHeaders={["Dział", "Rozdziały", "Rodzaj wydatku"]}
          />
        </div>

        {/* Full Rozdziały table + Reserves if 75818 + Linked Capital Projects */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
            <h3 className="mb-3 text-sm font-semibold text-slate-900">
              Rozdziały w dziale {dzial.code} ({dzial.rozdzialy.length})
            </h3>
            <div className="max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-white text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th className="py-2 pr-2 font-medium">Rozdział</th>
                    <th className="py-2 pr-2 text-right font-medium">Bieżące</th>
                    <th className="py-2 pr-2 text-right font-medium">Majątkowe</th>
                    <th className="py-2 text-right font-medium">Razem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedRoz.map(({ roz }) => (
                    <tr key={roz.code} className="hover:bg-slate-50">
                      <td className="py-2 pr-2">
                        <span className="mr-1.5 font-mono text-[11px] text-slate-400">{roz.code}</span>
                        <span className="font-medium text-slate-800">{roz.name}</span>
                        {roz.reserves.length > 0 && (
                          <div className="mt-1.5 ml-4 space-y-1 border-l-2 border-slate-200 pl-2.5 text-[11px] text-slate-600">
                            {roz.reserves.map((res) => (
                              <div key={res.index} className="flex justify-between gap-2">
                                <span>
                                  {res.index}. {res.name}
                                </span>
                                <span className="shrink-0 font-mono-num text-slate-700">
                                  {formatPlnCompact(res.amounts.total)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2 pr-2 text-right font-mono-num text-slate-600">
                        {roz.currentAmounts.total > 0 ? formatPlnCompact(roz.currentAmounts.total) : "—"}
                      </td>
                      <td className="py-2 pr-2 text-right font-mono-num text-emerald-700">
                        {roz.capitalAmounts.total > 0 ? formatPlnCompact(roz.capitalAmounts.total) : "—"}
                      </td>
                      <td className="py-2 text-right font-mono-num font-semibold text-slate-900">
                        {formatPlnCompact(roz.amounts.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
            <h3 className="mb-3 text-sm font-semibold text-slate-900">
              Powiązane inwestycje z Załącznika nr 3 (
              {capDzial
                ? capDzial.rozdzialy.reduce((a, r) => a + r.projects.length, 0)
                : 0}
              )
            </h3>
            {capDzial ? (
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {capDzial.rozdzialy.flatMap((r) =>
                  r.projects.map((p, idx) => (
                    <div
                      key={`${r.code}-${idx}`}
                      className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-medium text-slate-800">{p.name}</div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            Rozdział {r.code} • {r.name}
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono-num font-semibold text-emerald-700">
                          {formatPlnCompact(p.funding.total)}
                        </div>
                      </div>
                      {(p.funding.euFunds > 0 || p.funding.stateBudget > 0) && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10.5px]">
                          {p.funding.euFunds > 0 && (
                            <span className="rounded-full bg-blue-50 px-2 py-0.5 font-medium text-blue-700">
                              UE: {formatPlnCompact(p.funding.euFunds)}
                            </span>
                          )}
                          {p.funding.stateBudget > 0 && (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-700">
                              Budżet Państwa: {formatPlnCompact(p.funding.stateBudget)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )),
                )}
              </div>
            ) : (
              <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                Brak wyodrębnionych zadań majątkowych w Załączniku nr 3 dla tego działu.
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (drill.type === "other_dzialy") {
    const list = data.expenditures.dzialy
      .filter((d) => drill.codes.includes(d.code))
      .sort((a, b) => pickDzialAmount(b, scope, kind) - pickDzialAmount(a, scope, kind));
    const total = list.reduce((a, d) => a + pickDzialAmount(d, scope, kind), 0);

    return (
      <div className="space-y-4">
        <Breadcrumb trail={[`Budżet ${data.meta.year}`, `Pozostałe działy (${list.length})`]} onBack={onBack} />
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Pozostałe działy budżetowe — łącznie {formatPlnCompact(total)}
          </h2>
          <div className="divide-y divide-slate-100">
            {list.map((d) => {
              const v = pickDzialAmount(d, scope, kind);
              return (
                <button
                  key={d.code}
                  type="button"
                  onClick={() => onSelectDzial(d.code)}
                  className="flex w-full items-center justify-between py-2.5 text-left text-sm transition hover:bg-slate-50 px-2 rounded-lg"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: getDzialColor(d.code) }}
                    />
                    <span className="font-mono text-xs text-slate-400">{d.code}</span>
                    <span className="font-medium text-slate-800">{titleCaseDzial(d.name)}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono-num">
                    <span className="text-xs text-slate-400">
                      {formatPct(v, data.summary.expendituresTotal, 2)}
                    </span>
                    <span className="font-semibold text-slate-900">{formatPlnCompact(v)}</span>
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (drill.type === "deficit") {
    const fin = data.financing;
    const nodes: SankeyNodeInput[] = [
      ...fin.przychody.map((p) => ({
        id: `p-${p.paragraf}`,
        label: `§${p.paragraf} ${p.name.slice(0, 34)}`,
        sublabel: p.name,
        color: "#f59e0b",
      })),
      { id: "fin-hub", label: "Przychody ogółem", color: "#0f172a" },
      { id: "fin-def", label: "Pokrycie deficytu budżetu", color: "#ea580c" },
      ...fin.rozchody.map((r) => ({
        id: `r-${r.paragraf}`,
        label: `§${r.paragraf} ${r.name.slice(0, 34)}`,
        sublabel: r.name,
        color: "#64748b",
      })),
    ];
    const links: SankeyLinkInput[] = [
      ...fin.przychody.map((p) => ({ source: `p-${p.paragraf}`, target: "fin-hub", value: p.amount })),
      { source: "fin-hub", target: "fin-def", value: fin.deficit },
      ...fin.rozchody.map((r) => ({ source: "fin-hub", target: `r-${r.paragraf}`, value: r.amount })),
    ];

    return (
      <div className="space-y-4">
        <Breadcrumb
          trail={[`Budżet ${data.meta.year}`, `Finansowanie deficytu — Przychody i Rozchody (${src.financing})`]}
          onBack={onBack}
        />
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">
            Przychody ({formatPlnCompact(fin.przychodyTotal)}) = Deficyt (
            {formatPlnCompact(fin.deficit)}) + Rozchody / spłaty długu (
            {formatPlnCompact(fin.rozchodyTotal)})
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Miasto zaciąga nowe zobowiązania (kredyty, pożyczki, obligacje) nie tylko na pokrycie bieżącego deficytu, ale
            także na rolowanie przypadających w {data.meta.year} r. spłat wcześniejszych zobowiązań.
          </p>
          <div className="mt-4">
            <SankeyDiagram
              nodes={nodes}
              links={links}
              totalReference={fin.przychodyTotal}
              height={340}
              columnHeaders={["Źródła przychodów", "Przychody", "Przeznaczenie (deficyt + spłaty)"]}
            />
          </div>
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5 text-xs">
              <div className="font-semibold text-amber-900">Szczegóły przychodów ({src.financing})</div>
              <ul className="mt-2 space-y-1.5">
                {fin.przychodyNotes.map((n, i) => (
                  <li key={i} className="flex justify-between gap-3 text-slate-700">
                    <span>• {n.label}</span>
                    <span className="shrink-0 font-mono-num font-semibold">
                      {formatPlnExact(n.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
              <div className="font-semibold text-slate-900">Szczegóły rozchodów — spłaty</div>
              <ul className="mt-2 space-y-1.5">
                {fin.rozchodyNotes.map((n, i) => (
                  <li key={i} className="flex justify-between gap-3 text-slate-700">
                    <span>• {n.label}</span>
                    <span className="shrink-0 font-mono-num font-semibold">
                      {formatPlnExact(n.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Revenue drill-down (category, subgroup, or PIT/CIT)
  const ownCat = data.revenues.categories.find((c) => c.id === "dochody_wlasne");
  let title = "";
  let total = 0;
  let items: RevenueLineItem[] = [];
  let subgroups: RevenueSubgroup[] = [];

  if (drill.type === "revenue_pit_cit" && ownCat) {
    const sub = ownCat.subgroups.find((s) => s.name.toLowerCase().includes("udział w podatkach"));
    const match = sub?.items.find((i) =>
      drill.which === "pit"
        ? i.name.toLowerCase().includes("fizycznych")
        : i.name.toLowerCase().includes("prawnych"),
    );
    if (match) {
      title = drill.which === "pit" ? "Udział w podatku PIT" : "Udział w podatku CIT";
      total = pickRevAmount(match.amounts, scope, kind);
      items = [match];
    }
  } else if (drill.type === "revenue_subgroup" && ownCat) {
    const sub = ownCat.subgroups.find((s) => s.name === drill.subgroupName);
    if (sub) {
      title = drill.label;
      total = pickRevAmount(sub.amounts, scope, kind);
      items = sub.items;
    }
  } else if (drill.type === "revenue_category") {
    const cat: RevenueCategory | undefined = data.revenues.categories.find(
      (c) => c.id === drill.categoryId,
    );
    if (cat) {
      title = drill.label;
      total = pickRevAmount(cat.amounts, scope, kind);
      subgroups = cat.subgroups;
      items = cat.items;
    }
  }

  // Build detail Sankey for revenue breakdown
  const revNodes: SankeyNodeInput[] = [{ id: "rev-root", label: title, color: "#0d9488" }];
  const revLinks: SankeyLinkInput[] = [];

  if (subgroups.length > 0) {
    subgroups.forEach((sg, si) => {
      const sv = pickRevAmount(sg.amounts, scope, kind);
      if (sv <= 0) return;
      const sgId = `sg-${si}`;
      revNodes.push({ id: sgId, label: sg.name, color: "#0284c7" });
      revLinks.push({ source: "rev-root", target: sgId, value: sv });
      const topItems = [...sg.items]
        .map((it) => ({ it, v: pickRevAmount(it.amounts, scope, kind) }))
        .filter((x) => x.v > 0)
        .sort((a, b) => b.v - a.v)
        .slice(0, 6);
      topItems.forEach(({ it, v }, ii) => {
        const iid = `it-${si}-${ii}`;
        revNodes.push({ id: iid, label: it.name, color: "#2563eb" });
        revLinks.push({ source: sgId, target: iid, value: v });
      });
    });
  } else {
    const sorted = [...items]
      .map((it) => ({ it, v: pickRevAmount(it.amounts, scope, kind) }))
      .filter((x) => x.v > 0)
      .sort((a, b) => b.v - a.v);
    sorted.slice(0, 12).forEach(({ it, v }, i) => {
      const iid = `it-${i}`;
      revNodes.push({ id: iid, label: it.name, color: "#0284c7" });
      revLinks.push({ source: "rev-root", target: iid, value: v });
    });
    if (sorted.length > 12) {
      const rest = sorted.slice(12).reduce((a, b) => a + b.v, 0);
      revNodes.push({ id: "it-rest", label: `Pozostałe pozycje (${sorted.length - 12})`, color: "#94a3b8" });
      revLinks.push({ source: "rev-root", target: "it-rest", value: rest });
    }
  }

  return (
    <div className="space-y-4">
      <Breadcrumb trail={[`Budżet ${data.meta.year}`, `Dochody: ${title}`]} onBack={onBack} />
      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
        <div className="mb-4 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500">
              {formatPct(total, data.summary.revenuesTotal)} wszystkich dochodów Miasta ({src.revenues})
            </p>
          </div>
          <div className="text-right">
            <div className="text-xl font-bold text-teal-700 font-mono-num">
              {formatPlnCompact(total)}
            </div>
            <div className="text-xs text-slate-500 font-mono-num">
              {formatPlnExact(total, true)}
            </div>
          </div>
        </div>

        {revLinks.length > 1 && (
          <div className="mb-5">
            <SankeyDiagram
              nodes={revNodes}
              links={revLinks}
              totalReference={total}
              height={Math.max(280, Math.min(500, revNodes.length * 32 + 80))}
            />
          </div>
        )}

        {/* Line-item breakdown table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3 font-medium">Pozycja / Wyszczególnienie</th>
                <th className="py-2 pr-3 font-medium">Klasyfikacja</th>
                <th className="py-2 pr-3 text-right font-medium">Bieżące</th>
                <th className="py-2 pr-3 text-right font-medium">Majątkowe</th>
                <th className="py-2 text-right font-medium">Plan {data.meta.year}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(subgroups.length > 0 ? subgroups.flatMap((sg) => sg.items) : items).map((it, idx) => (
                <RevenueLineRow key={idx} item={it} depth={0} />
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
          <Info className="h-3.5 w-3.5" />
          <span>Źródło kwot: {src.revenues} (plan dochodów Miasta).</span>
        </div>
      </div>
    </div>
  );
}

function RevenueLineRow({ item, depth }: { item: RevenueLineItem; depth: number }) {
  const [open, setOpen] = useState(false);
  const hasDetails = item.details.length > 0;
  const cur = item.amounts.currentGmina + item.amounts.currentPowiat;
  const cap = item.amounts.capitalGmina + item.amounts.capitalPowiat;
  const cls = [item.dzial, item.rozdzial, item.paragraf].filter(Boolean).join(" / ");

  return (
    <>
      <tr
        className={`hover:bg-slate-50 ${hasDetails ? "cursor-pointer" : ""}`}
        onClick={() => hasDetails && setOpen((o) => !o)}
      >
        <td className="py-2 pr-3" style={{ paddingLeft: `${depth * 18}px` }}>
          <div className="flex items-center gap-1.5">
            {hasDetails ? (
              <ChevronRight
                className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition ${open ? "rotate-90" : ""}`}
              />
            ) : (
              <span className="inline-block w-3.5" />
            )}
            <span className={depth === 0 ? "font-medium text-slate-800" : "text-slate-600"}>
              {item.name}
            </span>
          </div>
        </td>
        <td className="py-2 pr-3 font-mono text-[11px] text-slate-400">{cls || "—"}</td>
        <td className="py-2 pr-3 text-right font-mono-num text-slate-600">
          {cur > 0 ? formatPlnCompact(cur) : "—"}
        </td>
        <td className="py-2 pr-3 text-right font-mono-num text-emerald-700">
          {cap > 0 ? formatPlnCompact(cap) : "—"}
        </td>
        <td className="py-2 text-right font-mono-num font-semibold text-slate-900">
          {formatPlnExact(item.amounts.total)}
        </td>
      </tr>
      {open &&
        item.details.map((det, i) => <RevenueLineRow key={i} item={det} depth={depth + 1} />)}
    </>
  );
}

function Breadcrumb({ trail, onBack }: { trail: string[]; onBack: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:text-sky-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Wróć do pełnego diagramu
        </button>
        <div className="flex items-center gap-1 text-xs text-slate-500">
          {trail.map((part, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-slate-300" />}
              <span className={i === trail.length - 1 ? "font-semibold text-slate-800" : ""}>
                {part}
              </span>
            </span>
          ))}
        </div>
      </div>
      <CopyLinkButton compact label="Kopiuj link do szczegółów" />
    </div>
  );
}
