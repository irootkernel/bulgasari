/**
 * `XRAY-007`: Off-token hardcoded colors & boilerplate AI-slop purple/indigo/blue blocker (`src/critique/rules/token_and_slop.ts`).
 */

import {
  type BulgasariTokensV1,
  deltaEOkLab,
  extractColorLiteralsFromCssValue,
  type OklabColor,
  oklchToOklab,
  oklchToRgb,
  rgbToOklab,
  rgbToOklch,
  roundTo,
} from "../../dna/index.js";
import type { SceneIndex, XrayFinding } from "../types.js";

const BANNED_AI_SLOP_HEXES = [
  { hex: "#6366f1", lab: rgbToOklab({ r: 0x63, g: 0x66, b: 0xf1 }) }, // indigo-500
  { hex: "#8b5cf6", lab: rgbToOklab({ r: 0x8b, g: 0x5c, b: 0xf6 }) }, // violet-500
  { hex: "#a855f7", lab: rgbToOklab({ r: 0xa8, g: 0x55, b: 0xf7 }) }, // purple-500
  { hex: "#3b82f6", lab: rgbToOklab({ r: 0x3b, g: 0x82, b: 0xf6 }) }, // blue-500
] as const;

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

export function evaluateXray007TokenAndSlop(
  index: SceneIndex,
  tokens: BulgasariTokensV1,
  enforcePaletteWarnings: boolean,
): XrayFinding[] {
  const findings: XrayFinding[] = [];
  const declaredLabs = collectDeclaredPaletteLabs(tokens);

  for (const node of index.scene.nodes) {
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

  return findings;
}
