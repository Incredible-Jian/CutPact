"""Recreate the pinned QInt8 browser model from a verified upstream checkpoint.

See research/BROWSER_SPEECH.md for the source revision and isolated toolchain.
This is an optional maintainer workflow. The public browser checker makes no call to Hugging Face.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from scripts.web_models import VOICE, verified

SOURCE_SHA = "965221b3f80f253b2dbbd8f309ea5fc213cfc66ad649c8c0825d678837838e91"


def convert(original: Path, output: Path):
    from onnxruntime.quantization import QuantType, quantize_dynamic

    if os.environ.get("PYTHONHASHSEED") != "0":
        raise ValueError("Set PYTHONHASHSEED=0 before starting Python for the reproducibility run")
    verified(original.read_bytes(), SOURCE_SHA)
    with TemporaryDirectory() as temp:
        dest = Path(temp) / "voice-zh-q8.bin"
        quantize_dynamic(
            str(original),
            str(dest),
            per_channel=False,
            op_types_to_quantize=["MatMul"],
            weight_type=QuantType.QInt8,
        )
        data = verified(dest.read_bytes(), VOICE[dest.name])
        with output.open("xb") as target:
            target.write(data)
    print(f"Verified {len(data):,} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    convert(args.original, args.output)
