import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  sankey as d3Sankey,
  sankeyLinkHorizontal,
  sankeyJustify,
  type SankeyGraph,
  type SankeyNode,
} from "d3-sankey";
import { formatPct, formatPlnCompact, formatPlnExact } from "../utils/format";

export interface SankeyNodeInput {
  id: string;
  label: string;
  sublabel?: string;
  color: string;
  column?: number;
  clickable?: boolean;
  meta?: Record<string, unknown>;
}

export interface SankeyLinkInput {
  source: string;
  target: string;
  value: number;
  color?: string;
}

interface SankeyDiagramProps {
  nodes: SankeyNodeInput[];
  links: SankeyLinkInput[];
  totalReference: number;
  height?: number;
  columnHeaders?: string[];
  onNodeClick?: (node: SankeyNodeInput) => void;
}

type LayoutNode = SankeyNode<SankeyNodeInput, SankeyLinkInput>;

interface TooltipState {
  x: number;
  y: number;
  title: string;
  subtitle?: string;
  value: number;
  pctOfTotal: string;
  extra?: string;
  clickable?: boolean;
}

export function SankeyDiagram({
  nodes,
  links,
  totalReference,
  height = 560,
  columnHeaders,
  onNodeClick,
}: SankeyDiagramProps) {
  const uid = useId().replace(/:/g, "");
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1100);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredLinkIdx, setHoveredLinkIdx] = useState<number | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 200) {
          setWidth(Math.floor(entry.contentRect.width));
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const margin = useMemo(() => {
    const side = width < 720 ? 110 : width < 1024 ? 175 : 225;
    return { top: columnHeaders ? 34 : 14, right: side, bottom: 18, left: side };
  }, [width, columnHeaders]);

  const layout = useMemo<SankeyGraph<SankeyNodeInput, SankeyLinkInput> | null>(() => {
    const validLinks = links.filter((l) => l.value > 0);
    if (!nodes.length || !validLinks.length) return null;

    const usedIds = new Set<string>();
    for (const l of validLinks) {
      usedIds.add(l.source);
      usedIds.add(l.target);
    }
    const filteredNodes = nodes.filter((n) => usedIds.has(n.id)).map((n) => ({ ...n }));
    if (!filteredNodes.length) return null;

    const gen = d3Sankey<SankeyNodeInput, SankeyLinkInput>()
      .nodeId((d) => d.id)
      .nodeAlign(sankeyJustify)
      .nodeWidth(16)
      .nodePadding(11)
      .iterations(36)
      .extent([
        [margin.left, margin.top],
        [Math.max(margin.left + 200, width - margin.right), height - margin.bottom],
      ]);

    return gen({
      nodes: filteredNodes,
      links: validLinks.map((l) => ({ ...l })),
    });
  }, [nodes, links, width, height, margin]);

  const linkPath = useMemo(() => sankeyLinkHorizontal<SankeyNodeInput, SankeyLinkInput>(), []);

  // Precompute connected sets for hover highlighting
  const activeSet = useMemo(() => {
    if (!layout) return { nodes: null as Set<string> | null, links: null as Set<number> | null };

    if (hoveredLinkIdx !== null) {
      const lnk = layout.links[hoveredLinkIdx];
      if (!lnk) return { nodes: null, links: null };
      const s = lnk.source as LayoutNode;
      const t = lnk.target as LayoutNode;
      return {
        nodes: new Set([s.id, t.id]),
        links: new Set([hoveredLinkIdx]),
      };
    }

    if (hoveredNodeId !== null) {
      const connectedNodes = new Set<string>([hoveredNodeId]);
      const connectedLinks = new Set<number>();
      layout.links.forEach((lnk, idx) => {
        const s = lnk.source as LayoutNode;
        const t = lnk.target as LayoutNode;
        if (s.id === hoveredNodeId || t.id === hoveredNodeId) {
          connectedLinks.add(idx);
          connectedNodes.add(s.id);
          connectedNodes.add(t.id);
        }
      });
      return { nodes: connectedNodes, links: connectedLinks };
    }

    return { nodes: null, links: null };
  }, [layout, hoveredNodeId, hoveredLinkIdx]);

  // Distinct X positions of columns for optional column headers
  const colPositions = useMemo(() => {
    if (!layout) return [];
    const xs = new Map<number, number[]>();
    for (const n of layout.nodes) {
      const depth = n.depth ?? 0;
      const arr = xs.get(depth) ?? [];
      arr.push(((n.x0 ?? 0) + (n.x1 ?? 0)) / 2);
      xs.set(depth, arr);
    }
    return Array.from(xs.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([depth, vals]) => ({
        depth,
        x: vals.reduce((a, b) => a + b, 0) / vals.length,
      }));
  }, [layout]);

  const maxDepth = useMemo(
    () => (layout ? Math.max(...layout.nodes.map((n) => n.depth ?? 0), 0) : 0),
    [layout],
  );

  const handleMouseMove = (e: React.MouseEvent, state: Omit<TooltipState, "x" | "y">) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTooltip({
      ...state,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  if (!layout) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-sm text-slate-500">
        Brak przepływów spełniających wybrane filtry.
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative w-full select-none overflow-x-auto">
      <svg width={width} height={height} className="block overflow-visible">
        <defs>
          {layout.links.map((lnk, idx) => {
            const s = lnk.source as LayoutNode;
            const t = lnk.target as LayoutNode;
            const gradId = `sg-${uid}-${idx}`;
            return (
              <linearGradient
                key={gradId}
                id={gradId}
                gradientUnits="userSpaceOnUse"
                x1={s.x1 ?? 0}
                x2={t.x0 ?? 0}
              >
                <stop offset="0%" stopColor={lnk.color ?? s.color} />
                <stop offset="100%" stopColor={lnk.color ?? t.color} />
              </linearGradient>
            );
          })}
        </defs>

        {/* Optional column headers */}
        {columnHeaders &&
          colPositions.map((col, idx) => {
            const title = columnHeaders[idx];
            if (!title) return null;
            const anchor =
              idx === 0 ? "end" : idx === colPositions.length - 1 ? "start" : "middle";
            const xPos =
              idx === 0
                ? col.x - 10
                : idx === colPositions.length - 1
                  ? col.x + 10
                  : col.x;
            return (
              <text
                key={idx}
                x={xPos}
                y={16}
                textAnchor={anchor}
                className="fill-slate-400 text-[11px] font-semibold uppercase tracking-wider"
              >
                {title}
              </text>
            );
          })}

        {/* Links */}
        <g fill="none">
          {layout.links.map((lnk, idx) => {
            const d = linkPath(lnk);
            if (!d) return null;
            const s = lnk.source as LayoutNode;
            const t = lnk.target as LayoutNode;
            const isHighlighted = activeSet.links ? activeSet.links.has(idx) : false;
            const isDimmed = activeSet.links !== null && !isHighlighted;
            const strokeOpacity = isHighlighted ? 0.68 : isDimmed ? 0.08 : 0.32;

            return (
              <path
                key={idx}
                d={d}
                stroke={`url(#sg-${uid}-${idx})`}
                strokeWidth={Math.max(1.5, lnk.width ?? 1)}
                strokeOpacity={strokeOpacity}
                className="sankey-link cursor-pointer"
                onMouseEnter={(e) => {
                  setHoveredLinkIdx(idx);
                  handleMouseMove(e, {
                    title: `${s.label} → ${t.label}`,
                    value: lnk.value,
                    pctOfTotal: formatPct(lnk.value, totalReference),
                    extra: `${formatPct(lnk.value, s.value ?? lnk.value)} ze źródła • ${formatPct(
                      lnk.value,
                      t.value ?? lnk.value,
                    )} w celu`,
                  });
                }}
                onMouseMove={(e) =>
                  handleMouseMove(e, {
                    title: `${s.label} → ${t.label}`,
                    value: lnk.value,
                    pctOfTotal: formatPct(lnk.value, totalReference),
                    extra: `${formatPct(lnk.value, s.value ?? lnk.value)} ze źródła • ${formatPct(
                      lnk.value,
                      t.value ?? lnk.value,
                    )} w celu`,
                  })
                }
                onMouseLeave={() => {
                  setHoveredLinkIdx(null);
                  setTooltip(null);
                }}
                onClick={() => {
                  if (t.clickable && onNodeClick) onNodeClick(t);
                  else if (s.clickable && onNodeClick) onNodeClick(s);
                }}
              />
            );
          })}
        </g>

        {/* Nodes & Labels */}
        <g>
          {layout.nodes.map((node) => {
            const x0 = node.x0 ?? 0;
            const x1 = node.x1 ?? 0;
            const y0 = node.y0 ?? 0;
            const y1 = node.y1 ?? 0;
            const nodeH = Math.max(2, y1 - y0);
            const nodeW = Math.max(4, x1 - x0);
            const val = node.value ?? 0;
            const depth = node.depth ?? 0;

            const isHighlighted = activeSet.nodes ? activeSet.nodes.has(node.id) : false;
            const isDimmed = activeSet.nodes !== null && !isHighlighted;

            // Label placement: col 0 -> outside left; last col -> outside right; middle cols -> smart side
            const isFirst = depth === 0;
            const isLast = depth === maxDepth;
            let labelX = x1 + 8;
            let textAnchor: "start" | "end" | "middle" = "start";

            if (isFirst) {
              labelX = x0 - 8;
              textAnchor = "end";
            } else if (isLast) {
              labelX = x1 + 8;
              textAnchor = "start";
            } else if (depth === 1 && maxDepth >= 3) {
              // Hub column in 4-column layout: place label neatly centered above or inside
              labelX = (x0 + x1) / 2;
              textAnchor = "middle";
            } else {
              // Intermediate column (e.g. Dzialy in 4-col layout): place label on left side of node
              labelX = x0 - 8;
              textAnchor = "end";
            }

            const showCompactOnly = nodeH < 24;
            const isHub = depth === 1 && maxDepth >= 2 && nodeH > 120 && layout.nodes.filter((n) => n.depth === depth).length === 1;
            const maxChars = width < 900 ? 22 : isFirst || isLast ? 30 : 24;
            const displayLabel =
              node.label.length > maxChars ? `${node.label.slice(0, maxChars - 1)}…` : node.label;

            return (
              <g
                key={node.id}
                className={`sankey-node ${node.clickable ? "cursor-pointer" : "cursor-default"}`}
                opacity={isDimmed ? 0.28 : 1}
                onMouseEnter={(e) => {
                  setHoveredNodeId(node.id);
                  handleMouseMove(e, {
                    title: node.label,
                    subtitle: node.sublabel,
                    value: val,
                    pctOfTotal: formatPct(val, totalReference),
                    clickable: node.clickable,
                  });
                }}
                onMouseMove={(e) =>
                  handleMouseMove(e, {
                    title: node.label,
                    subtitle: node.sublabel,
                    value: val,
                    pctOfTotal: formatPct(val, totalReference),
                    clickable: node.clickable,
                  })
                }
                onMouseLeave={() => {
                  setHoveredNodeId(null);
                  setTooltip(null);
                }}
                onClick={() => {
                  if (node.clickable && onNodeClick) onNodeClick(node);
                }}
              >
                <rect
                  x={x0}
                  y={y0}
                  width={nodeW}
                  height={nodeH}
                  rx={3}
                  fill={node.color}
                  stroke={isHighlighted ? "#0f172a" : "rgba(255,255,255,0.6)"}
                  strokeWidth={isHighlighted ? 1.5 : 0.75}
                />

                {isHub ? (
                  <g>
                    <rect
                      x={labelX - 78}
                      y={(y0 + y1) / 2 - 22}
                      width={156}
                      height={44}
                      rx={8}
                      fill="rgba(15, 23, 42, 0.92)"
                      stroke="rgba(255,255,255,0.2)"
                    />
                    <text
                      x={labelX}
                      y={(y0 + y1) / 2 - 5}
                      textAnchor="middle"
                      className="fill-white text-[11px] font-semibold"
                    >
                      {node.label}
                    </text>
                    <text
                      x={labelX}
                      y={(y0 + y1) / 2 + 12}
                      textAnchor="middle"
                      className="fill-sky-300 text-[11px] font-bold font-mono-num"
                    >
                      {formatPlnCompact(val)}
                    </text>
                  </g>
                ) : nodeH >= 11 ? (
                  <g pointerEvents="none">
                    {/* Subtle white halo for intermediate column labels over ribbons */}
                    <text
                      x={labelX}
                      y={showCompactOnly ? (y0 + y1) / 2 + 3.5 : (y0 + y1) / 2 - 3}
                      textAnchor={textAnchor}
                      className="fill-slate-800 text-[11.5px] font-semibold"
                      style={{
                        paintOrder: "stroke",
                        stroke: "rgba(255,255,255,0.92)",
                        strokeWidth: 3.5,
                        strokeLinejoin: "round",
                      }}
                    >
                      {displayLabel}
                      {showCompactOnly ? ` · ${formatPlnCompact(val)}` : ""}
                    </text>
                    {!showCompactOnly && (
                      <text
                        x={labelX}
                        y={(y0 + y1) / 2 + 11}
                        textAnchor={textAnchor}
                        className="fill-slate-500 text-[10.5px] font-medium font-mono-num"
                        style={{
                          paintOrder: "stroke",
                          stroke: "rgba(255,255,255,0.92)",
                          strokeWidth: 3,
                          strokeLinejoin: "round",
                        }}
                      >
                        {formatPlnCompact(val)} ({formatPct(val, totalReference)})
                      </text>
                    )}
                  </g>
                ) : null}
              </g>
            );
          })}
        </g>
      </svg>

      {/* Floating Tooltip */}
      {tooltip && (
        <div
          className="pointer-events-none absolute z-30 w-64 rounded-xl border border-slate-200/90 bg-slate-900/95 p-3 text-white shadow-xl backdrop-blur-xs"
          style={{
            left: Math.min(Math.max(12, tooltip.x + 16), Math.max(12, width - 276)),
            top: Math.max(8, Math.min(tooltip.y - 16, height - 110)),
          }}
        >
          <div className="text-xs font-semibold leading-snug text-white">{tooltip.title}</div>
          {tooltip.subtitle && (
            <div className="mt-0.5 text-[11px] text-slate-300">{tooltip.subtitle}</div>
          )}
          <div className="mt-2 flex items-baseline justify-between border-t border-slate-700/80 pt-1.5">
            <span className="text-sm font-bold text-sky-300 font-mono-num">
              {formatPlnCompact(tooltip.value)}
            </span>
            <span className="text-xs font-semibold text-slate-300 font-mono-num">
              {tooltip.pctOfTotal}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 font-mono-num">
            {formatPlnExact(tooltip.value, true)}
          </div>
          {tooltip.extra && (
            <div className="mt-1 text-[10.5px] text-slate-300">{tooltip.extra}</div>
          )}
          {tooltip.clickable && (
            <div className="mt-1.5 text-[10.5px] font-medium text-emerald-300">
              Kliknij, aby rozbić szczegóły →
            </div>
          )}
        </div>
      )}
    </div>
  );
}
