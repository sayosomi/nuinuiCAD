import { describe, expect, it, vi } from "vitest";
import { effectiveDrawingModifierResolutionById } from "@nuinuicad/nui-language";
import type {
  CadElement,
  ComputedArcLine,
  ComputedBezierCurve,
  ComputedJoinedPath,
  ComputedLine,
  ComputedOffsetLine,
  ComputedPolyline,
  ComputedPoint,
  DrawingModifierStroke,
  EvaluationResult
} from "../types/geometry";
import type { MirrorCopyPreview } from "../geometry/evaluationTypes";
import { canvasSelectionEligibleElementIds } from "../geometry/canvasSelectionEligibility";
import { LEGACY_CANVAS_THEME, type CanvasTheme } from "./canvasTheme";
import { renderCanvasGeometryFixture as renderCanvasGeometry } from "../../test/canvasRendererFixture";
import { hitTestCanvasGeometry } from "./DrawingCanvasHitTest";

const point = (elementId: string, x: number, y: number): ComputedPoint => ({
  kind: "point",
  elementId,
  name: elementId,
  x,
  y
});

const line = (
  elementId: string,
  start: ComputedPoint,
  end: ComputedPoint
): ComputedLine => ({
  kind: "line",
  elementId,
  name: elementId,
  startPointId: start.elementId,
  endPointId: end.elementId,
  start,
  end,
  length: Math.hypot(end.x - start.x, end.y - start.y),
  startAngleDeg: 0,
  endAngleDeg: 180,
  startTangentAngleDeg: 0,
  endTangentAngleDeg: 180
});

const polyline = (elementId: string, start: ComputedPoint, corner: ComputedPoint, end: ComputedPoint): ComputedPolyline => ({
  kind: "polyline",
  elementId,
  name: elementId,
  segments: [
    { kind: "line", start, end: corner, length: Math.hypot(corner.x - start.x, corner.y - start.y) },
    { kind: "line", start: corner, end, length: Math.hypot(end.x - corner.x, end.y - corner.y) }
  ],
  closed: false,
  start,
  end,
  length: Math.hypot(corner.x - start.x, corner.y - start.y) + Math.hypot(end.x - corner.x, end.y - corner.y),
  startTangentAngleDeg: 0,
  endTangentAngleDeg: 90
});

const strokeContext = () => {
  let currentLineWidth = 0;
  let currentStrokeStyle = "";
  let currentLineDash: number[] = [];
  let currentLineCap: CanvasLineCap = "butt";
  const strokeCaps: CanvasLineCap[] = [];
  const snapshots: Array<{ lineWidth: number; strokeStyle: string; lineDash: number[] }> = [];
  const ctx = {
    arc: vi.fn(),
    beginPath: vi.fn(),
    bezierCurveTo: vi.fn(),
    clearRect: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    lineTo: vi.fn(),
    moveTo: vi.fn(),
    restore: vi.fn(),
    save: vi.fn(),
    setLineDash: vi.fn((dash: number[]) => {
      currentLineDash = [...dash];
    }),
    stroke: vi.fn(() => {
      strokeCaps.push(currentLineCap);
      snapshots.push({ lineWidth: currentLineWidth, strokeStyle: currentStrokeStyle, lineDash: [...currentLineDash] });
    }),
    set fillStyle(_value: string) {},
    set lineCap(value: CanvasLineCap) { currentLineCap = value; },
    set lineJoin(_value: CanvasLineJoin) {},
    set lineWidth(value: number) {
      currentLineWidth = value;
    },
    set strokeStyle(value: string) {
      currentStrokeStyle = value;
    }
  } as unknown as CanvasRenderingContext2D;
  return { ctx, snapshots, strokeCaps };
};

const mirrorPreviewStrokeContext = () => {
  type State = { strokeStyle: string; lineWidth: number; lineDash: number[]; globalAlpha: number };
  let state: State = { strokeStyle: "initial", lineWidth: 7, lineDash: [], globalAlpha: 1 };
  const stack: State[] = [];
  const strokes: State[] = [];
  const ctx = {
    arc: vi.fn(),
    beginPath: vi.fn(),
    bezierCurveTo: vi.fn(),
    clearRect: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    lineTo: vi.fn(),
    moveTo: vi.fn(),
    restore: vi.fn(() => { state = stack.pop() ?? state; }),
    save: vi.fn(() => { stack.push({ ...state, lineDash: [...state.lineDash] }); }),
    setLineDash: vi.fn((lineDash: number[]) => { state.lineDash = [...lineDash]; }),
    stroke: vi.fn(() => { strokes.push({ ...state, lineDash: [...state.lineDash] }); }),
    set fillStyle(_value: string) {},
    set lineCap(_value: CanvasLineCap) {},
    set lineJoin(_value: CanvasLineJoin) {},
    set lineWidth(lineWidth: number) { state.lineWidth = lineWidth; },
    set strokeStyle(strokeStyle: string) { state.strokeStyle = strokeStyle; },
    set globalAlpha(globalAlpha: number) { state.globalAlpha = globalAlpha; }
  } as unknown as CanvasRenderingContext2D;
  return { ctx, strokes, currentState: () => state };
};

const previewLine = (
  sourceElementId = "source",
  stroke: DrawingModifierStroke = { widthPx: 1, style: "solid", color: { kind: "themeRole", role: "foreground" } }
): MirrorCopyPreview => ({
  groups: [{
    sourceElementId,
    closed: false,
    stroke,
    fill: null,
    segments: [{ kind: "line" as const, start: { x: 2, y: 3 }, end: { x: 8, y: 3 }, length: 6 }]
  }]
});

const renderMirrorPreviews = ({
  previews,
  visibleElementIds,
  strokes = new Map(),
  canvasTheme = LEGACY_CANVAS_THEME,
  selectedElementIds = [],
  selectedElementId = null,
  isPointPickActive = false,
  isNumericReferencePickActive = false,
  isLinePickActive = false
}: {
  previews: ReadonlyMap<string, MirrorCopyPreview>;
  visibleElementIds: Set<string>;
  strokes?: ReadonlyMap<string, DrawingModifierStroke>;
  canvasTheme?: CanvasTheme;
  selectedElementIds?: string[];
  selectedElementId?: string | null;
  isPointPickActive?: boolean;
  isNumericReferencePickActive?: boolean;
  isLinePickActive?: boolean;
}) => {
  const context = mirrorPreviewStrokeContext();
  renderCanvasGeometry({
    ctx: context.ctx,
    size: { width: 500, height: 400 },
    viewport: { panX: 0, panY: 0, zoom: 1 },
    lines: [], arcs: [], curves: [], offsetLines: [], joinedPaths: [], polylines: [], points: [],
    mirrorCopyPreviews: previews,
    showCanvasFills: false, // Keep the legacy stroke-only assertions orthogonal to the fill tests.
    visibleElementIds,
    selectedElementIdSet: new Set(selectedElementIds),
    selectedElementId,
    effectiveDrawingModifierStrokes: strokes,
    canvasTheme,
    canvasGridSettings: { enabled: false, spacingMm: 10, majorEvery: 5, snapEnabled: false },
    showCanvasPoints: false,
    isPointPickActive,
    isNumericReferencePickActive,
    isLinePickActive
  });
  return context;
};

