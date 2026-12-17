"""Parser for Załącznik nr 2 — Plan wydatków Miasta (Expenditures)."""

from __future__ import annotations

import re
from typing import Literal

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
    ExpenditureAmounts,
    ExpenditureCategoryItem,
    ExpenditureDzial,
    ExpenditureReserveItem,
    ExpenditureRozdzial,
    ExpendituresData,
)

_RESERVE_RE = re.compile(r"^(\d+)\.\s+(Rezerwa\b.*)$", re.IGNORECASE)
_CODE_3_RE = re.compile(r"\b(\d{3})\b")
_CODE_5_RE = re.compile(r"\b(\d{5})\b")


def _add_amounts(a: ExpenditureAmounts, b: ExpenditureAmounts) -> ExpenditureAmounts:
    return ExpenditureAmounts(
        total=round(a.total + b.total, 2),
        gmina_own=round(a.gmina_own + b.gmina_own, 2),
        gmina_delegated=round(a.gmina_delegated + b.gmina_delegated, 2),
        powiat_own=round(a.powiat_own + b.powiat_own, 2),
        powiat_delegated=round(a.powiat_delegated + b.powiat_delegated, 2),
    )


def _extract_amounts(row: BandRow) -> ExpenditureAmounts:
    return ExpenditureAmounts(
        total=parse_pln(row.text(3)),
        gmina_own=parse_pln(row.text(4)),
        gmina_delegated=parse_pln(row.text(5)),
        powiat_own=parse_pln(row.text(6)),
        powiat_delegated=parse_pln(row.text(7)),
    )


def _classify_economic_group(label: str, kind: Literal["current", "capital"]) -> str:
    low = label.lower()
    if "uposażenia i wynagrodzenia" in low or "wynagrodzenia" in low:
        return "wynagrodzenia"
    if "statutowych" in low:
        return "zadania_statutowe"
    if "jednostek budżetowych" in low:
        return "jednostki_budzetowe"
    if "transfery bieżące" in low:
        return "transfery_biezace"
    if "świadczenia na rzecz osób fizycznych" in low:
        return "swiadczenia"
    if "obsługa długu" in low:
        return "obsluga_dlugu"
    if "poręczeń" in low or "gwarancji" in low:
        return "poreczenia_gwarancje"
    if "transfery majątkowe" in low:
        return "transfery_majatkowe"
    if "nakłady na niefinansowe aktywa" in low or "wydatki inwestycyjne" in low:
        return "inwestycje"
    if "wkładów do spółek" in low or "akcji i udziałów" in low:
        return "wklady_spolki"
    return f"inne_{kind}"


def _clean_label(text: str) -> str:
    s = clean_ws(text)
    s = re.sub(r",?\s*z tego:\s*$", "", s, flags=re.IGNORECASE)
    return s.rstrip(",").strip()


def _derive_exp_col_edges(centers: list[float], page_width: float) -> list[tuple[float, float]]:
    custom: dict[tuple[int, int], float] = {
        (0, 1): (centers[0] + centers[1]) / 2.0,
        (1, 2): centers[1] + 11.5,
        (2, 3): centers[3] - 43.0,
    }
    for i in (3, 4, 5, 6):
        custom[(i, i + 1)] = centers[i] + 0.56 * (centers[i + 1] - centers[i])
    return col_edges_from_centers(centers, page_width, custom_splits=custom)


