/**
 * Multi-Variant Studio (`bulgasari variants`):
 * Renders 2-4 candidate UI variants across `viewport x theme x UI-state` matrices
 * and compiles a self-contained `Haeryong viewer-protocol` (`W1`/`N1`, `origin === "null"`) root-`index.html` bundle.
 */

import fs from "node:fs";
import path from "node:path";
import type { Browser } from "playwright-core";
import YAML from "yaml";
import {
  CORE_UI_STATES,
  capturePageScene,
  parseViewportSpec,
  resolveCaptureTargetUrl,
  type ViewportSpec,
} from "../capture/index.js";
import { type BulgasariCritiqueV1, evaluateXrayScene } from "../critique/index.js";
import {
  type BulgasariTokensV1,
  closeBrowserSafely,
  getArchetypePreset,
  launchDeterministicChromium,
  loadTokensFromFileOrDir,
} from "../dna/index.js";
import { TideError } from "../tide/errors.js";
import {
  escapeHtml,
  MAX_HAERYONG_BUNDLE_BYTES,
  validateHaeryongBundleDir,
} from "./validator.js";

export interface VariantCandidateSpec {
  readonly id: string;
  readonly label?: string;
  readonly html?: string;
  readonly entry_html?: string;
  readonly url?: string;
}

export interface NamedViewportSpec {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

export interface VariantsYamlSpec {
  readonly title?: string;
  readonly tokens?: string;
  readonly variants?: readonly VariantCandidateSpec[];
  readonly viewports?: readonly (
    | string
    | { readonly id?: string; readonly width: number; readonly height: number }
  )[];
  readonly themes?: readonly ("light" | "dark")[];
  readonly states?: readonly string[];
}

export interface VariantMatrixCell {
  readonly variant_id: string;
  readonly viewport_id: string;
  readonly viewport: ViewportSpec;
  readonly theme: "light" | "dark";
  readonly state: string;
  readonly image_rel_path: string;
  readonly verdict: "pass" | "fail" | "blocked";
  readonly blocking_count: number;
  readonly warning_count: number;
  readonly critique: BulgasariCritiqueV1;
}

export interface BulgasariVariantsV1 {
  readonly schema: "bulgasari.variants/v1";
  readonly title: string;
  readonly bundle_dir: string;
  readonly entrypoint: "./index.html";
  readonly total_bytes: number;
  readonly max_bundle_bytes: number;
  readonly variants: readonly {
    readonly id: string;
    readonly label: string;
    readonly dom_anchor_id: string;
    readonly total_blocking: number;
    readonly total_warnings: number;
  }[];
  readonly viewports: readonly NamedViewportSpec[];
  readonly themes: readonly ("light" | "dark")[];
  readonly states: readonly string[];
  readonly cells: readonly VariantMatrixCell[];
}

const DEFAULT_VIEWPORTS: readonly NamedViewportSpec[] = [
  { id: "desktop", width: 1440, height: 900 },
  { id: "mobile", width: 390, height: 844 },
];

function sanitizeSlug(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!cleaned) {
    throw new TideError("INVALID_USAGE", `Invalid identifier ${JSON.stringify(raw)} in variants spec`);
  }
  return cleaned;
}

function normalizeViewports(
  raw: VariantsYamlSpec["viewports"],
): NamedViewportSpec[] {
  if (!raw || raw.length === 0) {
    return [...DEFAULT_VIEWPORTS];
  }
  return raw.map((item, idx) => {
    if (typeof item === "string") {
      const vp = parseViewportSpec(item);
      const id = vp.width <= 480 ? "mobile" : vp.width <= 1024 ? "tablet" : `vp-${idx + 1}`;
      return { id, width: vp.width, height: vp.height };
    }
    if (
      typeof item === "object" &&
      item !== null &&
      typeof item.width === "number" &&
      typeof item.height === "number"
    ) {
      const id = sanitizeSlug(item.id ?? `${item.width}x${item.height}`);
      return { id, width: item.width, height: item.height };
    }
    throw new TideError("INVALID_USAGE", `Invalid viewport entry at index ${idx} in variants spec`);
  });
}

