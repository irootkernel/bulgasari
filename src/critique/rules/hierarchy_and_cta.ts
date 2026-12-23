/**
 * `XRAY-002`: Visual hierarchy & primary CTA dominance (`src/critique/rules/hierarchy_and_cta.ts`).
 */

import type { CapturedDomNode } from "../../capture/types.js";
import { type BulgasariTokensV1, parseCssColor, rgbToOklch, roundTo } from "../../dna/index.js";
import type { SceneIndex, XrayFinding } from "../types.js";

export function evaluateXray002HierarchyAndCta(
  index: SceneIndex,
  tokens: BulgasariTokensV1,
): XrayFinding[] {
  const findings: XrayFinding[] = [];
  const primaryCtasByScope = new Map<string, Array<{ node: CapturedDomNode; chroma: number }>>();
  const minHeadingPx = roundTo(1.15 * tokens.typography.base_px, 2);

  for (const node of index.scene.nodes) {
    if (!node.disabled) {
      const isActionControl =
        node.tag === "button" ||
        node.role === "button" ||
        (node.tag === "a" && /\b(?:btn|button|cta)\b/i.test(node.className));

      if (isActionControl) {
        const bg = parseCssColor(node.backgroundColor);
        if (bg && bg.a >= 0.7) {
          const lch = rgbToOklch(bg);
          if (lch.c >= 0.08) {
            const scope =
              node.inModalId !== null
                ? `modal:${node.inModalId}`
                : `fold:${Math.max(0, Math.floor(node.bbox.y / Math.max(1, index.scene.viewport.height)))}`;
            const arr = primaryCtasByScope.get(scope) ?? [];
            arr.push({ node, chroma: lch.c });
            primaryCtasByScope.set(scope, arr);
          }
        }
      }
    }

    if ((node.tag === "h1" || node.tag === "h2") && node.directText.length > 0) {
      if (node.fontSizePx < minHeadingPx - 0.05) {
        findings.push({
          rule_id: "XRAY-002",
          category: "hierarchy_cta_dominance",
          severity: "blocking",
          selector: node.selector,
          logical_id: node.logicalId,
          bbox: node.bbox,
          measured: {
            font_size_px: roundTo(node.fontSizePx, 2),
            min_required_px: minHeadingPx,
            base_px: tokens.typography.base_px,
          },
          message: `Heading <${node.tag}> font-size ${roundTo(node.fontSizePx, 1)}px is below 1.15x base_px (${minHeadingPx}px)`,
          remediation: `Increase <${node.tag}> font-size to at least ${Math.ceil(minHeadingPx)}px (modular ratio ${tokens.typography.scale_ratio})`,
        });
      }
    }
  }

  for (const [scope, ctas] of primaryCtasByScope.entries()) {
    if (ctas.length > 1) {
      for (const extra of ctas.slice(1)) {
        findings.push({
          rule_id: "XRAY-002",
          category: "hierarchy_cta_dominance",
          severity: "blocking",
          selector: extra.node.selector,
          logical_id: extra.node.logicalId,
          bbox: extra.node.bbox,
          measured: {
            scope,
            competing_cta_count: ctas.length,
            oklch_chroma: roundTo(extra.chroma, 3),
          },
          message: `${ctas.length} competing high-chroma filled primary CTAs detected in ${scope}`,
          remediation:
            "Keep a single filled primary CTA per viewport fold/modal and demote secondary actions to neutral outline or ghost buttons",
        });
      }
    }
  }

  return findings;
}
