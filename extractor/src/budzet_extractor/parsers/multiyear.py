"""Parser for Wykaz zadań ujętych w programach wieloletnich (Multi-year Programs & Osiedla)."""

from __future__ import annotations

import re

import pymupdf

from ..pdf_utils import (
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
)
from ..schema import (
    MultiyearProgram,
    MultiyearProgramsData,
    MultiyearSubprogram,
    MultiyearTask,
    MultiyearYearAmount,
)

_UNIT_MULT = 1000.0  # PDF values are in tyś. zł -> stored in PLN
_YEAR_RE = re.compile(r"\b(20\d{2})\b")

# Unambiguous aliases, abbreviations, and known PDF typos in the Osiedle column.
# IMPORTANT: Never add ambiguous substrings shared by two osiedla (e.g. bare "popowice" or "muchobór").
_OSIEDLE_ALIASES: dict[str, str] = {
    # Pilczyce-Kozanów-Popowice Płn.
    "pilczyce-kozanów-popowice płn": "Pilczyce-Kozanów-Popowice Płn.",
    "pilczyce-kozanów-popowice pdn": "Pilczyce-Kozanów-Popowice Płn.",
    "pilczyce-kozanów-popowice": "Pilczyce-Kozanów-Popowice Płn.",
    "popowice płn": "Pilczyce-Kozanów-Popowice Płn.",
    "popowice pln": "Pilczyce-Kozanów-Popowice Płn.",
    "pilczyce": "Pilczyce-Kozanów-Popowice Płn.",
    "pliczyce": "Pilczyce-Kozanów-Popowice Płn.",
    "kozanów": "Pilczyce-Kozanów-Popowice Płn.",
    "koaznów": "Pilczyce-Kozanów-Popowice Płn.",
    # Gądów-Popowice Płd.
    "gądów-popowice płd": "Gądów-Popowice Płd.",
    "gądów-popowice pd": "Gądów-Popowice Płd.",
    "gądów-pop.płd": "Gądów-Popowice Płd.",
    "gądów-pop.pd": "Gądów-Popowice Płd.",
    "popowice płd": "Gądów-Popowice Płd.",
    "popowice pd": "Gądów-Popowice Płd.",
    "gądów": "Gądów-Popowice Płd.",
    # Jerzmanowo-Jarnołtów-Strachowice-Osiniec
    "jarnołtów-strachocin-osiniec": "Jerzmanowo-Jarnołtów-Strachowice-Osiniec",
    "jerzmanowo-jarnołtów-strachowice": "Jerzmanowo-Jarnołtów-Strachowice-Osiniec",
    "jerzmanowo": "Jerzmanowo-Jarnołtów-Strachowice-Osiniec",
    "jarnołtów": "Jerzmanowo-Jarnołtów-Strachowice-Osiniec",
    "strachowice": "Jerzmanowo-Jarnołtów-Strachowice-Osiniec",
    "osiniec": "Jerzmanowo-Jarnołtów-Strachowice-Osiniec",
    "osieniec": "Jerzmanowo-Jarnołtów-Strachowice-Osiniec",
    # Polanowice-Poświętne-Ligota
    "planowice-poświętne-ligota": "Polanowice-Poświętne-Ligota",
    "polanowice": "Polanowice-Poświętne-Ligota",
    "poświętne": "Polanowice-Poświętne-Ligota",
    "poś więtne": "Polanowice-Poświętne-Ligota",
    "ligota": "Polanowice-Poświętne-Ligota",
    # Powstańców Śląskich
    "powstańców śl.": "Powstańców Śląskich",
    "powstańców śl": "Powstańców Śląskich",
    "powst ańców śl": "Powstańców Śląskich",
    "powstańvów śl": "Powstańców Śląskich",
    # Przedmieścia
    "przedmieście oł.": "Przedmieście Oławskie",
    "przedmieście ołaskie": "Przedmieście Oławskie",
    "przedmieście św.": "Przedmieście Świdnickie",
    # Other compound osiedla & PDF typos
    "biskupin-sępolno-dąbie": "Biskupin-Sępolno-Dąbie-Bartoszowice",
    "biskupin": "Biskupin-Sępolno-Dąbie-Bartoszowice",
    "sępolno": "Biskupin-Sępolno-Dąbie-Bartoszowice",
    "bartoszowice": "Biskupin-Sępolno-Dąbie-Bartoszowice",
    "karłowice-różanka": "Karłowice-Różanka",
    "karłowice": "Karłowice-Różanka",
    "kałowice": "Karłowice-Różanka",
    "różanka": "Karłowice-Różanka",
    "psie pole": "Psie Pole-Zawidawie",
    "psia pole": "Psie Pole-Zawidawie",
    "zawidawie": "Psie Pole-Zawidawie",
    "partynice": "Krzyki-Partynice",
    "krzyki": "Krzyki-Partynice",
    "grabiszyn": "Grabiszyn-Grabiszynek",
    "grabiszynek": "Grabiszyn-Grabiszynek",
    "grbiszyn": "Grabiszyn-Grabiszynek",
    "strachocin": "Strachocin-Swojczyce-Wojnów",
    "strachcocin": "Strachocin-Swojczyce-Wojnów",
    "swojczyce": "Strachocin-Swojczyce-Wojnów",
    "wojnów": "Strachocin-Swojczyce-Wojnów",
    "osobowice": "Osobowice-Rędzin",
    "rędzin": "Osobowice-Rędzin",
    "zacisze-zalesie": "Zacisze-Zalesie-Szczytniki",
    "zacisze": "Zacisze-Zalesie-Szczytniki",
    "zalesie": "Zacisze-Zalesie-Szczytniki",
    "szczytniki": "Zacisze-Zalesie-Szczytniki",
    "książe": "Księże",
    "lesnica": "Leśnica",
    "nadorze": "Nadodrze",
}

