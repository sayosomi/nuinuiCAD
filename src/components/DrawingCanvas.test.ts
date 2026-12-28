import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement, createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerSourceEditSession } from "../editor/sourceEditSession";
import { dispatchCommand } from "../commands/commands";
import type { SourceEditSession } from "../editor/sourceEditSession";
import { canvasSelectionSnapshot, previewCanvasSelection, cancelCanvasSelectionSession,
  finalizeCanvasSelectionSession } from "../commands/selectionCommands";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { canvasPresentationEligibleElementIds } from "../geometry/canvasDrawingBounds";
import { makeNumericExpression } from "../geometry/numericExpressions";
import {
  moveBezierHandleByDeltaInElements,
  movePointElementByDeltaInElements
} from "../model/elementDragTransforms";
import type { EvaluationEngineState } from "../geometry/useEvaluationEngine";
import { LEGACY_CANVAS_THEME, type CanvasTheme } from "./canvasTheme";
import { sampleElements } from "../test/fixtures/sampleData";
import { initialCadDocumentState } from "../state/cadDocumentStore";
import { DEFAULT_CANVAS_VIEWPORT, useCadDocumentStore, useCadStore } from "../state/useCadStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { DrawingCanvas } from "./DrawingCanvas";
import { DrawingCanvasTestHost } from "./DrawingCanvas.testHost";
import type { CanvasHostAdapter } from "./canvasHostAdapter";
import type { ReferencePickCandidate } from "../model/referencePickCandidates";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import { VSCodeReferencePickOverlay } from "../vscode/VSCodeReferencePickOverlay";
import { worldToScreen } from "./canvasViewport";
import { hitTestCanvasGeometry } from "./DrawingCanvasHitTest";
import { pickModeSessionForTarget } from "../model/pickModeSession";
import {
  abortBenchmarkSample,
  beginBenchmarkSample,
  capturePointerMoveEntry,
  claimPointerMoveEntry,
  drainCompletedBenchmarkSamples
} from "../performance/benchmarkInstrumentation";
import { waitForCurrentDrawAndFrame } from "../performance/benchmarkFrameObserver";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import type {
  CadElement,
  ComputedBezierCurve,
  ComputedLine,
  ComputedPoint
} from "../types/geometry";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";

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

const bezierCurve = (
  elementId: string,
  start: ComputedPoint,
  end: ComputedPoint
): ComputedBezierCurve => ({
  kind: "bezierCurve",
  elementId,
  name: elementId,
  startPointId: start.elementId,
  endPointId: end.elementId,
  intermediatePointIds: [],
  intermediateSlotIds: [],
  segments: [
    {
      startPointId: start.elementId,
      endPointId: end.elementId,
      start,
      control1: { x: start.x + 30, y: start.y },
      control2: { x: end.x - 30, y: end.y },
      end
    }
  ],
  length: 100,
  startTangentAngleDeg: 0,
  endTangentAngleDeg: 180,
  startHandleAngleDeg: 0,
  startHandleLength: 30,
  endHandleAngleDeg: 0,
  endHandleLength: 30
});

const forGroupPickElements = (): CadElement[] => [
  {
    id: "loop", name: "Loop", type: "forGroup", activity: "visible",
    variableName: "i", min: 0, max: 2, step: 1
  },
  {
    id: "loop-point", name: "Loop_point", type: "freePoint", activity: "visible",
    parentGroupId: "loop", x: makeNumericExpression("i * 40"), y: 0
  },
  {
    id: "loop-line", name: "Loop_line", type: "line", activity: "visible",
    parentGroupId: "loop", startPoint: { mode: "reference", pointId: "loop-point" },
    endPoint: { mode: "coordinate", x: makeNumericExpression("i * 40"), y: 20 }
  },
  {
    id: "endpoint-target", name: "Endpoint_target", type: "lineDivisionPoint", activity: "visible",
    parentGroupId: "loop", endpoint: { lineId: "loop-line", endpointKey: "start" },
    placement: { kind: "ratio", value: 0.5 }
  },
  {
    id: "point-target", name: "Point_target", type: "offsetPoint", activity: "visible",
    parentGroupId: "loop", fromPoint: { mode: "reference", pointId: "loop-point" }, dx: 5, dy: 0
  },
  {
    id: "line-target", name: "Line_target", type: "offsetLine", activity: "visible",
    parentGroupId: "loop", baseLineIds: [], offset: 2, side: "right", closed: false
  }
];

const generatedGeometryNameSource = [
  "nui 1",
  "for i in range(min: 0, max: 2, step: 1) {",
  "  line Mark = segment(start: (i * 30 + 10, i * 18 + 12), end: (i * 30 + 22, i * 18 + 12))",
  "}"
].join("\n");

const screenFor = (point: { x: number; y: number }) =>
  worldToScreen(point, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT);

const resetStore = () => {
  useCadDocumentStore.setState(initialCadDocumentState());
  useCadStore.setState({
    elements: sampleElements,
    previewElements: null,
    previewEvaluationLimitIndex: null,
    selectedElementId: sampleElements[0].id,
    selectedElementIds: [sampleElements[0].id],
    selectionAnchorElementId: sampleElements[0].id,
    activePointPickTarget: null,
    activeNumericReferencePickTarget: null,
    activeLinePickTarget: null,
    activePickModeSession: null,
    activeMeasurementInsertTarget: null,
    activePickCursor: null,
    showCanvasPointNames: true,
    showCanvasGeometryNames: false,
    showCanvasPoints: true,
    showCanvasDirectionArrows: false,
    canvasSelectionEligibleElementIds: null,
    canvasViewport: DEFAULT_CANVAS_VIEWPORT,
    past: [],
    future: [],
    currentFilePath: null,
    dirtySinceSave: false
  });
};

const mockCanvasContext = () => ({
  arc: vi.fn(),
  bezierCurveTo: vi.fn(),
  beginPath: vi.fn(),
  clearRect: vi.fn(),
  fill: vi.fn(),
  fillRect: vi.fn(),
  lineTo: vi.fn(),
  moveTo: vi.fn(),
  restore: vi.fn(),
  save: vi.fn(),
  setLineDash: vi.fn(),
  setTransform: vi.fn(),
  stroke: vi.fn()
});

const renderDrawingCanvas = () => {
  const view = render(
    createElement(DrawingCanvasTestHost, {
      evaluation: evaluateElements(useCadStore.getState().elements),
      canvasFocusRef: createRef<HTMLDivElement>(),
      leftPanelDockRef: createRef<HTMLDivElement>()
    })
  );
  const viewport = view.container.querySelector(".canvas-viewport");
  if (!(viewport instanceof HTMLDivElement)) {
    throw new Error("Missing canvas viewport");
  }
  return { ...view, viewport };
};

const renderWithHostAdapter = (
  overrides: Partial<CanvasHostAdapter> = {},
  options: { nativePointerBoundaryFallback?: boolean; container?: HTMLElement } = {}
) => {
  const hostAdapter = createFakeCanvasHostAdapter(overrides);
  const props = {
    evaluation: evaluateElements(hostAdapter.elements),
    canvasFocusRef: createRef<HTMLDivElement>(),
    hostAdapter,
    nativePointerBoundaryFallback: options.nativePointerBoundaryFallback
  };
  const view = render(createElement(DrawingCanvas, props), options.container ? { container: options.container } : undefined);
  const rerenderHostAdapter = (updates: Partial<CanvasHostAdapter>) =>
    view.rerender(createElement(DrawingCanvas, { ...props, hostAdapter: { ...hostAdapter, ...updates } }));
  const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
  if (!viewport) throw new Error("Missing canvas viewport");
  return { ...view, hostAdapter, viewport, rerenderHostAdapter };
};

type CanvasTestBezierHandleRole = "start" | "end" | "intermediateIncoming" | "intermediateOutgoing";

const bezierShiftTestElements = (): CadElement[] => sampleElements.map((element) =>
  element.id === "curve-ac" && element.type === "bezierCurve"
    ? {
        ...element,
        startHandleAngleDeg: 31,
        startHandleLength: 30,
        endHandleAngleDeg: 42,
        endHandleLength: 35,
        intermediatePoints: [{
          id: "mid-b",
          point: { mode: "reference" as const, pointId: "point-b" },
          handleAngleDeg: 67,
          incomingHandleLength: 24,
          outgoingHandleLength: 28
        }]
      }
    : element
);

const bezierHandlePointsFor = (
  evaluation: ReturnType<typeof evaluateElements>,
  role: CanvasTestBezierHandleRole
) => {
  const curve = evaluation.computedGeometry.get("curve-ac");
  if (curve?.kind !== "bezierCurve") throw new Error("Expected a computed Bezier curve");
  if (role === "start") {
    const segment = curve.segments[0];
    if (!segment) throw new Error("Missing start Bezier segment");
    return { anchor: segment.start, control: segment.control1 };
  }
  if (role === "end") {
    const segment = curve.segments.at(-1);
    if (!segment) throw new Error("Missing end Bezier segment");
    return { anchor: segment.end, control: segment.control2 };
  }
  if (role === "intermediateIncoming") {
    const segment = curve.segments[0];
    if (!segment) throw new Error("Missing incoming Bezier segment");
    return { anchor: segment.end, control: segment.control2 };
  }
  const segment = curve.segments[1];
  if (!segment) throw new Error("Missing outgoing Bezier segment");
  return { anchor: segment.start, control: segment.control1 };
};

const normalizedDegrees = (degrees: number) => ((degrees % 360) + 360) % 360;

const bezierControlAngleFor = (
  evaluation: ReturnType<typeof evaluateElements>,
  role: CanvasTestBezierHandleRole
) => {
  const { anchor, control } = bezierHandlePointsFor(evaluation, role);
  return normalizedDegrees(Math.atan2(control.y - anchor.y, control.x - anchor.x) * 180 / Math.PI);
};

const curveElementFrom = (elements: CadElement[]) => {
  const curve = elements.find((element) => element.id === "curve-ac");
  if (!curve || curve.type !== "bezierCurve") throw new Error("Expected a Bezier curve element");
  return curve;
};

const installBezierShiftTestDocument = (elements = bezierShiftTestElements()) => {
  useCadStore.setState({
    elements,
    previewElements: null,
    previewEvaluationLimitIndex: null,
    selectedElementId: "curve-ac",
    selectedElementIds: ["curve-ac"],
    selectionAnchorElementId: "curve-ac",
    past: [],
    future: []
  });
  return elements;
};

const bezierAuthoredHandleAngleFor = (
  curve: Extract<CadElement, { type: "bezierCurve" }>,
  role: CanvasTestBezierHandleRole
) => {
  if (role === "start") return curve.startHandleAngleDeg;
  if (role === "end") return curve.endHandleAngleDeg;
  const intermediate = curve.intermediatePoints[0];
  if (!intermediate) throw new Error("Expected an intermediate Bezier handle");
  return intermediate.handleAngleDeg;
};

const bezierSignedHandleLengthFor = (
  curve: Extract<CadElement, { type: "bezierCurve" }>,
  role: CanvasTestBezierHandleRole
) => {
  if (role === "start") return curve.startHandleLength;
  if (role === "end") return curve.endHandleLength;
  const intermediate = curve.intermediatePoints[0];
  if (!intermediate) throw new Error("Expected an intermediate Bezier handle");
  return role === "intermediateIncoming"
    ? intermediate.incomingHandleLength
    : intermediate.outgoingHandleLength;
};

const bezierHandleStoredAngleOffset = (role: CanvasTestBezierHandleRole) =>
  role === "end" || role === "intermediateIncoming" ? 180 : 0;

const captureBezierMoves = () => {
  const results: CadElement[][] = [];
  const moveBezierHandleByDelta = vi.fn<CanvasHostAdapter["moveBezierHandleByDelta"]>((action) => {
    const nextElements = moveBezierHandleByDeltaInElements(action.baseElements, action.elementId, {
      dx: action.dx,
      dy: action.dy,
      role: action.bezierHandleRole,
      intermediatePointId: action.intermediatePointId,
      angleLocked: action.angleLocked,
      distanceLocked: action.distanceLocked,
      baseEvaluation: action.baseEvaluation
    });
    if (!nextElements) return { status: "rejected" };
    results.push(nextElements);
    return { status: "applied" };
  });
  return { moveBezierHandleByDelta, results };
};

const capturePointMoves = () => {
  const results: CadElement[][] = [];
  const movePointElementByDelta = vi.fn<CanvasHostAdapter["movePointElementByDelta"]>((action) => {
    const nextElements = movePointElementByDeltaInElements(action.baseElements, action.elementId, {
      dx: action.dx,
      dy: action.dy,
      angleLocked: action.angleLocked,
      distanceLocked: action.distanceLocked,
      baseEvaluation: action.baseEvaluation
    });
    if (!nextElements) return { status: "rejected" };
    results.push(nextElements);
    return { status: "applied" };
  });
  return { movePointElementByDelta, results };
};

const activatePointPickModeForTest = () => {
  const target = useCadStore.getState().activePointPickTarget;
  useCadStore.setState({ activePickModeSession: pickModeSessionForTarget("point", target) });
};

const activateNumericReferencePickModeForTest = () => {
  const target = useCadStore.getState().activeNumericReferencePickTarget;
  useCadStore.setState({ activePickModeSession: pickModeSessionForTarget("numeric-reference", target) });
};

const activateLinePickModeForTest = () => {
  const target = useCadStore.getState().activeLinePickTarget;
  useCadStore.setState({ activePickModeSession: pickModeSessionForTarget("line", target) });
};

const createFakeCanvasHostAdapter = (
  overrides: Partial<CanvasHostAdapter> = {}
): CanvasHostAdapter => {
  const elements = useCadStore.getState().elements;
  const defaultPickModeSession = overrides.activePointPickTarget
    ? pickModeSessionForTarget("point", overrides.activePointPickTarget)
    : overrides.activeNumericReferencePickTarget
      ? pickModeSessionForTarget("numeric-reference", overrides.activeNumericReferencePickTarget)
      : overrides.activeLinePickTarget
        ? pickModeSessionForTarget("line", overrides.activeLinePickTarget)
        : null;
  return {
    elements,
    canonicalElements: elements,
    evaluationLimitIndex: undefined,
    compiledDocumentRevision: 0,
    canvasTheme: LEGACY_CANVAS_THEME,


    moduleSemanticContext: {},
    selectedElementId: useCadStore.getState().selectedElementId,
    selectedElementIds: useCadStore.getState().selectedElementIds,
    canvasViewport: DEFAULT_CANVAS_VIEWPORT,
    showCanvasPointNames: true,
    showCanvasGeometryNames: false,
    showCanvasPoints: true,
    activePointPickTarget: null,
    activeNumericReferencePickTarget: null,
    activeLinePickTarget: null,
    activePickModeSession: defaultPickModeSession,
    flushSourceEditorOnCanvasPointerDown: vi.fn<CanvasHostAdapter["flushSourceEditorOnCanvasPointerDown"]>(() => "clean"),
    setCommandErrorMessage: vi.fn(),
    focusSourceEditor: vi.fn(),
    getCurrentCanonicalDocument: () => ({
      elements,
      sourceRevision: 0,
      compiledDocumentRevision: 0,
      sourceText: "",
      docText: ""
    }),
    panCanvasViewport: vi.fn(),
    zoomCanvasViewportAt: vi.fn(),
    selectElement: vi.fn(),
    getCanvasSelectionSnapshot: () => ({
      selectedElementId: useCadUiStore.getState().selectedElementId,
      selectedElementIds: [...useCadUiStore.getState().selectedElementIds],
      selectionAnchorElementId: useCadUiStore.getState().selectionAnchorElementId
    }),
    previewCanvasSelection: vi.fn(),
    cancelCanvasSelectionSession: vi.fn(),
    finalizeCanvasSelectionSession: vi.fn(),
    commitCanvasRectangleSelection: vi.fn(),
    movePointElementByDelta: vi.fn(),
    moveBezierHandleByDelta: vi.fn(),
    clearCanvasSelection: vi.fn(),
    applyPickedNumericReference: vi.fn(),
    applyNumericExpressionReference: vi.fn(),
    applyPickedLine: vi.fn(),
    applyPickedPoint: vi.fn(),
    toggleCanvasPointNames: vi.fn(),
    toggleCanvasGeometryNames: vi.fn(),
    toggleCanvasPoints: vi.fn(),
    resolveImageSourceUrl: (sourcePath) => sourcePath,
    ...overrides
  };
};

const renderSourceBackedCanvas = ({
  source,
  showCanvasGeometryNames = true,
  hiddenLayerIds = new Set<string>(),
  canvasViewport = DEFAULT_CANVAS_VIEWPORT,
  showCanvasDraggableTargets = false,
  canvasTheme
}: {
  source: string;
  showCanvasGeometryNames?: boolean;
  hiddenLayerIds?: ReadonlySet<string>;
  canvasViewport?: CanvasHostAdapter["canvasViewport"];
  showCanvasDraggableTargets?: boolean;
  canvasTheme?: CanvasTheme;
}) => {
  const compiled = compileFreshCanonicalText(source);
  if (!compiled.doc.document) {
    throw new Error(`Expected valid nui 1 source; status=${compiled.status}; diagnostics=${JSON.stringify(compiled.currentCompiled.diagnostics)}`);
  }
  const elements = compiled.doc.document.elements;
  const evaluation = evaluateElements(elements, buildEvaluationOptions({
    compiledDocument: compiled.doc,
    evaluationLimitIndex: undefined
  }));
  const projected=projectCanvasLayerPresentation({compiledDocument:compiled.doc,elements,evaluation});
  const hiddenIds=new Set(projected.layers.filter(row=>hiddenLayerIds.has("layer:"+row.name)||hiddenLayerIds.has(row.id)).map(row=>row.id));
  const hostAdapter = createFakeCanvasHostAdapter({
    elements,
    canonicalElements: elements,
    compiledDocument: compiled.currentCompiled,
    ...(canvasTheme ? { canvasTheme } : {}),
    selectedElementId: null,
    selectedElementIds: [],
    canvasViewport,
    showCanvasGeometryNames,
    showCanvasDraggableTargets,
    draggableSourceProof: showCanvasDraggableTargets ? () => true : undefined,
    canvasLayerPresentation: {...projected,hiddenLayerIds:hiddenIds}
  });
  const props = { evaluation, canvasFocusRef: createRef<HTMLDivElement>(), hostAdapter };
  const view = render(createElement(DrawingCanvas, props));
  return {
    ...view, compiled, elements, evaluation, hostAdapter,
    rerenderTheme: (theme: CanvasTheme) => view.rerender(createElement(DrawingCanvas, { ...props, hostAdapter: { ...hostAdapter, canvasTheme: theme } }))
  };
};

const referenceEvaluationState = (revision: number): EvaluationEngineState => ({
  evaluation: evaluateElements(useCadStore.getState().elements),
  evaluationRevision: revision,
  evaluationRequestRevision: revision,
  mode: "reference",
  source: "reference",
  status: "idle",
  rustEligible: false,
  isStale: false,
  error: null
});

const dragPoint = (
  viewport: HTMLElement,
  {
    fromX,
    fromY,
    toX,
    toY,
    pointerId = 1,
    altKey = false
  }: {
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    pointerId?: number;
    altKey?: boolean;
  }
) => {
  fireEvent.pointerDown(viewport, {
    button: 0,
    buttons: 1,
    clientX: fromX,
    clientY: fromY,
    pointerId,
    altKey
  });
  fireEvent.pointerMove(viewport, {
    buttons: 1,
    clientX: toX,
    clientY: toY,
    pointerId
  });
  fireEvent.pointerUp(viewport, {
    buttons: 0,
    clientX: toX,
    clientY: toY,
    pointerId
  });
};

beforeEach(() => {
  resetStore();

  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    value: 500
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    value: 400
  });
  HTMLElement.prototype.getBoundingClientRect = vi.fn(() => ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 500,
    bottom: 400,
    width: 500,
    height: 400,
    toJSON: () => ({})
  }));
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => true);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    mockCanvasContext() as unknown as CanvasRenderingContext2D
  );

  class ResizeObserverMock {
    private callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }

    observe(target: Element) {
      this.callback([{ target } as ResizeObserverEntry], this);
    }

    disconnect() {
      return undefined;
    }

    unobserve() {
      return undefined;
    }
  }

  vi.stubGlobal("ResizeObserver", ResizeObserverMock);
});

