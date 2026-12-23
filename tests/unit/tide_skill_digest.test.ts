import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  computeSkillTreeDigest,
  EMBEDDED_USE_BULGASARI_DIGEST,
  TideError,
} from "../../src/tide/index.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const EXAMPLE_SKILL_MD = "# Example\n\nUse this skill to run the example.\n";

describe("tide-tree-sha256/v1 official golden vectors and use-bulgasari parity", () => {
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `bulgasari-skill-${prefix}-`));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("matches golden vector 1: root-without-files", () => {
    const root = makeTempDir("empty");
    expect(computeSkillTreeDigest(root)).toBe(
      "tide-tree-sha256/v1:f5b72e52f775da190b9688ecf3521394bd1181907b8685ac7252cb33b59ac7f2",
    );
    expect(computeSkillTreeDigest(`${root}/`)).toBe(
      "tide-tree-sha256/v1:f5b72e52f775da190b9688ecf3521394bd1181907b8685ac7252cb33b59ac7f2",
    );
    expect(computeSkillTreeDigest(`${root}/.`)).toBe(
      "tide-tree-sha256/v1:f5b72e52f775da190b9688ecf3521394bd1181907b8685ac7252cb33b59ac7f2",
    );
  });

  it("matches golden vector 2: empty-directories-ignored", () => {
    const root = makeTempDir("empty-dirs");
    fs.writeFileSync(path.join(root, "SKILL.md"), EXAMPLE_SKILL_MD, { mode: 0o644 });
    fs.chmodSync(path.join(root, "SKILL.md"), 0o644);
    fs.mkdirSync(path.join(root, "empty"), { recursive: true });
    fs.mkdirSync(path.join(root, "outer", "inner"), { recursive: true });
    expect(computeSkillTreeDigest(root)).toBe(
      "tide-tree-sha256/v1:a40ee5d9d7cfdcb00ef9cbf8b900b38383c04f122e06ab8c07c6b597372bb748",
    );
  });

  it("matches golden vector 3: ds-store-files-ignored", () => {
    const root = makeTempDir("ds-store");
    fs.writeFileSync(path.join(root, "SKILL.md"), EXAMPLE_SKILL_MD, { mode: 0o644 });
    fs.chmodSync(path.join(root, "SKILL.md"), 0o644);
    fs.writeFileSync(path.join(root, ".DS_Store"), "finder-metadata", { mode: 0o644 });
    fs.mkdirSync(path.join(root, "references"), { recursive: true });
    fs.writeFileSync(path.join(root, "references", "notes.md"), "Example.\n", { mode: 0o644 });
    fs.chmodSync(path.join(root, "references", "notes.md"), 0o644);
    fs.writeFileSync(path.join(root, "references", ".DS_Store"), "nested-ds-store", { mode: 0o644 });
    expect(computeSkillTreeDigest(root)).toBe(
      "tide-tree-sha256/v1:da11f0b929c47c10a2b5bfd626f7ddc90dc0ae7dd9463f7caadd3447a5d8b836",
    );
  });

  it("matches golden vector 4: executable", () => {
    const root = makeTempDir("exec");
    fs.writeFileSync(path.join(root, "SKILL.md"), EXAMPLE_SKILL_MD, { mode: 0o644 });
    fs.chmodSync(path.join(root, "SKILL.md"), 0o644);
    fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
    // 23-byte executable script matching sha256 97b29a636d7ddf7bf3567ae4d48c0f2a9b03943fd808b6efbf74f1dd3db131b7
    const scriptContent = "#!/bin/sh\necho example\n";
    expect(Buffer.byteLength(scriptContent, "utf8")).toBe(23);
    const scriptPath = path.join(root, "scripts", "run.sh");
    fs.writeFileSync(scriptPath, scriptContent, { mode: 0o755 });
    fs.chmodSync(scriptPath, 0o755);
    expect(computeSkillTreeDigest(root)).toBe(
      "tide-tree-sha256/v1:0e513b7f3e8a84bc19a019ee2edd759f7fb965a840a30d5ec2f2d4715f0f5109",
    );
  });

  it("fails closed with SKILL_TREE_UNSAFE on symlinked roots or symlinked entries (even named .DS_Store)", () => {
    const root = makeTempDir("unsafe");
    fs.writeFileSync(path.join(root, "SKILL.md"), EXAMPLE_SKILL_MD);
    fs.symlinkSync(path.join(root, "SKILL.md"), path.join(root, ".DS_Store"));

    expect(() => computeSkillTreeDigest(root)).toThrowError(TideError);
    try {
      computeSkillTreeDigest(root);
    } catch (err) {
      expect((err as TideError).code).toBe("SKILL_TREE_UNSAFE");
    }

    const realRoot = makeTempDir("real-root");
    fs.writeFileSync(path.join(realRoot, "SKILL.md"), EXAMPLE_SKILL_MD);
    const linkParent = makeTempDir("link-parent");
    const symRoot = path.join(linkParent, "sym-skill");
    fs.symlinkSync(realRoot, symRoot);
    expect(() => computeSkillTreeDigest(symRoot)).toThrowError(TideError);
  });

  it("verifies exact parity between skills/use-bulgasari and EMBEDDED_USE_BULGASARI_DIGEST", () => {
    const liveSkillDir = path.join(REPO_ROOT, "skills", "use-bulgasari");
    const liveDigest = computeSkillTreeDigest(liveSkillDir);
    expect(liveDigest).toBe(EMBEDDED_USE_BULGASARI_DIGEST);

    const skillMdSize = fs.statSync(path.join(liveSkillDir, "SKILL.md")).size;
    expect(skillMdSize).toBeLessThan(10_000);
  });
});
