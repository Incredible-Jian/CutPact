import io

import pytest

from scripts import fetch_asr


class Reply(io.BytesIO):
    def __init__(self, payload, status=200, interval=""):
        super().__init__(payload)
        self.status = status
        self.headers = {"Content-Range": interval}


@pytest.mark.parametrize("status", [200, 206])
def test_retry_preserves_progress_or_restarts_when_ranges_unsupported(monkeypatch, tmp_path, status):
    monkeypatch.setattr(fetch_asr, "ARCHIVE_BYTES", 8)
    monkeypatch.setattr(fetch_asr.time, "sleep", lambda _: None)
    calls = []

    def serve(req, timeout):
        calls.append(req.get_header("Range"))
        if len(calls) == 1:
            return Reply(b"123")
        return Reply(b"45678", 206, "bytes 3-7/8") if status == 206 else Reply(b"12345678")

    monkeypatch.setattr(fetch_asr.urllib.request, "urlopen", serve)
    arc = tmp_path / "part"
    fetch_asr.download(arc)
    assert arc.read_bytes() == b"12345678" and calls == [None, "bytes=3-"]


def test_wrong_model_archive_preserves_current_install(tmp_path):
    dest = tmp_path / "models"
    dest.mkdir()
    f = dest / "tokens.txt"
    f.write_bytes(b"existing")
    archive = tmp_path / "bad.tar.bz2"
    archive.write_bytes(b"wrong")
    with pytest.raises(ValueError, match="digest"):
        fetch_asr.install(dest, archive)
    assert f.read_bytes() == b"existing" and not (dest / "model.int8.onnx").exists()


def test_inconsistent_range_is_rejected(monkeypatch, tmp_path):
    monkeypatch.setattr(
        fetch_asr.urllib.request, "urlopen", lambda *a, **k: Reply(b"bad", 206, "bytes 2048-2050/4096")
    )
    with pytest.raises(ValueError, match="range"):
        fetch_asr.download(tmp_path / "arc")


def test_bounded_model_response(monkeypatch, tmp_path):
    monkeypatch.setattr(fetch_asr, "ARCHIVE_BYTES", 3)
    monkeypatch.setattr(fetch_asr.urllib.request, "urlopen", lambda *a, **k: Reply(b"big!"))
    with pytest.raises(ValueError, match="size"):
        fetch_asr.download(tmp_path / "arc")
