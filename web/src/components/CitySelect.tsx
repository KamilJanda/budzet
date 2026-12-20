import { MapPin } from "lucide-react";

const CITIES = [
  { slug: "", name: "Wrocław" },
  { slug: "rzeszow", name: "Rzeszów" },
];

/** Switches datasets via a full page load, so each city keeps its own shareable URL. */
export function CitySelect({ activeCity }: { activeCity: string }) {
  // A single-file export has no sibling data files to switch to
  if (window.__BUDGET_DATA__ && !window.__CITY_TABS__) return null;

  const active = CITIES.find((c) => c.name === activeCity);

  return (
    <label className="relative inline-flex items-center">
      <MapPin className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
      <span className="sr-only">Miasto</span>
      <select
        value={active?.slug ?? ""}
        onChange={(e) => {
          const slug = e.target.value;
          window.location.assign(`${window.location.pathname}${slug ? `?miasto=${slug}` : ""}`);
        }}
        className="rounded-lg border border-slate-200 bg-white py-1.5 pr-7 pl-8 text-xs font-semibold text-slate-800 shadow-xs transition hover:border-sky-300 focus:border-sky-400 focus:outline-none"
      >
        {CITIES.map(({ slug, name }) => (
          <option key={name} value={slug}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
