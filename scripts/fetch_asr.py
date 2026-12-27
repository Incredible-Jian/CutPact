"""Fetch the pinned SenseVoiceSmall model, or verify and install an offline copy."""

from __future__ import annotations

import argparse
import hashlib
import http.client
import os
import shutil
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

VERSION = "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09"
URL = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/{VERSION}.tar.bz2"
SHA256 = "7305f7905bfcf77fa0b39388a313f3da35c68d971661a65475b56fb2162c8e63"
ARCHIVE_BYTES = 165_783_878
MEMBERS = {
    "model.int8.onnx": "12ca1a2ae7ecf3e0019ef2822307ee0b5cadc9196569e379b4c4026f8205276d",
    "tokens.txt": "f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc",
}


def digest(path: Path):
    with path.open("rb") as reader:
        return hashlib.file_digest(reader, "sha256").hexdigest()


def download(target: Path):
    """Keep progress across transient connection failures within this installation."""
    print("Downloading SenseVoiceSmall (158 MiB) from k2-fsa ...", flush=True)
    for attempt in range(3):
        offset = target.stat().st_size if target.exists() else 0
        if offset == ARCHIVE_BYTES:
            return
        headers = {"User-Agent": "CutPact/0.1 model installer"}
        if offset:
            headers["Range"] = f"bytes={offset}-"
        req = urllib.request.Request(URL, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=90) as reply:
                if reply.status == 206:
                    interval = reply.headers.get("Content-Range", "")
                    if not interval.startswith(f"bytes {offset}-") or not interval.endswith(
                        f"/{ARCHIVE_BYTES}"
                    ):
                        raise ValueError("Unexpected byte range from model host")
                elif reply.status == 200:
                    offset = 0
                else:
                    raise ValueError("Unexpected response from model host")
                with target.open("ab" if offset else "wb") as writer:
                    count = offset
                    while chunk := reply.read(1024 * 1024):
                        count += len(chunk)
                        if count > ARCHIVE_BYTES:
                            raise ValueError("Unexpected archive size. No files installed.")
                        writer.write(chunk)
                        if count // (16 * 1024**2) > (count - len(chunk)) // (16 * 1024**2):
                            print(f"{count / 1024**2:.0f} / 158 MiB", flush=True)
                if count == ARCHIVE_BYTES:
                    return
        except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.HTTPException):
            pass
        if attempt < 2:
            print("Model download interrupted, retrying ...", flush=True)
            time.sleep(2**attempt)
    raise RuntimeError(
        "Model download failed. See docs/OPERATIONS.md for offline installation or use start.cmd."
    )


def install(dest: Path, archive: Path | None = None):
    dest.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        arc = archive or Path(tmp) / "checkpoint.tar.bz2"
        if archive is None:
            download(arc)
        if arc.stat().st_size != ARCHIVE_BYTES or digest(arc) != SHA256:
            raise ValueError("Unexpected archive digest. No files installed.")
        with tarfile.open(arc, "r:bz2") as tf:
            for name, expected in MEMBERS.items():
                member = tf.getmember(f"{VERSION}/{name}")
                if not member.isfile():
                    raise ValueError(f"Bad member {name}")
                result = Path(tmp) / name
                with tf.extractfile(member) as f, result.open("wb") as out:
                    shutil.copyfileobj(f, out)
                if digest(result) != expected:
                    raise ValueError(f"Bad digest for {name}. No files installed.")
        for name in MEMBERS:
            (Path(tmp) / name).replace(dest / name)
    print("Installed", dest)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--dest", type=Path, default=Path(os.getenv("CUTPACT_MODELS", "models")) / "sensevoice")
    p.add_argument("--archive", type=Path, help="Local copy of the pinned .tar.bz2 from k2-fsa")
    args = p.parse_args()
    try:
        install(args.dest, args.archive)
    except (RuntimeError, ValueError, OSError, tarfile.TarError) as exc:
        raise SystemExit(str(exc)) from exc