const renderWithStrokeSnapshots = ({
  stroke,
  lines = [],
  arcs = [],
  curves = [],
  offsetLines = [],
  joinedPaths = [],
  polylines = [],
  points = [],
  zoom = 1,
  selectedElementIds = [],
  selectedElementId = null,
  isLinePickActive = false,
  isPointPickActive = false,
  capture = strokeContext(),
  canvasTheme = LEGACY_CANVAS_THEME,
  strokes
}: {
  stroke: DrawingModifierStroke;
  lines?: ComputedLine[];
  arcs?: ComputedArcLine[];
  curves?: ComputedBezierCurve[];
  offsetLines?: ComputedOffsetLine[];
  joinedPaths?: ComputedJoinedPath[];
  polylines?: ComputedPolyline[];
  points?: ComputedPoint[];
  zoom?: number;
  selectedElementIds?: string[];
  selectedElementId?: string | null;
  isLinePickActive?: boolean;
  isPointPickActive?: boolean;
  capture?: ReturnType<typeof strokeContext>;
  canvasTheme?: CanvasTheme;
  strokes?: ReadonlyMap<string, DrawingModifierStroke>;
}) => {
  const { ctx, snapshots } = capture;
  const geometryIds = [...lines, ...arcs, ...curves, ...offsetLines, ...joinedPaths, ...polylines, ...points].map((item) => item.elementId);
  renderCanvasGeometry({
    ctx,
    size: { width: 500, height: 400 },
    viewport: { panX: 0, panY: 0, zoom },
    lines,
    arcs,
    curves,
    offsetLines,
    joinedPaths,
    polylines,
    points,
    visibleElementIds: new Set(geometryIds),
    selectedElementIdSet: new Set(selectedElementIds),
    selectedElementId,
    effectiveDrawingModifierStrokes: strokes ?? new Map(geometryIds.map((id) => [id, stroke])),
    canvasTheme,
    canvasGridSettings: { enabled: false, spacingMm: 10, majorEvery: 5, snapEnabled: false },
    showCanvasPoints: true,
    isPointPickActive,
    isNumericReferencePickActive: false,
    isLinePickActive
  });
  return snapshots;
};

const renderWithStroke = (args: Parameters<typeof renderWithStrokeSnapshots>[0]) =>
  renderWithStrokeSnapshots(args).at(-1);

const renderLineAndReturnLastStrokeWidth = ({
  zoom,
  selectedElementIds = [],
  selectedElementId = null,
  canvasTheme = LEGACY_CANVAS_THEME
}: {
  zoom: number;
  selectedElementIds?: string[];
  selectedElementId?: string | null;
  canvasTheme?: CanvasTheme;
}) => {
  let currentLineWidth = 0;
  const strokeLineWidths: number[] = [];
  const ctx = {
    arc: vi.fn(),
    beginPath: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    lineTo: vi.fn(),
    moveTo: vi.fn(),
    setLineDash: vi.fn(),
    stroke: vi.fn(() => {
      strokeLineWidths.push(currentLineWidth);
    }),
    set fillStyle(_value: string) {},
    set lineCap(_value: CanvasLineCap) {},
    set lineJoin(_value: CanvasLineJoin) {},
    set lineWidth(value: number) {
      currentLineWidth = value;
    },
    set strokeStyle(_value: string) {}
  } as unknown as CanvasRenderingContext2D;
  const start = point("start", 0, 0);
  const end = point("end", 100, 0);
  const elementId = "line";

  renderCanvasGeometry({
    ctx,
    size: { width: 500, height: 400 },
    viewport: { panX: 0, panY: 0, zoom },
    lines: [line(elementId, start, end)],
    arcs: [],
    curves: [],
    offsetLines: [],
    points: [],
    visibleElementIds: new Set([elementId]),
    selectedElementIdSet: new Set(selectedElementIds),
    selectedElementId,
    canvasTheme,
    showCanvasPoints: true,
    isPointPickActive: false,
    isNumericReferencePickActive: false,
    isLinePickActive: false
  });

  return strokeLineWidths.at(-1);
};

const renderLineAndReturnLastStrokeStyle = ({
  selectedElementIds = [],
  selectedElementId = null,
  isLinePickActive = false,
  canvasTheme = LEGACY_CANVAS_THEME
}: {
  selectedElementIds?: string[];
  selectedElementId?: string | null;
  isLinePickActive?: boolean;
  canvasTheme?: CanvasTheme;
}) => {
  let currentStrokeStyle = "";
  const strokeStyles: string[] = [];
  const ctx = {
    arc: vi.fn(),
    beginPath: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    lineTo: vi.fn(),
    moveTo: vi.fn(),
    setLineDash: vi.fn(),
    stroke: vi.fn(() => {
      strokeStyles.push(currentStrokeStyle);
    }),
    set fillStyle(_value: string) {},
    set lineCap(_value: CanvasLineCap) {},
    set lineJoin(_value: CanvasLineJoin) {},
    set lineWidth(_value: number) {},
    set strokeStyle(value: string) {
      currentStrokeStyle = value;
    }
  } as unknown as CanvasRenderingContext2D;
  const start = point("start", 0, 0);
  const end = point("end", 100, 0);
  const elementId = "line";

  renderCanvasGeometry({
    ctx,
    size: { width: 500, height: 400 },
    viewport: { panX: 0, panY: 0, zoom: 1 },
    lines: [line(elementId, start, end)],
    arcs: [],
    curves: [],
    offsetLines: [],
    points: [],
    visibleElementIds: new Set([elementId]),
    selectedElementIdSet: new Set(selectedElementIds),
    selectedElementId,
    canvasTheme,
    showCanvasPoints: true,
    isPointPickActive: false,
    isNumericReferencePickActive: false,
    isLinePickActive
  });

  return strokeStyles.at(-1);
};

const renderPointAndReturnLastPaintStyles = ({
  selectedElementIds = [],
  selectedElementId = null,
  isLinePickActive = false
}: {
  selectedElementIds?: string[];
  selectedElementId?: string | null;
  isLinePickActive?: boolean;
}) => {
  let currentFillStyle = "";
  let currentStrokeStyle = "";
  const radii: number[] = [];
  const fillStyles: string[] = [];
  const strokeStyles: string[] = [];
  const ctx = {
    arc: vi.fn((_x: number, _y: number, radius: number) => {
      radii.push(radius);
    }),
    beginPath: vi.fn(),
    clearRect: vi.fn(),
    fill: vi.fn(() => {
      fillStyles.push(currentFillStyle);
    }),
    fillRect: vi.fn(),
    lineTo: vi.fn(),
    moveTo: vi.fn(),
    setLineDash: vi.fn(),
    stroke: vi.fn(() => {
      strokeStyles.push(currentStrokeStyle);
    }),
    set fillStyle(value: string) {
      currentFillStyle = value;
    },
    set lineCap(_value: CanvasLineCap) {},
    set lineJoin(_value: CanvasLineJoin) {},
    set lineWidth(_value: number) {},
    set strokeStyle(value: string) {
      currentStrokeStyle = value;
    }
  } as unknown as CanvasRenderingContext2D;
  const elementId = "point";

  renderCanvasGeometry({
    ctx,
    size: { width: 500, height: 400 },
    viewport: { panX: 0, panY: 0, zoom: 1 },
    lines: [],
    arcs: [],
    curves: [],
    offsetLines: [],
    points: [point(elementId, 0, 0)],
    visibleElementIds: new Set([elementId]),
    selectedElementIdSet: new Set(selectedElementIds),
    selectedElementId,
    showCanvasPoints: true,
    isPointPickActive: false,
    isNumericReferencePickActive: false,
    isLinePickActive
  });

  return {
    fillStyle: fillStyles.at(-1),
    radius: radii.at(-1),
    strokeStyle: strokeStyles.at(-1)
  };
};

