/**
 * Pure target URL validation, viewport parsing, environment manifest hashing,
 * and saved capture snapshot loader (`src/capture/target.ts`).
 */

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { BulgasariDomainError } from "../dna/errors.js";
import {
  type CapturedScene,
  type EnvironmentManifest,
  EnvInconclusiveError,
  type ViewportSpec,
} from "./types.js";

export function parseViewportSpec(
  raw: string | undefined,
  fallback: ViewportSpec = { width: 1440, height: 900 },
): ViewportSpec {
  if (!raw) return fallback;
  const match = /^(\d{2,5})x(\d{2,5})$/i.exec(raw.trim());
  if (!match) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `Invalid viewport ${JSON.stringify(raw)} (expected <width>x<height>, e.g. 1440x900)`,
    );
  }
  const width = Number.parseInt(match[1]!, 10);
  const height = Number.parseInt(match[2]!, 10);
  if (width < 200 || width > 7680 || height < 200 || height > 4320) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `Viewport ${width}x${height} is outside supported bounds`,
    );
  }
  return { width, height };
}

export function resolveCaptureTargetUrl(
  input: { htmlPath?: string | null; targetUrl?: string | null },
  cwd: string,
): { url: string; displaySource: string } {
  if (input.htmlPath && input.targetUrl) {
    throw new BulgasariDomainError("USAGE_ERROR", "Specify either --html or --target-url, not both");
  }
  if (input.htmlPath) {
    const abs = path.isAbsolute(input.htmlPath)
      ? input.htmlPath
      : path.resolve(cwd, input.htmlPath);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(abs);
    } catch {
      throw new EnvInconclusiveError(`Target HTML file not found: ${input.htmlPath}`);
    }
    if (st.isSymbolicLink()) {
      throw new BulgasariDomainError("SYMLINK_UNSAFE", `Target HTML file is a symlink: ${abs}`);
    }
    if (!st.isFile()) {
      throw new BulgasariDomainError("USAGE_ERROR", `Target HTML path is not a regular file: ${abs}`);
    }
    return { url: pathToFileURL(abs).toString(), displaySource: input.htmlPath };
  }

  if (input.targetUrl) {
    const trimmed = input.targetUrl.trim();
    if (trimmed.startsWith("file://")) {
      return { url: trimmed, displaySource: trimmed };
    }
    const localRe = /^ht{2}ps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i;
    if (!localRe.test(trimmed)) {
      throw new BulgasariDomainError(
        "USAGE_ERROR",
        `External remote URLs are forbidden in offline bulgasari (${trimmed}); use a local HTML file or localhost URL`,
      );
    }
    return { url: trimmed, displaySource: trimmed };
  }

  throw new BulgasariDomainError(
    "USAGE_ERROR",
    "Missing target source (pass --html, --target-url, or --spec)",
  );
}

export function computeEnvironmentManifestHash(
  fields: Omit<EnvironmentManifest, "manifest_sha256">,
): string {
  const canonical = JSON.stringify({
    browser_name: fields.browser_name,
    browser_version: fields.browser_version,
    platform: fields.platform,
    locale: fields.locale,
    reduced_motion: fields.reduced_motion,
    device_scale_factor: fields.device_scale_factor,
    viewport: fields.viewport,
    theme: fields.theme,
    ui_state: fields.ui_state,
    fonts_ready: fields.fonts_ready,
  });
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function loadCapturedSceneFromDir(captureDir: string): CapturedScene {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(captureDir);
  } catch {
    throw new BulgasariDomainError("USAGE_ERROR", `--capture path does not exist: ${captureDir}`);
  }
  if (st.isSymbolicLink()) {
    throw new BulgasariDomainError("SYMLINK_UNSAFE", `--capture path is a symlink: ${captureDir}`);
  }

  let snapPath = captureDir;
  if (st.isDirectory()) {
    const primary = path.join(captureDir, "dom-snapshot.json");
    if (fs.existsSync(primary)) {
      snapPath = primary;
    } else {
      const candidates = fs
        .readdirSync(captureDir)
        .filter((n) => n.endsWith(".dom.json"))
        .sort();
      if (candidates.length === 0) {
        throw new BulgasariDomainError(
          "USAGE_ERROR",
          `No dom-snapshot.json or *.dom.json found in ${captureDir}`,
        );
      }
      snapPath = path.join(captureDir, candidates[0]!);
    }
  }

  const parsed = JSON.parse(fs.readFileSync(snapPath, "utf8")) as CapturedScene;
  if (!parsed || !Array.isArray(parsed.nodes) || !parsed.viewport) {
    throw new BulgasariDomainError("SCHEMA_ERROR", `Invalid captured DOM scene JSON in ${snapPath}`);
  }
  return parsed;
}

