# Bulgasari Documentation

This index establishes the canonical `single-scope` documentation model for the Bulgasari repository (`bulgasari` CLI and paired `$use-bulgasari` skill).

## Audience and Version Scope

This tree is written for Bulgasari maintainers and ecosystem contributors. The root [`README.md`](../README.md) is the user-facing product overview, and [`README.ko.md`](../README.ko.md) is its maintained Korean translation.

The CLI version constant (`src/cli/`) and [`package.json`](../package.json) own the shipped artifact identity, the root [`CHANGELOG.md`](../CHANGELOG.md) owns cumulative release history and the one open candidate when present, and [`docs/roadmap/README.md`](roadmap/README.md) owns active and planned delivery work across Stage 1 (`v0.1.0` Web Design Amplification & `Haeryong` Bundle MVP) and Stages 2–3 (`storyboard`/`replay` and `dart/bulgasari_flutter` `parity`). Maintainer documents strictly separate **AS-IS** current contracts and implemented behavior from **TO-BE** planned work without duplicating release or roadmap lifecycle state.

## Profile and Scope

- Profile: `single-scope`
- Delivery scope: `Bulgasari`
- Canonical roadmap: [`docs/roadmap/README.md`](roadmap/README.md)
- Roadmap namespace: `docs/roadmap/README.md`

## Role Ownership

| Role | Canonical owner | Boundary | Purpose |
| --- | --- | --- | --- |
| Specifications | [`docs/specs/README.md`](specs/README.md) | **AS-IS** | Aquarium TO-BE (`First Impact` `v0.2.0`) & `TIDE v1.0` contracts, OKLCH/APCA equations & 7-point Designer X-Ray thresholds, `Haeryong` `W1`/`N1` bundles, and Golden/Parity boundaries |
| Architecture | [`docs/architecture/README.md`](architecture/README.md) | **AS-IS** | Five-arm deterministic engine, `~/.root-kernel/bulgasari/` layout, `Haeryong` companion boundary, and `Podway`/`Gul` decoupling |
| Architecture decision records | [`docs/architecture-decision-records/README.md`](architecture-decision-records/README.md) | **AS-IS** | Accepted, superseded, deprecated, and rejected architectural decisions with durable rationale |
| Implementation tips | [`docs/implementation-tips/README.md`](implementation-tips/README.md) | **AS-IS** | Non-normative maintainer guidance for Playwright 1x reuse, `origin === "null"` bundle checks, and Make-owned testing |
| Operations | [`docs/ops/README.md`](ops/README.md) | **AS-IS** | Stateless `~/.root-kernel/bulgasari/` runtime boundary, Playwright/font prerequisites, and normative release policy |
| Roadmap | [`docs/roadmap/README.md`](roadmap/README.md) | **TO-BE / Delivery State** | Adopted `EPIC-NNN` and `TASK-NNN` identity, ordering, dependencies, lifecycle vocabulary, and current status |
| TODO and work dossiers | [`docs/todo/README.md`](todo/README.md) | **TO-BE** | Stage 2 (`Storyboard`) & Stage 3 (`Flutter Parity`) candidates plus temporary execution SOT dossiers for adopted epics (promoted and retired at closeout) |
| Deferred feedback | [`docs/deferred-feedback/README.md`](deferred-feedback/README.md) | **TO-BE** | Small actionable findings intentionally postponed from current work |

## Maintainer Navigation

- Start with [Specifications](specs/README.md) for the [Aquarium TO-BE (`First Impact`) & `TIDE v1.0` wire reference](specs/tide-and-aquarium-tobe.md), [`TIDE-CLI`, subcommand schemas & untracked-clean `TIDE-2` receipts](specs/cli-and-tide-contract.md), [OKLCH/APCA Design DNA math & 7-point Designer X-Ray critique](specs/design-dna-and-xray-critique.md), and [`Haeryong viewer-protocol` (`W1`/`N1`) bundles & immutable Goldens](specs/haeryong-bundles-and-goldens.md).
- Read [Architecture](architecture/README.md) for how `bulgasari` integrates with `Haeryong`, `Aquarium`, `Podway`, `Haepari`, `Gaori`, and `Seachart`.
- Review [Architecture decision records](architecture-decision-records/README.md) (`ADR-0001`–`ADR-0002`) before proposing separate Web/Flutter binaries, `Podway` storyboard extensions, standalone web UIs, or automatic Golden overwrites.
- Follow [Implementation tips](implementation-tips/README.md) and [Testing and releasing](implementation-tips/testing-and-releasing.md) when modifying OKLCH/APCA rules, Playwright harnesses, or `Haeryong` HTML templates.
- Consult [Operations](ops/README.md) and the normative [Release policy](ops/release-policy.md) designated by root [`AGENTS.md`](../AGENTS.md).
- Check the [Roadmap](roadmap/README.md) for Stage 1 `v0.1.0` delivery state, [TODO and work dossiers](todo/README.md) for active work dossiers and Stage 2–3 candidates, and [Deferred feedback](deferred-feedback/README.md) for postponed minor items.

