"""Parser for Wykaz zadań bieżących (Current Task-based Budget — Jednostki & Komórki UM)."""

from __future__ import annotations

import re
from typing import Literal

import pymupdf

from ..pdf_utils import (
    clean_ws,
    extract_styled_words,
    group_spans_into_lines,
    merge_number_tokens,
    normalize_page,
    parse_pln,
)
from ..schema import CurrentTask, TaskUnit

_DEPT_PREFIXES = ("DEPARTAMENT ", "PREZYDENT WROCŁAWIA", "SKARBNIK ", "SEKRETARZ ", "BIURO ")
_CODE_RE = re.compile(r"^(?:[A-ZĄĆĘŁŃÓŚŹŻ0-9][A-ZĄĆĘŁŃÓŚŹŻ0-9_.-]*/[A-ZĄĆĘŁŃÓŚŹŻ0-9/_.-]+|ZP\d{2}[A-Z0-9/_.-]*)$")


def _is_header_line(text: str) -> bool:
    up = text.upper()
    return (
        up.startswith("WYKAZ ZADAŃ BIEŻĄCYCH")
        or up.startswith("REALIZOWANYCH PRZEZ")
        or up.startswith("JEDNOSTKI ORGANIZACYJNE")
        or up.startswith("KOMÓRKI ORGANIZACYJNE")
    )


def _extract_task_header(ln: list) -> tuple[int, str, str, float] | None:
    """Detect a numbered task row: [x~73] <index> | [x~93 bold] <name> | [x~620..705] <code> | [x>690] <amount> zł."""
    if not ln:
        return None
    first = ln[0]
    if first.x0 > 88 or not first.text.isdigit():
        return None
    idx = int(first.text)
    # Require either bold name spans OR a currency amount on the right
    rest = ln[1:]
    if not rest:
        return None
    has_bold_name = any(s.is_bold and 85 <= s.x0 < 625 for s in rest)
    has_zl = any("zł" in s.text for s in rest)
    if not (has_bold_name or has_zl):
        return None

    name_spans = [s for s in rest if s.x0 < 625]
    right_spans = [s for s in rest if s.x0 >= 625]

    code = ""
    amt_parts: list[str] = []
    for s in right_spans:
        if not code and _CODE_RE.match(s.text):
            code = s.text
        elif s.text != "zł":
            amt_parts.append(s.text)

    # Sometimes a code sits slightly left of 625 (e.g. long code starting at 610)
    if not code and name_spans and _CODE_RE.match(name_spans[-1].text):
        code = name_spans.pop().text

    name = clean_ws(" ".join(s.text for s in name_spans))
    amount = parse_pln(" ".join(amt_parts)) if amt_parts else 0.0
    return idx, name, code, amount


def parse_current_tasks(
    doc: pymupdf.Document,
    page_indices: list[int],
    scope: Literal["jednostki", "urzad"],
) -> list[TaskUnit]:
    """Parse Wykaz zadań bieżących pages into TaskUnit objects with full Cel & Opis."""
    units: list[TaskUnit] = []
    cur_dept = ""
    cur_unit: TaskUnit | None = None
    cur_task: CurrentTask | None = None
    active_field: Literal["name", "cel", "opis"] | None = None

    for p_idx in page_indices:
        page = normalize_page(doc[p_idx])
        words = merge_number_tokens(extract_styled_words(page))
        lines = group_spans_into_lines(words, y_tol=3.8)

        for ln in lines:
            full = clean_ws(" ".join(s.text for s in ln))
            if not full:
                continue
            if _is_header_line(full):
                continue

            first = ln[0]
            # Page number at very bottom or top
            if len(ln) == 1 and first.text.isdigit() and (first.y0 > page.rect.height - 40 or first.y0 < 40):
                continue

            # Razem: total row for current unit
            if first.text.startswith("Razem") and first.x0 < 95:
                amt_str = clean_ws(" ".join(s.text for s in ln[1:] if s.text != "zł"))
                if cur_unit is not None:
                    cur_unit.declared_total = parse_pln(amt_str)
                cur_task = None
                active_field = None
                continue

            # Cel: line
            if first.text == "Cel:" and first.x0 < 90:
                text_after = clean_ws(" ".join(s.text for s in ln[1:]))
                if cur_task is not None:
                    cur_task.cel = text_after
                    active_field = "cel"
                continue

            # Opis: line
            if first.text == "Opis:" and first.x0 < 90:
                text_after = clean_ws(" ".join(s.text for s in ln[1:]))
                if cur_task is not None:
                    cur_task.opis = text_after
                    active_field = "opis"
                continue

            # Numbered task line
            task_hdr = _extract_task_header(ln)
            if task_hdr is not None:
                t_idx, t_name, t_code, t_amt = task_hdr
                if cur_unit is None:
                    cur_unit = TaskUnit(scope=scope, department=cur_dept or "Inne", unit=cur_dept or "Inne")
                    units.append(cur_unit)
                cur_task = CurrentTask(index=t_idx, code=t_code, name=t_name, amount=t_amt)
                cur_unit.tasks.append(cur_task)
                active_field = "name"
                continue

            # Department heading: bold line starting around x=90..100 with larger font (or known prefix)
            all_bold = all(s.is_bold for s in ln)
            max_font = max(s.font_size for s in ln)
            if all_bold and first.x0 >= 85 and (
                max_font >= 11.0 or full.upper().startswith(_DEPT_PREFIXES)
            ):
                # Ensure it's not a wrapped bold task title (which has active_field == "name" and font < 11)
                if max_font >= 10.5 or active_field != "name":
                    cur_dept = full
                    cur_task = None
                    active_field = None
                    continue

            # Unit / Komórka heading: non-bold line starting at x ~ 70..82 without "Cel:"/"Opis:"/"Razem"
            if first.x0 < 85 and not all_bold and not first.text.isdigit():
                # Could be a wrapped unit name if cur_unit has 0 tasks yet
                if cur_unit is not None and not cur_unit.tasks and cur_unit.department == (cur_dept or cur_unit.department):
                    cur_unit.unit = clean_ws(f"{cur_unit.unit} {full}")
                else:
                    cur_unit = TaskUnit(scope=scope, department=cur_dept or full, unit=full)
                    units.append(cur_unit)
                cur_task = None
                active_field = None
                continue

            # Continuation lines for active task (wrapped name, cel, or opis)
            if cur_task is not None and first.x0 >= 85:
                if active_field == "name":
                    # Check if code or amount wrapped onto second line of task title
                    name_parts: list[str] = []
                    for s in ln:
                        if s.x0 >= 625:
                            if not cur_task.code and _CODE_RE.match(s.text):
                                cur_task.code = s.text
                            elif s.text != "zł" and cur_task.amount == 0.0:
                                cur_task.amount = parse_pln(s.text)
                        else:
                            name_parts.append(s.text)
                    extra_name = clean_ws(" ".join(name_parts))
                    if extra_name:
                        cur_task.name = clean_ws(f"{cur_task.name} {extra_name}")
                elif active_field == "cel":
                    cur_task.cel = clean_ws(f"{cur_task.cel} {full}")
                elif active_field == "opis":
                    cur_task.opis = clean_ws(f"{cur_task.opis} {full}")

    # Compute sums for each unit
    for u in units:
        u.computed_total = round(sum(t.amount for t in u.tasks), 2)

    return [u for u in units if u.tasks or (u.declared_total and u.declared_total > 0)]
