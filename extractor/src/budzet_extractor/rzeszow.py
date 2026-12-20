"""Extraction pipeline for the Rzeszów municipal budget PDF layout.

Every table in this document is fully ruled, so rows are read with PyMuPDF's table
finder. Sections Rzeszów does not publish (district councils, multi-year programmes,
funding sources per project) are left empty rather than estimated.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterator
from datetime import datetime, timezone
from pathlib import Path

import pymupdf

from . import schema as s
from .pdf_utils import clean_ws, parse_pln
from .validator import _check

_AMOUNT_RE = re.compile(r"-?\d{1,3}(?: \d{3})*(?:,\d+)?")
_AGGREGATE_RE = re.compile(
    r"^(Wydatki (razem|bieżące|majątkowe)|Razem wydatki|Zadania |wydatki |- |transfery |świadczenia na rzecz"
    r"|obsługa długu|nakłady na|wniesienie )"
)
_AMOUNT_FIELDS = ("total", "gmina_own", "gmina_delegated", "powiat_own", "powiat_delegated")


def is_rzeszow_budget(doc: pymupdf.Document) -> bool:
    text = clean_ws(doc[0].get_text()).upper()
    return "UCHWAŁA BUDŻETOWA" in text and "MIASTA RZESZOWA" in text


# --- locating and reading tables -------------------------------------------------


def _locate(doc: pymupdf.Document) -> dict[str, list[int]]:
    """Map table/annex ids ('T3.1', 'Z5', ...) to page indices; headings start a section."""
    titles = {
        "Zestawienie wydatków bieżących i majątkowych budżetu Miasta Rzeszowa na rok budżetowy, "
        "z uwzględnieniem kwot a także relacji": "PREV",
        "Zestawienie wydatków Miasta Rzeszowa w roku budżetowym, z podziałem na jednostki": "UNITS",
        "ZADŁUŻENIE Zgodnie z uchwałą": "DEBT",
    }
    pages: dict[str, list[int]] = defaultdict(list)
    current = ""
    for i, page in enumerate(doc):
        text = clean_ws(page.get_text(sort=True))
        if m := re.match(r"(Tabela|Za[łl][aą]cznik) Nr (\d+(?:\.\d+)?)", text):
            current = ("T" if m[1] == "Tabela" else "Z") + m[2]
        elif re.match(r"UZASADNIENIE|Zestawienie|ZESTAWIENIE|OGÓLNE|Poniższe tabele|SPIS|ZADŁUŻENIE", text):
            current = next((key for title, key in titles.items() if text.startswith(title)), "")
        if current:
            pages[current].append(i)
    return pages


def _rows(doc: pymupdf.Document, pages: list[int]) -> Iterator[list[str]]:
    for i in pages:
        for table in doc[i].find_tables().tables:
            for row in table.extract():
                yield [clean_ws(c or "") for c in row]


def _plan_rows(doc: pymupdf.Document, pages: list[int]) -> Iterator[tuple[list[str], str, float]]:
    """Yield (leading cells, label, amount) for rows ending in a 'Plan' amount."""
    for row in _rows(doc, pages):
        if len(row) >= 3 and _AMOUNT_RE.fullmatch(row[-1]):
            yield row[:-2], row[-2], parse_pln(row[-1])


def _sentence(name: str) -> str:
    lowered = name[:1] + name[1:].lower()
    return re.sub(r"\b(i{1,3})(?= stopnia| i ii stopnia)", lambda m: m[1].upper(), lowered)


# --- revenues --------------------------------------------------------------------

_OWN_SUBGROUPS = [
    ("Udział w podatkach stanowiących dochód budżetu państwa", r"^UDZIAŁY JEDNOSTEK"),
    ("Wpływy z podatków", r"^PODATEK"),
    (
        "Dochody z majątku",
        r"^(NAJEM|ZBYCIE|PRZEKSZTAŁCENIE|OPŁATY Z TYTUŁU UŻYTKOWANIA|OPŁATY ZA TRWAŁY|DYWIDENDA)",
    ),
    (
        "Dochody z usług",
        r"^(USŁUGI|OPŁATY ZA WYŻYWIENIE|OPŁATY RODZICÓW|ENERGIA|WODA|SPRZEDAŻ|UDOSTĘPNIANIE MAP)",
    ),
    ("Wpływy z opłat", r"^(OPŁAT|INNE LOKALNE OPŁATY|CZĘŚĆ OPŁATY|RÓŻNE OPŁATY)"),
    ("Pozostałe dochody", r""),
]
_CATEGORIES = [
    ("dochody_wlasne", "Dochody własne"),
    ("subwencja_ogolna", "Subwencja ogólna"),
    ("dotacje_budzet_panstwa", "Dotacje celowe z budżetu państwa"),
    ("srodki_europejskie", "Dotacje w ramach programów finansowanych ze środków europejskich"),
    ("dotacje_porozumienia_jst", "Środki od innych jednostek samorządu terytorialnego"),
    ("dotacje_fundusze", "Dotacje i środki z funduszy"),
    ("srodki_inne_zrodla", "Środki z innych źródeł"),
]


def _revenue_category(name: str) -> str:
    """The PDF lists revenues by title only; this grouping is ours, not the city's."""
    for cat, pattern in (
        ("subwencja_ogolna", r"^SUBWENCJE"),
        ("srodki_europejskie", r"^DOTACJA.*ŚRODKÓW EUROPEJSKICH"),
        ("dotacje_fundusze", r"^(DOTACJA|ŚRODKI) Z .*FUNDUSZ"),
        ("dotacje_budzet_panstwa", r"^DOTACJA CELOWA Z BUDŻETU PAŃSTWA"),
        ("dotacje_porozumienia_jst", r"^(DOTACJA CELOWA OTRZYMANA|WPŁATY GMIN)"),
        ("srodki_inne_zrodla", r"^ŚRODKI OD POZOSTAŁYCH"),
    ):
        if re.search(pattern, name):
            return cat
    return "dochody_wlasne"


