"""Single-machine worker with expiring claims, idempotent CAS publication and durable checkpoints."""

from __future__ import annotations

import json
import logging
import shutil
import signal
import threading
import time

from .agent import ReviewAgent
from .config import Settings
from .db import audit, connect, dump, ident, initialize, now
from .media import MediaError, normalize, probe
from .schema import Contract
from .verdict import compare

log = logging.getLogger("cutpact.worker")
LEASE = 100
MAX_ATTEMPTS = 3


class LostLease(Exception):
    pass


def claim(cfg):
    with connect(cfg, True) as db:
        stale = db.execute(
            "SELECT v.id,p.ws FROM versions v JOIN projects p ON v.pid=p.id "
            "WHERE state='running' AND lease_until<? AND attempts>=?",
            (now(), MAX_ATTEMPTS),
        ).fetchall()
        for row in stale:
            db.execute(
                "UPDATE versions SET state='failed',stage='任务中断',error='多次中断，请手动重试。',"
                "lease=NULL,updated=? WHERE id=?",
                (now(), row["id"]),
            )
            audit(db, row["ws"], "worker", "job.exhausted", row["id"])
        row = db.execute(
            """SELECT v.*,p.ws,p.contract FROM versions v JOIN projects p ON p.id=v.pid
            WHERE p.removed=0 AND (v.state='queued' OR (v.state='running' AND v.lease_until<?))
            ORDER BY v.created,v.rowid LIMIT 1""",
            (now(),),
        ).fetchone()
        if not row:
            return None
        task = dict(row)
        lease = ident()
        db.execute(
            "UPDATE versions SET state='running',lease=?,lease_until=?,attempts=attempts+1,updated=?,"
            "stage='正在准备',error='' WHERE id=?",
            (lease, now() + LEASE, now(), row["id"]),
        )
        audit(db, row["ws"], "worker", "job.claim", row["id"], {"attempt": row["attempts"] + 1})
        return {**task, "prior_lease": row["lease"], "lease": lease}


def folder_for(cfg, version):
    return cfg.data / "jobs" / version["id"] / version["lease"]


def raw_path(cfg, v):
    return cfg.data / "media" / (v["id"] + v["ext"])


