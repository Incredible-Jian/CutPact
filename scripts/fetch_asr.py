"""Install the optional offline SenseVoiceSmall checkpoint from the upstream release."""

import argparse
import hashlib
import os
import shutil
import tarfile
import tempfile
import urllib.request
from pathlib import Path

VERSION = "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09"
URL = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/{VERSION}.tar.bz2"
SHA256 = "7305f7905bfcf77fa0b39388a313f3da35c68d971661a65475b56fb2162c8e63"


def install(dest: Path):
    dest.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        arc = Path(tmp) / "checkpoint.tar.bz2"
        print("Downloading SenseVoiceSmall (158 MiB) from k2-fsa ...", flush=True)
        with urllib.request.urlopen(URL, timeout=120) as resp, arc.open("wb") as writer:
            shutil.copyfileobj(resp, writer)
        with arc.open("rb") as reader:
            if hashlib.file_digest(reader, "sha256").hexdigest() != SHA256:
                raise RuntimeError("Unexpected archive digest. No files installed.")
        with tarfile.open(arc, "r:bz2") as tf:
            for name in ("model.int8.onnx", "tokens.txt"):
                member = tf.getmember(f"{VERSION}/{name}")
                if not member.isfile():
                    raise RuntimeError(f"Bad member {name}")
                with tf.extractfile(member) as f, (Path(tmp) / name).open("wb") as out:
                    shutil.copyfileobj(f, out)
        for name in ("model.int8.onnx", "tokens.txt"):
            (Path(tmp) / name).replace(dest / name)
    print("Installed", dest)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--dest", type=Path, default=Path(os.getenv("CUTPACT_MODELS", "models")) / "sensevoice")
    install(p.parse_args().dest)