def _rev_sum(items: list) -> s.RevenueAmounts:
    fields = ("total", "current_gmina", "current_powiat", "capital_gmina", "capital_powiat")
    return s.RevenueAmounts(**{f: sum(getattr(i.amounts, f) for i in items) for f in fields})


def _parse_revenues(doc, pages) -> tuple[s.RevenuesData, dict[str, float]]:
    amounts: dict[str, dict[str, dict[str, float]]] = defaultdict(
        lambda: defaultdict(lambda: defaultdict(float))
    )
    printed: dict[str, float] = {}
    for level, key in (("gmina", "T1.1"), ("powiat", "T1.2")):
        dzial = kind = ""
        for lead, label, amount in _plan_rows(doc, pages[key]):
            if lead[0]:
                dzial = lead[0]
            elif label == "Dochody razem":
                printed[level] = amount
            elif label in ("Dochody bieżące", "Dochody majątkowe"):
                kind = "current" if label.endswith("bieżące") else "capital"
                if not dzial:
                    printed[f"{kind}_{level}"] = amount
            else:
                amounts[label][dzial][f"{kind}_{level}"] += amount

    by_group: dict[tuple[str, str], list[s.RevenueLineItem]] = defaultdict(list)
    for label, per_dzial in amounts.items():
        details = [
            s.RevenueLineItem(
                name=f"Dział {dz}", dzial=dz, amounts=s.RevenueAmounts(total=sum(a.values()), **a)
            )
            for dz, a in sorted(per_dzial.items())
        ]
        item = s.RevenueLineItem(
            name=_sentence(label),
            dzial=details[0].dzial if len(details) == 1 else None,
            amounts=_rev_sum(details),
            details=details if len(details) > 1 else [],
        )
        cat = _revenue_category(label)
        sub = next(n for n, p in _OWN_SUBGROUPS if re.search(p, label)) if cat == "dochody_wlasne" else ""
        by_group[cat, sub].append(item)

    categories = []
    for cat_id, name in _CATEGORIES:
        subgroups = [
            s.RevenueSubgroup(name=sub, amounts=_rev_sum(by_group[cat_id, sub]), items=by_group[cat_id, sub])
            for sub, _ in _OWN_SUBGROUPS
            if by_group.get((cat_id, sub))
        ]
        items = by_group.get((cat_id, ""), [])
        if subgroups or items:
            categories.append(
                s.RevenueCategory(
                    id=cat_id, name=name, amounts=_rev_sum(subgroups or items), subgroups=subgroups, items=items
                )
            )
    totals = _rev_sum(categories)
    return (
        s.RevenuesData(
            totals=totals,
            current_total=totals.current_total,
            capital_total=totals.capital_total,
            categories=categories,
        ),
        printed,
    )


