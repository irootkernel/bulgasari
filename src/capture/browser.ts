/**
 * Playwright Chromium infrastructure adapter (`src/capture/browser.ts`):
 * - Sole owner of `playwright-core` browser lifecycle (`launchDeterministicChromium`, `closeBrowserSafely`)
 * - Deterministic software-composited flags (`--disable-gpu`, `PLAYWRIGHT_LEGACY_SCREENSHOT=1`) preventing
 *   macOS `chrome-headless-shell` SwiftShader / `CDPScreenshotNewSurface` screenshot hangs
 * - Self-healing screenshot compositor probe with cached `--single-process` fallback
 * - Multi-tier Chromium executable discovery & race-safe `(viewport, theme)` `BrowserContext` pool
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type Browser, type BrowserContext, chromium } from "playwright-core";
import type { ViewportSpec } from "./types.js";

const SINGLE_PROCESS_TAG = Symbol.for("bulgasari.singleProcessBrowser");

export const DETERMINISTIC_SW_CHROMIUM_ARGS = [
  "--disable-gpu",
  "--disable-software-rasterizer",
  "--in-process-gpu",
  "--disable-features=CDPScreenshotNewSurface",
] as const;

export const SINGLE_PROCESS_FALLBACK_ARGS = [
  "--single-process",
  "--no-zygote",
  "--no-sandbox",
  "--disable-gpu",
  "--disable-software-rasterizer",
  "--disable-features=CDPScreenshotNewSurface",
] as const;

const verifiedLaunchModeByExec = new Map<string, "multiprocess" | "singleprocess">();

const HEADLESS_SHELL_REL_PATHS = [
  ["chrome-headless-shell-mac-arm64", "chrome-headless-shell"],
  ["chrome-headless-shell-mac-x64", "chrome-headless-shell"],
  ["chrome-headless-shell-linux64", "chrome-headless-shell"],
  ["chrome-linux", "headless_shell"],
] as const;

const FULL_CHROMIUM_REL_PATHS = [
  [
    "chrome-mac-arm64",
    "Google Chrome for Testing.app",
    "Contents",
    "MacOS",
    "Google Chrome for Testing",
  ],
  [
    "chrome-mac-x64",
    "Google Chrome for Testing.app",
    "Contents",
    "MacOS",
    "Google Chrome for Testing",
  ],
  ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"],
  ["chrome-linux", "chrome"],
  ["chrome-linux64", "chrome"],
] as const;

const SYSTEM_CHROMIUM_CANDIDATES =
  process.platform === "darwin"
    ? [
        "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      ]
    : ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"];

function isExecutableFile(filePath: string): boolean {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return false;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findChromiumBinaryInPlaywrightRoot(rootDir: string): string | null {
  let entries: string[];
  try {
    entries = fs.readdirSync(rootDir);
  } catch {
    return null;
  }

  const headlessShellDirs = entries
    .filter((e) => e.startsWith("chromium_headless_shell-"))
    .sort()
    .reverse();
  for (const dirName of headlessShellDirs) {
    for (const relSegs of HEADLESS_SHELL_REL_PATHS) {
      const candidate = path.join(rootDir, dirName, ...relSegs);
      if (isExecutableFile(candidate)) {
        return candidate;
      }
    }
  }

  const chromiumDirs = entries
    .filter((e) => e.startsWith("chromium-"))
    .sort()
    .reverse();
  for (const dirName of chromiumDirs) {
    for (const relSegs of FULL_CHROMIUM_REL_PATHS) {
      const candidate = path.join(rootDir, dirName, ...relSegs);
      if (isExecutableFile(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

function collectAncestorPlaywrightDirs(startDir: string): string[] {
  const found: string[] = [];
  let cur = path.resolve(startDir);
  for (let depth = 0; depth < 6; depth++) {
    found.push(path.join(cur, ".playwright"));
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return found;
}

declare const __BULGASARI_BUILD_PLAYWRIGHT_ROOT__: string | undefined;

export function resolveChromiumExecutablePath(
  env: NodeJS.ProcessEnv = process.env,
  extraFallbackRoots: readonly string[] = [],
  options?: { readonly skipModuleAncestors?: boolean },
): string | null {
  const explicit = env.BULGASARI_CHROMIUM_EXECUTABLE_PATH?.trim();
  if (explicit) {
    if (explicit === "__missing__") {
      throw new Error("ENV_INCONCLUSIVE: Playwright Chromium intentionally unavailable");
    }
    if (isExecutableFile(explicit)) {
      return explicit;
    }
    throw new Error(`ENV_INCONCLUSIVE: Configured Chromium executable missing at ${explicit}`);
  }

  const cacheRoots: string[] = [];
  const pwEnv = env.PLAYWRIGHT_BROWSERS_PATH?.trim();
  if (pwEnv && pwEnv !== "0") {
    cacheRoots.push(path.resolve(pwEnv));
  }

  const homeDir = env.HOME?.trim() || os.homedir();
  const bulgasariHome =
    env.BULGASARI_HOME?.trim() ||
    (env.ROOT_KERNEL_HOME?.trim()
      ? path.join(env.ROOT_KERNEL_HOME.trim(), "bulgasari")
      : path.join(homeDir, ".root-kernel", "bulgasari"));
  cacheRoots.push(path.join(bulgasariHome, "browsers"));

  if (!options?.skipModuleAncestors) {
    try {
      const moduleDir = path.dirname(fileURLToPath(import.meta.url));
      cacheRoots.push(...collectAncestorPlaywrightDirs(moduleDir));
    } catch {
      // Ignore non-file import.meta.url
    }
  }
  cacheRoots.push(...collectAncestorPlaywrightDirs(process.cwd()));

  if (process.platform === "darwin") {
    cacheRoots.push(path.join(homeDir, "Library", "Caches", "ms-playwright"));
  } else {
    cacheRoots.push(path.join(homeDir, ".cache", "ms-playwright"));
  }

  if (
    typeof __BULGASARI_BUILD_PLAYWRIGHT_ROOT__ === "string" &&
    __BULGASARI_BUILD_PLAYWRIGHT_ROOT__.trim().length > 0
  ) {
    cacheRoots.push(path.resolve(__BULGASARI_BUILD_PLAYWRIGHT_ROOT__.trim()));
  }
  for (const extra of extraFallbackRoots) {
    if (extra.trim().length > 0) {
      cacheRoots.push(path.resolve(extra.trim()));
    }
  }

  const seenRoots = new Set<string>();
  for (const root of cacheRoots) {
    if (seenRoots.has(root)) continue;
    seenRoots.add(root);
    const bin = findChromiumBinaryInPlaywrightRoot(root);
    if (bin) {
      return bin;
    }
  }

  for (const sysBin of SYSTEM_CHROMIUM_CANDIDATES) {
    if (isExecutableFile(sysBin)) {
      return sysBin;
    }
  }

  return null;
}

export function isSingleProcessBrowser(browser: Browser): boolean {
  return Boolean((browser as unknown as Record<symbol, boolean>)[SINGLE_PROCESS_TAG]);
}

function tagSingleProcess(browser: Browser): Browser {
  (browser as unknown as Record<symbol, boolean>)[SINGLE_PROCESS_TAG] = true;
  return browser;
}

export async function closeBrowserSafely(
  browser: Browser | null,
  timeoutMs = 1_500,
): Promise<void> {
  if (!browser) return;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    await Promise.race([
      browser.close(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } catch {
    // Ignore Seatbelt EPERM or closed transport errors
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function verifyScreenshotCompositor(browser: Browser, timeoutMs = 1_800): Promise<boolean> {
  let ctx: BrowserContext | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const probePromise = (async () => {
      ctx = await browser.newContext({ viewport: { width: 32, height: 32 } });
      const page = await ctx.newPage();
      const buf = await page.screenshot({
        type: "png",
        animations: "disabled",
        timeout: timeoutMs,
      });
      await page.close();
      await ctx.close();
      ctx = null;
      return buf.byteLength > 16;
    })();

    const timedResult = await Promise.race([
      probePromise,
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
        timer.unref?.();
      }),
    ]);
    return timedResult;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
    if (ctx) {
      try {
        void (ctx as BrowserContext).close().catch(() => {});
      } catch {
        // Ignore cleanup failure on hung context
      }
    }
  }
}

export async function launchDeterministicChromium(
  env: NodeJS.ProcessEnv = process.env,
): Promise<Browser> {
  // Disable Playwright's CDPScreenshotNewSurface feature flag which can deadlock headless_shell on macOS
  process.env.PLAYWRIGHT_LEGACY_SCREENSHOT = "1";

  const resolvedExec = resolveChromiumExecutablePath(env);
  const cacheKey = resolvedExec ?? "__default__";
  const baseOpts = resolvedExec
    ? { headless: true, executablePath: resolvedExec }
    : { headless: true };

  if (
    env.BULGASARI_FORCE_SINGLE_PROCESS === "1" ||
    verifiedLaunchModeByExec.get(cacheKey) === "singleprocess"
  ) {
    const browser = await chromium.launch({
      ...baseOpts,
      args: [...SINGLE_PROCESS_FALLBACK_ARGS],
    });
    return tagSingleProcess(browser);
  }

  try {
    const browser = await chromium.launch({
      ...baseOpts,
      args: [...DETERMINISTIC_SW_CHROMIUM_ARGS],
    });

    if (verifiedLaunchModeByExec.get(cacheKey) === "multiprocess") {
      return browser;
    }

    const compositorHealthy = await verifyScreenshotCompositor(browser);
    if (compositorHealthy) {
      verifiedLaunchModeByExec.set(cacheKey, "multiprocess");
      return browser;
    }

    await closeBrowserSafely(browser, 800);
    verifiedLaunchModeByExec.set(cacheKey, "singleprocess");
    const fallback = await chromium.launch({
      ...baseOpts,
      args: [...SINGLE_PROCESS_FALLBACK_ARGS],
    });
    return tagSingleProcess(fallback);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes("MachPortRendezvousServer") ||
      msg.includes("Permission denied (1100)") ||
      msg.includes("TargetClosedError")
    ) {
      verifiedLaunchModeByExec.set(cacheKey, "singleprocess");
      const fallback = await chromium.launch({
        ...baseOpts,
        args: [...SINGLE_PROCESS_FALLBACK_ARGS],
      });
      return tagSingleProcess(fallback);
    }
    throw err;
  }
}

export function resolveOptimalCaptureConcurrency(
  browser: Browser,
  env: NodeJS.ProcessEnv = process.env,
): number {
  if (isSingleProcessBrowser(browser)) {
    return 1;
  }
  const explicit = env.BULGASARI_CONCURRENCY?.trim();
  if (explicit) {
    const parsed = Number.parseInt(explicit, 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 8) {
      return parsed;
    }
  }
  const cpus = typeof os.availableParallelism === "function" ? os.availableParallelism() : 2;
  return Math.min(4, Math.max(1, Math.floor(cpus / 2)));
}

export async function runWithConcurrencyLimit<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  const runLane = async (): Promise<void> => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx]!, idx);
    }
  };

  await Promise.all(Array.from({ length: limit }, () => runLane()));
  return results;
}

/**
 * Race-safe `(viewport, theme)` `BrowserContext` pool across multi-state / multi-variant sweeps
 * when running on multi-process Chromium, eliminating redundant per-frame context creation overhead.
 */
