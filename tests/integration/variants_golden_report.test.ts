import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  runReportBundle,
  runVariantsStudio,
  validateHaeryongBundleDir,
} from "../../src/bundle/index.js";
import { closeBrowserSafely, launchDeterministicChromium } from "../../src/capture/index.js";
import { runCliAsync } from "../../src/cli/main.js";
import { runGoldenCompare, runGoldenPropose } from "../../src/golden/index.js";
import { getSanitizedGitEnv, safeRealpath } from "../../src/tide/index.js";

describe("EPIC-004 variants studio, Haeryong W1/N1 bundles, and immutable Goldens", () => {
  let sharedBrowser: Browser | null = null;
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(safeRealpath(os.tmpdir()), `bulgasari-e4-${prefix}-`));
    tempDirs.push(dir);
    return dir;
  }

  function initRepo(dir: string): void {
    const env = getSanitizedGitEnv();
    spawnSync("git", ["init", "-q", "-b", "main", dir], { env });
    spawnSync("git", ["-C", dir, "config", "user.name", "Test"], { env });
    spawnSync("git", ["-C", dir, "config", "user.email", "test@example.invalid"], { env });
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

  it("renders a 2-variant x 2-theme x 2-state Haeryong bundle passing all W1/N1 null-origin invariants", async () => {
    const work = makeTempDir("variants");
    const htmlA = path.join(work, "variant-a.html");
    const htmlB = path.join(work, "variant-b.html");
    fs.writeFileSync(
      htmlA,
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
      body { margin:0; padding:24px; background:#12151c; color:#f2f5fa; font-family:sans-serif; }
      .card { background:#1b202b; padding:16px; border-radius:12px; }
      </style></head><body><section class="card"><h1 style="font-size:22px;word-break:keep-all;">시안 A: 밀도형 콕핏</h1></section></body></html>`,
      "utf8",
    );
    fs.writeFileSync(
      htmlB,
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
      body { margin:0; padding:24px; background:#141820; color:#f2f5fa; font-family:sans-serif; }
      .card { background:#1f2533; padding:24px; border-radius:16px; }
      </style></head><body><section class="card"><h1 style="font-size:24px;word-break:keep-all;">시안 B: 에디토리얼 레이아웃</h1></section></body></html>`,
      "utf8",
    );

    const specPath = path.join(work, "variants.yaml");
    fs.writeFileSync(
      specPath,
      `title: Cockpit vs Editorial Studio
viewports:
  - id: desktop
    width: 1024
    height: 640
themes: [dark, light]
states: [default, empty]
variants:
  - id: a
    label: Variant A (Cockpit)
    entry_html: ./variant-a.html
  - id: b
    label: Variant B (Editorial)
    entry_html: ./variant-b.html
`,
      "utf8",
    );

    const bundleDir = path.join(work, "spool-bundle");
    const manifest = await runVariantsStudio({
      specPath,
      bundleDir,
      cwd: work,
      repoRoot: null,
      env: process.env,
      sharedBrowser,
    });

    expect(manifest.schema).toBe("bulgasari.variants/v1");
    expect(manifest.cells.length).toBe(8); // 2 variants * 1 viewport * 2 themes * 2 states
    const check = validateHaeryongBundleDir(bundleDir);
    expect(check.valid).toBe(true);
    expect(check.errors).toEqual([]);

    const indexText = fs.readFileSync(path.join(bundleDir, "index.html"), "utf8");
    expect(indexText).toContain('id="variant-a"');
    expect(indexText).toContain('id="variant-b"');
    expect(indexText).toContain('href="./assets/viewer.css"');
  });

  it("enforces GOLDEN_MISSING blocked receipts, immutable golden propose staging, pixelmatch pass/fail, and report bundles", async () => {
    const repo = makeTempDir("golden-repo");
    initRepo(repo);
    const env = getSanitizedGitEnv();

    fs.writeFileSync(path.join(repo, "README.md"), "# Golden Repo\n");
    spawnSync("git", ["-C", repo, "add", "README.md"], { env });
    spawnSync("git", ["-C", repo, "commit", "-q", "-m", "Init"], { env });

    // 1. Zero goldens -> verdict: "blocked", reason_code: "GOLDEN_MISSING", TIDE-2 summary starts with GOLDEN_MISSING
    let stdout = "";
    let stderr = "";
    const missingCode = await runCliAsync(
      ["golden", "compare", "-C", repo, "--receipt-json"],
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
    expect(missingCode).toBe(1);
    expect(stderr).toBe("");
    const missingReceipt = JSON.parse(stdout);
    expect(missingReceipt.schema).toBe("tide.receipt/v1");
    expect(missingReceipt.operation).toBe("golden-compare");
    expect(missingReceipt.verdict).toBe("blocked");
    expect(missingReceipt.summary.startsWith("GOLDEN_MISSING:")).toBe(true);

    // 2. Attempting `golden propose` into `design/goldens` MUST fail with exit 2 (INVALID_USAGE)
    stdout = "";
    stderr = "";
    const appHtml = path.join(repo, "design", "app.html");
    fs.mkdirSync(path.dirname(appHtml), { recursive: true });
    fs.writeFileSync(
      appHtml,
      `<!doctype html><html><body style="margin:0;background:#12151c;color:#fff;padding:24px;"><h1>Golden V1</h1></body></html>`,
    );
    const forbiddenCode = await runCliAsync(
      ["golden", "propose", "-C", repo, "--html", "design/app.html", "--out-dir", path.join(repo, "design", "goldens")],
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
    expect(forbiddenCode).toBe(2);
    expect(stderr).toContain("refuses to write inside '**/goldens/**'");
    expect(fs.existsSync(path.join(repo, "design", "goldens"))).toBe(false);

    // 3. Stage candidate via `golden propose` into external staging dir, then simulate Master promotion
    const stagingDir = makeTempDir("proposal-stage");
    const proposal = await runGoldenPropose({
      specPath: null,
      htmlPath: "design/app.html",
      targetUrl: null,
      outDir: stagingDir,
      viewportOpt: "640x360",
      themeOpt: "dark",
      cwd: repo,
      repoRoot: repo,
      env: process.env,
      sharedBrowser,
    });
    expect(proposal.proposals.length).toBe(1);
    const candPng = proposal.proposals[0]!.candidate_png_path;
    expect(fs.existsSync(candPng)).toBe(true);

    // Promote baseline & commit golden.yaml
    const goldenPng = path.join(repo, "design", "goldens", "app.png");
    fs.mkdirSync(path.dirname(goldenPng), { recursive: true });
    fs.copyFileSync(candPng, goldenPng);
    fs.writeFileSync(
      path.join(repo, "design", "golden.yaml"),
      `threshold: 0.001
entries:
  - id: app
    html: ./app.html
    golden: ./goldens/app.png
    viewport: 640x360
    theme: dark
`,
      "utf8",
    );
    spawnSync("git", ["-C", repo, "add", "design"], { env });
    spawnSync("git", ["-C", repo, "commit", "-q", "-m", "Add approved golden"], { env });

    // 4. `golden compare` matches baseline -> verdict: "pass", exit 0
    const passCmp = await runGoldenCompare({
      specPath: null,
      thresholdOpt: null,
      cwd: repo,
      repoRoot: repo,
      env: process.env,
      sharedBrowser,
    });
    expect(passCmp.verdict).toBe("pass");
    expect(passCmp.counts.blocking).toBe(0);

    // 5. Mutate UI background color -> `golden compare` detects visual regression (`verdict: "fail"`), and `golden propose` + `report` builds Before/After bundle!
    fs.writeFileSync(
      appHtml,
      `<!doctype html><html><body style="margin:0;background:#b91c1c;color:#fff;padding:24px;"><h1>Golden V2</h1></body></html>`,
    );
    const failCmp = await runGoldenCompare({
      specPath: null,
      thresholdOpt: null,
      cwd: repo,
      repoRoot: repo,
      env: process.env,
      sharedBrowser,
    });
    expect(failCmp.verdict).toBe("fail");
    expect(failCmp.results[0]!.diff_ratio).toBeGreaterThan(0.1);

    const stagingDir2 = makeTempDir("proposal-stage-2");
    await runGoldenPropose({
      specPath: "design/golden.yaml",
      htmlPath: null,
      targetUrl: null,
      outDir: stagingDir2,
      viewportOpt: null,
      themeOpt: null,
      cwd: repo,
      repoRoot: repo,
      env: process.env,
      sharedBrowser,
    });

    const reportBundleDir = makeTempDir("report-bundle");
    const reportDoc = await runReportBundle({
      fromJsonPath: path.join(stagingDir2, "proposal.json"),
      bundleDir: reportBundleDir,
      cwd: repo,
      repoRoot: repo,
    });
    expect(reportDoc.schema).toBe("bulgasari.report/v1");
    expect(reportDoc.comparison_count).toBe(1);
    const reportCheck = validateHaeryongBundleDir(reportBundleDir);
    expect(reportCheck.valid).toBe(true);

    // 6. `golden compare --out-dir` preserves distinct baseline, candidate, and diff PNGs for `report`
    const compareOutDir = makeTempDir("golden-cmp-out");
    const cmpWithOut = await runGoldenCompare({
      specPath: null,
      thresholdOpt: null,
      outDir: compareOutDir,
      cwd: repo,
      repoRoot: repo,
      env: process.env,
      sharedBrowser,
    });
    expect(cmpWithOut.verdict).toBe("fail");
    expect(cmpWithOut.results[0]!.candidate_png_path).toBeTruthy();
    expect(cmpWithOut.results[0]!.diff_png_path).toBeTruthy();
    expect(cmpWithOut.results[0]!.baseline_sha256).not.toBe(
      cmpWithOut.results[0]!.candidate_sha256,
    );

    const cmpJsonPath = path.join(compareOutDir, "golden-compare.json");
    fs.writeFileSync(cmpJsonPath, `${JSON.stringify(cmpWithOut)}\n`, "utf8");
    const cmpReportDir = makeTempDir("golden-cmp-report");
    const cmpReportDoc = await runReportBundle({
      fromJsonPath: cmpJsonPath,
      bundleDir: cmpReportDir,
      cwd: repo,
      repoRoot: repo,
    });
    expect(cmpReportDoc.schema).toBe("bulgasari.report/v1");
    expect(cmpReportDoc.verdict).toBe("fail");
    expect(cmpReportDoc.comparison_count).toBe(1);
    expect(validateHaeryongBundleDir(cmpReportDir).valid).toBe(true);
    const beforeBytes = fs.readFileSync(path.join(cmpReportDir, "captures", "app-before.png"));
    const afterBytes = fs.readFileSync(path.join(cmpReportDir, "captures", "app-after.png"));
    expect(Buffer.compare(beforeBytes, afterBytes)).not.toBe(0);
    expect(fs.existsSync(path.join(cmpReportDir, "captures", "app-diff.png"))).toBe(true);

    // 7. `report` on `golden-compare/v1` WITHOUT `candidate_png_path` MUST fail closed instead of duplicating baseline
    const legacyCmpJsonPath = path.join(compareOutDir, "legacy-golden-compare.json");
    fs.writeFileSync(legacyCmpJsonPath, `${JSON.stringify(failCmp)}\n`, "utf8");
    await expect(
      runReportBundle({
        fromJsonPath: legacyCmpJsonPath,
        bundleDir: makeTempDir("legacy-cmp-report"),
        cwd: repo,
        repoRoot: repo,
      }),
    ).rejects.toThrow(/missing candidate_png_path/);

    // 8. Symlinked --out-dir or symlinked candidate PNG MUST fail closed without overwriting Golden baseline
    const goldenBeforeBytes = fs.readFileSync(goldenPng);
    const symlinkOutDir = path.join(makeTempDir("sym-out"), "link-to-goldens");
    fs.symlinkSync(path.dirname(goldenPng), symlinkOutDir);
    await expect(
      runGoldenCompare({
        specPath: null,
        thresholdOpt: null,
        outDir: symlinkOutDir,
        cwd: repo,
        repoRoot: repo,
        env: process.env,
        sharedBrowser,
      }),
    ).rejects.toThrow(/goldens|symlink/i);
    expect(Buffer.compare(fs.readFileSync(goldenPng), goldenBeforeBytes)).toBe(0);

    const symlinkCandDir = makeTempDir("sym-cand");
    fs.symlinkSync(goldenPng, path.join(symlinkCandDir, "app.candidate.png"));
    await expect(
      runGoldenCompare({
        specPath: null,
        thresholdOpt: null,
        outDir: symlinkCandDir,
        cwd: repo,
        repoRoot: repo,
        env: process.env,
        sharedBrowser,
      }),
    ).rejects.toThrow(/symlink/i);
    expect(Buffer.compare(fs.readFileSync(goldenPng), goldenBeforeBytes)).toBe(0);

    // 9. Duplicate Golden IDs across directories MUST produce distinct candidate & report capture PNGs
    const dupHtmlB = path.join(repo, "design", "app-b.html");
    const dupGoldenB = path.join(repo, "design", "alt", "goldens", "app.png");
    fs.mkdirSync(path.dirname(dupGoldenB), { recursive: true });
    fs.writeFileSync(
      dupHtmlB,
      `<!doctype html><html><body style="margin:0;background:#1d4ed8;color:#fff;padding:24px;"><h1>Golden Alt</h1></body></html>`,
    );
    fs.copyFileSync(goldenPng, dupGoldenB);
    const dupSpec = path.join(repo, "design", "dup-golden.yaml");
    fs.writeFileSync(
      dupSpec,
      `threshold: 0.001
entries:
  - id: app
    html: ./app.html
    golden: ./goldens/app.png
    viewport: 640x360
    theme: dark
  - id: app
    html: ./app-b.html
    golden: ./alt/goldens/app.png
    viewport: 640x360
    theme: dark
`,
      "utf8",
    );
    const dupOutDir = makeTempDir("dup-out");
    const dupCmp = await runGoldenCompare({
      specPath: "design/dup-golden.yaml",
      thresholdOpt: null,
      outDir: dupOutDir,
      cwd: repo,
      repoRoot: repo,
      env: process.env,
      sharedBrowser,
    });
    expect(dupCmp.results.length).toBe(2);
    expect(dupCmp.results[0]!.candidate_png_path).not.toBe(dupCmp.results[1]!.candidate_png_path);
    const dupJsonPath = path.join(dupOutDir, "dup-compare.json");
    fs.writeFileSync(dupJsonPath, `${JSON.stringify(dupCmp)}\n`, "utf8");
    const dupReportDir = makeTempDir("dup-report");
    const dupReport = await runReportBundle({
      fromJsonPath: dupJsonPath,
      bundleDir: dupReportDir,
      cwd: repo,
      repoRoot: repo,
    });
    expect(dupReport.comparison_count).toBe(2);
    const after1 = fs.readFileSync(path.join(dupReportDir, "captures", "app-after.png"));
    const after2 = fs.readFileSync(path.join(dupReportDir, "captures", "app-2-after.png"));
    expect(Buffer.compare(after1, after2)).not.toBe(0);
  });
});
