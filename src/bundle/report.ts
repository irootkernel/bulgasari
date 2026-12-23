/**
 * `bulgasari report`: Compiles an interactive Before/After + Designer X-Ray `Haeryong` `result_report`
 * root-`index.html` bundle (`bulgasari.report/v1`, `origin === "null"` safe).
 */

import fs from "node:fs";
import path from "node:path";
import type { BulgasariCritiqueV1, XrayFinding } from "../critique/index.js";
import type { BulgasariGoldenCompareV1, BulgasariGoldenProposeV1 } from "../golden/index.js";
import { TideError } from "../tide/errors.js";
import {
  escapeHtml,
  MAX_HAERYONG_BUNDLE_BYTES,
  validateHaeryongBundleDir,
} from "./validator.js";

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

const REPORT_CSS = `:root {
  color-scheme: dark;
  --bg-canvas: #0f1218;
  --bg-card1: #171c26;
  --bg-card2: #202736;
  --border-subtle: #2c3548;
  --text-primary: #f1f5fb;
  --text-muted: #a6b2c8;
  --accent: #0d9488;
  --pass: #10b981;
  --warn: #f59e0b;
  --fail: #ef4444;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 24px;
  background: var(--bg-canvas);
  color: var(--text-primary);
  font-family: "Pretendard", "Inter", system-ui, -apple-system, sans-serif;
  font-size: 14px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
  word-break: keep-all;
}
header.report-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 20px;
  background: var(--bg-card1);
  border: 1px solid var(--border-subtle);
  border-radius: 16px;
  margin-bottom: 24px;
}
h1.report-title { margin: 0; font-size: 20px; }
.section-block {
  background: var(--bg-card1);
  border: 1px solid var(--border-subtle);
  border-radius: 16px;
  padding: 20px;
  margin-bottom: 24px;
}
.section-title { margin: 0 0 16px 0; font-size: 16px; }
.compare-card {
  background: var(--bg-card2);
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  padding: 16px;
  margin-bottom: 16px;
}
.compare-stage {
  position: relative;
  overflow: hidden;
  border-radius: 8px;
  border: 1px solid var(--border-subtle);
  max-width: 960px;
}
.compare-stage img {
  display: block;
  width: 100%;
  height: auto;
}
.compare-after-clip {
  position: absolute;
  inset: 0;
  overflow: hidden;
  width: 50%;
  border-right: 2px solid var(--accent);
}
.slider-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
}
input.ba-slider {
  flex: 1;
  accent-color: var(--accent);
}
.findings-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
article.finding-card {
  background: var(--bg-card2);
  border: 1px solid var(--border-subtle);
  border-left: 4px solid var(--warn);
  border-radius: 10px;
  padding: 12px 16px;
}
article.finding-card[data-severity="blocking"] {
  border-left-color: var(--fail);
}
.finding-meta {
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 4px;
}
.badge {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 700;
}
.badge-pass { background: rgba(16, 185, 129, 0.2); color: #6ee7b7; }
.badge-fail { background: rgba(239, 68, 68, 0.2); color: #fca5a5; }
`;

const REPORT_JS = `(function () {
  var memSlider = 50;

  function readHash() {
    var raw = (window.location.hash || "").replace(/^#/, "");
    if (!raw) return;
    var parts = raw.split("&");
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split("=");
      if (kv[0] === "slider") {
        var n = parseInt(kv[1] || "50", 10);
        if (!isNaN(n) && n >= 0 && n <= 100) memSlider = n;
      }
    }
  }

  function applySlider() {
    var sliders = document.querySelectorAll("input.ba-slider");
    for (var i = 0; i < sliders.length; i++) {
      sliders[i].value = String(memSlider);
    }
    var clips = document.querySelectorAll(".compare-after-clip");
    for (var j = 0; j < clips.length; j++) {
      clips[j].style.width = memSlider + "%";
    }
    var labels = document.querySelectorAll(".slider-pct");
    for (var k = 0; k < labels.length; k++) {
      labels[k].textContent = memSlider + "%";
    }
  }

  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (t && t.classList && t.classList.contains("ba-slider")) {
      var n = parseInt(t.value || "50", 10);
      if (!isNaN(n)) {
        memSlider = Math.max(0, Math.min(100, n));
        window.location.hash = "#slider=" + memSlider;
        applySlider();
      }
    }
  });

  window.addEventListener("hashchange", function () {
    readHash();
    applySlider();
  });

  readHash();
  applySlider();
})();
`;

