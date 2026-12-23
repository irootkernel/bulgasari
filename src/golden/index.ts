/**
 * Immutable Golden comparison (`pixelmatch` + `pngjs`, `GOLDEN_MISSING` `blocked` handling, `TIDE-2` `golden-compare`)
 * and non-overwriting `bulgasari golden propose` staging (`Concept Frame != Golden`, `EPIC-004`).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pixelmatch from "pixelmatch";
import type { Browser } from "playwright-core";
import { PNG } from "pngjs";
import YAML from "yaml";
import {
  capturePageScene,
  EnvInconclusiveError,
  parseViewportSpec,
  resolveCaptureTargetUrl,
  type ViewportSpec,
} from "../capture/index.js";
import { closeBrowserSafely, launchDeterministicChromium, roundTo } from "../dna/index.js";
import { safeRealpath, TideError } from "../tide/index.js";

export const GOLDEN_APPROVAL_TRAILER = "Aquarium-Golden-Approval";

export interface GoldenSpecEntry {
  readonly id: string;
  readonly html?: string;
  readonly url?: string;
  readonly golden: string;
  readonly viewport?: string | ViewportSpec;
  readonly theme?: "light" | "dark";
  readonly state?: string;
}

export interface GoldenYamlSpec {
  readonly threshold?: number;
  readonly entries?: readonly GoldenSpecEntry[];
}

export interface GoldenCompareItemResult {
  readonly id: string;
  readonly golden_path: string;
  readonly status: "pass" | "fail" | "missing";
  readonly diff_pixels: number;
  readonly total_pixels: number;
  readonly diff_ratio: number;
  readonly threshold: number;
  readonly baseline_sha256: string | null;
  readonly candidate_sha256: string | null;
  readonly dimension_mismatch: boolean;
  readonly message: string;
}

export interface BulgasariGoldenCompareV1 {
  readonly schema: "bulgasari.golden-compare/v1";
  readonly verdict: "pass" | "fail" | "blocked";
  readonly reason_code: "GOLDEN_MISSING" | "ENV_INCONCLUSIVE" | null;
  readonly threshold: number;
  readonly counts: {
    readonly blocking: number;
    readonly warnings: number;
    readonly total_checked: number;
  };
  readonly results: readonly GoldenCompareItemResult[];
  readonly message: string;
}

export interface BulgasariGoldenProposeV1 {
  readonly schema: "bulgasari.golden-propose/v1";
  readonly out_dir: string;
  readonly required_commit_trailer: typeof GOLDEN_APPROVAL_TRAILER;
  readonly proposals: readonly {
    readonly id: string;
    readonly target_golden_rel_path: string;
    readonly candidate_png_path: string;
    readonly diff_png_path: string | null;
    readonly baseline_sha256: string | null;
    readonly candidate_sha256: string;
    readonly diff_ratio: number | null;
  }[];
}

function normalizeViewport(v: string | ViewportSpec | undefined): ViewportSpec {
  if (!v) return { width: 1440, height: 900 };
  if (typeof v === "string") return parseViewportSpec(v);
  return { width: v.width, height: v.height };
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

/**
 * Pure PNG pixel comparison helper using `pngjs` and `pixelmatch` (`threshold: 0.1` YIQ perceptual delta).
 */
export function comparePngBuffers(
  baselineBytes: Buffer,
  candidateBytes: Buffer,
  writeDiffPng = false,
): {
  dimensionMismatch: boolean;
  diffPixels: number;
  totalPixels: number;
  diffRatio: number;
  diffPngBytes: Buffer | null;
  baselineDims: { width: number; height: number };
  candidateDims: { width: number; height: number };
} {
  const basePng = PNG.sync.read(baselineBytes);
  const candPng = PNG.sync.read(candidateBytes);

  const totalPixels = basePng.width * basePng.height;
  if (basePng.width !== candPng.width || basePng.height !== candPng.height) {
    return {
      dimensionMismatch: true,
      diffPixels: Math.max(totalPixels, candPng.width * candPng.height),
      totalPixels: Math.max(1, totalPixels),
      diffRatio: 1,
      diffPngBytes: null,
      baselineDims: { width: basePng.width, height: basePng.height },
      candidateDims: { width: candPng.width, height: candPng.height },
    };
  }

  const diffOut = writeDiffPng ? new PNG({ width: basePng.width, height: basePng.height }) : null;
  const diffPixels = pixelmatch(
    basePng.data,
    candPng.data,
    diffOut ? diffOut.data : null,
    basePng.width,
    basePng.height,
    { threshold: 0.1 },
  );
  const diffRatio = totalPixels > 0 ? roundTo(diffPixels / totalPixels, 6) : 0;

  return {
    dimensionMismatch: false,
    diffPixels,
    totalPixels,
    diffRatio,
    diffPngBytes: diffOut ? PNG.sync.write(diffOut) : null,
    baselineDims: { width: basePng.width, height: basePng.height },
    candidateDims: { width: candPng.width, height: candPng.height },
  };
}

