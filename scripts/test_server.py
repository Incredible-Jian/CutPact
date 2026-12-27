"""Isolated, disposable same-origin web server for browser tests."""

import os
import tempfile
from dataclasses import replace
from pathlib import Path

import uvicorn

from cutpact.app import create_app
from cutpact.config import Settings

if __name__ == "__main__":
    os.environ.pop("CUTPACT_SETUP_CODE", None)
    with tempfile.TemporaryDirectory(prefix="cutpact-check-") as tmp:
        cfg = replace(
            Settings(),
            data=Path(tmp),
            worker=True,
            secure=False,
            four_eyes=False,
            hostnames="127.0.0.1,localhost",
            llm_base="",
            llm_key="",
            scan_strategy="precise",
        )
        uvicorn.run(create_app(cfg), host="127.0.0.1", port=18937, access_log=False, proxy_headers=False)
