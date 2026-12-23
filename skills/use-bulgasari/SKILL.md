---
name: use-bulgasari
description: "Extract OKLCH/concentric-radius Design DNA tokens, render multi-variant Playwright UI comparison bundles for Haeryong, run deterministic 7-point Designer X-Ray aesthetic critiques, and verify immutable Goldens with untracked-clean TIDE-2 receipts via the bulgasari CLI."
---

# Use Bulgasari

`bulgasari` is a stateless, zero-LLM, zero-MCP (`0` MCP) visual design amplification, Designer X-Ray critique, and Golden conformance CLI paired with **`Haeryong`** visual bundles.

## Core UI Engineering Workflows

1. **Extract Design DNA or Select an Archetype (`extract-style`):**
   ```bash
   bulgasari extract-style --archetype <cockpit-dense|consumer-clean|editorial-calm|game-tactile> --out design/tokens/base.yaml --json
   ```
2. **Pre-Backend Multi-Variant Studio for `Haeryong` (`variants`):**
   ```bash
   bulgasari variants --spec design/variants.yaml --bundle-dir <haeryong-spool>/ui-variants --json
   ```
   Produces a single-root `index.html` bundle (`./` relative asset paths only, `<= 25 MB`, zero external CDNs, zero `localStorage`/`sessionStorage`/`indexedDB`/`cookie`/`Worker("./...")`/`window.open`) ready to embed in a `Haeryong` `plan` or `decision_request`.
3. **Autonomous `See -> Critique -> Polish` Loop (`critique`):**
   ```bash
   bulgasari critique --target-url <local-dev-url> --tokens design/tokens/ --json
   ```
   Resolve `XRAY-001`..`007` (spacing/radius entropy, CTA dominance, APCA `Lc` contrast & dark-mode inversion, `1–4px` optical alignment jitter, Hangul `word-break: keep-all` defects, overflow, and off-token hex colors) before requesting review.
4. **Stage-First Golden Check & `TIDE-2` Receipt (`golden compare` / `propose`, `clean`):**
   ```bash
   # Stage all code, CSS, assets, and docs first (zero unstaged diffs and zero untracked files!):
   git_receipts="$(git -C "$repo" rev-parse --git-path tide/receipts)"
   case "$git_receipts" in /*) ;; *) git_receipts="$repo/$git_receipts" ;; esac
   bulgasari golden compare -C "$repo" --receipt-file "$git_receipts/bulgasari/$(uuidgen | tr 'A-Z' 'a-z').json"

   # Prune stale bulgasari receipt sidecars:
   bulgasari clean -C "$repo" --older-than 7d --json
   ```
   Never overwrite `design/**/goldens/*.png` directly (`Concept Frame != Golden`). Use `bulgasari golden propose --out-dir <staging-dir>` and obtain Master's explicit approval (`Aquarium-Golden-Approval: <decision-ref>` commit trailer).

## References

- Subcommands, flags, and `fail` vs. `blocked` receipt rules: [`references/commands.md`](references/commands.md)
- 7-point Designer X-Ray rubric, archetypes, and `Haeryong` bundle invariants: [`references/xray-critique-and-bundles.md`](references/xray-critique-and-bundles.md)
