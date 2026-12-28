"""Re-score the paired on-device transcription experiment without any model dependencies."""

import argparse
import json
import re
import statistics
import unicodedata
from pathlib import Path

from research.voice_samples import cases

DEFAULT = Path(__file__).parent / "voice-results/mandarin-v1.json"
NUMBERS = r"[一二两三四五六七八九十百千零〇万亿点0-9]"


def plain(value: str) -> str:
    return "".join(ch for ch in value if not unicodedata.category(ch).startswith(("P", "Z")))


def money_in_order(text: str, targets: list[str]) -> bool:
    start = 0
    for phrase in targets:
        match = re.compile(r"(?<!" + NUMBERS + ")" + re.escape(phrase)).search(text, start)
        if not match:
            return False
        start = match.end()
    return True


def score(data: dict) -> dict:
    pairs = data["samples"]
    planned = cases()
    if len(pairs) != len(planned) or any(
        any(row.get(k) != v for k, v in expected.items()) for row, expected in zip(pairs, planned, strict=True)
    ):
        raise ValueError("Sample list, order or target text differs from the fixed protocol.")
    if len({row["sha256"] for row in pairs}) != len(planned):
        raise ValueError("Duplicate audio data.")
    tasks = {"money": {}, "negation": {}, "control": {}, "sentence": {}}
    for row in pairs:
        for arm in ("fp", "q8"):
            result = row[arm]
            if any(not (0 <= start < end <= row["seconds"] + 0.001) for start, end in result["spans"]):
                raise ValueError("Invalid segment timing")
            text = plain(result["text"])
            key = row["id"]
            tasks["sentence"].setdefault(key, {})[arm] = plain(row["sentence"]) == text
            if row["targets"]:
                tasks["money"].setdefault(key, {})[arm] = money_in_order(text, row["targets"])
            else:
                tasks["control"].setdefault(key, {})[arm] = not re.search(r"[元圆块角毛￥¥]", text)
            if row["negation"]:
                tasks["negation"].setdefault(key, {})[arm] = row["negation"] in text
    summary = {}
    for name, results in tasks.items():
        summary[name] = {
            "n": len(results),
            "fp": sum(item["fp"] for item in results.values()),
            "q8": sum(item["q8"] for item in results.values()),
            "lost": [i for i, r in results.items() if r["fp"] and not r["q8"]],
            "gained": [i for i, r in results.items() if r["q8"] and not r["fp"]],
            "both_missed": [i for i, r in results.items() if not r["q8"] and not r["fp"]],
        }
    summary["median_ms"] = {arm: statistics.median(row[arm]["ms"] for row in pairs) for arm in ("fp", "q8")}
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("results", type=Path, nargs="?", default=DEFAULT)
    print(
        json.dumps(
            score(json.loads(parser.parse_args().results.read_text("utf8"))), ensure_ascii=False, indent=2
        )
    )
