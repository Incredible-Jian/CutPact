"""Stage a pinned local browser engine in a static build. Never visit a third-party CDN at inference time."""

from __future__ import annotations

import argparse
import hashlib
import shutil
from importlib.metadata import distribution
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
WASM = "ort-wasm-simd-threaded.wasm"
VOICE = {
    "voice-zh-q8.bin": "68c9c943840f7d9cf3e8a4970ba50f404feb5277f611fa82b7e72267786fa84a",
    "voice-zh.txt": "6fed8c6c248516f38e7faa19404b57413e8ce259f1cbc1fa4aebc86eac32fdfd",
}
INPUTS = {
    "det-v4.bin": (
        "ch_PP-OCRv4_det_infer.onnx",
        "d2a7720d45a54257208b1e13e36a8479894cb74155a5efe29462512d42f49da9",
    ),
    "rec-v4.bin": (
        "ch_PP-OCRv4_rec_infer.onnx",
        "48fc40f24f6d2a207a2b1091d3437eb3cc3eb6b676dc3ef9c37384005483683b",
    ),
}
ALPHABET_HASH = "28b2362ad4ab2dc38769aa72feb535e3a9ddb3fd2a7585a05920e6393b1dc7f7"
WASM_HASH = "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d"


def verified(data: bytes, expected: str):
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError("Browser model or runtime has changed. Check the pinned inputs.")
    return data


def stage(dest: Path):
    import onnxruntime as ort

    ocr = distribution("rapidocr-onnxruntime")
    if ocr.version != "1.4.4":
        raise ValueError("Install the locked RapidOCR package")
    folder = Path(ocr.locate_file("rapidocr_onnxruntime/models"))
    files = {name: verified((folder / src).read_bytes(), sha) for name, (src, sha) in INPUTS.items()}
    for name, sha in VOICE.items():
        files[name] = verified((WEB / "engine-source" / name).read_bytes(), sha)
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 1
    reader = ort.InferenceSession(files["rec-v4.bin"], sess_options=opts, providers=["CPUExecutionProvider"])
    alphabet = reader.get_modelmeta().custom_metadata_map["character"]
    files["alphabet-v4.txt"] = verified(alphabet.encode(), ALPHABET_HASH)
    files[WASM] = verified((WEB / "node_modules/onnxruntime-web/dist" / WASM).read_bytes(), WASM_HASH)
    if not (dest / "index.html").is_file():
        raise ValueError("Select an existing frontend build")
    if dest.resolve() == (WEB / "showcase-dist").resolve():
        shutil.copyfile(ROOT / "docs/images/social.png", dest / "social.png")
    target = dest / "engine"
    target.mkdir(exist_ok=True)
    for name, data in files.items():
        (target / name).write_bytes(data)
    shutil.copytree(WEB / "engine-notices", target / "notices", dirs_exist_ok=True)
    print(f"Staged {len(files)} verified browser assets ({sum(map(len, files.values())):,} bytes)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dest", type=Path, default=WEB / "showcase-dist")
    stage(parser.parse_args().dest.resolve())