const VIEWER_CSS = `:root {
  color-scheme: dark;
  --bg-canvas: #0f1218;
  --bg-card1: #171c26;
  --bg-card2: #202736;
  --border-subtle: #2c3548;
  --text-primary: #f1f5fb;
  --text-muted: #a6b2c8;
  --accent: #0d9488;
  --pass: #10b981;
  --warn: #f59e0b;
  --fail: #ef4444;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 24px;
  background: var(--bg-canvas);
  color: var(--text-primary);
  font-family: "Pretendard", "Inter", system-ui, -apple-system, sans-serif;
  font-size: 14px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
  word-break: keep-all;
}
header.studio-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 20px;
  background: var(--bg-card1);
  border: 1px solid var(--border-subtle);
  border-radius: 16px;
  margin-bottom: 24px;
}
h1.studio-title {
  margin: 0;
  font-size: 20px;
  line-height: 28px;
}
.controls-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}
.control-group {
  display: flex;
  align-items: center;
  gap: 4px;
  background: var(--bg-card2);
  padding: 4px;
  border-radius: 10px;
  border: 1px solid var(--border-subtle);
}
button.pill-btn {
  background: transparent;
  color: var(--text-muted);
  border: 0;
  border-radius: 6px;
  padding: 6px 12px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
button.pill-btn[aria-pressed="true"] {
  background: var(--accent);
  color: #ffffff;
}
.variants-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(380px, 1fr));
  gap: 16px;
}
article.variant-card {
  background: var(--bg-card1);
  border: 1px solid var(--border-subtle);
  border-radius: 16px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
article.variant-card[data-selected="true"] {
  border-color: var(--accent);
}
.variant-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.variant-name {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}
.badge {
  display: inline-block;
  padding: 4px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
}
.badge-pass { background: rgba(16, 185, 129, 0.18); color: #6ee7b7; }
.badge-fail { background: rgba(239, 68, 68, 0.18); color: #fca5a5; }
.frame-box {
  background: var(--bg-card2);
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--border-subtle);
}
.frame-box img {
  display: block;
  width: 100%;
  height: auto;
}
.findings-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.finding-item {
  background: var(--bg-card2);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 13px;
  border-left: 3px solid var(--warn);
}
.finding-item[data-severity="blocking"] {
  border-left-color: var(--fail);
}
`;

const VIEWER_JS = `(function () {
  var dataEl = document.getElementById("bulgasari-matrix-data");
  if (!dataEl) return;
  var matrix = JSON.parse(dataEl.textContent || "{}");
  var memState = {
    variant: matrix.defaultVariant || "",
    viewport: matrix.defaultViewport || "desktop",
    theme: matrix.defaultTheme || "dark",
    state: matrix.defaultState || "default"
  };

  function parseHash() {
    var raw = (window.location.hash || "").replace(/^#/, "");
    if (!raw) return;
    var parts = raw.split("&");
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split("=");
      var k = decodeURIComponent(kv[0] || "");
      var v = decodeURIComponent(kv[1] || "");
      if (k === "variant" && v) memState.variant = v;
      if (k === "viewport" && v) memState.viewport = v;
      if (k === "theme" && v) memState.theme = v;
      if (k === "state" && v) memState.state = v;
    }
  }

  function writeHash() {
    var next =
      "#variant=" + encodeURIComponent(memState.variant) +
      "&viewport=" + encodeURIComponent(memState.viewport) +
      "&theme=" + encodeURIComponent(memState.theme) +
      "&state=" + encodeURIComponent(memState.state);
    if (window.location.hash !== next) {
      window.location.hash = next;
    }
  }

  function render() {
    var btns = document.querySelectorAll("button.pill-btn[data-dim]");
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var dim = b.getAttribute("data-dim");
      var val = b.getAttribute("data-val");
      b.setAttribute("aria-pressed", memState[dim] === val ? "true" : "false");
    }

    var cards = document.querySelectorAll("article.variant-card");
    for (var c = 0; c < cards.length; c++) {
      var card = cards[c];
      var vid = card.getAttribute("data-variant-id");
      card.setAttribute("data-selected", memState.variant === vid ? "true" : "false");
      var key = vid + "|" + memState.viewport + "|" + memState.theme + "|" + memState.state;
      var cell = (matrix.cellsByKey || {})[key];
      if (!cell) continue;
      var img = card.querySelector("img.variant-shot");
      if (img) {
        img.setAttribute("src", cell.image_rel_path);
        img.setAttribute("alt", vid + " " + memState.viewport + " " + memState.theme + " " + memState.state);
      }
      var badge = card.querySelector(".cell-badge");
      if (badge) {
        badge.textContent = cell.verdict.toUpperCase() + " (" + cell.blocking_count + "B / " + cell.warning_count + "W)";
        badge.className = "badge cell-badge " + (cell.verdict === "pass" ? "badge-pass" : "badge-fail");
      }
    }
  }

  document.addEventListener("click", function (ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    var dim = t.getAttribute("data-dim");
    var val = t.getAttribute("data-val");
    if (dim && val) {
      memState[dim] = val;
      writeHash();
      render();
    }
  });

  window.addEventListener("hashchange", function () {
    parseHash();
    render();
  });

  parseHash();
  render();
})();
`;

