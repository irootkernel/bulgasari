# Aquarium TO-BE (`First Impact`) & TIDE v1.0 Self-Contained Wire Reference

This document makes `bulgasari` 100% self-contained for isolated development inside this directory alone. It documents:
1. **Aquarium AS-IS (`v0.1.24`/`v0.1.25` host-pinned) vs. TO-BE (`First Impact` / `Aquarium v0.2.0`)** ecosystem architecture, the `ui-design-verification` soft capability slot, `Aquarium-Golden-Approval:` commit enforcement, and post-`INIT-08` **Haeryong** companion docking;
2. **The system-installed `tide` (`v0.1.0`) conformance validator CLI** (`tide check <binary> ...`); and
3. **The complete `TIDE v1.0` wire specification** (`TIDE-CLI`, `TIDE-1A`, `TIDE-1B`, `TIDE-2`, `tide.error/v1`, `tide-tree-sha256/v1` byte framing + 4 official golden vectors, untracked-clean zero-object-write scratch `tree_oid`, atomic `os.Link` / `fs.link` sidecars, `bulgasari clean`, and strict flat `/config.yaml` parsing).

## 1. Aquarium AS-IS vs. TO-BE (`First Impact` / `Aquarium v0.2.0`) Context

### 1.1 Host-Pinned Development Boundary (`ADR-0008`)

- **Current host runtime (AS-IS):** While `bulgasari` is being developed, the developer Mac runs the pinned production Aquarium plugin (`v0.1.24` / `v0.1.25`) alongside `Haeryong` (`v0.1.0`), `Haepari`, `Gaori`, `Mulgae`, `Podway`, and `Gul`.
- **Strict non-interference:** Building, testing, or packaging `bulgasari` inside this repository must **never** write to or replace `~/.local/bin/*`, `~/.agents/skills/*`, `~/.aquarium/`, `~/.root-kernel/bulgasari/`, or live `Haeryong` user databases, and must **never** run `npm install -g` or `bun install -g`.

### 1.2 Aquarium TO-BE (`First Impact` / `Aquarium v0.2.0`) Target Architecture

`bulgasari` is designed natively for **Aquarium `v0.2.0` (`First Impact`)**, **Haeryong** (`viewer-protocol` `TASK-017-01`), and **Gul `I6 v2`** (`/r/{token}/...` & `/rd/{token}/...` reverse proxy):

1. **Unified 21-Skill Harness & Soft Capability Slot (`tool-catalog.json`):**
   - Aquarium `v0.2.0` replaces ~63,000 lines of legacy Python harness scripts and `34` flat skills with **one unified `21`-skill plugin** (`$aquarium:setup-upgrade`, `$aquarium:setup-tools`, `$aquarium:setup-docs`, `$aquarium:setup-tests`, `$aquarium:status`, `$aquarium:agent-work`, `$aquarium:agent-commit`, and Podway-backed `epic-squad` / `epic-handler` / `initiative-commander`) backed by `tool-catalog.json` and `tide_client.py`.
   - `tool-catalog.json` reserves the optional `ui-design-verification` soft slot:
     ```json
     {
       "name": "bulgasari",
       "required": false,
       "capability_slot": "ui-design-verification",
       "min_version": "0.1.0",
       "capabilities_provided": [
         "ui-style-extract/v1",
         "ui-variants-studio/v1",
         "ui-aesthetic-critique/v1",
         "ui-capture-golden/v1",
         "haeryong-bundle/v1"
       ],
       "fallback_when_absent": "none"
     }
     ```
   - **Honest Staged Capability Rollout:** `bulgasari` advertises **only** capabilities implemented in the current release (`Stage 1` `v0.1.0` advertises the 5 capabilities above; `Stage 2` adds `"ui-storyboard/v1"`; `Stage 3` adds `"ui-cross-platform-parity/v1"`). Backend-only repositories with no `design/` directory skip `bulgasari` checks with zero friction.