# --- expenditures ----------------------------------------------------------------


def _econ_group(label: str, kind: str) -> str:
    low = label.lower()
    if "programy finansowane z udziałem" in low and kind == "current":
        return "programy_ue"
    for needle, group in (
        ("wynagrodzenia", "wynagrodzenia"),
        ("statutowych", "zadania_statutowe"),
        ("jednostek budżetowych", "jednostki_budzetowe"),
        ("transfery bieżące", "transfery_biezace"),
        ("świadczenia", "swiadczenia"),
        ("obsługa długu", "obsluga_dlugu"),
        ("transfery", "transfery_majatkowe"),
        ("nakłady na niefinansowe", "inwestycje"),
        ("wydatki inwestycyjne", "inwestycje"),
        ("realizację programów", "inwestycje"),
    ):
        if needle in low:
            return group
    return f"inne_{kind}"


def _add(target: s.ExpenditureAmounts, field: str, amount: float) -> None:
    setattr(target, field, getattr(target, field) + amount)
    target.total += amount


def _exp_sum(items: list[s.ExpenditureAmounts]) -> s.ExpenditureAmounts:
    return s.ExpenditureAmounts(**{f: sum(getattr(i, f) for i in items) for f in _AMOUNT_FIELDS})


def _parse_expenditures(doc, pages) -> tuple[s.ExpendituresData, dict[str, float]]:
    dzialy: dict[str, s.ExpenditureDzial] = {}
    rozdzialy: dict[str, s.ExpenditureRozdzial] = {}
    printed: dict[str, float] = {}
    for level, key in (("gmina", "T3.1"), ("powiat", "T3.2")):
        roz: s.ExpenditureRozdzial | None = None
        in_dzial = False
        kind, field = "current", ""
        parent: s.ExpenditureCategoryItem | None = None
        for lead, label, amount in _plan_rows(doc, pages[key]):
            code = lead[0]
            if len(code) == 3:
                dzialy.setdefault(code, s.ExpenditureDzial(code=code, name=label, amounts=s.ExpenditureAmounts()))
                _add(dzialy[code].amounts, field, amount)
                roz, in_dzial = None, True
            elif len(code) == 5:
                if code not in rozdzialy:
                    rozdzialy[code] = s.ExpenditureRozdzial(
                        code=code, name=_sentence(label), amounts=s.ExpenditureAmounts()
                    )
                    dzialy[code[:3]].rozdzialy.append(rozdzialy[code])
                roz = rozdzialy[code]
                _add(roz.amounts, field, amount)
            elif label == "Wydatki razem":
                printed[level] = amount
            elif label.startswith("Zadania "):
                # Own tasks vs. tasks delegated by law or taken over by agreement
                field = f"{level}_{'own' if label.startswith('Zadania własne') else 'delegated'}"
                printed[field] = printed.get(field, 0.0) + amount
                roz, in_dzial = None, False
            elif label in ("Wydatki bieżące", "Wydatki majątkowe"):
                kind = "current" if label.endswith("bieżące") else "capital"
                parent = None
                if roz:
                    _add(getattr(roz, f"{kind}_amounts"), field, amount)
                elif in_dzial:
                    pass  # dział subtotals are recomputed from rozdziały
            elif roz:
                siblings = parent.children if label.startswith("-") and parent else roz.categories
                text = label.lstrip("- ")
                text = text[:1].upper() + text[1:] if siblings is roz.categories else text
                item = next((c for c in siblings if c.label == text), None)
                if item is None:
                    item = s.ExpenditureCategoryItem(
                        kind=kind, group=_econ_group(label, kind), label=text, amounts=s.ExpenditureAmounts()
                    )
                    siblings.append(item)
                _add(item.amounts, field, amount)
                if siblings is roz.categories:
                    parent = item

    groups: dict[str, list[s.ExpenditureAmounts]] = defaultdict(list)
    for dz in dzialy.values():
        dz.rozdzialy.sort(key=lambda r: r.code)
        dz.current_amounts = _exp_sum([r.current_amounts for r in dz.rozdzialy])
        dz.capital_amounts = _exp_sum([r.capital_amounts for r in dz.rozdzialy])
        for r in dz.rozdzialy:
            for cat in r.categories:
                for leaf in cat.children or [cat]:
                    groups[leaf.group].append(leaf.amounts)
    ordered = [dzialy[c] for c in sorted(dzialy)]
    return (
        s.ExpendituresData(
            totals=_exp_sum([d.amounts for d in ordered]),
            current_totals=_exp_sum([d.current_amounts for d in ordered]),
            capital_totals=_exp_sum([d.capital_amounts for d in ordered]),
            economic_groups={g: _exp_sum(a) for g, a in groups.items()},
            dzialy=ordered,
        ),
        printed,
    )


