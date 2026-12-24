import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser } from "playwright-core";
import { afterEach, describe, expect, it } from "vitest";
import {
  closeBrowserSafely,
  DETERMINISTIC_SW_CHROMIUM_ARGS,
  findChromiumBinaryInPlaywrightRoot,
  resolveChromiumExecutablePath,
  SINGLE_PROCESS_FALLBACK_ARGS,
} from "../../src/capture/browser.js";
import { detectPlaywrightChromiumExecutable, safeRealpath } from "../../src/tide/index.js";

describe("Multi-tier Chromium executable discovery and compositor hang safeguards", () => {
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(safeRealpath(os.tmpdir()), `bulgasari-pw-${prefix}-`));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("discovers chromium_headless_shell inside PLAYWRIGHT_BROWSERS_PATH and BULGASARI_HOME/browsers even under empty HOME", () => {
    const emptyHome = makeTempDir("empty-home");
    const customCache = makeTempDir("custom-pw");
    const fakeBin = path.join(
      customCache,
      "chromium_headless_shell-1260",
      "chrome-headless-shell-mac-arm64",
      "chrome-headless-shell",
    );
    fs.mkdirSync(path.dirname(fakeBin), { recursive: true });
    fs.writeFileSync(fakeBin, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    fs.chmodSync(fakeBin, 0o755);

    expect(findChromiumBinaryInPlaywrightRoot(customCache)).toBe(fakeBin);

    const resolvedViaEnv = resolveChromiumExecutablePath({
      HOME: emptyHome,
      PLAYWRIGHT_BROWSERS_PATH: customCache,
    });
    expect(resolvedViaEnv).toBe(fakeBin);

    const doctorStatus = detectPlaywrightChromiumExecutable({
      HOME: emptyHome,
      PLAYWRIGHT_BROWSERS_PATH: customCache,
    });
    expect(doctorStatus.found).toBe(true);
    expect(doctorStatus.detail).toContain("chromium_headless_shell-1260");

    // Standalone compiled binary fallback root when PLAYWRIGHT_BROWSERS_PATH, moduleDir, and HOME cache are unset
    const prevCwd = process.cwd();
    try {
      process.chdir(emptyHome);
      const fallbackExec = resolveChromiumExecutablePath({ HOME: emptyHome }, [customCache], {
        skipModuleAncestors: true,
      });
      expect(fallbackExec).toBe(fakeBin);
      const fallbackDoctor = detectPlaywrightChromiumExecutable(
        { HOME: emptyHome },
        [customCache],
        { skipModuleAncestors: true },
      );
      expect(fallbackDoctor.found).toBe(true);
      expect(fallbackDoctor.detail).toContain("chromium_headless_shell-1260");
    } finally {
      process.chdir(prevCwd);
    }

    expect(() =>
      resolveChromiumExecutablePath({
        HOME: emptyHome,
        BULGASARI_CHROMIUM_EXECUTABLE_PATH: "__missing__",
      }),
    ).toThrow(/ENV_INCONCLUSIVE/);
  });

  it("enforces deterministic software-composited flags and bounded closeBrowserSafely timeouts", async () => {
    expect(DETERMINISTIC_SW_CHROMIUM_ARGS).toContain("--disable-gpu");
    expect(DETERMINISTIC_SW_CHROMIUM_ARGS).toContain(
      "--disable-features=CDPScreenshotNewSurface",
    );
    expect(SINGLE_PROCESS_FALLBACK_ARGS).toContain("--single-process");
    expect(SINGLE_PROCESS_FALLBACK_ARGS).toContain("--disable-gpu");

    const hungBrowser = {
      close: () => new Promise<void>(() => {}),
    } as unknown as Browser;

    const t0 = Date.now();
    await closeBrowserSafely(hungBrowser, 80);
    expect(Date.now() - t0).toBeLessThan(500);
  });
});
