import { describe, expect, it } from "vitest";
import {
  apcaContrastLc,
  BUILTIN_ARCHETYPES,
  compositeOver,
  deltaEOkRgb,
  expectedInnerConcentricRadius,
  expectedOuterConcentricRadius,
  getArchetypePreset,
  oklchToRgb,
  parseCssColor,
  rgbToOklch,
  synthesizeTokensFromObservations,
  validateBulgasariTokensV1,
} from "../../src/dna/index.js";

describe("OKLCH perceptual color math, APCA 0.0.98G-4g contrast, and Design DNA tokens", () => {
  it("matches normative APCA 0.0.98G-4g reference sanity vectors", () => {
    const black = parseCssColor("#000000")!;
    const white = parseCssColor("#ffffff")!;
    const midGray = parseCssColor("#777777")!;

    const bowLc = apcaContrastLc(black, white);
    expect(bowLc).toBeGreaterThanOrEqual(105.9);
    expect(bowLc).toBeLessThanOrEqual(106.2);

    const wobLc = apcaContrastLc(white, black);
    expect(wobLc).toBeLessThanOrEqual(-107.7);
    expect(wobLc).toBeGreaterThanOrEqual(-108.1);

    expect(apcaContrastLc(midGray, midGray)).toBe(0);

    // Alpha-composited foreground over dark surface
    const faintWhite = parseCssColor("rgba(255, 255, 255, 0.25)")!;
    const darkBg = parseCssColor("#1e2028")!;
    const composited = compositeOver(faintWhite, darkBg);
    expect(composited.r).toBeGreaterThan(darkBg.r);
    expect(Math.abs(apcaContrastLc(faintWhite, darkBg))).toBeLessThan(45);
  });

  it("converts sRGB <-> OKLab <-> OKLCH accurately and computes Euclidean deltaE_OK", () => {
    const whiteLch = rgbToOklch({ r: 255, g: 255, b: 255 });
    expect(whiteLch.l).toBeCloseTo(1.0, 4);
    expect(whiteLch.c).toBeLessThan(0.0001);
    expect(whiteLch.h).toBe(0);

    const blackLch = rgbToOklch({ r: 0, g: 0, b: 0 });
    expect(blackLch.l).toBeCloseTo(0.0, 4);

    const inGamutStop = { l: 0.58, c: 0.14, h: 245 };
    const rgb = oklchToRgb(inGamutStop);
    const back = rgbToOklch(rgb);
    expect(back.l).toBeCloseTo(inGamutStop.l, 3);
    expect(back.c).toBeCloseTo(inGamutStop.c, 3);
    expect(deltaEOkRgb(rgb, oklchToRgb(inGamutStop))).toBeLessThan(0.0005);
  });

  it("validates all 4 built-in archetype presets and rejects malformed token schemas", () => {
    expect(BUILTIN_ARCHETYPES).toEqual([
      "cockpit-dense",
      "consumer-clean",
      "editorial-calm",
      "game-tactile",
    ]);

    for (const id of BUILTIN_ARCHETYPES) {
      const preset = getArchetypePreset(id);
      const res = validateBulgasariTokensV1(preset);
      expect(res.valid).toBe(true);
      expect(preset.surfaces.dark.canvas_l).toBeLessThanOrEqual(preset.surfaces.dark.card1_l);
      expect(preset.surfaces.dark.card1_l).toBeLessThanOrEqual(preset.surfaces.dark.card2_l);
    }

    // Inverted dark-mode elevation hierarchy must fail schema check
    const broken = structuredClone(getArchetypePreset("cockpit-dense")) as unknown as Record<
      string,
      unknown
    >;
    broken.surfaces = {
      light: { canvas_l: 0.98, card1_l: 0.995, card2_l: 1.0, border_l: 0.89 },
      dark: { canvas_l: 0.25, card1_l: 0.18, card2_l: 0.23, border_l: 0.28 },
    };
    const badRes = validateBulgasariTokensV1(broken);
    expect(badRes.valid).toBe(false);
  });

  it("computes concentric radii R_outer = R_inner + padding and synthesizes Design DNA from samples", () => {
    expect(expectedOuterConcentricRadius(6, 8)).toBe(14);
    expect(expectedInnerConcentricRadius(16, 8)).toBe(8);

    const synthesized = synthesizeTokensFromObservations(
      {
        lightSamples: [
          {
            tag: "body",
            backgroundColors: ["#f7f8fa", "#ffffff"],
            borderColors: ["#dce0e8"],
            textColors: ["#12141a"],
            fontSizePx: 14,
            lineHeightPx: 22,
            fontFamily: "Pretendard, Inter, sans-serif",
            fontVariantNumeric: "tabular-nums",
            paddingsPx: [8, 16, 24],
            gapsPx: [12, 16],
            borderRadiusPx: 8,
            isControl: true,
            hasHangul: true,
          },
          {
            tag: "h1",
            backgroundColors: [],
            borderColors: [],
            textColors: ["#0d9488"],
            fontSizePx: 28,
            paddingsPx: [16],
            gapsPx: [],
            borderRadiusPx: 16,
            isCard: true,
          },
        ],
        darkSamples: [
          {
            tag: "body",
            backgroundColors: ["#0e1015", "#171a22", "#202430"],
            borderColors: ["#2d3344"],
            textColors: ["#eef1f8"],
            paddingsPx: [8, 16],
            gapsPx: [12],
          },
        ],
      },
      "consumer-clean",
    );

    expect(validateBulgasariTokensV1(synthesized).valid).toBe(true);
    expect(synthesized.typography.base_px).toBe(14);
    expect(synthesized.typography.tabular_nums).toBe("mandatory");
    expect(synthesized.radii_px.control).toBe(8);
    expect(synthesized.radii_px.card).toBeGreaterThanOrEqual(synthesized.radii_px.control);
  });
});