def _parse_prev_year(doc, pages, year: int) -> tuple[s.PrevYearComparisonData, dict[str, float]]:
    dzialy: dict[str, s.PrevYearDzial] = {}
    plan: dict[str, float] = defaultdict(float)
    cur: s.PrevYearDzial | None = None
    totals: dict[str, float] = {}
    as_of = ""
    for row in _rows(doc, pages["PREV"]):
        if len(row) != 5:
            continue
        code, label, prev, planned, _ = row
        if m := re.fullmatch(r"Plan na (\d{2}\.\d{2}\.\d{4})", prev):
            as_of = m[1]
            continue
        amount = parse_pln(prev)
        if code:
            cur = dzialy.setdefault(code, s.PrevYearDzial(code=code, name=label, total=0))
            cur.total += amount
            plan[code] += parse_pln(planned)
        elif label in ("Wydatki bieżące", "Wydatki majątkowe"):
            field = "current" if label.endswith("bieżące") else "capital"
            if cur:
                setattr(cur, field, getattr(cur, field) + amount)
            else:
                totals.setdefault(field, amount)
        else:
            cur = None
            if label == "Wydatki razem":
                totals["total"] = amount
    return (
        s.PrevYearComparisonData(
            year=year - 1,
            basis_label=f"Plan na {as_of}",
            total=totals["total"],
            current_total=totals["current"],
            capital_total=totals["capital"],
            dzialy=[dzialy[c] for c in sorted(dzialy)],
        ),
        plan,
    )


# --- financing, debt -------------------------------------------------------------


def _parse_financing(doc, pages) -> s.FinancingData:
    def read(key: str) -> tuple[list[s.FinancingItem], float]:
        items, total = [], 0.0
        for lead, label, amount in _plan_rows(doc, pages[key]):
            if lead[0]:
                items.append(s.FinancingItem(paragraf=lead[0], name=_sentence(label), amount=amount))
            else:
                total = amount
        return items, total

    inflows, inflows_total = read("T2")
    outflows, outflows_total = read("T17")
    return s.FinancingData(
        przychody=inflows,
        rozchody=outflows,
        przychody_notes=[s.FinancingNote(label=i.name, amount=i.amount) for i in inflows],
        rozchody_notes=[s.FinancingNote(label=i.name, amount=i.amount) for i in outflows],
        przychody_total=inflows_total,
        rozchody_total=outflows_total,
        deficit=inflows_total - outflows_total,
    )


def _parse_debt(doc, pages, year: int) -> s.DebtData:
    total, items, col = 0.0, [], None
    for row in _rows(doc, pages["DEBT"]):
        if str(year - 1) in row:
            col = row.index(str(year - 1))
        elif str(year) in row:
            break
        elif col is not None and row[col]:
            if row[0].startswith("Kwota"):
                total = parse_pln(row[col])
            else:
                label = row[0].lstrip("- ")
                items.append(s.DebtItem(label=label[:1].upper() + label[1:], amount=parse_pln(row[col])))
    return s.DebtData(
        as_of=f"{year - 1}-12-31",
        as_of_label=f"prognoza na 31 grudnia {year - 1} r.",
        total=total,
        items=items,
    )


