"""A second preregistered split with shorter events, small text and large distractors."""

import argparse
import json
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

from cutpact.agent import atomic_json
from cutpact.config import Settings
from cutpact.media import ocr_engine, probe

from .flashcheck import FPS, F, H, W, font_path, single

SEED = 161803
METHODS = ("uniform", "changes", "adaptive")
LENGTHS = (1, 2, 3, 5, 12)
SIZES = (11, 14, 18, 24)


def cases():
    rng = random.Random(SEED)
    for i in range(60):
        length = LENGTHS[i % 5]
        start = rng.randrange(7, F - length - 5)
        price = i // 5 % 2 == 0
        positive = i < 40
        text = (
            ("到手价 59 元" if positive else "原价 59 元")
            if price
            else ("限时加赠" if positive else "限时加购")
        )
        yield {
            "id": i,
            "start": start,
            "end": start + length,
            "positive": positive,
            "text": text,
            "task": "price" if price else "word",
            "size": rng.choice(SIZES),
            "x": rng.randrange(92, W - 92),
            "y": rng.choice([97, 214, 366, 461, 563]),
            "opacity": rng.choice([0.38, 0.62, 0.86, 1.0]),
            "scene_frames": rng.choice([14, 29, 79]),
            "seed": rng.randrange(1000000),
        }


def generate(case, path, fonts):
    rng = random.Random(case["seed"])
    bg = []
    for i, color in enumerate(["#244e69", "#9a482e", "#48674a", "#562759"]):
        img = Image.new("RGB", (W, H), color)
        d = ImageDraw.Draw(img)
        for j in range(42):
            x, y = rng.randrange(W), rng.randrange(H)
            d.line((x, y, x + 45, y + 80), fill=(86 + 10 * i, 83 + j, 97 + 18 * i), width=2)
        d.rounded_rectangle((105 + i * 5, 155, 256 + i * 5, 440), radius=38, fill="#ede5cf")
        d.text((146 + i * 5, 251), "FIZZ", font=fonts[24], fill="#152c24")
        d.text((14, 16), "晨间上新   /   %02d" % (i + 1), font=fonts[18], fill="white")
        d.text((18, 591), "夏日分享装 · 合成测试", font=fonts[18], fill="white")
        bg.append(np.array(img))
    card = Image.new("RGB", (176, 39), "#f8de82")
    d = ImageDraw.Draw(card)
    d.text((88, 18), case["text"], font=fonts[case["size"]], anchor="mm", fill="#272519")
    card = np.asarray(card)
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
        "29",
        str(path),
    ]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as proc:
        for i in range(F):
            frame = bg[(i // case["scene_frames"]) % 4].copy()
            for j in range(4):
                cv2.circle(
                    frame, ((i * (5 + 2 * j) + 83 * j) % W, 134 + 108 * j), 16 + 4 * j, (166, 204, 215), -1
                )
            if case["start"] <= i < case["end"]:
                x, y = case["x"] - 88, case["y"]
                tile = frame[y : y + 39, x : x + 176]
                cv2.addWeighted(tile, 1 - case["opacity"], card, case["opacity"], 0, dst=tile)
            proc.stdin.write(frame.tobytes())
        proc.stdin.close()
        if proc.wait():
            raise RuntimeError("ffmpeg failed")


def summarize(rows):
    positive = [r for r in rows if r["case"]["positive"]]
    negative = [r for r in rows if not r["case"]["positive"]]
    result = {"positive": len(positive), "negative": len(negative), "methods": {}}
    for m in METHODS:

        def count(rs, key):
            return sum(r[m][key] for r in rs)

        nseen = count(positive, "saw")
        hits = count(positive, "located")
        table = {}
        for length in LENGTHS:
            sub = [r for r in positive if r["case"]["end"] - r["case"]["start"] == length]
            table[str(length)] = {"n": len(sub), "seen": count(sub, "saw"), "hit": count(sub, "located")}
        result["methods"][m] = {
            "seen": nseen,
            "located": hits,
            "recall": hits / len(positive),
            "false_alarms": sum(r[m]["status"] == "conflict" for r in negative),
            "uncertain": sum(r[m]["status"] == "uncertain" for r in rows),
            "median_ms": float(np.median([r[m]["time_ms"] for r in rows])),
            "seen_missed": nseen - hits,
            "by_length": table,
        }
    for m in ("uniform", "changes"):
        delta = np.array([int(r["adaptive"]["located"]) - int(r[m]["located"]) for r in positive])
        boot = np.random.default_rng(819).choice(delta, size=(5000, len(delta)), replace=True).mean(axis=1)
        result["paired_vs_" + m] = {
            "delta": float(np.mean(delta)),
            "interval": np.quantile(boot, [0.025, 0.975]).tolist(),
        }
    return result


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--resume", action="store_true")
    args = p.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    raw = args.output / "raw.jsonl"
    if raw.exists() and not args.resume:
        raise SystemExit("Use a new directory or --resume")
    rows = [json.loads(line) for line in raw.read_text("utf8").splitlines()] if raw.exists() else []
    full = list(cases())
    if [r["case"] for r in rows] != full[: len(rows)]:
        raise SystemExit("Existing data was generated with a different design")
    fonts = {s: ImageFont.truetype(str(font_path()), s) for s in SIZES}
    cv2.setNumThreads(2)
    ocr_engine()
    for case in full[len(rows) :]:
        with tempfile.TemporaryDirectory(dir=args.output) as temp:
            path = Path(temp) / "case.mp4"
            generate(case, path, fonts)
            meta = probe(path, Settings())
            row = {"case": case}
            offset = case["id"] % 3
            for m in METHODS[offset:] + METHODS[:offset]:
                row[m] = single(case, path, Path(temp) / m, m, meta)
            rows.append(row)
            with raw.open("a", encoding="utf8") as out:
                out.write(json.dumps(row, ensure_ascii=False) + "\n")
            print(f"{len(rows)}/60", *(row[m]["status"] for m in METHODS), flush=True)
    result = summarize(rows)
    result["runtime"] = {
        "python": platform.python_version(),
        "ocr": version("rapidocr-onnxruntime"),
        "opencv": cv2.__version__,
        "font": font_path().name,
        "seed": SEED,
        "fps": FPS,
        "finished_utc": datetime.now(timezone.utc).isoformat(),
    }
    atomic_json(args.output / "summary.json", result)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
