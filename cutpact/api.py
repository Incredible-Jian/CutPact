"""Workspace-scoped delivery, review and export API."""

import hashlib
import json
import re
import shutil

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse

from . import supplements
from .auth import Actor, judge, owner, require, writer
from .brief import compile_brief
from .db import (
    audit,
    connect,
    decisions,
    dump,
    get_cut,
    get_project,
    ident,
    now,
    public_cut,
    require_revision,
    verify_audit,
)
from .media import MediaError, probe
from .reports import bundle, edit_track, marker_csv
from .schema import Brief, Close, Contract, Decision, FrameRequest
from .worker import folder_for, raw_path

router = APIRouter()


@router.post("/compile")
def compile_requirements(data: Brief, request: Request, actor: Actor = Depends(writer)):
    cfg = request.app.state.cfg
    try:
        result = compile_brief(data.text, cfg, data.use_model)
    except ValueError as err:
        raise HTTPException(422, str(err))
    with connect(cfg, True) as db:
        audit(
            db,
            actor.ws,
            actor.username,
            "brief.compiled",
            detail={"mode": result["mode"], "rules": len(result["rules"])},
        )
    return result


@router.get("/projects")
def projects(request: Request, actor: Actor = Depends(require)):
    with connect(request.app.state.cfg) as db:
        result = []
        for p in db.execute(
            "SELECT id,name,contract,created FROM projects WHERE ws=? AND removed=0 "
            "ORDER BY created DESC,rowid DESC",
            (actor.ws,),
        ):
            versions = [
                public_cut(v)
                for v in db.execute("SELECT * FROM versions WHERE pid=? ORDER BY n DESC", (p["id"],))
            ]
            result.append({**dict(p), "contract": json.loads(p["contract"]), "versions": versions})
    return result


@router.post("/projects", status_code=201)
def new_project(contract: Contract, request: Request, actor: Actor = Depends(writer)):
    pid = ident()
    with connect(request.app.state.cfg, True) as db:
        db.execute(
            "INSERT INTO projects(id,ws,name,contract,created) VALUES(?,?,?,?,?)",
            (pid, actor.ws, contract.name, contract.model_dump_json(), now()),
        )
        audit(db, actor.ws, actor.username, "project.created", pid, {"requirements": len(contract.rules)})
    return {"id": pid}


@router.delete("/projects/{pid}")
def remove_project(pid: str, request: Request, actor: Actor = Depends(owner)):
    cfg = request.app.state.cfg
    with connect(cfg, True) as db:
        get_project(db, actor.ws, pid)
        items = db.execute("SELECT id,ext,state FROM versions WHERE pid=?", (pid,)).fetchall()
        if any(v["state"] in {"queued", "running"} for v in items):
            raise HTTPException(409, "请先取消正在处理的任务，再删除项目。")
        db.execute("UPDATE projects SET removed=1,name='',contract='{}' WHERE id=?", (pid,))
        db.execute("DELETE FROM decisions WHERE vid IN (SELECT id FROM versions WHERE pid=?)", (pid,))
        db.execute("DELETE FROM supplements WHERE vid IN (SELECT id FROM versions WHERE pid=?)", (pid,))
        db.execute("UPDATE versions SET filename='',report=NULL,review_note='',error='' WHERE pid=?", (pid,))
        audit(db, actor.ws, actor.username, "project.deleted", pid, {"count": len(items)})
    for item in items:
        try:
            raw_path(cfg, item).unlink(missing_ok=True)
        except OSError:
            pass
        shutil.rmtree(cfg.data / "jobs" / item["id"], ignore_errors=True)
    return {"removed": True}


def check_capacity(db, cfg, ws, size):
    stored, active = db.execute(
        """SELECT COALESCE(SUM(v.size),0),COALESCE(SUM(CASE WHEN
        state IN ('queued','running') THEN 1 ELSE 0 END),0) FROM versions v
        JOIN projects p ON p.id=v.pid WHERE p.ws=? AND p.removed=0""",
        (ws,),
    ).fetchone()
    if stored + size > cfg.max_storage:
        raise HTTPException(413, "已超出工作区的原片容量配额。")
    if active >= 8:
        raise HTTPException(429, "本工作区待处理任务已满，请稍后再试。")
    if shutil.disk_usage(cfg.data).free < 512 * 1024**2:
        raise HTTPException(507, "数据磁盘可用空间不足 512 MiB。")


