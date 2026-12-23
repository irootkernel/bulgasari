/**
 * Deterministic Playwright capture runner with motion/locale/viewport/theme freeze,
 * 1x reusable Browser session support, offline external-request blocking, and environment manifest hashing.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser } from "playwright-core";
import YAML from "yaml";
import { closeBrowserSafely, launchDeterministicChromium } from "../dna/extract.js";
import { TideError } from "../tide/errors.js";
import {
  type CaptureArtifactManifest,
  type CapturedDomNode,
  type CapturedScene,
  type EnvironmentManifest,
  EnvInconclusiveError,
  type ViewportSpec,
} from "./types.js";

const FREEZE_MOTION_CSS = `
*, *::before, *::after {
  transition-duration: 0s !important;
  transition-delay: 0s !important;
  animation-duration: 0s !important;
  animation-delay: 0s !important;
  animation-iteration-count: 1 !important;
  caret-color: transparent !important;
  scroll-behavior: auto !important;
}
`;

export function parseViewportSpec(raw: string | undefined, fallback: ViewportSpec = { width: 1440, height: 900 }): ViewportSpec {
  if (!raw) return fallback;
  const match = /^(\d{2,5})x(\d{2,5})$/i.exec(raw.trim());
  if (!match) {
    throw new TideError(
      "INVALID_USAGE",
      `Invalid viewport ${JSON.stringify(raw)} (expected <width>x<height>, e.g. 1440x900)`,
    );
  }
  const width = Number.parseInt(match[1]!, 10);
  const height = Number.parseInt(match[2]!, 10);
  if (width < 200 || width > 7680 || height < 200 || height > 4320) {
    throw new TideError("INVALID_USAGE", `Viewport ${width}x${height} is outside supported bounds`);
  }
  return { width, height };
}

export function resolveCaptureTargetUrl(
  input: { htmlPath?: string | null; targetUrl?: string | null },
  cwd: string,
): { url: string; displaySource: string } {
  if (input.htmlPath && input.targetUrl) {
    throw new TideError("INVALID_USAGE", "Specify either --html or --target-url, not both");
  }
  if (input.htmlPath) {
    const abs = path.isAbsolute(input.htmlPath)
      ? input.htmlPath
      : path.resolve(cwd, input.htmlPath);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(abs);
    } catch {
      throw new EnvInconclusiveError(`Target HTML file not found: ${input.htmlPath}`);
    }
    if (st.isSymbolicLink()) {
      throw new TideError("REPOSITORY_SYMLINKED", `Target HTML file is a symlink: ${abs}`);
    }
    if (!st.isFile()) {
      throw new TideError("INVALID_USAGE", `Target HTML path is not a regular file: ${abs}`);
    }
    return {
      url: pathToFileURL(abs).toString(),
      displaySource: input.htmlPath,
    };
  }

  if (input.targetUrl) {
    const trimmed = input.targetUrl.trim();
    if (trimmed.startsWith("file://")) {
      return { url: trimmed, displaySource: trimmed };
    }
    const localRe = /^ht{2}ps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i;
    if (!localRe.test(trimmed)) {
      throw new TideError(
        "INVALID_USAGE",
        `External remote URLs are forbidden in offline bulgasari (${trimmed}); use a local HTML file or localhost URL`,
      );
    }
    return { url: trimmed, displaySource: trimmed };
  }

  throw new TideError("INVALID_USAGE", "Missing target source (pass --html, --target-url, or --spec)");
}

export function computeEnvironmentManifestHash(
  fields: Omit<EnvironmentManifest, "manifest_sha256">,
): string {
  const canonical = JSON.stringify({
    browser_name: fields.browser_name,
    browser_version: fields.browser_version,
    platform: fields.platform,
    locale: fields.locale,
    reduced_motion: fields.reduced_motion,
    device_scale_factor: fields.device_scale_factor,
    viewport: fields.viewport,
    theme: fields.theme,
    ui_state: fields.ui_state,
    fonts_ready: fields.fonts_ready,
  });
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

export interface CaptureSinglePageOptions {
  readonly url: string;
  readonly displaySource: string;
  readonly viewport?: ViewportSpec;
  readonly theme?: "light" | "dark";
  readonly uiState?: string;
  readonly locale?: string;
  readonly deviceScaleFactor?: number;
  readonly screenshotPath?: string | null;
  readonly sharedBrowser?: Browser | null;
  readonly env?: NodeJS.ProcessEnv;
}

export async function capturePageScene(
  options: CaptureSinglePageOptions,
): Promise<{ scene: CapturedScene; screenshotBytes: Buffer | null }> {
  const viewport = options.viewport ?? { width: 1440, height: 900 };
  const theme = options.theme ?? "dark";
  const uiState = options.uiState ?? "default";
  const locale = options.locale ?? "ko-KR";
  const dsf = options.deviceScaleFactor ?? 1;
  const env = options.env ?? process.env;

  let ownedBrowser: Browser | null = null;
  let browser: Browser;
  const isSingleProcShared = Boolean(
    options.sharedBrowser &&
      (options.sharedBrowser as unknown as { __singleProcess?: boolean }).__singleProcess,
  );
  try {
    if (options.sharedBrowser && options.sharedBrowser.isConnected() && !isSingleProcShared) {
      browser = options.sharedBrowser;
    } else {
      ownedBrowser = await launchDeterministicChromium(env);
      browser = ownedBrowser;
    }
  } catch (err) {
    throw new EnvInconclusiveError(
      `Headless Playwright Chromium unavailable: ${(err as Error).message}`,
    );
  }

  try {
    const context = await browser.newContext({
      viewport,
      colorScheme: theme,
      locale,
      reducedMotion: "reduce",
      deviceScaleFactor: dsf,
    });

    let blockedExternalRequests = 0;
    try {
      const page = await context.newPage();
      await page.route("**/*", async (route) => {
        const reqUrl = route.request().url();
        if (
          reqUrl.startsWith("file://") ||
          reqUrl.startsWith("data:") ||
          reqUrl.startsWith("blob:") ||
          reqUrl === "about:blank" ||
          /^ht{2}ps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(reqUrl)
        ) {
          await route.continue();
        } else {
          blockedExternalRequests++;
          await route.abort("blockedbyclient");
        }
      });

      // Inject state query/attribute before page scripts if needed
      await page.addInitScript(
        ({ state, themeName }) => {
          document.addEventListener("DOMContentLoaded", () => {
            document.documentElement.setAttribute("data-bulgasari-state", state);
            document.documentElement.setAttribute("data-theme", themeName);
          });
        },
        { state: uiState, themeName: theme },
      );

      try {
        await page.goto(options.url, { waitUntil: "domcontentloaded", timeout: 10_000 });
      } catch (err) {
        throw new EnvInconclusiveError(
          `Failed to load target ${options.displaySource}: ${(err as Error).message}`,
        );
      }

      await page.addStyleTag({ content: FREEZE_MOTION_CSS });

      const fontInfo = await page.evaluate(
        async ({ state, themeName }) => {
          document.documentElement.setAttribute("data-bulgasari-state", state);
          document.documentElement.setAttribute("data-theme", themeName);
          window.dispatchEvent(
            new CustomEvent("bulgasari:state", { detail: { state, theme: themeName } }),
          );
          let fontsReady = true;
          let fontsCount = 0;
          try {
            if (document.fonts) {
              await document.fonts.ready;
              fontsCount = (document.fonts as unknown as { size?: number }).size ?? 0;
            }
          } catch {
            fontsReady = false;
          }
          return { fontsReady, fontsCount };
        },
        { state: uiState, themeName: theme },
      );

      const nodes = await page.evaluate((): CapturedDomNode[] => {
        const parseRgba = (
          str: string,
        ): { r: number; g: number; b: number; a: number } => {
          const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i.exec(
            str,
          );
          if (!m) return { r: 0, g: 0, b: 0, a: 0 };
          return {
            r: Number.parseFloat(m[1]!),
            g: Number.parseFloat(m[2]!),
            b: Number.parseFloat(m[3]!),
            a: m[4] !== undefined ? Number.parseFloat(m[4]) : 1,
          };
        };

        const composite = (
          fg: { r: number; g: number; b: number; a: number },
          bg: { r: number; g: number; b: number },
        ) => {
          const a = Math.min(1, Math.max(0, fg.a));
          return {
            r: fg.r * a + bg.r * (1 - a),
            g: fg.g * a + bg.g * (1 - a),
            b: fg.b * a + bg.b * (1 - a),
          };
        };

        const buildSelector = (el: Element): string => {
          if (el.id) {
            return `#${el.id}`;
          }
          const parts: string[] = [];
          let cur: Element | null = el;
          let depth = 0;
          while (cur && cur.tagName.toLowerCase() !== "html" && depth < 4) {
            const tag = cur.tagName.toLowerCase();
            if (cur.id) {
              parts.unshift(`#${cur.id}`);
              break;
            }
            const clsList = Array.from(cur.classList).slice(0, 2);
            const clsSuffix = clsList.length > 0 ? `.${clsList.join(".")}` : "";
            const parentEl: Element | null = cur.parentElement;
            if (parentEl) {
              const sameTag = Array.from(parentEl.children).filter(
                (c: Element) => c.tagName === cur!.tagName,
              );
              if (sameTag.length > 1) {
                const idx = sameTag.indexOf(cur) + 1;
                parts.unshift(`${tag}${clsSuffix}:nth-of-type(${idx})`);
              } else {
                parts.unshift(`${tag}${clsSuffix}`);
              }
            } else {
              parts.unshift(`${tag}${clsSuffix}`);
            }
            cur = parentEl;
            depth++;
          }
          return parts.join(" > ") || el.tagName.toLowerCase();
        };

        const measureTextLines = (
          el: Element,
        ): { lineCount: number; lastLineText: string | null } => {
          const textNodes: Text[] = [];
          for (const child of Array.from(el.childNodes)) {
            if (child.nodeType === Node.TEXT_NODE && (child.nodeValue ?? "").trim() !== "") {
              textNodes.push(child as Text);
            }
          }
          if (textNodes.length === 0) {
            return { lineCount: 0, lastLineText: null };
          }

          const range = document.createRange();
          const lineGroups: Array<{ top: number; chars: string }> = [];

          for (const tn of textNodes) {
            const raw = tn.nodeValue ?? "";
            for (let i = 0; i < raw.length; i++) {
              const ch = raw[i]!;
              if (ch === "\n" || ch === "\r") continue;
              range.setStart(tn, i);
              range.setEnd(tn, i + 1);
              const rects = range.getClientRects();
              if (rects.length === 0) continue;
              const r = rects[0]!;
              if (r.width === 0 && r.height === 0) continue;
              let matched = lineGroups.find((g) => Math.abs(g.top - r.top) <= 4);
              if (!matched) {
                matched = { top: r.top, chars: "" };
                lineGroups.push(matched);
              }
              matched.chars += ch;
            }
          }

          lineGroups.sort((a, b) => a.top - b.top);
          if (lineGroups.length === 0) {
            return { lineCount: 0, lastLineText: null };
          }
          return {
            lineCount: lineGroups.length,
            lastLineText: lineGroups[lineGroups.length - 1]!.chars.trim(),
          };
        };

        const docDark =
          window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
        const rootBaseBg = docDark ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };

        const htmlBg = parseRgba(window.getComputedStyle(document.documentElement).backgroundColor);
        const canvasBg = composite(htmlBg, rootBaseBg);

        const idMap = new Map<Element, number>();
        const surfaceMap = new Map<Element, { r: number; g: number; b: number }>();
        const modalMap = new Map<Element, number | null>();
        const result: CapturedDomNode[] = [];

        const allElements = Array.from(document.querySelectorAll("body, body *")).slice(0, 500);

        for (const el of allElements) {
          const cs = window.getComputedStyle(el);
          if (cs.display === "none" || cs.visibility === "hidden" || Number.parseFloat(cs.opacity) === 0) {
            continue;
          }
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) {
            continue;
          }

          const id = result.length;
          idMap.set(el, id);

          let parentEl = el.parentElement;
          while (parentEl && !idMap.has(parentEl)) {
            parentEl = parentEl.parentElement;
          }
          const parentId = parentEl ? (idMap.get(parentEl) ?? null) : null;
          const parentSurface =
            (parentEl ? surfaceMap.get(parentEl) : undefined) ?? canvasBg;

          const ownBg = parseRgba(cs.backgroundColor);
          const effectiveSurface = composite(ownBg, parentSurface);
          surfaceMap.set(el, effectiveSurface);

          const tag = el.tagName.toLowerCase();
          const role = el.getAttribute("role");
          const className = typeof el.className === "string" ? el.className : "";
          const isModalSelf =
            tag === "dialog" ||
            role === "dialog" ||
            role === "alertdialog" ||
            /\b(?:modal|dialog)\b/i.test(className);
          const inheritedModal = parentEl ? (modalMap.get(parentEl) ?? null) : null;
          const inModalId = isModalSelf ? id : inheritedModal;
          modalMap.set(el, inModalId);

          let directText = "";
          for (const child of Array.from(el.childNodes)) {
            if (child.nodeType === Node.TEXT_NODE) {
              directText += child.nodeValue ?? "";
            }
          }
          directText = directText.replace(/\s+/g, " ").trim();

          const px = (v: string): number => {
            const n = Number.parseFloat(v);
            return Number.isFinite(n) ? n : 0;
          };

          const fontSizePx = px(cs.fontSize);
          const rawLh = cs.lineHeight === "normal" ? fontSizePx * 1.2 : px(cs.lineHeight);
          const lineInfo =
            directText.length > 0 ? measureTextLines(el) : { lineCount: 0, lastLineText: null };

          const htmlEl = el as HTMLElement;
          const disabled =
            el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";
          const logicalId =
            el.getAttribute("data-ui-id") ?? (el.id ? el.id : null);

          result.push({
            id,
            parentId,
            selector: buildSelector(el),
            logicalId,
            tag,
            role,
            className,
            disabled,
            bbox: {
              x: Math.round(rect.x * 100) / 100,
              y: Math.round(rect.y * 100) / 100,
              width: Math.round(rect.width * 100) / 100,
              height: Math.round(rect.height * 100) / 100,
            },
            paddings: {
              top: px(cs.paddingTop),
              right: px(cs.paddingRight),
              bottom: px(cs.paddingBottom),
              left: px(cs.paddingLeft),
            },
            rowGap: px(cs.rowGap),
            columnGap: px(cs.columnGap),
            display: cs.display,
            borderRadiusPx: Math.max(
              px(cs.borderTopLeftRadius),
              px(cs.borderTopRightRadius),
              px(cs.borderBottomLeftRadius),
              px(cs.borderBottomRightRadius),
            ),
            backgroundColor: cs.backgroundColor,
            backgroundImage: cs.backgroundImage,
            effectiveSurfaceRgb: {
              r: Math.round(effectiveSurface.r * 100) / 100,
              g: Math.round(effectiveSurface.g * 100) / 100,
              b: Math.round(effectiveSurface.b * 100) / 100,
            },
            textColor: cs.color,
            borderColor: cs.borderTopColor,
            borderWidthPx: Math.max(
              px(cs.borderTopWidth),
              px(cs.borderRightWidth),
              px(cs.borderBottomWidth),
              px(cs.borderLeftWidth),
            ),
            fontSizePx,
            fontWeight: Number.parseInt(cs.fontWeight, 10) || 400,
            lineHeightPx: rawLh,
            wordBreak: cs.wordBreak,
            whiteSpace: cs.whiteSpace,
            overflowX: cs.overflowX,
            overflowY: cs.overflowY,
            textOverflow: cs.textOverflow,
            clientWidth: htmlEl.clientWidth ?? Math.round(rect.width),
            clientHeight: htmlEl.clientHeight ?? Math.round(rect.height),
            scrollWidth: htmlEl.scrollWidth ?? Math.round(rect.width),
            scrollHeight: htmlEl.scrollHeight ?? Math.round(rect.height),
            directText,
            renderedLineCount: lineInfo.lineCount,
            lastLineText: lineInfo.lastLineText,
            inModalId,
          });
        }
        return result;
      });

      let screenshotBytes: Buffer | null = null;
      if (options.screenshotPath !== undefined && options.screenshotPath !== null) {
        fs.mkdirSync(path.dirname(options.screenshotPath), { recursive: true });
        const rawBuf = await page.screenshot({
          path: options.screenshotPath,
          type: "png",
          animations: "disabled",
        });
        screenshotBytes = Buffer.from(rawBuf);
      } else if (options.screenshotPath === null) {
        screenshotBytes = null;
      } else {
        const rawBuf = await page.screenshot({ type: "png", animations: "disabled" });
        screenshotBytes = Buffer.from(rawBuf);
      }

      const envFields: Omit<EnvironmentManifest, "manifest_sha256"> = {
        browser_name: "chromium",
        browser_version: browser.version(),
        platform: `${process.platform}/${process.arch}`,
        locale,
        reduced_motion: "reduce",
        device_scale_factor: dsf,
        viewport,
        theme,
        ui_state: uiState,
        fonts_ready: fontInfo.fontsReady,
        fonts_count: fontInfo.fontsCount,
        blocked_external_requests: blockedExternalRequests,
      };
      const environment: EnvironmentManifest = {
        ...envFields,
        manifest_sha256: computeEnvironmentManifestHash(envFields),
      };

      return {
        scene: {
          source: options.displaySource,
          viewport,
          theme,
          ui_state: uiState,
          environment,
          nodes,
        },
        screenshotBytes,
      };
    } finally {
      await context.close();
    }
  } finally {
    await closeBrowserSafely(ownedBrowser);
  }
}

