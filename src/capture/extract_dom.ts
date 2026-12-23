/**
 * Computed-CSS Design DNA extraction application service (`src/capture/extract_dom.ts`).
 * Bridges Playwright Computed-CSS inspection (`src/capture/browser.ts`) with pure domain synthesis (`src/dna/`).
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser } from "playwright-core";
import {
  BulgasariDomainError,
  type BulgasariTokensV1,
  getArchetypePreset,
  isBuiltinArchetypeId,
  parseStaticHtmlStyles,
  type RawStyleObservationSet,
  type SampledElementStyle,
  serializeTokensToYaml,
  synthesizeTokensFromObservations,
} from "../dna/index.js";
import { closeBrowserSafely, launchDeterministicChromium } from "./browser.js";

function resolveLocalSourceToUrl(
  fromArg: string,
  cwd: string,
): { url: string; htmlFile: string | null } {
  const trimmed = fromArg.trim();
  if (trimmed.toLowerCase().startsWith("file://")) {
    return { url: trimmed, htmlFile: null };
  }
  const httpLocalRe = /^ht{2}ps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i;
  const anyProtoRe = /^[a-z][a-z0-9+.-]*:\/\//i;
  if (anyProtoRe.test(trimmed)) {
    if (!httpLocalRe.test(trimmed)) {
      throw new BulgasariDomainError(
        "USAGE_ERROR",
        `External remote URLs are forbidden in offline bulgasari (${fromArg}); pass a local HTML path or localhost URL`,
      );
    }
    return { url: trimmed, htmlFile: null };
  }

  const resolved = path.isAbsolute(fromArg) ? fromArg : path.resolve(cwd, fromArg);
  let st: fs.Stats;
  try {
    st = fs.lstatSync(resolved);
  } catch {
    throw new BulgasariDomainError("USAGE_ERROR", `--from file does not exist: ${fromArg}`);
  }
  if (st.isSymbolicLink()) {
    throw new BulgasariDomainError("SYMLINK_UNSAFE", `--from file is a symlink: ${resolved}`);
  }
  const targetHtml = st.isDirectory() ? path.join(resolved, "index.html") : resolved;
  if (!fs.existsSync(targetHtml)) {
    throw new BulgasariDomainError("USAGE_ERROR", `--from HTML file not found: ${targetHtml}`);
  }
  return { url: pathToFileURL(targetHtml).toString(), htmlFile: targetHtml };
}

async function sampleSchemeStyles(
  url: string,
  colorScheme: "light" | "dark",
  env: NodeJS.ProcessEnv,
): Promise<SampledElementStyle[]> {
  let browser: Browser | null = null;
  try {
    browser = await launchDeterministicChromium(env);
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme,
      reducedMotion: "reduce",
      locale: "ko-KR",
    });
    try {
      const page = await context.newPage();
      await page.route("**/*", async (route) => {
        const reqUrl = route.request().url();
        if (
          reqUrl.startsWith("file://") ||
          reqUrl.startsWith("data:") ||
          /^ht{2}ps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(reqUrl)
        ) {
          await route.continue();
        } else {
          await route.abort("blockedbyclient");
        }
      });
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 10_000 });
      await page.evaluate(async () => {
        if (document.fonts?.ready) {
          await document.fonts.ready;
        }
      });

      return await page.evaluate(() => {
        const out: Array<{
          tag: string;
          role?: string;
          backgroundColors: string[];
          borderColors: string[];
          textColors: string[];
          fontSizePx?: number;
          lineHeightPx?: number;
          fontFamily?: string;
          fontVariantNumeric?: string;
          paddingsPx: number[];
          gapsPx: number[];
          borderRadiusPx?: number;
          isControl?: boolean;
          isCard?: boolean;
          isModal?: boolean;
          hasHangul?: boolean;
        }> = [];

        const elements = Array.from(document.querySelectorAll("*")).slice(0, 250);
        for (const el of elements) {
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) continue;
          const cs = window.getComputedStyle(el);
          if (cs.display === "none" || cs.visibility === "hidden") continue;

          const tag = el.tagName.toLowerCase();
          const role = el.getAttribute("role") ?? undefined;
          const cls = (el.getAttribute("class") ?? "").toLowerCase();

          const parsePx = (v: string): number | undefined => {
            const n = Number.parseFloat(v);
            return Number.isFinite(n) ? n : undefined;
          };

          const pads = [
            parsePx(cs.paddingTop),
            parsePx(cs.paddingRight),
            parsePx(cs.paddingBottom),
            parsePx(cs.paddingLeft),
          ].filter((n): n is number => n !== undefined && n > 0);
          const gaps = [parsePx(cs.rowGap), parsePx(cs.columnGap)].filter(
            (n): n is number => n !== undefined && n > 0,
          );
          const radius = parsePx(cs.borderTopLeftRadius);
          const fontSizePx = parsePx(cs.fontSize);
          const lineHeightPx = parsePx(cs.lineHeight);
          const text = (el.textContent ?? "").slice(0, 200);

          const isModal =
            tag === "dialog" || role === "dialog" || cls.includes("modal") || cls.includes("dialog");
          const isControl =
            tag === "button" ||
            tag === "input" ||
            tag === "select" ||
            role === "button" ||
            cls.includes("btn");
          const isCard =
            !isModal &&
            !isControl &&
            (tag === "article" ||
              tag === "section" ||
              cls.includes("card") ||
              cls.includes("panel") ||
              (radius !== undefined && radius > 0 && rect.width >= 160 && rect.height >= 80));

          out.push({
            tag,
            ...(role ? { role } : {}),
            backgroundColors: cs.backgroundColor ? [cs.backgroundColor] : [],
            borderColors: cs.borderTopColor ? [cs.borderTopColor] : [],
            textColors: cs.color ? [cs.color] : [],
            ...(fontSizePx !== undefined ? { fontSizePx } : {}),
            ...(lineHeightPx !== undefined ? { lineHeightPx } : {}),
            ...(cs.fontFamily ? { fontFamily: cs.fontFamily } : {}),
            ...(cs.fontVariantNumeric ? { fontVariantNumeric: cs.fontVariantNumeric } : {}),
            paddingsPx: pads,
            gapsPx: gaps,
            ...(radius !== undefined ? { borderRadiusPx: radius } : {}),
            isControl,
            isCard,
            isModal,
            hasHangul: /[\uAC00-\uD7A3]/.test(text),
          });
        }
        return out;
      });
    } finally {
      await context.close();
    }
  } finally {
    await closeBrowserSafely(browser);
  }
}