export async function runVariantsStudio(options: {
  readonly specPath: string;
  readonly bundleDir: string;
  readonly maxBundleBytes?: number;
  readonly cwd: string;
  readonly repoRoot: string | null;
  readonly env: NodeJS.ProcessEnv;
  readonly sharedBrowser?: Browser | null;
}): Promise<BulgasariVariantsV1> {
  const baseDir = options.repoRoot ?? options.cwd;
  const maxBytes = options.maxBundleBytes ?? MAX_HAERYONG_BUNDLE_BYTES;
  const absSpec = path.isAbsolute(options.specPath)
    ? options.specPath
    : path.resolve(baseDir, options.specPath);

  let specStat: fs.Stats;
  try {
    specStat = fs.lstatSync(absSpec);
  } catch {
    throw new TideError("INVALID_USAGE", `Variants spec file not found: ${options.specPath}`);
  }
  if (specStat.isSymbolicLink()) {
    throw new TideError("REPOSITORY_SYMLINKED", `Variants spec file is a symlink: ${absSpec}`);
  }
  const specDir = path.dirname(absSpec);
  const parsed = YAML.parse(fs.readFileSync(absSpec, "utf8")) as VariantsYamlSpec;
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.variants)) {
    throw new TideError(
      "INVALID_USAGE",
      `Invalid variants spec ${options.specPath}: expected 'variants' array`,
    );
  }
  if (parsed.variants.length < 2 || parsed.variants.length > 4) {
    throw new TideError(
      "INVALID_USAGE",
      `Variants studio requires 2..4 candidate variants (got ${parsed.variants.length})`,
    );
  }

  const seenVariantIds = new Set<string>();
  const normalizedVariants = parsed.variants.map((v) => {
    const id = sanitizeSlug(v.id);
    if (seenVariantIds.has(id)) {
      throw new TideError("INVALID_USAGE", `Duplicate variant id '${id}' in ${options.specPath}`);
    }
    seenVariantIds.add(id);
    const htmlRel = v.entry_html ?? v.html;
    return {
      id,
      label: v.label?.trim() || v.id,
      htmlPath: htmlRel ? path.resolve(specDir, htmlRel) : null,
      targetUrl: v.url ?? null,
    };
  });

  const viewports = normalizeViewports(parsed.viewports);
  const themes: ("light" | "dark")[] =
    parsed.themes && parsed.themes.length > 0 ? [...parsed.themes] : ["light", "dark"];
  for (const th of themes) {
    if (th !== "light" && th !== "dark") {
      throw new TideError("INVALID_USAGE", `Unsupported theme ${JSON.stringify(th)} in variants spec`);
    }
  }
  const states: string[] =
    parsed.states && parsed.states.length > 0 ? [...parsed.states] : [...CORE_UI_STATES];

  let tokens: BulgasariTokensV1 = getArchetypePreset("cockpit-dense");
  let enforceExplicitTokenPalette = false;
  if (parsed.tokens) {
    tokens = loadTokensFromFileOrDir(path.resolve(specDir, parsed.tokens));
    enforceExplicitTokenPalette = true;
  } else if (fs.existsSync(path.join(baseDir, "design", "tokens"))) {
    try {
      tokens = loadTokensFromFileOrDir(path.join(baseDir, "design", "tokens"));
      enforceExplicitTokenPalette = true;
    } catch {
      tokens = getArchetypePreset("cockpit-dense");
    }
  }

  const resolvedBundleDir = path.isAbsolute(options.bundleDir)
    ? options.bundleDir
    : path.resolve(options.cwd, options.bundleDir);

  fs.mkdirSync(path.join(resolvedBundleDir, "assets"), { recursive: true });
  fs.mkdirSync(path.join(resolvedBundleDir, "captures"), { recursive: true });

  let ownedBrowser: Browser | null = null;
  try {
    const browser =
      options.sharedBrowser ?? (ownedBrowser = await launchDeterministicChromium(options.env));

    const cells: VariantMatrixCell[] = [];
    const cellsByKey: Record<
      string,
      {
        image_rel_path: string;
        verdict: string;
        blocking_count: number;
        warning_count: number;
      }
    > = {};

    for (const variant of normalizedVariants) {
      const resolvedTarget = resolveCaptureTargetUrl(
        { htmlPath: variant.htmlPath, targetUrl: variant.targetUrl },
        specDir,
      );

      for (const vp of viewports) {
        for (const theme of themes) {
          for (const state of states) {
            const safeState = sanitizeSlug(state);
            const fileName = `${variant.id}-${vp.id}-${theme}-${safeState}.png`;
            const absShot = path.join(resolvedBundleDir, "captures", fileName);
            const relShot = `./captures/${fileName}`;

            const { scene } = await capturePageScene({
              url: resolvedTarget.url,
              displaySource: `${variant.id}:${vp.id}:${theme}:${state}`,
              viewport: { width: vp.width, height: vp.height },
              theme,
              uiState: state,
              screenshotPath: absShot,
              sharedBrowser: browser,
              env: options.env,
            });

            const critique = evaluateXrayScene(scene, tokens, {
              enforceExplicitTokenPalette,
            });

            const cell: VariantMatrixCell = {
              variant_id: variant.id,
              viewport_id: vp.id,
              viewport: { width: vp.width, height: vp.height },
              theme,
              state,
              image_rel_path: relShot,
              verdict: critique.verdict,
              blocking_count: critique.counts.blocking,
              warning_count: critique.counts.warnings,
              critique,
            };
            cells.push(cell);
            cellsByKey[`${variant.id}|${vp.id}|${theme}|${state}`] = {
              image_rel_path: relShot,
              verdict: critique.verdict,
              blocking_count: critique.counts.blocking,
              warning_count: critique.counts.warnings,
            };
          }
        }
      }
    }

    const title = parsed.title?.trim() || "Bulgasari Multi-Variant Comparison Studio";
    const defaultVp = viewports[0]!.id;
    const defaultTheme = themes.includes("dark") ? "dark" : themes[0]!;
    const defaultState = states[0]!;
    const defaultVariant = normalizedVariants[0]!.id;

    fs.writeFileSync(path.join(resolvedBundleDir, "assets", "viewer.css"), VIEWER_CSS, "utf8");
    fs.writeFileSync(path.join(resolvedBundleDir, "assets", "viewer.js"), VIEWER_JS, "utf8");

    const variantSummaryList = normalizedVariants.map((v) => {
      const vCells = cells.filter((c) => c.variant_id === v.id);
      const totalBlocking = vCells.reduce((acc, c) => acc + c.blocking_count, 0);
      const totalWarnings = vCells.reduce((acc, c) => acc + c.warning_count, 0);
      return {
        id: v.id,
        label: v.label,
        dom_anchor_id: `variant-${v.id}`,
        total_blocking: totalBlocking,
        total_warnings: totalWarnings,
      };
    });

    const cardsHtml = normalizedVariants
      .map((v) => {
        const defaultCell =
          cells.find(
            (c) =>
              c.variant_id === v.id &&
              c.viewport_id === defaultVp &&
              c.theme === defaultTheme &&
              c.state === defaultState,
          ) ?? cells.find((c) => c.variant_id === v.id)!;

        const topFindings = defaultCell.critique.findings.slice(0, 6);
        const findingsHtml =
          topFindings.length === 0
            ? `<div class="finding-item" id="finding-${escapeHtml(v.id)}-clean">0 Designer X-Ray defects on default frame</div>`
            : topFindings
                .map((f, idx) => {
                  const anchorId = `finding-${v.id}-${f.rule_id.toLowerCase()}-${idx + 1}`;
                  return `<div class="finding-item" id="${escapeHtml(anchorId)}" data-severity="${escapeHtml(f.severity)}"><strong>${escapeHtml(f.rule_id)}</strong> (${escapeHtml(f.selector)}): ${escapeHtml(f.message)}</div>`;
                })
                .join("\n");

        return `<article class="variant-card" id="variant-${escapeHtml(v.id)}" data-variant-id="${escapeHtml(v.id)}">
  <div class="variant-head">
    <h2 class="variant-name">${escapeHtml(v.label)}</h2>
    <div>
      <button type="button" class="pill-btn" data-dim="variant" data-val="${escapeHtml(v.id)}">Focus</button>
      <span class="badge cell-badge ${defaultCell.verdict === "pass" ? "badge-pass" : "badge-fail"}">${escapeHtml(defaultCell.verdict.toUpperCase())} (${defaultCell.blocking_count}B / ${defaultCell.warning_count}W)</span>
    </div>
  </div>
  <div class="frame-box">
    <img class="variant-shot" src="${escapeHtml(defaultCell.image_rel_path)}" alt="${escapeHtml(v.label)}" />
  </div>
  <div class="findings-list">
    ${findingsHtml}
  </div>
</article>`;
      })
      .join("\n");

    const makeButtons = (dim: string, values: readonly { val: string; label: string }[]) =>
      values
        .map(
          (item) =>
            `<button type="button" class="pill-btn" data-dim="${escapeHtml(dim)}" data-val="${escapeHtml(item.val)}">${escapeHtml(item.label)}</button>`,
        )
        .join("");

    const embeddedMatrixJson = JSON.stringify({
      defaultVariant,
      defaultViewport: defaultVp,
      defaultTheme,
      defaultState,
      cellsByKey,
    }).replace(/</g, "\\u003c");

    const indexHtml = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="./assets/viewer.css" />
</head>
<body>
  <header class="studio-header" id="studio-controls">
    <h1 class="studio-title">${escapeHtml(title)}</h1>
    <div class="controls-bar">
      <div class="control-group" role="group" aria-label="Viewport">
        ${makeButtons(
          "viewport",
          viewports.map((vp) => ({ val: vp.id, label: `${vp.id} (${vp.width}x${vp.height})` })),
        )}
      </div>
      <div class="control-group" role="group" aria-label="Theme">
        ${makeButtons(
          "theme",
          themes.map((t) => ({ val: t, label: t })),
        )}
      </div>
      <div class="control-group" role="group" aria-label="State">
        ${makeButtons(
          "state",
          states.map((s) => ({ val: s, label: s })),
        )}
      </div>
    </div>
  </header>
  <main class="variants-grid" id="variants-board">
    ${cardsHtml}
  </main>
  <script id="bulgasari-matrix-data" type="application/json">${embeddedMatrixJson}</script>
  <script src="./assets/viewer.js"></script>
</body>
</html>
`;

    fs.writeFileSync(path.join(resolvedBundleDir, "index.html"), indexHtml, "utf8");

    const validation = validateHaeryongBundleDir(resolvedBundleDir, maxBytes);
    if (!validation.valid) {
      throw new TideError(
        "INTERNAL_ERROR",
        `Generated Haeryong variants bundle failed protocol checks: ${validation.errors.join("; ")}`,
        1,
      );
    }

    const manifestDoc: BulgasariVariantsV1 = {
      schema: "bulgasari.variants/v1",
      title,
      bundle_dir: resolvedBundleDir,
      entrypoint: "./index.html",
      total_bytes: validation.totalBytes,
      max_bundle_bytes: maxBytes,
      variants: variantSummaryList,
      viewports,
      themes,
      states,
      cells,
    };
    fs.writeFileSync(
      path.join(resolvedBundleDir, "assets", "manifest.json"),
      `${JSON.stringify(manifestDoc, null, 2)}\n`,
      "utf8",
    );

    const postManifestCheck = validateHaeryongBundleDir(resolvedBundleDir, maxBytes);
    if (!postManifestCheck.valid) {
      fs.unlinkSync(path.join(resolvedBundleDir, "assets", "manifest.json"));
      throw new TideError(
        "INTERNAL_ERROR",
        `Bundle exceeded byte budget (${postManifestCheck.totalBytes} > ${maxBytes}): ${postManifestCheck.errors.join("; ")}`,
        1,
      );
    }

    return {
      ...manifestDoc,
      total_bytes: postManifestCheck.totalBytes,
    };
  } finally {
    await closeBrowserSafely(ownedBrowser);
  }
}
