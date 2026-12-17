"""Parser for Załącznik nr 3 — Plan wydatków majątkowych Miasta (Capital Projects)."""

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
from ..schema import (
    CapitalDzial,
    CapitalFunding,
    CapitalProjectItem,
    CapitalProjectsData,
    CapitalRozdzial,
)

_CODE_3_RE = re.compile(r"\b(\d{3})\b")
_CODE_5_RE = re.compile(r"\b(\d{5})\b")


def _extract_funding(row: BandRow) -> CapitalFunding:
    return CapitalFunding(
        total=parse_pln(row.text(3)),
        city_budget=parse_pln(row.text(4)),
        eu_funds=parse_pln(row.text(5)),
        state_budget=parse_pln(row.text(6)),
        other_sources=parse_pln(row.text(7)),
    )


def _derive_col_edges(centers: list[float], page_width: float) -> list[tuple[float, float]]:
    custom: dict[tuple[int, int], float] = {
        (0, 1): (centers[0] + centers[1]) / 2.0,
        (1, 2): centers[1] + 18.0,
        (2, 3): centers[3] - 48.0,
    }
    for i in (3, 4, 5, 6):
        custom[(i, i + 1)] = centers[i] + 0.56 * (centers[i + 1] - centers[i])
    return col_edges_from_centers(centers, page_width, custom_splits=custom)


def parse_capital_projects(doc: pymupdf.Document, page_indices: list[int]) -> CapitalProjectsData:
    """Parse all pages of Załącznik nr 3 into Dział -> Rozdział -> Capital Projects."""
    grand_totals: CapitalFunding | None = None
    dzialy: list[CapitalDzial] = []
    cur_dzial: CapitalDzial | None = None
    cur_rozdzial: CapitalRozdzial | None = None

    for idx in page_indices:
        page = normalize_page(doc[idx])
        words = merge_number_tokens(extract_styled_words(page))
        lines = group_spans_into_lines(words, y_tol=3.5)
        hdr = find_numbered_header_line(lines, 8)
        if not hdr:
            continue
        _, hdr_spans = hdr
        centers = [s.xc for s in hdr_spans]
        header_y = max(s.y1 for s in hdr_spans)
        col_edges = _derive_col_edges(centers, page.rect.width)
        y_bounds = get_row_y_boundaries(page, min_width=page.rect.width * 0.5, y_min=header_y - 2.0)
        fills = get_page_fills(page)
        raw_bands = extract_banded_rows(page, col_edges, y_bounds, words=words, fills=fills)
        bands: list[BandRow] = []
        for b in raw_bands:
            bands.extend(split_band_by_anchor_col(b, anchor_col=3, col_edges=col_edges))

        for row in bands:
            c0 = row.text(0)
            c1 = row.text(1)
            c2 = row.text(2)
            c3 = row.text(3)

            if not c0 and not c1 and not c2 and not c3:
                continue
            if c2.upper().startswith("WYSZCZEGÓLNIENIE"):
                continue

            funding = _extract_funding(row)

            if "WYDATKI RAZEM" in c2.upper():
                grand_totals = funding
                continue

            m_dz = _CODE_3_RE.search(c0)
            m_roz = _CODE_5_RE.search(c1)

            if m_dz and not m_roz:
                cur_dzial = CapitalDzial(
                    code=m_dz.group(1),
                    name=clean_ws(c2),
                    funding=funding,
                )
                dzialy.append(cur_dzial)
                cur_rozdzial = None
                continue

            if cur_dzial is None:
                continue

            if m_roz:
                cur_rozdzial = CapitalRozdzial(
                    code=m_roz.group(1),
                    name=clean_ws(c2),
                    funding=funding,
                )
                cur_dzial.rozdzialy.append(cur_rozdzial)
                continue

            if cur_rozdzial is not None and c2:
                cur_rozdzial.projects.append(
                    CapitalProjectItem(name=clean_ws(c2), funding=funding)
                )

    if grand_totals is None:
        raise ValueError("Could not find 'WYDATKI RAZEM' row in Załącznik nr 3.")

    return CapitalProjectsData(totals=grand_totals, dzialy=dzialy)
