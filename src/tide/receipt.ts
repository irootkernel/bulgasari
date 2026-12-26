/**
 * Untracked-clean zero-object-write scratch `tree_oid` TIDE-2 receipt builder (`tide.receipt/v1`, <= 2,048 B) (`src/tide/receipt.ts`).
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

function resolveGitDirs(
  canonicalRoot: string,
  env: NodeJS.ProcessEnv,
): {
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
  const rawCommonDir = path.isAbsolute(lines[1])
    ? lines[1]
    : path.resolve(canonicalRoot, lines[1]);

  if (fs.lstatSync(rawGitDir).isSymbolicLink() || fs.lstatSync(rawCommonDir).isSymbolicLink()) {
    throw new TideError("REPOSITORY_SYMLINKED", "Git metadata directory is a symlink");
  }

  return {
    gitDirAbs: safeRealpath(rawGitDir),
    gitCommonDirAbs: safeRealpath(rawCommonDir),
  };
}

export function captureStagedSubject(canonicalRoot: string): StagedSubjectSnapshot {
  const env = getSanitizedGitEnv();
  const { gitDirAbs, gitCommonDirAbs } = resolveGitDirs(canonicalRoot, env);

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
    const rawResolved = path.resolve(artifactRef);
    let canonicalArtifact = rawResolved;
    try {
      canonicalArtifact = safeRealpath(rawResolved);
    } catch {
      // Keep resolved path when artifact does not exist on disk
    }
    if (
      canonicalArtifact === params.subject.root ||
      canonicalArtifact.startsWith(`${params.subject.root}/`)
    ) {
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

  const maxJsonBytes = MAX_RECEIPT_BYTES - 1;

  let envObj = makeEnvelope(summary, corrRefs);
  let serialized = JSON.stringify(envObj);
  if (Buffer.byteLength(serialized, "utf8") <= maxJsonBytes) {
    return { envelope: envObj, jsonLine: `${serialized}\n` };
  }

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
