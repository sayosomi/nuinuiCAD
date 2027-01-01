import { accessSync, constants } from "node:fs";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { compileDslDocument, parseDslSnapshot } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { CanvasIdentityCandidate, CanvasOverlayText, CanvasOverlayLine, CanvasOverlayPolyline } from "./DrawingCanvasTypes";
import { CanvasOverlay } from "./CanvasOverlay";
import { LEGACY_CANVAS_THEME } from "./canvasTheme";
import type { ComputedBezierCurve, ComputedLine, ComputedOffsetLine, DrawingModifierStroke } from "../types/geometry";

const overlayLine = (elementId: string, x = 20): CanvasOverlayLine => {
  const line: ComputedLine = {
    kind: "line",
    elementId,
    name: elementId,
    startPointId: `${elementId}-start`,
    endPointId: `${elementId}-end`,
    start: { kind: "point", elementId: `${elementId}-start`, name: "start", x: 0, y: 0 },
    end: { kind: "point", elementId: `${elementId}-end`, name: "end", x: 100, y: 0 },
    length: 100,
    startAngleDeg: 0,
    endAngleDeg: 180,
    startTangentAngleDeg: 0,
    endTangentAngleDeg: 180
  };
  return { line, start: { x, y: 100 }, end: { x: x + 100, y: 100 } };
};

const overlayText = (
  elementId: string,
  text: string,
  fontSizePx: number
): CanvasOverlayText => ({
  text: {
    kind: "text",
    elementId,
    name: elementId,
    text,
    anchor: { kind: "point", elementId: `${elementId}-anchor`, name: "anchor", x: 0, y: 0 },
    fontSize: fontSizePx
  },
  screen: { x: 20, y: 30 },
  fontSizePx
});

const overlayView = (
  overlayTexts: CanvasOverlayText[],
  options: Partial<Parameters<typeof CanvasOverlay>[0]> = {}
) => (
  <CanvasOverlay
    viewportSize={{ width: 500, height: 400 }}
    overlayLines={[]}
    overlayArcs={[]}
    overlayCurves={[]}
    overlayOffsetLines={[]}
    overlayPoints={[]}
    selectedBezierEditingHelper={null}
    selectedBezierHandles={[]}
    overlayPointPickCandidates={[]}
    selectedElementIdSet={new Set()}
    draftLinePickElementIds={new Set()}
    pickCandidateLineIds={new Set()}
    selectedElementId={null}
    canvasTheme={LEGACY_CANVAS_THEME}
    showCanvasPointNames={false}
    showCanvasGeometryNames={false}
    showCanvasPoints={false}
    isPointPickActive={false}
    isNumericReferencePickActive={false}
    isLinePickActive={false}
    hoveredElementIds={new Set()}
    hoverRepresentativeElementId={null}
    {...options}
    overlayTexts={overlayTexts}
  />
);

const renderOverlay = (texts: CanvasOverlayText[], options: Partial<Parameters<typeof CanvasOverlay>[0]> = {}) =>
  render(overlayView(texts, options));

const launchLabelCssChromium = async () => {
  const executablePath = [
    process.env.CHROME_BIN?.trim(),
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    chromium.executablePath()
  ].find(path => {
    if (!path) return false;
    try { accessSync(path, constants.X_OK); return true; } catch { return false; }
  });
  if (!executablePath) throw new Error("Chromium required for the label CSS regression: set CHROME_BIN or install Playwright Chromium");
  return chromium.launch({ executablePath, headless: true });
};

