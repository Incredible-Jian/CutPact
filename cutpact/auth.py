"""Session-based workspace access. No public signup, public media URL or default password."""

import hmac
import os
import threading
from dataclasses import dataclass

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import Field

from .db import audit, connect, digest, ident, now, token
from .schema import AddMember, Setup, Strict, UserInput

router = APIRouter()
HASHER = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)
DUMMY = HASHER.hash(token())
LIMIT = threading.BoundedSemaphore(3)
COOKIE = "cp_session"


@dataclass(frozen=True)
class Actor:
    id: str
    username: str
    ws: str
    role: str
    csrf: str
    session: str


def check_origin(request: Request):
    if request.method in {"GET", "HEAD", "OPTIONS"}:
        return
    origin = request.headers.get("origin")
    expected = request.app.state.cfg.public_origin or str(request.base_url).rstrip("/")
    if origin and origin != expected:
        raise HTTPException(403, "请求来源与服务不同。")
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "不接受跨站提交。")


def require(request: Request):
    value = request.cookies.get(COOKIE, "")
    if not value:
        raise HTTPException(401, "请先登录。")
    key = digest(value)
    with connect(request.app.state.cfg) as db:
        row = db.execute(
            """SELECT u.id,u.username,s.ws,m.role,s.csrf FROM sessions s
        JOIN users u ON u.id=s.uid JOIN members m ON m.uid=s.uid AND m.ws=s.ws
        WHERE s.hash=? AND s.expires>? AND u.disabled=0""",
            (key, now()),
        ).fetchone()
    if not row:
        raise HTTPException(401, "登录已过期。")
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        csrf = request.headers.get("x-csrf-token", "")
        if not hmac.compare_digest(csrf.encode(), row["csrf"].encode()):
            raise HTTPException(403, "操作凭证过期，请刷新页面。")
    return Actor(**dict(row), session=key)


def roles(*allowed):
    def role_check(actor: Actor = Depends(require)):
        if actor.role not in allowed:
            raise HTTPException(403, "当前角色不能执行此操作。")
        return actor

    return role_check


owner = roles("owner")
writer = roles("owner", "editor")
judge = roles("owner", "reviewer")


def open_session(response: Response, cfg, db, uid, ws):
    value = token()
    db.execute("DELETE FROM sessions WHERE expires<=?", (now(),))
    db.execute("INSERT INTO sessions VALUES (?,?,?,?,?)", (digest(value), uid, ws, token(), now() + 43200))
    response.set_cookie(
        COOKIE, value, max_age=43200, httponly=True, samesite="strict", secure=cfg.secure, path="/"
    )


def throttled(request):
    address = digest(request.client.host if request.client else "unknown")
    with connect(request.app.state.cfg, True) as db:
        db.execute("DELETE FROM logins WHERE ts<?", (now() - 300,))
        if db.execute("SELECT COUNT(*) FROM logins WHERE client=?", (address,)).fetchone()[0] >= 15:
            raise HTTPException(429, "登录尝试过多，请稍后重试。")
        db.execute("INSERT INTO logins VALUES (?,?)", (address, now()))
    return address


@router.get("/bootstrap")
def bootstrap(request: Request):
    cfg = request.app.state.cfg
    with connect(cfg) as db:
        empty = not db.execute("SELECT 1 FROM users LIMIT 1").fetchone()
    return {
        "signed_in": bool(request.cookies.get(COOKIE)),
        "needs_setup": empty,
        "requires_code": bool(os.getenv("CUTPACT_SETUP_CODE")),
        "asr": cfg.asr_ready,
        "llm": bool(cfg.llm_base),
        "four_eyes": cfg.four_eyes,
    }


@router.post("/setup", status_code=201)
def setup(form: Setup, request: Request, response: Response):
    cfg = request.app.state.cfg
    code = os.getenv("CUTPACT_SETUP_CODE", "")
    if not code and (not request.client or request.client.host not in ("127.0.0.1", "::1", "testclient")):
        raise HTTPException(403, "初始化必须在本机完成，或由管理员配置一次性初始化口令。")
    if code and not hmac.compare_digest(form.setup_code.encode(), code.encode()):
        throttled(request)
        raise HTTPException(403, "初始化口令不正确。")
    with connect(cfg, True) as db:
        if db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
            raise HTTPException(409, "已经完成初始化，请直接登录。")
        uid, ws = ident(), ident()
        db.execute(
            "INSERT INTO users VALUES(?,?,?,?,0)", (uid, form.username, HASHER.hash(form.password), now())
        )
        db.execute("INSERT INTO workspaces VALUES(?,?,?)", (ws, form.workspace, now()))
        db.execute("INSERT INTO members VALUES(?,?,?)", (uid, ws, "owner"))
        audit(db, ws, form.username, "workspace.created", ws)
        open_session(response, cfg, db, uid, ws)
    return {"created": True}


