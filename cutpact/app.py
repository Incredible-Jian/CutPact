"""HTTP surface. Serve the React bundle and protected media from the same origin."""

from __future__ import annotations

import logging
import shutil
import threading
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import __version__, api, auth, worker
from .config import Settings
from .db import connect, initialize, now

log = logging.getLogger("cutpact.http")


class BodyLimit:
    """Browser uploads include a Content-Length. Reject unbounded request streams before multipart parsing."""

    def __init__(self, app, max_bytes):
        self.app = app
        self.limit = max_bytes + 1024 * 128

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["method"] in {"POST", "PUT", "PATCH"}:
            headers = dict(scope["headers"])
            raw = headers.get(b"content-length", b"")
            upload = scope["path"].endswith("/versions")
            cap = self.limit if upload else 512 * 1024
            if not raw.isdigit() or len(raw) > 15 or b"transfer-encoding" in headers:
                return await JSONResponse({"detail": "请提供有效的文件大小。"}, 411)(scope, receive, send)
            if int(raw) > cap:
                return await JSONResponse({"detail": "请求超过允许的大小。"}, 413)(scope, receive, send)
        return await self.app(scope, receive, send)


def create_app(cfg: Settings | None = None):
    cfg = cfg or Settings()

    @asynccontextmanager
    async def lifespan(app):
        initialize(cfg)
        stop = threading.Event()
        thread = None
        if cfg.worker:
            thread = threading.Thread(target=worker.loop, args=(cfg, stop), name="cutpact-worker", daemon=True)
            thread.start()
        yield
        stop.set()
        if thread:
            thread.join(timeout=15)

    app = FastAPI(
        title="CutPact",
        version=__version__,
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        dependencies=[Depends(auth.check_origin)],
    )
    app.state.cfg = cfg
    app.add_middleware(BodyLimit, max_bytes=cfg.max_bytes)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=[s.strip() for s in cfg.hostnames.split(",")])

    @app.middleware("http")
    async def headers(request: Request, call_next):
        request_id = uuid.uuid4().hex[:12]
        start = time.monotonic()
        try:
            resp = await call_next(request)
        except Exception:
            log.exception("Unhandled request %s", request_id)
            resp = JSONResponse({"detail": "服务暂时无法响应，请稍后重试。", "request_id": request_id}, 500)
        resp.headers["X-Request-ID"] = request_id
        resp.headers["Cache-Control"] = "no-store" if request.url.path.startswith("/api/") else "no-cache"
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Content-Security-Policy"] = (
            "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; "
            "object-src 'none'; media-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
            "form-action 'self'; connect-src 'self'"
        )
        resp.headers["Referrer-Policy"] = "no-referrer"
        resp.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        resp.headers["Server-Timing"] = f"app;dur={(time.monotonic() - start) * 1000:.1f}"
        return resp

    @app.exception_handler(RequestValidationError)
    async def validation(request, exc):
        error = exc.errors()[0]
        loc = ".".join(str(p) for p in error["loc"][1:])
        message = str(error.get("msg", ""))[:180].removeprefix("Value error, ")
        return JSONResponse({"detail": f"请检查 {loc}。{message}"}, 422)

    @app.get("/api/health")
    def health():
        with connect(cfg) as db:
            db.execute("SELECT 1").fetchone()
            active = db.execute("SELECT COUNT(*) FROM worker_heartbeats WHERE ts>?", (now() - 120,)).fetchone()[
                0
            ]
        tools = bool(shutil.which(cfg.ffmpeg) and shutil.which(cfg.ffprobe))
        return {
            "ok": tools,
            "version": __version__,
            "worker": bool(active),
            "media_tools": tools,
            "asr": cfg.asr_ready,
            "model_configured": bool(cfg.llm_base),
        }

    app.include_router(auth.router, prefix="/api", tags=["account"])
    app.include_router(api.router, prefix="/api", tags=["review"])

    @app.get("/", include_in_schema=False)
    def index():
        path = cfg.static / "index.html"
        if not path.is_file():
            return JSONResponse({"detail": "尚未构建前端。请按 README 启动。"}, 503)
        return FileResponse(path)

    if cfg.static.is_dir():
        app.mount("/", StaticFiles(directory=cfg.static), name="web")
    return app


app = create_app()
