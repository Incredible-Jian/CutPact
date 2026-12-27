"""Offline snapshot for a trusted local operator. Restore to a *new* directory only.

Stop all writers first. The snapshot includes confidential footage, password hashes
and reports. It is not encrypted or signed. Never restore an untrusted snapshot.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

from cutpact.config import Settings
from cutpact.db import connect, dump, verify_audit
from cutpact.proof import validate_supplement

INDEX = "cutpact-snapshot.json"
DATABASE = "cutpact.sqlite3"
V1 = 1


def checksum(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def regular(root, rel):
    p = root
    for name in rel.split("/"):
        p = p / name
        if p.is_symlink() or p.is_junction():
            raise ValueError("Snapshot files must not use links")
    if not p.is_file() or not p.resolve().is_relative_to(root.resolve()):
        raise ValueError(f"Expected a regular file: {rel}")
    return p


def inventory(db):
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA trusted_schema = OFF")
    schema = db.execute("PRAGMA user_version").fetchone()[0]
    if schema not in (1, 2):
        raise ValueError("Unsupported data schema")
    if (
        db.execute("PRAGMA integrity_check").fetchone()[0] != "ok"
        or db.execute("PRAGMA foreign_key_check").fetchone()
    ):
        raise ValueError("SQLite integrity check failed")
    if db.execute("SELECT 1 FROM versions WHERE state IN ('queued','running') LIMIT 1").fetchone():
        raise ValueError("Finish or cancel queued/running jobs before creating a snapshot")
    for (ws,) in db.execute("SELECT id FROM workspaces"):
        if not verify_audit(db, ws)["valid"]:
            raise ValueError("Invalid audit chain")
    files = {DATABASE: None}
    for v in db.execute(
        "SELECT v.* FROM versions v JOIN projects p ON p.id=v.pid WHERE p.removed=0 ORDER BY v.id"
    ):
        uid, ext = v["id"], v["ext"]
        if not re.fullmatch("[0-9a-f]{32}", uid) or ext not in {".mp4", ".m4v", ".mov", ".webm"}:
            raise ValueError("Malformed media reference")
        files[f"media/{uid}{ext}"] = v["sha256"]
        if v["state"] != "done":
            continue
        if not re.fullmatch("[0-9a-f]{32}", v["lease"] or ""):
            raise ValueError("Malformed analysis reference")
        folder = f"jobs/{uid}/{v['lease']}/"
        files[folder + "proxy.mp4"] = None
        report = json.loads(v["report"])
        material = dump({k: report[k] for k in ("rules", "findings", "evidence")}).encode()
        if (
            hashlib.sha256(material).hexdigest() != report["evidence_digest"]
            or report["source_sha256"] != v["sha256"]
        ):
            raise ValueError("Inconsistent report")
        if schema == 2:
            for image in db.execute("SELECT * FROM supplements WHERE vid=?", (uid,)):
                record = json.loads(image["record"])
                if any(record[k] != image[k] for k in ("vid", "id", "rule_id", "frame")):
                    raise ValueError("Mismatched supplemental records")
                validate_supplement(record, image["jpeg"], report, uid)
        for evidence in report["evidence"].values():
            frame = evidence.get("frame")
            if frame:
                if not re.fullmatch(r"f[0-9]{5}\.jpg", frame):
                    raise ValueError("Malformed frame reference")
                files[folder + frame] = None
    return files


def require_separate(source: Path, target: Path):
    source, target = source.resolve(), target.resolve()
    if target.exists() or source.is_relative_to(target) or target.is_relative_to(source):
        raise ValueError("Choose a new directory outside the source")
    target.parent.mkdir(parents=True, exist_ok=True)


def check(folder: Path):
    root = folder.resolve()
    manifest = json.loads(regular(root, INDEX).read_text("utf-8"))
    if manifest.get("schema") != V1:
        raise ValueError("Unsupported snapshot version")
    database = regular(root, DATABASE)
    recorded = manifest["files"]
    if checksum(database) != recorded.get(DATABASE):
        raise ValueError("Database digest mismatch")
    with closing(sqlite3.connect(database.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        expected = inventory(db)
        if any(
            db.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone()
            for table in ("sessions", "worker_heartbeats", "logins")
        ):
            raise ValueError("Transient records in snapshot")
    if expected.keys() != recorded.keys():
        raise ValueError("Snapshot file inventory is inconsistent")
    for name, source_digest in expected.items():
        actual = checksum(regular(root, name))
        if actual != recorded[name] or (source_digest and source_digest != actual):
            raise ValueError(f"Digest mismatch: {name}")
    return recorded


def create(cfg: Settings, target: Path):
    target = target.resolve()
    require_separate(cfg.data, target)
    if not cfg.db.is_file():
        raise ValueError("No source database")
    with tempfile.TemporaryDirectory(dir=target.parent) as td:
        stage = Path(td) / "snapshot"
        stage.mkdir(mode=0o700)
        with connect(cfg, True) as locked:
            files = inventory(locked)
            # The write transaction prevents new revisions or deletes while we copy referenced files.
            with (
                closing(sqlite3.connect(cfg.db.as_uri() + "?mode=ro", uri=True)) as src,
                closing(sqlite3.connect(stage / DATABASE)) as dst,
            ):
                src.backup(dst)
                dst.execute("PRAGMA journal_mode=DELETE")
                dst.execute("PRAGMA secure_delete=ON")
                dst.executescript("DELETE FROM sessions; DELETE FROM logins; DELETE FROM worker_heartbeats;")
                dst.execute("VACUUM")
            for name in files:
                if name != DATABASE:
                    (stage / name).parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(regular(cfg.data, name), stage / name)
        digests = {name: checksum(stage / name) for name in files}
        (stage / INDEX).write_text(dump({"schema": V1, "files": digests}) + "\n", encoding="utf-8")
        check(stage)
        if target.exists():
            raise ValueError("Destination already exists")
        stage.rename(target)
    return len(digests)


def restore(source: Path, target: Path):
    target = target.resolve()
    require_separate(source, target)
    recorded = check(source)
    with tempfile.TemporaryDirectory(dir=target.parent) as td:
        stage = Path(td) / "restore"
        stage.mkdir(mode=0o700)
        for name, digest in recorded.items():
            (stage / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(regular(source, name), stage / name)
            if checksum(stage / name) != digest:
                raise ValueError("Restored file differs")
        for name in ["incoming", "jobs", "media"]:
            (stage / name).mkdir(exist_ok=True)
        if target.exists():
            raise ValueError("Destination already exists")
        stage.rename(target)
    return len(recorded)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    cmds = parser.add_subparsers(dest="action", required=True)
    cmds.add_parser("create").add_argument("destination", type=Path)
    cmds.add_parser("check").add_argument("snapshot", type=Path)
    res = cmds.add_parser("restore")
    res.add_argument("snapshot", type=Path)
    res.add_argument("destination", type=Path)
    args = parser.parse_args()
    if args.action == "create":
        count = create(Settings(), args.destination)
    elif args.action == "check":
        count = len(check(args.snapshot))
    else:
        count = restore(args.snapshot, args.destination)
    print(json.dumps({"action": args.action, "verified_files": count}))


if __name__ == "__main__":
    main()
