"""The optional reviewer reads and the machine-only benchmark must stay distinct."""

import hashlib
import json

from cutpact.reports import edit_track
from scripts.build_replays import PUBLIC, SAMPLES


def test_synthetic_replay_index_matches_every_proxy():
    files = PUBLIC / "replays"
    assert {f.stem for f in files.glob("*.json")} == set(SAMPLES)
    count = 0
    for key, (media, expected) in SAMPLES.items():
        record = json.loads((files / f"{key}.json").read_text("utf-8"))
        assert record["video"] == key
        assert hashlib.sha256(media.read_bytes()).hexdigest() == record["sha256"]
        assert record["fps"] == 24 and record["rapidocr"] == "1.4.4"
        assert len(record["readings"]) == expected
        for lines in record["readings"]:
            for line in lines:
                assert line["text"] and 0 <= line["score"] <= 1
                x1, y1, x2, y2 = line["box"]
                assert 0 <= x1 <= x2 <= 1 and 0 <= y1 <= y2 <= 1
        count += len(record["readings"])
    assert count == 1632


def test_known_miss_is_only_recovered_by_review():
    rows = json.loads((PUBLIC / "lab/results.json").read_text("utf-8"))["examples"]
    row = next(r for r in rows if r["case"]["id"] == 14)
    sample = row["case"]
    start = sample["start"]
    assert start == 101 and sample["end"] == start + 1
    for method in ("uniform", "adaptive", "dense", "precise"):
        assert not row[method]["located"] and len(row[method]["frames"]) == 8
        assert start not in row[method]["frames"]
    reads = json.loads((PUBLIC / "replays/14.json").read_text("utf-8"))["readings"]
    assert [n for n, lines in enumerate(reads) if any(sample["text"] in entry["text"] for entry in lines)] == [
        start
    ]


def test_correction_to_clear_rule_marks_selected_frame_only():
    report = {
        "meta": {"duration": 8},
        "rules": {"r": {"label": "无促销贴片"}},
        "findings": [{"rule_id": "r", "status": "clear", "evidence": []}],
    }
    decisions = {"r": {"resolution": "fix", "note": "请删掉\n加赠 --> <i>字幕</i>"}}
    extra = {"rule_id": "r", "frame": 101, "time": 4.208, "in_window": True, "note": "核对贴片"}
    track = edit_track(report, decisions, [extra]).decode("utf-8-sig")
    assert track.count("-->") == 1 and "00:00:04,208 -->" in track
    assert "要求修改 F101" in track and "请删掉 加赠 → 〈i〉字幕〈/i〉" in track