describe("DrawingCanvas rendering", () => {
  it("#2445 selects the authored foreground line over the earlier filled path", async () => {
    const priorPath2D = globalThis.Path2D;
    const screen = screenFor({ x: 20, y: 20 });
    const ctx = { ...mockCanvasContext(), isPointInPath: vi.fn(() => true), globalAlpha: 1 };
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    vi.stubGlobal("Path2D", class {
      moveTo = vi.fn();
      lineTo = vi.fn();
    });
    try {
      const source = [
        "nui 1", "style Blue {", "  width: 0px,", "  fill: #0000ff,", "}",
        "line Back [Blue] = polyline(points: [(0,0), (40,0), (40,40), (0,40)], closed: true)",
        "line Front = segment(start: (5,20), end: (35,20))"
      ].join("\n");
      const view = renderSourceBackedCanvas({ source, showCanvasGeometryNames: false });
      const viewport = view.container.querySelector(".canvas-viewport")!;
      fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: screen.x, clientY: screen.y, pointerId: 2445 });
      fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: screen.x, clientY: screen.y, pointerId: 2445 });
      const choices = await view.findAllByRole("option");
      expect(choices.map(choice => choice.querySelector("strong")?.textContent)).toEqual(["Front", "Back"]);
      expect(choices[0]).toHaveAttribute("aria-selected", "true");
      expect(ctx.isPointInPath).toHaveBeenCalled();
    } finally {
      vi.stubGlobal("Path2D", priorPath2D);
    }
  });

  it.each([false, true])("#2404 selects only ordinary filled interiors and preserves rectangle and modal behavior (draggable=%s)", async (showCanvasDraggableTargets) => {
    const point = screenFor({x: 20, y: 20});
    const isPointInPath = vi.fn((_path: unknown, x: number, y: number, rule: string) =>
      x === point.x && y === point.y && rule === "nonzero");
    const ctx = { ...mockCanvasContext(), isPointInPath, globalAlpha: 1 };
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    vi.stubGlobal("Path2D", class {
      moveTo = vi.fn();
      lineTo = vi.fn();
    });
    try {
      const source = ["nui 1", "style Paint {", "  width: 0px,", "  fill: #123456,", "}",
        "line Box [Paint] = polyline(points: [(0, 0), (40, 0), (40, 40), (0, 40)], closed: true)"].join("\n");
      const view = renderSourceBackedCanvas({ source, showCanvasGeometryNames: false, showCanvasDraggableTargets });
      const viewport = view.container.querySelector(".canvas-viewport")!;
      const id = view.elements.find(element => element.name === "Box")!.id;
      const click = (pointerId: number) => {
        fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: point.x, clientY: point.y, pointerId });
        fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: point.x, clientY: point.y, pointerId });
      };
      const originalSource = useCadDocumentStore.getState().sourceText;
      click(118);
      await waitFor(() => expect(view.hostAdapter.selectElement).toHaveBeenCalledWith(id, "replace"));
      expect(isPointInPath).toHaveBeenCalled();
      expect(ctx.fill).toHaveBeenCalledWith("nonzero");
      vi.mocked(view.hostAdapter.selectElement).mockClear();
      dragPoint(viewport as HTMLElement, { fromX: point.x, fromY: point.y, toX: point.x + 35,
        toY: point.y + 35, pointerId: 121 });
      await waitFor(() => expect(view.hostAdapter.commitCanvasRectangleSelection).toHaveBeenCalled());
      expect(view.hostAdapter.selectElement).not.toHaveBeenCalled();
      const coordinate = vi.fn();
      vi.mocked(view.hostAdapter.selectElement).mockClear();
      isPointInPath.mockClear();
      view.rerender(createElement(DrawingCanvas, {
        evaluation: view.evaluation,
        canvasFocusRef: createRef<HTMLDivElement>(),
        hostAdapter: { ...view.hostAdapter, canvasModalMode: "coordinate-point-creation",
          createCoordinatePointAtPointer: coordinate }
      }));
      click(119);
      await waitFor(() => expect(coordinate).toHaveBeenCalled());
      expect(view.hostAdapter.selectElement).not.toHaveBeenCalled();
      expect(isPointInPath).not.toHaveBeenCalled();
      view.rerender(createElement(DrawingCanvas, {
        evaluation: view.evaluation,
        canvasFocusRef: createRef<HTMLDivElement>(),
        hostAdapter: { ...view.hostAdapter, showCanvasFills: false }
      }));
      click(120);
      await waitFor(() => expect(view.hostAdapter.clearCanvasSelection).toHaveBeenCalled());
      expect(isPointInPath).not.toHaveBeenCalled();
      expect(view.hostAdapter.selectElement).not.toHaveBeenCalled();
      expect(useCadDocumentStore.getState().sourceText).toBe(originalSource);
      view.unmount();
    } finally {
      vi.stubGlobal("Path2D", undefined);
    }
  });
  it.each([true, false])("#2401 a fill-only interior never competes with a co-located Bezier handle (fills=%s)", (showCanvasFills) => {
    const source = [
      "nui 1", "style Paint {", "  fill: #325578,", "}",
      "line Box [Paint] = polyline(points: [(0, 0), (40, 0), (40, 40), (0, 40)], closed: true)",
      "curve Bend = bezier(start: (-20,10), end: (-20,30), startAngle: 0, startLength: 40, endAngle: 0, endLength: 10)"
    ].join("\n");
    const location = screenFor({ x: 20, y: 10 });
    const ctx = { ...mockCanvasContext(), globalAlpha: 1,
      isPointInPath: vi.fn((_path: unknown, x: number, y: number) => x === location.x && y === location.y) };
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    const path = globalThis.Path2D;
    vi.stubGlobal("Path2D", class { moveTo = vi.fn(); lineTo = vi.fn(); });
    try {
      const view = renderSourceBackedCanvas({ source, showCanvasDraggableTargets: true, showCanvasGeometryNames: false });
      const bend = view.elements.find(element => element.name === "Bend")!;
      const move = vi.fn<CanvasHostAdapter["moveBezierHandleByDelta"]>(() => ({ status: "applied" }));
      view.rerender(createElement(DrawingCanvas, { evaluation: view.evaluation, canvasFocusRef: createRef<HTMLDivElement>(),
        hostAdapter: { ...view.hostAdapter, showCanvasFills, moveBezierHandleByDelta: move,
          getCurrentCanonicalDocument: () => ({
            elements: view.elements, sourceText: source, docText: source, sourceRevision: 1, compiledDocumentRevision: 0
          }) } }));
      const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
      expect(viewport.querySelector(`[data-draggable-handle="${bend.id}:start"] circle`)).toHaveAttribute("cx", String(location.x));
      dragPoint(viewport, { fromX: location.x, fromY: location.y, toX: location.x + 15, toY: location.y, pointerId: 2401 });
      expect(viewport.querySelector('[role="listbox"]')).toBeNull();
      expect(move).toHaveBeenCalledWith(expect.objectContaining({ elementId: bend.id, bezierHandleRole: "start", commitMode: "commit" }));
      expect(view.hostAdapter.commitCanvasRectangleSelection).not.toHaveBeenCalled();
      view.unmount();
    } finally {
      vi.stubGlobal("Path2D", path);
    }
  });

  it.each([false, true])("#2404 filled overlap keeps copy reference on real outlines only (draggable=%s)", async (showCanvasDraggableTargets) => {
    const source = ["nui 1", "style Paint {", "  fill: #325578,", "}",
      "line Back [Paint] = polyline(points: [(0, 0), (40, 0), (40, 40), (0, 40)], closed: true)",
      "line Front [Paint] = polyline(points: [(15, 10), (55, 10), (55, 50), (15, 50)], closed: true)"].join("\n");
    const result = compileFreshCanonicalText(source);
    if (result.status === "fatal") throw new Error(JSON.stringify(result.diagnostics));
    const elements = result.doc.document.elements;
    const evaluation = evaluateElements(elements, buildEvaluationOptions({
      compiledDocument: result.doc, evaluationLimitIndex: result.doc.document.evaluationLimitIndex
    }));
    const front = elements.find(e => e.name === "Front")!.id;
    const inside = screenFor({ x: 28, y: 18 });
    const outline = screenFor({ x: 15, y: 10 });
    class TestPath {
      moveTo = vi.fn();
      lineTo = vi.fn();
    }
    const ctx = { ...mockCanvasContext(), globalAlpha: 1,
      isPointInPath: vi.fn((_path: TestPath, x: number, y: number) => (
        (x === inside.x && y === inside.y) || (x === outline.x && y === outline.y)
      ))
    };
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    const prior = globalThis.Path2D;
    vi.stubGlobal("Path2D", TestPath);
    try {
      const canvasFocusRef = createRef<HTMLDivElement>();
      const observeAnchor = vi.fn();
      const defaults = createFakeCanvasHostAdapter({
        elements, canonicalElements: elements, compiledDocument: result.currentCompiled,
        showCanvasGeometryNames: false, showCanvasDraggableTargets,
        draggableSourceProof: showCanvasDraggableTargets ? () => true : undefined,
        getCanvasSelectionSnapshot: canvasSelectionSnapshot,
        previewCanvasSelection: (before, elementId, mode) => previewCanvasSelection(before, elementId, mode, elements),
        cancelCanvasSelectionSession: (before, eligibility) => cancelCanvasSelectionSession(before, elements, eligibility),
        finalizeCanvasSelectionSession,
        publishCanvasReferenceCopyReady: vi.fn(),
        renderHostDrawingOverlay: (_size, context) => {
          if (context?.referenceCopyAnchorFor) observeAnchor(context.referenceCopyAnchorFor(front));
          return null;
        }
      });
      const StatefulCanvas = ({ copy }: { copy: boolean }) => {
        const selectedElementId = useCadUiStore(state => state.selectedElementId);
        const selectedElementIds = useCadUiStore(state => state.selectedElementIds);
        return createElement(DrawingCanvas, { evaluation, canvasFocusRef, hostAdapter: {
          ...defaults, selectedElementId, selectedElementIds, canvasReferenceCopyPopupOpen: copy
        } });
      };
      const view = render(createElement(StatefulCanvas, { copy: false }));
      const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
      fireEvent.pointerMove(viewport, { clientX: inside.x, clientY: inside.y });
      await waitFor(() => expect(viewport.querySelector(".canvas-hover-identity-candidate-menu")).toBeInTheDocument());
      const chooseFront = (screen: {x: number; y: number}, pointerId: number) => {
        fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: screen.x, clientY: screen.y, pointerId });
        fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: screen.x, clientY: screen.y, pointerId });
        const option = viewport.querySelector<HTMLButtonElement>(`[id="canvas-overlap-candidate-${front}"]`);
        expect(option).toBeInTheDocument();
        fireEvent.click(option!);
      };
      chooseFront(inside, 222);
      expect(useCadUiStore.getState().selectedElementId).toBe(front);
      view.rerender(createElement(StatefulCanvas, { copy: true }));
      expect(observeAnchor).toHaveBeenLastCalledWith(screenFor({ x: 35, y: 30 }));
      expect(observeAnchor).not.toHaveBeenCalledWith(inside);
      view.rerender(createElement(StatefulCanvas, { copy: false }));
      chooseFront(outline, 223);
      view.rerender(createElement(StatefulCanvas, { copy: true }));
      expect(observeAnchor).toHaveBeenLastCalledWith(outline);
      view.unmount();
    } finally {
      vi.stubGlobal("Path2D", prior);
    }
  });

  it("keeps Reference Pick popup and Canvas wheel ownership distinct at the mounted host boundary", () => {
    const candidate: ReferencePickCandidate = {
      elementId: "point-owner",
      actualGeometryInterface: "point",
      options: ["A", "B"].map((name) => ({
        kind: "point" as const,
        label: name,
        anchor: { mode: "reference" as const, pointId: "point-owner" },
        point: { kind: "point" as const, elementId: "point-owner", name, x: 0, y: 0 },
        reference: { base: name }
      }))
    };
    const candidates = [candidate];
    const callbacks = {
      onHover: vi.fn(),
      onSelect: vi.fn(),
      onConfirm: vi.fn(),
      onCancel: vi.fn()
    };
    const session = {
      request: { requestId: 1559, documentUri: "file:///pick.nui", documentVersion: 1 },
      target: { expectedGeometryInterface: "point", role: "geometry", multiplicity: "single" },
      candidates,
      draft: {
        expectedGeometryInterface: "point",
        role: "geometry",
        multiplicity: "single",
        hover: null,
        draftReferences: [],
        occurrenceDraft: { rows: [], nextNewRow: 0 },
        numericProperty: null,
        status: "active"
      }
    } as never;
    const canvasFocusRef = createRef<HTMLDivElement>();
    const evaluation = emptyEvaluationResult([]);
    const zoomCanvasViewportAt = vi.fn();
    const hostAdapter = createFakeCanvasHostAdapter({
      elements: [],
      canonicalElements: [],
      zoomCanvasViewportAt,
      renderHostDrawingOverlay: (viewportSize) => createElement(VSCodeReferencePickOverlay, {
        canvasFocusRef,
        viewportSize,
        canvasViewport: DEFAULT_CANVAS_VIEWPORT,
        canvasTheme: LEGACY_CANVAS_THEME,
        elements: [],
        evaluation,


        session,
        onHover: callbacks.onHover,
        onSelect: callbacks.onSelect,
        onConfirm: callbacks.onConfirm,
        onCancel: callbacks.onCancel
      })
    });
    const view = render(createElement(DrawingCanvas, {
      evaluation,
      canvasFocusRef,
      hostAdapter
    }));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    if (!viewport) throw new Error("Missing mounted Canvas viewport");
    fireEvent.pointerDown(viewport, { button: 0, clientX: 250, clientY: 200 });
    const options = () => screen.getAllByRole("option");
    expect(options()).toHaveLength(2);

    const innerWheel = new WheelEvent("wheel", { deltaY: 24, deltaMode: 0, cancelable: true, bubbles: true });
    act(() => options()[0]!.dispatchEvent(innerWheel));
    expect(innerWheel.defaultPrevented).toBe(true);
    expect(options()[1]).toHaveAttribute("aria-selected", "true");
    expect(zoomCanvasViewportAt).not.toHaveBeenCalled();
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    expect(callbacks.onConfirm).not.toHaveBeenCalled();

    const outsideWheel = new WheelEvent("wheel", { deltaY: 24, deltaMode: 0, cancelable: true, bubbles: true });
    act(() => viewport.dispatchEvent(outsideWheel));
    expect(zoomCanvasViewportAt).toHaveBeenCalledTimes(1);
    expect(options()[1]).toHaveAttribute("aria-selected", "true");
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    expect(callbacks.onConfirm).not.toHaveBeenCalled();
    view.unmount();
  });

  it("routes one ordinary primary click to coordinate-point creation without selection or drag", () => {
    const createCoordinatePointAtPointer = vi.fn();
    const selectElement = vi.fn();
    const movePointElementByDelta = vi.fn();
    const { viewport } = renderWithHostAdapter({
      canvasModalMode: "coordinate-point-creation",
      createCoordinatePointAtPointer,
      selectElement,
      movePointElementByDelta
    });

    expect(viewport).toHaveClass("is-coordinate-point-creation");

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 250, clientY: 200, pointerId: 41 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 250, clientY: 200, pointerId: 41 });

    expect(createCoordinatePointAtPointer).toHaveBeenCalledTimes(1);
    expect(createCoordinatePointAtPointer).toHaveBeenCalledWith(expect.objectContaining({ x: 0, y: 0 }));
    expect(selectElement).not.toHaveBeenCalled();
    expect(movePointElementByDelta).not.toHaveBeenCalled();
  });

  it("publishes the raw coordinate while snapping the created point independently", () => {
    const createCoordinatePointAtPointer = vi.fn();
    const publishCanvasPointerPosition = vi.fn();
    const { viewport } = renderWithHostAdapter({
      canvasGridSettings: { enabled: false, spacingMm: 10, majorEvery: 99, snapEnabled: true },
      canvasModalMode: "coordinate-point-creation",
      createCoordinatePointAtPointer,
      publishCanvasPointerPosition
    });
    const pointer = screenFor({ x: 14, y: -16 });

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: pointer.x, clientY: pointer.y, pointerId: 44 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: pointer.x, clientY: pointer.y, pointerId: 44 });

    expect(publishCanvasPointerPosition).toHaveBeenCalledWith({ x: 14, y: -16 });
    expect(createCoordinatePointAtPointer).toHaveBeenCalledWith({ x: 10, y: -20 });
  });

  it("keeps middle-button and Space-primary navigation available during coordinate-point creation", () => {
    const createCoordinatePointAtPointer = vi.fn();
    const panCanvasViewport = vi.fn();
    const { viewport } = renderWithHostAdapter({
      canvasModalMode: "coordinate-point-creation",
      createCoordinatePointAtPointer,
      panCanvasViewport,
      spacePrimaryPanEnabled: true
    });

    fireEvent.pointerDown(viewport, { button: 1, buttons: 4, clientX: 250, clientY: 200, pointerId: 42 });
    fireEvent.pointerMove(viewport, { buttons: 4, clientX: 270, clientY: 210, pointerId: 42 });
    fireEvent.pointerUp(viewport, { button: 1, buttons: 0, clientX: 270, clientY: 210, pointerId: 42 });
    viewport.focus();
    fireEvent.keyDown(viewport, { key: " " });
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 250, clientY: 200, pointerId: 43 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 270, clientY: 210, pointerId: 43 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 270, clientY: 210, pointerId: 43 });
    fireEvent.keyUp(viewport, { key: " " });

    expect(panCanvasViewport).toHaveBeenCalledWith(20, 10);
    expect(createCoordinatePointAtPointer).not.toHaveBeenCalled();
  });

  it("uses Space-primary pan instead of a selected point drag", () => {
    const panCanvasViewport = vi.fn();
    const movePointElementByDelta = vi.fn();
    const { viewport } = renderWithHostAdapter({
      panCanvasViewport,
      movePointElementByDelta,
      spacePrimaryPanEnabled: true
    });

    viewport.focus();
    fireEvent.keyDown(viewport, { key: " " });
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 300, clientY: 250, pointerId: 31 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 320, clientY: 260, pointerId: 31 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 320, clientY: 260, pointerId: 31 });
    fireEvent.keyUp(viewport, { key: " " });

    expect(panCanvasViewport).toHaveBeenCalledWith(20, 10);
    expect(movePointElementByDelta).not.toHaveBeenCalled();
  });

  it("uses Space-primary pan instead of a selected Bezier-handle drag", () => {
    useCadStore.setState({ selectedElementId: "curve-ac", selectedElementIds: ["curve-ac"] });
    const panCanvasViewport = vi.fn();
    const moveBezierHandleByDelta = vi.fn();
    const { viewport } = renderWithHostAdapter({
      panCanvasViewport,
      moveBezierHandleByDelta,
      spacePrimaryPanEnabled: true
    });

    viewport.focus();
    fireEvent.keyDown(viewport, { key: " " });
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 345, clientY: 250, pointerId: 32 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 365, clientY: 260, pointerId: 32 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 365, clientY: 260, pointerId: 32 });
    fireEvent.keyUp(viewport, { key: " " });

    expect(panCanvasViewport).toHaveBeenCalledWith(20, 10);
    expect(moveBezierHandleByDelta).not.toHaveBeenCalled();
  });

  it("uses Space-primary pan instead of active Pick Mode selection", () => {
    const applyPickedPoint = vi.fn();
    const dispatchCanvasPickCommand = vi.fn();
    const panCanvasViewport = vi.fn();
    const { viewport } = renderWithHostAdapter({
      activePointPickTarget: { elementId: "line-ab", parameterKey: "startPoint" },
      applyPickedPoint,
      dispatchCanvasPickCommand,
      panCanvasViewport,
      spacePrimaryPanEnabled: true
    });

    viewport.focus();
    fireEvent.keyDown(viewport, { key: " " });
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 300, clientY: 250, pointerId: 33 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 320, clientY: 260, pointerId: 33 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 320, clientY: 260, pointerId: 33 });
    fireEvent.keyUp(viewport, { key: " " });

    expect(panCanvasViewport).toHaveBeenCalledWith(20, 10);
    expect(applyPickedPoint).not.toHaveBeenCalled();
    expect(dispatchCanvasPickCommand.mock.calls.some(([commandId]) => commandId === "applySelectedPickCandidate")).toBe(false);
  });

  it("keeps production Canvas Space-primary pan through the native pointer fallback", async () => {
    const panCanvasViewport = vi.fn();
    const selectElement = vi.fn();
    const commitCanvasRectangleSelection = vi.fn();
    const movePointElementByDelta = vi.fn();
    const moveBezierHandleByDelta = vi.fn();
    const dispatchCanvasPickCommand = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const blockReactPointerBoundary = (event: Event) => event.stopImmediatePropagation();
    const pointerEvents = ["pointerdown", "pointermove", "pointerup", "pointercancel", "lostpointercapture"];
    pointerEvents.forEach((eventName) => container.addEventListener(eventName, blockReactPointerBoundary));

    try {
      const { hostAdapter, viewport } = renderWithHostAdapter({
        activePointPickTarget: { elementId: "line-ab", parameterKey: "startPoint" },
        panCanvasViewport,
        selectElement,
        commitCanvasRectangleSelection,
        movePointElementByDelta,
        moveBezierHandleByDelta,
        dispatchCanvasPickCommand,
        spacePrimaryPanEnabled: true
      }, { nativePointerBoundaryFallback: true, container });
      const geometry = container.querySelector<SVGCircleElement>(".overlay-draggable-point");
      if (!geometry) throw new Error("Missing rendered Canvas geometry");

      viewport.focus();
      fireEvent.keyDown(viewport, { key: " " });
      await act(async () => {
        fireEvent.pointerDown(geometry, {
          button: 0,
          buttons: 1,
          clientX: 300,
          clientY: 250,
          pointerId: 35
        });
        await Promise.resolve();
      });
      await act(async () => {
        fireEvent.pointerMove(geometry, {
          buttons: 1,
          clientX: 320,
          clientY: 260,
          pointerId: 35
        });
        await Promise.resolve();
      });
      await act(async () => {
        fireEvent.pointerUp(geometry, {
          button: 0,
          buttons: 0,
          clientX: 320,
          clientY: 260,
          pointerId: 35
        });
        await Promise.resolve();
      });
      fireEvent.keyUp(viewport, { key: " " });

      expect(panCanvasViewport).toHaveBeenCalledWith(20, 10);
      expect(selectElement).not.toHaveBeenCalled();
      expect(commitCanvasRectangleSelection).not.toHaveBeenCalled();
      expect(movePointElementByDelta).not.toHaveBeenCalled();
      expect(moveBezierHandleByDelta).not.toHaveBeenCalled();
      expect(dispatchCanvasPickCommand.mock.calls.some(([commandId]) => commandId === "applySelectedPickCandidate")).toBe(false);
      expect(hostAdapter.flushSourceEditorOnCanvasPointerDown).not.toHaveBeenCalled();

      const panCallCountAfterFallback = panCanvasViewport.mock.calls.length;
      await act(async () => {
        fireEvent.pointerDown(viewport, {
          button: 0,
          buttons: 1,
          clientX: 300,
          clientY: 250,
          pointerId: 36
        });
        fireEvent.pointerMove(viewport, {
          buttons: 1,
          clientX: 320,
          clientY: 260,
          pointerId: 36
        });
        fireEvent.pointerUp(viewport, {
          button: 0,
          buttons: 0,
          clientX: 320,
          clientY: 260,
          pointerId: 36
        });
        await Promise.resolve();
      });
      expect(panCanvasViewport).toHaveBeenCalledTimes(panCallCountAfterFallback);
    } finally {
      pointerEvents.forEach((eventName) => container.removeEventListener(eventName, blockReactPointerBoundary));
      container.remove();
    }
  });

  it("does not re-arm a consumed Pick apply on repeated Space keydown", () => {
    const dispatchCanvasPickCommand = vi.fn();
    const panCanvasViewport = vi.fn();
    const { viewport } = renderWithHostAdapter({
      activePointPickTarget: { elementId: "line-ab", parameterKey: "startPoint" },
      dispatchCanvasPickCommand,
      panCanvasViewport,
      spacePrimaryPanEnabled: true
    });

    viewport.focus();
    fireEvent.keyDown(viewport, { key: " " });
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 300, clientY: 250, pointerId: 34 });
    fireEvent.keyDown(viewport, { key: " ", repeat: true });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 320, clientY: 260, pointerId: 34 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 320, clientY: 260, pointerId: 34 });
    fireEvent.keyUp(viewport, { key: " " });

    expect(panCanvasViewport).toHaveBeenCalledWith(20, 10);
    expect(dispatchCanvasPickCommand.mock.calls.some(([commandId]) => commandId === "applySelectedPickCandidate")).toBe(false);
  });

  it("clears deferred Pick apply when Pick Mode finishes while Space is held", () => {
    const dispatchCanvasPickCommand = vi.fn();
    const { viewport } = renderWithHostAdapter({
      activePointPickTarget: { elementId: "line-ab", parameterKey: "startPoint" },
      dispatchCanvasPickCommand,
      spacePrimaryPanEnabled: true
    });

    viewport.focus();
    fireEvent.keyDown(viewport, { key: " " });
    fireEvent.keyDown(viewport, { key: "Enter" });
    fireEvent.keyUp(viewport, { key: " " });

    expect(dispatchCanvasPickCommand).toHaveBeenCalledWith("finishPickMode");
    expect(dispatchCanvasPickCommand.mock.calls.some(([commandId]) => commandId === "applySelectedPickCandidate")).toBe(false);
  });

  it("clears deferred Pick apply when Pick Mode is canceled while Space is held", () => {
    const dispatchCanvasPickCommand = vi.fn();
    const cancelCanvasPickOperation = vi.fn();
    const { viewport } = renderWithHostAdapter({
      activePointPickTarget: { elementId: "line-ab", parameterKey: "startPoint" },
      cancelCanvasPickOperation,
      dispatchCanvasPickCommand,
      spacePrimaryPanEnabled: true
    });

    viewport.focus();
    fireEvent.keyDown(viewport, { key: " " });
    fireEvent.keyDown(viewport, { key: "Escape" });
    fireEvent.keyUp(viewport, { key: " " });

    expect(cancelCanvasPickOperation).toHaveBeenCalledOnce();
    expect(dispatchCanvasPickCommand.mock.calls.some(([commandId]) => commandId === "applySelectedPickCandidate")).toBe(false);
  });

  it("applies a focused Canvas Space Pick on keyup when no pan begins", () => {
    const dispatchCanvasPickCommand = vi.fn();
    const { viewport } = renderWithHostAdapter({
      activePointPickTarget: { elementId: "line-ab", parameterKey: "startPoint" },
      dispatchCanvasPickCommand,
      spacePrimaryPanEnabled: true
    });

    viewport.focus();
    fireEvent.keyDown(viewport, { key: " " });
    expect(dispatchCanvasPickCommand).not.toHaveBeenCalled();
    fireEvent.keyUp(viewport, { key: " " });

    expect(dispatchCanvasPickCommand.mock.calls[0]?.[0]).toBe("applySelectedPickCandidate");
  });

  it("clears a pending Canvas Space Pick when viewport focus is lost", () => {
    const dispatchCanvasPickCommand = vi.fn();
    const { viewport } = renderWithHostAdapter({
      activePointPickTarget: { elementId: "line-ab", parameterKey: "startPoint" },
      dispatchCanvasPickCommand,
      spacePrimaryPanEnabled: true
    });

    viewport.focus();
    fireEvent.keyDown(viewport, { key: " " });
    fireEvent.blur(viewport);
    fireEvent.keyUp(viewport, { key: " " });
    expect(dispatchCanvasPickCommand).not.toHaveBeenCalled();

    viewport.focus();
    fireEvent.keyDown(viewport, { key: " " });
    fireEvent.keyUp(viewport, { key: " " });
    expect(dispatchCanvasPickCommand.mock.calls[0]?.[0]).toBe("applySelectedPickCandidate");
  });

  it("does not publish stale Canvas presentation eligibility", async () => {
    const hostAdapter = createFakeCanvasHostAdapter({ compiledDocumentRevision: 1 });
    const evaluation = evaluateElements(hostAdapter.elements);
    const staleEvaluationState: EvaluationEngineState = {
      evaluation,
      evaluationRevision: 0,
      evaluationRequestRevision: 0,
      mode: "reference",
      source: "reference",
      status: "idle",
      rustEligible: false,
      isStale: false,
      error: null
    };
    const view = render(createElement(DrawingCanvas, {
      evaluation,
      evaluationState: staleEvaluationState,
      canvasFocusRef: createRef<HTMLDivElement>(),
      hostAdapter
    }));

    expect(useCadUiStore.getState().canvasSelectionEligibleElementIds).toBeNull();

    await act(async () => {
      view.rerender(createElement(DrawingCanvas, {
        evaluation,
        evaluationState: { ...staleEvaluationState, evaluationRevision: 1, evaluationRequestRevision: 1 },
        canvasFocusRef: createRef<HTMLDivElement>(),
        hostAdapter
      }));
    });

    expect(useCadUiStore.getState().canvasSelectionEligibleElementIds).toEqual(
      canvasPresentationEligibleElementIds({
        elements: hostAdapter.elements,
        evaluation,


        showCanvasPoints: true
      })
    );
  });

  it("classifies context-menu hits through the existing hit-test without selecting or suppressing the native menu", () => {
    const publishCanvasContextMenu = vi.fn();
    const publishCanvasPointerPosition = vi.fn();
    const { viewport } = renderWithHostAdapter({ publishCanvasContextMenu, publishCanvasPointerPosition });
    const selectionBefore = [...useCadUiStore.getState().selectedElementIds];

    const blankContextMenu = new MouseEvent("contextmenu", {
      bubbles: true,
      clientX: 10,
      clientY: 10
    });
    const blankPreventDefault = vi.spyOn(blankContextMenu, "preventDefault");
    viewport.dispatchEvent(blankContextMenu);

    const elementContextMenu = new MouseEvent("contextmenu", {
      bubbles: true,
      clientX: 300,
      clientY: 250
    });
    const elementPreventDefault = vi.spyOn(elementContextMenu, "preventDefault");
    viewport.dispatchEvent(elementContextMenu);

    expect(publishCanvasContextMenu).toHaveBeenNthCalledWith(1, {
      kind: "blank",
      selectionPriorityEligible: true,
      pointer: { x: -240, y: 190 }
    });
    expect(publishCanvasContextMenu).toHaveBeenNthCalledWith(2, {
      kind: "element",
      selectionPriorityEligible: true
    });
    expect(publishCanvasPointerPosition).toHaveBeenNthCalledWith(1, { x: -240, y: 190 });
    expect(useCadUiStore.getState().selectedElementIds).toEqual(selectionBefore);
    expect(blankPreventDefault).not.toHaveBeenCalled();
    expect(elementPreventDefault).not.toHaveBeenCalled();
  });

  it("marks ordinary Canvas context dispatch as eligible for committed-selection priority", () => {
    const publishCanvasContextMenu = vi.fn();
    const { viewport } = renderWithHostAdapter({ publishCanvasContextMenu });
    const selectionBefore = {
      selectedElementId: useCadUiStore.getState().selectedElementId,
      selectedElementIds: [...useCadUiStore.getState().selectedElementIds],
      selectionAnchorElementId: useCadUiStore.getState().selectionAnchorElementId
    };
    expect(selectionBefore.selectedElementIds).toHaveLength(1);

    viewport.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true,
      clientX: 10,
      clientY: 10
    }));

    expect(publishCanvasContextMenu).toHaveBeenCalledWith(expect.objectContaining({
      kind: "blank",
      selectionPriorityEligible: true
    }));
    expect(useCadUiStore.getState()).toMatchObject(selectionBefore);
  });

  it("excludes dedicated UI and editing handles from selection-priority context dispatch", () => {
    const publishCanvasContextMenu = vi.fn();
    const { viewport } = renderWithHostAdapter({ publishCanvasContextMenu });
    const targets = [
      Object.assign(document.createElement("button"), { className: "command-ribbon" }),
      Object.assign(document.createElement("div"), { className: "canvas-mode-chrome" }),
      Object.assign(document.createElement("div"), { className: "canvas-overlap-candidate-menu" }),
      Object.assign(document.createElement("div"), { className: "overlay-bezier-handle" }),
      Object.assign(document.createElement("div"), { className: "reference-pick-ui" }),
      Object.assign(document.createElement("div"), { className: "canvas-hover-identity-candidate-menu" })
    ];
    targets[4]?.setAttribute("data-reference-pick-ui", "true");
    targets[1]?.setAttribute("data-canvas-mode-chrome", "true");

    for (const target of targets) {
      viewport.append(target);
      const callsBefore = publishCanvasContextMenu.mock.calls.length;
      target.dispatchEvent(new MouseEvent("contextmenu", {
        bubbles: true,
        clientX: 10,
        clientY: 10
      }));
      target.remove();
      expect(publishCanvasContextMenu.mock.calls.length).toBe(callsBefore + 1);
      expect(publishCanvasContextMenu.mock.lastCall?.[0], `context target: ${target.className}`).toEqual(
        expect.objectContaining({ selectionPriorityEligible: false })
      );
    }

    expect(publishCanvasContextMenu).toHaveBeenCalledTimes(targets.length);
  });

  it.each(["pick", "coordinate-point-creation"] as const)(
    "excludes the %s Canvas modal from selection-priority context dispatch",
    (canvasModalMode) => {
      const publishCanvasContextMenu = vi.fn();
      const { viewport } = renderWithHostAdapter({ canvasModalMode, publishCanvasContextMenu });

      viewport.dispatchEvent(new MouseEvent("contextmenu", {
        bubbles: true,
        clientX: 10,
        clientY: 10
      }));

      expect(publishCanvasContextMenu).toHaveBeenCalledWith(expect.objectContaining({
        selectionPriorityEligible: false
      }));
    }
  );

  it("cancels overlap before publishing outside context to the host", () => {
    const publishCanvasContextMenu = vi.fn();
    const cancelCanvasSelectionSession = vi.fn();
    const finalizeCanvasSelectionSession = vi.fn();
    const { viewport } = renderWithHostAdapter({
      publishCanvasContextMenu, cancelCanvasSelectionSession, finalizeCanvasSelectionSession
    });

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 91
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 300,
      clientY: 250,
      pointerId: 91
    });
    expect(viewport.querySelector('[role="listbox"]')).toBeInTheDocument();

    fireEvent.contextMenu(viewport, { clientX: 10, clientY: 10 });
    expect(cancelCanvasSelectionSession).toHaveBeenCalledOnce();
    expect(finalizeCanvasSelectionSession).not.toHaveBeenCalled();
    expect(cancelCanvasSelectionSession.mock.invocationCallOrder[0])
      .toBeLessThan(publishCanvasContextMenu.mock.invocationCallOrder[0]!);

    expect(publishCanvasContextMenu).toHaveBeenCalledWith(expect.objectContaining({
      kind: "blank",
      selectionPriorityEligible: true
    }));
  });

  it("opens an overlap candidate session for a short multi-hit point click and commits one final selection transition", () => {
    const previewCanvasSelection = vi.fn();
    const finalizeCanvasSelectionSession = vi.fn();
    const { viewport } = renderWithHostAdapter({
      previewCanvasSelection,
      finalizeCanvasSelectionSession
    });

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });

    expect(viewport.querySelector('[role="listbox"]')).toBeInTheDocument();
    expect(viewport.querySelectorAll('[role="option"]')).toHaveLength(3);
    expect(viewport.querySelector('[role="listbox"]')).toHaveStyle({ left: "8px", top: "8px" });
    expect(previewCanvasSelection).toHaveBeenCalled();

    const arrowDown = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true });
    const arrowPreventDefault = vi.spyOn(arrowDown, "preventDefault");
    const arrowStopPropagation = vi.spyOn(arrowDown, "stopPropagation");
    viewport.dispatchEvent(arrowDown);
    expect(arrowPreventDefault).toHaveBeenCalled();
    expect(arrowStopPropagation).toHaveBeenCalled();
    expect(previewCanvasSelection.mock.calls.at(-1)?.[1]).toBe("curve-ac");
    fireEvent.keyDown(viewport, { key: "Enter" });
    expect(finalizeCanvasSelectionSession).toHaveBeenCalledTimes(1);
    expect(viewport.querySelector('[role="listbox"]')).toBeNull();
  });

  it("#2083 paints the actual overlap primary name last through preview, confirmation, cancellation and clearing", () => {
    const elements: CadElement[] = [
      { id: "a", type: "freePoint", name: "Alpha", activity: "visible", x: 50, y: -50 },
      { id: "b", type: "freePoint", name: "Beta", activity: "visible", x: 50, y: -50 },
      { id: "c", type: "freePoint", name: "Gamma", activity: "visible", x: 50, y: -50 }
    ];
    const evaluation = evaluateElements(elements);
    const sourceState = useCadDocumentStore.getState().sourceText;
    const historyCount = () => useCadDocumentStore.getState().selectionPast.length;
    const initialHistoryCount = historyCount();
    const canvasFocusRef = createRef<HTMLDivElement>();
    const defaults = createFakeCanvasHostAdapter({
      elements, canonicalElements: elements, showCanvasPointNames: true,
      getCanvasSelectionSnapshot: canvasSelectionSnapshot,
      previewCanvasSelection: (before, element, mode) => previewCanvasSelection(before, element, mode, elements),
      cancelCanvasSelectionSession: (before, eligibility) => cancelCanvasSelectionSession(before, elements, eligibility),
      finalizeCanvasSelectionSession,
      clearCanvasSelection: () => useCadUiStore.getState().setSelectedElementId(null)
    });
    const StatefulCanvas = () => {
      const selectedElementId = useCadUiStore(state => state.selectedElementId);
      const selectedElementIds = useCadUiStore(state => state.selectedElementIds);
      return createElement(DrawingCanvas, {
        evaluation, canvasFocusRef, hostAdapter: { ...defaults, selectedElementId, selectedElementIds }
      });
    };
    const { container } = render(createElement(StatefulCanvas));
    const viewport = container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const labels = () => [...viewport.querySelectorAll("[data-element-identity]")].map(node => node.getAttribute("data-element-identity"));
    const menuRows = () => [...viewport.querySelectorAll<HTMLButtonElement>('.canvas-overlap-candidate-menu [role="option"]')];
    const assertState = (primary: string | null, order: string[]) => {
      expect(useCadUiStore.getState().selectedElementId).toBe(primary);
      expect.soft(labels()).toEqual(order);
      expect(useCadDocumentStore.getState().sourceText).toBe(sourceState);
    };
    let pointerId = 0;
    const openMenu = () => {
      pointerId++;
      fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 300, clientY: 250, pointerId });
      fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 300, clientY: 250, pointerId });
      expect(menuRows().map(row => row.id)).toEqual([
        "canvas-overlap-candidate-c", "canvas-overlap-candidate-b", "canvas-overlap-candidate-a"
      ]);
    };
    assertState(null, ["a", "b", "c"]);
    openMenu();
    assertState("c", ["a", "b", "c"]);
    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    assertState("b", ["a", "c", "b"]);
    fireEvent.wheel(viewport, { deltaY: 120, deltaMode: 0, clientX: 300, clientY: 250 });
    assertState("a", ["b", "c", "a"]);
    expect(historyCount()).toBe(initialHistoryCount);
    fireEvent.keyDown(viewport, { key: "Enter" });
    expect(menuRows()).toHaveLength(0);
    assertState("a", ["b", "c", "a"]);
    expect(historyCount()).toBe(initialHistoryCount + 1);
    openMenu();
    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(menuRows()).toHaveLength(0);
    assertState("a", ["b", "c", "a"]);
    fireEvent.keyDown(viewport, { key: "Escape" });
    assertState(null, ["a", "b", "c"]);
    openMenu();
    fireEvent.keyDown(viewport, { key: "Escape" });
    assertState(null, ["a", "b", "c"]);
    expect(historyCount()).toBe(initialHistoryCount + 1);
    openMenu();
    fireEvent.click(menuRows()[1]!);
    expect(menuRows()).toHaveLength(0);
    assertState("b", ["a", "c", "b"]);
    expect(historyCount()).toBe(initialHistoryCount + 2);
  });

  it("#1834 distinguishes coincident same-name points without changing overlap selection", () => {
    const elements: CadElement[] = [
      { id: "group-a", type: "group", name: "A", activity: "visible" },
      { id: "group-b", type: "group", name: "B", activity: "visible" },
      { id: "point-a", type: "freePoint", name: "top", activity: "visible", parentGroupId: "group-a", x: 50, y: -50 },
      { id: "point-b", type: "freePoint", name: "top", activity: "visible", parentGroupId: "group-b", x: 50, y: -50 }
    ];
    const previewCanvasSelection = vi.fn();
    const finalizeCanvasSelectionSession = vi.fn();
    const { viewport } = renderWithHostAdapter({
      elements, canonicalElements: elements, previewCanvasSelection, finalizeCanvasSelectionSession
    });

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 300, clientY: 250, pointerId: 1 });
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 300, clientY: 250, pointerId: 1 });

    const rows = Array.from(viewport.querySelectorAll<HTMLButtonElement>('[role="option"]'));
    expect(rows.map((row) => row.id)).toEqual(["canvas-overlap-candidate-point-b", "canvas-overlap-candidate-point-a"]);
    expect(rows.map((row) => row.querySelector("strong")?.textContent)).toEqual(["top", "top"]);
    const paths = rows.map((row) => row.querySelector(".canvas-overlap-candidate-menu__group-path")?.textContent);
    fireEvent.click(rows[1]!);
    expect(previewCanvasSelection.mock.calls.at(-1)?.[1]).toBe("point-a");
    expect(finalizeCanvasSelectionSession).toHaveBeenCalledOnce();
    expect(viewport.querySelector('[role="listbox"]')).toBeNull();
    expect(paths).toEqual(["B", "A"]);
  });

  it.each([
    {name:"ordinary",shiftKey:false,ctrlKey:false,selected:["tip-a"]},
    {name:"Shift",shiftKey:true,ctrlKey:false,selected:["anchor","tip-a"]},
    {name:"Ctrl",shiftKey:false,ctrlKey:true,selected:["anchor","tip-a"]}
  ])("#2951 same-position hover and overlap retain the same distinct identities ($name)",async({shiftKey,ctrlKey,selected})=>{
    const elements:CadElement[]=[
      {id:"anchor",type:"freePoint",name:"Anchor",activity:"visible",x:-30,y:30},
      {id:"tip-a",type:"freePoint",name:"Tip",activity:"visible",x:50,y:-50},
      {id:"tip-b",type:"freePoint",name:"Tip",activity:"visible",x:50,y:-50}
    ];
    useCadStore.setState({elements,previewElements:null});
    const evaluation=evaluateElements(elements),source=useCadDocumentStore.getState().sourceText;
    const canvasFocusRef=createRef<HTMLDivElement>();
    const defaults=createFakeCanvasHostAdapter({
      elements,canonicalElements:elements,showCanvasPointNames:false,identityOwnerPaths:new Map([["tip-a","A"],["tip-b","B"]]),
      getCanvasSelectionSnapshot:canvasSelectionSnapshot,
      previewCanvasSelection:(before,element,mode)=>previewCanvasSelection(before,element,mode,elements),
      cancelCanvasSelectionSession:(before,eligibility)=>cancelCanvasSelectionSession(before,elements,eligibility),
      finalizeCanvasSelectionSession
    });
    const StatefulCanvas=()=>{
      const selectedElementId=useCadUiStore(state=>state.selectedElementId);
      const selectedElementIds=useCadUiStore(state=>state.selectedElementIds);
      return createElement(DrawingCanvas,{evaluation,canvasFocusRef,hostAdapter:{...defaults,selectedElementId,selectedElementIds}});
    };
    const {container}=render(createElement(StatefulCanvas));
    const viewport=container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    await waitFor(()=>expect(useCadUiStore.getState().canvasSelectionEligibleElementIds?.has("anchor")).toBe(true));
    act(()=>useCadUiStore.getState().setSelectedElementId("anchor"));
    const historyBefore=useCadDocumentStore.getState().selectionPast.length;
    fireEvent.pointerMove(viewport,{buttons:0,clientX:300,clientY:250,pointerId:1});
    const hoverRows=await waitFor(()=>{
      const rows=container.querySelectorAll(".canvas-hover-identity-candidate-menu [role='option']");
      expect(rows).toHaveLength(2);return [...rows];
    });
    expect(hoverRows.map(row=>row.querySelector("strong")?.textContent)).toEqual(["Tip","Tip"]);
    expect(hoverRows.map(row=>row.querySelector("small")?.textContent)).toEqual(["point · B","point · A"]);
    expect(useCadUiStore.getState().selectedElementIds).toEqual(["anchor"]);
    const chooseA=(pointerId:number)=>{
      fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:300,clientY:250,pointerId,shiftKey,ctrlKey});
      fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:300,clientY:250,pointerId,shiftKey,ctrlKey});
      const rows=[...viewport.querySelectorAll<HTMLButtonElement>(".canvas-overlap-candidate-menu [role='option']")];
      expect(rows.map(row=>row.id)).toEqual(["canvas-overlap-candidate-tip-b","canvas-overlap-candidate-tip-a"]);
      expect(rows.map(row=>row.querySelector(".canvas-overlap-candidate-menu__group-path")?.textContent)).toEqual(["B","A"]);
      fireEvent.click(rows[1]!);
      expect(viewport.querySelector(".canvas-overlap-candidate-menu")).toBeNull();
    };
    chooseA(2);
    expect(useCadUiStore.getState().selectedElementIds).toEqual(selected);
    expect(useCadDocumentStore.getState().selectionPast.length).toBe(historyBefore+1);
    if(ctrlKey){
      chooseA(3);
      expect(useCadUiStore.getState().selectedElementIds).toEqual(["anchor"]);
      expect(useCadDocumentStore.getState().selectionPast.length).toBe(historyBefore+2);
    }
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
  });

  it("confirms a directly clicked non-active overlap candidate from the original selection baseline", () => {
    const callOrder: string[] = [];
    const previewCanvasSelection = vi.fn<CanvasHostAdapter["previewCanvasSelection"]>((before, elementId) => {
      callOrder.push(`preview:${elementId}`);
      return before;
    });
    const finalizeCanvasSelectionSession = vi.fn(() => {
      callOrder.push("finalize");
    });
    const { hostAdapter, viewport } = renderWithHostAdapter({
      previewCanvasSelection,
      finalizeCanvasSelectionSession
    });
    const selectionBefore = {
      selectedElementId: "point-a",
      selectedElementIds: ["point-a"],
      selectionAnchorElementId: "point-a"
    };

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });

    const rows = Array.from(viewport.querySelectorAll<HTMLButtonElement>('[role="option"]'));
    expect(rows.map((row) => row.id)).toEqual([
      "canvas-overlap-candidate-point-a",
      "canvas-overlap-candidate-curve-ac",
      "canvas-overlap-candidate-line-ab"
    ]);
    expect(rows[0]).toHaveAttribute("aria-selected", "true");
    expect(previewCanvasSelection).toHaveBeenNthCalledWith(1, selectionBefore, "point-a", "replace");

    fireEvent.click(rows[1]!);

    expect(previewCanvasSelection).toHaveBeenLastCalledWith(selectionBefore, "curve-ac", "replace");
    expect({
      popupPresent: Boolean(viewport.querySelector('[role="listbox"]')),
      finalizationCount: finalizeCanvasSelectionSession.mock.calls.length
    }).toEqual({ popupPresent: false, finalizationCount: 1 });
    expect(callOrder.slice(-2)).toEqual(["preview:curve-ac", "finalize"]);
    expect(hostAdapter.selectElement).not.toHaveBeenCalled();
    expect(viewport).toHaveFocus();
  });

  it("confirms a clicked row after provisional Arrow and wheel navigation", () => {
    const previewCanvasSelection = vi.fn();
    const finalizeCanvasSelectionSession = vi.fn();
    const { viewport } = renderWithHostAdapter({
      previewCanvasSelection,
      finalizeCanvasSelectionSession
    });
    const selectionBefore = {
      selectedElementId: "point-a",
      selectedElementIds: ["point-a"],
      selectionAnchorElementId: "point-a"
    };

    fireEvent.pointerDown(viewport, {
      button: 0, buttons: 1, clientX: 300, clientY: 250, pointerId: 1
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0, clientX: 300, clientY: 250, pointerId: 1
    });
    expect(viewport.querySelector('[role="listbox"]')).toBeInTheDocument();

    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    expect(viewport.querySelector('[role="listbox"]')).toBeInTheDocument();
    expect(finalizeCanvasSelectionSession).not.toHaveBeenCalled();
    const afterArrow = previewCanvasSelection.mock.calls.length;

    fireEvent.wheel(viewport, { deltaY: -24, deltaMode: 0, clientX: 300, clientY: 250 });
    expect(viewport.querySelector('[role="listbox"]')).toBeInTheDocument();
    expect(finalizeCanvasSelectionSession).not.toHaveBeenCalled();
    expect(previewCanvasSelection.mock.calls.length).toBe(afterArrow + 1);

    const clickedRow = viewport.querySelector<HTMLButtonElement>("#canvas-overlap-candidate-line-ab");
    expect(clickedRow).toBeInTheDocument();
    fireEvent.click(clickedRow!);

    expect(previewCanvasSelection).toHaveBeenLastCalledWith(selectionBefore, "line-ab", "replace");
    expect(finalizeCanvasSelectionSession).toHaveBeenCalledTimes(1);
    expect(viewport.querySelector('[role="listbox"]')).toBeNull();
    expect(viewport).toHaveFocus();
  });

  it("confirms an active row, reopens a fresh session, resets wheel remainder, and restores zoom", () => {
    const previewCanvasSelection = vi.fn();
    const finalizeCanvasSelectionSession = vi.fn();
    const zoomCanvasViewportAt = vi.fn();
    const { viewport } = renderWithHostAdapter({
      previewCanvasSelection,
      finalizeCanvasSelectionSession,
      zoomCanvasViewportAt
    });
    const startOverlapSession = (pointerId: number) => {
      fireEvent.pointerDown(viewport, {
        button: 0, buttons: 1, clientX: 300, clientY: 250, pointerId
      });
      fireEvent.pointerUp(viewport, {
        buttons: 0, clientX: 300, clientY: 250, pointerId
      });
    };

    startOverlapSession(1);
    const activeRow = viewport.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"]');
    expect(activeRow).toHaveAttribute("id", "canvas-overlap-candidate-point-a");
    fireEvent.wheel(viewport, { deltaY: 20, deltaMode: 0, clientX: 300, clientY: 250 });
    expect(viewport.querySelector('[role="listbox"]')).toBeInTheDocument();
    expect(finalizeCanvasSelectionSession).not.toHaveBeenCalled();

    fireEvent.click(activeRow!);
    expect(finalizeCanvasSelectionSession).toHaveBeenCalledTimes(1);
    expect(viewport.querySelector('[role="listbox"]')).toBeNull();

    startOverlapSession(2);
    expect(viewport.querySelectorAll('[role="option"]')).toHaveLength(3);
    const previewCountBeforeSmallWheel = previewCanvasSelection.mock.calls.length;
    fireEvent.wheel(viewport, { deltaY: 5, deltaMode: 0, clientX: 300, clientY: 250 });
    expect(previewCanvasSelection).toHaveBeenCalledTimes(previewCountBeforeSmallWheel);
    expect(viewport.querySelector('[role="listbox"]')).toBeInTheDocument();
    const reopenedActiveRow = viewport.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"]');
    fireEvent.click(reopenedActiveRow!);
    expect(finalizeCanvasSelectionSession).toHaveBeenCalledTimes(2);
    expect(viewport.querySelector('[role="listbox"]')).toBeNull();

    fireEvent.wheel(viewport, { deltaY: 5, deltaMode: 0, clientX: 300, clientY: 250 });
    expect(zoomCanvasViewportAt).toHaveBeenCalledTimes(1);
  });

  it.each([
    { label: "replace", mode: "replace" as const, modifiers: {} },
    { label: "add", mode: "add" as const, modifiers: { shiftKey: true } },
    { label: "toggle", mode: "toggle" as const, modifiers: { ctrlKey: true } }
  ])("confirms the clicked candidate in the original $label selection mode", ({ mode, modifiers }) => {
    const previewCanvasSelection = vi.fn();
    const finalizeCanvasSelectionSession = vi.fn();
    const { viewport } = renderWithHostAdapter({
      previewCanvasSelection,
      finalizeCanvasSelectionSession
    });
    const selectionBefore = {
      selectedElementId: "point-a",
      selectedElementIds: ["point-a"],
      selectionAnchorElementId: "point-a"
    };

    fireEvent.pointerDown(viewport, {
      button: 0, buttons: 1, clientX: 300, clientY: 250, pointerId: 1, ...modifiers
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0, clientX: 300, clientY: 250, pointerId: 1, ...modifiers
    });
    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    fireEvent.keyDown(viewport, { key: "ArrowUp" });
    const clickedRow = viewport.querySelector<HTMLButtonElement>("#canvas-overlap-candidate-curve-ac");
    expect(clickedRow).toBeInTheDocument();
    fireEvent.click(clickedRow!);

    expect(previewCanvasSelection).toHaveBeenLastCalledWith(selectionBefore, "curve-ac", mode);
    expect(finalizeCanvasSelectionSession).toHaveBeenCalledTimes(1);
    expect(viewport.querySelector('[role="listbox"]')).toBeNull();
  });

  it("cancels Escape and blank-click once without committing or clearing the restored selection", () => {
    const finalizeCanvasSelectionSession = vi.fn();
    const cancelCanvasSelectionSession = vi.fn();
    const clearCanvasSelection = vi.fn();
    const { viewport } = renderWithHostAdapter({ finalizeCanvasSelectionSession, cancelCanvasSelectionSession, clearCanvasSelection });
    const startOverlapSession = (pointerId: number) => {
      fireEvent.pointerDown(viewport, {
        button: 0, buttons: 1, clientX: 300, clientY: 250, pointerId
      });
      fireEvent.pointerUp(viewport, {
        buttons: 0, clientX: 300, clientY: 250, pointerId
      });
    };

    startOverlapSession(1);
    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(viewport.querySelector('[role="listbox"]')).toBeNull();
    expect(finalizeCanvasSelectionSession).not.toHaveBeenCalled();
    expect(cancelCanvasSelectionSession).toHaveBeenCalledTimes(1);
    expect(clearCanvasSelection).not.toHaveBeenCalled();
    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(clearCanvasSelection).toHaveBeenCalledTimes(1);

    startOverlapSession(2);
    fireEvent.pointerDown(viewport, {
      button: 0, buttons: 1, clientX: 1, clientY: 1, pointerId: 3
    });
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 1, clientY: 1, pointerId: 3 });
    expect(viewport.querySelector('[role="listbox"]')).toBeNull();
    expect(finalizeCanvasSelectionSession).not.toHaveBeenCalled();
    expect(cancelCanvasSelectionSession).toHaveBeenCalledTimes(2);
    expect(clearCanvasSelection).toHaveBeenCalledTimes(1);
    expect(viewport).toHaveFocus();
  });

  it("#2057 cancels before continuing a rectangle gesture starting in blank Canvas", () => {
    const cancelCanvasSelectionSession = vi.fn();
    const finalizeCanvasSelectionSession = vi.fn();
    const commitCanvasRectangleSelection = vi.fn();
    const { viewport } = renderWithHostAdapter({
      cancelCanvasSelectionSession, finalizeCanvasSelectionSession, commitCanvasRectangleSelection
    });
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 300, clientY: 250, pointerId: 1 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 300, clientY: 250, pointerId: 1 });
    expect(viewport.querySelector('[role="listbox"]')).toBeInTheDocument();

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 275, clientY: 225, pointerId: 2 });
    expect(cancelCanvasSelectionSession).toHaveBeenCalledOnce();
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 325, clientY: 270, pointerId: 2 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 325, clientY: 270, pointerId: 2 });
    expect(viewport.querySelector('[role="listbox"]')).toBeNull();
    expect(finalizeCanvasSelectionSession).not.toHaveBeenCalled();
    expect(commitCanvasRectangleSelection).toHaveBeenCalledOnce();
    expect(commitCanvasRectangleSelection.mock.calls[0]?.[0]).toContain("point-a");
    expect(cancelCanvasSelectionSession.mock.invocationCallOrder[0])
      .toBeLessThan(commitCanvasRectangleSelection.mock.invocationCallOrder[0]!);
  });

  it("cycles overlap candidates by wheel remainder without reversing direction", () => {
    const previewCanvasSelection = vi.fn();
    const { viewport } = renderWithHostAdapter({ previewCanvasSelection });

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    const previewCount = previewCanvasSelection.mock.calls.length;

    fireEvent.wheel(viewport, { deltaY: 20, deltaMode: 0, clientX: 300, clientY: 250 });
    fireEvent.wheel(viewport, { deltaY: -1, deltaMode: 0, clientX: 300, clientY: 250 });
    expect(previewCanvasSelection).toHaveBeenCalledTimes(previewCount);

    fireEvent.wheel(viewport, { deltaY: -24, deltaMode: 0, clientX: 300, clientY: 250 });
    expect(previewCanvasSelection).toHaveBeenCalledTimes(previewCount + 1);
    expect(previewCanvasSelection.mock.calls.at(-1)?.[1]).toBe("line-ab");
  });

  it("keeps Shift overlap previews additive and based on the saved session baseline", () => {
    const previewCanvasSelection = vi.fn();
    const { viewport } = renderWithHostAdapter({ previewCanvasSelection });

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1,
      shiftKey: true
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 300,
      clientY: 250,
      pointerId: 1,
      shiftKey: true
    });

    const firstPreview = previewCanvasSelection.mock.calls[0];
    expect(firstPreview?.[0]).toEqual({
      selectedElementId: "point-a",
      selectedElementIds: ["point-a"],
      selectionAnchorElementId: "point-a"
    });
    expect(firstPreview?.[2]).toBe("add");

    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    const candidatePreview = previewCanvasSelection.mock.calls.at(-1);
    expect(candidatePreview?.[0]).toEqual(firstPreview?.[0]);
    expect(candidatePreview?.[2]).toBe("add");
  });

  it("#2951 a read-only presented body retains its identity for normal selection and Hover", async () => {
    const elements: CadElement[]=[{id:"readonly-line",name:"Rail",type:"line",activity:"visible",
      startPoint:{mode:"coordinate",x:0,y:0},endPoint:{mode:"coordinate",x:100,y:0}}];
    const selectElement=vi.fn<CanvasHostAdapter["selectElement"]>();
    const {container,viewport}=renderWithHostAdapter({
      elements,canonicalElements:elements,runtimeElementIds:new Set(["readonly-line"]),
      selectedElementId:null,selectedElementIds:[],selectElement
    });
    const {x:clientX,y:clientY}=screenFor({x:50,y:0});
    fireEvent.pointerMove(viewport,{buttons:0,clientX,clientY,pointerId:1});
    await waitFor(()=>expect(container.querySelector('[data-element-identity="readonly-line"]')).toBeInTheDocument());
    expect(selectElement).not.toHaveBeenCalled();
    fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX,clientY,pointerId:2});
    fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX,clientY,pointerId:2});
    expect(selectElement).toHaveBeenLastCalledWith("readonly-line","replace");
    expect(useCadUiStore.getState().canvasReadOnlyElementIds?.has("readonly-line")).toBe(true);
  });

  it("shows one named hover behind an unnamed front hit without opening a popup", async () => {
    const elements: CadElement[] = [
      { id: "unnamed-point", name: "", type: "freePoint", activity: "visible", x: 0, y: 0 },
      {
        id: "named-line",
        name: "Named line",
        type: "line",
        activity: "visible",
        startPoint: { mode: "coordinate", x: 0, y: 0 },
        endPoint: { mode: "coordinate", x: 100, y: 0 }
      }
    ];
    const { container, viewport } = renderWithHostAdapter({
      elements,
      canonicalElements: elements,
      selectedElementId: null,
      selectedElementIds: []
    });

    fireEvent.pointerMove(viewport, { buttons: 0, clientX: 250, clientY: 200, pointerId: 1 });

    await waitFor(() => expect(container.querySelector("[data-element-identity='named-line']")).toBeInTheDocument());
    expect(container.querySelector(".canvas-hover-identity-candidate-menu")).toBeNull();
    expect(container.querySelector("[data-element-identity='unnamed-point']")).toBeNull();
  });

  it("shows a passive front-to-back popup for multiple named hover hits and emphasizes persistent labels", async () => {
    const { container, viewport } = renderWithHostAdapter();

    fireEvent.pointerMove(viewport, { buttons: 0, clientX: 300, clientY: 250, pointerId: 1 });

    await waitFor(() => expect(container.querySelector(".canvas-hover-identity-candidate-menu")).toBeInTheDocument());
    expect(container.querySelectorAll(".canvas-hover-identity-candidate-menu [role='option']")).toHaveLength(2);
    expect(container.querySelector("[data-element-identity='point-a']")).toHaveClass(
      "overlay-element-identity-hovered"
    );
    expect(container.querySelector(".canvas-hover-identity-candidate-menu")).toHaveClass(
      "canvas-hover-identity-candidate-menu"
    );
  });

  it("#2951 retires old hover requests without consuming a newer evaluation's pointer",()=>{
    const original:CadElement[]=[
      {id:"old",name:"Old",type:"freePoint",activity:"visible",x:0,y:0},
      {id:"new",name:"New",type:"freePoint",activity:"visible",x:100,y:0}
    ];
    const updated:CadElement[]=original.map(element=>element.id==="old"?{...element,x:100}:{...element,x:0});
    const before=evaluateElements(original),after=evaluateElements(updated);
    const canvasFocusRef=createRef<HTMLDivElement>();
    const host=createFakeCanvasHostAdapter({elements:original,canonicalElements:original,selectedElementId:null,
      selectedElementIds:[],showCanvasPointNames:false});
    const view=render(createElement(DrawingCanvas,{evaluation:before,canvasFocusRef,hostAdapter:host}));
    const viewport=view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const callbacks=new Map<number,FrameRequestCallback>();let serial=0;
    const raf=vi.spyOn(window,"requestAnimationFrame").mockImplementation(callback=>{
      callbacks.set(++serial,callback);return serial;
    });
    const cancel=vi.spyOn(window,"cancelAnimationFrame").mockImplementation(()=>{});
    const move=()=>{
      fireEvent.pointerMove(viewport,{buttons:0,clientX:250,clientY:200,pointerId:1});
      const id=serial;expect(callbacks.has(id)).toBe(true);return id;
    };
    const flush=(id:number)=>act(()=>callbacks.get(id)!(performance.now()));
    const hovered=(id:string)=>view.container.querySelector(`[data-element-identity="${id}"].overlay-element-identity-hovered`);
    try{
      const first=move();flush(first);expect(hovered("old")).toBeInTheDocument();
      const retired=move();
      view.rerender(createElement(DrawingCanvas,{evaluation:after,canvasFocusRef,hostAdapter:{
        ...host,elements:updated,canonicalElements:updated,compiledDocumentRevision:1
      }}));
      expect(cancel).toHaveBeenCalledWith(retired);expect(hovered("old")).toBeNull();
      const fresh=move();expect(fresh).not.toBe(retired);
      flush(retired); // deliberately simulate a callback already dispatched before cancellation
      expect(hovered("old")).toBeNull();expect(hovered("new")).toBeNull();
      flush(fresh);expect(hovered("new")).toBeInTheDocument();
      expect(host.selectElement).not.toHaveBeenCalled();expect(host.previewCanvasSelection).not.toHaveBeenCalled();
      const pending=move();
      fireEvent.pointerLeave(viewport,{pointerId:1});flush(pending);
      expect(hovered("new")).toBeNull();
    }finally{view.unmount();raf.mockRestore();cancel.mockRestore();}
  });

  it("#2951 invalidates a painted hover when layers, viewport or mode change",()=>{
    const compiled=compileFreshCanonicalText(["nui 1","layer Draft","point A in Draft = coordinate(x:0,y:0)",
      "point B=coordinate(x:0,y:0)"].join("\n"));
    if(!compiled.doc.document) throw Error("expected layer fixture");
    const elements=compiled.doc.document.elements;
    const evaluation=evaluateElements(elements,buildEvaluationOptions({compiledDocument:compiled.doc,evaluationLimitIndex:undefined}));
    const layer=projectCanvasLayerPresentation({compiledDocument:compiled.doc,elements,evaluation});
    const draft=layer.layers.find(row=>row.name==="Draft")!;
    const a=elements.find(element=>element.name==="A")!.id,b=elements.find(element=>element.name==="B")!.id;
    const canvasFocusRef=createRef<HTMLDivElement>();
    const host=createFakeCanvasHostAdapter({elements,canonicalElements:elements,compiledDocument:compiled.currentCompiled,
      selectedElementId:null,selectedElementIds:[],showCanvasPointNames:false,canvasLayerPresentation:layer});
    const view=render(createElement(DrawingCanvas,{evaluation,canvasFocusRef,hostAdapter:host}));
    const viewport=view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const callbacks=new Map<number,FrameRequestCallback>();let serial=0;
    const raf=vi.spyOn(window,"requestAnimationFrame").mockImplementation(callback=>{callbacks.set(++serial,callback);return serial;});
    const cancel=vi.spyOn(window,"cancelAnimationFrame").mockImplementation(()=>{});
    const move=(x=250,y=200)=>{
      fireEvent.pointerMove(viewport,{buttons:0,clientX:x,clientY:y,pointerId:1});
      const id=serial;return ()=>act(()=>callbacks.get(id)!(performance.now()));
    };
    const hovered=(id:string)=>view.container.querySelector(`[data-element-identity="${id}"].overlay-element-identity-hovered`);
    const popup=()=>view.container.querySelector(".canvas-hover-identity-candidate-menu");
    try{
      move()();expect(popup()).toBeInTheDocument();
      const hiddenHost={...host,canvasLayerPresentation:{...layer,hiddenLayerIds:new Set([draft.id])}};
      view.rerender(createElement(DrawingCanvas,{evaluation,canvasFocusRef,hostAdapter:hiddenHost}));
      expect(popup()).toBeNull();expect(hovered(a)).toBeNull();
      move()();expect(hovered(b)).toBeInTheDocument();expect(popup()).toBeNull();
      const movedHost={...hiddenHost,canvasViewport:{panX:20,panY:0,zoom:2}};
      view.rerender(createElement(DrawingCanvas,{evaluation,canvasFocusRef,hostAdapter:movedHost}));
      expect(hovered(b)).toBeNull();
      const pending=move(270,200);
      const modalHost={...movedHost,canvasReferenceCopyPopupOpen:true};
      view.rerender(createElement(DrawingCanvas,{evaluation,canvasFocusRef,hostAdapter:modalHost}));
      pending();expect(hovered(b)).toBeNull();expect(popup()).toBeNull();
      expect(host.selectElement).not.toHaveBeenCalled();
    }finally{view.unmount();raf.mockRestore();cancel.mockRestore();}
  });

  it("suppresses hover identity while point picking is active", async () => {
    const { container, viewport } = renderWithHostAdapter({
      activePointPickTarget: { elementId: "line-ab", parameterKey: "startPoint" }
    });

    fireEvent.pointerMove(viewport, { buttons: 0, clientX: 300, clientY: 250, pointerId: 1 });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(container.querySelector("[data-element-identity='point-a']")).not.toHaveClass(
      "overlay-element-identity-hovered"
    );
    expect(container.querySelector(".canvas-hover-identity-candidate-menu")).toBeNull();
  });

  it("keeps ordinary Canvas interaction when a semantic target has no matching Pick Mode session", () => {
    const target = { elementId: "line-ab", parameterKey: "startPoint" as const };
    const view = renderWithHostAdapter({
      activePointPickTarget: target,
      activePickModeSession: {
        kind: "point",
        targetElementId: "stale-target",
        targetParameterKey: target.parameterKey,
        selectionCardinality: "single",
        draft: []
      }
    });

    expect(view.viewport).not.toHaveClass("is-point-picking");
    expect(view.container.querySelectorAll(".overlay-derived-point-pick-candidate")).toHaveLength(0);

    fireEvent.pointerDown(view.viewport, {
      button: 0,
      buttons: 1,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });

    expect(view.hostAdapter.applyPickedPoint).not.toHaveBeenCalled();
    expect(view.hostAdapter.selectElement).toHaveBeenCalled();
  });

  it.each([
    ["no modifier", {}],
    ["Meta", { metaKey: true }],
    ["Ctrl", { ctrlKey: true }],
    ["Shift", { shiftKey: true }]
  ])("finishes a blank left click with %s without a Source focus handoff", (modifierLabel, modifiers) => {
    const hostAdapter = createFakeCanvasHostAdapter({ selectedElementId: "point-a", selectedElementIds: ["point-a"] });
    const evaluation = evaluateElements(hostAdapter.elements);
    const view = render(createElement(DrawingCanvas, {
      evaluation,
      canvasFocusRef: createRef<HTMLDivElement>(),
      hostAdapter
    }));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    if (!viewport) throw new Error("Missing canvas viewport");

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 1,
      clientY: 1,
      pointerId: 1,
      ...modifiers
    });

    expect(hostAdapter.clearCanvasSelection).not.toHaveBeenCalled();
    expect(viewport).toBe(document.activeElement);

    fireEvent.pointerUp(viewport, {
      button: 0,
      buttons: 0,
      clientX: 4,
      clientY: 1,
      pointerId: 1,
      ...modifiers
    });

    expect(hostAdapter.clearCanvasSelection).toHaveBeenCalledTimes(modifierLabel === "no modifier" ? 1 : 0);
    expect(hostAdapter.commitCanvasRectangleSelection).not.toHaveBeenCalled();
    expect(hostAdapter.focusSourceEditor).not.toHaveBeenCalled();
    expect(viewport).toBe(document.activeElement);
  });

  it.each([false, true])("clears a blank release exactly once with native fallback (React blocked: %s)", async (blockReact) => {
    const container = document.createElement("div");
    document.body.append(container);
    const block = (event: Event) => event.stopImmediatePropagation();
    if (blockReact) {
      container.addEventListener("pointerdown", block);
      container.addEventListener("pointerup", block);
    }
    try {
      const { viewport, hostAdapter } = renderWithHostAdapter({}, { nativePointerBoundaryFallback: true, container });
      const blank = { pointerId: 73, clientX: 1, clientY: 1, button: 0 };
      await act(async () => { fireEvent.pointerDown(viewport, { ...blank, buttons: 1 }); });
      expect(hostAdapter.clearCanvasSelection).not.toHaveBeenCalled();
      await act(async () => { fireEvent.pointerUp(viewport, { ...blank, buttons: 0 }); });
      expect(hostAdapter.clearCanvasSelection).toHaveBeenCalledTimes(1);
      expect(hostAdapter.focusSourceEditor).not.toHaveBeenCalled();
    } finally {
      container.remove();
    }
  });

  it.each(["pointercancel", "lostpointercapture", "buttonless move", "activated then returned"])(
    "does not treat %s as an ordinary blank click",
    (ending) => {
      const { viewport, hostAdapter } = renderWithHostAdapter();
      const atStart = { pointerId: 1, clientX: 1, clientY: 1 };
      fireEvent.pointerDown(viewport, { ...atStart, button: 0, buttons: 1 });

      if (ending === "activated then returned") {
        fireEvent.pointerMove(viewport, { ...atStart, clientX: 9, buttons: 1 });
        fireEvent.pointerMove(viewport, { ...atStart, buttons: 1 });
      } else if (ending === "buttonless move") {
        fireEvent.pointerMove(viewport, { ...atStart, buttons: 0 });
      } else {
        fireEvent(viewport, new PointerEvent(ending, { ...atStart, bubbles: true }));
      }

      fireEvent.pointerUp(viewport, { ...atStart, button: 0, buttons: 0 });
      expect(hostAdapter.clearCanvasSelection).not.toHaveBeenCalled();
      expect(hostAdapter.commitCanvasRectangleSelection).toHaveBeenCalledTimes(ending === "activated then returned" ? 1 : 0);
    }
  );

  it("clears selection on Canvas Escape but leaves active pick interactions to their owner", () => {
    const hostAdapter = createFakeCanvasHostAdapter();
    const evaluation = evaluateElements(hostAdapter.elements);
    const view = render(createElement(DrawingCanvas, {
      evaluation,
      canvasFocusRef: createRef<HTMLDivElement>(),
      hostAdapter
    }));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    if (!viewport) throw new Error("Missing canvas viewport");

    viewport.focus();
    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(hostAdapter.clearCanvasSelection).toHaveBeenCalledTimes(1);

    view.unmount();
    const pickingAdapter = createFakeCanvasHostAdapter({
      activePointPickTarget: { elementId: "target", parameterKey: "point" }
    });
    const pickingView = render(createElement(DrawingCanvas, {
      evaluation,
      canvasFocusRef: createRef<HTMLDivElement>(),
      hostAdapter: pickingAdapter
    }));
    const pickingViewport = pickingView.container.querySelector<HTMLDivElement>(".canvas-viewport");
    if (!pickingViewport) throw new Error("Missing picking canvas viewport");
    pickingViewport.focus();
    fireEvent.keyDown(pickingViewport, { key: "Escape" });

    expect(pickingAdapter.clearCanvasSelection).not.toHaveBeenCalled();
  });

  it("routes active Canvas pick keys through the shared pick command boundary", () => {
    const dispatchCanvasPickCommand = vi.fn();
    const { viewport } = renderWithHostAdapter({
      activePointPickTarget: { elementId: "target", parameterKey: "point" },
      dispatchCanvasPickCommand
    });

    viewport.focus();
    fireEvent.keyDown(viewport, { key: "ArrowUp" });
    fireEvent.keyDown(viewport, { key: "ArrowRight" });
    fireEvent.keyDown(viewport, { key: "Enter" });
    fireEvent.keyDown(viewport, { key: "Escape" });

    expect(dispatchCanvasPickCommand).toHaveBeenNthCalledWith(1, "selectPreviousPickCandidate");
    expect(dispatchCanvasPickCommand).toHaveBeenNthCalledWith(2, "selectNextPickOption");
    expect(dispatchCanvasPickCommand).toHaveBeenNthCalledWith(3, "finishPickMode");
    expect(dispatchCanvasPickCommand).toHaveBeenNthCalledWith(4, "cancelPickMode");
  });

  it("lets a host hide the shared fixed Canvas chrome", () => {
    const hostAdapter = createFakeCanvasHostAdapter({ renderFixedCanvasChrome: false });
    const view = render(createElement(DrawingCanvas, {
      evaluation: evaluateElements(hostAdapter.elements),
      canvasFocusRef: createRef<HTMLDivElement>(),
      hostAdapter
    }));

    expect(view.container.querySelector(".canvas-display-controls")).toBeNull();
    expect(view.container.querySelector(".canvas-warning")).toBeNull();
    expect(view.container.querySelector(".canvas-scale-overlay")).toBeNull();
  });

  it("reserves Pick Mode chrome without shrinking the logical viewport or leaking Canvas input", () => {
    const baseRect = {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 500,
      bottom: 400,
      width: 500,
      height: 400,
      toJSON: () => ({})
    };
    HTMLElement.prototype.getBoundingClientRect = vi.fn(function (this: HTMLElement) {
      return this.classList.contains("canvas-mode-chrome")
        ? { ...baseRect, bottom: 48, height: 48 }
        : baseRect;
    });
    const renderCanvasModeChrome = vi.fn(() => createElement("div", { "data-testid": "pick-mode-chrome-content" }, "Pick"));
    const renderHostDrawingOverlay = vi.fn((size, layout) => createElement("div", {
      "data-testid": "host-drawing-overlay",
      "data-viewport": `${size.width}x${size.height}`,
      "data-pick-height": layout?.canvasModeChromeHeight
    }));
    const renderHostOverlay = vi.fn((size, layout) => createElement("div", {
      "data-testid": "host-ui-overlay",
      "data-viewport": `${size.width}x${size.height}`,
      "data-pick-height": layout?.canvasModeChromeHeight
    }));
    const hostAdapter = createFakeCanvasHostAdapter({
      activePointPickTarget: { elementId: "target", parameterKey: "point" },
      renderCanvasModeChrome,
      renderHostDrawingOverlay,
      renderHostOverlay
    });
    const canvasViewportBefore = useCadUiStore.getState().canvasViewport;
    const view = renderWithHostAdapter(hostAdapter);
    const layer = view.container.querySelector<HTMLElement>(".canvas-drawing-layer");
    const chrome = view.container.querySelector<HTMLElement>(".canvas-mode-chrome");

    expect(chrome).toBeInTheDocument();
    expect(chrome).not.toContainElement(layer);
    expect(layer?.querySelector("canvas")).toBeInTheDocument();
    expect(layer?.querySelector("[data-testid='host-drawing-overlay']")).toBeInTheDocument();
    expect(view.container.querySelector("[data-testid='host-ui-overlay']")).not.toBeNull();
    expect(layer).toHaveAttribute("data-canvas-mode-crop-height", "48");
    expect(layer?.style.clipPath).toBe("inset(48px 0 0 0)");
    expect(renderHostDrawingOverlay).toHaveBeenLastCalledWith(
      { width: 500, height: 400 },
      { canvasModeChromeHeight: 48 }
    );
    expect(renderHostOverlay).toHaveBeenLastCalledWith(
      { width: 500, height: 400 },
      { canvasModeChromeHeight: 48, labelFontFamily: undefined, labelFontReady: true }
    );
    expect(useCadUiStore.getState().canvasViewport).toBe(canvasViewportBefore);

    fireEvent.pointerDown(chrome!, { button: 0, buttons: 1, clientX: 20, clientY: 20, pointerId: 1 });
    fireEvent.wheel(chrome!, { deltaY: 100 });
    expect(view.hostAdapter.flushSourceEditorOnCanvasPointerDown).not.toHaveBeenCalled();
    expect(view.hostAdapter.panCanvasViewport).not.toHaveBeenCalled();

    const normalHostAdapter = createFakeCanvasHostAdapter();
    act(() => {
      view.rerender(createElement(DrawingCanvas, {
        evaluation: evaluateElements(normalHostAdapter.elements),
        canvasFocusRef: createRef<HTMLDivElement>(),
        hostAdapter: normalHostAdapter
      }));
    });
    const restoredLayer = view.container.querySelector<HTMLElement>(".canvas-drawing-layer");
    expect(view.container.querySelector(".canvas-mode-chrome")).toBeNull();
    expect(restoredLayer).toHaveAttribute("data-canvas-mode-crop-height", "0");
    expect(restoredLayer?.style.clipPath).toBe("");
    expect(useCadUiStore.getState().canvasViewport).toBe(canvasViewportBefore);
  });

  it("uses the host adapter for preview and commit actions with one drag base", () => {
    const hostAdapter = createFakeCanvasHostAdapter();
    const evaluation = evaluateElements(hostAdapter.elements);
    const evaluationState: EvaluationEngineState = {
      evaluation,
      evaluationRevision: 0,
      evaluationRequestRevision: 0,
      mode: "reference",
      source: "reference",
      status: "idle",
      rustEligible: false,
      isStale: false,
      error: null
    };
    const view = render(createElement(DrawingCanvas, {
      evaluation,
      evaluationState,
      canvasFocusRef: createRef<HTMLDivElement>(),
      hostAdapter
    }));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    if (!viewport) throw new Error("Missing canvas viewport");

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 320,
      clientY: 260,
      pointerId: 1
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 320,
      clientY: 260,
      pointerId: 1
    });

    const pointActions = vi.mocked(hostAdapter.movePointElementByDelta).mock.calls;
    expect(pointActions).toHaveLength(2);
    expect(pointActions.map(([action]) => action.commitMode)).toEqual(["preview", "commit"]);
    expect(pointActions[0]?.[0].baseElements).toBe(hostAdapter.canonicalElements);
    expect(pointActions[1]?.[0].baseElements).toBe(hostAdapter.canonicalElements);
    expect(pointActions[1]?.[0].baseElements).toBe(pointActions[0]?.[0].baseElements);
    expect(hostAdapter.canonicalElements).toBe(useCadStore.getState().elements);
  });

  it("uses a current partial evaluation snapshot as the Bezier drag baseline", () => {
    const elements: CadElement[] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 100, y: 0 },
      {
        id: "curve",
        name: "Curve",
        type: "bezierCurve",
        activity: "visible",
        startPoint: { mode: "reference", pointId: "a" },
        startHandleAngleDeg: 0,
        startHandleLength: 30,
        intermediatePoints: [],
        endPoint: { mode: "reference", pointId: "b" },
        endHandleAngleDeg: 180,
        endHandleLength: 30
      },
      {
        id: "later-point",
        name: "Later point",
        type: "freePoint",
        activity: "visible",
        x: 10,
        y: 10
      }
    ];
    const evaluation = evaluateElements(elements, { evaluationLimitIndex: 3 });
    const hostAdapter = createFakeCanvasHostAdapter({
      elements,
      canonicalElements: elements,
      evaluationLimitIndex: 3,
      selectedElementId: "curve",
      selectedElementIds: ["curve"],
      getCurrentCanonicalDocument: () => ({
        elements,
        sourceRevision: 0,
        compiledDocumentRevision: 0,
        sourceText: "",
        docText: ""
      })
    });
    const evaluationState: EvaluationEngineState = {
      evaluation,
      evaluationRevision: 0,
      evaluationRequestRevision: 0,
      mode: "reference",
      source: "reference",
      status: "ready",
      rustEligible: false,
      isStale: false,
      error: null
    };
    const view = render(createElement(DrawingCanvas, {
      evaluation,
      evaluationState,
      canvasFocusRef: createRef<HTMLDivElement>(),
      hostAdapter
    }));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    if (!viewport) throw new Error("Missing canvas viewport");
    const control = worldToScreen({ x: 30, y: 0 }, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT);

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: control.x,
      clientY: control.y,
      pointerId: 1
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: control.x + 10,
      clientY: control.y,
      pointerId: 1
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: control.x + 10,
      clientY: control.y,
      pointerId: 1
    });

    const actions = vi.mocked(hostAdapter.moveBezierHandleByDelta).mock.calls;
    expect(actions).toHaveLength(2);
    expect(actions.map(([action]) => action.commitMode)).toEqual(["preview", "commit"]);
    expect(actions.every(([action]) => action.baseEvaluation === evaluation)).toBe(true);
    expect(actions.every(([action]) => action.baseElements === elements)).toBe(true);
  });

  it("notifies the passive frame observer after the current production draw", async () => {
    const revision = useCadStore.getState().compiledDocumentRevision;
    const wait = waitForCurrentDrawAndFrame(revision);
    renderDrawingCanvas();
    await wait.promise;
  });

  it("draws Bezier offset line segments as canvas Bezier curves", () => {
    const context = mockCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context as unknown as CanvasRenderingContext2D
    );
    useCadStore.setState({
      elements: [
        {
          id: "curve",
          name: "曲線",
          type: "bezierCurve",
          activity: "hidden",
          startPoint: { mode: "coordinate", x: 0, y: 0 },
          startHandleAngleDeg: 45,
          startHandleLength: 80,
          intermediatePoints: [],
          endPoint: { mode: "coordinate", x: 120, y: 0 },
          endHandleAngleDeg: 135,
          endHandleLength: 80
        },
        {
          id: "offset",
          name: "オフセット",
          type: "offsetLine",
          activity: "visible",
          baseLineIds: ["curve"],
          offset: 10,
          side: "right",
          closed: false
        }
      ],
      selectedElementId: "offset",
      selectedElementIds: ["offset"]
    });

    renderDrawingCanvas();

    expect(context.bezierCurveTo).toHaveBeenCalled();
  });

  it("toggles canvas point names from the canvas controls", () => {
    const { container, getByRole } = renderDrawingCanvas();

    const names = () => [...container.querySelectorAll("[data-element-identity]")].map(node => node.textContent);
    expect(names()).toEqual(["点B", "点C", "点A"]);

    fireEvent.click(getByRole("button", { name: "点名" }));

    expect(names()).toEqual(["点A"]);
    expect(useCadStore.getState().showCanvasPointNames).toBe(false);
  });

  it("toggles path direction arrows independently from the canvas controls", () => {
    const { container, getByRole } = renderDrawingCanvas();

    expect(useCadStore.getState().showCanvasDirectionArrows).toBe(false);
    expect(container.querySelectorAll("[data-canvas-direction-arrow]")).toHaveLength(0);
    fireEvent.click(getByRole("button", { name: "方向" }));
    expect(useCadStore.getState().showCanvasDirectionArrows).toBe(true);
    expect(container.querySelectorAll("[data-canvas-direction-arrow]").length).toBeGreaterThan(0);

    fireEvent.click(getByRole("button", { name: "方向" }));
    expect(useCadStore.getState().showCanvasDirectionArrows).toBe(false);
    expect(container.querySelectorAll("[data-canvas-direction-arrow]")).toHaveLength(0);
  });

  it("shows direction arrows only for visible evaluated paths", () => {
    useCadStore.setState({
      elements: sampleElements.map((element) => element.id === "line-bc"
        ? { ...element, activity: "hidden" }
        : element),
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null,
      showCanvasDirectionArrows: true
    });

    const { container } = renderDrawingCanvas();
    const visibleArrowIds = [...container.querySelectorAll<SVGPolygonElement>("[data-canvas-direction-arrow]")]
      .map((arrow) => arrow.getAttribute("data-canvas-direction-arrow"));

    expect(visibleArrowIds).toContain("line-ab");
    expect(visibleArrowIds).not.toContain("line-bc");
    expect(visibleArrowIds).not.toContain("point-a");
  });

  it("uses the semantic Canvas selection color for selected line overlays", () => {
    useCadStore.setState({
      elements: sampleElements.map((element): CadElement =>
        element.id === "line-ab" ? ({ ...element, colorId: "cut-red" } as unknown as CadElement) : element
      ),
      selectedElementId: "line-ab",
      selectedElementIds: ["line-ab"]
    });

    const { container } = renderDrawingCanvas();
    const selectedLine = container.querySelector(".overlay-selected-line");

    expect(selectedLine).toHaveClass("overlay-selected-line");
    expect(container.querySelector(".drawing-overlay")?.getAttribute("style")).toContain(
      "--canvas-selection: rgb(15 118 110 / 80%)"
    );
  });

  it("uses the semantic Canvas selection color for selected point overlays", () => {
    useCadStore.setState({
      elements: sampleElements.map((element): CadElement =>
        element.id === "point-a" ? ({ ...element, colorId: "guide-blue" } as unknown as CadElement) : element
      ),
      selectedElementId: "point-a",
      selectedElementIds: ["point-a"]
    });

    const { container } = renderDrawingCanvas();
    const selectedPoint = container.querySelector(".overlay-selected-point");
    const selectedPointGlow = container.querySelector(".overlay-selected-point-glow");

    expect(selectedPoint).toHaveAttribute("r", "3.5");
    expect(selectedPoint).toHaveClass("overlay-selected-point");
    expect(selectedPointGlow).toHaveAttribute("r", "9");
    expect(selectedPointGlow).toHaveClass("overlay-selected-point-glow");
  });

  it("hides all normal point overlays when point presentation is disabled", () => {
    const { container, getByRole } = renderDrawingCanvas();

    expect(container.querySelectorAll(".overlay-draggable-point")).toHaveLength(3);

    fireEvent.click(getByRole("button", { name: "点" }));

    expect(container.querySelectorAll(".overlay-draggable-point")).toHaveLength(0);
    expect(useCadStore.getState().showCanvasPoints).toBe(false);

    fireEvent.click(getByRole("button", { name: "点" }));

    expect(container.querySelectorAll(".overlay-draggable-point")).toHaveLength(3);
    expect(useCadStore.getState().showCanvasPoints).toBe(true);
  });

  it("does not hit an otherwise presented point at its normal location when point presentation is disabled", () => {
    const pointElement: CadElement = {
      id: "point-only",
      name: "Point only",
      type: "freePoint",
      activity: "visible",
      x: 0,
      y: 0
    };
    const selectElement = vi.fn();
    const { viewport } = renderWithHostAdapter({
      elements: [pointElement],
      canonicalElements: [pointElement],
      selectedElementId: null,
      selectedElementIds: [],
      showCanvasPoints: false,
      selectElement
    });
    const screen = screenFor({ x: pointElement.x as number, y: pointElement.y as number });

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: screen.x,
      clientY: screen.y,
      pointerId: 1
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: screen.x,
      clientY: screen.y,
      pointerId: 1
    });

    expect(selectElement).not.toHaveBeenCalled();
  });
});

