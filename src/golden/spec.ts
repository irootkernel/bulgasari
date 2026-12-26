/**
 * Golden baseline discovery, YAML spec loader, and `Concept Frame != Golden` staging path guard (`src/golden/spec.ts`).
 */

import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { parseViewportSpec, type ViewportSpec } from "../capture/index.js";
import { BulgasariDomainError } from "../dna/errors.js";

export const GOLDEN_APPROVAL_TRAILER = "Aquarium-Golden-Approval";

export interface GoldenSpecEntry {
  readonly id: string;
  readonly html?: string;
  readonly url?: string;
  readonly golden: string;
  readonly viewport?: string | ViewportSpec;
  readonly theme?: "light" | "dark";
  readonly state?: string;
}

export interface GoldenYamlSpec {
  readonly threshold?: number;
  readonly entries?: readonly GoldenSpecEntry[];
}

export function normalizeGoldenViewport(v: string | ViewportSpec | undefined): ViewportSpec {
  if (!v) return { width: 1440, height: 900 };
  if (typeof v === "string") return parseViewportSpec(v);
  return { width: v.width, height: v.height };
}

export function discoverGoldensUnderDesign(baseDir: string): GoldenSpecEntry[] {
  const designDir = path.join(baseDir, "design");
  let st: fs.Stats;
  try {
    st = fs.lstatSync(designDir);
  } catch {
    return [];
  }
  if (st.isSymbolicLink() || !st.isDirectory()) {
    return [];
  }

  const defaultSpecPath = path.join(designDir, "golden.yaml");
  if (fs.existsSync(defaultSpecPath) && !fs.lstatSync(defaultSpecPath).isSymbolicLink()) {
    const parsed = YAML.parse(fs.readFileSync(defaultSpecPath, "utf8")) as GoldenYamlSpec;
    if (parsed && Array.isArray(parsed.entries)) {
      return parsed.entries.map((e) => ({
        ...e,
        ...(e.html ? { html: path.resolve(designDir, e.html) } : {}),
        golden: path.resolve(designDir, e.golden),
      }));
    }
  }

  const discovered: GoldenSpecEntry[] = [];
  const walk = (dir: string): void => {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const entryStat = fs.lstatSync(full);
      if (entryStat.isSymbolicLink()) continue;
      if (entryStat.isDirectory()) {
        walk(full);
        continue;
      }
      const relFromDesign = path.relative(designDir, full).split(path.sep);
      if (relFromDesign.includes("goldens") && name.toLowerCase().endsWith(".png")) {
        const stem = name.slice(0, -4);
        const siblingHtmlCandidates = [
          path.join(path.dirname(path.dirname(full)), `${stem}.html`),
          path.join(designDir, "fixtures", `${stem}.html`),
          path.join(designDir, `${stem}.html`),
        ];
        const matchedHtml = siblingHtmlCandidates.find((p) => fs.existsSync(p));
        discovered.push({
          id: stem,
          ...(matchedHtml ? { html: matchedHtml } : {}),
          golden: full,
        });
      }
    }
  };
  walk(designDir);
  return discovered;
}

export function loadGoldenEntries(
  specPath: string | null,
  baseDir: string,
): { entries: GoldenSpecEntry[]; specThreshold: number | null } {
  if (specPath !== null) {
    const absSpec = path.isAbsolute(specPath) ? specPath : path.resolve(baseDir, specPath);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(absSpec);
    } catch {
      throw new BulgasariDomainError("USAGE_ERROR", `Golden spec file not found: ${specPath}`);
    }
    if (st.isSymbolicLink()) {
      throw new BulgasariDomainError("SYMLINK_UNSAFE", `Golden spec file is a symlink: ${absSpec}`);
    }
    const specDir = path.dirname(absSpec);
    const parsed = YAML.parse(fs.readFileSync(absSpec, "utf8")) as GoldenYamlSpec;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.entries)) {
      throw new BulgasariDomainError(
        "USAGE_ERROR",
        `Invalid golden spec ${specPath}: expected 'entries' list`,
      );
    }
    const resolvedEntries = parsed.entries.map((e) => ({
      ...e,
      ...(e.html ? { html: path.resolve(specDir, e.html) } : {}),
      golden: path.resolve(specDir, e.golden),
    }));
    return {
      entries: resolvedEntries,
      specThreshold: typeof parsed.threshold === "number" ? parsed.threshold : null,
    };
  }

  return {
    entries: discoverGoldensUnderDesign(baseDir),
    specThreshold: null,
  };
}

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

export function assertPathNotSymlink(filePath: string, label: string): void {
  try {
    if (fs.lstatSync(filePath).isSymbolicLink()) {
      throw new BulgasariDomainError("SYMLINK_UNSAFE", `${label} is a symlink: ${filePath}`);
    }
  } catch (err) {
    if (err instanceof BulgasariDomainError) throw err;
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw err;
    }
  }
}

export function allocateUniqueSafeStem(rawId: string, used: Set<string>): string {
  const base = rawId.replace(/[^A-Za-z0-9._-]/g, "_") || "item";
  const baseKey = base.toLowerCase();
  if (!used.has(baseKey)) {
    used.add(baseKey);
    return base;
  }
  let suffix = 2;
  while (used.has(`${baseKey}-${suffix}`)) {
    suffix++;
  }
  used.add(`${baseKey}-${suffix}`);
  return `${base}-${suffix}`;
}

export function assertStagingDirOutsideGoldens(rawOutDir: string, cwd: string): string {
  const abs = path.isAbsolute(rawOutDir) ? path.resolve(rawOutDir) : path.resolve(cwd, rawOutDir);
  const rawSegments = abs.split(path.sep).map((s) => s.toLowerCase());
  const canonAbs = canonicalizeWithMissingTail(abs);
  const canonSegments = canonAbs.split(path.sep).map((s) => s.toLowerCase());
  if (rawSegments.includes("goldens") || canonSegments.includes("goldens")) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `bulgasari golden propose refuses to write inside '**/goldens/**' (${rawOutDir}); stage proposals in an external or non-golden staging directory and promote only with Master's ${GOLDEN_APPROVAL_TRAILER} approval`,
    );
  }
  assertPathNotSymlink(abs, "--out-dir");
  return canonAbs;
}