function discoverGoldensUnderDesign(baseDir: string): GoldenSpecEntry[] {
  const designDir = path.join(baseDir, "design");
  let st: fs.Stats;
  try {
    st = fs.lstatSync(designDir);
  } catch {
    return [];
  }
  if (st.isSymbolicLink() || !st.isDirectory()) {
    return [];
  }

  // Check if default design/golden.yaml exists
  const defaultSpecPath = path.join(designDir, "golden.yaml");
  if (fs.existsSync(defaultSpecPath) && !fs.lstatSync(defaultSpecPath).isSymbolicLink()) {
    const parsed = YAML.parse(fs.readFileSync(defaultSpecPath, "utf8")) as GoldenYamlSpec;
    if (parsed && Array.isArray(parsed.entries)) {
      return parsed.entries.map((e) => ({
        ...e,
        ...(e.html ? { html: path.resolve(designDir, e.html) } : {}),
        golden: path.resolve(designDir, e.golden),
      }));
    }
  }

  const discovered: GoldenSpecEntry[] = [];
  const walk = (dir: string): void => {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const entryStat = fs.lstatSync(full);
      if (entryStat.isSymbolicLink()) continue;
      if (entryStat.isDirectory()) {
        walk(full);
        continue;
      }
      const relFromDesign = path.relative(designDir, full).split(path.sep);
      if (relFromDesign.includes("goldens") && name.toLowerCase().endsWith(".png")) {
        const stem = name.slice(0, -4);
        const siblingHtmlCandidates = [
          path.join(path.dirname(path.dirname(full)), `${stem}.html`),
          path.join(designDir, "fixtures", `${stem}.html`),
          path.join(designDir, `${stem}.html`),
        ];
        const matchedHtml = siblingHtmlCandidates.find((p) => fs.existsSync(p));
        discovered.push({
          id: stem,
          ...(matchedHtml ? { html: matchedHtml } : {}),
          golden: full,
        });
      }
    }
  };
  walk(designDir);
  return discovered;
}

function loadGoldenEntries(
  specPath: string | null,
  baseDir: string,
): { entries: GoldenSpecEntry[]; specThreshold: number | null } {
  if (specPath !== null) {
    const absSpec = path.isAbsolute(specPath) ? specPath : path.resolve(baseDir, specPath);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(absSpec);
    } catch {
      throw new TideError("INVALID_USAGE", `Golden spec file not found: ${specPath}`);
    }
    if (st.isSymbolicLink()) {
      throw new TideError("REPOSITORY_SYMLINKED", `Golden spec file is a symlink: ${absSpec}`);
    }
    const specDir = path.dirname(absSpec);
    const parsed = YAML.parse(fs.readFileSync(absSpec, "utf8")) as GoldenYamlSpec;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.entries)) {
      throw new TideError(
        "INVALID_USAGE",
        `Invalid golden spec ${specPath}: expected 'entries' list`,
      );
    }
    const resolvedEntries = parsed.entries.map((e) => ({
      ...e,
      ...(e.html ? { html: path.resolve(specDir, e.html) } : {}),
      golden: path.resolve(specDir, e.golden),
    }));
    return {
      entries: resolvedEntries,
      specThreshold: typeof parsed.threshold === "number" ? parsed.threshold : null,
    };
  }

  return {
    entries: discoverGoldensUnderDesign(baseDir),
    specThreshold: null,
  };
}

