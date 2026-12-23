/**
 * Step-by-step symlink-safe Git target canonicalization, BULGASARI_HOME resolution, and strict flat /config.yaml parser.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { TideError } from "./errors.js";

let cachedLocalGitEnvVars: readonly string[] | null = null;

export function getSanitizedGitEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv };
  const alwaysClear = [
    "GIT_DIR",
    "GIT_COMMON_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_NAMESPACE",
    "GIT_PREFIX",
    "GIT_SUPER_PREFIX",
    "GIT_QUARANTINE_PATH",
  ];
  for (const key of alwaysClear) {
    delete env[key];
  }
  if (cachedLocalGitEnvVars === null) {
    const res = spawnSync("git", ["rev-parse", "--local-env-vars"], {
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (res.status === 0 && typeof res.stdout === "string") {
      cachedLocalGitEnvVars = res.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    } else {
      cachedLocalGitEnvVars = [];
    }
  }
  for (const key of cachedLocalGitEnvVars) {
    delete env[key];
  }
  env.GIT_OPTIONAL_LOCKS = "0";
  env.GIT_TERMINAL_PROMPT = "0";
  env.LC_ALL = "C";
  return env;
}

export function safeRealpath(targetPath: string): string {
  try {
    return fs.realpathSync.native(targetPath);
  } catch {
    return fs.realpathSync(targetPath);
  }
}

/**
 * Resolves `rawTarget` relative to `cwd` step-by-step using `lstatSync`:
 * - Rejects `symlink/..` with `REPOSITORY_SYMLINKED`.
 * - Walks upward to `.git` without traversing above the discovered worktree root.
 * - Rejects symlinked worktree root, symlinked `.git`, or any internal symlinked subpath with `REPOSITORY_SYMLINKED`.
 * - Applies `realpathSync` ONLY to the discovered worktree root directory so OS/parent symlinks above the repo (`/tmp` -> `/private/tmp`) work transparently.
 */
