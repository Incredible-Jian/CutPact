"""Portable verification for observations acquired after the automatic run."""

import hashlib
import json
import re


def fingerprint(record):
    fields = {k: v for k, v in record.items() if k != "digest"}
    body = json.dumps(fields, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(body.encode()).hexdigest()


def validate_supplement(record, photo, report, version_id):
    if (
        not re.fullmatch("[a-f0-9]{32}", record["id"])
        or record["vid"] != version_id
        or record["rule_id"] not in report["rules"]
        or record["source_sha256"] != report["source_sha256"]
        or record["initial_digest"] != report["evidence_digest"]
        or record["digest"] != fingerprint(record)
        or record["image_sha256"] != hashlib.sha256(photo).hexdigest()
    ):
        raise ValueError("Supplemental frame does not match this report")
    frame = record["frame"]
    rule = report["rules"][record["rule_id"]]
    duration = report["meta"]["duration"]
    start = max(0, duration - rule["seconds"]) if rule.get("window") == "last" else 0
    end = min(duration, rule["seconds"]) if rule.get("window") == "first" else duration
    if (
        type(frame) is not int
        or not 0 <= frame < min(4320, report["meta"].get("proxy_frames", 4320))
        or frame / 24 >= duration
        or record["in_window"] is not (start <= frame / 24 < end)
        or record["time"] != round(frame / 24, 3)
        or record["was_sampled"] is not any(round(t * 24) == frame for t in report["coverage"]["used"])
    ):
        raise ValueError("Supplemental timecode is inconsistent")
