/**
 * Pure Design DNA token synthesis from observed style samples (`src/dna/synthesize.ts`).
 * Zero Playwright, zero filesystem, and zero protocol dependencies.
 */

import { getArchetypePreset, isBuiltinArchetypeId } from "./archetypes.js";
import {
  extractColorLiteralsFromCssValue,
  type OklchColor,
  parseCssColor,
  rgbToOklch,
  roundTo,
} from "./color.js";
import { BulgasariDomainError } from "./errors.js";
import {
  type BulgasariTokensV1,
  type SurfaceElevationSteps,
  validateBulgasariTokensV1,
} from "./schema.js";

export function expectedOuterConcentricRadius(innerRadiusPx: number, paddingPx: number): number {
  return Math.max(0, innerRadiusPx) + Math.max(0, paddingPx);
}

export function expectedInnerConcentricRadius(outerRadiusPx: number, paddingPx: number): number {
  return Math.max(0, outerRadiusPx - Math.max(0, paddingPx));
}

export interface SampledElementStyle {
  readonly tag: string;
  readonly role?: string;
  readonly backgroundColors: readonly string[];
  readonly borderColors: readonly string[];
  readonly textColors: readonly string[];
  readonly fontSizePx?: number;
  readonly lineHeightPx?: number;
  readonly fontFamily?: string;
  readonly fontVariantNumeric?: string;
  readonly paddingsPx: readonly number[];
  readonly gapsPx: readonly number[];
  readonly borderRadiusPx?: number;
  readonly isControl?: boolean;
  readonly isCard?: boolean;
  readonly isModal?: boolean;
  readonly hasHangul?: boolean;
}

export interface RawStyleObservationSet {
  readonly lightSamples: readonly SampledElementStyle[];
  readonly darkSamples: readonly SampledElementStyle[];
}

