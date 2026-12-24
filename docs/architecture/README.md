# Architecture

Bulgasari is a single-CLI, stateless, zero-daemon, zero-MCP (`surfaces.mcp.supported: false`), zero-LLM visual design amplification and conformance engine implemented in strict TypeScript (`Bun` `1.3.14` + Playwright Library API) with a planned Stage 3 Dart/Flutter companion package (`dart/bulgasari_flutter`).

## Ecosystem Integration Topology

```text
[Design Phase]  Aquarium (new-project / new-feature / refactor + Dolgorae Design PGE)
                   |  bulgasari extract-style / variants / critique --bundle-dir <spool>/ui-variants
                   v
             Haeryong (plan / decision_request root index.html bundle) -> Gul I6 v2 (`origin === "null"`)
                   |  Master picks variant & approves design/tokens/*.yaml
                   v
[Build Phase]   Aquarium (epic-handler / epic-squad / agent-work)
                   |  See -> Critique -> Polish loop + bulgasari golden compare --receipt-file
                   |  Makefile test-e2e-ui (fast smoke) & test-deploy (full matrix / parity) wrapped by Gaori
                   |  $aquarium:agent-commit (receipt_gate.py + Aquarium-Golden-Approval: guard)
                   v
[Report Phase]  Haeryong (result_report Before/After root index.html bundle)
```

## Five Core Architectural Boundaries

1. **Single CLI Binary & Unified `bulgasari.*` Schemas ([ADR-0001](../architecture-decision-records/0001-unified-deterministic-cli-and-podway-decoupling.md)):**
   - Consolidates Web design amplification and Stage 3 Web-to-Flutter `parity` under one repository (`irootkernel/bulgasari`), one packaged runtime (`~/.root-kernel/bulgasari/` + `~/.local/bin/bulgasari`), and one paired skill (`$use-bulgasari`), eliminating TS-to-Go schema duplication and keeping Aquarium's 21-skill ceiling untouched (`ui-design-verification` soft slot in `tool-catalog.json`).
2. **`Podway` Domain Purity (`bulgasari` Owns `storyboard`):**
   - `Podway` never parses UI Storyboards; `bulgasari storyboard` compiles and validates UI state graphs statelessly while `Podway` simply re-hashes declared worktree-relative report artifacts (`verify_required_artifacts_v2`).
3. **`Haeryong` Official Companion Add-On, Zero `Gul` Code Changes ([ADR-0002](../architecture-decision-records/0002-haeryong-companion-bundles-and-immutable-goldens.md)):**
   - `bulgasari` runs no web server, SQLite database, or comment store. Visual proposals and Before/After evidence embed directly inside `Haeryong` documents (`companion_skills: "stack-diagram, use-bulgasari"` post-`INIT-08`), inheriting `Haeryong` versioning, anchored notes, and `Gul I6 v2` Tailnet viewing automatically.
4. **Clear Sibling Tool Separation:**
   - **`Seachart`:** Verifies static Markdown relative links/anchors between `docs/specs/*.md`, directory `AGENTS.md`, and `design/scenarios/*/README.md` without launching browsers.
   - **`Haepari`:** Serializes local dev-server ports, iOS Simulators, and macOS UI runners across parallel agents via `advisory-lock/v1`.
   - **`Gaori`:** Wraps lightweight UI checks via `Makefile` `test-e2e-ui` (`.gaori/tester.yaml` `e2e-ui`) on inner dev loops and heavy multi-viewport/parity matrices via `test-deploy` (`deploy`) at Epic, Initiative, and Release gates.
5. **Deterministic Environment Pinning & Untracked-Clean Receipts:**
   - Records browser revision, font manifest, viewport, locale, `prefers-reduced-motion: reduce`, and device scale factor in every capture manifest—emitting `verdict: "blocked"` (`ENV_INCONCLUSIVE`) rather than flaky pixel failures when host prerequisites are unpinned, and rejecting `git-staged` receipts whenever non-ignored untracked files exist.

## Source Layout (`src/`)

| Module | Responsibility |
| --- | --- |
| [`src/cli/`](../../src/cli/) | `TIDE-CLI` parser, `0`/`1`/`2` exit routing, dynamic `await import(...)` lazy subcommand loading, and `mapToTideError` boundary mapping |
| [`src/dna/`](../../src/dna/) | Pure domain core (`0` Playwright / `0` TIDE dependencies): OKLCH/APCA color & contrast math, concentric radius/grid synthesis, `BulgasariDomainError`, and 4 built-in archetype packs |
| [`src/critique/`](../../src/critique/) | Modular 7-point Designer X-Ray DOM/Computed-CSS aesthetic & Korean typography defect detectors (`rules/*`, `evaluate.ts`, `runner.ts`) |
| [`src/capture/`](../../src/capture/) | Sole `playwright-core` owner: deterministic software-composited Chromium lifecycle, `ReusableContextPool`, optimized DOM line probing, Computed-CSS extraction, and capture runner |
| [`src/golden/`](../../src/golden/) | Pure `compare_png.ts` (`pixelmatch`/`pngjs`), pooled `golden compare` runner, `golden propose` staging, and `Concept Frame != Golden` guards |
| [`src/bundle/`](../../src/bundle/) | `Haeryong viewer-protocol` (`W1`/`N1`) single-root `index.html` static compiler for `variants` studio and Before/After `report` (`<= 25 MB`, `./` relative paths, zero CDN, zero Web Storage) |
| [`src/tide/`](../../src/tide/) | Outer TIDE v1.0 wire adapter (`contract`, `doctor`, `clean`, `receipt`, `sidecar`, `skill_digest`, `paths`, `errors`) verified against `tide check` `v0.1.0` |
| [`skills/use-bulgasari/`](../../skills/use-bulgasari/) | Distributed Agent Skill (`SKILL.md` + `references/`) bound by `tide-tree-sha256/v1` |
