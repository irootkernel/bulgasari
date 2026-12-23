/**
 * `XRAY-005`: Korean typography hygiene (`word-break: keep-all`, line-height, 1-syllable orphans) (`src/critique/rules/korean_typography.ts`).
 */

import { type BulgasariTokensV1, roundTo } from "../../dna/index.js";
import type { SceneIndex, XrayFinding } from "../types.js";

const HANGUL_SYLLABLE_RE = /[\uAC00-\uD7A3]/;
const SINGLE_HANGUL_ORPHAN_RE = /^[\uAC00-\uD7A3][.?!…,"')\]»]*$/;

export function evaluateXray005KoreanTypography(
  index: SceneIndex,
  tokens: BulgasariTokensV1,
): XrayFinding[] {
  const findings: XrayFinding[] = [];

  for (const node of index.scene.nodes) {
    if (!HANGUL_SYLLABLE_RE.test(node.directText)) continue;

    const multiLine =
      node.renderedLineCount >= 2 ||
      (node.lineHeightPx > 0 && node.clientHeight > 1.8 * node.lineHeightPx);

    if (multiLine && node.wordBreak !== "keep-all") {
      findings.push({
        rule_id: "XRAY-005",
        category: "korean_typography_hygiene",
        severity: "blocking",
        selector: node.selector,
        logical_id: node.logicalId,
        bbox: node.bbox,
        measured: {
          word_break: node.wordBreak,
          rendered_lines: Math.max(2, node.renderedLineCount),
        },
        message: `Multi-line Hangul copy uses word-break '${node.wordBreak}' instead of 'keep-all'`,
        remediation: "Apply `word-break: keep-all; overflow-wrap: break-word;` to Korean prose and headings",
      });
    }

    if (node.fontSizePx > 0 && node.lineHeightPx > 0) {
      const lhRatio = node.lineHeightPx / node.fontSizePx;
      if (lhRatio < tokens.typography.min_hangul_line_height - 0.005) {
        findings.push({
          rule_id: "XRAY-005",
          category: "korean_typography_hygiene",
          severity: "warning",
          selector: node.selector,
          logical_id: node.logicalId,
          bbox: node.bbox,
          measured: {
            line_height_ratio: roundTo(lhRatio, 2),
            min_hangul_line_height: tokens.typography.min_hangul_line_height,
          },
          message: `Hangul line-height ratio ${roundTo(lhRatio, 2)} is tighter than minimum ${tokens.typography.min_hangul_line_height}`,
          remediation: `Increase line-height to >= ${tokens.typography.min_hangul_line_height} for legible Hangul vertical rhythm`,
        });
      }
    }

    const isHeading =
      node.tag === "h1" || node.tag === "h2" || node.tag === "h3" || node.tag === "h4";
    if (
      isHeading &&
      multiLine &&
      node.lastLineText !== null &&
      SINGLE_HANGUL_ORPHAN_RE.test(node.lastLineText.trim())
    ) {
      findings.push({
        rule_id: "XRAY-005",
        category: "korean_typography_hygiene",
        severity: "warning",
        selector: node.selector,
        logical_id: node.logicalId,
        bbox: node.bbox,
        measured: {
          orphan_line: node.lastLineText.trim(),
          rendered_lines: Math.max(2, node.renderedLineCount),
        },
        message: `Multi-line Hangul heading leaves a 1-syllable orphan ('${node.lastLineText.trim()}') on the final line`,
        remediation: "Apply `text-wrap: balance` / `pretty` or adjust heading measure/non-breaking spaces",
      });
    }
  }

  return findings;
}