# --- capital projects, units, schools --------------------------------------------


def _parse_capital(doc, pages) -> tuple[s.CapitalProjectsData, list[tuple[str, str, str, float]]]:
    """Return projects plus a flat (unit code, rozdział, name, amount) list from Tabela 5."""
    total = 0.0
    dzialy: list[s.CapitalDzial] = []
    flat = []
    for (code, unit), label, amount in _plan_rows(doc, pages["T5"]):
        funding = s.CapitalFunding(total=amount)
        if len(code) == 3:
            dzialy.append(s.CapitalDzial(code=code, name=label, funding=funding))
        elif len(code) == 5:
            dzialy[-1].rozdzialy.append(s.CapitalRozdzial(code=code, name=_sentence(label), funding=funding))
        elif label == "Wydatki razem":
            total = amount
        elif unit or not _AGGREGATE_RE.match(label):
            roz = dzialy[-1].rozdzialy[-1]
            roz.projects.append(
                s.CapitalProjectItem(name=f"{label} ({unit})" if unit else label, funding=funding)
            )
            flat.append((unit, roz.code, label, amount))
    return s.CapitalProjectsData(totals=s.CapitalFunding(total=total), dzialy=dzialy), flat


def _parse_units(doc, pages) -> tuple[list[dict], float]:
    units: list[dict] = []
    total = 0.0
    roz: dict | None = None
    kind = ""
    for (dzial, code), label, amount in _plan_rows(doc, pages["UNITS"]):
        if label == "Razem wydatki":
            total = amount
        elif code:
            roz = units[-1]["rozdzialy"].setdefault(
                code, {"name": _sentence(label), "total": 0.0, "current": 0.0, "capital": 0.0, "wages": 0.0}
            )
            roz["total"] += amount
        elif dzial or label.startswith("Zadania "):
            roz = None
        elif not _AGGREGATE_RE.match(label):
            units.append({"name": label, "total": amount, "rozdzialy": {}})
            roz = None
        elif roz is not None:
            if label in ("Wydatki bieżące", "Wydatki majątkowe"):
                kind = "current" if label.endswith("bieżące") else "capital"
                roz[kind] += amount
            elif "wynagrodzenia" in label:
                roz["wages"] += amount
    return units, total


def _unit_sum(unit: dict, field: str) -> float:
    return sum(r[field] for r in unit["rozdzialy"].values())


def _scope(unit: str) -> str:
    return "urzad" if unit.startswith(("URZĄD MIASTA", "UM-RZ")) else "jednostki"


def _current_tasks(units: list[dict]) -> list[s.TaskUnit]:
    out = []
    for u in units:
        tasks = [
            s.CurrentTask(
                index=i,
                code=code,
                name=r["name"],
                amount=r["current"],
                opis=f"w tym wynagrodzenia i składki: {r['wages']:,.0f} zł".replace(",", " ") if r["wages"] else "",
            )
            for i, (code, r) in enumerate(u["rozdzialy"].items(), 1)
            if r["current"]
        ]
        if tasks:
            total = sum(t.amount for t in tasks)
            out.append(
                s.TaskUnit(
                    scope=_scope(u["name"]),
                    department="Miasto Rzeszów",
                    unit=u["name"],
                    declared_total=total,
                    computed_total=total,
                    tasks=tasks,
                )
            )
    return out


def _capital_tasks(flat, units: list[dict]) -> list[s.CapitalTaskDepartment]:
    """Group Tabela 5 by unit code; a code gets its full name when capital totals match uniquely."""
    by_code: dict[str, list[s.CapitalTaskItem]] = defaultdict(list)
    for unit, roz, name, amount in flat:
        items = by_code[unit]
        items.append(s.CapitalTaskItem(index=len(items) + 1, code=roz, name=name, amount=amount))
    totals = {code: sum(t.amount for t in items) for code, items in by_code.items()}
    names: dict[float, list[str]] = defaultdict(list)
    for u in units:
        names[_unit_sum(u, "capital")].append(u["name"])
    out = []
    for code, total in sorted(totals.items(), key=lambda x: -x[1]):
        unique = list(totals.values()).count(total) == 1 and len(names[total]) == 1
        name = f"{code} — {names[total][0]}" if unique else code
        unit = s.CapitalTaskUnit(
            scope=_scope(code), department="Miasto Rzeszów", unit=name, declared_total=total, tasks=by_code[code]
        )
        out.append(
            s.CapitalTaskDepartment(
                scope=_scope(code), department="Miasto Rzeszów", declared_total=total, units=[unit]
            )
        )
    return out


