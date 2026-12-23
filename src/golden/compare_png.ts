/**
 * Pure PNG pixel comparison engine using `pngjs` and `pixelmatch` (`threshold: 0.1` YIQ perceptual delta) (`src/golden/compare_png.ts`).
 * Testable purely in-memory without launching a browser (`AQTEST-005`).
 */

import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { roundTo } from "../dna/color.js";

export interface PngComparisonResult {
  readonly dimensionMismatch: boolean;
  readonly diffPixels: number;
  readonly totalPixels: number;
  readonly diffRatio: number;
  readonly diffPngBytes: Buffer | null;
  readonly baselineDims: { readonly width: number; readonly height: number };
  readonly candidateDims: { readonly width: number; readonly height: number };
}

export function comparePngBuffers(
  baselineBytes: Buffer,
  candidateBytes: Buffer,
  writeDiffPng = false,
): PngComparisonResult {
  const basePng = PNG.sync.read(baselineBytes);
  const candPng = PNG.sync.read(candidateBytes);

  const totalPixels = basePng.width * basePng.height;
  if (basePng.width !== candPng.width || basePng.height !== candPng.height) {
    return {
      dimensionMismatch: true,
      diffPixels: Math.max(totalPixels, candPng.width * candPng.height),
      totalPixels: Math.max(1, totalPixels),
      diffRatio: 1,
      diffPngBytes: null,
      baselineDims: { width: basePng.width, height: basePng.height },
      candidateDims: { width: candPng.width, height: candPng.height },
    };
  }

  const diffOut = writeDiffPng ? new PNG({ width: basePng.width, height: basePng.height }) : null;
  const diffPixels = pixelmatch(
    basePng.data,
    candPng.data,
    diffOut ? diffOut.data : null,
    basePng.width,
    basePng.height,
    { threshold: 0.1 },
  );
  const diffRatio = totalPixels > 0 ? roundTo(diffPixels / totalPixels, 6) : 0;

  return {
    dimensionMismatch: false,
    diffPixels,
    totalPixels,
    diffRatio,
    diffPngBytes: diffOut ? PNG.sync.write(diffOut) : null,
    baselineDims: { width: basePng.width, height: basePng.height },
    candidateDims: { width: candPng.width, height: candPng.height },
  };
}
