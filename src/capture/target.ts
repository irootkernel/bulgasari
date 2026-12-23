/**
 * Pure target URL validation, viewport parsing, environment manifest hashing,
 * and saved capture snapshot loader (`src/capture/target.ts`).
 */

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