@router.post("/projects/{pid}/versions", status_code=202)
def upload(
    pid: str,
    file: UploadFile,
    request: Request,
    actor: Actor = Depends(writer),
    idempotency_key: str | None = Header(default=None, max_length=100),
):
    cfg = request.app.state.cfg
    with connect(cfg) as db:
        get_project(db, actor.ws, pid)
    name = re.split(r"[/\\]", file.filename or "video.mp4")[-1][:160]
    ext = ("." + name.rsplit(".", 1)[-1].lower()) if "." in name else ""
    if ext not in {".mp4", ".m4v", ".mov", ".webm"}:
        raise HTTPException(415, "只接受 MP4、MOV、M4V、WebM。")
    vid = ident()
    key = idempotency_key or vid
    temp = cfg.data / "incoming" / (vid + ext)
    target = cfg.data / "media" / (vid + ext)
    sha = hashlib.sha256()
    size = 0
    installed = False
    try:
        with temp.open("xb") as output:
            while chunk := file.file.read(1024 * 1024):
                size += len(chunk)
                if size > cfg.max_bytes:
                    raise HTTPException(413, "原片超过上传大小限制。")
                sha.update(chunk)
                output.write(chunk)
        meta = probe(temp, cfg)
        with connect(cfg, True) as db:
            get_project(db, actor.ws, pid)
            duplicate = db.execute(
                "SELECT * FROM versions WHERE pid=? AND request_key=?", (pid, key)
            ).fetchone()
            if duplicate:
                if sha.hexdigest() != duplicate["sha256"]:
                    raise HTTPException(409, "同一提交编号不能用于不同的素材。")
                return public_cut(duplicate)
            check_capacity(db, cfg, actor.ws, size)
            if db.execute(
                "SELECT 1 FROM versions WHERE pid=? AND state IN ('running','queued')", (pid,)
            ).fetchone():
                raise HTTPException(409, "此项目仍有版本处理中，请等待或先取消。")
            parent = db.execute(
                "SELECT id FROM versions WHERE pid=? AND state='done' ORDER BY n DESC LIMIT 1", (pid,)
            ).fetchone()
            n = db.execute("SELECT COALESCE(MAX(n),0)+1 FROM versions WHERE pid=?", (pid,)).fetchone()[0]
            db.execute(
                """INSERT INTO versions(id,pid,n,author,filename,ext,sha256,size,meta,state,stage,created,
                    updated,parent,request_key) VALUES(?,?,?,?,?,?,?,?,?,'queued','已排队',?,?,?,?)""",
                (
                    vid,
                    pid,
                    n,
                    actor.username,
                    name,
                    ext,
                    sha.hexdigest(),
                    size,
                    dump(meta),
                    now(),
                    now(),
                    parent["id"] if parent else None,
                    key,
                ),
            )
            audit(db, actor.ws, actor.username, "version.queued", vid, {"sha256": sha.hexdigest(), "n": n})
            temp.replace(target)
            installed = True
            result = public_cut(get_cut(db, actor.ws, vid))
        return result
    except MediaError as err:
        raise HTTPException(422, str(err))
    except BaseException:
        if installed:
            target.unlink(missing_ok=True)
        raise
    finally:
        temp.unlink(missing_ok=True)


@router.get("/versions/{vid}")
def version(vid: str, request: Request, actor: Actor = Depends(require)):
    with connect(request.app.state.cfg) as db:
        item = get_cut(db, actor.ws, vid)
        return {
            **public_cut(item),
            "report": json.loads(item["report"]) if item["report"] else None,
            "decisions": decisions(db, vid),
            "supplements": supplements.records(db, vid),
        }


@router.post("/versions/{vid}/cancel")
def cancel(vid: str, request: Request, actor: Actor = Depends(writer)):
    with connect(request.app.state.cfg, True) as db:
        item = get_cut(db, actor.ws, vid)
        if item["state"] not in ("queued", "running"):
            raise HTTPException(409, "只可取消排队中或正在分析的版本。")
        db.execute("UPDATE versions SET state='canceled',stage='已取消',updated=? WHERE id=?", (now(), vid))
        audit(db, actor.ws, actor.username, "version.canceled", vid)
    return {"ok": True}


