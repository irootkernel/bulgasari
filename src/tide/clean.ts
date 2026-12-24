/**
 * `bulgasari clean` (`workspace` & `global` scopes) (`src/tide/clean.ts`).
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { TideError } from "./errors.js";
import {
  canonicalTarget,
  getSanitizedGitEnv,
  resolveBulgasariHome,
  safeRealpath,
  tryDetectRepoFromCwd,
} from "./paths.js";

const MAX_OLDER_THAN_MS = 9_000_000_000_000n; // Bounded safely within Go int64 time.Duration & JS safe integer

export function parseDurationMs(spec: string): number {
  const match = /^(\d+)(ms|s|m|h|d)$/.exec(spec.trim());
  if (!match) {
    throw new TideError(
      "INVALID_USAGE",
      `Invalid --older-than duration ${JSON.stringify(spec)} (expected positive <N><s|m|h|d>, e.g. '7d' or '24h')`,
    );
  }
  let amount: bigint;
  try {
    amount = BigInt(match[1]!);
  } catch {
    throw new TideError("INVALID_USAGE", `Invalid --older-than duration ${JSON.stringify(spec)}`);
  }
  if (amount <= 0n) {
    throw new TideError(
      "INVALID_USAGE",
      `--older-than duration must be greater than zero (got ${JSON.stringify(spec)})`,
    );
  }

  const unit = match[2]!;
  let unitMs: bigint;
  switch (unit) {
    case "ms":
      unitMs = 1n;
      break;
    case "s":
      unitMs = 1_000n;
      break;
    case "m":
      unitMs = 60_000n;
      break;
    case "h":
      unitMs = 3_600_000n;
      break;
    case "d":
      unitMs = 86_400_000n;
      break;
    default:
      throw new TideError("INVALID_USAGE", `Unsupported duration unit: ${unit}`);
  }

  const totalMs = amount * unitMs;
  if (totalMs > MAX_OLDER_THAN_MS) {
    throw new TideError(
      "INVALID_USAGE",
      `--older-than duration ${JSON.stringify(spec)} overflows supported range`,
    );
  }
  return Number(totalMs);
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

  if (!options.all && options.olderThanSpec === null) {
    throw new TideError(
      "INVALID_USAGE",
      "bulgasari clean requires an explicit selector (--all or --older-than <duration>)",
    );
  }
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
