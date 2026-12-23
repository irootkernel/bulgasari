# Changelog

All notable release changes to **Bulgasari** (`bulgasari` CLI and paired `$use-bulgasari` skill) are recorded in this file.

## v0.1.0 - Unreleased

### Planned Initial Release (Stage 1 Web Design Amplification & `Haeryong` Companion MVP)

- **Design DNA Extraction & Archetype Packs (`bulgasari extract-style`)**: Deterministic extraction of OKLCH surface/elevation lightness steps, typography scale & `tabular-nums` rhythm, spacing grids, and concentric border radii (`R_outer = R_inner + padding`) into `design/tokens/*.yaml`, plus built-in archetypes (`cockpit-dense`, `consumer-clean`, `editorial-calm`, `game-tactile`).
- **Multi-Variant Rendering Studio & `Haeryong` Bundles (`bulgasari variants` & `report`)**: Parallel Playwright capture across viewport × theme × UI-state matrices outputting self-contained `Haeryong viewer-protocol` bundles (single root `index.html`, `<= 25 MB`, zero external network/CDNs, zero `localStorage`/`sessionStorage` for `origin === "null"` iframe compatibility in `Haeryong` and `Gul I6 v2`).
- **7-Point "Designer X-Ray" Aesthetic Critique (`bulgasari critique`)**: Zero-LLM quantitative inspection of spacing/radius entropy, CTA visual hierarchy, APCA `Lc` perceptual contrast & dark-mode surface inversion, `1-4px` optical alignment jitter, Korean typography (`word-break: keep-all`, orphans), content-stress overflow, and off-token hardcoded hex blockers.
- **Immutable Golden Verification & Untracked-Clean `TIDE-2` Receipts (`bulgasari capture` & `golden compare|propose`)**: Strict `Concept Frame != Golden` enforcement, untracked-clean `git-staged` `tide.receipt/v1` generation distinguishing `fail` vs. `blocked` (`ENV_INCONCLUSIVE` / `GOLDEN_MISSING`), and `TIDE-CLI` / `TIDE-1` (`0` MCP) with paired `skills/use-bulgasari`.
