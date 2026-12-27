import { labelReceiptForText } from "../geometry/labelFontPresentation";
import { useMemo } from "react";
import { elementDragParameterChoicesFor, type ElementDragProofTarget } from "../model/elementDragTransforms";
import { extractEditingSourceFor } from "../model/extractEditingSource";
import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import type { CanvasViewport } from "../state/cadUiStore";
import { runtimeOnlyElementTypes } from "../types/geometry";
import type {
  CadElement,
  ComputedArcLine,
  ComputedBezierCurve,
  ComputedImage,
  ComputedJoinedPath,
  ComputedLine,
  ComputedOffsetLine,
  ComputedPolyline,
  ComputedPoint,
  ComputedText,
  ElementId,
  EvaluationResult
} from "../types/geometry";

import { effectiveCanvasVisibleElementIds } from "../geometry/canvasDrawingBounds";
import { canvasSelectionEligibleElementIds } from "../geometry/canvasSelectionEligibility";
import { imageWorldCorners } from "../geometry/imageGeometry";
import type { ModuleMaterialization } from "@nuinuicad/nui-language";
import {
  selectablePointsForGeometry
} from "../model/pointAnchors";
import {
  type PickCandidate
} from "../model/pickCandidates";
import { pickRefForOption, pickRefKey } from "../model/pickReferences";
import type { CanvasLayerPresentation } from "../model/canvasLayerPresentation";
import {
  averageScreenPoints,
  sampleArcLineScreenPoints,
  sampleBezierCurveScreenPoints,
  sampleOffsetLineScreenPoints,
  samplePolylineScreenPoints,
  screenSpaceCumulativeLengthMidpoint,
  textHitCorners
} from "./DrawingCanvasHitTest";
import { type ViewportSize, worldToScreen } from "./canvasViewport";
import type {
  BezierEditingHelperOverlay,
  BezierHandleOverlay,
  CanvasIdentityCandidate,
  CanvasOverlayData
} from "./DrawingCanvasTypes";

const projectBezierHandles = (
  curveElement: Extract<CadElement, { type: "bezierCurve" }>,
  curve: ComputedBezierCurve,
  viewportSize: ViewportSize,
  canvasViewport: CanvasViewport
): BezierHandleOverlay[] => {
  const handles: BezierHandleOverlay[] = [];
  const firstSegment = curve.segments[0];
  handles.push({
    id: `${curve.elementId}:start`,
    curveId: curve.elementId,
    role: "start",
    anchor: worldToScreen(firstSegment.start, viewportSize, canvasViewport),
    control: worldToScreen(firstSegment.control1, viewportSize, canvasViewport)
  });

  curveElement.intermediatePoints.forEach((point, index) => {
    const incomingSegment = curve.segments[index];
    const outgoingSegment = curve.segments[index + 1];
    if (incomingSegment) {
      handles.push({
        id: `${curve.elementId}:${point.id}:incoming`,
        curveId: curve.elementId,
        role: "intermediateIncoming",
        intermediatePointId: point.id,
        anchor: worldToScreen(incomingSegment.end, viewportSize, canvasViewport),
        control: worldToScreen(incomingSegment.control2, viewportSize, canvasViewport)
      });
    }
    if (outgoingSegment) {
      handles.push({
        id: `${curve.elementId}:${point.id}:outgoing`,
        curveId: curve.elementId,
        role: "intermediateOutgoing",
        intermediatePointId: point.id,
        anchor: worldToScreen(outgoingSegment.start, viewportSize, canvasViewport),
        control: worldToScreen(outgoingSegment.control1, viewportSize, canvasViewport)
      });
    }
  });

  const lastSegment = curve.segments.at(-1);
  if (lastSegment) {
    handles.push({
      id: `${curve.elementId}:end`,
      curveId: curve.elementId,
      role: "end",
      anchor: worldToScreen(lastSegment.end, viewportSize, canvasViewport),
      control: worldToScreen(lastSegment.control2, viewportSize, canvasViewport)
    });
  }

  return handles;
};

const normalizedIdentityName = (name: string | null | undefined): string | null => {
  const trimmed = name?.trim();
  return trimmed ? trimmed : null;
};

const isPoint = (geometry: unknown): geometry is ComputedPoint =>
  typeof geometry === "object" && geometry !== null && "kind" in geometry && geometry.kind === "point";

