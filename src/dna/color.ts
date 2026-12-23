/**
 * Exact perceptual color science equations (`src/dna/color.ts`):
 * - CSS color parsing (`#hex`, `rgb/rgba`, `hsl/hsla`, `oklch`, named colors)
 * - sRGB -> Linear sRGB -> OKLab -> OKLCH & Euclidean deltaE_OK
 * - Alpha compositing & APCA SAPC-4g (`0.0.98G-4g`) perceptual contrast (`Lc`)
 */

export interface RgbColor {
  readonly r: number; // [0, 255]
  readonly g: number; // [0, 255]
  readonly b: number; // [0, 255]
}

export interface RgbaColor extends RgbColor {
  readonly a: number; // [0, 1]
}

export interface OklabColor {
  readonly l: number; // [0, 1]
  readonly a: number;
  readonly b: number;
}

export interface OklchColor {
  readonly l: number; // [0, 1]
  readonly c: number; // >= 0
  readonly h: number; // [0, 360)
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function srgbChannelToLinear(channel8Bit: number): number {
  const c = clamp(channel8Bit / 255, 0, 1);
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function linearChannelToSrgb(linearVal: number): number {
  const c = clamp(linearVal, 0, 1);
  const companded = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return clamp(companded * 255, 0, 255);
}

export function rgbToOklab(rgb: RgbColor): OklabColor {
  const r = srgbChannelToLinear(rgb.r);
  const g = srgbChannelToLinear(rgb.g);
  const b = srgbChannelToLinear(rgb.b);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  return { l: L, a: A, b: B };
}

export function oklabToRgb(lab: OklabColor): RgbColor {
  const l_ = lab.l + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const m_ = lab.l - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const s_ = lab.l - 0.0894841775 * lab.a - 1.291485548 * lab.b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return {
    r: linearChannelToSrgb(rLin),
    g: linearChannelToSrgb(gLin),
    b: linearChannelToSrgb(bLin),
  };
}

export function oklabToOklch(lab: OklabColor): OklchColor {
  const c = Math.hypot(lab.a, lab.b);
  if (c < 0.0001) {
    return { l: lab.l, c, h: 0 };
  }
  const h = ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360;
  return { l: lab.l, c, h };
}

export function oklchToOklab(lch: OklchColor): OklabColor {
  const rad = (lch.h * Math.PI) / 180;
  return {
    l: lch.l,
    a: lch.c * Math.cos(rad),
    b: lch.c * Math.sin(rad),
  };
}

export function rgbToOklch(rgb: RgbColor): OklchColor {
  return oklabToOklch(rgbToOklab(rgb));
}

export function oklchToRgb(lch: OklchColor): RgbColor {
  return oklabToRgb(oklchToOklab(lch));
}

export function deltaEOkLab(c1: OklabColor, c2: OklabColor): number {
  return Math.hypot(c1.l - c2.l, c1.a - c2.a, c1.b - c2.b);
}

export function deltaEOkRgb(c1: RgbColor, c2: RgbColor): number {
  return deltaEOkLab(rgbToOklab(c1), rgbToOklab(c2));
}

export function compositeOver(fg: RgbaColor, bg: RgbColor): RgbColor {
  const alpha = clamp(fg.a, 0, 1);
  if (alpha >= 0.9999) {
    return { r: fg.r, g: fg.g, b: fg.b };
  }
  if (alpha <= 0.0001) {
    return bg;
  }
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
  };
}

/**
 * APCA `0.0.98G-4g` (SAPC-4g) screen luminance (`mainTRC = 2.4`).
 */
export function apcaScreenLuminance(rgb: RgbColor): number {
  const sR = clamp(rgb.r / 255, 0, 1);
  const sG = clamp(rgb.g / 255, 0, 1);
  const sB = clamp(rgb.b / 255, 0, 1);
  return 0.2126729 * sR ** 2.4 + 0.7151522 * sG ** 2.4 + 0.072175 * sB ** 2.4;
}

function apcaSoftBlackClamp(y: number): number {
  const blkThrs = 0.022;
  const blkClmp = 1.414;
  return y < blkThrs ? y + (blkThrs - y) ** blkClmp : y;
}

/**
 * Computes signed APCA `Lc` (`0.0.98G-4g`) perceptual lightness contrast for `textFg` rendered over opaque `bg`.
 * Positive `Lc` indicates dark text on light background (`BoW`); negative `Lc` indicates light text on dark background (`WoB`).
 */
export function apcaContrastLc(textFg: RgbaColor | RgbColor, bg: RgbColor): number {
  const compositedFg: RgbColor =
    "a" in textFg ? compositeOver(textFg, bg) : textFg;

  const yTxt = apcaSoftBlackClamp(apcaScreenLuminance(compositedFg));
  const yBg = apcaSoftBlackClamp(apcaScreenLuminance(bg));

  if (Math.abs(yBg - yTxt) < 0.0005) {
    return 0;
  }

  if (yBg > yTxt) {
    // Normal polarity (BoW: dark text on light surface)
    const sapc = (yBg ** 0.56 - yTxt ** 0.57) * 1.14;
    return sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
  }

  // Reverse polarity (WoB: light text on dark surface)
  const sapc = (yBg ** 0.65 - yTxt ** 0.62) * 1.14;
  return sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
}

const NAMED_CSS_COLORS: Readonly<Record<string, RgbaColor>> = {
  transparent: { r: 0, g: 0, b: 0, a: 0 },
  black: { r: 0, g: 0, b: 0, a: 1 },
  white: { r: 255, g: 255, b: 255, a: 1 },
  red: { r: 255, g: 0, b: 0, a: 1 },
  green: { r: 0, g: 128, b: 0, a: 1 },
  blue: { r: 0, g: 0, b: 255, a: 1 },
  yellow: { r: 255, g: 255, b: 0, a: 1 },
  cyan: { r: 0, g: 255, b: 255, a: 1 },
  magenta: { r: 255, g: 0, b: 255, a: 1 },
  gray: { r: 128, g: 128, b: 128, a: 1 },
  grey: { r: 128, g: 128, b: 128, a: 1 },
  silver: { r: 192, g: 192, b: 192, a: 1 },
};

function parseAlphaToken(raw: string | undefined): number | null {
  if (raw === undefined) return 1;
  const trimmed = raw.trim();
  if (trimmed.endsWith("%")) {
    const pct = Number.parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(pct) ? clamp(pct / 100, 0, 1) : null;
  }
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) ? clamp(num, 0, 1) : null;
}