export function assertStagingDirOutsideGoldens(rawOutDir: string, cwd: string): string {
  const abs = path.isAbsolute(rawOutDir) ? rawOutDir : path.resolve(cwd, rawOutDir);
  const segments = abs.split(path.sep).map((s) => s.toLowerCase());
  if (segments.includes("goldens")) {
    throw new TideError(
      "INVALID_USAGE",
      `bulgasari golden propose refuses to write inside '**/goldens/**' (${rawOutDir}); stage proposals in an external or non-golden staging directory and promote only with Master's ${GOLDEN_APPROVAL_TRAILER} approval`,
    );
  }
  return abs;
}

export async function runGoldenCompare(options: {
  readonly specPath: string | null;
  readonly thresholdOpt: string | null;
  readonly cwd: string;
  readonly repoRoot: string | null;
  readonly env: NodeJS.ProcessEnv;
  readonly sharedBrowser?: Browser | null;
}): Promise<BulgasariGoldenCompareV1> {
  const baseDir = options.repoRoot ?? options.cwd;
  const { entries, specThreshold } = loadGoldenEntries(options.specPath, baseDir);

  let threshold = specThreshold ?? 0.001;
  if (options.thresholdOpt !== null) {
    const parsed = Number.parseFloat(options.thresholdOpt);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
      throw new TideError(
        "INVALID_USAGE",
        `Invalid --threshold ${JSON.stringify(options.thresholdOpt)} (expected number in [0, 1])`,
      );
    }
    threshold = parsed;
  }

  if (entries.length === 0) {
    return {
      schema: "bulgasari.golden-compare/v1",
      verdict: "blocked",
      reason_code: "GOLDEN_MISSING",
      threshold,
      counts: { blocking: 0, warnings: 0, total_checked: 0 },
      results: [],
      message: "GOLDEN_MISSING: 0 baseline images under design/**/goldens",
    };
  }

  // Pre-verify every referenced baseline PNG exists before launching a browser
  for (const entry of entries) {
    try {
      const st = fs.lstatSync(entry.golden);
      if (st.isSymbolicLink()) {
        throw new TideError("REPOSITORY_SYMLINKED", `Golden baseline is a symlink: ${entry.golden}`);
      }
      if (!st.isFile()) {
        return {
          schema: "bulgasari.golden-compare/v1",
          verdict: "blocked",
          reason_code: "GOLDEN_MISSING",
          threshold,
          counts: { blocking: 0, warnings: 0, total_checked: 0 },
          results: [],
          message: `GOLDEN_MISSING: baseline image is not a regular file (${path.relative(baseDir, entry.golden)})`,
        };
      }
    } catch (err) {
      if (err instanceof TideError) throw err;
      return {
        schema: "bulgasari.golden-compare/v1",
        verdict: "blocked",
        reason_code: "GOLDEN_MISSING",
        threshold,
        counts: { blocking: 0, warnings: 0, total_checked: 0 },
        results: [],
        message: `GOLDEN_MISSING: missing baseline image ${path.relative(baseDir, entry.golden)}`,
      };
    }
  }

  let ownedBrowser: Browser | null = null;
  const scratchDir = fs.mkdtempSync(path.join(safeRealpath(os.tmpdir()), "bulgasari-golden-cmp-"));
  try {
    let browser: Browser;
    try {
      if (options.sharedBrowser) {
        browser = options.sharedBrowser;
      } else {
        ownedBrowser = await launchDeterministicChromium(options.env);
        browser = ownedBrowser;
      }
    } catch (err) {
      return {
        schema: "bulgasari.golden-compare/v1",
        verdict: "blocked",
        reason_code: "ENV_INCONCLUSIVE",
        threshold,
        counts: { blocking: 0, warnings: 0, total_checked: 0 },
        results: [],
        message: `ENV_INCONCLUSIVE: ${(err as Error).message}`,
      };
    }

    const results: GoldenCompareItemResult[] = [];
    for (const entry of entries) {
      let resolvedTarget: { url: string; displaySource: string };
      try {
        resolvedTarget = resolveCaptureTargetUrl(
          { htmlPath: entry.html ?? null, targetUrl: entry.url ?? null },
          baseDir,
        );
      } catch (err) {
        if (err instanceof EnvInconclusiveError) {
          return {
            schema: "bulgasari.golden-compare/v1",
            verdict: "blocked",
            reason_code: "ENV_INCONCLUSIVE",
            threshold,
            counts: { blocking: 0, warnings: 0, total_checked: 0 },
            results: [],
            message: `ENV_INCONCLUSIVE: ${err.message}`,
          };
        }
        throw err;
      }

      const candPath = path.join(scratchDir, `${entry.id.replace(/[^A-Za-z0-9._-]/g, "_")}.png`);
      let candBytes: Buffer;
      try {
        const cap = await capturePageScene({
          url: resolvedTarget.url,
          displaySource: resolvedTarget.displaySource,
          viewport: normalizeViewport(entry.viewport),
          theme: entry.theme ?? "dark",
          uiState: entry.state ?? "default",
          screenshotPath: candPath,
          sharedBrowser: browser,
          env: options.env,
        });
        candBytes = cap.screenshotBytes ?? fs.readFileSync(candPath);
      } catch (err) {
        if (err instanceof EnvInconclusiveError) {
          return {
            schema: "bulgasari.golden-compare/v1",
            verdict: "blocked",
            reason_code: "ENV_INCONCLUSIVE",
            threshold,
            counts: { blocking: 0, warnings: 0, total_checked: 0 },
            results: [],
            message: `ENV_INCONCLUSIVE: ${err.message}`,
          };
        }
        throw err;
      }

      const baseBytes = fs.readFileSync(entry.golden);
      const cmp = comparePngBuffers(baseBytes, candBytes, false);
      const relGolden = path.relative(baseDir, entry.golden).split(path.sep).join("/");

      const passed = !cmp.dimensionMismatch && cmp.diffRatio <= threshold;
      results.push({
        id: entry.id,
        golden_path: relGolden,
        status: passed ? "pass" : "fail",
        diff_pixels: cmp.diffPixels,
        total_pixels: cmp.totalPixels,
        diff_ratio: cmp.diffRatio,
        threshold,
        baseline_sha256: sha256Hex(baseBytes),
        candidate_sha256: sha256Hex(candBytes),
        dimension_mismatch: cmp.dimensionMismatch,
        message: cmp.dimensionMismatch
          ? `Dimension mismatch: baseline ${cmp.baselineDims.width}x${cmp.baselineDims.height} vs candidate ${cmp.candidateDims.width}x${cmp.candidateDims.height}`
          : passed
            ? `Golden match (diff_ratio ${cmp.diffRatio} <= ${threshold})`
            : `Visual regression: diff_ratio ${cmp.diffRatio} (${cmp.diffPixels} px) exceeds threshold ${threshold}`,
      });
    }

    const blocking = results.filter((r) => r.status !== "pass").length;
    const verdict = blocking === 0 ? "pass" : "fail";
    return {
      schema: "bulgasari.golden-compare/v1",
      verdict,
      reason_code: null,
      threshold,
      counts: {
        blocking,
        warnings: 0,
        total_checked: results.length,
      },
      results,
      message:
        verdict === "pass"
          ? `Verified ${results.length} Golden baseline(s) within threshold ${threshold}`
          : `Golden comparison failed: ${blocking}/${results.length} baseline(s) exceeded diff threshold ${threshold}`,
    };
  } finally {
    await closeBrowserSafely(ownedBrowser);
    try {
      fs.rmSync(scratchDir, { recursive: true, force: true });
    } catch {
      // Ignore temp cleanup failure
    }
  }
}