const isLine = (geometry: unknown): geometry is ComputedLine =>
  typeof geometry === "object" && geometry !== null && "kind" in geometry && geometry.kind === "line";

const isArcLine = (geometry: unknown): geometry is ComputedArcLine =>
  typeof geometry === "object" && geometry !== null && "kind" in geometry && geometry.kind === "arcLine";

const isBezierCurve = (geometry: unknown): geometry is ComputedBezierCurve =>
  typeof geometry === "object" &&
  geometry !== null &&
  "kind" in geometry &&
  geometry.kind === "bezierCurve";

const isOffsetLine = (geometry: unknown): geometry is ComputedOffsetLine =>
  typeof geometry === "object" &&
  geometry !== null &&
  "kind" in geometry &&
  geometry.kind === "offsetLine";

const isJoinedPath = (geometry: unknown): geometry is ComputedJoinedPath =>
  typeof geometry === "object" &&
  geometry !== null &&
  "kind" in geometry &&
  geometry.kind === "joinedPath";

const isPolyline = (geometry: unknown): geometry is ComputedPolyline =>
  typeof geometry === "object" && geometry !== null && "kind" in geometry && geometry.kind === "polyline";

const isImage = (geometry: unknown): geometry is ComputedImage =>
  typeof geometry === "object" && geometry !== null && "kind" in geometry && geometry.kind === "image";

const isText = (geometry: unknown): geometry is ComputedText =>
  typeof geometry === "object" && geometry !== null && "kind" in geometry && geometry.kind === "text";

