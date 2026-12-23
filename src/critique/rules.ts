/**
 * Pure deterministic 7-point Designer X-Ray (`XRAY-001`..`007`) evaluator (`src/critique/rules.ts`).
 * Testable purely in-memory without launching a browser (`AQTEST-004`).
 */

import type { BoundingBox, CapturedDomNode, CapturedScene, ViewportSpec } from "../capture/types.js";
import {
  apcaContrastLc,
  type BulgasariTokensV1,
  deltaEOkLab,
  extractColorLiteralsFromCssValue,
  type OklabColor,
  oklchToOklab,
  oklchToRgb,
  parseCssColor,
  rgbToOklab,
  rgbToOklch,
  roundTo,
} from "../dna/index.js";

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

const BANNED_AI_SLOP_HEXES = [
  { hex: "#6366f1", lab: rgbToOklab({ r: 0x63, g: 0x66, b: 0xf1 }) }, // indigo-500
  { hex: "#8b5cf6", lab: rgbToOklab({ r: 0x8b, g: 0x5c, b: 0xf6 }) }, // violet-500
  { hex: "#a855f7", lab: rgbToOklab({ r: 0xa8, g: 0x55, b: 0xf7 }) }, // purple-500
  { hex: "#3b82f6", lab: rgbToOklab({ r: 0x3b, g: 0x82, b: 0xf6 }) }, // blue-500
] as const;