export async function runGoldenPropose(options: {
  readonly specPath: string | null;
  readonly htmlPath: string | null;
  readonly targetUrl: string | null;
  readonly outDir: string;
  readonly viewportOpt: string | null;
  readonly themeOpt: string | null;
  readonly cwd: string;
  readonly repoRoot: string | null;
  readonly env: NodeJS.ProcessEnv;
  readonly sharedBrowser?: Browser | null;
}): Promise<BulgasariGoldenProposeV1> {
  const baseDir = options.repoRoot ?? options.cwd;
  const stagingDir = assertStagingDirOutsideGoldens(options.outDir, options.cwd);

  let entries: GoldenSpecEntry[];
  if (options.specPath !== null) {
    entries = loadGoldenEntries(options.specPath, baseDir).entries;
  } else if (options.htmlPath !== null || options.targetUrl !== null) {
    const stem = options.htmlPath
      ? path.basename(options.htmlPath, path.extname(options.htmlPath))
      : "proposed-view";
    entries = [
      {
        id: stem,
        ...(options.htmlPath ? { html: options.htmlPath } : {}),
        ...(options.targetUrl ? { url: options.targetUrl } : {}),
        golden: path.join(baseDir, "design", "goldens", `${stem}.png`),
        ...(options.viewportOpt ? { viewport: options.viewportOpt } : {}),
        theme: (options.themeOpt as "light" | "dark" | null) ?? "dark",
      },
    ];
  } else {
    entries = discoverGoldensUnderDesign(baseDir);
    if (entries.length === 0) {
      throw new TideError(
        "INVALID_USAGE",
        "bulgasari golden propose requires --spec <golden.yaml> or --html <file> when no design/**/goldens exist yet",
      );
    }
  }

  let ownedBrowser: Browser | null = null;
  try {
    const browser =
      options.sharedBrowser ?? (ownedBrowser = await launchDeterministicChromium(options.env));

    fs.mkdirSync(stagingDir, { recursive: true });
    const proposals: Array<{
      id: string;
      target_golden_rel_path: string;
      candidate_png_path: string;
      diff_png_path: string | null;
      baseline_sha256: string | null;
      candidate_sha256: string;
      diff_ratio: number | null;
    }> = [];

    for (const entry of entries) {
      const resolvedTarget = resolveCaptureTargetUrl(
        { htmlPath: entry.html ?? null, targetUrl: entry.url ?? null },
        baseDir,
      );
      const safeId = entry.id.replace(/[^A-Za-z0-9._-]/g, "_");
      const candidatePngPath = path.join(stagingDir, `${safeId}.candidate.png`);

      const cap = await capturePageScene({
        url: resolvedTarget.url,
        displaySource: resolvedTarget.displaySource,
        viewport: normalizeViewport(entry.viewport),
        theme: entry.theme ?? "dark",
        uiState: entry.state ?? "default",
        screenshotPath: candidatePngPath,
        sharedBrowser: browser,
        env: options.env,
      });
      const candBytes = cap.screenshotBytes ?? fs.readFileSync(candidatePngPath);
      const candSha = sha256Hex(candBytes);

      let baselineSha: string | null = null;
      let diffPngPath: string | null = null;
      let diffRatio: number | null = null;

      if (fs.existsSync(entry.golden) && fs.lstatSync(entry.golden).isFile()) {
        const baseBytes = fs.readFileSync(entry.golden);
        baselineSha = sha256Hex(baseBytes);
        // Copy baseline snapshot into staging dir so `bulgasari report --from proposal.json` has both Before and After!
        const stagedBaselineCopy = path.join(stagingDir, `${safeId}.baseline.png`);
        fs.writeFileSync(stagedBaselineCopy, baseBytes);

        const cmp = comparePngBuffers(baseBytes, candBytes, true);
        diffRatio = cmp.diffRatio;
        if (cmp.diffPngBytes) {
          diffPngPath = path.join(stagingDir, `${safeId}.diff.png`);
          fs.writeFileSync(diffPngPath, cmp.diffPngBytes);
        }
      }

      proposals.push({
        id: entry.id,
        target_golden_rel_path: path.relative(baseDir, entry.golden).split(path.sep).join("/"),
        candidate_png_path: candidatePngPath,
        diff_png_path: diffPngPath,
        baseline_sha256: baselineSha,
        candidate_sha256: candSha,
        diff_ratio: diffRatio,
      });
    }

    const doc: BulgasariGoldenProposeV1 = {
      schema: "bulgasari.golden-propose/v1",
      out_dir: stagingDir,
      required_commit_trailer: GOLDEN_APPROVAL_TRAILER,
      proposals,
    };
    fs.writeFileSync(
      path.join(stagingDir, "proposal.json"),
      `${JSON.stringify(doc, null, 2)}\n`,
      "utf8",
    );
    return doc;
  } finally {
    await closeBrowserSafely(ownedBrowser);
  }
}
