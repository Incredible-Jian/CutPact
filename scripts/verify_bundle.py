"""Read-only consistency check. Digest equality is not proof of authenticity."""

import argparse
import hashlib
import json
import zipfile
from pathlib import Path

from cutpact.proof import validate_supplement


def verify(path, source=None):
    with zipfile.ZipFile(path, "r") as z:
        if sum(x.file_size for x in z.infolist()) > 256 * 1024**2:
            raise ValueError("Archive exceeds verification budget.")
        if len(z.namelist()) != len(set(z.namelist())):
            raise ValueError("Duplicate entries")
        files = {name: h for h, name in (x.split("  ", 1) for x in z.read("SHA256SUMS").decode().splitlines())}
        if set(files) != (set(z.namelist()) - {"SHA256SUMS"}):
            raise ValueError("Missing or extra entry")
        for name, h in files.items():
            if hashlib.sha256(z.read(name)).hexdigest() != h:
                raise ValueError(f"File differs: {name}")
        payload = json.loads(z.read("review.json"))
        report = payload["report"]
        source_hash = report["source_sha256"]
        if payload["version"]["sha256"] != source_hash:
            raise ValueError("Source hash mismatch")
        proof = json.dumps(
            {k: report[k] for k in ("rules", "findings", "evidence")},
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
        if hashlib.sha256(proof).hexdigest() != report["evidence_digest"]:
            raise ValueError("Evidence digest mismatch")
        for row in report["findings"]:
            if row["rule_id"] not in report["rules"]:
                raise ValueError("Unknown requirement")
            for key in row["evidence"]:
                event = report["evidence"][key]
                if event.get("frame") and "frames/" + event["frame"] not in files:
                    raise ValueError("Evidence image missing")
        extra_ids = set()
        for entry in payload.get("supplements", []):
            sid = entry["id"]
            if sid in extra_ids:
                raise ValueError("Duplicate supplemental record")
            extra_ids.add(sid)
            filename = f"supplements/{sid}.jpg"
            if filename not in files:
                raise ValueError("Missing supplemental frame")
            validate_supplement(entry, z.read(filename), report, payload["version"]["id"])
        if {n for n in files if n.startswith("supplements/")} != {f"supplements/{s}.jpg" for s in extra_ids}:
            raise ValueError("Unexpected supplemental frame")
        if source:
            with Path(source).open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != source_hash:
                    raise ValueError("Wrong source video")
        return {
            "entries": len(files),
            "supplements": len(extra_ids),
            "source_checked": bool(source),
            "evidence_digest": report["evidence_digest"],
        }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    print(json.dumps(verify(args.archive, args.source), indent=2))
