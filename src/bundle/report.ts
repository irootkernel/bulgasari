/**
 * `bulgasari report`: Compiles an interactive Before/After + Designer X-Ray `Haeryong` `result_report`
 * root-`index.html` bundle (`bulgasari.report/v1`, `origin === "null"` safe) (`src/bundle/report.ts`).
 */

import fs from "node:fs";
import path from "node:path";
import type { BulgasariCritiqueV1, XrayFinding } from "../critique/types.js";
import { BulgasariDomainError } from "../dna/errors.js";
import {
  allocateUniqueSafeStem,
  type BulgasariGoldenCompareV1,
  type BulgasariGoldenProposeV1,
} from "../golden/index.js";
import {
  type ComparisonPairView,
  REPORT_CSS,
  REPORT_JS,
  renderReportViewerHtml,
} from "./report_template.js";
import { MAX_HAERYONG_BUNDLE_BYTES, validateHaeryongBundleDir } from "./validator.js";

export interface BulgasariReportV1 {
  readonly schema: "bulgasari.report/v1";
  readonly source_schema: string;
  readonly bundle_dir: string;
  readonly entrypoint: "./index.html";
  readonly total_bytes: number;
  readonly max_bundle_bytes: number;
  readonly verdict: "pass" | "fail" | "blocked" | "proposal";
  readonly finding_count: number;
  readonly comparison_count: number;
}

function resolveRegularReportImage(
  rawPath: string,
  searchRoots: readonly string[],
  label: string,
): string {
  const candidates = path.isAbsolute(rawPath)
    ? [rawPath]
    : searchRoots.map((root) => path.resolve(root, rawPath));

  for (const candidate of candidates) {
    let st: fs.Stats;
    try {
      st = fs.lstatSync(candidate);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        continue;
      }
      throw err;
    }
    if (st.isSymbolicLink()) {
      throw new BulgasariDomainError("SYMLINK_UNSAFE", `${label} is a symlink: ${candidate}`);
    }
    if (!st.isFile()) {
      throw new BulgasariDomainError("USAGE_ERROR", `${label} is not a regular file: ${candidate}`);
    }
    return candidate;
  }

  throw new BulgasariDomainError("USAGE_ERROR", `${label} not found: ${rawPath}`);
}

