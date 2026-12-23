/**
 * `XRAY-006`: Content-stress overflow & CSS Grid card row symmetry (`src/critique/rules/overflow_and_grid.ts`).
 */

import type { CapturedDomNode } from "../../capture/types.js";
import { roundTo } from "../../dna/index.js";
import type { SceneIndex, XrayFinding } from "../types.js";

export function evaluateXray006OverflowAndGrid(index: SceneIndex): XrayFinding[] {
  const findings: XrayFinding[] = [];

  for (const node of index.scene.nodes) {
    if (node.tag === "html" || node.tag === "body") {
      if (
        node.tag === "body" &&
        node.overflowX !== "auto" &&
        node.overflowX !== "scroll" &&
        node.clientWidth > 0 &&
        node.scrollWidth > node.clientWidth + 1
      ) {
        findings.push({
          rule_id: "XRAY-006",
          category: "content_stress_overflow",
          severity: "blocking",
          selector: node.selector,
          logical_id: node.logicalId,
          bbox: node.bbox,
          measured: { scroll_width_px: node.scrollWidth, client_width_px: node.clientWidth },
          message: `Document body overflows viewport horizontally (${node.scrollWidth}px > ${node.clientWidth}px)`,
          remediation: "Constrain overflowing children with min-width: 0, max-width: 100%, or responsive wrapping",
        });
      }
      continue;
    }

    const scrollableX = node.overflowX === "auto" || node.overflowX === "scroll";
    if (!scrollableX && node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1) {
      const clippedSingleLine =
        (node.overflowX === "hidden" || node.overflowX === "clip") &&
        node.whiteSpace === "nowrap";
      if (clippedSingleLine) {
        if (node.textOverflow !== "ellipsis") {
          findings.push({
            rule_id: "XRAY-006",
            category: "content_stress_overflow",
            severity: "blocking",
            selector: node.selector,
            logical_id: node.logicalId,
            bbox: node.bbox,
            measured: {
              scroll_width_px: node.scrollWidth,
              client_width_px: node.clientWidth,
              text_overflow: node.textOverflow,
            },
            message: `Single-line text clips (${node.scrollWidth}px > ${node.clientWidth}px) without text-overflow: ellipsis`,
            remediation: "Add `text-overflow: ellipsis` or allow multi-line wrapping",
          });
        }
      } else {
        findings.push({
          rule_id: "XRAY-006",
          category: "content_stress_overflow",
          severity: "blocking",
          selector: node.selector,
          logical_id: node.logicalId,
          bbox: node.bbox,
          measured: { scroll_width_px: node.scrollWidth, client_width_px: node.clientWidth },
          message: `Element content overflows container width (${node.scrollWidth}px > ${node.clientWidth}px)`,
          remediation: "Allow wrapping, apply min-width: 0 on flex/grid children, or enable intentional scrolling",
        });
      }
    }

    if (node.display.includes("grid")) {
      const gridChildren = (index.childrenByParent.get(node.id) ?? []).filter(
        (c) => c.bbox.width >= 80 && c.bbox.height >= 40,
      );
      const rows: CapturedDomNode[][] = [];
      for (const child of gridChildren) {
        const row = rows.find((r) => Math.abs(r[0]!.bbox.y - child.bbox.y) <= 2);
        if (row) row.push(child);
        else rows.push([child]);
      }
      for (const row of rows) {
        if (row.length < 2) continue;
        const distinctCols = new Set(row.map((c) => Math.round(c.bbox.x)));
        if (distinctCols.size < 2) continue;
        const heights = row.map((c) => c.bbox.height);
        const minH = Math.min(...heights);
        const maxH = Math.max(...heights);
        if (maxH - minH > 2) {
          findings.push({
            rule_id: "XRAY-006",
            category: "content_stress_overflow",
            severity: "warning",
            selector: node.selector,
            logical_id: node.logicalId,
            bbox: node.bbox,
            measured: {
              min_card_height_px: roundTo(minH, 1),
              max_card_height_px: roundTo(maxH, 1),
              height_delta_px: roundTo(maxH - minH, 1),
            },
            message: `Multi-column Grid row cards differ in height by ${roundTo(maxH - minH, 1)}px (${roundTo(minH, 1)}px vs ${roundTo(maxH, 1)}px)`,
            remediation: "Use align-items: stretch (default) and avoid fixed/unmatched child heights in CSS Grid rows",
          });
        }
      }
    }
  }

  return findings;
}