describe("hitTestCanvasGeometry", () => {
  const start = point("point-a", 0, 0);
  const end = point("point-b", 100, 0);
  const baseLine = line("line-ab", start, end);

  it("selects a visible point within the point hit radius", () => {
    expect(
      hitTestCanvasGeometry({
        screen: { x: 54, y: 54 },
        lines: [],
        points: [{ point: start, screen: { x: 50, y: 50 } }]
      })
    ).toBe("point-a");
  });

  it("selects a visible line within the line hit distance", () => {
    expect(
      hitTestCanvasGeometry({
        screen: { x: 70, y: 55 },
        lines: [{ line: baseLine, start: { x: 20, y: 50 }, end: { x: 120, y: 50 } }],
        points: []
      })
    ).toBe("line-ab");
  });

  it("prefers points over lines when both are hit", () => {
    expect(
      hitTestCanvasGeometry({
        screen: { x: 50, y: 50 },
        lines: [{ line: baseLine, start: { x: 20, y: 50 }, end: { x: 120, y: 50 } }],
        points: [{ point: start, screen: { x: 50, y: 50 } }]
      })
    ).toBe("point-a");
  });

  it("uses later drawn same-kind geometry when hit targets overlap", () => {
    const laterPoint = point("point-c", 0, 0);

    expect(
      hitTestCanvasGeometry({
        screen: { x: 50, y: 50 },
        lines: [],
        points: [
          { point: start, screen: { x: 50, y: 50 } },
          { point: laterPoint, screen: { x: 50, y: 50 } }
        ]
      })
    ).toBe("point-c");
  });

  it("selects a visible Bezier curve within the curve hit distance", () => {
    const curve = bezierCurve("curve-ab", start, end);

    expect(
      hitTestCanvasGeometry({
        screen: { x: 70, y: 50 },
        lines: [],
        curves: [
          {
            curve,
            points: [
              { x: 20, y: 50 },
              { x: 120, y: 50 }
            ]
          }
        ],
        points: []
      })
    ).toBe("curve-ab");
  });

  it("selects an image inside its transformed screen corners", () => {
    expect(
      hitTestCanvasGeometry({
        screen: { x: 70, y: 70 },
        lines: [],
        images: [
          {
            image: { elementId: "image" },
            corners: [
              { x: 50, y: 50 },
              { x: 100, y: 50 },
              { x: 100, y: 100 },
              { x: 50, y: 100 }
            ]
          }
        ],
        points: []
      })
    ).toBe("image");
  });

  it("ignores hidden or unevaluated geometry because it is omitted from hit-test input", () => {
    expect(
      hitTestCanvasGeometry({
        screen: { x: 50, y: 50 },
        lines: [],
        points: []
      })
    ).toBeNull();
  });
});

