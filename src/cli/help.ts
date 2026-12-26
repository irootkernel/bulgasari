/**
 * Human-readable help renderer for bulgasari TIDE-CLI subcommands.
 */

import { TideError } from "../tide/errors.js";

const HELP_TOPICS: Readonly<Record<string, string>> = {
  version: [
    "Usage: bulgasari version [--json | --contract --json]",
    "",
    "Print Bulgasari CLI version or TIDE v1.0 contract JSON.",
  ].join("\n"),
  doctor: [
    "Usage: bulgasari doctor [-C <repo-root> | --target <repo-root>] [--json | --contract --json]",
    "",
    "Run read-only runtime, BULGASARI_HOME, Playwright Chromium, font, and token schema diagnostics.",
  ].join("\n"),
  clean: [
    "Usage: bulgasari clean [-C <repo-root> | --target <repo-root> | --global] [--scope <workspace|global>] (--older-than <Nd> | --all) [--dry-run] [--json]",
    "",
    "Prune bulgasari TIDE-2 receipt sidecars (workspace) or temporary run directories (global).",
  ].join("\n"),
  "extract-style": [
    "Usage: bulgasari extract-style (--archetype <id> | --from <html-or-url>) [--out <tokens.yaml>] [-C <repo>] [--json]",
    "",
    "Extract OKLCH surface lightness steps, typography rhythm, spacing grid, and concentric radii into bulgasari.tokens/v1.",
  ].join("\n"),
  variants: [
    "Usage: bulgasari variants --spec <variants.yaml> --bundle-dir <dir> [--max-bundle-bytes 26214400] [-C <repo>] [--json]",
    "",
    "Capture 2-4 candidate UI variants across viewport x theme x 5 UI states into an origin==='null'-safe Haeryong root-index.html bundle.",
  ].join("\n"),
  critique: [
    "Usage: bulgasari critique (--html <file> | --target-url <url> | --capture <dir>) [--tokens <path>] [--strict] [-C <repo>] [--json] [--receipt-json] [--receipt-file <abs-path>]",
    "",
    "Run the 7-point Designer X-Ray aesthetic & Hangul typography critique engine (XRAY-001..007).",
  ].join("\n"),
  capture: [
    "Usage: bulgasari capture (--spec <capture.yaml> | --html <file>) --out-dir <dir> [-C <repo>] [--json] [--receipt-json] [--receipt-file <abs-path>]",
    "",
    "Run deterministic motion-frozen Playwright screenshot and DOM geometry capture.",
  ].join("\n"),
  golden: [
    "Usage:",
    "  bulgasari golden compare [-C <repo>] [--spec <golden.yaml>] [--threshold 0.001] [--out-dir <dir>] [--json] [--receipt-json] [--receipt-file <abs-path>]",
    "  bulgasari golden propose [-C <repo>] [--spec <golden.yaml>] --out-dir <staging-dir> [--json]",
    "",
    "Verify renders against committed design/**/goldens/*.png or stage non-overwriting Golden proposals.",
  ].join("\n"),
  report: [
    "Usage: bulgasari report --from <critique-or-golden.json> --bundle-dir <dir> [--max-bundle-bytes 26214400] [-C <repo>] [--json]",
    "",
    "Compile an interactive Before/After + Designer X-Ray Haeryong result_report root-index.html bundle.",
  ].join("\n"),
};

export function renderHelp(version: string, topic?: string): string {
  if (topic && topic !== "help") {
    const body = HELP_TOPICS[topic];
    if (!body) {
      throw new TideError("INVALID_USAGE", `Unknown help topic ${JSON.stringify(topic)}`);
    }
    return `bulgasari v${version}\n\n${body}\n`;
  }

  return [
    `bulgasari v${version} — deterministic AI visual design amplification & Haeryong companion CLI`,
    "",
    "Usage: bulgasari <command> [options]",
    "",
    "Commands:",
    "  version        Print CLI version or TIDE-1A contract (--contract --json)",
    "  doctor         Read-only environment, browser, font, and token diagnostics (TIDE-1B)",
    "  extract-style  Extract Design DNA tokens or emit built-in OKLCH archetypes",
    "  variants       Render multi-variant Playwright matrix into a Haeryong bundle",
    "  critique       Run 7-point Designer X-Ray aesthetic critique (XRAY-001..007)",
    "  capture        Deterministic Playwright screenshot & DOM geometry capture",
    "  golden         Immutable Golden comparison (compare) & non-overwriting staging (propose)",
    "  report         Compile Before/After + X-Ray Haeryong result_report bundle",
    "  clean          Prune workspace TIDE-2 receipt sidecars or global temporary runs",
    "  help           Show help for bulgasari or a specific subcommand",
    "",
    "Common options:",
    "  -C, --target <repo>        Target Git worktree root",
    "  --json                     Emit machine-readable UTF-8 JSON on stdout",
    "  --contract --json          Emit TIDE v1.0 contract/doctor schema on stdout",
    "  --receipt-json             Emit compact tide.receipt/v1 (<= 2,048 B) on stdout",
    "  --receipt-file <abs-path>  Atomically hard-link tide.receipt/v1 sidecar (0600)",
    "  -h, --help                 Show help message",
    "",
  ].join("\n");
}
