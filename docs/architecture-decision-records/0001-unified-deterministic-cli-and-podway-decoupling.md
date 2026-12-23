# ADR-0001: Unify Web Design Amplification, Storyboard Compilation, and Flutter Parity in One Deterministic `0-MCP` CLI Outside `Podway`

- **Status:** `Accepted`
- **Date:** `2026-12-19`

## Context

An earlier `2026-09` concept split UI tooling across two separate repositories/binaries (`haema` in TypeScript and `yeoneo` in Go), proposed adding a second domain (`podway storyboard`) to `Podway`, proposed four new `$aquarium:design-*` skills inside `Aquarium`, and exposed 9 always-on global MCP tools. Under `Aquarium First Impact`, that design would duplicate ~10 shared UI JSON schemas across TypeScript and Go, bloat `Podway` beyond its pure workflow-guard boundary, break Aquarium's 21-skill ceiling, and burn global MCP context tokens on every turn—even in backend-only repositories.

## Decision

1. **Single repository, single CLI (`bulgasari`):** Unify all five arms (`extract-style`, `variants`, `critique`, `storyboard`/`replay`/`golden`, and Stage 3 `parity`) inside `irootkernel/bulgasari` (`~/.root-kernel/bulgasari/` + `~/.local/bin/bulgasari`, zero global `npm install -g`), owning all `bulgasari.*` schemas and one paired skill (`$use-bulgasari`).
2. **Zero embedded LLM & `0-MCP` (`TIDE-CLI` / `TIDE-1` / `TIDE-2`):** Keep `bulgasari` 100% deterministic (OKLCH/APCA math, Playwright DOM/Computed-CSS geometry, `pixelmatch`, state-graph reachability) while host agents (`agy`, `claude`, `codex`, `zcode`, `Dolgorae`) author creative variants and invoke `bulgasari` over CLI (`surfaces.mcp.supported: false`).
3. **Keep `Podway` 100% UI-agnostic:** Own `bulgasari storyboard validate|paths|coverage|compile` statelessly inside `bulgasari`; `Podway` adds zero UI schema fields and reuses its existing worktree-relative `verify_required_artifacts_v2` hash check.

## Rejected Alternatives

- **Maintain separate `haema` (Web) and `yeoneo` (Flutter parity) binaries:** Rejected due to cross-language schema drift, double release/install maintenance, and `hae-` prefix collision with `haepari`/`haeryong`.
- **Add `podway storyboard` to `irootkernel/podway`:** Rejected because `Podway` is a general software-engineering procedure guard and must know zero domain-specific UI state concepts.
- **Embed vision-LLM API calls inside `bulgasari critique`:** Rejected because non-deterministic LLM critiques require API credentials, fail offline, miss exact `1–4px` CSS/APCA defects, and duplicate the host coding agent's multimodal reasoning.

## Consequences

- `bulgasari` runs 100% offline against local dev servers or static fixtures with zero provider credentials and zero global MCP token cost.
- `version --contract --json` must advertise only the capabilities implemented in each shipped Stage (`Stage 1` -> `Stage 2` -> `Stage 3`).