@router.post("/versions/{vid}/retry")
def retry(vid: str, request: Request, actor: Actor = Depends(writer)):
    cfg = request.app.state.cfg
    with connect(cfg, True) as db:
        item = get_cut(db, actor.ws, vid)
        if item["state"] not in ("failed", "canceled"):
            raise HTTPException(409, "仅失败和已取消版本可以重试。")
        if db.execute("SELECT 1 FROM versions WHERE pid=? AND n>?", (item["pid"], item["n"])).fetchone():
            raise HTTPException(409, "已有更新的版本，请把素材作为新版本提交。")
        check_capacity(db, cfg, actor.ws, 0)
        db.execute(
            "UPDATE versions SET state='queued',stage='等待恢复',progress=0,error='',attempts=0,updated=? "
            "WHERE id=?",
            (now(), vid),
        )
        audit(db, actor.ws, actor.username, "version.retry", vid)
    return {"ok": True}


@router.get("/versions/{vid}/files/{name}")
def file_response(vid: str, name: str, request: Request, actor: Actor = Depends(require)):
    if not re.fullmatch(r"proxy\.mp4|f\d{5}\.jpg", name):
        raise HTTPException(404, "找不到证据。")
    cfg = request.app.state.cfg
    with connect(cfg) as db:
        row = get_cut(db, actor.ws, vid)
        if row["state"] != "done":
            raise HTTPException(404, "分析未完成。")
        path = folder_for(cfg, row) / name
        if not path.is_file():
            raise HTTPException(404, "找不到证据。")
    return FileResponse(path, media_type="video/mp4" if name.endswith(".mp4") else "image/jpeg")


@router.post("/versions/{vid}/supplements", status_code=201)
def read_one_frame(vid: str, data: FrameRequest, request: Request, actor: Actor = Depends(judge)):
    return supplements.supplement(request.app.state.cfg, actor, vid, data)


@router.get("/versions/{vid}/supplements/{sid}/image")
def supplementary_image(vid: str, sid: str, request: Request, actor: Actor = Depends(require)):
    with connect(request.app.state.cfg) as db:
        get_cut(db, actor.ws, vid)
        image = db.execute("SELECT jpeg FROM supplements WHERE vid=? AND id=?", (vid, sid)).fetchone()
        if not image:
            raise HTTPException(404, "找不到补查证据。")
    return Response(image[0], media_type="image/jpeg")


@router.post("/versions/{vid}/decisions/{rid}")
def decide(vid: str, rid: str, data: Decision, request: Request, actor: Actor = Depends(judge)):
    cfg = request.app.state.cfg
    with connect(cfg, True) as db:
        item = get_cut(db, actor.ws, vid)
        require_revision(item, data.revision)
        report = json.loads(item["report"])
        if rid not in report["rules"]:
            raise HTTPException(404, "不存在这项要求。")
        state = next(f["status"] for f in report["findings"] if f["rule_id"] == rid)
        has_extra = db.execute("SELECT 1 FROM supplements WHERE vid=? AND rule_id=?", (vid, rid)).fetchone()
        if has_extra or data.resolution in ("waived", "fix") or state in {"manual", "uncertain", "conflict"}:
            if data.resolution != "reset" and len(data.note) < 2:
                raise HTTPException(422, "请留下可复核的理由。")
        if cfg.four_eyes and item["author"] == actor.username and data.resolution in {"confirmed", "waived"}:
            raise HTTPException(403, "双人复核开启，提交人不能自行确认或豁免。")
        if state == "conflict" and data.resolution == "confirmed":
            raise HTTPException(409, "冲突项需要退修，或明确填写豁免理由。")
        if data.resolution == "reset":
            db.execute("DELETE FROM decisions WHERE vid=? AND rule_id=?", (vid, rid))
        else:
            db.execute(
                "INSERT OR REPLACE INTO decisions VALUES(?,?,?,?,?,?)",
                (vid, rid, data.resolution, data.note, actor.username, now()),
            )
        db.execute("UPDATE versions SET revision=revision+1,updated=? WHERE id=?", (now(), vid))
        audit(
            db,
            actor.ws,
            actor.username,
            "decision." + data.resolution,
            vid,
            {"rule": rid, "revision": data.revision + 1},
        )
    return {"revision": data.revision + 1}


