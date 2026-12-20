import { useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ExternalLink,
  Landmark,
  Layers,
  Scale,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import type { BudgetDataset } from "../types/budget";
import { formatDeltaPct, formatPct, formatPlnCompact, formatPlnExact } from "../utils/format";

interface KpiStripProps {
  data: BudgetDataset;
  onJumpToView?: (view: string) => void;
}

export function KpiStrip({ data, onJumpToView }: KpiStripProps) {
  const [showAudit, setShowAudit] = useState(false);
  const { summary, meta } = data;
  const yoyDiff = summary.expendituresTotal - summary.prevYearExpendituresTotal;
  const yoyUp = yoyDiff >= 0;
  const passedCount = meta.validation.checks.filter((c) => c.passed).length;
  const totalCount = meta.validation.checks.length;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {/* Dochody */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Dochody ogółem</span>
            <Wallet className="h-3.5 w-3.5 text-teal-600" />
          </div>
          <div
            className="mt-1.5 text-lg font-bold tracking-tight text-slate-900 font-mono-num"
            title={formatPlnExact(summary.revenuesTotal, true)}
          >
            {formatPlnCompact(summary.revenuesTotal)}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-teal-500" />
            <span>Bieżące {formatPct(summary.revenuesCurrent, summary.revenuesTotal)}</span>
          </div>
        </div>

        {/* Wydatki */}
        <div
          onClick={() => onJumpToView?.("expenditures")}
          className="cursor-pointer rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-xs transition hover:border-sky-300"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Wydatki ogółem</span>
            <Layers className="h-3.5 w-3.5 text-sky-600" />
          </div>
          <div
            className="mt-1.5 text-lg font-bold tracking-tight text-slate-900 font-mono-num"
            title={formatPlnExact(summary.expendituresTotal, true)}
          >
            {formatPlnCompact(summary.expendituresTotal)}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-sky-500" />
            <span>Bieżące {formatPct(summary.expendituresCurrent, summary.expendituresTotal)}</span>
          </div>
        </div>

        {/* Deficyt */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Deficyt budżetowy</span>
            <Scale className="h-3.5 w-3.5 text-amber-600" />
          </div>
          <div
            className="mt-1.5 text-lg font-bold tracking-tight text-amber-700 font-mono-num"
            title={formatPlnExact(summary.deficit, true)}
          >
            {formatPlnCompact(summary.deficit)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {formatPct(summary.deficit, summary.expendituresTotal)} wydatków • Przych.{" "}
            {formatPlnCompact(summary.inflowsTotal)}
          </div>
        </div>

        {/* Inwestycje */}
        <div
          onClick={() => onJumpToView?.("investments")}
          className="cursor-pointer rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-xs transition hover:border-emerald-300"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Wydatki majątkowe</span>
            <Building2 className="h-3.5 w-3.5 text-emerald-600" />
          </div>
          <div
            className="mt-1.5 text-lg font-bold tracking-tight text-emerald-700 font-mono-num"
            title={formatPlnExact(summary.expendituresCapital, true)}
          >
            {formatPlnCompact(summary.expendituresCapital)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {formatPct(summary.expendituresCapital, summary.expendituresTotal)} budżetu •{" "}
            {data.capitalProjects.dzialy.reduce(
              (acc, d) => acc + d.rozdzialy.reduce((a, r) => a + r.projects.length, 0),
              0,
            )}{" "}
            zadań
          </div>
        </div>

        {/* Zmiana r/r */}
        <div
          onClick={() => onJumpToView?.("expenditures")}
          className="cursor-pointer rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-xs transition hover:border-indigo-300"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Zmiana vs {meta.comparisonYear ?? meta.year - 1}</span>
            {yoyUp ? (
              <TrendingUp className="h-3.5 w-3.5 text-indigo-600" />
            ) : (
              <TrendingDown className="h-3.5 w-3.5 text-rose-600" />
            )}
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-lg font-bold tracking-tight text-slate-900 font-mono-num">
              {formatDeltaPct(summary.expendituresTotal, summary.prevYearExpendituresTotal)}
            </span>
            <span className="inline-flex items-center text-[11px] font-medium text-indigo-600">
              {yoyUp ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
              {formatPlnCompact(Math.abs(yoyDiff))}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {data.prevYearComparison.basisLabel ?? meta.comparisonYear}: {formatPlnCompact(summary.prevYearExpendituresTotal)}
          </div>
        </div>

        {/* Zadłużenie + Audit trigger */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Stan zobowiązań</span>
            <Landmark className="h-3.5 w-3.5 text-rose-600" />
          </div>
          <div
            className="mt-1.5 text-lg font-bold tracking-tight text-slate-900 font-mono-num"
            title={formatPlnExact(summary.debtTotal, true)}
          >
            {formatPlnCompact(summary.debtTotal)}
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
            <span>
              {data.debt.asOfLabel.startsWith("prognoza") ? "prognoza na" : "na"} {summary.debtAsOf}
            </span>
            <button
              type="button"
              onClick={() => setShowAudit(true)}
              className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
              title="Pokaż raport walidacji matematycznej ekstraktora PDF"
            >
              <CheckCircle2 className="h-3 w-3" />
              {passedCount}/{totalCount} OK
            </button>
          </div>
        </div>
      </div>

      {/* Validation Audit Modal */}
      {showAudit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
          onClick={() => setShowAudit(false)}
        >
          <div
            className="max-h-[85vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Raport walidacji matematycznej ({passedCount}/{totalCount} testów)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Źródło:{" "}
                  {meta.sourceUrl ? (
                    <a
                      href={meta.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-sky-700 underline decoration-sky-300 underline-offset-2 hover:text-sky-900"
                    >
                      <span>{meta.sourceFile}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  ) : (
                    <span className="font-mono">{meta.sourceFile}</span>
                  )}{" "}
                  ({meta.pages} stron) • Wyekstrahowano:{" "}
                  {new Date(meta.extractedAt).toLocaleString("pl-PL")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAudit(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-[65vh] overflow-y-auto p-4">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-medium">Sekcja</th>
                    <th className="py-2 pr-3 font-medium">Kontrola</th>
                    <th className="py-2 pr-3 text-right font-medium">PDF</th>
                    <th className="py-2 pr-3 text-right font-medium">Suma pozycji</th>
                    <th className="py-2 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {meta.validation.checks.map((chk, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70">
                      <td className="py-2 pr-3 font-medium text-slate-700">{chk.section}</td>
                      <td className="py-2 pr-3 text-slate-600">{chk.description}</td>
                      <td className="py-2 pr-3 text-right font-mono-num text-slate-700">
                        {formatPlnExact(chk.expected, true)}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono-num text-slate-700">
                        {formatPlnExact(chk.actual, true)}
                      </td>
                      <td className="py-2 text-right">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            chk.passed
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {chk.passed ? "OK" : `Różnica ${formatPlnExact(chk.diff, true)}`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {data.debt.items.length > 0 && (
                <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
                  <div className="text-xs font-semibold text-slate-700">
                    Struktura zadłużenia ({data.debt.asOfLabel || data.debt.asOf})
                  </div>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {data.debt.items.map((item, i) => (
                      <div key={i}>
                        <div className="flex justify-between font-medium text-slate-800">
                          <span>{item.label}</span>
                          <span className="font-mono-num">{formatPlnExact(item.amount, true)}</span>
                        </div>
                        {item.children.map((ch, j) => (
                          <div key={j} className="ml-4 mt-0.5 flex justify-between text-slate-600">
                            <span>• {ch.label}</span>
                            <span className="font-mono-num">{formatPlnExact(ch.amount, true)}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                  {data.debt.footnote && (
                    <p className="mt-2 text-[11px] text-slate-500">{data.debt.footnote}</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
