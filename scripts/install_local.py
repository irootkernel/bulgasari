"""Compile and atomically install standalone bulgasari CLI and paired use-bulgasari skill locally."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import stat
import subprocess
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def compute_tide_tree_digest(skill_root: Path) -> str:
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


def copy_clean_skill_tree(src_dir: Path, dst_dir: Path) -> None:
    st = src_dir.lstat()
    if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode):
        raise RuntimeError(f"Unsafe source skill tree: {src_dir}")

    dst_dir.mkdir(parents=True, mode=0o755)
    for name in sorted(os.listdir(src_dir)):
        if name == ".DS_Store":
            continue
        src_entry = src_dir / name
        dst_entry = dst_dir / name
        est = src_entry.lstat()
        if stat.S_ISLNK(est.st_mode):
            raise RuntimeError(f"Symlink prohibited inside skill tree: {src_entry}")
        if stat.S_ISDIR(est.st_mode):
            copy_clean_skill_tree(src_entry, dst_entry)
        elif stat.S_ISREG(est.st_mode):
            shutil.copy2(src_entry, dst_entry, follow_symlinks=False)
            mode = 0o755 if (est.st_mode & 0o111) else 0o644
            dst_entry.chmod(mode)
        else:
            raise RuntimeError(
                f"Unsupported non-regular entry in skill tree: {src_entry}"
            )


def install_local(
    bin_dir: Path, skills_dir: Path, bun_bin: str = "bun"
) -> dict[str, object]:
    bin_dir.mkdir(parents=True, exist_ok=True)
    skills_dir.mkdir(parents=True, exist_ok=True)

    src_skill = REPO_ROOT / "skills" / "use-bulgasari"
    expected_digest = compute_tide_tree_digest(src_skill)

    pw_root = REPO_ROOT / ".playwright"
    compile_cmd = [
        bun_bin,
        "build",
        "--compile",
    ]
    if pw_root.is_dir():
        compile_cmd.extend(
            [
                "--define",
                f"__BULGASARI_BUILD_PLAYWRIGHT_ROOT__={json.dumps(str(pw_root.resolve()))}",
            ]
        )

    fd, tmp_bin_str = tempfile.mkstemp(prefix=".bulgasari-install-", dir=str(bin_dir))
    os.close(fd)
    tmp_bin = Path(tmp_bin_str)
    compile_cwd = "/tmp" if Path("/tmp").is_dir() else str(Path(tempfile.gettempdir()))
    try:
        compile_cmd.extend(
            [
                str(REPO_ROOT / "src" / "cli" / "main.ts"),
                "--outfile",
                str(tmp_bin),
            ]
        )
        proc = subprocess.run(
            compile_cmd,
            cwd=compile_cwd,
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(
                f"bun build --compile failed:\n{proc.stdout}\n{proc.stderr}"
            )
        tmp_bin.chmod(0o755)

        contract_proc = subprocess.run(
            [str(tmp_bin), "version", "--contract", "--json"],
            cwd=compile_cwd,
            capture_output=True,
            text=True,
            check=True,
        )
        contract = json.loads(contract_proc.stdout)
        cli_digest = contract["paired_skills"][0]["tree_digest"]
        if cli_digest != expected_digest:
            raise RuntimeError(
                f"Paired skill digest mismatch: CLI={cli_digest} vs source={expected_digest}"
            )

        dst_bin = bin_dir / "bulgasari"
        os.replace(tmp_bin, dst_bin)
    finally:
        if tmp_bin.exists():
            tmp_bin.unlink(missing_ok=True)

    stage_skill_parent = Path(
        tempfile.mkdtemp(prefix=".use-bulgasari-stage-", dir=str(skills_dir))
    )
    try:
        staged_skill = stage_skill_parent / "use-bulgasari"
        copy_clean_skill_tree(src_skill, staged_skill)
        staged_digest = compute_tide_tree_digest(staged_skill)
        if staged_digest != expected_digest:
            raise RuntimeError(
                f"Staged skill digest mismatch: {staged_digest} != {expected_digest}"
            )

        dst_skill = skills_dir / "use-bulgasari"
        if dst_skill.exists() or dst_skill.is_symlink():
            backup_skill = stage_skill_parent / "prev-use-bulgasari"
            os.replace(dst_skill, backup_skill)
        os.replace(staged_skill, dst_skill)
        installed_digest = compute_tide_tree_digest(dst_skill)
        if installed_digest != expected_digest:
            raise RuntimeError(
                f"Installed skill digest mismatch: {installed_digest} != {expected_digest}"
            )
    finally:
        shutil.rmtree(stage_skill_parent, ignore_errors=True)

    return {
        "name": contract["tool"]["name"],
        "version": contract["tool"]["version"],
        "binary_path": str(bin_dir / "bulgasari"),
        "binary_bytes": (bin_dir / "bulgasari").stat().st_size,
        "skill_path": str(skills_dir / "use-bulgasari"),
        "skill_digest": installed_digest,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    default_home = Path.home()
    parser.add_argument(
        "--bin-dir",
        default=str(default_home / ".local" / "bin"),
        help="Target directory for standalone bulgasari binary",
    )
    parser.add_argument(
        "--skills-dir",
        default=str(default_home / ".agents" / "skills"),
        help="Target parent directory for paired use-bulgasari skill",
    )
    parser.add_argument(
        "--bun",
        default="bun",
        help="Bun executable name or path",
    )
    args = parser.parse_args(argv)

    summary = install_local(
        Path(args.bin_dir).expanduser().resolve(),
        Path(args.skills_dir).expanduser().resolve(),
        bun_bin=args.bun,
    )
    print(
        f"Installed {summary['name']} v{summary['version']} -> {summary['binary_path']} "
        f"({summary['binary_bytes']} B) and skill {summary['skill_path']} ({summary['skill_digest']})."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