## Directory Agent Guidance Coverage

This repository explicitly adopts whole-repository directory `AGENTS.md` coverage, keeping the distributed skill tree (`skills/use-bulgasari/`) free of maintainer-only guides so standalone `~/.agents/skills/use-bulgasari` installations preserve deterministic `tide-tree-sha256/v1` digests:

| Implementation Area | Guide Path | Coverage Status | Notes |
| --- | --- | --- | --- |
| TypeScript CLI, color/geometry engine, Playwright runner, and `Haeryong` bundler (`src/*`) | [`src/AGENTS.md`](../src/AGENTS.md) | Complete | Covers `cli`, `dna`, `critique`, `capture`, `golden`, `bundle`, and `tide` modules |
| Distributed paired Agent Skill (`skills/use-bulgasari/*`) | [`skills/AGENTS.md`](../skills/AGENTS.md) | Complete | Placed at `skills/` (outside `skills/use-bulgasari/`) so maintainer guidance never enters the packaged skill digest |
| Vitest unit/integration and Python `pytest` system/UI E2E suites (`tests/*`) | [`tests/AGENTS.md`](../tests/AGENTS.md) | Complete | Covers `tests/unit`, `tests/integration`, `tests/e2e/system`, and `tests/e2e/ui` |

- **Declared coverage:** Whole repository (`src/`, `skills/`, `tests/`). When Stage 3 introduces `dart/bulgasari_flutter/`, add `dart/AGENTS.md` in that authorized Stage 3 change.
- **Remaining gaps:** None. Root [`AGENTS.md`](../AGENTS.md) is the sole repository-wide governance instruction file; zero root or nested `CLAUDE.md` files exist.

## Source-of-Truth Precedence

- [`docs/roadmap/README.md`](roadmap/README.md) alone owns delivery identity (`EPIC-*`, `TASK-*`) and lifecycle status; [`docs/todo/README.md`](todo/README.md) and [`docs/deferred-feedback/README.md`](deferred-feedback/README.md) never act as competing status authorities.
- Temporary `docs/todo/TODO-*.md` execution dossiers govern detailed implementation checklists for complex active/planned epics until closeout, when accepted durable contracts are promoted to AS-IS owners and settled dossiers are deleted.
- [`docs/specs/README.md`](specs/README.md) catalogs normative specifications and points to their owning TypeScript modules (`src/`) and paired skill files (`skills/use-bulgasari/`).
- [`docs/architecture/README.md`](architecture/README.md) and [ADRs](architecture-decision-records/README.md) own structural boundaries and accepted design rationale.
- [`docs/ops/release-policy.md`](ops/release-policy.md) (designated by root [`AGENTS.md`](../AGENTS.md)) owns normative release prerequisites and publication order.
- [`Makefile`](../Makefile), [`TESTING.md`](../TESTING.md), and [`.gaori/tester.yaml`](../.gaori/tester.yaml) own executable verification behavior under `aquarium-test-contract/v2` (`Profile: make`).
- [`CHANGELOG.md`](../CHANGELOG.md) owns cumulative release notes; [`README.md`](../README.md), [`README.ko.md`](../README.ko.md), and [`LICENSE`](../LICENSE) own public product and licensing contracts.

## Roadmap Identity

- Epic IDs match `EPIC-[0-9]{3,}` and task IDs match `TASK-[0-9]{3,}`.
- Epic and task sequences are independent and monotonic across [`docs/roadmap/README.md`](roadmap/README.md) and any future archive (`docs/roadmap/archive/README.md`).
- Task numbering never restarts per epic, and no ID is reused after deletion, deferral, completion, archival, or cancellation.
- IDs do not encode execution order; task tables and explicit `Depends On` columns define ordering.
- `docs/roadmap/README.md` is the roadmap namespace.

## Language

English is canonical for repository code, comments, documentation, CLI output, schemas, and artifacts. [`README.ko.md`](../README.ko.md) is the maintained Korean translation of the public product overview and stays synchronized with [`README.md`](../README.md).

## Documentation Checks

Run these self-contained, non-writing checks from the canonical Git root (no external sibling repository path required):

```bash
python3 -I -B scripts/check_markdown_links.py --repository "$(pwd -P)"
if command -v seachart >/dev/null 2>&1; then seachart check --repository "$(pwd -P)"; fi
if command -v tide >/dev/null 2>&1 && [ -x ./bin/bulgasari ]; then TMPDIR=/tmp tide check ./bin/bulgasari --cli --source-root "$(pwd -P)" --expect-worktree-clean --expect-receipt-cmd golden compare; fi
git --no-pager diff --check
```
