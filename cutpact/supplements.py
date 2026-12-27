"""Reviewer-driven reinspection. Preserve machine evidence and keep extras under a separate budget."""

from __future__ import annotations

import hashlib
import json
import threading

from fastapi import HTTPException

from . import media
from .db import audit, connect, decisions, dump, get_cut, ident, now, require_revision
from .proof import fingerprint
from .schema import Rule
from .verdict import bounds
from .worker import folder_for

LIMIT = 12
SLOT = threading.BoundedSemaphore(1)


def records(db, vid):
    return [
        json.loads(r[0])
        for r in db.execute("SELECT record FROM supplements WHERE vid=? ORDER BY rowid", (vid,))
    ]


def photos(db, vid):
    return {row[0]: row[1] for row in db.execute("SELECT id,jpeg FROM supplements WHERE vid=?", (vid,))}


def eligible(db, actor, vid, data):
    if not db.execute(
        "SELECT 1 FROM members JOIN users ON members.uid=users.id WHERE members.ws=? AND members.uid=? "
        "AND members.role IN ('owner','reviewer') AND users.disabled=0",
        (actor.ws, actor.id),
    ).fetchone():
        raise HTTPException(403, "没有补查权限。")
    item = get_cut(db, actor.ws, vid)
    require_revision(item, data.revision)
    report = json.loads(item["report"])
    rule = report["rules"].get(data.rule_id)
    if not rule:
        raise HTTPException(404, "不存在这项要求。")
    if rule["channel"] not in {"screen", "either", "both", "human"}:
        raise HTTPException(422, "请选择涉及画面或人工判断的要求。")
    meta = report["meta"]
    if data.frame / media.FPS >= meta["duration"] or data.frame >= meta.get("proxy_frames", 4320):
        raise HTTPException(422, "该帧超出代理视频范围。")
    if db.execute(
        "SELECT 1 FROM supplements WHERE vid=? AND rule_id=? AND frame=?",
        (vid, data.rule_id, data.frame),
    ).fetchone():
        raise HTTPException(409, "这条要求已补查过该帧，可直接查看记录。")
    if db.execute("SELECT COUNT(*) FROM supplements WHERE vid=?", (vid,)).fetchone()[0] >= LIMIT:
        raise HTTPException(409, f"每版最多补查 {LIMIT} 帧，请结合原片完成复核。")
    return item, report, Rule.model_validate({k: v for k, v in rule.items() if k != "label"})


def supplement(cfg, actor, vid, data):
    with connect(cfg) as db:
        item, report, rule = eligible(db, actor, vid, data)
    if not SLOT.acquire(blocking=False):
        raise HTTPException(429, "正在补查另一帧，请稍后再试。")
    try:
        # Never hold a database transaction during decoding or inference.
        with media.capture(folder_for(cfg, item) / "proxy.mp4") as cap:
            frame, at = media.grab(cap, data.frame / media.FPS)
        results = media.ocr_frame(frame, at, f"f{data.frame:05}.jpg")
        jpeg = media.jpeg_bytes(frame)
    except media.MediaError as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        SLOT.release()
    a, b = bounds(rule, report["meta"]["duration"])
    with connect(cfg, True) as db:
        # Approval, a competing write, removal or a switch in access while computing must win.
        current, _, _ = eligible(db, actor, vid, data)
        if current["lease"] != item["lease"]:
            raise HTTPException(409, "初检任务已经变化，请刷新后重试。")
        old = decisions(db, vid).get(data.rule_id)
        prior = old if old and old["resolution"] in {"confirmed", "waived"} else None
        record = {
            "id": ident(),
            "vid": vid,
            "rule_id": data.rule_id,
            "actor": actor.username,
            "at": now(),
            "frame": data.frame,
            "time": round(at, 3),
            "source_sha256": item["sha256"],
            "initial_digest": report["evidence_digest"],
            "image_sha256": hashlib.sha256(jpeg).hexdigest(),
            "was_sampled": any(round(t * media.FPS) == data.frame for t in report["coverage"]["used"]),
            "in_window": a <= at < b,
            "lines": [{"text": e.text, "score": e.score, "box": e.box} for e in results],
            "method": "PP-OCRv4",
            "note": data.note,
            "superseded": prior,
        }
        record["digest"] = fingerprint(record)
        db.execute(
            "INSERT INTO supplements(id,vid,rule_id,frame,record,jpeg) VALUES(?,?,?,?,?,?)",
            (record["id"], vid, data.rule_id, data.frame, dump(record), jpeg),
        )
        if prior:
            db.execute("DELETE FROM decisions WHERE vid=? AND rule_id=?", (vid, data.rule_id))
        db.execute("UPDATE versions SET revision=revision+1,updated=? WHERE id=?", (now(), vid))
        audit(
            db,
            actor.ws,
            actor.username,
            "evidence.supplement",
            vid,
            {
                "rule": data.rule_id,
                "frame": data.frame,
                "digest": record["digest"],
                "revision": data.revision + 1,
                "reopened": bool(prior),
            },
        )
    return {"supplement": record, "revision": data.revision + 1}
