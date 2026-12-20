# Budżet Miasta — Eksplorator przepływów (PDF → JSON → Sankey Web App)

Dwuczęściowe narzędzie do analizy i wizualizacji projektu budżetu Miasta Wrocławia ([oficjalne źródło BIP Wrocław — Projekt budżetu Miasta na rok 2027](https://bip.um.wroc.pl/artykul/projekt-budzetu-miasta-na-rok-2027)):

1. **`extractor/` (Python + `uv` + PyMuPDF)** — parsuje plik PDF załączników budżetowych bez zahardkodowanych numerów stron ani lat, wykonuje automatyczną walidację matematyczną wszystkich sekcji i generuje pojedynczy plik `web/public/data/budget.json`.
2. **`web/` (Vite + React + TypeScript + `d3-sankey`)** — statyczna aplikacja webowa w pełni napędzana przez `budget.json`, z interaktywnym diagramem Sankey (drill-down do podgrup, paragrafów, rozdziałów i inwestycji) oraz widokami porównania r/r, inwestycji i WPI, budżetu zadaniowego, 217 placówek oświatowych oraz 48 osiedli.

## Aktualizacja danych po zmianach Rady Miejskiej

Gdy pojawi się nowa wersja PDF budżetu (np. po poprawkach lub uchwalony budżet), wystarczy uruchomić ponownie sam ekstraktor:

```zsh
# 1. Wygeneruj nowy plik budget.json z zaktualizowanego PDF:
uv --directory extractor run budzet-extract ../<nowy_budzet>.pdf \
  --source-url "https://bip.um.wroc.pl/artykul/projekt-budzetu-miasta-na-rok-2027" \
  -o ../web/public/data/budget.json --strict

# 2. Uruchom podgląd webowy lub wyeksportuj pojedynczy plik HTML:
pnpm --dir web dev
# albo pojedyncza, samodzielna strona HTML (działa lokalnie po dwukliku file:// bez serwera):
pnpm --dir web export:standalone
```

Ekstraktor rozpoznaje też projekt budżetu Rzeszowa. Dane innego miasta zapisz jako `web/public/data/budget-<miasto>.json` i otwórz z parametrem `?miasto=<miasto>`. Listę miast w nagłówku definiuje `web/src/components/CitySelect.tsx`.

```zsh
uv --directory extractor run budzet-extract ../<budzet_rzeszowa>.pdf -o ../web/public/data/budget-rzeszow.json --strict
# potem: http://localhost:5173/?miasto=rzeszow
```

Eksport zapisuje jeden samowystarczalny plik w `export/budzet-wroclaw-<rok>.html` (z osadzonym kodem, stylami oraz pełnym `budget.json`). Możesz go wysłać mailem, otworzyć bezpośrednio z dysku lub wrzucić na dowolny statyczny hosting.

Możesz też wczytać dowolny wygenerowany plik `budget.json` bezpośrednio w przeglądarce przyciskiem **„Wczytaj budget.json”** w prawym górnym rogu aplikacji.

## Publikacja na GitHub Pages

Workflow [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) automatycznie buduje i publikuje stronę po każdym pushu zmian w `web/` (w tym nowego `web/public/data/budget.json`) na gałąź `main`, lub ręcznie z zakładki **Actions → Deploy to GitHub Pages → Run workflow**.

Jednorazowa konfiguracja w repozytorium GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**. Po wdrożeniu strona będzie dostępna pod adresem `https://muczachan.github.io/budzet/`.

## Testy ekstraktora

```zsh
uv --directory extractor run pytest -v
```