def parse_expenditures(doc: pymupdf.Document, page_indices: list[int]) -> ExpendituresData:
    """Parse all pages of Załącznik nr 2 into Dział -> Rozdział -> Categories/Reserves."""
    grand_totals: ExpenditureAmounts | None = None
    dzialy: list[ExpenditureDzial] = []

    cur_dzial: ExpenditureDzial | None = None
    cur_rozdzial: ExpenditureRozdzial | None = None
    cur_reserve: ExpenditureReserveItem | None = None
    cur_kind: Literal["current", "capital"] | None = None
    cur_parent_cat: ExpenditureCategoryItem | None = None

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
        col_edges = _derive_exp_col_edges(centers, page.rect.width)
        y_bounds = get_row_y_boundaries(page, min_width=page.rect.width * 0.55, y_min=header_y - 2.0)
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

            # Guard against a stray leading word leaking from col 2 into col 1
            m_roz = _CODE_5_RE.search(c1)
            roz_code = m_roz.group(1) if m_roz else ""
            if m_roz and c1 != roz_code:
                extra = clean_ws(c1.replace(roz_code, ""))
                if extra:
                    c2 = clean_ws(f"{extra} {c2}")

            m_dz = _CODE_3_RE.search(c0)
            dz_code = m_dz.group(1) if m_dz else ""

            amounts = _extract_amounts(row)

            # Grand total
            if "WYDATKI OGÓŁEM" in c2.upper():
                grand_totals = amounts
                continue

            # Dział header row
            if dz_code and not roz_code:
                cur_dzial = ExpenditureDzial(
                    code=dz_code,
                    name=clean_ws(c2),
                    amounts=amounts,
                )
                dzialy.append(cur_dzial)
                cur_rozdzial = None
                cur_reserve = None
                cur_kind = None
                cur_parent_cat = None
                continue

            if cur_dzial is None:
                continue

            # Rozdział header row
            if roz_code:
                cur_rozdzial = ExpenditureRozdzial(
                    code=roz_code,
                    name=clean_ws(c2),
                    amounts=amounts,
                )
                cur_dzial.rozdzialy.append(cur_rozdzial)
                cur_reserve = None
                cur_kind = None
                cur_parent_cat = None
                continue

            if cur_rozdzial is None:
                continue

            # Numbered Reserve sub-item inside 75818 (e.g. "1. Rezerwa ogólna")
            m_res = _RESERVE_RE.match(c2)
            if m_res:
                cur_reserve = ExpenditureReserveItem(
                    index=int(m_res.group(1)),
                    name=clean_ws(m_res.group(2)),
                    amounts=amounts,
                )
                cur_rozdzial.reserves.append(cur_reserve)
                cur_kind = None
                cur_parent_cat = None
                continue

            upper_c2 = c2.upper()

            # WYDATKI BIEŻĄCE / WYDATKI MAJĄTKOWE section divider
            if upper_c2.startswith("WYDATKI BIEŻĄCE"):
                cur_kind = "current"
                cur_parent_cat = None
                if cur_reserve is not None:
                    cur_reserve.current_total = amounts.total
                    cur_rozdzial.current_amounts = _add_amounts(cur_rozdzial.current_amounts, amounts)
                else:
                    cur_rozdzial.current_amounts = _add_amounts(cur_rozdzial.current_amounts, amounts)
                continue

            if upper_c2.startswith("WYDATKI MAJĄTKOWE"):
                cur_kind = "capital"
                cur_parent_cat = None
                if cur_reserve is not None:
                    cur_reserve.capital_total = amounts.total
                    cur_rozdzial.capital_amounts = _add_amounts(cur_rozdzial.capital_amounts, amounts)
                else:
                    cur_rozdzial.capital_amounts = _add_amounts(cur_rozdzial.capital_amounts, amounts)
                continue

            if cur_kind is None:
                continue

            # Economic category or indented sub-item ("- uposażenia...", "- wydatki związane...")
            is_sub = c2.startswith(("-", "–", "—"))
            clean_lbl = _clean_label(c2.lstrip("-–— "))
            group = _classify_economic_group(clean_lbl, cur_kind)
            item = ExpenditureCategoryItem(
                kind=cur_kind,
                group=group,
                label=clean_lbl,
                amounts=amounts,
            )

            target_list = cur_reserve.categories if cur_reserve is not None else cur_rozdzial.categories

            if is_sub and cur_parent_cat is not None:
                cur_parent_cat.children.append(item)
            else:
                target_list.append(item)
                if group == "jednostki_budzetowe":
                    cur_parent_cat = item
                else:
                    cur_parent_cat = None

    if grand_totals is None:
        raise ValueError("Could not find 'WYDATKI OGÓŁEM' row in Załącznik nr 2.")

    # Roll up current/capital totals per Dział and globally, plus leaf economic groups
    total_current = ExpenditureAmounts()
    total_capital = ExpenditureAmounts()
    economic_groups: dict[str, ExpenditureAmounts] = {}

    def _collect_leaves(cats: list[ExpenditureCategoryItem]) -> None:
        for cat in cats:
            if cat.children:
                _collect_leaves(cat.children)
            else:
                prev = economic_groups.get(cat.group, ExpenditureAmounts())
                economic_groups[cat.group] = _add_amounts(prev, cat.amounts)

    for dz in dzialy:
        dz_cur = ExpenditureAmounts()
        dz_cap = ExpenditureAmounts()
        for roz in dz.rozdzialy:
            dz_cur = _add_amounts(dz_cur, roz.current_amounts)
            dz_cap = _add_amounts(dz_cap, roz.capital_amounts)
            if roz.reserves:
                for res in roz.reserves:
                    _collect_leaves(res.categories)
            else:
                _collect_leaves(roz.categories)
        dz.current_amounts = dz_cur
        dz.capital_amounts = dz_cap
        total_current = _add_amounts(total_current, dz_cur)
        total_capital = _add_amounts(total_capital, dz_cap)

    return ExpendituresData(
        totals=grand_totals,
        current_totals=total_current,
        capital_totals=total_capital,
        economic_groups=economic_groups,
        dzialy=dzialy,
    )