describe("renderCanvasGeometry", () => {
  it("strokes retained failed geometry with the error band and dashed centerline", () => {
    const { ctx, snapshots } = strokeContext();
    const shape = line("failed", point("start", 1, 2), point("end", 11, 2));
    const hidden = line("hidden", point("left", 30, 2), point("right", 50, 2));
    ctx.fillText = vi.fn();
    const retained = { retainedErrorGeometry: [shape, hidden], showCanvasGeometryNames: true };
    renderCanvasGeometry({
      ctx, size: { width: 200, height: 200 }, viewport: { panX: 0, panY: 0, zoom: 1 },
      lines: [], arcs: [], curves: [], offsetLines: [], points: [],
      visibleElementIds: new Set(["failed"]), selectedElementIdSet: new Set(), selectedElementId: null,
      showCanvasPoints: true, isPointPickActive: false, isNumericReferencePickActive: false, isLinePickActive: false,
      ...retained
    });
    expect(snapshots).toEqual(expect.arrayContaining([
      expect.objectContaining({ strokeStyle: LEGACY_CANVAS_THEME.error, lineWidth: 8, lineDash: [] }),
      expect.objectContaining({ strokeStyle: LEGACY_CANVAS_THEME.error, lineWidth: 1.5, lineDash: [5, 4] })
    ]));
    expect(snapshots.filter(stroke => stroke.strokeStyle === LEGACY_CANVAS_THEME.error)).toHaveLength(2);
    expect(ctx.fillText).toHaveBeenCalledTimes(1);
    expect(ctx.fillText).toHaveBeenCalledWith("failed", expect.any(Number), expect.any(Number));
    expect(ctx.fill).toHaveBeenCalledTimes(1);
  });

  it("draws preview primitives only when both owner and source gates are visible", () => {
    const preview: MirrorCopyPreview = {
      groups: [{
        sourceElementId: "hidden-source",
        closed: false,
        stroke: { widthPx: 1, style: "solid", color: { kind: "themeRole", role: "foreground" } },
        fill: null,
        segments: [{
          kind: "bezier",
          start: { x: 1, y: 2 },
          control1: { x: 3, y: 4 },
          control2: { x: 5, y: 6 },
          end: { x: 7, y: 8 },
          length: 9
        }]
      }]
    };
    const render = (visibleElementIds: Set<string>) => {
      const { ctx } = strokeContext();
      renderCanvasGeometry({
        ctx,
        size: { width: 500, height: 400 },
        viewport: { panX: 0, panY: 0, zoom: 1 },
        lines: [], arcs: [], curves: [], offsetLines: [], joinedPaths: [], polylines: [], points: [],
        mirrorCopyPreviews: new Map([["preview-owner", preview]]),
        visibleElementIds,
        selectedElementIdSet: new Set(["preview-owner", "hidden-source"]),
        selectedElementId: "preview-owner",
        effectiveDrawingModifierStrokes: new Map(),
        showCanvasPoints: false,
        isPointPickActive: false,
        isNumericReferencePickActive: false,
        isLinePickActive: false
      });
      return ctx;
    };

    const hiddenSource = render(new Set(["preview-owner"]));
    expect(hiddenSource.bezierCurveTo).not.toHaveBeenCalled();
    const hiddenOwner = render(new Set(["hidden-source"]));
    expect(hiddenOwner.bezierCurveTo).not.toHaveBeenCalled();

    const visibleSource = render(new Set(["preview-owner", "hidden-source"]));
    expect(visibleSource.bezierCurveTo).toHaveBeenCalledTimes(2);
    expect(visibleSource.setLineDash).toHaveBeenCalledWith([]);
  });

  it("uses foreground solid defaults and isolates each preview group's resolved Style", () => {
    const theme: CanvasTheme = { ...LEGACY_CANVAS_THEME, foreground: "#135724", info: "#2468ac" };
    const defaultPreview = renderMirrorPreviews({
      previews: new Map([["default-owner", previewLine()]]),
      visibleElementIds: new Set(["default-owner", "source"]),
      canvasTheme: theme
    });
    expect(defaultPreview.strokes).toEqual([{
      strokeStyle: "#135724", lineWidth: 1, lineDash: [], globalAlpha: 1
    }]);
    expect(defaultPreview.ctx.fill).not.toHaveBeenCalled();

    const solid = previewLine("solid-source", { widthPx: 2, style: "solid", color: { kind: "fixed", hex: "#112233" } }).groups[0]!;
    const dashed = previewLine("dashed-source", { widthPx: 3, style: "dashed", color: { kind: "themeRole", role: "info" } }).groups[0]!;
    const dotted = previewLine("dotted-source", { widthPx: 4, style: "dotted", color: { kind: "fixed", hex: "#a1b2c3" } }).groups[0]!;
    const fillOnly = {
      sourceElementId: "filled-source",
      closed: true,
      stroke: { widthPx: 0, style: "solid", color: { kind: "fixed", hex: "#ff0000" } },
      fill: { color: { kind: "fixed", hex: "#238946" }, opacity: 0.4 },
      segments: [
        { kind: "line", start: { x: -2, y: 3 }, end: { x: -6, y: 3 }, length: 4 },
        { kind: "line", start: { x: -6, y: 3 }, end: { x: -6, y: 7 }, length: 4 },
        { kind: "line", start: { x: -6, y: 7 }, end: { x: -2, y: 7 }, length: 4 },
        { kind: "line", start: { x: -2, y: 7 }, end: { x: -2, y: 3 }, length: 4 }
      ]
    } satisfies MirrorCopyPreview["groups"][number];
    const styled = renderMirrorPreviews({
      previews: new Map([["owner", { groups: [solid, fillOnly, dashed, dotted] }]]),
      visibleElementIds: new Set(["owner", "filled-source", "solid-source", "dashed-source", "dotted-source"]),
      strokes: new Map([["owner", { widthPx: 8, style: "solid", color: { kind: "fixed", hex: "#ff00ff" } }]]),
      canvasTheme: theme
    });
    expect(styled.strokes).toEqual([
      { strokeStyle: "#112233", lineWidth: 2, lineDash: [], globalAlpha: 1 },
      { strokeStyle: "#2468ac", lineWidth: 3, lineDash: [6, 4], globalAlpha: 1 },
      { strokeStyle: "#a1b2c3", lineWidth: 4, lineDash: [1, 5], globalAlpha: 1 }
    ]);
    expect(styled.ctx.fill).not.toHaveBeenCalled();
  });

  it("uses normal selection emphasis but no Pick emphasis on preview strokes and restores context state", () => {
    const theme: CanvasTheme = { ...LEGACY_CANVAS_THEME, foreground: "#135724", pickCandidate: "#ff00ff" };
    const stroke = renderMirrorPreviews({
      previews: new Map([["owner", previewLine()]]),
      visibleElementIds: new Set(["owner", "source"]),
      strokes: new Map([["owner", { widthPx: 1, style: "solid", color: { kind: "themeRole", role: "foreground" } }]]),
      canvasTheme: theme,
      selectedElementIds: ["owner"],
      selectedElementId: "owner",
      isPointPickActive: true,
      isNumericReferencePickActive: true,
      isLinePickActive: true
    });

    expect(stroke.strokes).toEqual([
      { strokeStyle: "#135724", lineWidth: 1, lineDash: [], globalAlpha: 1 },
      { strokeStyle: "#135724", lineWidth: 1.2, lineDash: [], globalAlpha: 1 }
    ]);
    expect(stroke.ctx.fill).not.toHaveBeenCalled();
    expect(stroke.ctx.save).toHaveBeenCalledTimes(2);
    expect(stroke.ctx.restore).toHaveBeenCalledTimes(2);
    expect(stroke.currentState()).toEqual({
      strokeStyle: "initial", lineWidth: 7, lineDash: [], globalAlpha: 1
    });
  });

  it("does not promote display-only mirrorCopy previews to ordinary geometry hit candidates", () => {
    const owner = {
      id: "preview-owner",
      name: "Preview",
      type: "symmetricCopyLine",
      activity: "visible",
      axisPoint1: { mode: "literal", point: { x: 0, y: 0 } },
      axisPoint2: { mode: "literal", point: { x: 0, y: 10 } },
      baseLineIds: ["source"]
    } as unknown as CadElement;
    const evaluation = {
      computedGeometry: new Map(),
      mirrorCopyPreviews: new Map([[
        owner.id,
        { groups: [{ sourceElementId: "source", segments: [{ kind: "line", start: { x: -1, y: 0 }, end: { x: -5, y: 0 }, length: 4 }] }] }
      ]]),
      effectiveVisibleElementIds: new Set([owner.id, "source"]),
      effectiveEnabledElementIds: new Set([owner.id, "source"]),
      evaluatedElementIds: new Set([owner.id, "source"]),
      errors: [],
      warnings: []
    } as unknown as EvaluationResult;

    const selectionIds = canvasSelectionEligibleElementIds({
      elements: [owner],
      evaluation,


      showCanvasPoints: true
    });
    const hit = hitTestCanvasGeometry({
      screen: { x: 248, y: 200 },
      lines: [],
      points: []
    });

    expect(selectionIds.has(owner.id)).toBe(false);
    expect(hit).toBeNull();
    expect(evaluation.computedGeometry.has(owner.id)).toBe(false);
    expect(evaluation.mirrorCopyPreviews?.has(owner.id)).toBe(true);
  });

  const reverseEquivalentArcs = () => {
    const center = point("center", 0, 0);
    const positive: ComputedArcLine = {
      kind: "arcLine", elementId: "positive", name: "positive", centerPointId: null, center,
      start: point("positive-start", 10, 0), end: point("positive-end", 0, 10), radius: 10,
      startAngleDeg: 0, endAngleDeg: 90, startTangentAngleDeg: 90, endTangentAngleDeg: 180,
      sweepAngleDeg: 90, length: 5 * Math.PI
    };
    const negative: ComputedArcLine = {
      kind: "arcLine", elementId: "negative", name: "negative", centerPointId: null, center,
      start: point("negative-start", 0, 10), end: point("negative-end", 10, 0), radius: 10,
      startAngleDeg: 90, endAngleDeg: 0, startTangentAngleDeg: 180, endTangentAngleDeg: 90,
      sweepAngleDeg: -90, length: 5 * Math.PI
    };
    return { positive, negative };
  };

  const renderArc = (arc: ComputedArcLine) => {
    const { ctx } = strokeContext();
    renderCanvasGeometry({
      ctx,
      size: { width: 500, height: 400 },
      viewport: { panX: 0, panY: 0, zoom: 1 },
      lines: [],
      arcs: [arc],
      curves: [],
      offsetLines: [],
      points: [],
      visibleElementIds: new Set([arc.elementId]),
      selectedElementIdSet: new Set(),
      selectedElementId: null,
      showCanvasPoints: true,
      isPointPickActive: false,
      isNumericReferencePickActive: false,
      isLinePickActive: false
    });
    return ctx;
  };

  it("renders a top-level positive arc sweep counterclockwise", () => {
    const { positive } = reverseEquivalentArcs();
    const ctx = renderArc(positive);

    expect(ctx.arc).toHaveBeenCalledWith(250, 200, 10, -0, -Math.PI / 2, true);
  });

  it("renders a reverse-equivalent top-level negative arc sweep clockwise", () => {
    const { positive, negative } = reverseEquivalentArcs();
    expect(positive.start).toMatchObject({ x: negative.end.x, y: negative.end.y });
    expect(positive.end).toMatchObject({ x: negative.start.x, y: negative.start.y });

    const ctx = renderArc(negative);

    expect(ctx.arc).toHaveBeenCalledWith(250, 200, 10, -Math.PI / 2, -0, false);
  });

  it("applies fixed and temporary theme-role style strokes to supported geometry", () => {
    const start = point("start", 0, 0);
    const end = point("end", 100, 0);
    const fixed = renderWithStroke({
      stroke: { widthPx: 2.5, style: "dashed", color: { kind: "fixed", hex: "#123456" } },
      lines: [line("line", start, end)]
    });
    const role = renderWithStroke({
      stroke: { widthPx: 1.5, style: "solid", color: { kind: "themeRole", role: "warning" } },
      lines: [line("line", start, end)]
    });

    expect(fixed).toEqual({ lineWidth: 2.5, strokeStyle: "#123456", lineDash: [6, 4] });
    expect(role).toEqual({ lineWidth: 1.5, strokeStyle: "#73320d", lineDash: [] });
  });

  it("resolves semantic style roles from CanvasTheme while preserving fixed colors", () => {
    const start = point("start", 0, 0);
    const end = point("end", 100, 0);
    const theme = { ...LEGACY_CANVAS_THEME, warning: "#custom-warning", foreground: "#custom-foreground" };

    expect(renderWithStroke({
      stroke: { widthPx: 1, style: "solid", color: { kind: "themeRole", role: "warning" } },
      lines: [line("line", start, end)],
      canvasTheme: theme
    })).toMatchObject({ strokeStyle: "#custom-warning" });
    expect(renderWithStroke({
      stroke: { widthPx: 1, style: "solid", color: { kind: "fixed", hex: "#123456" } },
      lines: [line("line", start, end)],
      canvasTheme: theme
    })).toMatchObject({ strokeStyle: "#123456" });
    expect(renderLineAndReturnLastStrokeStyle({ canvasTheme: theme })).toBe("#custom-foreground");
  });

  it("uses CanvasTheme values for the background, grid, and axis", () => {
    let currentFillStyle = "";
    let currentStrokeStyle = "";
    const fillStyles: string[] = [];
    const strokeStyles: string[] = [];
    const theme = {
      ...LEGACY_CANVAS_THEME,
      background: "#background",
      minorGrid: "#minor",
      majorGrid: "#major",
      axis: "#axis"
    };
    const ctx = {
      beginPath: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(() => fillStyles.push(currentFillStyle)),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      setLineDash: vi.fn(),
      stroke: vi.fn(() => strokeStyles.push(currentStrokeStyle)),
      set fillStyle(value: string) { currentFillStyle = value; },
      set lineCap(_value: CanvasLineCap) {},
      set lineJoin(_value: CanvasLineJoin) {},
      set lineWidth(_value: number) {},
      set strokeStyle(value: string) { currentStrokeStyle = value; }
    } as unknown as CanvasRenderingContext2D;

    renderCanvasGeometry({
      ctx,
      size: { width: 500, height: 400 },
      viewport: { panX: 0, panY: 0, zoom: 1 },
      lines: [],
      arcs: [],
      curves: [],
      offsetLines: [],
      points: [],
      visibleElementIds: new Set(),
      selectedElementIdSet: new Set(),
      selectedElementId: null,
      canvasTheme: theme,
      showCanvasPoints: true,
      isPointPickActive: false,
      isNumericReferencePickActive: false,
      isLinePickActive: false
    });

    expect(fillStyles).toEqual(["#background"]);
    expect(strokeStyles).toContain("#minor");
    expect(strokeStyles).toContain("#major");
    expect(strokeStyles).toContain("#axis");
  });

  it("uses custom spacing and major cadence without changing theme ownership", () => {
    const renderGrid = (canvasGridSettings?: {
      enabled: boolean;
      spacingMm: number;
      majorEvery: number;
      snapEnabled: boolean;
    }) => {
      let currentStrokeStyle = "";
      const strokeStyles: string[] = [];
      const ctx = {
        beginPath: vi.fn(),
        clearRect: vi.fn(),
        fillRect: vi.fn(),
        lineTo: vi.fn(),
        moveTo: vi.fn(),
        setLineDash: vi.fn(),
        stroke: vi.fn(() => strokeStyles.push(currentStrokeStyle)),
        set fillStyle(_value: string) {},
        set lineCap(_value: CanvasLineCap) {},
        set lineJoin(_value: CanvasLineJoin) {},
        set lineWidth(_value: number) {},
        set strokeStyle(value: string) { currentStrokeStyle = value; }
      } as unknown as CanvasRenderingContext2D;
      renderCanvasGeometry({
        ctx,
        size: { width: 100, height: 100 },
        viewport: { panX: 0, panY: 0, zoom: 2 },
        lines: [],
        arcs: [],
        curves: [],
        offsetLines: [],
        points: [],
        visibleElementIds: new Set(),
        selectedElementIdSet: new Set(),
        selectedElementId: null,
        canvasGridSettings,
        showCanvasPoints: true,
        isPointPickActive: false,
        isNumericReferencePickActive: false,
        isLinePickActive: false
      });
      return strokeStyles;
    };

    const defaultStrokes = renderGrid();
    const customStrokes = renderGrid({ enabled: true, spacingMm: 5, majorEvery: 2, snapEnabled: false });

    expect(defaultStrokes.filter((style) => style === LEGACY_CANVAS_THEME.majorGrid)).toHaveLength(0);
    expect(customStrokes.filter((style) => style === LEGACY_CANVAS_THEME.majorGrid)).toHaveLength(8);
    expect(customStrokes).toHaveLength(22);
    expect(customStrokes).toContain(LEGACY_CANVAS_THEME.minorGrid);
  });

  it("keeps the background while suppressing grid and axis strokes when disabled", () => {
    let currentFillStyle = "";
    const fillStyles: string[] = [];
    const stroke = vi.fn();
    const ctx = {
      beginPath: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(() => fillStyles.push(currentFillStyle)),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      setLineDash: vi.fn(),
      stroke,
      set fillStyle(value: string) { currentFillStyle = value; },
      set lineCap(_value: CanvasLineCap) {},
      set lineJoin(_value: CanvasLineJoin) {},
      set lineWidth(_value: number) {},
      set strokeStyle(_value: string) {}
    } as unknown as CanvasRenderingContext2D;

    renderCanvasGeometry({
      ctx,
      size: { width: 100, height: 100 },
      viewport: { panX: 0, panY: 0, zoom: 1 },
      lines: [],
      arcs: [],
      curves: [],
      offsetLines: [],
      points: [],
      visibleElementIds: new Set(),
      selectedElementIdSet: new Set(),
      selectedElementId: null,
      canvasGridSettings: { enabled: false, spacingMm: 10, majorEvery: 5, snapEnabled: false },
      showCanvasPoints: true,
      isPointPickActive: false,
      isNumericReferencePickActive: false,
      isLinePickActive: false
    });

    expect(fillStyles).toEqual([LEGACY_CANVAS_THEME.background]);
    expect(stroke).not.toHaveBeenCalled();
  });

  it("uses solid, dashed, and dotted document dash styles without zoom scaling", () => {
    const start = point("start", 0, 0);
    const end = point("end", 100, 0);
    for (const [style, dash] of [["solid", []], ["dashed", [6, 4]], ["dotted", [1, 3]]] as const) {
      expect(renderWithStroke({
        stroke: { widthPx: 2, style, color: { kind: "fixed", hex: "#123456" } },
        lines: [line("line", start, end)],
        zoom: 4
      })).toMatchObject({ lineWidth: 2, lineDash: dash });
    }
  });

  it.each([1, 4])("#2108 keeps a visible round-cap gap and independent dash state at zoom %s", (zoom) => {
    const capture = strokeContext();
    const start = point("start", 0, 20);
    const end = point("end", 80, 20);
    const color = { kind: "fixed" as const, hex: "#336699" };
    const stroke = { widthPx: 4, style: "dotted" as const, color };
    const snapshots = renderWithStrokeSnapshots({
      stroke, zoom, capture,
      lines: [line("thick", start, end), line("solid", start, end),
        line("thin", start, end), line("dashed", start, end), line("zero", start, end)],
      strokes: new Map<string, DrawingModifierStroke>([
        ["thick", stroke],
        ["solid", { ...stroke, style: "solid" }],
        ["thin", { ...stroke, widthPx: 1 }],
        ["dashed", { ...stroke, style: "dashed" }],
        ["zero", { ...stroke, widthPx: 0 }]
      ])
    });
    expect(capture.strokeCaps).toEqual(["round", "round", "round", "round"]);
    const thick = snapshots[0]!;
    // Two round ends consume one full stroke width in the centerline gap.
    expect(thick.lineDash[1]! - thick.lineWidth).toBeGreaterThanOrEqual(1);
    expect(snapshots).toEqual([
      { strokeStyle: "#336699", lineWidth: 4, lineDash: [1, 5] },
      { strokeStyle: "#336699", lineWidth: 4, lineDash: [] },
      { strokeStyle: "#336699", lineWidth: 1, lineDash: [1, 3] },
      { strokeStyle: "#336699", lineWidth: 4, lineDash: [6, 4] }
    ]);
  });

  it("#2108 uses the effective emphasized point width for the dotted outline", () => {
    const capture = strokeContext();
    const stroke = { widthPx: 2, style: "dotted" as const, color: { kind: "fixed" as const, hex: "#336699" } };
    const actual = renderWithStroke({
      stroke, capture, points: [point("styled-point", 10, 10)], isPointPickActive: true
    });
    expect(capture.strokeCaps).toEqual(["round"]);
    expect(actual).toEqual({ lineWidth: 2.5, strokeStyle: LEGACY_CANVAS_THEME.pickCandidate, lineDash: [1, 3.5] });
  });

  it("applies style strokes to line, arc, Bezier, offset line, and normal point outline", () => {
    const start = point("start", 0, 0);
    const end = point("end", 10, 0);
    const center = point("center", 0, 0);
    const arc: ComputedArcLine = {
      kind: "arcLine", elementId: "arc", name: "arc", centerPointId: null, center,
      start: point("arc-start", 10, 0), end: point("arc-end", 0, 10), radius: 10,
      startAngleDeg: 0, endAngleDeg: 90, startTangentAngleDeg: 90, endTangentAngleDeg: 180,
      sweepAngleDeg: 90, length: 15
    };
    const curve: ComputedBezierCurve = {
      kind: "bezierCurve", elementId: "curve", name: "curve", startPointId: "start", endPointId: "end",
      intermediatePointIds: [], intermediateSlotIds: [], segments: [{
        startPointId: "start", endPointId: "end", start, control1: { x: 2, y: 3 },
        control2: { x: 8, y: 3 }, end
      }], length: 10, startTangentAngleDeg: 0, endTangentAngleDeg: 0,
      startHandleAngleDeg: 0, startHandleLength: 1, endHandleAngleDeg: 0, endHandleLength: 1
    };
    const offsetLine: ComputedOffsetLine = {
      kind: "offsetLine", elementId: "offset", name: "offset", baseLineIds: [], start, end,
      segments: [{ kind: "line", start, end, length: 10 }], closed: false, length: 10,
      startTangentAngleDeg: 0, endTangentAngleDeg: 0
    };
    const stroke = { widthPx: 2, style: "dotted" as const, color: { kind: "fixed" as const, hex: "#abcdef" } };

    for (const geometry of [
      { lines: [line("line", start, end)] },
      { arcs: [arc] },
      { curves: [curve] },
      { offsetLines: [offsetLine] },
      { polylines: [polyline("polyline", start, point("corner", 10, 0), end)] },
      { points: [point("point", 0, 0)] }
    ]) {
      expect(renderWithStroke({ stroke, ...geometry })).toEqual({
        lineWidth: 2,
        strokeStyle: "#abcdef",
        lineDash: [1, 3]
      });
    }
  });

  it("suppresses ordinary zero-width geometry strokes while preserving positive controls and highlights", () => {
    const start = point("start", 0, 0);
    const end = point("end", 10, 0);
    const zero = { widthPx: 0, style: "dashed" as const, color: { kind: "fixed" as const, hex: "#abcdef" } };
    const arc: ComputedArcLine = {
      kind: "arcLine", elementId: "arc", name: "arc", centerPointId: null, center: point("center", 0, 0),
      start: point("arc-start", 10, 0), end: point("arc-end", 0, 10), radius: 10,
      startAngleDeg: 0, endAngleDeg: 90, startTangentAngleDeg: 90, endTangentAngleDeg: 180,
      sweepAngleDeg: 90, length: 15
    };
    const curve: ComputedBezierCurve = {
      kind: "bezierCurve", elementId: "curve", name: "curve", startPointId: "start", endPointId: "end",
      intermediatePointIds: [], intermediateSlotIds: [], segments: [{
        startPointId: "start", endPointId: "end", start, control1: { x: 2, y: 3 }, control2: { x: 8, y: 3 }, end
      }], length: 10, startTangentAngleDeg: 0, endTangentAngleDeg: 0,
      startHandleAngleDeg: 0, startHandleLength: 1, endHandleAngleDeg: 0, endHandleLength: 1
    };
    const offset: ComputedOffsetLine = {
      kind: "offsetLine", elementId: "offset", name: "offset", baseLineIds: [], start, end,
      segments: [{ kind: "line", start, end, length: 10 }], closed: false, length: 10,
      startTangentAngleDeg: 0, endTangentAngleDeg: 0
    };
    const joined: ComputedJoinedPath = {
      kind: "joinedPath", elementId: "joined", name: "joined", pathIds: [], start, end,
      segments: [{ kind: "line", start, end, length: 10 }], closed: true, length: 10,
      startTangentAngleDeg: 0, endTangentAngleDeg: 0
    };
    const ordinaryGeometries = [
      { lines: [line("line", start, end)] },
      { arcs: [arc] },
      { curves: [curve] },
      { offsetLines: [offset] },
      { joinedPaths: [joined] },
      { polylines: [polyline("polyline", start, point("corner", 10, 10), end)] },
      { points: [point("point", 0, 0)] }
    ];
    for (const geometry of ordinaryGeometries) {
      expect(renderWithStroke({ stroke: zero, ...geometry })).toBeUndefined();
    }
    expect(renderWithStroke({
      stroke: { ...zero, widthPx: 0.5 },
      lines: [line("positive", start, end)]
    })).toMatchObject({ lineWidth: 0.5 });
    expect(renderWithStrokeSnapshots({
      stroke: zero,
      lines: [line("ordinary-zero", start, end), line("positive-after-zero", start, end)],
      strokes: new Map<string, DrawingModifierStroke>([
        ["ordinary-zero", zero],
        ["positive-after-zero", { ...zero, widthPx: 0.75, style: "solid" as const }]
      ])
    })).toEqual([{ lineWidth: 0.75, strokeStyle: "#abcdef", lineDash: [] }]);
    expect(renderWithStroke({
      stroke: zero,
      lines: [line("selected", start, end)],
      selectedElementIds: ["selected"]
    })).toMatchObject({ lineWidth: 1.2, strokeStyle: "#abcdef" });
    expect(renderWithStroke({
      stroke: zero,
      lines: [line("picked", start, end)],
      isLinePickActive: true
    })).toMatchObject({ lineWidth: 1.2, strokeStyle: LEGACY_CANVAS_THEME.pickCandidate });
    expect(renderWithStroke({
      stroke: zero,
      points: [point("selected-point", 0, 0)],
      selectedElementIds: ["selected-point"]
    })).toMatchObject({ lineWidth: 1.25 });

    const pointContext = strokeContext();
    renderCanvasGeometry({
      ctx: pointContext.ctx,
      size: { width: 500, height: 400 },
      viewport: { panX: 0, panY: 0, zoom: 1 },
      lines: [], arcs: [], curves: [], offsetLines: [], joinedPaths: [], polylines: [], points: [point("plain-point", 0, 0)],
      visibleElementIds: new Set(["plain-point"]), selectedElementIdSet: new Set(), selectedElementId: null,
      effectiveDrawingModifierStrokes: new Map([["plain-point", zero]]), canvasGridSettings: { enabled: false, spacingMm: 10, majorEvery: 5, snapEnabled: false },
      showCanvasPoints: true, isPointPickActive: false, isNumericReferencePickActive: false, isLinePickActive: false
    });
    expect(pointContext.ctx.fill).toHaveBeenCalledTimes(1);
    expect(pointContext.ctx.stroke).not.toHaveBeenCalled();

    const preview = renderMirrorPreviews({
      previews: new Map([["owner", previewLine("source", zero)]]),
      visibleElementIds: new Set(["owner", "source"])
    });
    expect(preview.strokes).toEqual([]);
    expect(preview.ctx.fill).not.toHaveBeenCalled();
    expect(preview.ctx.save).toHaveBeenCalledTimes(1);
    expect(preview.ctx.restore).toHaveBeenCalledTimes(1);
  });

  it("keeps interaction emphasis above, but never below, style width and preserves dash", () => {
    const start = point("start", 0, 0);
    const end = point("end", 100, 0);
    expect(renderWithStroke({
      stroke: { widthPx: 0.5, style: "dashed", color: { kind: "fixed", hex: "#123456" } },
      lines: [line("line", start, end)],
      selectedElementIds: ["line"],
      selectedElementId: "line"
    })).toEqual({ lineWidth: 1.2, strokeStyle: "#123456", lineDash: [6, 4] });
    expect(renderWithStroke({
      stroke: { widthPx: 3, style: "dotted", color: { kind: "fixed", hex: "#123456" } },
      lines: [line("line", start, end)],
      isLinePickActive: true
    })).toEqual({ lineWidth: 3, strokeStyle: "#0f766e", lineDash: [1, 4] });
  });

  it("draws origin axes as background guide dashes without leaking dashes to geometry", () => {
    let currentLineDash: number[] = [];
    const strokeLineDashes: number[][] = [];
    const ctx = {
      arc: vi.fn(),
      beginPath: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      setLineDash: vi.fn((dash: number[]) => {
        currentLineDash = dash;
      }),
      stroke: vi.fn(() => {
        strokeLineDashes.push([...currentLineDash]);
      }),
      set fillStyle(_value: string) {},
      set lineCap(_value: CanvasLineCap) {},
      set lineJoin(_value: CanvasLineJoin) {},
      set lineWidth(_value: number) {},
      set strokeStyle(_value: string) {}
    } as unknown as CanvasRenderingContext2D;
    const start = point("start", 0, 0);
    const end = point("end", 100, 0);
    const elementId = "line";

    renderCanvasGeometry({
      ctx,
      size: { width: 500, height: 400 },
      viewport: { panX: 0, panY: 0, zoom: 1 },
      lines: [line(elementId, start, end)],
      arcs: [],
      curves: [],
      offsetLines: [],
      points: [],
      visibleElementIds: new Set([elementId]),
      selectedElementIdSet: new Set(),
      selectedElementId: null,
      showCanvasPoints: true,
      isPointPickActive: false,
      isNumericReferencePickActive: false,
      isLinePickActive: false
    });

    expect(strokeLineDashes).toContainEqual([6, 4]);
    expect(strokeLineDashes.at(-1)).toEqual([]);
  });

  it("resets the grid dash when reusing a context after dashed geometry", () => {
    let currentLineDash: number[] = [];
    const strokeLineDashes: number[][] = [];
    const ctx = {
      arc: vi.fn(),
      beginPath: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      setLineDash: vi.fn((dash: number[]) => {
        currentLineDash = [...dash];
      }),
      stroke: vi.fn(() => {
        strokeLineDashes.push([...currentLineDash]);
      }),
      set fillStyle(_value: string) {},
      set lineCap(_value: CanvasLineCap) {},
      set lineJoin(_value: CanvasLineJoin) {},
      set lineWidth(_value: number) {},
      set strokeStyle(_value: string) {}
    } as unknown as CanvasRenderingContext2D;
    const start = point("start", 0, 0);
    const end = point("end", 100, 0);
    const elementId = "line";
    const renderArgs = {
      ctx,
      size: { width: 500, height: 400 },
      viewport: { panX: 1_000, panY: -1_000, zoom: 1 },
      lines: [line(elementId, start, end)],
      arcs: [],
      curves: [],
      offsetLines: [],
      points: [],
      visibleElementIds: new Set([elementId]),
      selectedElementIdSet: new Set<string>(),
      selectedElementId: null,
      effectiveDrawingModifierStrokes: new Map([
        [elementId, { widthPx: 2, style: "dashed" as const, color: { kind: "fixed" as const, hex: "#123456" } }]
      ]),
      showCanvasPoints: true,
      isPointPickActive: false,
      isNumericReferencePickActive: false,
      isLinePickActive: false
    };

    renderCanvasGeometry(renderArgs);
    const secondRenderStart = strokeLineDashes.length;
    renderCanvasGeometry({ ...renderArgs, lines: [], effectiveDrawingModifierStrokes: new Map() });
    const secondRenderGridStrokes = strokeLineDashes.slice(secondRenderStart);

    expect(strokeLineDashes.slice(0, secondRenderStart)).toContainEqual([6, 4]);
    expect(secondRenderGridStrokes.length).toBeGreaterThan(0);
    expect(secondRenderGridStrokes).toEqual(
      secondRenderGridStrokes.map(() => [])
    );
  });

  it("draws normal geometry with a thin screen-space line width", () => {
    expect(renderLineAndReturnLastStrokeWidth({ zoom: 1 })).toBe(1);
  });

  it("keeps selected geometry subtle while still emphasized", () => {
    expect(
      renderLineAndReturnLastStrokeWidth({
        zoom: 1,
        selectedElementIds: ["line"],
        selectedElementId: "line"
      })
    ).toBe(1.2);
  });

  it("does not scale geometry line width with canvas zoom", () => {
    const normalWidth = renderLineAndReturnLastStrokeWidth({ zoom: 1 });
    const zoomedWidth = renderLineAndReturnLastStrokeWidth({ zoom: 4 });

    expect(zoomedWidth).toBe(normalWidth);
  });

  it("defaults built-in geometry to the semantic Canvas foreground", () => {
    expect(renderLineAndReturnLastStrokeStyle({})).toBe("#31322f");
  });

  it("keeps selected built-in geometry on the semantic Canvas foreground", () => {
    expect(
      renderLineAndReturnLastStrokeStyle({
        selectedElementIds: ["line"],
        selectedElementId: "line"
      })
    ).toBe("#31322f");
  });

  it("uses the semantic pick candidate color for line picking", () => {
    expect(
      renderLineAndReturnLastStrokeStyle({
        isLinePickActive: true
      })
    ).toBe("#0f766e");
  });

  it("uses the semantic Canvas foreground for selected point markers", () => {
    expect(
      renderPointAndReturnLastPaintStyles({
        selectedElementIds: ["point"],
        selectedElementId: "point"
      })
    ).toEqual({
      fillStyle: "transparent",
      radius: 3.5,
      strokeStyle: "#31322f"
    });
  });

  it("uses the semantic pick candidate color for point picking", () => {
    expect(
      renderPointAndReturnLastPaintStyles({
        selectedElementIds: ["point"],
        selectedElementId: "point",
        isLinePickActive: true
      })
    ).toEqual({
      fillStyle: "#fbfbfa",
      radius: 3.5,
      strokeStyle: "#0f766e"
    });
  });

  it("omits point markers when point display is off", () => {
    const ctx = {
      arc: vi.fn(),
      beginPath: vi.fn(),
      clearRect: vi.fn(),
      fill: vi.fn(),
      fillRect: vi.fn(),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      setLineDash: vi.fn(),
      stroke: vi.fn(),
      set fillStyle(_value: string) {},
      set lineCap(_value: CanvasLineCap) {},
      set lineJoin(_value: CanvasLineJoin) {},
      set lineWidth(_value: number) {},
      set strokeStyle(_value: string) {}
    } as unknown as CanvasRenderingContext2D;
    const elementId = "point";

    renderCanvasGeometry({
      ctx,
      size: { width: 500, height: 400 },
      viewport: { panX: 0, panY: 0, zoom: 1 },
      lines: [],
      arcs: [],
      curves: [],
      offsetLines: [],
      points: [point(elementId, 0, 0)],
      visibleElementIds: new Set([elementId]),
      selectedElementIdSet: new Set(),
      selectedElementId: null,
      showCanvasPoints: false,
      isPointPickActive: false,
      isNumericReferencePickActive: false,
      isLinePickActive: false
    });

    expect(ctx.arc).not.toHaveBeenCalled();
  });

  it("keeps selected points visible when point display is off", () => {
    const ctx = {
      arc: vi.fn(),
      beginPath: vi.fn(),
      clearRect: vi.fn(),
      fill: vi.fn(),
      fillRect: vi.fn(),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      setLineDash: vi.fn(),
      stroke: vi.fn(),
      set fillStyle(_value: string) {},
      set lineCap(_value: CanvasLineCap) {},
      set lineJoin(_value: CanvasLineJoin) {},
      set lineWidth(_value: number) {},
      set strokeStyle(_value: string) {}
    } as unknown as CanvasRenderingContext2D;
    const elementId = "point";

    renderCanvasGeometry({
      ctx,
      size: { width: 500, height: 400 },
      viewport: { panX: 0, panY: 0, zoom: 1 },
      lines: [],
      arcs: [],
      curves: [],
      offsetLines: [],
      points: [point(elementId, 0, 0)],
      visibleElementIds: new Set([elementId]),
      selectedElementIdSet: new Set([elementId]),
      selectedElementId: elementId,
      showCanvasPoints: false,
      isPointPickActive: false,
      isNumericReferencePickActive: false,
      isLinePickActive: false
    });

    expect(ctx.arc).toHaveBeenCalled();
  });
});

