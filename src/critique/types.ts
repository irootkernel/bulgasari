/**
 * Pure domain types and scene indexing helpers for the 7-point Designer X-Ray evaluator (`src/critique/types.ts`).
 */

import type { BoundingBox, CapturedDomNode, CapturedScene, ViewportSpec } from "../capture/types.js";

export const XRAY_DEFECT_CLASSES = [
  "spacing-and-concentric-radius-entropy",
  "visual-hierarchy-and-cta-dominance",
  "apca-contrast-and-dark-surface-inversion",
  "optical-and-edge-alignment-jitter",
  "korean-typography-hygiene",
  "content-stress-and-grid-balance",
  "off-token-hardcoded-style",
] as const;

export type XrayRuleId =
  | "XRAY-001"
  | "XRAY-002"
  | "XRAY-003"
  | "XRAY-004"
  | "XRAY-005"
  | "XRAY-006"
  | "XRAY-007";

export type XrayCategory =
  | "spacing_radius_entropy"
  | "hierarchy_cta_dominance"
  | "apca_and_dark_inversion"
  | "optical_alignment_jitter"
  | "korean_typography_hygiene"
  | "content_stress_overflow"
  | "off_token_slop_blocker";

export interface XrayFinding {
  readonly rule_id: XrayRuleId;
  readonly category: XrayCategory;
  readonly severity: "blocking" | "warning";
  readonly selector: string;
  readonly logical_id: string | null;
  readonly bbox: BoundingBox;
  readonly measured: Readonly<Record<string, number | string | boolean>>;
  readonly message: string;
  readonly remediation: string;
}

export interface BulgasariCritiqueV1 {
  readonly schema: "bulgasari.critique/v1";
  readonly verdict: "pass" | "fail" | "blocked";
  readonly reason_code: "ENV_INCONCLUSIVE" | null;
  readonly target: {
    readonly source: string;
    readonly viewport: ViewportSpec;
    readonly theme: "light" | "dark";
  };
  readonly counts: {
    readonly blocking: number;
    readonly warnings: number;
    readonly total_checked: number;
  };
  readonly findings: readonly XrayFinding[];
  readonly message?: string;
}

export interface EvaluateXrayOptions {
  readonly strict?: boolean;
  readonly enforceExplicitTokenPalette?: boolean;
}

export interface SceneIndex {
  readonly scene: CapturedScene;
  readonly nodeById: ReadonlyMap<number, CapturedDomNode>;
  readonly childrenByParent: ReadonlyMap<number, readonly CapturedDomNode[]>;
}

export function buildSceneIndex(scene: CapturedScene): SceneIndex {
  const nodeById = new Map<number, CapturedDomNode>();
  const childrenByParent = new Map<number, CapturedDomNode[]>();
  for (const node of scene.nodes) {
    nodeById.set(node.id, node);
    if (node.parentId !== null) {
      const list = childrenByParent.get(node.parentId) ?? [];
      list.push(node);
      childrenByParent.set(node.parentId, list);
    }
  }
  return { scene, nodeById, childrenByParent };
}
