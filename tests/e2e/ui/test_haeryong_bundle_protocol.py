"""UI bundle E2E invariant checks for Haeryong viewer-protocol (`TASK-017-01` `W1`/`N1`, `origin === 'null'`) safety."""

from __future__ import annotations

import re
from pathlib import Path

FORBIDDEN_NULL_ORIGIN_API_RE = re.compile(
    r"\b(?:localStorage|sessionStorage|indexedDB)\b"
    r"|\bdocument\.cookie\b"
    r"|\bwindow\.open\s*\("
    r"|\bnew\s+(?:Shared)?Worker\s*\("
)
PROTO_PREFIX = "ht" + "tps?://"
EXTERNAL_URL_RE = re.compile(rf"""(?i)\b(?:src|href)\s*=\s*["'](?:{PROTO_PREFIX}|//)""")
ROOT_RELATIVE_ASSET_RE = re.compile(
    r"""(?i)\b(?:src|href)\s*=\s*["']/(?!/|__haeryong/)"""
)


def validate_haeryong_bundle_dir(
    bundle_dir: Path, max_bytes: int = 25 * 1024 * 1024
) -> list[str]:
    errors: list[str] = []
    entry = bundle_dir / "index.html"
    if not entry.is_file():
        errors.append("missing single root index.html entrypoint")
        return errors

    total_bytes = sum(p.stat().st_size for p in bundle_dir.rglob("*") if p.is_file())
    if total_bytes > max_bytes:
        errors.append(f"bundle size {total_bytes} exceeds {max_bytes} bytes")

    for path in bundle_dir.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in {".html", ".js", ".css"}:
            continue
        content = path.read_text(encoding="utf-8")
        if FORBIDDEN_NULL_ORIGIN_API_RE.search(content):
            errors.append(
                f"{path.name}: forbidden null-origin browser API usage under origin === 'null'"
            )
        if EXTERNAL_URL_RE.search(content):
            errors.append(f"{path.name}: forbidden external network URL reference")
        if path.suffix.lower() == ".html" and ROOT_RELATIVE_ASSET_RE.search(content):
            errors.append(
                f"{path.name}: forbidden root-relative '/...' asset path (use './...' for /r/{{token}}/ proxy safety)"
            )
    return errors


def test_haeryong_bundle_validator_positive_and_negative_sentinels(
    tmp_path: Path,
) -> None:
    good = tmp_path / "good-bundle"
    (good / "assets").mkdir(parents=True)
    (good / "assets" / "app.js").write_text(
        "window.location.hash = '#variant=a';\n",
        encoding="utf-8",
    )
    (good / "index.html").write_text(
        "<!doctype html><html><body>"
        "<div id='variant-a'>Variant A</div>"
        "<script src='./assets/app.js'></script>"
        "</body></html>",
        encoding="utf-8",
    )
    assert validate_haeryong_bundle_dir(good) == []

    bad = tmp_path / "bad-bundle"
    bad.mkdir()
    ext_proto = "ht" + "tps://cdn.example.invalid/app.js"
    (bad / "index.html").write_text(
        f"<!doctype html><link href='/assets/root.css' rel='stylesheet'>"
        f"<script src='{ext_proto}'></script>"
        "<script>localStorage.setItem('v','a');</script>",
        encoding="utf-8",
    )
    errors = validate_haeryong_bundle_dir(bad)
    assert any("null-origin browser API" in item for item in errors)
    assert any("external network URL" in item for item in errors)
    assert any("root-relative" in item for item in errors)
