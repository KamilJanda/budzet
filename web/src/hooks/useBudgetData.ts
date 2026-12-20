import { useCallback, useEffect, useState } from "react";
import type { BudgetDataset } from "../types/budget";

declare global {
  interface Window {
    __BUDGET_DATA__?: BudgetDataset;
    __CITY_TABS__?: boolean;
  }
}

interface UseBudgetResult {
  data: BudgetDataset | null;
  loading: boolean;
  error: string | null;
  loadFromFile: (file: File) => Promise<void>;
  resetToDefault: () => void;
  isCustomFile: boolean;
}

/** City from `?miasto=rzeszow` (./data/budget-rzeszow.json); null means the default dataset. */
function requestedCity(): string | null {
  const city = new URLSearchParams(window.location.search).get("miasto");
  return city && /^[a-z-]+$/.test(city) ? city : null;
}

/** Data inlined by export-standalone.mjs; it only stands in for the default dataset. */
function embeddedData(): BudgetDataset | null {
  return requestedCity() ? null : (window.__BUDGET_DATA__ ?? null);
}

export function useBudgetData(): UseBudgetResult {
  const embedded = embeddedData();
  const [data, setData] = useState<BudgetDataset | null>(embedded);
  const [loading, setLoading] = useState(embedded === null);
  const [error, setError] = useState<string | null>(null);
  const [isCustomFile, setIsCustomFile] = useState(false);

  const fetchDefault = useCallback(async () => {
    const inlined = embeddedData();
    if (inlined) {
      setData(inlined);
      setIsCustomFile(false);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const city = requestedCity();
      const path = city ? `./data/budget-${city}.json` : "./data/budget.json";
      const resp = await fetch(path);
      if (!resp.ok) {
        throw new Error(`Nie udało się pobrać ${path} (HTTP ${resp.status})`);
      }
      const parsed: BudgetDataset = await resp.json();
      setData(parsed);
      setIsCustomFile(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nieznany błąd ładowania danych");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!embedded) {
      void fetchDefault();
    }
  }, [embedded, fetchDefault]);

  const loadFromFile = useCallback(async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      const text = await file.text();
      const parsed: BudgetDataset = JSON.parse(text);
      if (!parsed.meta || !parsed.revenues || !parsed.expenditures) {
        throw new Error("Wybrany plik nie jest poprawnym plikiem budget.json z ekstraktora.");
      }
      setData(parsed);
      setIsCustomFile(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Błąd odczytu pliku JSON");
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    data,
    loading,
    error,
    loadFromFile,
    resetToDefault: () => void fetchDefault(),
    isCustomFile,
  };
}
