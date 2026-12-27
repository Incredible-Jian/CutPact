"""CutPact local launcher. Only installs into the project's own .runtime directory."""

from __future__ import annotations

import argparse
import hashlib
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import venv
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / ".runtime"
PY = RUNTIME / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def run(cmd):
    subprocess.run([str(a) for a in cmd], cwd=ROOT, check=True)


def wait_and_open(url):
    for _ in range(100):
        try:
            with urllib.request.urlopen(url + "/api/health", timeout=2) as response:
                if response.status == 200:
                    webbrowser.open_new_tab(url)
                    return
        except OSError:
            time.sleep(0.5)


def main():
    parser = argparse.ArgumentParser(description="CutPact self-hosted studio")
    parser.add_argument(
        "--speech", action="store_true", help="Install the optional verified SenseVoiceSmall checkpoint"
    )
    parser.add_argument(
        "--prepare", action="store_true", help="Check or prepare the runtime without starting a server"
    )
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    if sys.version_info[:2] not in {(3, 12), (3, 13)}:
        raise SystemExit("Please use 64-bit Python 3.12 or 3.13.")
    if not all(shutil.which(tool) for tool in ["ffmpeg", "ffprobe"]):
        raise SystemExit("Install FFmpeg with ffprobe and add both to PATH, then reopen the terminal.")
    if not (ROOT / "web/dist/index.html").is_file():
        npm = shutil.which("npm")
        if not npm:
            raise SystemExit("Source checkout: install Node.js 22 or use the prebuilt CutPact release.")
        run([npm, "--prefix", "web", "ci"])
        run([npm, "--prefix", "web", "run", "build"])
    lock = ROOT / "requirements.txt"
    fingerprint = hashlib.sha256(lock.read_bytes()).hexdigest()
    marker = RUNTIME / "cutpact.lock"
    if not PY.exists():
        print("Preparing a private Python environment...", flush=True)
        venv.EnvBuilder(with_pip=True).create(RUNTIME)
    if not marker.is_file() or marker.read_text("ascii") != fingerprint:
        run([PY, "-m", "pip", "install", "--disable-pip-version-check", "--only-binary=:all:", "-r", lock])
        run([PY, "-m", "pip", "check"])
        marker.write_text(fingerprint, "ascii")
    models = Path(os.getenv("CUTPACT_MODELS", ROOT / "models")).resolve()
    ready = all((models / "sensevoice" / f).is_file() for f in ["model.int8.onnx", "tokens.txt"])
    if args.speech and not ready:
        run([PY, "-m", "scripts.fetch_asr", "--dest", models / "sensevoice"])
    run([PY, "-m", "scripts.doctor"])
    if args.prepare:
        return
    host = os.getenv("CUTPACT_BIND", "127.0.0.1")
    port = int(os.getenv("CUTPACT_PORT", "8793"))
    if host not in {"127.0.0.1", "localhost"}:
        raise SystemExit(
            "For non-loopback deployment, follow docs/OPERATIONS.md and use python -m cutpact directly."
        )
    with socket.socket() as sock:
        try:
            sock.bind((host, port))
        except OSError as e:
            raise SystemExit(
                f"Port {port} unavailable. Close the previous process or change CUTPACT_PORT."
            ) from e
    url = f"http://{host}:{port}"
    print("Starting CutPact at", url, flush=True)
    if not args.no_browser:
        threading.Thread(target=wait_and_open, args=(url,), daemon=True).start()
    run([PY, "-m", "cutpact"])


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except subprocess.CalledProcessError as exc:
        raise SystemExit(
            f"Preparation or server exited with code {exc.returncode}. See the preceding diagnostic."
        )
