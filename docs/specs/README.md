# Specifications

This directory owns the **AS-IS** maintainer-facing specifications for Bulgasari's Aquarium TO-BE (`First Impact` `v0.2.0`) & `TIDE v1.0` contracts, deterministic OKLCH/APCA Design DNA & 7-point Designer X-Ray critique equations, `Haeryong viewer-protocol` (`W1`/`N1`) visual bundles, and immutable Golden / Web-to-Flutter Parity contracts.

## Bootstrap Status Note

At initial repository bootstrap (`v0.1.0 - Unreleased`), only the walking-skeleton TypeScript source layout (`src/`), root `Makefile` verification harness, and paired skill structure (`skills/use-bulgasari/`) are materialized; full Stage 1 (`v0.1.0`) subcommands are scheduled in [`docs/roadmap/README.md`](../roadmap/README.md) (`EPIC-001`–`EPIC-005`) and frozen here as self-contained authoritative contracts for blind-room `v0.1.0` delivery, while Stage 2 (`storyboard`/`replay`) and Stage 3 (`dart/bulgasari_flutter` `parity`) remain explicit roadmap candidates in [`docs/todo/README.md`](../todo/README.md).

## Detailed Specifications

| Document | Scope |
| --- | --- |
| [Aquarium TO-BE (`First Impact`) & TIDE v1.0 wire reference](tide-and-aquarium-tobe.md) | Aquarium AS-IS vs. TO-BE (`v0.2.0`) `ui-design-verification` soft slot, `Aquarium-Golden-Approval:` commit gate, post-`INIT-08` `Haeryong` companion docking, system-installed `tide` (`v0.1.0`) `tide check --expect-worktree-clean` guide, complete `tide.*` schemas, `tide-tree-sha256/v1` golden vectors, and untracked-clean scratch `tree_oid` |
| [CLI, subcommand schemas, and TIDE contract](cli-and-tide-contract.md) | `TIDE-CLI` grammar, bare-SemVer `version --json`, honest per-stage `capabilities[]`, native `bulgasari.*/v1` JSON schemas, `fail` vs. `blocked` receipt rules, `bulgasari clean` (`workspace` & `global`), and `0-MCP` boundary |
| [Design DNA math and 7-point Designer X-Ray critique](design-dna-and-xray-critique.md) | Exact sRGB -> OKLab -> OKLCH & APCA `0.0.98G-4g` (`Lc`) equations, 4 built-in archetype numeric presets, `variants` matrix, and quantitative `XRAY-001`..`007` thresholds |
| [Haeryong `W1`/`N1` bundles and immutable Goldens](haeryong-bundles-and-goldens.md) | `Haeryong viewer-protocol` (`TASK-017-01`) root-`index.html`, `./` relative-only asset paths, banned `origin === "null"` APIs, `<= 25 MB` cap, `Concept Frame != Golden`, and Stage 2–3 boundaries |

## Exact Authorities

| Domain | Exact authority |
| --- | --- |
| CLI argument parsing, `0`/`1`/`2` exit codes, and `TIDE-CLI` output | [`src/cli/`](../../src/cli/) |
| `TIDE-1` / `TIDE-2` envelopes, untracked-clean scratch `tree_oid`, and skill digest | [`src/tide/`](../../src/tide/) |
| OKLCH/APCA math, archetype packs, and `design/tokens/*.yaml` extraction | [`src/dna/`](../../src/dna/) |
| 7-point Designer X-Ray DOM/Computed-CSS aesthetic critique (`XRAY-001`..`007`) | [`src/critique/`](../../src/critique/) |
| Playwright viewport × theme × state capture and multi-variant studio | [`src/capture/`](../../src/capture/) |
| `golden compare` / `golden propose` immutability & diff generation | [`src/golden/`](../../src/golden/) |
| `Haeryong viewer-protocol` (`W1`/`N1`) root-`index.html` static bundle compiler | [`src/bundle/`](../../src/bundle/) |
| Paired Agent Skill instructions and operator references | [`skills/use-bulgasari/SKILL.md`](../../skills/use-bulgasari/SKILL.md) and [`skills/use-bulgasari/references/`](../../skills/use-bulgasari/references/) |
| Executable test stages and Gaori command mapping | [`Makefile`](../../Makefile), [`TESTING.md`](../../TESTING.md), and [`.gaori/tester.yaml`](../../.gaori/tester.yaml) |
