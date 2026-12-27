"""SQLite is the durable queue, not a cache. Writes serialize through BEGIN IMMEDIATE."""

from __future__ import annotations

import hashlib
import json
import secrets
import sqlite3
import time
import uuid
from contextlib import contextmanager
from pathlib import Path

from fastapi import HTTPException

from .config import Settings


def ident():
    return uuid.uuid4().hex


def now():
    return int(time.time())


def dump(data):
    return json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def digest(data: str):
    return hashlib.sha256(data.encode()).hexdigest()


def token():
    return secrets.token_urlsafe(36)


@contextmanager
def connect(cfg: Settings, write=False):
    db = sqlite3.connect(cfg.db, timeout=10, isolation_level=None)
    db.row_factory = sqlite3.Row
    try:
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA busy_timeout=10000")
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db
        db.commit()
    except BaseException:
        db.rollback()
        raise
    finally:
        db.close()


def initialize(cfg: Settings):
    cfg.init()
    with connect(cfg) as db:
        db.commit()
        db.execute("PRAGMA journal_mode=WAL")
        version = db.execute("PRAGMA user_version").fetchone()[0]
        if version > 1:
            raise RuntimeError("This data directory requires a newer CutPact release.")
        db.executescript(Path(__file__).with_name("schema.sql").read_text("utf-8"))


def audit(db, ws, actor, action, item="", detail=None):
    """Chain event records within a workspace. Detect changes, do not claim external notarization."""
    last = db.execute("SELECT hash FROM audit WHERE ws=? ORDER BY seq DESC LIMIT 1", (ws,)).fetchone()
    prev = last["hash"] if last else "0" * 64
    fields = [ws, actor, action, item, dump(detail or {}), now(), prev]
    db.execute(
        "INSERT INTO audit(ws,actor,action,item,detail,at,prev_hash,hash) VALUES (?,?,?,?,?,?,?,?)",
        (*fields, digest(dump(fields))),
    )


def verify_audit(db, ws):
    last = "0" * 64
    n = 0
    for row in db.execute("SELECT * FROM audit WHERE ws=? ORDER BY seq", (ws,)):
        fields = [row[k] for k in ("ws", "actor", "action", "item", "detail", "at", "prev_hash")]
        if row["prev_hash"] != last or digest(dump(fields)) != row["hash"]:
            return {"valid": False, "checked": n, "broken_at": row["seq"]}
        last = row["hash"]
        n += 1
    return {"valid": True, "checked": n, "head": last}


def get_project(db, ws, pid):
    project = db.execute("SELECT * FROM projects WHERE id=? AND ws=? AND removed=0", (pid, ws)).fetchone()
    if not project:
        raise HTTPException(404, "找不到这个项目。")
    return project


def get_cut(db, ws, vid):
    item = db.execute(
        "SELECT v.* FROM versions v JOIN projects p ON p.id=v.pid WHERE v.id=? AND p.ws=? AND p.removed=0",
        (vid, ws),
    ).fetchone()
    if not item:
        raise HTTPException(404, "找不到这个版本。")
    return item


def public_cut(row):
    return {
        k: row[k]
        for k in (
            "id",
            "pid",
            "n",
            "filename",
            "state",
            "progress",
            "stage",
            "error",
            "created",
            "updated",
            "author",
            "revision",
            "status",
            "review_note",
            "reviewer",
            "sha256",
            "size",
            "attempts",
            "parent",
        )
    }


def decisions(db, vid):
    return {
        r["rule_id"]: dict(r)
        for r in db.execute("SELECT rule_id,resolution,note,actor,at FROM decisions WHERE vid=?", (vid,))
    }


def require_revision(row, revision):
    if row["state"] != "done" or row["status"] != "open":
        raise HTTPException(409, "此版本尚未完成分析或已结案。")
    if revision != row["revision"]:
        raise HTTPException(409, "审阅已由其他人更新，请刷新后再试。")
