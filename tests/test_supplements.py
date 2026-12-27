import subprocess
import zipfile
from dataclasses import replace

import pytest
from conftest import DEMO, login, member, project, token_header, upload
from fastapi.testclient import TestClient

from cutpact import media, supplements, worker
from cutpact.app import create_app
from cutpact.db import connect, initialize, verify_audit
from cutpact.proof import validate_supplement
from scripts.snapshot import create, restore
from scripts.verify_bundle import verify


def ready(admin, cfg):
    rule = {"kind": "manual", "channel": "human", "target": "逐帧核对贴片", "severity": "note"}
    pid = project(admin, [rule, {"kind": "ratio", "target": "9:16", "channel": "file", "severity": "note"}])
    vid = upload(admin, pid).json()["id"]
    worker.execute_task(cfg, worker.claim(cfg))
    root = "/api/versions/" + vid
    info = admin.get(root).json()
    assert info["state"] == "done"
    rid = info["report"]["findings"][0]["rule_id"]
    return root, info, {"rule_id": rid, "frame": 126, "note": "<b>确认价格</b>", "revision": 0}


def test_actual_supplement_returns_evidence_and_requires_new_review(admin, cfg, tmp_path):
    path, info, data = ready(admin, cfg)
    rid = data["rule_id"]
    vote = path + "/decisions/" + rid
    assert (
        admin.post(vote, json={"resolution": "confirmed", "revision": 0, "note": "旧意见"}).status_code == 200
    )
    assert admin.post(path + "/supplements", json=data).status_code == 409
    result = admin.post(path + "/supplements", json={**data, "revision": 1})
    assert result.status_code == 201, result.text
    extra = result.json()["supplement"]
    assert extra["time"] == 5.25 and not extra["was_sampled"] and extra["in_window"]
    assert extra["superseded"]["note"] == "旧意见" and any("59" in x["text"] for x in extra["lines"])
    current = admin.get(path).json()
    assert current["revision"] == 2 and current["supplements"] == [extra]
    assert current["report"] == info["report"] and not current["decisions"]
    url = path + "/supplements/" + extra["id"] + "/image"
    jpeg = admin.get(url).content
    assert jpeg.startswith(b"\xff\xd8")
    validate_supplement(extra, jpeg, info["report"], info["id"])
    for invalid in [{**extra, "time": 0}, {**extra, "note": "changed"}, {**extra, "frame": 0}]:
        with pytest.raises(ValueError):
            validate_supplement(invalid, jpeg, info["report"], info["id"])
    with pytest.raises(ValueError):
        validate_supplement(extra, b"changed", info["report"], info["id"])
    assert admin.post(path + "/supplements", json={**data, "revision": 2}).status_code == 409
    close = {"result": "approved", "note": "交付通过", "revision": 2}
    assert admin.post(path + "/close", json=close).status_code == 409
    assert admin.post(vote, json={"resolution": "confirmed", "revision": 2}).status_code == 422
    assert "补查 F126" in admin.get(path + "/export/srt").content.decode("utf-8-sig")
    assert "人工指定补查" in admin.get(path + "/export/csv").content.decode("utf-8-sig")
    assert admin.get(path + "/export/json").json()["supplements"] == [extra]
    z = tmp_path / "checks.zip"
    z.write_bytes(admin.get(path + "/export/zip").content)
    assert verify(z, DEMO)["supplements"] == 1
    with zipfile.ZipFile(z) as opened:
        assert opened.read(f"supplements/{extra['id']}.jpg") == jpeg
        html = opened.read("index.html").decode()
        assert "&lt;b&gt;确认价格" in html and "<b>确认价格" not in html and "旧意见" in html
    assert (
        admin.post(vote, json={"resolution": "confirmed", "revision": 2, "note": "已核对画面"}).status_code
        == 200
    )
    assert admin.post(path + "/close", json={**close, "revision": 3}).status_code == 200
    assert admin.post(path + "/supplements", json={**data, "revision": 4, "frame": 38}).status_code == 409
    assert "补查 F126" not in admin.get(path + "/export/srt").content.decode("utf-8-sig")
    backup = tmp_path / "backup"
    create(cfg, backup)
    target = tmp_path / "restored"
    restore(backup, target)
    with TestClient(create_app(replace(cfg, data=target))) as c:
        login(c, "owner")
        assert c.get(url).content == jpeg and c.get(path).json()["supplements"] == [extra]
    assert admin.delete("/api/projects/" + info["pid"]).status_code == 200
    assert admin.get(url).status_code == 404
    with connect(cfg) as db:
        assert not db.execute("SELECT 1 FROM supplements").fetchone()


