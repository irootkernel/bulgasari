# CLI, Subcommand Schemas, and TIDE Contract

*(Target Stage 1 `v0.1.0` normative contract; implementation tracked under `EPIC-001`–`EPIC-004` in [`docs/roadmap/README.md`](../roadmap/README.md). See [`tide-and-aquarium-tobe.md`](tide-and-aquarium-tobe.md) for the complete `TIDE v1.0` wire specification, `tide check` probes, and `tide-tree-sha256/v1` golden vectors.)*

`bulgasari` conforms to **`TIDE v1.0`** (`TIDE-CLI`, `TIDE-1A`, `TIDE-1B`, `TIDE-2`, `clean`, and `0-MCP` discipline) and packages its self-contained Bun/TypeScript runtime under `${BULGASARI_HOME:-${ROOT_KERNEL_HOME:-~/.root-kernel}/bulgasari}` (`0700`) with a thin wrapper at `~/.local/bin/bulgasari` (never using global `npm install -g`).

## 1. Common Flags, Stream Rules, and Exit Code Triplet (`0` / `1` / `2`)

- **Option-position independence:** Common flags (`--json`, `--contract`, `-C <repo-root>`, `--target <repo-root>`, `--receipt-json`, `--receipt-file <abs-path>`, `--dry-run`) are accepted in any option position before `--`. Passing conflicting target flags (`-C a --target b` or repeated `-C`) exits `2` (`INVALID_USAGE`).
- **Exit `0` (`pass` / `ready`):** Introspection succeeded, `doctor` is `ready` (or non-blocking `degraded`), `clean` completed, or verification emitted `verdict: "pass"` (`counts.blocking == 0`).
- **Exit `1` (`fail` / `blocked`):**
  - **`verdict: "fail"`:** True aesthetic X-Ray blocker (`XRAY-001`..`007`), Golden pixel/dimension diff failure, Storyboard dead-end, or Stage 3 Parity mismatch.
  - **`verdict: "blocked"`:** Missing headless browser revision, missing required font family, unreachable target URL/HTML input, or missing initial `design/**/goldens/*.png` baseline (`reason_code: "ENV_INCONCLUSIVE" | "GOLDEN_MISSING"` in native JSON, and prefixed in `tide.receipt/v1` `summary`).
- **Exit `2` (refusal):** Invalid CLI syntax, schema error, non-Git target, symlinked target/receipt path (`REPOSITORY_SYMLINKED`), or dirty/untracked worktree on `git-staged` receipt runs (`WORKTREE_DIRTY`). Emits `tide.error/v1` on `stdout` when `--contract --json` or `--receipt-json` (or `--json` on `doctor`/`clean`) is active; emits 1 compact `tide.error/v1` line on `stderr` in `--receipt-file`-only mode; emits `bulgasari: <message>\n` on `stderr` in human mode.

## 2. Stage 1 (`v0.1.0`) Subcommand Signatures and Native JSON Schemas

### 2.1 `bulgasari version` and `bulgasari doctor`

- `bulgasari version` / `bulgasari --version` -> `bulgasari v0.1.0\n` (exit `0`).
- `bulgasari version --json` -> `{"name":"bulgasari","version":"0.1.0"}\n` (**bare SemVer, no leading `v`**).
- `bulgasari version --contract --json` -> 6-surface `tide.contract/v1` (`surfaces.doctor: {"supported":true,"target_kind":"repo","target_flag":"--target"}`, `surfaces.receipt: {"supported":true,"commands":["critique","capture","golden"],"modes":["stdout","file"]}`, `surfaces.mcp: {"supported":false}`, `surfaces.service: {"supported":false,"transport":"none"}`, `surfaces.clean: {"supported":true,"scopes":["workspace","global"]}`, `surfaces.config: {"supported":false}`).
- `bulgasari doctor [-C <root> | --target <root>] [--json | --contract --json]` -> read-only `tide.doctor/v1` (`target: {"kind":"none","root":null}` when `-C`/`--target` is omitted; `service_state: "not_applicable"`). Checks `runtime.bun`, `browser.playwright_chromium` and `fonts.korean_latin_stack` (both `warn` -> `degraded`, exit `0`, so offline/token workflows remain unblocked while live `capture`/`critique`/`golden compare` emit `verdict: "blocked"`, `ENV_INCONCLUSIVE`, exit `1`), and (when target repo is given) `repo.design_tokens_schema`.

### 2.2 `bulgasari extract-style` (`schema: "bulgasari.tokens/v1"`)

```bash
bulgasari extract-style (--archetype <cockpit-dense|consumer-clean|editorial-calm|game-tactile> | --from <local-html-or-url>) \
  [--out <path.yaml>] [-C <repo> | --target <repo>] [--json]
```

