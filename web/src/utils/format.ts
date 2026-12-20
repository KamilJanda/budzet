const nfExact = new Intl.NumberFormat("pl-PL", {
  maximumFractionDigits: 0,
});

const nfExactGrosze = new Intl.NumberFormat("pl-PL", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const nfDecimal = new Intl.NumberFormat("pl-PL", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const nfTwoDec = new Intl.NumberFormat("pl-PL", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatPlnCompact(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  if (abs >= 1_000_000_000) {
    return `${sign}${nfTwoDec.format(abs / 1_000_000_000)} mld zł`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${nfDecimal.format(abs / 1_000_000)} mln zł`;
  }
  if (abs >= 1_000) {
    return `${sign}${nfDecimal.format(abs / 1_000)} tys. zł`;
  }
  return `${sign}${nfExact.format(abs)} zł`;
}

export function formatPlnExact(value: number, showGrosze = false): string {
  const sign = value < 0 ? "−" : "";
  const abs = Math.abs(value);
  const formatted = showGrosze ? nfExactGrosze.format(abs) : nfExact.format(Math.round(abs));
  return `${sign}${formatted} zł`;
}

export function formatPct(part: number, total: number, decimals = 1): string {
  if (!total) return "0,0%";
  const pct = (part / total) * 100;
  return `${pct.toFixed(decimals).replace(".", ",")}%`;
}

export function formatDeltaPct(current: number, previous: number): string {
  if (!previous) return "—";
  const pct = ((current - previous) / previous) * 100;
  const sign = pct > 0 ? "+" : pct < 0 ? "−" : "";
  return `${sign}${Math.abs(pct).toFixed(1).replace(".", ",")}%`;
}

export function titleCaseDzial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "";
  // Official PDF dzial names are ALL CAPS; make them readable sentence case while preserving Polish acronyms
  const lower = trimmed.toLocaleLowerCase("pl-PL");
  return lower.charAt(0).toLocaleUpperCase("pl-PL") + lower.slice(1);
}

export const DZIAL_COLORS: Record<string, string> = {
  "801": "#2563eb", // Oświata i wychowanie
  "600": "#0891b2", // Transport i łączność
  "900": "#059669", // Gospodarka komunalna i ochrona środowiska
  "700": "#7c3aed", // Gospodarka mieszkaniowa
  "750": "#475569", // Administracja publiczna
  "855": "#db2777", // Rodzina
  "852": "#e11d48", // Pomoc społeczna
  "921": "#ea580c", // Kultura i ochrona dziedzictwa
  "926": "#d97706", // Kultura fizyczna
  "757": "#dc2626", // Obsługa długu publicznego
  "754": "#ca8a04", // Bezpieczeństwo publiczne
  "854": "#3b82f6", // Edukacyjna opieka wychowawcza
  "851": "#14b8a6", // Ochrona zdrowia
  "758": "#64748b", // Różne rozliczenia / Rezerwy
  "853": "#f43f5e", // Pozostałe zadania w zakresie polityki społecznej
  "710": "#6366f1", // Działalność usługowa
  "720": "#0284c7", // Informatyka
  "630": "#0d9488", // Turystyka
};

export function getDzialColor(code: string): string {
  return DZIAL_COLORS[code] ?? "#64748b";
}

export const ECON_GROUP_META: Record<
  string,
  { label: string; shortLabel: string; kind: "current" | "capital"; color: string }
> = {
  zadania_statutowe: {
    label: "Zadania statutowe jednostek",
    shortLabel: "Zadania statutowe",
    kind: "current",
    color: "#3b82f6",
  },
  wynagrodzenia: {
    label: "Wynagrodzenia i pochodne",
    shortLabel: "Wynagrodzenia",
    kind: "current",
    color: "#6366f1",
  },
  transfery_biezace: {
    label: "Dotacje i transfery bieżące",
    shortLabel: "Transfery bieżące",
    kind: "current",
    color: "#0ea5e9",
  },
  swiadczenia: {
    label: "Świadczenia dla osób fizycznych",
    shortLabel: "Świadczenia",
    kind: "current",
    color: "#ec4899",
  },
  programy_ue: {
    label: "Programy z udziałem środków UE (bieżące)",
    shortLabel: "Programy UE",
    kind: "current",
    color: "#8b5cf6",
  },
  obsluga_dlugu: {
    label: "Obsługa długu publicznego",
    shortLabel: "Obsługa długu",
    kind: "current",
    color: "#ef4444",
  },
  inwestycje: {
    label: "Inwestycje (aktywa trwałe)",
    shortLabel: "Inwestycje",
    kind: "capital",
    color: "#10b981",
  },
  wklady_spolki: {
    label: "Wkłady do spółek miejskich",
    shortLabel: "Wkłady do spółek",
    kind: "capital",
    color: "#14b8a6",
  },
  transfery_majatkowe: {
    label: "Dotacje i transfery majątkowe",
    shortLabel: "Transfery majątkowe",
    kind: "capital",
    color: "#f59e0b",
  },
};

/** Where each section lives in the source PDF; numbering differs between cities. */
export function sourceLabels(city: string) {
  return city === "Rzeszów"
    ? { revenues: "Tabele 1.1 i 1.2", capital: "Tabela 5", financing: "Tabele 2 i 17", grants: "Zał. 1–6" }
    : { revenues: "Załącznik nr 1", capital: "Zał. 3", financing: "Zał. 16", grants: "Zał. 4" };
}

export const REVENUE_COLORS: Record<string, string> = {
  pit: "#0d9488",
  cit: "#0f766e",
  podatki: "#0284c7",
  oplaty: "#0369a1",
  majatek: "#2563eb",
  uslugi: "#4f46e5",
  pozostale_wlasne: "#6366f1",
  subwencja_ogolna: "#16a34a",
  dotacje_budzet_panstwa: "#15803d",
  srodki_europejskie: "#1d4ed8",
  dotacje_porozumienia_jst: "#0891b2",
  dotacje_fundusze: "#6d28d9",
  srodki_inne_zrodla: "#7c3aed",
  deficit: "#f59e0b",
};