export const useCanvasOverlayData = ({
  compiledDocument,
  evaluation,
  elements,
  selectedElementId,
  pointPickCandidates,
  excludedInteractionElementIds,
  viewportSize,
  canvasViewport,
  canvasLayerPresentation,
  moduleMaterialization,
  showCanvasPoints = true,
  draggableSourceProof,
  activeAdmittedPointId,
  relativePathStationIds,
  resolveImageSourceUrl
}: {
  compiledDocument?: CompiledDslDocument;
  evaluation: EvaluationResult;
  elements: CadElement[];
  selectedElementId: ElementId | null;
  pointPickCandidates: readonly PickCandidate[];
  excludedInteractionElementIds?: ReadonlySet<ElementId>;
  viewportSize: ViewportSize;
  canvasViewport: CanvasViewport;
  canvasLayerPresentation?: CanvasLayerPresentation;
  moduleMaterialization?: Pick<ModuleMaterialization, "instanceBaseGeometrySnapshots">;
  showCanvasPoints?: boolean;
  draggableSourceProof?: (element: CadElement, parameterKeys: readonly string[]) => boolean;
  activeAdmittedPointId?: ElementId;
  relativePathStationIds?: ReadonlySet<ElementId>;
  resolveImageSourceUrl: (sourcePath: string, elementId?: ElementId) => string;
}): CanvasOverlayData => {
  const visibleElementIds = useMemo(
    () => {
      return effectiveCanvasVisibleElementIds({
        elements,
        evaluation,
        canvasLayerPresentation
      });
    },
    [
      canvasLayerPresentation,
      elements,
      evaluation,
    ]
  );
  const dragTargetProofs = useMemo(() => {
    if (!draggableSourceProof) return undefined;
    const eligible = canvasSelectionEligibleElementIds({
      elements, evaluation, moduleMaterialization, showCanvasPoints: true, canvasLayerPresentation
    });
    const parameterChoicesFor = elementDragParameterChoicesFor(elements, evaluation, compiledDocument);
    const supports = (element: CadElement, target: ElementDragProofTarget) => {
      if (!eligible.has(element.id) || excludedInteractionElementIds?.has(element.id)) return false;
      return parameterChoicesFor(target).some(keys => draggableSourceProof(element, keys));
    };
    const pointIds = new Set<ElementId>();
    const handleIds = new Set<string>();
    const curveIds = new Set<ElementId>();
    for (const element of elements) {
      if (element.type !== "bezierCurve") {
        if ((relativePathStationIds?.has(element.id)&&eligible.has(element.id)&&!excludedInteractionElementIds?.has(element.id))||
            supports(element, { kind: "point", elementId: element.id })) pointIds.add(element.id);
        continue;
      }
      if (!eligible.has(element.id)) continue;
      const register = (role: Extract<ElementDragProofTarget, { kind: "bezier" }>["role"], id: string, intermediatePointId?: string) => {
        if (supports(element, { kind: "bezier", elementId: element.id, role, intermediatePointId })) {
          handleIds.add(id);
          curveIds.add(element.id);
        }
      };
      register("start", `${element.id}:start`);
      register("end", `${element.id}:end`);
      for (const point of element.intermediatePoints) {
        register("intermediateIncoming", `${element.id}:${point.id}:incoming`, point.id);
        register("intermediateOutgoing", `${element.id}:${point.id}:outgoing`, point.id);
      }
    }
    return { pointIds, handleIds, curveIds };
  }, [canvasLayerPresentation, compiledDocument, draggableSourceProof, elements, evaluation, excludedInteractionElementIds, moduleMaterialization, relativePathStationIds]);
  const ordinarySelectionEligibleIds = useMemo(() => canvasSelectionEligibleElementIds({
    elements, evaluation, moduleMaterialization, showCanvasPoints, canvasLayerPresentation
  }), [canvasLayerPresentation, elements, evaluation, moduleMaterialization, showCanvasPoints]);
  const selectionEligibleElementIds = useMemo(() => {
    // When ordinary points are already shown, suspending drag proof during a
    // gesture does not change selection authority or invalidate its menu.
    if (showCanvasPoints) return ordinarySelectionEligibleIds;
    const extraDragPointId = activeAdmittedPointId && visibleElementIds.has(activeAdmittedPointId)
      ? activeAdmittedPointId : undefined;
    if (!extraDragPointId && !dragTargetProofs?.pointIds.size) return ordinarySelectionEligibleIds;
    const ids = new Set([...ordinarySelectionEligibleIds, ...(dragTargetProofs?.pointIds ?? [])]);
    if (extraDragPointId) ids.add(extraDragPointId);
    return ids;
  }, [activeAdmittedPointId, dragTargetProofs, ordinarySelectionEligibleIds, showCanvasPoints, visibleElementIds]);
  const geometries = useMemo(
    () => {
      const elementById = new Map(elements.map((element) => [element.id, element]));
      return Array.from(evaluation.computedGeometry.values()).filter((geometry) => {
        const element = elementById.get(geometry.elementId);
        return !element || !runtimeOnlyElementTypes.has(element.type);
      });
    },
    [elements, evaluation.computedGeometry]
  );
  const lines = useMemo(() => geometries.filter(isLine), [geometries]);
  const arcs = useMemo(() => geometries.filter(isArcLine), [geometries]);
  const curves = useMemo(() => geometries.filter(isBezierCurve), [geometries]);
  const offsetLines = useMemo(() => geometries.filter(isOffsetLine), [geometries]);
  const joinedPaths = useMemo(() => geometries.filter(isJoinedPath), [geometries]);
  const polylines = useMemo(() => geometries.filter(isPolyline), [geometries]);
  const images = useMemo(() => geometries.filter(isImage), [geometries]);
  const texts = useMemo(() => geometries.filter(isText), [geometries]);
  const points = useMemo(() => geometries.filter(isPoint), [geometries]);
  const overlayLines = useMemo(
    () =>
      lines
        .filter((line) => visibleElementIds.has(line.elementId))
        .map((line) => ({
          line,
          start: worldToScreen(line.start, viewportSize, canvasViewport),
          end: worldToScreen(line.end, viewportSize, canvasViewport)
        })),
    [canvasViewport, lines, viewportSize, visibleElementIds]
  );
  const overlayPoints = useMemo(
    () =>
      points
        .filter((point) => visibleElementIds.has(point.elementId))
        .map((point) => ({
          point,
          screen: worldToScreen(point, viewportSize, canvasViewport)
        })),
    [canvasViewport, points, viewportSize, visibleElementIds]
  );
  const overlayArcs = useMemo(
    () =>
      arcs
        .filter((arc) => visibleElementIds.has(arc.elementId))
        .map((arc) => ({
          arc,
          start: worldToScreen(arc.start, viewportSize, canvasViewport),
          end: worldToScreen(arc.end, viewportSize, canvasViewport),
          points: sampleArcLineScreenPoints(arc, (point) =>
            worldToScreen(point, viewportSize, canvasViewport)
          )
        })),
    [arcs, canvasViewport, viewportSize, visibleElementIds]
  );
  const overlayCurves = useMemo(
    () =>
      curves
        .filter((curve) => visibleElementIds.has(curve.elementId))
        .map((curve) => ({
          curve,
          points: sampleBezierCurveScreenPoints(curve, (point) =>
            worldToScreen(point, viewportSize, canvasViewport)
          )
        })),
    [canvasViewport, curves, viewportSize, visibleElementIds]
  );
  const overlayOffsetLines = useMemo(
    () =>
      offsetLines
        .filter((line) => visibleElementIds.has(line.elementId))
        .map((line) => ({
          line,
          points: sampleOffsetLineScreenPoints(line, (point) =>
            worldToScreen(point, viewportSize, canvasViewport)
          )
        })),
    [canvasViewport, offsetLines, viewportSize, visibleElementIds]
  );
  const overlayJoinedPaths = useMemo(
    () =>
      joinedPaths
        .filter((line) => visibleElementIds.has(line.elementId))
        .map((line) => ({
          line,
          points: sampleOffsetLineScreenPoints(line, (point) =>
            worldToScreen(point, viewportSize, canvasViewport)
          )
        })),
    [canvasViewport, joinedPaths, viewportSize, visibleElementIds]
  );
  const overlayPolylines = useMemo(
    () =>
      polylines
        .filter((polyline) => visibleElementIds.has(polyline.elementId))
        .map((polyline) => ({
          polyline,
          points: samplePolylineScreenPoints(polyline, (point) =>
            worldToScreen(point, viewportSize, canvasViewport)
          )
        })),
    [canvasViewport, polylines, viewportSize, visibleElementIds]
  );
  const overlayImages = useMemo(
    () =>
      images
        .filter((image) => visibleElementIds.has(image.elementId))
        .map((image) => ({
          image,
          sourceUrl: resolveImageSourceUrl(image.sourcePath, image.elementId),
          corners: imageWorldCorners(image).map((point) =>
            worldToScreen(point, viewportSize, canvasViewport)
          )
        })),
    [canvasViewport, images, resolveImageSourceUrl, viewportSize, visibleElementIds]
  );
  const overlayTexts = useMemo(
    () =>
      texts
        .filter((text) => visibleElementIds.has(text.elementId) && text.anchor &&
          (evaluation.labelPresentation ? labelReceiptForText(evaluation.labelPresentation, text.text) : import.meta.env.VITE_EVALUATION_ENGINE !== "rust"))
        .map((text) => ({
          text,
          labelReceipt: labelReceiptForText(evaluation.labelPresentation, text.text),
          screen: worldToScreen(text.anchor!, viewportSize, canvasViewport),
          fontSizePx: text.fontSize * canvasViewport.zoom
        })),
    [canvasViewport, evaluation.labelPresentation, texts, viewportSize, visibleElementIds]
  );
  const overlayIdentityCandidates = useMemo<CanvasIdentityCandidate[]>(
    () => [
      ...overlayImages.map(({ image, corners }) => ({
        elementId: image.elementId,
        name: normalizedIdentityName(image.name),
        kind: "image" as const,
        representativeScreen: averageScreenPoints(corners)
      })),
      ...overlayLines.map(({ line, start, end }) => ({
        elementId: line.elementId,
        name: normalizedIdentityName(line.name),
        kind: "line" as const,
        representativeScreen: screenSpaceCumulativeLengthMidpoint([start, end], start)
      })),
      ...overlayArcs.map(({ arc, points, start }) => ({
        elementId: arc.elementId,
        name: normalizedIdentityName(arc.name),
        kind: "arcLine" as const,
        representativeScreen: screenSpaceCumulativeLengthMidpoint(points, start)
      })),
      ...overlayCurves.map(({ curve, points }) => ({
        elementId: curve.elementId,
        name: normalizedIdentityName(curve.name),
        kind: "bezierCurve" as const,
        representativeScreen: screenSpaceCumulativeLengthMidpoint(points, points[0])
      })),
      ...overlayOffsetLines.map(({ line, points }) => ({
        elementId: line.elementId,
        name: normalizedIdentityName(line.name),
        kind: "offsetLine" as const,
        representativeScreen: screenSpaceCumulativeLengthMidpoint(points, points[0])
      })),
      ...overlayJoinedPaths.map(({ line, points }) => ({
        elementId: line.elementId,
        name: normalizedIdentityName(line.name),
        kind: "joinedPath" as const,
        representativeScreen: screenSpaceCumulativeLengthMidpoint(points, points[0])
      })),
      ...overlayPolylines.map(({ polyline, points }) => ({
        elementId: polyline.elementId,
        name: normalizedIdentityName(polyline.name),
        kind: "polyline" as const,
        representativeScreen: screenSpaceCumulativeLengthMidpoint(points, points[0])
      })),
      ...overlayTexts.map(({ text, screen, fontSizePx, labelReceipt }) => {
        const [first, , opposite] = textHitCorners({ text: text.text, screen, fontSizePx, labelReceipt, angleDeg: text.angleDeg, anchorPosition: text.anchorPosition });
        return {
          elementId: text.elementId,
          name: normalizedIdentityName(text.name),
          kind: "text" as const,
          representativeScreen: {
            x: (first!.x + opposite!.x) / 2,
            y: (first!.y + opposite!.y) / 2
          }
        };
      }),
      ...overlayPoints.map(({ point, screen }) => ({
        elementId: point.elementId,
        name: normalizedIdentityName(point.name),
        kind: "point" as const,
        representativeScreen: screen
      }))
    ],
    [overlayArcs, overlayCurves, overlayImages, overlayJoinedPaths, overlayLines, overlayOffsetLines, overlayPoints, overlayPolylines, overlayTexts]
  );
  const overlayPointPickCandidates = useMemo(() => {
    const elementsById = new Map(elements.map((element) => [element.id, element]));
    const acceptedPickRefs = new Set(pointPickCandidates.flatMap((candidate) =>
      candidate.options.flatMap((option) =>
        option.kind === "point" && option.anchor.mode !== "coordinate"
          ? [pickRefKey(pickRefForOption(candidate.elementId, option))]
          : []
      )
    ));
    const sourceReferenceByPickRef = new Map(pointPickCandidates.flatMap((candidate) =>
      candidate.options.flatMap((option) =>
        option.kind === "point" && option.anchor.mode !== "coordinate" && option.sourceReference
          ? [[pickRefKey(pickRefForOption(candidate.elementId, option)), option.sourceReference] as const]
          : []
      )
    ));
    return geometries
      .filter((geometry) => !excludedInteractionElementIds?.has(geometry.elementId))
      .filter((geometry) => visibleElementIds.has(geometry.elementId))
      .flatMap((geometry) =>
        selectablePointsForGeometry(geometry, elementsById)
          .filter((candidate) => candidate.anchor.mode !== "coordinate" && acceptedPickRefs.has(
            pickRefKey(pickRefForOption(geometry.elementId, {
              kind: "point",
              label: candidate.label,
              anchor: candidate.anchor
            }))
          ))
          .map((candidate) => ({
            candidateElementId: geometry.elementId,
            anchor: candidate.anchor,
            label: candidate.label,
            screen: worldToScreen(candidate.point, viewportSize, canvasViewport),
            ...(sourceReferenceByPickRef.get(pickRefKey(pickRefForOption(geometry.elementId, {
              kind: "point",
              label: candidate.label,
              anchor: candidate.anchor
            }))) ? {
              sourceReference: sourceReferenceByPickRef.get(pickRefKey(pickRefForOption(geometry.elementId, {
                kind: "point",
                label: candidate.label,
                anchor: candidate.anchor
              })))
            } : {})
          }))
      );
  }, [
    canvasViewport,
    elements,
    excludedInteractionElementIds,
    geometries,
    pointPickCandidates,
    viewportSize,
    visibleElementIds
  ]);
  const overlayNumericReferenceCandidates = useMemo(
    () => [
      ...overlayLines.map(({ line, start, end }) => ({ line, start, end })),
      ...overlayArcs.map(({ arc, start, end, points }) => ({ line: arc, start, end, points })),
      ...overlayCurves.map(({ curve, points }) => ({ line: curve, points })),
      ...overlayOffsetLines.map(({ line, points }) => ({ line, points })),
      ...overlayPolylines.map(({ polyline, points }) => ({ line: polyline, points })),
      ...overlayJoinedPaths.map(({ line, points }) => ({ line, points }))
    ],
    [overlayArcs, overlayCurves, overlayJoinedPaths, overlayLines, overlayOffsetLines, overlayPolylines]
  );
  const extractedSource = useMemo(() => selectedElementId && visibleElementIds.has(selectedElementId)
    ? extractEditingSourceFor(compiledDocument, evaluation, elements, selectedElementId) : null,
  [compiledDocument, evaluation, elements, selectedElementId, visibleElementIds]);
  const selectedExtractEditingHelper = useMemo(() => {
    const geometry = extractedSource?.geometry;
    if (!geometry || geometry.kind === "point" || geometry.kind === "text" || geometry.kind === "image") return null;
    const screen = (point: { x: number; y: number }) => worldToScreen(point, viewportSize, canvasViewport);
    const points = geometry.kind === "line" ? [screen(geometry.start), screen(geometry.end)]
      : geometry.kind === "bezierCurve" ? sampleBezierCurveScreenPoints(geometry as ComputedBezierCurve, screen)
        : geometry.kind === "arcLine" ? sampleArcLineScreenPoints(geometry as ComputedArcLine, screen)
          : geometry.kind === "polyline" ? samplePolylineScreenPoints(geometry as ComputedPolyline, screen)
            : sampleOffsetLineScreenPoints(geometry as ComputedOffsetLine | ComputedJoinedPath, screen);
    return { points };
  }, [extractedSource, viewportSize, canvasViewport]);
  const selectedBezierEditingHelper = useMemo<BezierEditingHelperOverlay | null>(() => {
    const curveElement = elements.find((element) => element.id === selectedElementId);
    if (!curveElement || curveElement.type !== "bezierCurve" || !visibleElementIds.has(curveElement.id)) {
      return null;
    }

    const preMutationCurve = evaluation.preMutationGeometry?.get(curveElement.id);
    if (preMutationCurve?.kind !== "bezierCurve") return null;
    const finalCurve = evaluation.computedGeometry.get(curveElement.id);
    if (!preMutationCurve || finalCurve?.kind !== "bezierCurve") return null;
    if (JSON.stringify(preMutationCurve) === JSON.stringify(finalCurve)) return null;

    return {
      curve: preMutationCurve,
      points: sampleBezierCurveScreenPoints(preMutationCurve, (point) =>
        worldToScreen(point, viewportSize, canvasViewport)
      )
    };
  }, [canvasViewport, elements, evaluation, selectedElementId, viewportSize, visibleElementIds]);
  const selectedBezierHandles = useMemo(() => {
    const curveElement = extractedSource?.bezierOwner ?? elements.find((element) => element.id === selectedElementId);
    if (!curveElement || curveElement.type !== "bezierCurve" || (!extractedSource && !visibleElementIds.has(curveElement.id))) {
      return [];
    }

    const curve = evaluation.preMutationGeometry?.get(curveElement.id);
    if (curve?.kind !== "bezierCurve") return [];
    if (!curve || curve.segments.length === 0) return [];

    return projectBezierHandles(curveElement, curve, viewportSize, canvasViewport);

  }, [canvasViewport, elements, evaluation.preMutationGeometry, extractedSource, selectedElementId, viewportSize, visibleElementIds]);

  const draggableBezierHandles = useMemo(() => {
    if (!dragTargetProofs?.curveIds.size) return undefined;
    const alreadyShown = new Set(selectedBezierHandles.map(handle => handle.id));
    return [
      ...selectedBezierHandles,
      ...elements.flatMap(element => {
        if (element.type !== "bezierCurve" || !dragTargetProofs.curveIds.has(element.id)) return [];
        const curve = evaluation.preMutationGeometry?.get(element.id);
        if (curve?.kind !== "bezierCurve" || curve.segments.length === 0) return [];
        return projectBezierHandles(element, curve, viewportSize, canvasViewport)
          .filter(handle => dragTargetProofs.handleIds.has(handle.id) && !alreadyShown.has(handle.id));
      })
    ];
  }, [canvasViewport, dragTargetProofs, elements, evaluation.preMutationGeometry, selectedBezierHandles, viewportSize]);

  return {
    lines,
    arcs,
    curves,
    offsetLines,
    joinedPaths,
    polylines,
    images,
    texts,
    points,
    visibleElementIds,
    selectionEligibleElementIds,
    overlayLines,
    overlayPoints,
    overlayArcs,
    overlayCurves,
    overlayOffsetLines,
    overlayJoinedPaths,
    overlayPolylines,
    overlayImages,
    overlayTexts,
    overlayIdentityCandidates,
    selectedBezierEditingHelper,
    selectedExtractEditingHelper,
    overlayPointPickCandidates,
    overlayNumericReferenceCandidates,
    selectedBezierHandles: draggableBezierHandles ?? selectedBezierHandles,
    draggablePointIds: dragTargetProofs?.pointIds,
    draggableHandleIds: dragTargetProofs?.handleIds
  };
};
