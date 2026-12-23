/**
 * TIDE-1A (`tide.contract/v1`), TIDE-1B (`tide.doctor/v1`), and `bulgasari clean` (`workspace` & `global`).
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { TideError } from "./errors.js";
import {
  canonicalTarget,
  getSanitizedGitEnv,
  resolveBulgasariHome,
  safeRealpath,
  tryDetectRepoFromCwd,
} from "./paths.js";
import {
  EMBEDDED_USE_BULGASARI_DIGEST,
  PAIRED_SKILL_NAME,
  PAIRED_SKILL_RELATIVE_DIR,
} from "./skill_digest.js";

export const STAGE1_CAPABILITIES = [
  "ui-style-extract/v1",
  "ui-variants-studio/v1",
  "ui-aesthetic-critique/v1",
  "ui-capture-golden/v1",
  "haeryong-bundle/v1",
] as const;

export const STAGE1_SCHEMAS = [
  "tide.contract/v1",
  "tide.doctor/v1",
  "tide.receipt/v1",
  "tide.error/v1",
  "bulgasari.tokens/v1",
  "bulgasari.critique/v1",
  "bulgasari.variants/v1",
  "bulgasari.golden-compare/v1",
  "bulgasari.golden-propose/v1",
  "bulgasari.report/v1",
] as const;

export interface TideContractDocument {
  readonly schema: "tide.contract/v1";
  readonly tide_version: "1.0";
  readonly tool: {
    readonly name: "bulgasari";
    readonly version: string;
    readonly revision: string | null;
    readonly target_platform: string;
  };
  readonly surfaces: {
    readonly doctor: {
      readonly supported: true;
      readonly target_kind: "repo";
      readonly target_flag: "--target";
    };
    readonly receipt: {
      readonly supported: true;
      readonly commands: readonly ["critique", "capture", "golden"];
      readonly modes: readonly ["stdout", "file"];
    };
    readonly mcp: {
      readonly supported: false;
    };
    readonly service: {
      readonly supported: false;
      readonly transport: "none";
    };
    readonly clean: {
      readonly supported: true;
      readonly scopes: readonly ["workspace", "global"];
    };
    readonly config: {
      readonly supported: false;
    };
  };
  readonly paired_skills: readonly [
    {
      readonly name: typeof PAIRED_SKILL_NAME;
      readonly relative_source_dir: typeof PAIRED_SKILL_RELATIVE_DIR;
      readonly tree_digest: string;
    },
  ];
  readonly capabilities: readonly string[];
  readonly schemas: readonly string[];
}

function detectTargetPlatform(): string {
  const platform = process.platform === "darwin" ? "darwin" : process.platform;
  const arch = process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "amd64" : process.arch;
  return `${platform}/${arch}`;
}

/**
 * Pure in-memory contract builder (zero filesystem reads, zero network calls, safe under `chmod 0000` HOME).
 */
export function buildTideContract(version: string): TideContractDocument {
  return {
    schema: "tide.contract/v1",
    tide_version: "1.0",
    tool: {
      name: "bulgasari",
      version,
      revision: null,
      target_platform: detectTargetPlatform(),
    },
    surfaces: {
      doctor: {
        supported: true,
        target_kind: "repo",
        target_flag: "--target",
      },
      receipt: {
        supported: true,
        commands: ["critique", "capture", "golden"],
        modes: ["stdout", "file"],
      },
      mcp: {
        supported: false,
      },
      service: {
        supported: false,
        transport: "none",
      },
      clean: {
        supported: true,
        scopes: ["workspace", "global"],
      },
      config: {
        supported: false,
      },
    },
    paired_skills: [
      {
        name: PAIRED_SKILL_NAME,
        relative_source_dir: PAIRED_SKILL_RELATIVE_DIR,
        tree_digest: EMBEDDED_USE_BULGASARI_DIGEST,
      },
    ],
    capabilities: [...STAGE1_CAPABILITIES],
    schemas: [...STAGE1_SCHEMAS],
  };
}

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

