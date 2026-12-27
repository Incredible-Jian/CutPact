import csv
import threading
import zipfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from io import StringIO

import pytest
from conftest import DEMO, login, member, project, setup, token_header, upload
from fastapi.testclient import TestClient

from cutpact import worker
from cutpact.agent import ReviewAgent
from cutpact.app import create_app
from cutpact.brief import compile_brief
from cutpact.config import Settings
from cutpact.db import connect
from cutpact.media import normalize, probe
from cutpact.reports import protect_csv
from cutpact.schema import Contract
from scripts.verify_bundle import verify


def queue(c, pid=None, key=None):
    pid = pid or project(c)
    resp = upload(c, pid, key=key)
    assert resp.status_code == 202, resp.text
    return resp.json()["id"]


def run(c, cfg, pid=None):
    vid = queue(c, pid)
    job = worker.claim(cfg)
    assert job and job["id"] == vid
    worker.execute_task(cfg, job)
    res = c.get("/api/versions/" + vid).json()
    assert res["state"] == "done", res
    return res


def test_duplicate_submission_and_cancellation(admin, cfg):
    p = project(admin)
    vid = queue(admin, p, "delivery-01")
    again = upload(admin, p, key="delivery-01")
    assert again.status_code == 202 and again.json()["id"] == vid
    assert upload(admin, p, DEMO.with_name("yuzu-v2.mp4"), key="delivery-01").status_code == 409
    assert upload(admin, p).status_code == 409
    assert len(list((cfg.data / "media").glob("*"))) == 1
    assert not list((cfg.data / "incoming").glob("*"))
    assert admin.delete("/api/projects/" + p).status_code == 409
    assert admin.get("/api/versions/" + vid + "/files/proxy.mp4").status_code == 404
    assert admin.post("/api/versions/" + vid + "/cancel", json={}).status_code == 200
    assert not worker.claim(cfg)
    assert admin.post("/api/versions/" + vid + "/retry", json={}).status_code == 200
    assert admin.post("/api/versions/" + vid + "/retry", json={}).status_code == 409
    task = worker.claim(cfg)
    assert task["id"] == vid
    assert admin.post("/api/versions/" + vid + "/cancel", json={}).status_code == 200
    worker.execute_task(cfg, task)
    assert admin.get("/api/versions/" + vid).json()["state"] == "canceled"
    later = queue(admin, p)
    assert later != vid
    assert admin.post("/api/versions/" + vid + "/retry", json={}).status_code == 409


def test_busy_worker_renews_health_on_real_progress(admin, cfg, monkeypatch):
    queue(admin)
    task = worker.claim(cfg)
    beats = []

    def stop_while_transcoding(*args):
        with connect(cfg) as db:
            beats.extend(db.execute("SELECT id FROM worker_heartbeats").fetchall())
        raise worker.LostLease

    monkeypatch.setattr(worker, "normalize", stop_while_transcoding)
    worker.execute_task(cfg, task, worker_id="busy-worker")
    assert [r[0] for r in beats] == ["busy-worker"]
    assert admin.get("/api/health").json()["worker"] is True


def test_atomic_claim_stale_lease_and_retry_cap(admin, cfg):
    vid = queue(admin)
    with ThreadPoolExecutor(4) as pool:
        claims = list(pool.map(lambda _: worker.claim(cfg), range(4)))
    assert len([x for x in claims if x]) == 1
    task = next(x for x in claims if x)
    assert not worker.claim(cfg)
    for n in range(2):
        with connect(cfg, True) as db:
            db.execute("UPDATE versions SET lease_until=0 WHERE id=?", (vid,))
        other = worker.claim(cfg)
        assert other["prior_lease"] == task["lease"] and other["lease"] != task["lease"]
        worker.execute_task(cfg, task)
        assert admin.get("/api/versions/" + vid).json()["state"] == "running"
        task = other
    with connect(cfg, True) as db:
        db.execute("UPDATE versions SET lease_until=0 WHERE id=?", (vid,))
    assert not worker.claim(cfg)
    assert admin.get("/api/versions/" + vid).json()["state"] == "failed"
    assert admin.post("/api/versions/" + vid + "/retry", json={}).status_code == 200
    assert worker.claim(cfg)["attempts"] == 0


def test_persistent_interruption_and_restart(admin, cfg):
    vid = queue(admin)
    task = worker.claim(cfg)
    stop = threading.Event()
    stop.set()
    worker.execute_task(cfg, task, stop)
    assert admin.get("/api/versions/" + vid).json()["stage"] == "等待恢复"
    assert worker.claim(cfg)["prior_lease"] == task["lease"]


