# Bulgasari

**Bulgasari** (`bulgasari`, *starfish*) is a 100% deterministic, zero-LLM visual design amplification, aesthetic "Designer X-Ray" critique, Golden/Parity verification CLI, and official **`Haeryong` companion bundle generator** for the Aquarium ecosystem.

Named after the five-armed radial symmetry of a starfish, `bulgasari` pairs coding agents (`agy`, `claude`, `codex`, `zcode`, and `Dolgorae` Design PGE) with five deterministic engineering arms so backend-focused builders can direct and ship high-craft product UIs without "AI slop" or silent visual regressions:

1. **`extract-style` (Design DNA Ruler):** Extracts OKLCH surface/elevation lightness steps, typography scales, spacing grids, and concentric radii (`R_outer = R_inner + padding`) from reference apps or built-in archetypes (`cockpit-dense`, `consumer-clean`, `editorial-calm`, `game-tactile`) into `design/tokens/*.yaml`.
2. **`variants` (Multi-Variant Studio):** Renders 2–4 pre-backend layout candidates across `Desktop/Mobile × Light/Dark × Default/Loading/Empty/Error/Long-Text` matrices via Playwright into interactive `Haeryong` comparison boards.
3. **`critique` (7-Point Designer X-Ray):** Measures spacing/radius entropy, CTA hierarchy, APCA `Lc` perceptual contrast & dark-mode surface inversion, `1-4px` optical edge jitter, Korean typography (`word-break: keep-all`, 1-syllable orphans), content-stress overflow, and off-token hardcoded hex colors directly from rendered DOM/Computed CSS.
4. **`storyboard` · `replay` · `golden` (State Graph & Immutable Goldens):** Guards `design/**/goldens/*.png` (`Concept Frame != Golden`; `golden propose` never overwrites Goldens without Master approval and an `Aquarium-Golden-Approval:` commit trailer) and compiles UI state graphs (Stage 2).
5. **`parity` (Web-to-Flutter Conformance):** Verifies flow, state, content, semantics, token, and visual equivalence across Web and Flutter (`dart/bulgasari_flutter`, Stage 3).

> Korean overview: [`README.ko.md`](README.ko.md) | Maintainer documentation index: [`docs/README.md`](docs/README.md)

## CLI Surface (`v0.1.0` Stage 1 + Planned Stages 2–3)

```bash
# TIDE-CLI, TIDE-1 introspection & cleanup (0 MCP, stateless CLI)
bulgasari version [--json | --contract --json]
bulgasari doctor [-C <repo-root> | --target <repo-root>] [--json | --contract --json]
bulgasari clean [-C <repo-root> | --global] (--older-than <Nd> | --all) [--dry-run] [--json]

# Stage 1 (v0.1.0): Design DNA, Variants, Designer X-Ray Critique, Goldens & Haeryong Bundles
bulgasari extract-style (--archetype <id> | --from <html-or-url>) [--out <tokens.yaml>] [--json]
bulgasari variants --spec <variants.yaml> --bundle-dir <haeryong-spool>/ui-variants [--json]
bulgasari critique (--html <file> | --target-url <url> | --capture <dir>) [--tokens design/tokens/] [--json | --receipt-json | --receipt-file <abs-path>]
bulgasari capture (--spec <capture.yaml> | --html <file>) --out-dir <dir> [--json | --receipt-json | --receipt-file <abs-path>]
bulgasari golden compare [-C <repo-root>] [--spec <golden.yaml>] [--threshold 0.001] [--json | --receipt-json | --receipt-file <abs-path>]
bulgasari golden propose [-C <repo-root>] [--spec <golden.yaml> | --html <file>] --out-dir <staging-dir> [--json]
bulgasari report --from <critique-or-golden.json> --bundle-dir <haeryong-spool>/ui-evidence [--json]

# Stage 2 & Stage 3 Planned Extensions
bulgasari storyboard <validate | paths | coverage | compile> <storyboard.yaml> [--json]
bulgasari replay <storyboard.yaml> [--json | --receipt-json | --receipt-file <abs-path>]
bulgasari parity --design-revision <rev.yaml> --web <dir> --flutter <dir> [--json | --receipt-json | --receipt-file <abs-path>]
```

## Development Quickstart

Prerequisites: Bun `1.3.14`, Node `24+`, Git `2.39+`, and Python `3.11+` (`pytest`, `ruff`) pinned in [`mise.toml`](mise.toml). Root [`Makefile`](Makefile) is the sole test orchestration authority (`aquarium-test-contract/v2`):

```bash
make test-prepare     # Read-only JSON, Markdown link/#anchor, Ruff, and tsc checks
make test-e2e         # Serial system CLI + Haeryong UI bundle E2E checks
make test             # Full gate: prepare -> unit -> int -> e2e (system -> ui)
make test-deploy      # Sealed darwin-arm64 archive, 40-frame Playwright matrix & TIDE conformance
make install          # Install standalone bulgasari (~/.local/bin) + $use-bulgasari (~/.agents/skills)
```

See [`TESTING.md`](TESTING.md) and [`docs/README.md`](docs/README.md) for architecture, specifications, ADRs, and phased roadmap details.

## License

[MIT License](LICENSE) — Copyright (c) 2026 Root Kernel.
