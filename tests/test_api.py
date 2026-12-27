import hashlib
from dataclasses import replace

import pytest
from conftest import PASS, login, member, project, setup, token_header, upload
from fastapi.testclient import TestClient

from cutpact.app import create_app
from cutpact.db import connect, now, verify_audit


def test_setup_and_cookies(client, cfg):
    assert client.get("/api/bootstrap").json()["needs_setup"]
    assert client.get("/api/projects").status_code == 401
    assert client.get("/api/health").json()["version"]
    r = client.post("/api/setup", json={"username": "alice", "workspace": "A", "password": PASS})
    assert r.status_code == 201, r.text
    assert "httponly" in r.headers["set-cookie"].lower()
    assert "samesite=strict" in r.headers["set-cookie"].lower()
    assert client.get("/api/bootstrap").json()["needs_setup"] is False
    assert (
        client.post("/api/setup", json={"username": "other", "workspace": "B", "password": PASS}).status_code
        == 409
    )
    with connect(cfg) as db:
        password = db.execute("select password from users").fetchone()[0]
        cookie = client.cookies["cp_session"]
        assert password.startswith("$argon2id$") and PASS not in password
        session = db.execute("select hash from sessions").fetchone()[0]
        assert session != cookie and session == hashlib.sha256(cookie.encode()).hexdigest()


def test_setup_code(cfg, monkeypatch):
    monkeypatch.setenv("CUTPACT_SETUP_CODE", "provided-by-operator")
    with TestClient(create_app(cfg)) as client:
        assert client.get("/api/bootstrap").json()["requires_code"]
        payload = {"username": "operator", "password": PASS, "workspace": "test"}
        assert client.post("/api/setup", json=payload).status_code == 403
        assert (
            client.post("/api/setup", json={**payload, "setup_code": "provided-by-operator"}).status_code == 201
        )


def test_csrf_origin_and_headers(admin):
    payload = {"text": "画面不出现「免费」"}
    for headers in (
        {"X-CSRF-Token": "expired"},
        {"X-CSRF-Token": ""},
        {"Origin": "https://different.invalid"},
        {"Sec-Fetch-Site": "cross-site"},
    ):
        assert admin.post("/api/compile", json=payload, headers=headers).status_code == 403
    r = admin.post("/api/compile", json=payload)
    assert r.status_code == 200 and r.json()["rules"][0]["kind"] == "avoid"
    assert r.headers["cache-control"] == "no-store"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"]
    assert len(r.headers["x-request-id"]) >= 10
    assert admin.get("/api/me", headers={"Host": "unlisted.invalid"}).status_code == 400


def test_password_rules_error_does_not_reflect_secret(client):
    secret = "secret123"
    r = client.post("/api/setup", json={"username": "test", "workspace": "A", "password": secret})
    assert r.status_code == 422 and secret not in r.text
    r = client.post("/api/login", json={"username": "test", "password": PASS})
    assert r.status_code == 401 and PASS not in r.text


def test_login_limit(client):
    for _ in range(15):
        assert client.post("/api/login", json={"username": "missing", "password": PASS}).status_code == 401
    assert client.post("/api/login", json={"username": "missing", "password": PASS}).status_code == 429


def test_expired_or_logged_out(admin, cfg):
    assert admin.post("/api/logout", json={}).status_code == 200
    assert admin.get("/api/me").status_code == 401
    login(admin, "owner")
    with connect(cfg, True) as db:
        db.execute("update sessions set expires=?", (now() - 1,))
    assert admin.get("/api/me").status_code == 401


def test_password_change_invalidates_other_sessions(admin):
    second = TestClient(admin.app)
    login(second, "owner")
    assert (
        admin.post(
            "/api/password", json={"current": "wrong-current-password", "new": "new-owner-secret!"}
        ).status_code
        == 403
    )
    assert admin.post("/api/password", json={"current": PASS, "new": "new-owner-secret!"}).status_code == 200
    assert second.get("/api/me").status_code == 401
    assert admin.get("/api/me").status_code == 200
    second.close()


