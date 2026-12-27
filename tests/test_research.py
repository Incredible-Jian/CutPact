import hashlib
import json

from cutpact.config import ROOT
from scripts.verify_research import run


def test_published_evaluation_recomputes():
    assert run() == {"videos": 240, "ocr_calls": 6048}


def test_public_lab_trace_matches_frozen_results():
    lab = ROOT / "web" / "public" / "lab"
    raw = ROOT / "research" / "holdout-results"
    rows = [json.loads(line) for line in (raw / "raw.jsonl").read_text("utf-8").splitlines()]
    site = json.loads((lab / "results.json").read_text("utf-8"))
    assert site["summary"] == json.loads((raw / "summary.json").read_text("utf-8"))
    for row in site["examples"]:
        case = row["case"]["id"]
        assert row == rows[case]
        assert (lab / f"{case}.mp4").is_file()


def test_public_showcase_files_and_sources():
    web = ROOT / "web" / "public" / "showcase"
    data = json.loads((web / "project.json").read_text("utf8"))
    for v in data["versions"]:
        meta = v["report"]
        source = ROOT / "examples" / v["filename"]
        assert hashlib.sha256(source.read_bytes()).hexdigest() == meta["source_sha256"] == v["sha256"]
        frames = {e["frame"] for e in meta["evidence"].values() if e.get("frame")}
        assert frames == {f.name for f in (web / v["id"]).glob("*.jpg")}
        assert all(key in meta["evidence"] for f in meta["findings"] for key in f["evidence"])
        proof = json.dumps(
            {k: meta[k] for k in ("rules", "findings", "evidence")},
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
        assert hashlib.sha256(proof).hexdigest() == meta["evidence_digest"]
        assert (web / v["id"] / "proxy.mp4").is_file()
