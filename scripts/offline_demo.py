"""Package Vite's dedicated offline build as one portable, network-independent HTML file."""

from __future__ import annotations

import argparse
import base64
import hashlib
import html
import re
import zipfile
from pathlib import Path

from cutpact import __version__
from cutpact.config import ROOT

MIME = {".mp4": "video/mp4", ".svg": "image/svg+xml", ".json": "application/json", ".jpg": "image/jpeg"}


def b64(data):
    return base64.b64encode(data).decode("ascii")


def assemble(dist: Path):
    index = (dist / "index.html").read_text(encoding="utf8")
    script = re.search(r'<script type="module" crossorigin src="\./(assets/[\w-]+\.js)"></script>', index)
    style = re.search(r'<link rel="stylesheet" crossorigin href="\./(assets/[\w-]+\.css)">', index)
    if not script or not style or len(list((dist / "assets").iterdir())) != 2:
        raise ValueError("Expected exactly one script and stylesheet. Check the dedicated offline build.")
    js = (dist / script[1]).read_text(encoding="utf8")
    css = (dist / style[1]).read_text(encoding="utf8")
    if "sample:" not in js or "Missing bundled demo asset" not in js:
        raise ValueError("Build using npm --prefix web run offline first")
    if "</script" in js.lower() or "</style" in css.lower():
        raise ValueError("Unsafe embedded script or style terminator")
    token = b64(hashlib.sha256(js.encode()).digest())
    policy = (
        f"default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'sha256-{token}'; "
        "style-src 'unsafe-inline'; img-src blob: data:; media-src blob:; connect-src blob:"
    )
    index = index.replace(script[0], "").replace(style[0], f"<style>{css}</style>")
    index = index.replace(
        '<meta charset="UTF-8" />',
        f'<meta charset="UTF-8" /><meta http-equiv="Content-Security-Policy" content="{policy}">',
    )
    icon = b64((dist / "mark.svg").read_bytes())
    index = index.replace('href="./mark.svg"', f'href="data:image/svg+xml;base64,{icon}"')
    assets = []
    for f in sorted(dist.rglob("*")):
        if f.is_symlink() or not f.resolve().is_relative_to(dist.resolve()):
            raise ValueError("Linked assets are not allowed")
        if f.is_dir():
            continue
        relative = f.relative_to(dist).as_posix()
        if relative in ("index.html", script[1], style[1], "THIRD-PARTY-NOTICES.txt"):
            continue
        if not re.fullmatch(
            r"(mark\.svg|replays/(v[123]|70|73|14|6)\.json|lab/(results\.json|[0-9]+\.mp4)|showcase/(project\.json|v[123]/(f[0-9]{5}\.jpg|proxy\.mp4)))",
            relative,
        ):
            raise ValueError(f"Unexpected sample asset: {relative}")
        data = f.read_bytes()
        if data != (ROOT / "web" / "public" / relative).read_bytes():
            raise ValueError(f"Public asset changed after compilation: {relative}")
        assets.append(
            f'<script type="application/octet-stream" id="sample:./{relative}" data-mime="{MIME[f.suffix]}">'
            f"{b64(data)}</script>"
        )
    for key in ("6", "14", "70", "73", "v1", "v2", "v3"):
        if not (dist / "replays" / f"{key}.json").is_file():
            raise ValueError(f"Missing frame replay: {key}")
    notices = html.escape((dist / "THIRD-PARTY-NOTICES.txt").read_text("utf8"))
    body = "".join(assets) + f'<template id="third-party-notices">{notices}</template>'
    return index.replace("</body>", body + f'<script type="module">{js}</script></body>')


def write(out: Path):
    dist = ROOT / "web" / "offline-dist"
    out.mkdir(exist_ok=True, parents=True)
    target = out / "CutPact-offline-demo.html"
    target.write_text(assemble(dist), encoding="utf8", newline="\n")
    archive = out / f"CutPact-{__version__}-offline-demo.zip"
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=7) as z:
        z.write(target, target.name)
        z.write(dist / "THIRD-PARTY-NOTICES.txt", "THIRD-PARTY-NOTICES.txt")
    with archive.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    print(f"{digest}  {archive.name}")
    return archive


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "delivery" / "offline")
    write(parser.parse_args().output)
