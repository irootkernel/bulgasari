# Testing

## Contract

- Contract: `aquarium-test-contract/v2`
- Profile: `make`

The root `Makefile` is the sole top-level test orchestration authority (`AQTEST-001`; `package.json` `"test"` forwards upward to `make test` and leaf scripts are invoked via `bun run --no-install`). `.NOTPARALLEL:` enforces strict serial stage execution (`prepare -> unit -> int -> e2e`), and `test-e2e` delegates serially to `test-e2e-system` and `test-e2e-ui` (`AQTEST-011`).

Automated suites verify OKLCH/APCA color and perceptual-contrast math (`0.0.98G-4g`), 7-point Designer X-Ray geometry/typography detectors (`XRAY-001`..`007`), `Haeryong viewer-protocol` (`TASK-017-01` `W1`/`N1`) `origin === "null"` bundle compliance, untracked-clean `TIDE-2` receipt guards, and CLI wire contracts without quantitative wall-clock assertions (`AQTEST-013`) or prose string matching against `docs/` / `README*.md` (`AQTEST-014`).

## Canonical Commands

- Everyday complete serial gate: `make test`
- Read-only static & structural preparation: `make test-prepare`
- Pure in-memory TypeScript unit tests: `make test-unit`
- Local Playwright/filesystem TypeScript integration tests: `make test-int`
- Aggregate E2E gate (`system -> ui`): `make test-e2e`
- System CLI & `TIDE-1`/`TIDE-2` black-box E2E: `make test-e2e-system`
- `Haeryong` HTML bundle & UI critique E2E: `make test-e2e-ui`
- Heavy multi-viewport / cross-platform deploy-tier gate (disjoint from `make test`): `make test-deploy`

`Makefile` exports non-interactive, zero-auto-install, and offline environment guards (`MISE_AUTO_INSTALL=0`, `MISE_EXEC_AUTO_INSTALL=0`, `NPM_CONFIG_OFFLINE=true`, `CI=1`, `NO_COLOR=1`, `GIT_TERMINAL_PROMPT=0`, `GIT_ALLOW_PROTOCOL=file`, `GIT_PAGER=cat`, `PAGER=cat`, `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1`, `BULGASARI_IGNORE_LOCAL_CONFIG=1`, and empty `PYTEST_ADDOPTS`). Missing `bun`, `node_modules`, or `pytest` dependencies fail closed (`exit 2`) without silent skips (`AQTEST-007`).

## Stage Mapping

| Stage | Boundary & Ownership |
| --- | --- |
| `test-prepare` | Read-only `package.json` / `tsconfig.json` structural parsing, full-repository Markdown relative-link and `#heading-anchor` reachability (`scripts/check_markdown_links.py`), Python harness `ruff format --check` & `ruff check`, TypeScript `tsc --noEmit` (`bun run --no-install typecheck` when dependencies are prepared), conditional `seachart check`, and `git --no-pager diff --check`. |
| `test-unit` | Pure in-memory Vitest suites (`tests/unit/`) covering OKLCH lightness/elevation delta math, APCA `Lc` (`0.0.98G-4g`) contrast calculation, concentric radius (`R_outer = R_inner + padding`) & spacing-grid entropy formulas, Korean typography line-break/orphan detectors, off-token hex blockers, the 4 official `tide-tree-sha256/v1` golden vectors, `TIDE-CLI` option parsing, and Draft 2020-12 JSON Schema validators (`AQTEST-004`). |
| `test-int` | Local-boundary Vitest suites (`tests/integration/`) exercising local headless Playwright fixture capture (1x browser instance reuse per suite, `zero` external network requests), `golden compare` / `golden propose` immutability guards, `Haeryong` root-`index.html` bundle generation (`<= 25 MB`, `./` relative-only asset paths, zero external assets, zero `localStorage`/`sessionStorage`/`indexedDB`/`cookie`/`Worker("./...")`/`window.open`), and untracked-clean scratch `tree_oid` `TIDE-2` receipt generation (`AQTEST-005`). |
| `test-e2e-system` | Black-box Python `pytest` suites (`tests/e2e/system/`) verifying `bulgasari version` (bare-SemVer `--json` and 6-surface `--contract --json` in neutral `/tmp`), `doctor`, `clean` (`workspace` & `global`), `TIDE-2` receipt rejection on dirty/untracked worktrees, `0`/`1`/`2` exit codes, `BULGASARI_TEST_INSTALLED_BINARY` override parity, and negative link/anchor mutation sentinels (`AQTEST-006`). |
| `test-e2e-ui` | Black-box Python `pytest` UI/bundle verification suites (`tests/e2e/ui/`) validating generated `Haeryong viewer-protocol` (`W1`/`N1`) `variants` and `report` HTML bundles under `sandbox="allow-scripts allow-forms allow-popups"` (`origin === "null"`) constraints, `./` relative path enforcement, URL-hash `#variant=` state navigation, and deterministic synthetic UI fixture critique (`AQTEST-006`, `AQTEST-011`). |
| `test-deploy` | Disjoint heavy/compatibility deploy-tier gate (`scripts/run_deploy_gate.py`) packaging the self-contained `darwin-arm64` archive out-of-worktree, extracting it into an isolated `0700` `BULGASARI_HOME`, running the full 40-frame (`Desktop 1440×900` + `Mobile 390×844` × `light`/`dark` × 5 UI states) Playwright `Haeryong` matrix, re-running `BULGASARI_TEST_INSTALLED_BINARY` black-box E2E suites, and verifying `TIDE v1.0` / `TMPDIR=/tmp tide check <launcher> --cli --source-root . --expect-worktree-clean --expect-receipt-cmd golden compare` conformance (`AQTEST-007`). |

