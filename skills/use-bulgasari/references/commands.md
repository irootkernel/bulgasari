# Bulgasari CLI Commands and Receipt Semantics

## Common Flags & Exit Codes (`0` / `1` / `2`)

- `-C <repo-root>`, `--target <repo-root>`: Target Git repository root (accepted in option positions before `--`).
- `--json`: Emits deterministic UTF-8 JSON on `stdout` (`bulgasari version --json` emits bare SemVer `{"name":"bulgasari","version":"0.1.0"}`).
- Exit `0`: Introspection `ready`/`degraded`, `clean` succeeded, or verification `verdict: "pass"`.
- Exit `1`: Design/Golden defect (`verdict: "fail"`) or missing browser/font/Golden prerequisite (`verdict: "blocked"`, prefixed with `ENV_INCONCLUSIVE` or `GOLDEN_MISSING` in `tide.receipt/v1` `summary`).
- Exit `2`: Invalid CLI flags, schema error, symlinked target/receipt path (`REPOSITORY_SYMLINKED`), or dirty/untracked worktree on `git-staged` receipt request (`WORKTREE_DIRTY`, `tide.error/v1`).

## Stage 1 (`v0.1.0`) Subcommands

| Command | Primary Flags | Output / Receipt |
| --- | --- | --- |
| `bulgasari version` | `[--json]` or `[--contract --json]` | `bulgasari v0.1.0` / bare-SemVer JSON / 6-surface `tide.contract/v1` |
| `bulgasari doctor` | `[-C <root>] [--json]` or `[--contract --json]` | `TIDE-CLI` text / `tide.doctor/v1` (`target.kind: "none"` when `-C` omitted) |
| `bulgasari extract-style` | `[--from <html-or-url>] [--archetype <id>] [--out <tokens.yaml>] [--json]` | `design/tokens/*.yaml` + `bulgasari.tokens/v1` |
| `bulgasari variants` | `--spec <variants.yaml> --bundle-dir <dir> [--json]` | `Haeryong` root-`index.html` comparison bundle (`bulgasari.variants/v1`) |
| `bulgasari critique` | `(--html <file> \| --target-url <url> \| --capture <dir>) [--tokens <dir>] [--json] [--receipt-json] [--receipt-file <abs-path>]` | `bulgasari.critique/v1` (`XRAY-001`..`007`) / `tide.receipt/v1` (`operation: "critique"`) |
| `bulgasari capture` | `[--spec <capture.yaml> \| --html <file>] --out-dir <dir> [--json] [--receipt-json] [--receipt-file <abs-path>]` | Capture manifest / `tide.receipt/v1` (`operation: "capture"`) |
| `bulgasari golden compare` / `propose` | `[-C <root>] [--out-dir <staging> on propose] [--json] [--receipt-json] [--receipt-file <abs-path>]` | `bulgasari.golden-compare/v1` (`tide.receipt/v1` `operation: "golden-compare"`) / non-overwriting `bulgasari.golden-propose/v1` |
| `bulgasari report` | `--from <json> --bundle-dir <dir> [--json]` | `Haeryong` Before/After root-`index.html` bundle (`bulgasari.report/v1`) |
| `bulgasari clean` | `[-C <root> \| --global] (--older-than <Nd> \| --all) [--dry-run] [--json]` | Prunes `<git-path>/tide/receipts/bulgasari/*.json` (`workspace`) or `<BULGASARI_HOME>/runs/*` (`global`) |
