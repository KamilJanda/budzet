"""Shared PDF coordinate, styling, and Polish number parsing utilities."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable

import pymupdf

_NUM_CLEAN_RE = re.compile(r"[^\d,.-]")


def normalize_page(page: pymupdf.Page) -> pymupdf.Page:
    """Ensure rotated landscape sheets (90/270 deg) are upright in memory."""
    if page.rotation in (90, 270):
        page.set_rotation(0)
    return page


def clean_ws(text: str) -> str:
    """Normalize whitespace including non-breaking spaces."""
    return re.sub(r"\s+", " ", text.replace("\xa0", " ")).strip()


def parse_pln(text: str | None) -> float:
    """Parse a Polish formatted monetary string into float PLN.

    Examples:
        "9 078 060 000,00" -> 9078060000.0
        "1 693 778" -> 1693778.0
        "668 500 zł" -> 668500.0
        "1.799.037.072 zł" -> 1799037072.0
        "-" or "" -> 0.0
    """
    if not text:
        return 0.0
    s = clean_ws(text)
    if not s or s in ("-", "–", "—", "x", "X"):
        return 0.0
    s = s.replace("zł", "").replace("PLN", "").strip()
    # Remove spaces used as thousands separators
    s = s.replace(" ", "")
    # If both '.' and ',' exist or multiple dots exist, '.' is thousands separator
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    elif s.count(".") > 1:
        s = s.replace(".", "")
    elif "." in s:
        # Polish thousands separator with 3 digits after dot (e.g. 1.799.037 or 330.000)
        parts = s.split(".")
        if len(parts[-1]) == 3:
            s = "".join(parts)
    s = _NUM_CLEAN_RE.sub("", s)
    if not s or s in ("-", "."):
        return 0.0
    return round(float(s), 2)


def is_number_token(text: str) -> bool:
    """Return True if text looks like a Polish currency number or dash placeholder."""
    s = clean_ws(text).replace("zł", "").strip()
    if s in ("-", "–", "—"):
        return True
    return bool(re.fullmatch(r"-?\d{1,3}(?:[ .]\d{3})*(?:,\d{1,2})?|-?\d+(?:,\d{1,2})?", s))


@dataclass
class StyledSpan:
    x0: float
    y0: float
    x1: float
    y1: float
    text: str
    is_bold: bool
    font_size: float

    @property
    def xc(self) -> float:
        return (self.x0 + self.x1) / 2.0

    @property
    def yc(self) -> float:
        return (self.y0 + self.y1) / 2.0


@dataclass
class FillRect:
    rect: pymupdf.Rect
    color: tuple[float, ...]


def get_page_fills(page: pymupdf.Page) -> list[FillRect]:
    """Return non-white filled rectangles on the page (used to detect shaded rows)."""
    fills: list[FillRect] = []
    for d in page.get_drawings():
        fill = d.get("fill")
        rect = d.get("rect")
        if fill is None or rect is None:
            continue
        col = tuple(round(float(c), 2) for c in fill)
        # Skip white background fills and tiny artifacts
        if all(c >= 0.98 for c in col):
            continue
        if rect.height < 4 or rect.width < 20:
            continue
        fills.append(FillRect(rect=pymupdf.Rect(rect), color=col))
    return fills


def get_fill_at(fills: list[FillRect], x: float, y: float) -> tuple[float, ...] | None:
    """Return the shading color covering (x, y), or None if unshaded."""
    for f in fills:
        if f.rect.x0 - 1 <= x <= f.rect.x1 + 1 and f.rect.y0 - 1 <= y <= f.rect.y1 + 1:
            return f.color
    return None


def get_vertical_rules(page: pymupdf.Page, min_height: float = 40.0) -> list[float]:
    """Return sorted unique X positions of vertical table grid lines."""
    xs: list[float] = []
    for d in page.get_drawings():
        rect = d.get("rect")
        if rect is not None and rect.width <= 2.5 and rect.height >= min_height:
            xs.append((rect.x0 + rect.x1) / 2.0)
        for item in d.get("items", []):
            if item[0] == "l":
                p1, p2 = item[1], item[2]
                if abs(p1.x - p2.x) <= 1.5 and abs(p1.y - p2.y) >= min_height:
                    xs.append((p1.x + p2.x) / 2.0)
            elif item[0] == "re":
                r = item[1]
                if r.height >= min_height and r.width >= 5:
                    xs.append(r.x0)
                    xs.append(r.x1)
    if not xs:
        return []
    xs.sort()
    merged: list[float] = [xs[0]]
    for x in xs[1:]:
        if x - merged[-1] > 3.0:
            merged.append(x)
        else:
            merged[-1] = (merged[-1] + x) / 2.0
    return merged


def get_horizontal_rules(page: pymupdf.Page, min_width: float = 100.0) -> list[tuple[float, float, float]]:
    """Return sorted (y, x0, x1) of horizontal table rules."""
    rules: list[tuple[float, float, float]] = []
    for d in page.get_drawings():
        rect = d.get("rect")
        if rect is not None and rect.height <= 2.5 and rect.width >= min_width:
            rules.append(((rect.y0 + rect.y1) / 2.0, rect.x0, rect.x1))
        for item in d.get("items", []):
            if item[0] == "l":
                p1, p2 = item[1], item[2]
                if abs(p1.y - p2.y) <= 1.5 and abs(p1.x - p2.x) >= min_width:
                    rules.append(((p1.y + p2.y) / 2.0, min(p1.x, p2.x), max(p1.x, p2.x)))
            elif item[0] == "re":
                r = item[1]
                if r.width >= min_width and r.height >= 4:
                    rules.append((r.y0, r.x0, r.x1))
                    rules.append((r.y1, r.x0, r.x1))
    rules.sort(key=lambda t: t[0])
    return rules


def extract_styled_words(page: pymupdf.Page) -> list[StyledSpan]:
    """Extract word-level tokens with accurate bounding boxes and bold metadata.

    Uses rawdict character boxes so multi-column numbers merged in a single PDF span
    (e.g. '8 440 975 452,18         227 554 547,82') are cleanly split into words
    while preserving exact font/bold flags.
    """
    raw = page.get_text("rawdict")
    words: list[StyledSpan] = []
    for block in raw.get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            for span in line.get("spans", []):
                bold = bool(span.get("flags", 0) & 16) or any(
                    k in span.get("font", "") for k in ("Bold", "Demi", "Black", "Heavy")
                )
                size = float(span.get("size", 0.0))
                chars = span.get("chars", [])
                buf: list[str] = []
                x0 = y0 = x1 = y1 = 0.0

                def flush() -> None:
                    nonlocal buf
                    if buf:
                        txt = "".join(buf)
                        words.append(StyledSpan(x0, y0, x1, y1, txt, bold, size))
                        buf = []

                for ch in chars:
                    c = ch.get("c", "")
                    if not c or c.isspace():
                        flush()
                        continue
                    bx0, by0, bx1, by1 = ch["bbox"]
                    if not buf:
                        x0, y0, x1, y1 = bx0, by0, bx1, by1
                    else:
                        # Split if there's an unexpectedly wide kerning jump inside one span
                        if bx0 - x1 > max(size * 0.85, 6.0):
                            flush()
                            x0, y0, x1, y1 = bx0, by0, bx1, by1
                        else:
                            x0 = min(x0, bx0)
                            y0 = min(y0, by0)
                            x1 = max(x1, bx1)
                            y1 = max(y1, by1)
                    buf.append(c)
                flush()
    return words


def group_spans_into_lines(
    spans: Iterable[StyledSpan],
    y_tol: float = 3.5,
) -> list[list[StyledSpan]]:
    """Cluster spans into visual horizontal lines sorted top-to-bottom, left-to-right."""
    ordered = sorted(spans, key=lambda s: (s.yc, s.x0))
    lines: list[list[StyledSpan]] = []
    line_ys: list[float] = []
    for sp in ordered:
        if not lines or abs(sp.yc - line_ys[-1]) > y_tol:
            lines.append([sp])
            line_ys.append(sp.yc)
        else:
            lines[-1].append(sp)
            # Update running average y center
            n = len(lines[-1])
            line_ys[-1] = (line_ys[-1] * (n - 1) + sp.yc) / n
    for ln in lines:
        ln.sort(key=lambda s: s.x0)
    return lines


def find_numbered_header_line(
    lines: list[list[StyledSpan]],
    expected_count: int,
) -> tuple[int, list[StyledSpan]] | None:
    """Find the table column-number row '1 2 3 ... N' and return (line_idx, spans)."""
    expected = [str(i) for i in range(1, expected_count + 1)]
    for idx, ln in enumerate(lines):
        texts = [s.text for s in ln]
        if texts == expected:
            return idx, ln
        # Occasionally page number or stray token might sit outside; check subsequence
        if len(ln) >= expected_count:
            matched: list[StyledSpan] = []
            want = 1
            for s in ln:
                if s.text == str(want):
                    matched.append(s)
                    want += 1
                    if want > expected_count:
                        return idx, matched
    return None


def assign_to_columns(
    line: list[StyledSpan],
    col_edges: list[tuple[float, float]],
) -> list[list[StyledSpan]]:
    """Assign each span in a line to the column interval containing its center."""
    cols: list[list[StyledSpan]] = [[] for _ in col_edges]
    for sp in line:
        xc = sp.xc
        placed = False
        for i, (cx0, cx1) in enumerate(col_edges):
            if cx0 <= xc <= cx1:
                cols[i].append(sp)
                placed = True
                break
        if not placed:
            # Fallback to nearest column center
            best_i = min(
                range(len(col_edges)),
                key=lambda i: abs(xc - (col_edges[i][0] + col_edges[i][1]) / 2.0),
            )
            cols[best_i].append(sp)
    return cols


def join_cell(spans: list[StyledSpan]) -> str:
    """Join spans inside a table cell into clean text."""
    if not spans:
        return ""
    ordered = sorted(spans, key=lambda s: (round(s.yc / 4.0), s.x0))
    return clean_ws(" ".join(s.text for s in ordered))


@dataclass
class BandRow:
    y0: float
    y1: float
    cells: list[list[StyledSpan]]
    fill: tuple[float, ...] | None

    def text(self, col: int) -> str:
        return join_cell(self.cells[col])

    def is_bold(self, col: int = 0) -> bool:
        return any(s.is_bold for s in self.cells[col])

    def x0(self, col: int = 0) -> float:
        return min((s.x0 for s in self.cells[col]), default=0.0)


def get_row_y_boundaries(
    page: pymupdf.Page,
    min_width: float,
    y_min: float = 0.0,
) -> list[float]:
    """Collect deduplicated Y coordinates of horizontal table row borders."""
    ys: list[float] = []
    for d in page.get_drawings():
        for it in d.get("items", []):
            if it[0] == "l":
                p1, p2 = it[1], it[2]
                if abs(p1.y - p2.y) <= 1.2 and abs(p1.x - p2.x) >= min_width:
                    y = (p1.y + p2.y) / 2.0
                    if y >= y_min:
                        ys.append(y)
            elif it[0] == "re":
                r = it[1]
                if r.width >= min_width:
                    if r.y0 >= y_min:
                        ys.append(r.y0)
                    if r.y1 >= y_min:
                        ys.append(r.y1)
        rect = d.get("rect")
        if rect is not None and rect.height <= 2.5 and rect.width >= min_width:
            y = (rect.y0 + rect.y1) / 2.0
            if y >= y_min:
                ys.append(y)
    if not ys:
        return []
    ys.sort()
    dedup: list[float] = [ys[0]]
    for y in ys[1:]:
        if y - dedup[-1] > 3.0:
            dedup.append(y)
        else:
            dedup[-1] = (dedup[-1] + y) / 2.0
    return dedup


def col_edges_from_centers(
    centers: list[float],
    page_width: float,
    custom_splits: dict[tuple[int, int], float] | None = None,
) -> list[tuple[float, float]]:
    """Build contiguous [x0, x1] intervals from column center X coordinates."""
    n = len(centers)
    splits: list[float] = [0.0]
    for i in range(n - 1):
        if custom_splits and (i, i + 1) in custom_splits:
            splits.append(custom_splits[(i, i + 1)])
        else:
            splits.append((centers[i] + centers[i + 1]) / 2.0)
    splits.append(page_width)
    return [(splits[i], splits[i + 1]) for i in range(n)]


_NUM_PART_RE = re.compile(r"^-?\d+(?:[.,]\d+)?$")


def merge_number_tokens(
    words: list[StyledSpan],
    max_gap: float = 5.5,
    y_tol: float = 2.5,
) -> list[StyledSpan]:
    """Merge adjacent space-separated Polish number groups (e.g. '9' '078' '060' '000,00').

    Leaves wide inter-column gaps untouched so each multi-digit Polish number becomes
    one indivisible span with an accurate bounding box and center.
    """
    if not words:
        return []
    lines = group_spans_into_lines(words, y_tol=y_tol)
    merged_all: list[StyledSpan] = []
    for ln in lines:
        out: list[StyledSpan] = []
        for sp in ln:
            if (
                out
                and _NUM_PART_RE.fullmatch(out[-1].text)
                and _NUM_PART_RE.fullmatch(sp.text)
                and 0 <= (sp.x0 - out[-1].x1) <= max_gap
                and len(sp.text.split(",")[0]) == 3
                and "," not in out[-1].text
            ):
                prev = out[-1]
                out[-1] = StyledSpan(
                    x0=prev.x0,
                    y0=min(prev.y0, sp.y0),
                    x1=sp.x1,
                    y1=max(prev.y1, sp.y1),
                    text=f"{prev.text} {sp.text}",
                    is_bold=prev.is_bold or sp.is_bold,
                    font_size=max(prev.font_size, sp.font_size),
                )
            else:
                out.append(sp)
        merged_all.extend(out)
    return merged_all


def extract_banded_rows(
    page: pymupdf.Page,
    col_edges: list[tuple[float, float]],
    y_boundaries: list[float],
    words: list[StyledSpan] | None = None,
    fills: list[FillRect] | None = None,
) -> list[BandRow]:
    """Group page words into exact horizontal table bands defined by y_boundaries."""
    if words is None:
        words = merge_number_tokens(extract_styled_words(page))
    if fills is None:
        fills = get_page_fills(page)

    bands: list[BandRow] = []
    for i in range(len(y_boundaries) - 1):
        y0, y1 = y_boundaries[i], y_boundaries[i + 1]
        if y1 - y0 < 5.0:
            continue
        band_words = [w for w in words if y0 - 1.0 <= w.yc <= y1 + 1.0]
        if not band_words:
            continue
        cells = assign_to_columns(band_words, col_edges)
        yc = (y0 + y1) / 2.0
        xc = (col_edges[0][0] + col_edges[-1][1]) / 2.0
        # Check fill at first non-empty cell or middle of row
        fill = get_fill_at(fills, xc, yc)
        if fill is None:
            for c in cells:
                if c:
                    fill = get_fill_at(fills, c[0].xc, c[0].yc)
                    if fill is not None:
                        break
        bands.append(BandRow(y0=y0, y1=y1, cells=cells, fill=fill))
    return bands