describe("CanvasOverlay text rendering", () => {
  const textTheme = { ...LEGACY_CANVAS_THEME, foreground: "#112233", warning: "#aabbcc" };

  it("writes evaluated document size to the final SVG node and preserves line placement", () => {
    const { container } = renderOverlay([
      overlayText("size-3", "small", 3),
      overlayText("size-30", "large\nsecond line", 30)
    ], { canvasTheme: textTheme });
    const textNodes = container.querySelectorAll("text.overlay-text");

    expect(textNodes).toHaveLength(2);
    expect(textNodes[0]).toHaveStyle({ fontSize: "3px" });
    expect(textNodes[0]).toHaveAttribute("fill", "#112233");
    expect(textNodes[1]).toHaveStyle({ fontSize: "30px" });
    expect(textNodes[0]).toHaveAttribute("x", "20");
    expect(textNodes[0]).toHaveAttribute("y", "30");
    expect(textNodes[1].querySelectorAll('tspan[y="90"]')).toHaveLength(1);
    expect(textNodes[1].querySelector('tspan[y="90"]')).toHaveTextContent("second line");
    expect(textNodes[1].querySelector("[textLength], [lengthAdjust]")).toBeNull();
  });

  it("rotates the existing label runs around the unshifted screen anchor", () => {
    const original = overlayText("label", "AB\n日本", 4);
    const item = { ...original, text: { ...original.text, angleDeg: 90 } };
    const { container } = renderOverlay([item], { canvasTheme: textTheme });
    const text = container.querySelector("text.overlay-text");
    expect(text).toHaveAttribute("transform", "rotate(-90 20 30)");
    expect(text).toHaveAttribute("x", "20");
    expect(text).toHaveAttribute("y", "30");
    expect([...text!.querySelectorAll("tspan")].map(node => node.textContent)).toEqual(["AB", "日本"]);
  });

  it("resolves fixed and theme-role Drawing Modifier colors per text", () => {
    const strokes = new Map<string, DrawingModifierStroke>([
      ["fixed-label", { widthPx: 1, style: "solid", color: { kind: "fixed", hex: "#445566" } }],
      ["warning-label", { widthPx: 1, style: "solid", color: { kind: "themeRole", role: "warning" } }]
    ]);
    const { container } = renderOverlay([
      overlayText("plain-label", "plain", 12),
      overlayText("fixed-label", "fixed", 12),
      overlayText("warning-label", "warning", 12)
    ], { canvasTheme: textTheme, effectiveDrawingModifierStrokes: strokes });

    expect(Array.from(container.querySelectorAll("text.overlay-text"), (node) => ({
      label: node.textContent,
      fill: node.getAttribute("fill")
    }))).toEqual([
      { label: "plain", fill: "#112233" },
      { label: "fixed", fill: "#445566" },
      { label: "warning", fill: "#aabbcc" }
    ]);
  });

  it("#1769 keeps evaluated Canvas label fills under the production stylesheet", async () => {
    const theme = {
      ...textTheme, muted: "#556677", background: "#faf0ea", selection: "#236789", accent: "#205b81"
    };
    const rendered = (literalColor: string, selected: boolean) => {
      const source = [
        "nui 1",
        "style RedText {",
        `  color: ${literalColor},`,
        "}",
        "style WarningText {",
        "  color: warning,",
        "}",
        'text Note [RedText] = label(text: "前身頃\\n見返し", anchor: (0, 0), size: 6)',
        'text Plain = label(text: "Plain", anchor: (0, 20), size: 6)',
        "namespace Group {",
        '  text Inherited [RedText] = label(text: "Inherited", anchor: (0, 40), size: 6)',
        '  text Override [WarningText] = label(text: "Override", anchor: (0, 60), size: 6)',
        "}"
      ].join("\n");
      const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 1 });
      const compiled = compileDslDocument(source, {
        preparsed,
        assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `label-fill:${i}`]))
      });
      if (!isLastGoodDslDocument(compiled)) throw new Error("Expected valid label source");
      expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const evaluation = evaluateElements(compiled.document.elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: undefined
      }));
      expect(evaluation.errors).toEqual([]);
      const texts = ["Note", "Plain", "Inherited", "Override"].map(name => {
        const text = [...evaluation.computedGeometry.values()].find(geometry => geometry.name === name);
        if (text?.kind !== "text" || !text.anchor) throw new Error(`Missing computed label ${name}`);
        return { text, screen: { x: 20, y: 30 - text.anchor.y }, fontSizePx: 12 };
      });
      const [note, plain, inherited, override] = texts;
      expect(evaluation.effectiveDrawingModifierStrokes?.get(note!.text.elementId)?.color)
        .toEqual({ kind: "fixed", hex: literalColor.toLowerCase() });
      expect(evaluation.effectiveDrawingModifierStrokes?.get(inherited!.text.elementId)?.color)
        .toEqual({ kind: "fixed", hex: literalColor.toLowerCase() });
      expect(evaluation.effectiveDrawingModifierStrokes?.get(override!.text.elementId)?.color)
        .toEqual({ kind: "themeRole", role: "warning" });
      expect(plain!.text.text).toBe("Plain");
      const view = renderOverlay(texts, {
        canvasTheme: theme, effectiveDrawingModifierStrokes: evaluation.effectiveDrawingModifierStrokes,
        selectedElementIdSet: new Set(selected ? [note!.text.elementId] : []),
        showCanvasPointNames: true, showCanvasGeometryNames: true,
        overlayIdentityCandidates: [
          { elementId: "P", name: "Point name", kind: "point", representativeScreen: { x: 30, y: 40 } },
          { elementId: "G", name: "Geometry name", kind: "line", representativeScreen: { x: 50, y: 60 } }
        ],
        hoverRepresentativeElementId: "G",
        hoveredElementIds: new Set(["G"]),
        mirrorCopyPreviewLabels: [{ ownerId: "mirror", name: "Existing preview name", anchor: { x: 80, y: 90 } }]
      });
      const result = view.container.innerHTML;
      view.unmount();
      return result;
    };
    const browser = await launchLabelCssChromium();
    try {
      const page = await browser.newPage();
      const css = await readFile("src/styles.css", "utf8");
      const stages = [
        { name: "fixed", literal: "#FF0000", selected: false, note: "rgb(255, 0, 0)", inherited: "rgb(255, 0, 0)" },
        { name: "changed", literal: "#008000", selected: false, note: "rgb(0, 128, 0)", inherited: "rgb(0, 128, 0)" },
        { name: "selected", literal: "#008000", selected: true, note: "rgb(35, 103, 137)", inherited: "rgb(0, 128, 0)" },
        { name: "deselected", literal: "#008000", selected: false, note: "rgb(0, 128, 0)", inherited: "rgb(0, 128, 0)" }
      ];
      await page.setContent(`<style>${css}</style>${stages.map(stage =>
        `<section id="${stage.name}">${rendered(stage.literal, stage.selected)}</section>`).join("")}`);
      for (const stage of stages) {
        const observed = await page.locator(`#${stage.name} .drawing-overlay text:not(.overlay-text-selection-emphasis)`).evaluateAll(nodes =>
          Object.fromEntries(nodes.map(node => {
            const style = getComputedStyle(node);
            return [node.textContent, {
              authoredFill: node.getAttribute("fill"), fill: style.fill, stroke: style.stroke,
              paintOrder: style.paintOrder, strokeWidth: style.strokeWidth,
              runs: Array.from(node.querySelectorAll("tspan"), child => getComputedStyle(child).fill)
            }];
          })));
        if (process.env.NUI_LABEL_FILL_1769_EVIDENCE === "1") {
          console.info("#1769", browser.version(), stage.name, JSON.stringify(observed));
        }
        expect.soft(observed["前身頃見返し"], stage.name).toMatchObject({
          fill: stage.note, stroke: "rgb(250, 240, 234)", paintOrder: "stroke", strokeWidth: "3px",
          runs: [stage.note, stage.note]
        });
        expect.soft(observed["Plain"]?.fill, stage.name).toBe("rgb(17, 34, 51)");
        expect.soft(observed["Inherited"]?.fill, stage.name).toBe(stage.inherited);
        expect.soft(observed["Override"]?.fill, stage.name).toBe("rgb(170, 187, 204)");
        expect(observed["Point name"]?.fill).toBe("rgb(17, 34, 51)");
        expect(observed["Geometry name"]?.fill).toBe("rgb(32, 91, 129)");
        expect(observed["Existing preview name"]?.fill).toBe("rgb(85, 102, 119)");
      }
    } finally {
      await browser.close();
    }
  }, 30_000);

  it("#1698 paints a pointer-transparent glyph emphasis behind selected labels only", async () => {
    const source = [
      "nui 1",
      "style Ink {",
      "  color: #008000,",
      "}",
      'text Small [Ink] = label(text: "AB\\n日本", anchor: (35, -40), size: 10, angleDeg: 35)',
      'text Large = label(text: "REJECT", anchor: (100, -180), size: 100)',
      'text Plain = label(text: "Plain", anchor: (350, -90), size: 10)'
    ].join("\n");
    const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 1 });
    const compiled = compileDslDocument(source, {
      preparsed,
      assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `selected-glyph:${i}`]))
    });
    if (!isLastGoodDslDocument(compiled)) throw new Error(`Expected valid glyph fixture: ${JSON.stringify(compiled.diagnostics)}`);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const evaluation = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    const labels = ["Small", "Large", "Plain"].map(name => {
      const text = [...evaluation.computedGeometry.values()].find(geometry => geometry.name === name);
      if (text?.kind !== "text" || !text.anchor) throw new Error(`Missing glyph fixture ${name}`);
      return { text, screen: { x: text.anchor.x, y: -text.anchor.y }, fontSizePx: text.fontSize };
    });
    const [small, large] = labels;
    const smallId = small!.text.elementId;
    const largeId = large!.text.elementId;
    const light = { ...textTheme, selection: "#236789", background: "#faf0ea" };
    const dark = { ...textTheme, foreground: "#eeeeee", selection: "#80d8ff", background: "#17202a" };
    const cases = [
      { name: "initial", theme: light, selection: "rgb(35, 103, 137)", halo: "rgb(250, 240, 234)", selected: false, hover: false },
      { name: "selected-light", theme: light, selection: "rgb(35, 103, 137)", halo: "rgb(250, 240, 234)", selected: true, hover: false },
      { name: "hover-dark", theme: dark, selection: "rgb(128, 216, 255)", halo: "rgb(23, 32, 42)", selected: true, hover: true },
      { name: "leave-dark", theme: dark, selection: "rgb(128, 216, 255)", halo: "rgb(23, 32, 42)", selected: true, hover: false },
      { name: "cleared-dark", theme: dark, selection: "rgb(128, 216, 255)", halo: "rgb(23, 32, 42)", selected: false, hover: false }
    ];
    const browser = await launchLabelCssChromium();
    try {
      const page = await browser.newPage();
      const css = await readFile("src/styles.css", "utf8");
      await page.setContent(`<style>${css}</style>${cases.map(({ name, theme, selected, hover }) => {
        const view = renderOverlay(labels, {
          canvasTheme: theme, effectiveDrawingModifierStrokes: evaluation.effectiveDrawingModifierStrokes,
          selectedElementId: selected ? smallId : null,
          selectedElementIdSet: new Set(selected ? [smallId, largeId, "line"] : []),
          hoveredElementIds: new Set(hover ? [smallId] : []),
          hoverRepresentativeElementId: hover ? smallId : null,
          overlayLines: [overlayLine("line")]
        });
        const markup = view.container.innerHTML;
        view.unmount();
        return `<section id="${name}">${markup}</section>`;
      }).join("")}`);
      for (const stage of cases) {
        const observed = await page.locator(`#${stage.name} .drawing-overlay`).evaluate(svg => {
          const foregroundSelector = "text:is(.overlay-text, .overlay-selected-text)";
          const foreground = Array.from(svg.querySelectorAll(foregroundSelector));
          const emphasis = [...svg.querySelectorAll("text.overlay-text-selection-emphasis")];
          const geometry = (node: Element) => ({
            x: node.getAttribute("x"),
            y: node.getAttribute("y"),
            fontSize: getComputedStyle(node).fontSize,
            transform: node.getAttribute("transform"),
            runs: [...node.querySelectorAll("tspan")].map(run => [
              run.textContent, run.getAttribute("x"), run.getAttribute("y")
            ])
          });
          return {
            foreground: foreground.map(node => ({
              geometry: geometry(node),
              fill: getComputedStyle(node).fill,
              halo: getComputedStyle(node).stroke,
              width: getComputedStyle(node).strokeWidth,
              selected: node.classList.contains("overlay-selected-text")
            })),
            emphasis: emphasis.map(node => {
              const style = getComputedStyle(node);
              return {
                geometry: geometry(node),
                behind: foreground.every(label => (node.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0),
                hidden: node.parentElement?.getAttribute("aria-hidden") === "true",
                fill: style.fill, stroke: style.stroke, width: style.strokeWidth,
                opacity: style.opacity, pointerEvents: style.pointerEvents
              };
            }),
            selectedLineCount: svg.querySelectorAll(".overlay-selected-line").length
          };
        });
        expect(observed.foreground, stage.name).toHaveLength(3);
        const [smallText, largeText, plainText] = observed.foreground;
        expect(smallText, stage.name).toMatchObject({
          geometry: { x: "35", y: "40", fontSize: "10px", transform: "rotate(-35 35 40)", runs: [["AB", "35", "48"], ["日本", "35", "60"]] },
          fill: stage.selected ? stage.selection : "rgb(0, 128, 0)", halo: stage.halo, width: "3px", selected: stage.selected
        });
        expect(largeText, stage.name).toMatchObject({
          geometry: { x: "100", y: "180", fontSize: "100px", transform: null, runs: [["REJECT", "100", "260"]] },
          fill: stage.selected ? stage.selection : stage.theme === dark ? "rgb(238, 238, 238)" : "rgb(17, 34, 51)", selected: stage.selected
        });
        expect(plainText, stage.name).toMatchObject({
          fill: stage.theme === dark ? "rgb(238, 238, 238)" : "rgb(17, 34, 51)", selected: false
        });
        expect(observed.selectedLineCount > 0, stage.name).toBe(stage.selected);

        expect.soft(observed.emphasis, stage.name).toEqual(stage.selected ? [smallText, largeText].map(label => ({
          geometry: label!.geometry, behind: true, hidden: true, fill: "none",
          stroke: stage.selection, width: "7px", opacity: "0.3", pointerEvents: "none"
        })) : []);
      }
    } finally {
      await browser.close();
    }
  }, 30_000);

  it("updates the final SVG font size when Canvas zoom changes", () => {
    const { container, rerender } = renderOverlay([overlayText("label", "text", 3)]);
    const textNode = () => container.querySelector("text.overlay-text");

    expect(textNode()).toHaveStyle({ fontSize: "3px" });

    rerender(
      <CanvasOverlay
        viewportSize={{ width: 500, height: 400 }}
        overlayLines={[]}
        overlayArcs={[]}
        overlayCurves={[]}
        overlayOffsetLines={[]}
        overlayPoints={[]}
        overlayTexts={[overlayText("label", "text", 6)]}
        selectedBezierEditingHelper={null}
        selectedBezierHandles={[]}
        overlayPointPickCandidates={[]}
        selectedElementIdSet={new Set()}
        draftLinePickElementIds={new Set()}
        pickCandidateLineIds={new Set()}
        selectedElementId={null}
        canvasTheme={LEGACY_CANVAS_THEME}
        showCanvasPointNames={false}
        showCanvasGeometryNames={false}
        showCanvasPoints={false}
        isPointPickActive={false}
        isNumericReferencePickActive={false}
        isLinePickActive={false}
        hoveredElementIds={new Set()}
        hoverRepresentativeElementId={null}
      />
    );

    expect(textNode()).toHaveStyle({ fontSize: "6px" });
  });

  it("scopes selection, pick, and Bezier presentation colors from CanvasTheme", () => {
    const theme = {
      ...LEGACY_CANVAS_THEME,
      selection: "#selection",
      selectionOutline: "#selection-outline",
      pickCandidate: "#pick",
      bezierHandleLine: "#handle-line",
      bezierHandlePoint: "#handle-point"
    };
    const { container } = render(
      <CanvasOverlay
        viewportSize={{ width: 500, height: 400 }}
        overlayLines={[]}
        overlayArcs={[]}
        overlayCurves={[]}
        overlayOffsetLines={[]}
        overlayPoints={[]}
        overlayTexts={[]}
        selectedBezierEditingHelper={null}
        selectedBezierHandles={[]}
        overlayPointPickCandidates={[]}
        selectedElementIdSet={new Set()}
        draftLinePickElementIds={new Set()}
        pickCandidateLineIds={new Set()}
        selectedElementId={null}
        canvasTheme={theme}
        showCanvasPointNames={false}
        showCanvasGeometryNames={false}
        showCanvasPoints={false}
        isPointPickActive={false}
        isNumericReferencePickActive={false}
        isLinePickActive={false}
        hoveredElementIds={new Set()}
        hoverRepresentativeElementId={null}
      />
    );
    const style = container.querySelector(".drawing-overlay")?.getAttribute("style") ?? "";

    expect(style).toContain("--canvas-selection: #selection");
    expect(style).toContain("--canvas-selection-outline: #selection-outline");
    expect(style).toContain("--canvas-pick-candidate: #pick");
    expect(style).toContain("--canvas-bezier-handle-line: #handle-line");
    expect(style).toContain("--canvas-bezier-handle-point: #handle-point");
  });

  it("renders the pre-mutation helper without making it a pick candidate", () => {
    const helperCurve: ComputedBezierCurve = {
      kind: "bezierCurve",
      elementId: "curve",
      name: "Curve",
      startPointId: null,
      endPointId: null,
      intermediatePointIds: [],
      intermediateSlotIds: [],
      segments: [],
      length: 0,
      startTangentAngleDeg: null,
      endTangentAngleDeg: null,
      startHandleAngleDeg: 0,
      startHandleLength: 0,
      endHandleAngleDeg: 0,
      endHandleLength: 0
    };
    const { container } = render(
      <CanvasOverlay
        viewportSize={{ width: 500, height: 400 }}
        overlayLines={[]}
        overlayArcs={[]}
        overlayCurves={[]}
        overlayOffsetLines={[]}
        overlayPoints={[]}
        overlayTexts={[]}
        selectedBezierEditingHelper={{ curve: helperCurve, points: [{ x: 10, y: 20 }, { x: 30, y: 40 }] }}
        selectedBezierHandles={[]}
        overlayPointPickCandidates={[]}
        selectedElementIdSet={new Set()}
        draftLinePickElementIds={new Set()}
        pickCandidateLineIds={new Set(["curve"])}
        selectedElementId={null}
        canvasTheme={LEGACY_CANVAS_THEME}
        showCanvasPointNames={false}
        showCanvasGeometryNames={false}
        showCanvasPoints={false}
        isPointPickActive={false}
        isNumericReferencePickActive={true}
        isLinePickActive={true}
        hoveredElementIds={new Set()}
        hoverRepresentativeElementId={null}
      />
    );
    const helper = container.querySelector(".overlay-bezier-editing-helper");

    expect(helper).not.toBeNull();
    expect(helper).not.toHaveAttribute("data-line-pick-candidate");
    expect(helper).not.toHaveAttribute("data-numeric-reference-candidate");
  });
});

