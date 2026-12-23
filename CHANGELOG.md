# Changelog

All notable release changes to **Bulgasari** (`bulgasari` CLI and paired `$use-bulgasari` skill) are recorded in this file.

## v0.1.0 - Unreleased

### Added (Stage 1 Web Design Amplification & `Haeryong` Companion MVP)

- **`TIDE v1.0` CLI, Introspection & Untracked-Clean `TIDE-2` Receipts (`bulgasari version`, `doctor`, `clean`)**: Option-position-independent `TIDE-CLI` parser, bare-SemVer `version --json`, zero-access 6-surface `version --contract --json` (`0` MCP, Stage 1's 5 capabilities, build-embedded `tide-tree-sha256/v1` skill digest), zero-write `doctor` (`tide.doctor/v1`), `clean` (`workspace` & `global`), zero-object-write scratch `tree_oid`, pre/post-run untracked-clean guard (`WORKTREE_DIRTY`), and `lstat` (`0700`) + `fs.linkSync` (`0600`) atomic receipt sidecars.
- **Design DNA Extraction & Archetype Packs (`bulgasari extract-style`)**: Exact sRGB -> OKLab -> OKLCH and APCA `0.0.98G-4g` (`Lc`) perceptual contrast math, Draft 2020-12 `bulgasari.tokens/v1` validation, concentric border-radius (`R_outer = R_inner + padding`) & spacing-grid extraction from rendered Computed CSS, and 4 built-in archetypes (`cockpit-dense`, `consumer-clean`, `editorial-calm`, `game-tactile`).
- **7-Point "Designer X-Ray" Aesthetic Critique (`bulgasari critique` & `capture`)**: Deterministic motion/locale/viewport/theme-frozen Playwright capture with environment manifest hashing (`ENV_INCONCLUSIVE` `blocked` handling) and zero-LLM inspection of `XRAY-001`..`007` (spacing/radius entropy, CTA dominance, APCA `Lc` & dark-mode surface inversion, `1-4px` optical alignment jitter, Hangul `word-break: keep-all` & 1-syllable orphans, content-stress overflow, and off-token AI-slop hex blockers).
- **Multi-Variant Studio, `Haeryong` `W1`/`N1` Bundles & Immutable Goldens (`bulgasari variants`, `golden compare|propose`, `report`)**: Cartesian `viewport × theme × 5 UI states` studio and Before/After report compilers producing `origin === "null"`-safe single-root `index.html` bundles (`./` relative paths only, `<= 25 MB`, zero external network, zero Web Storage/Workers, URL `#variant=` state, semantic DOM `id` anchors), `pixelmatch`/`pngjs` Golden verification (`GOLDEN_MISSING` `blocked` handling), non-overwriting `golden propose` staging (`Concept Frame != Golden`), and `darwin-arm64` `~/.root-kernel/bulgasari/` archive packaging in `make test-deploy`.
