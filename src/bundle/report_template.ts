/**
 * Null-origin-safe static CSS/JS/HTML template for Haeryong Before/After & X-Ray Report (`src/bundle/report_template.ts`).
 * Uses exclusively `./` relative asset paths and URL `#hash` + in-memory UI state.
 */

import type { XrayFinding } from "../critique/types.js";
import { escapeHtml } from "./validator.js";

export const REPORT_CSS = `:root {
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

export const REPORT_JS = `(function () {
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

export interface ComparisonPairView {
  readonly id: string;
  readonly label: string;
  readonly beforeRel: string | null;
  readonly afterRel: string;
  readonly diffRel: string | null;
  readonly diffRatio: number | null;
}

export function renderReportViewerHtml(input: {
  readonly verdict: "pass" | "fail" | "blocked" | "proposal";
  readonly comparisons: readonly ComparisonPairView[];
  readonly findings: readonly XrayFinding[];
}): string {
  const comparisonsHtml =
    input.comparisons.length === 0
      ? ""
      : `<section class="section-block" id="before-after-section">
  <h2 class="section-title">Before / After Visual Evidence</h2>
  ${input.comparisons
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
    input.findings.length === 0
      ? `<article class="finding-card" id="finding-xray-clean" data-severity="info"><strong>0 Designer X-Ray findings</strong> — All checked aesthetic and Korean typography thresholds satisfied.</article>`
      : input.findings
          .map((f, idx) => {
            const anchorId = `finding-${f.rule_id.toLowerCase()}-${idx + 1}`;
            return `<article class="finding-card" id="${escapeHtml(anchorId)}" data-severity="${escapeHtml(f.severity)}">
  <div><strong>${escapeHtml(f.rule_id)}</strong> [${escapeHtml(f.severity.toUpperCase())}] — <code>${escapeHtml(f.selector)}</code></div>
  <div>${escapeHtml(f.message)}</div>
  <div class="finding-meta">Remediation: ${escapeHtml(f.remediation)}</div>
</article>`;
          })
          .join("\n");

  const badgeClass = input.verdict === "pass" ? "badge-pass" : "badge-fail";
  return `<!doctype html>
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
    <span class="badge ${badgeClass}">${escapeHtml(input.verdict.toUpperCase())}</span>
  </header>
  ${comparisonsHtml}
  <section class="section-block" id="xray-findings-section">
    <h2 class="section-title">Designer X-Ray Findings (${input.findings.length})</h2>
    <div class="findings-stack">
      ${findingsHtml}
    </div>
  </section>
  <script src="./assets/report.js"></script>
</body>
</html>
`;
}