describe("CanvasOverlay direction arrows", () => {
  const arrowBounds = (polygon: SVGPolygonElement) => {
    const coordinates = polygon.getAttribute("points")!.split(" ").map((point) => point.split(",").map(Number));
    const xs = coordinates.map(([x]) => x!);
    const ys = coordinates.map(([, y]) => y!);
    return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  };

  it("renders one fixed-size, non-interactive arrow for each visible ordered path when enabled", () => {
    const points = [{ x: 0, y: 80 }, { x: 40, y: 80 }];
    const element = (elementId: string) => ({ elementId });
    const { container } = renderOverlay([], {
      overlayLines: [overlayLine("line")],
      overlayArcs: [{ arc: element("arc"), start: points[0]!, end: points[1]!, points } as never],
      overlayCurves: [{ curve: element("curve"), points } as never],
      overlayOffsetLines: [{ line: element("offset"), points } as never],
      overlayJoinedPaths: [{ line: element("joined"), points } as never],
      overlayPolylines: [{ polyline: element("polyline"), points } as never],
      showCanvasDirectionArrows: true
    });
    const arrows = [...container.querySelectorAll<SVGPolygonElement>("[data-canvas-direction-arrow]")];

    expect(arrows.map((arrow) => arrow.getAttribute("data-canvas-direction-arrow"))).toEqual([
      "line",
      "arc",
      "curve",
      "offset",
      "joined",
      "polyline"
    ]);
    for (const arrow of arrows) {
      expect(arrow.getAttribute("points")).not.toMatch(/NaN|Infinity/);
      expect(arrowBounds(arrow)).toEqual({ width: 20, height: 12 });
      expect(arrow.getAttribute("vector-effect")).toBe("non-scaling-stroke");
      expect(arrow.style.pointerEvents).toBe("none");
    }
  });

  it("points along the path direction and reverses when path order is reversed", () => {
    const forward = overlayLine("forward");
    const reverse = { ...overlayLine("reverse"), start: forward.end, end: forward.start };
    const { container } = renderOverlay([], {
      overlayLines: [forward, reverse],
      showCanvasDirectionArrows: true
    });
    const arrows = [...container.querySelectorAll<SVGPolygonElement>("[data-canvas-direction-arrow]")];

    expect(arrows[0]?.getAttribute("points")).toBe("80,100 70,106 70,102.6 60,102.6 60,97.4 70,97.4 70,94");
    expect(arrows[1]?.getAttribute("points")).toBe("60,100 70,94 70,97.4 80,97.4 80,102.6 70,102.6 70,106");
  });

  it("uses the Canvas theme accent and background for arrow fill and outline", () => {
    const theme = { ...LEGACY_CANVAS_THEME, accent: "#123456", background: "#abcdef" };
    const { container } = renderOverlay([], {
      overlayLines: [overlayLine("themed")],
      canvasTheme: theme,
      showCanvasDirectionArrows: true
    });
    const arrow = container.querySelector<SVGPolygonElement>("[data-canvas-direction-arrow]");

    expect(arrow).toHaveAttribute("fill", "#123456");
    expect(arrow).toHaveAttribute("stroke", "#abcdef");
    expect(arrow).toHaveAttribute("stroke-width", "1.5");
  });

  it("draws no direction markers while the independent toggle is off", () => {
    const { container } = renderOverlay([], { overlayLines: [overlayLine("hidden-toggle")] });
    expect(container.querySelectorAll("[data-canvas-direction-arrow]")).toHaveLength(0);
  });

  it("keeps the arrow's screen-space size stable when the displayed path is zoomed", () => {
    const boundsForZoom = (elementId: string, startX: number, endX: number) => {
      const line = overlayLine(elementId);
      const { container } = renderOverlay([], {
        overlayLines: [{ ...line, start: { x: startX, y: 80 }, end: { x: endX, y: 80 } }],
        showCanvasDirectionArrows: true
      });
      const polygon = container.querySelector<SVGPolygonElement>("[data-canvas-direction-arrow]");
      if (!polygon) throw new Error("Expected a direction arrow");
      return arrowBounds(polygon);
    };

    expect(boundsForZoom("zoomed-out", 10, 50)).toEqual({ width: 20, height: 12 });
    expect(boundsForZoom("zoomed-out", 10, 50)).toEqual(boundsForZoom("zoomed-in", 10, 90));
  });
});

