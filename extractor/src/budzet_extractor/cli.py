"""CLI entrypoint: budzet-extract <pdf> -o <output.json>."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .pipeline import extract_budget


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="budzet-extract",
        description="Extract structured, reconciled JSON data from a Wrocław or Rzeszów municipal budget PDF.",
    )
    parser.add_argument("pdf", type=Path, help="Path to the municipal budget PDF.")
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        default=Path("budget.json"),
        help="Destination JSON file path (default: budget.json).",
    )
    parser.add_argument(
        "--source-url",
        type=str,
        default=None,
        help="Optional official URL of the source budget document (e.g. BIP link).",
    )
    parser.add_argument(
        "--pretty",
        action="store_true",
        help="Pretty-print JSON with 2-space indentation (default: compact JSON).",
    )
    parser.add_argument(
        "--strict",
        action="store_true",
        help="Exit with non-zero status if any reconciliation check fails.",
    )
    args = parser.parse_args(argv)

    dataset = extract_budget(args.pdf, source_url=args.source_url)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    indent = 2 if args.pretty else None
    json_text = dataset.model_dump_json(by_alias=True, indent=indent)
    args.output.write_text(json_text, encoding="utf-8")

    passed = sum(1 for c in dataset.meta.validation.checks if c.passed)
    total = len(dataset.meta.validation.checks)
    size_kb = args.output.stat().st_size / 1024.0

    print(
        f"Extracted {dataset.meta.city} {dataset.meta.year} budget ({dataset.meta.pages} pages) -> {args.output} ({size_kb:.1f} KB)"
    )
    print(f"  Dochody   : {dataset.summary.revenues_total:16,.2f} zł")
    print(f"  Wydatki   : {dataset.summary.expenditures_total:16,.2f} zł")
    print(f"  Deficyt   : {dataset.summary.deficit:16,.2f} zł")
    print(f"  Inwestycje: {dataset.summary.expenditures_capital:16,.2f} zł")
    print(f"  Validation: {passed}/{total} checks passed")

    for chk in dataset.meta.validation.checks:
        if not chk.passed:
            print(
                f"  [FAIL] [{chk.section}] {chk.description}: "
                f"expected={chk.expected:,.2f}, actual={chk.actual:,.2f}, diff={chk.diff:,.2f}",
                file=sys.stderr,
            )

    if args.strict and not dataset.meta.validation.passed:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