_SCHOOL_CATEGORIES = [
    ("PRZEDSZKOLE", "Przedszkola"),
    ("SZKOŁA PODSTAWOWA", "Szkoły podstawowe"),
    ("ZESPÓŁ SZKOLNO-PRZEDSZKOLNY", "Zespoły szkolno-przedszkolne"),
    ("ZESPÓŁ SZKÓŁ", "Zespoły szkół"),
    ("LICEUM", "Licea"),
    ("CENTRUM KSZTAŁCENIA", "Inne placówki oświatowe"),
    ("CENTRUM MŁODZIEŻY", "Inne placówki oświatowe"),
    ("PORADNIA", "Inne placówki oświatowe"),
]


def _schools(units: list[dict]) -> s.SchoolsData:
    columns: dict[str, str] = {}
    items = []
    for u in units:
        category = next((c for prefix, c in _SCHOOL_CATEGORIES if prefix in u["name"]), None)
        if category is None:
            continue
        values = {c: r["current"] for c, r in u["rozdzialy"].items() if r["current"]}
        columns.update({c: u["rozdzialy"][c]["name"] for c in values})
        items.append(
            s.SchoolRow(
                index=len(items) + 1,
                name=u["name"],
                category=category,
                values=values,
                total=sum(values.values()),
                wages=_unit_sum(u, "wages"),
            )
        )
    return s.SchoolsData(
        columns=[s.SchoolColumn(code=c, label=columns[c]) for c in sorted(columns)],
        items=items,
        totals={c: sum(i.values.get(c, 0.0) for i in items) for c in sorted(columns)},
        grand_total=sum(i.total for i in items),
        grand_wages=sum(i.wages for i in items),
    )


# --- grants ----------------------------------------------------------------------


def _parse_grants(doc, pages, flat, names: dict[str, str]) -> tuple[s.GrantsData, dict[str, float]]:
    """Merge Załączniki 1-6. Załącznik 8 (dotacje przedmiotowe) has no column in the schema."""
    # Annexes do not split single grants into current/capital; Tabela 5 lists the capital part
    def key(roz: str, name: str) -> tuple[str, str]:
        return roz, re.sub(r"\W", "", name).lower()

    capital = {key(roz, name): amount for _, roz, name, amount in flat if name.startswith("Dotacj")}
    data: dict[str, dict[str, dict[str, float]]] = {
        "current": defaultdict(lambda: defaultdict(float)),
        "capital": defaultdict(lambda: defaultdict(float)),
    }
    printed: dict[str, float] = defaultdict(float)
    for annex in range(1, 7):
        roz = ""
        for lead, label, amount in _plan_rows(doc, pages[f"Z{annex}"]):
            if lead[0]:
                roz = lead[0]
            elif label in ("Wydatki razem", "Wydatki bieżące", "Wydatki majątkowe"):
                total_of = {"razem": "total", "bieżące": "current", "majątkowe": "capital"}
                printed[total_of[label.split()[1]]] += amount
            elif _AGGREGATE_RE.match(label):
                continue
            else:
                public = annex != 6 and not (annex == 2 and "niepublicznych" in label)
                form = "podmiotowe" if "podmiotow" in label else "celowe"
                column = f"{'public' if public else 'non_public'}_{form}"
                capital_part = capital.pop(key(roz, label), 0.0)
                for kind, part in (("current", amount - capital_part), ("capital", capital_part)):
                    if part:
                        data[kind][roz][column] += part

    def breakdown(parts) -> s.GrantBreakdown:
        merged: dict[str, float] = defaultdict(float)
        for part in parts:
            for k, v in part.items():
                merged[k] += v
        return s.GrantBreakdown(total=sum(merged.values()), **merged)

    def section(kind: str) -> s.GrantSection:
        rows = data[kind]
        return s.GrantSection(
            totals=breakdown(rows.values()),
            dzialy=[
                s.GrantDzial(
                    code=dz,
                    name=names[dz],
                    amounts=breakdown(v for c, v in rows.items() if c[:3] == dz),
                    rozdzialy=[
                        s.GrantRozdzial(code=c, name=names[c], amounts=breakdown([v]))
                        for c, v in sorted(rows.items())
                        if c[:3] == dz
                    ],
                )
                for dz in sorted({c[:3] for c in rows})
            ],
        )

    totals = breakdown([*data["current"].values(), *data["capital"].values()])
    return s.GrantsData(totals=totals, biezace=section("current"), inwestycyjne=section("capital")), printed


