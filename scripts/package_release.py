"""Build a precompiled studio and a standalone, verifiable review sample.

Run the studio and offline web builds on a clean checkout before packaging.
The optional research archive additionally requires the exact benchmark clips.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import subprocess
import tarfile
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

from cutpact import __version__, media
from cutpact.config import ROOT
from cutpact.db import ident, now
from cutpact.proof import fingerprint
from cutpact.reports import bundle
from scripts.offline_demo import write as write_demo
from scripts.verify_bundle import verify

PREFIX = f"CutPact-{__version__}"
WEB = ROOT / "web"
FORBIDDEN = {".env", ".data", ".runtime", ".venv", ".studio", "delivery", "models", "node_modules", ".git"}
ALLOWED_DIST = {".html", ".js", ".css", ".json", ".jpg", ".svg", ".mp4", ".txt", ".png"}


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def check_path(name):
    p = PurePosixPath(name)
    if (
        not name
        or p.is_absolute()
        or ".." in p.parts
        or "\\" in name
        or FORBIDDEN.intersection(p.parts)
        or any(part.startswith(".env.") and part != ".env.example" for part in p.parts)
        or p.suffix.lower() in {".sqlite3", ".sqlite", ".gguf", ".onnx", ".log", ".pem", ".pfx", ".key", ".zip"}
    ):
        raise ValueError("Unexpected release path: " + name)


def build_studio(output: Path):
    if git("status", "--porcelain", "--untracked-files=no").strip():
        raise ValueError("Commit or set aside tracked changes before packaging")
    dist = WEB / "dist"
    if not (dist / "index.html").is_file():
        raise ValueError("Run npm --prefix web run build first")
    prefix = PREFIX + "/"
    with zipfile.ZipFile(output, "x", zipfile.ZIP_DEFLATED, compresslevel=6) as z:

        def add(name, data):
            check_path(name)
            if name.endswith(".cmd"):
                data = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
            member = zipfile.ZipInfo(prefix + name, (2026, 1, 1, 0, 0, 0))
            member.create_system = 3
            member.external_attr = 0o100644 << 16
            member.compress_type = (
                zipfile.ZIP_STORED if name.endswith((".mp4", ".png", ".jpg")) else zipfile.ZIP_DEFLATED
            )
            z.writestr(member, data)

        with tarfile.open(fileobj=io.BytesIO(git("archive", "--format=tar", "HEAD"))) as tree:
            for entry in tree:
                if entry.isdir() or entry.name.startswith("web/engine-source/"):
                    # Browser-only speech weights are distributed with the static edition.
                    continue
                if not entry.isfile():
                    raise ValueError("Unexpected link in repository")
                add(entry.name, tree.extractfile(entry).read())
        for p in sorted(dist.rglob("*")):
            if p.is_symlink() or not p.resolve().is_relative_to(dist.resolve()):
                raise ValueError("External dist reference")
            if p.is_dir():
                continue
            relative = p.relative_to(dist).as_posix()
            if p.suffix not in ALLOWED_DIST or relative.split("/")[0] not in {
                "assets",
                "replays",
                "lab",
                "showcase",
                "index.html",
                "mark.svg",
                "THIRD-PARTY-NOTICES.txt",
            }:
                raise ValueError("Unexpected frontend artifact")
            if not relative.startswith("assets/") and relative != "index.html":
                if p.read_bytes() != (WEB / "public" / relative).read_bytes():
                    raise ValueError(f"Stale static asset: {relative}")
            add("web/dist/" + relative, p.read_bytes())
        add("BUILD.txt", (git("rev-parse", "HEAD").decode().strip() + "\n").encode())
    with zipfile.ZipFile(output, "r") as z:
        if z.testzip() or len(z.namelist()) != len(set(z.namelist())):
            raise ValueError("Invalid studio archive")
        for required in (
            "web/dist/index.html",
            "web/dist/THIRD-PARTY-NOTICES.txt",
            *(f"web/dist/replays/{key}.json" for key in ("6", "14", "70", "73", "v1", "v2", "v3")),
            "launch.py",
            "start.cmd",
            "start-with-speech.cmd",
            "requirements.txt",
            "examples/yuzu-v1.mp4",
            "cutpact/schema.sql",
        ):
            z.getinfo(prefix + required)


def sample_report(output: Path):
    folder = WEB / "public" / "showcase"
    project = json.loads((folder / "project.json").read_bytes())
    cut = dict(project["versions"][0])
    report = cut.pop("report")
    decisions = cut.pop("decisions")
    # Demonstrate an extra read with real proxy pixels and a clearly labelled simulated reviewer.
    path = folder / "v1" / "proxy.mp4"
    replay = json.loads((WEB / "public" / "replays" / "v1.json").read_bytes())
    if hashlib.sha256(path.read_bytes()).hexdigest() != replay["sha256"]:
        raise ValueError("Incorrect source for example")
    frame = 127
    with media.capture(path) as cap:
        pixels, at = media.grab(cap, frame / media.FPS)
    jpeg = media.jpeg_bytes(pixels)
    item = {
        "id": ident(),
        "vid": cut["id"],
        "rule_id": next(k for k, rule in report["rules"].items() if rule["kind"] == "price"),
        "actor": "演示审核人（模拟）",
        "at": now(),
        "frame": frame,
        "time": round(at, 3),
        "source_sha256": cut["sha256"],
        "initial_digest": report["evidence_digest"],
        "image_sha256": hashlib.sha256(jpeg).hexdigest(),
        "was_sampled": any(round(t * media.FPS) == frame for t in report["coverage"]["used"]),
        "in_window": True,
        "lines": replay["readings"][frame],
        "method": "PP-OCRv4",
        "note": "示例操作 · 再看一帧，核对价签是否仍写着 59 元。",
        "superseded": None,
    }
    item["digest"] = fingerprint(item)
    output.write_bytes(
        bundle(project["name"], cut, report, decisions, folder / "v1", [item], {item["id"]: jpeg})
    )
    verify(output, ROOT / "examples" / "yuzu-v1.mp4")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument(
        "--include-portable", action="store_true", help="Also package the offline local checker"
    )
    parser.add_argument("--include-feedback", action="store_true", help="Include the model-free reviewer")
    parser.add_argument(
        "--webflash-clips", type=Path, help="Include the verified WebFlash 2 viewer with evaluated input clips"
    )
    args = parser.parse_args()
    output = args.output.resolve()
    if output.exists():
        raise SystemExit("Choose an unused output directory")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        folder = Path(tmp) / "release"
        folder.mkdir()
        studio = folder / f"{PREFIX}-studio.zip"
        sample = folder / f"{PREFIX}-sample-review.zip"
        build_studio(studio)
        sample_report(sample)
        archive = write_demo(Path(tmp) / "offline")
        demo = archive.rename(folder / archive.name)
        items = [studio, sample, demo]
        if args.include_portable:
            from scripts.portable_check import write as write_portable

            portable = write_portable(Path(tmp) / "portable")
            items.append(portable.rename(folder / portable.name))
        if args.include_feedback:
            from scripts.feedback_reader import write as write_feedback

            reader = write_feedback(Path(tmp) / "feedback")
            items.append(reader.rename(folder / reader.name))
        if args.webflash_clips:
            from scripts.webflash_viewer import build as build_viewer

            evidence = folder / f"{PREFIX}-webflash2.zip"
            build_viewer(args.webflash_clips, Path(tmp) / "webflash", evidence)
            items.append(evidence)
        lines = []
        for p in items:
            with p.open("rb") as f:
                lines.append(hashlib.file_digest(f, "sha256").hexdigest() + "  " + p.name + "\n")
        (folder / "SHA256SUMS.txt").write_text("".join(lines), encoding="ascii", newline="\n")
        folder.rename(output)
    print("".join(lines), end="")


if __name__ == "__main__":
    main()
