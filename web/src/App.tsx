import { useEffect, useRef } from "react";
import {
  Building2,
  ClipboardList,
  ExternalLink,
  GitFork,
  GraduationCap,
  MapPin,
  RotateCcw,
  TableProperties,
  Upload,
} from "lucide-react";
import { useBudgetData } from "./hooks/useBudgetData";
import { KpiStrip } from "./components/KpiStrip";
import { CitySelect } from "./components/CitySelect";
import { CopyLinkButton } from "./components/CopyLinkButton";
import { Footer } from "./components/Footer";
import { SankeyView } from "./views/SankeyView";
import { ExpendituresView } from "./views/ExpendituresView";
import { InvestmentsView } from "./views/InvestmentsView";
import { TasksView } from "./views/TasksView";
import { SchoolsView } from "./views/SchoolsView";
import { DistrictsView } from "./views/DistrictsView";
import { buildHashUrl, useHashRoute, type TabId } from "./utils/urlState";

const TABS: Array<{ id: TabId; label: string; icon: typeof GitFork }> = [
  { id: "sankey", label: "Przepływy (Sankey)", icon: GitFork },
  { id: "expenditures", label: "Wydatki i porównanie r/r", icon: TableProperties },
  { id: "investments", label: "Inwestycje i WPI", icon: Building2 },
  { id: "tasks", label: "Zadania, Jednostki i Dotacje", icon: ClipboardList },
  { id: "schools", label: "Oświata", icon: GraduationCap },
  { id: "districts", label: "Osiedla", icon: MapPin },
];

export default function App() {
  const { data, loading, error, loadFromFile, resetToDefault, isCustomFile } = useBudgetData();
  const { route, navigate } = useHashRoute();
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (data) {
      document.title = `Budżet Miasta ${data.meta.city} ${data.meta.year} — Eksplorator przepływów`;
    }
  }, [data]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-3 border-slate-200 border-t-sky-600" />
          <p className="mt-3 text-sm font-medium text-slate-600">Ładowanie danych budżetowych...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-base font-bold text-rose-700">Nie udało się załadować budżetu</h1>
          <p className="mt-2 text-xs text-slate-600">{error}</p>
          <p className="mt-3 text-xs text-slate-400">
            Uruchom ekstraktor PDF (`uv run budzet-extract ... -o ../web/public/data/budget.json`)
            lub wczytaj lokalny plik `budget.json`.
          </p>
        </div>
      </div>
    );
  }

  const activeTab = route.tab;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      {/* Sticky top header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="flex items-center gap-3">
              <a
                href={buildHashUrl("sankey")}
                onClick={(e) => {
                  e.preventDefault();
                  navigate("sankey");
                }}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-sm font-bold text-white shadow-xs transition hover:bg-sky-700"
                title="Wróć na stronę główną (Przepływy)"
              >
                {String(data.meta.year).slice(-2)}
              </a>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                    Budżet Miasta {data.meta.city} — {data.meta.year}
                  </h1>
                  <span className="hidden rounded-full border border-amber-200/80 bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 sm:inline-block">
                    Projekt / Załączniki ({data.meta.pages} str.)
                  </span>
                </div>
                <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                  <span>Interaktywny eksplorator dochodów, wydatków, inwestycji i zadań • dane z</span>
                  {data.meta.sourceUrl ? (
                    <a
                      href={data.meta.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-sky-700 underline decoration-sky-300 underline-offset-2 hover:text-sky-900"
                      title={data.meta.sourceFile}
                    >
                      <span>BIP {data.meta.city} ({data.meta.sourceFile})</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  ) : (
                    <span className="font-mono text-slate-600">{data.meta.sourceFile}</span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <CitySelect activeCity={data.meta.city} />
              <CopyLinkButton />
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void loadFromFile(f);
                  e.target.value = "";
                }}
              />
              {isCustomFile && (
                <button
                  type="button"
                  onClick={resetToDefault}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Domyślny plik
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:border-sky-300 hover:text-sky-700"
                title="Wczytaj inny wygenerowany plik budget.json, aby porównać wersję po zmianach Rady"
              >
                <Upload className="h-3.5 w-3.5" />
                Wczytaj budget.json
              </button>
            </div>
          </div>

          {/* Navigation tabs (real anchor links for right-click -> copy link / open in new tab) */}
          <nav className="-mb-px flex gap-1 overflow-x-auto">
            {TABS.filter((t) => t.id !== "districts" || data.districts.osiedla.length > 0).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <a
                  key={tab.id}
                  href={buildHashUrl(tab.id)}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    navigate(tab.id);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                    isActive
                      ? "border-sky-600 text-sky-700"
                      : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.id === "schools"
                    ? `${tab.label} (${data.schools.items.length})`
                    : tab.id === "districts"
                      ? `${tab.label} (${data.districts.osiedla.length})`
                      : tab.label}
                </a>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 pt-5 sm:px-6">
        <KpiStrip
          data={data}
          onJumpToView={(view) => navigate(view as TabId)}
        />

        {activeTab === "sankey" && (
          <SankeyView data={data} route={route} navigate={navigate} />
        )}
        {activeTab === "expenditures" && (
          <ExpendituresView data={data} route={route} navigate={navigate} />
        )}
        {activeTab === "investments" && (
          <InvestmentsView data={data} route={route} navigate={navigate} />
        )}
        {activeTab === "tasks" && (
          <TasksView data={data} route={route} navigate={navigate} />
        )}
        {activeTab === "schools" && (
          <SchoolsView data={data} route={route} navigate={navigate} />
        )}
        {activeTab === "districts" && (
          <DistrictsView data={data} route={route} navigate={navigate} />
        )}
      </main>

      <Footer />
    </div>
  );
}