it("#2445 paints an authored foreground line after an earlier polyline even with Fill off", () => {
  const back = polyline("Back", point("a", 0, 0), point("b", 20, 0), point("c", 20, 20));
  const front = line("Front", point("d", 0, 3), point("e", 20, 3));
  const { ctx, snapshots } = strokeContext();
  renderCanvasGeometry({
    ctx, size: { width: 100, height: 100 }, viewport: { panX: 0, panY: 0, zoom: 1 },
    lines: [front], arcs: [], curves: [], offsetLines: [], polylines: [back], points: [],
    drawingOrder: { ids: ["Back", "Front"], rankById: new Map([["Back", 0], ["Front", 1]]) },
    effectiveDrawingModifierStrokes: new Map([
      ["Back", { color: { kind: "fixed", hex: "#0000ff" }, style: "solid", widthPx: 1 }],
      ["Front", { color: { kind: "fixed", hex: "#ff0000" }, style: "solid", widthPx: 1 }]
    ]),
    visibleElementIds: new Set(["Back", "Front"]), selectedElementIdSet: new Set(), selectedElementId: null,
    canvasGridSettings: { enabled: false, spacingMm: 10, majorEvery: 5, snapEnabled: false },
    showCanvasFills: false, showCanvasPoints: false, isPointPickActive: false,
    isNumericReferencePickActive: false, isLinePickActive: false
  });
  expect(snapshots.map(call => call.strokeStyle)).toEqual(["#0000ff", "#ff0000"]);
});

