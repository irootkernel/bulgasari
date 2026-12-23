# ADR-0002: Deliver Visual UI Proposals as `Haeryong viewer-protocol` Companion Bundles and Protect Goldens via Commit-Gate Trailers

- **Status:** `Accepted`
- **Date:** `2026-12-23`

## Context

Visual variants and Before/After regression diffs lose critical engineering context if dumped into a standalone gallery disconnected from design specifications, architecture diagrams (`stack-diagram`), and human review notes. Meanwhile, `Haeryong` and `Gul I6 v2` (`library_proxy.go`) already serve sandboxed visual bundles (`origin === "null"`) across Mac desktop and Tailnet iPad/iPhone readers. Separately, automated UI workflows risk "self-attestation by Golden overwrite" if coding agents can silently update baseline screenshots or capture dirty untracked CSS assets.

## Decision

1. **`Haeryong` Official Companion Bundle Output (Zero `Gul` Mutation):**
   - `bulgasari variants` and `bulgasari report` emit self-contained `Haeryong viewer-protocol` directories (`--bundle-dir`): single root `index.html`, `<= 25 MB` size cap, zero external CDN/font/network requests, and zero `localStorage`/`sessionStorage` (using in-memory state + `#variant=...` URL hashes so `origin === "null"` iframes never throw `SecurityError`).
   - Post-`Gul INIT-08`, register `use-bulgasari` alongside `stack-diagram` in `Haeryong`'s `companion_skills`, keeping durable CI truth in Git (`design/**`) and human visual review in `Haeryong`.
2. **Immutable Golden Defense & Untracked-Clean `TIDE-2` Receipts:**
   - Enforce `Concept Frame != Golden`. `bulgasari golden propose` never overwrites `design/**/goldens/*.png`; Aquarium's `receipt_gate.py` blocks any staged edit under `**/goldens/**` lacking a Master-authorized `Aquarium-Golden-Approval: <decision-ref>` commit trailer.
   - Require both clean unstaged tracked diffs and zero non-ignored untracked files (`git ls-files --others --exclude-standard -z`) before issuing `git-staged` `tide.receipt/v1` sidecars, and separate `verdict: "blocked"` (`ENV_INCONCLUSIVE` / `GOLDEN_MISSING`) from `verdict: "fail"`.

## Rejected Alternatives

- **Build a dedicated web server/database inside `bulgasari` or a standalone `Gul` Golden tab:** Rejected because it duplicates `Haeryong`'s version history, anchored notes, backlinks, and `Gul I6 v2` Tailnet proxy while violating single-responsibility boundaries.
- **Provide a `bulgasari golden update --accept` flag callable autonomously by agents:** Rejected because autonomous Golden overwrites mask visual regressions; promotion requires explicit Master approval enforced at the Git commit gate.

## Consequences

- `test-e2e-ui` must validate generated `Haeryong` bundles against strict `origin === "null"` no-storage and zero-external-request rules.
- Product repositories separate fast inner-loop UI smoke checks (`Makefile` `test-e2e-ui` / Gaori `e2e-ui`) from heavy multi-viewport and cross-platform parity matrices (`test-deploy` / Gaori `deploy`).