def test_rights_limits_and_concurrent_change(admin, cfg, monkeypatch):
    path, info, data = ready(admin, cfg)
    url = path + "/supplements"
    for role in ["editor", "viewer"]:
        member(admin, role, role)
        with TestClient(admin.app) as c:
            login(c, role)
            assert c.post(url, json=data).status_code == 403
    bad_rule = info["report"]["findings"][1]["rule_id"]
    for change in (
        {"frame": -1},
        {"frame": 4320},
        {"frame": 288},
        {"frame": 3.5},
        {"frame": False},
        {"note": " "},
        {"rule_id": bad_rule},
    ):
        assert admin.post(url, json={**data, **change}).status_code == 422
    assert admin.post(url, json={**data, "rule_id": "0" * 16}).status_code == 404
    with supplements.SLOT:
        assert admin.post(url, json=data).status_code == 429
    reads = []

    def concurrent(*_args):
        reads.append(1)
        with connect(cfg, True) as db:
            db.execute("UPDATE versions SET revision=revision+1 WHERE id=?", (info["id"],))
        return []

    monkeypatch.setattr(media, "ocr_frame", concurrent)
    assert admin.post(url, json=data).status_code == 409
    assert reads == [1] and not admin.get(path).json()["supplements"]
    monkeypatch.setattr(media, "ocr_frame", lambda *_: [])
    monkeypatch.setattr(supplements, "LIMIT", 1)
    add = admin.post(url, json={**data, "revision": 1})
    assert add.status_code == 201 and add.json()["supplement"]["lines"] == []
    sid = add.json()["supplement"]["id"]
    assert admin.post(url, json={**data, "frame": 31, "revision": 2}).status_code == 409
    ws = admin.get("/api/me").json()["workspace"]
    with connect(cfg) as db:
        assert verify_audit(db, ws)["valid"]
    other = admin.post("/api/workspaces", json={"name": "Other space"}).json()["id"]
    assert admin.post("/api/workspaces/" + other + "/switch", json={}).status_code == 200
    token_header(admin)
    assert admin.get(url + "/" + sid + "/image").status_code == 404
    assert admin.post(url, json={**data, "revision": 2}).status_code == 404


def test_rounded_duration_cannot_create_a_phantom_frame(admin, cfg, tmp_path, monkeypatch):
    source = tmp_path / "fractional.mp4"
    subprocess.run(
        [
            cfg.ffmpeg,
            "-nostdin",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=c=blue:s=360x640:r=24",
            "-frames:v",
            "31",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            str(source),
        ],
        check=True,
    )
    pid = project(admin, [{"kind": "manual", "channel": "human", "target": "检查尾帧"}])
    vid = upload(admin, pid, source).json()["id"]
    worker.execute_task(cfg, worker.claim(cfg))
    path = "/api/versions/" + vid
    report = admin.get(path).json()["report"]
    meta = report["meta"]
    assert meta["duration"] * 24 > 31 and meta["proxy_frames"] == 31
    data = {"rule_id": report["findings"][0]["rule_id"], "frame": 30, "note": "检查末帧", "revision": 0}
    monkeypatch.setattr(media, "ocr_frame", lambda *_: [])
    assert admin.post(path + "/supplements", json=data).status_code == 201

    def reject_decode(*_):
        pytest.fail("Out of range frame reached the decoder")

    monkeypatch.setattr(media, "capture", reject_decode)
    bad = admin.post(path + "/supplements", json={**data, "frame": 31, "revision": 1})
    assert bad.status_code == 422 and "超出" in bad.text


def test_schema_one_upgrade_is_additive(admin, cfg, tmp_path):
    pid = project(admin)
    with connect(cfg, True) as db:
        db.execute("DROP TABLE supplements")
        db.execute("PRAGMA user_version=1")
    old = tmp_path / "v1"
    create(cfg, old)
    dest = tmp_path / "v2"
    restore(old, dest)
    migrated = replace(cfg, data=dest)
    initialize(migrated)
    initialize(migrated)
    with connect(migrated) as db:
        assert db.execute("PRAGMA user_version").fetchone()[0] == 2
        assert db.execute("SELECT id FROM projects").fetchone()[0] == pid
        assert db.execute("SELECT count(*) FROM supplements").fetchone()[0] == 0
