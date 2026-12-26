/**
 * Deterministic Playwright capture orchestrator (`src/capture/runner.ts`).
 * Supports pooled `(viewport, theme)` BrowserContexts and zero external network egress.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Browser, BrowserContext } from "playwright-core";
import YAML from "yaml";
import { BulgasariDomainError } from "../dna/errors.js";
import {
  closeBrowserSafely,
  isSingleProcessBrowser,
  launchDeterministicChromium,
  ReusableContextPool,
} from "./browser.js";
import { collectPageDomNodes } from "./dom_probe.js";
import {
  assertReceiptOutDirSafe,
  checkHostFontStackReadiness,
  computeEnvironmentManifestHash,
  parseViewportSpec,
  resolveCaptureTargetUrl,
} from "./target.js";
import {
  type CaptureArtifactManifest,
  type CapturedScene,
  type EnvironmentManifest,
  EnvInconclusiveError,
  type ViewportSpec,
} from "./types.js";

const FREEZE_MOTION_CSS = `
*, *::before, *::after {
  transition-duration: 0s !important;
  transition-delay: 0s !important;
  animation-duration: 0s !important;
  animation-delay: 0s !important;
  animation-iteration-count: 1 !important;
  caret-color: transparent !important;
  scroll-behavior: auto !important;
}
`;

export interface CaptureSinglePageOptions {
  readonly url: string;
  readonly displaySource: string;
  readonly viewport?: ViewportSpec;
  readonly theme?: "light" | "dark";
  readonly uiState?: string;
  readonly locale?: string;
  readonly deviceScaleFactor?: number;
  readonly screenshotPath?: string | null;
  readonly sharedBrowser?: Browser | null;
  readonly pooledContext?: BrowserContext | null;
  readonly browserVersionHint?: string;
  readonly env?: NodeJS.ProcessEnv;
}

export async function capturePageScene(
  options: CaptureSinglePageOptions,
): Promise<{ scene: CapturedScene; screenshotBytes: Buffer | null }> {
  const viewport = options.viewport ?? { width: 1440, height: 900 };
  const theme = options.theme ?? "dark";
  const uiState = options.uiState ?? "default";
  const locale = options.locale ?? "ko-KR";
  const dsf = options.deviceScaleFactor ?? 1;
  const env = options.env ?? process.env;

  const hostFonts = checkHostFontStackReadiness(env);
  if (!hostFonts.ready) {
    throw new EnvInconclusiveError(hostFonts.detail);
  }

  let ownedBrowser: Browser | null = null;
  let ownedContext: BrowserContext | null = null;
  let context: BrowserContext;
  let browserVersion = options.browserVersionHint ?? "unknown";

  try {
    if (options.pooledContext) {
      context = options.pooledContext;
      browserVersion = options.sharedBrowser?.version() ?? browserVersion;
    } else {
      let browser: Browser;
      const canReuseShared = Boolean(
        options.sharedBrowser &&
          options.sharedBrowser.isConnected() &&
          !isSingleProcessBrowser(options.sharedBrowser),
      );
      try {
        if (canReuseShared) {
          browser = options.sharedBrowser!;
        } else {
          ownedBrowser = await launchDeterministicChromium(env);
          browser = ownedBrowser;
        }
      } catch (err) {
        throw new EnvInconclusiveError(
          `Headless Playwright Chromium unavailable: ${(err as Error).message}`,
        );
      }
      browserVersion = browser.version();
      ownedContext = await browser.newContext({
        viewport,
        colorScheme: theme,
        locale,
        reducedMotion: "reduce",
        deviceScaleFactor: dsf,
      });
      context = ownedContext;
    }

    let blockedExternalRequests = 0;
    const page = await context.newPage();
    try {
      await page.route("**/*", async (route) => {
        const reqUrl = route.request().url();
        if (
          reqUrl.startsWith("file://") ||
          reqUrl.startsWith("data:") ||
          reqUrl.startsWith("blob:") ||
          reqUrl === "about:blank" ||
          /^ht{2}ps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(reqUrl)
        ) {
          await route.continue();
        } else {
          blockedExternalRequests++;
          await route.abort("blockedbyclient");
        }
      });

      await page.addInitScript(
        ({ state, themeName }) => {
          document.addEventListener("DOMContentLoaded", () => {
            document.documentElement.setAttribute("data-bulgasari-state", state);
            document.documentElement.setAttribute("data-theme", themeName);
          });
        },
        { state: uiState, themeName: theme },
      );

      try {
        await page.goto(options.url, { waitUntil: "domcontentloaded", timeout: 10_000 });
      } catch (err) {
        throw new EnvInconclusiveError(
          `Failed to load target ${options.displaySource}: ${(err as Error).message}`,
        );
      }

      await page.addStyleTag({ content: FREEZE_MOTION_CSS });

      const fontInfo = await page.evaluate(
        async ({ state, themeName }) => {
          document.documentElement.setAttribute("data-bulgasari-state", state);
          document.documentElement.setAttribute("data-theme", themeName);
          window.dispatchEvent(
            new CustomEvent("bulgasari:state", { detail: { state, theme: themeName } }),
          );
          let fontsReady = true;
          let fontsCount = 0;
          const failedFonts: string[] = [];
          try {
            if (document.fonts) {
              await document.fonts.ready;
              fontsCount = (document.fonts as unknown as { size?: number }).size ?? 0;
              if (typeof (document.fonts as unknown as Iterable<unknown>)[Symbol.iterator] === "function") {
                for (const face of document.fonts as unknown as Iterable<{
                  status?: string;
                  family?: string;
                }>) {
                  if (face && face.status === "error") {
                    failedFonts.push(face.family ?? "unknown");
                  }
                }
              }
              if (failedFonts.length > 0) {
                fontsReady = false;
              }
            }
          } catch {
            fontsReady = false;
          }
          return { fontsReady, fontsCount, failedFonts };
        },
        { state: uiState, themeName: theme },
      );

      if (!fontInfo.fontsReady) {
        throw new EnvInconclusiveError(
          fontInfo.failedFonts.length > 0
            ? `Required font face(s) failed to load: ${fontInfo.failedFonts.join(", ")}`
            : "Document font readiness check failed",
        );
      }

      const nodes = await collectPageDomNodes(page);

      let screenshotBytes: Buffer | null = null;
      if (options.screenshotPath !== undefined && options.screenshotPath !== null) {
        fs.mkdirSync(path.dirname(options.screenshotPath), { recursive: true });
        const rawBuf = await page.screenshot({
          path: options.screenshotPath,
          type: "png",
          animations: "disabled",
        });
        screenshotBytes = Buffer.from(rawBuf);
      } else if (options.screenshotPath === null) {
        screenshotBytes = null;
      } else {
        const rawBuf = await page.screenshot({ type: "png", animations: "disabled" });
        screenshotBytes = Buffer.from(rawBuf);
      }

      const envFields: Omit<EnvironmentManifest, "manifest_sha256"> = {
        browser_name: "chromium",
        browser_version: browserVersion,
        platform: `${process.platform}/${process.arch}`,
        locale,
        reduced_motion: "reduce",
        device_scale_factor: dsf,
        viewport,
        theme,
        ui_state: uiState,
        fonts_ready: fontInfo.fontsReady,
        fonts_count: fontInfo.fontsCount,
        blocked_external_requests: blockedExternalRequests,
      };
      const environment: EnvironmentManifest = {
        ...envFields,
        manifest_sha256: computeEnvironmentManifestHash(envFields),
      };

      return {
        scene: {
          source: options.displaySource,
          viewport,
          theme,
          ui_state: uiState,
          environment,
          nodes,
        },
        screenshotBytes,
      };
    } finally {
      try {
        await page.close();
      } catch {
        // Ignore page close errors
      }
    }
  } finally {
    if (ownedContext) {
      try {
        await ownedContext.close();
      } catch {
        // Ignore context close errors
      }
    }
    await closeBrowserSafely(ownedBrowser);
  }
}

