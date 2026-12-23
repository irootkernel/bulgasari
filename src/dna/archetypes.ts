/**
 * Four normative built-in Design DNA archetype token presets (`cockpit-dense`, `consumer-clean`, `editorial-calm`, `game-tactile`).
 * Pure domain module (zero protocol or browser dependencies).
 */

import { BulgasariDomainError } from "./errors.js";
import type { BulgasariTokensV1 } from "./schema.js";

export const BUILTIN_ARCHETYPES = [
  "cockpit-dense",
  "consumer-clean",
  "editorial-calm",
  "game-tactile",
] as const;

export type BuiltinArchetypeId = (typeof BUILTIN_ARCHETYPES)[number];

export const ARCHETYPE_PRESETS: Readonly<Record<BuiltinArchetypeId, BulgasariTokensV1>> = {
  "cockpit-dense": {
    schema: "bulgasari.tokens/v1",
    archetype: "cockpit-dense",
    surfaces: {
      light: { canvas_l: 0.98, card1_l: 0.995, card2_l: 1.0, border_l: 0.89 },
      dark: { canvas_l: 0.155, card1_l: 0.195, card2_l: 0.235, border_l: 0.285 },
    },
    palette: {
      primary: { l: 0.58, c: 0.16, h: 245.0 },
      neutral_chroma_max: 0.02,
      color_tolerance_de_ok: 0.02,
    },
    typography: {
      base_px: 13,
      scale_ratio: 1.2,
      tabular_nums: "mandatory",
      min_hangul_line_height: 1.35,
      font_families: ["Pretendard", "Inter", "system-ui", "sans-serif"],
    },
    spacing_grid_px: [4, 8, 12, 16, 24, 32],
    radii_px: { control: 6, card: 12, modal: 16 },
  },
  "consumer-clean": {
    schema: "bulgasari.tokens/v1",
    archetype: "consumer-clean",
    surfaces: {
      light: { canvas_l: 0.975, card1_l: 1.0, card2_l: 1.0, border_l: 0.9 },
      dark: { canvas_l: 0.145, card1_l: 0.19, card2_l: 0.23, border_l: 0.28 },
    },
    palette: {
      primary: { l: 0.6, c: 0.15, h: 230.0 },
      neutral_chroma_max: 0.02,
      color_tolerance_de_ok: 0.02,
    },
    typography: {
      base_px: 15,
      scale_ratio: 1.25,
      tabular_nums: "metrics",
      min_hangul_line_height: 1.45,
      font_families: ["Pretendard", "Inter", "system-ui", "sans-serif"],
    },
    spacing_grid_px: [4, 8, 12, 16, 24, 32, 48],
    radii_px: { control: 8, card: 16, modal: 24 },
  },
  "editorial-calm": {
    schema: "bulgasari.tokens/v1",
    archetype: "editorial-calm",
    surfaces: {
      light: { canvas_l: 0.968, card1_l: 0.99, card2_l: 1.0, border_l: 0.885 },
      dark: { canvas_l: 0.16, card1_l: 0.2, card2_l: 0.24, border_l: 0.29 },
    },
    palette: {
      primary: { l: 0.52, c: 0.11, h: 165.0 },
      neutral_chroma_max: 0.02,
      color_tolerance_de_ok: 0.02,
    },
    typography: {
      base_px: 16,
      scale_ratio: 1.333,
      tabular_nums: "optional",
      min_hangul_line_height: 1.6,
      font_families: ["Pretendard", "Source Serif 4", "Georgia", "serif"],
    },
    spacing_grid_px: [8, 16, 24, 32, 48, 64],
    radii_px: { control: 4, card: 12, modal: 20 },
  },
  "game-tactile": {
    schema: "bulgasari.tokens/v1",
    archetype: "game-tactile",
    surfaces: {
      light: { canvas_l: 0.95, card1_l: 0.985, card2_l: 1.0, border_l: 0.86 },
      dark: { canvas_l: 0.13, card1_l: 0.18, card2_l: 0.235, border_l: 0.3 },
    },
    palette: {
      primary: { l: 0.68, c: 0.18, h: 55.0 },
      neutral_chroma_max: 0.025,
      color_tolerance_de_ok: 0.025,
    },
    typography: {
      base_px: 15,
      scale_ratio: 1.25,
      tabular_nums: "hud",
      min_hangul_line_height: 1.4,
      font_families: ["Pretendard", "Inter", "system-ui", "sans-serif"],
    },
    spacing_grid_px: [4, 8, 12, 16, 24, 32],
    radii_px: { control: 10, card: 18, modal: 28 },
  },
};

export function isBuiltinArchetypeId(id: string): id is BuiltinArchetypeId {
  return (BUILTIN_ARCHETYPES as readonly string[]).includes(id);
}

export function getArchetypePreset(id: string): BulgasariTokensV1 {
  if (!isBuiltinArchetypeId(id)) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      `Unknown archetype ${JSON.stringify(id)} (expected one of ${BUILTIN_ARCHETYPES.join(", ")})`,
    );
  }
  return structuredClone(ARCHETYPE_PRESETS[id]);
}
