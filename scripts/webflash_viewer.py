"""Verify each evaluated clip and build a page usable from HTTPS and from file://."""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

from research.webflash import summarize

ROOT = Path(__file__).resolve().parents[1]
RESEARCH = ROOT / "research"
RAW = RESEARCH / "webflash2-results" / "raw.jsonl"
SOURCE = RESEARCH / "webflash-viewer"


def page(raw: bytes) -> bytes:
    rows = [json.loads(line) for line in raw.decode("utf8").splitlines()]
    score = summarize(rows, sequential=True)
    script = (SOURCE / "viewer.js").read_text("utf8")
    style = (SOURCE / "viewer.css").read_text("utf8")
    template = (SOURCE / "index.html").read_text("utf8")
    data = json.dumps({"score": score, "rows": rows}, ensure_ascii=False, separators=(",", ":"))
    script_hash = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
    for mark, value in (
        ("__SCRIPT_HASH__", script_hash),
        ("__STYLES__", style),
        ("__SCRIPT__", script),
        ("__DATA__", data.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")),
    ):
        if template.count(mark) != 1:
            raise ValueError("Missing or duplicate viewer marker")
        template = template.replace(mark, value)
    return template.encode("utf8")


def inputs(clips: Path, raw: bytes) -> dict[str, bytes]:
    rows = [json.loads(line)["case"] for line in raw.decode().splitlines()]
    files = {}
    for index, row in enumerate(rows):
        name = f"{index:03}.mp4"
        path = clips / name
        if path.is_symlink() or not path.is_file() or path.stat().st_size > 4_000_000:
            raise ValueError(f"Missing or invalid input {name}")
        data = path.read_bytes()
        if row["id"] != index or hashlib.sha256(data).hexdigest() != row["sha256"]:
            raise ValueError(f"Input {name} differs from the evaluated bytes")
        files[f"clips/{name}"] = data
    files["clips/index.json"] = (json.dumps(rows, ensure_ascii=False, indent=2) + "\n").encode()
    return files


def build(clips: Path, output: Path, archive: Path | None = None) -> None:
    raw = RAW.read_bytes()
    files = {"index.html": page(raw), "raw.jsonl": raw, **inputs(clips, raw)}
    files["README.txt"] = (
        "帧契 CutPact · WebFlash 2\r\n\r\n"
        "完整解压后用桌面 Chrome 或 Edge 打开 index.html。可断网查看。\r\n"
        "72 条静音合成片，每支 8 秒。两个方法均每支只读 10 帧文字。\r\n"
        "这是预先实测记录的可视化。页面内可播放原片、查看识别点与正反例，不重新调用模型。\r\n"
        "原片在 clips 目录。raw.jsonl 保存两组逐条结果。SHA256SUMS.txt 列出归档内容校验值。\r\n"
        "用于查看和研究评估。不可把小规模合成测试当成实际广告准确率或商业承诺。\r\n"
        "方法与复现 https://github.com/Incredible-Jian/CutPact/blob/main/research/WEBFLASH_2.md\r\n"
        "权利与组件 https://github.com/Incredible-Jian/CutPact/blob/main/RIGHTS.md\r\n"
    ).encode("utf-8-sig")
    files["SHA256SUMS.txt"] = "".join(
        f"{hashlib.sha256(data).hexdigest()}  {name}\n" for name, data in sorted(files.items())
    ).encode()
    if output.exists() and any(output.iterdir()):
        raise ValueError("Choose a new or empty directory to avoid stale evidence")
    output.mkdir(parents=True, exist_ok=True)
    for name, data in files.items():
        path = output / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    if archive:
        archive.parent.mkdir(exist_ok=True, parents=True)
        with ZipFile(archive, "x") as bundle:
            for name, data in sorted(files.items()):
                entry = ZipInfo("WebFlash-2/" + name, (2026, 12, 28, 0, 0, 0))
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                entry.compress_type = ZIP_STORED if name.endswith(".mp4") else ZIP_DEFLATED
                bundle.writestr(entry, data)
        with ZipFile(archive) as bundle:
            if bundle.testzip() is not None or len(bundle.infolist()) != len(files):
                raise ValueError("Archive verification failed")
        print(hashlib.sha256(archive.read_bytes()).hexdigest(), archive.name)
    print("Verified all 72 WebFlash 2 inputs and the original paired records.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--clips", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--zip", type=Path)
    args = parser.parse_args()
    build(args.clips, args.output, args.zip)