2. **Stage-First Workflow, `receipt_gate.py`, and `Aquarium-Golden-Approval:` Gate:**
   - Tracked `evidence/aquarium/` folders are retired in `Aquarium v0.2.0`. Callers **stage all UI code, styles, assets, tokens, and docs first** (leaving **zero** unstaged diffs and **zero** non-ignored untracked files), then run `bulgasari critique --receipt-file <dest>` or `bulgasari golden compare --receipt-file <dest>`.
   - `receipt_gate.py` (`$aquarium:agent-commit`) verifies the sidecar under `<git-path>/tide/receipts/bulgasari/<caller-id>.json` matches `staged tree_oid` (`verdict == "pass"`), appends `Aquarium-Receipt: bulgasari <op> <run_id> pass`, and **blocks any commit modifying `**/goldens/**` unless an explicit `Aquarium-Golden-Approval: <decision-ref>` trailer authorized by Master is present**.
   - `Podway v0.3.0` stays 100% pure engineering workflow guard (no storyboard or UI logic inside `Podway`; Stage 2 `storyboard`/`replay` lives inside `bulgasari`).
3. **Post-`INIT-08` `Haeryong` Companion Skill & `Haepari` Advisory Lock Reuse:**
   - `bulgasari` ships **zero standalone web server, zero SQLite comment DB, and zero MCP tools (`0` MCP)**. Visual artifacts (`variants`, `report`) compile into static root-`index.html` directories (`--bundle-dir`) handed off to `Haeryong` (`plan`, `decision_request`, `result_report`), which already provides local browser viewing, anchored review notes, version history, and Gul Cockpit Tailnet proxying (`I6 v2`). Once Gul finishes `INIT-08`, `Haeryong` registers `"stack-diagram, use-bulgasari"` in `companion_skills`.
   - Packaged installation extracts self-contained runtime files under `${BULGASARI_HOME:-${ROOT_KERNEL_HOME:-~/.root-kernel}/bulgasari}` (`0700`) with a thin wrapper at `~/.local/bin/bulgasari`.

## 2. System-Installed `tide` (`v0.1.0`) CLI Validator Guide

The `tide` (`v0.1.0`) conformance validator CLI is **installed on the host system (`PATH`)**. Run the installed `tide` binary directly against the `bulgasari` launcher during `EPIC-001`–`EPIC-005` and inside `make test-deploy`.

### 2.1 `tide` CLI Commands and Options

*(Note: The executable name is `tide` with subcommand `check` — i.e., `tide check <binary>`, NOT `tide-check`.)*

```bash
tide version [--json]
tide --version
tide help [check | version | help]

tide check <binary> [--cli] [--mcp] [--json] [--repo <path>] [--source-root <path>] \
  [--skill-root [<name>=]<path>]... [--allow-digest-prefix <prefix>] [--allow-legacy-version] \
  [--expect-worktree-clean] [--expect-mcp-receipt-tool <name>] [--expect-mcp-receipt-args <json>] \
  [--expect-receipt-cmd <arg>...]
```

- **Exit codes:** `0` when all checks `pass` (or are `unverified`/`skip`); `1` when any check reports `fail`; `2` on `tide` usage/environment errors (`tide: <message>` on `stderr`).

### 2.2 Three Mandatory `tide check` Invocation Rules for `bulgasari`

