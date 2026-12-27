"""Verify published aggregates, paired frame budgets and labels without rerunning inference."""

from __future__ import annotations

import json
from pathlib import Path

from cutpact.config import ROOT
from research import flashcheck, holdout, stress


def validate(folder: Path, generator, methods, summary):
    rows = [json.loads(line) for line in (folder / "raw.jsonl").read_text("utf-8").splitlines()]
    saved = json.loads((folder / "summary.json").read_text("utf-8"))
    cases = list(generator())
    if [r["case"] for r in rows] != cases:
        raise ValueError(f"{folder.name} labels differ from generator")
    for row in rows:
        case = row["case"]
        for method in methods:
            arm = row[method]
            ix = arm["frames"]
            refs = arm["evidence_frames"]
            if len(ix) != 8 or len(set(ix)) != 8 or not all(type(n) is int and 0 <= n < 192 for n in ix):
                raise ValueError(f"Frame budget exceeded in {folder.name}, case {case['id']}")
            if not set(refs).issubset(ix):
                raise ValueError("Evidence is not a subset of requested frames")

            def overlap(ids):
                return any(case["start"] <= x < case["end"] for x in ids)

            if arm["saw"] != overlap(ix) or arm["located"] != (arm["status"] == "conflict" and overlap(refs)):
                raise ValueError("Target location disagrees with recorded frame list")
    result = summary(rows)
    recorded = {k: v for k, v in saved.items() if k != "runtime"}
    if result != recorded:
        raise ValueError(f"Summary differs for {folder.name}")
    return len(rows), len(rows) * len(methods) * 8


def run():
    results = []
    for folder, case, methods, summary in (
        ("results", flashcheck.cases, ("uniform", "adaptive"), flashcheck.summary),
        ("stress-results", stress.cases, stress.METHODS, stress.summarize),
        ("holdout-results", holdout.cases, holdout.METHODS, holdout.summary),
    ):
        results.append(validate(ROOT / "research" / folder, case, methods, summary))
    return {"videos": sum(n for n, _ in results), "ocr_calls": sum(c for _, c in results)}


if __name__ == "__main__":
    print(json.dumps(run()))
