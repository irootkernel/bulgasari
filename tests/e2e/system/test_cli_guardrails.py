"""System E2E guardrail and negative mutation sentinel checks for bulgasari."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
LINK_CHECKER = REPO_ROOT / "scripts" / "check_markdown_links.py"


def test_package_manifest_pins_bun_and_make_forwarding() -> None:
    package = json.loads((REPO_ROOT / "package.json").read_text(encoding="utf-8"))
    assert package["name"] == "bulgasari"
    assert package["packageManager"].startswith("bun@")
    assert package["scripts"]["test"] == "make test"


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
