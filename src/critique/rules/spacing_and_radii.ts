/**
 * `XRAY-001`: Spacing grid quantization & concentric nested corner radii (`src/critique/rules/spacing_and_radii.ts`).
 */

import type { CapturedDomNode } from "../../capture/types.js";
import { type BulgasariTokensV1, roundTo } from "../../dna/index.js";
import type { SceneIndex, XrayFinding } from "../types.js";

function nearestGridValue(val: number, grid: readonly number[]): { nearest: number; delta: number } {
  let best = grid[0] ?? 4;
  let bestDelta = Math.abs(val - best);
  for (const g of grid) {
    const d = Math.abs(val - g);
    if (d < bestDelta) {
      bestDelta = d;
      best = g;
    }
  }
  return { nearest: best, delta: bestDelta };
}

export function evaluateXray001SpacingAndRadii(
  index: SceneIndex,
  tokens: BulgasariTokensV1,
  strict: boolean,
): XrayFinding[] {
  const findings: XrayFinding[] = [];
  const pendingSpacingViolations: Array<{
    node: CapturedDomNode;
    prop: string;
    value: number;
    nearest: number;
    delta: number;
  }> = [];

  for (const node of index.scene.nodes) {
    const isContainer =
      node.tag !== "span" &&
      node.tag !== "strong" &&
      node.tag !== "em" &&
      node.tag !== "b" &&
      node.tag !== "i" &&
      ((index.childrenByParent.get(node.id)?.length ?? 0) > 0 ||
        node.display.includes("flex") ||
        node.display.includes("grid") ||
        node.tag === "button" ||
        /\b(?:card|panel|modal|container|box)\b/i.test(node.className));

    if (isContainer) {
      const seenValues = new Set<string>();
      const checkMeasure = (prop: string, val: number) => {
        if (val <= 2) return;
        const key = `${prop}:${Math.round(val * 10)}`;
        if (seenValues.has(key)) return;
        seenValues.add(key);
        const { nearest, delta } = nearestGridValue(val, tokens.spacing_grid_px);
        if (delta > 1.0) {
          pendingSpacingViolations.push({ node, prop, value: val, nearest, delta });
        }
      };

      checkMeasure("padding-top", node.paddings.top);
      checkMeasure("padding-left", node.paddings.left);
      if (Math.abs(node.paddings.right - node.paddings.left) > 0.5) {
        checkMeasure("padding-right", node.paddings.right);
      }
      if (Math.abs(node.paddings.bottom - node.paddings.top) > 0.5) {
        checkMeasure("padding-bottom", node.paddings.bottom);
      }
      if (node.display.includes("flex") || node.display.includes("grid")) {
        checkMeasure("row-gap", node.rowGap);
        if (Math.abs(node.columnGap - node.rowGap) > 0.5) {
          checkMeasure("column-gap", node.columnGap);
        }
      }
    }

    // Concentric nested radius check: R_inner <= max(0, R_outer - inner_offset) + 2
    const isCompactControl =
      node.tag === "button" || node.tag === "input" || node.tag === "select" || node.bbox.height <= 44;
    if (
      !isCompactControl &&
      node.borderRadiusPx > 0 &&
      node.borderRadiusPx < 999 &&
      node.parentId !== null
    ) {
      let ancId: number | null = node.parentId;
      while (ancId !== null) {
        const outer: CapturedDomNode | null = index.nodeById.get(ancId) ?? null;
        if (!outer) break;
        if (outer.borderRadiusPx > 0 && outer.borderRadiusPx < 999) {
          const leftOff = node.bbox.x - outer.bbox.x;
          const topOff = node.bbox.y - outer.bbox.y;
          const rightOff = outer.bbox.x + outer.bbox.width - (node.bbox.x + node.bbox.width);
          const bottomOff = outer.bbox.y + outer.bbox.height - (node.bbox.y + node.bbox.height);

          const cornerProximity = Math.max(32, outer.borderRadiusPx * 2);
          const cornerOffsets: number[] = [];
          if (leftOff >= 0 && topOff >= 0 && leftOff <= cornerProximity && topOff <= cornerProximity) {
            cornerOffsets.push(Math.min(leftOff, topOff));
          }
          if (rightOff >= 0 && topOff >= 0 && rightOff <= cornerProximity && topOff <= cornerProximity) {
            cornerOffsets.push(Math.min(rightOff, topOff));
          }
          if (leftOff >= 0 && bottomOff >= 0 && leftOff <= cornerProximity && bottomOff <= cornerProximity) {
            cornerOffsets.push(Math.min(leftOff, bottomOff));
          }
          if (rightOff >= 0 && bottomOff >= 0 && rightOff <= cornerProximity && bottomOff <= cornerProximity) {
            cornerOffsets.push(Math.min(rightOff, bottomOff));
          }

          if (cornerOffsets.length > 0) {
            const innerOffset = Math.min(...cornerOffsets);
            const maxAllowed = Math.max(0, outer.borderRadiusPx - innerOffset) + 2;
            if (node.borderRadiusPx > maxAllowed) {
              const recommendedInner = Math.max(0, Math.round(outer.borderRadiusPx - innerOffset));
              findings.push({
                rule_id: "XRAY-001",
                category: "spacing_radius_entropy",
                severity: "blocking",
                selector: node.selector,
                logical_id: node.logicalId,
                bbox: node.bbox,
                measured: {
                  r_inner_px: roundTo(node.borderRadiusPx, 2),
                  r_outer_px: roundTo(outer.borderRadiusPx, 2),
                  inner_offset_px: roundTo(innerOffset, 2),
                  max_allowed_inner_px: roundTo(maxAllowed, 2),
                },
                message: `Non-concentric inner border-radius ${roundTo(node.borderRadiusPx, 1)}px inside outer ${roundTo(outer.borderRadiusPx, 1)}px with ${roundTo(innerOffset, 1)}px corner inset`,
                remediation: `Set inner border-radius to ${recommendedInner}px (R_outer - padding) or increase outer border-radius to ${Math.round(node.borderRadiusPx + innerOffset)}px`,
              });
            }
          }
          break;
        }
        ancId = outer.parentId;
      }
    }
  }

  const spacingSeverity: "blocking" | "warning" =
    strict || pendingSpacingViolations.length >= 3 ? "blocking" : "warning";
  for (const v of pendingSpacingViolations) {
    findings.push({
      rule_id: "XRAY-001",
      category: "spacing_radius_entropy",
      severity: spacingSeverity,
      selector: v.node.selector,
      logical_id: v.node.logicalId,
      bbox: v.node.bbox,
      measured: {
        property: v.prop,
        value_px: roundTo(v.value, 2),
        nearest_grid_px: v.nearest,
        delta_px: roundTo(v.delta, 2),
      },
      message: `${v.prop} ${roundTo(v.value, 1)}px deviates by ${roundTo(v.delta, 1)}px from spacing grid [${tokens.spacing_grid_px.join(", ")}]`,
      remediation: `Snap ${v.prop} to ${v.nearest}px from declared spacing_grid_px`,
    });
  }

  return findings;
}
