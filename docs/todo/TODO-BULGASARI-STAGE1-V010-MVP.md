# TODO-BULGASARI-STAGE1-V010-MVP: Bulgasari Stage 1 (`v0.1.0`) Execution Dossier

- **Consumers:** [`EPIC-001`](../roadmap/README.md#epic-001-establish-typescriptbun-tide-cli-foundation-root-kernelbulgasari-home-and-vitestpytest-harness), [`EPIC-002`](../roadmap/README.md#epic-002-implement-design-dna-extraction-extract-style-oklchconcentric-radius-schemas-and-4-built-in-archetypes), [`EPIC-003`](../roadmap/README.md#epic-003-implement-playwright-deterministic-capture-and-7-point-designer-x-ray-aesthetic-critique-engine), [`EPIC-004`](../roadmap/README.md#epic-004-implement-multi-variant-studio-haeryong-viewer-protocol-root-indexhtml-bundles-and-immutable-golden-tide-2-receipts), [`EPIC-005`](../roadmap/README.md#epic-005-finalize-paired-use-bulgasari-skill-stage-1-deploy-corpus-and-v010-release-readiness)
- **Lifecycle Authority:** Owned solely by [`docs/roadmap/README.md`](../roadmap/README.md).
- **Closeout Rule:** Retain until all five Stage 1 consumer Epics reach `Completed`, promote durable contracts to [`docs/specs/`](../specs/README.md), [`docs/architecture/`](../architecture/README.md), and [`docs/ops/`](../ops/README.md), replace `Detailed SOT` with `Canonical Outcomes`, and delete under Master's deletion grant.

## 1. Goal and Scope (Stage 1 Web Design Amplification & `Haeryong` Bundle MVP)

Deliver `bulgasari v0.1.0` (`~/.root-kernel/bulgasari/` packaged TypeScript/Bun CLI + `skills/use-bulgasari`):

1. **`TIDE-CLI`, `TIDE-1`, `clean` & untracked-clean `TIDE-2` (`0` MCP):** Bare-SemVer `version --json`, 6-surface `version --contract --json` advertising honest Stage 1 `capabilities[]` (`ui-style-extract/v1`, `ui-variants-studio/v1`, `ui-aesthetic-critique/v1`, `ui-capture-golden/v1`, `haeryong-bundle/v1`), Playwright/font `doctor`, `clean` (`workspace` & `global`), zero-object-write scratch `tree_oid`, pre/post-run untracked-clean check (`WORKTREE_DIRTY`), `lstat` + `fs.linkSync` sidecars, and `fail` vs. `blocked` (`ENV_INCONCLUSIVE` / `GOLDEN_MISSING`) receipt distinction.
2. **Design DNA & 4 Archetypes (`extract-style`):** Exact sRGB -> OKLab -> OKLCH & APCA `0.0.98G-4g` (`Lc`) equations, modular typography + `tabular-nums`, spacing grid, concentric radius (`R_outer = R_inner + padding`), and `cockpit-dense`, `consumer-clean`, `editorial-calm`, `game-tactile` presets.
3. **7-Point Designer X-Ray (`critique`, `XRAY-001`..`007`):** Zero-LLM DOM/Computed-CSS geometric, APCA `Lc` contrast, dark-mode surface inversion, `1–4px` optical alignment, Hangul `word-break: keep-all`/orphan, content-stress overflow, and off-token hex blockers.
4. **`Haeryong` `W1`/`N1` Root-`index.html` Studio & Immutable Goldens (`variants`, `capture`, `golden compare|propose`, `report`):** `origin === "null"`-safe bundles (`./` relative-only asset paths, `<= 25 MB`, zero CDN, zero `localStorage`/`sessionStorage`/`indexedDB`/`cookie`/`Worker("./...")`/`window.open`, URL `#variant=` state, semantic DOM `id` anchors) and `Concept Frame != Golden` protection.

## 2. Explicit Exclusions (Stage 1 `v0.1.0`)

- Stage 2 `storyboard` / `replay` (`ui-storyboard/v1`) and Stage 3 `dart/bulgasari_flutter` / `parity` (`ui-cross-platform-parity/v1`), tracked as unadopted candidates in [`docs/todo/README.md`](README.md).
- Any embedded LLM calls, background web servers, MCP servers, or `npm install -g` global installs.
- Direct `Haeryong` repository `companion_skills` mutation prior to `Gul INIT-08` freeze completion.

## 3. Epic Checklists

### `EPIC-001` (`TASK-002`–`TASK-004`)
- [x] `bun.lock` pinned (`bun@1.3.14`); `bulgasari version` (`bulgasari v0.1.0`), bare-SemVer `version --json` (`"0.1.0"`), 6-surface zero-access `version --contract --json` (5 Stage 1 capabilities, `0` MCP, verified against the 4 `tide-tree-sha256/v1` golden vectors), zero-write `doctor --contract --json`, and `clean` (`workspace` & `global`).
- [x] Untracked-clean scratch `tree_oid` `TIDE-2` receipt generator (`WORKTREE_DIRTY` on unstaged/untracked files, `fail` vs. `blocked`, `lstat` `0700` dirs + `fs.linkSync` `0600` sidecars).
- [x] Make-owned Vitest `test-unit` / `test-int` and split `pytest` `test-e2e-system` / `test-e2e-ui` green via `make test`.

### `EPIC-002` (`TASK-005`–`TASK-006`)
- [x] Pure mathematical sRGB -> OKLab -> OKLCH & APCA `0.0.98G-4g` (`Lc`) core + Draft 2020-12 `bulgasari.tokens/v1` validator + 4 built-in archetype YAML packs.
- [x] `bulgasari extract-style` extracts surface lightness steps, type scales, spacing grids, and concentric radii from reference pages.

### `EPIC-003` (`TASK-007`–`TASK-008`)
- [ ] 1x-reused headless Playwright runner freezes motion/locale/viewport/theme and hashes browser+font manifests (`ENV_INCONCLUSIVE` when missing).
- [ ] `bulgasari critique` detects `XRAY-001`..`007` with exact DOM selectors/coordinates and emits `bulgasari.critique/v1` and `TIDE-2` receipts.

### `EPIC-004` (`TASK-009`–`TASK-010`)
- [ ] `bulgasari variants` and `bulgasari report` generate single-root `index.html` bundles (`./` relative paths only, `<= 25 MB`, zero external requests, zero banned `null`-origin APIs, semantic DOM `id` anchors) verified under `origin === "null"` in `test-e2e-ui`.
- [ ] `bulgasari golden compare` and `golden propose` enforce `Concept Frame != Golden` without overwriting `design/**/goldens/*.png`.

### `EPIC-005` (`TASK-011`–`TASK-012`)
- [ ] `skills/use-bulgasari` (`< 10,000` B `SKILL.md`) passes standalone link containment and `tide-tree-sha256/v1` parity; `~/.root-kernel/bulgasari/` archive passes `TMPDIR=/tmp tide check <launcher> --cli --source-root . --expect-worktree-clean --expect-receipt-cmd golden compare`, `make test`, and `make test-deploy`.
