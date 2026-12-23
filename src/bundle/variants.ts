/**
 * Multi-Variant Studio (`bulgasari variants`):
 * Renders 2-4 candidate UI variants across `viewport x theme x UI-state` matrices using pooled
 * `(viewport, theme)` BrowserContexts + bounded concurrency, and compiles a self-contained
 * `Haeryong viewer-protocol` (`W1`/`N1`, `origin === "null"`) root-`index.html` bundle.
 */

import fs from "node:fs";
import path from "node:path";
import type { Browser } from "playwright-core";
import YAML from "yaml";
import {
  CORE_UI_STATES,
  capturePageScene,
  closeBrowserSafely,
  launchDeterministicChromium,
  parseViewportSpec,
  ReusableContextPool,
  resolveCaptureTargetUrl,
  resolveOptimalCaptureConcurrency,
  runWithConcurrencyLimit,
  type ViewportSpec,
} from "../capture/index.js";
import { type BulgasariCritiqueV1, evaluateXrayScene } from "../critique/index.js";
import {
  BulgasariDomainError,
  type BulgasariTokensV1,
  getArchetypePreset,
  loadTokensFromFileOrDir,
} from "../dna/index.js";
import { renderVariantsViewerHtml, VIEWER_CSS, VIEWER_JS } from "./variants_template.js";
import { MAX_HAERYONG_BUNDLE_BYTES, validateHaeryongBundleDir } from "./validator.js";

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
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `Invalid identifier ${JSON.stringify(raw)} in variants spec`,
    );
  }
  return cleaned;
}

