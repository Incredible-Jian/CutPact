"""Build a precompiled studio and a standalone, verifiable review sample.

Run both web builds on a clean checkout before packaging. The only non-Git
inputs admitted into the publication tree are compiled UI assets under web/dist.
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

from cutpact import __version__
from cutpact.config import ROOT
from cutpact.reports import bundle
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
                if entry.isdir():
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
    output.write_bytes(bundle(project["name"], cut, report, decisions, folder / "v1"))
    verify(output, ROOT / "examples" / "yuzu-v1.mp4")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    output = parser.parse_args().output.resolve()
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
        lines = []
        for p in (studio, sample):
            with p.open("rb") as f:
                lines.append(hashlib.file_digest(f, "sha256").hexdigest() + "  " + p.name + "\n")
        (folder / "SHA256SUMS.txt").write_text("".join(lines), encoding="ascii", newline="\n")
        folder.rename(output)
    print("".join(lines), end="")


if __name__ == "__main__":
    main()