# Ambiguous hyphen-parts that belong to >1 official osiedle and must not auto-match alone
_AMBIGUOUS_PARTS = {"popowice", "muchobór", "przedmieście", "stare", "nowy", "miasto", "wielki", "mały"}


def _normalize_osiedla(raw: str, canonical_osiedla: list[str]) -> tuple[list[str], bool]:
    """Match raw PDF Osiedle cell text to canonical Wrocław osiedla names."""
    text = clean_ws(raw)
    if not text:
        return [], False
    # Rejoin spaces on BOTH sides of hyphens (e.g. "Pilczyce- Kozanów - Popowice Płn.")
    text = re.sub(r"\s*[-–—]\s*", "-", text)
    low = text.lower().strip()

    if (
        low in ("x", "-", "–", "—")
        or "na terenie miasta" in low
        or "całe miasto" in low
        or "teren miasta" in low
        or low == "wrocław"
    ):
        return [], True

    matched: list[str] = []
    remaining = low

    # 1. Exact canonical matches (longest first so compound names consume their parts cleanly)
    for canon in sorted(canonical_osiedla, key=len, reverse=True):
        c_low = canon.lower()
        if c_low in remaining:
            if canon not in matched:
                matched.append(canon)
            remaining = remaining.replace(c_low, " ")

    # 2. Unambiguous aliases, abbreviations, and PDF typos (longest first)
    for alias, target in sorted(_OSIEDLE_ALIASES.items(), key=lambda kv: -len(kv[0])):
        if alias in remaining:
            if target not in matched:
                matched.append(target)
            remaining = remaining.replace(alias, " ")

    # 3. Fallback: unambiguous hyphenated component parts (length >= 5, not in _AMBIGUOUS_PARTS)
    for canon in sorted(canonical_osiedla, key=len, reverse=True):
        parts = [
            p.strip().lower()
            for p in canon.split("-")
            if len(p.strip()) >= 5 and p.strip().lower() not in _AMBIGUOUS_PARTS
        ]
        for p in parts:
            if p in remaining:
                if canon not in matched:
                    matched.append(canon)
                remaining = remaining.replace(p, " ")

    return matched, False


def _detect_years_from_header(lines: list[list]) -> tuple[list[int], str]:
    """Detect the 4 explicit years (e.g. [2027, 2028, 2029, 2030]) and 'po 2030' label."""
    for ln in lines[:10]:
        joined = clean_ws(" ".join(s.text for s in ln))
        years = [int(y) for y in _YEAR_RE.findall(joined)]
        # Header line typically has e.g. 2027 2028 2029 2030 po 2030
        if len(years) >= 4:
            first_four = years[:4]
            after_lbl = f"po {first_four[-1]}"
            return first_four, after_lbl
    return [2027, 2028, 2029, 2030], "po 2030"


def _fill_kind(fill: tuple[float, ...] | None) -> str:
    if fill is None:
        return "none"
    if len(fill) == 3:
        r, g, b = fill
        # Blue sector header ~(0.55, 0.71, 0.89)
        if b > r + 0.12 and b > g + 0.05:
            return "sector"
        # Yellow program header ~(1.0, 1.0, 0.8)
        if r > 0.9 and g > 0.9 and b < 0.9:
            return "program"
        # Grey subprogram header ~(0.85, 0.85, 0.85)
        if abs(r - g) < 0.08 and abs(g - b) < 0.08 and 0.65 <= r <= 0.93:
            return "subprogram"
    elif len(fill) == 1 and 0.65 <= fill[0] <= 0.93:
        return "subprogram"
    return "other"


def _sum_year_map(by_year: dict[str, MultiyearYearAmount], after_own: float) -> float:
    return round(
        sum(v.own + v.other for v in by_year.values()) + after_own,
        2,
    )


