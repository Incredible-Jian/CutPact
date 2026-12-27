from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from cutpact.app import create_app
from cutpact.config import Settings

PASS = "local-only-test-password-726"
DEMO = Path(__file__).resolve().parents[1] / "examples" / "yuzu-v1.mp4"


@pytest.fixture
def cfg(tmp_path, monkeypatch):
    monkeypatch.delenv("CUTPACT_SETUP_CODE", raising=False)
    return Settings(
        data=tmp_path / "store",
        models=tmp_path / "models",
        worker=False,
        four_eyes=False,
        secure=False,
        llm_base="",
        llm_key="",
        hostnames="localhost,127.0.0.1,testserver",
        static=tmp_path / "static",
        max_storage=40 * 1048576,
    )


def token_header(c):
    me = c.get("/api/me")
    assert me.status_code == 200, me.text
    c.headers.update({"X-CSRF-Token": me.json()["csrf"]})
    return me.json()


def setup(c, username="owner", code=""):
    res = c.post(
        "/api/setup", json={"workspace": "Studio", "username": username, "password": PASS, "setup_code": code}
    )
    assert res.status_code == 201, res.text
    return token_header(c)


def login(c, name):
    out = c.post("/api/login", json={"username": name, "password": PASS})
    assert out.status_code == 200, out.text
    return token_header(c)


def member(c, name, role):
    res = c.post("/api/members", json={"username": name, "password": PASS, "role": role})
    assert res.status_code == 201, res.text
    return res.json()["id"]


def project(c, rules=None, name="验收 A"):
    rules = rules or [{"kind": "ratio", "channel": "file", "target": "9:16"}]
    res = c.post("/api/projects", json={"name": name, "rules": rules})
    assert res.status_code == 201, res.text
    return res.json()["id"]


def upload(c, pid, source=DEMO, key=None, name=None):
    data = source.read_bytes() if isinstance(source, Path) else source
    args = {"files": {"file": (name or "demo.mp4", data, "video/mp4")}}
    if key:
        args["headers"] = {"Idempotency-Key": key}
    return c.post(f"/api/projects/{pid}/versions", **args)


@pytest.fixture
def client(cfg):
    with TestClient(create_app(cfg)) as c:
        yield c


@pytest.fixture
def admin(client):
    setup(client)
    return client