export function canonicalTarget(rawTarget: string, cwd: string = process.cwd()): string {
  if (!rawTarget || rawTarget.trim() === "") {
    throw new TideError("INVALID_USAGE", "Target path must not be empty");
  }

  const combined = path.isAbsolute(rawTarget) ? rawTarget : `${cwd}/${rawTarget}`;
  const rawSegments = combined.split("/");
  const stack: string[] = [];

  for (const seg of rawSegments) {
    if (seg === "" || seg === ".") {
      continue;
    }
    if (seg === "..") {
      const currentPath = stack.length === 0 ? "/" : `/${stack.join("/")}`;
      let st: fs.Stats;
      try {
        st = fs.lstatSync(currentPath);
      } catch {
        throw new TideError("NOT_A_GIT_REPOSITORY", `Target path does not exist: ${rawTarget}`);
      }
      if (st.isSymbolicLink()) {
        throw new TideError(
          "REPOSITORY_SYMLINKED",
          `Target path traverses symlink before '..': ${currentPath}`,
        );
      }
      if (stack.length > 0) {
        stack.pop();
      }
      continue;
    }
    stack.push(seg);
  }

  const lexTarget = stack.length === 0 ? "/" : `/${stack.join("/")}`;
  let targetStat: fs.Stats;
  try {
    targetStat = fs.lstatSync(lexTarget);
  } catch {
    throw new TideError("NOT_A_GIT_REPOSITORY", `Target path does not exist: ${rawTarget}`);
  }
  if (targetStat.isSymbolicLink()) {
    throw new TideError("REPOSITORY_SYMLINKED", `Target path is a symlink: ${lexTarget}`);
  }

  // If lexTarget is a regular file inside a repo, start upward search from its directory, still checking lexTarget wasn't a symlink.
  const startDepth = targetStat.isDirectory() ? stack.length : stack.length - 1;
  let repoRootDepth = -1;

  for (let k = startDepth; k >= 0; k--) {
    const candidateDir = k === 0 ? "/" : `/${stack.slice(0, k).join("/")}`;
    const dotGit = path.join(candidateDir, ".git");
    let dotGitStat: fs.Stats | null = null;
    try {
      dotGitStat = fs.lstatSync(dotGit);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") {
        dotGitStat = null;
      } else {
        // Parent above an inaccessible boundary or permission denied before finding .git
        break;
      }
    }

    if (dotGitStat !== null) {
      if (dotGitStat.isSymbolicLink()) {
        throw new TideError("REPOSITORY_SYMLINKED", `Repository .git entry is a symlink: ${dotGit}`);
      }
      if (dotGitStat.isDirectory() || dotGitStat.isFile()) {
        repoRootDepth = k;
        break;
      }
    }
  }

  if (repoRootDepth < 0) {
    // Check whether an intermediate segment was a symlink hiding a repo (e.g., /tmp/symlink-repo/sub)
    for (let j = 1; j <= stack.length; j++) {
      const prefix = `/${stack.slice(0, j).join("/")}`;
      try {
        const st = fs.lstatSync(prefix);
        if (st.isSymbolicLink()) {
          // Determine whether the symlink points into or to a Git repository
          const realPrefix = safeRealpath(prefix);
          if (fs.existsSync(path.join(realPrefix, ".git"))) {
            throw new TideError(
              "REPOSITORY_SYMLINKED",
              `Repository root or ancestor inside target is a symlink: ${prefix}`,
            );
          }
        }
      } catch (err) {
        if (err instanceof TideError) throw err;
      }
    }
    throw new TideError("NOT_A_GIT_REPOSITORY", `Not a Git worktree: ${rawTarget}`);
  }

  // Verify the discovered worktree root and every internal segment down to lexTarget are NOT symlinks.
  for (let j = repoRootDepth; j <= stack.length; j++) {
    const segPath = j === 0 ? "/" : `/${stack.slice(0, j).join("/")}`;
    let st: fs.Stats;
    try {
      st = fs.lstatSync(segPath);
    } catch {
      throw new TideError("NOT_A_GIT_REPOSITORY", `Cannot inspect path segment: ${segPath}`);
    }
    if (st.isSymbolicLink()) {
      throw new TideError(
        "REPOSITORY_SYMLINKED",
        `Repository root or internal path is a symlink: ${segPath}`,
      );
    }
  }

  const lexRepoRoot = repoRootDepth === 0 ? "/" : `/${stack.slice(0, repoRootDepth).join("/")}`;
  const canonicalRepoRoot = safeRealpath(lexRepoRoot);

  const env = getSanitizedGitEnv();
  const revParse = spawnSync(
    "git",
    ["-C", canonicalRepoRoot, "rev-parse", "--is-inside-work-tree", "--show-toplevel"],
    {
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (revParse.status !== 0 || typeof revParse.stdout !== "string") {
    throw new TideError("NOT_A_GIT_REPOSITORY", `Not a valid Git worktree: ${rawTarget}`);
  }
  const lines = revParse.stdout.trim().split(/\r?\n/);
  if (lines[0] !== "true" || !lines[1]) {
    throw new TideError("NOT_A_GIT_REPOSITORY", `Target is not inside a Git worktree: ${rawTarget}`);
  }
  const gitToplevel = safeRealpath(lines[1]);
  if (gitToplevel !== canonicalRepoRoot) {
    throw new TideError(
      "REPOSITORY_SYMLINKED",
      `Canonical Git toplevel (${gitToplevel}) differs from target root (${canonicalRepoRoot})`,
    );
  }

  return canonicalRepoRoot;
}

export function tryDetectRepoFromCwd(cwd: string = process.cwd()): string | null {
  try {
    return canonicalTarget(cwd, cwd);
  } catch {
    return null;
  }
}

export function resolveBulgasariHome(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.BULGASARI_HOME?.trim();
  if (explicit) {
    return path.resolve(explicit);
  }
  const rkHome = env.ROOT_KERNEL_HOME?.trim();
  if (rkHome) {
    return path.join(path.resolve(rkHome), "bulgasari");
  }
  const homeDir = env.HOME?.trim() || os.homedir();
  return path.join(path.resolve(homeDir), ".root-kernel", "bulgasari");
}

export interface RepoLocalConfig {
  readonly schema: "aquarium.repo-config/v1";
  readonly isolation_dir?: string;
}

/**
 * Strict flat `key: value` parser for optional `/config.yaml` (`ADR-0003`, `ADR-0018`).
 * Rejects UTF-8 BOM, bare `\r`, indentation/nested YAML, duplicate keys, unknown keys, relative `isolation_dir`, and `..` segments.
 */
export function parseFlatRepoConfigText(rawBytes: Buffer, sourceLabel = "config.yaml"): RepoLocalConfig {
  if (
    rawBytes.byteLength >= 3 &&
    rawBytes[0] === 0xef &&
    rawBytes[1] === 0xbb &&
    rawBytes[2] === 0xbf
  ) {
    throw new TideError("INVALID_USAGE", `${sourceLabel}: UTF-8 BOM is forbidden`);
  }

  const text = rawBytes.toString("utf8");
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\r" && text[i + 1] !== "\n") {
      throw new TideError("INVALID_USAGE", `${sourceLabel}: bare CR (\\r) line ending is forbidden`);
    }
  }

  const seen = new Map<string, string>();
  const lines = text.split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]!;
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      continue;
    }
    if (line.startsWith(" ") || line.startsWith("\t") || line.startsWith("-")) {
      throw new TideError(
        "INVALID_USAGE",
        `${sourceLabel}:${idx + 1}: nested or list YAML is forbidden in flat config.yaml`,
      );
    }

    const match = /^([a-z][a-z0-9_]*):(?:\s*(.*))?$/.exec(line);
    if (!match) {
      throw new TideError("INVALID_USAGE", `${sourceLabel}:${idx + 1}: invalid flat key: value syntax`);
    }

    const key = match[1]!;
    let rawVal = (match[2] ?? "").trim();

    if (rawVal === "" || rawVal === "|" || rawVal === ">") {
      throw new TideError(
        "INVALID_USAGE",
        `${sourceLabel}:${idx + 1}: empty or block-scalar value for key '${key}' is forbidden`,
      );
    }

    if (
      (rawVal.startsWith('"') && !rawVal.endsWith('"')) ||
      (rawVal.startsWith("'") && !rawVal.endsWith("'"))
    ) {
      throw new TideError("INVALID_USAGE", `${sourceLabel}:${idx + 1}: unclosed quote for '${key}'`);
    }
    if (
      (rawVal.startsWith('"') && rawVal.endsWith('"') && rawVal.length >= 2) ||
      (rawVal.startsWith("'") && rawVal.endsWith("'") && rawVal.length >= 2)
    ) {
      rawVal = rawVal.slice(1, -1);
    } else {
      const hashIdx = rawVal.indexOf(" #");
      if (hashIdx >= 0) {
        rawVal = rawVal.slice(0, hashIdx).trim();
      }
      if (rawVal.startsWith("{") || rawVal.startsWith("[")) {
        throw new TideError(
          "INVALID_USAGE",
          `${sourceLabel}:${idx + 1}: inline collection YAML is forbidden in flat config.yaml`,
        );
      }
    }

    if (seen.has(key)) {
      throw new TideError("INVALID_USAGE", `${sourceLabel}:${idx + 1}: duplicate key '${key}'`);
    }
    if (key !== "schema" && key !== "isolation_dir") {
      throw new TideError("INVALID_USAGE", `${sourceLabel}:${idx + 1}: unsupported key '${key}'`);
    }
    seen.set(key, rawVal);
  }

  const schema = seen.get("schema") ?? "aquarium.repo-config/v1";
  if (schema !== "aquarium.repo-config/v1") {
    throw new TideError(
      "INVALID_USAGE",
      `${sourceLabel}: unsupported schema '${schema}' (expected 'aquarium.repo-config/v1')`,
    );
  }

  const isolationDir = seen.get("isolation_dir");
  if (isolationDir !== undefined) {
    if (!isolationDir.startsWith("/")) {
      throw new TideError(
        "INVALID_USAGE",
        `${sourceLabel}: isolation_dir must be an absolute POSIX path`,
      );
    }
    const parts = isolationDir.split("/");
    if (parts.some((p) => p === "." || p === "..")) {
      throw new TideError(
        "INVALID_USAGE",
        `${sourceLabel}: isolation_dir must not contain '.' or '..' segments`,
      );
    }
    return { schema: "aquarium.repo-config/v1", isolation_dir: isolationDir };
  }

  return { schema: "aquarium.repo-config/v1" };
}

