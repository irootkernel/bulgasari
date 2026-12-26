/**
 * Immutable Golden comparison (`pixelmatch` + `pngjs`, `GOLDEN_MISSING` `blocked` handling, `TIDE-2` `golden-compare`)
 * and non-overwriting `bulgasari golden propose` staging (`Concept Frame != Golden`, `EPIC-004`).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser } from "playwright-core";
import {
  assertReceiptOutDirSafe,
  capturePageScene,
  closeBrowserSafely,
  EnvInconclusiveError,
  launchDeterministicChromium,
  ReusableContextPool,
  resolveCaptureTargetUrl,
} from "../capture/index.js";
import { BulgasariDomainError } from "../dna/errors.js";
import { comparePngBuffers } from "./compare_png.js";
import {
  allocateUniqueSafeStem,
  assertPathNotSymlink,
  assertStagingDirOutsideGoldens,
  discoverGoldensUnderDesign,
  GOLDEN_APPROVAL_TRAILER,
  type GoldenSpecEntry,
  loadGoldenEntries,
  normalizeGoldenViewport,
} from "./spec.js";

export * from "./compare_png.js";
export * from "./spec.js";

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
  readonly candidate_png_path?: string | null;
  readonly diff_png_path?: string | null;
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

function sha256Hex(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function resolveTmpRoot(): string {
  const realpathNative = (
    fs.realpathSync as typeof fs.realpathSync & { native?: typeof fs.realpathSync }
  ).native;
  return realpathNative ? realpathNative(os.tmpdir()) : fs.realpathSync(os.tmpdir());
}

export async function runGoldenCompare(options: {
  readonly specPath: string | null;
  readonly thresholdOpt: string | null;
  readonly outDir?: string | null;
  readonly receiptRequested?: boolean;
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
      throw new BulgasariDomainError(
        "USAGE_ERROR",
        `Invalid --threshold ${JSON.stringify(options.thresholdOpt)} (expected number in [0, 1])`,
      );
    }
    threshold = parsed;
  }

  const usedStems = new Set<string>();
  const entryStems = entries.map((e) => allocateUniqueSafeStem(e.id, usedStems));

  let persistentOutDir: string | null = null;
  if (options.outDir !== undefined && options.outDir !== null) {
    const safeStaging = assertStagingDirOutsideGoldens(options.outDir, options.cwd);
    const plannedFiles = entryStems.flatMap((stem) => [
      `${stem}.candidate.png`,
      `${stem}.diff.png`,
    ]);
    persistentOutDir = options.receiptRequested
      ? assertReceiptOutDirSafe(safeStaging, options.cwd, options.repoRoot, plannedFiles)
      : safeStaging;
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

  for (const entry of entries) {
    try {
      const st = fs.lstatSync(entry.golden);
      if (st.isSymbolicLink()) {
        throw new BulgasariDomainError(
          "SYMLINK_UNSAFE",
          `Golden baseline is a symlink: ${entry.golden}`,
        );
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
      if (err instanceof BulgasariDomainError) throw err;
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
  let pool: ReusableContextPool | null = null;
  const scratchDir =
    persistentOutDir === null
      ? fs.mkdtempSync(path.join(resolveTmpRoot(), "bulgasari-golden-cmp-"))
      : null;
  const workDir = persistentOutDir ?? scratchDir!;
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

    if (persistentOutDir !== null) {
      fs.mkdirSync(persistentOutDir, { recursive: true });
    }

    pool = new ReusableContextPool(browser, options.env);
    const results: GoldenCompareItemResult[] = [];

    for (let idx = 0; idx < entries.length; idx++) {
      const entry = entries[idx]!;
      const safeId = entryStems[idx]!;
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

      const vp = normalizeGoldenViewport(entry.viewport);
      const theme = entry.theme ?? "dark";
      const candPath = path.join(
        workDir,
        persistentOutDir !== null ? `${safeId}.candidate.png` : `${safeId}.png`,
      );
      assertPathNotSymlink(candPath, `Candidate PNG output for '${entry.id}'`);
      let candBytes: Buffer;
      try {
        const lease = pool.canPoolContexts
          ? await pool.acquireContext({ viewport: vp, theme })
          : null;
        try {
          const cap = await capturePageScene({
            url: resolvedTarget.url,
            displaySource: resolvedTarget.displaySource,
            viewport: vp,
            theme,
            uiState: entry.state ?? "default",
            screenshotPath: candPath,
            sharedBrowser: browser,
            pooledContext: lease?.context ?? null,
            env: options.env,
          });
          candBytes = cap.screenshotBytes ?? fs.readFileSync(candPath);
        } finally {
          if (lease) await lease.release();
        }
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
      const writeDiff = persistentOutDir !== null;
      const cmp = comparePngBuffers(baseBytes, candBytes, writeDiff);
      const relGolden = path.relative(baseDir, entry.golden).split(path.sep).join("/");

      let diffPngPath: string | null = null;
      if (persistentOutDir !== null && cmp.diffPngBytes !== null) {
        diffPngPath = path.join(persistentOutDir, `${safeId}.diff.png`);
        assertPathNotSymlink(diffPngPath, `Diff PNG output for '${entry.id}'`);
        fs.writeFileSync(diffPngPath, cmp.diffPngBytes);
      }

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
        candidate_png_path: persistentOutDir !== null ? candPath : null,
        diff_png_path: diffPngPath,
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
    if (pool) await pool.closeAll();
    await closeBrowserSafely(ownedBrowser);
    if (scratchDir !== null) {
      try {
        fs.rmSync(scratchDir, { recursive: true, force: true });
      } catch {
        // Ignore temp cleanup failure
      }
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
      throw new BulgasariDomainError(
        "USAGE_ERROR",
        "bulgasari golden propose requires --spec <golden.yaml> or --html <file> when no design/**/goldens exist yet",
      );
    }
  }

  let ownedBrowser: Browser | null = null;
  let pool: ReusableContextPool | null = null;
  try {
    const browser =
      options.sharedBrowser ?? (ownedBrowser = await launchDeterministicChromium(options.env));
    pool = new ReusableContextPool(browser, options.env);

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

    const usedStems = new Set<string>();
    for (const entry of entries) {
      const resolvedTarget = resolveCaptureTargetUrl(
        { htmlPath: entry.html ?? null, targetUrl: entry.url ?? null },
        baseDir,
      );
      const safeId = allocateUniqueSafeStem(entry.id, usedStems);
      const candidatePngPath = path.join(stagingDir, `${safeId}.candidate.png`);
      assertPathNotSymlink(candidatePngPath, `Candidate PNG output for '${entry.id}'`);
      const vp = normalizeGoldenViewport(entry.viewport);
      const theme = entry.theme ?? "dark";

      const lease = pool.canPoolContexts
        ? await pool.acquireContext({ viewport: vp, theme })
        : null;
      let candBytes: Buffer;
      try {
        const cap = await capturePageScene({
          url: resolvedTarget.url,
          displaySource: resolvedTarget.displaySource,
          viewport: vp,
          theme,
          uiState: entry.state ?? "default",
          screenshotPath: candidatePngPath,
          sharedBrowser: browser,
          pooledContext: lease?.context ?? null,
          env: options.env,
        });
        candBytes = cap.screenshotBytes ?? fs.readFileSync(candidatePngPath);
      } finally {
        if (lease) await lease.release();
      }

      const candSha = sha256Hex(candBytes);

      let baselineSha: string | null = null;
      let diffPngPath: string | null = null;
      let diffRatio: number | null = null;

      if (fs.existsSync(entry.golden) && fs.lstatSync(entry.golden).isFile()) {
        const baseBytes = fs.readFileSync(entry.golden);
        baselineSha = sha256Hex(baseBytes);
        const stagedBaselineCopy = path.join(stagingDir, `${safeId}.baseline.png`);
        assertPathNotSymlink(stagedBaselineCopy, `Baseline copy output for '${entry.id}'`);
        fs.writeFileSync(stagedBaselineCopy, baseBytes);

        const cmp = comparePngBuffers(baseBytes, candBytes, true);
        diffRatio = cmp.diffRatio;
        if (cmp.diffPngBytes) {
          diffPngPath = path.join(stagingDir, `${safeId}.diff.png`);
          assertPathNotSymlink(diffPngPath, `Diff PNG output for '${entry.id}'`);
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
    const proposalJsonPath = path.join(stagingDir, "proposal.json");
    assertPathNotSymlink(proposalJsonPath, "proposal.json output");
    fs.writeFileSync(proposalJsonPath, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
    return doc;
  } finally {
    if (pool) await pool.closeAll();
    await closeBrowserSafely(ownedBrowser);
  }
}
