import { useCallback, useEffect, useState } from "react";

export type TabId =
  | "sankey"
  | "expenditures"
  | "investments"
  | "tasks"
  | "schools"
  | "districts";

export const TAB_TO_SEGMENT: Record<TabId, string> = {
  sankey: "przeplywy",
  expenditures: "wydatki",
  investments: "inwestycje",
  tasks: "zadania",
  schools: "oswiata",
  districts: "osiedla",
};

const SEGMENT_TO_TAB: Record<string, TabId> = {
  przeplywy: "sankey",
  sankey: "sankey",
  wydatki: "expenditures",
  expenditures: "expenditures",
  inwestycje: "investments",
  investments: "investments",
  zadania: "tasks",
  tasks: "tasks",
  oswiata: "schools",
  schools: "schools",
  osiedla: "districts",
  districts: "districts",
};

export interface HashRoute {
  tab: TabId;
  segments: string[];
  params: URLSearchParams;
  rawHash: string;
}

const PL_MAP: Record<string, string> = {
  ą: "a",
  ć: "c",
  ę: "e",
  ł: "l",
  ń: "n",
  ó: "o",
  ś: "s",
  ź: "z",
  ż: "z",
};

export function slugifyPl(text: string): string {
  return text
    .toLocaleLowerCase("pl-PL")
    .replace(/[ąćęłńóśźż]/g, (ch) => PL_MAP[ch] ?? ch)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function matchBySlug<T>(
  items: T[],
  raw: string | undefined | null,
  getName: (item: T) => string,
): T | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLocaleLowerCase("pl-PL");
  const slug = slugifyPl(trimmed);
  return items.find((item) => {
    const name = getName(item);
    return name.toLocaleLowerCase("pl-PL") === lower || slugifyPl(name) === slug;
  });
}

export function parseHashRoute(hash: string): HashRoute {
  const cleaned = hash.replace(/^#\/?/, "");
  const qIdx = cleaned.indexOf("?");
  const pathPart = qIdx >= 0 ? cleaned.slice(0, qIdx) : cleaned;
  const queryPart = qIdx >= 0 ? cleaned.slice(qIdx + 1) : "";

  const rawSegs = pathPart
    .split("/")
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });

  const firstSeg = rawSegs[0]?.toLowerCase() ?? "";
  const tab: TabId = SEGMENT_TO_TAB[firstSeg] ?? "sankey";
  const segments = SEGMENT_TO_TAB[firstSeg] ? rawSegs.slice(1) : [];

  return {
    tab,
    segments,
    params: new URLSearchParams(queryPart),
    rawHash: hash,
  };
}

export function buildHashUrl(
  tab: TabId,
  segments: string[] = [],
  params?: Record<string, string | number | null | undefined>,
): string {
  const pathParts = [TAB_TO_SEGMENT[tab], ...segments.filter(Boolean).map(encodeURIComponent)];
  const sp = new URLSearchParams();
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && String(v) !== "") {
        sp.set(k, String(v));
      }
    }
  }
  const qs = sp.toString();
  return `#/${pathParts.join("/")}${qs ? `?${qs}` : ""}`;
}

export function buildFullShareUrl(
  tab: TabId,
  segments: string[] = [],
  params?: Record<string, string | number | null | undefined>,
): string {
  const base = window.location.href.split("#")[0];
  return `${base}${buildHashUrl(tab, segments, params)}`;
}

export type NavigateFn = (
  tab: TabId,
  segments?: string[],
  params?: Record<string, string | number | null | undefined>,
  options?: { replace?: boolean },
) => void;

export function useHashRoute(): { route: HashRoute; navigate: NavigateFn } {
  const [route, setRoute] = useState<HashRoute>(() =>
    parseHashRoute(typeof window !== "undefined" ? window.location.hash : ""),
  );

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute(window.location.hash));
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigate = useCallback<NavigateFn>((tab, segments = [], params, options) => {
    const nextHash = buildHashUrl(tab, segments, params);
    if (window.location.hash === nextHash) {
      return;
    }
    if (options?.replace) {
      try {
        window.history.replaceState(null, "", nextHash);
      } catch {
        window.location.hash = nextHash;
      }
      setRoute(parseHashRoute(nextHash));
    } else {
      window.location.hash = nextHash;
      // Update immediately in case hashchange fires asynchronously
      setRoute(parseHashRoute(nextHash));
    }
  }, []);

  return { route, navigate };
}