describe("CanvasOverlay selection layers", () => {
  const renderSelectionLayers = (
    overlayLines: CanvasOverlayLine[],
    selectedElementIds: string[],
    pickSelectedElementIds: string[]
  ) => render(
    <CanvasOverlay
      viewportSize={{ width: 500, height: 400 }}
      overlayLines={overlayLines}
      overlayArcs={[]}
      overlayCurves={[]}
      overlayOffsetLines={[]}
      overlayPoints={[]}
      overlayTexts={[]}
      selectedBezierEditingHelper={null}
      selectedBezierHandles={[]}
      overlayPointPickCandidates={[]}
      selectedElementIdSet={new Set(selectedElementIds)}
      draftLinePickElementIds={new Set()}
      pickSelectedElementIdSet={new Set(pickSelectedElementIds)}
      pickCandidateLineIds={new Set()}
      selectedElementId={selectedElementIds[0] ?? null}
      canvasTheme={LEGACY_CANVAS_THEME}
      showCanvasPointNames={false}
      showCanvasGeometryNames={false}
      showCanvasPoints={false}
      isPointPickActive={false}
      isNumericReferencePickActive={false}
      isLinePickActive={false}
      hoveredElementIds={new Set()}
      hoverRepresentativeElementId={null}
    />
  );

  it.each([
    ["normal-selection-only", ["normal"], [], 1, 0],
    ["Pick-selection-only", [], ["pick"], 0, 1],
    ["different elements carrying the two states", ["normal"], ["pick"], 1, 1],
    ["one element carrying both states", ["same"], ["same"], 1, 1]
  ] as const)("preserves %s as separate layers", (_label, selectedIds, pickIds, normalCount, pickCount) => {
    const ids = [...new Set([...selectedIds, ...pickIds])];
    const pickIdSet = new Set<string>(pickIds);
    const { container } = renderSelectionLayers(
      ids.map((id, index) => overlayLine(id, 20 + index * 8)),
      [...selectedIds],
      [...pickIds]
    );

    expect(container.querySelectorAll(".overlay-selected-line")).toHaveLength(normalCount);
    expect(container.querySelectorAll(".overlay-pick-selected-line")).toHaveLength(pickCount);
    expect(container.querySelectorAll("[data-normal-selection='true']")).toHaveLength(
      selectedIds.filter((id) => pickIdSet.has(id)).length
    );
    expect(container.querySelectorAll("[data-pick-selection='true']")).toHaveLength(pickCount);
  });
});

