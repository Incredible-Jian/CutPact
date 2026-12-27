"""Local dependency and storage checks. Does not reveal secrets or send telemetry."""

from __future__ import annotations

import json
import shutil
import tempfile
from importlib.metadata import version

from cutpact.config import Settings
from cutpact.media import execute, ocr_engine, recognizer


def check(cfg):
    cfg.init()
    with tempfile.TemporaryFile(dir=cfg.data) as tmp:
        tmp.write(b"ok")
    programs = {}
    for exe, tool in [("ffmpeg", cfg.ffmpeg), ("ffprobe", cfg.ffprobe)]:
        if not shutil.which(tool):
            raise SystemExit(f"{exe} is missing from PATH")
        programs[exe] = execute([tool, "-version"], timeout=8).decode(errors="replace").splitlines()[0][:92]
    codecs = execute([cfg.ffmpeg, "-hide_banner", "-encoders"], timeout=10).decode(errors="replace")
    if "libx264" not in codecs or " aac " not in codecs:
        raise SystemExit("FFmpeg needs libx264 and AAC encoders.")
    ocr_engine()
    if cfg.asr_ready:
        recognizer(cfg.models)
    if not (cfg.static / "index.html").is_file():
        raise SystemExit("Build the web UI or install the prebuilt release.")
    return {
        "ready": True,
        "tools": programs,
        "ocr": version("rapidocr-onnxruntime"),
        "speech": "SenseVoiceSmall" if cfg.asr_ready else "not installed; speech evidence unavailable",
        "langgraph": version("langgraph"),
        "llm_configured": bool(cfg.llm_base),
        "scan": cfg.scan_strategy,
        "worker": cfg.worker,
        "four_eyes": cfg.four_eyes,
        "free_mib": shutil.disk_usage(cfg.data).free // 1048576,
    }


if __name__ == "__main__":
    print(json.dumps(check(Settings()), indent=2))
