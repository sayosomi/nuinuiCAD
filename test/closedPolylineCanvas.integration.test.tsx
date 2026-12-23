import { renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { renderCanvasGeometryFixture as renderCanvasGeometry } from "./canvasRendererFixture";
import { canvasAuthoredPaintOrder } from "../src/components/canvasDrawOrder";
import { buildOutputPlan } from "../src/output/outputCore";
import { canvasFillInteriorHitTest, projectCanvasFills } from "../src/components/canvasFillPresentation";
import { DEFAULT_CANVAS_GRID_SETTINGS } from "../src/components/canvasGrid";
import { hitTestCanvasGeometry } from "../src/components/DrawingCanvasHitTest";
import { useCanvasOverlayData } from "../src/components/useCanvasOverlayData";
import { worldToScreen } from "../src/components/canvasViewport";
import { projectCanvasLayerPresentation, canvasLayerVisibilityKeyForName } from "../src/model/canvasLayerPresentation";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

const readFixture = (name: string) => readFileSync(join(process.cwd(), "test/fixtures/evaluation", name), "utf8");
const shortSource = readFixture("nui1-issue-1583-closed-polyline.nui");
const handSource = readFixture("nui1-issue-1583-hand-polyline.nui");
const vertices = [
  { x: Number("138.87235478117314"), y: -34.11916140334289 },
  { x: 161.4297012951825, y: -34.11916140334289 },
  { x: 161.4297012951825, y: -66.44220323023001 },
  { x: Number("138.87235478117314"), y: -66.44220323023001 }
];
const pointNames = ["left_top", "right_top", "right_bottom", "left_bottom"];
const comparator = pointNames.map((name, index) =>
  `    line border_${index} in boxLayer = segment(start: ${name}, end: ${pointNames[(index + 1) % 4]})`
).join("\n");
const comparatorSource = shortSource.replace(/ {4}line border in[\s\S]+? {4}\)/, comparator);
const viewportSize = { width: 500, height: 400 };
const canvasViewport = { panX: 0, panY: 0, zoom: 1 };

const expectPoint = (actual: { x: number; y: number }, expected: { x: number; y: number }) => {
  expect(actual.x).toBeCloseTo(expected.x, 10);
  expect(actual.y).toBeCloseTo(expected.y, 10);
};