describe("DrawingCanvas point dragging", () => {
  it("keeps the axis feedback absent at idle and shows the fixed bottom-right hint during a point drag", () => {
    const { container, viewport } = renderDrawingCanvas();
    const feedback = () => container.querySelector<HTMLElement>("[data-point-drag-axis-lock-feedback]");
    const hint = () => container.querySelector<HTMLElement>("[data-point-drag-axis-lock-hint]");

    expect(feedback()).toBeNull();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });

    expect(feedback()).not.toBeNull();
    expect(hint()).toHaveTextContent(/^Hold Shift for Horizontal \/ Vertical$/);
    expect(hint()).toHaveAttribute("data-point-drag-axis-lock-hint-position", "bottom-right");
    expect(hint()).toHaveStyle({ right: "0px", bottom: "0px" });
    expect(feedback()).toHaveStyle({ pointerEvents: "none" });
    expect(container.querySelector("[data-point-drag-axis-guide]")).toBeNull();

    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 320,
      clientY: 270,
      pointerId: 1
    });
    expect(hint()).toHaveStyle({ right: "0px", bottom: "0px" });

    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 320,
      clientY: 270,
      pointerId: 1
    });
    expect(feedback()).toBeNull();
  });

  it("does not retain cursor-following positioning state", () => {
    const { container, viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });

    const hint = container.querySelector<HTMLElement>("[data-point-drag-axis-lock-hint]");
    if (!hint) throw new Error("Missing point drag hint");
    expect(hint.style.right).toBe("0px");
    expect(hint.style.left).toBe("");
    expect(hint.style.top).toBe("");
    expect(hint.style.bottom).toBe("0px");
    expect(hint).toHaveAttribute("data-point-drag-axis-lock-hint-position", "bottom-right");

    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 420,
      clientY: 340,
      pointerId: 1
    });
    expect(hint.style.right).toBe("0px");
    expect(hint.style.left).toBe("");
    expect(hint.style.top).toBe("");

    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 420,
      clientY: 340,
      pointerId: 1
    });
  });

  it("seeds Shift from pointerdown, switches the guide with the dominant axis, and releases to free movement", () => {
    const { container, hostAdapter, viewport } = renderWithHostAdapter();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1,
      shiftKey: true
    });

    const xAction = container.querySelector<HTMLElement>('[data-point-drag-axis-lock-hint] [data-axis="x"]');
    expect(xAction).toHaveClass("is-active");
    expect(container.querySelector('[data-point-drag-axis-guide="x"]')).not.toBeNull();
    expect(container.querySelector('[data-point-drag-axis-guide="y"]')).toBeNull();
    expect(hostAdapter.previewCanvasSelection).toHaveBeenCalledWith(
      expect.anything(),
      "point-a",
      "add"
    );

    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 330,
      clientY: 260,
      pointerId: 1
    });
    expect(container.querySelector('[data-point-drag-axis-guide="x"]')).not.toBeNull();
    expect(container.querySelector('[data-point-drag-axis-guide="y"]')).toBeNull();
    expect(hostAdapter.movePointElementByDelta).toHaveBeenLastCalledWith(
      expect.objectContaining({ dx: 30, dy: 0, commitMode: "preview" })
    );

    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 310,
      clientY: 290,
      pointerId: 1
    });
    expect(container.querySelector('[data-point-drag-axis-guide="x"]')).toBeNull();
    const yGuide = container.querySelector<SVGLineElement>('[data-point-drag-axis-guide="y"]');
    expect(yGuide).not.toBeNull();
    expect(yGuide).toHaveAttribute("x1", "300");
    expect(yGuide).toHaveAttribute("x2", "300");
    expect(hostAdapter.movePointElementByDelta).toHaveBeenLastCalledWith(
      expect.objectContaining({ dx: 0, dy: -40, commitMode: "preview" })
    );

    fireEvent.keyUp(window, { key: "Shift" });

    expect(container.querySelector('[data-point-drag-axis-guide]')).toBeNull();
    expect(container.querySelector("[data-point-drag-axis-lock-hint]")).toHaveTextContent(
      /^Hold Shift for Horizontal \/ Vertical$/
    );
    expect(hostAdapter.movePointElementByDelta).toHaveBeenLastCalledWith(
      expect.objectContaining({ dx: 10, dy: -40, commitMode: "preview" })
    );

    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 310,
      clientY: 290,
      pointerId: 1
    });
  });

  it("activates Shift pressed during an active point drag", () => {
    const { container, viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 320,
      clientY: 260,
      pointerId: 1
    });
    fireEvent.keyDown(window, { key: "Shift" });

    const xAction = container.querySelector<HTMLElement>('[data-point-drag-axis-lock-hint] [data-axis="x"]');
    const xGuide = container.querySelector<SVGLineElement>('[data-point-drag-axis-guide="x"]');
    expect(xAction).toHaveClass("is-active");
    expect(xGuide).toHaveAttribute("x1", "0");
    expect(xGuide).toHaveAttribute("x2", "500");
    expect(xGuide).toHaveAttribute("y1", "250");
    expect(xGuide).toHaveAttribute("y2", "250");

    fireEvent.keyUp(window, { key: "Shift" });

    expect(xAction).not.toHaveClass("is-active");
    expect(container.querySelector('[data-point-drag-axis-guide="x"]')).toBeNull();
    expect(container.querySelector("[data-point-drag-axis-lock-hint]")).not.toBeNull();

    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 320,
      clientY: 260,
      pointerId: 1
    });
  });

  it("does not activate a point-drag axis lock for X or Y", () => {
    const { container, hostAdapter, viewport } = renderWithHostAdapter();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    fireEvent.keyDown(window, { key: "x" });
    fireEvent.keyDown(window, { key: "y" });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 320,
      clientY: 260,
      pointerId: 1
    });

    expect(container.querySelector('[data-point-drag-axis-guide]')).toBeNull();
    expect(hostAdapter.movePointElementByDelta).toHaveBeenLastCalledWith(
      expect.objectContaining({ dx: 20, dy: -10, commitMode: "preview" })
    );

    fireEvent.keyUp(window, { key: "y" });
    fireEvent.keyUp(window, { key: "x" });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 320,
      clientY: 260,
      pointerId: 1
    });
  });

  it("uses horizontal for equal Shift displacement", () => {
    const { container, viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1,
      shiftKey: true
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 320,
      clientY: 270,
      pointerId: 1
    });

    expect(container.querySelector('[data-axis="x"]')).toHaveClass("is-active");
    expect(container.querySelector('[data-axis="y"]')).not.toHaveClass("is-active");
    expect(container.querySelector('[data-point-drag-axis-guide="x"]')).not.toBeNull();
    expect(container.querySelector('[data-point-drag-axis-guide="y"]')).toBeNull();

    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 320,
      clientY: 270,
      pointerId: 1
    });
  });

  it("clears active axis feedback on window blur but keeps the point hint until pointerup", () => {
    const { container, viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    fireEvent.keyDown(window, { key: "Shift" });
    expect(container.querySelector('[data-point-drag-axis-guide="x"]')).not.toBeNull();

    fireEvent.blur(window);

    expect(container.querySelector('[data-point-drag-axis-guide]')).toBeNull();
    expect(container.querySelector('[data-point-drag-axis-lock-hint]')).not.toBeNull();

    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
  });

  it("clears point feedback on pointer cancel and rejected preview mutation", () => {
    const cancelled = renderDrawingCanvas();
    fireEvent.pointerDown(cancelled.viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    fireEvent.keyDown(window, { key: "Shift" });
    expect(cancelled.container.querySelector("[data-point-drag-axis-lock-feedback]")).not.toBeNull();
    fireEvent.pointerCancel(cancelled.viewport, {
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    expect(cancelled.container.querySelector("[data-point-drag-axis-lock-feedback]")).toBeNull();
    fireEvent.keyUp(window, { key: "Shift" });
    cancelled.unmount();

    const rejected = renderWithHostAdapter({
      movePointElementByDelta: vi.fn<CanvasHostAdapter["movePointElementByDelta"]>(() => ({ status: "rejected" }))
    });
    fireEvent.pointerDown(rejected.viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    expect(rejected.container.querySelector("[data-point-drag-axis-lock-feedback]")).not.toBeNull();
    fireEvent.pointerMove(rejected.viewport, {
      buttons: 1,
      clientX: 320,
      clientY: 270,
      pointerId: 1
    });
    expect(rejected.container.querySelector("[data-point-drag-axis-lock-feedback]")).toBeNull();
  });

  it("does not show the point hint during a Bezier handle drag", () => {
    useCadStore.setState({
      selectedElementId: "curve-ac",
      selectedElementIds: ["curve-ac"]
    });
    const { container, viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 345,
      clientY: 250,
      pointerId: 1
    });

    expect(container.querySelector("[data-point-drag-axis-lock-hint]")).toBeNull();
    expect(container.querySelector("[data-point-drag-axis-lock-feedback]")).toBeNull();

    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 345,
      clientY: 250,
      pointerId: 1
    });
  });

  it("releases Bezier pointer capture and clears drag state after a rejected preview", () => {
    useCadStore.setState({
      selectedElementId: "curve-ac",
      selectedElementIds: ["curve-ac"]
    });
    const moveBezierHandleByDelta = vi.fn<CanvasHostAdapter["moveBezierHandleByDelta"]>(() => ({ status: "rejected" }));
    const { viewport } = renderWithHostAdapter({ moveBezierHandleByDelta });

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 345,
      clientY: 250,
      pointerId: 1
    });
    expect(viewport).toHaveClass("is-bezier-handle-dragging");
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 355,
      clientY: 240,
      pointerId: 1
    });

    expect(moveBezierHandleByDelta).toHaveBeenCalledWith(expect.objectContaining({ commitMode: "preview" }));
    expect(viewport).not.toHaveClass("is-bezier-handle-dragging");
    expect(vi.mocked(HTMLElement.prototype.setPointerCapture)).toHaveBeenCalledWith(1);
    expect(vi.mocked(HTMLElement.prototype.releasePointerCapture)).toHaveBeenCalledWith(1);
  });

  it("does not show the point hint during point reference picking", () => {
    useCadStore.setState({
      activePointPickTarget: {
        elementId: "line-ab",
        parameterKey: "startPoint"
      }
    });
    activatePointPickModeForTest();
    const { container, viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });

    expect(container.querySelector("[data-point-drag-axis-lock-hint]")).toBeNull();
  });

  it("only shows Bezier handles for the primary selected curve", () => {
    const { container, unmount } = renderDrawingCanvas();
    expect(container.querySelectorAll(".overlay-bezier-handle-point")).toHaveLength(0);
    unmount();

    useCadStore.setState({
      selectedElementId: "curve-ac",
      selectedElementIds: ["curve-ac"]
    });
    const selected = renderDrawingCanvas();

    expect(selected.container.querySelectorAll(".overlay-bezier-handle-line")).toHaveLength(2);
    expect(selected.container.querySelectorAll(".overlay-bezier-handle-point")).toHaveLength(2);
  });

  it("#2951 modifier clicks on a proved Bezier control select its owning curve and preserve the exact control role", () => {
    const elements=bezierShiftTestElements();
    const selectElement=vi.fn<CanvasHostAdapter["selectElement"]>();
    const moveBezierHandleByDelta=vi.fn<CanvasHostAdapter["moveBezierHandleByDelta"]>(()=>({status:"applied"}));
    const {container,viewport}=renderWithHostAdapter({
      elements,canonicalElements:elements,selectedElementId:"curve-ac",selectedElementIds:["curve-ac"],
      showCanvasDraggableTargets:true,draggableSourceProof:e=>e.id==="curve-ac",selectElement,moveBezierHandleByDelta
    });
    const marker=container.querySelector('[data-draggable-handle="curve-ac:start"] .overlay-bezier-handle-point')!;
    const clientX=Number(marker.getAttribute("cx")),clientY=Number(marker.getAttribute("cy"));
    for(const [key,mode,pointerId] of [["shiftKey","add",2],["ctrlKey","toggle",3]] as const){
      fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX,clientY,pointerId,[key]:true});
      fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX,clientY,pointerId,[key]:true});
      expect(selectElement).toHaveBeenLastCalledWith("curve-ac",mode);
    }
    expect(moveBezierHandleByDelta).toHaveBeenCalledTimes(2);
    expect(moveBezierHandleByDelta.mock.calls.map(([call])=>[call.elementId,call.bezierHandleRole,Math.abs(call.dx),Math.abs(call.dy),call.angleLocked])).toEqual([
      ["curve-ac","start",0,0,true],["curve-ac","start",0,0,false]
    ]);
  });

  it("drags a selected Bezier start handle on the canvas", () => {
    useCadStore.setState({
      selectedElementId: "curve-ac",
      selectedElementIds: ["curve-ac"]
    });
    const { viewport } = renderDrawingCanvas();

    dragPoint(viewport, {
      fromX: 345,
      fromY: 250,
      toX: 345,
      toY: 205
    });

    const curve = useCadStore.getState().elements.find((element) => element.id === "curve-ac");
    expect(curve).toMatchObject({ type: "bezierCurve" });
    if (curve?.type !== "bezierCurve") throw new Error("Expected a Bezier curve");
    expect(curve.startHandleAngleDeg).toBeCloseTo(45);
    expect(curve.startHandleLength).toBeCloseTo(63.63961030678928);
    expect(useCadStore.getState().past).toHaveLength(1);

    act(() => { useCadDocumentStore.getState().undo(); });
    const undone = useCadStore.getState().elements.find((element) => element.id === "curve-ac");
    expect(undone).toMatchObject({ type: "bezierCurve", startHandleAngleDeg: 0, startHandleLength: 45 });
    act(() => { useCadDocumentStore.getState().redo(); });
    const redone = useCadStore.getState().elements.find((element) => element.id === "curve-ac");
    expect(redone).toMatchObject({
      type: "bezierCurve",
      startHandleAngleDeg: 45,
      startHandleLength: 63.63961030678928
    });
  });

  it.each<CanvasTestBezierHandleRole>([
    "start",
    "end",
    "intermediateIncoming",
    "intermediateOutgoing"
  ])("keeps the %s Bezier handle tangent angle with Shift and changes its length", (role) => {
    const elements = installBezierShiftTestDocument();
    const evaluation = evaluateElements(elements);
    const before = bezierHandlePointsFor(evaluation, role);
    const originalAngle = bezierControlAngleFor(evaluation, role);
    const originalLength = Math.hypot(before.control.x - before.anchor.x, before.control.y - before.anchor.y);
    const radialDistance = 12;
    const tangentDistance = 8;
    const unitX = (before.control.x - before.anchor.x) / originalLength;
    const unitY = (before.control.y - before.anchor.y) / originalLength;
    const worldDx = unitX * radialDistance - unitY * tangentDistance;
    const worldDy = unitY * radialDistance + unitX * tangentDistance;
    const start = worldToScreen(before.control, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT);
    const end = worldToScreen(
      { x: before.control.x + worldDx, y: before.control.y + worldDy },
      { width: 500, height: 400 },
      DEFAULT_CANVAS_VIEWPORT
    );
    const { moveBezierHandleByDelta, results } = captureBezierMoves();
    const { container, viewport } = renderWithHostAdapter({ moveBezierHandleByDelta });
    const intermediatePointId = role === "intermediateIncoming" || role === "intermediateOutgoing"
      ? "mid-b"
      : undefined;

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: start.x,
      clientY: start.y,
      pointerId: 1,
      shiftKey: true
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: end.x,
      clientY: end.y,
      pointerId: 1,
      shiftKey: true
    });
    expect(container.querySelector("[data-point-drag-axis-lock-feedback]")).toBeNull();
    expect(container.querySelector("[data-point-drag-axis-lock-hint]")).toBeNull();
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: end.x,
      clientY: end.y,
      pointerId: 1,
      shiftKey: true
    });

    const actions = moveBezierHandleByDelta.mock.calls.map(([action]) => action);
    expect(actions).toHaveLength(2);
    expect(actions.map(({ commitMode, angleLocked, distanceLocked }) => ({
      commitMode,
      angleLocked,
      distanceLocked
    }))).toEqual([
      { commitMode: "preview", angleLocked: true, distanceLocked: false },
      { commitMode: "commit", angleLocked: true, distanceLocked: false }
    ]);
    for (const action of actions) {
      expect(action).toMatchObject({ elementId: "curve-ac", bezierHandleRole: role, intermediatePointId });
      expect(action.dx).toBeCloseTo(worldDx);
      expect(action.dy).toBeCloseTo(worldDy);
    }

    expect(results).toHaveLength(2);
    for (const result of results) {
      const resultEvaluation = evaluateElements(result);
      const resultPoints = bezierHandlePointsFor(resultEvaluation, role);
      const resultLength = Math.hypot(
        resultPoints.control.x - resultPoints.anchor.x,
        resultPoints.control.y - resultPoints.anchor.y
      );
      expect(bezierControlAngleFor(resultEvaluation, role)).toBeCloseTo(originalAngle);
      expect(resultLength).toBeCloseTo(originalLength + radialDistance);
      const angleToNearestAxis = Math.min(...[0, 90, 180, 270].map((axis) =>
        Math.abs(normalizedDegrees(originalAngle - axis + 180) - 180)
      ));
      expect(angleToNearestAxis).toBeGreaterThan(1);
    }
  });

  it.each<CanvasTestBezierHandleRole>([
    "start",
    "end",
    "intermediateIncoming",
    "intermediateOutgoing"
  ])("crosses zero from a negative %s handle and commits the last signed preview", (role) => {
    const elements = bezierShiftTestElements().map((element) => {
      if (element.id !== "curve-ac" || element.type !== "bezierCurve") return element;
      return {
        ...element,
        startHandleLength: role === "start" ? -24 : element.startHandleLength,
        endHandleLength: role === "end" ? -24 : element.endHandleLength,
        intermediatePoints: element.intermediatePoints.map((intermediate) => ({
          ...intermediate,
          incomingHandleLength: role === "intermediateIncoming"
            ? -24
            : role === "intermediateOutgoing" ? 80 : intermediate.incomingHandleLength,
          outgoingHandleLength: role === "intermediateOutgoing"
            ? -24
            : role === "intermediateIncoming" ? 80 : intermediate.outgoingHandleLength
        }))
      };
    });
    installBezierShiftTestDocument(elements);
    const baseEvaluation = evaluateElements(elements);
    const before = bezierHandlePointsFor(baseEvaluation, role);
    const authoredAngleDeg = bezierAuthoredHandleAngleFor(curveElementFrom(elements), role);
    if (typeof authoredAngleDeg !== "number") throw new Error("Expected a numeric authored handle angle");
    const axisAngleDeg = authoredAngleDeg + bezierHandleStoredAngleOffset(role);
    const axisAngleRad = (axisAngleDeg * Math.PI) / 180;
    const unit = { x: Math.cos(axisAngleRad), y: Math.sin(axisAngleRad) };
    const start = worldToScreen(before.control, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT);
    const screenTargetForProjection = (projectedDelta: number) => worldToScreen({
      x: before.control.x + unit.x * projectedDelta,
      y: before.control.y + unit.y * projectedDelta
    }, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT);
    const positiveSideTarget = screenTargetForProjection(40);
    const stillNegativeTarget = screenTargetForProjection(10);
    const { moveBezierHandleByDelta, results } = captureBezierMoves();
    const { viewport } = renderWithHostAdapter({ moveBezierHandleByDelta });
    const intermediatePointId = role === "intermediateIncoming" || role === "intermediateOutgoing"
      ? "mid-b"
      : undefined;

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: start.x,
      clientY: start.y,
      pointerId: 1,
      shiftKey: true
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: positiveSideTarget.x,
      clientY: positiveSideTarget.y,
      pointerId: 1,
      shiftKey: true
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: stillNegativeTarget.x,
      clientY: stillNegativeTarget.y,
      pointerId: 1,
      shiftKey: true
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: positiveSideTarget.x,
      clientY: positiveSideTarget.y,
      pointerId: 1,
      shiftKey: true
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: positiveSideTarget.x,
      clientY: positiveSideTarget.y,
      pointerId: 1,
      shiftKey: true
    });

    expect(moveBezierHandleByDelta).toHaveBeenCalledTimes(4);
    const actions = moveBezierHandleByDelta.mock.calls.map(([action]) => action);
    expect(actions.map(({ bezierHandleRole }) => bezierHandleRole)).toEqual([
      role,
      role,
      role,
      role
    ]);
    expect(actions.map(({ intermediatePointId: actionIntermediatePointId }) => actionIntermediatePointId)).toEqual([
      intermediatePointId,
      intermediatePointId,
      intermediatePointId,
      intermediatePointId
    ]);
    expect(actions.map(({ commitMode }) => commitMode)).toEqual([
      "preview",
      "preview",
      "preview",
      "commit"
    ]);
    expect(results).toHaveLength(4);
    for (const index of [0, 2, 3]) {
      const curve = curveElementFrom(results[index]!);
      expect(bezierSignedHandleLengthFor(curve, role)).toBeCloseTo(16);
      expect(bezierAuthoredHandleAngleFor(curve, role)).toBe(authoredAngleDeg);
    }
    expect(bezierSignedHandleLengthFor(curveElementFrom(results[1]!), role)).toBeCloseTo(-14);
    expect(bezierAuthoredHandleAngleFor(curveElementFrom(results[1]!), role)).toBe(authoredAngleDeg);
    expect(results[3]).toEqual(results[2]);
  });

  it("recomputes Bezier preview immediately for Shift transitions from the original drag base", () => {
    const elements = installBezierShiftTestDocument();
    const baseEvaluation = evaluateElements(elements);
    const before = bezierHandlePointsFor(baseEvaluation, "start");
    const originalAngle = bezierControlAngleFor(baseEvaluation, "start");
    const originalLength = Math.hypot(before.control.x - before.anchor.x, before.control.y - before.anchor.y);
    const start = worldToScreen(before.control, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT);
    const firstTarget = { clientX: start.x + 12, clientY: start.y + 16 };
    const secondTarget = { clientX: start.x - 8, clientY: start.y - 20 };
    const { moveBezierHandleByDelta, results } = captureBezierMoves();
    const { container, viewport } = renderWithHostAdapter({ moveBezierHandleByDelta });

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: start.x,
      clientY: start.y,
      pointerId: 1
    });
    fireEvent.pointerMove(viewport, { buttons: 1, ...firstTarget, pointerId: 1 });

    const firstFreeAction = moveBezierHandleByDelta.mock.calls[0]?.[0];
    expect(firstFreeAction).toMatchObject({ angleLocked: false, distanceLocked: false, commitMode: "preview" });
    expect(bezierControlAngleFor(evaluateElements(results[0] ?? []), "start")).not.toBeCloseTo(originalAngle);
    expect(curveElementFrom(results[0] ?? []).startHandleLength).not.toBeCloseTo(originalLength);

    fireEvent.keyDown(window, { key: "Shift" });
    expect(moveBezierHandleByDelta).toHaveBeenCalledTimes(2);
    expect(moveBezierHandleByDelta.mock.calls[1]?.[0]).toMatchObject({
      dx: 12,
      dy: -16,
      angleLocked: true,
      distanceLocked: false,
      commitMode: "preview"
    });
    expect(container.querySelector("[data-point-drag-axis-lock-feedback]")).toBeNull();
    expect(container.querySelector("[data-point-drag-axis-lock-hint]")).toBeNull();
    expect(bezierControlAngleFor(evaluateElements(results[1] ?? []), "start")).toBeCloseTo(originalAngle);

    fireEvent.keyUp(window, { key: "Shift" });
    expect(moveBezierHandleByDelta).toHaveBeenCalledTimes(3);
    expect(moveBezierHandleByDelta.mock.calls[2]?.[0]).toMatchObject({
      dx: 12,
      dy: -16,
      angleLocked: false,
      distanceLocked: false,
      commitMode: "preview"
    });
    expect(results[2]).toEqual(results[0]);

    fireEvent.pointerMove(viewport, { buttons: 1, ...secondTarget, pointerId: 1 });
    const secondFreePreview = moveBezierHandleByDelta.mock.calls[3]?.[0];
    expect(secondFreePreview).toMatchObject({ dx: -8, dy: 20, angleLocked: false, distanceLocked: false });
    fireEvent.keyDown(window, { key: "Shift" });
    const secondLockedPreview = moveBezierHandleByDelta.mock.calls[4]?.[0];
    expect(secondLockedPreview).toMatchObject({ dx: -8, dy: 20, angleLocked: true, distanceLocked: false });
    const lockedResult = results[4];
    expect(bezierControlAngleFor(evaluateElements(lockedResult ?? []), "start")).toBeCloseTo(originalAngle);

    fireEvent.keyUp(window, { key: "Shift" });
    expect(results[5]).toEqual(results[3]);
    fireEvent.keyDown(window, { key: "Shift" });
    expect(results[6]).toEqual(results[4]);
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      ...secondTarget,
      pointerId: 1,
      shiftKey: true
    });

    const commit = moveBezierHandleByDelta.mock.calls[7]?.[0];
    expect(commit).toMatchObject({
      dx: secondLockedPreview?.dx,
      dy: secondLockedPreview?.dy,
      angleLocked: true,
      distanceLocked: false,
      commitMode: "commit"
    });
    expect(results[7]).toEqual(results[6]);
  });

  it("clears a Bezier Shift lock on window blur before matching the commit", () => {
    const elements = installBezierShiftTestDocument();
    const evaluation = evaluateElements(elements);
    const before = bezierHandlePointsFor(evaluation, "start");
    const start = worldToScreen(before.control, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT);
    const target = { clientX: start.x + 12, clientY: start.y + 16 };
    const { moveBezierHandleByDelta, results } = captureBezierMoves();
    const { viewport } = renderWithHostAdapter({ moveBezierHandleByDelta });

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: start.x,
      clientY: start.y,
      pointerId: 1
    });
    fireEvent.pointerMove(viewport, { buttons: 1, ...target, pointerId: 1 });
    fireEvent.keyDown(window, { key: "Shift" });
    expect(moveBezierHandleByDelta.mock.calls[1]?.[0]).toMatchObject({ angleLocked: true, distanceLocked: false });

    fireEvent.blur(window);
    expect(moveBezierHandleByDelta.mock.calls[2]?.[0]).toMatchObject({
      dx: 12,
      dy: -16,
      angleLocked: false,
      distanceLocked: false,
      commitMode: "preview"
    });
    fireEvent.pointerUp(viewport, { buttons: 0, ...target, pointerId: 1 });

    expect(moveBezierHandleByDelta.mock.calls[3]?.[0]).toMatchObject({
      dx: 12,
      dy: -16,
      angleLocked: false,
      distanceLocked: false,
      commitMode: "commit"
    });
    expect(results[2]).toEqual(results[0]);
    expect(results[3]).toEqual(results[2]);
  });

  it("keeps pointerdown Shift for a Bezier drag released before deferred evaluation", async () => {
    const elements = installBezierShiftTestDocument();
    const evaluation = evaluateElements(elements);
    const before = bezierHandlePointsFor(evaluation, "start");
    const originalAngle = bezierControlAngleFor(evaluation, "start");
    const originalLength = Math.hypot(before.control.x - before.anchor.x, before.control.y - before.anchor.y);
    const start = worldToScreen(before.control, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT);
    const target = { clientX: start.x + 12, clientY: start.y + 16 };
    const { moveBezierHandleByDelta, results } = captureBezierMoves();
    const hostAdapter = createFakeCanvasHostAdapter({
      elements,
      canonicalElements: elements,
      selectedElementId: "curve-ac",
      selectedElementIds: ["curve-ac"],
      moveBezierHandleByDelta,
      getCurrentCanonicalDocument: () => ({
        elements,
        sourceRevision: 0,
        compiledDocumentRevision: 0,
        sourceText: "",
        docText: ""
      })
    });
    const canvasFocusRef = createRef<HTMLDivElement>();
    const staleEvaluationState: EvaluationEngineState = {
      evaluation,
      evaluationRevision: 1,
      evaluationRequestRevision: 1,
      mode: "reference",
      source: "reference",
      status: "ready",
      rustEligible: false,
      isStale: false,
      error: null
    };
    const view = render(createElement(DrawingCanvas, {
      evaluation,
      evaluationState: staleEvaluationState,
      canvasFocusRef,
      hostAdapter
    }));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    if (!viewport) throw new Error("Missing canvas viewport");

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: start.x,
      clientY: start.y,
      pointerId: 1,
      shiftKey: true
    });
    fireEvent.pointerMove(viewport, { buttons: 1, ...target, pointerId: 1, shiftKey: true });
    fireEvent.pointerUp(viewport, { buttons: 0, ...target, pointerId: 1, shiftKey: true });
    fireEvent.keyUp(window, { key: "Shift" });
    expect(moveBezierHandleByDelta).not.toHaveBeenCalled();

    const currentEvaluationState: EvaluationEngineState = {
      ...staleEvaluationState,
      evaluationRevision: 0,
      evaluationRequestRevision: 0
    };
    await act(async () => {
      view.rerender(createElement(DrawingCanvas, {
        evaluation,
        evaluationState: currentEvaluationState,
        canvasFocusRef,
        hostAdapter
      }));
    });

    const commit = moveBezierHandleByDelta.mock.calls[0]?.[0];
    expect(commit).toMatchObject({
      elementId: "curve-ac",
      bezierHandleRole: "start",
      dx: 12,
      dy: -16,
      angleLocked: true,
      distanceLocked: false,
      commitMode: "commit"
    });
    const movedEvaluation = evaluateElements(results[0] ?? []);
    expect(bezierControlAngleFor(movedEvaluation, "start")).toBeCloseTo(originalAngle);
    expect(curveElementFrom(results[0] ?? []).startHandleLength).not.toBeCloseTo(originalLength);
  });

  it("keeps Shift angle lock through the native pointer boundary fallback", async () => {
    const elements = installBezierShiftTestDocument();
    const evaluation = evaluateElements(elements);
    const before = bezierHandlePointsFor(evaluation, "start");
    const originalAngle = bezierControlAngleFor(evaluation, "start");
    const start = worldToScreen(before.control, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT);
    const target = { clientX: start.x + 12, clientY: start.y + 16 };
    const { moveBezierHandleByDelta, results } = captureBezierMoves();
    const container = document.createElement("div");
    document.body.append(container);
    const blockReactPointerBoundary = (event: Event) => event.stopImmediatePropagation();
    const pointerEvents = ["pointerdown", "pointermove", "pointerup", "pointercancel", "lostpointercapture"];
    pointerEvents.forEach((eventName) => container.addEventListener(eventName, blockReactPointerBoundary));

    try {
      const { viewport } = renderWithHostAdapter({ moveBezierHandleByDelta }, {
        nativePointerBoundaryFallback: true,
        container
      });
      await act(async () => {
        fireEvent.pointerDown(viewport, {
          button: 0,
          buttons: 1,
          clientX: start.x,
          clientY: start.y,
          pointerId: 1,
          shiftKey: true
        });
        await Promise.resolve();
      });
      await act(async () => {
        fireEvent.pointerMove(viewport, { buttons: 1, ...target, pointerId: 1, shiftKey: true });
        await Promise.resolve();
      });
      await act(async () => {
        fireEvent.pointerUp(viewport, { buttons: 0, ...target, pointerId: 1, shiftKey: true });
        await Promise.resolve();
      });

      const actions = moveBezierHandleByDelta.mock.calls.map(([action]) => action);
      expect(actions).toHaveLength(2);
      expect(actions.map(({ angleLocked, distanceLocked, commitMode }) => ({
        angleLocked,
        distanceLocked,
        commitMode
      }))).toEqual([
        { angleLocked: true, distanceLocked: false, commitMode: "preview" },
        { angleLocked: true, distanceLocked: false, commitMode: "commit" }
      ]);
      expect(actions[0]?.dx).toBeCloseTo(12);
      expect(actions[0]?.dy).toBeCloseTo(-16);
      expect(actions[1]?.dx).toBeCloseTo(actions[0]?.dx ?? Number.NaN);
      expect(actions[1]?.dy).toBeCloseTo(actions[0]?.dy ?? Number.NaN);
      expect(bezierControlAngleFor(evaluateElements(results[1] ?? []), "start")).toBeCloseTo(originalAngle);
      expect(vi.mocked(HTMLElement.prototype.setPointerCapture)).toHaveBeenCalledWith(1);
      expect(vi.mocked(HTMLElement.prototype.releasePointerCapture)).toHaveBeenCalledWith(1);
    } finally {
      pointerEvents.forEach((eventName) => container.removeEventListener(eventName, blockReactPointerBoundary));
      container.remove();
    }
  });

  it("converts selected Bezier handle drag distance through the current canvas zoom", () => {
    useCadStore.setState({
      selectedElementId: "curve-ac",
      selectedElementIds: ["curve-ac"],
      canvasViewport: { panX: 0, panY: 0, zoom: 2 }
    });
    const { viewport } = renderDrawingCanvas();

    dragPoint(viewport, {
      fromX: 440,
      fromY: 300,
      toX: 440,
      toY: 280
    });

    const curve = useCadStore.getState().elements.find((element) => element.id === "curve-ac");
    expect(curve).toMatchObject({ type: "bezierCurve" });
    if (curve?.type !== "bezierCurve") throw new Error("Expected a Bezier curve");
    expect(curve.startHandleAngleDeg).toBeCloseTo(12.528807709151511);
    expect(curve.startHandleLength).toBeCloseTo(46.09772228646444);
  });

  it("leaves R and F unconsumed and keeps Bezier handle drags free", () => {
    const elements = installBezierShiftTestDocument();
    const baseEvaluation = evaluateElements(elements);
    const before = bezierHandlePointsFor(baseEvaluation, "start");
    const originalAngle = bezierControlAngleFor(baseEvaluation, "start");
    const originalLength = Math.hypot(before.control.x - before.anchor.x, before.control.y - before.anchor.y);
    const start = worldToScreen(before.control, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT);
    const { moveBezierHandleByDelta, results } = captureBezierMoves();
    const { viewport } = renderWithHostAdapter({ moveBezierHandleByDelta });

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: start.x,
      clientY: start.y,
      pointerId: 1
    });
    const rDown = new KeyboardEvent("keydown", { key: "r", bubbles: true, cancelable: true });
    const fDown = new KeyboardEvent("keydown", { key: "f", bubbles: true, cancelable: true });
    window.dispatchEvent(rDown);
    window.dispatchEvent(fDown);
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: start.x + 12,
      clientY: start.y + 16,
      pointerId: 1
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: start.x + 12,
      clientY: start.y + 16,
      pointerId: 1
    });
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "r", bubbles: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "f", bubbles: true, cancelable: true }));

    expect(rDown.defaultPrevented).toBe(false);
    expect(fDown.defaultPrevented).toBe(false);
    const actions = moveBezierHandleByDelta.mock.calls.map(([action]) => action);
    expect(actions).toHaveLength(2);
    expect(actions.map(({ angleLocked, distanceLocked }) => ({ angleLocked, distanceLocked }))).toEqual([
      { angleLocked: false, distanceLocked: false },
      { angleLocked: false, distanceLocked: false }
    ]);
    const movedEvaluation = evaluateElements(results[1] ?? []);
    expect(bezierControlAngleFor(movedEvaluation, "start")).not.toBeCloseTo(originalAngle);
    expect(Math.hypot(
      bezierHandlePointsFor(movedEvaluation, "start").control.x - before.anchor.x,
      bezierHandlePointsFor(movedEvaluation, "start").control.y - before.anchor.y
    )).not.toBeCloseTo(originalLength);
  });

  it("does not offer numeric reference candidates unless numeric reference picking is active", () => {
    useCadStore.setState({
      selectedElementId: "point-a",
      selectedElementIds: ["point-a"],
    });
    const { viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });

    expect(viewport.querySelector(".numeric-reference-candidate-menu")).toBeNull();
    expect(useCadStore.getState().elements[0]).toMatchObject({ x: 50 });
  });

  it("applies a picked numeric reference while numeric reference picking is active", () => {
    useCadStore.setState({
      elements: [
        ...sampleElements,
        { id: "target-point", name: "参照先", type: "freePoint", activity: "visible", x: 0, y: 0 }
      ],
      selectedElementId: "target-point",
      selectedElementIds: ["target-point"],
      activeNumericReferencePickTarget: {
        elementId: "target-point",
        parameterKey: "x",
        mode: "replace",
        property: "length"
      }
    });
    activateNumericReferencePickModeForTest();
    const { viewport, getByRole } = renderDrawingCanvas();

    expect(viewport).toHaveClass("is-numeric-reference-picking");

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });

    expect(useCadStore.getState().activeNumericReferencePickTarget).not.toBeNull();
    expect(getByRole("menu", { name: "数値参照候補" })).toBeInTheDocument();
    fireEvent.click(getByRole("menuitem", { name: /直線AB.*長さ/ }));
    expect(useCadStore.getState().activeNumericReferencePickTarget).not.toBeNull();
    act(() => { dispatchCommand("finishPickMode"); });
    expect(useCadStore.getState().activeNumericReferencePickTarget).toBeNull();
    expect(useCadStore.getState().elements.at(-1)).toMatchObject({
      x: { kind: "expression", expression: "line-ab.length" }
    });
  });

  it("uses the clicked candidate's property instead of the pick target's stale property", () => {
    useCadStore.setState({
      elements: [
        ...sampleElements,
        { id: "target-point", name: "参照先", type: "freePoint", activity: "visible", x: 0, y: 0 }
      ],
      selectedElementId: "target-point",
      selectedElementIds: ["target-point"],
      activeNumericReferencePickTarget: {
        elementId: "target-point",
        parameterKey: "x",
        mode: "replace",
        property: "length"
      }
    });
    activateNumericReferencePickModeForTest();
    const { viewport, getByRole } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });

    expect(getByRole("menu", { name: "数値参照候補" })).toBeInTheDocument();
    fireEvent.click(getByRole("menuitem", { name: /直線AB.*始点からパス内部への角度/ }));
    expect(useCadStore.getState().activeNumericReferencePickTarget).not.toBeNull();
    act(() => { dispatchCommand("finishPickMode"); });
    expect(useCadStore.getState().activeNumericReferencePickTarget).toBeNull();
    expect(useCadStore.getState().elements.at(-1)).toMatchObject({
      x: { kind: "expression", expression: "line-ab.startAngleDeg" }
    });
  });

  it("inserts the clicked candidate's property into the displayed expression in insert mode", () => {
    useCadStore.setState({
      elements: [
        ...sampleElements,
        { id: "target-point", name: "参照先", type: "freePoint", activity: "visible", x: 10, y: 0 }
      ],
      selectedElementId: "target-point",
      selectedElementIds: ["target-point"],
      activeNumericReferencePickTarget: {
        elementId: "target-point",
        parameterKey: "x",
        mode: "insert",
        property: "length",
        displayedExpression: "10",
        selectionStart: null,
        selectionEnd: null
      }
    });
    activateNumericReferencePickModeForTest();
    const { viewport, getByRole } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });

    fireEvent.click(getByRole("menuitem", { name: /直線AB.*始点からパス内部への角度/ }));
    expect(useCadStore.getState().activeNumericReferencePickTarget).not.toBeNull();
    act(() => { dispatchCommand("finishPickMode"); });
    expect(useCadStore.getState().activeNumericReferencePickTarget).toBeNull();
    expect(useCadStore.getState().elements.at(-1)).toMatchObject({
      x: { kind: "expression", expression: "10 + line-ab.startAngleDeg" }
    });
  });

  it("highlights only lines the numeric pick would accept", () => {
    const target: CadElement = {
      id: "target-point",
      name: "参照先",
      type: "freePoint",
      activity: "visible",
      x: 0,
      y: 0
    };
    const pickTarget = {
      elementId: "target-point",
      parameterKey: "x",
      mode: "replace",
      property: "length"
    } as const;

    useCadStore.setState({
      elements: [...sampleElements, target],
      activeNumericReferencePickTarget: pickTarget
    });
    activateNumericReferencePickModeForTest();
    const { container, unmount } = renderDrawingCanvas();
    expect(
      container.querySelectorAll('[data-numeric-reference-candidate="true"]').length
    ).toBeGreaterThan(0);
    unmount();

    useCadStore.setState({
      elements: [target, ...sampleElements],
      activeNumericReferencePickTarget: pickTarget
    });
    activateNumericReferencePickModeForTest();
    const { container: laterContainer } = renderDrawingCanvas();
    expect(laterContainer.querySelector('[data-numeric-reference-candidate="true"]')).toBeNull();
  });

  it("does not offer the target line itself while numeric reference picking on the canvas", () => {
    const elements: CadElement[] = [
      {
        id: "self-line",
        name: "自己線",
        type: "line",
        activity: "visible",
        startPoint: { mode: "coordinate", x: 0, y: 0 },
        endPoint: { mode: "coordinate", x: 100, y: 0 }
      }
    ];
    useCadStore.setState({
      elements,
      selectedElementId: "self-line",
      selectedElementIds: ["self-line"],
      activeNumericReferencePickTarget: {
        elementId: "self-line",
        parameterKey: "name",
        mode: "replace",
        property: "length"
      }
    });
    activateNumericReferencePickModeForTest();
    const { viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 200,
      pointerId: 1
    });

    expect(viewport.querySelector(".numeric-reference-candidate-menu")).toBeNull();
    expect(useCadStore.getState().activeNumericReferencePickTarget).toEqual({
      elementId: "self-line",
      parameterKey: "name",
      mode: "replace",
      property: "length"
    });
    expect(useCadStore.getState().past).toHaveLength(0);
  });

  it("does not offer the target line's own endpoints while point picking on the canvas", () => {
    const elements: CadElement[] = [
      {
        id: "self-line",
        name: "自己線",
        type: "line",
        activity: "visible",
        startPoint: { mode: "coordinate", x: 0, y: 0 },
        endPoint: { mode: "coordinate", x: 100, y: 0 }
      }
    ];
    useCadStore.setState({
      elements,
      selectedElementId: "self-line",
      selectedElementIds: ["self-line"],
      activePointPickTarget: {
        elementId: "self-line",
        parameterKey: "startPoint"
      }
    });
    activatePointPickModeForTest();
    const { viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 250,
      clientY: 200,
      pointerId: 1
    });

    expect(viewport.querySelector(".measurement-candidate-menu")).toBeNull();
    expect(useCadStore.getState().activePointPickTarget).toEqual({
      elementId: "self-line",
      parameterKey: "startPoint"
    });
    expect(useCadStore.getState().past).toHaveLength(0);
  });

  it("shows and accepts each generated forGroup point and endpoint on the Canvas", () => {
    const elements = forGroupPickElements();
    useCadStore.setState({
      elements,
      selectedElementId: "point-target",
      selectedElementIds: ["point-target"],
      activePointPickTarget: { elementId: "point-target", parameterKey: "fromPoint" }
    });
    activatePointPickModeForTest();
    const { viewport, container, unmount } = renderDrawingCanvas();

    // All prior same-instance points && line endpoints remain selectable;
    // the generated source point itself contributes three of these markers.
    expect(container.querySelectorAll(".overlay-derived-point-pick-candidate")).toHaveLength(12);
    const pointScreen = screenFor({ x: 40, y: 0 });
    fireEvent.pointerDown(viewport, {
      button: 0, buttons: 1, clientX: pointScreen.x, clientY: pointScreen.y, pointerId: 1
    });
    act(() => { dispatchCommand("finishPickMode"); });
    expect(useCadStore.getState().elements.find((element) => element.id === "point-target"))
      .toMatchObject({ fromPoint: { mode: "reference", pointId: "loop-point" } });
    unmount();

    useCadStore.setState({
      elements: forGroupPickElements(),
      selectedElementId: "endpoint-target",
      selectedElementIds: ["endpoint-target"],
      activePointPickTarget: { elementId: "endpoint-target", parameterKey: "endpoint" }
    });
    activatePointPickModeForTest();
    const endpointView = renderDrawingCanvas();
    expect(endpointView.container.querySelectorAll(".overlay-derived-point-pick-candidate")).toHaveLength(6);
    const endpointScreen = screenFor({ x: 40, y: 20 });
    fireEvent.pointerDown(endpointView.viewport, {
      button: 0, buttons: 1, clientX: endpointScreen.x, clientY: endpointScreen.y, pointerId: 2
    });
    act(() => { dispatchCommand("finishPickMode"); });
    expect(useCadStore.getState().elements.find((element) => element.id === "endpoint-target"))
      .toMatchObject({ endpoint: { lineId: 'Loop::Loop_line[1].end', endpointKey: "end" } });
  });

  it("shows generated forGroup lines in the shared overlay and accepts their hit-test result", () => {
    useCadStore.setState({
      elements: forGroupPickElements(),
      selectedElementId: "line-target",
      selectedElementIds: ["line-target"],
      activeLinePickTarget: { elementId: "line-target", parameterKey: "baseLineIds" }
    });
    activateLinePickModeForTest();
    const { viewport, container } = renderDrawingCanvas();

    expect(container.querySelectorAll("[data-line-pick-candidate=\"true\"]")).toHaveLength(3);
    const lineScreen = screenFor({ x: 40, y: 10 });
    fireEvent.pointerDown(viewport, {
      button: 0, buttons: 1, clientX: lineScreen.x, clientY: lineScreen.y, pointerId: 3
    });
    expect(useCadStore.getState().activePickModeSession?.draft.map((entry) => entry.kind === "line" ? entry.lineId : null)).toEqual(["loop-line"]);
    act(() => { dispatchCommand("finishPickMode"); });
  });

  it("shows each visible generated geometry name without adding runtime IDs to selection eligibility", () => {
    const compiled = compileFreshCanonicalText(generatedGeometryNameSource).currentCompiled;
    const elements = compiled.document?.elements ?? [];
    const evaluation = evaluateElements(elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument,
      evaluationLimitIndex: undefined
    }));
    const generatedLines = [...evaluation.computedGeometry.values()]
      .filter((geometry): geometry is ComputedLine => geometry.kind === "line");
    const expectedNames = ["[i=0] Mark", "[i=1] Mark", "[i=2] Mark"];
    const generatedIds = generatedLines.map((geometry) => geometry.elementId);

    expect(generatedLines.map((geometry) => geometry.name)).toEqual(expectedNames);
    useCadStore.setState({
      elements,
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null,
      showCanvasGeometryNames: true
    });
    const view = renderDrawingCanvas();
    const identityLabels = () => [...view.container.querySelectorAll("[data-element-identity]")]
      .map((label) => label.textContent);

    expect(identityLabels()).toEqual(expectedNames);
    const eligibleIds = canvasPresentationEligibleElementIds({
      elements,
      evaluation,


      showCanvasPoints: true
    });
    expect(generatedIds.every((elementId) => !eligibleIds.has(elementId))).toBe(true);

    fireEvent.click(view.getByRole("button", { name: "図形名" }));
    expect(view.container.querySelectorAll("[data-element-identity]")).toHaveLength(0);
    view.unmount();

    const hiddenCompiled = compileFreshCanonicalText(
      generatedGeometryNameSource.replace("end: (i * 30 + 22, i * 18 + 12)", "end: (i * 30 + 22, i * 18 + 12), visible: false")
    ).currentCompiled;
    const hiddenElements = hiddenCompiled.document?.elements ?? [];
    useCadStore.setState({
      elements: hiddenElements,
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null,
      showCanvasGeometryNames: true
    });
    const hiddenView = renderDrawingCanvas();
    expect(hiddenView.container.querySelectorAll("[data-element-identity]")).toHaveLength(0);
  });

  it("labels and hit-tests each named copy by its own drawable identity", () => {
    const source = [
      "nui 1",
      "line First = segment(start: (0, 0), end: (10, 0))",
      "line Second = segment(start: (30, 0), end: (40, 0))",
      "transformCopy Copies(startPoint: (0, 0), endPoint: (0, 40), parts: [left: First, right: Second])"
    ].join("\n");
    const view = renderSourceBackedCanvas({ source });
    const names = [...view.container.querySelectorAll("[data-element-identity]")].map(node => node.textContent);
    expect(names).toEqual(expect.arrayContaining(["left", "right"]));
    expect(names).not.toContain("Copies");
    const members = view.elements.filter(element => element.name === "left" || element.name === "right");
    expect(new Set(members.map(element => element.id)).size).toBe(2);
    const offsetLines = members.map(element => {
      const geometry = view.evaluation.computedGeometry.get(element.id);
      if (geometry?.kind !== "offsetLine" || !geometry.start || !geometry.end) throw new Error("Expected a named path");
      return { line: geometry, points: [geometry.start, geometry.end] };
    });
    expect(hitTestCanvasGeometry({ screen: { x: 5, y: 40 }, offsetLines, lines: [], points: [] })).toBe(members[0]!.id);
    expect(hitTestCanvasGeometry({ screen: { x: 35, y: 40 }, offsetLines, lines: [], points: [] })).toBe(members[1]!.id);
  });

  it("#2558 selects the same display-only owner from either disconnected mirror stroke and never from the gap", () => {
    const view = renderSourceBackedCanvas({ source: [
      "nui 1",
      "line RightA = segment(start: (20, 10), end: (40, 10))",
      "line RightB = segment(start: (65, 10), end: (85, 10))",
      "line Left = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [RightA, RightB])"
    ].join("\n"), showCanvasGeometryNames: false });
    const id = view.elements.find(element => element.name === "Left")!.id;
    const right = view.elements.find(element => element.name === "RightA")!.id;
    expect(view.evaluation.mirrorCopyPreviews?.get(id)?.groups).toHaveLength(2);
    expect(view.evaluation.computedGeometry.has(id)).toBe(false);
    const viewport = view.container.querySelector(".canvas-viewport")!;
    const click = (x: number, pointerId: number) => {
      const { x: clientX, y: clientY } = screenFor({ x, y: 10 });
      fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX, clientY, pointerId });
      fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX, clientY, pointerId });
    };
    click(-30, 25581);
    click(-75, 25582);
    click(-52, 25583);
    click(30, 25584);
    expect(vi.mocked(view.hostAdapter.selectElement).mock.calls.map(call => call[0])).toEqual([id, id, right]);
    expect(useCadUiStore.getState().canvasReadOnlyElementIds?.has(id)).toBe(true);
    expect(useCadUiStore.getState().canvasReadOnlyElementIds?.has(right)).not.toBe(true);
  });

  it("#2951 modifier clicks and Hover retain the actual navigation-only mirror identity", async () => {
    const view = renderSourceBackedCanvas({source:[
      "nui 1",
      "line Right = segment(start: (20, 10), end: (55, 10))",
      "line Existing = segment(start: (-20, 10), end: (-35, 10))",
      "line Left = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [Right])"
    ].join("\n"), showCanvasGeometryNames:false});
    const id = view.elements.find(element => element.name === "Left")!.id;
    const viewport = view.container.querySelector(".canvas-viewport")!;
    const {x:clientX,y:clientY} = screenFor({x:-30,y:10});
    fireEvent.pointerMove(viewport,{buttons:0,clientX,clientY,pointerId:1});
    await waitFor(()=>expect(view.container.querySelector(".canvas-hover-identity-candidate-menu")).toBeInTheDocument());
    expect([...view.container.querySelectorAll(".canvas-hover-identity-candidate-menu [role=option] strong")].map(row=>row.textContent)).toEqual(["Left","Existing"]);
    expect(view.hostAdapter.selectElement).not.toHaveBeenCalled();
    const unique=screenFor({x:-49,y:10});
    for(const [key,mode,pointerId] of [["shiftKey","add",2],["ctrlKey","toggle",3]] as const){
      fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:unique.x,clientY:unique.y,pointerId,[key]:true});
      fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:unique.x,clientY:unique.y,pointerId,[key]:true});
      expect(view.hostAdapter.selectElement).toHaveBeenLastCalledWith(id,mode);
    }
    expect(view.hostAdapter.movePointElementByDelta).not.toHaveBeenCalled();
    expect(view.hostAdapter.moveBezierHandleByDelta).not.toHaveBeenCalled();
  });

  it("#2558 never uses a stale or failed mirror preview, or exposes a mirror to line Pick", () => {
    const view = renderSourceBackedCanvas({ source: [
      "nui 1",
      "line Right = segment(start: (20, 10), end: (40, 10))",
      "line Left = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [Right])"
    ].join("\n"), showCanvasDraggableTargets: true });
    const id = view.elements.find(element => element.name === "Left")!.id;
    const viewport = view.container.querySelector(".canvas-viewport")!;
    const point = screenFor({ x: -30, y: 10 });
    const click = (pointerId: number) => {
      fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: point.x, clientY: point.y, pointerId });
      fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: point.x, clientY: point.y, pointerId });
    };
    const evaluationState = { ...referenceEvaluationState(0), evaluation: view.evaluation };
    const canvasFocusRef = createRef<HTMLDivElement>();
    view.rerender(createElement(DrawingCanvas, { evaluation: view.evaluation,
      evaluationState: { ...evaluationState, isStale: true }, hostAdapter: view.hostAdapter, canvasFocusRef }));
    click(25588);
    view.rerender(createElement(DrawingCanvas, { evaluation: view.evaluation,
      evaluationState: { ...evaluationState, status: "failed" }, hostAdapter: view.hostAdapter, canvasFocusRef }));
    click(25589);
    const target = { elementId: id, parameterKey: "baseLineIds" };
    view.rerender(createElement(DrawingCanvas, { evaluation: view.evaluation,
      hostAdapter: { ...view.hostAdapter, activeLinePickTarget: target,
        activePickModeSession: pickModeSessionForTarget("line", target) }, canvasFocusRef }));
    click(25590);
    expect(view.hostAdapter.selectElement).not.toHaveBeenCalled();
    expect(view.hostAdapter.applyPickedLine).not.toHaveBeenCalled();
    expect(view.container.querySelectorAll('[data-line-pick-candidate="true"]')).toHaveLength(1);
  });

  it("#2558 reuses normal overlapping line choices and refuses zero-width and hidden mirrors", async () => {
    const view = renderSourceBackedCanvas({ source: [
      "nui 1", "style NoStroke {", "  width: 0px,", "}", "layer Hidden",
      "line Right = segment(start: (20, 10), end: (40, 10))",
      "line Existing = segment(start: (-20, 10), end: (-40, 10))",
      "line Left = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [Right])",
      "line High = segment(start: (20, 35), end: (40, 35))",
      "line Zero [NoStroke] = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [High])",
      "line HiddenMirror in Hidden = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [High])"
    ].join("\n"), hiddenLayerIds:new Set(["layer:Hidden"]) });
    const viewport = view.container.querySelector(".canvas-viewport")!;
    const click = (y: number, pointerId: number) => {
      const { x: clientX, y: clientY } = screenFor({ x: -30, y });
      fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX, clientY, pointerId });
      fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX, clientY, pointerId });
    };
    click(35, 25585);
    expect(view.hostAdapter.selectElement).not.toHaveBeenCalled();
    for (const name of ["Zero", "HiddenMirror"]) {
      const id = view.elements.find(element => element.name === name)!.id;
      expect(useCadUiStore.getState().canvasSelectionEligibleElementIds?.has(id)).toBe(false);
    }
    click(10, 25586);
    const choices = await view.findAllByRole("option");
    expect(choices.map(choice => choice.querySelector("strong")?.textContent)).toEqual(["Left", "Existing"]);
  });

  it("projects source-backed mirrorCopy Style and one live Geometry Names label per declaration", () => {
    const source = [
      "nui 1",
      "style Outer {",
      "  width: 2px,",
      "  lineType: dashed,",
      "  color: #123456,",
      "}",
      "style Inner {",
      "  color: info,",
      "}",
      "style OwnerWidth {",
      "  width: 4px,",
      "}",
      "style SourceInk {",
      "  width: 9px,",
      "  lineType: dotted,",
      "  color: #abcdef,",
      "}",
      "layer Hidden",
      "layer draft",
      "namespace OuterGroup {",
      "  namespace InnerGroup {",
      "    line SourceA [SourceInk] = segment(start: (5, 2), end: (9, 2))",
      "    line SourceB [SourceInk] = segment(start: (12, 4), end: (14, 4))",
      "    line Mirrored [Outer, Inner, OwnerWidth] = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [SourceA, SourceB])",
      "    line Inherited [Outer, Inner] = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [SourceA, SourceB])",
      "    line HiddenOwner in Hidden = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [SourceA])",
      "    line HiddenSource in Hidden = segment(start: (20, 2), end: (24, 2))",
      "    line HiddenSourcePreview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [HiddenSource])",
      "    line EmptyPreview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [])",
      "    line InvalidPreview = mirrorCopy(axis1: (0, 0), axis2: (0, 0), baseLines: [SourceA])",
      "  }",
      "}",
      "line LayerSource in draft = segment(start: (30, 2), end: (34, 2))",
      "line LayerPreview in draft = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [LayerSource])"
    ].join("\n");
    const view = renderSourceBackedCanvas({ source, hiddenLayerIds:new Set(["layer:Hidden"]) });
    const idFor = (name: string) => view.elements.find((element) => element.name === name)!.id;
    const mirrorId = idFor("Mirrored");
    const inheritedId = idFor("Inherited");
    const sourceId = idFor("SourceA");
    const strokeFor = (id: string) => view.evaluation.effectiveDrawingModifierStrokes?.get(id);

    expect(view.compiled.status).toBe("valid");
    expect(view.evaluation.mirrorCopyPreviews?.get(mirrorId)?.groups).toHaveLength(2);
    expect(view.evaluation.effectiveDrawingModifierStrokes?.get(mirrorId)).toEqual({
      widthPx: 4,
      style: "dashed",
      color: { kind: "themeRole", role: "info" }
    });
    expect(strokeFor(inheritedId)).toEqual({
      widthPx: 2,
      style: "dashed",
      color: { kind: "themeRole", role: "info" }
    });
    expect(strokeFor(sourceId)).toEqual({
      widthPx: 9,
      style: "dotted",
      color: { kind: "fixed", hex: "#abcdef" }
    });

    const previewLabels = () => [...view.container.querySelectorAll("[data-mirror-copy-preview-label]")]
      .map((label) => ({
        id: label.getAttribute("data-mirror-copy-preview-label"),
        name: label.textContent,
        x: label.getAttribute("x"),
        y: label.getAttribute("y")
      }));
    const initialLabels = previewLabels();
    expect(initialLabels).toHaveLength(3);
    expect(initialLabels.map(({ id, name }) => [id, name])).toEqual([
      [mirrorId, "Mirrored"],
      [inheritedId, "Inherited"],
      [idFor("LayerPreview"), "LayerPreview"]
    ]);
    expect(initialLabels.find(({ id }) => id === mirrorId)).toMatchObject({ x: "253", y: "190" });
    expect(view.evaluation.computedGeometry.has(mirrorId)).toBe(false);
    expect(canvasPresentationEligibleElementIds({
      elements: view.elements,
      evaluation: view.evaluation,


      showCanvasPoints: true
    }).has(mirrorId)).toBe(false);

    const hiddenLayerView = renderSourceBackedCanvas({ source, hiddenLayerIds: new Set(["layer:draft","layer:Hidden"]) });
    const visibleNames = [...hiddenLayerView.container.querySelectorAll("[data-mirror-copy-preview-label]")]
      .map((label) => label.textContent);
    expect(visibleNames).toEqual(["Mirrored", "Inherited"]);
    hiddenLayerView.unmount();

    const namesOffView = renderSourceBackedCanvas({ source, showCanvasGeometryNames: false });
    expect(namesOffView.container.querySelectorAll("[data-mirror-copy-preview-label]")).toHaveLength(0);
    namesOffView.unmount();

    const editedSource = source.replace("start: (5, 2)", "start: (7, 2)");
    const edited = compileFreshCanonicalText(editedSource);
    expect(edited.status).toBe("valid");
    const editedElements = edited.doc.document.elements;
    const editedEvaluation = evaluateElements(editedElements, buildEvaluationOptions({
      compiledDocument: edited.doc,
      evaluationLimitIndex: undefined
    }));
    const editedHost = (canvasViewport: CanvasHostAdapter["canvasViewport"]) => createFakeCanvasHostAdapter({
      elements: editedElements,
      canonicalElements: editedElements,
      compiledDocument: edited.currentCompiled,
      selectedElementId: null,
      selectedElementIds: [],
      showCanvasGeometryNames: true,
      canvasViewport,
      canvasLayerPresentation: view.hostAdapter.canvasLayerPresentation
    });
    const renderEdited = (canvasViewport: CanvasHostAdapter["canvasViewport"]) => view.rerender(createElement(DrawingCanvas, {
      evaluation: editedEvaluation,
      canvasFocusRef: createRef<HTMLDivElement>(),
      hostAdapter: editedHost(canvasViewport)
    }));
    renderEdited(DEFAULT_CANVAS_VIEWPORT);
    const editedMirrorId = editedElements.find((element) => element.name === "Mirrored")!.id;
    expect(editedEvaluation.mirrorCopyPreviews?.get(editedMirrorId)?.groups[0]?.segments[0]?.start)
      .toEqual({ x: -7, y: 2 });
    const editedMirrorLabel = [...view.container.querySelectorAll("[data-mirror-copy-preview-label]")]
      .find((label) => label.textContent === "Mirrored");
    expect(editedMirrorLabel).toHaveAttribute("x", "251");
    expect(editedMirrorLabel).toHaveAttribute("y", "190");

    renderEdited({ panX: 10, panY: -6, zoom: 2 });
    const zoomedMirrorLabel = [...view.container.querySelectorAll("[data-mirror-copy-preview-label]")]
      .find((label) => label.textContent === "Mirrored");
    expect(zoomedMirrorLabel).toHaveAttribute("x", "254");
    expect(zoomedMirrorLabel).toHaveAttribute("y", "182");

    view.rerender(createElement(DrawingCanvas, {
      evaluation: editedEvaluation,
      canvasFocusRef: createRef<HTMLDivElement>(),
      hostAdapter: { ...editedHost({ panX: 10, panY: -6, zoom: 2 }), showCanvasGeometryNames: false }
    }));
    expect(view.container.querySelectorAll("[data-mirror-copy-preview-label]")).toHaveLength(0);
    view.unmount();
  });

  it("keeps an authored point name hidden with point presentation off and restores it when points are shown", () => {
    const elements: CadElement[] = [{
      id: "P",
      name: "P",
      type: "freePoint",
      activity: "visible",
      x: 10,
      y: 12
    }];
    useCadStore.setState({
      elements,
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null,
      showCanvasPointNames: true,
      showCanvasPoints: false
    });

    const view = renderDrawingCanvas();
    expect(view.container.querySelector('[data-element-identity="P"]')).toBeNull();
    expect(view.container.querySelectorAll(".overlay-draggable-point")).toHaveLength(0);

    fireEvent.click(view.getByRole("button", { name: "点" }));

    expect(view.container.querySelector('[data-element-identity="P"]')).toHaveTextContent("P");
    expect(view.container.querySelectorAll(".overlay-draggable-point")).toHaveLength(1);
  });

  it.each(["finish", "cancel"] as const)("#2212 preserves ordinary point-list Pick order and transaction boundaries (%s)", (outcome) => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "point C = coordinate(x: 0, y: 10)",
      "line Target = polyline(",
      "  points: [A, C],",
      "  closed: false,",
      ")",
      "line Control = segment(start: B, end: C)"
    ].join("\n");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const before = useCadDocumentStore.getState();
    const id = (name: string) => before.elements.find(element => element.name === name)!.id;
    const draftPoints = () => useCadUiStore.getState().activePickModeSession?.draft.map(entry =>
      entry.kind === "point" && entry.anchor.mode === "reference" ? entry.anchor.pointId : null
    );
    dispatchCommand("startPointPick", { elementId: id("Target"), parameterKey: "points" });
    expect(draftPoints()).toEqual([id("A"), id("C")]);
    const pick = (name: string) => dispatchCommand("applyPickedPoint", { pickedPointId: id(name) });
    pick("A");
    pick("C");
    expect(draftPoints()).toEqual([]);
    pick("A");
    pick("B");
    pick("A");
    expect(draftPoints()).toEqual([id("B")]);
    pick("A");
    expect(draftPoints()).toEqual([id("B"), id("A")]);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadDocumentStore.getState().past).toEqual(before.past);

    const focusSourceEditor = vi.fn();
    dispatchCommand(outcome === "finish" ? "finishPointPick" : "cancelPointPick", { focusSourceEditor });
    const after = useCadDocumentStore.getState();
    if (outcome === "finish") {
      expect(after.sourceText).toBe(source.replace("points: [A, C]", "points: [B, A]"));
      expect(after.past).toHaveLength(before.past.length + 1);
      expect(after.elements.find(element => element.name === "Target")).toMatchObject({
        type: "polyline", points: [{ mode: "reference", pointId: id("B") }, { mode: "reference", pointId: id("A") }]
      });
    } else {
      expect(after.sourceText).toBe(source);
      expect(after.past).toEqual(before.past);
      expect(focusSourceEditor).toHaveBeenCalledOnce();
    }
    const ui = useCadUiStore.getState();
    expect(ui.activePointPickTarget).toBeNull();
    expect(ui.activePickModeSession).toBeNull();
    expect(ui.activePickCursor).toBeNull();
  });

  it("adds a base line while line picking is active", async () => {
    useCadStore.setState({
      elements: [
        ...sampleElements,
        {
          id: "offset-line",
          name: "オフセット線",
          type: "offsetLine",
          activity: "visible",
          baseLineIds: [],
          offset: 10,
          side: "right",
          closed: false
        }
      ],
      selectedElementId: "offset-line",
      selectedElementIds: ["offset-line"],
      activeLinePickTarget: {
        elementId: "offset-line",
        parameterKey: "baseLineIds",
        selectionCardinality: "ordered-multiple"
      }
    });
    activateLinePickModeForTest();
    const { viewport, container } = renderDrawingCanvas();

    expect(viewport).toHaveClass("is-line-picking");

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });

    expect(useCadStore.getState().activeLinePickTarget).toEqual({
      elementId: "offset-line",
      parameterKey: "baseLineIds",
      selectionCardinality: "ordered-multiple"
    });
    expect(useCadStore.getState().activePickModeSession?.draft.map((entry) => entry.kind === "line" ? entry.lineId : null)).toEqual(["line-ab"]);
    const draftLine = container.querySelector(".overlay-draft-line-pick");
    expect(draftLine).toBeInTheDocument();
    expect(draftLine).toHaveAttribute("data-line-pick-candidate", "true");
    expect(container.querySelector(".overlay-draft-line-pick-marker")).toBeInTheDocument();
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });
    await act(async () => { await Promise.resolve(); });
    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });
    expect(useCadStore.getState().activePickModeSession?.draft).toEqual([]);
    expect(container.querySelector(".overlay-draft-line-pick")).toBeNull();
    expect(container.querySelector(".overlay-draft-line-pick-marker")).toBeNull();
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });
    await act(async () => { await Promise.resolve(); });
    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });
    expect(useCadStore.getState().elements.at(-1)).toMatchObject({
      type: "offsetLine",
      baseLineIds: []
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });
    await act(async () => { await Promise.resolve(); });
    act(() => { dispatchCommand("finishLinePick"); });
    const lineAbId = useCadDocumentStore.getState().elements.find(element => element.name === "直線AB")?.id;
    expect(lineAbId).toBeDefined();
    expect(useCadStore.getState().elements.at(-1)).toMatchObject({
      type: "offsetLine",
      baseLineIds: [lineAbId]
    });
  });

  it("shows a candidate menu when multiple line pick targets overlap", () => {
    useCadStore.setState({
      elements: [
        ...sampleElements,
        {
          id: "line-ab-copy",
          name: "直線AB重ね",
          type: "line",
          activity: "visible",
          startPoint: { mode: "reference", pointId: "point-a" },
          endPoint: { mode: "reference", pointId: "point-b" }
        },
        {
          id: "offset-line",
          name: "オフセット線",
          type: "offsetLine",
          activity: "visible",
          baseLineIds: [],
          offset: 10,
          side: "right",
          closed: false
        }
      ],
      selectedElementId: "offset-line",
      selectedElementIds: ["offset-line"],
      activeLinePickTarget: {
        elementId: "offset-line",
        parameterKey: "baseLineIds",
        selectionCardinality: "ordered-multiple"
      }
    });
    activateLinePickModeForTest();
    const { viewport, getByRole } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });

    expect(getByRole("menu", { name: "線選択候補" })).toBeInTheDocument();

    fireEvent.click(getByRole("menuitem", { name: "直線AB重ね" }));

    expect(useCadStore.getState().activeLinePickTarget).toEqual({
      elementId: "offset-line",
      parameterKey: "baseLineIds",
      selectionCardinality: "ordered-multiple"
    });
    expect(useCadStore.getState().activePickModeSession?.draft.map((entry) => entry.kind === "line" ? entry.lineId : null)).toEqual(["line-ab-copy"]);
    expect(useCadStore.getState().elements.at(-1)).toMatchObject({
      type: "offsetLine",
      baseLineIds: []
    });
    act(() => { dispatchCommand("finishLinePick"); });
    expect(useCadStore.getState().elements.at(-1)).toMatchObject({
      type: "offsetLine",
      baseLineIds: ["line-ab-copy"]
    });
  });

  it("consumes point pick candidate-menu Enter and Escape before the outer Pick lifecycle", () => {
    useCadStore.setState({
      activePointPickTarget: { elementId: "line-bc", parameterKey: "startPoint" }
    });
    activatePointPickModeForTest();
    const { viewport, getByRole, queryByRole } = renderDrawingCanvas();
    const pointScreen = screenFor({ x: 50, y: -50 });

    fireEvent.pointerDown(viewport, {
      button: 0, buttons: 1, clientX: pointScreen.x, clientY: pointScreen.y, pointerId: 1
    });
    expect(getByRole("menu", { name: "点選択候補" })).toBeInTheDocument();
    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(queryByRole("menu", { name: "点選択候補" })).toBeNull();
    expect(useCadStore.getState().activePickModeSession?.draft).toEqual([]);

    fireEvent.pointerDown(viewport, {
      button: 0, buttons: 1, clientX: pointScreen.x, clientY: pointScreen.y, pointerId: 2
    });
    fireEvent.keyDown(viewport, { key: "Enter" });
    expect(queryByRole("menu", { name: "点選択候補" })).toBeNull();
    expect(useCadStore.getState().activePickModeSession?.draft).toHaveLength(1);
    expect(useCadStore.getState().activePointPickTarget).not.toBeNull();
  });

  it("consumes line pick candidate-menu Enter and Escape before the outer Pick lifecycle", () => {
    useCadStore.setState({
      elements: [
        ...sampleElements,
        {
          id: "line-ab-copy",
          name: "直線AB重ね",
          type: "line",
          activity: "visible",
          startPoint: { mode: "reference", pointId: "point-a" },
          endPoint: { mode: "reference", pointId: "point-b" }
        },
        {
          id: "offset-line",
          name: "オフセット線",
          type: "offsetLine",
          activity: "visible",
          baseLineIds: [],
          offset: 10,
          side: "right",
          closed: false
        }
      ],
      activeLinePickTarget: {
        elementId: "offset-line",
        parameterKey: "baseLineIds",
        selectionCardinality: "ordered-multiple"
      }
    });
    activateLinePickModeForTest();
    const { viewport, getByRole, queryByRole } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0, buttons: 1, clientX: 350, clientY: 250, pointerId: 1
    });
    expect(getByRole("menu", { name: "線選択候補" })).toBeInTheDocument();
    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(queryByRole("menu", { name: "線選択候補" })).toBeNull();
    expect(useCadStore.getState().activePickModeSession?.draft).toEqual([]);

    fireEvent.pointerDown(viewport, {
      button: 0, buttons: 1, clientX: 350, clientY: 250, pointerId: 2
    });
    fireEvent.keyDown(viewport, { key: "Enter" });
    expect(queryByRole("menu", { name: "線選択候補" })).toBeNull();
    expect(useCadStore.getState().activePickModeSession?.draft).toHaveLength(1);
    expect(useCadStore.getState().activeLinePickTarget).not.toBeNull();
  });

  it("consumes numeric candidate-menu Enter and Escape before the outer Pick lifecycle", () => {
    useCadStore.setState({
      elements: [
        ...sampleElements,
        { id: "target-point", name: "参照先", type: "freePoint", activity: "visible", x: 0, y: 0 }
      ],
      selectedElementId: "target-point",
      selectedElementIds: ["target-point"],
      activeNumericReferencePickTarget: {
        elementId: "target-point",
        parameterKey: "x",
        mode: "replace",
        property: "length"
      }
    });
    activateNumericReferencePickModeForTest();
    const { viewport, getByRole, queryByRole } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0, buttons: 1, clientX: 350, clientY: 250, pointerId: 1
    });
    expect(getByRole("menu", { name: "数値参照候補" })).toBeInTheDocument();
    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(queryByRole("menu", { name: "数値参照候補" })).toBeNull();
    expect(useCadStore.getState().activePickModeSession?.draft).toEqual([]);

    fireEvent.pointerDown(viewport, {
      button: 0, buttons: 1, clientX: 350, clientY: 250, pointerId: 2
    });
    fireEvent.keyDown(viewport, { key: "Enter" });
    expect(queryByRole("menu", { name: "数値参照候補" })).toBeNull();
    expect(useCadStore.getState().activePickModeSession?.draft).toHaveLength(1);
    expect(useCadStore.getState().activeNumericReferencePickTarget).not.toBeNull();
  });

  it("discards draft base-line picks when cancelled", () => {
    useCadStore.setState({
      elements: [
        ...sampleElements,
        {
          id: "offset-line",
          name: "オフセット線",
          type: "offsetLine",
          activity: "visible",
          baseLineIds: [],
          offset: 10,
          side: "right",
          closed: false
        }
      ],
      activeLinePickTarget: {
        elementId: "offset-line",
        parameterKey: "baseLineIds",
        selectionCardinality: "ordered-multiple"
      }
    });
    activateLinePickModeForTest();
    const { viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 350,
      clientY: 250,
      pointerId: 1
    });
    act(() => { dispatchCommand("cancelLinePick"); });

    expect(useCadStore.getState().activeLinePickTarget).toBeNull();
    expect(useCadStore.getState().elements.at(-1)).toMatchObject({ baseLineIds: [] });
    expect(useCadStore.getState().past).toHaveLength(0);
  });

  it("does not finish a single-line pick without a draft selection", () => {
    useCadStore.setState({
      activeLinePickTarget: {
        elementId: "line-ab",
        parameterKey: "startPoint"
      }
    });
    activateLinePickModeForTest();

    act(() => { dispatchCommand("finishLinePick"); });

    expect(useCadStore.getState().activeLinePickTarget).toEqual({
      elementId: "line-ab",
      parameterKey: "startPoint"
    });
    expect(useCadStore.getState().past).toHaveLength(0);
  });

  it("selects and moves a point with a left-button drag", () => {
    const { viewport } = renderDrawingCanvas();

    dragPoint(viewport, {
      fromX: 300,
      fromY: 250,
      toX: 320,
      toY: 260
    });

    expect(useCadStore.getState().selectedElementId).toBe("point-a");
    expect(useCadStore.getState().elements[0]).toMatchObject({ x: 70, y: -60 });
    expect(useCadStore.getState().past).toHaveLength(1);
  });

  it("converts screen drag distance through the current canvas zoom", () => {
    useCadStore.setState({
      canvasViewport: { panX: 0, panY: 0, zoom: 2 }
    });
    const { viewport } = renderDrawingCanvas();

    dragPoint(viewport, {
      fromX: 350,
      fromY: 300,
      toX: 370,
      toY: 310
    });

    expect(useCadStore.getState().elements[0]).toMatchObject({ x: 60, y: -55 });
  });

  it("locks movement to the dominant horizontal axis while Shift is held", () => {
    const { viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1,
      shiftKey: true
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 320,
      clientY: 270,
      pointerId: 1
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 320,
      clientY: 270,
      pointerId: 1
    });
    expect(useCadStore.getState().elements[0]).toMatchObject({ x: 70, y: -50 });
  });

  it("locks movement to the dominant vertical axis while Shift is held", () => {
    const { viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1,
      shiftKey: true
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 310,
      clientY: 280,
      pointerId: 1
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 310,
      clientY: 280,
      pointerId: 1
    });

    expect(useCadStore.getState().elements[0]).toMatchObject({ x: 50, y: -80 });
  });

  it("leaves R and F unconsumed and keeps point drags free of polar locks", () => {
    const elements: CadElement[] = [
      { id: "point-a", name: "Point A", type: "freePoint", activity: "visible", x: 50, y: -50 },
      {
        id: "polar-point",
        name: "Polar point",
        type: "polarOffsetPoint",
        activity: "visible",
        fromPointId: "point-a",
        angleDeg: 0,
        distance: 30
      }
    ];
    useCadStore.setState({
      elements,
      previewElements: null,
      previewEvaluationLimitIndex: null,
      selectedElementId: "polar-point",
      selectedElementIds: ["polar-point"],
      selectionAnchorElementId: "polar-point"
    });
    const target = evaluateElements(elements).computedGeometry.get("polar-point");
    if (target?.kind !== "point") throw new Error("Expected a polar point");
    const start = worldToScreen(target, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT);
    const { movePointElementByDelta, results } = capturePointMoves();
    const { viewport } = renderWithHostAdapter({ movePointElementByDelta });

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: start.x,
      clientY: start.y,
      pointerId: 1
    });
    const rDown = new KeyboardEvent("keydown", { key: "r", bubbles: true, cancelable: true });
    const fDown = new KeyboardEvent("keydown", { key: "f", bubbles: true, cancelable: true });
    window.dispatchEvent(rDown);
    window.dispatchEvent(fDown);
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: start.x + 10,
      clientY: start.y - 10,
      pointerId: 1
    });
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: start.x + 10,
      clientY: start.y - 10,
      pointerId: 1
    });
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "r", bubbles: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "f", bubbles: true, cancelable: true }));

    expect(rDown.defaultPrevented).toBe(false);
    expect(fDown.defaultPrevented).toBe(false);
    const actions = movePointElementByDelta.mock.calls.map(([action]) => action);
    expect(actions).toHaveLength(2);
    expect(actions.map(({ angleLocked, distanceLocked }) => ({ angleLocked, distanceLocked }))).toEqual([
      { angleLocked: false, distanceLocked: false },
      { angleLocked: false, distanceLocked: false }
    ]);
    const moved = results[1]?.find((element) => element.id === "polar-point");
    if (!moved || moved.type !== "polarOffsetPoint") throw new Error("Expected a moved polar point");
    expect(moved.angleDeg).not.toBeCloseTo(0);
    expect(moved.distance).not.toBeCloseTo(30);
  });

  it("clears the dragging cursor state after pointer cancel", () => {
    const { viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    expect(viewport).toHaveClass("is-point-dragging");

    fireEvent.pointerCancel(viewport, {
      buttons: 0,
      clientX: 310,
      clientY: 260,
      pointerId: 1
    });

    expect(viewport).not.toHaveClass("is-point-dragging");
  });

  it("finishes a released dirty click only after the matching evaluation arrives", async () => {
    useCadDocumentStore.getState().commitText("nui 1\npoint A = coordinate(x: 0, y: 0)\npoint B = coordinate(x: 100, y: 0)", "test");
    const beforeRevision = useCadDocumentStore.getState().compiledDocumentRevision;
    const staleEvaluation = referenceEvaluationState(beforeRevision);
    const canvasFocusRef = createRef<HTMLDivElement>();
    const view = render(createElement(DrawingCanvasTestHost, {
      evaluation: staleEvaluation.evaluation,
      evaluationState: staleEvaluation,
      canvasFocusRef,
      commandContext: {},
      leftPanelDockRef: createRef<HTMLDivElement>()
    }));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const unregister = registerSourceEditSession({
      hasPendingText: () => true,
      isComposing: () => false,
      flush: () => {
        useCadDocumentStore.getState().commitText("nui 1\npoint A = coordinate(x: 1, y: 0)\npoint B = coordinate(x: 100, y: 0)", "editor");
        return "flushed";
      }
    });

    try {
      fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 1 });
      fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 350, clientY: 200, pointerId: 1 });
      expect(useCadStore.getState().selectedElementId).not.toBe("point-b");

      const currentRevision = useCadDocumentStore.getState().compiledDocumentRevision;
      const pointBId = useCadDocumentStore.getState().elements.find((element) => element.name === "B")?.id;
      expect(pointBId).toBeDefined();
      await act(async () => {
        const fresh = referenceEvaluationState(currentRevision);
        view.rerender(createElement(DrawingCanvasTestHost, {
          evaluation: fresh.evaluation,
          evaluationState: fresh,
          canvasFocusRef,
          commandContext: {},
          leftPanelDockRef: createRef<HTMLDivElement>()
        }));
      });

      await waitFor(() => expect(useCadStore.getState().selectedElementId).toBe(pointBId));
      expect(document.activeElement).toBe(viewport);
    } finally {
      unregister();
    }
  });

  it("flushes pending editor text on pointerdown but not on pointermove alone", () => {
    const flush = vi.fn<SourceEditSession["flush"]>(() => "clean");
    const unregister = registerSourceEditSession({
      hasPendingText: () => false,
      isComposing: () => false,
      flush
    });

    try {
      const { viewport } = renderDrawingCanvas();

      fireEvent.pointerMove(viewport, {
        buttons: 0,
        clientX: 300,
        clientY: 250,
        pointerId: 1
      });
      expect(flush).not.toHaveBeenCalled();

      fireEvent.pointerDown(viewport, {
        button: 0,
        buttons: 1,
        clientX: 300,
        clientY: 250,
        pointerId: 1
      });
      // pointerdown always flushes first, via the Canvas boundary itself; a nested
      // dispatchCommand("selectElement", ...) call may flush again too (idempotent
      // since the session is already clean) -- both are pointerdown-triggered, not
      // pointermove-triggered, which is the behavior under test here.
      expect(flush.mock.calls[0]?.[0]).toBe("canvas-pointerdown");
      const callsAfterPointerDown = flush.mock.calls.length;
      expect(callsAfterPointerDown).toBeGreaterThan(0);

      // A preview-mode drag pointermove must not flush at all (commitMode "preview"
      // bypasses dispatchCommand's own flush call, && the Canvas boundary itself
      // only flushes on pointerdown).
      fireEvent.pointerMove(viewport, {
        buttons: 1,
        clientX: 320,
        clientY: 260,
        pointerId: 1
      });
      expect(flush.mock.calls.length).toBe(callsAfterPointerDown);

      // pointerup finalizes the drag as a commit-mode dispatchCommand call, which is
      // an independent, expected flush boundary (not the pointermove behavior under
      // test here).
      fireEvent.pointerUp(viewport, {
        buttons: 0,
        clientX: 320,
        clientY: 260,
        pointerId: 1
      });
      expect(flush.mock.calls.length).toBeGreaterThanOrEqual(callsAfterPointerDown);
    } finally {
      unregister();
    }
  });
});

