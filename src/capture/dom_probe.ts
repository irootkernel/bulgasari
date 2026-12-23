/**
 * In-page browser DOM & Computed-CSS snapshot probe (`src/capture/dom_probe.ts`).
 * Uses O(1) box-height line estimation for non-Hangul text and word-level Range probing
 * for Hangul prose/headings (eliminating O(N_chars) per-character layout thrashing).
 */

import type { Page } from "playwright-core";
import type { CapturedDomNode } from "./types.js";

export async function collectPageDomNodes(page: Page): Promise<CapturedDomNode[]> {
  return page.evaluate((): CapturedDomNode[] => {
    const HANGUL_RE = /[\uAC00-\uD7A3]/;
    const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4"]);

    const parseRgba = (str: string): { r: number; g: number; b: number; a: number } => {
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
      if (el.id) return `#${el.id}`;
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

    /**
     * Optimized line counter & Hangul heading orphan extractor:
     * - O(1) geometric estimate for non-Hangul nodes (zero Range layout calls).
     * - Word-token Range probing (`O(N_words)`) for Hangul nodes, refining characters only on
     *   a split final word inside multi-line `h1..h4` headings.
     */
    const measureTextLinesOptimized = (
      el: Element,
      tag: string,
      directText: string,
      contentHeightPx: number,
      lineHeightPx: number,
    ): { lineCount: number; lastLineText: string | null } => {
      if (!directText) {
        return { lineCount: 0, lastLineText: null };
      }

      const estimatedLines =
        lineHeightPx > 0 ? Math.max(1, Math.round(contentHeightPx / lineHeightPx)) : 1;

      if (!HANGUL_RE.test(directText)) {
        return { lineCount: estimatedLines, lastLineText: null };
      }

      const isHeading = HEADING_TAGS.has(tag);
      if (!isHeading && estimatedLines <= 1) {
        return { lineCount: 1, lastLineText: null };
      }

      const textNodes: Text[] = [];
      for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE && (child.nodeValue ?? "").trim() !== "") {
          textNodes.push(child as Text);
        }
      }
      if (textNodes.length === 0) {
        return { lineCount: estimatedLines, lastLineText: null };
      }

      const range = document.createRange();
      const lineTops: number[] = [];
      const findOrAddLine = (top: number): number => {
        for (let i = 0; i < lineTops.length; i++) {
          if (Math.abs(lineTops[i]! - top) <= 4) {
            return lineTops[i]!;
          }
        }
        lineTops.push(top);
        return top;
      };

      const wordSpans: Array<{ tn: Text; start: number; end: number; lastTop: number; split: boolean }> = [];
      const wordRe = /\S+/g;

      for (const tn of textNodes) {
        const raw = tn.nodeValue ?? "";
        wordRe.lastIndex = 0;
        let m = wordRe.exec(raw);
        while (m !== null) {
          const start = m.index;
          const end = start + m[0].length;
          range.setStart(tn, start);
          range.setEnd(tn, end);
          const rects = range.getClientRects();
          if (rects.length > 0) {
            let tokenLastTop = rects[0]!.top;
            for (let rIdx = 0; rIdx < rects.length; rIdx++) {
              const r = rects[rIdx]!;
              if (r.width === 0 && r.height === 0) continue;
              tokenLastTop = findOrAddLine(r.top);
            }
            wordSpans.push({
              tn,
              start,
              end,
              lastTop: tokenLastTop,
              split: rects.length > 1,
            });
          }
          m = wordRe.exec(raw);
        }
      }

      lineTops.sort((a, b) => a - b);
      const lineCount = lineTops.length || estimatedLines;
      if (!isHeading || lineCount < 2) {
        return { lineCount, lastLineText: null };
      }

      const bottomTop = lineTops[lineTops.length - 1]!;
      const lastLineParts: string[] = [];
      for (const ws of wordSpans) {
        if (Math.abs(ws.lastTop - bottomTop) > 4) continue;
        const raw = ws.tn.nodeValue ?? "";
        if (!ws.split) {
          lastLineParts.push(raw.slice(ws.start, ws.end));
        } else {
          // Only refine character rects on a single wrapped word at the end of a multi-line heading
          let sub = "";
          for (let i = ws.start; i < ws.end; i++) {
            range.setStart(ws.tn, i);
            range.setEnd(ws.tn, i + 1);
            const cRects = range.getClientRects();
            if (cRects.length > 0 && Math.abs(cRects[0]!.top - bottomTop) <= 4) {
              sub += raw[i]!;
            }
          }
          if (sub) lastLineParts.push(sub);
        }
      }

      return {
        lineCount,
        lastLineText: lastLineParts.join(" ").trim() || null,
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
      const parentSurface = (parentEl ? surfaceMap.get(parentEl) : undefined) ?? canvasBg;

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

      const padTop = px(cs.paddingTop);
      const padRight = px(cs.paddingRight);
      const padBottom = px(cs.paddingBottom);
      const padLeft = px(cs.paddingLeft);
      const borderTop = px(cs.borderTopWidth);
      const borderBottom = px(cs.borderBottomWidth);

      const fontSizePx = px(cs.fontSize);
      const rawLh = cs.lineHeight === "normal" ? fontSizePx * 1.2 : px(cs.lineHeight);
      const contentHeightPx = Math.max(0, rect.height - padTop - padBottom - borderTop - borderBottom);

      const lineInfo = measureTextLinesOptimized(
        el,
        tag,
        directText,
        contentHeightPx,
        rawLh,
      );

      const htmlEl = el as HTMLElement;
      const disabled =
        el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";
      const logicalId = el.getAttribute("data-ui-id") ?? (el.id ? el.id : null);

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
          top: padTop,
          right: padRight,
          bottom: padBottom,
          left: padLeft,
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
          borderTop,
          px(cs.borderRightWidth),
          borderBottom,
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
}
