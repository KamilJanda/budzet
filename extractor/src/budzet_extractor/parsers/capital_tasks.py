"""Parser for Wykaz zadań majątkowych (Capital Tasks by Unit / UM Office)."""

from __future__ import annotations

import re
from typing import Literal

import pymupdf

from ..pdf_utils import (
    clean_ws,
    extract_styled_words,
    get_fill_at,
    get_page_fills,
    group_spans_into_lines,
    merge_number_tokens,
    normalize_page,
    parse_pln,
)
from ..schema import CapitalTaskDepartment, CapitalTaskItem, CapitalTaskUnit

_CODE_RE = re.compile(r"^([A-Z0-9]+/[A-Z0-9/_-]+)\s*(.*)$")


def parse_capital_tasks(
    doc: pymupdf.Document,
    page_indices: list[int],
    scope: Literal["jednostki", "urzad"],
) -> list[CapitalTaskDepartment]:
    """Parse Wykaz zadań majątkowych pages (pp. 219-225 & pp. 226-231)."""
    departments: list[CapitalTaskDepartment] = []
    cur_dept: CapitalTaskDepartment | None = None
    cur_unit: CapitalTaskUnit | None = None
    cur_task: CapitalTaskItem | None = None

    for idx in page_indices:
        page = normalize_page(doc[idx])
        fills = get_page_fills(page)
        words = merge_number_tokens(extract_styled_words(page))
        lines = group_spans_into_lines(words, y_tol=3.5)

        amt_split_x = page.rect.width * 0.74

        for ln in lines:
            full = clean_ws(" ".join(s.text for s in ln))
            up = full.upper()
            if not full:
                continue
            if (
                "WYKAZ ZADAŃ MAJĄTKOWYCH" in up
                or "REALIZOWANYCH PRZEZ" in up
                or up.startswith("JEDNOSTKI ORGANIZACYJNE")
                or up.startswith("KOMÓRKI ORGANIZACYJNE")
            ):
                continue

            # Ignore standalone page numbers at bottom
            if len(ln) == 1 and ln[0].text.isdigit() and ln[0].y0 > page.rect.height - 50:
                continue

            left_words = [w for w in ln if w.x0 < amt_split_x]
            right_words = [w for w in ln if w.x0 >= amt_split_x]
            left_text = clean_ws(" ".join(w.text for w in left_words))
            right_text = clean_ws(" ".join(w.text for w in right_words))
            amount = parse_pln(right_text) if right_text else 0.0

            if left_text.upper() == "WYDATKI MAJĄTKOWE":
                cur_task = None
                continue

            yc = sum(w.yc for w in ln) / len(ln)
            fill = get_fill_at(fills, left_words[0].xc if left_words else 100.0, yc)
            is_bold = any(w.is_bold for w in left_words)
            first = left_words[0] if left_words else None

            # Department banner: shaded grey bar (e.g. (0.75, 0.75, 0.75))
            if fill is not None:
                cur_dept = CapitalTaskDepartment(
                    scope=scope,
                    department=left_text,
                    declared_total=amount,
                )
                departments.append(cur_dept)
                cur_unit = None
                cur_task = None
                continue

            # Numbered task row: starts with integer index at left margin (x0 < 95)
            if first is not None and first.text.isdigit() and first.x0 < 95:
                t_idx = int(first.text)
                rest = clean_ws(" ".join(w.text for w in left_words[1:]))
                m = _CODE_RE.match(rest)
                if m:
                    t_code, t_name = m.group(1), clean_ws(m.group(2))
                else:
                    t_code, t_name = "", rest
                if cur_unit is not None:
                    cur_task = CapitalTaskItem(
                        index=t_idx,
                        code=t_code,
                        name=t_name,
                        amount=amount,
                    )
                    cur_unit.tasks.append(cur_task)
                continue

            # Unit header row: bold or left-aligned at x0 < 90 with an amount on the right
            if first is not None and first.x0 < 90 and (is_bold or right_text):
                if cur_dept is None:
                    cur_dept = CapitalTaskDepartment(
                        scope=scope,
                        department=left_text,
                        declared_total=amount,
                    )
                    departments.append(cur_dept)
                cur_unit = CapitalTaskUnit(
                    scope=scope,
                    department=cur_dept.department,
                    unit=left_text,
                    declared_total=amount,
                )
                cur_dept.units.append(cur_unit)
                cur_task = None
                continue

            # Wrapped continuation line of a multi-line task title (or wrapped unit name)
            if cur_task is not None and left_text:
                cur_task.name = clean_ws(f"{cur_task.name} {left_text}")
                if amount > 0 and cur_task.amount == 0:
                    cur_task.amount = amount
            elif cur_unit is not None and not cur_unit.tasks and left_text:
                cur_unit.unit = clean_ws(f"{cur_unit.unit} {left_text}")
                if amount > 0 and cur_unit.declared_total == 0:
                    cur_unit.declared_total = amount

    return departments