describe("#2326 selected stroke in production CSS", () => {
  it("uses effective widths and distinguishes picked lines without widening pointer targeting", async () => {
    const source = [
      "nui 1",
      "style Wide {", "  color: muted,", "  width: 7px,", "}",
      "style ExtraWide {", "  color: muted,", "  width: 15px,", "}",
      "line RootWide [Wide] = segment(start: (0, 0), end: (70, 0))",
      "line RootExtra [ExtraWide] = segment(start: (0, 16), end: (70, 16))",
      "example [Wide] {",
      "  line ExampleWide = segment(start: (0, 32), end: (70, 32))",
      "}"
    ].join("\n");
    const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 1 });
    const compiled = compileDslDocument(source, {
      preparsed,
      assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `selection-width:${i}`]))
    });
    if (!isLastGoodDslDocument(compiled)) throw new Error(`Invalid selection fixture: ${JSON.stringify(compiled.diagnostics)}`);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const result = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: undefined
    }));
    expect(result.errors).toEqual([]);
    const named = ["RootWide", "RootExtra", "ExampleWide"].map(name => {
      const line = [...result.computedGeometry.values()].find(value => value.name === name);
      if (line?.kind !== "line") throw new Error(`Missing fixture line ${name}`);
      return line;
    });
    expect(named.map(line => result.effectiveDrawingModifierStrokes?.get(line.elementId)?.widthPx))
      .toEqual([7, 15, 7]);
    const lineAt = (line: ComputedLine, y: number) =>
      ({ line, start: { x: 30, y }, end: { x: 230, y } });
    const strokes = new Map(result.effectiveDrawingModifierStrokes);
    const sample = strokes.get(named[0]!.elementId)!;
    strokes.set("zero", { ...sample, widthPx: 0 });
    strokes.set("one", { ...sample, widthPx: 1 });
    const lines = [
      lineAt(overlayLine("zero").line, 25), lineAt(overlayLine("one").line, 55),
      lineAt(named[0]!, 85), lineAt(named[1]!, 115), lineAt(named[2]!, 145),
      lineAt(overlayLine("default").line, 175)
    ];
    const ids = lines.map(({ line }) => line.elementId);
    const renderCase = (
      normal: boolean, pick: boolean, candidate: false | "line" | "numeric",
      draft = false, selection = "#6699cc", pickCandidate = "#336699"
    ) => {
      const view = renderOverlay([], {
        overlayLines: lines,
        canvasTheme: { ...LEGACY_CANVAS_THEME, selection, pickCandidate },
        effectiveDrawingModifierStrokes: strokes,
        selectedElementIdSet: new Set(normal ? ids : []),
        selectedElementId: normal ? ids[0]! : null,
        pickSelectedElementIdSet: new Set(pick ? ids : []),
        draftLinePickElementIds: new Set(draft ? ids : []),
        pickCandidateLineIds: new Set(candidate ? ids : []),
        isLinePickActive: candidate === "line",
        isNumericReferencePickActive: candidate === "numeric"
      });
      const html = view.container.innerHTML;
      view.unmount();
      return html;
    };
    const browser = await launchLabelCssChromium();
    try {
      const page = await browser.newPage();
      const css = await readFile("src/styles.css", "utf8");
      const measure = async (html: string) => {
        await page.setContent(`<style>${css}</style><div id="fixture" style="position:fixed;left:0;top:0;width:500px;height:400px">${html}</div>`);
        return page.locator(".drawing-overlay > g").evaluateAll(groups => groups.map(group =>
          Array.from(group.querySelectorAll(":scope > line"), line => {
            const css = getComputedStyle(line);
            return [css.strokeWidth, css.pointerEvents, css.opacity, css.stroke, css.strokeLinecap, css.strokeLinejoin, css.filter];
          })
        ));
      };
      const selected = await measure(renderCase(true, false, false));
      expect.soft(selected.map(group => group.find(stroke => stroke[1] === "none")?.[0]))
        .toEqual(["10px", "10px", "16px", "24px", "16px", "10px"]);
      for (const group of selected) {
        expect.soft(group.map(stroke => stroke.slice(1, 3))).toEqual([["none", "1"], ["stroke", "1"]]);
        expect.soft(group[0]?.[3]).toBe("color(srgb 0.4 0.6 0.8 / 0.3)");
        expect.soft(group[1]?.[0]).toBe("10px");
        expect.soft(group[1]?.[3]).toBe("rgba(0, 0, 0, 0)");
        expect.soft(group[0]?.slice(4)).toEqual(["butt", "miter", "none"]);
      }
      expect.soft(await page.evaluate(() => [88, 91, 94].map(y =>
        document.elementFromPoint(120, y)?.tagName.toLowerCase()
      ))).toEqual(["line", "div", "div"]);
      const bright = await measure(renderCase(true, false, false, false, "#cc9966"));
      expect.soft(bright[2]?.[0]?.[3]).toBe("color(srgb 0.8 0.6 0.4 / 0.3)");
      // A disconnected path also matches the transparent offset hit-target rule.
      const endpoint = (x: number) => ({...lines[0]!.line.start, x, y: 50});
      const runs = [[endpoint(10), endpoint(60)], [endpoint(100), endpoint(150)]];
      const splitOffset: ComputedOffsetLine = {
        kind: "offsetLine", elementId: "split", name: "split", baseLineIds: ["line"],
        start: endpoint(10), end: endpoint(150), closed: false, length: 100, startTangentAngleDeg: 0, endTangentAngleDeg: 0,
        segments: runs.map(run => ({kind: "line", start: run[0]!, end: run[1]!, length: 50}))
      };
      const showSplit = async (candidate?: "line" | "numeric", picked = false) => {
        const split = renderOverlay([], {
          overlayOffsetLines: [{line: splitOffset, points: runs[0]!, runs}],
          canvasTheme: {...LEGACY_CANVAS_THEME, selection: "#6699cc", pickCandidate: "#336699"},
          effectiveDrawingModifierStrokes: new Map([["split", {...sample, widthPx: 6}]]),
          selectedElementIdSet: new Set(["split"]), selectedElementId: "split",
          pickSelectedElementIdSet: new Set(picked ? ["split"] : []),
          pickCandidateLineIds: new Set(candidate ? ["split"] : []),
          isLinePickActive: candidate === "line", isNumericReferencePickActive: candidate === "numeric"
        });
        await measure(split.container.innerHTML);
        split.unmount();
        return page.locator("path.overlay-offset-run").evaluateAll(nodes => nodes.map(node => {
          const style = getComputedStyle(node);
          return [style.stroke, style.strokeWidth, style.pointerEvents];
        }));
      };
      await showSplit();
      expect(await page.locator("path.overlay-selected-line").evaluate(node => {
        const path = node as SVGPathElement;
        const style = getComputedStyle(path);
        return [style.stroke, style.strokeWidth, style.pointerEvents,
          [35,80,125].map(x => path.isPointInStroke(new DOMPoint(x, 55)))];
      })).toEqual(["color(srgb 0.4 0.6 0.8 / 0.3)", "15px", "none", [true,false,true]]);
      // Assert literal computed CSS for both visible states, without
      // changing the existing interaction widths in the underlying modes.
      const pickGlow = "drop-shadow(color(srgb 0.2 0.4 0.6 / 0.62) 0px 0px 3px)";
      const pickStroke = ["8px", "stroke", "1", "rgb(51, 102, 153)", "round", "round", pickGlow];
      const candidateColor = "color(srgb 0.2 0.4 0.6 / 0.34)";
      for (const kind of ["line", "numeric"] as const) {
        expect(await showSplit(kind)).toEqual([[candidateColor, "13px", "stroke"]]);
        expect(await showSplit(kind, true)).toEqual([
          ["color(srgb 0.4 0.6 0.8 / 0.3)", "15px", "none"],
          ["rgb(51, 102, 153)", "13px", "stroke"]
        ]);
      }
      const candidateStroke = ["13px", "stroke", "1", candidateColor, "butt", "miter", "none"];
      const pickedCandidateStroke = ["13px", "stroke", "1", "rgb(51, 102, 153)", "round", "round", pickGlow];
      const normalWithPick = ["13px", "13px", "16px", "24px", "16px", "13px"].map(width =>
        [width, "none", "0.72", "color(srgb 0.4 0.6 0.8 / 0.3)", "butt", "miter", "none"]
      );
      const readMarkers = () => page.locator(".overlay-draft-line-pick-marker").evaluateAll(groups => groups.map(group => {
        const circle = group.querySelector("circle")!;
        const path = group.querySelector("path")!;
        const marker = getComputedStyle(group);
        const c = getComputedStyle(circle);
        const p = getComputedStyle(path);
        return {
          circle: ["cx", "cy", "r"].map(key => circle.getAttribute(key)),
          path: path.getAttribute("d"),
          pointer: [marker.pointerEvents, c.pointerEvents, p.pointerEvents],
          color: c.fill, outline: c.stroke, check: p.stroke, widths: [c.strokeWidth, p.strokeWidth],
          hidden: group.closest("svg")?.getAttribute("aria-hidden")
        };
      }));
      const expectedMarkers = (color = "rgb(51, 102, 153)") => lines.map(({ start: { y } }) => ({
        circle: ["130", String(y), "9"], path: `M 126 ${y} L 129 ${y + 3} L 135 ${y - 4}`,
        pointer: ["none", "none", "none"], color,
        outline: "rgb(251, 251, 250)", check: "rgb(251, 251, 250)", widths: ["2px", "2px"], hidden: "true"
      }));
      const targetsAt = () => page.evaluate(() => [85, 88, 90, 92].map(y => {
        const target = document.elementFromPoint(130, y);
        return [target?.tagName.toLowerCase(), !!target?.closest(".overlay-draft-line-pick-marker")];
      }));
      const thinTargets = [["line", false], ["line", false], ["div", false], ["div", false]];
      const wideTargets = [["line", false], ["line", false], ["line", false], ["div", false]];
      expect(await measure(renderCase(false, true, false))).toEqual(ids.map(() => [pickStroke]));
      expect(await readMarkers()).toEqual(expectedMarkers());
      expect(await targetsAt()).toEqual(thinTargets);
      expect(await measure(renderCase(true, true, false)))
        .toEqual(normalWithPick.map(normal => [normal, pickStroke]));
      for (const mode of ["line", "numeric"] as const) {
        expect(await measure(renderCase(false, false, mode)), mode)
          .toEqual(ids.map(() => [candidateStroke]));
        expect(await readMarkers()).toEqual([]);
        expect(await measure(renderCase(true, false, mode)), mode)
          .toEqual(ids.map(() => [candidateStroke]));
        expect(await measure(renderCase(false, true, mode)), mode)
          .toEqual(ids.map(() => [pickedCandidateStroke]));
        expect(await readMarkers()).toEqual(expectedMarkers());
        expect(await targetsAt()).toEqual(wideTargets);
        expect(await measure(renderCase(true, true, mode)), mode)
          .toEqual(normalWithPick.map(normal => [normal, pickedCandidateStroke]));
        expect(await measure(renderCase(false, false, mode, true)), mode)
          .toEqual(ids.map(() => [pickStroke]));
        expect(await readMarkers()).toEqual(expectedMarkers());
        expect(await targetsAt()).toEqual(thinTargets);
        expect(await measure(renderCase(false, true, mode, true)), mode)
          .toEqual(ids.map(() => [pickStroke]));
        expect(await readMarkers()).toEqual(expectedMarkers());
        expect(await measure(renderCase(true, false, mode, true)), mode)
          .toEqual(normalWithPick.map(normal => [normal, pickStroke]));
      }
      const secondTheme = await measure(renderCase(false, true, "line", false, "#6699cc", "#bb6633"));
      expect(secondTheme[0]?.[0]?.[3]).toBe("rgb(187, 102, 51)");
      expect(await readMarkers()).toEqual(expectedMarkers("rgb(187, 102, 51)"));
      const deselected = await measure(renderCase(false, false, false));
      expect(await readMarkers()).toEqual([]);
      expect(deselected.map(group => group.map(stroke => stroke.slice(0, 4))))
        .toEqual(ids.map(() => [["10px", "stroke", "1", "rgba(0, 0, 0, 0)"]]));
      // The shared overlay consumes projected paths in screen coordinates,
      // not authored world coordinates. Different screen path lengths must
      // not alter the outline width for a given evaluated stroke.
      const shapes = ["line", "curve", "arc", "offset", "joined", "poly"].map(
        (id, i) => lineAt(overlayLine(id).line, 25 + 26 * i)
      );
      const [line, curve, arc, offset, joined, poly] = shapes as [CanvasOverlayLine,
        CanvasOverlayLine, CanvasOverlayLine, CanvasOverlayLine, CanvasOverlayLine, CanvasOverlayLine];
      const paths = (shape: CanvasOverlayLine) => [
        shape.start, { x: shape.end.x + shape.start.y, y: shape.end.y }
      ];
      const shapeOverlays = {
        overlayLines: [line],
        overlayCurves: [{ curve: curve.line, points: paths(curve) } as never],
        overlayArcs: [{ arc: arc.line, start: arc.start, end: arc.end, points: paths(arc) } as never],
        overlayOffsetLines: [{ line: offset.line, points: paths(offset) } as never],
        overlayJoinedPaths: [{ line: joined.line, points: paths(joined) } as never],
        overlayPolylines: [{ polyline: { ...poly.line, kind: "polyline" as const, segments: [], closed: false }, points: paths(poly) }],
      };
      const allShapes = renderOverlay([], {
        ...shapeOverlays,
        selectedElementId: line.line.elementId,
        selectedElementIdSet: new Set([...shapes.map(shape => shape.line.elementId), "filtered-out"]),
        effectiveDrawingModifierStrokes: new Map(shapes.map(shape => [shape.line.elementId, sample]))
      });
      await page.setContent(`<style>${css}</style>${allShapes.container.innerHTML}`);
      allShapes.unmount();
      const allWidths = await page.locator(".drawing-overlay > g").evaluateAll(groups => groups.map(group =>
        Array.from(group.querySelectorAll(":scope > line, :scope > polyline"), node => {
          const css = getComputedStyle(node);
          return [node.tagName.toLowerCase(), css.strokeWidth, css.pointerEvents];
        })
      ));
      expect(allWidths).toEqual(["line", "polyline", "polyline", "polyline", "polyline", "polyline"]
        .map((tag, index) => [[tag, "16px", "none"], [tag, "10px", index === 5 ? "none" : "stroke"]]));
      const activeShapes = renderOverlay([], {
        ...shapeOverlays,
        canvasTheme: { ...LEGACY_CANVAS_THEME, pickCandidate: "#336699" },
        overlayPolylines: [...shapeOverlays.overlayPolylines, {
          polyline: { ...poly.line, elementId: "empty", kind: "polyline", segments: [], closed: false }, points: []
        }],
        isNumericReferencePickActive: true,
        pickCandidateLineIds: new Set(shapes.map(shape => shape.line.elementId)),
        pickSelectedElementIdSet: new Set(["line", "curve", "arc", "joined", "filtered-out", "empty"]),
        draftLinePickElementIds: new Set(["arc", "offset", "poly", "empty"])
      });
      await page.setContent(`<style>${css}</style>${activeShapes.container.innerHTML}`);
      activeShapes.unmount();
      const markers = await readMarkers();
      expect(markers).toHaveLength(6);
      expect(markers.map(marker => marker.circle)).toEqual([
        ["130", "25", "9"], ["281", "51", "9"], ["307", "77", "9"],
        ["333", "103", "9"], ["359", "129", "9"], ["385", "155", "9"]
      ]);
      expect(markers.every(marker => marker.pointer.every(value => value === "none"))).toBe(true);
      const pickedShapes = await page.locator("[data-pick-selection='true']").evaluateAll(nodes =>
        nodes.map(node => {
          const css = getComputedStyle(node);
          return [node.tagName.toLowerCase(), css.strokeWidth, css.stroke, css.pointerEvents];
        }));
      expect(pickedShapes.slice(0, 6)).toEqual([
        ["line", "13px", "rgb(51, 102, 153)", "stroke"],
        ["polyline", "13px", "rgb(51, 102, 153)", "stroke"],
        ["polyline", "8px", "rgb(51, 102, 153)", "stroke"],
        ["polyline", "8px", "rgb(51, 102, 153)", "stroke"],
        ["polyline", "13px", "rgb(51, 102, 153)", "stroke"],
        ["polyline", "8px", "rgb(51, 102, 153)", "none"]
      ]);
    } finally {
      await browser.close();
    }
  }, 30_000);
});