- Writes validated `design/tokens/*.yaml` (when `--out` is passed) and emits `bulgasari.tokens/v1` JSON when `--json` is passed:
  ```json
  {
    "schema": "bulgasari.tokens/v1",
    "archetype": "cockpit-dense",
    "surfaces": {
      "light": {"canvas_l": 0.980, "card1_l": 0.995, "card2_l": 1.000, "border_l": 0.890},
      "dark": {"canvas_l": 0.155, "card1_l": 0.195, "card2_l": 0.235, "border_l": 0.285}
    },
    "palette": {
      "primary": {"l": 0.58, "c": 0.16, "h": 245.0},
      "neutral_chroma_max": 0.02,
      "color_tolerance_de_ok": 0.02
    },
    "typography": {
      "base_px": 13,
      "scale_ratio": 1.20,
      "tabular_nums": "mandatory",
      "min_hangul_line_height": 1.35,
      "font_families": ["Pretendard", "Inter", "system-ui", "sans-serif"]
    },
    "spacing_grid_px": [4, 8, 12, 16, 24, 32],
    "radii_px": {"control": 6, "card": 12, "modal": 16}
  }
  ```

### 2.3 `bulgasari critique` (`schema: "bulgasari.critique/v1"` + `TIDE-2`)

```bash
bulgasari critique [--html <rel-or-abs-html> | --target-url <local-url> | --capture <dir>] \
  [--tokens <path>] [-C <repo> | --target <repo>] [--json] [--receipt-json] [--receipt-file <abs-path>]
```

- Native `--json` output (`bulgasari.critique/v1`):
  ```json
  {
    "schema": "bulgasari.critique/v1",
    "verdict": "pass",
    "reason_code": null,
    "target": {"source": "design/fixtures/app.html", "viewport": {"width": 1440, "height": 900}, "theme": "dark"},
    "counts": {"blocking": 0, "warnings": 0, "total_checked": 7},
    "findings": [
      {
        "rule_id": "XRAY-003",
        "category": "apca_and_dark_inversion",
        "severity": "blocking",
        "selector": "#summary-card > p.subtitle",
        "logical_id": "summary.subtitle",
        "bbox": {"x": 24, "y": 112, "width": 320, "height": 20},
        "measured": {"apca_lc": -38.4, "required_abs_lc": 60.0},
        "message": "Body text |Lc| 38.4 is below minimum 60.0",
        "remediation": "Increase text OKLCH L >= 0.82 on dark card surface L=0.195"
      }
    ]
  }
  ```
- When `--receipt-json` or `--receipt-file` is passed, enforces the untracked-clean `git-staged` gate and emits `tide.receipt/v1` with `operation: "critique"`.

### 2.4 `bulgasari capture`, `bulgasari variants`, `bulgasari golden`, and `bulgasari report`

- **`bulgasari capture [-C <repo>] [--spec <capture.yaml> | --html <file>] --out-dir <external-or-ignored-dir> [--json] [--receipt-json] [--receipt-file <abs-path>]`:** Captures deterministic screenshots + DOM geometry JSON (`operation: "capture"` on `TIDE-2` receipts; `--out-dir` must lie outside `subject.root` or inside gitignored scratch when `--receipt-*` is active so the worktree stays untracked-clean).
- **`bulgasari variants [-C <repo>] --spec <variants.yaml> --bundle-dir <dir> [--max-bundle-bytes 26214400] [--json]`:** Renders 2–4 candidate variants across `viewports × themes × states` and compiles a self-contained `Haeryong` root-`index.html` comparison bundle (`schema: "bulgasari.variants/v1"`).
- **`bulgasari golden compare [-C <repo>] [--spec <golden.yaml>] [--threshold 0.001] [--out-dir <external-or-ignored-dir>] [--json] [--receipt-json] [--receipt-file <abs-path>]`:** Compares current deterministic renders against committed `design/**/goldens/*.png` (`schema: "bulgasari.golden-compare/v1"`, `TIDE-2` `operation: "golden-compare"`). Passing `--out-dir` preserves candidate and diff PNGs (`candidate_png_path`, `diff_png_path`) for Before/After `bulgasari report` bundles. If zero Golden baselines exist (or a referenced baseline PNG is missing), emits `verdict: "blocked"`, `reason_code: "GOLDEN_MISSING"`, `exit 1`.
- **`bulgasari golden propose [-C <repo>] [--spec <golden.yaml>] --out-dir <proposal-staging-dir> [--json]`:** Writes candidate PNGs and visual diff sheets strictly to `--out-dir` (refusing any `--out-dir` resolving inside `**/goldens/**` with exit `2`!) and emits `bulgasari.golden-propose/v1`.
- **`bulgasari report [-C <repo>] --from <critique-or-golden.json> --bundle-dir <dir> [--max-bundle-bytes 26214400] [--json]`:** Compiles an interactive Before/After + X-Ray overlay `Haeryong` `result_report` bundle (`schema: "bulgasari.report/v1"`).

### 2.5 `bulgasari clean` (`workspace` and `global` Scopes)

```bash
bulgasari clean [-C <repo> | --target <repo> | --global] (--older-than <Nd> | --all) [--dry-run] [--json]
```

- When `-C` / `--target` is supplied (or when `--global` is omitted and `cwd` is inside a Git worktree), operates in `"workspace"` scope: `lstat`-walks `<git-path>/tide/receipts/bulgasari/` and deletes only `bulgasari`'s matching receipt JSON files (preserving sibling `<git-path>/tide/receipts/<other-tool>/` and tracked files).
- When `--global` is supplied (or `cwd` is outside any Git worktree with no `-C`/`--target`), operates in `"global"` scope: prunes `<BULGASARI_HOME>/runs/*` temporary capture directories while preserving `<BULGASARI_HOME>/config.yaml`.
