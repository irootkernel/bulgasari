/**
 * Null-origin-safe static CSS/JS/HTML template for Haeryong Multi-Variant Studio (`src/bundle/variants_template.ts`).
 * Uses exclusively `./` relative asset paths and URL `#hash` + in-memory UI state.
 */

import type { XrayFinding } from "../critique/types.js";
import { escapeHtml } from "./validator.js";

export const VIEWER_CSS = `:root {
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
header.studio-header {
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
h1.studio-title {
  margin: 0;
  font-size: 20px;
  line-height: 28px;
}
.controls-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}
.control-group {
  display: flex;
  align-items: center;
  gap: 4px;
  background: var(--bg-card2);
  padding: 4px;
  border-radius: 10px;
  border: 1px solid var(--border-subtle);
}
button.pill-btn {
  background: transparent;
  color: var(--text-muted);
  border: 0;
  border-radius: 6px;
  padding: 6px 12px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
button.pill-btn[aria-pressed="true"] {
  background: var(--accent);
  color: #ffffff;
}
.variants-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(380px, 1fr));
  gap: 16px;
}
article.variant-card {
  background: var(--bg-card1);
  border: 1px solid var(--border-subtle);
  border-radius: 16px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
article.variant-card[data-selected="true"] {
  border-color: var(--accent);
}
.variant-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.variant-name {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}
.badge {
  display: inline-block;
  padding: 4px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
}
.badge-pass { background: rgba(16, 185, 129, 0.18); color: #6ee7b7; }
.badge-fail { background: rgba(239, 68, 68, 0.18); color: #fca5a5; }
.frame-box {
  background: var(--bg-card2);
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--border-subtle);
}
.frame-box img {
  display: block;
  width: 100%;
  height: auto;
}
.findings-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.finding-item {
  background: var(--bg-card2);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 13px;
  border-left: 3px solid var(--warn);
}
.finding-item[data-severity="blocking"] {
  border-left-color: var(--fail);
}
`;

export const VIEWER_JS = `(function () {
  var dataEl = document.getElementById("bulgasari-matrix-data");
  if (!dataEl) return;
  var matrix = JSON.parse(dataEl.textContent || "{}");
  var memState = {
    variant: matrix.defaultVariant || "",
    viewport: matrix.defaultViewport || "desktop",
    theme: matrix.defaultTheme || "dark",
    state: matrix.defaultState || "default"
  };

  function parseHash() {
    var raw = (window.location.hash || "").replace(/^#/, "");
    if (!raw) return;
    var parts = raw.split("&");
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split("=");
      var k = decodeURIComponent(kv[0] || "");
      var v = decodeURIComponent(kv[1] || "");
      if (k === "variant" && v) memState.variant = v;
      if (k === "viewport" && v) memState.viewport = v;
      if (k === "theme" && v) memState.theme = v;
      if (k === "state" && v) memState.state = v;
    }
  }

  function writeHash() {
    var next =
      "#variant=" + encodeURIComponent(memState.variant) +
      "&viewport=" + encodeURIComponent(memState.viewport) +
      "&theme=" + encodeURIComponent(memState.theme) +
      "&state=" + encodeURIComponent(memState.state);
    if (window.location.hash !== next) {
      window.location.hash = next;
    }
  }

  function render() {
    var btns = document.querySelectorAll("button.pill-btn[data-dim]");
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var dim = b.getAttribute("data-dim");
      var val = b.getAttribute("data-val");
      b.setAttribute("aria-pressed", memState[dim] === val ? "true" : "false");
    }

    var cards = document.querySelectorAll("article.variant-card");
    for (var c = 0; c < cards.length; c++) {
      var card = cards[c];
      var vid = card.getAttribute("data-variant-id");
      card.setAttribute("data-selected", memState.variant === vid ? "true" : "false");
      var key = vid + "|" + memState.viewport + "|" + memState.theme + "|" + memState.state;
      var cell = (matrix.cellsByKey || {})[key];
      if (!cell) continue;
      var img = card.querySelector("img.variant-shot");
      if (img) {
        img.setAttribute("src", cell.image_rel_path);
        img.setAttribute("alt", vid + " " + memState.viewport + " " + memState.theme + " " + memState.state);
      }
      var badge = card.querySelector(".cell-badge");
      if (badge) {
        badge.textContent = cell.verdict.toUpperCase() + " (" + cell.blocking_count + "B / " + cell.warning_count + "W)";
        badge.className = "badge cell-badge " + (cell.verdict === "pass" ? "badge-pass" : "badge-fail");
      }
    }
  }

  document.addEventListener("click", function (ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    var dim = t.getAttribute("data-dim");
    var val = t.getAttribute("data-val");
    if (dim && val) {
      memState[dim] = val;
      writeHash();
      render();
    }
  });

  window.addEventListener("hashchange", function () {
    parseHash();
    render();
  });

  parseHash();
  render();
})();
`;

