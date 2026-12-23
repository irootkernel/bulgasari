import { describe, expect, it } from "vitest";
import type { CapturedDomNode, CapturedScene } from "../../src/capture/index.js";
import { evaluateXrayScene } from "../../src/critique/index.js";
import { getArchetypePreset, oklchToRgb } from "../../src/dna/index.js";

function makeNode(overrides: Partial<CapturedDomNode> & { id: number }): CapturedDomNode {
  return {
    parentId: 0,
    selector: `#node-${overrides.id}`,
    logicalId: `ui.node.${overrides.id}`,
    tag: "div",
    role: null,
    className: "",
    disabled: false,
    bbox: { x: 24, y: 24, width: 320, height: 80 },
    paddings: { top: 0, right: 0, bottom: 0, left: 0 },
    rowGap: 0,
    columnGap: 0,
    display: "block",
    borderRadiusPx: 0,
    backgroundColor: "rgba(0, 0, 0, 0)",
    backgroundImage: "none",
    effectiveSurfaceRgb: { r: 28, g: 31, b: 38 },
    textColor: "rgb(242, 245, 250)",
    borderColor: "rgba(0, 0, 0, 0)",
    borderWidthPx: 0,
    fontSizePx: 14,
    fontWeight: 400,
    lineHeightPx: 22,
    wordBreak: "keep-all",
    whiteSpace: "normal",
    overflowX: "visible",
    overflowY: "visible",
    textOverflow: "clip",
    clientWidth: 320,
    clientHeight: 80,
    scrollWidth: 320,
    scrollHeight: 80,
    directText: "",
    renderedLineCount: 0,
    lastLineText: null,
    inModalId: null,
    ...overrides,
  };
}

function makeScene(nodes: readonly CapturedDomNode[]): CapturedScene {
  return {
    source: "fixture.html",
    viewport: { width: 1440, height: 900 },
    theme: "dark",
    ui_state: "default",
    environment: {
      browser_name: "chromium",
      browser_version: "161.0",
      platform: "darwin/arm64",
      locale: "ko-KR",
      reduced_motion: "reduce",
      device_scale_factor: 1,
      viewport: { width: 1440, height: 900 },
      theme: "dark",
      ui_state: "default",
      fonts_ready: true,
      fonts_count: 2,
      blocked_external_requests: 0,
      manifest_sha256: "0".repeat(64),
    },
    nodes,
  };
}

