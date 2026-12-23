# Verification and Test Suite Guidance (`tests/`)

This directory guide covers Bulgasari's Vitest unit (`tests/unit/`), Vitest + Playwright integration (`tests/integration/`), and split Python `pytest` black-box system (`tests/e2e/system/`) and UI bundle (`tests/e2e/ui/`) suites.

Repository-wide workflow, approval, commit-attribution, and release rules remain in root [`AGENTS.md`](../AGENTS.md).

## Area-to-Canonical-Document Map

| Path under `tests/` | Responsibility | Canonical Authorities |
| --- | --- | --- |
| `unit/` | Pure in-memory Vitest suites (`make test-unit`) for OKLCH/APCA math, 7-point Designer X-Ray geometry/typography evaluators, and `TIDE-CLI` parsers (zero browsers, zero network) | [TESTING.md](../TESTING.md#stage-mapping), [Design DNA and Designer X-Ray critique](../docs/specs/design-dna-and-xray-critique.md) |
| `integration/` | Local-boundary Vitest suites (`make test-int`) reusing a 1x-launched headless Playwright browser across isolated `BrowserContext`s, Golden diffing, and untracked-clean `TIDE-2` receipts | [TESTING.md](../TESTING.md#stage-mapping), [Testing and releasing](../docs/implementation-tips/testing-and-releasing.md) |
| `e2e/system/` | Native Python `pytest` black-box CLI & `TIDE-1`/`TIDE-2` system suites (`make test-e2e-system`) | [TESTING.md](../TESTING.md#e2e-environment), [CLI and TIDE contract](../docs/specs/cli-and-tide-contract.md) |
| `e2e/ui/` | Native Python `pytest` `Haeryong viewer-protocol` HTML bundle & UI critique E2E suites (`make test-e2e-ui`) verifying root `index.html`, `<= 25 MB` cap, zero external URLs, and zero Web Storage | [TESTING.md](../TESTING.md#stage-mapping), [Haeryong bundles and immutable Goldens](../docs/specs/haeryong-bundles-and-goldens.md) |

## Local Working Rules

- **Sole root `Makefile` & 1x Playwright reuse:** Keep top-level orchestration strictly in [`Makefile`](../Makefile) (`.gaori/tester.yaml` wrapping `full`, `prepare`, `unit`, `int`, `e2e`, `e2e-system`, `e2e-ui`, `deploy`) and share headless browser startup once per integration suite (`AQTEST-001`, `AQTEST-005`).
- **Out-of-worktree artifacts & negative sentinels (`AQTEST-011`, `AQTEST-014`):** Allocate scratch captures outside the Git worktree (`TMPDIR` or `/config.yaml` `isolation_dir`), clean up on pass, retain only on failure, and include negative mutation sentinels without prose matching against `docs/` or `README*.md`.
