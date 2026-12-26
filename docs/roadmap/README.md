# Bulgasari Roadmap

This file alone owns Bulgasari's adopted epic and task identity, ordering, dependencies, lifecycle vocabulary, and current delivery status. Linked work dossiers in [`docs/todo/`](../todo/README.md) own temporary detailed implementation scope and acceptance criteria without becoming a second status authority.

## Identity Contract

- Epic IDs match `EPIC-[0-9]{3,}` and task IDs match `TASK-[0-9]{3,}`.
- Epic and task sequences are independent and monotonic in this roadmap namespace (including any future `archive/README.md`).
- Task numbering never restarts per epic, and no number is reused after deletion, deferral, completion, archival, or cancellation.
- IDs do not encode execution order; task tables and explicit `Depends On` fields define order.
- `EPIC-000` is the reserved standing home for independent tasks outside numbered delivery epics.

## Lifecycle

| Status | Meaning |
| --- | --- |
| Planned | Adopted but implementation has not started |
| In Progress | Implementation is active |
| In Review | Implementation is complete and acceptance evidence is under review |
| Completed | The work unit passed explicit acceptance and closeout |
| Deferred | Adopted work is intentionally postponed with a named re-entry condition |
| Cancelled | Adopted work is withdrawn; its ID and decision remain reserved |
| Blocked | Progress cannot continue until a named condition changes |

Epic status is independent of child task status. Completing every child task does not complete an epic without explicit epic acceptance. `EPIC-000` stays `In Progress` permanently.

## Epic Summary

| Epic | Title | Status |
| --- | --- | --- |
| EPIC-000 | Independent tasks | In Progress |
| EPIC-001 | Establish TypeScript/Bun TIDE-CLI foundation, ~/.root-kernel/bulgasari home, and Vitest/pytest harness | Completed |
| EPIC-002 | Implement Design DNA extraction (extract-style), OKLCH/concentric-radius schemas, and 4 built-in archetypes | Completed |
| EPIC-003 | Implement Playwright deterministic capture and 7-point Designer X-Ray aesthetic critique engine | Completed |
| EPIC-004 | Implement multi-variant studio, Haeryong viewer-protocol root-index.html bundles, and immutable Golden TIDE-2 receipts | Completed |
| EPIC-005 | Finalize paired use-bulgasari skill, Stage 1 deploy corpus, and v0.1.0 release readiness | Completed |

## EPIC-000: Independent Tasks

**Status:** `In Progress`

`EPIC-000` groups standalone tasks with independent scope and acceptance. Its status remains `In Progress` permanently; deliver member tasks individually without epic-wide closeout.

