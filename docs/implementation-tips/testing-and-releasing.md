# Testing and Releasing Bulgasari

## Layer Discipline (`aquarium-test-contract/v2`, `Profile: make`)

1. **Sole Root `Makefile` Ownership (`AQTEST-001`):**
   - Keep orchestration strictly in [`Makefile`](../../Makefile) (`test`, `test-prepare`, `test-unit`, `test-int`, `test-e2e` -> `test-e2e-system` + `test-e2e-ui`, `test-deploy`). Never introduce a `typescript-bun` aggregate in `package.json` or `test-offline` targets.
2. **Pure In-Memory Unit Tests (`make test-unit`, `tests/unit/`):**
   - Test OKLCH/APCA (`0.0.98G-4g`) perceptual contrast (`Lc`), spacing/concentric-radius entropy, Hangul line-break/orphan rules, off-token hex blockers, the 4 official `tide-tree-sha256/v1` golden vectors, and `TIDE-CLI` parsers over synthetic DOM/CSS geometry trees with zero browser launches (`AQTEST-004`).
3. **1x-Browser Reuse in Integration Tests (`make test-int`, `tests/integration/`):**
   - Launch headless Chromium **once per Vitest suite** (`beforeAll` / `globalSetup`) against local in-memory/file HTML fixtures (`0` external network requests), isolating per-test `BrowserContext` instances with frozen viewport, locale, `prefers-reduced-motion: reduce`, and `deviceScaleFactor` (`AQTEST-005`).
4. **Split System & UI Black-Box E2E (`make test-e2e-system` & `make test-e2e-ui`):**
   - `test-e2e-system` (`tests/e2e/system/`): Verifies CLI exit codes (`0`/`1`/`2`), bare-SemVer `version --json`, zero-access `/tmp` `version --contract --json`, `clean` (`workspace` & `global`), untracked-clean `TIDE-2` receipt guards, and `BULGASARI_TEST_INSTALLED_BINARY` parity.
   - `test-e2e-ui` (`tests/e2e/ui/`): Verifies generated `Haeryong` `--bundle-dir` directories contain a single root `index.html`, use `./` relative asset paths only (zero root-relative `/...`), stay within `<= 25 MB` (`26,214,400` B), make zero external URL requests, and execute zero `localStorage`/`sessionStorage`/`indexedDB`/`cookie`/`Worker("./...")`/`window.open` calls (`origin === "null"` safe).

## Packaging & Pre-Release Checklist

Follow the normative [Release policy](../ops/release-policy.md): package self-contained runtime artifacts targeting `${BULGASARI_HOME:-${ROOT_KERNEL_HOME:-~/.root-kernel}/bulgasari}` + `~/.local/bin/bulgasari` (never `npm install -g`), confirm honest per-stage `capabilities[]` in `tide.contract/v1`, verify `skills/use-bulgasari` `tide-tree-sha256/v1` parity, pass system-installed `tide` (`v0.1.0`) `TMPDIR=/tmp tide check <launcher> --cli --source-root . --expect-worktree-clean --expect-receipt-cmd golden compare`, and pass `make test` and `make test-deploy`.