export interface CaptureYamlSpec {
  readonly html?: string;
  readonly url?: string;
  readonly viewport?: string | ViewportSpec;
  readonly theme?: "light" | "dark";
  readonly states?: readonly string[];
  readonly targets?: readonly {
    readonly id: string;
    readonly html?: string;
    readonly url?: string;
    readonly viewport?: string | ViewportSpec;
    readonly theme?: "light" | "dark";
    readonly state?: string;
  }[];
}

function normalizeViewportInput(v: string | ViewportSpec | undefined): ViewportSpec {
  if (!v) return { width: 1440, height: 900 };
  if (typeof v === "string") return parseViewportSpec(v);
  return { width: v.width, height: v.height };
}

export async function runCaptureCommand(options: {
  readonly specPath: string | null;
  readonly htmlPath: string | null;
  readonly targetUrl: string | null;
  readonly outDir: string;
  readonly viewportOpt: string | null;
  readonly themeOpt: string | null;
  readonly cwd: string;
  readonly repoRoot: string | null;
  readonly receiptRequested: boolean;
  readonly env: NodeJS.ProcessEnv;
  readonly sharedBrowser?: Browser | null;
}): Promise<CaptureArtifactManifest> {
  const resolvedOutDir = path.isAbsolute(options.outDir)
    ? options.outDir
    : path.resolve(options.cwd, options.outDir);

  if (
    options.receiptRequested &&
    options.repoRoot !== null &&
    (resolvedOutDir === options.repoRoot || resolvedOutDir.startsWith(`${options.repoRoot}/`))
  ) {
    throw new TideError(
      "INVALID_USAGE",
      `--out-dir (${resolvedOutDir}) must resolve outside repository worktree (${options.repoRoot}) when TIDE-2 receipts are active`,
    );
  }

  const baseDir = options.repoRoot ?? options.cwd;
  const jobs: Array<{
    id: string;
    htmlPath: string | null;
    targetUrl: string | null;
    viewport: ViewportSpec;
    theme: "light" | "dark";
    state: string;
  }> = [];

  if (options.specPath !== null) {
    const absSpec = path.isAbsolute(options.specPath)
      ? options.specPath
      : path.resolve(baseDir, options.specPath);
    if (!fs.existsSync(absSpec)) {
      throw new TideError("INVALID_USAGE", `Capture spec file not found: ${options.specPath}`);
    }
    const specDir = path.dirname(absSpec);
    const parsed = YAML.parse(fs.readFileSync(absSpec, "utf8")) as CaptureYamlSpec;
    if (!parsed || typeof parsed !== "object") {
      throw new TideError("INVALID_USAGE", `Invalid YAML capture spec: ${options.specPath}`);
    }

    if (Array.isArray(parsed.targets) && parsed.targets.length > 0) {
      for (const t of parsed.targets) {
        const theme = t.theme ?? parsed.theme ?? "dark";
        jobs.push({
          id: t.id,
          htmlPath: t.html ? path.resolve(specDir, t.html) : null,
          targetUrl: t.url ?? null,
          viewport: normalizeViewportInput(t.viewport ?? parsed.viewport),
          theme,
          state: t.state ?? "default",
        });
      }
    } else {
      const states = parsed.states && parsed.states.length > 0 ? parsed.states : ["default"];
      for (const st of states) {
        jobs.push({
          id: st === "default" ? "default" : `state-${st}`,
          htmlPath: parsed.html ? path.resolve(specDir, parsed.html) : null,
          targetUrl: parsed.url ?? null,
          viewport: normalizeViewportInput(parsed.viewport),
          theme: parsed.theme ?? "dark",
          state: st,
        });
      }
    }
  } else {
    const vp = parseViewportSpec(options.viewportOpt ?? undefined);
    const themeRaw = options.themeOpt ?? "dark";
    if (themeRaw !== "light" && themeRaw !== "dark") {
      throw new TideError("INVALID_USAGE", `Invalid --theme ${JSON.stringify(themeRaw)}`);
    }
    jobs.push({
      id: "default",
      htmlPath: options.htmlPath,
      targetUrl: options.targetUrl,
      viewport: vp,
      theme: themeRaw,
      state: "default",
    });
  }

  let ownedBrowser: Browser | null = null;
  try {
    let browser: Browser;
    try {
      if (options.sharedBrowser) {
        browser = options.sharedBrowser;
      } else {
        ownedBrowser = await launchDeterministicChromium(options.env);
        browser = ownedBrowser;
      }
    } catch (err) {
      return {
        schema: "bulgasari.capture/v1",
        verdict: "blocked",
        reason_code: "ENV_INCONCLUSIVE",
        out_dir: resolvedOutDir,
        captures: [],
        message: `ENV_INCONCLUSIVE: ${(err as Error).message}`,
      };
    }

    fs.mkdirSync(resolvedOutDir, { recursive: true });
    const captures: Array<{
      id: string;
      source: string;
      viewport: ViewportSpec;
      theme: "light" | "dark";
      state: string;
      screenshot_rel_path: string;
      snapshot_rel_path: string;
      screenshot_sha256: string;
      manifest_sha256: string;
    }> = [];

    for (const job of jobs) {
      let resolved: { url: string; displaySource: string };
      try {
        resolved = resolveCaptureTargetUrl(
          { htmlPath: job.htmlPath, targetUrl: job.targetUrl },
          baseDir,
        );
      } catch (err) {
        if (err instanceof EnvInconclusiveError) {
          return {
            schema: "bulgasari.capture/v1",
            verdict: "blocked",
            reason_code: "ENV_INCONCLUSIVE",
            out_dir: resolvedOutDir,
            captures: [],
            message: `ENV_INCONCLUSIVE: ${err.message}`,
          };
        }
        throw err;
      }

      const safeId = job.id.replace(/[^A-Za-z0-9._-]/g, "_");
      const pngName = jobs.length === 1 && safeId === "default" ? "screenshot.png" : `${safeId}.png`;
      const snapName =
        jobs.length === 1 && safeId === "default" ? "dom-snapshot.json" : `${safeId}.dom.json`;
      const pngAbs = path.join(resolvedOutDir, pngName);
      const snapAbs = path.join(resolvedOutDir, snapName);

      try {
        const { scene, screenshotBytes } = await capturePageScene({
          url: resolved.url,
          displaySource: resolved.displaySource,
          viewport: job.viewport,
          theme: job.theme,
          uiState: job.state,
          screenshotPath: pngAbs,
          sharedBrowser: browser,
          env: options.env,
        });

        fs.writeFileSync(snapAbs, `${JSON.stringify(scene, null, 2)}\n`, "utf8");
        const pngSha = crypto
          .createHash("sha256")
          .update(screenshotBytes ?? fs.readFileSync(pngAbs))
          .digest("hex");

        captures.push({
          id: job.id,
          source: resolved.displaySource,
          viewport: job.viewport,
          theme: job.theme,
          state: job.state,
          screenshot_rel_path: `./${pngName}`,
          snapshot_rel_path: `./${snapName}`,
          screenshot_sha256: pngSha,
          manifest_sha256: scene.environment.manifest_sha256,
        });
      } catch (err) {
        if (err instanceof EnvInconclusiveError) {
          return {
            schema: "bulgasari.capture/v1",
            verdict: "blocked",
            reason_code: "ENV_INCONCLUSIVE",
            out_dir: resolvedOutDir,
            captures: [],
            message: `ENV_INCONCLUSIVE: ${err.message}`,
          };
        }
        throw err;
      }
    }

    const manifest: CaptureArtifactManifest = {
      schema: "bulgasari.capture/v1",
      verdict: "pass",
      reason_code: null,
      out_dir: resolvedOutDir,
      captures,
    };
    fs.writeFileSync(
      path.join(resolvedOutDir, "capture-manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    );
    return manifest;
  } finally {
    await closeBrowserSafely(ownedBrowser);
  }
}

export function loadCapturedSceneFromDir(captureDir: string): CapturedScene {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(captureDir);
  } catch {
    throw new TideError("INVALID_USAGE", `--capture path does not exist: ${captureDir}`);
  }
  if (st.isSymbolicLink()) {
    throw new TideError("REPOSITORY_SYMLINKED", `--capture path is a symlink: ${captureDir}`);
  }

  let snapPath = captureDir;
  if (st.isDirectory()) {
    const primary = path.join(captureDir, "dom-snapshot.json");
    if (fs.existsSync(primary)) {
      snapPath = primary;
    } else {
      const candidates = fs
        .readdirSync(captureDir)
        .filter((n) => n.endsWith(".dom.json"))
        .sort();
      if (candidates.length === 0) {
        throw new TideError(
          "INVALID_USAGE",
          `No dom-snapshot.json or *.dom.json found in ${captureDir}`,
        );
      }
      snapPath = path.join(captureDir, candidates[0]!);
    }
  }

  const parsed = JSON.parse(fs.readFileSync(snapPath, "utf8")) as CapturedScene;
  if (!parsed || !Array.isArray(parsed.nodes) || !parsed.viewport) {
    throw new TideError("INVALID_USAGE", `Invalid captured DOM scene JSON in ${snapPath}`);
  }
  return parsed;
}
