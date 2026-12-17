"""Dynamic header-based section discovery (zero hardcoded page numbers or years)."""

from __future__ import annotations

import re
from dataclasses import dataclass

import pymupdf

from .pdf_utils import clean_ws, normalize_page


@dataclass
class SectionMap:
    year: int
    comparison_year: int | None
    revenues: list[int]               # Zał. 1
    expenditures: list[int]           # Zał. 2
    capital_projects: list[int]       # Zał. 3
    grants: list[int]                 # Zał. 4
    districts: list[int]              # Zał. 9
    financing: list[int]              # Zał. 16
    prev_year_comparison: list[int]   # Wykonanie 2026
    debt: list[int]                   # Stan zobowiązań
    current_tasks_units: list[int]    # Wykaz zadań bieżących - jednostki
    current_tasks_office: list[int]   # Wykaz zadań bieżących - komórki UM
    schools: list[int]                # Placówki oświatowe
    capital_tasks_units: list[int]    # Wykaz zadań majątkowych - jednostki
    capital_tasks_office: list[int]   # Wykaz zadań majątkowych - komórki UM
    multiyear_programs: list[int]     # Programy wieloletnie


def locate_sections(doc: pymupdf.Document) -> SectionMap:
    """Scan all pages and classify each page into its logical budget section."""
    year: int | None = None
    comparison_year: int | None = None

    buckets: dict[str, list[int]] = {
        "revenues": [],
        "expenditures": [],
        "capital_projects": [],
        "grants": [],
        "districts": [],
        "financing": [],
        "prev_year_comparison": [],
        "debt": [],
        "current_tasks_units": [],
        "current_tasks_office": [],
        "schools": [],
        "capital_tasks_units": [],
        "capital_tasks_office": [],
        "multiyear_programs": [],
    }

    current_section: str | None = None

    for idx in range(len(doc)):
        page = normalize_page(doc[idx])
        text = page.get_text("text", sort=True)
        top_lines = [clean_ws(l) for l in text.splitlines() if clean_ws(l)][:10]
        top_blob = " ".join(top_lines)
        upper_blob = top_blob.upper()
        full_upper = clean_ws(text).upper()

        # Detect target budget year from Załącznik nr 1 or PLAN DOCHODÓW
        if year is None:
            m = re.search(r"PLAN DOCHODÓW MIASTA NA (\d{4}) ROK", upper_blob)
            if m:
                year = int(m.group(1))

        # Check explicit section transitions (order matters: more specific first)
        detected: str | None = None

        if re.search(r"PLAN DOCHODÓW MIASTA NA \d{4} ROK", upper_blob):
            detected = "revenues"
        elif re.search(r"PLAN WYDATKÓW MAJĄTKOWYCH MIASTA NA \d{4} ROK", upper_blob):
            detected = "capital_projects"
        elif re.search(r"PLAN WYDATKÓW MIASTA NA \d{4} ROK", upper_blob):
            detected = "expenditures"
        elif "ZESTAWIENIE DOTACJI UDZIELANYCH Z BUDŻETU MIASTA" in upper_blob:
            detected = "grants"
        elif "ŚRODKI NA ZADANIA REALIZOWANE PRZEZ RADY OSIEDLI" in upper_blob:
            detected = "districts"
        elif "PRZYCHODY I ROZCHODY" in upper_blob and "DEFICYT" in upper_blob:
            detected = "financing"
        elif re.search(r"INFORMACJA O PRZEWIDYWANYM WYKONANIU WYDATKÓW ZA (\d{4}) ROK", upper_blob):
            m = re.search(r"INFORMACJA O PRZEWIDYWANYM WYKONANIU WYDATKÓW ZA (\d{4}) ROK", upper_blob)
            if m:
                comparison_year = int(m.group(1))
            detected = "prev_year_comparison"
        elif "INFORMACJA O STANIE ZOBOWIĄZAŃ MIASTA" in upper_blob:
            detected = "debt"
        elif "WYKAZ ZADAŃ REALIZOWANYCH PRZEZ PLACÓWKI OŚWIATOWE" in upper_blob:
            detected = "schools"
        elif "WYKAZ ZADAŃ UJĘTYCH W PROGRAMACH WIELOLETNICH" in upper_blob:
            detected = "multiyear_programs"
        elif "WYKAZ ZADAŃ BIEŻĄCYCH REALIZOWANYCH PRZEZ JEDNOSTKI ORGANIZACYJNE" in upper_blob:
            detected = "current_tasks_units"
        elif "WYKAZ ZADAŃ BIEŻĄCYCH REALIZOWANYCH PRZEZ KOMÓRKI ORGANIZACYJNE" in upper_blob:
            detected = "current_tasks_office"
        elif "WYKAZ ZADAŃ MAJĄTKOWYCH REALIZOWANYCH PRZEZ JEDNOSTKI ORGANIZACYJNE" in upper_blob:
            detected = "capital_tasks_units"
        elif "WYKAZ ZADAŃ MAJĄTKOWYCH REALIZOWANYCH PRZEZ KOMÓRKI ORGANIZACYJNE" in upper_blob:
            detected = "capital_tasks_office"
        elif re.search(r"ZAŁĄCZNIK NR \d+", upper_blob):
            # Another annex not in our 12 target sections (e.g. Zał. 5-8, 10-15)
            detected = "_other"
        else:
            # Handle continuation pages without repeating full header (e.g., prev_year_comparison,
            # or multi-page sections where header appears in body/footer)
            if "PRZYCHODY I ROZCHODY" in full_upper and "ZAŁĄCZNIK NR 16" in full_upper:
                detected = "financing"
            elif current_section in (
                "prev_year_comparison",
                "current_tasks_units",
                "current_tasks_office",
                "schools",
                "capital_tasks_units",
                "capital_tasks_office",
                "multiyear_programs",
            ):
                detected = current_section
            else:
                detected = current_section

        current_section = detected
        if detected and detected in buckets:
            buckets[detected].append(idx)

    if year is None:
        raise ValueError("Could not detect budget year from PDF headers.")

    return SectionMap(
        year=year,
        comparison_year=comparison_year,
        **buckets,
    )