it.each([
  [{ kind: "fixed", hex: "#333333" }, "#333333"],
  [{ kind: "autoContrast", foreground: "#F2D8BE" }, "#222222"]
] as const)("paints only the visible label backdrop %j in authored order and shares its transform", (backdrop, expectedColor) => {
  const { ctx } = strokeContext();
  const events: Array<readonly unknown[]> = [];
  let paint: string | CanvasGradient | CanvasPattern = "";
  Object.defineProperty(ctx, "fillStyle", { get: () => paint, set: value => { paint = value; } });
  Object.assign(ctx, {
    fillRect: vi.fn((...args:number[]) => events.push(["rect", paint, ...args])),
    strokeText: vi.fn(),
    fillText: vi.fn((...args:unknown[]) => events.push(["text", paint, ...args])),
    translate: vi.fn((x:number,y:number) => events.push(["translate",x,y])),
    rotate: vi.fn((angle:number) => events.push(["rotate",angle]))
  });
  const text = (id: string, content: string, x: number) => ({
    text: { kind: "text" as const, elementId:id, name:id, text:content,
      anchor:point(`${id}-anchor`,x,20), fontSize:4, angleDeg:90 },
    screen: { x, y:20 }, fontSizePx:4
  });
  const painted = text("label","AB\n日本",10), empty = text("empty","\n",40), clear = text("clear","C",60);
  const styles = effectiveDrawingModifierResolutionById([
    {id:"label",type:"text",activity:"visible",modifierNames:["Backdrop"]},
    {id:"empty",type:"text",activity:"visible",modifierNames:["Backdrop"]},
    {id:"clear",type:"text",activity:"visible",modifierNames:["Backdrop", "Clear"]}
  ], [{name:"Backdrop",background:backdrop},{name:"Clear",background:{kind:"none"}}]);
  const foreground = line("front", point("a",0,0), point("b",20,0));
  const priorStroke = ctx.stroke.bind(ctx);
  ctx.stroke = () => { events.push(["line"]); priorStroke(); };
  renderCanvasGeometry({
    ctx, size: { width:100, height:100 }, viewport: { panX:0, panY:0, zoom:1 },
    lines:[foreground], arcs:[], curves:[], offsetLines:[], points:[],
    texts:[painted,empty,clear],
    drawingOrder:{ ids:["label","front","clear","empty"], rankById:new Map() },
    effectiveDrawingModifierResolutions:styles,
    visibleElementIds:new Set(["label","front","clear","empty"]), selectedElementIdSet:new Set(["label"]),
    selectedElementId:"label", showCanvasFills:false, showCanvasPoints:false,
    isPointPickActive:false, isNumericReferencePickActive:false, isLinePickActive:false,
    canvasGridSettings:{enabled:false,spacingMm:10,majorEvery:5,snapEnabled:false}
  });
  expect(events.filter(event => event[0] === "rect")).toEqual([
    ["rect", LEGACY_CANVAS_THEME.background, 0, 0, 100, 100],
    ["rect", expectedColor, -1, -1, 10, 10.8]
  ]);
  expect(ctx.strokeText).not.toHaveBeenCalledWith("AB", 0, expect.any(Number));
  expect(ctx.strokeText).not.toHaveBeenCalledWith("日本", 0, expect.any(Number));
  expect(ctx.strokeText).toHaveBeenCalledWith("C", 0, expect.any(Number));
  expect(events.slice(1,7)).toEqual([
    ["translate",10,20], ["rotate",-Math.PI/2], ["rect",expectedColor,-1,-1,10,10.8],
    ["text",LEGACY_CANVAS_THEME.foreground,"AB",0,3.2],
    ["text",LEGACY_CANVAS_THEME.foreground,"日本",0,8],
    ["line"]
  ]);
});

