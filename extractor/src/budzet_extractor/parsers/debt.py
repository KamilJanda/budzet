"""Parser for Informacja o stanie zobowiązań Miasta (Municipal Debt)."""

from __future__ import annotations

import re

import pymupdf

from ..pdf_utils import (
    clean_ws,
    extract_styled_words,
    group_spans_into_lines,
    merge_number_tokens,
    normalize_page,
    parse_pln,
)
from ..schema import DebtData, DebtItem, DebtSubItem

_MONTHS_PL = {
    "STYCZNIA": "01",
    "LUTEGO": "02",
    "MARCA": "03",
    "KWIETNIA": "04",
    "MAJA": "05",
    "CZERWCA": "06",
    "LIPCA": "07",
    "SIERPNIA": "08",
    "WRZEŚNIA": "09",
    "PAŹDZIERNIKA": "10",
    "LISTOPADA": "11",
    "GRUDNIA": "12",
}


def _parse_polish_date(text: str) -> str:
    m = re.search(r"(\d{1,2})\s+([A-ZĄĆĘŁŃÓŚŹŻ]+)\s+(\d{4})", text.upper())
    if not m:
        return text
    day = int(m.group(1))
    month = _MONTHS_PL.get(m.group(2), "01")
    year = m.group(3)
    return f"{year}-{month}-{day:02d}"


def parse_debt(doc: pymupdf.Document, page_indices: list[int]) -> DebtData:
    """Parse Informacja o stanie zobowiązań Miasta."""
    as_of_label = ""
    as_of = ""
    total = 0.0
    items: list[DebtItem] = []
    footnote_lines: list[str] = []

    current_item: DebtItem | None = None

    for idx in page_indices:
        page = normalize_page(doc[idx])
        words = merge_number_tokens(extract_styled_words(page))
        lines = group_spans_into_lines(words, y_tol=4.0)

        for ln in lines:
            full = clean_ws(" ".join(s.text for s in ln))
            upper = full.upper()
            if not full:
                continue
            if "INFORMACJA O STANIE ZOBOWIĄZAŃ" in upper:
                continue
            if "WEDŁUG STANU NA DZIEŃ" in upper:
                as_of_label = full
                as_of = _parse_polish_date(full)
                continue
            if full.startswith("*") or (footnote_lines and ln[0].y0 > 550):
                footnote_lines.append(full)
                continue

            # Split label (left of x=390) and amount (right of x=390)
            left = clean_ws(" ".join(s.text for s in ln if s.x0 < 390))
            right = clean_ws(" ".join(s.text for s in ln if s.x0 >= 390))

            if "ZOBOWIĄZANIA OGÓŁEM" in left.upper():
                total = parse_pln(right)
                continue

            if not right:
                continue

            amt = parse_pln(right)
            # Top-level numbered item: "1. Kredyty i pożyczki,"
            m_top = re.match(r"^(\d+)\.\s*(.+)$", left)
            if m_top:
                label = m_top.group(2).rstrip(",").strip()
                item = DebtItem(label=label, amount=amt)
                items.append(item)
                current_item = item
                continue

            # Sub-item: "1) z Europejskiego..." or "- dostaw towarów i usług"
            m_sub = re.match(r"^(?:\d+\)|[-–—])\s*(.+)$", left)
            if m_sub and current_item is not None:
                label = m_sub.group(1).strip()
                current_item.children.append(DebtSubItem(label=label, amount=amt))

    return DebtData(
        as_of=as_of,
        as_of_label=as_of_label,
        total=total,
        items=items,
        footnote=clean_ws(" ".join(footnote_lines)) if footnote_lines else None,
    )