export function detectPlaywrightChromiumExecutable(
  env: NodeJS.ProcessEnv = process.env,
): { found: boolean; detail: string } {
  const explicitExec = env.BULGASARI_CHROMIUM_EXECUTABLE_PATH?.trim();
  if (explicitExec) {
    if (explicitExec === "__missing__") {
      return { found: false, detail: "Playwright Chromium disabled via BULGASARI_CHROMIUM_EXECUTABLE_PATH=__missing__" };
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
  } else {
    const homeDir = env.HOME?.trim() || os.homedir();
    if (process.platform === "darwin") {
      candidateRoots.push(path.join(homeDir, "Library", "Caches", "ms-playwright"));
    } else {
      candidateRoots.push(path.join(homeDir, ".cache", "ms-playwright"));
    }
  }

  for (const root of candidateRoots) {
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
        return { ready: true, detail: `System Latin/Korean font fallback available (${path.basename(candidate)})` };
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

/**
 * Read-only `bulgasari doctor` implementation (zero filesystem writes).
 */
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

  // 1. Runtime check
  const bunVer = (globalThis as { Bun?: { version?: string } }).Bun?.version;
  checks.push({
    id: "runtime.bun",
    status: "pass",
    message: bunVer ? `Bun runtime v${bunVer} active` : `Node-compatible runtime ${process.version} active`,
  });

  // 2. BULGASARI_HOME read-only symlink safety check (never creates directories)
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

  // 3. Playwright Chromium browser readiness (`warn` when absent so static token/bundle commands stay ready)
  const pw = detectPlaywrightChromiumExecutable(env);
  checks.push({
    id: "browser.playwright_chromium",
    status: pw.found ? "pass" : "warn",
    message: pw.detail,
  });

  // 4. Korean/Latin font readiness
  const fonts = inspectFontReadiness();
  checks.push({
    id: "fonts.korean_latin_stack",
    status: fonts.ready ? "pass" : "warn",
    message: fonts.detail,
  });

  // 5. Optional target repository design/tokens inspection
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

export function parseDurationMs(spec: string): number {
  const match = /^(\d+)(ms|s|m|h|d)$/.exec(spec.trim());
  if (!match) {
    throw new TideError(
      "INVALID_USAGE",
      `Invalid --older-than duration ${JSON.stringify(spec)} (expected <N><s|m|h|d>, e.g. '7d' or '24h')`,
    );
  }
  const amount = Number.parseInt(match[1]!, 10);
  const unit = match[2]!;
  switch (unit) {
    case "ms":
      return amount;
    case "s":
      return amount * 1000;
    case "m":
      return amount * 60 * 1000;
    case "h":
      return amount * 60 * 60 * 1000;
    case "d":
      return amount * 24 * 60 * 60 * 1000;
    default:
      throw new TideError("INVALID_USAGE", `Unsupported duration unit: ${unit}`);
  }
}

export interface CleanResultDocument {
  readonly schema: "bulgasari.clean/v1";
  readonly tool: {
    readonly name: "bulgasari";
    readonly version: string;
  };
  readonly scope: "workspace" | "global";
  readonly target: {
    readonly kind: "repo" | "none";
    readonly root: string | null;
  };
  readonly dry_run: boolean;
  readonly removed_count: number;
  readonly freed_bytes: number;
  readonly removed_paths: readonly string[];
}

function sumDirectoryBytesLstat(dirPath: string): number {
  const st = fs.lstatSync(dirPath);
  if (st.isSymbolicLink()) {
    throw new TideError("REPOSITORY_SYMLINKED", `Refusing to traverse symlink during clean: ${dirPath}`);
  }
  if (st.isFile()) {
    return st.size;
  }
  if (!st.isDirectory()) {
    return 0;
  }
  let total = 0;
  for (const name of fs.readdirSync(dirPath)) {
    total += sumDirectoryBytesLstat(path.join(dirPath, name));
  }
  return total;
}

export function runClean(options: {
  readonly version: string;
  readonly rawTarget: string | null;
  readonly explicitScope: "workspace" | "global" | null;
  readonly olderThanSpec: string | null;
  readonly all: boolean;
  readonly dryRun: boolean;
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly nowMs?: number;
}): CleanResultDocument {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  const nowMs = options.nowMs ?? Date.now();

  if (options.all && options.olderThanSpec !== null) {
    throw new TideError("INVALID_USAGE", "Cannot combine --all and --older-than on bulgasari clean");
  }
  if (options.explicitScope === "global" && options.rawTarget !== null) {
    throw new TideError(
      "INVALID_USAGE",
      "Cannot combine --global / --scope global with -C / --target on bulgasari clean",
    );
  }

  const minAgeMs = options.olderThanSpec !== null ? parseDurationMs(options.olderThanSpec) : 0;

  let scope: "workspace" | "global";
  let repoRoot: string | null = null;

  if (options.rawTarget !== null) {
    scope = "workspace";
    repoRoot = canonicalTarget(options.rawTarget, cwd);
  } else if (options.explicitScope === "workspace") {
    scope = "workspace";
    repoRoot = canonicalTarget(cwd, cwd);
  } else if (options.explicitScope === "global") {
    scope = "global";
  } else {
    const detected = tryDetectRepoFromCwd(cwd);
    if (detected !== null) {
      scope = "workspace";
      repoRoot = detected;
    } else {
      scope = "global";
    }
  }

  const removedPaths: string[] = [];
  let freedBytes = 0;

  if (scope === "workspace" && repoRoot !== null) {
    const gitEnv = getSanitizedGitEnv(env);
    const rev = spawnSync("git", ["-C", repoRoot, "rev-parse", "--git-path", "tide/receipts"], {
      env: gitEnv,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (rev.status !== 0 || typeof rev.stdout !== "string") {
      throw new TideError("NOT_A_GIT_REPOSITORY", `Cannot resolve tide/receipts for ${repoRoot}`);
    }
    const rawReceiptsRel = rev.stdout.trim();
    const receiptsRoot = path.isAbsolute(rawReceiptsRel)
      ? rawReceiptsRel
      : path.resolve(repoRoot, rawReceiptsRel);

    // Inspect tide, receipts, and bulgasari segments via lstatSync so symlinks fail closed
    const gitDirRes = spawnSync("git", ["-C", repoRoot, "rev-parse", "--git-dir"], {
      env: gitEnv,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const rawGitDir = (gitDirRes.stdout ?? ".git").trim();
    const gitDirAbs = safeRealpath(
      path.isAbsolute(rawGitDir) ? rawGitDir : path.resolve(repoRoot, rawGitDir),
    );

    const checkNoSymlink = (p: string): fs.Stats | null => {
      try {
        const st = fs.lstatSync(p);
        if (st.isSymbolicLink()) {
          throw new TideError("REPOSITORY_SYMLINKED", `Symlinked receipt path forbidden: ${p}`);
        }
        return st;
      } catch (err) {
        if (err instanceof TideError) throw err;
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw err;
      }
    };

    const tideDir = path.join(gitDirAbs, "tide");
    checkNoSymlink(tideDir);
    checkNoSymlink(receiptsRoot);

    const bulgasariReceiptsDir = path.join(receiptsRoot, "bulgasari");
    const dirStat = checkNoSymlink(bulgasariReceiptsDir);
    if (dirStat && dirStat.isDirectory()) {
      const entries = fs.readdirSync(bulgasariReceiptsDir).sort();
      for (const entry of entries) {
        const full = path.join(bulgasariReceiptsDir, entry);
        const st = checkNoSymlink(full);
        if (!st || !st.isFile() || !entry.endsWith(".json")) {
          continue;
        }
        const ageMs = Math.max(0, nowMs - st.mtimeMs);
        if (ageMs >= minAgeMs) {
          freedBytes += st.size;
          removedPaths.push(full);
          if (!options.dryRun) {
            fs.unlinkSync(full);
          }
        }
      }
    }

    return {
      schema: "bulgasari.clean/v1",
      tool: { name: "bulgasari", version: options.version },
      scope: "workspace",
      target: { kind: "repo", root: repoRoot },
      dry_run: options.dryRun,
      removed_count: removedPaths.length,
      freed_bytes: freedBytes,
      removed_paths: removedPaths,
    };
  }

  // Global scope: prune <BULGASARI_HOME>/runs/* (and <BULGASARI_HOME>/cache/*) while preserving config.yaml
  const homePath = resolveBulgasariHome(env);
  try {
    const homeStat = fs.lstatSync(homePath);
    if (homeStat.isSymbolicLink()) {
      throw new TideError("INVALID_USAGE", `Refusing global clean on symlinked BULGASARI_HOME: ${homePath}`);
    }
    if (homeStat.isDirectory()) {
      for (const sub of ["runs", "cache"]) {
        const subDir = path.join(homePath, sub);
        let subStat: fs.Stats | null = null;
        try {
          subStat = fs.lstatSync(subDir);
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === "ENOENT") {
            subStat = null;
          } else {
            throw err;
          }
        }
        if (!subStat) continue;
        if (subStat.isSymbolicLink()) {
          throw new TideError("INVALID_USAGE", `Refusing global clean on symlinked directory: ${subDir}`);
        }
        if (!subStat.isDirectory()) continue;

        for (const entry of fs.readdirSync(subDir).sort()) {
          const full = path.join(subDir, entry);
          const st = fs.lstatSync(full);
          if (st.isSymbolicLink()) {
            throw new TideError("INVALID_USAGE", `Refusing global clean on symlinked entry: ${full}`);
          }
          const ageMs = Math.max(0, nowMs - st.mtimeMs);
          if (ageMs >= minAgeMs) {
            freedBytes += sumDirectoryBytesLstat(full);
            removedPaths.push(full);
            if (!options.dryRun) {
              fs.rmSync(full, { recursive: true, force: false });
            }
          }
        }
      }
    }
  } catch (err) {
    if (err instanceof TideError) throw err;
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw err;
    }
  }

  return {
    schema: "bulgasari.clean/v1",
    tool: { name: "bulgasari", version: options.version },
    scope: "global",
    target: { kind: "none", root: null },
    dry_run: options.dryRun,
    removed_count: removedPaths.length,
    freed_bytes: freedBytes,
    removed_paths: removedPaths,
  };
}