export class ReusableContextPool {
  private readonly browser: Browser;
  private readonly env: NodeJS.ProcessEnv;
  private readonly pendingContexts = new Map<string, Promise<BrowserContext>>();
  private readonly singleProcess: boolean;

  constructor(browser: Browser, env: NodeJS.ProcessEnv = process.env) {
    this.browser = browser;
    this.env = env;
    this.singleProcess = isSingleProcessBrowser(browser);
  }

  public get canPoolContexts(): boolean {
    return !this.singleProcess && this.browser.isConnected();
  }

  public async acquireContext(params: {
    readonly viewport: ViewportSpec;
    readonly theme: "light" | "dark";
    readonly locale?: string;
    readonly deviceScaleFactor?: number;
  }): Promise<{ context: BrowserContext; release: () => Promise<void> }> {
    const locale = params.locale ?? "ko-KR";
    const dsf = params.deviceScaleFactor ?? 1;

    if (!this.canPoolContexts) {
      const freshBrowser = await launchDeterministicChromium(this.env);
      const ctx = await freshBrowser.newContext({
        viewport: params.viewport,
        colorScheme: params.theme,
        locale,
        reducedMotion: "reduce",
        deviceScaleFactor: dsf,
      });
      return {
        context: ctx,
        release: async () => {
          try {
            await ctx.close();
          } finally {
            await closeBrowserSafely(freshBrowser);
          }
        },
      };
    }

    const key = `${params.viewport.width}x${params.viewport.height}|${params.theme}|${locale}|${dsf}`;
    let pending = this.pendingContexts.get(key);
    if (!pending) {
      pending = this.browser.newContext({
        viewport: params.viewport,
        colorScheme: params.theme,
        locale,
        reducedMotion: "reduce",
        deviceScaleFactor: dsf,
      });
      this.pendingContexts.set(key, pending);
    }
    const context = await pending;
    return {
      context,
      release: async () => {
        // Retained in pool until closeAll()
      },
    };
  }

  public async closeAll(): Promise<void> {
    const promises = Array.from(this.pendingContexts.values());
    this.pendingContexts.clear();
    for (const p of promises) {
      try {
        const ctx = await p;
        await ctx.close();
      } catch {
        // Ignore close failure
      }
    }
  }
}