describe("7-point Designer X-Ray pure critique engine (XRAY-001..007)", () => {
  const tokens = getArchetypePreset("cockpit-dense");

  it("passes a high-craft dark-mode Korean UI scene with zero blocking defects", () => {
    const primaryRgb = oklchToRgb(tokens.palette.primary);
    const primaryCss = `rgb(${Math.round(primaryRgb.r)}, ${Math.round(primaryRgb.g)}, ${Math.round(primaryRgb.b)})`;

    const scene = makeScene([
      makeNode({
        id: 0,
        parentId: null,
        tag: "body",
        selector: "body",
        bbox: { x: 0, y: 0, width: 1440, height: 900 },
        paddings: { top: 24, right: 24, bottom: 24, left: 24 },
        backgroundColor: "rgb(18, 20, 26)",
        effectiveSurfaceRgb: { r: 18, g: 20, b: 26 },
      }),
      makeNode({
        id: 1,
        parentId: 0,
        tag: "section",
        className: "card",
        selector: "#hero-card",
        bbox: { x: 24, y: 24, width: 480, height: 220 },
        paddings: { top: 16, right: 16, bottom: 16, left: 16 },
        borderRadiusPx: 16,
        backgroundColor: "rgb(28, 32, 42)",
        effectiveSurfaceRgb: { r: 28, g: 32, b: 42 },
      }),
      makeNode({
        id: 2,
        parentId: 1,
        tag: "h1",
        selector: "#hero-title",
        bbox: { x: 40, y: 40, width: 448, height: 34 },
        fontSizePx: 22,
        fontWeight: 700,
        lineHeightPx: 32,
        directText: "불가사리 시각 품질 계측 스튜디오",
        renderedLineCount: 1,
        lastLineText: "불가사리 시각 품질 계측 스튜디오",
        effectiveSurfaceRgb: { r: 28, g: 32, b: 42 },
      }),
      makeNode({
        id: 3,
        parentId: 1,
        tag: "button",
        selector: "#cta-primary",
        bbox: { x: 40, y: 160, width: 140, height: 40 },
        paddings: { top: 8, right: 16, bottom: 8, left: 16 },
        borderRadiusPx: 6,
        backgroundColor: primaryCss,
        effectiveSurfaceRgb: primaryRgb,
        textColor: "rgb(255, 255, 255)",
        fontWeight: 600,
        directText: "검증 시작",
        renderedLineCount: 1,
      }),
    ]);

    const res = evaluateXrayScene(scene, tokens, { enforceExplicitTokenPalette: true });
    expect(res.verdict).toBe("pass");
    expect(res.counts.blocking).toBe(0);
    expect(res.findings).toEqual([]);
  });

  it("detects XRAY-001 off-grid spacing and non-concentric nested border radii", () => {
    const scene = makeScene([
      makeNode({
        id: 0,
        parentId: null,
        tag: "body",
        bbox: { x: 0, y: 0, width: 1440, height: 900 },
      }),
      makeNode({
        id: 1,
        parentId: 0,
        tag: "div",
        className: "card",
        selector: "#outer-card",
        bbox: { x: 24, y: 24, width: 300, height: 200 },
        paddings: { top: 19, right: 19, bottom: 19, left: 19 }, // off-grid (grid: 4,8,12,16,24,32)
        borderRadiusPx: 12,
      }),
      makeNode({
        id: 2,
        parentId: 1,
        tag: "div",
        selector: "#inner-box",
        bbox: { x: 40, y: 40, width: 268, height: 100 }, // 16px inset -> max allowed inner radius = max(0, 12-16)+2 = 2px
        borderRadiusPx: 16, // bloated inner radius -> blocking!
      }),
    ]);

    const res = evaluateXrayScene(scene, tokens);
    expect(res.verdict).toBe("fail");
    expect(res.findings.some((f) => f.rule_id === "XRAY-001" && f.severity === "blocking")).toBe(
      true,
    );
    expect(res.findings.some((f) => f.rule_id === "XRAY-001" && f.severity === "warning")).toBe(
      true,
    );
  });

  it("detects XRAY-002 competing primary CTAs and undersized H1/H2 headings", () => {
    const scene = makeScene([
      makeNode({ id: 0, parentId: null, tag: "body", bbox: { x: 0, y: 0, width: 1440, height: 900 } }),
      makeNode({
        id: 1,
        parentId: 0,
        tag: "h1",
        selector: "#tiny-h1",
        fontSizePx: 13, // < 1.15 * 13 = 14.95
        directText: "Too Small Heading",
      }),
      makeNode({
        id: 2,
        parentId: 0,
        tag: "button",
        selector: "#cta-1",
        bbox: { x: 24, y: 120, width: 120, height: 40 },
        backgroundColor: "#0d9488",
        directText: "Action 1",
      }),
      makeNode({
        id: 3,
        parentId: 0,
        tag: "button",
        selector: "#cta-2",
        bbox: { x: 160, y: 120, width: 120, height: 40 },
        backgroundColor: "#e11d48",
        directText: "Action 2",
      }),
    ]);

    const res = evaluateXrayScene(scene, tokens);
    const r2 = res.findings.filter((f) => f.rule_id === "XRAY-002");
    expect(r2.length).toBe(2);
    expect(r2.every((f) => f.severity === "blocking")).toBe(true);
  });

  it("detects XRAY-003 APCA low contrast, dark-mode surface inversion, and exempts disabled controls", () => {
    const scene = makeScene([
      makeNode({
        id: 0,
        parentId: null,
        tag: "body",
        backgroundColor: "rgb(40, 44, 54)",
        effectiveSurfaceRgb: { r: 40, g: 44, b: 54 },
      }),
      makeNode({
        id: 1,
        parentId: 0,
        tag: "section",
        className: "card",
        selector: "#inverted-dark-card",
        backgroundColor: "rgb(12, 14, 18)", // darker than parent (40,44,54)!
        effectiveSurfaceRgb: { r: 12, g: 14, b: 18 },
      }),
      makeNode({
        id: 2,
        parentId: 0,
        tag: "p",
        selector: "#low-contrast-copy",
        textColor: "rgb(82, 86, 96)", // faint gray on dark
        effectiveSurfaceRgb: { r: 40, g: 44, b: 54 },
        fontSizePx: 14,
        directText: "Low contrast subtitle",
      }),
      makeNode({
        id: 3,
        parentId: 0,
        tag: "button",
        selector: "#disabled-btn",
        disabled: true,
        textColor: "rgb(60, 62, 68)",
        effectiveSurfaceRgb: { r: 40, g: 44, b: 54 },
        directText: "Disabled Action",
      }),
    ]);

    const res = evaluateXrayScene(scene, tokens);
    const r3 = res.findings.filter((f) => f.rule_id === "XRAY-003");
    expect(r3.some((f) => f.selector === "#inverted-dark-card" && f.severity === "blocking")).toBe(
      true,
    );
    expect(r3.some((f) => f.selector === "#low-contrast-copy" && f.severity === "blocking")).toBe(
      true,
    );
    expect(r3.some((f) => f.selector === "#disabled-btn")).toBe(false);
  });

  it("detects XRAY-004 1-4px optical alignment jitter, XRAY-005 Hangul defects, XRAY-006 overflow, and XRAY-007 AI-slop hexes", () => {
    const scene = makeScene([
      makeNode({
        id: 0,
        parentId: null,
        tag: "div",
        display: "grid",
        selector: "#grid-root",
        bbox: { x: 0, y: 0, width: 800, height: 600 },
      }),
      makeNode({
        id: 1,
        parentId: 0,
        tag: "article",
        selector: "#card-a",
        bbox: { x: 24, y: 24, width: 240, height: 140 },
      }),
      makeNode({
        id: 2,
        parentId: 0,
        tag: "article",
        selector: "#card-b",
        bbox: { x: 280, y: 26, width: 240, height: 168 }, // 2px top jitter (XRAY-004) + 28px grid height mismatch (XRAY-006)
      }),
      makeNode({
        id: 3,
        parentId: 0,
        tag: "h2",
        selector: "#hangul-heading",
        bbox: { x: 24, y: 220, width: 300, height: 56 },
        fontSizePx: 20,
        lineHeightPx: 24, // 1.20 < 1.35 min_hangul_line_height
        wordBreak: "normal", // missing keep-all
        directText: "결정론적 시각 디자인 품질 검증 함",
        renderedLineCount: 2,
        lastLineText: "함", // 1-syllable Hangul orphan
      }),
      makeNode({
        id: 4,
        parentId: 0,
        tag: "div",
        selector: "#overflow-box",
        bbox: { x: 24, y: 300, width: 200, height: 32 },
        clientWidth: 200,
        scrollWidth: 340, // overflow!
        overflowX: "hidden",
        whiteSpace: "nowrap",
        textOverflow: "clip", // missing ellipsis!
      }),
      makeNode({
        id: 5,
        parentId: 0,
        tag: "div",
        selector: "#slop-banner",
        bbox: { x: 24, y: 360, width: 320, height: 64 },
        backgroundImage: "linear-gradient(135deg, #6366f1, #8b5cf6)", // boilerplate AI-slop gradient!
      }),
    ]);

    const res = evaluateXrayScene(scene, tokens);
    expect(res.verdict).toBe("fail");
    expect(res.findings.some((f) => f.rule_id === "XRAY-004")).toBe(true);
    expect(
      res.findings.filter((f) => f.rule_id === "XRAY-005").length,
    ).toBe(3); // missing keep-all + cramped line-height + 1-syllable orphan
    expect(res.findings.filter((f) => f.rule_id === "XRAY-006").length).toBe(2); // clipped nowrap without ellipsis + grid card height mismatch
    expect(
      res.findings.some(
        (f) => f.rule_id === "XRAY-007" && f.severity === "blocking" && f.selector === "#slop-banner",
      ),
    ).toBe(true);
  });
});