function normalizeViewports(raw: VariantsYamlSpec["viewports"]): NamedViewportSpec[] {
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
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `Invalid viewport entry at index ${idx} in variants spec`,
    );
  });
}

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
    throw new BulgasariDomainError("USAGE_ERROR", `Variants spec file not found: ${options.specPath}`);
  }
  if (specStat.isSymbolicLink()) {
    throw new BulgasariDomainError("SYMLINK_UNSAFE", `Variants spec file is a symlink: ${absSpec}`);
  }
  const specDir = path.dirname(absSpec);
  const parsed = YAML.parse(fs.readFileSync(absSpec, "utf8")) as VariantsYamlSpec;
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.variants)) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `Invalid variants spec ${options.specPath}: expected 'variants' array`,
    );
  }
  if (parsed.variants.length < 2 || parsed.variants.length > 4) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `Variants studio requires 2..4 candidate variants (got ${parsed.variants.length})`,
    );
  }

  const seenVariantIds = new Set<string>();
  const normalizedVariants = parsed.variants.map((v) => {
    const id = sanitizeSlug(v.id);
    if (seenVariantIds.has(id)) {
      throw new BulgasariDomainError(
        "USAGE_ERROR",
        `Duplicate variant id '${id}' in ${options.specPath}`,
      );
    }
    seenVariantIds.add(id);
    const htmlRel = v.entry_html ?? v.html;
    const resolvedTarget = resolveCaptureTargetUrl(
      {
        htmlPath: htmlRel ? path.resolve(specDir, htmlRel) : null,
        targetUrl: v.url ?? null,
      },
      specDir,
    );
    return {
      id,
      label: v.label?.trim() || v.id,
      url: resolvedTarget.url,
    };
  });

  const viewports = normalizeViewports(parsed.viewports);
  const themes: ("light" | "dark")[] =
    parsed.themes && parsed.themes.length > 0 ? [...parsed.themes] : ["light", "dark"];
  for (const th of themes) {
    if (th !== "light" && th !== "dark") {
      throw new BulgasariDomainError(
        "USAGE_ERROR",
        `Unsupported theme ${JSON.stringify(th)} in variants spec`,
      );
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

  const tasks: Array<{
    variantId: string;
    url: string;
    vp: NamedViewportSpec;
    theme: "light" | "dark";
    state: string;
    absShot: string;
    relShot: string;
  }> = [];

  for (const variant of normalizedVariants) {
    for (const vp of viewports) {
      for (const theme of themes) {
        for (const state of states) {
          const safeState = sanitizeSlug(state);
          const fileName = `${variant.id}-${vp.id}-${theme}-${safeState}.png`;
          tasks.push({
            variantId: variant.id,
            url: variant.url,
            vp,
            theme,
            state,
            absShot: path.join(resolvedBundleDir, "captures", fileName),
            relShot: `./captures/${fileName}`,
          });
        }
      }
    }
  }

  let ownedBrowser: Browser | null = null;
  let pool: ReusableContextPool | null = null;
  try {
    const browser =
      options.sharedBrowser ?? (ownedBrowser = await launchDeterministicChromium(options.env));
    pool = new ReusableContextPool(browser, options.env);
    const concurrency = resolveOptimalCaptureConcurrency(browser, options.env);

    const cells = await runWithConcurrencyLimit(tasks, concurrency, async (task) => {
      const lease = pool!.canPoolContexts
        ? await pool!.acquireContext({
            viewport: { width: task.vp.width, height: task.vp.height },
            theme: task.theme,
          })
        : null;
      try {
        const { scene } = await capturePageScene({
          url: task.url,
          displaySource: `${task.variantId}:${task.vp.id}:${task.theme}:${task.state}`,
          viewport: { width: task.vp.width, height: task.vp.height },
          theme: task.theme,
          uiState: task.state,
          screenshotPath: task.absShot,
          sharedBrowser: browser,
          pooledContext: lease?.context ?? null,
          env: options.env,
        });

        const critique = evaluateXrayScene(scene, tokens, {
          enforceExplicitTokenPalette,
        });

        return {
          variant_id: task.variantId,
          viewport_id: task.vp.id,
          viewport: { width: task.vp.width, height: task.vp.height },
          theme: task.theme,
          state: task.state,
          image_rel_path: task.relShot,
          verdict: critique.verdict,
          blocking_count: critique.counts.blocking,
          warning_count: critique.counts.warnings,
          critique,
        } satisfies VariantMatrixCell;
      } finally {
        if (lease) await lease.release();
      }
    });

    const cellsByKey: Record<
      string,
      {
        image_rel_path: string;
        verdict: string;
        blocking_count: number;
        warning_count: number;
      }
    > = {};
    for (const cell of cells) {
      cellsByKey[`${cell.variant_id}|${cell.viewport_id}|${cell.theme}|${cell.state}`] = {
        image_rel_path: cell.image_rel_path,
        verdict: cell.verdict,
        blocking_count: cell.blocking_count,
        warning_count: cell.warning_count,
      };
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

    const embeddedMatrixJson = JSON.stringify({
      defaultVariant,
      defaultViewport: defaultVp,
      defaultTheme,
      defaultState,
      cellsByKey,
    }).replace(/</g, "\\u003c");

    const indexHtml = renderVariantsViewerHtml({
      title,
      viewports,
      themes,
      states,
      cards: normalizedVariants.map((v) => {
        const defaultCell =
          cells.find(
            (c) =>
              c.variant_id === v.id &&
              c.viewport_id === defaultVp &&
              c.theme === defaultTheme &&
              c.state === defaultState,
          ) ?? cells.find((c) => c.variant_id === v.id)!;
        return {
          id: v.id,
          label: v.label,
          imageRelPath: defaultCell.image_rel_path,
          verdict: defaultCell.verdict,
          blockingCount: defaultCell.blocking_count,
          warningCount: defaultCell.warning_count,
          topFindings: defaultCell.critique.findings.slice(0, 6),
        };
      }),
      embeddedMatrixJson,
    });

    fs.writeFileSync(path.join(resolvedBundleDir, "index.html"), indexHtml, "utf8");

    const validation = validateHaeryongBundleDir(resolvedBundleDir, maxBytes);
    if (!validation.valid) {
      throw new BulgasariDomainError(
        "LIMIT_EXCEEDED",
        `Generated Haeryong variants bundle failed protocol checks: ${validation.errors.join("; ")}`,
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
      throw new BulgasariDomainError(
        "LIMIT_EXCEEDED",
        `Bundle exceeded byte budget (${postManifestCheck.totalBytes} > ${maxBytes}): ${postManifestCheck.errors.join("; ")}`,
      );
    }

    return {
      ...manifestDoc,
      total_bytes: postManifestCheck.totalBytes,
    };
  } finally {
    if (pool) await pool.closeAll();
    await closeBrowserSafely(ownedBrowser);
  }
}