export async function runExtractStyle(options: {
  readonly archetypeId: string | null;
  readonly fromSource: string | null;
  readonly outPath: string | null;
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
}): Promise<BulgasariTokensV1> {
  if (options.archetypeId === null && options.fromSource === null) {
    throw new BulgasariDomainError(
      "USAGE_ERROR",
      "bulgasari extract-style requires --archetype <id> and/or --from <local-html-or-url>",
    );
  }
  if (options.archetypeId !== null && !isBuiltinArchetypeId(options.archetypeId)) {
    getArchetypePreset(options.archetypeId);
  }

  let tokens: BulgasariTokensV1;
  if (options.fromSource === null) {
    tokens = getArchetypePreset(options.archetypeId!);
  } else {
    const { url, htmlFile } = resolveLocalSourceToUrl(options.fromSource, options.cwd);
    let obs: RawStyleObservationSet;
    try {
      const lightSamples = await sampleSchemeStyles(url, "light", options.env);
      const darkSamples = await sampleSchemeStyles(url, "dark", options.env);
      obs = { lightSamples, darkSamples };
    } catch (err) {
      if (htmlFile !== null) {
        obs = parseStaticHtmlStyles(fs.readFileSync(htmlFile, "utf8"));
      } else {
        throw new BulgasariDomainError(
          "ENV_INCONCLUSIVE",
          `ENV_INCONCLUSIVE: failed to inspect ${options.fromSource} via Playwright: ${(err as Error).message}`,
          1,
        );
      }
    }
    tokens = synthesizeTokensFromObservations(obs, options.archetypeId ?? "cockpit-dense");
  }

  if (options.outPath !== null) {
    const resolvedOut = path.isAbsolute(options.outPath)
      ? options.outPath
      : path.resolve(options.cwd, options.outPath);
    try {
      if (fs.lstatSync(resolvedOut).isSymbolicLink()) {
        throw new BulgasariDomainError("SYMLINK_UNSAFE", `--out path is a symlink: ${resolvedOut}`);
      }
    } catch (err) {
      if (err instanceof BulgasariDomainError) throw err;
    }
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(resolvedOut, serializeTokensToYaml(tokens), "utf8");
  }

  return tokens;
}
