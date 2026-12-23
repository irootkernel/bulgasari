"""UI bundle E2E invariant checks for Haeryong viewer-protocol (`TASK-017-01` `W1`/`N1`, `origin === 'null'`) safety."""

from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]

FORBIDDEN_NULL_ORIGIN_API_RE = re.compile(
    r"\b(?:localStorage|sessionStorage|indexedDB)\b"
    r"|\bdocument\.cookie\b"
    r"|\bwindow\.open\s*\("
    r"|\bnew\s+(?:Shared)?Worker\s*\("
    r"|\bnavigator\.serviceWorker\b"
    r"|\b(?:top|parent)\.location\b"
)
PROTO_PREFIX = "ht" + "tps?://"
EXTERNAL_URL_RE = re.compile(rf"""(?i)\b(?:src|href)\s*=\s*["'](?:{PROTO_PREFIX}|//)""")
ROOT_RELATIVE_ASSET_RE = re.compile(
    r"""(?i)\b(?:src|href)\s*=\s*["']/(?!/|__haeryong/)"""
)


def resolve_cli_command() -> list[str]:
    override = os.environ.get("BULGASARI_TEST_INSTALLED_BINARY", "").strip()
    if override:
        return [override]
    launcher = REPO_ROOT / "bin" / "bulgasari"
    if launcher.is_file() and os.access(launcher, os.X_OK):
        return [str(launcher)]
    return ["bun", str(REPO_ROOT / "src" / "cli" / "main.ts")]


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


def test_cli_variants_and_report_bundles_pass_null_origin_protocol(
    tmp_path: Path,
) -> None:
    """Invoke `bulgasari variants`, `critique`, and `report` end-to-end and verify W1/N1 compliance."""
    work = tmp_path / "studio"
    work.mkdir()
    (work / "va.html").write_text(
        "<!doctype html><html lang='ko'><body style='margin:0;padding:24px;background:#11141c;color:#f1f5fb;'>"
        "<h1 style='font-size:22px;word-break:keep-all;'>시안 A 대시보드</h1></body></html>",
        encoding="utf-8",
    )
    (work / "vb.html").write_text(
        "<!doctype html><html lang='ko'><body style='margin:0;padding:24px;background:#151923;color:#f1f5fb;'>"
        "<h1 style='font-size:22px;word-break:keep-all;'>시안 B 대시보드</h1></body></html>",
        encoding="utf-8",
    )
    spec = work / "variants.yaml"
    spec.write_text(
        "title: E2E Studio\n"
        "viewports:\n"
        "  - id: desktop\n"
        "    width: 800\n"
        "    height: 500\n"
        "themes: [dark]\n"
        "states: [default, loading]\n"
        "variants:\n"
        "  - id: a\n"
        "    label: Variant A\n"
        "    entry_html: ./va.html\n"
        "  - id: b\n"
        "    label: Variant B\n"
        "    entry_html: ./vb.html\n",
        encoding="utf-8",
    )

    variants_bundle = tmp_path / "out-variants"
    proc_v = subprocess.run(
        [
            *resolve_cli_command(),
            "variants",
            "--spec",
            str(spec),
            "--bundle-dir",
            str(variants_bundle),
            "--json",
        ],
        cwd=str(work),
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc_v.returncode == 0, proc_v.stderr
    v_doc = json.loads(proc_v.stdout)
    assert v_doc["schema"] == "bulgasari.variants/v1"
    assert validate_haeryong_bundle_dir(variants_bundle) == []
    index_html = (variants_bundle / "index.html").read_text(encoding="utf-8")
    assert 'id="variant-a"' in index_html
    assert 'id="variant-b"' in index_html
    assert "#variant=" in (variants_bundle / "assets" / "viewer.js").read_text(
        encoding="utf-8"
    )

    # Run critique -> save JSON -> compile Haeryong report bundle
    proc_c = subprocess.run(
        [*resolve_cli_command(), "critique", "--html", str(work / "va.html"), "--json"],
        cwd=str(work),
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc_c.returncode == 0, proc_c.stderr
    crit_json_path = tmp_path / "critique.json"
    crit_json_path.write_text(proc_c.stdout, encoding="utf-8")

    report_bundle = tmp_path / "out-report"
    proc_r = subprocess.run(
        [
            *resolve_cli_command(),
            "report",
            "--from",
            str(crit_json_path),
            "--bundle-dir",
            str(report_bundle),
            "--json",
        ],
        cwd=str(work),
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc_r.returncode == 0, proc_r.stderr
    r_doc = json.loads(proc_r.stdout)
    assert r_doc["schema"] == "bulgasari.report/v1"
    assert validate_haeryong_bundle_dir(report_bundle) == []