describe("Issue 1583 production Rust and Canvas reproduction controls", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => { rust = createRustStdioParityClient(process.cwd()); }, 60000);
  afterAll(() => { rust?.dispose(); });

  it("#2445 uses authored order for a native mixed Canvas and Output frame, not evaluation order", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "style Blue {", "  width: 0px,", "  fill: #0000ff,", "}",
      "style Red {", "  width: 2px,", "  color: #ff0000,", "}",
      "namespace Figure {",
      "  line Back [Blue] = polyline(points: [(0, 0), (30, 0), (30, 30), (0, 30)], closed: true)",
      "  line Reflected = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Back])",
      '  text Caption = label(text: "Caption", anchor: (10, 10), size: 6)',
      "  line Fore [Red] = segment(start: Later, end: (25, 15))",
      "  point Later = coordinate(x: 5, y: 15)",
      "}",
      "group FigureSet = Figure::*", "layout L {", "  place FigureSet(at: (0, 0))", "}",
      "svg PrintIt(layout: L, layers: [default], margin: 0)"
    ].join("\n"), true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const evaluation = evaluationPayloadToResult(await rust.evaluate(fixture.elements, optionsFor(fixture)));
    expect(evaluation.errors).toEqual([]);
    const doc = fixture.compiled!.doc;
    expect(buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation })
      .drawables.map(item => item.name)).toEqual(["Back", "Reflected", "Caption", "Fore"]);
    const expectedIds = ["Back", "Reflected", "Caption", "Fore"].map(name => fixture.elements.find(e => e.name === name)!.id);
    // Reversing the geometry Map must not move any authored or reflected item.
    const reversed = { ...evaluation, computedGeometry: new Map([...evaluation.computedGeometry].reverse()) };
    const drawingOrder = canvasAuthoredPaintOrder(fixture.elements, reversed);
    expect(drawingOrder.ids).toEqual(expectedIds);
    const geometries = [...reversed.computedGeometry.values()];
    const events: string[] = [];
    const context = {
      globalAlpha: 1, fillStyle: "", strokeStyle: "",
      beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), arc: vi.fn(), bezierCurveTo: vi.fn(),
      setLineDash: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(),
      fill() { events.push(`fill:${this.fillStyle}`); },
      fillText(text: string) { events.push(`text:${text}`); },
      strokeText: vi.fn(), stroke() { events.push(`stroke:${this.strokeStyle}`); }
    };
    for (const showCanvasFills of [true, false]) {
      renderCanvasGeometry({
        ctx: context as unknown as CanvasRenderingContext2D, size: viewportSize, viewport: canvasViewport,
        drawingOrder, offsetLines: [], arcs: [], curves: [], points: [],
        lines: geometries.filter(geometry => geometry.kind === "line"),
        polylines: geometries.filter(geometry => geometry.kind === "polyline"),
        texts: geometries.flatMap(text => text.kind === "text" && text.anchor
          ? [{ text, screen: worldToScreen(text.anchor, viewportSize, canvasViewport), fontSizePx: text.fontSize }] : []),
        mirrorCopyPreviews: evaluation.mirrorCopyPreviews,
        effectiveDrawingModifierStrokes: evaluation.effectiveDrawingModifierStrokes,
        canvasFills: projectCanvasFills(evaluation), showCanvasFills,
        visibleElementIds: new Set(expectedIds), selectedElementIdSet: new Set(), selectedElementId: null,
        canvasGridSettings: { ...DEFAULT_CANVAS_GRID_SETTINGS, enabled: false },
        showCanvasPoints: false, isPointPickActive: false, isNumericReferencePickActive: false, isLinePickActive: false
      });
      expect(events.splice(0)).toEqual([
        ...(showCanvasFills ? ["fill:#0000ff", "fill:#0000ff"] : []), "text:Caption", "stroke:#ff0000"
      ]);
    }
  });

  it("#2445 paints real Module, nested iteration and transformCopy output at their authored positions", async () => {
    const fixture = fixtureFromSource(`nui 1
module Sample() {
  line Piece = segment(start: (10, 1), end: (20, 1))
}
namespace Figure {
  line Back = segment(start: (10, 0), end: (20, 0))
  instance A = Sample()
  for i in range(min: 0, max: 1, step: 1) {
    for j in range(min: 0, max: 1, step: 1) {
      line Generated = segment(start: (10, 2+2*i+j), end: (20, 2+2*i+j))
    }
  }
  transformCopy Copies(startPoint: (10, 0), endPoint: (10, 6), parts: [Patch: Back])
  line Fore = segment(start: (10, 7), end: (20, 7))
}
group FigureSet = Figure::*
layout L {
  place FigureSet(at: (0, 0))
}
svg PrintIt(layout: L, layers: [default], margin: 0)`, true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const evaluation = evaluationPayloadToResult(await rust.evaluate(fixture.elements, optionsFor(fixture)));
    expect(evaluation.errors).toEqual([]);
    const doc = fixture.compiled!.doc;
    const output = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation });
    // Each y in the fixture uniquely marks an authored owner/occurrence:
    // Back, Sample.Piece, (i,j) 00/01/10/11, translated Back, and Fore.
    const expectedWorldY = [0, 1, 2, 3, 4, 5, 6, 7];
    expect(output.drawables.map(item => {
      if (item.kind === "offsetLine") return item.segments[0]!.start.y;
      if (item.kind === "line") return item.start.y;
      throw new Error(`Unexpected output drawable ${item.kind}`);
    })).toEqual(expectedWorldY);
    const computedGeometry = new Map([...evaluation.computedGeometry].reverse());
    const reversed = { ...evaluation, computedGeometry };
    const drawingOrder = canvasAuthoredPaintOrder(fixture.elements, reversed);
    const events: number[] = [];
    let startY: number | undefined;
    const ctx = {
      clearRect: vi.fn(), fillRect: vi.fn(), lineTo: vi.fn(), setLineDash: vi.fn(),
      beginPath() { startY = undefined; },
      moveTo(_x: number, y: number) { startY ??= y; },
      stroke() { if (startY !== undefined) events.push(startY); }
    };
    const geometries = [...computedGeometry.values()];
    renderCanvasGeometry({
      ctx: ctx as unknown as CanvasRenderingContext2D,
      size: { width: 100, height: 100 }, viewport: canvasViewport,
      drawingOrder, points: [], arcs: [], curves: [],
      lines: geometries.filter(geometry => geometry.kind === "line"),
      offsetLines: geometries.filter(geometry => geometry.kind === "offsetLine"),
      visibleElementIds: evaluation.effectiveVisibleElementIds ?? new Set(),
      selectedElementIdSet: new Set(), selectedElementId: null,
      canvasGridSettings: { ...DEFAULT_CANVAS_GRID_SETTINGS, enabled: false },
      showCanvasPoints: false, isPointPickActive: false, isNumericReferencePickActive: false, isLinePickActive: false
    });
    expect(events).toEqual([50, 49, 48, 47, 46, 45, 44, 43]);
  });

  it("#2404 paints actual Rust-evaluated closed styles without implying openness from stroke width", async () => {
    const fixture = fixtureFromSource([
      "nui 1", "style Paint {", "  width: 0px,", "  fill: #506070,", "  fillOpacity: 0.5,", "}",
      "namespace Figure {",
      "  line Box [Paint] = polyline(points: [(1, 2), (11, 2), (11, 12), (1, 12)], closed: true)",
      "  line Open [Paint] = polyline(points: [(21, 22), (31, 22), (31, 32), (21, 22)], closed: false)",
      "}"
    ].join("\n"), true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const evaluation = evaluationPayloadToResult(await rust.evaluate(fixture.elements, optionsFor(fixture)));
    expect(evaluation.errors).toEqual([]);
    const id = fixture.elements.find(element => element.name === "Box")!.id;
    const openId = fixture.elements.find(element => element.name === "Open")!.id;
    const fills = projectCanvasFills(evaluation);
    expect(fills.has(openId)).toBe(false);
    expect(fills.get(id)?.paint).toEqual({ color: { kind: "fixed", hex: "#506070" }, opacity: 0.5 });
    expect(evaluation.effectiveDrawingModifierStrokes?.get(id)?.widthPx).toBe(0);
    const geometry = evaluation.computedGeometry.get(id);
    if (geometry?.kind !== "polyline") throw new Error("expected actual native polyline");
    const paint: unknown[] = [];
    const context = {
      globalAlpha: 1, fillStyle: "", beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      setLineDash: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), save: vi.fn(), restore: vi.fn(),
      fill(rule: string) { paint.push([this.fillStyle, this.globalAlpha, rule]); },
      stroke: vi.fn()
    };
    renderCanvasGeometry({
      ctx: context as unknown as CanvasRenderingContext2D,
      size: viewportSize, viewport: canvasViewport, canvasFills: fills,
      lines: [], arcs: [], curves: [], offsetLines: [], points: [], polylines: [geometry],
      visibleElementIds: new Set([id]), selectedElementIdSet: new Set(), selectedElementId: null,
      effectiveDrawingModifierStrokes: evaluation.effectiveDrawingModifierStrokes,
      canvasGridSettings: { ...DEFAULT_CANVAS_GRID_SETTINGS, enabled: false },
      showCanvasPoints: false, isPointPickActive: false, isNumericReferencePickActive: false, isLinePickActive: false
    });
    expect(paint).toEqual([["#506070", 0.5, "nonzero"]]);
    expect(context.stroke).not.toHaveBeenCalled();
  });

  it("#2404 draws curved joins, offsets, and authored/runtime style owners through actual Rust", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "style Paint {",
      "  fill: #506070,",
      "  width: 0px,",
      "}",
      "module Sample() {",
      "  style Cloth {",
      "    fill: #aabb11,",
      "    width: 0px,",
      "  }",
      "  line Piece[Cloth] = polyline(points: [(100, 0), (110, 0), (110, 10)], closed: true)",
      "}",
      "instance A = Sample()",
      "line Base[Paint] = polyline(points: [(10, 20), (20, 20), (20, 30), (10, 30)], closed: true)",
      "line Offset[Paint] = offset(sources: [Base], distance: 1, side: @right, closed: true, suppressTrimWarnings: false)",
      "line Floor = segment(start: (0, 0), end: (10, 0))",
      "arc ArcSide = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "curve Return = bezier(start: (0, 10), end: (0, 0), startAngle: 230, startLength: 2, endAngle: 270, endLength: 2)",
      "line Joined[Paint] = join(paths: [Floor, ArcSide, Return], closed: true)",
      "transformCopy Copies[Paint](startPoint: (10, 20), endPoint: (40, 20), parts: [Patch: Base])",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  line Generated[Paint] = polyline(points: [(60 + 20*i, 0), (70 + 20*i, 0), (70 + 20*i, 10)], closed: true)",
      "}",
      "line Reflected = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
    ].join("\n"), true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const prepared = prepareRustEvaluation(fixture.elements, optionsFor(fixture));
    expect(prepared.rustEligible).toBe(true);
    const evaluation = await evaluatePreparedRust(prepared, input => rust.evaluateInput(input));
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.warnings).toEqual([]);
    const fills = projectCanvasFills(evaluation);
    const visible = new Set(evaluation.effectiveVisibleElementIds);
    expect([...fills.values()].map(({ geometry, paint }) =>
      [geometry.name, geometry.kind, paint.color, visible.has(geometry.elementId)])).toEqual([
      ["Piece", "polyline", { kind: "fixed", hex: "#aabb11" }, true],
      ["Base", "polyline", { kind: "fixed", hex: "#506070" }, true],
      ["Offset", "offsetLine", { kind: "fixed", hex: "#506070" }, true],
      ["Joined", "joinedPath", { kind: "fixed", hex: "#506070" }, true],
      ["Patch", "offsetLine", { kind: "fixed", hex: "#506070" }, true],
      ["[i=0] Generated", "polyline", { kind: "fixed", hex: "#506070" }, true],
      ["[i=1] Generated", "polyline", { kind: "fixed", hex: "#506070" }, true]
    ]);
    const joined = [...fills.values()].find(x => x.geometry.name === "Joined")!.geometry;
    const base = [...fills.values()].find(x => x.geometry.name === "Base")!.geometry;
    const reflected = fixture.elements.find(x => x.name === "Reflected")!;
    const preview = evaluation.mirrorCopyPreviews?.get(reflected.id);
    if (!preview) throw new Error("missing actual native mirror preview");
    expect(preview.groups[0]).toMatchObject({ sourceElementId: base.elementId, closed: true,
      fill: { color: { kind: "fixed", hex: "#506070" }, opacity: 1 } });
    expect(fills.has(reflected.id)).toBe(false); // Preview is never a selectable drawable.
    const paths = [...evaluation.computedGeometry.values()];
    const colors: string[] = [];
    const context = {
      globalAlpha: 1, fillStyle: "", beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), arc: vi.fn(), bezierCurveTo: vi.fn(),
      setLineDash: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(),
      fill() { colors.push(this.fillStyle); }, stroke: vi.fn()
    };
    const render = (ids: Set<string>) => renderCanvasGeometry({
      ctx: context as unknown as CanvasRenderingContext2D, size: viewportSize, viewport: canvasViewport,
      lines: [], arcs: [], curves: [], points: [], canvasFills: fills,
      offsetLines: paths.filter(geometry => geometry.kind === "offsetLine"),
      joinedPaths: paths.filter(geometry => geometry.kind === "joinedPath"),
      polylines: paths.filter(geometry => geometry.kind === "polyline"),
      drawingOrder: canvasAuthoredPaintOrder(fixture.elements, evaluation),
      mirrorCopyPreviews: evaluation.mirrorCopyPreviews, visibleElementIds: ids,
      selectedElementIdSet: new Set(), selectedElementId: null, effectiveDrawingModifierStrokes: evaluation.effectiveDrawingModifierStrokes,
      canvasGridSettings: { ...DEFAULT_CANVAS_GRID_SETTINGS, enabled: false },
      showCanvasPoints: false, isPointPickActive: false, isNumericReferencePickActive: false, isLinePickActive: false
    });
    render(visible);
    expect(colors.splice(0)).toEqual(["#aabb11", "#506070", "#506070", "#506070", "#506070", "#506070", "#506070", "#506070"]);
    expect(context.arc).toHaveBeenCalledTimes(1);
    expect(context.bezierCurveTo).toHaveBeenCalledTimes(1);
    expect(context.stroke).not.toHaveBeenCalled();
    const withoutSource = new Set(visible);
    withoutSource.delete(base.elementId);
    render(withoutSource);
    expect(colors).toHaveLength(6); // The source's own fill and its mirror group's fill both disappear.

    class TracePath {
      moveTo = vi.fn();
      lineTo = vi.fn();
      arc = vi.fn();
      bezierCurveTo = vi.fn();
    }
    const originalPath = globalThis.Path2D;
    vi.stubGlobal("Path2D", TracePath);
    try {
      for (const view of [canvasViewport, { panX: 18, panY: -11, zoom: 2 }]) {
        const origin = worldToScreen({ x: 0, y: 0 }, viewportSize, view);
        const hitContext = {
          ...context,
          isPointInPath: vi.fn((path: TracePath, x: number, y: number, rule: string) => {
            expect(path.arc).toHaveBeenCalledWith(origin.x, origin.y, 10 * view.zoom, -0, -Math.PI / 2, true);
            expect(path.bezierCurveTo).toHaveBeenCalledTimes(1);
            expect(rule).toBe("nonzero");
            const dx = (x - origin.x) / view.zoom, dy = (origin.y - y) / view.zoom;
            // For x > 0 the authored contour is a quadrant of radius 10.
            return dx > 0 && dy > 0 && dx * dx + dy * dy < 100;
          })
        };
        const hit = canvasFillInteriorHitTest(fills, viewportSize, view,
          () => hitContext as unknown as CanvasRenderingContext2D);
        expect(hit(joined.elementId, worldToScreen({ x: 5, y: 4 }, viewportSize, view))).toBe(true);
        expect(hit(joined.elementId, worldToScreen({ x: 8, y: 8 }, viewportSize, view))).toBe(false);
        expect(hit(reflected.id, worldToScreen({ x: 5, y: 4 }, viewportSize, view))).toBe(false);
        expect(hitContext.setTransform).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0);
      }
    } finally {
      vi.stubGlobal("Path2D", originalPath);
    }
  });

  it.each([
    { name: "four-point nested namespaces", source: shortSource, layerName: "boxLayer", closed: true, segments: 4 },
    { name: "parent points, record values and Bezier", source: handSource, layerName: "box_layer", closed: true, segments: 4 },
    { name: "open polyline control", source: shortSource.replace("closed: true", "closed: false"), layerName: "boxLayer", closed: false, segments: 3 },
    { name: "four-segment comparator", source: comparatorSource, layerName: "boxLayer", closed: false, segments: 4 }
  ])("$name preserves evaluated boundaries, draw, hit testing and layer toggles", async ({ source, layerName, closed, segments }) => {
    const fixture = fixtureFromSource(source, true, true);
    const compiledDocument = fixture.compiled!.doc;
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const elements = fixture.elements;
    const borders = elements.filter(element => element.name.startsWith("border"));
    const pointIds = pointNames.map(name => elements.find(element => element.name === name)!.id);
    const evaluation = evaluationPayloadToResult(await rust.evaluate(elements, optionsFor(fixture)));
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.warnings).toEqual([]);
    const evaluatedSegments = borders.flatMap(element => {
      const geometry = evaluation.computedGeometry.get(element.id)!;
      expect(geometry.elementId).toBe(element.id);
      expect(geometry.name).toBe(element.name);
      expect(evaluation.effectiveVisibleElementIds!.has(element.id)).toBe(true);
      if (geometry.kind === "line") return [geometry];
      expect(geometry.kind).toBe("polyline");
      if (geometry.kind !== "polyline") throw new Error("expected polyline geometry");
      expect(geometry.closed).toBe(closed);
      expect(geometry.segments).toHaveLength(segments);
      return geometry.segments;
    });
    expect(evaluatedSegments).toHaveLength(segments);
    evaluatedSegments.forEach((segment, index) => {
      expect(segment.kind).toBe("line");
      expectPoint(segment.start, vertices[index]!);
      expectPoint(segment.end, vertices[(index + 1) % 4]!);
      expect(segment.start.elementId).toBe(pointIds[index]);
      expect(segment.end.elementId).toBe(pointIds[(index + 1) % 4]);
    });
    const layerId = canvasLayerVisibilityKeyForName(layerName);
    const presentation = (hidden: boolean) => projectCanvasLayerPresentation({
      compiledDocument, elements, evaluation, hiddenLayerIds: new Set(hidden ? [layerId] : [])
    });
    const { result, rerender, unmount } = renderHook(({ hidden }) => useCanvasOverlayData({
      compiledDocument, evaluation, elements, selectedElementId: borders[0]!.id,
      pointPickCandidates: [], viewportSize, canvasViewport,

      canvasLayerPresentation: presentation(hidden), resolveImageSourceUrl: path => path
    }), { initialProps: { hidden: false } });
    for (const hidden of [false, true, false]) {
      rerender({ hidden });
      const overlay = result.current;
      for (const border of borders) {
        expect(presentation(hidden).layerIdByElementId.get(border.id)).toBe(layerId);
        expect(overlay.visibleElementIds.has(border.id)).toBe(!hidden);
        expect(overlay.selectionEligibleElementIds.has(border.id)).toBe(!hidden);
      }
      const borderIds = new Set(borders.map(element => element.id));
      const polylines = overlay.polylines.filter(geometry => borderIds.has(geometry.elementId));
      const lines = overlay.lines.filter(geometry => borderIds.has(geometry.elementId));
      const ctx = {
        clearRect: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(),
        lineTo: vi.fn(), setLineDash: vi.fn(), stroke: vi.fn()
      } as unknown as CanvasRenderingContext2D;
      renderCanvasGeometry({
        ctx, size: viewportSize, viewport: canvasViewport,
        lines, arcs: [], curves: [], offsetLines: [], polylines, points: [],
        drawingOrder: canvasAuthoredPaintOrder(fixture.elements, evaluation),
        visibleElementIds: overlay.visibleElementIds,
        selectedElementIdSet: new Set([borders[0]!.id]), selectedElementId: borders[0]!.id,
        effectiveDrawingModifierStrokes: evaluation.effectiveDrawingModifierStrokes,
        canvasGridSettings: { ...DEFAULT_CANVAS_GRID_SETTINGS, enabled: false },
        showCanvasPoints: false, isPointPickActive: false,
        isLinePickActive: false, isNumericReferencePickActive: false
      });
      // The selected outline is painted once more above all normal shapes.
      const selectedSegments = borders.length === 1 ? segments : 1;
      expect(ctx.lineTo).toHaveBeenCalledTimes(hidden ? 0 : segments + selectedSegments);
      evaluatedSegments.forEach((segment, index) => {
        const screen = worldToScreen({
          x: (segment.start.x + segment.end.x) / 2,
          y: (segment.start.y + segment.end.y) / 2
        }, viewportSize, canvasViewport);
        const hit = hitTestCanvasGeometry({
          screen, points: [],
          lines: overlay.overlayLines.filter(item => borderIds.has(item.line.elementId)),
          polylines: overlay.overlayPolylines.filter(item => borderIds.has(item.polyline.elementId))
        });
        expect(hit).toBe(hidden ? null : borders.length === 1 ? borders[0]!.id : borders[index]!.id);
      });
    }
    unmount();
    // Canvas toggles must leave the authoritative evaluated geometry intact.
    expect(borders.every(border => evaluation.computedGeometry.has(border.id))).toBe(true);
  }, 60000);

  it("rejects an unresolved explicit layer before producing Canvas geometry", () => {
    expect(() => fixtureFromSource(shortSource.replace("layer boxLayer", ""), true, true))
      .toThrow("layer-membership-undefined");
  });
});
