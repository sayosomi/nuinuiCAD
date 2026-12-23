import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ModuleMaterialization } from "@nuinuicad/nui-language";
import { evaluateElements } from "../geometry/evaluate";
import { pickCandidates } from "../model/pickCandidates";
import { DEFAULT_CANVAS_VIEWPORT } from "../state/cadUiStore";
import type { CadElement, ComputedLine, ComputedPoint, EvaluationResult } from "../types/geometry";
import { useCanvasOverlayData } from "./useCanvasOverlayData";
import { hitTestCanvasGeometry } from "./DrawingCanvasHitTest";
import { worldToScreen } from "./canvasViewport";

describe("useCanvasOverlayData", () => {
  it("passes each image element ID through the real overlay URL resolver", () => {
    const sourcePath = "./reference.png";
    const elements: CadElement[] = ["root-image", "imported-image"].map((id) => ({
      id,
      name: id,
      type: "image",
      activity: "visible",
      sourcePath,
      originPoint: { mode: "coordinate", x: 0, y: 0 },
      naturalWidthPx: 600,
      naturalHeightPx: 400,
      sourceDpi: 150,
      targetPixelsPerMm: 5.905511811,
      scale: 1,
      angleDeg: 0,
      mirrorX: false
    }));
    const resolveImageSourceUrl = vi.fn((path: string, elementId?: string) => `${elementId}:${path}`);
    const evaluation = evaluateElements(elements);
    const { result } = renderHook(() => useCanvasOverlayData({
      evaluation,
      elements,
      selectedElementId: null,
      pointPickCandidates: [],
      viewportSize: { width: 500, height: 400 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      resolveImageSourceUrl
    }));

    expect(resolveImageSourceUrl.mock.calls).toEqual([
      [sourcePath, "root-image"],
      [sourcePath, "imported-image"]
    ]);
    expect(result.current.overlayImages.map(({ image, sourceUrl }) => [image.elementId, sourceUrl])).toEqual([
      ["root-image", `root-image:${sourcePath}`],
      ["imported-image", `imported-image:${sourcePath}`]
    ]);
  });

  it("keeps hidden shared candidates out of Canvas overlays", () => {
    const elements: CadElement[] = [{
      id: "hidden-point",
      name: "Hidden",
      type: "freePoint",
      activity: "hidden",
      x: 20,
      y: 0
    }];
    const evaluation = evaluateElements(elements);
    const pointPickCandidates = pickCandidates(elements, evaluation, {
      activePointPickTarget: {
        elementId: "__virtual-anchor-target__",
        parameterKey: "startPoint",
        insertionIndex: 1
      },
      activeLinePickTarget: null,
      activeNumericReferencePickTarget: null,
      referenceElements: elements
    });
    expect(pointPickCandidates).toHaveLength(1);

    const { result } = renderHook(() => useCanvasOverlayData({
      evaluation,
      elements,
      selectedElementId: null,
      pointPickCandidates,
      viewportSize: { width: 500, height: 400 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      resolveImageSourceUrl: (sourcePath) => sourcePath
    }));
    expect(result.current.overlayPointPickCandidates).toEqual([]);
  });

  it("shares point presentation eligibility with normal overlays while preserving transient pick candidates", () => {
    const elements: CadElement[] = [{
      id: "point",
      name: "Point",
      type: "freePoint",
      activity: "visible",
      x: 20,
      y: 0
    }];
    const evaluation = evaluateElements(elements);
    const pointPickCandidates = pickCandidates(elements, evaluation, {
      activePointPickTarget: {
        elementId: "__virtual-anchor-target__",
        parameterKey: "startPoint",
        insertionIndex: 1
      },
      activeLinePickTarget: null,
      activeNumericReferencePickTarget: null,
      referenceElements: elements
    });

    const normalResult = renderHook(() => useCanvasOverlayData({
      evaluation,
      elements,
      selectedElementId: null,
      pointPickCandidates: [],
      viewportSize: { width: 500, height: 400 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      showCanvasPoints: false,
      resolveImageSourceUrl: (sourcePath) => sourcePath
    }));

    expect(normalResult.result.current.selectionEligibleElementIds).toEqual(new Set());
    expect(normalResult.result.current.overlayPoints).toHaveLength(1);

    const { result } = renderHook(() => useCanvasOverlayData({
      evaluation,
      elements,
      selectedElementId: null,
      pointPickCandidates,
      viewportSize: { width: 500, height: 400 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      showCanvasPoints: false,
      resolveImageSourceUrl: (sourcePath) => sourcePath
    }));

    expect(result.current.selectionEligibleElementIds).toEqual(new Set());
    expect(result.current.overlayPoints).toHaveLength(1);
    expect(result.current.overlayPointPickCandidates).toHaveLength(1);
  });

  it("does not draw a moduleInstance even when stale computed geometry is present", () => {
    const elements: CadElement[] = [{
      id: "module",
      name: "Module",
      type: "moduleInstance",
      activity: "visible"
    }];
    const point: ComputedPoint = { kind: "point", elementId: "module", name: "Module", x: 10, y: 20 };
    const line: ComputedLine = {
      kind: "line",
      elementId: "module",
      name: "Module",
      startPointId: null,
      endPointId: null,
      start: point,
      end: { ...point, x: 30 },
      length: 20,
      startAngleDeg: 0,
      endAngleDeg: 0,
      startTangentAngleDeg: 0,
      endTangentAngleDeg: 0
    };
    const evaluation: EvaluationResult = {
      computedGeometry: new Map([["module", line]]),
      errors: [],
      warnings: []
    };
    const { result } = renderHook(() => useCanvasOverlayData({
      evaluation,
      elements,
      selectedElementId: null,
      pointPickCandidates: [],
      viewportSize: { width: 500, height: 400 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      resolveImageSourceUrl: (sourcePath) => sourcePath
    }));

    expect(result.current.lines).toEqual([]);
    expect(result.current.overlayLines).toEqual([]);
  });

  it("publishes a qualifying Module identity without synthesizing a Module overlay or hit target", () => {
    const instance: CadElement = {
      id: "instance",
      name: "Instance",
      type: "moduleInstance",
      activity: "visible"
    };
    const child: CadElement = {
      id: "child",
      name: "Child",
      type: "line",
      activity: "visible",
      startPoint: { mode: "coordinate", x: 0, y: 0 },
      endPoint: { mode: "coordinate", x: 30, y: 0 }
    };
    const elements = [instance, child];
    const moduleMaterialization: Pick<ModuleMaterialization, "instanceBaseGeometrySnapshots"> = {
      instanceBaseGeometrySnapshots: [{
        instanceId: instance.id,
        endRuntimeIndex: 1,
        descendantIds: [child.id]
      }]
    };
    const evaluation = evaluateElements(elements);
    const { result } = renderHook(() => useCanvasOverlayData({
      evaluation,
      elements,
      selectedElementId: null,
      pointPickCandidates: [],
      viewportSize: { width: 500, height: 400 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      moduleMaterialization,
      resolveImageSourceUrl: (sourcePath) => sourcePath
    }));

    expect(result.current.selectionEligibleElementIds).toEqual(new Set([child.id, instance.id]));
    expect(result.current.overlayIdentityCandidates.map((candidate) => candidate.elementId)).toEqual([child.id]);
    expect(hitTestCanvasGeometry({
      screen: result.current.overlayLines[0].start,
      lines: result.current.overlayLines,
      points: []
    })).toBe(child.id);
  });

  it("publishes a qualifying authored group identity without making it an overlay or hit target", () => {
    const group: CadElement = {
      id: "group",
      name: "Group",
      type: "group",
      activity: "visible"
    };
    const child: CadElement = {
      id: "child",
      name: "Child",
      type: "line",
      activity: "visible",
      parentGroupId: group.id,
      startPoint: { mode: "coordinate", x: 0, y: 0 },
      endPoint: { mode: "coordinate", x: 30, y: 0 }
    };
    const elements = [group, child];
    const evaluation = evaluateElements(elements);
    const { result } = renderHook(() => useCanvasOverlayData({
      evaluation,
      elements,
      selectedElementId: null,
      pointPickCandidates: [],
      viewportSize: { width: 500, height: 400 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      resolveImageSourceUrl: (sourcePath) => sourcePath
    }));

    expect(result.current.selectionEligibleElementIds).toEqual(new Set([child.id, group.id]));
    expect(result.current.overlayIdentityCandidates.map((candidate) => candidate.elementId)).toEqual([child.id]);
    expect(hitTestCanvasGeometry({
      screen: result.current.overlayLines[0].start,
      lines: result.current.overlayLines,
      points: []
    })).toBe(child.id);
  });

  it("keeps materialized private geometry in normal Canvas drawing and hit testing", () => {
    const privateId = "module-runtime:private-line";
    const elements: CadElement[] = [{
      id: privateId,
      name: "脇コピー",
      type: "line",
      activity: "visible",
      startPoint: { mode: "coordinate", x: 0, y: 0 },
      endPoint: { mode: "coordinate", x: 30, y: 0 }
    }];
    const evaluation = evaluateElements(elements);
    const { result } = renderHook(() => useCanvasOverlayData({
      evaluation,
      elements,
      selectedElementId: null,
      pointPickCandidates: [],
      viewportSize: { width: 500, height: 400 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      resolveImageSourceUrl: (sourcePath) => sourcePath
    }));

    expect(result.current.lines.map((line) => line.elementId)).toEqual([privateId]);
    expect(hitTestCanvasGeometry({
      screen: result.current.overlayLines[0].start,
      lines: result.current.overlayLines,
      points: []
    })).toBe(privateId);
  });

  it("keeps normally hidden loop geometry out of Canvas and pick overlays while retaining evaluation metadata", () => {
    const elements: CadElement[] = [
      {
        id: "loop", name: "Loop", type: "forGroup", activity: "visible",
        variableName: "i", min: 0, max: 1, step: 1
      },
      {
        id: "generated-point", name: "Generated point", type: "freePoint", activity: "visible",
        parentGroupId: "loop", visible: false, x: 10, y: 0
      }
    ];
    const evaluation = evaluateElements(elements);
    const generatedId = "generated-point@loop:0";
    const { result } = renderHook(() => useCanvasOverlayData({
      evaluation,
      elements,
      selectedElementId: null,
      pointPickCandidates: [{
        elementId: generatedId,
        options: [{
          kind: "point",
          label: "Generated point",
          anchor: { mode: "reference", pointId: generatedId }
        }]
      }],
      viewportSize: { width: 500, height: 400 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      resolveImageSourceUrl: (sourcePath) => sourcePath
    }));

    expect(evaluation.computedGeometry.has(generatedId)).toBe(true);
    expect(evaluation.forGroupGeneratedRows).toHaveLength(2);
    expect(evaluation.effectiveVisibleElementIds?.has(generatedId)).toBe(false);
    expect(result.current.overlayPoints.some(({ point }) => point.elementId === generatedId)).toBe(false);
    expect(result.current.overlayPointPickCandidates).toEqual([]);
  });

  it("uses evaluated document text size and Canvas zoom without a minimum-size fallback", () => {
    const elements: CadElement[] = [
      { id: "anchor", name: "Anchor", type: "freePoint", activity: "visible", x: 10, y: 20 },
      { id: "small", name: "Small", type: "text", activity: "visible", text: "small", anchor: { mode: "reference", pointId: "anchor" }, fontSize: 3 },
      { id: "large", name: "Large", type: "text", activity: "visible", text: "large", anchor: { mode: "reference", pointId: "anchor" }, fontSize: 30 },
      { id: "hidden", name: "Hidden", type: "text", activity: "hidden", text: "hidden", anchor: { mode: "reference", pointId: "anchor" }, fontSize: 2 },
    ];
    const pointPickCandidates = pickCandidates(elements, evaluateElements(elements), {
      activePointPickTarget: null,
      activeLinePickTarget: null,
      activeNumericReferencePickTarget: null,
      referenceElements: elements,
    });
    const { result, rerender } = renderHook(
      ({ sourceElements, zoom }: { sourceElements: CadElement[]; zoom: number }) => useCanvasOverlayData({
        evaluation: evaluateElements(sourceElements),
        elements: sourceElements,
        selectedElementId: null,
        pointPickCandidates,
        viewportSize: { width: 500, height: 400 },
        canvasViewport: { panX: 0, panY: 0, zoom },


        resolveImageSourceUrl: (sourcePath) => sourcePath,
      }),
      { initialProps: { sourceElements: elements, zoom: 0.25 } },
    );

    expect(result.current.overlayTexts).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: expect.objectContaining({ elementId: "small" }), fontSizePx: 0.75, screen: { x: 252.5, y: 195 } }),
      expect.objectContaining({ text: expect.objectContaining({ elementId: "large" }), fontSizePx: 7.5 }),
    ]));
    expect(result.current.overlayTexts.find((item) => item.text.elementId === "hidden")).toBeUndefined();

    rerender({
      sourceElements: elements.map((element) => element.id === "small" ? { ...element, fontSize: 6 } as CadElement : element),
      zoom: 0.25,
    });
    expect(result.current.overlayTexts.find((item) => item.text.elementId === "small")).toMatchObject({ fontSizePx: 1.5 });

    rerender({
      sourceElements: elements.map((element) => element.id === "small" ? { ...element, fontSize: 6 } as CadElement : element),
      zoom: 2,
    });
    expect(result.current.overlayTexts.find((item) => item.text.elementId === "small")).toMatchObject({ fontSizePx: 12 });
  });

  it("uses only the pre-mutation Bezier for selected handles and keeps the helper separate", () => {
    const elements: CadElement[] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 100, y: 0 },
      { id: "target", name: "Target", type: "freePoint", activity: "visible", x: -20, y: 0 },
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
        id: "extend",
        name: "Extend",
        type: "extendTrim",
        activity: "visible",
        endpoint: { lineId: "curve", endpointKey: "start" },
        point: { mode: "reference", pointId: "target" }
      }
    ];
    const evaluation = evaluateElements(elements);
    const finalCurve = evaluation.computedGeometry.get("curve");
    const preMutationCurve = evaluation.preMutationGeometry?.get("curve");
    if (finalCurve?.kind !== "bezierCurve" || preMutationCurve?.kind !== "bezierCurve") throw new Error("Expected Bezier curves");
    const { result } = renderHook(() => useCanvasOverlayData({
      evaluation,
      elements,
      selectedElementId: "curve",
      pointPickCandidates: [],
      viewportSize: { width: 500, height: 400 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      resolveImageSourceUrl: (sourcePath) => sourcePath
    }));

    expect(result.current.selectedBezierHandles[0].control).toEqual(
      worldToScreen(preMutationCurve.segments[0].control1, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT)
    );
    expect(result.current.selectedBezierHandles[0].control).not.toEqual(
      worldToScreen(finalCurve.segments[0].control1, { width: 500, height: 400 }, DEFAULT_CANVAS_VIEWPORT)
    );
    expect(result.current.selectedBezierEditingHelper?.curve).toEqual(preMutationCurve);
    expect(result.current.overlayNumericReferenceCandidates.some(({ line }) => line.elementId === "curve")).toBe(true);
  });
});

it("#2401 admits only visible proven points and real Bezier slots, with no proof work on pan or while off", async () => {
  const { compileFreshCanonicalText, geometryDragSourceProofFor } = await import("@nuinuicad/nui-language/document");
  const { buildEvaluationOptions } = await import("../geometry/productionEvaluationContext");
  const { projectCanvasLayerPresentation } = await import("../model/canvasLayerPresentation");
  const source = [
    "nui 1", "layer Off",
    "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 20, y: 0)",
    "point M = between(start: A, end: B, ratio: 0.5)",
    "point Locked = onLine(from: AB#start, distance: 1)",
    "line AB = segment(start: A, end: B)",
    "point Hidden in Off = coordinate(x: 7, y: 6)",
    "curve C = bezier(start: A, end: B, startAngle: 30, startLength: 5, endAngle: 320, endLength: 6, intermediates: [knot(point: M, angle: 20, incoming: 2, outgoing: 3)])"
  ].join("\n");
  const compiled = compileFreshCanonicalText(source);
  expect(compiled.status).toBe("valid");
  const { elements } = compiled.doc.document;
  const evaluation = evaluateElements(elements, buildEvaluationOptions({ compiledDocument: compiled.doc, evaluationLimitIndex: undefined }));
  const initialLayers=projectCanvasLayerPresentation({compiledDocument:compiled.doc,elements,evaluation,sourceVisibility:true});
  const off=initialLayers.layers.find(row=>row.name==="Off")!;
  const canvasLayerPresentation = {...initialLayers,hiddenLayerIds:new Set([off.id])};
  const proof = vi.fn(geometryDragSourceProofFor(compiled.doc, "root"));
  const resolveImageSourceUrl = vi.fn(() => "");
  const names = new Map(elements.map(element => [element.id, element.name]));
  const { result, rerender } = renderHook(({ on, panX }: { on: boolean; panX: number }) => useCanvasOverlayData({
    compiledDocument: compiled.doc, evaluation, elements, selectedElementId: null, pointPickCandidates: [],
    canvasViewport: { ...DEFAULT_CANVAS_VIEWPORT, panX }, viewportSize: { width: 500, height: 400 },
    showCanvasPoints: false, canvasLayerPresentation, resolveImageSourceUrl, draggableSourceProof: on ? proof : undefined
  }), { initialProps: { on: false, panX: 0 } });
  expect(proof).not.toHaveBeenCalled();
  expect(result.current.selectedBezierHandles).toEqual([]);
  rerender({ on: true, panX: 0 });
  expect([...result.current.draggablePointIds!].map(id => names.get(id))).toEqual(["A", "B", "M"]);
  expect(result.current.selectedBezierHandles.map(handle => handle.role)).toEqual(["start", "intermediateIncoming", "intermediateOutgoing", "end"]);
  expect(result.current.selectionEligibleElementIds.has(elements.find(element => element.name === "Locked")!.id)).toBe(false);
  const previous = result.current.selectedBezierHandles[0]!.control.x;
  const calls = proof.mock.calls.length;
  rerender({ on: true, panX: 25 });
  expect(result.current.selectedBezierHandles[0]!.control.x).toBe(previous + 25);
  expect(proof).toHaveBeenCalledTimes(calls);
  rerender({ on: false, panX: 25 });
  expect(result.current.selectedBezierHandles).toEqual([]);
  expect(result.current.draggablePointIds).toBeUndefined();
  expect(proof).toHaveBeenCalledTimes(calls);
});
