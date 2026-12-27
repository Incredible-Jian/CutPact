"""Run the actual review graph on the three public examples. No hand-edited model outputs."""

import hashlib
import shutil
import tempfile
from dataclasses import replace
from pathlib import Path

from cutpact.agent import ReviewAgent, atomic_json
from cutpact.brief import compile_brief
from cutpact.config import ROOT, Settings
from cutpact.media import normalize, probe
from cutpact.schema import Contract
from cutpact.verdict import compare


def build():
    cfg = replace(Settings(), scan_strategy="precise")
    if not cfg.asr_ready:
        raise RuntimeError("Fetch SenseVoiceSmall before regenerating the public example.")
    source = ROOT / "examples"
    out = ROOT / "web" / "public" / "showcase"
    out.mkdir(exist_ok=True, parents=True)
    brief = (source / "brief.txt").read_text("utf-8")
    spec = Contract(name="青柚气泡水 · 夏日分享装", brief=brief, rules=compile_brief(brief, cfg)["rules"])
    before = None
    versions = []
    for n in (1, 2, 3):
        video = source / f"yuzu-v{n}.mp4"
        meta = probe(video, cfg)
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            proxy = folder / "proxy.mp4"
            normalize(video, proxy, meta, cfg)
            report = ReviewAgent(cfg, spec, proxy, folder, meta).run()
            report["comparison"] = compare(before, report) if before else None
            report["source_sha256"] = hashlib.sha256(video.read_bytes()).hexdigest()
            before = report
            dest = out / f"v{n}"
            dest.mkdir(exist_ok=True)
            for old_frame in dest.glob("f[0-9][0-9][0-9][0-9][0-9].jpg"):
                old_frame.unlink()
            chosen = set(e["frame"] for e in report["evidence"].values() if e.get("frame"))
            for f in chosen:
                shutil.copyfile(folder / f, dest / f)
            shutil.copyfile(proxy, dest / "proxy.mp4")
            version = {
                "n": n,
                "id": f"v{n}",
                "state": "done",
                "status": "open",
                "decisions": {},
                "revision": 0,
                "filename": video.name,
                "report": report,
                "sha256": report["source_sha256"],
                "size": meta["bytes"],
                "pid": "showcase",
                "progress": 100,
                "stage": "等待复核",
                "author": "演示项目",
            }
            versions.append(version)
            print(n, [f["status"] for f in report["findings"]], report["coverage"]["used"], flush=True)
    atomic_json(
        out / "project.json",
        {"id": "showcase", "name": spec.name, "contract": spec.model_dump(), "versions": versions},
    )


if __name__ == "__main__":
    build()
