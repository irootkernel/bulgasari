/**
 * `XRAY-004`: Optical & 1-4px sibling edge alignment jitter (`src/critique/rules/optical_alignment.ts`).
 */

import { roundTo } from "../../dna/index.js";
import type { SceneIndex, XrayFinding } from "../types.js";

export function evaluateXray004OpticalAlignment(index: SceneIndex, strict: boolean): XrayFinding[] {
  const findings: XrayFinding[] = [];
  const jitterSeverity: "blocking" | "warning" = strict ? "blocking" : "warning";

  for (const [, siblings] of index.childrenByParent.entries()) {
    const candidates = siblings.filter(
      (s) =>
        s.bbox.width >= 24 &&
        s.bbox.height >= 20 &&
        s.tag !== "span" &&
        s.tag !== "strong" &&
        s.tag !== "em" &&
        s.tag !== "br",
    );
    if (candidates.length < 2) continue;

    const reportedJitter = new Set<string>();
    for (let i = 0; i < candidates.length; i++) {
      for (let j = i + 1; j < candidates.length; j++) {
        const a = candidates[i]!;
        const b = candidates[j]!;

        const horizSeparated =
          a.bbox.x + a.bbox.width <= b.bbox.x + 4 || b.bbox.x + b.bbox.width <= a.bbox.x + 4;
        const topDelta = Math.abs(a.bbox.y - b.bbox.y);
        if (horizSeparated && topDelta > 0.5 && topDelta <= 4.0) {
          const key = `top:${b.id}`;
          if (!reportedJitter.has(key)) {
            reportedJitter.add(key);
            findings.push({
              rule_id: "XRAY-004",
              category: "optical_alignment_jitter",
              severity: jitterSeverity,
              selector: b.selector,
              logical_id: b.logicalId,
              bbox: b.bbox,
              measured: {
                axis: "top",
                delta_px: roundTo(topDelta, 2),
                peer_selector: a.selector,
              },
              message: `Top edge misaligned by ${roundTo(topDelta, 2)}px against row sibling ${a.selector}`,
              remediation: "Align sibling controls/cards to a shared baseline or flex/grid align-items axis",
            });
          }
        }

        const vertSeparated =
          a.bbox.y + a.bbox.height <= b.bbox.y + 4 || b.bbox.y + b.bbox.height <= a.bbox.y + 4;
        const leftDelta = Math.abs(a.bbox.x - b.bbox.x);
        if (vertSeparated && leftDelta > 0.5 && leftDelta <= 4.0) {
          const key = `left:${b.id}`;
          if (!reportedJitter.has(key)) {
            reportedJitter.add(key);
            findings.push({
              rule_id: "XRAY-004",
              category: "optical_alignment_jitter",
              severity: jitterSeverity,
              selector: b.selector,
              logical_id: b.logicalId,
              bbox: b.bbox,
              measured: {
                axis: "left",
                delta_px: roundTo(leftDelta, 2),
                peer_selector: a.selector,
              },
              message: `Left edge misaligned by ${roundTo(leftDelta, 2)}px against column sibling ${a.selector}`,
              remediation: "Remove stray margin/padding offsets so stacked siblings share an exact left rail",
            });
          }
        }
      }
    }
  }

  return findings;
}
