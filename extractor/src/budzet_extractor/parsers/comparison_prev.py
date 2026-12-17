"""Parser for Informacja o przewidywanym wykonaniu wydatków za poprzedni rok (YoY)."""

from __future__ import annotations

import re

import pymupdf

from ..pdf_utils import (
    BandRow,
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
    split_band_by_anchor_col,
)
from ..schema import PrevYearComparisonData, PrevYearDzial, PrevYearRozdzial

_CODE_3_RE = re.compile(r"\b(\d{3})\b")
_CODE_5_RE = re.compile(r"\b(\d{5})\b")


def parse_prev_year_comparison(
    doc: pymupdf.Document,
    page_indices: list[int],
    year: int,
) -> PrevYearComparisonData:
    """Parse comparable prior-year expenditure execution table (Dział -> Rozdział -> bieżące/majątkowe)."""
    grand_total = 0.0
    current_total = 0.0
    capital_total = 0.0
    dzialy: list[PrevYearDzial] = []

    cur_dzial: PrevYearDzial | None = None
    cur_rozdzial: PrevYearRozdzial | None = None
    seen_first_dzial = False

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
                (2, 3): centers[3] - 48.0,
            },
        )
        y_bounds = get_row_y_boundaries(page, min_width=page.rect.width * 0.5, y_min=header_y - 2.0)
        raw_bands = extract_banded_rows(page, col_edges, y_bounds, words=words, fills=get_page_fills(page))
        bands: list[BandRow] = []
        for b in raw_bands:
            bands.extend(split_band_by_anchor_col(b, anchor_col=3, col_edges=col_edges))

        for row in bands:
            c0 = row.text(0)
            c1 = row.text(1)
            c2 = clean_ws(row.text(2))
            amt = parse_pln(row.text(3))
            upper = c2.upper()

            if not c0 and not c1 and not c2:
                continue

            if "WYDATKI OGÓŁEM" in upper:
                grand_total = amt
                continue

            if not seen_first_dzial and upper == "WYDATKI BIEŻĄCE":
                current_total = amt
                continue
            if not seen_first_dzial and upper == "WYDATKI MAJĄTKOWE":
                capital_total = amt
                continue

            m_dz = _CODE_3_RE.search(c0)
            m_roz = _CODE_5_RE.search(c1)

            if m_dz and not m_roz:
                seen_first_dzial = True
                cur_dzial = PrevYearDzial(
                    code=m_dz.group(1),
                    name=c2,
                    total=amt,
                )
                dzialy.append(cur_dzial)
                cur_rozdzial = None
                continue

            if m_roz and cur_dzial is not None:
                cur_rozdzial = PrevYearRozdzial(
                    code=m_roz.group(1),
                    name=c2,
                    total=amt,
                )
                cur_dzial.rozdzialy.append(cur_rozdzial)
                continue

            if cur_rozdzial is not None:
                if upper.startswith("WYDATKI BIEŻĄCE"):
                    cur_rozdzial.current = round(cur_rozdzial.current + amt, 2)
                elif upper.startswith("WYDATKI MAJĄTKOWE"):
                    cur_rozdzial.capital = round(cur_rozdzial.capital + amt, 2)

    # Roll up current & capital per Dział
    for dz in dzialy:
        dz.current = round(sum(r.current for r in dz.rozdzialy), 2)
        dz.capital = round(sum(r.capital for r in dz.rozdzialy), 2)

    return PrevYearComparisonData(
        year=year,
        total=grand_total,
        current_total=current_total,
        capital_total=capital_total,
        dzialy=dzialy,
    )