describe("DrawingCanvas benchmark drag hooks", () => {
  afterEach(() => {
    abortBenchmarkSample();
    drainCompletedBenchmarkSamples();
  });

  it("claims a point drag through the production pointermove handler", () => {
    beginBenchmarkSample("point-drag-v1");
    const { viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 320,
      clientY: 260,
      pointerId: 1
    });

    const entry = capturePointerMoveEntry();
    expect(claimPointerMoveEntry(entry, "point")).toBe(false);
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 320,
      clientY: 260,
      pointerId: 1
    });
  });

  it("claims a Bezier handle drag through the production pointermove handler", () => {
    useCadStore.setState({
      selectedElementId: "curve-ac",
      selectedElementIds: ["curve-ac"]
    });
    beginBenchmarkSample("bezier-handle-drag-v1");
    const { viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 345,
      clientY: 250,
      pointerId: 1
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 345,
      clientY: 205,
      pointerId: 1
    });

    const entry = capturePointerMoveEntry();
    expect(claimPointerMoveEntry(entry, "bezier-handle")).toBe(false);
    fireEvent.pointerUp(viewport, {
      buttons: 0,
      clientX: 345,
      clientY: 205,
      pointerId: 1
    });
  });

  it("does not claim a point sample for a Bezier handle movement", () => {
    useCadStore.setState({
      selectedElementId: "curve-ac",
      selectedElementIds: ["curve-ac"]
    });
    beginBenchmarkSample("point-drag-v1");
    const { viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 345,
      clientY: 250,
      pointerId: 1
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 345,
      clientY: 205,
      pointerId: 1
    });

    const entry = capturePointerMoveEntry();
    expect(claimPointerMoveEntry(entry, "point")).toBe(true);
  });

  it("does not claim an unrelated pointer id", () => {
    beginBenchmarkSample("point-drag-v1");
    const { viewport } = renderDrawingCanvas();

    fireEvent.pointerDown(viewport, {
      button: 0,
      buttons: 1,
      clientX: 300,
      clientY: 250,
      pointerId: 1
    });
    fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 320,
      clientY: 260,
      pointerId: 2
    });

    const entry = capturePointerMoveEntry();
    expect(claimPointerMoveEntry(entry, "point")).toBe(true);
  });
});