export async function runReportBundle(options: {
  readonly fromJsonPath: string;
  readonly bundleDir: string;
  readonly maxBundleBytes?: number;
  readonly cwd: string;
  readonly repoRoot: string | null;
}): Promise<BulgasariReportV1> {
  const baseDir = options.repoRoot ?? options.cwd;
  const maxBytes = options.maxBundleBytes ?? MAX_HAERYONG_BUNDLE_BYTES;

  const absFrom = path.isAbsolute(options.fromJsonPath)
    ? options.fromJsonPath
    : path.resolve(baseDir, options.fromJsonPath);
  let st: fs.Stats;
  try {
    st = fs.lstatSync(absFrom);
  } catch {
    throw new BulgasariDomainError("USAGE_ERROR", `--from JSON file not found: ${options.fromJsonPath}`);
  }
  if (st.isSymbolicLink()) {
    throw new BulgasariDomainError("SYMLINK_UNSAFE", `--from JSON file is a symlink: ${absFrom}`);
  }

  let inputDoc: Record<string, unknown>;
  try {
    inputDoc = JSON.parse(fs.readFileSync(absFrom, "utf8")) as Record<string, unknown>;
  } catch (err) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `Failed to parse --from JSON (${options.fromJsonPath}): ${(err as Error).message}`,
    );
  }

  const sourceSchema = typeof inputDoc.schema === "string" ? inputDoc.schema : "unknown";
  const resolvedBundleDir = path.isAbsolute(options.bundleDir)
    ? options.bundleDir
    : path.resolve(options.cwd, options.bundleDir);

  fs.mkdirSync(path.join(resolvedBundleDir, "assets"), { recursive: true });
  fs.mkdirSync(path.join(resolvedBundleDir, "captures"), { recursive: true });

  let verdict: "pass" | "fail" | "blocked" | "proposal" = "pass";
  const findings: XrayFinding[] = [];
  const comparisons: ComparisonPairView[] = [];

  if (sourceSchema === "bulgasari.critique/v1") {
    const crit = inputDoc as unknown as BulgasariCritiqueV1;
    verdict = crit.verdict;
    findings.push(...crit.findings);
  } else if (sourceSchema === "bulgasari.golden-compare/v1") {
    const gcmp = inputDoc as unknown as BulgasariGoldenCompareV1;
    verdict = gcmp.verdict;
    const fromDir = path.dirname(absFrom);
    const usedCompareStems = new Set<string>();
    for (const item of gcmp.results) {
      if (item.status === "missing") continue;
      const safeId = allocateUniqueSafeStem(item.id, usedCompareStems);
      const goldenAbs = resolveRegularReportImage(
        item.golden_path,
        [baseDir, fromDir],
        `Golden baseline image for '${item.id}'`,
      );
      if (typeof item.candidate_png_path !== "string" || item.candidate_png_path.trim().length === 0) {
        throw new BulgasariDomainError(
          "USAGE_ERROR",
          `bulgasari.golden-compare/v1 item '${item.id}' is missing candidate_png_path; re-run 'bulgasari golden compare --out-dir <dir> --json' (or 'bulgasari golden propose --out-dir <dir>') so Before/After bundles preserve distinct baseline and candidate PNGs`,
        );
      }
      const candidateAbs = resolveRegularReportImage(
        item.candidate_png_path,
        [fromDir, baseDir],
        `Candidate image for '${item.id}'`,
      );
      const beforeName = `${safeId}-before.png`;
      const afterName = `${safeId}-after.png`;
      fs.copyFileSync(goldenAbs, path.join(resolvedBundleDir, "captures", beforeName));
      fs.copyFileSync(candidateAbs, path.join(resolvedBundleDir, "captures", afterName));

      let diffRel: string | null = null;
      if (typeof item.diff_png_path === "string" && item.diff_png_path.trim().length > 0) {
        const diffAbs = resolveRegularReportImage(
          item.diff_png_path,
          [fromDir, baseDir],
          `Diff image for '${item.id}'`,
        );
        const diffName = `${safeId}-diff.png`;
        fs.copyFileSync(diffAbs, path.join(resolvedBundleDir, "captures", diffName));
        diffRel = `./captures/${diffName}`;
      }

      comparisons.push({
        id: safeId,
        label: `${item.id} (${item.status.toUpperCase()}, diff_ratio=${item.diff_ratio})`,
        beforeRel: `./captures/${beforeName}`,
        afterRel: `./captures/${afterName}`,
        diffRel,
        diffRatio: item.diff_ratio,
      });
    }
  } else if (sourceSchema === "bulgasari.golden-propose/v1") {
    const prop = inputDoc as unknown as BulgasariGoldenProposeV1;
    verdict = "proposal";
    const usedCompareStems = new Set<string>();
    for (const p of prop.proposals) {
      const safeId = allocateUniqueSafeStem(p.id, usedCompareStems);
      let afterRel = "";
      if (fs.existsSync(p.candidate_png_path)) {
        const afterName = `${safeId}-after.png`;
        fs.copyFileSync(p.candidate_png_path, path.join(resolvedBundleDir, "captures", afterName));
        afterRel = `./captures/${afterName}`;
      }
      let beforeRel: string | null = null;
      const stagedBase = path.join(path.dirname(p.candidate_png_path), `${safeId}.baseline.png`);
      const repoBase = path.resolve(baseDir, p.target_golden_rel_path);
      const baseSource = fs.existsSync(stagedBase)
        ? stagedBase
        : fs.existsSync(repoBase)
          ? repoBase
          : null;
      if (baseSource) {
        const beforeName = `${safeId}-before.png`;
        fs.copyFileSync(baseSource, path.join(resolvedBundleDir, "captures", beforeName));
        beforeRel = `./captures/${beforeName}`;
      }
      let diffRel: string | null = null;
      if (p.diff_png_path && fs.existsSync(p.diff_png_path)) {
        const diffName = `${safeId}-diff.png`;
        fs.copyFileSync(p.diff_png_path, path.join(resolvedBundleDir, "captures", diffName));
        diffRel = `./captures/${diffName}`;
      }
      if (afterRel) {
        comparisons.push({
          id: safeId,
          label: `${p.id} -> ${p.target_golden_rel_path}`,
          beforeRel,
          afterRel,
          diffRel,
          diffRatio: p.diff_ratio,
        });
      }
    }
  } else {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `Unsupported --from JSON schema ${JSON.stringify(sourceSchema)} (expected bulgasari.critique/v1, bulgasari.golden-compare/v1, or bulgasari.golden-propose/v1)`,
    );
  }

  fs.writeFileSync(path.join(resolvedBundleDir, "assets", "report.css"), REPORT_CSS, "utf8");
  fs.writeFileSync(path.join(resolvedBundleDir, "assets", "report.js"), REPORT_JS, "utf8");
  fs.writeFileSync(
    path.join(resolvedBundleDir, "index.html"),
    renderReportViewerHtml({ verdict, comparisons, findings }),
    "utf8",
  );

  const validation = validateHaeryongBundleDir(resolvedBundleDir, maxBytes);
  if (!validation.valid) {
    throw new BulgasariDomainError(
      "LIMIT_EXCEEDED",
      `Generated Haeryong report bundle failed protocol checks: ${validation.errors.join("; ")}`,
    );
  }

  return {
    schema: "bulgasari.report/v1",
    source_schema: sourceSchema,
    bundle_dir: resolvedBundleDir,
    entrypoint: "./index.html",
    total_bytes: validation.totalBytes,
    max_bundle_bytes: maxBytes,
    verdict,
    finding_count: findings.length,
    comparison_count: comparisons.length,
  };
}
