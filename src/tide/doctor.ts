/**
 * Read-only TIDE-1B (`tide.doctor/v1`) readiness diagnostic engine (`src/tide/doctor.ts`).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalTarget, resolveBulgasariHome } from "./paths.js";

export type DoctorCheckStatus = "pass" | "warn" | "fail" | "skip";
export type DoctorOverallStatus = "ready" | "degraded" | "blocked";

export interface TideDoctorCheck {
  readonly id: string;
  readonly status: DoctorCheckStatus;
  readonly message: string;
}

export interface TideDoctorDocument {
  readonly schema: "tide.doctor/v1";
  readonly tool: {
    readonly name: "bulgasari";
    readonly version: string;
  };
  readonly status: DoctorOverallStatus;
  readonly target: {
    readonly kind: "none" | "repo";
    readonly root: string | null;
  };
  readonly service_state: "not_applicable";
  readonly checks: readonly TideDoctorCheck[];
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

export function detectPlaywrightChromiumExecutable(
  env: NodeJS.ProcessEnv = process.env,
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

  try {
    const moduleDir = path.dirname(fileURLToPath(import.meta.url));
    candidateRoots.push(...collectAncestorPlaywrightDirs(moduleDir));
  } catch {
    // Ignore non-file URL
  }
  candidateRoots.push(...collectAncestorPlaywrightDirs(process.cwd()));

  const homeDir = env.HOME?.trim() || os.homedir();
  if (process.platform === "darwin") {
    candidateRoots.push(path.join(homeDir, "Library", "Caches", "ms-playwright"));
  } else {
    candidateRoots.push(path.join(homeDir, ".cache", "ms-playwright"));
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
          detail: `Playwright Chromium cache detected (${chromiumDirs[0]} in ${root})`,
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

function inspectFontReadiness(): { ready: boolean; detail: string } {
  const fontCandidates =
    process.platform === "darwin"
      ? [
          "/System/Library/Fonts/AppleSDGothicNeo.ttc",
          "/System/Library/Fonts/Supplemental/Arial.ttf",
          "/System/Library/Fonts/SFNS.ttf",
        ]
      : ["/usr/share/fonts"];

  for (const candidate of fontCandidates) {
    try {
      if (fs.existsSync(candidate)) {
        return {
          ready: true,
          detail: `System Latin/Korean font fallback available (${path.basename(candidate)})`,
        };
      }
    } catch {
      // Ignore permission error
    }
  }
  return {
    ready: false,
    detail: "System Korean/Latin font directories could not be verified",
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

  const bunVer = (globalThis as { Bun?: { version?: string } }).Bun?.version;
  checks.push({
    id: "runtime.bun",
    status: "pass",
    message: bunVer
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
        message: `BULGASARI_HOME (${bulgasariHome}) must be a regular directory, not a symlink or file`,
      });
    } else {
      checks.push({
        id: "home.bulgasari",
        status: "pass",
        message: `BULGASARI_HOME (${bulgasariHome}) is a valid directory`,
      });
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      checks.push({
        id: "home.bulgasari",
        status: "pass",
        message: `BULGASARI_HOME (${bulgasariHome}) not yet initialized (stateless CLI ready)`,
      });
    } else {
      checks.push({
        id: "home.bulgasari",
        status: "warn",
        message: `BULGASARI_HOME (${bulgasariHome}) could not be inspected (${code ?? "error"})`,
      });
    }
  }

  const pw = detectPlaywrightChromiumExecutable(env);
  checks.push({
    id: "browser.playwright_chromium",
    status: pw.found ? "pass" : "warn",
    message: pw.detail,
  });

  const fonts = inspectFontReadiness();
  checks.push({
    id: "fonts.korean_latin_stack",
    status: fonts.ready ? "pass" : "warn",
    message: fonts.detail,
  });

  if (target.kind === "repo" && target.root !== null) {
    const tokensDir = path.join(target.root, "design", "tokens");
    try {
      const st = fs.lstatSync(tokensDir);
      if (st.isSymbolicLink()) {
        checks.push({
          id: "repo.design_tokens_schema",
          status: "fail",
          message: `design/tokens inside ${target.root} is a symlink`,
        });
      } else if (st.isDirectory()) {
        if (options.validateTokensDir) {
          const res = options.validateTokensDir(tokensDir);
          checks.push({
            id: "repo.design_tokens_schema",
            status: res.valid ? "pass" : "fail",
            message: res.message,
          });
        } else {
          checks.push({
            id: "repo.design_tokens_schema",
            status: "pass",
            message: `design/tokens directory present in ${target.root}`,
          });
        }
      } else {
        checks.push({
          id: "repo.design_tokens_schema",
          status: "fail",
          message: `design/tokens in ${target.root} is not a directory`,
        });
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        checks.push({
          id: "repo.design_tokens_schema",
          status: "skip",
          message: "No design/tokens directory in target repository yet",
        });
      } else {
        checks.push({
          id: "repo.design_tokens_schema",
          status: "warn",
          message: `Could not inspect design/tokens: ${(err as Error).message}`,
        });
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
    status: overallStatus,
    target,
    service_state: "not_applicable",
    checks,
  };

  return {
    document,
    exitCode: overallStatus === "blocked" ? 1 : 0,
  };
}