export interface VariantsViewerTemplateInput {
  readonly title: string;
  readonly viewports: readonly { readonly id: string; readonly width: number; readonly height: number }[];
  readonly themes: readonly ("light" | "dark")[];
  readonly states: readonly string[];
  readonly cards: readonly {
    readonly id: string;
    readonly label: string;
    readonly imageRelPath: string;
    readonly verdict: string;
    readonly blockingCount: number;
    readonly warningCount: number;
    readonly topFindings: readonly XrayFinding[];
  }[];
  readonly embeddedMatrixJson: string;
}

export function renderVariantsViewerHtml(input: VariantsViewerTemplateInput): string {
  const makeButtons = (dim: string, values: readonly { val: string; label: string }[]) =>
    values
      .map(
        (item) =>
          `<button type="button" class="pill-btn" data-dim="${escapeHtml(dim)}" data-val="${escapeHtml(item.val)}">${escapeHtml(item.label)}</button>`,
      )
      .join("");

  const cardsHtml = input.cards
    .map((v) => {
      const findingsHtml =
        v.topFindings.length === 0
          ? `<div class="finding-item" id="finding-${escapeHtml(v.id)}-clean">0 Designer X-Ray defects on default frame</div>`
          : v.topFindings
              .map((f, idx) => {
                const anchorId = `finding-${v.id}-${f.rule_id.toLowerCase()}-${idx + 1}`;
                return `<div class="finding-item" id="${escapeHtml(anchorId)}" data-severity="${escapeHtml(f.severity)}"><strong>${escapeHtml(f.rule_id)}</strong> (${escapeHtml(f.selector)}): ${escapeHtml(f.message)}</div>`;
              })
              .join("\n");

      return `<article class="variant-card" id="variant-${escapeHtml(v.id)}" data-variant-id="${escapeHtml(v.id)}">
  <div class="variant-head">
    <h2 class="variant-name">${escapeHtml(v.label)}</h2>
    <div>
      <button type="button" class="pill-btn" data-dim="variant" data-val="${escapeHtml(v.id)}">Focus</button>
      <span class="badge cell-badge ${v.verdict === "pass" ? "badge-pass" : "badge-fail"}">${escapeHtml(v.verdict.toUpperCase())} (${v.blockingCount}B / ${v.warningCount}W)</span>
    </div>
  </div>
  <div class="frame-box">
    <img class="variant-shot" src="${escapeHtml(v.imageRelPath)}" alt="${escapeHtml(v.label)}" />
  </div>
  <div class="findings-list">
    ${findingsHtml}
  </div>
</article>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(input.title)}</title>
  <link rel="stylesheet" href="./assets/viewer.css" />
</head>
<body>
  <header class="studio-header" id="studio-controls">
    <h1 class="studio-title">${escapeHtml(input.title)}</h1>
    <div class="controls-bar">
      <div class="control-group" role="group" aria-label="Viewport">
        ${makeButtons(
          "viewport",
          input.viewports.map((vp) => ({ val: vp.id, label: `${vp.id} (${vp.width}x${vp.height})` })),
        )}
      </div>
      <div class="control-group" role="group" aria-label="Theme">
        ${makeButtons(
          "theme",
          input.themes.map((t) => ({ val: t, label: t })),
        )}
      </div>
      <div class="control-group" role="group" aria-label="State">
        ${makeButtons(
          "state",
          input.states.map((s) => ({ val: s, label: s })),
        )}
      </div>
    </div>
  </header>
  <main class="variants-grid" id="variants-board">
    ${cardsHtml}
  </main>
  <script id="bulgasari-matrix-data" type="application/json">${input.embeddedMatrixJson}</script>
  <script src="./assets/viewer.js"></script>
</body>
</html>
`;
}