const DARWIN_KOREAN_FONT_CANDIDATES = [
  "/System/Library/Fonts/AppleSDGothicNeo.ttc",
  "/Library/Fonts/PretendardVariable.ttf",
  "/System/Library/Fonts/Supplemental/AppleGothic.ttf",
] as const;

const DARWIN_LATIN_FONT_CANDIDATES = [
  "/System/Library/Fonts/SFNS.ttf",
  "/System/Library/Fonts/Helvetica.ttc",
  "/System/Library/Fonts/Supplemental/Arial.ttf",
] as const;

function realpathNative(p: string): string {
  const fn = (fs.realpathSync as typeof fs.realpathSync & { native?: typeof fs.realpathSync })
    .native;
  return fn ? fn(p) : fs.realpathSync(p);
}

function canonicalizeWithMissingTail(absPath: string): string {
  let cur = path.resolve(absPath);
  const tail: string[] = [];
  while (true) {
    try {
      const real = realpathNative(cur);
      return tail.length === 0 ? real : path.join(real, ...tail.reverse());
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw err;
      }
      const parent = path.dirname(cur);
      if (parent === cur) {
        return path.resolve(absPath);
      }
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}

function getSanitizedCaptureGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of [
    "GIT_DIR",
    "GIT_COMMON_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  ]) {
    delete env[key];
  }
  env.GIT_OPTIONAL_LOCKS = "0";
  return env;
}

export function assertReceiptOutDirSafe(
  outDir: string,
  cwd: string,
  repoRoot: string | null,
  plannedRelFiles?: readonly string[],
): string {
  const rawAbs = path.isAbsolute(outDir) ? path.normalize(outDir) : path.resolve(cwd, outDir);
  const canonOutDir = canonicalizeWithMissingTail(rawAbs);
  if (repoRoot === null) {
    return canonOutDir;
  }

  const relNative = path.relative(repoRoot, canonOutDir);
  const relPosix = relNative.split(path.sep).join("/");
  if (relPosix === ".." || relPosix.startsWith("../") || path.isAbsolute(relNative)) {
    return canonOutDir;
  }
  if (relPosix === "" || relPosix === ".git" || relPosix.startsWith(".git/")) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `--out-dir (${canonOutDir}) must resolve outside repository worktree (${repoRoot}) or inside a gitignored directory when TIDE-2 receipts are active`,
    );
  }

  const segments = relPosix.split("/").filter(Boolean);
  let walk = repoRoot;
  for (const seg of segments) {
    walk = path.join(walk, seg);
    try {
      const st = fs.lstatSync(walk);
      if (st.isSymbolicLink()) {
        throw new BulgasariDomainError(
          "SYMLINK_UNSAFE",
          `--out-dir path component inside repository is a symlink: ${walk}`,
        );
      }
    } catch (err) {
      if (err instanceof BulgasariDomainError) throw err;
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        break;
      }
      throw err;
    }
  }

  const gitEnv = getSanitizedCaptureGitEnv();
  const tracked = spawnSync("git", ["-C", repoRoot, "ls-files", "-z", "--", relPosix], {
    env: gitEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (tracked.status !== 0) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `Failed to verify Git tracking status for --out-dir (${canonOutDir})`,
    );
  }
  if (tracked.stdout && tracked.stdout.byteLength > 0) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `--out-dir (${canonOutDir}) contains tracked files inside repository worktree (${repoRoot}) and cannot be used when TIDE-2 receipts are active`,
    );
  }

  const filesToCheck =
    plannedRelFiles && plannedRelFiles.length > 0
      ? plannedRelFiles
      : ["__bulgasari_probe__.png", "__bulgasari_probe__.json"];
  for (const relFile of filesToCheck) {
    const res = spawnSync(
      "git",
      ["-C", repoRoot, "check-ignore", "-q", "--", `${relPosix}/${relFile}`],
      { env: gitEnv, stdio: ["ignore", "ignore", "ignore"] },
    );
    if (res.status !== 0) {
      throw new BulgasariDomainError(
        "USAGE_ERROR",
        `--out-dir (${canonOutDir}) must resolve outside repository worktree (${repoRoot}) or ignore output file '${relFile}' when TIDE-2 receipts are active`,
      );
    }
  }

  return canonOutDir;
}

