/**
 * Untracked-clean zero-object-write scratch `tree_oid` TIDE-2 receipt engine (`tide.receipt/v1`, <= 2,048 B)
 * and atomic `lstatSync` (0700) + `fs.linkSync` (0600) no-clobber sidecar writer.
 */

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sanitizeUtf8, TideError } from "./errors.js";
import { getSanitizedGitEnv, safeRealpath } from "./paths.js";

export type TideReceiptOperation = "critique" | "capture" | "golden-compare";
export type TideReceiptVerdict = "pass" | "fail" | "blocked";

export interface StagedSubjectSnapshot {
  readonly kind: "git-staged";
  readonly root: string;
  readonly head_oid: string | null;
  readonly tree_oid: string;
  readonly gitDirAbs: string;
}

export interface TideReceiptCounts {
  readonly blocking: number;
  readonly warnings: number;
  readonly total_checked: number;
}

export interface TideReceiptEnvelope {
  readonly schema: "tide.receipt/v1";
  readonly tool: {
    readonly name: "bulgasari";
    readonly version: string;
  };
  readonly operation: TideReceiptOperation;
  readonly run_id: string;
  readonly verdict: TideReceiptVerdict;
  readonly subject: {
    readonly kind: "git-staged";
    readonly root: string;
    readonly head_oid: string | null;
    readonly tree_oid: string;
  };
  readonly counts: TideReceiptCounts;
  readonly summary: string;
  readonly artifact_ref: string | null;
  readonly correlation_refs: readonly string[];
  readonly finished_at: string;
}

export const MAX_RECEIPT_BYTES = 2048;
export const MAX_SUMMARY_BYTES = 256;
export const MAX_CORRELATION_REFS = 16;
export const MAX_CORRELATION_REF_BYTES = 256;
const RUN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function generateRunId(prefix = "run"): string {
  const cleanPrefix = prefix.replace(/[^A-Za-z0-9._-]/g, "") || "run";
  const candidate = `${cleanPrefix}-${crypto.randomUUID()}`;
  return candidate.slice(0, 128);
}

