"""Parser for Załącznik nr 1 — Plan dochodów Miasta (Revenues)."""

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
    join_cell,
    merge_number_tokens,
    normalize_page,
    parse_pln,
)
from ..schema import (
    RevenueAmounts,
    RevenueCategory,
    RevenueLineItem,
    RevenuesData,
    RevenueSubgroup,
)

_SUBGROUP_NUM_RE = re.compile(r"^\d+\)\s+")
_LETTER_SUBITEM_RE = re.compile(r"^[a-z]\)\s+")


def _slugify_category(name: str, idx: int) -> str:
    low = name.lower()
    if "dochody własne" in low:
        return "dochody_wlasne"
    if "subwencja" in low:
        return "subwencja_ogolna"
    if "budżetu państwa" in low:
        return "dotacje_budzet_panstwa"
    if "porozumień" in low:
        return "dotacje_porozumienia_jst"
    if "innych źródeł" in low:
        return "srodki_inne_zrodla"
    if "europejskich" in low:
        return "srodki_europejskie"
    if "z funduszy" in low:
        return "dotacje_fundusze"
    return f"kategoria_{idx}"


def _clean_label(text: str) -> str:
    s = clean_ws(text)
    s = re.sub(r",?\s*z tego:\s*$", "", s, flags=re.IGNORECASE)
    return s.rstrip(",").strip()


def _extract_amounts(row: BandRow, is_grand_total: bool = False) -> RevenueAmounts:
    if is_grand_total:
        # DOCHODY OGÓŁEM has two stacked numeric lines across cols 5..8:
        # upper line = current_total & capital_total; lower line = gmina/powiat breakdown.
        total = parse_pln(row.text(4))
        low_vals: list[float] = []
        for c in (5, 6, 7, 8):
            spans = row.cells[c]
            if not spans:
                low_vals.append(0.0)
                continue
            max_y = max(s.yc for s in spans)
            bottom_spans = [s for s in spans if max_y - s.yc <= 6.0]
            low_vals.append(parse_pln(join_cell(bottom_spans)))
        return RevenueAmounts(
            total=total,
            current_gmina=low_vals[0],
            current_powiat=low_vals[1],
            capital_gmina=low_vals[2],
            capital_powiat=low_vals[3],
        )

    return RevenueAmounts(
        total=parse_pln(row.text(4)),
        current_gmina=parse_pln(row.text(5)),
        current_powiat=parse_pln(row.text(6)),
        capital_gmina=parse_pln(row.text(7)),
        capital_powiat=parse_pln(row.text(8)),
    )


def _derive_revenues_col_edges(centers: list[float], page_width: float) -> list[tuple[float, float]]:
    custom: dict[tuple[int, int], float] = {
        (0, 1): centers[1] - 12.0,
        (3, 4): centers[3] + 15.0,
    }
    for i in (4, 5, 6, 7):
        custom[(i, i + 1)] = centers[i] + 0.64 * (centers[i + 1] - centers[i])
    return col_edges_from_centers(centers, page_width, custom_splits=custom)


def parse_revenues(doc: pymupdf.Document, page_indices: list[int]) -> RevenuesData:
    """Parse all pages of Załącznik nr 1 into hierarchical revenue categories."""
    grand_totals: RevenueAmounts | None = None
    categories: list[RevenueCategory] = []

    current_cat: RevenueCategory | None = None
    current_sub: RevenueSubgroup | None = None
    current_item: RevenueLineItem | None = None
    current_letter_item: RevenueLineItem | None = None

    for idx in page_indices:
        page = normalize_page(doc[idx])
        words = merge_number_tokens(extract_styled_words(page))
        lines = group_spans_into_lines(words, y_tol=3.5)
        hdr = find_numbered_header_line(lines, 9)
        if not hdr:
            continue
        _, hdr_spans = hdr
        centers = [s.xc for s in hdr_spans]
        header_y = max(s.y1 for s in hdr_spans)
        col_edges = _derive_revenues_col_edges(centers, page.rect.width)
        y_bounds = get_row_y_boundaries(page, min_width=page.rect.width * 0.55, y_min=header_y - 2.0)
        fills = get_page_fills(page)
        bands = extract_banded_rows(page, col_edges, y_bounds, words=words, fills=fills)

        for row in bands:
            col0 = row.text(0)
            dzial = row.text(1) or None
            rozdzial = row.text(2) or None
            paragraf = row.text(3) or None

            # Skip repeated header fragments or empty rows
            if col0.upper().startswith("WYSZCZEGÓLNIENIE"):
                continue
            if not col0 and not dzial and not rozdzial and not paragraf and not row.text(4):
                continue

            # Grand total row
            if "DOCHODY OGÓŁEM" in col0.upper():
                grand_totals = _extract_amounts(row, is_grand_total=True)
                continue

            is_bold = row.is_bold(0)
            is_shaded = row.fill is not None
            amounts = _extract_amounts(row)

            # Level 1: Top-level shaded bold category (7 categories)
            if is_shaded and is_bold and col0:
                name = _clean_label(col0)
                cat = RevenueCategory(
                    id=_slugify_category(name, len(categories) + 1),
                    name=name,
                    amounts=amounts,
                )
                categories.append(cat)
                current_cat = cat
                current_sub = None
                current_item = None
                current_letter_item = None
                continue

            if current_cat is None:
                continue

            # Level 2: Bold unshaded subgroup OR numbered subgroup like "1) na zadania własne"
            if col0 and ((is_bold and not is_shaded) or _SUBGROUP_NUM_RE.match(col0)):
                name = _clean_label(col0)
                sub = RevenueSubgroup(name=name, amounts=amounts)
                current_cat.subgroups.append(sub)
                current_sub = sub
                current_item = None
                current_letter_item = None
                continue

            # Level 3b: Lettered sub-item like "a) za lokale mieszkalne" under current_item
            if col0 and _LETTER_SUBITEM_RE.match(col0) and current_item is not None:
                sub_item = RevenueLineItem(
                    name=_clean_label(col0),
                    dzial=dzial,
                    rozdzial=rozdzial,
                    paragraf=paragraf,
                    amounts=amounts,
                )
                current_item.details.append(sub_item)
                current_letter_item = sub_item
                continue

            # Level 3: Named line item (has text in col 0)
            if col0:
                item = RevenueLineItem(
                    name=_clean_label(col0),
                    dzial=dzial,
                    rozdzial=rozdzial,
                    paragraf=paragraf,
                    amounts=amounts,
                )
                if current_sub is not None:
                    current_sub.items.append(item)
                else:
                    current_cat.items.append(item)
                current_item = item
                current_letter_item = None
                continue

            # Level 4: Code-only detail row (empty col 0, has dzial/rozdzial/paragraf)
            if dzial or rozdzial or paragraf:
                detail = RevenueLineItem(
                    name=" / ".join(p for p in (dzial, rozdzial, paragraf) if p),
                    dzial=dzial,
                    rozdzial=rozdzial,
                    paragraf=paragraf,
                    amounts=amounts,
                )
                if current_letter_item is not None:
                    current_letter_item.details.append(detail)
                elif current_item is not None:
                    current_item.details.append(detail)
                elif current_sub is not None:
                    current_sub.items.append(detail)
                else:
                    current_cat.items.append(detail)

    if grand_totals is None:
        raise ValueError("Could not find 'DOCHODY OGÓŁEM' row in Załącznik nr 1.")

    return RevenuesData(
        totals=grand_totals,
        current_total=grand_totals.current_total,
        capital_total=grand_totals.capital_total,
        categories=categories,
    )