describe("DrawingCanvas pending pointer intents", () => {
  // World (0, 0) renders at screen (250, 200) with the 500x400 test viewport.
  const twoPointText = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint B = coordinate(x: 100, y: 0)";
  const twoPointFlushText = `${twoPointText}\npoint C = coordinate(x: 0, y: 60)`;

  let unregisterSession: (() => void) | null = null;

  afterEach(() => {
    unregisterSession?.();
    unregisterSession = null;
    vi.useRealTimers();
  });

  const setPointerCaptureSpy = () => vi.mocked(HTMLElement.prototype.setPointerCapture);
  const releasePointerCaptureSpy = () => vi.mocked(HTMLElement.prototype.releasePointerCapture);
  const lastCaptureOpIsAcquire = () => {
    const setOrders = setPointerCaptureSpy().mock.invocationCallOrder;
    const releaseOrders = releasePointerCaptureSpy().mock.invocationCallOrder;
    return Math.max(0, ...setOrders) > Math.max(0, ...releaseOrders);
  };

  const idByName = (name: string) => {
    const id = useCadDocumentStore.getState().elements.find((element) => element.name === name)?.id;
    if (!id) throw new Error(`Missing element ${name}`);
    return id;
  };

  const pointByName = (name: string) => {
    const element = useCadDocumentStore.getState().elements.find((item) => item.name === name);
    if (!element || element.type !== "freePoint") throw new Error(`Missing free point ${name}`);
    return element;
  };

  const renderPendingCanvas = ({
    initialText,
    flushText,
    debouncedCommitText
  }: {
    initialText: string;
    /** Committed by the fake session's first flush; later flushes return "clean". */
    flushText?: string;
    /** Committed before render, as if the editor's debounced commit already ran. */
    debouncedCommitText?: string;
  }) => {
    useCadDocumentStore.getState().commitText(initialText, "test");
    const staleState = referenceEvaluationState(useCadDocumentStore.getState().compiledDocumentRevision);
    if (debouncedCommitText) useCadDocumentStore.getState().commitText(debouncedCommitText, "editor");
    const canvasFocusRef = createRef<HTMLDivElement>();
    const leftPanelDockRef = createRef<HTMLDivElement>();
    const propsFor = (state: EvaluationEngineState) => ({
      evaluation: state.evaluation,
      evaluationState: state,
      canvasFocusRef,
      leftPanelDockRef
    });
    const view = render(createElement(DrawingCanvasTestHost, propsFor(staleState)));
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport");
    if (!viewport) throw new Error("Missing canvas viewport");

    let pendingFlushText = flushText ?? null;
    unregisterSession = registerSourceEditSession({
      hasPendingText: () => pendingFlushText !== null,
      isComposing: () => false,
      flush: () => {
        if (pendingFlushText === null) return "clean";
        const text = pendingFlushText;
        pendingFlushText = null;
        useCadDocumentStore.getState().commitText(text, "editor");
        return "flushed";
      }
    });

    const deliverEvaluationState = async (overrides?: Partial<EvaluationEngineState>) => {
      await act(async () => {
        view.rerender(createElement(DrawingCanvasTestHost, propsFor({
          ...referenceEvaluationState(useCadDocumentStore.getState().compiledDocumentRevision),
          ...overrides
        })));
      });
    };

    return { view, viewport, deliverEvaluationState };
  };

  it("repaints the same styled label through dark, light, and dark Canvas themes", async () => {
    const source = [
      "nui 1", 'record LabelColors(ink: string = "#F2D8BE")',
      "const C: LabelColors = LabelColors()",
      "style Old {", "  background: #336699,", "}",
      "style Adaptive {", "  color: C.ink,", "  background: autoContrast(C.ink),", "}",
      'text Caption[Old, Adaptive] = label(text: "Sample", anchor: (3, 10), size: 4, angleDeg: 15)'
    ].join("\n");
    const fills: Array<{ color: string; box: number[] }> = [];
    const textPositions: number[][] = [];
    const ctx = {
      ...mockCanvasContext(), fillStyle: "", strokeText: vi.fn(), rotate: vi.fn(),
      fillText: vi.fn((_text: string, x: number, y: number) => textPositions.push([x, y])),
      translate: vi.fn(),
      fillRect: vi.fn((...box: number[]) => fills.push({ color: ctx.fillStyle, box }))
    };
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    const dark = { ...LEGACY_CANVAS_THEME, background: "#1E1E1E" };
    const light = { ...LEGACY_CANVAS_THEME, background: "#FFFFFF" };
    const view = renderSourceBackedCanvas({ source, canvasTheme: dark });
    const frame = async (expected: string[]) => {
      await waitFor(() => expect(ctx.fillText).toHaveBeenCalledWith("Sample", 0, expect.any(Number)));
      expect(fills.map(fill => fill.color)).toEqual(expected);
      expect(ctx.fillStyle.toLowerCase()).toBe("#f2d8be");
      const position = textPositions.at(-1);
      const translation = ctx.translate.mock.calls.at(-1);
      const rotation = ctx.rotate.mock.calls.at(-1);
      fills.length = 0;
      textPositions.length = 0;
      ctx.fillText.mockClear();
      ctx.translate.mockClear();
      ctx.rotate.mockClear();
      return [position, translation, rotation];
    };
    const first = await frame(["#1E1E1E"]);
    view.rerenderTheme(light);
    expect(await frame(["#FFFFFF", "#222222"])).toEqual(first);
    view.rerenderTheme(dark);
    expect(await frame(["#1E1E1E"])).toEqual(first);
  });

  it("moves the pressed point by the drag delta even when the drop position is blank", async () => {
    const { viewport, deliverEvaluationState } = renderPendingCanvas({
      initialText: twoPointText,
      flushText: twoPointFlushText
    });

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 380, clientY: 210, pointerId: 1 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 400, clientY: 190, pointerId: 1 });
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 400, clientY: 190, pointerId: 1 });
    expect(pointByName("B")).toMatchObject({ x: 100, y: 0 });

    await deliverEvaluationState();
    await waitFor(() => expect(pointByName("B")).toMatchObject({ x: 150, y: 10 }));
    expect(useCadStore.getState().selectedElementId).toBe(idByName("B"));

    // A later evaluation update must not re-apply the resolved intent.
    await deliverEvaluationState();
    expect(pointByName("B")).toMatchObject({ x: 150, y: 10 });
  });

  it("keeps drag previews out of the drag base and commits one undoable selection-preserving change", async () => {
    const { viewport, deliverEvaluationState } = renderPendingCanvas({ initialText: twoPointText });
    const bId = idByName("B");
    act(() => { useCadDocumentStore.setState({ past: [], future: [] }); });

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 380, clientY: 210, pointerId: 1 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 400, clientY: 190, pointerId: 1 });
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 400, clientY: 190, pointerId: 1 });

    await deliverEvaluationState();
    await waitFor(() => expect(pointByName("B")).toMatchObject({ x: 150, y: 10 }));
    expect(useCadDocumentStore.getState().past).toHaveLength(1);
    expect(useCadUiStore.getState().selectedElementId).toBe(bId);

    act(() => { useCadDocumentStore.getState().undo(); });
    expect(pointByName("B")).toMatchObject({ x: 100, y: 0 });
    expect(useCadUiStore.getState().selectedElementId).toBe(bId);
    act(() => { useCadDocumentStore.getState().redo(); });
    expect(pointByName("B")).toMatchObject({ x: 150, y: 10 });
    expect(useCadUiStore.getState().selectedElementId).toBe(bId);
  });

  it("drags the point grabbed at the press position, not the element under the drop position", async () => {
    const { viewport, deliverEvaluationState } = renderPendingCanvas({
      initialText: "nui 1\npoint P = coordinate(x: 0, y: 0)\npoint Q = coordinate(x: 50, y: 0)",
      flushText: "nui 1\npoint P = coordinate(x: 0, y: 0)\npoint Q = coordinate(x: 50, y: 0)\npoint R = coordinate(x: 0, y: 60)"
    });

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 250, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 300, clientY: 195, pointerId: 1 });
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 300, clientY: 195, pointerId: 1 });

    await deliverEvaluationState();
    await waitFor(() => expect(pointByName("P")).toMatchObject({ x: 50, y: 5 }));
    expect(pointByName("Q")).toMatchObject({ x: 50, y: 0 });
    expect(useCadStore.getState().selectedElementId).toBe(idByName("P"));
  });

  it("continues a held drag from the press target when the evaluation arrives before pointerup", async () => {
    const { viewport, deliverEvaluationState } = renderPendingCanvas({
      initialText: twoPointText,
      flushText: twoPointFlushText
    });

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 370, clientY: 200, pointerId: 1 });
    expect(useCadStore.getState().selectedElementId).not.toBe(idByName("B"));

    await deliverEvaluationState();
    await waitFor(() => expect(viewport).toHaveClass("is-point-dragging"));
    expect(useCadStore.getState().selectedElementId).toBe(idByName("B"));
    expect(lastCaptureOpIsAcquire()).toBe(true);

    // The pointerup lands outside the 500x400 viewport; the capture acquired at
    // resolution keeps routing it to the canvas gesture.
    const releaseCallsBeforeUp = releasePointerCaptureSpy().mock.calls.length;
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 400, clientY: 190, pointerId: 1 });
    expect(releasePointerCaptureSpy().mock.calls.length).toBe(releaseCallsBeforeUp);
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 600, clientY: 150, pointerId: 1 });

    expect(pointByName("B")).toMatchObject({ x: 350, y: 50 });
    expect(viewport).not.toHaveClass("is-point-dragging");
    expect(releasePointerCaptureSpy()).toHaveBeenCalledWith(1);
  });

  it("defers a click when the pointerdown flush is clean but the evaluation is stale", async () => {
    const { viewport, deliverEvaluationState } = renderPendingCanvas({
      initialText: twoPointText,
      debouncedCommitText: twoPointFlushText
    });

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 350, clientY: 200, pointerId: 1 });
    expect(useCadStore.getState().selectedElementId).not.toBe(idByName("B"));

    await deliverEvaluationState();
    await waitFor(() => expect(useCadStore.getState().selectedElementId).toBe(idByName("B")));
  });

  it.each(["release before evaluation", "release after evaluation", "modified release", "cancel", "expired", "superseded", "drag returned"])(
    "handles a deferred blank click with %s",
    async (ending) => {
      const hostAdapter = createFakeCanvasHostAdapter({ compiledDocumentRevision: 1 });
      const evaluation = evaluateElements(hostAdapter.elements);
      const canvasFocusRef = createRef<HTMLDivElement>();
      const renderAt = (revision: number) => createElement(DrawingCanvas, {
        evaluation,
        evaluationState: { ...referenceEvaluationState(revision), evaluation },
        canvasFocusRef,
        hostAdapter
      });
      const view = render(renderAt(0));
      const viewport = canvasFocusRef.current!;
      const deliverEvaluationState = () => act(async () => view.rerender(renderAt(1)));
      const atBlank = { pointerId: 1, clientX: 20, clientY: 20 };
      if (ending === "expired") vi.useFakeTimers();
      fireEvent.pointerDown(viewport, { ...atBlank, button: 0, buttons: 1 });
      if (ending === "cancel") fireEvent.pointerCancel(viewport, atBlank);
      if (ending === "release after evaluation") await deliverEvaluationState();
      expect(hostAdapter.clearCanvasSelection).not.toHaveBeenCalled();
      if (ending === "drag returned") {
        fireEvent.pointerMove(viewport, { ...atBlank, clientX: 29, buttons: 1 });
        fireEvent.pointerMove(viewport, { ...atBlank, buttons: 1 });
      }
      fireEvent.pointerUp(viewport, { ...atBlank, button: 0, buttons: 0, shiftKey: ending === "modified release" });
      if (ending === "release before evaluation") {
        fireEvent(viewport, new PointerEvent("lostpointercapture", { ...atBlank, bubbles: true }));
        fireEvent.pointerMove(viewport, { ...atBlank, clientX: 100, clientY: 100, buttons: 0 });
      } else if (ending === "expired") {
        act(() => { vi.advanceTimersByTime(5001); });
        vi.useRealTimers();
      } else if (ending === "superseded") {
        await act(async () => { await Promise.resolve(); });
        const replacement = { ...atBlank, clientX: 30, shiftKey: true };
        setPointerCaptureSpy().mockClear();
        fireEvent.pointerDown(viewport, { ...replacement, button: 0, buttons: 1 });
        expect(setPointerCaptureSpy()).toHaveBeenCalledWith(1);
        fireEvent.pointerUp(viewport, { ...replacement, button: 0, buttons: 0 });
      }
      if (ending !== "release after evaluation") await deliverEvaluationState();
      expect(hostAdapter.clearCanvasSelection).toHaveBeenCalledTimes(ending.startsWith("release") ? 1 : 0);
      expect(hostAdapter.commitCanvasRectangleSelection).toHaveBeenCalledTimes(ending === "drag returned" ? 1 : 0);
      expect(hostAdapter.selectElement).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["existing target drag", false, 25],
    ["new target drag", true, 25],
    ["new target click", true, 0]
  ] as const)("does not replay a deferred %s after capture loss", async (_label, added, distance) => {
    const initialText = added ? "nui 1\npoint A = coordinate(x: 0, y: 0)" : twoPointText;
    const { viewport, deliverEvaluationState } = renderPendingCanvas({
      initialText,
      flushText: twoPointFlushText
    });
    const start = { pointerId: 1, clientX: 350, clientY: 200 };
    fireEvent.pointerDown(viewport, { ...start, button: 0, buttons: 1 });
    fireEvent.pointerMove(viewport, { ...start, clientX: start.clientX + distance, buttons: 1 });
    fireEvent.pointerUp(viewport, { ...start, clientX: start.clientX + distance, button: 0, buttons: 0 });
    fireEvent(viewport, new PointerEvent("lostpointercapture", { ...start, bubbles: true }));

    await deliverEvaluationState();
    expect(pointByName("B")).toMatchObject({ x: 100, y: 0 });
    expect(useCadStore.getState().selectedElementId).not.toBe(idByName("B"));
  });

  it("replaces a waiting intent with the next gesture and keeps the reused pointer capture", async () => {
    const { viewport, deliverEvaluationState } = renderPendingCanvas({
      initialText: twoPointText,
      flushText: twoPointFlushText
    });
    const bId = idByName("B");
    const selectionLog: (string | null)[] = [];
    const unsubscribe = useCadUiStore.subscribe((state) => {
      selectionLog.push(state.selectedElementId);
    });

    try {
      fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 1 });
      fireEvent.pointerUp(viewport, { buttons: 0, clientX: 350, clientY: 200, pointerId: 1 });
      await act(async () => { await Promise.resolve(); });

      fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 250, clientY: 200, pointerId: 1 });
      // The same pointer id replaced the waiting intent; the capture acquired by
      // the new gesture must survive the old intent's cleanup.
      expect(lastCaptureOpIsAcquire()).toBe(true);
      fireEvent.pointerUp(viewport, { buttons: 0, clientX: 250, clientY: 200, pointerId: 1 });

      await deliverEvaluationState();
      await waitFor(() => expect(useCadStore.getState().selectedElementId).toBe(idByName("A")));
      // The replaced click on B never resolves later.
      expect(selectionLog).not.toContain(bId);
      await deliverEvaluationState();
      expect(useCadStore.getState().selectedElementId).toBe(idByName("A"));
    } finally {
      unsubscribe();
    }
  });

  it("cancels a waiting intent on pointercancel and never executes it", async () => {
    const { viewport, deliverEvaluationState } = renderPendingCanvas({
      initialText: twoPointText,
      flushText: twoPointFlushText
    });
    const bId = idByName("B");

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 1 });
    const releaseCallsBeforeCancel = releasePointerCaptureSpy().mock.calls.length;
    fireEvent.pointerCancel(viewport, { pointerId: 1 });
    expect(releasePointerCaptureSpy().mock.calls.length).toBe(releaseCallsBeforeCancel + 1);

    await deliverEvaluationState();
    expect(useCadStore.getState().selectedElementId).not.toBe(bId);
    expect(pointByName("B")).toMatchObject({ x: 100, y: 0 });
  });

  it("cancels a waiting intent after the deadline instead of keeping it forever", async () => {
    vi.useFakeTimers();
    const { viewport, deliverEvaluationState } = renderPendingCanvas({
      initialText: twoPointText,
      flushText: twoPointFlushText
    });
    const bId = idByName("B");

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 1 });
    act(() => {
      vi.advanceTimersByTime(5001);
    });
    expect(useCadUiStore.getState().commandErrorMessage).toContain("タイムアウト");

    vi.useRealTimers();
    await deliverEvaluationState();
    expect(useCadStore.getState().selectedElementId).not.toBe(bId);
  });

  it("cancels immediately when the flushed text has fatal diagnostics", () => {
    const { viewport } = renderPendingCanvas({
      initialText: twoPointText,
      flushText: `${twoPointText}\npoint`
    });
    const bId = idByName("B");

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 1 });

    expect(useCadUiStore.getState().commandErrorMessage).toContain("構文エラー");
    expect(useCadStore.getState().selectedElementId).not.toBe(bId);
  });

  it("cancels when the matching evaluation fails, without resolving on a later success", async () => {
    const { viewport, deliverEvaluationState } = renderPendingCanvas({
      initialText: twoPointText,
      flushText: twoPointFlushText
    });
    const bId = idByName("B");

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 350, clientY: 200, pointerId: 1 });

    await deliverEvaluationState({ status: "failed", error: new Error("evaluation failed") });
    expect(useCadUiStore.getState().commandErrorMessage).toContain("評価に失敗");

    await deliverEvaluationState();
    expect(useCadStore.getState().selectedElementId).not.toBe(bId);
  });

  it("cancels when the pressed target was deleted by the flushed document", async () => {
    const { viewport, deliverEvaluationState } = renderPendingCanvas({
      initialText: twoPointText,
      flushText: "nui 1\npoint A = coordinate(x: 0, y: 0)"
    });
    const bId = idByName("B");

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 350, clientY: 200, pointerId: 1 });

    await deliverEvaluationState();
    expect(useCadUiStore.getState().commandErrorMessage).toContain("削除");
    expect(useCadStore.getState().selectedElementId).not.toBe(bId);
  });

  it.each([{ deleted: "foreground", deleteFront: true }, { deleted: "background", deleteFront: false }])(
    "#2445 guards the deferred authored foreground when the $deleted is deleted", async ({ deleteFront }) => {
    useCadUiStore.getState().setCommandErrorMessage(null);
    const back = "line Back = polyline(points: [(0,20), (38,20), (40,20)], closed: false)";
    const front = "line Front = segment(start: (5,20), end: (35,20))";
    const world = screenFor({ x: 20, y: 20 });
    const { viewport, deliverEvaluationState } = renderPendingCanvas({
      initialText: ["nui 1", back, front].join("\n"),
      flushText: ["nui 1", deleteFront ? back : "const Ignored: number = 0",
        deleteFront ? "const Ignored: number = 0" : front].join("\n")
    });
    const survivingName = deleteFront ? "Back" : "Front";
    const survivingId = idByName(survivingName);
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: world.x, clientY: world.y, pointerId: 2445 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: world.x, clientY: world.y, pointerId: 2445 });
    expect(idByName(survivingName)).toBe(survivingId);
    await deliverEvaluationState();
    if (deleteFront) {
      expect(useCadUiStore.getState().commandErrorMessage).toContain("削除");
      expect(useCadStore.getState().selectedElementId).toBeNull();
    } else {
      expect(useCadUiStore.getState().commandErrorMessage ?? "").not.toContain("削除");
      expect(useCadStore.getState().selectedElementId).toBe(survivingId);
    }
  });

  it("releases the waiting capture on unmount", () => {
    const { view, viewport } = renderPendingCanvas({
      initialText: twoPointText,
      flushText: twoPointFlushText
    });

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 1 });
    const releaseCallsBeforeUnmount = releasePointerCaptureSpy().mock.calls.length;
    view.unmount();

    expect(releasePointerCaptureSpy().mock.calls.length).toBe(releaseCallsBeforeUnmount + 1);
    expect(releasePointerCaptureSpy()).toHaveBeenCalledWith(1);
  });
});

