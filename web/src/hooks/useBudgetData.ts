import { useCallback, useEffect, useState } from "react";
import type { BudgetDataset } from "../types/budget";

declare global {
  interface Window {
    __BUDGET_DATA__?: BudgetDataset;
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

export function useBudgetData(): UseBudgetResult {
  const embedded = typeof window !== "undefined" ? window.__BUDGET_DATA__ ?? null : null;
  const [data, setData] = useState<BudgetDataset | null>(embedded);
  const [loading, setLoading] = useState(embedded === null);
  const [error, setError] = useState<string | null>(null);
  const [isCustomFile, setIsCustomFile] = useState(false);

  const fetchDefault = useCallback(async () => {
    if (typeof window !== "undefined" && window.__BUDGET_DATA__) {
      setData(window.__BUDGET_DATA__);
      setIsCustomFile(false);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch("./data/budget.json");
      if (!resp.ok) {
        throw new Error(`Nie udało się pobrać ./data/budget.json (HTTP ${resp.status})`);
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