@router.post("/login")
def login(form: UserInput, request: Request, response: Response):
    cfg = request.app.state.cfg
    addr = throttled(request)
    with connect(cfg) as db:
        user = db.execute(
            "SELECT u.*,m.ws FROM users u JOIN members m ON m.uid=u.id "
            "WHERE u.username=? AND u.disabled=0 ORDER BY m.ws LIMIT 1",
            (form.username,),
        ).fetchone()
    try:
        with LIMIT:
            HASHER.verify(user["password"] if user else DUMMY, form.password)
    except (VerificationError, InvalidHashError):
        user = None
    if not user:
        raise HTTPException(401, "用户名或密码不正确。")
    with connect(cfg, True) as db:
        db.execute("DELETE FROM logins WHERE client=?", (addr,))
        open_session(response, cfg, db, user["id"], user["ws"])
        audit(db, user["ws"], user["username"], "login")
    return {"ok": True}


@router.get("/me")
def me(request: Request, actor: Actor = Depends(require)):
    with connect(request.app.state.cfg) as db:
        spaces = db.execute(
            "SELECT w.id,w.name,m.role FROM workspaces w JOIN members m ON w.id=m.ws "
            "WHERE m.uid=? ORDER BY w.created",
            (actor.id,),
        ).fetchall()
    return {
        "username": actor.username,
        "workspace": actor.ws,
        "role": actor.role,
        "csrf": actor.csrf,
        "spaces": [dict(r) for r in spaces],
    }


@router.post("/logout")
def logout(request: Request, response: Response, actor: Actor = Depends(require)):
    with connect(request.app.state.cfg, True) as db:
        db.execute("DELETE FROM sessions WHERE hash=?", (actor.session,))
    response.delete_cookie(COOKIE)
    return {"ok": True}


class Space(Strict):
    name: str = Field(min_length=1, max_length=60)


@router.post("/workspaces", status_code=201)
def create_space(data: Space, request: Request, actor: Actor = Depends(owner)):
    new_id = ident()
    with connect(request.app.state.cfg, True) as db:
        db.execute("INSERT INTO workspaces VALUES (?,?,?)", (new_id, data.name, now()))
        db.execute("INSERT INTO members VALUES (?,?,?)", (actor.id, new_id, "owner"))
        audit(db, new_id, actor.username, "workspace.created", new_id)
    return {"id": new_id}


@router.post("/workspaces/{ws}/switch")
def switch(ws: str, request: Request, actor: Actor = Depends(require)):
    with connect(request.app.state.cfg, True) as db:
        if not db.execute("SELECT 1 FROM members WHERE ws=? AND uid=?", (ws, actor.id)).fetchone():
            raise HTTPException(404, "没有这个工作区。")
        db.execute("UPDATE sessions SET ws=?,csrf=? WHERE hash=?", (ws, token(), actor.session))
        audit(db, ws, actor.username, "workspace.enter", ws)
    return {"ok": True}


@router.get("/members")
def members(request: Request, actor: Actor = Depends(owner)):
    with connect(request.app.state.cfg) as db:
        return [
            dict(r)
            for r in db.execute(
                "SELECT u.username,u.id,m.role FROM users u JOIN members m "
                "ON m.uid=u.id WHERE m.ws=? ORDER BY u.created",
                (actor.ws,),
            )
        ]


@router.post("/members", status_code=201)
def add_member(form: AddMember, request: Request, actor: Actor = Depends(owner)):
    uid = ident()
    with connect(request.app.state.cfg, True) as db:
        if db.execute("SELECT 1 FROM users WHERE username=?", (form.username,)).fetchone():
            raise HTTPException(409, "用户名已被使用，请分配新的团队账号。")
        db.execute(
            "INSERT INTO users VALUES (?,?,?,?,0)", (uid, form.username, HASHER.hash(form.password), now())
        )
        db.execute("INSERT INTO members VALUES (?,?,?)", (uid, actor.ws, form.role))
        audit(db, actor.ws, actor.username, "member.add", uid, {"role": form.role})
    return {"id": uid}


@router.delete("/members/{uid}")
def remove_member(uid: str, request: Request, actor: Actor = Depends(owner)):
    with connect(request.app.state.cfg, True) as db:
        cur = db.execute("DELETE FROM members WHERE uid=? AND ws=? AND role<>'owner'", (uid, actor.ws))
        if cur.rowcount != 1:
            raise HTTPException(404, "未找到可移除的成员。")
        db.execute("DELETE FROM sessions WHERE uid=? AND ws=?", (uid, actor.ws))
        if not db.execute("SELECT 1 FROM members WHERE uid=?", (uid,)).fetchone():
            db.execute("UPDATE users SET disabled=1 WHERE id=?", (uid,))
        audit(db, actor.ws, actor.username, "member.remove", uid)
    return {"removed": True}


class Password(Strict):
    current: str = Field(min_length=12, max_length=128)
    new: str = Field(min_length=12, max_length=128)


@router.post("/password")
def password(change: Password, request: Request, actor: Actor = Depends(require)):
    with connect(request.app.state.cfg, True) as db:
        prev = db.execute("SELECT password FROM users WHERE id=?", (actor.id,)).fetchone()[0]
        try:
            HASHER.verify(prev, change.current)
        except VerificationError:
            raise HTTPException(403, "原密码不正确。")
        db.execute("UPDATE users SET password=? WHERE id=?", (HASHER.hash(change.new), actor.id))
        db.execute("DELETE FROM sessions WHERE uid=? AND hash<>?", (actor.id, actor.session))
        audit(db, actor.ws, actor.username, "password.changed")
    return {"ok": True}
