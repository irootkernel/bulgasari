/**
 * TIDE v1.0 deterministic skill tree digest (`tide-tree-sha256/v1`).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { TideError } from "./errors.js";

export const PAIRED_SKILL_NAME = "use-bulgasari";
export const PAIRED_SKILL_RELATIVE_DIR = "skills/use-bulgasari";

/**
 * Build-embedded digest for `skills/use-bulgasari` so `version --contract --json` runs with zero filesystem access.
 * Verified for exact parity against the live `skills/use-bulgasari/` tree in unit and deploy suites.
 */
export let EMBEDDED_USE_BULGASARI_DIGEST =
  "tide-tree-sha256/v1:2d8eb6664a5222baf89704132d64f69744ce58174ff0e17b95f675199102a564";

export function setEmbeddedSkillDigestForTest(digest: string): void {
  EMBEDDED_USE_BULGASARI_DIGEST = digest;
}

interface SkillFileRecord {
  readonly relPathBytes: Buffer;
  readonly isExec: boolean;
  readonly size: bigint;
  readonly sha256Raw: Buffer;
}

function stripTrailingSlashesAndDots(rawPath: string): string {
  let current = rawPath;
  while (current.length > 1) {
    if (current.endsWith("/.")) {
      current = current.slice(0, -2);
      if (current === "") return "/";
    } else if (current.endsWith("/")) {
      current = current.slice(0, -1);
    } else {
      break;
    }
  }
  return current;
}

export function computeSkillTreeDigest(rawSkillRoot: string): string {
  if (!rawSkillRoot || rawSkillRoot.trim() === "") {
    throw new TideError("SKILL_TREE_UNSAFE", "Skill root path must not be empty");
  }

  const skillRoot = stripTrailingSlashesAndDots(rawSkillRoot);
  let rootStat: fs.Stats;
  try {
    rootStat = fs.lstatSync(skillRoot);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new TideError("SKILL_TREE_UNSAFE", `Cannot lstat skill root ${skillRoot}: ${msg}`);
  }

  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new TideError(
      "SKILL_TREE_UNSAFE",
      `Skill root ${skillRoot} must be a regular directory (not a symlink or file)`,
    );
  }

  const records: SkillFileRecord[] = [];

  const walk = (absDir: string, relPrefix: string): void => {
    const entries = fs.readdirSync(absDir);
    for (const name of entries) {
      const fullPath = path.join(absDir, name);
      const relPosix = relPrefix ? `${relPrefix}/${name}` : name;
      let st: fs.Stats;
      try {
        st = fs.lstatSync(fullPath);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new TideError("SKILL_TREE_UNSAFE", `Cannot lstat ${fullPath}: ${msg}`);
      }

      if (st.isSymbolicLink()) {
        throw new TideError("SKILL_TREE_UNSAFE", `Symlink forbidden inside skill tree: ${relPosix}`);
      }
      if (st.isDirectory()) {
        // Directories (even if named .DS_Store) are traversed; empty dirs emit no record.
        walk(fullPath, relPosix);
        continue;
      }
      if (!st.isFile()) {
        throw new TideError(
          "SKILL_TREE_UNSAFE",
          `Non-regular file entry forbidden inside skill tree: ${relPosix}`,
        );
      }
      if (name === ".DS_Store") {
        continue;
      }

      const content = fs.readFileSync(fullPath);
      const sha256Raw = crypto.createHash("sha256").update(content).digest();
      const isExec = (st.mode & 0o111) !== 0;
      records.push({
        relPathBytes: Buffer.from(relPosix, "utf8"),
        isExec,
        size: BigInt(content.byteLength),
        sha256Raw,
      });
    }
  };

  walk(skillRoot, "");

  records.sort((a, b) => Buffer.compare(a.relPathBytes, b.relPathBytes));

  const hasher = crypto.createHash("sha256");
  hasher.update(Buffer.from("tide-tree-sha256/v1\0", "ascii"));

  for (const rec of records) {
    const pathLenBuf = Buffer.alloc(8);
    pathLenBuf.writeBigUInt64BE(BigInt(rec.relPathBytes.byteLength), 0);
    const execBuf = Buffer.from([rec.isExec ? 1 : 0]);
    const sizeBuf = Buffer.alloc(8);
    sizeBuf.writeBigUInt64BE(rec.size, 0);

    hasher.update(pathLenBuf);
    hasher.update(rec.relPathBytes);
    hasher.update(execBuf);
    hasher.update(sizeBuf);
    hasher.update(rec.sha256Raw);
  }

  return `tide-tree-sha256/v1:${hasher.digest("hex")}`;
}