1. **`--expect-receipt-cmd` MUST be the final flag and MUST NOT include `-C`/`--target` or `--receipt-*`:**
   `tide check` consumes all trailing tokens after `--expect-receipt-cmd`, executes `bulgasari` inside its own disposable repository (`cwd`), and injects `--receipt-json` / `--receipt-file <dest>` automatically. Passing `-C` or `--target` after `--expect-receipt-cmd` causes `tide check` to exit `2`!
   - **Canonical `bulgasari` conformance commands (including `--expect-worktree-clean`):**
     ```bash
     TMPDIR=/tmp tide check ./bin/bulgasari --cli --source-root . \
       --expect-worktree-clean --expect-receipt-cmd golden compare
     ```
     *(When run inside `tide check`'s default 1-commit disposable repo that has no `design/` goldens yet, `bulgasari golden compare` cleanly emits a valid `verdict: "blocked"` `tide.receipt/v1` with `exit 1` when clean, and exits `2` with `tide.error/v1` `WORKTREE_DIRTY` when `tide check --expect-worktree-clean` plants an untracked/unstaged mutation — passing every `tide2.*` and `tide2.git.worktree-clean` probe offline without needing a live dev server! You can also run `--repo <seeded-fixture-repo> --expect-receipt-cmd critique --html design/fixture.html`.)*
2. **`TMPDIR` MUST resolve outside any Git repository and outside `--source-root` / `--skill-root`:**
   `tide check` verifies `TMPDIR` is outside Git via `git rev-parse --git-dir` and exits `2` otherwise. Always pass `TMPDIR=/tmp`.
3. **Any `--repo <path>` passed to `tide check` MUST have `>= 1` commit (`HEAD` born) and a clean working tree** (no untracked files, no `.tide-check-sub` file/symlink).

### 2.3 Full `tide check --cli --expect-worktree-clean` Probe Checklist for `bulgasari`

- **Zero-Access Contract & Skill Digest (`cli.contract.*`, `tide1.contract.*`, `tide1.skill.*`):** `version --contract --json` exits `0` under `chmod 0000` homes and monitored proxy ports; rejects `--contract` without `--json` (exit `2`, empty `stdout`); validates all 6 required `surfaces` (`receipt` `"file"` -> `clean` `"workspace"` rule); and matches `skills/use-bulgasari` `tide-tree-sha256/v1`.
- **Version, Help & Errors (`cli.version.*`, `cli.help`, `cli.error.invalid-usage`):** `version` -> `bulgasari v0.1.0\n`; `version --json` -> `{"name":"bulgasari","version":"0.1.0"}\n` (**bare SemVer without leading `v`**); `-h`/`--help`/`help`/`help version` -> exit `0`; unknown flag in contract/receipt mode -> `tide.error/v1` `INVALID_USAGE` (exit `2`).
- **Doctor & Targets (`cli.doctor.*`, `cli.target.*`, `tide1.doctor.*`):** `doctor` without `-C`/`--target` emits `target: {"kind": "none", "root": null}` (zero filesystem writes); `-C <rel>`, `-C <repo>/`, `-C <symlink-parent>/repo`, and `-C <repo>/.tide-check-sub` emit `target: {"kind": "repo", "root": "<canonical-worktree-root>"}`; symlinked repo root or internal symlink fails with `REPOSITORY_SYMLINKED` (exit `2`); `-C a --target b` fails with `INVALID_USAGE` (exit `2`).
- **Clean (`cli.clean.*`):** Supports both `"workspace"` (when `-C`/`--target` is passed, or when run inside a Git repo cleaning `<git-path>/tide/receipts/bulgasari/*.json` while preserving sibling `<git-path>/tide/receipts/bulgasari-sibling/*.json`) and `"global"` (`--global` or outside repo cleaning `<BULGASARI_HOME>/runs/*` caches while preserving `<BULGASARI_HOME>/config.yaml`).
- **Untracked-Clean `TIDE-2` Receipts (`tide2.*`, `tide2.git.worktree-clean`):** `--receipt-json` and `--receipt-file` emit `<= 2,048` B minimal-escaped `tide.receipt/v1` (`pass` -> `0`, `fail`/`blocked` -> `1`), refuse unstaged tracked edits or non-ignored untracked files with `tide.error/v1` `WORKTREE_DIRTY` (exit `2`), leave `.git/objects` and `.git/index` completely untouched, create `0700` `tide/receipts/bulgasari` dirs via `lstat` and `0600` sidecars via hard-link (`fs.linkSync`), refuse existing targets with `RECEIPT_TARGET_EXISTS` (exit `2`), and refuse symlinked `<git-dir>/tide` with `REPOSITORY_SYMLINKED` (exit `2`).

## 3. Normative `TIDE v1.0` JSON Schemas for `bulgasari`

### 3.1 `tide.contract/v1` (`bulgasari version --contract --json`)

- Open root (`additionalProperties: true`), closed nested objects (`additionalProperties: false`), **all 6 `surfaces` keys required**, and `onlySupportedKey` enforced (`mcp` and `config` MUST be exact `{"supported": false}`).
- Exact Stage 1 (`v0.1.0`) `tide.contract/v1` document:
  ```json
  {
    "schema": "tide.contract/v1",
    "tide_version": "1.0",
    "tool": {
      "name": "bulgasari",
      "version": "0.1.0",
      "revision": null,
      "target_platform": "darwin/arm64"
    },
    "surfaces": {
      "doctor": {
        "supported": true,
        "target_kind": "repo",
        "target_flag": "--target"
      },
      "receipt": {
        "supported": true,
        "commands": ["critique", "capture", "golden"],
        "modes": ["stdout", "file"]
      },
      "mcp": {
        "supported": false
      },
      "service": {
        "supported": false,
        "transport": "none"
      },
      "clean": {
        "supported": true,
        "scopes": ["workspace", "global"]
      },
      "config": {
        "supported": false
      }
    },
    "paired_skills": [
      {
        "name": "use-bulgasari",
        "relative_source_dir": "skills/use-bulgasari",
        "tree_digest": "tide-tree-sha256/v1:<64-lowercase-hex>"
      }
    ],
    "capabilities": [
      "ui-style-extract/v1",
      "ui-variants-studio/v1",
      "ui-aesthetic-critique/v1",
      "ui-capture-golden/v1",
      "haeryong-bundle/v1"
    ],
    "schemas": [
      "tide.contract/v1",
      "tide.doctor/v1",
      "tide.receipt/v1",
      "tide.error/v1",
      "bulgasari.tokens/v1",
      "bulgasari.critique/v1",
      "bulgasari.variants/v1",
      "bulgasari.golden-compare/v1",
      "bulgasari.golden-propose/v1",
      "bulgasari.report/v1"
    ]
  }
  ```

### 3.2 `tide.doctor/v1`, `tide.receipt/v1` (`<= 2,048` B), and `tide.error/v1`

- **`tide.doctor/v1`:** Closed objects (`additionalProperties: false` on root, `tool`, `target`, and `checks[]` items, with required `remediation: string[]` and `checks[]: {id, status: "pass"|"warn"|"fail", summary}`). `target` is `{"kind":"none","root":null}` when `-C`/`--target` is omitted, or `{"kind":"repo","root":"<canonical-worktree-root>"}` when `-C`/`--target` is supplied. `service_state` is `"not_applicable"` (rendered as `bulgasari v<version> — <status> (service: n/a)` followed by `[<status>] <id>: <summary>` and `  fix: <item>` in human mode). Missing Playwright Chromium browser reports `"warn"` -> `status: "degraded"` (`exit 0`, non-blocking for pure static token/bundle commands, while capture/URL-critique commands emit `verdict: "blocked"` `ENV_INCONCLUSIVE` at execution time); unsafe symlinked `<BULGASARI_HOME>` reports `"fail"` -> `status: "blocked"` (`exit 1`).
- **`tide.receipt/v1`:** Closed objects (`root`, `tool`, `subject`, `counts` — **no extra fields such as `reason_code` inside `tide.receipt/v1`!** Encode `ENV_INCONCLUSIVE` or `GOLDEN_MISSING` at the start of `summary`, e.g., `"GOLDEN_MISSING: 0 baseline images under design/**/goldens"` while keeping `reason_code` in native `bulgasari.critique/v1` / `bulgasari.golden-compare/v1` JSON output!).
  - Required keys: `schema` (`"tide.receipt/v1"`), `tool` (`{"name":"bulgasari","version":"0.1.0"}`), `operation` (`"critique" | "capture" | "golden-compare"`), `run_id` (`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`), `verdict` (`"pass" | "fail" | "blocked"`), `subject` (`{"kind":"git-staged","root":"<canonical-root>","head_oid":"<hex>|null","tree_oid":"<hex>"}`), `counts` (`{"blocking":int,"warnings":int,"total_checked":int}` where `verdict == "pass"` requires `blocking == 0`), `summary` (`<= 256` UTF-8 B), `artifact_ref` (`null` or external bundle path strictly outside `subject.root`), `correlation_refs` (`<= 16` items `<= 256` B each), `finished_at` (UTC `YYYY-MM-DDTHH:MM:SSZ`).
  - **Stream Discipline & `ReduceReceipt`:** `--receipt-json` writes 1 compact JSON line to `stdout` (`stderr` empty); `--receipt-file`-only mode keeps `stdout` native (`tide.error/v1` on `stderr` on exit `2`); combined `--receipt-json --receipt-file` writes identical compact `tide.receipt/v1` bytes to both. Note that JavaScript `JSON.stringify` already leaves `U+2028`/`U+2029` and `< > &` unescaped as raw UTF-8 (matching `TIDE`'s minimal escaping!), provided lone UTF-16 surrogates are sanitized to `U+FFFD` first. Reduce oversized receipts in strict order: cap `summary <= 256` UTF-8 B (`...`) -> shorten `summary` code-point-by-code-point -> drop trailing `correlation_refs` -> `RECEIPT_TOO_LARGE` (exit `2`).
- **`tide.error/v1` (Closed Object `{schema, tool, error: {code, message <= 512 B, retryable}}` with 11-Code Enum):** `INVALID_USAGE`, `REPOSITORY_SYMLINKED`, `NOT_A_GIT_REPOSITORY`, `WORKTREE_DIRTY`, `INDEX_UNMERGED`, `SUBJECT_CHANGED`, `RECEIPT_TARGET_EXISTS`, `RECEIPT_WRITE_FAILED`, `RECEIPT_TOO_LARGE`, `SKILL_TREE_UNSAFE`, `INTERNAL_ERROR`.

## 4. `tide-tree-sha256/v1` Framing and Official Golden Vectors

1. Strip trailing `/` and `/.` from `<skill-root>`; `lstatSync(<skill-root>)` must be a regular directory (not a symlink), else `SKILL_TREE_UNSAFE`.
2. Walk recursively via `lstatSync`: recurse into directories (including a directory named `.DS_Store`; empty directories add no entry), fail closed with `SKILL_TREE_UNSAFE` on any non-regular entry (symlink, FIFO, socket, device — even if named `.DS_Store`), skip regular files named `.DS_Store`, and record `(relPosixPath, isExec = (mode & 0o111) !== 0, sizeBigInt64, sha256Raw32Bytes)`.
3. Sort entries bytewise (`Buffer.compare(Buffer.from(a.path), Buffer.from(b.path))`) and feed SHA-256:
   `ASCII("tide-tree-sha256/v1") || 0x00` + per file `uint64_be(byteLen(path)) || pathBytes || uint8(isExec ? 1 : 0) || uint64_be(size) || sha256_32bytes`.

| Golden Vector | Contents (`# Example\n\nUse this skill to run the example.\n` = `46` B, sha256 `60dcd905773171c35f4fd599c66f5df11883ac3b8ddb2118fe22c022468e6c70`) | Expected Digest |
| --- | --- | --- |
| `root-without-files` | Empty directory | `tide-tree-sha256/v1:f5b72e52f775da190b9688ecf3521394bd1181907b8685ac7252cb33b59ac7f2` |
| `empty-directories-ignored` | `SKILL.md` (`0644`, `46` B) + empty dirs `empty/`, `outer/inner/` | `tide-tree-sha256/v1:a40ee5d9d7cfdcb00ef9cbf8b900b38383c04f122e06ab8c07c6b597372bb748` |
| `ds-store-files-ignored` | `SKILL.md` (`0644`, `46` B) + `references/notes.md` (`0644`, `9` B `"Example.\n"`) + `.DS_Store` regular files | `tide-tree-sha256/v1:da11f0b929c47c10a2b5bfd626f7ddc90dc0ae7dd9463f7caadd3447a5d8b836` |
| `executable` | `SKILL.md` (`0644`, `46` B) + `scripts/run.sh` (`0755`, `23` B, sha256 `97b29a636d7ddf7bf3567ae4d48c0f2a9b03943fd808b6efbf74f1dd3db131b7`) | `tide-tree-sha256/v1:0e513b7f3e8a84bc19a019ee2edd759f7fb965a840a30d5ec2f2d4715f0f5109` |

## 5. Target Canonicalization, Untracked-Clean Scratch `tree_oid`, Sidecars, and `/config.yaml`

1. **`canonicalTarget(target, cwd)`:** Step-by-step `.` / `..` resolution with `lstatSync` (rejecting `symlink/..` with `REPOSITORY_SYMLINKED`), upward `lstatSync` walk to `.git` (rejecting symlinked worktree root or internal symlinked subpaths with `REPOSITORY_SYMLINKED`), and `realpathSync` applied **only** to the discovered worktree root directory (allowing OS/parent symlinks above the worktree root such as `/tmp` -> `/private/tmp`).
2. **Untracked-Clean Gate & Zero-Object-Write Scratch `tree_oid`:**
   - Clear `GIT_DIR`, `GIT_COMMON_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES`, and `git rev-parse --local-env-vars`; set `GIT_OPTIONAL_LOCKS=0`.
   - Before and after execution on `git-staged` receipt runs, verify:
     1. `git ls-files --unmerged -z` is empty (`INDEX_UNMERGED` on non-empty).
     2. Unstaged tracked diff `git diff-files --quiet --ignore-submodules --` exits `0` AND `git ls-files --others --exclude-standard -z` is empty (`WORKTREE_DIRTY` exit `2` if either has entries!).
     3. Scratch `GIT_INDEX_FILE=<scratch>/index` (`0600`, `utimesSync` clamped to `<= src.mtime`) + `GIT_OBJECT_DIRECTORY=<scratch>/objects` (`0700`) + `GIT_ALTERNATE_OBJECT_DIRECTORIES=<git-common-dir>/objects`: check `git diff-index --cached --quiet --ita-visible-in-index <tree> --` (`INDEX_UNMERGED` on exit `1`) and compute `git write-tree` (`tree_oid`) with **zero writes to `.git/objects`**. Recheck post-run (`SUBJECT_CHANGED` if `head_oid` or `tree_oid` drifted; `WORKTREE_DIRTY` if the run dirtied the worktree).
3. **Atomic No-Clobber Sidecar (`writeReceipt`) & `/config.yaml`:**
   - Resolve `<git-path>/tide/receipts` via `git -C <root> rev-parse --git-path tide/receipts` (**without** `--path-format=absolute`), `lstatSync` every segment under `<git-dir>` (`tide`, `receipts`, `bulgasari`) creating missing directories with `0700` (`chmodSync(..., 0o700)`) and refusing symlinks (`REPOSITORY_SYMLINKED`), write a `0600` sibling temp file + `fsyncSync` + `closeSync`, publish atomically via **`fs.linkSync(tmp, dest)`** (`EEXIST` -> `RECEIPT_TARGET_EXISTS`), and `unlinkSync(tmp)`.
   - Parse optional `/config.yaml` (`isolation_dir`) using the strict flat `key: value` parser (rejecting BOM, bare `\r`, duplicate keys, nested YAML, relative `isolation_dir`, or `..` segments).
