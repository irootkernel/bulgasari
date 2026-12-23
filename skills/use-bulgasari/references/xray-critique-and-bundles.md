# Designer X-Ray Critique Rubric and `Haeryong` Bundle Rules

## 7-Point Designer X-Ray Defect Classes (`bulgasari critique`)

1. **`XRAY-001` (`spacing_radius_entropy`):** Off-grid container paddings/gaps (`> 1px` off `spacing_grid_px`) or nested rounded child where `R_inner > max(0, R_outer - inner_offset) + 2px` (pills `>= 999px` exempt).
2. **`XRAY-002` (`hierarchy_cta_dominance`):** `> 1` visible high-chroma filled primary CTA button in the same fold/modal, or `H1`/`H2` `< 1.15 * base_px`.
3. **`XRAY-003` (`apca_and_dark_inversion`):** APCA `0.0.98G-4g` body copy `|Lc| < 60` (`< 45` blocking), large/control text `|Lc| < 45`, or dark-mode elevated card darker than parent (`L_child < L_parent - 0.01`).
4. **`XRAY-004` (`optical_alignment_jitter`):** `0.5px < |delta| <= 4.0px` top/left edge misalignment across row/column sibling cards or controls.
5. **`XRAY-005` (`korean_typography_hygiene`):** Multi-line Hangul text missing `word-break: keep-all`, `line-height / font-size < 1.35`, or 1-syllable Hangul heading orphans.
6. **`XRAY-006` (`content_stress_overflow`):** Unintended overflow (`scrollWidth > clientWidth + 1`), clipped text without ellipsis, or broken Grid card height symmetry across `empty`, `error`, and `long-text` states.
7. **`XRAY-007` (`off_token_slop_blocker`):** Off-token colors ($\Delta E_{\text{OK}} > 0.02$) or boilerplate Tailwind purple-blue hex/gradient stops (`#6366f1`, `#8b5cf6`, `#a855f7`, `#3b82f6`) absent from `design/tokens/*.yaml`.

## `Haeryong viewer-protocol` (`TASK-017-01` `W1`/`N1`, `origin === "null"`) Bundle Rules

- **Single root `index.html`** entry (`<= 25 MB` = `26,214,400` B total bundle footprint).
- **Relative `./` asset paths ONLY** (never root-relative `/assets/...`, which 404s under `/r/{token}/` and `/rd/{token}/`).
- **Zero external network dependencies** (no CDN scripts, external stylesheets, or remote web fonts).
- **Zero null-origin banned APIs:** Never call `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`, `new Worker("./...")`, or `window.open(...)`; store UI state in memory + `#variant=...` URL hashes and place stable DOM `id` attributes on cards/findings for `Haeryong` `#region=` anchoring.
