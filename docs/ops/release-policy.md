# Release Policy

This document is the normative release policy for Bulgasari, designated by root [`AGENTS.md`](../../AGENTS.md). It defines prerequisites and verification gates; it never grants authority to tag, push, install on host, or publish a release without Master's explicit approval.

## Target Environment and Scope

- **Target artifact:** Self-contained `darwin-arm64` packaged runtime archive extracting cleanly into `${BULGASARI_HOME:-${ROOT_KERNEL_HOME:-~/.root-kernel}/bulgasari}` + `~/.local/bin/bulgasari` launcher, `.sha256` checksums, and paired `skills/use-bulgasari` tree (`tide-tree-sha256/v1`).
- **Owner:** Repository maintainers operating through `$aquarium:release-handler` under Master's release and publication approval boundaries.
- **Versioning & Honest Stage Capabilities:** Semantic Versioning (`vMAJOR.MINOR.PATCH`). `bulgasari version --contract --json` must advertise **only** capabilities implemented in that release (`Stage 1` `v0.1.0`: `ui-style-extract/v1`, `ui-variants-studio/v1`, `ui-aesthetic-critique/v1`, `ui-capture-golden/v1`, `haeryong-bundle/v1`; `Stage 2` adds `ui-storyboard/v1`; `Stage 3` adds `ui-cross-platform-parity/v1`).

## Pre-Release Gates and Safe Read-Only Diagnosis

1. **Clean Git worktree & lockfile pin:** Confirm empty `git status --porcelain --untracked-files=all`, canonical `main` branch state, pinned `packageManager` (`bun@1.3.14`), and tracked `bun.lock`.
2. **Release notes & bilingual README alignment:** Reconcile [`CHANGELOG.md`](../../CHANGELOG.md) and confirm [`README.md`](../../README.md) and [`README.ko.md`](../../README.ko.md) match shipped Stage behavior.
3. **Full automated verification (`aquarium-test-contract/v2`):**
   - Pass `make test` (`test-prepare` -> `test-unit` -> `test-int` -> `test-e2e` [`test-e2e-system` -> `test-e2e-ui`]) via `$use-gaori` (`full`).
   - Pass `make test-deploy` via `$use-gaori` (`deploy`).
4. **`TIDE v1.0` & `Haeryong viewer-protocol` (`W1`/`N1`) Verification:**
   - Verify `bulgasari version` outputs 1-line `bulgasari v<version>`, `bulgasari version --json` outputs bare SemVer `{"name":"bulgasari","version":"<version>"}`, and neutral-`/tmp` `bulgasari version --contract --json` exits `0` under zero-access conditions with all 6 required `surfaces` and exact `skills/use-bulgasari` `tide-tree-sha256/v1` parity.
   - Verify `test-e2e-ui` confirms single root `index.html`, `./` relative-only asset paths, `<= 25 MB` bundle cap, zero external network assets, and zero `localStorage`/`sessionStorage`/`indexedDB`/`cookie`/`Worker("./...")`/`window.open` usage.
   - Run the system-installed `tide` (`v0.1.0`) validator: `TMPDIR=/tmp tide check <built-launcher> --cli --source-root . --expect-worktree-clean --expect-receipt-cmd golden compare`.
5. **Host-Pinned Guard (`ADR-0008`):** Building or tagging a release candidate must never overwrite `~/.local/bin/bulgasari`, `~/.root-kernel/bulgasari/`, or `~/.agents/skills/use-bulgasari` on the developer host without separate global-install approval.

## Bounded Release Procedure

1. Settle [`CHANGELOG.md`](../../CHANGELOG.md), [`package.json`](../../package.json) `"version"`, and `src/cli` version constant in one reviewed release diff.
2. Package the `darwin-arm64` distribution archive in an out-of-worktree build directory, compute `SHA256SUMS`, and re-run `BULGASARI_TEST_INSTALLED_BINARY=<staged-launcher> make test-e2e` and `make test-deploy`.
3. Commit `[REL] Release v<version>` via `$aquarium:task-commit` / `$aquarium:agent-commit` and, after separate publication approval, push annotated tag `v<version>` and upload release assets.
4. Record release version, archive SHA-256, and `tide-tree-sha256/v1` for Aquarium's `tool-catalog.json` (`ui-design-verification` soft slot) and post-`Gul INIT-08` `Haeryong` `companion_skills` enrollment.

## Rollback and Escalation

Discard out-of-worktree build directories on pre-publication failures and fix forward on `main`. Never rewrite or delete a published Git tag without Master's explicit destructive-Git authorization. Escalation owner: Master (`irootkernel`).