@pytest.mark.parametrize(
    "role,can_build,can_review", [("reviewer", False, True), ("editor", True, False), ("viewer", False, False)]
)
def test_member_access_and_revoke(admin, role, can_build, can_review):
    uid = member(admin, "member_" + role, role)
    client = TestClient(admin.app)
    login(client, "member_" + role)
    assert client.get("/api/members").status_code == 403
    assert client.get("/api/audit").status_code == 403
    assert client.post("/api/workspaces", json={"name": "Other"}).status_code == 403
    assert client.get("/api/projects").status_code == 200
    assert client.post("/api/compile", json={"text": "画幅9:16"}).status_code == (200 if can_build else 403)
    r = client.post("/api/versions/missing/close", json={"revision": 0, "result": "returned", "note": "test"})
    assert r.status_code == (404 if can_review else 403)
    assert admin.delete("/api/members/" + uid).status_code == 200
    assert client.get("/api/me").status_code == 401
    client.close()


def test_workspace_scope_and_csrf_rotation(admin):
    me = admin.get("/api/me").json()
    uid = member(admin, "viewer", "viewer")
    other = TestClient(admin.app)
    login(other, "viewer")
    p = project(admin)
    ws = admin.post("/api/workspaces", json={"name": "B"}).json()["id"]
    assert other.post("/api/workspaces/" + ws + "/switch", json={}).status_code == 404
    assert admin.post("/api/workspaces/" + ws + "/switch", json={}).status_code == 200
    assert admin.delete("/api/projects/" + p).status_code == 403
    assert token_header(admin)["csrf"] != me["csrf"]
    assert admin.get("/api/projects").json() == []
    assert admin.delete("/api/projects/" + p).status_code == 404
    assert admin.delete("/api/members/" + uid).status_code == 404
    assert upload(admin, p, b"not-media").status_code == 404
    assert len(other.get("/api/projects").json()) == 1
    other.close()


def test_project_validation_activities_and_hash_consistency(admin, cfg):
    pid = project(admin)
    bad = {"name": "same", "rules": [{"kind": "price", "target": "39"}] * 2}
    assert admin.post("/api/projects", json=bad).status_code == 422
    assert admin.get("/api/projects").json()[0]["id"] == pid
    assert admin.delete("/api/projects/" + pid).status_code == 200
    assert admin.delete("/api/projects/" + pid).status_code == 404
    data = admin.get("/api/audit").json()
    assert data["check"]["valid"] and data["check"]["checked"] == 3
    assert all("password" not in str(x) for x in data["events"])
    before = data["events"][0]["seq"]
    assert len(admin.get(f"/api/audit?before={before}").json()["events"]) == 2
    with connect(cfg, True) as db:
        ws = db.execute("select id from workspaces").fetchone()[0]
        db.execute("update audit set detail='changed' where seq=?", (before,))
        assert not verify_audit(db, ws)["valid"]


def test_workspace_quota_and_validation(admin, cfg):
    pid = project(admin)
    assert upload(admin, pid, b"not a video", name="one.txt").status_code == 415
    assert upload(admin, pid, b"not a video").status_code == 422
    assert not list((cfg.data / "incoming").iterdir())
    assert not list((cfg.data / "media").iterdir())
    assert admin.post("/api/compile", json={"text": "普通" * 300000}).status_code == 413
    assert admin.post("/api/compile", json={"text": "。；。"}).status_code == 422
    assert admin.get("/api/stats").json()["used"] == 0


def test_file_threshold_before_parsing(cfg):
    with TestClient(create_app(replace(cfg, max_bytes=8))) as c:
        setup(c)
        pid = project(c)
        assert upload(c, pid, b"1" * 16).status_code == 413
        assert upload(c, pid, b"1" * 200000).status_code == 413
        assert not list((cfg.data / "incoming").iterdir())


def test_bootstrap_local_static_separation(client):
    assert client.get("/").status_code == 503
    assert client.get("/.data/cutpact.sqlite3").status_code == 404
    assert client.get("/api/versions/unknown/files/proxy.mp4").status_code == 401
