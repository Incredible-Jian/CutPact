"""Score CNY contract and media parsing on authored text, without running OCR or an LLM."""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
FIELDS = ("studio_contract", "studio_observation", "browser_contract", "browser_observation")
SETS = ("price_cases", "price_followup")


def evaluate(root: Path):
    # A second trusted local checkout allows a comparison before committing any patch.
    sys.path.insert(0, str(root))
    from cutpact import __version__
    from cutpact.brief import compile_brief
    from cutpact.verdict import prices

    records = []
    for group in SETS:
        cases = json.loads((HERE / f"{group}.json").read_text(encoding="utf8"))
        records.extend({"set": group, **row} for row in cases)
    browser = json.loads(
        subprocess.check_output(
            ["node", str(HERE / "pricecheck.cjs"), str(root)],
            input=json.dumps([x["text"] for x in records], ensure_ascii=False).encode("utf8"),
        )
    )
    for row, web in zip(records, browser, strict=True):
        report = compile_brief(row["text"], SimpleNamespace(llm_base=None))
        offers = [int(Decimal(r["target"]) * 100) for r in report["rules"] if r["kind"] == "price"]
        amounts = [int(value * 100) for value, uncertain in prices(row["text"]) if not uncertain]
        expected = [row["cents"]] if row["kind"] == "direct" else []
        results = [offers, amounts, *web]
        row["values"] = results
        row["pass"] = [result == expected for result in results]
    for group in SETS:
        for kind in ("direct", "context", "invalid", "other"):
            subset = [r for r in records if r["kind"] == kind and r["set"] == group]
            if subset:
                counts = [sum(int(r["pass"][i]) for r in subset) for i in range(len(FIELDS))]
                print(__version__, group, kind, len(subset), *counts)
    print("Columns:", *FIELDS)
    return {"version": __version__, "fields": list(FIELDS), "cases": records}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=HERE.parent, help="A trusted local CutPact checkout")
    parser.add_argument("--output", type=Path, help="Write all observations in cents to a new JSON file")
    parser.add_argument("--check", action="store_true", help="Fail if a regression case disagrees")
    args = parser.parse_args()
    source = args.source.resolve(strict=True)
    for required in ("cutpact/brief.py", "web/src/quick/brief.ts"):
        if not (source / required).is_file():
            parser.error(f"Not a CutPact source tree: {required} is missing")
    report = evaluate(source)
    if args.output:
        with args.output.open("x", encoding="utf8", newline="\n") as f:
            f.write(json.dumps(report, ensure_ascii=False, separators=(",", ":")) + "\n")
    if args.check and not all(all(row["pass"]) for row in report["cases"]):
        raise SystemExit("One or more price regression cases disagreed.")


if __name__ == "__main__":
    main()
