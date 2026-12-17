"""Parser for Wykaz zadań realizowanych przez placówki oświatowe (217 Schools)."""

from __future__ import annotations

import re

import pymupdf

from ..pdf_utils import (
    clean_ws,
    col_edges_from_centers,
    extract_banded_rows,
    extract_styled_words,
    find_numbered_header_line,
    get_row_y_boundaries,
    group_spans_into_lines,
    merge_number_tokens,
    normalize_page,
    parse_pln,
)
from ..schema import SchoolColumn, SchoolRow, SchoolsData

SCHOOL_COLUMNS = [
    SchoolColumn(code="EDU/01", label="Nauczanie i wychowanie"),
    SchoolColumn(code="EDU/02", label="Prowadzenie świetlicy"),
    SchoolColumn(code="EDU/03", label="Nauczanie w oddziałach przedszkolnych"),
    SchoolColumn(code="EDU/04", label="Urlopy, stany nieczynne, 13-tki, odprawy"),
    SchoolColumn(code="EDU/05", label="Zmienne elementy nauczania i wychowania"),
    SchoolColumn(code="EDU/06", label="Zajęcia pozalekcyjne i dowożenie"),
    SchoolColumn(code="EDU/07", label="Doradcy metodyczni, doskonalenie"),
    SchoolColumn(code="EDU/08", label="Wczesne wspomaganie rozwoju dziecka"),
    SchoolColumn(code="EDU/ZP01", label="Utrzymanie administracji"),
    SchoolColumn(code="EDU/ZP02", label="Utrzymanie budynku wraz z obsługą"),
    SchoolColumn(code="EDU/ZP03", label="Pracownicy zatrudnieni z art. 16"),
]


def _classify_school(name: str) -> str:
    low = name.lower()
    if low.startswith("przedszkole"):
        return "Przedszkola"
    if "zespół szkolno-przedszkolny" in low or low.startswith("zsp"):
        return "Zespoły Szkolno-Przedszkolne"
    if "szkoła podstawowa" in low:
        return "Szkoły Podstawowe"
    if "liceum ogólnokształcące" in low:
        return "Licea Ogólnokształcące"
    if "zespół szkół" in low or "centrum kształcenia" in low or "technikum" in low or "szkoła zawodowa" in low or "branżow" in low:
        return "Zespoły Szkół i Kształcenie Zawodowe"
    if "poradnia" in low:
        return "Poradnie Psychologiczno-Pedagogiczne"
    if "młodzieżowy dom kultury" in low or "centrum rozwoju" in low or "międzyszkolny" in low or "szkolne schronisko" in low or "ośrodek" in low or "specjalny" in low:
        return "Ośrodki, MDK i Placówki Specjalne"
    return "Inne placówki"


def _derive_col_edges(centers: list[float], page_width: float) -> list[tuple[float, float]]:
    custom: dict[tuple[int, int], float] = {
        (0, 1): centers[0] + 12.0,
        (1, 2): centers[2] - 24.0,
    }
    for i in range(2, 14):
        custom[(i, i + 1)] = centers[i] + 0.56 * (centers[i + 1] - centers[i])
    return col_edges_from_centers(centers, page_width, custom_splits=custom)


def parse_schools(doc: pymupdf.Document, page_indices: list[int]) -> SchoolsData:
    """Parse all pages of Wykaz zadań realizowanych przez placówki oświatowe."""
    items: list[SchoolRow] = []
    totals_by_col: dict[str, float] = {c.code: 0.0 for c in SCHOOL_COLUMNS}
    grand_total = 0.0
    grand_wages = 0.0

    for idx in page_indices:
        page = normalize_page(doc[idx])
        words = merge_number_tokens(extract_styled_words(page))
        lines = group_spans_into_lines(words, y_tol=3.0)
        hdr = find_numbered_header_line(lines, 15)
        if not hdr:
            continue
        _, hdr_spans = hdr
        centers = [s.xc for s in hdr_spans]
        header_y = max(s.y1 for s in hdr_spans)
        col_edges = _derive_col_edges(centers, page.rect.width)
        y_bounds = get_row_y_boundaries(page, min_width=page.rect.width * 0.55, y_min=header_y - 2.0)
        bands = extract_banded_rows(page, col_edges, y_bounds, words=words)

        for row in bands:
            c0 = row.text(0)
            c1 = clean_ws(row.text(1))
            joined_head = clean_ws(f"{c0} {c1}").upper()

            if not joined_head and not row.text(13):
                continue

            if "RAZEM" in joined_head:
                for ci, col_def in enumerate(SCHOOL_COLUMNS):
                    totals_by_col[col_def.code] = parse_pln(row.text(ci + 2))
                grand_total = parse_pln(row.text(13))
                grand_wages = parse_pln(row.text(14))
                continue

            # Extract row index (may sit in c0 or lead c1)
            row_idx: int | None = None
            school_name = c1
            if c0.isdigit():
                row_idx = int(c0)
            else:
                m = re.match(r"^(\d+)\s+(.+)$", clean_ws(f"{c0} {c1}"))
                if m:
                    row_idx = int(m.group(1))
                    school_name = m.group(2)

            if row_idx is None:
                continue

            values = {
                col_def.code: parse_pln(row.text(ci + 2))
                for ci, col_def in enumerate(SCHOOL_COLUMNS)
            }
            total = parse_pln(row.text(13))
            wages = parse_pln(row.text(14))

            items.append(
                SchoolRow(
                    index=row_idx,
                    name=school_name,
                    category=_classify_school(school_name),
                    values=values,
                    total=total,
                    wages=wages,
                )
            )

    return SchoolsData(
        columns=SCHOOL_COLUMNS,
        items=items,
        totals=totals_by_col,
        grand_total=grand_total,
        grand_wages=grand_wages,
    )
