"""FlashCheck-H: frozen, paired holdout following development on the stress split."""

from __future__ import annotations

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

SEED = 472391
METHODS = ("uniform", "adaptive", "dense", "precise")
LENGTHS = (1, 2, 4, 9, 16, 24)
SIZES = (12, 16, 20, 27)
STYLES = ("tag", "caption", "outline")


def cases():
    rng = random.Random(SEED)
    rows = []
    for positive in (True, False):
        for task in ("word", "price"):
            for length in LENGTHS:
                for style in STYLES:
                    for _ in range(2 if positive else 1):
                        start = rng.randrange(3, F - length - 3)
                        if task == "word":
                            text = "限时加赠" if positive else rng.choice(["限时加购", "限时换新"])
                        else:
                            text = (
                                rng.choice(["售价 79 元", "到手价 52 元", "现价 99 元"])
                                if positive
                                else rng.choice(["原价 99 元", "到手价 39 元"])
                            )
                        rows.append(
                            {
                                "positive": positive,
                                "start": start,
                                "end": start + length,
                                "task": task,
                                "style": style,
                                "size": rng.choice(SIZES),
                                "text": text,
                                "seed": rng.randrange(2**23),
                                "y": rng.randrange(75, H - 90),
                                "alpha": rng.choice([0.48, 0.67, 0.86, 1.0]),
                                "drift": rng.choice([-1, 0, 0, 1]),
                                "cut": rng.choice([19, 41, 96]),
                                "crf": rng.choice([21, 26, 31]),
                            }
                        )
    rng.shuffle(rows)
    for i, row in enumerate(rows):
        yield {**row, "id": i}