export function formatUtcTimestamp(date: Date = new Date()): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function resolveGitDirs(canonicalRoot: string, env: NodeJS.ProcessEnv): {
  gitDirAbs: string;
  gitCommonDirAbs: string;
} {
  const dotGit = path.join(canonicalRoot, ".git");
  let dotGitStat: fs.Stats;
  try {
    dotGitStat = fs.lstatSync(dotGit);
  } catch {
    throw new TideError("NOT_A_GIT_REPOSITORY", `Missing .git entry at ${canonicalRoot}`);
  }
  if (dotGitStat.isSymbolicLink()) {
    throw new TideError("REPOSITORY_SYMLINKED", `Repository .git entry is a symlink: ${dotGit}`);
  }

  const res = spawnSync(
    "git",
    ["-C", canonicalRoot, "rev-parse", "--git-dir", "--git-common-dir"],
    {
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (res.status !== 0 || typeof res.stdout !== "string") {
    throw new TideError("NOT_A_GIT_REPOSITORY", `Failed to resolve Git directories for ${canonicalRoot}`);
  }
  const lines = res.stdout.trim().split(/\r?\n/);
  if (lines.length < 2 || !lines[0] || !lines[1]) {
    throw new TideError("NOT_A_GIT_REPOSITORY", `Incomplete Git directory metadata for ${canonicalRoot}`);
  }

  const rawGitDir = path.isAbsolute(lines[0]) ? lines[0] : path.resolve(canonicalRoot, lines[0]);
  const rawCommonDir = path.isAbsolute(lines[1]) ? lines[1] : path.resolve(canonicalRoot, lines[1]);

  if (fs.lstatSync(rawGitDir).isSymbolicLink() || fs.lstatSync(rawCommonDir).isSymbolicLink()) {
    throw new TideError("REPOSITORY_SYMLINKED", "Git metadata directory is a symlink");
  }

  return {
    gitDirAbs: safeRealpath(rawGitDir),
    gitCommonDirAbs: safeRealpath(rawCommonDir),
  };
}

/**
 * Verifies the Git worktree is completely untracked-clean and unstaged-clean,
 * then computes the staged `tree_oid` using a scratch index + scratch object dir
 * so `.git/index` and `.git/objects` receive ZERO writes.
 */
export function captureStagedSubject(canonicalRoot: string): StagedSubjectSnapshot {
  const env = getSanitizedGitEnv();
  const { gitDirAbs, gitCommonDirAbs } = resolveGitDirs(canonicalRoot, env);

  // 1. Check unmerged index entries
  const unmerged = spawnSync(
    "git",
    ["-C", canonicalRoot, "--literal-pathspecs", "ls-files", "--unmerged", "-z"],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  if (unmerged.status !== 0) {
    throw new TideError("INTERNAL_ERROR", "git ls-files --unmerged failed");
  }
  if (unmerged.stdout && unmerged.stdout.byteLength > 0) {
    throw new TideError("INDEX_UNMERGED", "Git index contains unmerged conflict entries");
  }

  // 2. Check unstaged tracked modifications
  const diffFiles = spawnSync(
    "git",
    ["-C", canonicalRoot, "diff-files", "--quiet", "--ignore-submodules", "--"],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  if (diffFiles.status !== 0) {
    throw new TideError(
      "WORKTREE_DIRTY",
      "Worktree contains unstaged tracked modifications; stage all edits before requesting a TIDE-2 receipt",
    );
  }

  // 3. Check non-ignored untracked files
  const untracked = spawnSync(
    "git",
    [
      "-C",
      canonicalRoot,
      "--literal-pathspecs",
      "ls-files",
      "--others",
      "--exclude-standard",
      "-z",
    ],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  if (untracked.status !== 0) {
    throw new TideError("INTERNAL_ERROR", "git ls-files --others --exclude-standard failed");
  }
  if (untracked.stdout && untracked.stdout.byteLength > 0) {
    throw new TideError(
      "WORKTREE_DIRTY",
      "Worktree contains non-ignored untracked files; stage or ignore all files before requesting a TIDE-2 receipt",
    );
  }

  // 4. Resolve HEAD commit OID (null if unborn HEAD)
  let headOid: string | null = null;
  const headRes = spawnSync(
    "git",
    ["-C", canonicalRoot, "rev-parse", "--verify", "-q", "HEAD^{commit}"],
    { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  if (headRes.status === 0 && typeof headRes.stdout === "string") {
    const trimmed = headRes.stdout.trim().toLowerCase();
    if (/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(trimmed)) {
      headOid = trimmed;
    }
  }

  // 5. Compute scratch tree_oid with zero writes to .git/objects or .git/index
  const tmpBase = safeRealpath(os.tmpdir());
  const scratchDir = fs.mkdtempSync(path.join(tmpBase, "bulgasari-tide-idx-"));
  fs.chmodSync(scratchDir, 0o700);
  try {
    const scratchObjects = path.join(scratchDir, "objects");
    fs.mkdirSync(scratchObjects, { mode: 0o700 });
    fs.chmodSync(scratchObjects, 0o700);

    const srcIndex = path.join(gitDirAbs, "index");
    const scratchIndex = path.join(scratchDir, "index");
    if (fs.existsSync(srcIndex)) {
      const idxStat = fs.lstatSync(srcIndex);
      if (idxStat.isSymbolicLink()) {
        throw new TideError("REPOSITORY_SYMLINKED", `Git index is a symlink: ${srcIndex}`);
      }
      const idxBytes = fs.readFileSync(srcIndex);
      fs.writeFileSync(scratchIndex, idxBytes, { mode: 0o600 });
      fs.chmodSync(scratchIndex, 0o600);
      fs.utimesSync(scratchIndex, idxStat.atime, idxStat.mtime);
    }

    const altDirs: string[] = [path.join(gitCommonDirAbs, "objects")];
    if (gitDirAbs !== gitCommonDirAbs) {
      const wtObjects = path.join(gitDirAbs, "objects");
      if (fs.existsSync(wtObjects)) {
        altDirs.push(wtObjects);
      }
    }
    const alternatesFile = path.join(gitCommonDirAbs, "objects", "info", "alternates");
    if (fs.existsSync(alternatesFile)) {
      const altText = fs.readFileSync(alternatesFile, "utf8");
      for (const rawLine of altText.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const resolvedAlt = path.isAbsolute(line)
          ? line
          : path.resolve(path.join(gitCommonDirAbs, "objects"), line);
        altDirs.push(resolvedAlt);
      }
    }

    const scratchEnv: NodeJS.ProcessEnv = {
      ...env,
      GIT_INDEX_FILE: scratchIndex,
      GIT_OBJECT_DIRECTORY: scratchObjects,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: altDirs.join(path.delimiter),
    };

    const writeTree = spawnSync("git", ["-C", canonicalRoot, "write-tree"], {
      env: scratchEnv,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (writeTree.status !== 0 || typeof writeTree.stdout !== "string") {
      throw new TideError(
        "INDEX_UNMERGED",
        `git write-tree failed on staged index: ${(writeTree.stderr ?? "").toString().trim()}`,
      );
    }
    const treeOid = writeTree.stdout.trim().toLowerCase();
    if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(treeOid)) {
      throw new TideError("INTERNAL_ERROR", `Invalid tree_oid from git write-tree: ${treeOid}`);
    }

    // Detect intent-to-add (`git add -N`) entries that git write-tree omits
    const itaCheck = spawnSync(
      "git",
      [
        "-C",
        canonicalRoot,
        "diff-index",
        "--cached",
        "--quiet",
        "--ita-visible-in-index",
        treeOid,
        "--",
      ],
      {
        env: scratchEnv,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    if (itaCheck.status === 1) {
      throw new TideError(
        "INDEX_UNMERGED",
        "Git index contains intent-to-add (git add -N) or incomplete entries",
      );
    }
    if (itaCheck.status !== 0) {
      throw new TideError("INTERNAL_ERROR", "git diff-index --ita-visible-in-index check failed");
    }

    return {
      kind: "git-staged",
      root: canonicalRoot,
      head_oid: headOid,
      tree_oid: treeOid,
      gitDirAbs,
    };
  } finally {
    try {
      fs.rmSync(scratchDir, { recursive: true, force: true });
    } catch {
      // Ignore temp cleanup failure
    }
  }
}

export function verifySubjectUnchanged(
  before: StagedSubjectSnapshot,
  canonicalRoot: string,
): void {
  const after = captureStagedSubject(canonicalRoot);
  if (after.head_oid !== before.head_oid || after.tree_oid !== before.tree_oid) {
    throw new TideError(
      "SUBJECT_CHANGED",
      "Git HEAD or staged tree_oid changed while command was running",
    );
  }
}

function truncateUtf8ByCodePoints(input: string, maxBytes: number, ellipsis = "..."): string {
  const clean = sanitizeUtf8(input);
  if (Buffer.byteLength(clean, "utf8") <= maxBytes) {
    return clean;
  }
  const ellipsisBytes = Buffer.byteLength(ellipsis, "utf8");
  if (maxBytes <= ellipsisBytes) {
    return "";
  }
  const budget = maxBytes - ellipsisBytes;
  const codePoints = Array.from(clean);
  let out = "";
  let used = 0;
  for (const cp of codePoints) {
    const cpBytes = Buffer.byteLength(cp, "utf8");
    if (used + cpBytes > budget) {
      break;
    }
    out += cp;
    used += cpBytes;
  }
  return `${out}${ellipsis}`;
}

export interface BuildReceiptParams {
  readonly version: string;
  readonly operation: TideReceiptOperation;
  readonly run_id?: string;
  readonly verdict: TideReceiptVerdict;
  readonly subject: StagedSubjectSnapshot;
  readonly counts: TideReceiptCounts;
  readonly summary: string;
  readonly artifact_ref?: string | null;
  readonly correlation_refs?: readonly string[];
  readonly finished_at?: string;
}

/**
 * Builds, validates, and reduces a `tide.receipt/v1` JSON string to strictly `<= 2,048` UTF-8 bytes (including trailing newline).
 */
export function buildAndReduceReceipt(params: BuildReceiptParams): {
  envelope: TideReceiptEnvelope;
  jsonLine: string;
} {
  const runId = sanitizeUtf8(params.run_id ?? generateRunId(params.operation));
  if (!RUN_ID_RE.test(runId)) {
    throw new TideError("INTERNAL_ERROR", `Invalid receipt run_id: ${runId}`);
  }

  const blocking = Math.max(0, Math.trunc(params.counts.blocking));
  const warnings = Math.max(0, Math.trunc(params.counts.warnings));
  const totalChecked = Math.max(0, Math.trunc(params.counts.total_checked));
  if (params.verdict === "pass" && blocking !== 0) {
    throw new TideError(
      "INTERNAL_ERROR",
      "tide.receipt/v1 verdict 'pass' requires counts.blocking === 0",
    );
  }

  let artifactRef: string | null =
    params.artifact_ref !== undefined && params.artifact_ref !== null
      ? sanitizeUtf8(params.artifact_ref)
      : null;
  if (artifactRef !== null) {
    const resolvedArtifact = path.resolve(artifactRef);
    if (
      resolvedArtifact === params.subject.root ||
      resolvedArtifact.startsWith(`${params.subject.root}/`)
    ) {
      // Artifact refs inside subject.root are disallowed on TIDE-2 receipts.
      artifactRef = null;
    }
  }

  const corrRefs: string[] = (params.correlation_refs ?? [])
    .slice(0, MAX_CORRELATION_REFS)
    .map((item) => truncateUtf8ByCodePoints(item, MAX_CORRELATION_REF_BYTES));

  let summary = truncateUtf8ByCodePoints(params.summary, MAX_SUMMARY_BYTES);
  const finishedAt = params.finished_at ?? formatUtcTimestamp();

  const makeEnvelope = (sum: string, refs: readonly string[]): TideReceiptEnvelope => ({
    schema: "tide.receipt/v1",
    tool: {
      name: "bulgasari",
      version: sanitizeUtf8(params.version),
    },
    operation: params.operation,
    run_id: runId,
    verdict: params.verdict,
    subject: {
      kind: "git-staged",
      root: sanitizeUtf8(params.subject.root),
      head_oid: params.subject.head_oid,
      tree_oid: params.subject.tree_oid,
    },
    counts: {
      blocking,
      warnings,
      total_checked: totalChecked,
    },
    summary: sum,
    artifact_ref: artifactRef,
    correlation_refs: refs,
    finished_at: finishedAt,
  });

  // Max JSON bytes excluding trailing '\n' so json + '\n' <= 2048 bytes
  const maxJsonBytes = MAX_RECEIPT_BYTES - 1;

  let envObj = makeEnvelope(summary, corrRefs);
  let serialized = JSON.stringify(envObj);
  if (Buffer.byteLength(serialized, "utf8") <= maxJsonBytes) {
    return { envelope: envObj, jsonLine: `${serialized}\n` };
  }

  // Step 1: Shorten summary code-point-by-code-point
  const summaryCps = Array.from(summary);
  for (let len = summaryCps.length - 1; len >= 0; len--) {
    const candidateSummary = len === 0 ? "" : `${summaryCps.slice(0, len).join("")}...`;
    if (Buffer.byteLength(candidateSummary, "utf8") > MAX_SUMMARY_BYTES) {
      continue;
    }
    summary = candidateSummary;
    envObj = makeEnvelope(summary, corrRefs);
    serialized = JSON.stringify(envObj);
    if (Buffer.byteLength(serialized, "utf8") <= maxJsonBytes) {
      return { envelope: envObj, jsonLine: `${serialized}\n` };
    }
  }

  // Step 2: Drop trailing correlation_refs one by one
  while (corrRefs.length > 0) {
    corrRefs.pop();
    envObj = makeEnvelope(summary, corrRefs);
    serialized = JSON.stringify(envObj);
    if (Buffer.byteLength(serialized, "utf8") <= maxJsonBytes) {
      return { envelope: envObj, jsonLine: `${serialized}\n` };
    }
  }

  throw new TideError(
    "RECEIPT_TOO_LARGE",
    `Serialized tide.receipt/v1 (${Buffer.byteLength(serialized, "utf8") + 1} B) exceeds ${MAX_RECEIPT_BYTES} B ceiling`,
  );
}

const OS_ROOT_SYMLINKS = new Set(["/tmp", "/var", "/etc"]);

/**
 * Atomically publishes `jsonLine` to `rawReceiptDest` using `lstatSync`-guarded `0700` directory creation
 * and `0600` temp file + `fs.linkSync` no-clobber hard-linking.
 */
export function writeReceiptSidecar(
  canonicalRoot: string,
  gitDirAbs: string,
  rawReceiptDest: string,
  jsonLine: string,
): void {
  if (!rawReceiptDest || !path.isAbsolute(rawReceiptDest)) {
    throw new TideError(
      "INVALID_USAGE",
      `--receipt-file must be an absolute path (got ${JSON.stringify(rawReceiptDest)})`,
    );
  }
  if (rawReceiptDest.endsWith("/")) {
    throw new TideError("INVALID_USAGE", `--receipt-file must name a file, not a directory: ${rawReceiptDest}`);
  }

  const rawSegments = rawReceiptDest.split("/");
  const stack: string[] = [];
  for (const seg of rawSegments) {
    if (seg === "" || seg === ".") {
      continue;
    }
    if (seg === "..") {
      const cur = stack.length === 0 ? "/" : `/${stack.join("/")}`;
      try {
        if (fs.lstatSync(cur).isSymbolicLink()) {
          throw new TideError(
            "REPOSITORY_SYMLINKED",
            `--receipt-file traverses symlink before '..': ${cur}`,
          );
        }
      } catch (err) {
        if (err instanceof TideError) throw err;
      }
      if (stack.length > 0) stack.pop();
      continue;
    }
    stack.push(seg);
  }

  if (stack.length === 0) {
    throw new TideError("INVALID_USAGE", `Invalid --receipt-file path: ${rawReceiptDest}`);
  }

  const fileName = stack[stack.length - 1]!;
  const dirSegments = stack.slice(0, -1);

  // Determine the safe anchor depth above which OS/parent symlinks (like /tmp -> /private/tmp or symlink-parent above repo) are permitted.
  let checkStartIdx = 1;
  for (let i = 1; i <= dirSegments.length; i++) {
    const prefix = `/${dirSegments.slice(0, i).join("/")}`;
    if (OS_ROOT_SYMLINKS.has(prefix)) {
      checkStartIdx = Math.max(checkStartIdx, i + 1);
      continue;
    }
    try {
      const st = fs.lstatSync(prefix);
      if (!st.isSymbolicLink()) {
        const rp = safeRealpath(prefix);
        if (rp === canonicalRoot || rp === gitDirAbs) {
          // Everything at and below canonicalRoot / gitDirAbs MUST be checked via lstatSync
          checkStartIdx = i;
          break;
        }
      } else {
        // If a symlink sits strictly above canonicalRoot (i.e. canonicalRoot is inside safeRealpath(prefix)), allow parent symlink
        const rp = safeRealpath(prefix);
        if (canonicalRoot.startsWith(`${rp}/`) || gitDirAbs.startsWith(`${rp}/`)) {
          checkStartIdx = i + 1;
          continue;
        }
      }
    } catch {
      break;
    }
  }

  // Walk from checkStartIdx..dirSegments.length with lstatSync, creating missing directories with 0700.
  for (let i = 1; i <= dirSegments.length; i++) {
    const curDir = `/${dirSegments.slice(0, i).join("/")}`;
    let st: fs.Stats | null = null;
    try {
      st = fs.lstatSync(curDir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        st = null;
      } else {
        throw new TideError(
          "RECEIPT_WRITE_FAILED",
          `Failed to inspect receipt directory ${curDir}: ${(err as Error).message}`,
        );
      }
    }

    if (st !== null) {
      if (i >= checkStartIdx && st.isSymbolicLink()) {
        throw new TideError(
          "REPOSITORY_SYMLINKED",
          `Symlinked directory forbidden in receipt path: ${curDir}`,
        );
      }
      if (!st.isSymbolicLink() && !st.isDirectory()) {
        throw new TideError("RECEIPT_WRITE_FAILED", `Non-directory in receipt path: ${curDir}`);
      }
    } else {
      try {
        fs.mkdirSync(curDir, { mode: 0o700 });
        fs.chmodSync(curDir, 0o700);
      } catch (err) {
        // Handle concurrent directory creation safely while still verifying lstat
        const afterStat = fs.lstatSync(curDir);
        if (afterStat.isSymbolicLink() || !afterStat.isDirectory()) {
          throw new TideError(
            "RECEIPT_WRITE_FAILED",
            `Unsafe receipt directory ${curDir}: ${(err as Error).message}`,
          );
        }
      }
    }
  }

  const lexParent = dirSegments.length === 0 ? "/" : `/${dirSegments.join("/")}`;
  const parentLstat = fs.lstatSync(lexParent);
  if (!OS_ROOT_SYMLINKS.has(lexParent) && parentLstat.isSymbolicLink()) {
    throw new TideError(
      "REPOSITORY_SYMLINKED",
      `Receipt parent directory is a symlink: ${lexParent}`,
    );
  }
  const realParent = safeRealpath(lexParent);
  const realDest = path.join(realParent, fileName);

  // Refuse writing receipts inside the tracked worktree (outside .git) because that would create an untracked file.
  const inWorktree =
    realDest === canonicalRoot || realDest.startsWith(`${canonicalRoot}/`);
  const inGitDir = realDest === gitDirAbs || realDest.startsWith(`${gitDirAbs}/`);
  if (inWorktree && !inGitDir) {
    throw new TideError(
      "RECEIPT_WRITE_FAILED",
      `Receipt destination ${rawReceiptDest} lies inside tracked worktree ${canonicalRoot} (must be under <git-path>/tide/receipts/ or outside the repository)`,
    );
  }

  // Pre-check target via lstatSync so symlinks fail with REPOSITORY_SYMLINKED and existing files fail with RECEIPT_TARGET_EXISTS.
  try {
    const destStat = fs.lstatSync(realDest);
    if (destStat.isSymbolicLink()) {
      throw new TideError("REPOSITORY_SYMLINKED", `Receipt target is a symlink: ${rawReceiptDest}`);
    }
    throw new TideError(
      "RECEIPT_TARGET_EXISTS",
      `Receipt target already exists (no-clobber): ${rawReceiptDest}`,
    );
  } catch (err) {
    if (err instanceof TideError) throw err;
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw new TideError(
        "RECEIPT_WRITE_FAILED",
        `Cannot inspect receipt destination ${rawReceiptDest}: ${(err as Error).message}`,
      );
    }
  }

  const tmpPath = path.join(realParent, `.tmp-bulgasari-${process.pid}-${crypto.randomUUID()}.json`);
  const payloadBuf = Buffer.from(jsonLine, "utf8");
  let fd: number | null = null;
  try {
    fd = fs.openSync(
      tmpPath,
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL,
      0o600,
    );
    fs.chmodSync(tmpPath, 0o600);
    fs.writeFileSync(fd, payloadBuf);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;

    try {
      fs.linkSync(tmpPath, realDest);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "EEXIST") {
        throw new TideError(
          "RECEIPT_TARGET_EXISTS",
          `Receipt target already exists (no-clobber): ${rawReceiptDest}`,
        );
      }
      throw new TideError(
        "RECEIPT_WRITE_FAILED",
        `Failed to publish receipt via hard link to ${rawReceiptDest}: ${(err as Error).message}`,
      );
    }
  } catch (err) {
    if (err instanceof TideError) throw err;
    throw new TideError(
      "RECEIPT_WRITE_FAILED",
      `Failed to write receipt sidecar ${rawReceiptDest}: ${(err as Error).message}`,
    );
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close error
      }
    }
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Ignore temp unlink error
    }
  }
}
