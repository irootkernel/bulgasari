"""System E2E guardrail, TIDE-CLI black-box contract, and negative mutation sentinel checks for bulgasari."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
LINK_CHECKER = REPO_ROOT / "scripts" / "check_markdown_links.py"


def resolve_cli_command() -> list[str]:
    override = os.environ.get("BULGASARI_TEST_INSTALLED_BINARY", "").strip()
    if override:
        return [override]
    launcher = REPO_ROOT / "bin" / "bulgasari"
    if launcher.is_file() and os.access(launcher, os.X_OK):
        return [str(launcher)]
    return ["bun", str(REPO_ROOT / "src" / "cli" / "main.ts")]


def run_bulgasari(
    args: list[str],
    *,
    cwd: Path | None = None,
    extra_env: dict[str, str] | None = None,
) -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    if extra_env:
        env.update(extra_env)
    return subprocess.run(
        [*resolve_cli_command(), *args],
        cwd=str(cwd or Path("/tmp")),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


def test_package_manifest_pins_bun_and_make_forwarding() -> None:
    package = json.loads((REPO_ROOT / "package.json").read_text(encoding="utf-8"))
    assert package["name"] == "bulgasari"
    assert package["packageManager"].startswith("bun@")
    assert package["scripts"]["test"] == "make test"
    assert (REPO_ROOT / "bun.lock").is_file()


def test_cli_version_contract_and_doctor_in_neutral_tmp(tmp_path: Path) -> None:
    human = run_bulgasari(["version"], cwd=tmp_path)
    assert human.returncode == 0
    assert human.stdout == "bulgasari v0.1.0\n"
    assert human.stderr == ""

    bare = run_bulgasari(["version", "--json"], cwd=tmp_path)
    assert bare.returncode == 0
    assert json.loads(bare.stdout) == {"name": "bulgasari", "version": "0.1.0"}

    # Zero-access HOME check for `version --contract --json`
    locked_home = tmp_path / "locked-home"
    locked_home.mkdir(mode=0o700)
    locked_home.chmod(0o000)
    try:
        contract_proc = run_bulgasari(
            ["version", "--contract", "--json"],
            cwd=tmp_path,
            extra_env={"BULGASARI_HOME": str(locked_home / "bulgasari")},
        )
        assert contract_proc.returncode == 0
        assert contract_proc.stderr == ""
        contract = json.loads(contract_proc.stdout)
        assert contract["schema"] == "tide.contract/v1"
        assert contract["surfaces"]["mcp"] == {"supported": False}
        assert contract["surfaces"]["config"] == {"supported": False}
        assert contract["capabilities"] == [
            "ui-style-extract/v1",
            "ui-variants-studio/v1",
            "ui-aesthetic-critique/v1",
            "ui-capture-golden/v1",
            "haeryong-bundle/v1",
        ]
    finally:
        locked_home.chmod(0o700)

    # Doctor without -C/--target emits target.kind == "none" and creates zero files
    bhome = tmp_path / "nonexistent-bhome"
    doc_proc = run_bulgasari(
        ["doctor", "--contract", "--json"],
        cwd=tmp_path,
        extra_env={"BULGASARI_HOME": str(bhome)},
    )
    assert doc_proc.returncode == 0
    assert not bhome.exists()
    doc = json.loads(doc_proc.stdout)
    assert doc["schema"] == "tide.doctor/v1"
    assert doc["target"] == {"kind": "none", "root": None}
    assert doc["service_state"] == "not_applicable"


def test_cli_clean_workspace_and_global_scopes(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    repo.mkdir()
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    own = repo / ".git" / "tide" / "receipts" / "bulgasari"
    sibling = repo / ".git" / "tide" / "receipts" / "bulgasari-sibling"
    own.mkdir(parents=True)
    sibling.mkdir(parents=True)
    (own / "r1.json").write_text("{}\n", encoding="utf-8")
    (sibling / "r2.json").write_text("{}\n", encoding="utf-8")

    clean_ws = run_bulgasari(
        ["clean", "-C", str(repo), "--all", "--json"], cwd=tmp_path
    )
    assert clean_ws.returncode == 0
    ws_payload = json.loads(clean_ws.stdout)
    assert ws_payload["scope"] == "workspace"
    assert ws_payload["removed_count"] == 1
    assert not (own / "r1.json").exists()
    assert (sibling / "r2.json").exists()

    bhome = tmp_path / "bhome"
    (bhome / "runs" / "r01").mkdir(parents=True)
    (bhome / "runs" / "r01" / "frame.png").write_bytes(b"png")
    (bhome / "config.yaml").write_text(
        "schema: aquarium.repo-config/v1\n", encoding="utf-8"
    )

    clean_global = run_bulgasari(
        ["clean", "--global", "--all", "--json"],
        cwd=tmp_path,
        extra_env={"BULGASARI_HOME": str(bhome)},
    )
    assert clean_global.returncode == 0
    g_payload = json.loads(clean_global.stdout)
    assert g_payload["scope"] == "global"
    assert g_payload["removed_count"] == 1
    assert not (bhome / "runs" / "r01").exists()
    assert (bhome / "config.yaml").exists()


def test_markdown_link_checker_negative_mutation_sentinel(tmp_path: Path) -> None:
    """Prove link/anchor guardrail fails closed on broken anchors and skill link escapes (AQTEST-014)."""
    repo = tmp_path.resolve()
    doc = repo / "README.md"
    doc.write_text(
        "# Demo\n\nBroken [section](#nonexistent-anchor).\n", encoding="utf-8"
    )

    proc = subprocess.run(
        [sys.executable, "-I", "-B", str(LINK_CHECKER), "--repository", str(repo)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 1
    assert "nonexistent-anchor" in proc.stderr

    skills_dir = repo / "skills" / "use-bulgasari"
    skills_dir.mkdir(parents=True)
    doc.write_text("# Demo\n", encoding="utf-8")
    (skills_dir / "SKILL.md").write_text(
        "# Skill\n\nEscaping [root](../../README.md).\n",
        encoding="utf-8",
    )
    proc_escape = subprocess.run(
        [sys.executable, "-I", "-B", str(LINK_CHECKER), "--repository", str(repo)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc_escape.returncode == 1
    assert "escapes skills/use-bulgasari/" in proc_escape.stderr
