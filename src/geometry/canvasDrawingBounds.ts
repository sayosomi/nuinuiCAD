import { labelReceiptForText, type LabelTextReceipt } from "./labelFontPresentation";
import { resolveTextBackgroundPaint } from "../model/textBackgroundPaint";
import { LEGACY_CANVAS_THEME } from "../components/canvasTheme";
import { effectiveVisibleElementIds } from "@nuinuicad/nui-language";
import { isContainerElement } from "@nuinuicad/nui-language";
import { runtimeOnlyElementTypes } from "../types/geometry";
import { canvasLayerVisibleElementIds, type CanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { mirrorCopyPreviewFill, mirrorCopyPreviewHasStroke, visibleMirrorCopyPreviewGroups } from "./mirrorCopyPreviewPresentation";
import type { SourceSegment } from "./offsetPathTypes";
import type { GeneratedCanvasSelectionIndex } from "../model/generatedCanvasSelection";
import { positionTextLayoutOffset, resolveLogicalTextLayout, rotatedTextBlockOffsets, textAnchorInBlock, textBackgroundBounds } from "./textLayout";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspectionRuntime";
import type {
  CadElement,
  ComputedArcLine,
  ComputedText,
  ElementId,
  EvaluationResult,
} from "../types/geometry";

export type CanvasDrawingBounds = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

type MutableBounds = CanvasDrawingBounds | null;

const includePoint = (bounds: MutableBounds, x: number, y: number): MutableBounds => {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return bounds;
  const normalizedX = Math.abs(x) < 1e-12 ? 0 : x;
  const normalizedY = Math.abs(y) < 1e-12 ? 0 : y;
  if (!bounds) return { minX: normalizedX, minY: normalizedY, maxX: normalizedX, maxY: normalizedY };
  return {
    minX: Math.min(bounds.minX, normalizedX),
    minY: Math.min(bounds.minY, normalizedY),
    maxX: Math.max(bounds.maxX, normalizedX),
    maxY: Math.max(bounds.maxY, normalizedY)
  };
};

const cubicCoordinateAt = (p0: number, p1: number, p2: number, p3: number, t: number) => {
  const inverse = 1 - t;
  return inverse * inverse * inverse * p0 +
    3 * inverse * inverse * t * p1 +
    3 * inverse * t * t * p2 +
    t * t * t * p3;
};

const cubicDerivativeRoots = (p0: number, p1: number, p2: number, p3: number): number[] => {
  const quadraticA = 3 * (-p0 + 3 * p1 - 3 * p2 + p3);
  const quadraticB = 6 * (p0 - 2 * p1 + p2);
  const quadraticC = 3 * (p1 - p0);
  const epsilon = Number.EPSILON * 16;

  if (Math.abs(quadraticA) <= epsilon) {
    if (Math.abs(quadraticB) <= epsilon) return [];
    const root = -quadraticC / quadraticB;
    return root > 0 && root < 1 ? [root] : [];
  }

  const discriminant = quadraticB * quadraticB - 4 * quadraticA * quadraticC;
  if (discriminant < 0) return [];
  if (discriminant === 0) {
    const root = -quadraticB / (2 * quadraticA);
    return root > 0 && root < 1 ? [root] : [];
  }

  const squareRoot = Math.sqrt(discriminant);
  return [-1, 1]
    .map((sign) => (-quadraticB + sign * squareRoot) / (2 * quadraticA))
    .filter((root) => root > 0 && root < 1);
};

type CubicSegment = Record<"start" | "control1" | "control2" | "end", { x: number; y: number }>;

const includeBezierSegment = (bounds: MutableBounds, segment: CubicSegment): MutableBounds => {
  const candidates = [0, 1,
    ...cubicDerivativeRoots(segment.start.x, segment.control1.x, segment.control2.x, segment.end.x),
    ...cubicDerivativeRoots(segment.start.y, segment.control1.y, segment.control2.y, segment.end.y)
  ];
  return candidates.reduce((current, t) => includePoint(
    current,
    cubicCoordinateAt(segment.start.x, segment.control1.x, segment.control2.x, segment.end.x, t),
    cubicCoordinateAt(segment.start.y, segment.control1.y, segment.control2.y, segment.end.y, t)
  ), bounds);
};

const normalizedDegrees = (degrees: number) => ((degrees % 360) + 360) % 360;

const angleIsOnArc = (angleDeg: number, startAngleDeg: number, sweepAngleDeg: number) => {
  if (Math.abs(sweepAngleDeg) >= 360) return true;
  const delta = sweepAngleDeg >= 0
    ? normalizedDegrees(angleDeg - startAngleDeg)
    : normalizedDegrees(startAngleDeg - angleDeg);
  return delta <= Math.abs(sweepAngleDeg) + 1e-9;
};

const includeArc = (
  bounds: MutableBounds,
  arc: Pick<ComputedArcLine, "radius" | "startAngleDeg" | "sweepAngleDeg"> & { center: { x: number; y: number } }
): MutableBounds => {
  const radius = Math.max(arc.radius, 0);
  if (!Number.isFinite(radius)) return bounds;
  const angles = [arc.startAngleDeg, arc.startAngleDeg + arc.sweepAngleDeg, 0, 90, 180, 270]
    .filter((angle) => Number.isFinite(angle))
    .filter((angle, index, all) => all.indexOf(angle) === index)
    .filter((angle) => angle === arc.startAngleDeg || angle === arc.startAngleDeg + arc.sweepAngleDeg || angleIsOnArc(angle, arc.startAngleDeg, arc.sweepAngleDeg));
  return angles.reduce((current, angle) => {
    const radians = (angle * Math.PI) / 180;
    return includePoint(
      current,
      arc.center.x + Math.cos(radians) * radius,
      arc.center.y + Math.sin(radians) * radius
    );
  }, bounds);
};

const includeOffsetSegment = (bounds: MutableBounds, segment: SourceSegment): MutableBounds => {
  if (segment.kind === "line") {
    return includePoint(includePoint(bounds, segment.start.x, segment.start.y), segment.end.x, segment.end.y);
  }
  if (segment.kind === "bezier") return includeBezierSegment(bounds, segment);
  return includeArc(bounds, segment);
};

export const canvasPathSegmentsDrawingBounds = (
  segments: readonly SourceSegment[]
): CanvasDrawingBounds | null => segments.reduce<MutableBounds>(includeOffsetSegment, null);

const canvasTextDrawableExtent = (text: Pick<ComputedText, "text" | "fontSize">, receipt?: LabelTextReceipt) => {
  if (typeof text.text !== "string" || !Number.isFinite(text.fontSize) || text.fontSize <= 0) return null;
  const layout = resolveLogicalTextLayout(text.text, text.fontSize, receipt);
  return layout;
};

/**
 * Applies the selected Canvas Layers to the evaluator's canonical drawable visibility.
 */
export const effectiveCanvasVisibleElementIds = ({
  elements,
  evaluation,
  canvasLayerPresentation
}: {
  elements: readonly CadElement[];
  evaluation: EvaluationResult;
  canvasLayerPresentation?: CanvasLayerPresentation;
}): Set<string> => {
  const evaluatedVisible = evaluation.effectiveVisibleElementIds;
  if (!evaluatedVisible) {
    return canvasLayerVisibleElementIds(new Set([...effectiveVisibleElementIds([...elements])].filter(id=>!evaluation.calculationOnlyElementIds?.has(id))), canvasLayerPresentation);
  }

  // The evaluator's visible IDs already include the actual value of a dynamic
  // gate. Remove only the compiler's authored placeholder from the hard-gate
  // projection, including when it is on an ancestor of a generated occurrence.
  const authoredVisible = effectiveVisibleElementIds(elements.map(element =>
    element.visibleFromScalar && element.visible === false && element.activity !== "disabled"
      ? { ...element, visible: true, activity: "visible" }
      : element
  ));

  // Keep the authored activity/ancestor gate for both ordinary elements and
  // generated rows. The evaluator still owns whether each row is visible.
  const templateByGeneratedId = new Map(
    (evaluation.forGroupGeneratedRows ?? []).map(row => [row.generatedElementId, row.templateElementId])
  );
  const drawableIds = new Set([...evaluatedVisible].filter(id => !evaluation.calculationOnlyElementIds?.has(id) && authoredVisible.has(templateByGeneratedId.get(id) ?? id)));
  return canvasLayerVisibleElementIds(drawableIds, canvasLayerPresentation);
};

/**
 * Provide container geometry with a presentation-only visibility snapshot.
 * The evaluator result stays untouched; only its visible-ID projection is
 * narrowed for the current Canvas layer selection.
 */
export const evaluationWithCanvasPresentationVisibility = ({
  elements,
  evaluation,
  canvasLayerPresentation
}: {
  elements: readonly CadElement[];
  evaluation: EvaluationResult;
  canvasLayerPresentation?: CanvasLayerPresentation;
}): EvaluationResult => canvasLayerPresentation
  ? {
      ...evaluation,
      effectiveVisibleElementIds: effectiveCanvasVisibleElementIds({
        elements,
        evaluation,
        canvasLayerPresentation
      })
    }
  : evaluation;

type CanvasPresentationEligibilityInput = Parameters<typeof effectiveCanvasVisibleElementIds>[0] & {
  showCanvasPoints: boolean;
};

const currentDrawableIds = ({
  visibleIds,
  drawableElementFor,
  isProvenGeneratedOccurrence,
  evaluation,
  showCanvasPoints
}: {
  visibleIds: ReadonlySet<ElementId>;
  drawableElementFor: (elementId: ElementId) => CadElement | undefined;
  isProvenGeneratedOccurrence?: (elementId: ElementId) => boolean;
  evaluation: EvaluationResult;
  showCanvasPoints: boolean;
}): Set<ElementId> => {
  const evaluatedIds = evaluation.evaluatedElementIds ?? new Set(evaluation.computedGeometry.keys());
  const enabledIds = evaluation.effectiveEnabledElementIds ?? new Set(evaluation.computedGeometry.keys());
  const conditionInactiveIds = evaluation.conditionInactiveElementIds ?? new Set<ElementId>();

  return new Set(
    [...visibleIds].filter((elementId) => {
      const element = drawableElementFor(elementId);
      const geometry = evaluation.computedGeometry.get(elementId);
      if (!element) return false;
      if (isContainerElement(element)) return false;
      if (runtimeOnlyElementTypes.has(element.type) || !geometry) return false;
      if (
        (!evaluatedIds.has(elementId) && !isProvenGeneratedOccurrence?.(elementId)) ||
        !enabledIds.has(elementId) || conditionInactiveIds.has(elementId)
      ) {
        return false;
      }
      if (geometry.kind === "text" && !geometry.anchor) return false;
      if (geometry.kind === "point" && !showCanvasPoints) return false;
      return true;
    })
  );
};

/**
 * Resolves which authored elements have a normal, current Canvas presentation
 * for selection, including offscreen geometry. Reference Pick and generated
 * for-group occurrences do not use this selection path.
 */
export const canvasPresentationEligibleElementIds = (input: CanvasPresentationEligibilityInput): Set<ElementId> => {
  const elementById = new Map(input.elements.map((element) => [element.id, element]));
  return currentDrawableIds({
    ...input,
    visibleIds: effectiveCanvasVisibleElementIds(input),
    drawableElementFor: (id) => elementById.get(id)
  });
};

/** Project read-only generated hits without widening authored selection or Fit. */
export const canvasGeneratedSelectionEligibility = (
  input: CanvasPresentationEligibilityInput,
  index: GeneratedCanvasSelectionIndex
): GeneratedCanvasSelectionIndex => {
  const elementsById = new Map(input.elements.map(element => [element.id, element]));
  const visibleRows = currentDrawableIds({
    ...input,
    visibleIds: effectiveCanvasVisibleElementIds(input),
    drawableElementFor: id => {
      const row = index.get(id);
      return row ? elementsById.get(row.templateElementId) : undefined;
    },
    isProvenGeneratedOccurrence: id => index.has(id)
  });
  return new Map([...index].filter(([id]) => visibleRows.has(id)));
};

const resolvedCanvasDrawablePresentation = (input: CanvasPresentationEligibilityInput) => {
  const elementById = new Map(input.elements.map((element) => [element.id, element]));
  const templateByGeneratedId = new Map<ElementId, CadElement | undefined>();
  for (const { generatedElementId, templateElementId, elementType } of input.evaluation.forGroupGeneratedRows ?? []) {
    const template = elementById.get(templateElementId);
    const resolved = template?.type === elementType ? template : undefined;
    if (!templateByGeneratedId.has(generatedElementId)) templateByGeneratedId.set(generatedElementId, resolved);
    // An ambiguous or unproved origin never makes a runtime ID eligible.
    else if (templateByGeneratedId.get(generatedElementId) !== resolved) templateByGeneratedId.set(generatedElementId, undefined);
  }
  const presentedIds = effectiveCanvasVisibleElementIds(input);
  const visibleIds = currentDrawableIds({
    ...input,
    visibleIds: presentedIds,
    drawableElementFor: (id) => elementById.get(id) ?? templateByGeneratedId.get(id),
    // Rust lists evaluated authored elements only. A proved occurrence must
    // still have current computed geometry, visibility and activity at its own ID.
    isProvenGeneratedOccurrence: (id) => !elementById.has(id) && templateByGeneratedId.get(id) !== undefined
  });
  return { elementById, presentedIds, visibleIds };
};

/** Drawn authored geometry and proved generated occurrences; not selection eligibility. */
export const canvasDrawablePresentationElementIds = (input: CanvasPresentationEligibilityInput): Set<ElementId> =>
  resolvedCanvasDrawablePresentation(input).visibleIds;

/** Normal Canvas Fit includes rendered occurrences without making them selectable. */
export const currentCanvasFitDrawingBounds = (input: CanvasPresentationEligibilityInput & {
  showCanvasFills?: boolean;
  canvasBackground?: string;
  includeMirrorPreviews?: boolean;
}): CanvasDrawingBounds | null => {
  const { elementById, presentedIds, visibleIds } = resolvedCanvasDrawablePresentation(input);
  let bounds = canvasDrawingBoundsForVisibleIds({
    evaluation: input.evaluation, visibleIds, elementById, includeTextBackground: true, canvasBackground: input.canvasBackground
  });
  if (input.includeMirrorPreviews === false) return bounds;
  for (const [id, preview] of input.evaluation.mirrorCopyPreviews ?? []) {
    for (const group of visibleMirrorCopyPreviewGroups(id, preview, presentedIds)) {
      if (!mirrorCopyPreviewHasStroke(group) && !mirrorCopyPreviewFill(group, input.showCanvasFills ?? true)) continue;
      bounds = group.segments.reduce<MutableBounds>(includeOffsetSegment, bounds);
    }
  }
  return bounds;
};

export const visibleCanvasDrawingBounds = ({
  elements,
  evaluation,
  canvasLayerPresentation,
  canvasBackground
}: {
  elements: readonly CadElement[];
  evaluation: EvaluationResult;
  canvasLayerPresentation?: CanvasLayerPresentation;
  canvasBackground?: string;
}): CanvasDrawingBounds | null => {
  const visibleIds = effectiveCanvasVisibleElementIds({
    elements,
    evaluation,
    canvasLayerPresentation
  });
  const elementById = new Map(elements.map((element) => [element.id, element]));
  return canvasDrawingBoundsForVisibleIds({
    evaluation,
    visibleIds,
    elementById,
    includeTextBackground: true,
    canvasBackground
  });
};

export const canvasDrawingBoundsForVisibleIds = ({
  evaluation,
  visibleIds,
  elementById,
  targetElementId,
  includeTextBackground = false,
  canvasBackground = LEGACY_CANVAS_THEME.background
}: {
  evaluation: EvaluationResult;
  visibleIds: ReadonlySet<string>;
  elementById: ReadonlyMap<string, CadElement>;
  targetElementId?: string;
  includeTextBackground?: boolean;
  canvasBackground?: string;
}): CanvasDrawingBounds | null => {
  let bounds: MutableBounds = null;
  const styles = includeTextBackground ? effectiveDrawingModifierResolutionsFromResult(evaluation) : undefined;

  for (const geometry of evaluation.computedGeometry.values()) {
    if (!visibleIds.has(geometry.elementId) || (targetElementId !== undefined && geometry.elementId !== targetElementId)) continue;
    const element = elementById.get(geometry.elementId);
    if (element && runtimeOnlyElementTypes.has(element.type)) continue;

    switch (geometry.kind) {
      case "point":
        bounds = includePoint(bounds, geometry.x, geometry.y);
        break;
      case "line":
        bounds = includePoint(includePoint(bounds, geometry.start.x, geometry.start.y), geometry.end.x, geometry.end.y);
        break;
      case "arcLine":
        bounds = includeArc(bounds, geometry);
        break;
      case "bezierCurve":
        for (const segment of geometry.segments) bounds = includeBezierSegment(bounds, segment);
        break;
      case "offsetLine":
        for (const segment of geometry.segments) bounds = includeOffsetSegment(bounds, segment);
        break;
      case "joinedPath":
        for (const segment of geometry.segments) bounds = includeOffsetSegment(bounds, segment);
        break;
      case "polyline":
        for (const segment of geometry.segments) {
          bounds = includePoint(includePoint(bounds, segment.start.x, segment.start.y), segment.end.x, segment.end.y);
        }
        break;
      case "text": {
        if (!geometry.anchor) break;
        const receipt = labelReceiptForText(evaluation.labelPresentation, geometry.text);
        if (!receipt && (evaluation.labelPresentation || import.meta.env.VITE_EVALUATION_ENGINE === "rust")) break;
        const extent = canvasTextDrawableExtent(geometry, receipt);
        if (!extent) break;
        const angle = geometry.angleDeg ?? 0;
        for (const corner of rotatedTextBlockOffsets(extent, angle, geometry.anchorPosition)) {
          bounds = includePoint(bounds, geometry.anchor.x + corner.x, geometry.anchor.y + corner.y);
        }
        const background = resolveTextBackgroundPaint(styles?.get(geometry.elementId)?.background?.value, canvasBackground);
        const rect = background ? textBackgroundBounds(extent, receipt !== undefined) : undefined;
        if (rect) {
          const anchor = textAnchorInBlock(extent, geometry.anchorPosition);
          for (const x of [rect.minX, rect.maxX]) for (const y of [rect.minY, rect.maxY]) {
            const corner = positionTextLayoutOffset({ x, y }, anchor, angle);
            bounds = includePoint(bounds, geometry.anchor.x + corner.x, geometry.anchor.y + corner.y);
          }
        }
        break;
      }
      case "image":
        // Reference images are deliberately excluded from Fit Drawing.
        break;
    }
  }

  return bounds;
};

/** Bounds for one currently renderable Canvas element, using the Fit Drawing extent path. */
export const canvasElementDrawingBounds = ({
  elementId,
  elements,
  evaluation,
  canvasLayerPresentation
}: {
  elementId: string;
  elements: readonly CadElement[];
  evaluation: EvaluationResult;
  canvasLayerPresentation?: CanvasLayerPresentation;
}): CanvasDrawingBounds | null => {
  const visibleIds = effectiveCanvasVisibleElementIds({
    elements,
    evaluation,
    canvasLayerPresentation
  });
  if (!visibleIds.has(elementId)) return null;
  return canvasDrawingBoundsForVisibleIds({
    evaluation,
    visibleIds,
    elementById: new Map(elements.map((element) => [element.id, element])),
    targetElementId: elementId
  });
};