function median(nums: readonly number[], fallback: number): number {
  if (nums.length === 0) return fallback;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function deriveSurfaceStepsFromColors(
  oklchList: readonly OklchColor[],
  mode: "light" | "dark",
  fallback: SurfaceElevationSteps,
): SurfaceElevationSteps {
  const neutrals = oklchList
    .filter((c) => c.c <= 0.045)
    .map((c) => c.l)
    .filter((l) => (mode === "light" ? l >= 0.65 : l <= 0.45))
    .sort((a, b) => a - b);

  if (neutrals.length === 0) {
    return fallback;
  }

  const uniqueSteps: number[] = [];
  for (const val of neutrals) {
    if (
      uniqueSteps.length === 0 ||
      Math.abs(val - uniqueSteps[uniqueSteps.length - 1]!) >= 0.008
    ) {
      uniqueSteps.push(val);
    }
  }

  if (mode === "light") {
    const canvas = roundTo(uniqueSteps[0] ?? fallback.canvas_l, 3);
    const card2 = roundTo(uniqueSteps[uniqueSteps.length - 1] ?? Math.min(1, canvas + 0.02), 3);
    const midIdx = Math.min(uniqueSteps.length - 1, Math.floor(uniqueSteps.length / 2));
    const rawCard1 =
      uniqueSteps.length >= 2 ? uniqueSteps[midIdx]! : Math.min(1, (canvas + card2) / 2);
    const card1 = roundTo(Math.min(card2, Math.max(canvas, rawCard1)), 3);
    const border = roundTo(Math.max(0.5, canvas - 0.085), 3);
    return { canvas_l: canvas, card1_l: card1, card2_l: card2, border_l: border };
  }

  const canvas = roundTo(uniqueSteps[0] ?? fallback.canvas_l, 3);
  const rawTop =
    uniqueSteps.length >= 2
      ? uniqueSteps[uniqueSteps.length - 1]!
      : Math.min(0.45, canvas + 0.08);
  const card2 = roundTo(Math.max(canvas + 0.04, rawTop), 3);
  const rawCard1 =
    uniqueSteps.length >= 3
      ? uniqueSteps[Math.floor(uniqueSteps.length / 2)]!
      : (canvas + card2) / 2;
  const card1 = roundTo(Math.min(card2, Math.max(canvas, rawCard1)), 3);
  const border = roundTo(Math.min(0.6, card2 + 0.05), 3);
  return { canvas_l: canvas, card1_l: card1, card2_l: card2, border_l: border };
}

/**
 * Pure deterministic synthesizer mapping observed light/dark DOM style samples onto a validated `bulgasari.tokens/v1` document.
 */
export function synthesizeTokensFromObservations(
  obs: RawStyleObservationSet,
  baseArchetypeId = "cockpit-dense",
): BulgasariTokensV1 {
  const seed = isBuiltinArchetypeId(baseArchetypeId)
    ? getArchetypePreset(baseArchetypeId)
    : getArchetypePreset("cockpit-dense");

  const collectBgOklch = (samples: readonly SampledElementStyle[]): OklchColor[] => {
    const out: OklchColor[] = [];
    for (const s of samples) {
      for (const raw of s.backgroundColors) {
        const parsed = parseCssColor(raw);
        if (parsed && parsed.a >= 0.5) {
          out.push(rgbToOklch(parsed));
        }
      }
    }
    return out;
  };

  const lightSteps = deriveSurfaceStepsFromColors(
    collectBgOklch(obs.lightSamples),
    "light",
    seed.surfaces.light,
  );
  const darkSteps = deriveSurfaceStepsFromColors(
    collectBgOklch(obs.darkSamples),
    "dark",
    seed.surfaces.dark,
  );

  const allSamples = [...obs.lightSamples, ...obs.darkSamples];
  const chromaticStops: OklchColor[] = [];
  for (const s of allSamples) {
    for (const raw of [...s.backgroundColors, ...s.textColors, ...s.borderColors]) {
      for (const c of extractColorLiteralsFromCssValue(raw)) {
        if (c.a >= 0.5) {
          const lch = rgbToOklch(c);
          if (lch.c >= 0.06) {
            chromaticStops.push(lch);
          }
        }
      }
    }
  }
  chromaticStops.sort((a, b) => b.c - a.c);
  const topPrimary = chromaticStops[0];
  const primary = topPrimary
    ? {
        l: roundTo(Math.min(0.95, Math.max(0.15, topPrimary.l)), 3),
        c: roundTo(Math.min(0.4, topPrimary.c), 3),
        h: roundTo(topPrimary.h, 1),
      }
    : seed.palette.primary;

  const bodySizes: number[] = [];
  const headingSizes: number[] = [];
  const hangulLineRatios: number[] = [];
  const fontFamiliesSet = new Set<string>();
  let sawTabularNums = false;

  for (const s of allSamples) {
    if (s.fontVariantNumeric && s.fontVariantNumeric.includes("tabular-nums")) {
      sawTabularNums = true;
    }
    if (s.fontFamily) {
      for (const fam of s.fontFamily.split(",")) {
        const cleaned = fam.trim().replace(/^["']|["']$/g, "");
        if (cleaned && fontFamiliesSet.size < 6) {
          fontFamiliesSet.add(cleaned);
        }
      }
    }
    if (s.fontSizePx && s.fontSizePx >= 10 && s.fontSizePx <= 72) {
      const tagLower = s.tag.toLowerCase();
      if (tagLower === "h1" || tagLower === "h2" || tagLower === "h3") {
        headingSizes.push(s.fontSizePx);
      } else if (
        tagLower === "p" ||
        tagLower === "body" ||
        tagLower === "span" ||
        tagLower === "li" ||
        tagLower === "td"
      ) {
        bodySizes.push(s.fontSizePx);
      }
      if (s.hasHangul && s.lineHeightPx && s.lineHeightPx > 0) {
        const ratio = s.lineHeightPx / s.fontSizePx;
        if (ratio >= 1.2 && ratio <= 2.5) {
          hangulLineRatios.push(ratio);
        }
      }
    }
  }

  const basePx = Math.min(24, Math.max(10, Math.round(median(bodySizes, seed.typography.base_px))));
  let scaleRatio = seed.typography.scale_ratio;
  if (headingSizes.length > 0) {
    const maxHeading = Math.max(...headingSizes);
    const est = Math.cbrt(Math.max(1.15, maxHeading / basePx));
    if (est >= 1.1 && est <= 1.8) {
      scaleRatio = roundTo(est, 3);
    }
  }

  const minHangulLh =
    hangulLineRatios.length > 0
      ? roundTo(Math.max(1.35, Math.min(...hangulLineRatios)), 2)
      : seed.typography.min_hangul_line_height;

  const rawSpacings: number[] = [];
  for (const s of allSamples) {
    for (const v of [...s.paddingsPx, ...s.gapsPx]) {
      const rounded = Math.round(v);
      if (rounded >= 4 && rounded <= 128) {
        rawSpacings.push(rounded);
      }
    }
  }
  let spacingGrid = [...seed.spacing_grid_px];
  if (rawSpacings.length >= 2) {
    const quantized = Array.from(
      new Set(rawSpacings.map((v) => Math.max(4, Math.round(v / 4) * 4))),
    ).sort((a, b) => a - b);
    if (quantized.length >= 2) {
      spacingGrid = quantized.slice(0, 8);
    }
  }

  const controlRadii: number[] = [];
  const cardRadii: number[] = [];
  const modalRadii: number[] = [];
  for (const s of allSamples) {
    const r = s.borderRadiusPx;
    if (r === undefined || r <= 0 || r >= 999) continue;
    if (s.isModal) modalRadii.push(Math.round(r));
    else if (s.isCard) cardRadii.push(Math.round(r));
    else if (s.isControl) controlRadii.push(Math.round(r));
  }

  const rControl = Math.round(median(controlRadii, seed.radii_px.control));
  const typicalCardPad = spacingGrid[1] ?? 8;
  const rCardRaw = Math.round(
    median(cardRadii, expectedOuterConcentricRadius(rControl, typicalCardPad)),
  );
  const rCard = Math.max(rControl, rCardRaw);
  const rModalRaw = Math.round(
    median(modalRadii, expectedOuterConcentricRadius(rCard, spacingGrid[0] ?? 4)),
  );
  const rModal = Math.max(rCard, rModalRaw);

  const candidate: BulgasariTokensV1 = {
    schema: "bulgasari.tokens/v1",
    archetype: isBuiltinArchetypeId(baseArchetypeId) ? baseArchetypeId : "extracted-custom",
    surfaces: { light: lightSteps, dark: darkSteps },
    palette: {
      primary,
      neutral_chroma_max: seed.palette.neutral_chroma_max,
      color_tolerance_de_ok: seed.palette.color_tolerance_de_ok,
    },
    typography: {
      base_px: basePx,
      scale_ratio: scaleRatio,
      tabular_nums: sawTabularNums ? "mandatory" : seed.typography.tabular_nums,
      min_hangul_line_height: minHangulLh,
      font_families:
        fontFamiliesSet.size > 0
          ? Array.from(fontFamiliesSet)
          : [...seed.typography.font_families],
    },
    spacing_grid_px: spacingGrid,
    radii_px: { control: rControl, card: rCard, modal: rModal },
  };

  const validated = validateBulgasariTokensV1(candidate);
  if (!validated.valid) {
    throw new BulgasariDomainError(
      "INTERNAL_ERROR",
      `Extracted tokens failed schema check: ${validated.errors.join("; ")}`,
    );
  }
  return validated.value;
}

/**
 * Pure offline fallback CSS parser for static HTML strings when headless Chromium is unavailable.
 */
export function parseStaticHtmlStyles(htmlText: string): RawStyleObservationSet {
  const bgColors: string[] = [];
  const textColors: string[] = [];
  const borderColors: string[] = [];
  const paddings: number[] = [];
  const gaps: number[] = [];
  const radii: number[] = [];
  let fontSize: number | undefined;
  let fontFamily: string | undefined;
  let fontVariantNumeric: string | undefined;

  for (const m of htmlText.matchAll(/background(?:-color)?\s*:\s*([^;}"']+)/gi)) {
    bgColors.push(m[1]!.trim());
  }
  for (const m of htmlText.matchAll(/(?:^|[;{\s])color\s*:\s*([^;}"']+)/gim)) {
    textColors.push(m[1]!.trim());
  }
  for (const m of htmlText.matchAll(/border(?:-color)?\s*:\s*([^;}"']+)/gi)) {
    borderColors.push(m[1]!.trim());
  }
  for (const m of htmlText.matchAll(/padding(?:-(?:top|right|bottom|left))?\s*:\s*(\d+(?:\.\d+)?)px/gi)) {
    paddings.push(Number.parseFloat(m[1]!));
  }
  for (const m of htmlText.matchAll(/gap\s*:\s*(\d+(?:\.\d+)?)px/gi)) {
    gaps.push(Number.parseFloat(m[1]!));
  }
  for (const m of htmlText.matchAll(/border-radius\s*:\s*(\d+(?:\.\d+)?)px/gi)) {
    radii.push(Number.parseFloat(m[1]!));
  }
  const fsMatch = /font-size\s*:\s*(\d+(?:\.\d+)?)px/i.exec(htmlText);
  if (fsMatch) fontSize = Number.parseFloat(fsMatch[1]!);
  const ffMatch = /font-family\s*:\s*([^;}"']+)/i.exec(htmlText);
  if (ffMatch) fontFamily = ffMatch[1]!.trim();
  if (/tabular-nums/i.test(htmlText)) {
    fontVariantNumeric = "tabular-nums";
  }

  const sample: SampledElementStyle = {
    tag: "body",
    backgroundColors: bgColors,
    borderColors,
    textColors,
    ...(fontSize !== undefined ? { fontSizePx: fontSize } : {}),
    ...(fontFamily !== undefined ? { fontFamily } : {}),
    ...(fontVariantNumeric !== undefined ? { fontVariantNumeric } : {}),
    paddingsPx: paddings,
    gapsPx: gaps,
    ...(radii[0] !== undefined ? { borderRadiusPx: radii[0], isControl: true } : {}),
    hasHangul: /[\uAC00-\uD7A3]/.test(htmlText),
  };

  return { lightSamples: [sample], darkSamples: [sample] };
}