@router.post("/versions/{vid}/close")
def close(vid: str, data: Close, request: Request, actor: Actor = Depends(judge)):
    cfg = request.app.state.cfg
    with connect(cfg, True) as db:
        item = get_cut(db, actor.ws, vid)
        require_revision(item, data.revision)
        report = json.loads(item["report"])
        resolved = decisions(db, vid)
        if data.result == "approved":
            if cfg.four_eyes and item["author"] == actor.username:
                raise HTTPException(403, "已开启双人复核，需由另一位审核人批准。")
            extra_rules = {row[0] for row in db.execute("SELECT rule_id FROM supplements WHERE vid=?", (vid,))}
            missing = [
                k
                for k, r in report["rules"].items()
                if (
                    (r["severity"] == "blocking" or k in extra_rules)
                    and resolved.get(k, {}).get("resolution") not in ("confirmed", "waived")
                )
                or resolved.get(k, {}).get("resolution") == "fix"
            ]
            if missing:
                raise HTTPException(409, f"仍有 {len(missing)} 项待确认或要求退修。")
        db.execute(
            "UPDATE versions SET revision=revision+1,status=?,review_note=?,reviewer=?,updated=?,stage=? "
            "WHERE id=?",
            (
                data.result,
                data.note,
                actor.username,
                now(),
                "已批准" if data.result == "approved" else "已退回",
                vid,
            ),
        )
        audit(
            db,
            actor.ws,
            actor.username,
            "review." + data.result,
            vid,
            {"revision": data.revision + 1, "evidence": report["evidence_digest"]},
        )
    return {"status": data.result}


@router.get("/versions/{vid}/export/{fmt}")
def export(vid: str, fmt: str, request: Request, actor: Actor = Depends(require)):
    cfg = request.app.state.cfg
    with connect(cfg) as db:
        item = get_cut(db, actor.ws, vid)
        if item["state"] != "done" or fmt not in ("json", "csv", "zip", "srt"):
            raise HTTPException(409, "分析完成后可以导出 JSON、CSV、SRT 或 ZIP。")
        name = get_project(db, actor.ws, item["pid"])["name"]
        report = json.loads(item["report"])
        votes = decisions(db, vid)
        extra = supplements.records(db, vid)
        images = supplements.photos(db, vid) if fmt == "zip" else {}
    if fmt == "zip":
        body = bundle(name, public_cut(item), report, votes, folder_for(cfg, item), extra, images)
    elif fmt == "srt":
        body = edit_track(report, votes, extra)
    elif fmt == "csv":
        body = marker_csv(report, votes, extra)
    else:
        body = dump(
            {
                "project": name,
                "version": public_cut(item),
                "report": report,
                "decisions": votes,
                "supplements": extra,
            }
        ).encode()
    with connect(cfg, True) as db:
        audit(db, actor.ws, actor.username, "export." + fmt, vid)
    return Response(
        body,
        media_type={
            "json": "application/json",
            "csv": "text/csv",
            "zip": "application/zip",
            "srt": "application/x-subrip",
        }[fmt],
        headers={"Content-Disposition": f'attachment; filename="CutPact-{vid[:8]}-v{item["n"]}.{fmt}"'},
    )


@router.get("/audit")
def history(request: Request, actor: Actor = Depends(owner), before: int | None = None):
    with connect(request.app.state.cfg) as db:
        rows = db.execute(
            "SELECT * FROM audit WHERE ws=? AND seq<? ORDER BY seq DESC LIMIT 100",
            (actor.ws, before if before and before < 2**63 else 2**63 - 1),
        ).fetchall()
        return {
            "check": verify_audit(db, actor.ws),
            "events": [{**dict(r), "detail": json.loads(r["detail"])} for r in rows],
        }


@router.get("/stats")
def stats(request: Request, actor: Actor = Depends(require)):
    cfg = request.app.state.cfg
    with connect(cfg) as db:
        rows = db.execute(
            """SELECT state,COUNT(*) as n,SUM(size) as size FROM versions v JOIN projects p ON p.id=v.pid
                WHERE p.ws=? AND p.removed=0 GROUP BY state""",
            (actor.ws,),
        ).fetchall()
        active = db.execute("SELECT COUNT(*) FROM worker_heartbeats WHERE ts>?", (now() - 120,)).fetchone()[0]
        elapsed = db.execute(
            """SELECT json_extract(report,'$.elapsed_ms') FROM versions v JOIN projects p ON p.id=v.pid
             WHERE p.ws=? AND p.removed=0 AND v.state='done' ORDER BY v.created DESC LIMIT 100""",
            (actor.ws,),
        ).fetchall()
    durations = sorted(int(r[0]) for r in elapsed if r[0] is not None)
    return {
        "counts": {r["state"]: r["n"] for r in rows},
        "used": sum(r["size"] for r in rows),
        "quota": cfg.max_storage,
        "worker_count": active,
        "p95_ms": durations[(95 * len(durations) - 1) // 100] if durations else None,
    }