describe("#1587 polyline selection", () => {
  const points = [{ x: 30, y: 50 }, { x: 60, y: 50 }, { x: 60, y: 80 }, { x: 30, y: 50 }];
  const edge = overlayLine("border").line;
  const border: CanvasOverlayPolyline = {
    polyline: { ...edge, kind: "polyline", segments: [], closed: true },
    points
  };
  const options = (selected: boolean, picked: boolean, draft: boolean) => ({
    overlayLines: [overlayLine("line")],
    selectedElementIdSet: new Set(selected ? ["line", "border"] : []),
    pickSelectedElementIdSet: new Set(picked ? ["line", "border"] : []),
    draftLinePickElementIds: new Set(draft ? ["line", "border"] : []),
    pickCandidateLineIds: new Set(["line", "border"])
  });

  it.each([
    { label: "unselected", normal: false, pick: false, draft: false },
    { label: "ordinary selection", normal: true, pick: false, draft: false },
    { label: "Pick selection", normal: false, pick: true, draft: false },
    { label: "both selections", normal: true, pick: true, draft: false },
    { label: "ordinary and draft Pick", normal: true, pick: false, draft: true },
    { label: "both Pick collections", normal: false, pick: true, draft: true }
  ])("matches the existing line presentation for $label", ({ normal, pick, draft }) => {
    const { container } = renderOverlay([], {
      ...options(normal, pick, draft), overlayPolylines: [border],
      isLinePickActive: true
    });
    const line = [...container.querySelectorAll("line")];
    const polyline = [...container.querySelectorAll("polyline")];
    const presentation = (node: Element) => [
      node.getAttribute("class"),
      node.getAttribute("data-normal-selection"),
      node.getAttribute("data-pick-selection"),
      node.getAttribute("data-line-pick-candidate")
    ];
    expect(line).toHaveLength(normal && (pick || draft) ? 2 : 1);
    expect(polyline.map(presentation)).toEqual(line.map(presentation));
    for (const node of polyline) {
      expect(node).toHaveAttribute("points", "30,50 60,50 60,80 30,50");
      expect(node).toHaveStyle({ pointerEvents: "none" });
    }
    expect(container.querySelectorAll(".overlay-draft-line-pick-marker")).toHaveLength(pick || draft ? 2 : 0);
  });

  it("uses zoomed screen points and does not draw a stale selection omitted by the layer projection", () => {
    const selected = options(true, false, false);
    const zoomed = { ...border, points: points.map(({ x, y }) => ({ x: x * 2, y: y * 2 })) };
    const shown = renderOverlay([], {
      ...selected, isNumericReferencePickActive: true, overlayPolylines: [zoomed]
    });
    const polyline = shown.container.querySelector("polyline.overlay-selected-line");
    expect(polyline).toHaveAttribute("points", "60,100 120,100 120,160 60,100");
    expect(polyline).toHaveAttribute("data-numeric-reference-candidate", "true");
    shown.unmount();
    const hidden = renderOverlay([], { ...selected, overlayPolylines: [], showCanvasDirectionArrows: true });
    expect(hidden.container.querySelector("polyline")).toBeNull();
    expect(hidden.container.querySelector('[data-canvas-direction-arrow="border"]')).toBeNull();
    expect(hidden.container.querySelector("line.overlay-selected-line")).not.toBeNull();
  });
});

