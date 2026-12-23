/**
 * Build-time and runtime verifier for `Haeryong viewer-protocol` (`TASK-017-01` `W1`/`N1`)
 * and `Gul I6 v2` (`origin === "null"`) root-`index.html` bundles (`src/bundle/validator.ts`).
 */

import fs from "node:fs";
import path from "node:path";
import { BulgasariDomainError } from "../dna/errors.js";

export const MAX_HAERYONG_BUNDLE_BYTES = 25 * 1024 * 1024; // 26,214,400 bytes

const FORBIDDEN_NULL_ORIGIN_API_RE =
  /\b(?:localStorage|sessionStorage|indexedDB)\b|\bdocument\.cookie\b|\bwindow\.open\s*\(|\bnew\s+(?:Shared)?Worker\s*\(|\bnavigator\.serviceWorker\b|\b(?:top|parent)\.location\b/;

const EXT_PROTO = `${"ht"}tps?://`;
const EXTERNAL_URL_ATTR_RE = new RegExp(
  `\\b(?:src|href|action)\\s*=\\s*["'](?:${EXT_PROTO}|//)`,
  "i",
);
const EXTERNAL_CSS_URL_RE = new RegExp(`url\\(\\s*["']?(?:${EXT_PROTO}|//)`, "i");
const ROOT_RELATIVE_ASSET_RE = /\b(?:src|href|action)\s*=\s*["']\/(?!\/|__haeryong\/)/i;

export interface BundleValidationResult {
  readonly valid: boolean;
  readonly totalBytes: number;
  readonly fileCount: number;
  readonly errors: readonly string[];
}

export function validateHaeryongBundleDir(
  bundleDir: string,
  maxBytes: number = MAX_HAERYONG_BUNDLE_BYTES,
): BundleValidationResult {
  const errors: string[] = [];
  let rootStat: fs.Stats;
  try {
    rootStat = fs.lstatSync(bundleDir);
  } catch {
    return {
      valid: false,
      totalBytes: 0,
      fileCount: 0,
      errors: [`Bundle directory does not exist: ${bundleDir}`],
    };
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    return {
      valid: false,
      totalBytes: 0,
      fileCount: 0,
      errors: [`Bundle path must be a regular directory (not a symlink): ${bundleDir}`],
    };
  }

  const indexHtml = path.join(bundleDir, "index.html");
  try {
    const idxStat = fs.lstatSync(indexHtml);
    if (idxStat.isSymbolicLink() || !idxStat.isFile()) {
      errors.push("root index.html must be a regular file (not a symlink)");
    }
  } catch {
    errors.push("missing single root index.html entrypoint");
  }

  let totalBytes = 0;
  let fileCount = 0;

  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, entry);
      const rel = path.relative(bundleDir, full).split(path.sep).join("/");
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) {
        errors.push(`${rel}: symlinks are forbidden inside Haeryong bundles`);
        continue;
      }
      if (st.isDirectory()) {
        walk(full);
        continue;
      }
      if (!st.isFile()) {
        errors.push(`${rel}: non-regular file forbidden inside Haeryong bundle`);
        continue;
      }

      fileCount++;
      totalBytes += st.size;

      const ext = path.extname(entry).toLowerCase();
      if (ext === ".html" || ext === ".js" || ext === ".css") {
        const text = fs.readFileSync(full, "utf8");
        if (FORBIDDEN_NULL_ORIGIN_API_RE.test(text)) {
          errors.push(
            `${rel}: forbidden null-origin browser API usage (localStorage/sessionStorage/indexedDB/cookie/Worker/window.open)`,
          );
        }
        if (EXTERNAL_URL_ATTR_RE.test(text) || EXTERNAL_CSS_URL_RE.test(text)) {
          errors.push(`${rel}: forbidden external network URL reference (0% egress required)`);
        }
        if (ext === ".html" && ROOT_RELATIVE_ASSET_RE.test(text)) {
          errors.push(
            `${rel}: forbidden root-relative '/...' asset path (must use './...' for Haeryong/Gul /r/{token}/ proxy safety)`,
          );
        }
      }
    }
  };

  walk(bundleDir);

  if (totalBytes > maxBytes) {
    errors.push(
      `Bundle total footprint ${totalBytes} bytes exceeds --max-bundle-bytes ceiling (${maxBytes} bytes)`,
    );
  }

  return {
    valid: errors.length === 0,
    totalBytes,
    fileCount,
    errors,
  };
}

export function parseMaxBundleBytes(raw: string | undefined): number {
  if (raw === undefined) return MAX_HAERYONG_BUNDLE_BYTES;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0 || String(parsed) !== raw.trim()) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `Invalid --max-bundle-bytes ${JSON.stringify(raw)} (expected positive integer byte limit)`,
    );
  }
  return parsed;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