def render(case, path, fonts):
    """Synthetic motion graphics only. The test outcome never enters the renderer."""
    rng = random.Random(case["seed"])
    scenes = []
    for j in range(4):
        base = np.array([rng.randrange(11, 92), rng.randrange(28, 98), rng.randrange(24, 113)], dtype=float)
        field = np.linspace(0, 31, H)[:, None, None] + np.linspace(0, 23, W)[None, :, None]
        data = (
            (field + base + np.random.default_rng(case["seed"] + j).normal(0, 4, (H, W, 1)))
            .clip(0, 255)
            .astype(np.uint8)
        )
        bg = Image.fromarray(data)
        d = ImageDraw.Draw(bg)
        for k in range(8):
            x = rng.randrange(-70, 360)
            y = rng.randrange(50, 610)
            d.arc((x, y, x + 135, y + 140), -95, 135, fill="#c2b89c", width=2)
        d.text((17, 16), "森屿  /  夏日上新", font=fonts[16], fill="#f7f5ed")
        d.text((15, 597), "演示片   330 mL", font=fonts[16], fill="#f6ecd1")
        d.ellipse((53, 168, 311, 426), fill="#c49f68", outline="#eadaaf", width=2)
        d.rounded_rectangle((128, 170, 229, 438), radius=27, fill="#f2f2cf")
        d.text((143, 273), "MORI", fill="#364334", font=fonts[20])
        scenes.append(np.array(bg))
    glyph = case["text"]
    face = fonts[case["size"]]
    tw = min(W - 28, round(face.getlength(glyph)) + 28)
    th = case["size"] + 20
    patch = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    d = ImageDraw.Draw(patch)
    style = case["style"]
    if style == "tag":
        d.rounded_rectangle((0, 0, tw - 1, th - 1), radius=th // 2, fill="#edffee")
    elif style == "caption":
        d.rectangle((0, 0, tw - 1, th - 1), fill=(15, 26, 21, 182))
    d.text(
        (tw // 2, th // 2 - 1),
        glyph,
        anchor="mm",
        font=face,
        fill="#172c24" if style == "tag" else "#ffffff",
        stroke_width=1 if style == "outline" else 0,
        stroke_fill="#251b15",
    )
    rgba = np.array(patch)
    alpha = rgba[:, :, 3:].astype(float) * case["alpha"] / 255.0
    left = rng.randint(14, W - tw - 14)
    y = case["y"]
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
        str(case["crf"]),
        str(path),
    ]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as proc:
        for i in range(F):
            frame = scenes[(i // case["cut"]) % 4].copy()
            for j in range(5):
                x = (i * (2 + j * 2) + j * 79) % W
                pos = int(109 + j * 90 + 16 * np.sin(i / 9 + j))
                cv2.circle(frame, (x, pos), 11 + 3 * j, (104 + j * 20, 193, 162), -1)
            # Independent bright geometric flashes are intentional competing scout cues.
            if (i + case["seed"]) % 43 < 4:
                cv2.rectangle(frame, (23, 478), (139, 492), (238, 162, 107), -1)
            if case["start"] <= i < case["end"]:
                x = min(W - tw - 3, max(3, left + case["drift"] * (i - case["start"])))
                tile = frame[y : y + th, x : x + tw]
                tile[:] = (tile * (1 - alpha) + rgba[:, :, :3] * alpha).astype(np.uint8)
            proc.stdin.write(frame.tobytes())
        proc.stdin.close()
        if proc.wait() != 0:
            raise RuntimeError("ffmpeg render failed")


def summary(rows):
    pos = [r for r in rows if r["case"]["positive"]]
    neg = [r for r in rows if not r["case"]["positive"]]
    result = {"positive": len(pos), "negative": len(neg), "methods": {}}

    def breakdown(group, m):
        seen = sum(r[m]["saw"] for r in group)
        hits = sum(r[m]["located"] for r in group)
        return {
            "n": len(group),
            "seen": seen,
            "hit": hits,
            "coverage_miss": len(group) - seen,
            "read_miss": seen - hits,
        }

    for m in METHODS:
        totals = breakdown(pos, m)
        result["methods"][m] = {
            **totals,
            "recall": totals["hit"] / len(pos),
            "false_alarms": sum(r[m]["status"] == "conflict" for r in neg),
            "uncertain": sum(r[m]["status"] == "uncertain" for r in rows),
            "median_ms": float(np.median([r[m]["time_ms"] for r in rows])),
            "by_length": {
                str(n): breakdown([r for r in pos if r["case"]["end"] - r["case"]["start"] == n], m)
                for n in LENGTHS
            },
            "by_style": {s: breakdown([r for r in pos if r["case"]["style"] == s], m) for s in STYLES},
        }
    for m in METHODS[:-1]:
        diff = np.array([int(r["precise"]["located"]) - int(r[m]["located"]) for r in pos])
        means = np.random.default_rng(819).choice(diff, size=(5000, len(pos)), replace=True).mean(axis=1)
        result["precise_vs_" + m] = {
            "delta": float(diff.mean()),
            "interval": np.quantile(means, [0.025, 0.975]).tolist(),
            "wins": int(sum(diff > 0)),
            "losses": int(sum(diff < 0)),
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
        raise SystemExit("Use a fresh output directory or --resume")
    rows = [json.loads(line) for line in raw.read_text("utf8").splitlines()] if raw.exists() else []
    full = list(cases())
    if [r["case"] for r in rows] != full[: len(rows)]:
        raise SystemExit("Case definitions do not match")
    fonts = {size: ImageFont.truetype(str(font_path()), size) for size in SIZES}
    cv2.setNumThreads(2)
    ocr_engine()
    for case in full[len(rows) :]:
        with tempfile.TemporaryDirectory(dir=args.output) as tmp:
            path = Path(tmp) / "case.mp4"
            render(case, path, fonts)
            meta = probe(path, Settings())
            row = {"case": case}
            offset = case["id"] % len(METHODS)
            for method in METHODS[offset:] + METHODS[:offset]:
                row[method] = single(case, path, Path(tmp) / method, method, meta)
            rows.append(row)
            with raw.open("a", encoding="utf8") as out:
                out.write(json.dumps(row, ensure_ascii=False) + "\n")
            print(f"{len(rows)}/{len(full)}", flush=True)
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
    print(json.dumps({m: report["methods"][m]["hit"] for m in METHODS}))


if __name__ == "__main__":
    main()
