/**
 * `bulgasari critique` command runner connecting Playwright / saved captures to the 7-point Designer X-Ray evaluator (`src/critique/runner.ts`).
 */

import fs from "node:fs";
import path from "node:path";
import type { Browser } from "playwright-core";
import {
  type CapturedScene,
  capturePageScene,
  EnvInconclusiveError,
  loadCapturedSceneFromDir,
  parseViewportSpec,
  resolveCaptureTargetUrl,
} from "../capture/index.js";
import {
  BulgasariDomainError,
  type BulgasariTokensV1,
  getArchetypePreset,
  loadTokensFromFileOrDir,
} from "../dna/index.js";
import { evaluateXrayScene } from "./evaluate.js";
import type { BulgasariCritiqueV1 } from "./types.js";

export async function runCritiqueCommand(options: {
  readonly htmlPath: string | null;
  readonly targetUrl: string | null;
  readonly captureDir: string | null;
  readonly tokensPath: string | null;
  readonly viewportOpt: string | null;
  readonly themeOpt: string | null;
  readonly strict: boolean;
  readonly cwd: string;
  readonly repoRoot: string | null;
  readonly env: NodeJS.ProcessEnv;
  readonly sharedBrowser?: Browser | null;
}): Promise<BulgasariCritiqueV1> {
  const baseDir = options.repoRoot ?? options.cwd;
  const sourceCount =
    (options.htmlPath ? 1 : 0) + (options.targetUrl ? 1 : 0) + (options.captureDir ? 1 : 0);
  if (sourceCount === 0) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      "bulgasari critique requires one target source (--html <file>, --target-url <local-url>, or --capture <dir>)",
    );
  }
  if (sourceCount > 1) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      "Pass only one of --html, --target-url, or --capture to bulgasari critique",
    );
  }

  let tokens: BulgasariTokensV1;
  let enforceExplicitTokenPalette = false;
  if (options.tokensPath !== null) {
    const resolvedTokens = path.isAbsolute(options.tokensPath)
      ? options.tokensPath
      : path.resolve(baseDir, options.tokensPath);
    tokens = loadTokensFromFileOrDir(resolvedTokens);
    enforceExplicitTokenPalette = true;
  } else {
    const defaultRepoTokens = path.join(baseDir, "design", "tokens");
    if (fs.existsSync(defaultRepoTokens)) {
      try {
        tokens = loadTokensFromFileOrDir(defaultRepoTokens);
        enforceExplicitTokenPalette = true;
      } catch {
        tokens = getArchetypePreset("cockpit-dense");
      }
    } else {
      tokens = getArchetypePreset("cockpit-dense");
    }
  }

  const viewport = parseViewportSpec(options.viewportOpt ?? undefined);
  const themeRaw = options.themeOpt ?? "dark";
  if (themeRaw !== "light" && themeRaw !== "dark") {
    throw new BulgasariDomainError("USAGE_ERROR", `Invalid --theme ${JSON.stringify(themeRaw)}`);
  }

  let scene: CapturedScene;
  if (options.captureDir !== null) {
    const absCap = path.isAbsolute(options.captureDir)
      ? options.captureDir
      : path.resolve(baseDir, options.captureDir);
    scene = loadCapturedSceneFromDir(absCap);
    if (scene.environment?.fonts_ready === false) {
      return {
        schema: "bulgasari.critique/v1",
        verdict: "blocked",
        reason_code: "ENV_INCONCLUSIVE",
        target: {
          source: options.captureDir,
          viewport: scene.viewport,
          theme: scene.theme,
        },
        counts: { blocking: 0, warnings: 0, total_checked: 0 },
        findings: [],
        message: "ENV_INCONCLUSIVE: Captured scene reported fonts_ready=false",
      };
    }
  } else {
    try {
      const resolved = resolveCaptureTargetUrl(
        { htmlPath: options.htmlPath, targetUrl: options.targetUrl },
        baseDir,
      );
      const captured = await capturePageScene({
        url: resolved.url,
        displaySource: resolved.displaySource,
        viewport,
        theme: themeRaw,
        screenshotPath: null,
        sharedBrowser: options.sharedBrowser ?? null,
        env: options.env,
      });
      scene = captured.scene;
    } catch (err) {
      if (err instanceof EnvInconclusiveError) {
        return {
          schema: "bulgasari.critique/v1",
          verdict: "blocked",
          reason_code: "ENV_INCONCLUSIVE",
          target: {
            source: options.htmlPath ?? options.targetUrl ?? "unknown",
            viewport,
            theme: themeRaw,
          },
          counts: { blocking: 0, warnings: 0, total_checked: 0 },
          findings: [],
          message: `ENV_INCONCLUSIVE: ${err.message}`,
        };
      }
      throw err;
    }
  }

  return evaluateXrayScene(scene, tokens, {
    strict: options.strict,
    enforceExplicitTokenPalette,
  });
}

export function formatCritiqueHumanReport(report: BulgasariCritiqueV1): string {
  const lines: string[] = [];
  if (report.verdict === "blocked") {
    lines.push(
      `bulgasari critique: BLOCKED (${report.reason_code ?? "ENV_INCONCLUSIVE"}) — ${report.message ?? report.target.source}`,
    );
    return `${lines.join("\n")}\n`;
  }
  lines.push(
    `bulgasari critique: ${report.verdict.toUpperCase()} (${report.counts.blocking} blocking, ${report.counts.warnings} warning(s) across ${report.counts.total_checked} X-Ray classes) [${report.target.source}]`,
  );
  for (const f of report.findings) {
    lines.push(`  [${f.severity}] ${f.rule_id} (${f.selector}): ${f.message}`);
    lines.push(`    -> ${f.remediation}`);
  }
  return `${lines.join("\n")}\n`;
}
