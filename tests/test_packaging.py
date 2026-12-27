import pytest

from scripts.package_release import check_path, sample_report
from scripts.verify_bundle import verify


@pytest.mark.parametrize(
    "path",
    [
        ".studio/private.txt",
        "a/.env.local",
        ".data/core",
        "nested/models/new.gguf",
        "../oops",
        "/etc/file",
        "scratch.db.sqlite3",
        "web/dist/.env",
        "delivery/final.mp4",
        r"a\b.js",
    ],
)
def test_release_deny_private_files(path):
    with pytest.raises(ValueError):
        check_path(path)


def test_public_review_is_complete(tmp_path):
    path = tmp_path / "example.zip"
    sample_report(path)
    check = verify(path)
    assert check["entries"] > 4 and check["supplements"] == 1
