/**
 * `XRAY-003`: APCA perceptual contrast (`Lc`) & dark-mode surface elevation inversion (`src/critique/rules/apca_and_surfaces.ts`).
 */

import type { CapturedDomNode } from "../../capture/types.js";
import {
  apcaContrastLc,
  type BulgasariTokensV1,
  parseCssColor,
  rgbToOklch,
  roundTo,
} from "../../dna/index.js";
import type { SceneIndex, XrayFinding } from "../types.js";

function isElevatedSurfaceCandidate(node: CapturedDomNode): boolean {
  const sunkenTags = new Set(["input", "textarea", "select", "code", "pre", "kbd"]);
  if (sunkenTags.has(node.tag)) return false;
  const elevatedTags = new Set(["article", "section", "aside", "dialog", "header", "nav"]);
  if (elevatedTags.has(node.tag)) return true;
  if (/\b(?:card|panel|modal|dialog|surface|elevated|popover|sheet)\b/i.test(node.className)) {
    return true;
  }
  return node.role === "dialog" || node.role === "region";
}

export function evaluateXray003ApcaAndSurfaces(
  index: SceneIndex,
  tokens: BulgasariTokensV1,
): XrayFinding[] {
  const findings: XrayFinding[] = [];

  for (const node of index.scene.nodes) {
    if (node.disabled) continue;

    if (node.directText.length > 0) {
      const fg = parseCssColor(node.textColor);
      if (fg && fg.a > 0.02) {
        const lc = roundTo(apcaContrastLc(fg, node.effectiveSurfaceRgb), 1);
        const absLc = Math.abs(lc);
        const isLargeOrBold =
          node.fontSizePx >= 24 || (node.fontSizePx >= 18.5 && node.fontWeight >= 700);
        const isControlLabel =
          node.tag === "button" ||
          node.role === "button" ||
          node.tag === "input" ||
          node.tag === "select" ||
          node.tag === "a";
        const isBodyCopy = node.fontSizePx < 18 && node.fontWeight < 700 && !isControlLabel;
        const surfL = roundTo(rgbToOklch(node.effectiveSurfaceRgb).l, 3);

        if (isBodyCopy) {
          if (absLc < 45) {
            findings.push({
              rule_id: "XRAY-003",
              category: "apca_and_dark_inversion",
              severity: "blocking",
              selector: node.selector,
              logical_id: node.logicalId,
              bbox: node.bbox,
              measured: { apca_lc: lc, required_abs_lc: 60.0, surface_oklch_l: surfL },
              message: `Body text |Lc| ${absLc} is critically below minimum 60.0 (blocking threshold < 45.0)`,
              remediation:
                surfL < 0.5
                  ? `Increase text OKLCH L >= 0.82 on dark surface L=${surfL}`
                  : `Decrease text OKLCH L <= 0.30 on light surface L=${surfL}`,
            });
          } else if (absLc < 60) {
            findings.push({
              rule_id: "XRAY-003",
              category: "apca_and_dark_inversion",
              severity: "warning",
              selector: node.selector,
              logical_id: node.logicalId,
              bbox: node.bbox,
              measured: { apca_lc: lc, required_abs_lc: 60.0, surface_oklch_l: surfL },
              message: `Body text |Lc| ${absLc} is below recommended APCA minimum 60.0`,
              remediation:
                surfL < 0.5
                  ? `Raise foreground lightness so |Lc| >= 60 on dark surface L=${surfL}`
                  : `Darken foreground lightness so |Lc| >= 60 on light surface L=${surfL}`,
            });
          }
        } else if ((isLargeOrBold || isControlLabel || node.fontSizePx >= 18) && absLc < 45) {
          findings.push({
            rule_id: "XRAY-003",
            category: "apca_and_dark_inversion",
            severity: "blocking",
            selector: node.selector,
            logical_id: node.logicalId,
            bbox: node.bbox,
            measured: { apca_lc: lc, required_abs_lc: 45.0, surface_oklch_l: surfL },
            message: `Large/control text |Lc| ${absLc} is below minimum 45.0`,
            remediation: "Adjust foreground/background contrast so |Lc| >= 45.0",
          });
        }
      }
    }

    // Dark-mode elevated child card darker than parent surface (L_parent < 0.35 && L_child < L_parent - 0.01)
    if (node.parentId !== null && isElevatedSurfaceCandidate(node)) {
      const ownBg = parseCssColor(node.backgroundColor);
      if (ownBg && ownBg.a >= 0.8) {
        const childLch = rgbToOklch(node.effectiveSurfaceRgb);
        if (childLch.c <= 0.06) {
          const parentNode = index.nodeById.get(node.parentId);
          if (parentNode) {
            const parentLch = rgbToOklch(parentNode.effectiveSurfaceRgb);
            if (parentLch.l < 0.35 && childLch.l < parentLch.l - 0.01) {
              findings.push({
                rule_id: "XRAY-003",
                category: "apca_and_dark_inversion",
                severity: "blocking",
                selector: node.selector,
                logical_id: node.logicalId,
                bbox: node.bbox,
                measured: {
                  child_oklch_l: roundTo(childLch.l, 3),
                  parent_oklch_l: roundTo(parentLch.l, 3),
                },
                message: `Dark-mode surface inversion: elevated card L=${roundTo(childLch.l, 3)} is darker than parent surface L=${roundTo(parentLch.l, 3)}`,
                remediation: `Lift elevated dark card OKLCH L above parent (${roundTo(parentLch.l + 0.04, 3)}, e.g. card1_l=${tokens.surfaces.dark.card1_l})`,
              });
            }
          }
        }
      }
    }
  }

  return findings;
}