def _extract_year_amounts(
    row,
    years: list[int],
    is_summary_row: bool = False,
) -> tuple[dict[str, MultiyearYearAmount], float]:
    """Extract per-year amounts.

    Task rows have separate 'Środki własne' and 'Środki pozostałe' columns.
    Program/Subprogram banner rows print one merged total centered across each year pair;
    store that combined value in `own` (with `other=0`) so it isn't mislabeled as external funds.
    """
    by_year: dict[str, MultiyearYearAmount] = {}
    for yi, yr in enumerate(years):
        c_own = 3 + yi * 2
        c_oth = 4 + yi * 2
        own_val = parse_pln(row.text(c_own)) * _UNIT_MULT
        oth_val = parse_pln(row.text(c_oth)) * _UNIT_MULT
        if is_summary_row:
            by_year[str(yr)] = MultiyearYearAmount(own=round(own_val + oth_val, 2), other=0.0)
        else:
            by_year[str(yr)] = MultiyearYearAmount(own=own_val, other=oth_val)
    after_own = parse_pln(row.text(11)) * _UNIT_MULT
    return by_year, after_own


def parse_multiyear_programs(
    doc: pymupdf.Document,
    page_indices: list[int],
    canonical_osiedla: list[str],
) -> MultiyearProgramsData:
    """Parse Wykaz zadań ujętych w programach wieloletnich (pp. 232-252)."""
    years: list[int] = [2027, 2028, 2029, 2030]
    after_label = "po 2030"
    years_detected = False

    programs: list[MultiyearProgram] = []
    cur_sector = ""
    cur_program: MultiyearProgram | None = None
    cur_subprogram: MultiyearSubprogram | None = None

    for idx in page_indices:
        page = normalize_page(doc[idx])
        words = merge_number_tokens(extract_styled_words(page))
        lines = group_spans_into_lines(words, y_tol=3.0)

        if not years_detected:
            years, after_label = _detect_years_from_header(lines)
            years_detected = True

        hdr = find_numbered_header_line(lines, 13)
        if not hdr:
            continue
        _, hdr_spans = hdr
        centers = [s.xc for s in hdr_spans]
        header_y = max(s.y1 for s in hdr_spans)

        # Build exact column edges from header centers
        # Col 0: Lp., Col 1: Program/Zadanie, Col 2: Jednostka, Col 3..10: 4x(own,other), Col 11: po 2030, Col 12: Osiedle
        custom: dict[tuple[int, int], float] = {
            (0, 1): centers[0] + 19.0,
            (1, 2): centers[2] - 33.0,
            (2, 3): centers[2] + 33.0,
            (11, 12): centers[11] + 25.0,
        }
        for i in range(3, 11):
            custom[(i, i + 1)] = (centers[i] + centers[i + 1]) / 2.0

        col_edges = col_edges_from_centers(centers, page.rect.width, custom_splits=custom)
        y_bounds = get_row_y_boundaries(page, min_width=page.rect.width * 0.55, y_min=header_y - 2.0)
        fills = get_page_fills(page)
        bands = extract_banded_rows(page, col_edges, y_bounds, words=words, fills=fills)

        for row in bands:
            c0 = row.text(0)
            c1 = clean_ws(row.text(1))
            c2 = clean_ws(row.text(2))
            c12 = clean_ws(row.text(12))

            if not c0 and not c1 and not c2 and not row.text(3):
                continue

            kind = _fill_kind(row.fill)

            # Sector banner (blue)
            if kind == "sector":
                cur_sector = clean_ws(f"{c0} {c1}")
                cur_program = None
                cur_subprogram = None
                continue

            # Program banner (yellow)
            if kind == "program" or (c0.startswith("WPI/") and row.is_bold(0)):
                by_year, after_own = _extract_year_amounts(row, years, is_summary_row=True)
                cur_program = MultiyearProgram(
                    sector=cur_sector or "Inne",
                    code=c0,
                    name=c1,
                    by_year=by_year,
                    after_last_year_own=after_own,
                    total_all_years=_sum_year_map(by_year, after_own),
                )
                programs.append(cur_program)
                cur_subprogram = None
                continue

            # Subprogram banner (grey)
            if kind == "subprogram":
                if cur_program is not None:
                    by_year, after_own = _extract_year_amounts(row, years, is_summary_row=True)
                    cur_subprogram = MultiyearSubprogram(
                        code=c0,
                        name=c1,
                        by_year=by_year,
                        after_last_year_own=after_own,
                        total_all_years=_sum_year_map(by_year, after_own),
                    )
                    cur_program.subprograms.append(cur_subprogram)
                continue

            # Regular project/task row
            if cur_program is None:
                continue

            # Skip stray header rows or empty continuation rows
            if c0 == "Lp." or c0 == "1":
                continue

            by_year, after_own = _extract_year_amounts(row, years, is_summary_row=False)
            osiedla, city_wide = _normalize_osiedla(c12, canonical_osiedla)
            task = MultiyearTask(
                index=c0.rstrip("."),
                name=c1,
                unit=c2,
                by_year=by_year,
                after_last_year_own=after_own,
                total_all_years=_sum_year_map(by_year, after_own),
                osiedle_raw=c12,
                osiedla=osiedla,
                city_wide=city_wide,
            )
            if cur_subprogram is not None:
                cur_subprogram.tasks.append(task)
            else:
                cur_program.tasks.append(task)

    return MultiyearProgramsData(
        years=years,
        after_year_label=after_label,
        unit_precision=int(_UNIT_MULT),
        programs=programs,
    )