const LINUX_KO_FONT_RE =
  /(?:noto.*(?:cjk|kr)|nanum|pretendard|applesdgothic|applegothic|malgun|unbatang|undotum|baekmuk|sourcehansa|spoqa|ibmplexsanskr)/i;
const FONT_EXT_RE = /\.(?:ttf|otf|ttc)$/i;

function scanLinuxFontStack(roots: readonly string[]): {
  koFont: string | null;
  latinFont: string | null;
} {
  let koFont: string | null = null;
  let latinFont: string | null = null;
  const walk = (dir: string, depth: number): void => {
    if (depth > 3 || (koFont && latinFont)) return;
    let entries: string[];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (koFont && latinFont) return;
      const full = path.join(dir, name);
      try {
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) {
          walk(full, depth + 1);
        } else if (st.isFile() && FONT_EXT_RE.test(name)) {
          if (LINUX_KO_FONT_RE.test(name)) {
            koFont = koFont ?? full;
          } else {
            latinFont = latinFont ?? full;
          }
        }
      } catch {
        // Ignore unreadable entry
      }
    }
  };
  for (const root of roots) {
    walk(root, 0);
  }
  return { koFont, latinFont };
}

export function checkHostFontStackReadiness(env: NodeJS.ProcessEnv = process.env): {
  ready: boolean;
  detail: string;
} {
  const override = env.BULGASARI_FONT_PATHS?.trim();
  if (override) {
    if (override === "__missing__") {
      return {
        ready: false,
        detail: "Host Korean/Latin font stack unavailable (BULGASARI_FONT_PATHS=__missing__)",
      };
    }
    const entries = override
      .split(path.delimiter)
      .map((item) => item.trim())
      .filter(Boolean);
    const matched = entries.find((item) => {
      try {
        return fs.existsSync(item);
      } catch {
        return false;
      }
    });
    if (matched) {
      return {
        ready: true,
        detail: `Configured font stack available (${path.basename(matched)})`,
      };
    }
    return {
      ready: false,
      detail: `Configured BULGASARI_FONT_PATHS entries not found (${override})`,
    };
  }

  if (process.platform === "darwin") {
    const koFont = DARWIN_KOREAN_FONT_CANDIDATES.find((candidate) => {
      try {
        return fs.existsSync(candidate);
      } catch {
        return false;
      }
    });
    const latinFont = DARWIN_LATIN_FONT_CANDIDATES.find((candidate) => {
      try {
        return fs.existsSync(candidate);
      } catch {
        return false;
      }
    });
    if (koFont && latinFont) {
      return {
        ready: true,
        detail: `System Korean/Latin font stack available (${path.basename(koFont)}, ${path.basename(latinFont)})`,
      };
    }
    const missingParts: string[] = [];
    if (!koFont) missingParts.push("Korean");
    if (!latinFont) missingParts.push("Latin");
    return {
      ready: false,
      detail: `System ${missingParts.join(" and ")} font stack could not be verified`,
    };
  }

  const { koFont, latinFont } = scanLinuxFontStack(["/usr/share/fonts", "/usr/local/share/fonts"]);
  if (koFont && latinFont) {
    return {
      ready: true,
      detail: `System Korean/Latin font stack available (${path.basename(koFont)}, ${path.basename(latinFont)})`,
    };
  }
  const missingParts: string[] = [];
  if (!koFont) missingParts.push("Korean");
  if (!latinFont) missingParts.push("Latin");
  return {
    ready: false,
    detail: `System ${missingParts.join(" and ")} font files could not be verified under /usr/share/fonts`,
  };
}
