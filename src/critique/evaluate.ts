/**
 * Pure deterministic 7-point Designer X-Ray (`XRAY-001`..`007`) scene evaluator (`src/critique/evaluate.ts`).
 * Testable purely in-memory without launching a browser (`AQTEST-004`).
 */

import type { CapturedScene } from "../capture/types.js";
import type { BulgasariTokensV1 } from "../dna/index.js";
import { evaluateXray003ApcaAndSurfaces } from "./rules/apca_and_surfaces.js";
import { evaluateXray002HierarchyAndCta } from "./rules/hierarchy_and_cta.js";
import { evaluateXray005KoreanTypography } from "./rules/korean_typography.js";
import { evaluateXray004OpticalAlignment } from "./rules/optical_alignment.js";
import { evaluateXray006OverflowAndGrid } from "./rules/overflow_and_grid.js";
import { evaluateXray001SpacingAndRadii } from "./rules/spacing_and_radii.js";
import { evaluateXray007TokenAndSlop } from "./rules/token_and_slop.js";
import {
  type BulgasariCritiqueV1,
  buildSceneIndex,
  type EvaluateXrayOptions,
  type XrayFinding,
} from "./types.js";

export function evaluateXrayScene(
  scene: CapturedScene,
  tokens: BulgasariTokensV1,
  options: EvaluateXrayOptions = {},
): BulgasariCritiqueV1 {
  const strict = options.strict === true;
  const enforcePaletteWarnings = options.enforceExplicitTokenPalette === true;
  const index = buildSceneIndex(scene);

  const findings: XrayFinding[] = [
    ...evaluateXray001SpacingAndRadii(index, tokens, strict),
    ...evaluateXray002HierarchyAndCta(index, tokens),
    ...evaluateXray003ApcaAndSurfaces(index, tokens),
    ...evaluateXray004OpticalAlignment(index, strict),
    ...evaluateXray005KoreanTypography(index, tokens),
    ...evaluateXray006OverflowAndGrid(index),
    ...evaluateXray007TokenAndSlop(index, tokens, enforcePaletteWarnings),
  ];

  const blockingCount = findings.filter((f) => f.severity === "blocking").length;
  const warningCount = findings.filter((f) => f.severity === "warning").length;

  return {
    schema: "bulgasari.critique/v1",
    verdict: blockingCount === 0 ? "pass" : "fail",
    reason_code: null,
    target: {
      source: scene.source,
      viewport: scene.viewport,
      theme: scene.theme,
    },
    counts: {
      blocking: blockingCount,
      warnings: warningCount,
      total_checked: 7,
    },
    findings,
  };
}