function parseRgbChannelToken(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.endsWith("%")) {
    const pct = Number.parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(pct) ? clamp((pct / 100) * 255, 0, 255) : null;
  }
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) ? clamp(num, 0, 255) : null;
}

function hslToRgb(hDeg: number, sNorm: number, lNorm: number): RgbColor {
  const h = ((hDeg % 360) + 360) % 360;
  const s = clamp(sNorm, 0, 1);
  const l = clamp(lNorm, 0, 1);
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (h < 60) [r1, g1, b1] = [c, x, 0];
  else if (h < 120) [r1, g1, b1] = [x, c, 0];
  else if (h < 180) [r1, g1, b1] = [0, c, x];
  else if (h < 240) [r1, g1, b1] = [0, x, c];
  else if (h < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  return {
    r: clamp((r1 + m) * 255, 0, 255),
    g: clamp((g1 + m) * 255, 0, 255),
    b: clamp((b1 + m) * 255, 0, 255),
  };
}

/**
 * Parses CSS color literals (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`, `hsl()`, `hsla()`, `oklch()`, named colors).
 */
export function parseCssColor(input: string): RgbaColor | null {
  const raw = input.trim().toLowerCase();
  if (!raw || raw === "none" || raw === "currentcolor" || raw === "inherit" || raw === "initial") {
    return null;
  }

  const named = NAMED_CSS_COLORS[raw];
  if (named) {
    return named;
  }

  if (raw.startsWith("#")) {
    const hex = raw.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = Number.parseInt(hex[0]! + hex[0]!, 16);
      const g = Number.parseInt(hex[1]! + hex[1]!, 16);
      const b = Number.parseInt(hex[2]! + hex[2]!, 16);
      const a = hex.length === 4 ? Number.parseInt(hex[3]! + hex[3]!, 16) / 255 : 1;
      if ([r, g, b, a].every(Number.isFinite)) {
        return { r, g, b, a };
      }
      return null;
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = Number.parseInt(hex.slice(0, 2), 16);
      const g = Number.parseInt(hex.slice(2, 4), 16);
      const b = Number.parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b, a].every(Number.isFinite)) {
        return { r, g, b, a };
      }
      return null;
    }
    return null;
  }

  const fnMatch = /^([a-z]+)\((.+)\)$/.exec(raw);
  if (!fnMatch) {
    return null;
  }
  const fnName = fnMatch[1]!;
  const inner = fnMatch[2]!.trim();

  if (fnName === "rgb" || fnName === "rgba") {
    if (inner.includes(",")) {
      const parts = inner.split(",");
      if (parts.length < 3 || parts.length > 4) return null;
      const r = parseRgbChannelToken(parts[0]!);
      const g = parseRgbChannelToken(parts[1]!);
      const b = parseRgbChannelToken(parts[2]!);
      const a = parseAlphaToken(parts[3]);
      if (r === null || g === null || b === null || a === null) return null;
      return { r, g, b, a };
    }
    const [rgbPart, alphaPart] = inner.split("/");
    const parts = (rgbPart ?? "").trim().split(/\s+/);
    if (parts.length !== 3) return null;
    const r = parseRgbChannelToken(parts[0]!);
    const g = parseRgbChannelToken(parts[1]!);
    const b = parseRgbChannelToken(parts[2]!);
    const a = parseAlphaToken(alphaPart);
    if (r === null || g === null || b === null || a === null) return null;
    return { r, g, b, a };
  }

  if (fnName === "hsl" || fnName === "hsla") {
    let hStr: string | undefined;
    let sStr: string | undefined;
    let lStr: string | undefined;
    let aStr: string | undefined;
    if (inner.includes(",")) {
      const parts = inner.split(",");
      if (parts.length < 3 || parts.length > 4) return null;
      [hStr, sStr, lStr, aStr] = parts;
    } else {
      const [hslPart, alphaPart] = inner.split("/");
      const parts = (hslPart ?? "").trim().split(/\s+/);
      if (parts.length !== 3) return null;
      [hStr, sStr, lStr] = parts;
      aStr = alphaPart;
    }
    const h = Number.parseFloat((hStr ?? "").replace(/deg$/, "").trim());
    const s = Number.parseFloat((sStr ?? "").replace(/%$/, "").trim()) / 100;
    const l = Number.parseFloat((lStr ?? "").replace(/%$/, "").trim()) / 100;
    const a = parseAlphaToken(aStr);
    if (!Number.isFinite(h) || !Number.isFinite(s) || !Number.isFinite(l) || a === null) return null;
    const rgb = hslToRgb(h, s, l);
    return { ...rgb, a };
  }

  if (fnName === "oklch") {
    const [lchPart, alphaPart] = inner.split("/");
    const parts = (lchPart ?? "").trim().split(/[\s,]+/).filter(Boolean);
    if (parts.length !== 3) return null;
    const rawL = parts[0]!;
    const L = rawL.endsWith("%")
      ? Number.parseFloat(rawL.slice(0, -1)) / 100
      : Number.parseFloat(rawL);
    const C = Number.parseFloat(parts[1]!);
    const H = Number.parseFloat(parts[2]!.replace(/deg$/, ""));
    const a = parseAlphaToken(alphaPart);
    if (!Number.isFinite(L) || !Number.isFinite(C) || !Number.isFinite(H) || a === null) return null;
    const rgb = oklchToRgb({ l: clamp(L, 0, 1), c: Math.max(0, C), h: ((H % 360) + 360) % 360 });
    return { ...rgb, a };
  }

  return null;
}

export function extractColorLiteralsFromCssValue(cssValue: string): RgbaColor[] {
  const results: RgbaColor[] = [];
  if (!cssValue) return results;

  const direct = parseCssColor(cssValue);
  if (direct) {
    results.push(direct);
    return results;
  }

  // Extract hex tokens and functional color expressions from gradients / borders / shadows
  const tokenRe = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch)\([^)]+\)/g;
  for (const match of cssValue.matchAll(tokenRe)) {
    const parsed = parseCssColor(match[0]);
    if (parsed) {
      results.push(parsed);
    }
  }
  return results;
}

export function roundTo(val: number, decimals = 3): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}