# --- pipeline --------------------------------------------------------------------


def extract_rzeszow(doc: pymupdf.Document, source_file: str, source_url: str | None) -> s.BudgetDataset:
    m = re.search(r"NA (\d{4}) r", clean_ws(doc[0].get_text()))
    if not m:
        raise ValueError("Could not detect budget year on the Rzeszów title page.")
    year = int(m[1])
    pages = _locate(doc)

    revenues, rev_printed = _parse_revenues(doc, pages)
    expenditures, exp_printed = _parse_expenditures(doc, pages)
    financing = _parse_financing(doc, pages)
    prev, prev_plan = _parse_prev_year(doc, pages, year)
    debt = _parse_debt(doc, pages, year)
    capital, flat = _parse_capital(doc, pages)
    units, units_total = _parse_units(doc, pages)
    names = {d.code: d.name for d in expenditures.dzialy} | {
        r.code: r.name for d in expenditures.dzialy for r in d.rozdzialy
    }
    grants, grants_printed = _parse_grants(doc, pages, flat, names)

    # Headline totals printed in Tabela 1 and Tabela 3, parsed independently of the 1.x/3.x splits
    rev_head = {lb: a for _, lb, a in reversed(list(_plan_rows(doc, pages["T1"][:1])))}
    exp_head = {lb: a for _, lb, a in reversed(list(_plan_rows(doc, pages["T3"][:1])))}

    exp = expenditures
    rozdzialy = [r for d in exp.dzialy for r in d.rozdzialy]
    per_roz_units: dict[str, float] = defaultdict(float)
    for u in units:
        for code, r in u["rozdzialy"].items():
            per_roz_units[code] += r["total"]
    leaf_gap = max(
        abs(r.amounts.total - sum(x.amounts.total for c in r.categories for x in (c.children or [c])))
        for r in rozdzialy
    )
    specs = [
        ("Budżet ogółem", "Dochody + Przychody − Rozchody == Wydatki", exp.totals.total,
         revenues.totals.total + financing.deficit),
        ("Tabela 1 (Dochody)", "Pozycje tabel 1.1 + 1.2 == Dochody ogółem", rev_head["Dochody razem"], revenues.totals.total),
        ("Tabela 1.1 (Dochody gminne)", "Suma pozycji == Dochody razem", rev_printed["gmina"],
         revenues.totals.current_gmina + revenues.totals.capital_gmina),
        ("Tabela 1.2 (Dochody powiatowe)", "Suma pozycji == Dochody razem", rev_printed["powiat"],
         revenues.totals.current_powiat + revenues.totals.capital_powiat),
        ("Tabela 3 (Wydatki)", "Działy tabel 3.1 + 3.2 == Wydatki razem", exp_head["Wydatki razem"], exp.totals.total),
        ("Tabela 3 (Wydatki)", "Wydatki bieżące rozdziałów == ogółem", exp_head["Wydatki bieżące"],
         exp.current_totals.total),
        ("Tabela 3 (Wydatki)", "Wydatki majątkowe rozdziałów == ogółem", exp_head["Wydatki majątkowe"],
         exp.capital_totals.total),
        ("Tabela 3 (Wydatki)", "Maks. rozbieżność rozdziały vs dział", 0.0,
         max(abs(d.amounts.total - sum(r.amounts.total for r in d.rozdzialy)) for d in exp.dzialy)),
        ("Tabela 3 (Wydatki)", "Maks. rozbieżność grupy ekonomiczne vs rozdział", 0.0, leaf_gap),
        *[("Tabele 3.1 / 3.2", f"Suma działów == nagłówek sekcji ({f})", exp_printed.get(f, 0.0), getattr(exp.totals, f))
          for f in _AMOUNT_FIELDS[1:]],
        ("Tabela 2 (Przychody)", "Suma paragrafów == Razem", financing.przychody_total,
         sum(i.amount for i in financing.przychody)),
        ("Tabela 17 (Rozchody)", "Suma paragrafów == Razem", financing.rozchody_total,
         sum(i.amount for i in financing.rozchody)),
        ("Tabela 5 (Majątkowe)", "Suma zadań == Wydatki razem", capital.totals.total, sum(f[3] for f in flat)),
        ("Tabela 5 (Majątkowe)", "Wydatki razem == wydatki majątkowe z Tabeli 3", exp.capital_totals.total,
         capital.totals.total),
        ("Tabela 5 (Majątkowe)", "Maks. rozbieżność zadania vs rozdział", 0.0,
         max(abs(r.funding.total - sum(p.funding.total for p in r.projects))
             for d in capital.dzialy for r in d.rozdzialy)),
        *[("Załączniki 1–6 (Dotacje)", f"Suma pozycji == {lb}", grants_printed[k], v) for lb, k, v in (
            ("Wydatki razem", "total", grants.totals.total),
            ("Wydatki bieżące", "current", grants.biezace.totals.total),
            ("Wydatki majątkowe", "capital", grants.inwestycyjne.totals.total))],
        ("Jednostki budżetowe", f"Suma {len(units)} jednostek == Razem wydatki", units_total,
         sum(u["total"] for u in units)),
        ("Jednostki budżetowe", "Maks. rozbieżność rozdziały vs jednostka", 0.0,
         max(abs(u["total"] - _unit_sum(u, "total")) for u in units)),
        ("Jednostki budżetowe", "Maks. rozbieżność rozdziałów jednostek vs Tabela 3", 0.0,
         max(abs(r.amounts.total - per_roz_units[r.code]) for r in rozdzialy)),
        (f"Plan {prev.year}", "Maks. rozbieżność kolumny planu vs Tabela 3", 0.0,
         max(abs(d.amounts.total - prev_plan[d.code]) for d in exp.dzialy)),
        ("Zadłużenie", "Suma pozycji == Kwota zadłużenia", debt.total, sum(i.amount for i in debt.items)),
    ]
    checks = [_check(*spec) for spec in specs]
    # The 2026 column is printed rounded to whole złoty per row
    checks.append(
        _check(f"Plan {prev.year}", "Suma działów == Wydatki razem (zaokrąglenia w PDF)", prev.total,
               sum(d.total for d in prev.dzialy), tolerance=10.0)
    )

    return s.BudgetDataset(
        meta=s.BudgetMeta(
            city="Rzeszów",
            year=year,
            comparison_year=prev.year,
            source_file=source_file,
            source_url=source_url,
            extracted_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
            pages=len(doc),
            validation=s.ValidationReport(passed=all(c.passed for c in checks), checks=checks),
        ),
        summary=s.BudgetSummary(
            revenues_total=revenues.totals.total,
            revenues_current=revenues.current_total,
            revenues_capital=revenues.capital_total,
            expenditures_total=exp.totals.total,
            expenditures_current=exp.current_totals.total,
            expenditures_capital=exp.capital_totals.total,
            deficit=exp.totals.total - revenues.totals.total,
            inflows_total=financing.przychody_total,
            outflows_total=financing.rozchody_total,
            prev_year_expenditures_total=prev.total,
            debt_total=debt.total,
            debt_as_of=debt.as_of,
        ),
        revenues=revenues,
        expenditures=exp,
        financing=financing,
        capital_projects=capital,
        grants=grants,
        districts=s.DistrictsData(total=0, osiedla_total=0, osiedla=[], pozostale=[], program_wspolpracy=[]),
        prev_year_comparison=prev,
        debt=debt,
        current_tasks=_current_tasks(units),
        schools=_schools(units),
        capital_tasks=_capital_tasks(flat, units),
        multiyear_programs=s.MultiyearProgramsData(years=[], after_year_label="", programs=[]),
    )
