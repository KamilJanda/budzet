"""Parser for Załącznik nr 16 — Przychody i Rozchody (Financing / Deficit)."""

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
from ..schema import FinancingData, FinancingItem, FinancingNote

_NOTE_AMT_RE = re.compile(r"(\d[\d\s.]*(?:,\d+)?)\s*zł\s*$")


def _parse_notes_block(lines: list[list]) -> list[FinancingNote]:
    notes: list[FinancingNote] = []
    cur_text: list[str] = []
    cur_amount: float | None = None

    def flush() -> None:
        nonlocal cur_text, cur_amount
        if cur_text and cur_amount is not None:
            label = clean_ws(" ".join(cur_text)).lstrip("-–— ").strip()
            notes.append(FinancingNote(label=label, amount=cur_amount))
        cur_text = []
        cur_amount = None

    for ln in lines:
        full = clean_ws(" ".join(s.text for s in ln))
        if not full:
            continue
        if full.startswith("Na kwotę"):
            continue
        # Separate right-side amount spans (x0 >= 440) from left-side description spans
        left = clean_ws(" ".join(s.text for s in ln if s.x0 < 445))
        right = clean_ws(" ".join(s.text for s in ln if s.x0 >= 445))

        if left.startswith(("-", "–", "—")):
            flush()
            cur_text.append(left)
        elif left:
            cur_text.append(left)

        if right and ("zł" in right or re.search(r"\d", right)):
            cur_amount = parse_pln(right)
        elif left:
            m = _NOTE_AMT_RE.search(left)
            if m:
                cur_amount = parse_pln(m.group(1))
                cur_text[-1] = left[: m.start()].strip()

    flush()
    return notes


def parse_financing(doc: pymupdf.Document, page_indices: list[int]) -> FinancingData:
    """Parse Załącznik nr 16 (Przychody i Rozchody)."""
    przychody: list[FinancingItem] = []
    rozchody: list[FinancingItem] = []
    przychody_notes: list[FinancingNote] = []
    rozchody_notes: list[FinancingNote] = []
    przychody_total = 0.0
    rozchody_total = 0.0

    for idx in page_indices:
        page = normalize_page(doc[idx])
        words = merge_number_tokens(extract_styled_words(page))
        lines = group_spans_into_lines(words, y_tol=3.5)

        # Locate PRZYCHODY and ROZCHODY section headers by Y coordinate
        przychody_y: float | None = None
        rozchody_y: float | None = None
        for ln in lines:
            joined = re.sub(r"\s+", "", "".join(s.text for s in ln)).upper()
            if joined == "PRZYCHODY":
                przychody_y = ln[0].y0
            elif joined == "ROZCHODY":
                rozchody_y = ln[0].y0

        if przychody_y is None or rozchody_y is None:
            raise ValueError("Could not locate PRZYCHODY / ROZCHODY headings in Załącznik nr 16.")

        sections = [
            ("przychody", przychody_y, rozchody_y),
            ("rozchody", rozchody_y, page.rect.height),
        ]

        for kind, y_start, y_end in sections:
            sec_lines = [ln for ln in lines if y_start <= ln[0].yc < y_end]
            hdr = find_numbered_header_line(sec_lines, 3)
            if not hdr:
                continue
            _, hdr_spans = hdr
            centers = [s.xc for s in hdr_spans]
            header_y = max(s.y1 for s in hdr_spans)
            col_edges = col_edges_from_centers(
                centers,
                page.rect.width,
                custom_splits={(0, 1): centers[0] + 25.0, (1, 2): centers[2] - 60.0},
            )
            y_bounds = [
                y
                for y in get_row_y_boundaries(page, min_width=page.rect.width * 0.5, y_min=header_y - 2.0)
                if y < y_end
            ]
            bands = extract_banded_rows(page, col_edges, y_bounds, words=words)

            table_end_y = y_bounds[-1] if y_bounds else header_y
            for row in bands:
                paragraf = row.text(0)
                name = row.text(1)
                amt = parse_pln(row.text(2))
                if not paragraf and "RAZEM" in name.upper():
                    if kind == "przychody":
                        przychody_total = amt
                    else:
                        rozchody_total = amt
                    continue
                if re.fullmatch(r"\d{3,4}", paragraf):
                    item = FinancingItem(paragraf=paragraf, name=name, amount=amt)
                    if kind == "przychody":
                        przychody.append(item)
                    else:
                        rozchody.append(item)

            note_lines = [ln for ln in sec_lines if ln[0].yc > table_end_y + 4.0]
            notes = _parse_notes_block(note_lines)
            if kind == "przychody":
                przychody_notes.extend(notes)
            else:
                rozchody_notes.extend(notes)

    return FinancingData(
        przychody=przychody,
        rozchody=rozchody,
        przychody_notes=przychody_notes,
        rozchody_notes=rozchody_notes,
        przychody_total=przychody_total,
        rozchody_total=rozchody_total,
        deficit=round(przychody_total - rozchody_total, 2),
    )