interface ComparisonPairView {
  readonly id: string;
  readonly label: string;
  readonly beforeRel: string | null;
  readonly afterRel: string;
  readonly diffRel: string | null;
  readonly diffRatio: number | null;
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
    throw new TideError("INVALID_USAGE", `--from JSON file not found: ${options.fromJsonPath}`);
  }
  if (st.isSymbolicLink()) {
    throw new TideError("REPOSITORY_SYMLINKED", `--from JSON file is a symlink: ${absFrom}`);
  }

  let inputDoc: Record<string, unknown>;
  try {
    inputDoc = JSON.parse(fs.readFileSync(absFrom, "utf8")) as Record<string, unknown>;
  } catch (err) {
    throw new TideError(
      "INVALID_USAGE",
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
    for (const item of gcmp.results) {
      const goldenAbs = path.resolve(baseDir, item.golden_path);
      if (fs.existsSync(goldenAbs) && fs.lstatSync(goldenAbs).isFile()) {
        const safeId = item.id.replace(/[^A-Za-z0-9._-]/g, "_");
        const destName = `${safeId}-baseline.png`;
        fs.copyFileSync(goldenAbs, path.join(resolvedBundleDir, "captures", destName));
        comparisons.push({
          id: safeId,
          label: `${item.id} (${item.status.toUpperCase()}, diff_ratio=${item.diff_ratio})`,
          beforeRel: `./captures/${destName}`,
          afterRel: `./captures/${destName}`,
          diffRel: null,
          diffRatio: item.diff_ratio,
        });
      }
    }
  } else if (sourceSchema === "bulgasari.golden-propose/v1") {
    const prop = inputDoc as unknown as BulgasariGoldenProposeV1;
    verdict = "proposal";
    for (const p of prop.proposals) {
      const safeId = p.id.replace(/[^A-Za-z0-9._-]/g, "_");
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
    throw new TideError(
      "INVALID_USAGE",
      `Unsupported --from JSON schema ${JSON.stringify(sourceSchema)} (expected bulgasari.critique/v1, bulgasari.golden-compare/v1, or bulgasari.golden-propose/v1)`,
    );
  }

  fs.writeFileSync(path.join(resolvedBundleDir, "assets", "report.css"), REPORT_CSS, "utf8");
  fs.writeFileSync(path.join(resolvedBundleDir, "assets", "report.js"), REPORT_JS, "utf8");

  const comparisonsHtml =
    comparisons.length === 0
      ? ""
      : `<section class="section-block" id="before-after-section">
  <h2 class="section-title">Before / After Visual Evidence</h2>
  ${comparisons
    .map((c) => {
      const stageHtml = c.beforeRel
        ? `<div class="compare-stage">
      <img src="${escapeHtml(c.beforeRel)}" alt="Before ${escapeHtml(c.label)}" />
      <div class="compare-after-clip">
        <img src="${escapeHtml(c.afterRel)}" alt="After ${escapeHtml(c.label)}" />
      </div>
    </div>
    <div class="slider-row">
      <span>Before</span>
      <input type="range" min="0" max="100" value="50" class="ba-slider" aria-label="Before After Slider" />
      <span>After (<span class="slider-pct">50%</span>)</span>
    </div>`
        : `<div class="compare-stage"><img src="${escapeHtml(c.afterRel)}" alt="Proposed ${escapeHtml(c.label)}" /></div>`;
      const diffHtml = c.diffRel
        ? `<div style="margin-top:12px;"><div class="finding-meta">Perceptual Pixel Diff Overlay (ratio: ${c.diffRatio ?? 0})</div><img src="${escapeHtml(c.diffRel)}" alt="Diff ${escapeHtml(c.label)}" style="max-width:480px;border-radius:8px;margin-top:6px;" /></div>`
        : "";
      return `<div class="compare-card" id="comparison-${escapeHtml(c.id)}">
    <h3>${escapeHtml(c.label)}</h3>
    ${stageHtml}
    ${diffHtml}
  </div>`;
    })
    .join("\n")}
</section>`;

  const findingsHtml =
    findings.length === 0
      ? `<article class="finding-card" id="finding-xray-clean" data-severity="info"><strong>0 Designer X-Ray findings</strong> — All checked aesthetic and Korean typography thresholds satisfied.</article>`
      : findings
          .map((f, idx) => {
            const anchorId = `finding-${f.rule_id.toLowerCase()}-${idx + 1}`;
            return `<article class="finding-card" id="${escapeHtml(anchorId)}" data-severity="${escapeHtml(f.severity)}">
  <div><strong>${escapeHtml(f.rule_id)}</strong> [${escapeHtml(f.severity.toUpperCase())}] — <code>${escapeHtml(f.selector)}</code></div>
  <div>${escapeHtml(f.message)}</div>
  <div class="finding-meta">Remediation: ${escapeHtml(f.remediation)}</div>
</article>`;
          })
          .join("\n");

  const badgeClass = verdict === "pass" ? "badge-pass" : "badge-fail";
  const indexHtml = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Bulgasari Visual Evidence Report</title>
  <link rel="stylesheet" href="./assets/report.css" />
</head>
<body>
  <header class="report-header" id="report-summary">
    <h1 class="report-title">Bulgasari Visual Evidence &amp; Designer X-Ray Report</h1>
    <span class="badge ${badgeClass}">${escapeHtml(verdict.toUpperCase())}</span>
  </header>
  ${comparisonsHtml}
  <section class="section-block" id="xray-findings-section">
    <h2 class="section-title">Designer X-Ray Findings (${findings.length})</h2>
    <div class="findings-stack">
      ${findingsHtml}
    </div>
  </section>
  <script src="./assets/report.js"></script>
</body>
</html>
`;

  fs.writeFileSync(path.join(resolvedBundleDir, "index.html"), indexHtml, "utf8");

  const validation = validateHaeryongBundleDir(resolvedBundleDir, maxBytes);
  if (!validation.valid) {
    throw new TideError(
      "INTERNAL_ERROR",
      `Generated Haeryong report bundle failed protocol checks: ${validation.errors.join("; ")}`,
      1,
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
