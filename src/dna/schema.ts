/**
 * Draft 2020-12 `bulgasari.tokens/v1` schema definition, validator, and YAML loader/serializer.
 */

import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { BulgasariDomainError } from "./errors.js";

export type TabularNumsPolicy = "mandatory" | "metrics" | "hud" | "optional";

export interface SurfaceElevationSteps {
  readonly canvas_l: number;
  readonly card1_l: number;
  readonly card2_l: number;
  readonly border_l: number;
}

export interface OklchStop {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

export interface BulgasariTokensV1 {
  readonly schema: "bulgasari.tokens/v1";
  readonly archetype: string;
  readonly surfaces: {
    readonly light: SurfaceElevationSteps;
    readonly dark: SurfaceElevationSteps;
  };
  readonly palette: {
    readonly primary: OklchStop;
    readonly secondary?: OklchStop;
    readonly accent_stops?: readonly OklchStop[];
    readonly neutral_chroma_max: number;
    readonly color_tolerance_de_ok: number;
  };
  readonly typography: {
    readonly base_px: number;
    readonly scale_ratio: number;
    readonly tabular_nums: TabularNumsPolicy;
    readonly min_hangul_line_height: number;
    readonly font_families: readonly string[];
  };
  readonly spacing_grid_px: readonly number[];
  readonly radii_px: {
    readonly control: number;
    readonly card: number;
    readonly modal: number;
  };
}

export const BULGASARI_TOKENS_V1_JSON_SCHEMA = {
  $id: "urn:bulgasari:schema:tokens:v1",
  draft: "2020-12",
  title: "Bulgasari Design DNA Tokens v1",
  type: "object",
  additionalProperties: false,
  required: [
    "schema",
    "archetype",
    "surfaces",
    "palette",
    "typography",
    "spacing_grid_px",
    "radii_px",
  ],
  properties: {
    schema: { const: "bulgasari.tokens/v1" },
    archetype: { type: "string", minLength: 1 },
    surfaces: {
      type: "object",
      additionalProperties: false,
      required: ["light", "dark"],
      properties: {
        light: { $ref: "#/$defs/surfaceSteps" },
        dark: { $ref: "#/$defs/surfaceSteps" },
      },
    },
    palette: {
      type: "object",
      additionalProperties: false,
      required: ["primary", "neutral_chroma_max", "color_tolerance_de_ok"],
      properties: {
        primary: { $ref: "#/$defs/oklchStop" },
        secondary: { $ref: "#/$defs/oklchStop" },
        accent_stops: {
          type: "array",
          items: { $ref: "#/$defs/oklchStop" },
        },
        neutral_chroma_max: { type: "number", minimum: 0, maximum: 0.1 },
        color_tolerance_de_ok: { type: "number", exclusiveMinimum: 0, maximum: 0.25 },
      },
    },
    typography: {
      type: "object",
      additionalProperties: false,
      required: [
        "base_px",
        "scale_ratio",
        "tabular_nums",
        "min_hangul_line_height",
        "font_families",
      ],
      properties: {
        base_px: { type: "number", minimum: 10, maximum: 24 },
        scale_ratio: { type: "number", minimum: 1.05, maximum: 2.0 },
        tabular_nums: { enum: ["mandatory", "metrics", "hud", "optional"] },
        min_hangul_line_height: { type: "number", minimum: 1.2, maximum: 2.5 },
        font_families: {
          type: "array",
          minItems: 1,
          items: { type: "string", minLength: 1 },
        },
      },
    },
    spacing_grid_px: {
      type: "array",
      minItems: 2,
      items: { type: "number", minimum: 1, maximum: 256 },
    },
    radii_px: {
      type: "object",
      additionalProperties: false,
      required: ["control", "card", "modal"],
      properties: {
        control: { type: "number", minimum: 0, maximum: 128 },
        card: { type: "number", minimum: 0, maximum: 128 },
        modal: { type: "number", minimum: 0, maximum: 128 },
      },
    },
  },
  $defs: {
    surfaceSteps: {
      type: "object",
      additionalProperties: false,
      required: ["canvas_l", "card1_l", "card2_l", "border_l"],
      properties: {
        canvas_l: { type: "number", minimum: 0, maximum: 1 },
        card1_l: { type: "number", minimum: 0, maximum: 1 },
        card2_l: { type: "number", minimum: 0, maximum: 1 },
        border_l: { type: "number", minimum: 0, maximum: 1 },
      },
    },
    oklchStop: {
      type: "object",
      additionalProperties: false,
      required: ["l", "c", "h"],
      properties: {
        l: { type: "number", minimum: 0, maximum: 1 },
        c: { type: "number", minimum: 0, maximum: 0.5 },
        h: { type: "number", minimum: 0, maximum: 360 },
      },
    },
  },
} as const;

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function expectFiniteInRange(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  pathPrefix: string,
  errors: string[],
): number {
  const val = obj[key];
  if (typeof val !== "number" || !Number.isFinite(val) || val < min || val > max) {
    errors.push(`${pathPrefix}.${key} must be a number in [${min}, ${max}]`);
    return min;
  }
  return val;
}

function checkNoExtraKeys(
  obj: Record<string, unknown>,
  allowed: readonly string[],
  pathPrefix: string,
  errors: string[],
): void {
  const set = new Set(allowed);
  for (const k of Object.keys(obj)) {
    if (!set.has(k)) {
      errors.push(`${pathPrefix} contains unknown property '${k}'`);
    }
  }
}

function validateSurfaceSteps(
  val: unknown,
  mode: "light" | "dark",
  errors: string[],
): void {
  const p = `surfaces.${mode}`;
  if (!isPlainObject(val)) {
    errors.push(`${p} must be an object`);
    return;
  }
  checkNoExtraKeys(val, ["canvas_l", "card1_l", "card2_l", "border_l"], p, errors);
  const canvasL = expectFiniteInRange(val, "canvas_l", 0, 1, p, errors);
  const card1L = expectFiniteInRange(val, "card1_l", 0, 1, p, errors);
  const card2L = expectFiniteInRange(val, "card2_l", 0, 1, p, errors);
  expectFiniteInRange(val, "border_l", 0, 1, p, errors);

  if (mode === "dark" && (card1L < canvasL - 0.001 || card2L < card1L - 0.001)) {
    errors.push(
      `${p} violates dark-mode elevation hierarchy (expected canvas_l <= card1_l <= card2_l)`,
    );
  }
  if (mode === "light" && (card1L < canvasL - 0.001 || card2L < card1L - 0.001)) {
    errors.push(
      `${p} violates light-mode elevation hierarchy (expected canvas_l <= card1_l <= card2_l)`,
    );
  }
}

function validateOklchStop(val: unknown, pathPrefix: string, errors: string[]): void {
  if (!isPlainObject(val)) {
    errors.push(`${pathPrefix} must be an object`);
    return;
  }
  checkNoExtraKeys(val, ["l", "c", "h"], pathPrefix, errors);
  expectFiniteInRange(val, "l", 0, 1, pathPrefix, errors);
  expectFiniteInRange(val, "c", 0, 0.5, pathPrefix, errors);
  expectFiniteInRange(val, "h", 0, 360, pathPrefix, errors);
}

export function validateBulgasariTokensV1(
  doc: unknown,
): { valid: true; value: BulgasariTokensV1 } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (!isPlainObject(doc)) {
    return { valid: false, errors: ["Document root must be a plain object"] };
  }

