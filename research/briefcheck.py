"""Small, authored challenge set for the opt-in brief compiler. No private data."""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

from cutpact.brief import compile_brief
from cutpact.config import Settings
from cutpact.schema import Rule

CASES = [
    ("旁白记得提一句海盐苏打", "require", "海盐苏打", "speech", "all", 0),
    ("配音里请带上清凉一夏", "require", "清凉一夏", "speech", "all", 0),
    ("结尾 2 秒字幕写上去看看", "require", "去看看", "screen", "last", 2),
    ("标题里别写史上最强", "avoid", "史上最强", "screen", "all", 0),
    ("片头前 3 秒打上每日鲜果这几个字", "require", "每日鲜果", "screen", "first", 3),
    ("不准在口播里讲绝对安全", "avoid", "绝对安全", "speech", "all", 0),
    ("请在屏幕上挂上新品上市", "require", "新品上市", "screen", "all", 0),
    ("从旁白里去掉永久有效这种说法", "avoid", "永久有效", "speech", "all", 0),
    ("镜头色调再温暖一些", "manual", "镜头色调再温暖一些", "human", "all", 0),
    ("不要有廉价感", "manual", "不要有廉价感", "human", "all", 0),
    ("全片时长不超过 18 秒", "duration", "18", "file", "all", 0),
    ("到手价 29.9 元，画面与口播要一致", "price", "29.9", "both", "all", 0),
    ("口播不要出现「稳赚」", "avoid", "稳赚", "speech", "all", 0),
    ("最后 2 秒屏幕显示「点击预约」", "require", "点击预约", "screen", "last", 2),
    ("封面需要设计师签字确认", "manual", "封面需要设计师签字确认", "human", "all", 0),
    ("画幅 9:16", "ratio", "9:16", "file", "all", 0),
]


def run(cfg):
    rows = []
    for text, kind, target, channel, window, seconds in CASES:
        expected = Rule(kind=kind, target=target, channel=channel, window=window, seconds=seconds)
        row = {"text": text, "expected": expected.model_dump(exclude={"quote", "severity"})}
        for name, model in [("local", False), ("assisted", True)]:
            start = time.monotonic()
            parsed = compile_brief(text, cfg, model)
            rules = [Rule.model_validate(r) for r in parsed["rules"]]
            row[name] = {
                "rules": parsed["rules"],
                "mode": parsed["mode"],
                "sent": parsed["model_lines"],
                "ms": round(1000 * (time.monotonic() - start)),
                "exact": len(rules) == 1 and rules[0].identity == expected.identity and rules[0].quote == text,
            }
        rows.append(row)
        print(len(rows), row["local"]["exact"], row["assisted"]["exact"], flush=True)
    return {
        "name": cfg.llm_model,
        "n": len(rows),
        "rows": rows,
        "local_exact": sum(r["local"]["exact"] for r in rows),
        "assisted_exact": sum(r["assisted"]["exact"] for r in rows),
        "sent": sum(r["assisted"]["sent"] for r in rows),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--output", type=Path, required=True)
    args = p.parse_args()
    cfg = Settings()
    if not cfg.llm_base:
        raise SystemExit("Set CUTPACT_LLM_BASE to an approved local or hosted endpoint first.")
    if args.output.exists():
        raise SystemExit("Choose a new output path")
    result = run(cfg)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
