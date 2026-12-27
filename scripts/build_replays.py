"""Record a lookup per frame for seven bundled synthetic videos, outside the benchmark.

The study only receives eight reads per arm. These additional observations are
for interactive replay and never enter its summaries or initial review reports.
"""

from __future__ import annotations

import hashlib
import json
import time
from importlib.metadata import version
from pathlib import Path

from cutpact.agent import atomic_json
from cutpact.config import ROOT
from cutpact.media import FPS, capture, ocr_frame

PUBLIC = ROOT / "web" / "public"
SAMPLES = {
    **{str(n): (PUBLIC / "lab" / f"{n}.mp4", 192) for n in (70, 73, 14, 6)},
    **{f"v{n}": (PUBLIC / "showcase" / f"v{n}" / "proxy.mp4", 288) for n in (1, 2, 3)},
}


def build(name: str, source: Path, count: int, output: Path):
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    meta = {"video": name, "sha256": digest, "fps": FPS, "rapidocr": version("rapidocr-onnxruntime")}
    if output.exists():
        existing = json.loads(output.read_text("utf-8"))
        if all(existing.get(k) == v for k, v in meta.items()) and len(existing["readings"]) == count:
            print(f"{name}: already complete", flush=True)
            return
        raise ValueError(f"Unexpected file {output}. Choose a clean build directory.")
    start = time.monotonic()
    samples = []
    with capture(source) as cap:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            n = len(samples)
            results = ocr_frame(frame, n / FPS, f"f{n:05}.jpg")
            samples.append([{"text": e.text, "score": e.score, "box": e.box} for e in results])
            if len(samples) % 48 == 0:
                print(name, len(samples), "/", count, round(time.monotonic() - start, 1), "s", flush=True)
    if len(samples) != count:
        raise ValueError("Unexpected frame count")
    atomic_json(output, {**meta, "readings": samples})


def main():
    out = PUBLIC / "replays"
    out.mkdir(exist_ok=True)
    for name, (source, count) in SAMPLES.items():
        build(name, source, count, out / f"{name}.json")


if __name__ == "__main__":
    main()
