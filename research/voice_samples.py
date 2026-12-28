"""Generate synthetic Mandarin price probes from a local, separately obtained Kokoro model."""

from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

# Text, numeral spans in order, negation cue. The task measures transcription, not purchase intent.
SENTENCES = [
    ("这款到手价三十九元。", ["三十九元"], ""),
    ("第二件只要九块九。", ["九块九"], ""),
    ("今天的活动价是五十九元。", ["五十九元"], ""),
    ("整箱到手一百二十九元。", ["一百二十九元"], ""),
    ("现在是十九点九元。", ["十九点九元"], ""),
    ("两瓶合计六十六元。", ["六十六元"], ""),
    ("首发价二百九十九元。", ["二百九十九元"], ""),
    ("每份到手十二元五角。", ["十二元五角"], ""),
    ("券后到手四十九块钱。", ["四十九块钱"], ""),
    ("今天下单只要十元。", ["十元"], ""),
    ("原价九十九元，现在三十九元。", ["九十九元", "三十九元"], ""),
    ("满一百元，减二十元。", ["一百元", "二十元"], ""),
    ("不是五十九元，是三十九元。", ["五十九元", "三十九元"], "不是"),
    ("今天不卖九十九元。", ["九十九元"], "不卖"),
    ("无需再付十元运费。", ["十元"], "无需"),
    ("这款不止三十九元。", ["三十九元"], "不止"),
    ("六罐装，每罐三百三十毫升。", [], ""),
    ("倒计时三十九秒，马上开始。", [], ""),
]
SETTINGS = [(3, 1.0), (96, 1.12), (100, 0.94)]


def cases():
    return [
        {
            "id": f"{sid}-{i:02d}",
            "voice": sid,
            "speed": speed,
            "sentence": text,
            "targets": targets,
            "negation": negation,
        }
        for sid, speed in SETTINGS
        for i, (text, targets, negation) in enumerate(SENTENCES)
    ]


def render(model: Path, dest: Path):
    import numpy as np
    import sherpa_onnx as so

    dest.mkdir(exist_ok=False, parents=True)
    kokoro = so.OfflineTtsKokoroModelConfig(
        model=str(model / "model.onnx"),
        voices=str(model / "voices.bin"),
        tokens=str(model / "tokens.txt"),
        lexicon=f"{model / 'lexicon-zh.txt'},{model / 'lexicon-us-en.txt'}",
        data_dir=str(model / "espeak-ng-data"),
        lang="zh",
    )
    tts = so.OfflineTts(so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(kokoro=kokoro, num_threads=3)))
    rows = cases()
    for row in rows:
        wav = tts.generate(row["sentence"], sid=row["voice"], speed=row["speed"])
        if wav.sample_rate != 24000 or len(wav.samples) < 2400:
            raise ValueError("Unexpected voice sample")
        samples = np.pad(np.asarray(wav.samples, dtype="<f4"), (4800, 4800))
        # Match the browser feature input, without embedding media files in the report.
        data = subprocess.check_output(
            [
                "ffmpeg",
                "-v",
                "error",
                "-f",
                "f32le",
                "-ar",
                "24000",
                "-ac",
                "1",
                "-i",
                "pipe:0",
                "-ar",
                "16000",
                "-f",
                "f32le",
                "pipe:1",
            ],
            input=samples.tobytes(),
        )
        (dest / (row["id"] + ".f32")).write_bytes(data)
        row["sha256"] = hashlib.sha256(data).hexdigest()
        row["seconds"] = round(len(data) / 64000, 3)
        print(row["id"], row["seconds"], flush=True)
    (dest / "index.json").write_text(json.dumps(rows, indent=2, ensure_ascii=False) + "\n", "utf8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    render(args.model.resolve(), args.output.resolve())
