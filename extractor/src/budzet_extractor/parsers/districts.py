"""Parser for Załącznik nr 9 — Środki na zadania realizowane przez Rady Osiedli."""

from __future__ import annotations

import pymupdf

from ..pdf_utils import (
    clean_ws,
    col_edges_from_centers,
    extract_banded_rows,
    extract_styled_words,
    find_numbered_header_line,
    get_page_fills,
    get_row_y_boundaries,
    group_spans_into_lines,
    merge_number_tokens,
    normalize_page,
    parse_pln,
)
from ..schema import DistrictItem, DistrictsData


def parse_districts(doc: pymupdf.Document, page_indices: list[int]) -> DistrictsData:
    """Parse Załącznik nr 9 (Rady Osiedli allocations)."""
    grand_total = 0.0
    osiedla_total = 0.0
    osiedla: list[DistrictItem] = []
    pozostale: list[DistrictItem] = []
    program_wspolpracy: list[DistrictItem] = []

    section = "osiedla"

    for idx in page_indices:
        page = normalize_page(doc[idx])
        words = merge_number_tokens(extract_styled_words(page))
        lines = group_spans_into_lines(words, y_tol=3.5)
        hdr = find_numbered_header_line(lines, 4)
        if not hdr:
            continue
        _, hdr_spans = hdr
        centers = [s.xc for s in hdr_spans]
        header_y = max(s.y1 for s in hdr_spans)
        col_edges = col_edges_from_centers(
            centers,
            page.rect.width,
            custom_splits={
                (0, 1): (centers[0] + centers[1]) / 2.0,
                (1, 2): centers[1] + 20.0,
                (2, 3): centers[3] - 42.0,
            },
        )
        y_bounds = get_row_y_boundaries(page, min_width=page.rect.width * 0.5, y_min=header_y - 2.0)
        bands = extract_banded_rows(page, col_edges, y_bounds, words=words, fills=get_page_fills(page))

        for row in bands:
            dzial = row.text(0)
            rozdzial = row.text(1)
            name = clean_ws(row.text(2))
            amt = parse_pln(row.text(3))
            upper = name.upper()

            if not name and not dzial:
                continue

            if upper == "RAZEM" or upper.startswith("RAZEM "):
                grand_total = amt
                continue

            if "ŚRODKI NA DZIAŁALNOŚĆ RAD OSIEDLI" in upper:
                section = "osiedla"
                osiedla_total = amt
                continue

            if "POZOSTAŁE ŚRODKI" in upper and not dzial:
                section = "pozostale"
                continue

            if "PROGRAMU WSPÓŁPRACY" in upper or "PROGRAM WSPÓŁPRACY" in upper:
                section = "program_wspolpracy"
                continue

            if dzial and rozdzial and dzial.isdigit() and rozdzial.isdigit():
                item = DistrictItem(name=name, dzial=dzial, rozdzial=rozdzial, amount=amt)
                if section == "osiedla":
                    osiedla.append(item)
                elif section == "pozostale":
                    pozostale.append(item)
                else:
                    program_wspolpracy.append(item)

    return DistrictsData(
        total=grand_total,
        osiedla_total=osiedla_total,
        osiedla=osiedla,
        pozostale=pozostale,
        program_wspolpracy=program_wspolpracy,
    )
