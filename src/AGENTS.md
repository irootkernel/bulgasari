# TypeScript Visual Design & Critique Engine Guidance (`src/`)

This directory guide covers Bulgasari's strict TypeScript modules (`cli`, `dna`, `critique`, `capture`, `golden`, `bundle`, `tide`). Repository-wide workflow, approval, commit-attribution, and release rules remain in root [`AGENTS.md`](../AGENTS.md).

## Module-to-Canonical-Document Map

| Module under `src/` | Responsibility | Canonical Authorities |
| --- | --- | --- |
| `cli/` | `TIDE-CLI` option-position argument parsing, `0`/`1`/`2` exit routing, and subcommand dispatch (`version`, `doctor`, `extract-style`, `variants`, `critique`, `capture`, `golden`, `report`, `clean`) | [CLI, subcommand schemas, and TIDE contract](../docs/specs/cli-and-tide-contract.md), [Aquarium TO-BE & TIDE v1.0 reference](../docs/specs/tide-and-aquarium-tobe.md) |
| `dna/` | Exact sRGB -> OKLab -> OKLCH & APCA `0.0.98G-4g` (`Lc`) perceptual math, concentric border radii (`R_outer = R_inner + padding`), and 4 built-in archetypes | [Design DNA math and Designer X-Ray critique](../docs/specs/design-dna-and-xray-critique.md#1-normative-color-science-equations-srcdnacolorts) |
| `critique/` | 7-point Designer X-Ray DOM/Computed-CSS defect detectors (`XRAY-001`..`007`: spacing/radius entropy, CTA dominance, APCA/dark-mode inversion, `1–4px` jitter, Hangul typography, stress overflow, off-token hex blocker) | [Design DNA math and Designer X-Ray critique](../docs/specs/design-dna-and-xray-critique.md#3-quantitative-thresholds-for-the-7-designer-x-ray-rules-srccritique) |
| `capture/` | Playwright Library runner with frozen viewport, theme, locale, `prefers-reduced-motion: reduce`, and environment manifest hashing | [Architecture](../docs/architecture/README.md#five-core-architectural-boundaries) |
| `golden/` | `pixelmatch`/`pngjs` Golden comparison, non-overwriting `golden propose` staging, and `Concept Frame != Golden` enforcement | [Haeryong bundles and immutable Goldens](../docs/specs/haeryong-bundles-and-goldens.md#3-immutable-golden-defense-concept-frame--golden) |
| `bundle/` | `Haeryong viewer-protocol` (`TASK-017-01` `W1`/`N1`) static compiler (single root `index.html`, `./` relative-only paths, `<= 25 MB`, zero external CDN/fonts, zero `localStorage`/`sessionStorage`/`indexedDB`/`cookie`/`Worker("./...")`/`window.open`) | [Haeryong bundles and immutable Goldens](../docs/specs/haeryong-bundles-and-goldens.md#1-exact-haeryong-viewer-protocol-task-017-01-w1n1--gul-i6-v2-bundle-rules), [ADR-0002](../docs/architecture-decision-records/0002-haeryong-companion-bundles-and-immutable-goldens.md) |
| `tide/` | `tide.{contract,doctor,receipt,error}/v1`, honest per-stage `capabilities[]`, untracked-clean scratch `tree_oid`, `fs.linkSync` sidecars, and `tide-tree-sha256/v1` skill digest | [Aquarium TO-BE & TIDE v1.0 reference](../docs/specs/tide-and-aquarium-tobe.md) |

## Local Working Rules

- **100% deterministic, zero embedded LLM (`ADR-0001`):** Never add LLM provider SDKs, network calls, or non-deterministic heuristics inside `src/`. Keep color, geometry, and typography analyzers pure functions testable without launching a browser (`AQTEST-004`).
- **`origin === "null"` safety in `src/bundle/`:** Generated HTML/JS inside `--bundle-dir` must use `./` relative asset paths only and must never touch `window.localStorage`, `window.sessionStorage`, `window.indexedDB`, `document.cookie`, `new Worker("./...")`, `window.open(...)`, or external URLs; persist UI tab/variant selection solely in memory and `location.hash`.