it("moves Canvas label paint and backdrop together around a fixed bottom-right anchor", () => {
  const { ctx } = strokeContext();
  const frames: Array<Array<readonly unknown[]>> = [];
  const events: Array<readonly unknown[]> = [];
  Object.assign(ctx, {
    translate: (x: number, y: number) => events.push(["move", x, y]),
    rotate: (angle: number) => events.push(["rotate", angle]),
    fillRect: (...args: number[]) => events.push(["backdrop", ...args]),
    strokeText: vi.fn(),
    fillText: (text: string, x: number, y: number) => events.push(["text", text, x, y])
  });
  const resolutions = effectiveDrawingModifierResolutionById(
    [{ id: "label", type: "text", activity: "visible", modifierNames: ["Solid"] }],
    [{ name: "Solid", background: { kind: "fixed", hex: "#FFFFFF" } }]
  );
  for (const text of ["AB\n日本", "AB\n日本語\n"]) {
    renderCanvasGeometry({
      ctx, size: { width: 100, height: 100 }, viewport: { panX: 0, panY: 0, zoom: 1 },
      lines: [], arcs: [], curves: [], offsetLines: [], points: [],
      texts: [{
        text: { kind: "text", elementId: "label", name: "Label", text, angleDeg: 90,
          anchorPosition: "bottomRight", anchor: point("anchor", 34, 56), fontSize: 4 },
        screen: { x: 34, y: 56 }, fontSizePx: 4
      }],
      drawingOrder: { ids: ["label"], rankById: new Map([["label", 0]]) },
      effectiveDrawingModifierResolutions: resolutions,
      visibleElementIds: new Set(["label"]), selectedElementIdSet: new Set(), selectedElementId: null,
      canvasGridSettings: { enabled: false, spacingMm: 10, majorEvery: 5, snapEnabled: false },
      showCanvasFills: false, showCanvasPoints: false, isPointPickActive: false,
      isNumericReferencePickActive: false, isLinePickActive: false
    });
    frames.push(events.splice(0).slice(1));
  }
  expect(frames[0]).toEqual([
    ["move", 34, 56], ["rotate", -Math.PI / 2], ["move", -8, -8.8],
    ["backdrop", -1, -1, 10, 10.8], ["text", "AB", 0, 3.2], ["text", "日本", 0, 8]
  ]);
  expect(frames[1]!.slice(0, 4)).toEqual([
    ["move", 34, 56], ["rotate", -Math.PI / 2], ["move", -12, -13.6], ["backdrop", -1, -1, 14, 15.6]
  ]);
});