def test_quota_enforced_before_publish(cfg):
    with TestClient(create_app(replace(cfg, max_storage=100))) as c:
        setup(c)
        res = upload(c, project(c))
        assert res.status_code == 413
        assert not list((cfg.data / "media").glob("*"))


def test_actual_review_optimistic_revision_close_export_and_purge(admin, cfg, tmp_path):
    p = project(admin, name="A <draft> & B")
    item = run(admin, cfg, p)
    assert item["report"]["coverage"]["budget"] == 0
    assert item["report"]["strategy"] == "precise"
    assert item["revision"] == 0
    assert item["report"]["meta"]["width"] == 720
    assert item["report"]["source_sha256"] == item["sha256"]
    root = "/api/versions/" + item["id"]
    r = admin.get(root + "/files/proxy.mp4", headers={"Range": "bytes=0-99"})
    assert r.status_code == 206 and len(r.content) == 100
    assert admin.get(root + "/files/report.json").status_code == 404
    assert admin.get(root + "/files/f99999.jpg").status_code == 404
    rid = item["report"]["findings"][0]["rule_id"]
    close = {"revision": 0, "note": "已核对", "result": "approved"}
    assert admin.post(root + "/close", json=close).status_code == 409
    data = {"revision": 0, "resolution": "confirmed", "note": "<draft> & checked"}
    assert admin.post(root + "/decisions/missing", json=data).status_code == 404
    assert admin.post(root + "/decisions/" + rid, json=data).status_code == 200
    assert admin.post(root + "/decisions/" + rid, json=data).status_code == 409
    assert admin.post(root + "/close", json=close).status_code == 409
    assert admin.post(root + "/close", json={**close, "revision": 1}).status_code == 200
    assert admin.post(root + "/decisions/" + rid, json={**data, "revision": 2}).status_code == 409
    final = admin.get(root).json()
    assert final["status"] == "approved" and final["revision"] == 2
    assert final["decisions"][rid]["actor"] == "owner"
    assert admin.get(root + "/export/json").json()["version"]["revision"] == 2
    out = admin.get(root + "/export/csv")
    assert list(csv.reader(StringIO(out.content.decode("utf-8-sig"))))[1][-1] == data["note"]
    assert "暂无待处理" in admin.get(root + "/export/srt").content.decode("utf-8-sig")
    z = tmp_path / "result.zip"
    z.write_bytes(admin.get(root + "/export/zip").content)
    assert verify(z, DEMO)["source_checked"]
    with zipfile.ZipFile(z) as bundle:
        assert "review-markers.srt" in bundle.namelist()
        html = bundle.read("index.html").decode()
        assert "&lt;draft&gt; &amp; B" in html and "<draft>" not in html
    with pytest.raises(ValueError, match="Wrong source"):
        verify(z, DEMO.with_name("yuzu-v3.mp4"))
    with zipfile.ZipFile(z, "a") as bundle:
        bundle.writestr("unlisted", "unexpected")
    with pytest.raises(ValueError, match="Missing or extra"):
        verify(z)
    stats = admin.get("/api/stats").json()
    assert stats["counts"]["done"] == 1 and stats["used"] == DEMO.stat().st_size
    assert admin.get("/api/audit").json()["check"]["valid"]
    ws = admin.post("/api/workspaces", json={"name": "Space B"}).json()["id"]
    first = admin.get("/api/me").json()["workspace"]
    for space in [ws, first]:
        assert admin.post("/api/workspaces/" + space + "/switch", json={}).status_code == 200
        token_header(admin)
        if space == ws:
            for path in ["", "/files/proxy.mp4", "/export/zip", "/export/json", "/export/csv"]:
                assert admin.get(root + path).status_code == 404
    assert admin.delete("/api/projects/" + p).status_code == 200
    worker.housekeeping(cfg, "unit")
    assert admin.get(root + "/files/proxy.mp4").status_code == 404
    assert not (cfg.data / "jobs" / item["id"]).exists()
    assert not list((cfg.data / "media").iterdir())
    assert admin.get("/api/stats").json()["used"] == 0


