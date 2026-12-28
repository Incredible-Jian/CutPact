"""Generate independent silent test cuts and score observed browser evidence."""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import statistics
from pathlib import Path

SEED = 1597719
SEQUENTIAL_SEED = 2710943
LENGTHS = (1, 2, 4, 8, 15, 24)
STYLES = ("caption", "outline", "tag")
METHODS = ("uniform", "quick")
N = 72


def cases(seed=SEED):
    rng = random.Random(seed)
    rows = []
    for length in LENGTHS:
        for task in ("word", "price"):
            for style in STYLES:
                for repeat in range(2):
                    positive = (repeat + STYLES.index(style) + LENGTHS.index(length)) % 3 != 2
                    text = (
                        ("下单返现" if positive else rng.choice(["下单立减", "下单返券"]))
                        if task == "word"
                        else (
                            rng.choice(["现价 89 元", "售价 29 元", "到手价 69 元"])
                            if positive
                            else rng.choice(["原价 89 元", "售价 49 元"])
                        )
                    )
                    start = rng.randrange(2, 192 - length - 2)
                    rows.append(
                        {
                            "task": task,
                            "positive": positive,
                            "text": text,
                            "style": style,
                            "start": start,
                            "end": start + length,
                            "size": rng.choice([13, 17, 22, 28]),
                            "alpha": rng.choice([0.5, 0.7, 0.88, 1]),
                            "seed": rng.randrange(2**23),
                            "drift": rng.choice([-1, 0, 0, 1]),
                            "cut": rng.choice([17, 38, 91]),
                            "y": rng.randrange(50, 550),
                            "crf": rng.choice([20, 25, 30]),
                        }
                    )
    rng.shuffle(rows)
    return [{**row, "id": n} for n, row in enumerate(rows)]


def generate(out, seed=SEED):
    from PIL import ImageFont

    from research.flashcheck import font_path
    from research.holdout import render

    out.mkdir(exist_ok=False, parents=True)
    fonts = {size: ImageFont.truetype(str(font_path()), size) for size in (13, 16, 17, 20, 22, 28)}
    data = cases(seed)
    for row in data:
        path = out / f"{row['id']:03}.mp4"
        render(row, path, fonts)
        row["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
        if (row["id"] + 1) % 12 == 0:
            print("Rendered", row["id"] + 1, flush=True)
    (out / "index.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", "utf8")


def summarize(rows, sequential=False):
    methods = ("quick", "sequential") if sequential else METHODS
    baseline, experiment = methods
    seed = SEQUENTIAL_SEED if sequential else SEED
    if len(rows) != N or len({r["case"]["sha256"] for r in rows}) != N:
        raise ValueError("Incomplete paired set")
    for row, planned in zip(rows, cases(seed), strict=True):
        c = row["case"]
        if {key: c[key] for key in planned} != planned:
            raise ValueError("Case definitions differ")
        for key in methods:
            run = row[key]
            if sequential and (run["mode"] != key or run["candidates"] != (192 if key == "sequential" else 48)):
                raise ValueError("Missing sequential coverage or unreported fallback")
            if (
                len(run["times"]) != 10
                or len(set(run["times"])) != 10
                or not all(0 <= t < 8 for t in run["times"])
            ):
                raise ValueError("Expected ten unique OCR times in the source interval")
            if not all(p["at"] in run["times"] for p in run["proof"]):
                raise ValueError("Unobserved evidence timestamp")
            run["hit"] = any(
                run["status"] == "attention"
                and c["start"] - 1 <= p["at"] * 24 < c["end"] + 1
                and c["text"].replace(" ", "") in p["text"].replace(" ", "")
                for p in run["proof"]
            )
            run["candidate"] = any(c["start"] - 1 <= t * 24 < c["end"] + 1 for t in run["times"])
    positive = [r for r in rows if r["case"]["positive"]]
    negative = [r for r in rows if not r["case"]["positive"]]
    result = {"n": len(rows), "positive": len(positive), "negative": len(negative)}
    for key in methods:
        result[key] = {
            "localized": sum(r[key]["hit"] for r in positive),
            "near_target": sum(r[key]["candidate"] for r in positive),
            "negative_alerts": sum(r[key]["status"] == "attention" for r in negative),
            "review": sum(r[key]["status"] == "review" for r in rows),
            "median_ms": statistics.median(r[key]["elapsed_ms"] for r in rows),
            "by_length": {
                str(n): sum(r[key]["hit"] for r in positive if r["case"]["end"] - r["case"]["start"] == n)
                for n in LENGTHS
            },
        }
    deltas = [int(r[experiment]["hit"]) - int(r[baseline]["hit"]) for r in positive]
    rng = random.Random(812)
    values = sorted(sum(rng.choices(deltas, k=len(deltas))) / len(deltas) for _ in range(5000))
    result["paired"] = {
        experiment + "_only": deltas.count(1),
        baseline + "_only": deltas.count(-1),
        "difference": round(sum(deltas) / len(deltas), 5),
        "interval": [round(values[i], 5) for i in [125, 4874]],
    }
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--generate", type=Path)
    mode.add_argument("--score", type=Path)
    parser.add_argument("--sequential", action="store_true", help="Use the second, independent comparison")
    args = parser.parse_args()
    if args.generate:
        generate(args.generate, SEQUENTIAL_SEED if args.sequential else SEED)
    else:
        data = [json.loads(line) for line in args.score.read_text("utf8").splitlines()]
        print(json.dumps(summarize(data, args.sequential), ensure_ascii=False, indent=2))
