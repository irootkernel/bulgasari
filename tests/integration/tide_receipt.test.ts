import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildAndReduceReceipt,
  canonicalTarget,
  captureStagedSubject,
  getSanitizedGitEnv,
  runClean,
  safeRealpath,
  TideError,
  writeReceiptSidecar,
} from "../../src/tide/index.js";

describe("TIDE-2 untracked-clean scratch tree_oid, atomic sidecars, and clean scopes", () => {
  const tempDirs: string[] = [];

  function createTempRoot(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(safeRealpath(os.tmpdir()), `bulgasari-tide2-${prefix}-`));
    tempDirs.push(dir);
    return dir;
  }

  function initGitRepo(dir: string): void {
    const env = getSanitizedGitEnv();
    spawnSync("git", ["init", "-q", "-b", "main", dir], { env });
    spawnSync("git", ["-C", dir, "config", "user.name", "Test User"], { env });
    spawnSync("git", ["-C", dir, "config", "user.email", "test@example.invalid"], { env });
    fs.writeFileSync(path.join(dir, "README.md"), "# Fixture\n", "utf8");
    spawnSync("git", ["-C", dir, "add", "README.md"], { env });
    spawnSync("git", ["-C", dir, "commit", "-q", "-m", "Initial commit"], { env });
  }

  function listGitObjectFiles(repoDir: string): string[] {
    const objRoot = path.join(repoDir, ".git", "objects");
    const out: string[] = [];
    const walk = (d: string) => {
      for (const name of fs.readdirSync(d)) {
        const full = path.join(d, name);
        const st = fs.lstatSync(full);
        if (st.isDirectory()) walk(full);
        else out.push(path.relative(objRoot, full));
      }
    };
    walk(objRoot);
    return out.sort();
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("canonicalizes parent-symlinked and subdir targets while rejecting symlinked repos and symlink/..", () => {
    const base = createTempRoot("canon");
    const repo = path.join(base, "real-repo");
    fs.mkdirSync(repo);
    initGitRepo(repo);
    const subDir = path.join(repo, ".tide-check-sub");
    fs.mkdirSync(subDir);

    const symParent = path.join(base, "sym-parent");
    fs.symlinkSync(base, symParent);

    expect(canonicalTarget(repo)).toBe(repo);
    expect(canonicalTarget(`${repo}/`)).toBe(repo);
    expect(canonicalTarget(subDir)).toBe(repo);
    expect(canonicalTarget(path.join(symParent, "real-repo"))).toBe(repo);

    const symRepo = path.join(base, "sym-repo");
    fs.symlinkSync(repo, symRepo);
    expect(() => canonicalTarget(symRepo)).toThrowError(TideError);
    try {
      canonicalTarget(symRepo);
    } catch (err) {
      expect((err as TideError).code).toBe("REPOSITORY_SYMLINKED");
    }

    const internalSym = path.join(repo, "linked-sub");
    fs.symlinkSync(subDir, internalSym);
    try {
      canonicalTarget(internalSym);
      expect.unreachable("expected REPOSITORY_SYMLINKED");
    } catch (err) {
      expect((err as TideError).code).toBe("REPOSITORY_SYMLINKED");
    }

    try {
      canonicalTarget(`${internalSym}/..`);
      expect.unreachable("expected REPOSITORY_SYMLINKED on symlink/..");
    } catch (err) {
      expect((err as TideError).code).toBe("REPOSITORY_SYMLINKED");
    }
  });

  it("computes staged scratch tree_oid without writing to .git/objects and rejects unstaged, untracked, or git-add-N state", () => {
    const repo = createTempRoot("scratch");
    initGitRepo(repo);
    const env = getSanitizedGitEnv();

    // Stage a new subdirectory tree so write-tree must synthesize a brand-new tree object
    fs.mkdirSync(path.join(repo, "design", "tokens"), { recursive: true });
    fs.writeFileSync(path.join(repo, "design", "tokens", "base.yaml"), "schema: bulgasari.tokens/v1\n");
    spawnSync("git", ["-C", repo, "add", "design/tokens/base.yaml"], { env });

    const objectsBefore = listGitObjectFiles(repo);
    const indexMtimeBefore = fs.statSync(path.join(repo, ".git", "index")).mtimeMs;

    const snap = captureStagedSubject(repo);
    expect(snap.kind).toBe("git-staged");
    expect(snap.root).toBe(repo);
    expect(snap.head_oid).toMatch(/^[0-9a-f]{40}$/);
    expect(snap.tree_oid).toMatch(/^[0-9a-f]{40}$/);

    // Verify ZERO new tree objects were written to .git/objects and .git/index was untouched
    expect(listGitObjectFiles(repo)).toEqual(objectsBefore);
    expect(fs.statSync(path.join(repo, ".git", "index")).mtimeMs).toBe(indexMtimeBefore);

    // Non-ignored untracked file -> WORKTREE_DIRTY
    const untrackedFile = path.join(repo, "untracked.css");
    fs.writeFileSync(untrackedFile, "body {}");
    try {
      captureStagedSubject(repo);
      expect.unreachable("expected WORKTREE_DIRTY on untracked file");
    } catch (err) {
      expect((err as TideError).code).toBe("WORKTREE_DIRTY");
    }

    // Intent-to-add (`git add -N`) on an empty file -> INDEX_UNMERGED
    fs.writeFileSync(untrackedFile, "");
    spawnSync("git", ["-C", repo, "add", "-N", "untracked.css"], { env });
    try {
      captureStagedSubject(repo);
      expect.unreachable("expected INDEX_UNMERGED or WORKTREE_DIRTY on git add -N");
    } catch (err) {
      expect(["INDEX_UNMERGED", "WORKTREE_DIRTY"]).toContain((err as TideError).code);
    }
    spawnSync("git", ["-C", repo, "rm", "-f", "-q", "untracked.css"], { env });

    // Unstaged modification to tracked file -> WORKTREE_DIRTY
    fs.appendFileSync(path.join(repo, "README.md"), "unstaged edit\n");
    try {
      captureStagedSubject(repo);
      expect.unreachable("expected WORKTREE_DIRTY on unstaged tracked diff");
    } catch (err) {
      expect((err as TideError).code).toBe("WORKTREE_DIRTY");
    }
  });

  it("reduces oversized receipts <= 2,048 B, enforces 0700/0600 atomic sidecars, and rejects symlinked tide dirs or existing targets", () => {
    const repo = createTempRoot("sidecar");
    initGitRepo(repo);
    const snap = captureStagedSubject(repo);

    const longSummary = `GOLDEN_MISSING: ${"한글조판검증".repeat(60)}`;
    const manyRefs = Array.from({ length: 16 }, (_, i) => `ref-${i}-${"x".repeat(180)}`);
    const { envelope, jsonLine } = buildAndReduceReceipt({
      version: "0.1.0",
      operation: "golden-compare",
      verdict: "blocked",
      subject: snap,
      counts: { blocking: 0, warnings: 0, total_checked: 0 },
      summary: longSummary,
      correlation_refs: manyRefs,
    });

    expect(Buffer.byteLength(jsonLine, "utf8")).toBeLessThanOrEqual(2048);
    expect(Buffer.byteLength(envelope.summary, "utf8")).toBeLessThanOrEqual(256);

    const dest = path.join(repo, ".git", "tide", "receipts", "bulgasari", "caller-1.json");
    writeReceiptSidecar(repo, snap.gitDirAbs, dest, jsonLine);

    const dirMode = fs.lstatSync(path.dirname(dest)).mode & 0o777;
    const fileMode = fs.lstatSync(dest).mode & 0o777;
    expect(dirMode).toBe(0o700);
    expect(fileMode).toBe(0o600);
    expect(JSON.parse(fs.readFileSync(dest, "utf8")).schema).toBe("tide.receipt/v1");

    // Second write to same target -> RECEIPT_TARGET_EXISTS
    try {
      writeReceiptSidecar(repo, snap.gitDirAbs, dest, jsonLine);
      expect.unreachable("expected RECEIPT_TARGET_EXISTS");
    } catch (err) {
      expect((err as TideError).code).toBe("RECEIPT_TARGET_EXISTS");
    }

    // Symlinked <git-dir>/tide -> REPOSITORY_SYMLINKED
    const repo2 = createTempRoot("sym-tide");
    initGitRepo(repo2);
    const snap2 = captureStagedSubject(repo2);
    const externalDir = createTempRoot("ext");
    fs.symlinkSync(externalDir, path.join(repo2, ".git", "tide"));
    try {
      writeReceiptSidecar(
        repo2,
        snap2.gitDirAbs,
        path.join(repo2, ".git", "tide", "receipts", "bulgasari", "r.json"),
        jsonLine,
      );
      expect.unreachable("expected REPOSITORY_SYMLINKED");
    } catch (err) {
      expect((err as TideError).code).toBe("REPOSITORY_SYMLINKED");
    }
  });

  it("cleans workspace receipts while preserving bulgasari-sibling and cleans global runs while preserving config.yaml", () => {
    const repo = createTempRoot("clean-ws");
    initGitRepo(repo);
    const ownDir = path.join(repo, ".git", "tide", "receipts", "bulgasari");
    const siblingDir = path.join(repo, ".git", "tide", "receipts", "bulgasari-sibling");
    fs.mkdirSync(ownDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(siblingDir, { recursive: true, mode: 0o700 });

    const ownFile = path.join(ownDir, "r1.json");
    const siblingFile = path.join(siblingDir, "keep.json");
    fs.writeFileSync(ownFile, "{}\n");
    fs.writeFileSync(siblingFile, "{}\n");

    const dry = runClean({
      version: "0.1.0",
      rawTarget: repo,
      explicitScope: null,
      olderThanSpec: null,
      all: true,
      dryRun: true,
    });
    expect(dry.scope).toBe("workspace");
    expect(dry.removed_count).toBe(1);
    expect(fs.existsSync(ownFile)).toBe(true);

    const real = runClean({
      version: "0.1.0",
      rawTarget: repo,
      explicitScope: null,
      olderThanSpec: null,
      all: true,
      dryRun: false,
    });
    expect(real.removed_count).toBe(1);
    expect(fs.existsSync(ownFile)).toBe(false);
    expect(fs.existsSync(siblingFile)).toBe(true);

    // Global scope clean
    const fakeHome = createTempRoot("bhome");
    fs.mkdirSync(path.join(fakeHome, "runs", "run-01"), { recursive: true });
    fs.writeFileSync(path.join(fakeHome, "runs", "run-01", "cap.png"), "png");
    fs.writeFileSync(path.join(fakeHome, "config.yaml"), "schema: aquarium.repo-config/v1\n");

    const globalRes = runClean({
      version: "0.1.0",
      rawTarget: null,
      explicitScope: "global",
      olderThanSpec: null,
      all: true,
      dryRun: false,
      env: { ...process.env, BULGASARI_HOME: fakeHome },
    });
    expect(globalRes.scope).toBe("global");
    expect(globalRes.removed_count).toBe(1);
    expect(fs.existsSync(path.join(fakeHome, "runs", "run-01"))).toBe(false);
    expect(fs.existsSync(path.join(fakeHome, "config.yaml"))).toBe(true);
  });
});
