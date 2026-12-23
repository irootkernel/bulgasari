/**
 * Atomic `lstatSync` (`0700`) + `fs.linkSync` (`0600`) no-clobber TIDE-2 sidecar publisher (`src/tide/sidecar.ts`).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { TideError } from "./errors.js";
import { safeRealpath } from "./paths.js";

const OS_ROOT_SYMLINKS = new Set(["/tmp", "/var", "/etc"]);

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
    throw new TideError(
      "INVALID_USAGE",
      `--receipt-file must name a file, not a directory: ${rawReceiptDest}`,
    );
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
          checkStartIdx = i;
          break;
        }
      } else {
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

  const inWorktree = realDest === canonicalRoot || realDest.startsWith(`${canonicalRoot}/`);
  const inGitDir = realDest === gitDirAbs || realDest.startsWith(`${gitDirAbs}/`);
  if (inWorktree && !inGitDir) {
    throw new TideError(
      "RECEIPT_WRITE_FAILED",
      `Receipt destination ${rawReceiptDest} lies inside tracked worktree ${canonicalRoot} (must be under <git-path>/tide/receipts/ or outside the repository)`,
    );
  }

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
