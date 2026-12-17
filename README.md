# Budżet Miasta — Eksplorator przepływów (PDF → JSON → Sankey Web App)

Dwuczęściowe narzędzie do analizy i wizualizacji projektu budżetu Miasta Wrocławia:

1. **`extractor/` (Python + `uv` + PyMuPDF)** — parsuje plik PDF załączników budżetowych bez zahardkodowanych numerów stron ani lat, wykonuje automatyczną walidację matematyczną wszystkich sekcji i generuje pojedynczy plik `web/public/data/budget.json`.
2. **`web/` (Vite + React + TypeScript + `d3-sankey`)** — statyczna aplikacja webowa w pełni napędzana przez `budget.json`, z interaktywnym diagramem Sankey (drill-down do podgrup, paragrafów, rozdziałów i inwestycji) oraz widokami porównania r/r, inwestycji i WPI, budżetu zadaniowego, 217 placówek oświatowych oraz 48 osiedli.

## Aktualizacja danych po zmianach Rady Miejskiej

Gdy pojawi się nowa wersja PDF budżetu (np. po poprawkach lub uchwalony budżet), wystarczy uruchomić ponownie sam ekstraktor:

```zsh
# 1. Wygeneruj nowy plik budget.json z zaktualizowanego PDF:
uv --directory extractor run budzet-extract ../<nowy_budzet>.pdf -o ../web/public/data/budget.json --strict

# 2. Uruchom podgląd webowy lub wyeksportuj pojedynczy plik HTML:
pnpm --dir web dev
# albo pojedyncza, samodzielna strona HTML (działa lokalnie po dwukliku file:// bez serwera):
pnpm --dir web export:standalone
```

Eksport zapisuje jeden samowystarczalny plik w `export/budzet-wroclaw-<rok>.html` (z osadzonym kodem, stylami oraz pełnym `budget.json`). Możesz go wysłać mailem, otworzyć bezpośrednio z dysku lub wrzucić na dowolny statyczny hosting.

Możesz też wczytać dowolny wygenerowany plik `budget.json` bezpośrednio w przeglądarce przyciskiem **„Wczytaj budget.json”** w prawym górnym rogu aplikacji.

## Testy ekstraktora

```zsh
uv --directory extractor run pytest -v
```