All temporary studio captures and test directories allocate outside the Git worktree (`TMPDIR` or `/config.yaml` `isolation_dir`), clean up on pass, and preserve failure artifacts outside the worktree so `git ls-files --others --exclude-standard -z` stays empty (`AQTEST-011`).

## Test Frameworks

| Language and layer | Framework | Dependency evidence | Command | Waiver |
| --- | --- | --- | --- | --- |
| TypeScript unit (`tests/unit/`) | Project-pinned Vitest (`bun run --no-install test:unit`) | `package.json` (`bun@1.3.14`, `vitest`), `bun.lock` generated on dependency prep | `make test-unit` | None |
| TypeScript integration (`tests/integration/`) | Project-pinned Vitest + Playwright Library (`bun run --no-install test:int`) | `package.json` (`vitest`, `playwright-core`) | `make test-int` | None |
| Python black-box system & UI E2E (`tests/e2e/{system,ui}/`) | Native `pytest` functions & plain `assert` | `pyproject.toml`, `requirements.txt` | `make test-e2e-system` / `make test-e2e-ui` | None |

## Gaori Mapping

Outer-layer Gaori wraps root `Makefile` targets via `.gaori/tester.yaml` (`version: 2`), satisfying `timeout_sec(e2e) >= e2e-system + e2e-ui` (`900 >= 300 + 600`) and `timeout_sec(full) >= prepare + unit + int + e2e` (`1800 >= 300 + 300 + 300 + 900`).

| Gaori command ID | Handler | Output family | Parser | Timeout (s) |
| --- | --- | --- | --- | --- |
| `full` | `make test` | Aggregate Make stages | `generic` | `1800` |
| `prepare` | `make test-prepare` | Static JSON, link, Ruff, and `tsc` checks | `generic` | `300` |
| `unit` | `make test-unit` | Vitest (`tests/unit`) | `vitest` | `300` |
| `int` | `make test-int` | Vitest (`tests/integration`) | `vitest` | `300` |
| `e2e` | `make test-e2e` | Aggregate `e2e-system` + `e2e-ui` | `generic` | `900` |
| `e2e-system` | `make test-e2e-system` | Python `pytest` (`tests/e2e/system`) | `pytest` | `300` |
| `e2e-ui` | `make test-e2e-ui` | Python `pytest` (`tests/e2e/ui`) | `pytest` | `600` |
| `deploy` | `make test-deploy` | Heavy Playwright matrix & `tide check` | `generic` | `1200` |

## E2E Environment

`tests/e2e/system/` and `tests/e2e/ui/` invoke the `bulgasari` CLI launcher (or `BULGASARI_TEST_INSTALLED_BINARY`) inside isolated temporary Git repositories and inspect generated `Haeryong` HTML bundles offline. Tests never access external internet URLs, CDNs, live `Haeryong` user SQLite databases, or user-global `~/.root-kernel/bulgasari/` installations.

## Language Diagnostics

- `tsc --noEmit` enforces strict TypeScript compilation (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
- `ruff format --check` and `ruff check` validate Python scripts and E2E suites.
- `scripts/check_markdown_links.py` enforces in-repository link/`#anchor` integrity and `skills/use-bulgasari/` standalone containment.

## Legacy Waivers

None. As a greenfield `Phase 1-B` repository, `bulgasari` carries zero `AQTEST-*` legacy waivers.
