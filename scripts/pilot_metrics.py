"""Evaluate two independent reviews of each clip. Only pseudonyms and event IDs belong in the CSV."""

from __future__ import annotations

import argparse
import csv
import json
import math
import random
import re
import statistics
from collections import defaultdict
from pathlib import Path

FIELDS = "campaign clip arm reviewer active_s wait_s truth flagged".split()
ARMS = ("manual", "assisted")


def identifier(value):
    if not re.fullmatch("[A-Za-z0-9_-]{1,40}", value):
        raise ValueError("Use short pseudonymous IDs with no spaces, URLs or contact details")
    return value


def labels(s):
    values = [identifier(x) for x in s.split("|")] if s else []
    if len(values) != len(set(values)):
        raise ValueError("Duplicate issue ID within one review")
    return set(values)


def read(path):
    clips = defaultdict(dict)
    with Path(path).open(encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        if reader.fieldnames != FIELDS:
            raise ValueError("Use the columns from examples/pilot-template.csv in their original order")
        for n, row in enumerate(reader, 2):
            if None in row or None in row.values():
                raise ValueError(f"Malformed CSV row {n}")
            key = (identifier(row["campaign"]), identifier(row["clip"]))
            arm = row["arm"]
            if arm not in ARMS or arm in clips[key]:
                raise ValueError(f"Invalid or duplicate arm on row {n}")
            active, wait = float(row["active_s"]), float(row["wait_s"])
            if not (0 < active <= 86400 and 0 <= wait <= 86400):
                raise ValueError(f"Invalid duration on row {n}")
            clips[key][arm] = {
                "reviewer": identifier(row["reviewer"]),
                "active": active,
                "wait": wait,
                "truth": labels(row["truth"]),
                "flagged": labels(row["flagged"]),
            }
    if not clips:
        raise ValueError("No pilot observations. Enter both independent reviews for each clip")
    for pair in clips.values():
        if set(pair) != set(ARMS):
            raise ValueError("Every clip needs one manual and one assisted review")
        a, b = (pair[arm] for arm in ARMS)
        if a["reviewer"] == b["reviewer"]:
            raise ValueError("A reviewer must not see both versions of the same clip")
        if a["truth"] != b["truth"]:
            raise ValueError("Both reviews need identical adjudicated issue IDs")
    return clips


def divide(x, n):
    return round(x / n, 4) if n else None


def summarize(rows):
    tp = sum(len(row["truth"] & row["flagged"]) for row in rows)
    fn = sum(len(row["truth"] - row["flagged"]) for row in rows)
    fp = sum(len(row["flagged"] - row["truth"]) for row in rows)
    return {
        "true_positives": tp,
        "misses": fn,
        "false_positives": fp,
        "event_recall": divide(tp, tp + fn),
        "event_precision": divide(tp, tp + fp),
        "clips_with_misses": sum(bool(row["truth"] - row["flagged"]) for row in rows),
        "active_median_s": statistics.median(row["active"] for row in rows),
        "elapsed_median_s": statistics.median(row["active"] + row["wait"] for row in rows),
    }


def cluster_interval(groups):
    # Resample campaigns rather than counting related edits as independent videos.
    if len(groups) < 5:
        return None
    totals = [(sum(g), len(g)) for g in groups]
    rng = random.Random(6571)
    means = []
    for _ in range(5000):
        draw = rng.choices(totals, k=len(totals))
        means.append(sum(s for s, _ in draw) / sum(n for _, n in draw))
    means.sort()
    return [round(means[124], 2), round(means[4874], 2)]


def evaluate(path, hourly_cny=None, per_clip_cny=None):
    clips = read(path)
    grouped = defaultdict(list)
    for (campaign, _), pair in clips.items():
        grouped[campaign].append(pair["manual"]["active"] - pair["assisted"]["active"])
    deltas = [d for values in grouped.values() for d in values]
    result = {"paired_clips": len(clips), "campaigns": len(grouped)}
    for arm in ARMS:
        result[arm] = summarize([pair[arm] for pair in clips.values()])
    result["active_saved_mean_s"] = round(statistics.fmean(deltas), 2)
    result["active_saved_median_s"] = round(statistics.median(deltas), 2)
    result["active_saved_mean_cluster_bootstrap_95_s"] = cluster_interval(list(grouped.values()))
    result["new_misses_with_assistance"] = sum(
        len(pair["manual"]["truth"] & (pair["manual"]["flagged"] - pair["assisted"]["flagged"]))
        for pair in clips.values()
    )
    result["new_detections_with_assistance"] = sum(
        len(pair["manual"]["truth"] & (pair["assisted"]["flagged"] - pair["manual"]["flagged"]))
        for pair in clips.values()
    )
    if hourly_cny is not None or per_clip_cny is not None:
        if any(v is None or not math.isfinite(v) or v < 0 for v in (hourly_cny, per_clip_cny)):
            raise ValueError("Provide both non-negative cost assumptions or neither")
        result["scenario_only"] = {
            "hourly_cny": hourly_cny,
            "variable_cost_per_clip_cny": per_clip_cny,
            "labor_value_minus_variable_cost_per_clip_cny": round(
                statistics.fmean(deltas) * hourly_cny / 3600 - per_clip_cny, 2
            ),
            "excludes": ["onboarding", "support", "equipment", "rework", "missed issues", "sales"],
        }
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("csv", type=Path)
    p.add_argument("--hourly-cny", type=float)
    p.add_argument("--per-clip-cny", type=float)
    args = p.parse_args()
    try:
        print(json.dumps(evaluate(args.csv, args.hourly_cny, args.per_clip_cny), indent=2, allow_nan=False))
    except ValueError as exc:
        p.error(str(exc))