| Task | Title | Summary | Status | Depends On |
| --- | --- | --- | --- | --- |
| TASK-001 | Bootstrap repository environment, canonical 8-role `docs/` tree, and Make-owned `test-e2e-{system,ui}` skeleton | Establish root `AGENTS.md`, `TESTING.md` (`aquarium-test-contract/v2`, `Profile: make`), `.gaori/tester.yaml` (`e2e-system`/`e2e-ui`), `.mulgae/config.yaml` (`artist` enabled), `package.json` (`bun@1.3.14`), `tsconfig.json`, `docs/` 8-role structure, directory `AGENTS.md` guides, and read-only `make test-prepare`. | Completed | — |
| TASK-013 | Enforce strict inward Clean Architecture layering, modular SRP decomposition, and dynamic CLI subcommand lazy-loading | Isolate pure `src/dna` (`0` Playwright / `0` `TideError` dependencies) via `BulgasariDomainError` + boundary `mapToTideError`, consolidate `playwright-core` adapters in `src/capture`, decompose monolithic `critique`/`tide`/`bundle`/`golden` files (`<= 550` lines), and lazy-load heavy subcommands in `src/cli/main.ts`. | Completed | TASK-012 |
| TASK-014 | Optimize DOM typography probing, pooled `BrowserContext` variant sweeps, and pre-bundled release packaging | Replace $O(N_{\text{chars}})$ per-character `Range` probing with $O(1)$ box-height / $O(N_{\text{words}})$ word-boundary Hangul measurement, pool `(viewport, theme)` `BrowserContext`s with bounded concurrency, and pre-bundle `<BULGASARI_HOME>/runtime/dist` chunks via `Bun.build` in `make test-deploy`. | Completed | TASK-013 |
| TASK-015 | Resolve Playwright Chromium via repo-local `.playwright` cache and multi-tier executable discovery | Auto-export repo-local `.playwright` (`PLAYWRIGHT_BROWSERS_PATH`) in `Makefile` and `bin/bulgasari`, and resolve Chromium across explicit env, `PLAYWRIGHT_BROWSERS_PATH`, `<BULGASARI_HOME>/browsers`, repo `.playwright`, user `ms-playwright` cache, and system Chrome/Chromium in `src/capture/browser.ts` and `src/tide/doctor.ts`. | Completed | TASK-014 |
| TASK-016 | Prevent macOS `chrome-headless-shell` GPU screenshot hangs and configure parallel integration timeout | Enforce deterministic software rasterizer flags (`--disable-gpu`, `--disable-software-rasterizer`, `--in-process-gpu`, `PLAYWRIGHT_LEGACY_SCREENSHOT=1` disabling `CDPScreenshotNewSurface`), add a cached screenshot compositor health probe with `--single-process` fallback and bounded `closeBrowserSafely`, and set `30s` `test:int` timeout. | Completed | TASK-015 |
| TASK-017 | Align `tide.doctor/v1`, `tide.error/v1`, human doctor format, and `clean` selector checks with `tide check` `v0.1.0` | Populate `remediation[]` and `checks[].summary` (`pass\|warn\|fail`) in `tide.doctor/v1`, emit `bulgasari v<version> — <status> (service: n/a)` human doctor headers, emit `{schema, tool, error: {code, message, retryable}}` (`<= 512` B) in `tide.error/v1`, and refuse missing/zero/overflowing `clean` selectors with exit `2`. | Completed | TASK-016 |
| TASK-018 | Reconcile Stage 1 closeout documentation, architecture layout map, CLI help text, and `CHANGELOG.md` | Synchronize `docs/architecture/README.md` source layout, `README.md` / `README.ko.md` / `src/cli/help.ts` `clean` selector syntax, and `CHANGELOG.md` Stage 1 `v0.1.0` release candidate notes. | Completed | TASK-017 |
| TASK-020 | Reconcile Stage 1 Golden `report` Before/After candidate images, font-readiness policy, gitignored receipt `--out-dir` handling, pixel-diff spec wording, and `CHANGELOG.md` category header ahead of `v0.1.0` | Fix `bulgasari report` on `bulgasari.golden-compare/v1` (`src/bundle/report.ts`) so Before/After bundles preserve distinct baseline vs. candidate PNGs instead of copying the baseline twice, align `capture` receipt `--out-dir` (`src/capture/runner.ts`) and font-readiness (`ENV_INCONCLUSIVE` vs. `doctor` `warn`) behavior with `docs/specs/cli-and-tide-contract.md`, align Stage 1 `golden compare` pixel/dimension wording in `docs/specs/haeryong-bundles-and-goldens.md` and `EPIC-004` prose, and normalize `CHANGELOG.md`'s `### Added` category heading for `inspect_release_notes.py`. | Completed | TASK-018; TASK-019 |

## EPIC-001: Establish TypeScript/Bun TIDE-CLI Foundation, ~/.root-kernel/bulgasari Home, and Vitest/pytest Harness

**Status:** `Completed`

**Target Release:** `v0.1.0` (Stage 1)

**Depends On:** None

