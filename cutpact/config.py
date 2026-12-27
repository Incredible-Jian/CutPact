"""Runtime configuration. No outbound model is enabled by default."""

import os
import shutil
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class Settings:
    data: Path = field(default_factory=lambda: Path(os.getenv("CUTPACT_DATA", ROOT / ".data")).resolve())
    models: Path = field(default_factory=lambda: Path(os.getenv("CUTPACT_MODELS", ROOT / "models")).resolve())
    max_bytes: int = 250 * 1024 * 1024
    max_seconds: int = 180
    max_pixels: int = 3840 * 2160
    max_frames: int = 180 * 60
    scan_strategy: str = field(default_factory=lambda: os.getenv("CUTPACT_SCAN", "precise"))
    worker: bool = field(default_factory=lambda: os.getenv("CUTPACT_WORKER", "1") == "1")
    secure: bool = field(default_factory=lambda: os.getenv("CUTPACT_SECURE_COOKIE", "0") == "1")
    public_origin: str = field(default_factory=lambda: os.getenv("CUTPACT_PUBLIC_ORIGIN", "").rstrip("/"))
    hostnames: str = field(default_factory=lambda: os.getenv("CUTPACT_HOSTS", "localhost,127.0.0.1"))
    llm_base: str = field(default_factory=lambda: os.getenv("CUTPACT_LLM_BASE", "").rstrip("/"))
    llm_model: str = field(default_factory=lambda: os.getenv("CUTPACT_LLM_MODEL", "local"))
    llm_key: str = field(default_factory=lambda: os.getenv("CUTPACT_LLM_KEY", ""), repr=False)
    four_eyes: bool = field(default_factory=lambda: os.getenv("CUTPACT_FOUR_EYES", "0") == "1")
    ffmpeg: str = field(default_factory=lambda: shutil.which("ffmpeg") or "ffmpeg")
    ffprobe: str = field(default_factory=lambda: shutil.which("ffprobe") or "ffprobe")
    static: Path = ROOT / "web" / "dist"
    max_storage: int = field(default_factory=lambda: int(os.getenv("CUTPACT_WORKSPACE_MIB", "2048")) * 1048576)

    @property
    def db(self):
        return self.data / "cutpact.sqlite3"

    @property
    def asr_ready(self):
        return all((self.models / "sensevoice" / name).is_file() for name in ("tokens.txt", "model.int8.onnx"))

    def init(self):
        if self.scan_strategy not in {"adaptive", "precise"}:
            raise ValueError("CUTPACT_SCAN must be precise or adaptive")
        for folder in (self.data, self.data / "media", self.data / "jobs", self.data / "incoming"):
            folder.mkdir(parents=True, exist_ok=True)