it.each(["same choice", "OFF then ON"] as const)("#2401 resolves mixed overlap and consumes only a current exact choice (%s)", (scenario) => {
  const original = bezierShiftTestElements();
  const evaluation = evaluateElements(original);
  const curve = evaluation.preMutationGeometry?.get("curve-ac");
  if (curve?.kind !== "bezierCurve") throw new Error("Expected actual pre-mutation Bezier geometry");
  const at = curve.segments[0]!.control1;
  const elements: CadElement[] = [...original, { id: "overlap-point", name: "Coincident", type: "freePoint",
    activity: "visible", x: at.x, y: at.y }];
  useCadUiStore.setState({ selectedElementId: null, selectedElementIds: [], selectionSubject: { kind: "elements" } });
  const moveBezierHandleByDelta = vi.fn<CanvasHostAdapter["moveBezierHandleByDelta"]>(() => ({ status: "applied" }));
  const movePointElementByDelta = vi.fn<CanvasHostAdapter["movePointElementByDelta"]>(() => ({ status: "applied" }));
  const previewCanvasSelection = vi.fn<CanvasHostAdapter["previewCanvasSelection"]>((_before, elementId) => {
    useCadUiStore.setState({ selectedElementId: elementId, selectedElementIds: [elementId], selectionSubject: { kind: "elements" } });
  });
  const { container, viewport, rerenderHostAdapter } = renderWithHostAdapter({
    elements, canonicalElements: elements, selectedElementId: null, selectedElementIds: [],
    showCanvasPoints: false, showCanvasDraggableTargets: true,
    draggableSourceProof: element => element.id === "curve-ac" || element.id === "overlap-point",
    moveBezierHandleByDelta, movePointElementByDelta, previewCanvasSelection,
    getCurrentCanonicalDocument: () => ({ elements, sourceRevision: 1, compiledDocumentRevision: 0,
      sourceText: "nui 1", docText: "nui 1" })
  });
  const handle = container.querySelector('[data-draggable-handle="curve-ac:start"] .overlay-bezier-handle-point')!;
  expect(handle).toBeInTheDocument();
  expect(container.querySelector('[data-draggable-point="overlap-point"]')).toBeInTheDocument();
  const x = Number(handle.getAttribute("cx")), y = Number(handle.getAttribute("cy"));
  fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: x, clientY: y, pointerId: 1 });
  fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: x, clientY: y, pointerId: 1 });
  const menu = screen.getByRole("listbox", { name: "重なった要素の選択候補" });
  expect(within(menu).getByRole("option", { name: /Coincident/ })).toBeInTheDocument();
  fireEvent.click(within(menu).getByRole("option", { name: /start/ }));
  expect(container.querySelector('[data-draggable-handle="curve-ac:start"]'))
    .toHaveAttribute("data-drag-target-highlighted", "true");
  expect(moveBezierHandleByDelta).not.toHaveBeenCalled();
  expect(movePointElementByDelta).not.toHaveBeenCalled();
  if (scenario === "OFF then ON") {
    rerenderHostAdapter({ showCanvasDraggableTargets: false });
    rerenderHostAdapter({ showCanvasDraggableTargets: true });
    expect(container.querySelector('[data-drag-target-highlighted="true"]')).toBeNull();
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: x, clientY: y, pointerId: 2 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: x, clientY: y, pointerId: 2 });
    expect(screen.getByRole("listbox", { name: "重なった要素の選択候補" })).toBeInTheDocument();
    expect(moveBezierHandleByDelta).not.toHaveBeenCalled();
    return;
  }
  fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: x, clientY: y, pointerId: 2 });
  fireEvent.pointerMove(viewport, { buttons: 1, clientX: x + 9, clientY: y + 4, pointerId: 2 });
  fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: x + 9, clientY: y + 4, pointerId: 2 });
  expect(moveBezierHandleByDelta).toHaveBeenCalledWith(expect.objectContaining({
    elementId: "curve-ac", bezierHandleRole: "start", commitMode: "commit"
  }));
  expect(movePointElementByDelta).not.toHaveBeenCalled();
});