describe("#2558 mirrorCopy selection feedback", () => {
  it("paints every selected owner's reflected stroke like an ordinary selection, without creating targets", () => {
    const mirrorCopySelectionPaths = [
      { ownerId: "mirror", points: [{ x: 10, y: 20 }, { x: 40, y: 20 }], widthPx: 1 },
      { ownerId: "mirror", points: [{ x: 15, y: 40 }, { x: 50, y: 55 }], widthPx: 4 },
      { ownerId: "other", points: [{ x: 2, y: 10 }, { x: 5, y: 10 }], widthPx: 1 }
    ];
    const { container } = renderOverlay([], {
      mirrorCopySelectionPaths,
      selectedElementIdSet: new Set(["mirror"]),
      isLinePickActive: true,
      pickCandidateLineIds: new Set()
    });
    const paths = [...container.querySelectorAll("polyline[data-mirror-copy-selection]")];
    expect(paths.map(path => path.getAttribute("points"))).toEqual(["10,20 40,20", "15,40 50,55"]);
    for (const path of paths) {
      expect(path.classList.contains("overlay-selected-line")).toBe(true);
      expect(path).toHaveStyle({ pointerEvents: "none" });
      expect(path).not.toHaveAttribute("data-line-pick-candidate");
      expect(path).not.toHaveAttribute("data-numeric-reference-candidate");
    }
    expect((paths[0] as SVGElement).style.strokeWidth).toBe("10");
    expect((paths[1] as SVGElement).style.strokeWidth).toBe("13");
    expect(container.querySelector('[data-mirror-copy-selection="other"]')).toBeNull();
  });
});

describe("Canvas identity labels", () => {
  it("renders one pointer-transparent label per generated identity when names are enabled", () => {
    const generatedCandidates: CanvasIdentityCandidate[] = [
      { elementId: "Mark@for:0", name: "[i=0] Mark", kind: "line", representativeScreen: { x: 20, y: 30 } },
      { elementId: "Mark@for:0", name: "[i=0] Mark.shifted", kind: "line", representativeScreen: { x: 21, y: 31 } },
      { elementId: "Mark@for:1", name: "[i=1] Mark", kind: "line", representativeScreen: { x: 60, y: 70 } },
      { elementId: "Mark@for:2", name: "[i=2] Mark", kind: "line", representativeScreen: { x: 100, y: 110 } }
    ];
    const { container } = render(
      <CanvasOverlay
        viewportSize={{ width: 500, height: 400 }}
        overlayLines={[]}
        overlayArcs={[]}
        overlayCurves={[]}
        overlayOffsetLines={[]}
        overlayPoints={[]}
        overlayTexts={[]}
        overlayIdentityCandidates={generatedCandidates}
        selectedBezierEditingHelper={null}
        selectedBezierHandles={[]}
        overlayPointPickCandidates={[]}
        selectedElementIdSet={new Set()}
        draftLinePickElementIds={new Set()}
        pickCandidateLineIds={new Set()}
        selectedElementId={null}
        canvasTheme={LEGACY_CANVAS_THEME}
        showCanvasPointNames={false}
        showCanvasGeometryNames={true}
        showCanvasPoints={false}
        isPointPickActive={false}
        isNumericReferencePickActive={false}
        isLinePickActive={false}
        hoveredElementIds={new Set()}
        hoverRepresentativeElementId={null}
      />
    );
    const labels = [...container.querySelectorAll("[data-element-identity]")];

    expect(labels.map((label) => label.textContent)).toEqual([
      "[i=0] Mark", "[i=1] Mark", "[i=2] Mark"
    ]);
    expect(labels.every((label) => (label as SVGTextElement).style.pointerEvents === "none")).toBe(true);
  });

  it("shows persistent point names, contextual geometry names, and no duplicate or unnamed labels", () => {
    const candidates: CanvasIdentityCandidate[] = [
      { elementId: "point", name: "Point", kind: "point", representativeScreen: { x: 20, y: 30 } },
      { elementId: "line", name: "Line", kind: "line", representativeScreen: { x: 40, y: 50 } },
      { elementId: "hovered", name: "Hovered", kind: "text", representativeScreen: { x: 60, y: 70 } },
      { elementId: "unnamed", name: null, kind: "image", representativeScreen: { x: 80, y: 90 } },
      { elementId: "line", name: "Line duplicate", kind: "line", representativeScreen: { x: 100, y: 110 } },
      { elementId: "secondary", name: "Secondary", kind: "line", representativeScreen: { x: 120, y: 130 } }
    ];
    const { container, rerender } = render(
      <CanvasOverlay
        viewportSize={{ width: 500, height: 400 }}
        overlayLines={[]}
        overlayArcs={[]}
        overlayCurves={[]}
        overlayOffsetLines={[]}
        overlayPoints={[]}
        overlayTexts={[]}
        overlayIdentityCandidates={candidates}
        selectedBezierEditingHelper={null}
        selectedBezierHandles={[]}
        overlayPointPickCandidates={[]}
        selectedElementIdSet={new Set(["secondary"])}
        draftLinePickElementIds={new Set()}
        pickCandidateLineIds={new Set()}
        selectedElementId={null}
        canvasTheme={LEGACY_CANVAS_THEME}
        showCanvasPointNames={true}
        showCanvasGeometryNames={false}
        showCanvasPoints={false}
        isPointPickActive={false}
        isNumericReferencePickActive={false}
        isLinePickActive={false}
        hoveredElementIds={new Set()}
        hoverRepresentativeElementId={null}
      />
    );

    expect(container.querySelectorAll("[data-element-identity]")).toHaveLength(1);
    expect(container.querySelector("[data-element-identity='point']")).toHaveTextContent("Point");
    expect(container.querySelector("[data-element-identity='line']")).toBeNull();

    rerender(
      <CanvasOverlay
        viewportSize={{ width: 500, height: 400 }}
        overlayLines={[]}
        overlayArcs={[]}
        overlayCurves={[]}
        overlayOffsetLines={[]}
        overlayPoints={[]}
        overlayTexts={[]}
        overlayIdentityCandidates={candidates}
        selectedBezierEditingHelper={null}
        selectedBezierHandles={[]}
        overlayPointPickCandidates={[]}
        selectedElementIdSet={new Set()}
        draftLinePickElementIds={new Set()}
        pickCandidateLineIds={new Set()}
        selectedElementId="line"
        canvasTheme={LEGACY_CANVAS_THEME}
        showCanvasPointNames={false}
        showCanvasGeometryNames={false}
        showCanvasPoints={false}
        isPointPickActive={false}
        isNumericReferencePickActive={false}
        isLinePickActive={false}
        hoveredElementIds={new Set(["line", "hovered"])}
        hoverRepresentativeElementId="hovered"
      />
    );
    expect(container.querySelectorAll("[data-element-identity]")).toHaveLength(2);
    expect(container.querySelector("[data-element-identity='line']")).toHaveTextContent("Line");
    expect(container.querySelector("[data-element-identity='hovered']")).toHaveTextContent("Hovered");
    expect(container.querySelector("[data-element-identity='line']")).toHaveAttribute("x", "48");
    expect(container.querySelector("[data-element-identity='line']")).toHaveAttribute("y", "42");
    expect(container.querySelector("[data-element-identity='line']")).toHaveClass(
      "overlay-element-identity-primary-selected",
      "overlay-element-identity-hovered"
    );
    expect(container.querySelector("[data-element-identity='hovered']")).toHaveClass(
      "overlay-element-identity-hovered"
    );
    expect(container.querySelector("[data-element-identity='secondary']")).toBeNull();
  });

  it("#2083 raises only the visible primary name over other identity and preview names", () => {
    const at = { x: 40, y: 50 };
    const overlayIdentityCandidates: CanvasIdentityCandidate[] = [
      { elementId: "a", name: "Alpha", kind: "line", representativeScreen: at },
      { elementId: "b", name: "Beta", kind: "point", representativeScreen: at },
      { elementId: "c", name: "Gamma", kind: "line", representativeScreen: at },
      { elementId: "other-alpha", name: "Alpha", kind: "point", representativeScreen: at },
      { elementId: "a", name: "Duplicate", kind: "line", representativeScreen: { x: 100, y: 100 } },
      { elementId: "unnamed", name: " ", kind: "line", representativeScreen: at }
    ];
    const show = (selectedElementId: string | null, names = true) => overlayView([], {
      overlayIdentityCandidates,
      selectedElementId,
      selectedElementIdSet: selectedElementId ? new Set([selectedElementId, "c"]) : new Set(),
      showCanvasGeometryNames: names,
      showCanvasPointNames: names,
      hoveredElementIds: new Set(["b"]),
      hoverRepresentativeElementId: "b",
      mirrorCopyPreviewLabels: [{ ownerId: "preview", name: "Mirrored", anchor: at }]
    });
    const { container, rerender } = render(show(null));
    const ids = () => [...container.querySelectorAll("[data-element-identity], [data-mirror-copy-preview-label]")].map(
      node => node.getAttribute("data-element-identity") ?? node.getAttribute("data-mirror-copy-preview-label")
    );
    expect(ids()).toEqual(["a", "b", "c", "other-alpha", "preview"]);
    for (const [selected, expected] of [
      ["a", ["b", "c", "other-alpha", "preview", "a"]],
      ["b", ["a", "c", "other-alpha", "preview", "b"]],
      ["c", ["a", "b", "other-alpha", "preview", "c"]],
      [null, ["a", "b", "c", "other-alpha", "preview"]]
    ] as const) {
      rerender(show(selected));
      expect.soft(ids()).toEqual(expected);
    }
    rerender(show("a", false));
    expect.soft(ids()).toEqual(["b", "a"]);
    const primary = container.querySelector<SVGTextElement>('[data-element-identity="a"]');
    expect(primary).toHaveClass("overlay-element-identity-primary-selected");
    expect(primary).toHaveTextContent("Alpha");
    expect(primary).toHaveAttribute("x", "48");
    expect(primary).toHaveAttribute("y", "42");
    expect(primary?.style.pointerEvents).toBe("none");
    rerender(show("unnamed", false));
    expect(ids()).toEqual(["b"]);
  });

  it("#2056 distinguishes selected generated members by proven instance captions, without changing other labels", () => {
    const candidates: CanvasIdentityCandidate[] = ["Left", "Right", "External"].map((label, index) => ({
      elementId: label, name: "[j=1] C", kind: "line", representativeScreen: { x: 30 + index * 40, y: 50 },
      ownerCaptions: [
        { id: `owner-${index}`, kind: "instance", label },
        { id: "loop", kind: "for", label: "for j (L6)" }
      ]
    }));
    const show = (selected: string | null, names: boolean, generated = selected) => overlayView([], {
      overlayIdentityCandidates: candidates,
      selectedElementId: selected, generatedPrimaryElementId: generated,
      selectedElementIdSet: selected ? new Set([selected]) : new Set(),
      showCanvasGeometryNames: names,
      canvasTheme: { ...LEGACY_CANVAS_THEME, foreground: "#345678" }
    });
    const { container, rerender } = render(show("Left", false));
    const label = (id: string) => container.querySelector<SVGTextElement>(`[data-element-identity="${id}"]`);
    expect(label("Left")).toHaveTextContent("Left › for j (L6) › [j=1] C");
    expect(label("Right")).toBeNull();
    for (const name of ["Right", "External"]) {
      rerender(show(name, true));
      expect(label(name)).toHaveTextContent(`${name} › for j (L6) › [j=1] C`);
      expect(label(name)).toHaveAttribute("fill", "var(--canvas-foreground)");
      expect(label("Left")?.textContent).toBe("[j=1] C");
    }
    rerender(show("Left", false, null));
    expect(label("Left")?.textContent).toBe("[j=1] C");
    rerender(show(null, false));
    expect(container.querySelectorAll("[data-element-identity]")).toHaveLength(0);
  });

  it("renders display-only mirrorCopy labels only with Geometry Names using identity-label presentation", () => {
    const previewLabel = {
      ownerId: "mirror-owner",
      name: "Mirrored",
      anchor: { x: 20, y: 30 }
    };
    const { container, rerender } = renderOverlay([], {
      mirrorCopyPreviewLabels: [previewLabel],
      canvasTheme: { ...LEGACY_CANVAS_THEME, foreground: "#345678" },
      selectedElementId: "mirror-owner",
      selectedElementIdSet: new Set(["mirror-owner"]),
      hoveredElementIds: new Set(["mirror-owner"]),
      hoverRepresentativeElementId: "mirror-owner",
      showCanvasGeometryNames: false
    });

    expect(container.querySelector("[data-mirror-copy-preview-label]")).toBeNull();
    expect(container.querySelector("[data-element-identity='mirror-owner']")).toBeNull();

    rerender(
      <CanvasOverlay
        viewportSize={{ width: 500, height: 400 }}
        overlayLines={[]}
        overlayArcs={[]}
        overlayCurves={[]}
        overlayOffsetLines={[]}
        overlayPoints={[]}
        overlayTexts={[]}
        mirrorCopyPreviewLabels={[previewLabel]}
        selectedBezierEditingHelper={null}
        selectedBezierHandles={[]}
        overlayPointPickCandidates={[]}
        selectedElementIdSet={new Set(["mirror-owner"])}
        draftLinePickElementIds={new Set()}
        pickCandidateLineIds={new Set()}
        selectedElementId="mirror-owner"
        canvasTheme={{ ...LEGACY_CANVAS_THEME, foreground: "#345678" }}
        showCanvasPointNames={false}
        showCanvasGeometryNames={true}
        showCanvasPoints={false}
        isPointPickActive={false}
        isNumericReferencePickActive={false}
        isLinePickActive={false}
        hoveredElementIds={new Set(["mirror-owner"])}
        hoverRepresentativeElementId="mirror-owner"
      />
    );

    const label = container.querySelector("[data-mirror-copy-preview-label]");
    expect(label).toHaveTextContent("Mirrored");
    expect(label).toHaveAttribute("x", "28");
    expect(label).toHaveAttribute("y", "22");
    expect(label).toHaveAttribute("fill", "var(--canvas-foreground)");
    expect(label).toHaveStyle({ fontSize: "12px", pointerEvents: "none" });
    expect(label).not.toHaveClass("overlay-element-identity-primary-selected", "overlay-element-identity-hovered");
    expect(container.querySelector("[data-element-identity='mirror-owner']")).toBeNull();
  });
});


