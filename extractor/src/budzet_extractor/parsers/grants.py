"""Parser for Załącznik nr 4 — Zestawienie dotacji udzielanych z budżetu Miasta (Grants)."""

from __future__ import annotations

import re

import pymupdf

from ..pdf_utils import (
    BandRow,
    StyledSpan,
    clean_ws,
    col_edges_from_centers,
    extract_banded_rows,
    extract_styled_words,
    get_page_fills,
    get_row_y_boundaries,
    group_spans_into_lines,
    merge_number_tokens,
    normalize_page,
    parse_pln,
    split_band_by_anchor_col,
)
from ..schema import (
    GrantBreakdown,
    GrantDzial,
    GrantRozdzial,
    GrantsData,
    GrantSection,
)

_CODE_3_RE = re.compile(r"\b(\d{3})\b")
_CODE_5_RE = re.compile(r"\b(\d{5})\b")


def _find_grants_header(lines: list[list[StyledSpan]]) -> tuple[float, list[float]] | None:
    """Locate the numbered header row in Zał. 4 (note: col '4' may be omitted in PDF)."""
    for ln in lines:
        texts = [s.text for s in ln]
        if texts == ["1", "2", "3", "4", "5", "6", "7", "8"]:
            return max(s.y1 for s in ln), [s.xc for s in ln]
        if texts == ["1", "2", "3", "5", "6", "7", "8"]:
            xs = [s.xc for s in ln]
            # Interpolate col 4 center from uniform spacing of cols 5..8
            step = (xs[6] - xs[3]) / 3.0
            c4 = xs[3] - step
            return max(s.y1 for s in ln), [xs[0], xs[1], xs[2], c4, xs[3], xs[4], xs[5], xs[6]]
    return None


def _extract_grant(row: BandRow) -> GrantBreakdown:
    return GrantBreakdown(
        total=parse_pln(row.text(3)),
        public_podmiotowe=parse_pln(row.text(4)),
        public_celowe=parse_pln(row.text(5)),
        non_public_podmiotowe=parse_pln(row.text(6)),
        non_public_celowe=parse_pln(row.text(7)),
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


def parse_grants(doc: pymupdf.Document, page_indices: list[int]) -> GrantsData:
    """Parse Załącznik nr 4 into total, bieżące, and inwestycyjne grant breakdowns."""
    grand_totals: GrantBreakdown | None = None
    biezace_totals = GrantBreakdown()
    inwest_totals = GrantBreakdown()
    biezace_dzialy: list[GrantDzial] = []
    inwest_dzialy: list[GrantDzial] = []

    mode: str = "biezace"
    cur_dzial: GrantDzial | None = None

    for idx in page_indices:
        page = normalize_page(doc[idx])
        words = merge_number_tokens(extract_styled_words(page))
        lines = group_spans_into_lines(words, y_tol=3.5)
        hdr = _find_grants_header(lines)
        if not hdr:
            continue
        header_y, centers = hdr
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
            full_label = clean_ws(" ".join(p for p in (c0, c1, c2) if p))
            upper = full_label.upper()

            if not full_label and not row.text(3):
                continue

            amounts = _extract_grant(row)

            if "RAZEM DOTACJE" in upper:
                grand_totals = amounts
                continue

            if "DOTACJE NA ZADANIA BIEŻĄCE" in upper:
                mode = "biezace"
                biezace_totals = amounts
                cur_dzial = None
                continue

            if "DOTACJE NA ZADANIA INWESTYCYJNE" in upper or "DOTACJE INWESTYCYJNE" in upper or "DOTACJE MAJĄTKOWE" in upper:
                mode = "inwestycyjne"
                inwest_totals = amounts
                cur_dzial = None
                continue

            m_dz = _CODE_3_RE.search(c0)
            m_roz = _CODE_5_RE.search(c1)

            if m_dz and not m_roz:
                cur_dzial = GrantDzial(
                    code=m_dz.group(1),
                    name=clean_ws(c2),
                    amounts=amounts,
                )
                if mode == "biezace":
                    biezace_dzialy.append(cur_dzial)
                else:
                    inwest_dzialy.append(cur_dzial)
                continue

            if m_roz and cur_dzial is not None:
                cur_dzial.rozdzialy.append(
                    GrantRozdzial(
                        code=m_roz.group(1),
                        name=clean_ws(c2),
                        amounts=amounts,
                    )
                )

    if grand_totals is None:
        raise ValueError("Could not find 'RAZEM DOTACJE' row in Załącznik nr 4.")

    return GrantsData(
        totals=grand_totals,
        biezace=GrantSection(totals=biezace_totals, dzialy=biezace_dzialy),
        inwestycyjne=GrantSection(totals=inwest_totals, dzialy=inwest_dzialy),
    )