def test_two_person_approval_and_conflict_waiver(cfg):
    locked = replace(cfg, four_eyes=True)
    with TestClient(create_app(locked)) as owner:
        setup(owner)
        member(owner, "judge", "reviewer")
        judge = TestClient(owner.app)
        login(judge, "judge")
        p = project(owner, [{"kind": "ratio", "channel": "file", "target": "1:1"}])
        item = run(owner, locked, p)
        root = "/api/versions/" + item["id"]
        rid = item["report"]["findings"][0]["rule_id"]
        path = root + "/decisions/" + rid
        data = {"resolution": "waived", "revision": 0, "note": "确认本轮竖版"}
        assert owner.post(path, json=data).status_code == 403
        assert judge.post(path, json={**data, "note": ""}).status_code == 422
        assert judge.post(path, json={**data, "resolution": "confirmed"}).status_code == 409
        assert judge.post(path, json=data).status_code == 200
        close = {"result": "approved", "revision": 1, "note": "客户另行确认"}
        assert owner.post(root + "/close", json=close).status_code == 403
        assert judge.post(root + "/close", json=close).status_code == 200
        assert owner.get(root).json()["reviewer"] == "judge"
        judge.close()


@pytest.mark.parametrize("cell", ["=1+1", " @formula", "  -8", "\\t+9", "+12", "-10"])
def test_csv_formula_escaping(cell):
    if cell.startswith("\\t"):
        cell = "\t" + cell[2:]
    assert protect_csv(cell).startswith("'")


@pytest.mark.media
def test_missing_asr_and_checkpoint_reuse(tmp_path, cfg):
    d = tmp_path / "analysis"
    d.mkdir()
    meta = probe(DEMO, cfg)
    proxy = d / "proxy.mp4"
    normalize(DEMO, proxy, meta, cfg)
    spec = Contract(name="price", rules=[{"kind": "price", "target": "39", "channel": "both"}])
    first = ReviewAgent(cfg, spec, proxy, d, meta, budget=4).run()
    assert any("SenseVoice" in msg for msg in first["warnings"])
    assert not first["coverage"]["speech"]
    assert first["findings"][0]["status"] != "matched"
    second = ReviewAgent(cfg, spec, proxy, d, meta, budget=4).run()
    assert first["evidence_digest"] == second["evidence_digest"]
    assert second["coverage"]["reused"] == 5
    assert len(second["coverage"]["used"]) == 4
    assert any(t["tool"] == "replan" for t in first["trace"])


@pytest.mark.media
@pytest.mark.speech
def test_real_three_version_voice_ocr_regression_and_verified_frames(cfg, tmp_path):
    models = Settings().models
    real = replace(cfg, models=models)
    if not real.asr_ready:
        pytest.skip("Optional SenseVoiceSmall model is not installed")
    with TestClient(create_app(real)) as c:
        setup(c)
        rules = compile_brief((DEMO.parent / "brief.txt").read_text("utf8"), real)["rules"]
        p = project(c, rules)
        for n in (1, 2, 3):
            src = DEMO.with_name(f"yuzu-v{n}.mp4")
            upload_res = upload(c, p, src, key=f"sample-{n}", name=src.name)
            assert upload_res.status_code == 202
            vid = upload_res.json()["id"]
            worker.execute_task(real, worker.claim(real))
            version = c.get("/api/versions/" + vid).json()
            assert version["state"] == "done", version
            report = version["report"]
            assert report["coverage"]["speech"] and report["coverage"]["screen"]
            assert len(report["coverage"]["used"]) <= report["coverage"]["budget"]
            states = [r["status"] for r in report["findings"]]
            if n == 1:
                assert states[3:5] == ["conflict", "conflict"]
                evidence = [report["evidence"][key] for key in report["findings"][3]["evidence"]]
                assert {e["source"] for e in evidence} == {"screen", "speech"}
                assert any("59" in x["text"] for x in evidence)
                assert set(report["findings"][3]["detail"]["values"].values()) == {"39", "59"}
                track = c.get("/api/versions/" + vid + "/export/srt").content.decode("utf-8-sig")
                assert "00:00:05,250" in track and "全网最低" in track
                f = next(x["frame"] for x in evidence if x.get("frame"))
                assert c.get("/api/versions/" + vid + "/files/" + f).content.startswith(b"\xff\xd8")
            elif n == 2:
                assert len(report["comparison"]["resolved"]) == 2
                assert len(report["comparison"]["regressed"]) == 1
                assert states[5] == "uncertain"
            else:
                assert all(x in {"clear", "matched"} for x in states)
                assert len(report["comparison"]["resolved"]) == 1
            z = tmp_path / f"v{n}.zip"
            z.write_bytes(c.get("/api/versions/" + vid + "/export/zip").content)
            result = verify(z, src)
            assert result["entries"] > 3