const HANGUL_SYLLABLE_RE = /[\uAC00-\uD7A3]/;
const SINGLE_HANGUL_ORPHAN_RE = /^[\uAC00-\uD7A3][.?!…,"')\]»]*$/;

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

function collectDeclaredPaletteLabs(tokens: BulgasariTokensV1): OklabColor[] {
  const stops = [
    tokens.palette.primary,
    ...(tokens.palette.secondary ? [tokens.palette.secondary] : []),
    ...(tokens.palette.accent_stops ?? []),
  ];
  const out: OklabColor[] = [];
  for (const s of stops) {
    out.push(oklchToOklab(s));
    out.push(rgbToOklab(oklchToRgb(s)));
  }
  return out;
}

export interface EvaluateXrayOptions {
  readonly strict?: boolean;
  readonly enforceExplicitTokenPalette?: boolean;
}

/**
 * Evaluates a `CapturedScene` against `tokens` under all 7 Designer X-Ray rules (`XRAY-001`..`007`).
 */
export function evaluateXrayScene(
  scene: CapturedScene,
  tokens: BulgasariTokensV1,
  options: EvaluateXrayOptions = {},
): BulgasariCritiqueV1 {
  const strict = options.strict === true;
  const enforcePaletteWarnings = options.enforceExplicitTokenPalette === true;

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

  const findings: XrayFinding[] = [];

  // ---------------------------------------------------------------------------
  // XRAY-001: Spacing & Concentric Radius Entropy
  // ---------------------------------------------------------------------------
  const pendingSpacingViolations: Array<{
    node: CapturedDomNode;
    prop: string;
    value: number;
    nearest: number;
    delta: number;
  }> = [];

  for (const node of scene.nodes) {
    const isContainer =
      node.tag !== "span" &&
      node.tag !== "strong" &&
      node.tag !== "em" &&
      node.tag !== "b" &&
      node.tag !== "i" &&
      ((childrenByParent.get(node.id)?.length ?? 0) > 0 ||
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

    // Concentric nested radius check: R_inner <= max(0, R_outer - inner_offset) + 2 (pills >= 999 and compact inline controls exempt)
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
        const outer: CapturedDomNode | null = nodeById.get(ancId) ?? null;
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

  // ---------------------------------------------------------------------------
  // XRAY-002: Visual Hierarchy & Primary CTA Dominance
  // ---------------------------------------------------------------------------
  const primaryCtasByScope = new Map<string, Array<{ node: CapturedDomNode; chroma: number }>>();
  const minHeadingPx = roundTo(1.15 * tokens.typography.base_px, 2);

  for (const node of scene.nodes) {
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
                : `fold:${Math.max(0, Math.floor(node.bbox.y / Math.max(1, scene.viewport.height)))}`;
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

  // ---------------------------------------------------------------------------
  // XRAY-003: APCA Perceptual Contrast (`Lc`) & Dark-Mode Surface Inversion
  // ---------------------------------------------------------------------------
  for (const node of scene.nodes) {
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
            remediation: `Adjust foreground/background contrast so |Lc| >= 45.0`,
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
          const parentNode = nodeById.get(node.parentId);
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

  // ---------------------------------------------------------------------------
  // XRAY-004: Optical & 1-4px Edge Alignment Jitter
  // ---------------------------------------------------------------------------
  const jitterSeverity: "blocking" | "warning" = strict ? "blocking" : "warning";
  for (const [, siblings] of childrenByParent.entries()) {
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

        // Row siblings: horizontally separated, near-equal top Y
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

        // Column siblings: vertically separated, near-equal left X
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

  // ---------------------------------------------------------------------------
  // XRAY-005: Korean Typography Hygiene (`word-break: keep-all`, line-height, 1-syllable orphans)
  // ---------------------------------------------------------------------------
  for (const node of scene.nodes) {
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

  // ---------------------------------------------------------------------------
  // XRAY-006: Content-Stress Overflow & Grid Card Symmetry
  // ---------------------------------------------------------------------------
  for (const node of scene.nodes) {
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

    // Multi-column CSS Grid row height symmetry check
    if (node.display.includes("grid")) {
      const gridChildren = (childrenByParent.get(node.id) ?? []).filter(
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
        // Ensure multiple columns (distinct X positions)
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

  // ---------------------------------------------------------------------------
  // XRAY-007: Off-Token Hardcoded Hex & AI-Slop Purple-Blue Blocker
  // ---------------------------------------------------------------------------
  const declaredLabs = collectDeclaredPaletteLabs(tokens);

  for (const node of scene.nodes) {
    const colorSources: Array<{ prop: string; value: string }> = [
      { prop: "background-color", value: node.backgroundColor },
      { prop: "background-image", value: node.backgroundImage },
    ];
    if (node.borderWidthPx > 0) {
      colorSources.push({ prop: "border-color", value: node.borderColor });
    }
    if (
      node.directText.length > 0 &&
      (node.tag === "button" || node.tag === "a" || node.tag === "h1" || node.tag === "h2")
    ) {
      colorSources.push({ prop: "color", value: node.textColor });
    }

    let flaggedSlopOnNode = false;
    let flaggedOffTokenOnNode = false;

    for (const src of colorSources) {
      if (!src.value || src.value === "none") continue;
      const literals = extractColorLiteralsFromCssValue(src.value);
      for (const rgba of literals) {
        if (rgba.a < 0.25) continue;
        const lab = rgbToOklab(rgba);
        const lch = rgbToOklch(rgba);

        const minTokenDe =
          declaredLabs.length > 0
            ? Math.min(...declaredLabs.map((tLab) => deltaEOkLab(lab, tLab)))
            : Number.POSITIVE_INFINITY;

        // Check unapproved boilerplate AI-slop purple/indigo/blue stops (deltaE_OK <= 0.03)
        if (!flaggedSlopOnNode) {
          for (const slop of BANNED_AI_SLOP_HEXES) {
            const deSlop = deltaEOkLab(lab, slop.lab);
            const approvedInTokens = declaredLabs.some(
              (tLab) => deltaEOkLab(tLab, slop.lab) <= 0.035,
            );
            if (deSlop <= 0.03 && !approvedInTokens) {
              flaggedSlopOnNode = true;
              findings.push({
                rule_id: "XRAY-007",
                category: "off_token_slop_blocker",
                severity: "blocking",
                selector: node.selector,
                logical_id: node.logicalId,
                bbox: node.bbox,
                measured: {
                  property: src.prop,
                  matched_slop_hex: slop.hex,
                  delta_e_ok: roundTo(deSlop, 4),
                },
                message: `Unapproved boilerplate AI-slop accent (${slop.hex}, deltaE_OK=${roundTo(deSlop, 3)}) detected on ${src.prop}`,
                remediation: `Replace hardcoded ${slop.hex} stop with declared design/tokens primary OKLCH (${tokens.palette.primary.l}, ${tokens.palette.primary.c}, ${tokens.palette.primary.h})`,
              });
              break;
            }
          }
        }

        if (
          !flaggedSlopOnNode &&
          !flaggedOffTokenOnNode &&
          enforcePaletteWarnings &&
          lch.c > tokens.palette.neutral_chroma_max + 0.005 &&
          minTokenDe > tokens.palette.color_tolerance_de_ok
        ) {
          flaggedOffTokenOnNode = true;
          findings.push({
            rule_id: "XRAY-007",
            category: "off_token_slop_blocker",
            severity: "warning",
            selector: node.selector,
            logical_id: node.logicalId,
            bbox: node.bbox,
            measured: {
              property: src.prop,
              min_token_delta_e_ok: roundTo(minTokenDe, 4),
              tolerance_de_ok: tokens.palette.color_tolerance_de_ok,
            },
            message: `Chromatic ${src.prop} (C=${roundTo(lch.c, 3)}) exceeds token tolerance deltaE_OK ${roundTo(minTokenDe, 3)} > ${tokens.palette.color_tolerance_de_ok}`,
            remediation: "Bind color to a declared design/tokens palette stop or register the semantic accent token",
          });
        }
      }
    }
  }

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
