/**
 * Deterministic DOM/Computed-CSS capture scene types and environment manifest schema (`EPIC-003`).
 */

export const CORE_UI_STATES = ["default", "loading", "empty", "error", "long-text"] as const;
export type CoreUiState = (typeof CORE_UI_STATES)[number];

export interface ViewportSpec {
  readonly width: number;
  readonly height: number;
}

export interface BoundingBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface BoxEdges {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface CapturedDomNode {
  readonly id: number;
  readonly parentId: number | null;
  readonly selector: string;
  readonly logicalId: string | null;
  readonly tag: string;
  readonly role: string | null;
  readonly className: string;
  readonly disabled: boolean;
  readonly bbox: BoundingBox;
  readonly paddings: BoxEdges;
  readonly rowGap: number;
  readonly columnGap: number;
  readonly display: string;
  readonly borderRadiusPx: number;
  readonly backgroundColor: string;
  readonly backgroundImage: string;
  readonly effectiveSurfaceRgb: { readonly r: number; readonly g: number; readonly b: number };
  readonly textColor: string;
  readonly borderColor: string;
  readonly borderWidthPx: number;
  readonly fontSizePx: number;
  readonly fontWeight: number;
  readonly lineHeightPx: number;
  readonly wordBreak: string;
  readonly whiteSpace: string;
  readonly overflowX: string;
  readonly overflowY: string;
  readonly textOverflow: string;
  readonly clientWidth: number;
  readonly clientHeight: number;
  readonly scrollWidth: number;
  readonly scrollHeight: number;
  readonly directText: string;
  readonly renderedLineCount: number;
  readonly lastLineText: string | null;
  readonly inModalId: number | null;
}

export interface EnvironmentManifest {
  readonly browser_name: "chromium";
  readonly browser_version: string;
  readonly platform: string;
  readonly locale: string;
  readonly reduced_motion: "reduce";
  readonly device_scale_factor: number;
  readonly viewport: ViewportSpec;
  readonly theme: "light" | "dark";
  readonly ui_state: string;
  readonly fonts_ready: boolean;
  readonly fonts_count: number;
  readonly blocked_external_requests: number;
  readonly manifest_sha256: string;
}

export interface CapturedScene {
  readonly source: string;
  readonly viewport: ViewportSpec;
  readonly theme: "light" | "dark";
  readonly ui_state: string;
  readonly environment: EnvironmentManifest;
  readonly nodes: readonly CapturedDomNode[];
}

export interface CaptureArtifactManifest {
  readonly schema: "bulgasari.capture/v1";
  readonly verdict: "pass" | "blocked";
  readonly reason_code: "ENV_INCONCLUSIVE" | null;
  readonly out_dir: string;
  readonly captures: readonly {
    readonly id: string;
    readonly source: string;
    readonly viewport: ViewportSpec;
    readonly theme: "light" | "dark";
    readonly state: string;
    readonly screenshot_rel_path: string;
    readonly snapshot_rel_path: string;
    readonly screenshot_sha256: string;
    readonly manifest_sha256: string;
  }[];
  readonly message?: string;
}

export class EnvInconclusiveError extends Error {
  public readonly reasonCode = "ENV_INCONCLUSIVE" as const;

  constructor(message: string) {
    super(message);
    this.name = "EnvInconclusiveError";
  }
}
