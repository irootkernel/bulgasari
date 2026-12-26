# Haeryong `viewer-protocol` (`W1`/`N1`) Bundles, Immutable Goldens, and Parity

*(Target Stage 1 `v0.1.0` normative contract for `Haeryong` bundles and Goldens under `EPIC-004`; Stage 2 Storyboard and Stage 3 Parity contracts frozen for forward compatibility.)*

## 1. Exact `Haeryong viewer-protocol` (`TASK-017-01` `W1`/`N1`) & `Gul I6 v2` Bundle Rules

Every `--bundle-dir` produced by `bulgasari variants` and `bulgasari report` renders inside **Haeryong's `single_port_opaque_sandbox`** and **Gul's `I6 v2` reverse proxy** (`/r/{session_token}/...` and `/rd/{session_token}/...`), which enforce `<iframe sandbox="allow-scripts allow-forms allow-popups">` (**`window.origin === "null"`**) and HTTP `Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups; frame-ancestors 'self' ...`.

Generated bundles MUST satisfy **all six wire invariants** (enforced by `src/bundle/` at build time and verified by `tests/e2e/ui/`):

1. **Single Root `index.html` Entrypoint:**
   - Always emit `<bundle-dir>/index.html` at the bundle root so Haeryong's default-page chain (`preferred default -> package default -> root index.html`) resolves immediately without directory-listing ambiguity.
2. **Relative `./` Asset Paths ONLY (`W1` Rule — Zero Root-Relative `/...` Paths):**
   - Because Haeryong and Gul mount bundle files beneath `/r/{session_token}/` or `/rd/{session_token}/`, root-relative paths like `/assets/app.js` or `/captures/v1.webp` resolve against the proxy host root and `404`!
   - Every asset reference (`<img src="./captures/...">`, `<link href="./assets/style.css">`, `<script src="./assets/viewer.js">`, `fetch("./manifest.json")`) MUST start with `./` (or be inlined directly into `index.html`).
3. **Zero External Network / Zero CDN (`0%` Egress):**
   - Inline all CSS, viewer JavaScript, SVG icons, and critique JSON (or place local files under `./assets/` and `./captures/`). Never emit external protocol URLs, Google Fonts links, or external script tags.
4. **Strict Null-Origin Browser API Ban (`W1` Rule):**
   - **NEVER** touch `window.localStorage`, `window.sessionStorage`, `window.indexedDB`, `caches`, or `document.cookie` (even inside feature checks without guarding, and never as state storage — all throw `SecurityError` under `origin === "null"`). Store active variant, viewport, theme, UI state, and Before/After slider position strictly in memory and URL fragment hashes (`#variant=b&viewport=mobile&theme=dark&state=empty`).
   - **NEVER** call `new Worker("./...")`, `new SharedWorker(...)`, or `navigator.serviceWorker` (script-URL Workers fail origin checks under `null` origin; run interactive diff/slider UI directly on the main thread).
   - **NEVER** call `window.open(...)` or assign `top.location` / `parent.location`.
5. **Hard Footprint Cap (`<= 25 MB` = `26,214,400` Bytes Total):**
   - Sum `lstatSync(file).size` across every file in `<bundle-dir>`. Fail closed (exit `1` with explicit byte breakdown) before finalizing if total bytes exceed `--max-bundle-bytes` (default `26,214,400`).
6. **Semantic DOM `id` Anchors for `Haeryong` Loader Integration:**
   - Assign stable, human-readable DOM `id` attributes to every variant card and X-Ray finding block (`id="variant-a"`, `id="variant-b"`, `id="finding-xray-003-1"`). When Haeryong serves the bundle with `/__haeryong/loader.js` injected, `#region=<id>`, anchored owner `Notes`, and `region.focus` work out-of-the-box with zero coupled Haeryong runtime dependency!

## 2. Canonical Git `design/**` vs. `Haeryong` Spool Separation

- **`Haeryong` bundles (`--bundle-dir <external-spool>/...`):** Own human visual review (`plan`, `decision_request`, `result_report`), side-by-side variant inspection, and anchored owner notes. Bundles are generated outside the Git worktree (or in gitignored scratch) so they never pollute `git status`.
- **Product Git `design/**` tree:** Owns offline deterministic CI and commit-gate truth (`design/tokens/*.yaml`, `design/**/goldens/*.png`, and future Stage 2 `design/scenarios/*/storyboard.yaml`), operating 100% offline even when `Haeryong` is not installed or stopped.

## 3. Immutable Golden Defense (`Concept Frame != Golden`)

1. **Concept frames are never Goldens:** Pre-backend mockups or `variants` studio captures express visual direction only; only deterministic captures of the real product renderer approved by Master may enter `design/**/goldens/*.png`.
2. **`bulgasari golden compare`:** Computes pixel diff ratio (`pixelmatch`-equivalent perceptual YIQ delta threshold `0.1`, anti-aliasing aware) and image dimension parity against `design/**/goldens/*.png`:
   - `diff_ratio <= threshold` (default `0.001`) and matching image dimensions (`dimension_mismatch == false`) -> `verdict: "pass"`, `exit 0`.
   - `diff_ratio > threshold` or dimension mismatch (`dimension_mismatch == true`) -> `verdict: "fail"`, `exit 1`.
   - Missing baseline directory or missing baseline PNG -> `verdict: "blocked"`, `reason_code: "GOLDEN_MISSING"`, `exit 1`.
3. **`bulgasari golden propose --out-dir <staging-dir>`:** Writes candidate PNGs, side-by-side diff PNGs, and `proposal.json` (`sha256` preimage & candidate digests) exclusively to `<staging-dir>`. Any `--out-dir` resolving inside `**/goldens/**` is rejected (`exit 2`, `INVALID_USAGE`).
4. **Commit-gate trailer enforcement:** Aquarium's `receipt_gate.py` blocks any Git commit touching `**/goldens/**` unless the commit message includes `Aquarium-Golden-Approval: <decision-ref>`.

## 4. Stage 2 Storyboard & Stage 3 Web-to-Flutter Parity Forward Boundaries

- **Stage 2 (`bulgasari storyboard` & `replay`, `ui-storyboard/v1`):** Stateless static state-graph and Playwright journey verifier over `design/scenarios/*/storyboard.yaml` (`Logical UI ID` `data-ui-id` reachability, dead-end detection, terminal-state proof), keeping `Podway` completely decoupled from UI domain schemas.
- **Stage 3 (`bulgasari parity` & `dart/bulgasari_flutter`, `ui-cross-platform-parity/v1`):** Compares Web and Flutter capture manifests under `bulgasari.parity-policy/v1` (`flow: exact`, `state: exact`, `content: exact`, `semantics: exact`, `tokens: equivalent`, `visual: equivalent`, `interaction/navigation: adaptive`).
