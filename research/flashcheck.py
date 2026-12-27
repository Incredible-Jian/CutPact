"""Paired, equal-budget evaluation on short visual events. No personal or external media."""

from __future__ import annotations

import argparse
import json
import os
import platform
import random
import subprocess
import tempfile
from datetime import datetime, timezone
from importlib.metadata import version
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from cutpact.agent import ReviewAgent, atomic_json
from cutpact.config import Settings
from cutpact.media import ocr_engine, probe
from cutpact.schema import Contract, Rule

SEED = 912714
FPS = 24
F = 192
W, H = 360, 640


def cases():
    rng = random.Random(SEED)
    for i in range(72):
        length = (6, 12, 24, 36)[i % 4]
        start = rng.randrange(8, F - length - 5)
        is_price = (i // 4) % 2 == 0
        positive = i < 48
        yield {
            "id": i,
            "start": start,
            "end": start + length,
            "positive": positive,
            "task": "price" if is_price else "word",
            "scene": i % 3,
            "text": (
                ("到手价 59 元" if positive else "到手价 39 元")
                if is_price
                else ("限时加赠" if positive else "限时上新")
            ),
            "size": rng.choice([21, 25, 32, 38]),
            "y": rng.choice([100, 196, 310, 435, 520]),
            "soft": i % 7 == 1,
            "seed": rng.randrange(1000000),
        }


def font_path():
    fonts = [
        os.getenv("CUTPACT_BENCH_FONT"),
        "C:/Windows/Fonts/msyhbd.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    ]
    return next(Path(f) for f in fonts if f and Path(f).is_file())


def generate(case, path, fonts):
    rng = random.Random(case["seed"])
    colors = [(9, 51, 40), (25, 38, 95), (72, 23, 46), (98, 50, 16)]
    bg = []
    for i in range(4):
        a = np.array(colors[(i + case["scene"]) % 4])
        arr = np.broadcast_to(a + np.linspace(0, 42, H)[:, None, None], (H, W, 3)).copy().astype(np.uint8)
        img = Image.fromarray(arr)
        draw = ImageDraw.Draw(img)
        draw.text((25, 28), "晨间特选  /  07", font=fonts[19], fill="white")
        draw.text((25, 582), "本期推荐   ·   样片", font=fonts[19], fill="#bdbdbd")
        draw.ellipse((98, 220, 262, 384), fill=(117 + i * 22, 161, 101))
        draw.rounded_rectangle((135, 210, 225, 407), radius=20, fill=(213, 227, 178))
        draw.text((150, 275), "LIME", font=fonts[21], fill="#104b41")
        bg.append(np.array(img))
    text = case["text"]
    tape = Image.new("RGB", (332, 69), color=("#686d69" if case["soft"] else "#fbdf74"))
    draw = ImageDraw.Draw(tape)
    draw.text(
        (166, 34), text, anchor="mm", font=fonts[case["size"]], fill=("#c3c9c7" if case["soft"] else "#19251d")
    )
    tape = np.asarray(tape)
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-nostdin",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        "360x640",
        "-r",
        "24",
        "-i",
        "pipe:0",
        "-an",
        "-threads",
        "2",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-preset",
        "ultrafast",
        "-g",
        "24",
        "-crf",
        "23",
        str(path),
    ]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as proc:
        speeds = [rng.randint(2, 8) for _ in range(5)]
        for i in range(F):
            frame = bg[(i // (96, 37, 17)[case["scene"]]) % 4].copy()
            for j, speed in enumerate(speeds):
                cv2.circle(
                    frame, ((i * speed + 55 * j) % W, 150 + 68 * j), 8 + case["scene"] * 6, (108, 173, 210), -1
                )
            if case["start"] <= i < case["end"]:
                frame[case["y"] : case["y"] + 69, 14:346] = tape
            proc.stdin.write(frame.tobytes())
        proc.stdin.close()
        if proc.wait() != 0:
            raise RuntimeError("encoding failed")


def single(case, src, folder, method, meta):
    rule = (
        Rule(kind="price", channel="screen", target="39")
        if case["task"] == "price"
        else Rule(kind="avoid", target="限时加赠")
    )
    contract = Contract(name="FlashCheck", rules=[rule])
    out = ReviewAgent(Settings(), contract, src, folder, meta, strategy=method, budget=8, cache=False).run()
    f = out["findings"][0]
    samples = [round(t * FPS) for t in out["coverage"]["used"]]
    assert len(samples) == len(set(samples)) == 8
    hits = [round(out["evidence"][e]["start"] * FPS) for e in f["evidence"]]
    overlap = lambda seq: any(case["start"] <= x < case["end"] for x in seq)
    return {
        "frames": samples,
        "status": f["status"],
        "evidence_frames": hits,
        "saw": overlap(samples),
        "located": bool(f["status"] == "conflict" and overlap(hits)),
        "time_ms": out["elapsed_ms"],
    }


def summary(rows):
    positive = [r for r in rows if r["case"]["positive"]]
    negative = [r for r in rows if not r["case"]["positive"]]
    out = {"positive": len(positive), "negative": len(negative)}
    for method in ("uniform", "adaptive"):
        seen = sum(r[method]["saw"] for r in positive)
        hit = sum(r[method]["located"] for r in positive)
        out[method] = {
            "seen": seen,
            "located": hit,
            "coverage": seen / len(positive),
            "recall": hit / len(positive),
            "hit_given_seen": hit / seen if seen else None,
            "false_alarms": sum(r[method]["status"] == "conflict" for r in negative),
            "uncertain": sum(r[method]["status"] == "uncertain" for r in rows),
            "median_ms": float(np.median([r[method]["time_ms"] for r in rows])),
            "by_length": {
                str(n): sum(
                    r[method]["located"] for r in positive if r["case"]["end"] - r["case"]["start"] == n
                )
                for n in (6, 12, 24, 36)
            },
        }
    delta = np.array([int(r["adaptive"]["located"]) - int(r["uniform"]["located"]) for r in positive])
    means = np.random.default_rng(819).choice(delta, size=(5000, len(delta)), replace=True).mean(axis=1)
    out["paired_recall_delta_95pct"] = np.quantile(means, [0.025, 0.975]).tolist()
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    result = args.output / "raw.jsonl"
    if result.exists() and not args.resume:
        raise SystemExit("Output already exists. Use --resume or another directory.")
    rows = [json.loads(line) for line in result.read_text("utf8").splitlines()] if result.exists() else []
    fonts = {s: ImageFont.truetype(str(font_path()), s) for s in [19, 21, 25, 32, 38]}
    cv2.setNumThreads(2)
    ocr_engine()
    for case in list(cases())[len(rows) :]:
        with tempfile.TemporaryDirectory(dir=args.output) as tmp:
            path = Path(tmp) / "case.mp4"
            generate(case, path, fonts)
            meta = probe(path, Settings())
            row = {"case": case}
            methods = ["uniform", "adaptive"]
            if case["id"] % 2:
                methods.reverse()
            for method in methods:
                row[method] = single(case, path, Path(tmp) / method, method, meta)
            rows.append(row)
            with result.open("a", encoding="utf8") as file:
                file.write(json.dumps(row, ensure_ascii=False) + "\n")
            print(f"{len(rows)}/72", row["uniform"]["status"], row["adaptive"]["status"], flush=True)
    report = summary(rows)
    report["runtime"] = {
        "python": platform.python_version(),
        "ocr": version("rapidocr-onnxruntime"),
        "opencv": cv2.__version__,
        "font": font_path().name,
        "seed": SEED,
        "fps": FPS,
        "finished_utc": datetime.now(timezone.utc).isoformat(),
    }
    atomic_json(args.output / "summary.json", report)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