  checkNoExtraKeys(
    doc,
    [
      "schema",
      "archetype",
      "surfaces",
      "palette",
      "typography",
      "spacing_grid_px",
      "radii_px",
    ],
    "root",
    errors,
  );

  if (doc.schema !== "bulgasari.tokens/v1") {
    errors.push(`schema must be 'bulgasari.tokens/v1' (got ${JSON.stringify(doc.schema)})`);
  }
  if (typeof doc.archetype !== "string" || doc.archetype.trim() === "") {
    errors.push("archetype must be a non-empty string");
  }

  if (!isPlainObject(doc.surfaces)) {
    errors.push("surfaces must be an object");
  } else {
    checkNoExtraKeys(doc.surfaces, ["light", "dark"], "surfaces", errors);
    validateSurfaceSteps(doc.surfaces.light, "light", errors);
    validateSurfaceSteps(doc.surfaces.dark, "dark", errors);
  }

  if (!isPlainObject(doc.palette)) {
    errors.push("palette must be an object");
  } else {
    checkNoExtraKeys(
      doc.palette,
      ["primary", "secondary", "accent_stops", "neutral_chroma_max", "color_tolerance_de_ok"],
      "palette",
      errors,
    );
    validateOklchStop(doc.palette.primary, "palette.primary", errors);
    if (doc.palette.secondary !== undefined) {
      validateOklchStop(doc.palette.secondary, "palette.secondary", errors);
    }
    if (doc.palette.accent_stops !== undefined) {
      if (!Array.isArray(doc.palette.accent_stops)) {
        errors.push("palette.accent_stops must be an array");
      } else {
        doc.palette.accent_stops.forEach((item, i) =>
          validateOklchStop(item, `palette.accent_stops[${i}]`, errors),
        );
      }
    }
    expectFiniteInRange(doc.palette, "neutral_chroma_max", 0, 0.1, "palette", errors);
    const tol = doc.palette.color_tolerance_de_ok;
    if (typeof tol !== "number" || !Number.isFinite(tol) || tol <= 0 || tol > 0.25) {
      errors.push("palette.color_tolerance_de_ok must be a number in (0, 0.25]");
    }
  }

