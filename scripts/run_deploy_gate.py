"""Stage 1 (`v0.1.0`) pre-bundled sealed-archive packager, 40-frame multi-viewport Playwright matrix, and TIDE v1.0 deploy gate."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def ensure_local_launcher(repo_root: Path) -> Path:
    launcher = repo_root / "bin" / "bulgasari"
    launcher.parent.mkdir(parents=True, exist_ok=True)
    content = (
        "#!/bin/zsh\n"
        "set -euo pipefail\n"
        'SCRIPT_PATH="${0:A}"\n'
        'REPO_ROOT="${SCRIPT_PATH:h:h}"\n'
        'if [[ -z "${PLAYWRIGHT_BROWSERS_PATH:-}" && -d "$REPO_ROOT/.playwright" ]]; then\n'
        '  export PLAYWRIGHT_BROWSERS_PATH="$REPO_ROOT/.playwright"\n'
        "fi\n"
        'exec bun "$REPO_ROOT/src/cli/main.ts" "$@"\n'
    )
    if not launcher.is_file() or launcher.read_text(encoding="utf-8") != content:
        launcher.write_text(content, encoding="utf-8")
    launcher.chmod(0o755)
    return launcher


def collect_runtime_dependency_closure(
    repo_root: Path, root_packages: tuple[str, ...] = ("playwright-core",)
) -> set[str]:
    queue = list(root_packages)
    visited: set[str] = set()
    nm_root = repo_root / "node_modules"

    while queue:
        name = queue.pop()
        if name in visited:
            continue
        dep_dir = nm_root / name
        if not dep_dir.is_dir():
            raise RuntimeError(f"Missing runtime dependency in node_modules: {name}")
        visited.add(name)
        dep_pkg_file = dep_dir / "package.json"
        if dep_pkg_file.is_file():
            dep_pkg = json.loads(dep_pkg_file.read_text(encoding="utf-8"))
            for sub in dep_pkg.get("dependencies") or {}:
                if sub not in visited:
                    queue.append(sub)
            for opt_sub in dep_pkg.get("optionalDependencies") or {}:
                if (nm_root / opt_sub).is_dir() and opt_sub not in visited:
                    queue.append(opt_sub)
    return visited


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def build_darwin_arm64_archive(
    repo_root: Path, build_dir: Path
) -> tuple[Path, Path, str, dict[str, object]]:
    pkg_json = json.loads((repo_root / "package.json").read_text(encoding="utf-8"))
    version = pkg_json["version"]
    stage_root = build_dir / "stage" / "bulgasari"
    runtime_dir = stage_root / "runtime"
    dist_dir = runtime_dir / "dist"
    bin_dir = stage_root / "bin"
    skills_dst = stage_root / "skills" / "use-bulgasari"

    runtime_dir.mkdir(parents=True, mode=0o700)
    dist_dir.mkdir(parents=True, mode=0o700)
    bin_dir.mkdir(parents=True, mode=0o755)
    skills_dst.parent.mkdir(parents=True, mode=0o755)

    # Pre-bundle TypeScript CLI + pure JS libs (`yaml`, `pngjs`, `pixelmatch`) into code-split ESM chunks
    bundle_proc = subprocess.run(
        ["bun", str(repo_root / "scripts" / "bundle_runtime.ts"), str(dist_dir)],
        cwd=str(repo_root),
        capture_output=True,
        text=True,
        check=False,
    )
    if bundle_proc.returncode != 0:
        raise RuntimeError(
            f"Bun.build pre-bundling failed:\n{bundle_proc.stdout}\n{bundle_proc.stderr}"
        )
    bundle_meta = json.loads(bundle_proc.stdout.strip())
    outputs = bundle_meta.get("outputs") or []
    if len(outputs) < 2:
        raise RuntimeError(
            f"Expected code-split lazy chunks from Bun.build, got {len(outputs)} file(s)"
        )

    runtime_pkg = {
        "name": "bulgasari-runtime",
        "version": version,
        "private": True,
        "type": "module",
        "dependencies": {
            "playwright-core": (pkg_json.get("dependencies") or {})["playwright-core"]
        },
    }
    (runtime_dir / "package.json").write_text(
        json.dumps(runtime_pkg, indent=2) + "\n", encoding="utf-8"
    )
    shutil.copytree(repo_root / "skills" / "use-bulgasari", skills_dst)

    closure = collect_runtime_dependency_closure(repo_root, ("playwright-core",))
    nm_dst = runtime_dir / "node_modules"
    nm_dst.mkdir(parents=True)
    for pkg_name in sorted(closure):
        src_pkg = repo_root / "node_modules" / pkg_name
        dst_pkg = nm_dst / pkg_name
        dst_pkg.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(src_pkg, dst_pkg, symlinks=False)

    packaged_launcher = bin_dir / "bulgasari"
    packaged_launcher.write_text(
        "#!/bin/zsh\n"
        "set -euo pipefail\n"
        'SCRIPT_PATH="${0:A}"\n'
        'INSTALL_HOME="${SCRIPT_PATH:h:h}"\n'
        'export BULGASARI_HOME="${BULGASARI_HOME:-$INSTALL_HOME}"\n'
        'exec bun "$INSTALL_HOME/runtime/dist/main.js" "$@"\n',
        encoding="utf-8",
    )
    packaged_launcher.chmod(0o755)

    archive_name = f"bulgasari-v{version}-darwin-arm64.tar.gz"
    archive_path = build_dir / archive_name
    with tarfile.open(archive_path, "w:gz") as tf:
        tf.add(stage_root, arcname="bulgasari")

    digest = sha256_file(archive_path)
    sums_path = build_dir / "SHA256SUMS"
    sums_path.write_text(f"{digest}  {archive_name}\n", encoding="utf-8")
    return archive_path, sums_path, version, bundle_meta


def compute_python_tide_tree_digest(skill_root: Path) -> str:
    st = skill_root.lstat()
    if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode):
        raise RuntimeError(f"Unsafe skill root: {skill_root}")

    entries: list[tuple[bytes, int, int, bytes]] = []

    def walk(cur: Path, prefix: str) -> None:
        for name in os.listdir(cur):
            full = cur / name
            rel = f"{prefix}/{name}" if prefix else name
            fst = full.lstat()
            if stat.S_ISLNK(fst.st_mode):
                raise RuntimeError(f"Symlink in skill tree: {rel}")
            if stat.S_ISDIR(fst.st_mode):
                walk(full, rel)
                continue
            if not stat.S_ISREG(fst.st_mode):
                raise RuntimeError(f"Non-regular file in skill tree: {rel}")
            if name == ".DS_Store":
                continue
            raw = full.read_bytes()
            is_exec = 1 if (fst.st_mode & 0o111) != 0 else 0
            entries.append(
                (
                    rel.encode("utf-8"),
                    is_exec,
                    len(raw),
                    hashlib.sha256(raw).digest(),
                )
            )

    walk(skill_root, "")
    entries.sort(key=lambda item: item[0])

    h = hashlib.sha256()
    h.update(b"tide-tree-sha256/v1\x00")
    for path_bytes, is_exec, size, file_sha in entries:
        h.update(len(path_bytes).to_bytes(8, "big"))
        h.update(path_bytes)
        h.update(bytes([is_exec]))
        h.update(size.to_bytes(8, "big"))
        h.update(file_sha)
    return f"tide-tree-sha256/v1:{h.hexdigest()}"


def verify_sealed_archive_and_matrix(
    repo_root: Path, archive_path: Path, scratch_root: Path
) -> dict[str, float]:
    extract_parent = scratch_root / "isolated-root-kernel"
    extract_parent.mkdir(parents=True, mode=0o700)
    with tarfile.open(archive_path, "r:gz") as tf:
        tf.extractall(extract_parent, filter="data")

    installed_home = extract_parent / "bulgasari"
    installed_home.chmod(0o700)
    launcher = installed_home / "bin" / "bulgasari"
    assert launcher.is_file() and os.access(launcher, os.X_OK)

    # Ensure entry chunk does not eagerly import playwright-core at top level
    entry_js = (installed_home / "runtime" / "dist" / "main.js").read_text(
        encoding="utf-8"
    )
    assert 'from"playwright-core"' not in entry_js
    assert 'from "playwright-core"' not in entry_js

    # 1. Verify skill size (< 10,000 B) and tide-tree-sha256/v1 parity across repo, archive, and CLI contract
    repo_skill_md = repo_root / "skills" / "use-bulgasari" / "SKILL.md"
    assert repo_skill_md.stat().st_size < 10_000
    expected_digest = compute_python_tide_tree_digest(
        repo_root / "skills" / "use-bulgasari"
    )
    packaged_digest = compute_python_tide_tree_digest(
        installed_home / "skills" / "use-bulgasari"
    )
    assert expected_digest == packaged_digest

    env = os.environ.copy()
    env["BULGASARI_HOME"] = str(installed_home)
    env["BULGASARI_TEST_INSTALLED_BINARY"] = str(launcher)

    t0_contract = time.perf_counter()
    contract_proc = subprocess.run(
        [str(launcher), "version", "--contract", "--json"],
        cwd="/tmp",
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    contract_ms = (time.perf_counter() - t0_contract) * 1000.0
    contract = json.loads(contract_proc.stdout)
    assert contract["paired_skills"][0]["tree_digest"] == expected_digest

    # 2. Run full black-box E2E suites (`tests/e2e/system` + `tests/e2e/ui`) against the extracted binary
    pytest_proc = subprocess.run(
        [
            sys.executable,
            "-m",
            "pytest",
            "--color=no",
            "--tb=short",
            str(repo_root / "tests" / "e2e" / "system"),
            str(repo_root / "tests" / "e2e" / "ui"),
        ],
        cwd=str(repo_root),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    if pytest_proc.returncode != 0:
        sys.stderr.write(pytest_proc.stdout + "\n" + pytest_proc.stderr + "\n")
        raise RuntimeError(
            "Black-box pytest E2E failed against packaged BULGASARI_HOME binary"
        )

    # 3. Run full 40-frame multi-viewport (Desktop 1440x900 + Mobile 390x844) x Light/Dark x 5-state Playwright matrix
    matrix_dir = scratch_root / "deploy-matrix"
    matrix_dir.mkdir(parents=True)
    for vid, accent, pad in [
        ("cockpit", "#0d9488", "16px"),
        ("editorial", "#0284c7", "24px"),
    ]:
        (matrix_dir / f"{vid}.html").write_text(
            f"""<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <style>
    body {{ margin: 0; padding: 24px; background: #f7f8fa; color: #141821; font-family: system-ui, sans-serif; font-variant-numeric: tabular-nums; }}
    html[data-theme="dark"] body {{ background: #11141c; color: #f1f5fb; }}
    .card {{ background: #ffffff; border-radius: 16px; padding: {pad}; max-width: 560px; }}
    html[data-theme="dark"] .card {{ background: #1a1f2c; }}
    h1 {{ font-size: 22px; line-height: 32px; margin: 0 0 8px 0; word-break: keep-all; }}
    p {{ font-size: 14px; line-height: 22px; margin: 0 0 16px 0; word-break: keep-all; }}
    button.cta {{ background: {accent}; color: #ffffff; border: 0; border-radius: 8px; padding: 8px 16px; font-weight: 600; }}
  </style>
</head>
<body>
  <section class="card">
    <h1 id="title">불가사리 배포 매트릭스 검증 ({vid})</h1>
    <p id="desc">기본 상태의 한국어 조판과 표면 명도 단차를 검증합니다.</p>
    <button class="cta" type="button">승인 요청</button>
  </section>
  <script>
    window.addEventListener("bulgasari:state", function (e) {{
      var st = (e.detail && e.detail.state) || "default";
      var desc = document.getElementById("desc");
      if (!desc) return;
      if (st === "loading") desc.textContent = "데이터를 불러오는 중입니다...";
      else if (st === "empty") desc.textContent = "표시할 항목이 아직 없습니다.";
      else if (st === "error") desc.textContent = "일시적인 로컬 연결 오류가 발생했습니다.";
      else if (st === "long-text") desc.textContent = "긴 한국어 스트레스 텍스트에서도 어절 단위 줄바꿈(keep-all)과 컨테이너 오버플로우 방지가 안정적으로 유지되는지 확인합니다.";
    }});
  </script>
</body>
</html>""",
            encoding="utf-8",
        )

    matrix_spec = matrix_dir / "variants.yaml"
    matrix_spec.write_text(
        "title: Stage 1 Full 40-Frame Deploy Matrix\n"
        "viewports:\n"
        "  - id: desktop\n"
        "    width: 1440\n"
        "    height: 900\n"
        "  - id: mobile\n"
        "    width: 390\n"
        "    height: 844\n"
        "themes: [light, dark]\n"
        "states: [default, loading, empty, error, long-text]\n"
        "variants:\n"
        "  - id: cockpit\n"
        "    label: Cockpit Dense\n"
        "    entry_html: ./cockpit.html\n"
        "  - id: editorial\n"
        "    label: Editorial Calm\n"
        "    entry_html: ./editorial.html\n",
        encoding="utf-8",
    )

    bundle_out = scratch_root / "haeryong-40-bundle"
    t0_matrix = time.perf_counter()
    v_proc = subprocess.run(
        [
            str(launcher),
            "variants",
            "--spec",
            str(matrix_spec),
            "--bundle-dir",
            str(bundle_out),
            "--json",
        ],
        cwd=str(matrix_dir),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    matrix_sec = time.perf_counter() - t0_matrix
    if v_proc.returncode != 0:
        raise RuntimeError(f"40-frame variants matrix failed: {v_proc.stderr}")
    v_doc = json.loads(v_proc.stdout)
    assert len(v_doc["cells"]) == 40
    assert (bundle_out / "index.html").is_file()
    assert v_doc["total_bytes"] <= 25 * 1024 * 1024

    # 4. Run TIDE-2 clean vs dirty worktree conformance against the packaged binary (plus system `tide check` if installed)
    disp_repo = scratch_root / "tide-conformance-repo"
    disp_repo.mkdir()
    subprocess.run(["git", "init", "-q", "-b", "main", str(disp_repo)], check=True)
    subprocess.run(
        ["git", "-C", str(disp_repo), "config", "user.name", "Deploy Gate"], check=True
    )
    subprocess.run(
        ["git", "-C", str(disp_repo), "config", "user.email", "deploy@example.invalid"],
        check=True,
    )
    (disp_repo / "README.md").write_text("# Conformance\n", encoding="utf-8")
    subprocess.run(["git", "-C", str(disp_repo), "add", "README.md"], check=True)
    subprocess.run(
        ["git", "-C", str(disp_repo), "commit", "-q", "-m", "Init"], check=True
    )

    receipt_sidecar = (
        disp_repo / ".git" / "tide" / "receipts" / "bulgasari" / "deploy-check.json"
    )
    clean_rcpt = subprocess.run(
        [
            str(launcher),
            "golden",
            "compare",
            "-C",
            str(disp_repo),
            "--receipt-json",
            "--receipt-file",
            str(receipt_sidecar),
        ],
        cwd="/tmp",
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert clean_rcpt.returncode == 1
    rcpt_json = json.loads(clean_rcpt.stdout)
    assert rcpt_json["schema"] == "tide.receipt/v1"
    assert rcpt_json["verdict"] == "blocked"
    assert rcpt_json["summary"].startswith("GOLDEN_MISSING:")
    assert receipt_sidecar.is_file()
    assert (receipt_sidecar.stat().st_mode & 0o777) == 0o600

    (disp_repo / "dirty.txt").write_text("untracked\n", encoding="utf-8")
    dirty_rcpt = subprocess.run(
        [str(launcher), "golden", "compare", "-C", str(disp_repo), "--receipt-json"],
        cwd="/tmp",
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert dirty_rcpt.returncode == 2
    err_json = json.loads(dirty_rcpt.stdout)
    assert err_json["schema"] == "tide.error/v1"
    assert err_json["tool"] == {"name": "bulgasari", "version": "0.1.0"}
    assert err_json["error"]["code"] == "WORKTREE_DIRTY"
    assert err_json["error"]["retryable"] is False

    tide_bin = shutil.which("tide")
    if tide_bin:
        tide_env = env.copy()
        tide_env["TMPDIR"] = "/tmp"
        tide_proc = subprocess.run(
            [
                tide_bin,
                "check",
                str(launcher),
                "--cli",
                "--source-root",
                str(repo_root),
                "--expect-worktree-clean",
                "--expect-receipt-cmd",
                "golden",
                "compare",
            ],
            cwd=str(repo_root),
            env=tide_env,
            capture_output=True,
            text=True,
            check=False,
        )
        if tide_proc.returncode != 0:
            sys.stderr.write(tide_proc.stdout + "\n" + tide_proc.stderr + "\n")
            raise RuntimeError(f"tide check failed with exit {tide_proc.returncode}")

    return {
        "contract_ms": round(contract_ms, 1),
        "matrix_sec": round(matrix_sec, 2),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--keep-dist",
        default=None,
        help="Optional out-of-worktree directory to retain packaged tar.gz and SHA256SUMS",
    )
    args = parser.parse_args(argv)

    ensure_local_launcher(REPO_ROOT)

    tmp_base = Path("/tmp") if Path("/tmp").is_dir() else Path(tempfile.gettempdir())
    scratch_root = Path(
        tempfile.mkdtemp(prefix="bulgasari-deploy-gate-", dir=str(tmp_base))
    )
    try:
        build_dir = scratch_root / "dist"
        build_dir.mkdir(parents=True, mode=0o700)
        archive_path, sums_path, version, bundle_meta = build_darwin_arm64_archive(
            REPO_ROOT, build_dir
        )
        metrics = verify_sealed_archive_and_matrix(
            REPO_ROOT, archive_path, scratch_root
        )

        if args.keep_dist:
            out_dist = Path(args.keep_dist).expanduser().resolve()
            if out_dist == REPO_ROOT or REPO_ROOT in out_dist.parents:
                raise RuntimeError("--keep-dist must resolve outside the Git worktree")
            out_dist.mkdir(parents=True, exist_ok=True)
            shutil.copy2(archive_path, out_dist / archive_path.name)
            shutil.copy2(sums_path, out_dist / sums_path.name)

        chunk_count = len(bundle_meta.get("outputs") or [])
        print(
            f"bulgasari deploy gate passed: v{version} darwin-arm64 archive "
            f"({archive_path.stat().st_size} B, {chunk_count} code-split chunks, "
            f"TIDE-1A cold start {metrics['contract_ms']} ms, 40-frame matrix {metrics['matrix_sec']} s)."
        )
        return 0
    finally:
        shutil.rmtree(scratch_root, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
