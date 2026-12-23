import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { runCaptureCommand } from "../../src/capture/index.js";
import { runCliAsync } from "../../src/cli/main.js";
import { runCritiqueCommand } from "../../src/critique/index.js";
import { closeBrowserSafely, launchDeterministicChromium } from "../../src/dna/index.js";
import { getSanitizedGitEnv, safeRealpath } from "../../src/tide/index.js";

describe("Playwright 1x-reused capture, Designer X-Ray live DOM critique, and TIDE-2 receipts", () => {
  let sharedBrowser: Browser | null = null;
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(safeRealpath(os.tmpdir()), `bulgasari-cap-${prefix}-`));
    tempDirs.push(dir);
    return dir;
  }

  beforeAll(async () => {
    sharedBrowser = await launchDeterministicChromium();
  });

  afterAll(async () => {
    await closeBrowserSafely(sharedBrowser);
    sharedBrowser = null;
  });

  afterEach(() => {
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("captures deterministic PNG + DOM snapshot and detects Hangul keep-all + AI-slop defects on live DOM", async () => {
    const work = makeTempDir("live");
    const badHtml = path.join(work, "slop.html");
    fs.writeFileSync(
      badHtml,
      `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <style>
    body { margin: 0; padding: 24px; background: #14171f; color: #f2f5fa; font-family: sans-serif; }
    .hero {
      width: 240px;
      padding: 16px;
      border-radius: 12px;
      background: linear-gradient(90deg, #6366f1, #8b5cf6);
    }
    p.ko-copy {
      width: 180px;
      font-size: 16px;
      line-height: 24px;
      word-break: normal;
    }
  </style>
</head>
<body>
  <div class="hero" id="slop-hero">
    <p class="ko-copy" id="bad-hangul">불가사리 조형 비평기는 다국어 한글 조판에서 어절 중간 줄바꿈 결함을 정밀하게 검출합니다.</p>
  </div>
</body>
</html>`,
      "utf8",
    );

    const capOut = path.join(work, "cap-out");
    const capManifest = await runCaptureCommand({
      specPath: null,
      htmlPath: badHtml,
      targetUrl: null,
      outDir: capOut,
      viewportOpt: "1280x800",
      themeOpt: "dark",
      cwd: work,
      repoRoot: null,
      receiptRequested: false,
      env: process.env,
      sharedBrowser,
    });

    expect(capManifest.verdict).toBe("pass");
    expect(capManifest.captures.length).toBe(1);
    expect(fs.existsSync(path.join(capOut, "screenshot.png"))).toBe(true);
    expect(fs.existsSync(path.join(capOut, "dom-snapshot.json"))).toBe(true);

    // Critique directly from the saved capture directory (zero extra browser launch!)
    const critique = await runCritiqueCommand({
      htmlPath: null,
      targetUrl: null,
      captureDir: capOut,
      tokensPath: null,
      viewportOpt: null,
      themeOpt: null,
      strict: false,
      cwd: work,
      repoRoot: null,
      env: process.env,
    });

    expect(critique.verdict).toBe("fail");
    expect(critique.findings.some((f) => f.rule_id === "XRAY-005")).toBe(true);
    expect(critique.findings.some((f) => f.rule_id === "XRAY-007")).toBe(true);
  });

  it("emits clean TIDE-2 pass receipt and ENV_INCONCLUSIVE blocked receipt when Chromium is absent", async () => {
    const repo = makeTempDir("repo");
    const env = getSanitizedGitEnv();
    spawnSync("git", ["init", "-q", "-b", "main", repo], { env });
    spawnSync("git", ["-C", repo, "config", "user.name", "Test"], { env });
    spawnSync("git", ["-C", repo, "config", "user.email", "test@example.invalid"], { env });

    const cleanHtml = path.join(repo, "clean.html");
    fs.writeFileSync(
      cleanHtml,
      `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <style>
    body { margin: 0; padding: 24px; background: #12151c; color: #f2f5fa; font-family: system-ui, sans-serif; font-size: 14px; line-height: 22px; }
    section.card { background: #1c212c; border-radius: 12px; padding: 16px; width: 420px; }
    h1 { font-size: 22px; line-height: 32px; margin: 0 0 8px 0; word-break: keep-all; color: #ffffff; }
    p { margin: 0; font-size: 14px; line-height: 22px; word-break: keep-all; color: #e8ecf4; }
  </style>
</head>
<body>
  <section class="card" id="summary-card">
    <h1>불가사리 시각 검증 완료</h1>
    <p>모든 표면 명도 단차와 한글 조판 규칙을 충족합니다.</p>
  </section>
</body>
</html>`,
      "utf8",
    );

    spawnSync("git", ["-C", repo, "add", "clean.html"], { env });
    spawnSync("git", ["-C", repo, "commit", "-q", "-m", "Add clean UI fixture"], { env });

    const receiptDest = path.join(repo, ".git", "tide", "receipts", "bulgasari", "critique-pass.json");
    let stdout = "";
    let stderr = "";
    const passCode = await runCliAsync(
      ["critique", "-C", repo, "--html", "clean.html", "--receipt-json", "--receipt-file", receiptDest],
      {
        writeStdout: (c) => {
          stdout += c;
        },
        writeStderr: (c) => {
          stderr += c;
        },
      },
      { cwd: repo },
    );

    expect(passCode).toBe(0);
    expect(stderr).toBe("");
    const passReceipt = JSON.parse(stdout);
    expect(passReceipt.schema).toBe("tide.receipt/v1");
    expect(passReceipt.operation).toBe("critique");
    expect(passReceipt.verdict).toBe("pass");
    expect(passReceipt.counts.blocking).toBe(0);
    expect(fs.existsSync(receiptDest)).toBe(true);

    // Simulate missing Chromium -> verdict: "blocked", summary prefixed with ENV_INCONCLUSIVE, exit 1
    stdout = "";
    const blockedCode = await runCliAsync(
      ["critique", "-C", repo, "--html", "clean.html", "--receipt-json"],
      {
        writeStdout: (c) => {
          stdout += c;
        },
        writeStderr: (c) => {
          stderr += c;
        },
      },
      {
        cwd: repo,
        env: { ...process.env, BULGASARI_CHROMIUM_EXECUTABLE_PATH: "__missing__" },
      },
    );

    expect(blockedCode).toBe(1);
    const blockedReceipt = JSON.parse(stdout);
    expect(blockedReceipt.verdict).toBe("blocked");
    expect(blockedReceipt.summary.startsWith("ENV_INCONCLUSIVE")).toBe(true);
  });
});