  if (!isPlainObject(doc.typography)) {
    errors.push("typography must be an object");
  } else {
    checkNoExtraKeys(
      doc.typography,
      ["base_px", "scale_ratio", "tabular_nums", "min_hangul_line_height", "font_families"],
      "typography",
      errors,
    );
    expectFiniteInRange(doc.typography, "base_px", 10, 24, "typography", errors);
    expectFiniteInRange(doc.typography, "scale_ratio", 1.05, 2.0, "typography", errors);
    expectFiniteInRange(doc.typography, "min_hangul_line_height", 1.2, 2.5, "typography", errors);
    const tn = doc.typography.tabular_nums;
    if (tn !== "mandatory" && tn !== "metrics" && tn !== "hud" && tn !== "optional") {
      errors.push("typography.tabular_nums must be one of mandatory | metrics | hud | optional");
    }
    if (
      !Array.isArray(doc.typography.font_families) ||
      doc.typography.font_families.length === 0 ||
      doc.typography.font_families.some((f) => typeof f !== "string" || f.trim() === "")
    ) {
      errors.push("typography.font_families must be a non-empty array of strings");
    }
  }

  if (!Array.isArray(doc.spacing_grid_px) || doc.spacing_grid_px.length < 2) {
    errors.push("spacing_grid_px must be an array of at least 2 positive numbers");
  } else {
    let prev = 0;
    for (let i = 0; i < doc.spacing_grid_px.length; i++) {
      const v = doc.spacing_grid_px[i];
      if (typeof v !== "number" || !Number.isFinite(v) || v < 1 || v > 256) {
        errors.push(`spacing_grid_px[${i}] must be a number in [1, 256]`);
      } else if (v <= prev) {
        errors.push("spacing_grid_px must be strictly ascending");
      } else {
        prev = v;
      }
    }
  }

  if (!isPlainObject(doc.radii_px)) {
    errors.push("radii_px must be an object");
  } else {
    checkNoExtraKeys(doc.radii_px, ["control", "card", "modal"], "radii_px", errors);
    const rControl = expectFiniteInRange(doc.radii_px, "control", 0, 128, "radii_px", errors);
    const rCard = expectFiniteInRange(doc.radii_px, "card", 0, 128, "radii_px", errors);
    const rModal = expectFiniteInRange(doc.radii_px, "modal", 0, 128, "radii_px", errors);
    if (rControl > rCard || rCard > rModal) {
      errors.push("radii_px must satisfy concentric progression control <= card <= modal");
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return { valid: true, value: doc as unknown as BulgasariTokensV1 };
}

export function serializeTokensToYaml(tokens: BulgasariTokensV1): string {
  const check = validateBulgasariTokensV1(tokens);
  if (!check.valid) {
    throw new BulgasariDomainError(
      "SCHEMA_ERROR",
      `Invalid bulgasari.tokens/v1 payload: ${check.errors.join("; ")}`,
    );
  }
  return YAML.stringify(tokens, { lineWidth: 0 });
}

export function loadTokensFromFileOrDir(targetPath: string): BulgasariTokensV1 {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(targetPath);
  } catch {
    throw new BulgasariDomainError("USAGE_ERROR", `Tokens path does not exist: ${targetPath}`);
  }
  if (st.isSymbolicLink()) {
    throw new BulgasariDomainError("SYMLINK_UNSAFE", `Tokens path is a symlink: ${targetPath}`);
  }

  let fileToRead = targetPath;
  if (st.isDirectory()) {
    const entries = fs
      .readdirSync(targetPath)
      .filter((name) => name.endsWith(".yaml") || name.endsWith(".yml") || name.endsWith(".json"))
      .sort();
    if (entries.length === 0) {
      throw new BulgasariDomainError("USAGE_ERROR", `No token YAML/JSON files found in ${targetPath}`);
    }
    const baseCandidate = entries.find((e) => e.startsWith("base.")) ?? entries[0]!;
    fileToRead = path.join(targetPath, baseCandidate);
    if (fs.lstatSync(fileToRead).isSymbolicLink()) {
      throw new BulgasariDomainError("SYMLINK_UNSAFE", `Token file is a symlink: ${fileToRead}`);
    }
  }

  const raw = fs.readFileSync(fileToRead, "utf8");
  let parsed: unknown;
  try {
    parsed = fileToRead.endsWith(".json") ? JSON.parse(raw) : YAML.parse(raw);
  } catch (err) {
    throw new BulgasariDomainError(
      "SCHEMA_ERROR",
      `Failed to parse token file ${fileToRead}: ${(err as Error).message}`,
    );
  }
  const validated = validateBulgasariTokensV1(parsed);
  if (!validated.valid) {
    throw new BulgasariDomainError(
      "SCHEMA_ERROR",
      `Invalid token schema in ${fileToRead}: ${validated.errors.join("; ")}`,
    );
  }
  return validated.value;
}

export function validateTokensDirectory(tokensDir: string): { valid: boolean; message: string } {
  try {
    const entries = fs
      .readdirSync(tokensDir)
      .filter((n) => n.endsWith(".yaml") || n.endsWith(".yml") || n.endsWith(".json"))
      .sort();
    if (entries.length === 0) {
      return { valid: true, message: `design/tokens directory exists (0 token files)` };
    }
    for (const entry of entries) {
      loadTokensFromFileOrDir(path.join(tokensDir, entry));
    }
    return {
      valid: true,
      message: `Validated ${entries.length} bulgasari.tokens/v1 file(s) in ${tokensDir}`,
    };
  } catch (err) {
    return {
      valid: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