it("#2401 Escape dismisses draggable targets without clearing the existing selection", () => {
  const hideCanvasDraggableTargets = vi.fn();
  const clearCanvasSelection = vi.fn();
  const { viewport } = renderWithHostAdapter({ showCanvasDraggableTargets: true, hideCanvasDraggableTargets, clearCanvasSelection });
  viewport.focus();
  fireEvent.keyDown(viewport, { key: "Escape" });
  expect(hideCanvasDraggableTargets).toHaveBeenCalledTimes(1);
  expect(clearCanvasSelection).not.toHaveBeenCalled();
});

it("#2951 hidden ordinary markers hover and select only through the enabled explicit draggable presentation", async () => {
  const elements: CadElement[]=[{id:"explicit-drag",name:"Marker",type:"freePoint",activity:"visible",x:4,y:8}];
  const selectElement=vi.fn<CanvasHostAdapter["selectElement"]>();
  const {viewport,container,rerenderHostAdapter}=renderWithHostAdapter({
    elements,canonicalElements:elements,selectedElementId:null,selectedElementIds:[],
    showCanvasPoints:false,showCanvasDraggableTargets:true,draggableSourceProof:()=>true,selectElement
  });
  const marker=container.querySelector('[data-draggable-point="explicit-drag"]')!;
  const clientX=Number(marker.getAttribute("cx")),clientY=Number(marker.getAttribute("cy"));
  fireEvent.pointerMove(viewport,{buttons:0,clientX,clientY,pointerId:1});
  await waitFor(()=>expect(container.querySelector('[data-element-identity="explicit-drag"]')).toBeInTheDocument());
  expect(selectElement).not.toHaveBeenCalled();
  fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX,clientY,pointerId:2,shiftKey:true});
  fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX,clientY,pointerId:2,shiftKey:true});
  expect(selectElement).toHaveBeenLastCalledWith("explicit-drag","add");
  const count=selectElement.mock.calls.length;
  rerenderHostAdapter({showCanvasDraggableTargets:false});
  expect(container.querySelector('[data-draggable-point="explicit-drag"]')).toBeNull();
  fireEvent.pointerMove(viewport,{buttons:0,clientX,clientY,pointerId:3});
  fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX,clientY,pointerId:3,shiftKey:true});
  fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX,clientY,pointerId:3,shiftKey:true});
  expect(selectElement).toHaveBeenCalledTimes(count);
  expect(container.querySelector('[data-element-identity="explicit-drag"]')).toBeNull();
});

it("#2401 drags a proved point with ordinary point display off without losing its admission during the gesture", () => {
  const elements: CadElement[] = [{ id: "explicit-drag", name: "Marker", type: "freePoint", activity: "visible", x: 4, y: 8 }];
  const proof = vi.fn(() => true);
  const movePointElementByDelta = vi.fn<CanvasHostAdapter["movePointElementByDelta"]>(() => ({ status: "applied" }));
  const { viewport, container } = renderWithHostAdapter({
    elements, canonicalElements: elements, selectedElementId: null, selectedElementIds: [],
    showCanvasPoints: false, showCanvasDraggableTargets: true, draggableSourceProof: proof, movePointElementByDelta
  });
  const marker = container.querySelector('[data-draggable-point="explicit-drag"]')!;
  const x = Number(marker.getAttribute("cx")), y = Number(marker.getAttribute("cy"));
  const proofCalls = proof.mock.calls.length;
  fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: x, clientY: y, pointerId: 4 });
  fireEvent.pointerMove(viewport, { buttons: 1, clientX: x + 12, clientY: y + 8, pointerId: 4 });
  expect(useCadUiStore.getState().canvasSelectionEligibleElementIds?.has("explicit-drag")).toBe(true);
  expect(proof).toHaveBeenCalledTimes(proofCalls);
  fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: x + 12, clientY: y + 8, pointerId: 4 });
  expect(movePointElementByDelta).toHaveBeenCalledWith(expect.objectContaining({
    elementId: "explicit-drag", commitMode: "commit"
  }));
});

it.each(["confirmed", "Alt-primary", "OFF then ON", "Zero chosen", "source edited"] as const)(
  "#2401 confirms only the exact movable point and commits one Source Undo (%s)", scenario => {
  const zeroDefinition = "point Zero = between(start: A, end: A, ratio: 0.5)";
  const source = ["nui 1", "point A = coordinate(", "  x: 0,", "  y: 0,", ")", zeroDefinition,
    "point B = coordinate(x: 50, y: 50)"].join("\n");
  useCadDocumentStore.getState().commitText(source, "test");
  useCadUiStore.setState({ selectedElementId: null, selectedElementIds: [], selectionSubject: { kind: "elements" } });
  const doc = useCadDocumentStore.getState();
  const a = doc.elements.find(element => element.name === "A")!.id;
  const zero = doc.elements.find(element => element.name === "Zero")!.id;
  const move = vi.fn<CanvasHostAdapter["movePointElementByDelta"]>(action => dispatchCommand("movePointElementByDelta", action));
  const { container, viewport, rerenderHostAdapter } = renderWithHostAdapter({
    elements: doc.elements, canonicalElements: doc.elements, compiledDocument: doc.doc,
    compiledDocumentRevision: doc.compiledDocumentRevision, selectedElementId: null, selectedElementIds: [],
    showCanvasDraggableTargets: true, draggableSourceProof: element => element.id === a,
    canvasGridSettings: { enabled: false, snapEnabled: false, spacingMm: 10, majorEvery: 5 },
    getCurrentCanonicalDocument: () => {
      const current = useCadDocumentStore.getState();
      return { elements: current.elements, sourceText: current.sourceText, docText: current.docText,
        sourceRevision: current.sourceRevision, compiledDocumentRevision: current.compiledDocumentRevision };
    },
    previewCanvasSelection: (before, id, mode) => previewCanvasSelection(before, id, mode, doc.elements),
    getCanvasSelectionSnapshot: () => canvasSelectionSnapshot(),
    finalizeCanvasSelectionSession: before => finalizeCanvasSelectionSession(before),
    selectElement: (elementId, selectionMode) => dispatchCommand("selectElement", { elementId, selectionMode }),
    movePointElementByDelta: move
  });
  expect(container.querySelector(`[data-draggable-point="${a}"]`)).toBeInTheDocument();
  expect(container.querySelector(`[data-draggable-point="${zero}"]`)).toBeNull();
  const origin = screenFor({ x: 0, y: 0 });
  fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: origin.x, clientY: origin.y, pointerId: 101 });
  fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: origin.x, clientY: origin.y, pointerId: 101 });
  const popup = screen.getByRole("listbox", { name: "重なった要素の選択候補" });
  const aOption = within(popup).getAllByRole("option").find(option => option.id === `canvas-overlap-candidate-${a}`)!;
  const zeroOption = within(popup).getAllByRole("option").find(option => option.id === `canvas-overlap-candidate-${zero}`)!;
  expect(aOption).toHaveTextContent("ドラッグ可");
  expect(zeroOption).toHaveTextContent("ドラッグ不可");
  fireEvent.click(scenario === "Zero chosen" ? zeroOption : aOption);
  expect(useCadUiStore.getState().selectedElementId).toBe(scenario === "Zero chosen" ? zero : a);
  expect(useCadDocumentStore.getState().sourceText).toBe(source);
  expect(move).not.toHaveBeenCalled();
  if (scenario === "OFF then ON") {
    rerenderHostAdapter({ showCanvasDraggableTargets: false });
    rerenderHostAdapter({ showCanvasDraggableTargets: true });
    expect(container.querySelector('[data-drag-target-highlighted="true"]')).toBeNull();
  } else if (scenario === "Zero chosen") {
    rerenderHostAdapter({ selectedElementId: zero, selectedElementIds: [zero] });
    expect(container.querySelector(`[data-draggable-point="${a}"]`)).toBeNull();
    expect(container.querySelector(".overlay-fixed-point.overlay-selected-point")).toBeInTheDocument();
  } else if (scenario === "source edited") {
    act(() => { useCadDocumentStore.getState().commitText(source + "\n// changed", "editor"); });
  }

  const confirmedCursor = () => container.querySelector('[data-confirmed-drag-cursor]');
  if (scenario === "confirmed") {
    expect(confirmedCursor()).toHaveAttribute("data-confirmed-drag-cursor", a);
    expect(confirmedCursor()).toHaveAttribute("cx", String(origin.x));
    expect(confirmedCursor()).toHaveAttribute("cy", String(origin.y));
    expect(confirmedCursor()).toHaveClass("overlay-draggable-point");
    expect(confirmedCursor()).not.toHaveClass("overlay-fixed-point");
    const fixedMarker = container.querySelector(".overlay-fixed-point")!;
    expect(fixedMarker.compareDocumentPosition(confirmedCursor()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  } else if (scenario === "OFF then ON" || scenario === "Zero chosen") {
    expect(confirmedCursor()).toBeNull();
  }
  dragPoint(viewport, { fromX: origin.x, fromY: origin.y, toX: origin.x + 12, toY: origin.y + 8, pointerId: 102,
    altKey: scenario === "Alt-primary" });
  expect(confirmedCursor()).toBeNull();
  const commitTargets = move.mock.calls.flatMap(([action]) => action.commitMode === "commit" ? [action.elementId] : []);
  if (scenario !== "confirmed") {
    expect(commitTargets).not.toContain(a);
    expect(useCadDocumentStore.getState().sourceText).toBe(scenario === "source edited" ? source + "\n// changed" : source);
    return;
  }
  expect(commitTargets).toEqual([a]);
  const zoom = DEFAULT_CANVAS_VIEWPORT.zoom;
  const expected = source.replace("  x: 0,\n  y: 0,", `  x: ${12 / zoom},\n  y: ${-8 / zoom},`);
  expect(useCadDocumentStore.getState().sourceText).toBe(expected);
  useCadDocumentStore.getState().undo();
  expect(useCadDocumentStore.getState().sourceText).toBe(source);
});

it("#2771 path station dispatches ordered world samples including reversal and unsnapped diagonal",()=>{
 const source=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)","point P=between(start:A,end:B,ratio:0.5)"].join("\n");
 useCadDocumentStore.getState().commitText(source,"test");
 const doc=useCadDocumentStore.getState();
 const id=doc.elements.find(element=>element.name==="P")!.id;
 const move=vi.fn<CanvasHostAdapter["movePointElementByDelta"]>(()=>({status:"pending"}));
 const {container,viewport}=renderWithHostAdapter({elements:doc.elements,canonicalElements:doc.elements,
  showCanvasPoints:false,showCanvasDraggableTargets:true,draggableSourceProof:()=>false,
  relativePathStationIds:new Set([id]),movePointElementByDelta:move});
 const marker=container.querySelector(`[data-draggable-point="${id}"]`)!;
 expect(marker).toBeTruthy();
 const x=Number(marker.getAttribute("cx")),y=Number(marker.getAttribute("cy"));
 fireEvent.pointerDown(viewport,{button:0,buttons:1,pointerId:34,clientX:x,clientY:y});
 fireEvent.pointerMove(viewport,{buttons:1,pointerId:34,clientX:x+12,clientY:y+8,shiftKey:true});
 fireEvent.pointerMove(viewport,{buttons:1,pointerId:34,clientX:x,clientY:y,shiftKey:true});
 fireEvent.pointerUp(viewport,{button:0,buttons:0,pointerId:34,clientX:x,clientY:y});
 const actions=move.mock.calls.map(([action])=>action);
 expect(actions.map(action=>action.commitMode)).toEqual(["preview","preview","commit"]);
 const samples=actions.at(-1)!.relativePathMotion!.samples;
 expect(samples).toHaveLength(2);
 expect(samples[0]!.dx).toBeGreaterThan(0);expect(samples[0]!.dy).toBeLessThan(0);
 expect(samples[1]).toEqual({dx:-samples[0]!.dx,dy:-samples[0]!.dy});
 expect(actions.every(action=>action.relativePathMotion?.gestureId===actions[0]!.relativePathMotion?.gestureId)).toBe(true);
});

it.each([
  ["React",false,true], ["React",false,false], ["native fallback",true,true], ["native fallback",true,false]
] as const)("#2771 %s carries coalesced samples and releases Slide exactly once (React blocked %s, normal points %s)",async (_route,blockReact,showCanvasPoints)=>{
  const source=["nui 1","point A = coordinate(x: 0, y: 40)","point B = coordinate(x: 100, y: 40)",
    "line Rail = segment(start: A, end: B)","point Slide = onLine(from: Rail#start, distance: 35)",
    "point C = coordinate(x: 0, y: 0)","point D = coordinate(x: 100, y: 0)",
    "line Lower = segment(start: C, end: D)","point Middle = between(start: C, end: D, ratio: 0.6)"].join("\n");
  useCadDocumentStore.getState().commitText(source,"test");
  const doc=useCadDocumentStore.getState();
  const slide=doc.elements.find(element=>element.name==="Slide")!.id;
  const middle=doc.elements.find(element=>element.name==="Middle")!.id;
  const move=vi.fn<CanvasHostAdapter["movePointElementByDelta"]>(()=>({status:"pending"}));
  const container=document.createElement("div");
  document.body.append(container);
  const block=(event:Event)=>event.stopImmediatePropagation();
  if(blockReact)for(const name of ["pointerdown","pointermove","pointerup"])container.addEventListener(name,block);
  try{
    const {viewport}=renderWithHostAdapter({elements:doc.elements,canonicalElements:doc.elements,showCanvasPoints,
      showCanvasDraggableTargets:true,draggableSourceProof:()=>false,relativePathStationIds:new Set([slide,middle]),
      movePointElementByDelta:move},{nativePointerBoundaryFallback:true,container});
    const marker=viewport.querySelector(`[data-draggable-point="${slide}"]`)!;
    expect(marker).toBeInTheDocument();
    expect(viewport.querySelector(`[data-draggable-point="${middle}"]`)).toBeInTheDocument();
    const x=Number(marker.getAttribute("cx")),y=Number(marker.getAttribute("cy"));
    const eventFor=(type:string,dx:number,dy:number,buttons:number,samples?:readonly {clientX:number;clientY:number}[])=>{
      const event=new PointerEvent(type,{pointerId:78,button:0,buttons,clientX:x+dx,clientY:y+dy,bubbles:true});
      if(samples)Object.defineProperty(event,"getCoalescedEvents",{value:function(this:PointerEvent){
        expect(this).toBe(event);
        return samples;
      }});
      return event;
    };
    await act(async()=>{fireEvent(viewport,eventFor("pointerdown",0,0,1));});
    await act(async()=>{fireEvent(viewport,eventFor("pointermove",12,8,1,[{clientX:x+3,clientY:y+4},{clientX:x+12,clientY:y+8}]));});
    await act(async()=>{fireEvent(viewport,eventFor("pointerup",6,5,0));});
    const actions=move.mock.calls.map(([action])=>action);
    expect(actions.map(action=>[action.elementId,action.commitMode])).toEqual([[slide,"preview"],[slide,"commit"]]);
    const zoom=DEFAULT_CANVAS_VIEWPORT.zoom;
    expect(actions.at(-1)?.relativePathMotion?.samples).toEqual([{dx:3/zoom,dy:-4/zoom},{dx:9/zoom,dy:-4/zoom},{dx:-6/zoom,dy:3/zoom}]);
  }finally{container.remove();}
});