describe("Module instance selection frame", () => {
  it("renders the frame outline and label with separate selection semantics and no pointer target", () => {
    const { container } = render(
      <CanvasOverlay
        viewportSize={{ width: 500, height: 400 }}
        moduleInstanceSelectionFrames={[{
          instanceId: "instance",
          name: "InstanceOne",
          left: 10,
          top: 20,
          width: 120,
          height: 80
        }]}
        overlayLines={[]}
        overlayArcs={[]}
        overlayCurves={[]}
        overlayOffsetLines={[]}
        overlayPoints={[]}
        overlayTexts={[]}
        selectedBezierEditingHelper={null}
        selectedBezierHandles={[]}
        overlayPointPickCandidates={[]}
        selectedElementIdSet={new Set(["instance"])}
        draftLinePickElementIds={new Set()}
        pickCandidateLineIds={new Set()}
        selectedElementId="instance"
        canvasTheme={LEGACY_CANVAS_THEME}
        showCanvasPointNames={false}
        showCanvasGeometryNames={false}
        showCanvasPoints={false}
        isPointPickActive={false}
        isNumericReferencePickActive={false}
        isLinePickActive={false}
        hoveredElementIds={new Set()}
        hoverRepresentativeElementId={null}
      />
    );

    const frame = container.querySelector("[data-module-instance-selection-frame='instance']");
    const rect = frame?.querySelector("rect");
    const label = container.querySelector("[data-module-instance-selection-label='instance']");
    expect(frame).toHaveStyle({ pointerEvents: "none" });
    expect(rect).toHaveAttribute("x", "10");
    expect(rect).toHaveAttribute("y", "20");
    expect(rect).toHaveAttribute("width", "120");
    expect(rect).toHaveAttribute("height", "80");
    expect(rect).toHaveAttribute("stroke", "var(--canvas-selection-outline)");
    expect(rect).toHaveAttribute("stroke-width", "1.5");
    expect(rect).toHaveAttribute("stroke-dasharray", "6 4");
    expect(rect).toHaveStyle({ pointerEvents: "none" });
    expect(label).toHaveTextContent("InstanceOne");
    expect(label).toHaveAttribute("x", "12");
    expect(label).toHaveAttribute("y", "16");
    expect(label).toHaveAttribute("fill", "var(--canvas-selection)");
    expect(label).toHaveStyle({ fontSize: "12px", fontWeight: 700, pointerEvents: "none" });
  });
});
