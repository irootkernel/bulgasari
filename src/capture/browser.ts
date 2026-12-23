/**
 * Playwright Chromium infrastructure adapter (`src/capture/browser.ts`):
 * - Sole owner of `playwright-core` browser lifecycle (`launchDeterministicChromium`, `closeBrowserSafely`)
 * - Race-safe pooled `(viewport, theme)` `BrowserContext` reuse & bounded concurrency scheduler
 */

import os from "node:os";
import { type Browser, type BrowserContext, chromium } from "playwright-core";
import type { ViewportSpec } from "./types.js";

const SINGLE_PROCESS_TAG = Symbol.for("bulgasari.singleProcessBrowser");

export function isSingleProcessBrowser(browser: Browser): boolean {
  return Boolean((browser as unknown as Record<symbol, boolean>)[SINGLE_PROCESS_TAG]);
}

export async function launchDeterministicChromium(
  env: NodeJS.ProcessEnv = process.env,
): Promise<Browser> {
  if (env.BULGASARI_CHROMIUM_EXECUTABLE_PATH === "__missing__") {
    throw new Error("ENV_INCONCLUSIVE: Playwright Chromium intentionally unavailable");
  }
  const explicitPath = env.BULGASARI_CHROMIUM_EXECUTABLE_PATH?.trim();
  const baseOpts = explicitPath
    ? { headless: true, executablePath: explicitPath }
    : { headless: true };
  try {
    return await chromium.launch(baseOpts);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes("MachPortRendezvousServer") ||
      msg.includes("Permission denied (1100)") ||
      msg.includes("TargetClosedError")
    ) {
      const browser = await chromium.launch({
        ...baseOpts,
        args: ["--single-process", "--no-zygote", "--no-sandbox", "--disable-gpu"],
      });
      (browser as unknown as Record<symbol, boolean>)[SINGLE_PROCESS_TAG] = true;
      return browser;
    }
    throw err;
  }
}

export async function closeBrowserSafely(browser: Browser | null): Promise<void> {
  if (!browser) return;
  try {
    await browser.close();
  } catch {
    // Ignore Seatbelt EPERM on force-kill after Chromium exits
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