export interface CaptureYamlSpec {
  readonly html?: string;
  readonly url?: string;
  readonly viewport?: string | ViewportSpec;
  readonly theme?: "light" | "dark";
  readonly states?: readonly string[];
  readonly targets?: readonly {
    readonly id: string;
    readonly html?: string;
    readonly url?: string;
    readonly viewport?: string | ViewportSpec;
    readonly theme?: "light" | "dark";
    readonly state?: string;
  }[];
}

function normalizeViewportInput(v: string | ViewportSpec | undefined): ViewportSpec {
  if (!v) return { width: 1440, height: 900 };
  if (typeof v === "string") return parseViewportSpec(v);
  return { width: v.width, height: v.height };
}

export async function runCaptureCommand(options: {
  readonly specPath: string | null;
  readonly htmlPath: string | null;
  readonly targetUrl: string | null;
  readonly outDir: string;
  readonly viewportOpt: string | null;
  readonly themeOpt: string | null;
  readonly cwd: string;
  readonly repoRoot: string | null;
  readonly receiptRequested: boolean;
  readonly env: NodeJS.ProcessEnv;
  readonly sharedBrowser?: Browser | null;
}): Promise<CaptureArtifactManifest> {
  const baseDir = options.repoRoot ?? options.cwd;
  const jobs: Array<{
    id: string;
    htmlPath: string | null;
    targetUrl: string | null;
    viewport: ViewportSpec;
    theme: "light" | "dark";
    state: string;
    pngName: string;
    snapName: string;
  }> = [];

  const pushJob = (job: {
    id: string;
    htmlPath: string | null;
    targetUrl: string | null;
    viewport: ViewportSpec;
    theme: "light" | "dark";
    state: string;
  }): void => {
    jobs.push({ ...job, pngName: "", snapName: "" });
  };

  if (options.specPath !== null) {
    const absSpec = path.isAbsolute(options.specPath)
      ? options.specPath
      : path.resolve(baseDir, options.specPath);
    if (!fs.existsSync(absSpec)) {
      throw new BulgasariDomainError("USAGE_ERROR", `Capture spec file not found: ${options.specPath}`);
    }
    const specDir = path.dirname(absSpec);
    const parsed = YAML.parse(fs.readFileSync(absSpec, "utf8")) as CaptureYamlSpec;
    if (!parsed || typeof parsed !== "object") {
      throw new BulgasariDomainError("SCHEMA_ERROR", `Invalid YAML capture spec: ${options.specPath}`);
    }

    if (Array.isArray(parsed.targets) && parsed.targets.length > 0) {
      for (const t of parsed.targets) {
        pushJob({
          id: t.id,
          htmlPath: t.html ? path.resolve(specDir, t.html) : null,
          targetUrl: t.url ?? null,
          viewport: normalizeViewportInput(t.viewport ?? parsed.viewport),
          theme: t.theme ?? parsed.theme ?? "dark",
          state: t.state ?? "default",
        });
      }
    } else {
      const states = parsed.states && parsed.states.length > 0 ? parsed.states : ["default"];
      for (const st of states) {
        pushJob({
          id: st === "default" ? "default" : `state-${st}`,
          htmlPath: parsed.html ? path.resolve(specDir, parsed.html) : null,
          targetUrl: parsed.url ?? null,
          viewport: normalizeViewportInput(parsed.viewport),
          theme: parsed.theme ?? "dark",
          state: st,
        });
      }
    }
  } else {
    const vp = parseViewportSpec(options.viewportOpt ?? undefined);
    const themeRaw = options.themeOpt ?? "dark";
    if (themeRaw !== "light" && themeRaw !== "dark") {
      throw new BulgasariDomainError("USAGE_ERROR", `Invalid --theme ${JSON.stringify(themeRaw)}`);
    }
    pushJob({
      id: "default",
      htmlPath: options.htmlPath,
      targetUrl: options.targetUrl,
      viewport: vp,
      theme: themeRaw,
      state: "default",
    });
  }

  for (const job of jobs) {
    const safeId = job.id.replace(/[^A-Za-z0-9._-]/g, "_");
    job.pngName = jobs.length === 1 && safeId === "default" ? "screenshot.png" : `${safeId}.png`;
    job.snapName =
      jobs.length === 1 && safeId === "default" ? "dom-snapshot.json" : `${safeId}.dom.json`;
  }

  const plannedFiles = [
    "capture-manifest.json",
    ...jobs.flatMap((job) => [job.pngName, job.snapName]),
  ];
  const resolvedOutDir = options.receiptRequested
    ? assertReceiptOutDirSafe(options.outDir, options.cwd, options.repoRoot, plannedFiles)
    : path.isAbsolute(options.outDir)
      ? options.outDir
      : path.resolve(options.cwd, options.outDir);

  let ownedBrowser: Browser | null = null;
  let pool: ReusableContextPool | null = null;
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
        schema: "bulgasari.capture/v1",
        verdict: "blocked",
        reason_code: "ENV_INCONCLUSIVE",
        out_dir: resolvedOutDir,
        captures: [],
        message: `ENV_INCONCLUSIVE: ${(err as Error).message}`,
      };
    }

    pool = new ReusableContextPool(browser, options.env);
    fs.mkdirSync(resolvedOutDir, { recursive: true });
    const captures: Array<{
      id: string;
      source: string;
      viewport: ViewportSpec;
      theme: "light" | "dark";
      state: string;
      screenshot_rel_path: string;
      snapshot_rel_path: string;
      screenshot_sha256: string;
      manifest_sha256: string;
    }> = [];

    for (const job of jobs) {
      let resolved: { url: string; displaySource: string };
      try {
        resolved = resolveCaptureTargetUrl(
          { htmlPath: job.htmlPath, targetUrl: job.targetUrl },
          baseDir,
        );
      } catch (err) {
        if (err instanceof EnvInconclusiveError) {
          return {
            schema: "bulgasari.capture/v1",
            verdict: "blocked",
            reason_code: "ENV_INCONCLUSIVE",
            out_dir: resolvedOutDir,
            captures: [],
            message: `ENV_INCONCLUSIVE: ${err.message}`,
          };
        }
        throw err;
      }

      const { pngName, snapName } = job;
      const pngAbs = path.join(resolvedOutDir, pngName);
      const snapAbs = path.join(resolvedOutDir, snapName);

      try {
        const lease = pool.canPoolContexts
          ? await pool.acquireContext({ viewport: job.viewport, theme: job.theme })
          : null;
        try {
          const { scene, screenshotBytes } = await capturePageScene({
            url: resolved.url,
            displaySource: resolved.displaySource,
            viewport: job.viewport,
            theme: job.theme,
            uiState: job.state,
            screenshotPath: pngAbs,
            sharedBrowser: browser,
            pooledContext: lease?.context ?? null,
            env: options.env,
          });

          fs.writeFileSync(snapAbs, `${JSON.stringify(scene, null, 2)}\n`, "utf8");
          const pngSha = crypto
            .createHash("sha256")
            .update(screenshotBytes ?? fs.readFileSync(pngAbs))
            .digest("hex");

          captures.push({
            id: job.id,
            source: resolved.displaySource,
            viewport: job.viewport,
            theme: job.theme,
            state: job.state,
            screenshot_rel_path: `./${pngName}`,
            snapshot_rel_path: `./${snapName}`,
            screenshot_sha256: pngSha,
            manifest_sha256: scene.environment.manifest_sha256,
          });
        } finally {
          if (lease) await lease.release();
        }
      } catch (err) {
        if (err instanceof EnvInconclusiveError) {
          return {
            schema: "bulgasari.capture/v1",
            verdict: "blocked",
            reason_code: "ENV_INCONCLUSIVE",
            out_dir: resolvedOutDir,
            captures: [],
            message: `ENV_INCONCLUSIVE: ${err.message}`,
          };
        }
        throw err;
      }
    }

    const manifest: CaptureArtifactManifest = {
      schema: "bulgasari.capture/v1",
      verdict: "pass",
      reason_code: null,
      out_dir: resolvedOutDir,
      captures,
    };
    fs.writeFileSync(
      path.join(resolvedOutDir, "capture-manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    );
    return manifest;
  } finally {
    if (pool) await pool.closeAll();
    await closeBrowserSafely(ownedBrowser);
  }
}
