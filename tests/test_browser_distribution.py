"""Regression checks for the public, unprivileged edition without launching a browser."""

import hashlib
import json
import re
import tomllib

import pytest

from cutpact import __version__
from research.voice_score import DEFAULT
from research.webflash import summarize
from scripts.portable_check import LICENSE_FILES, SAMPLES, safe_read
from scripts.web_models import ALPHABET_HASH, INPUTS, ROOT, VOICE, WASM, WASM_HASH, WEB, verified


def test_six_pinned_assets_match_both_loaders():
    source = (WEB / "src/quick/weights.ts").read_text("utf8")
    matches = re.findall(r"\['([\w.-]+)', (\d+), '([0-9a-f]{64})'\]", source)
    declared = {name: digest for name, _, digest in matches}
    assert len(matches) == len(declared) == 6
    assert declared == {
        WASM: WASM_HASH,
        "alphabet-v4.txt": ALPHABET_HASH,
        **{key: v[1] for key, v in INPUTS.items()},
        **VOICE,
    }
    lengths = {name: int(size) for name, size, _ in matches}
    assert sum(lengths.values()) == 56_834_282
    speech = json.loads(DEFAULT.read_text("utf8"))["assets"]
    assert (speech["q8"], speech["tokens"], speech["wasm"]) == (
        VOICE["voice-zh-q8.bin"],
        VOICE["voice-zh.txt"],
        WASM_HASH,
    )
    for name, digest in VOICE.items():
        path = WEB / "engine-source" / name
        if path.is_file():
            assert len(verified(path.read_bytes(), digest)) == lengths[name]
        else:
            # The compiled team studio archive intentionally omits the browser-only weights.
            assert (ROOT / "BUILD.txt").is_file()


def test_portable_uses_only_original_public_fixtures_and_notices(tmp_path):
    for name in SAMPLES:
        assert len(safe_read(WEB / "public", name)) > 0
    for name in LICENSE_FILES:
        assert len(safe_read(WEB / "engine-notices", name)) > 0
    folder = tmp_path / "isolated"
    folder.mkdir()
    (tmp_path / "outside.txt").write_text("not a project input")
    with pytest.raises(ValueError):
        safe_read(folder, "../outside.txt")
    with pytest.raises(ValueError):
        verified(b"short", hashlib.sha256(b"verified").hexdigest())


def test_all_release_versions_agree():
    package = json.loads((WEB / "package.json").read_text("utf8"))
    lock = json.loads((WEB / "package-lock.json").read_text("utf8"))
    project = tomllib.loads((ROOT / "pyproject.toml").read_text("utf8"))
    assert (
        project["project"]["version"]
        == __version__
        == package["version"]
        == lock["version"]
        == lock["packages"][""]["version"]
    )
    assert package["dependencies"] == lock["packages"][""]["dependencies"]


def test_webflash_first_pairs_are_recomputable():
    rows = [
        json.loads(line)
        for line in (ROOT / "research/webflash-results/raw.jsonl").read_text("utf8").splitlines()
    ]
    report = summarize(rows)
    assert (report["positive"], report["negative"]) == (48, 24)
    assert (report["uniform"]["localized"], report["quick"]["localized"]) == (21, 30)
    assert report["quick"]["by_length"] == {"1": 1, "2": 2, "4": 5, "8": 7, "15": 8, "24": 7}
    assert report["paired"]["quick_only"] == 13 and report["paired"]["uniform_only"] == 4
    assert not report["uniform"]["negative_alerts"] and not report["quick"]["negative_alerts"]
    rows[3]["quick"]["times"].pop()
    with pytest.raises(ValueError, match="ten unique"):
        summarize(rows)


def test_paired_sequential_holdout_has_no_reused_video_and_preserves_counterexamples():
    def load(name):
        return [json.loads(s) for s in (ROOT / f"research/{name}/raw.jsonl").read_text("utf8").splitlines()]

    earlier = load("webflash-results")
    rows = load("webflash2-results")
    assert not ({v["case"]["sha256"] for v in earlier} & {v["case"]["sha256"] for v in rows})
    score = summarize(rows, True)
    assert (score["n"], score["positive"], score["negative"]) == (72, 48, 24)
    assert (score["quick"]["localized"], score["sequential"]["localized"]) == (27, 34)
    assert score["quick"]["by_length"] == {"1": 1, "2": 2, "4": 3, "8": 5, "15": 8, "24": 8}
    assert score["sequential"]["by_length"] == {"1": 5, "2": 6, "4": 4, "8": 4, "15": 7, "24": 8}
    assert score["paired"] == {
        "quick_only": 2,
        "sequential_only": 9,
        "difference": 0.14583,
        "interval": [0.02083, 0.27083],
    }
    assert not score["quick"]["negative_alerts"] and not score["sequential"]["negative_alerts"]
    assert [v["case"]["id"] for v in rows if v["quick"]["hit"] and not v["sequential"]["hit"]] == [2, 23]
    rows[27]["sequential"]["candidates"] = 191
    with pytest.raises(ValueError, match="sequential coverage"):
        summarize(rows, True)


def test_viewer_has_both_arms_escapes_data_and_verifies_mp4_bytes(tmp_path):
    import base64

    from scripts.webflash_viewer import RAW, inputs, page

    raw = RAW.read_bytes()
    original = raw.decode().splitlines()
    first = json.loads(original[0])
    first["chromium"] = "</script><img src=x>"
    original[0] = json.dumps(first, ensure_ascii=False)
    rendered = page("\n".join(original).encode()).decode()
    assert "</script><img" not in rendered
    payload = re.search(r'<script id="record" type="application/json">(.*?)</script>', rendered)
    assert payload
    state = json.loads(payload[1])
    assert len(state["rows"]) == 72
    assert state["score"]["sequential"]["localized"] == 34
    assert state["rows"][0]["chromium"] == first["chromium"]
    code = rendered.rsplit("<script>", 1)[1].split("</script>", 1)[0]
    digest = base64.b64encode(hashlib.sha256(code.encode()).digest()).decode()
    assert "script-src 'sha256-" + digest + "'" in rendered
    (tmp_path / "000.mp4").write_bytes(b"unverified clip")
    with pytest.raises(ValueError, match="evaluated bytes"):
        inputs(tmp_path, raw)


def test_browser_download_link_and_share_image_are_in_sync():
    landing = (WEB / "src/quick/Landing.tsx").read_text("utf8")
    assert f"/releases/download/v{__version__}/CutPact-{__version__}-portable.zip" in landing
    public_image = (ROOT / "docs/images/social.png").read_bytes()
    assert public_image.startswith(b"\x89PNG\r\n\x1a\n")
    assert int.from_bytes(public_image[16:20], "big") == 1200
    assert int.from_bytes(public_image[20:24], "big") == 630