Initialize `bun.lock` (`bun@1.3.14`), build the TypeScript CLI core (`src/cli`, `src/tide`) conforming to [`docs/specs/tide-and-aquarium-tobe.md`](../specs/tide-and-aquarium-tobe.md), implement `bulgasari version` (bare-SemVer `--json` and 6-surface `--contract --json` advertising Stage 1's 5 capabilities and build-embedded `tide-tree-sha256/v1`), `bulgasari doctor` (`Playwright` revision & font readiness), `bulgasari clean` (`workspace` & `global` scopes), `${BULGASARI_HOME:-${ROOT_KERNEL_HOME:-~/.root-kernel}/bulgasari}` path resolution, untracked-clean scratch `tree_oid` `TIDE-2` receipt helpers (`fs.linkSync`), and pass the full `Makefile` pyramid (`test-unit`, `test-int`, `test-e2e-system`, `test-e2e-ui`).

**Canonical Outcomes:** [CLI and TIDE contract](../specs/cli-and-tide-contract.md), [Aquarium TO-BE and TIDE reference](../specs/tide-and-aquarium-tobe.md), and [TESTING.md](../../TESTING.md)

| Task | Title | Summary | Status | Depends On |
| --- | --- | --- | --- | --- |
| TASK-002 | Pin `bun.lock` and implement `TIDE-CLI` `version`, `doctor`, `clean`, and `tide-tree-sha256/v1` skill digest | Deliver bare-SemVer `version --json`, 6-surface zero-access `version --contract --json` (honest Stage 1 `capabilities[]`, `0` MCP), zero-write `doctor` (`tide.doctor/v1`), `clean` (`workspace` & `global`), and `~/.root-kernel/bulgasari` + `/config.yaml` helpers. | Completed | TASK-001 |
| TASK-003 | Implement untracked-clean zero-object-write scratch `tree_oid` `TIDE-2` receipt helper | Enforce clean unstaged + zero non-ignored untracked checks (`WORKTREE_DIRTY`), `fail` vs. `blocked` (`ENV_INCONCLUSIVE` / `GOLDEN_MISSING` in `summary`), and `lstat` (`0700` dirs) + `fs.linkSync` (`0600`) sidecars. | Completed | TASK-002 |
| TASK-004 | Establish Vitest unit/int suites and split `test-e2e-system` / `test-e2e-ui` `pytest` harnesses | Wire 1x-browser-reuse Vitest integration helpers and `BULGASARI_TEST_INSTALLED_BINARY` Python E2E harnesses, passing `make test`. | Completed | TASK-002; TASK-003 |

## EPIC-002: Implement Design DNA Extraction (extract-style), OKLCH/Concentric-Radius Schemas, and 4 Built-In Archetypes

**Status:** `Completed`

**Target Release:** `v0.1.0` (Stage 1)

**Depends On:** EPIC-001

Deliver `src/dna` and `bulgasari extract-style`, including Draft 2020-12 `bulgasari.tokens/v1` (`design/tokens/*.yaml`) schemas, exact sRGB -> OKLab -> OKLCH & APCA `0.0.98G-4g` (`Lc`) perceptual math, modular typography & `tabular-nums` rhythm rules, spacing-grid & concentric border-radius (`R_outer = R_inner + padding`) extraction, and the four built-in archetype packs (`cockpit-dense`, `consumer-clean`, `editorial-calm`, `game-tactile`).

**Canonical Outcomes:** [Design DNA and X-Ray critique](../specs/design-dna-and-xray-critique.md), [CLI and TIDE contract](../specs/cli-and-tide-contract.md), and [Architecture](../architecture/README.md)

| Task | Title | Summary | Status | Depends On |
| --- | --- | --- | --- | --- |
| TASK-005 | Author `bulgasari.tokens/v1` schemas, OKLCH/APCA `0.0.98G-4g` color math, and 4 built-in archetype packs | Implement exact OKLab/OKLCH and APCA `Lc` functions plus `cockpit-dense`, `consumer-clean`, `editorial-calm`, and `game-tactile` presets. | Completed | TASK-004 |
| TASK-006 | Implement `bulgasari extract-style` DOM/Computed-CSS Design DNA extractor | Extract surface steps, type scales, spacing grids, and concentric radii from local/reference pages into validated `design/tokens/*.yaml`. | Completed | TASK-005 |

## EPIC-003: Implement Playwright Deterministic Capture and 7-Point Designer X-Ray Aesthetic Critique Engine

**Status:** `Completed`

**Target Release:** `v0.1.0` (Stage 1)

**Depends On:** EPIC-002

Implement `src/capture` (deterministic Playwright viewport/theme/motion-frozen capture with environment manifest hashing) and `src/critique` (`bulgasari critique` measuring `XRAY-001`..`007`, including Korean typography `word-break: keep-all`/orphan detection and off-token hex blockers, with `TIDE-2` receipt output).

**Canonical Outcomes:** [Design DNA and X-Ray critique](../specs/design-dna-and-xray-critique.md) and [CLI and TIDE contract](../specs/cli-and-tide-contract.md)

| Task | Title | Summary | Status | Depends On |
| --- | --- | --- | --- | --- |
| TASK-007 | Build deterministic Playwright capture runner and environment-manifest hash verifier | Freeze viewport, `light`/`dark` scheme, locale, `prefers-reduced-motion: reduce`, and font readiness; emit `blocked` (`ENV_INCONCLUSIVE`) when browser/font prerequisites are missing. | Completed | TASK-004; TASK-006 |
| TASK-008 | Implement the 7-point Designer X-Ray (`XRAY-001`..`007`) `bulgasari critique` engine and `TIDE-2` receipts | Detect spacing/radius entropy, CTA dominance, APCA `Lc` / dark-mode surface inversion, `1–4px` edge jitter, Hangul typography defects, content-stress overflow, and off-token hex colors. | Completed | TASK-005; TASK-007 |

## EPIC-004: Implement Multi-Variant Studio, Haeryong viewer-protocol Root-index.html Bundles, and Immutable Golden TIDE-2 Receipts

**Status:** `Completed`

**Target Release:** `v0.1.0` (Stage 1)

**Depends On:** EPIC-003

Deliver `bulgasari variants`, `bulgasari golden <compare|propose>`, and `bulgasari report`, compiling self-contained `Haeryong viewer-protocol` (`TASK-017-01` `W1`/`N1`) visual comparison and Before/After bundles (single root `index.html`, `./` relative-only asset paths, `<= 25 MB`, zero CDN/external network, zero `localStorage`/`sessionStorage`/`indexedDB`/`cookie`/`Worker("./...")`/`window.open` for `origin === "null"` compatibility) while enforcing `Concept Frame != Golden`.

**Canonical Outcomes:** [Haeryong bundles and Goldens](../specs/haeryong-bundles-and-goldens.md) and [CLI and TIDE contract](../specs/cli-and-tide-contract.md)

| Task | Title | Summary | Status | Depends On |
| --- | --- | --- | --- | --- |
| TASK-009 | Implement `bulgasari variants` matrix studio and `Haeryong viewer-protocol` (`W1`/`N1`) root-`index.html` bundler | Capture `viewport × theme × 5 UI states` across 2–4 variants and emit `origin === "null"`-safe `#variant=` bundles (`./` relative paths only, `<= 25 MB`, zero external requests, zero Web Storage/Workers). | Completed | TASK-007; TASK-008 |
| TASK-010 | Implement `bulgasari golden compare/propose` and `bulgasari report` Before/After bundle + `TIDE-2` receipts | Build `pixelmatch`/dimension Golden verification (`GOLDEN_MISSING` `blocked` handling), non-overwriting `golden propose` staging, and Before/After `Haeryong` `result_report` bundles. | Completed | TASK-009 |

## EPIC-005: Finalize Paired use-bulgasari Skill, Stage 1 Deploy Corpus, and v0.1.0 Release Readiness

**Status:** `Completed`

**Target Release:** `v0.1.0` (Stage 1)

**Depends On:** EPIC-004

Finalize `skills/use-bulgasari/`, package the self-contained `~/.root-kernel/bulgasari/` `darwin-arm64` archive, enroll multi-viewport Playwright matrix and system-installed `tide` (`v0.1.0`) `tide check --cli --expect-worktree-clean` gates in `make test-deploy`, and prepare `v0.1.0` release handoff for Aquarium (`ui-design-verification` soft slot) and post-`INIT-08` `Haeryong` `companion_skills` registration.

**Canonical Outcomes:** [use-bulgasari skill](../../skills/use-bulgasari/SKILL.md), [Release policy](../ops/release-policy.md), and [CHANGELOG.md](../../CHANGELOG.md)

| Task | Title | Summary | Status | Depends On |
| --- | --- | --- | --- | --- |
| TASK-011 | Finalize `skills/use-bulgasari`, `~/.root-kernel/bulgasari/` archive packager, and `make test-deploy` `tide check` gates | Reconcile `SKILL.md` (`< 10,000` B) and `references/*.md`, verify `tide-tree-sha256/v1` parity, and enroll full multi-viewport Playwright matrix + `TMPDIR=/tmp tide check ./bin/bulgasari --cli --source-root . --expect-worktree-clean --expect-receipt-cmd golden compare` in `make test-deploy`. | Completed | TASK-010 |
| TASK-012 | Reconcile `CHANGELOG.md`, bilingual READMEs, and verify `v0.1.0` sealed-archive release gates | Pass `make test` and `make test-deploy` against `BULGASARI_TEST_INSTALLED_BINARY` from an isolated `BULGASARI_HOME` and prepare `v0.1.0` release candidate handoff. | Completed | TASK-011 |
| TASK-019 | Add atomic local system installer (`make install`) for standalone `darwin-arm64` binary and paired `use-bulgasari` skill | Compile standalone `darwin-arm64` executable via `bun build --compile` with build-time `.playwright` fallback root and add `scripts/install_local.py` + `make install` verifying `tide-tree-sha256/v1` skill parity (`1adb80e1`). | Completed | TASK-012; TASK-018 |
