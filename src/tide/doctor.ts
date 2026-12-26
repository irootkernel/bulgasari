/**
 * Read-only TIDE-1B (`tide.doctor/v1`) readiness diagnostic engine (`src/tide/doctor.ts`).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalTarget, resolveBulgasariHome } from "./paths.js";

export type DoctorCheckStatus = "pass" | "warn" | "fail";
export type DoctorOverallStatus = "ready" | "degraded" | "blocked";

export interface TideDoctorCheck {
  readonly id: string;
  readonly status: DoctorCheckStatus;
  readonly summary: string;
}

export interface TideDoctorDocument {
  readonly schema: "tide.doctor/v1";
  readonly tool: {
    readonly name: "bulgasari";
    readonly version: string;
  };
  readonly target: {
    readonly kind: "none" | "repo";
    readonly root: string | null;
  };
  readonly status: DoctorOverallStatus;
  readonly service_state: "not_applicable";
  readonly checks: readonly TideDoctorCheck[];
  readonly remediation: readonly string[];
}

const SYSTEM_CHROMIUM_CANDIDATES =
  process.platform === "darwin"
    ? [
        "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      ]
    : ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"];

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

export function detectPlaywrightChromiumExecutable(
  env: NodeJS.ProcessEnv = process.env,
  extraFallbackRoots: readonly string[] = [],
  options?: { readonly skipModuleAncestors?: boolean },
): { found: boolean; detail: string } {
  const explicitExec = env.BULGASARI_CHROMIUM_EXECUTABLE_PATH?.trim();
  if (explicitExec) {
    if (explicitExec === "__missing__") {
      return {
        found: false,
        detail: "Playwright Chromium disabled via BULGASARI_CHROMIUM_EXECUTABLE_PATH=__missing__",
      };
    }
    try {
      if (fs.statSync(explicitExec).isFile()) {
        return { found: true, detail: `Chromium executable ready at ${explicitExec}` };
      }
    } catch {
      return { found: false, detail: `Configured Chromium executable missing at ${explicitExec}` };
    }
  }

  const candidateRoots: string[] = [];
  if (env.PLAYWRIGHT_BROWSERS_PATH?.trim() && env.PLAYWRIGHT_BROWSERS_PATH.trim() !== "0") {
    candidateRoots.push(path.resolve(env.PLAYWRIGHT_BROWSERS_PATH.trim()));
  }

  const bulgasariHome = resolveBulgasariHome(env);
  candidateRoots.push(path.join(bulgasariHome, "browsers"));

  if (!options?.skipModuleAncestors) {
    try {
      const moduleDir = path.dirname(fileURLToPath(import.meta.url));
      candidateRoots.push(...collectAncestorPlaywrightDirs(moduleDir));
    } catch {
      // Ignore non-file URL
    }
  }
  candidateRoots.push(...collectAncestorPlaywrightDirs(process.cwd()));

  const homeDir = env.HOME?.trim() || os.homedir();
  if (process.platform === "darwin") {
    candidateRoots.push(path.join(homeDir, "Library", "Caches", "ms-playwright"));
  } else {
    candidateRoots.push(path.join(homeDir, ".cache", "ms-playwright"));
  }

  if (
    typeof __BULGASARI_BUILD_PLAYWRIGHT_ROOT__ === "string" &&
    __BULGASARI_BUILD_PLAYWRIGHT_ROOT__.trim().length > 0
  ) {
    candidateRoots.push(path.resolve(__BULGASARI_BUILD_PLAYWRIGHT_ROOT__.trim()));
  }
  for (const extra of extraFallbackRoots) {
    if (extra.trim().length > 0) {
      candidateRoots.push(path.resolve(extra.trim()));
    }
  }

  const seen = new Set<string>();
  for (const root of candidateRoots) {
    if (seen.has(root)) continue;
    seen.add(root);
    try {
      const entries = fs.readdirSync(root);
      const chromiumDirs = entries
        .filter((e) => e.startsWith("chromium-") || e.startsWith("chromium_headless_shell-"))
        .sort()
        .reverse();
      if (chromiumDirs.length > 0) {
        return {
          found: true,
          detail: `Playwright Chromium cache detected (${chromiumDirs[0]})`,
        };
      }
    } catch {
      // Directory unreadable or absent
    }
  }

  for (const sysBin of SYSTEM_CHROMIUM_CANDIDATES) {
    try {
      if (fs.statSync(sysBin).isFile()) {
        return {
          found: true,
          detail: `System Chromium/Chrome fallback detected (${sysBin})`,
        };
      }
    } catch {
      // Not installed
    }
  }

  return {
    found: false,
    detail:
      "Playwright Chromium cache not found; offline token/bundle checks remain ready while live capture/critique will report ENV_INCONCLUSIVE",
  };
}

const LINUX_KO_FONT_RE =
  /(?:noto.*(?:cjk|kr)|nanum|pretendard|applesdgothic|applegothic|malgun|unbatang|undotum|baekmuk|sourcehansa|spoqa|ibmplexsanskr)/i;
const FONT_EXT_RE = /\.(?:ttf|otf|ttc)$/i;

function scanLinuxFontStack(roots: readonly string[]): {
  koFont: string | null;
  latinFont: string | null;
} {
  let koFont: string | null = null;
  let latinFont: string | null = null;
  const walk = (dir: string, depth: number): void => {
    if (depth > 3 || (koFont && latinFont)) return;
    let entries: string[];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (koFont && latinFont) return;
      const full = path.join(dir, name);
      try {
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) {
          walk(full, depth + 1);
        } else if (st.isFile() && FONT_EXT_RE.test(name)) {
          if (LINUX_KO_FONT_RE.test(name)) {
            koFont = koFont ?? full;
          } else {
            latinFont = latinFont ?? full;
          }
        }
      } catch {
        // Ignore unreadable entry
      }
    }
  };
  for (const root of roots) {
    walk(root, 0);
  }
  return { koFont, latinFont };
}

function inspectFontReadiness(env: NodeJS.ProcessEnv): { ready: boolean; detail: string } {
  const override = env.BULGASARI_FONT_PATHS?.trim();
  if (override) {
    if (override === "__missing__") {
      return {
        ready: false,
        detail: "Host Korean/Latin font stack unavailable (BULGASARI_FONT_PATHS=__missing__)",
      };
    }
    const entries = override
      .split(path.delimiter)
      .map((item) => item.trim())
      .filter(Boolean);
    const matched = entries.find((item) => {
      try {
        return fs.existsSync(item);
      } catch {
        return false;
      }
    });
    if (matched) {
      return {
        ready: true,
        detail: `Configured font stack available (${path.basename(matched)})`,
      };
    }
    return {
      ready: false,
      detail: `Configured BULGASARI_FONT_PATHS entries not found (${override})`,
    };
  }

  if (process.platform === "darwin") {
    const koCandidates = [
      "/System/Library/Fonts/AppleSDGothicNeo.ttc",
      "/Library/Fonts/PretendardVariable.ttf",
      "/System/Library/Fonts/Supplemental/AppleGothic.ttf",
    ];
    const latinCandidates = [
      "/System/Library/Fonts/SFNS.ttf",
      "/System/Library/Fonts/Helvetica.ttc",
      "/System/Library/Fonts/Supplemental/Arial.ttf",
    ];
    const koFont = koCandidates.find((candidate) => {
      try {
        return fs.existsSync(candidate);
      } catch {
        return false;
      }
    });
    const latinFont = latinCandidates.find((candidate) => {
      try {
        return fs.existsSync(candidate);
      } catch {
        return false;
      }
    });
    if (koFont && latinFont) {
      return {
        ready: true,
        detail: `System Korean/Latin font stack available (${path.basename(koFont)}, ${path.basename(latinFont)})`,
      };
    }
    const missingParts: string[] = [];
    if (!koFont) missingParts.push("Korean");
    if (!latinFont) missingParts.push("Latin");
    return {
      ready: false,
      detail: `System ${missingParts.join(" and ")} font stack could not be verified`,
    };
  }

  const { koFont, latinFont } = scanLinuxFontStack(["/usr/share/fonts", "/usr/local/share/fonts"]);
  if (koFont && latinFont) {
    return {
      ready: true,
      detail: `System Korean/Latin font stack available (${path.basename(koFont)}, ${path.basename(latinFont)})`,
    };
  }
  const missingParts: string[] = [];
  if (!koFont) missingParts.push("Korean");
  if (!latinFont) missingParts.push("Latin");
  return {
    ready: false,
    detail: `System ${missingParts.join(" and ")} font files could not be verified under /usr/share/fonts`,
  };
}

export function runDoctor(options: {
  readonly version: string;
  readonly rawTarget: string | null;
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly validateTokensDir?: (tokensDir: string) => { valid: boolean; message: string };
}): { document: TideDoctorDocument; exitCode: number } {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;

  const target =
    options.rawTarget !== null
      ? { kind: "repo" as const, root: canonicalTarget(options.rawTarget, cwd) }
      : { kind: "none" as const, root: null };

  const checks: TideDoctorCheck[] = [];
  const remediation: string[] = [];

  const bunVer = (globalThis as { Bun?: { version?: string } }).Bun?.version;
  checks.push({
    id: "runtime.bun",
    status: "pass",
    summary: bunVer
      ? `Bun runtime v${bunVer} active`
      : `Node-compatible runtime ${process.version} active`,
  });

  const bulgasariHome = resolveBulgasariHome(env);
  try {
    const homeStat = fs.lstatSync(bulgasariHome);
    if (homeStat.isSymbolicLink() || !homeStat.isDirectory()) {
      checks.push({
        id: "home.bulgasari",
        status: "fail",
        summary: `BULGASARI_HOME (${bulgasariHome}) must be a regular directory, not a symlink or file`,
      });
      remediation.push(
        `Replace ${bulgasariHome} with a real 0700 directory or point BULGASARI_HOME to a regular directory`,
      );
    } else {
      checks.push({
        id: "home.bulgasari",
        status: "pass",
        summary: `BULGASARI_HOME (${bulgasariHome}) is a valid directory`,
      });
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      checks.push({
        id: "home.bulgasari",
        status: "pass",
        summary: `BULGASARI_HOME (${bulgasariHome}) not yet initialized (stateless CLI ready)`,
      });
    } else {
      checks.push({
        id: "home.bulgasari",
        status: "warn",
        summary: `BULGASARI_HOME (${bulgasariHome}) could not be inspected (${code ?? "error"})`,
      });
      remediation.push(`Check directory permissions on ${bulgasariHome}`);
    }
  }

  const pw = detectPlaywrightChromiumExecutable(env);
  checks.push({
    id: "browser.playwright_chromium",
    status: pw.found ? "pass" : "warn",
    summary: pw.detail,
  });
  if (!pw.found) {
    remediation.push(
      "Install Playwright Chromium (`bunx playwright install chromium`) or set PLAYWRIGHT_BROWSERS_PATH",
    );
  }

  const fonts = inspectFontReadiness(env);
  checks.push({
    id: "fonts.korean_latin_stack",
    status: fonts.ready ? "pass" : "warn",
    summary: fonts.detail,
  });
  if (!fonts.ready) {
    remediation.push(
      "Install system Korean/Latin sans-serif fonts (Pretendard or Apple SD Gothic Neo) or set BULGASARI_FONT_PATHS",
    );
  }

  if (target.kind === "repo" && target.root !== null) {
    const tokensDir = path.join(target.root, "design", "tokens");
    try {
      const st = fs.lstatSync(tokensDir);
      if (st.isSymbolicLink()) {
        checks.push({
          id: "repo.design_tokens_schema",
          status: "fail",
          summary: `design/tokens inside ${target.root} is a symlink`,
        });
        remediation.push("Replace symlinked design/tokens with a regular tracked directory");
      } else if (st.isDirectory()) {
        if (options.validateTokensDir) {
          const res = options.validateTokensDir(tokensDir);
          checks.push({
            id: "repo.design_tokens_schema",
            status: res.valid ? "pass" : "fail",
            summary: res.message,
          });
          if (!res.valid) {
            remediation.push(
              "Fix design/tokens/*.yaml schema errors or regenerate tokens via `bulgasari extract-style`",
            );
          }
        } else {
          checks.push({
            id: "repo.design_tokens_schema",
            status: "pass",
            summary: `design/tokens directory present in ${target.root}`,
          });
        }
      } else {
        checks.push({
          id: "repo.design_tokens_schema",
          status: "fail",
          summary: `design/tokens in ${target.root} is not a directory`,
        });
        remediation.push("Ensure design/tokens is a regular directory containing *.yaml token files");
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        checks.push({
          id: "repo.design_tokens_schema",
          status: "pass",
          summary: "No design/tokens directory in target repository yet (optional)",
        });
      } else {
        checks.push({
          id: "repo.design_tokens_schema",
          status: "warn",
          summary: `Could not inspect design/tokens: ${(err as Error).message}`,
        });
        remediation.push(`Check read permissions for ${tokensDir}`);
      }
    }
  }

  const hasFail = checks.some((c) => c.status === "fail");
  const hasWarn = checks.some((c) => c.status === "warn");
  const overallStatus: DoctorOverallStatus = hasFail
    ? "blocked"
    : hasWarn
      ? "degraded"
      : "ready";

  const document: TideDoctorDocument = {
    schema: "tide.doctor/v1",
    tool: {
      name: "bulgasari",
      version: options.version,
    },
    target,
    status: overallStatus,
    service_state: "not_applicable",
    checks,
    remediation,
  };

  return {
    document,
    exitCode: overallStatus === "blocked" ? 1 : 0,
  };
}