export function loadRepoLocalConfig(
  repoRoot: string | null,
  env: NodeJS.ProcessEnv = process.env,
): RepoLocalConfig | null {
  if (!repoRoot || env.BULGASARI_IGNORE_LOCAL_CONFIG === "1") {
    return null;
  }
  const cfgPath = path.join(repoRoot, "config.yaml");
  let st: fs.Stats;
  try {
    st = fs.lstatSync(cfgPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw err;
  }
  if (st.isSymbolicLink()) {
    throw new TideError("REPOSITORY_SYMLINKED", `Repository config.yaml is a symlink: ${cfgPath}`);
  }
  if (!st.isFile()) {
    throw new TideError("INVALID_USAGE", `Repository config.yaml is not a regular file: ${cfgPath}`);
  }
  return parseFlatRepoConfigText(fs.readFileSync(cfgPath), cfgPath);
}

/**
 * Returns an out-of-worktree scratch parent directory (`isolation_dir` when configured and outside `repoRoot`, else `os.tmpdir()`).
 */
export function resolveOutOfWorktreeScratchBase(
  repoRoot: string | null = null,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const cfg = loadRepoLocalConfig(repoRoot, env);
  if (cfg?.isolation_dir) {
    if (
      repoRoot &&
      (cfg.isolation_dir === repoRoot || cfg.isolation_dir.startsWith(`${repoRoot}/`))
    ) {
      throw new TideError(
        "INVALID_USAGE",
        `config.yaml isolation_dir (${cfg.isolation_dir}) must resolve outside repository root (${repoRoot})`,
      );
    }
    fs.mkdirSync(cfg.isolation_dir, { recursive: true, mode: 0o700 });
    return safeRealpath(cfg.isolation_dir);
  }
  return safeRealpath(os.tmpdir());
}