def execute_task(cfg, task, stop=None, worker_id=None):
    vid, lease, ws = task["id"], task["lease"], task["ws"]
    last = 0.0
    previous_text = ""
    heartbeat_at = None

    def progress(pct, text, force=False):
        nonlocal last, previous_text, heartbeat_at
        if stop and stop.is_set():
            raise LostLease
        if not force and (
            time.monotonic() - last < 0.3 or (text == previous_text and time.monotonic() - last < 1)
        ):
            return
        with connect(cfg, True) as db:
            cur = db.execute(
                "UPDATE versions SET progress=?,stage=?,lease_until=?,updated=? WHERE id=? AND "
                "lease=? AND state='running'",
                (pct, text, now() + LEASE, now(), vid, lease),
            )
            if not cur.rowcount:
                raise LostLease
            if worker_id and (heartbeat_at is None or time.monotonic() - heartbeat_at >= 15):
                db.execute("INSERT OR REPLACE INTO worker_heartbeats VALUES(?,?)", (worker_id, now()))
                heartbeat_at = time.monotonic()
        last = time.monotonic()
        previous_text = text

    folder = folder_for(cfg, task)
    try:
        progress(2, "正在生成审阅代理", True)
        folder.mkdir(parents=True, exist_ok=True)
        # Only copy complete, atomically-published checkpoints belonging to this same immutable upload.
        if task.get("prior_lease"):
            old = folder.parent / task["prior_lease"]
            if old.is_dir():
                for src in old.iterdir():
                    if src.is_file() and (src.suffix in {".json", ".jpg"} or src.name == "proxy.mp4"):
                        shutil.copyfile(src, folder / src.name)
        proxy = folder / "proxy.mp4"
        meta = json.loads(task["meta"])
        if not proxy.exists():
            count = normalize(raw_path(cfg, task), proxy, meta, cfg, lambda: progress(4, "正在转码"))
        else:
            count = probe(proxy, cfg)["frames"]
        meta["proxy_frames"] = count
        contract = Contract.model_validate_json(task["contract"])
        report = ReviewAgent(cfg, contract, proxy, folder, meta, progress).run()
        progress(97, "对照上一版，保存证据", True)
        with connect(cfg, True) as db:
            before = None
            if task["parent"]:
                prev = db.execute(
                    "SELECT report FROM versions WHERE id=? AND pid=? AND state='done'",
                    (task["parent"], task["pid"]),
                ).fetchone()
                if prev:
                    before = json.loads(prev["report"])
            report["comparison"] = compare(before, report) if before else None
            report["source_sha256"] = task["sha256"]
            cur = db.execute(
                "UPDATE versions SET state='done',stage='等待复核',report=?,progress=100,updated=?,"
                "lease_until=0 WHERE id=? AND state='running' AND lease=?",
                (dump(report), now(), vid, lease),
            )
            if not cur.rowcount:
                raise LostLease
            audit(
                db,
                ws,
                "worker",
                "job.complete",
                vid,
                {
                    "evidence": report["evidence_digest"],
                    "elapsed_ms": report["elapsed_ms"],
                    "ocr_calls": len(report["coverage"]["used"]),
                },
            )
        for child in folder.parent.iterdir():
            if child != folder and child.is_dir() and len(child.name) == 32:
                shutil.rmtree(child, ignore_errors=True)
    except LostLease:
        with connect(cfg, True) as db:
            db.execute(
                "UPDATE versions SET lease_until=0,stage='等待恢复' WHERE id=? AND state='running' AND lease=?",
                (vid, lease),
            )
    except Exception as exc:
        log.exception("Review failed for %s", vid)
        reason = str(exc) if isinstance(exc, MediaError) else "处理失败，请检查媒体工具与本机模型后重试。"
        with connect(cfg, True) as db:
            updated = db.execute(
                "UPDATE versions SET state='failed',stage='分析失败',error=?,updated=?,lease_until=0 "
                "WHERE id=? AND state='running' AND lease=?",
                (reason, now(), vid, lease),
            )
            if updated.rowcount:
                audit(db, ws, "worker", "job.failed", vid, {"cause": type(exc).__name__})


def housekeeping(cfg, worker_id):
    with connect(cfg, True) as db:
        db.execute("DELETE FROM worker_heartbeats WHERE ts<?", (now() - 300,))
        db.execute("INSERT OR REPLACE INTO worker_heartbeats VALUES(?,?)", (worker_id, now()))
        db.execute("DELETE FROM sessions WHERE expires<=?", (now(),))
        ids = db.execute(
            "SELECT v.id,v.ext FROM versions v JOIN projects p ON p.id=v.pid WHERE p.removed=1"
        ).fetchall()
    for v in ids:
        try:
            raw_path(cfg, v).unlink(missing_ok=True)
        except OSError:
            continue
        shutil.rmtree(cfg.data / "jobs" / v["id"], ignore_errors=True)
    for path in (cfg.data / "incoming").glob("*"):
        if path.stat().st_mtime < now() - 86400:
            path.unlink(missing_ok=True)


def loop(cfg, stop):
    last = 0
    name = ident()
    while not stop.is_set():
        try:
            if time.monotonic() - last > 15:
                housekeeping(cfg, name)
                last = time.monotonic()
            job = claim(cfg)
            if job:
                execute_task(cfg, job, stop, worker_id=name)
            else:
                stop.wait(0.75)
        except Exception:
            log.exception("Worker recovered from unexpected failure")
            stop.wait(2)


if __name__ == "__main__":
    settings = Settings()
    initialize(settings)
    stopping = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stopping.set())
    signal.signal(signal.SIGINT, lambda *_: stopping.set())
    loop(settings, stopping)
