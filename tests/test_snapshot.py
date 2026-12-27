import json
from dataclasses import replace

import pytest
from conftest import login, project, upload
from fastapi.testclient import TestClient

from cutpact.app import create_app
from cutpact.db import connect
from cutpact.worker import claim, execute_task
from scripts.snapshot import check, create, restore


def test_snapshot_replay_with_fresh_sessions(admin, cfg, tmp_path):
    pid = project(admin)
    vid = upload(admin, pid).json()["id"]
    folder = tmp_path / "backup"
    with pytest.raises(ValueError, match="queued"):
        create(cfg, folder)
    assert not folder.exists()
    execute_task(cfg, claim(cfg))
    assert admin.get(f"/api/versions/{vid}").json()["state"] == "done"
    (cfg.data / "incoming" / "temporary").write_text("do not store")
    (cfg.data / "media" / "orphan").write_text("do not store")
    assert create(cfg, folder) >= 3
    assert not (folder / "media" / "orphan").exists()
    assert not (folder / "incoming").exists()
    assert len(check(folder)) >= 3
    copy = tmp_path / "restored"
    assert restore(folder, copy) >= 3
    with TestClient(create_app(replace(cfg, data=copy))) as client:
        client.cookies.update(admin.cookies)
        assert client.get("/api/me").status_code == 401
        login(client, "owner")
        assert client.get(f"/api/versions/{vid}/files/proxy.mp4").status_code == 200
        assert client.get(f"/api/versions/{vid}/export/zip").status_code == 200
    with pytest.raises(ValueError, match="new directory"):
        restore(folder, copy)
    next((folder / "media").iterdir()).write_bytes(b"changed")
    with pytest.raises(ValueError, match="Digest mismatch"):
        restore(folder, tmp_path / "broken")
    assert not (tmp_path / "broken").exists()


def test_snapshot_validates_inventory_and_audit(admin, cfg, tmp_path):
    folder = tmp_path / "trusted"
    with pytest.raises(ValueError, match="new directory"):
        create(cfg, cfg.data / "nested")
    assert create(cfg, folder) == 1
    index = folder / "cutpact-snapshot.json"
    info = json.loads(index.read_bytes())
    info["files"]["../extra"] = "unused"
    index.write_text(json.dumps(info))
    with pytest.raises(ValueError, match="inventory"):
        check(folder)
    with connect(cfg, True) as db:
        db.execute("UPDATE audit SET detail='changed'")
    with pytest.raises(ValueError, match="audit"):
        create(cfg, tmp_path / "bad")
