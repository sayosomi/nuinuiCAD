import type { LegacyPairedDragInputObservation, LegacyPairedDragPaintObservation } from "../performance/pairedDragGeometry";
import { hoverPopupFor } from "./canvasHoverIdentity";
import { CanvasSpaceInput, isCanvasSpaceKey } from "./canvasSpaceInput";
import type { LockedBezierDrawing } from "../vscode/lockedBezierStartLengthClient";
import {
  canvasOverlapCandidateAt, canvasOverlapOptionDomId, canvasOverlapRowIdentity, canvasOverlapRowsAreUnambiguous,
  sameOrderedCanvasOverlapCandidates, type CanvasOverlapRowIdentity
} from "./canvasOverlapIdentity";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import { useLocalLabelFont } from "./useLocalLabelFont";
import { labelReceiptForNumericProjection, labelReceiptForText } from "../geometry/labelFontPresentation";
import { projectMixedPolarDrag, type MixedPolarDragConstraint } from "../model/mixedPolarDrag";
import type { CanvasErrorShape } from "../model/canvasOccurrencePresentation";
import type { NativeReleaseCanvasPointerObservation } from "../performance/nativeCanvasReleaseTrace";
import type {
  FocusEvent as ReactFocusEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  WheelEvent as ReactWheelEvent
} from "react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { prepareBezierDragLabels, renderBezierDragLabels, type BezierDragLabelPlan } from "../geometry/bezierDragLabelPreview";
import type { EvaluationEngineState } from "../geometry/useEvaluationEngine";
import type { CanvasRectangleSelectionUpdateMode } from "../commands/canvasRectangleSelectionCommands";
import { numericReferencePropertiesForGeometry } from "../geometry/numericReferenceProperties";
import { numericGeometryStaticTargetForElementInDocument } from "../geometry/numericGeometryProperties";
import { pickCandidates, pickSourcePrecedesTarget, selectedPickOption } from "../model/pickCandidates";
import { isSemanticGeometryCandidateAllowed } from "../model/moduleSemanticCandidateBoundary";
import { pickRefForOption, pickRefKey } from "../model/pickReferences";
import { matchingPickModeSessionForTargets, type PickModeSession } from "../model/pickModeSession";
import {
  moveBezierHandleByDeltaInElements,
  divisionDragAnchors,
  movePointElementByDeltaInElements,
  type BezierHandleRole as CommandBezierHandleRole
} from "../model/elementDragTransforms";
import type {
  CadElement,
  ComputedBezierCurve,
  ComputedBezierSegment,
  ElementId,
  EvaluationResult
} from "../types/geometry";
import { divisionPointGeometryKernel, polarPointGeometryKernel } from "../geometry/geometryValueKernels";
import { MixedPolarDragGuide } from "./MixedPolarDragGuide";
import { CanvasCandidateMenus } from "./CanvasCandidateMenus";
import { candidateWheelDeltaFor, canvasCandidatePopupForWheel, canvasCandidatePopupScrollport, canvasCandidateWheelPixels } from "./canvasCandidateWheel";
import { CanvasOverlay, type MirrorCopySelectionPath, type MirrorCopyPreviewLabel } from "./CanvasOverlay";
import { CanvasPointCandidatePreview } from "./CanvasOverlapCandidateMenu";
import { moduleInstanceSelectionFrameOverlays } from "./moduleInstanceSelectionFrame";
import {
  PointDragAxisLockFeedback,
  type PointDragAxisLockFeedbackState
} from "./PointDragAxisLockFeedback";
import {
  hitTestCanvasGeometryFrame,
  hitTestLineCandidates,
  hitTestLineMeasurementCandidates,
  sampleBezierCurveScreenPoints,
  samplePathSegmentScreenPoints
} from "./DrawingCanvasHitTest";
import type { LineMeasurementCandidate } from "./DrawingCanvasHitTest";
import type { ScreenPoint } from "./DrawingCanvasHitTest";
import { canvasSelectionContainsReadOnly, canvasSelectionSnapshotEqual, useCadUiStore, type CadSelectionSubject, type CanvasViewport } from "../state/cadUiStore";
import {
  hitTestBezierHandle,
  hitTestBezierHandles,
  hitTestPointPickCandidates
} from "./canvasInteractionHitTest";
import {
  type ViewportSize,
  pointDragDeltaForScreenDisplacement,
  screenToWorld,
  worldToScreen
} from "./canvasViewport";
import { VIEWPORT_ZOOM_STEP } from "../geometry/viewport";
import { renderCanvasGeometry } from "./canvasRenderer";
import { navigableMirrorCopyPreviewGroups, visibleMirrorCopyPreviewGroups } from "../geometry/mirrorCopyPreviewPresentation";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspectionRuntime";
import { canvasAuthoredPaintOrder } from "./canvasDrawOrder";
import { canvasFillInteriorHitTest, projectCanvasFills, sameCanvasFillPath } from "./canvasFillPresentation";
import { useCanvasOverlayData } from "./useCanvasOverlayData";
import type {
  CanvasBezierHandleDragAction,
  CanvasHostAdapter,
  CanvasPointDragAction,
  CanvasSelectionMode,
  CanvasWorldPoint
} from "./canvasHostAdapter";
import {
  canvasRectangleMemberIds,
  rectangleUpdateMode,
  RECTANGLE_DRAG_THRESHOLD_PX,
  screenSelectionRectangleBetween,
  type CanvasRectangleMembershipMode
} from "./canvasRectangleSelection";
import { canvasDrawingBoundsForVisibleIds } from "../geometry/canvasDrawingBounds";
import { canvasThemeCssVariables, LEGACY_CANVAS_THEME } from "./canvasTheme";
import type {
  CanvasOverlayData,
  CanvasOverlayText,
  CanvasOverlapCandidateSession,
  CanvasHoverIdentityState,
  CanvasIdentityCandidate,
  LinePickCandidate,
  LinePickCandidateMenu,
  MeasurementCandidateMenu,
  PointPickCandidate,
  PointPickCandidateMenu
} from "./DrawingCanvasTypes";
import type { SelectionSnapshot } from "../state/cadDocumentStore";
import {
  beginPendingCanvasPointer,
  appendCanvasPointerTrace,
  canvasPointerWorldSamples,
  type CanvasPointerCoordinates,
  cancelPendingCanvasPointer,
  createCanvasPointerCaptureLedger,
  initialPendingCanvasPointerState,
  movePendingCanvasPointer,
  pendingCanvasPointerDistance,
  releasePendingCanvasPointer,
  resolvePendingCanvasPointer,
  retargetPendingCanvasPointer,
  type PendingCanvasPointerIntent,
  type PendingCanvasPointerTransition
} from "./pendingCanvasPointer";
import { evaluationStateIsCurrentFor } from "../geometry/useEvaluationEngine";
import {
  capturePointerMoveEntry,
  claimPointerMoveEntry,
  measureCanvasDraw
} from "../performance/benchmarkInstrumentation";
import { notifyProductionDrawCompleted } from "../performance/benchmarkFrameObserver";
import { useNativePointerBoundaryFallback } from "./nativePointerBoundaryFallback";
import { dispatchCommand } from "../commands/commands";
import { canvasDragReleaseReceipt, type CanvasDragReleaseReceipt } from "./canvasHostAdapter";
import type { CanvasHostOverlayLayout, CanvasPickKeyboardCommandId } from "./canvasHostAdapter";
import {
  DEFAULT_CANVAS_GRID_SETTINGS,
  normalizeCanvasGridSettings,
  snapWorldPointToGrid
} from "./canvasGrid";

type DrawingCanvasProps = {
  evaluation: EvaluationResult;
  retainedErrorGeometry?: readonly CanvasErrorShape[];
  evaluationState?: EvaluationEngineState;
  onProductionDrawCompleted?: (draw: {
    drawablePrimitiveCount: number;
    isCurrentDraw: boolean;
    isProjectedDraw: boolean;
  }) => void;
  /** Lightweight signal for a successful, current, non-projected Canvas frame. */
  onCanvasFrameDrawn?: () => void;
  onPairedDragPaint?: (observation:LegacyPairedDragPaintObservation)=>void;
  onPairedDragInput?: (observation:LegacyPairedDragInputObservation)=>void;
  onProjectedReleaseDraw?: () => void;
  /** Active only in the isolated native release capture. */
  onNativeReleasePointerObservation?: (observation: NativeReleaseCanvasPointerObservation) => void;
  canvasFocusRef: RefObject<HTMLDivElement | null>;
  hostAdapter: CanvasHostAdapter;
  nativePointerBoundaryFallback?: boolean;
  suppressEvaluationCountOverlay?: boolean;
  renderDragProjection?: boolean;
  lockedBezierDrawing?: LockedBezierDrawing | null;
  cancelHostDragPreview?: () => void;
  canRenderReleasedDrag?: (receipt: CanvasDragReleaseReceipt) => boolean;
  formalReleasedPoint?: (receipt: CanvasDragReleaseReceipt, originalId: ElementId) => ElementId | undefined;
  onDiscardReleasedDrag?: (receipt: CanvasDragReleaseReceipt) => void;
  onNativeDragBusyChanged?: (busy:boolean) => void;
  retainedImageSourceUrl?: CanvasHostAdapter["resolveImageSourceUrl"];
};

/** Narrow command-facing boundary for Canvas state that must not survive creation-session re-entry. */
export type DrawingCanvasHandle = {
  isCanvasReferenceCopyReady?: () => boolean;
  isCanvasEmptyCopyReady?: () => boolean;
  hasCurrentPrivateCopyRefusal?: (generation: number) => boolean;
  hasProvisionalOverlap?: (menuToken?: number) => boolean;
  hasUnsettledNativeEdit?: () => boolean;
  cancelProvisionalOverlap?: (menuToken?: number) => boolean;
  isStaleReferenceCopyElementVisible?: (id: ElementId) => boolean;
  clearPendingCanvasPointerIntent: () => void;
  clearEditorFocusReservation: () => void;
  finalizeCanvasInteraction: () => void;
};

type DragBase = {
  baseElements: CadElement[];
  baseEvaluation?: EvaluationResult;
  dragCompiledDocument?: CanvasHostAdapter["compiledDocument"];
  visualBaseEvaluation: EvaluationResult;
  sourceRevision: number;
  compiledDocumentRevision: number;
  sourceText: string;
};

type HiddenExplicitPointGrip = CanvasViewport & { showCanvasFills: boolean; viewportSize: ViewportSize };
type HiddenPointGripRetention = { hiddenExplicitPoint: HiddenExplicitPointGrip; scope?: string };
type PointGripRetention = "marker" | HiddenPointGripRetention;

type PointDragState = DragBase & {
  pointerId: number;
  elementId: ElementId;
  startClientX: number;
  startClientY: number;
  lastClientX: number;
  lastClientY: number;
  zoom: number;
  originWorldPoint: CanvasWorldPoint | null;
  dragActivated: boolean;
  mixedPolar?: CanvasPointDragAction["mixedPolar"];
  relativePathGestureId?: number;
  relativePathTrace?: readonly CanvasPointerCoordinates[];
  retainSelectionOnCommit?: PointGripRetention;
  overlapCandidates?: CanvasIdentityCandidate[];
  overlapSelectionBefore?: SelectionSnapshot;
  overlapSelectionMode?: CanvasSelectionMode;
};

type BezierLabelPreview = {
  plan: BezierDragLabelPlan;
  compiled: CanvasHostAdapter["compiledDocument"];
  formalTexts: CanvasOverlayText[];
  provenTexts: ReadonlySet<CanvasOverlayText["text"]>;
  origin: DragBase;
  evaluationRequestRevision?: number;
};

type BezierHandleDragState = DragBase & {
  pointerId: number;
  elementId: ElementId;
  role: CommandBezierHandleRole;
  labelPreview?: BezierLabelPreview;
  lockedBezierGestureId?: number;
  intermediatePointId?: string;
  startClientX: number;
  startClientY: number;
  lastClientX: number;
  lastClientY: number;
  zoom: number;
};

type VisualBezierDragAction = CanvasBezierHandleDragAction & { labelPreview?: BezierLabelPreview };
type VisualDragAction = CanvasPointDragAction | VisualBezierDragAction;
const isVisualBezierDrag = (action: VisualDragAction): action is VisualBezierDragAction => "bezierHandleRole" in action;

type CanvasOverlapSessionState = CanvasOverlapCandidateSession & {
  generatedVisibilityTokens?: ReadonlyMap<ElementId, object>;
  authority: { scope?: string; sourceRevision: number };
  dragFrame?: { evaluation: EvaluationResult; compiledDocumentRevision: number };
  hiddenPointChoiceFrame?: { evaluation: EvaluationResult; compiledDocumentRevision: number };
  menuIdentity: number;
  referenceCopyFrame?: { evaluation: EvaluationResult; viewport: CanvasViewport; size: ViewportSize };
};

// Monotonic across Canvas remounts inside this webview incarnation.
let nextOverlapMenuToken = 0;
let nextLockedBezierGestureId = 0;
const EMPTY_LOCKED_BEZIER_EVALUATION = emptyEvaluationResult([]);
const EMPTY_LOCKED_BEZIER_ELEMENTS: CadElement[] = [];
const EMPTY_LOCKED_BEZIER_PICK = [] as const;

type CanvasClickPresentation = {
  evaluation: EvaluationResult | null;
  visibleElementIds: ReadonlySet<ElementId> | null;
  selectionEligibleElementIds: ReadonlySet<ElementId> | null;
  canvasViewport: CanvasViewport | null;
  viewportSize: ViewportSize | null;
  showCanvasFills?: boolean;
};

const clickSelectionModeForModifiers = (modifiers: {metaKey:boolean;ctrlKey:boolean;shiftKey:boolean}): CanvasSelectionMode =>
  modifiers.metaKey || modifiers.ctrlKey ? "toggle" : modifiers.shiftKey ? "add" : "replace";

const clickReleaseMatches = (event:{button:number;altKey:boolean;metaKey:boolean;ctrlKey:boolean;shiftKey:boolean},mode:CanvasSelectionMode):boolean =>
  event.button===0&&!event.altKey&&clickSelectionModeForModifiers(event)===mode;

const sameClickSelectionSubject = (left:CadSelectionSubject,right:CadSelectionSubject):boolean =>
  left.kind === right.kind && (left.kind !== "binding" || (right.kind === "binding" && left.bindingId === right.bindingId));

const sameCanvasClickViewport = (left:Pick<CanvasClickPresentation,"canvasViewport"|"viewportSize">,
  right:Pick<CanvasClickPresentation,"canvasViewport"|"viewportSize">):boolean =>
  left.canvasViewport?.panX === right.canvasViewport?.panX && left.canvasViewport?.panY === right.canvasViewport?.panY &&
  left.canvasViewport?.zoom === right.canvasViewport?.zoom &&
  left.viewportSize?.width === right.viewportSize?.width && left.viewportSize?.height === right.viewportSize?.height;

const sameCanvasClickPresentation = (left: CanvasClickPresentation, right: CanvasClickPresentation): boolean =>
  left.evaluation === right.evaluation && left.visibleElementIds === right.visibleElementIds &&
  left.selectionEligibleElementIds === right.selectionEligibleElementIds && left.showCanvasFills === right.showCanvasFills &&
  sameCanvasClickViewport(left,right);

type CanvasClickSelectionGesture = {
  intent: PendingCanvasPointerIntent;
  elementId: ElementId;
  selectionMode: CanvasSelectionMode;
  cancelled?: boolean;
} & ({
  kind: "generated";
  visibilityToken: object | undefined;
} | {
  kind: "readonlyPointOverlap";
  presentation: CanvasClickPresentation;
  anchor: ScreenPoint;
  generatedVisibilityTokens: ReadonlyMap<ElementId, object>;
  candidates: readonly CanvasIdentityCandidate[];
  includeGenerated: boolean;
  selectionBefore: SelectionSnapshot;
  selectionSubject: CadSelectionSubject;
  sourceText: string;
  scope: CanvasHostAdapter["selectionSessionScope"];
  showCanvasDraggableTargets: boolean | undefined;
  showCanvasPoints: boolean;
});

type CanvasRectangleSelectionSessionState = {
  pointerId: number;
  start: ScreenPoint;
  current: ScreenPoint;
  updateMode: CanvasRectangleSelectionUpdateMode;
  canClearOnClick: boolean;
  activated: boolean;
};

/** The displayed read-only hit is evidence of a pending click, never
 * enough to authorize a selection until a fresh frame confirms the same rows. */
type PendingReadonlyOverlapOrigin = {
  cancelled?: boolean;
  sourceRevision: number;
  compiledDocumentRevision: number;
  sourceText: string;
  scope: CanvasHostAdapter["selectionSessionScope"];
  canvasViewport: CanvasViewport;
  viewportSize: ViewportSize;
  anchor: ScreenPoint;
  candidates?: readonly CanvasIdentityCandidate[];
  hiddenLayerIds?: ReadonlySet<string>;
  selectionBefore: SelectionSnapshot;
  selectionSubject: CadSelectionSubject;
  showCanvasDraggableTargets: boolean|undefined;
  showCanvasPoints: boolean;
};

type DeferredBlankGesture = {
  wasDeferred?: boolean;
  readonlyOverlapOrigin?: PendingReadonlyOverlapOrigin;
  preserveSelectionOnClick?: boolean;
  pointerId: number;
  peakHeldDistance: number;
  release: { clientX: number; clientY: number; unmodifiedPrimary: boolean } | null;
  blankOnlyAfterCaptureLoss: boolean;
};

type CanvasPanMode = "middle" | "space-primary";

type CoordinatePointCreationGesture = {
  pointerId: number;
  startClientX: number;
  startClientY: number;
};

const BEZIER_HANDLE_HIT_RADIUS_PX = 9;
const POINT_PICK_CANDIDATE_RADIUS_PX = 10;
const ORDINARY_OVERLAP_MENU_CLASS = "canvas-overlap-candidate-menu--ordinary";
const conversionPointCandidateId = (point: PointPickCandidate): string | null => {
  if (!point.candidateElementId || (point.anchor.mode !== "reference" && point.anchor.mode !== "derived")) return null;
  const ref = point.sourceReference;
  return encodeURIComponent(JSON.stringify([
    pickRefKey(pickRefForOption(point.candidateElementId, { kind: "point", label: point.label, anchor: point.anchor })),
    point.anchor.stagePath,
    ref?.base, ref?.pointKey, ref?.occurrenceIndex, ref?.authoredMember?.receiver, ref?.authoredMember?.name
  ]));
};

type ConversionPointMenu = {
  identity: number;
  requestId: number;
  sourceRevision: number;
  compiledRevision: number;
  scope: CanvasHostAdapter["selectionSessionScope"];
  evaluation: EvaluationResult;
  viewport: CanvasViewport;
  size: ViewportSize;
  anchor: ScreenPoint;
  ids: string[];
  activeIndex: number;
  previews: { pointer?: string; focus?: string };
};
const DEFERRED_BEZIER_HANDLE_DRAG_THRESHOLD_PX = 3;
const POINT_DRAG_THRESHOLD_PX = RECTANGLE_DRAG_THRESHOLD_PX;
const DEFERRED_POINTER_TIMEOUT_MS = 5000;

const deferPointerGestureCleanup = (callback: () => void): void => {
  if (typeof queueMicrotask === "function") {
    queueMicrotask(callback);
    return;
  }
  void Promise.resolve().then(callback);
};

// eslint-disable-next-line react-refresh/only-export-components -- this shared predicate is exercised at the Canvas host boundary.
export const canvasPointerBoundaryFallbackShouldRun = (event: Event): boolean => {
  const target = event.target;
  return !(target instanceof Element && target.closest(
    ".command-ribbon, [data-reference-pick-ui='true'], [data-canvas-mode-chrome='true'], " +
    ".numeric-reference-candidate-menu, .measurement-candidate-menu, .line-pick-candidate-menu, " +
    ".canvas-overlap-candidate-menu, .canvas-layer-panel"
  ));
};

const isRejectedDocumentMutation = (result: unknown) =>
  typeof result === "object" && result !== null && "status" in result && result.status === "rejected";

const screenPointForClientCoordinates = (
  viewport: HTMLDivElement,
  coordinates: { clientX: number; clientY: number }
): ScreenPoint => {
  const rect = viewport.getBoundingClientRect();
  return {
    x: coordinates.clientX - rect.left - viewport.clientLeft,
    y: coordinates.clientY - rect.top - viewport.clientTop
  };
};

const rectangleSelectionModeFor = (intent: PendingCanvasPointerIntent): CanvasRectangleSelectionUpdateMode =>
  rectangleUpdateMode(intent.modifiers);

const pointWorldPositionFor = (
  evaluation: EvaluationResult | undefined,
  elementId: ElementId
): CanvasWorldPoint | null => {
  const geometry = evaluation?.computedGeometry.get(elementId);
  return geometry?.kind === "point" ? { x: geometry.x, y: geometry.y } : null;
};

const projectedPointForDrag = (action: CanvasPointDragAction) => {
  const { baseElements, baseEvaluation, elementId, dx, dy } = action;
  const original = baseEvaluation?.computedGeometry.get(elementId);
  const element = baseElements.find((candidate) => candidate.id === elementId);
  if (original?.kind !== "point" || !element || !baseEvaluation) return null;
  if (action.mixedPolar) {
    const projected = projectMixedPolarDrag(action.mixedPolar, dx, dy);
    return projected ? { ...original, ...projected.point } : original;
  }
  if (element.type === "divisionPoint") {
    const next = movePointElementByDeltaInElements(baseElements, elementId, action)
      ?.find((candidate) => candidate.id === elementId);
    if (next?.type !== "divisionPoint" || typeof next.placement.value !== "number") return original;
    const anchors=divisionDragAnchors(next,baseElements,baseEvaluation,action.dragCompiledDocument);
    const start=anchors?.start,end=anchors?.end;
    const point = start && end && divisionPointGeometryKernel(start, end, {
      kind: next.placement.kind,
      value: next.placement.value
    });
    return point ? { ...original, ...point } : null;
  }
  if (element.type === "polarOffsetPoint" || element.type === "lineTangentOffsetPoint") {
    if (!movePointElementByDeltaInElements(baseElements, elementId, action)) return original;
  } else if (element.type !== "freePoint" && element.type !== "offsetPoint") return null;
  return { ...original, x: original.x + dx, y: original.y + dy };
};

const changedNumber = (previous: unknown, next: unknown, evaluated: number) =>
  previous !== next && typeof next === "number" ? next : evaluated;

// Reuse the Source edit transform for the signed length and angle rules.
// Project its changed controls onto the already evaluated authored segments.
const projectedBezierForDrag = (action: CanvasBezierHandleDragAction) => {
  const { baseElements, baseEvaluation, elementId, bezierHandleRole, intermediatePointId } = action;
  const original = baseEvaluation?.preMutationGeometry?.get(elementId);
  const element = baseElements.find((candidate) => candidate.id === elementId);
  if (original?.kind !== "bezierCurve" || element?.type !== "bezierCurve") return null;
  const next = moveBezierHandleByDeltaInElements([element], elementId, {
    ...action,
    role: bezierHandleRole
  })?.[0];
  if (next?.type !== "bezierCurve") return original;
  const segments = original.segments.slice();
  if (bezierHandleRole === "start" || bezierHandleRole === "end") {
    if (bezierHandleRole === "start" && segments[0]) {
      const segment = segments[0];
      segments[0] = { ...segment, control1: polarPointGeometryKernel(
        segment.start,
        changedNumber(element.startHandleAngleDeg, next.startHandleAngleDeg, original.startHandleAngleDeg),
        changedNumber(element.startHandleLength, next.startHandleLength, original.startHandleLength)
      ) };
    } else if (bezierHandleRole === "end" && segments.at(-1)) {
      const index = segments.length - 1;
      const segment = segments[index];
      segments[index] = { ...segment, control2: polarPointGeometryKernel(
        segment.end,
        changedNumber(element.endHandleAngleDeg, next.endHandleAngleDeg, original.endHandleAngleDeg) + 180,
        changedNumber(element.endHandleLength, next.endHandleLength, original.endHandleLength)
      ) };
    }
  } else {
    const index = element.intermediatePoints.findIndex((point) => point.id === intermediatePointId);
    const evaluated = (original as ComputedBezierCurve & {
      intermediateHandleParameters?: {
        slotId: string;
        handleAngleDeg: number;
        incomingHandleLength: number;
        outgoingHandleLength: number;
      }[];
    }).intermediateHandleParameters?.find((point) => point.slotId === intermediatePointId);
    const previous = element.intermediatePoints[index];
    const knot = next.intermediatePoints[index];
    const incoming = segments[index];
    const outgoing = segments[index + 1];
    if (!evaluated || !previous || !knot || !incoming || !outgoing) return null;
    const angle = changedNumber(previous.handleAngleDeg, knot.handleAngleDeg, evaluated.handleAngleDeg);
    segments[index] = { ...incoming, control2: polarPointGeometryKernel(
      incoming.end, angle + 180,
      changedNumber(previous.incomingHandleLength, knot.incomingHandleLength, evaluated.incomingHandleLength)
    ) };
    segments[index + 1] = { ...outgoing, control1: polarPointGeometryKernel(
      outgoing.start, angle,
      changedNumber(previous.outgoingHandleLength, knot.outgoingHandleLength, evaluated.outgoingHandleLength)
    ) };
  }
  return { ...original, segments };
};

const sameWorldPoint = (a: CanvasWorldPoint, b: CanvasWorldPoint) => a.x === b.x && a.y === b.y;

const sameBezierShape = (a: ComputedBezierCurve, b: ComputedBezierCurve) =>
  a.segments.length === b.segments.length && a.segments.every((segment, index) => {
    const other = b.segments[index];
    return sameWorldPoint(segment.start, other.start) && sameWorldPoint(segment.end, other.end) &&
      sameWorldPoint(segment.control1, other.control1) && sameWorldPoint(segment.control2, other.control2);
  });

const curveSegmentForDrag = (
  curve: ComputedBezierCurve,
  role: CommandBezierHandleRole,
  intermediatePointId?: string
) => {
  if (role === "start") return curve.segments[0];
  if (role === "end") return curve.segments.at(-1);
  const index = curve.intermediateSlotIds.indexOf(intermediatePointId ?? "");
  return index < 0 ? undefined : curve.segments[index + (role === "intermediateOutgoing" ? 1 : 0)];
};

// Project drawing coordinates from the captured evaluation. The caller keeps
// the original evaluation for picking, selection eligibility and Source edits.
const projectDragDrawing = (
  visualDragAction: VisualDragAction | null,
  { points, lines, curves }: Pick<CanvasOverlayData, "points" | "lines" | "curves">
) => {
  if (!visualDragAction) return null;
  const { baseEvaluation, elementId } = visualDragAction;
  if ("bezierHandleRole" in visualDragAction) {
    const authored = projectedBezierForDrag(visualDragAction);
    const original = baseEvaluation?.preMutationGeometry?.get(elementId);
    const final = baseEvaluation?.computedGeometry.get(elementId);
    if (!authored || original?.kind !== "bezierCurve") return null;
    let drawnBezier: ComputedBezierCurve | null = null;
    const projectedCurves = final?.kind === "bezierCurve" && sameBezierShape(original, final)
      ? curves.map(curve => {
          if (curve.elementId !== elementId) return curve;
          drawnBezier = authored;
          return authored;
        })
      : curves;
    return { authored, drawnBezier, points, lines, curves: projectedCurves };
  }

  const movedPoint = projectedPointForDrag(visualDragAction);
  const original = baseEvaluation?.computedGeometry.get(elementId);
  if (!movedPoint || original?.kind !== "point") return null;
  const translate = (point: CanvasWorldPoint) => ({
    x: point.x + movedPoint.x - original.x,
    y: point.y + movedPoint.y - original.y
  });
  const moveSegment = (segment: ComputedBezierSegment) => {
    const moveStart = segment.startPointId === elementId && sameWorldPoint(segment.start, original);
    const moveEnd = segment.endPointId === elementId && sameWorldPoint(segment.end, original);
    if (!moveStart && !moveEnd) return segment;
    return {
      ...segment,
      start: moveStart ? movedPoint : segment.start,
      control1: moveStart ? translate(segment.control1) : segment.control1,
      control2: moveEnd ? translate(segment.control2) : segment.control2,
      end: moveEnd ? movedPoint : segment.end
    };
  };
  return {
    authored: null,
    points: points.map((point) => point.elementId === elementId ? movedPoint : point),
    lines: lines.map((line) => {
      const base = baseEvaluation?.computedGeometry.get(line.elementId);
      if (base?.kind !== "line") return line;
      const moveStart = base.startPointId === elementId && sameWorldPoint(base.start, original);
      const moveEnd = base.endPointId === elementId && sameWorldPoint(base.end, original);
      return moveStart || moveEnd ? {
        ...line,
        start: moveStart ? movedPoint : line.start,
        end: moveEnd ? movedPoint : line.end
      } : line;
    }),
    curves: curves.map((curve) => {
      const base = baseEvaluation?.computedGeometry.get(curve.elementId);
      if (base?.kind !== "bezierCurve") return curve;
      const segments = base.segments.map(moveSegment);
      return segments.some((segment, index) => segment !== base.segments[index])
        ? { ...curve, segments }
        : curve;
    })
  };
};

export const DrawingCanvas = forwardRef<DrawingCanvasHandle, DrawingCanvasProps>(function DrawingCanvas({
  evaluation,
  evaluationState,
  onProductionDrawCompleted,
  onCanvasFrameDrawn,
  onPairedDragPaint,onPairedDragInput,
  onProjectedReleaseDraw,
  onNativeReleasePointerObservation,
  canvasFocusRef,
  hostAdapter,
  nativePointerBoundaryFallback = false,
  suppressEvaluationCountOverlay = false,
  retainedErrorGeometry,
  renderDragProjection = false,
  onNativeDragBusyChanged,
  lockedBezierDrawing,
  cancelHostDragPreview,
  canRenderReleasedDrag,
  formalReleasedPoint,
  onDiscardReleasedDrag,
  retainedImageSourceUrl
}, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const panDragRef = useRef<{ pointerId: number; lastX: number; lastY: number; mode: CanvasPanMode } | null>(null);
  const spaceInput = useRef(new CanvasSpaceInput<PickModeSession>());
  const applyPendingSpacePickRef = useRef<() => void>(() => undefined);
  const pointDragRef = useRef<PointDragState | null>(null);
  const bezierHandleDragRef = useRef<BezierHandleDragState | null>(null);
  const [activeVisualDrag, setVisualDragAction] = useState<VisualDragAction | null>(null);
  const [releasedDrag, setReleasedDrag] = useState<{
    action: VisualDragAction; receipt: CanvasDragReleaseReceipt;
  } | null>(null);
  const pendingPointGrip = useRef<{ elementId: ElementId; receipt: CanvasDragReleaseReceipt; retention: PointGripRetention } | null>(null);
  const coordinatePointCreationGestureRef = useRef<CoordinatePointCreationGesture | null>(null);
  const pendingEditorFocusRef = useRef<{ pointerId: number } | null>(null);
  const [reactHandledPointerEvents] = useState(() => new WeakSet<Event>());
  // A webview can surface one physical primary press through both React and
  // the native fallback as distinct events. Keep a short-lived pointer ledger
  // until termination so fallback delivery cannot repeat the gesture.
  const recentPrimaryPointerIdsRef = useRef(new Set<number>());
  const pendingPointerStateRef = useRef(initialPendingCanvasPointerState());
  const deferredBlankGestureRef = useRef<DeferredBlankGesture | null>(null);
  const rectangleSelectionRef = useRef<CanvasRectangleSelectionSessionState | null>(null);
  // An interior-only hit is a click target, not a rectangle/drag target.
  const filledInteriorClickRef = useRef<(() => void) | null>(null);
  const [captureLedger] = useState(createCanvasPointerCaptureLedger);
  const syntheticPointerEventRef = useRef(false);
  const [pendingPointerState, setPendingPointerState] = useState(initialPendingCanvasPointerState);
  const shiftKeyRef = useRef(false);
  const deferredPointerReleaseShiftRef = useRef<{ pointerId: number; shiftKey: boolean } | null>(null);
  const [viewportSize, setViewportSize] = useState<ViewportSize>({ width: 0, height: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [isPointDragging, setIsPointDragging] = useState(false);
  const [pointDragFeedback, setPointDragFeedback] = useState<PointDragAxisLockFeedbackState | null>(null);
  const [mixedPolarDragFeedback, setMixedPolarDragFeedback] = useState<MixedPolarDragConstraint | null>(null);
  const [isBezierHandleDragging, setIsBezierHandleDragging] = useState(false);
  useLayoutEffect(()=>{
    onNativeDragBusyChanged?.(isPointDragging||isBezierHandleDragging||Boolean(releasedDrag));
  },[isPointDragging,isBezierHandleDragging,releasedDrag,onNativeDragBusyChanged]);

  const [measurementCandidateMenu, setMeasurementCandidateMenu] =
    useState<MeasurementCandidateMenu | null>(null);
  const [pointPickCandidateMenu, setPointPickCandidateMenu] =
    useState<PointPickCandidateMenu | null>(null);
  const [linePickCandidateMenu, setLinePickCandidateMenu] =
    useState<LinePickCandidateMenu | null>(null);
  const [conversionPointMenu, setConversionPointMenu] = useState<ConversionPointMenu | null>(null);
  const conversionPointMenuRef = useRef<ConversionPointMenu | null>(null);
  const conversionPointMenuIdentity = useRef(0);
  const conversionPointWheelRemainder = useRef(0);
  const updateConversionPointMenu = useCallback((menu: ConversionPointMenu | null) => {
    if (conversionPointMenuRef.current?.identity !== menu?.identity) conversionPointWheelRemainder.current = 0;
    conversionPointMenuRef.current = menu;
    setConversionPointMenu(menu);
  }, []);
  const [overlapPopupViewport, setOverlapPopupViewport] = useState<HTMLDivElement | null>(null);
  const bindCanvasViewport = useCallback((viewport: HTMLDivElement | null) => {
    canvasFocusRef.current = viewport;
    setOverlapPopupViewport(viewport);
  }, [canvasFocusRef]);
  const [overlapCandidateSession, setOverlapCandidateSession] =
    useState<CanvasOverlapSessionState | null>(null);
  const [rectangleSelectionSession, setRectangleSelectionSession] =
    useState<CanvasRectangleSelectionSessionState | null>(null);
  const [hoverIdentityState, setHoverIdentityState] = useState<CanvasHoverIdentityState>(null);
  const overlapCandidateSessionRef = useRef<CanvasOverlapSessionState | null>(null);
  const confirmedDragOverlapRef = useRef<{
    elementId: ElementId;
    handleId?: string;
    pointOnly?: true;
    afterRelease?: true;
    /** A mixed popup keeps its original hit list for a subsequent short click. */
    mixedExplicitPoint?: true;
    /** Only an explicit OFF choice is consumed by a camera or Fills change. */
    hiddenExplicitPoint?: HiddenExplicitPointGrip;
    evaluation: EvaluationResult;
    sourceRevision: number;
    compiledDocumentRevision: number;
    scope?: string;
  } | null>(null);
  const [confirmedDragIdentity, setConfirmedDragIdentity] = useState<{ elementId: ElementId; handleId?: string; pointOnly?: true } | null>(null);
  const clearConfirmedDragOverlap = useCallback(() => {
    confirmedDragOverlapRef.current = null;
    setConfirmedDragIdentity(null);
  }, []);
  const canvasInvalidationInputsRef = useRef<CanvasClickPresentation>({
    evaluation: null,
    visibleElementIds: null,
    selectionEligibleElementIds: null,
    canvasViewport: null,
    viewportSize: null
  });
  const cancelOverlapSessionRef = useRef<() => boolean>(() => false);
  const hoverFrameRef = useRef<{cancel:()=>void} | null>(null);
  const hoverPointerRef = useRef<ScreenPoint | null>(null);
  const committedHoverAuthorityRef = useRef<object | null>(null);
  const overlapWheelDeltaRef = useRef(0);
  const {
    elements,
    canonicalElements: documentElements,
    compiledDocumentRevision,
    canvasTheme,
    moduleSemanticContext,
    canvasModuleMaterialization,
    selectedElementId,
    selectedElementIds,
    canvasViewport,
    showCanvasPointNames,
    showCanvasGeometryNames,
    showCanvasPoints,
    showCanvasDirectionArrows = false,
    showCanvasFills = true,
    showCanvasDraggableTargets = false,
    activePointPickTarget,
    activeNumericReferencePickTarget,
    activeLinePickTarget
  } = hostAdapter;
  const canvasGridSettings = normalizeCanvasGridSettings(
    hostAdapter.canvasGridSettings ?? DEFAULT_CANVAS_GRID_SETTINGS
  );
  const storePickModeSession = useCadUiStore((state) => state.activePickModeSession);
  const storePickCursor = useCadUiStore((state) => state.activePickCursor);
  const hostOwnsPickCandidates = hostAdapter.pickModeCandidates !== undefined;
  const pickModeSession = matchingPickModeSessionForTargets(
    hostOwnsPickCandidates
      ? hostAdapter.activePickModeSession
      : hostAdapter.activePickModeSession !== undefined
      ? hostAdapter.activePickModeSession
      : storePickModeSession,
    {
      point: activePointPickTarget,
      numericReference: activeNumericReferencePickTarget,
      line: activeLinePickTarget
    }
  );
  const isPointPickActive = pickModeSession?.kind === "point";
  const isNumericReferencePickActive = pickModeSession?.kind === "numeric-reference";
  const isLinePickActive = pickModeSession?.kind === "line";
  const isPickModeActive = Boolean(pickModeSession);
  const canvasModalMode = hostAdapter.canvasModalMode ?? (isPickModeActive ? "pick" : null);
  const isCoordinatePointCreationActive = canvasModalMode === "coordinate-point-creation";
  const activePickCursor = hostAdapter.activePickCursor !== undefined
    ? hostAdapter.activePickCursor
    : storePickCursor;
  const renderFixedCanvasChrome = hostAdapter.renderFixedCanvasChrome ?? true;
  const previewElementIds = useMemo(() => {
    const documentElementIds = new Set(documentElements.map((element) => element.id));
    return new Set(elements
      .filter((element) => !documentElementIds.has(element.id) && !hostAdapter.runtimeElementIds?.has(element.id))
      .map((element) => element.id));
  }, [documentElements, elements, hostAdapter.runtimeElementIds]);
  const sharedPickCandidates = useMemo(() => hostAdapter.pickModeCandidates ?? pickCandidates(documentElements, evaluation, {
    activePointPickTarget,
    activeNumericReferencePickTarget: null,
    activeLinePickTarget,
    pickModeDraft: pickModeSession?.draft,
    moduleSemanticContext
  }), [
    activeLinePickTarget,
    activePointPickTarget,
    documentElements,
    evaluation,
    hostAdapter.pickModeCandidates,
    moduleSemanticContext,
    pickModeSession?.draft
  ]);
  const numericPickCandidates = useMemo(() => pickCandidates(documentElements, evaluation, {
    activePointPickTarget: null,
    activeNumericReferencePickTarget,
    activeLinePickTarget: null,
    pickModeDraft: pickModeSession?.draft,
    moduleSemanticContext
  }), [
    activeNumericReferencePickTarget,
    documentElements,
    evaluation,
    moduleSemanticContext,
    pickModeSession?.draft
  ]);
  const numericPickExpressions = useMemo(() => new Map(
    numericPickCandidates.flatMap((candidate) => candidate.options.flatMap((option) =>
      option.kind === "numericReference"
        ? [[`${candidate.elementId}:${option.property}`, {
            expression: option.expression,
            candidateElementId: candidate.elementId
          }] as const]
        : []
    ))
  ), [numericPickCandidates]);
  const sharedLinePickRefKeys = useMemo(() => new Set(sharedPickCandidates.flatMap((candidate) =>
    candidate.options.flatMap((option) => option.kind === "line"
      ? [pickRefKey(pickRefForOption(candidate.elementId, option))]
      : [])
  )), [sharedPickCandidates]);
  const sharedLineSourceReferences = useMemo(() => new Map(sharedPickCandidates.flatMap((candidate) =>
    candidate.options.flatMap((option) => option.kind === "line" && option.sourceReference
      ? [[option.lineId, option.sourceReference] as const]
      : [])
  )), [sharedPickCandidates]);
  const sharedLineCandidateElementIds = useMemo(() => new Map(sharedPickCandidates.flatMap((candidate) =>
    candidate.options.flatMap((option) => option.kind === "line"
      ? [[option.lineId, candidate.elementId] as const]
      : [])
  )), [sharedPickCandidates]);
  const pointPickCandidates = hostAdapter.filterPointPickCandidates?.(sharedPickCandidates) ?? sharedPickCandidates;
  const hostOwnsPickCandidateAuthority = hostAdapter.pickModeCandidates !== undefined ||
    hostAdapter.filterPointPickCandidates !== undefined;
  const keyboardPickCandidates = isPointPickActive
    ? pointPickCandidates
    : isNumericReferencePickActive
      ? numericPickCandidates
      : sharedPickCandidates;
  const pickCandidateAuthority = hostOwnsPickCandidateAuthority ? keyboardPickCandidates : undefined;
  const clearPendingSpacePickApply = useCallback(() => {
    spaceInput.current.cancelTap();
  }, []);
  const dispatchSelectedPickCandidate = useCallback(() => {
    if (hostAdapter.dispatchCanvasPickCommand) {
      const selected = isPointPickActive
        ? selectedPickOption(pointPickCandidates, activePickCursor)
        : null;
      const selectedPointPickAction = selected?.option.kind === "point"
        ? {
            pickedPointAnchor: selected.option.anchor,
            pickedPointCandidateElementId: selected.candidate.elementId,
            ...(selected.option.sourceReference
              ? { pickedPointSourceReference: selected.option.sourceReference }
              : {})
          }
        : null;
      if (selectedPointPickAction) {
        return pickCandidateAuthority
          ? hostAdapter.dispatchCanvasPickCommand("applySelectedPickCandidate", selectedPointPickAction, pickCandidateAuthority)
          : hostAdapter.dispatchCanvasPickCommand("applySelectedPickCandidate", selectedPointPickAction);
      }
      return pickCandidateAuthority
        ? hostAdapter.dispatchCanvasPickCommand("applySelectedPickCandidate", undefined, pickCandidateAuthority)
        : hostAdapter.dispatchCanvasPickCommand("applySelectedPickCandidate");
    }
    return dispatchCommand("applySelectedPickCandidate");
  }, [activePickCursor, hostAdapter, isPointPickActive, pickCandidateAuthority, pointPickCandidates]);
  const applyPendingSpacePick = useCallback(() => {
    const pendingSession = spaceInput.current.takePending();
    if (!pendingSession || canvasFocusRef.current !== document.activeElement) return;
    if (panDragRef.current?.mode === "space-primary" || pickModeSession !== pendingSession) return;
    dispatchSelectedPickCandidate();
  }, [canvasFocusRef, dispatchSelectedPickCandidate, pickModeSession]);
  applyPendingSpacePickRef.current = applyPendingSpacePick;
  const selectionSubject = useCadUiStore(state => state.selectionSubject);
  const selectionContainsReadOnly = useCadUiStore(state => canvasSelectionContainsReadOnly(state));
  const selectedElementIdSet = useMemo(() => new Set(selectedElementIds), [selectedElementIds]);
  const staleHighlight = hostAdapter.staleReferenceCopy?.highlightedElementId ?? null;
  const generatedHighlight = hostAdapter.generatedSelection?.highlightedElementId ?? null;
  const generatedHighlights = hostAdapter.generatedSelection?.highlightedElementIds;
  const readOnlyHighlight = staleHighlight ?? generatedHighlight;
  const paintedSelection = useMemo(() => {
    if (staleHighlight !== null) return new Set([staleHighlight]);
    if (generatedHighlights?.length) return new Set([...selectedElementIdSet, ...generatedHighlights]);
    return generatedHighlight === null ? selectedElementIdSet : new Set([...selectedElementIdSet, generatedHighlight]);
  }, [selectedElementIdSet, staleHighlight, generatedHighlight, generatedHighlights]);
  const generatedHitEligibility = hostAdapter.generatedSelection?.eligible;
  const clickSelectionGesture = useRef<CanvasClickSelectionGesture | null>(null);
  const retireClickSelectionGesture = useCallback((pointerId?: number) => {
    const click = clickSelectionGesture.current;
    if (!click || (pointerId !== undefined && click.intent.pointerId !== pointerId)) return false;
    clickSelectionGesture.current = null;
    captureLedger.release(click.intent.pointerId);
    return true;
  }, [captureLedger]);
  const cancelReadonlyOverlapClick = useCallback(() => {
    if (clickSelectionGesture.current?.kind === "readonlyPointOverlap") return retireClickSelectionGesture();
    const origin = deferredBlankGestureRef.current?.readonlyOverlapOrigin;
    if (origin&&!origin.cancelled) {origin.cancelled=true;return !!origin.candidates;}
    return false;
  }, [retireClickSelectionGesture]);
  const selectStaleReference = hostAdapter.staleReferenceCopy?.onSelect;
  const staleReferenceClick = useRef<{
    pointerId: number; clientX: number; clientY: number; select: NonNullable<typeof selectStaleReference>
  } | null>(null);
  useLayoutEffect(() => {
    staleReferenceClick.current = null;
    if (!selectStaleReference) return;
    const clear = () => { staleReferenceClick.current = null; };
    window.addEventListener("blur", clear);
    return () => window.removeEventListener("blur", clear);
  }, [selectStaleReference]);
  const draftLinePickElementIds = useMemo(() => {
    const draftLineIds = new Set(pickModeSession?.draft.flatMap((entry) =>
      entry.kind === "line" ? [entry.lineId] : []
    ) ?? []);
    return new Set(sharedPickCandidates.flatMap((candidate) =>
      candidate.options.flatMap((option) => option.kind === "line" &&
        draftLineIds.has(candidate.referenceElementId ?? option.lineId)
        ? [option.lineId]
        : [])
    ));
  }, [pickModeSession?.draft, sharedPickCandidates]);
  const draftPointPickReferenceKeys = useMemo(
    () => new Set(pickModeSession?.draft.flatMap((entry) => entry.kind === "point" ? [entry.key] : []) ?? []),
    [pickModeSession?.draft]
  );
  const pickSelectedElementIdSet = useMemo(() => {
    const draftKeys = new Set(pickModeSession?.draft.map((entry) => entry.key) ?? []);
    const selected = new Set<ElementId>();
    const collect = (candidates: typeof sharedPickCandidates) => {
      for (const candidate of candidates) {
        for (const option of candidate.options) {
          if (option.kind === "point" && option.anchor.mode === "coordinate") continue;
          let key: string;
          try {
            key = pickRefKey(pickRefForOption(candidate.elementId, option));
          } catch {
            continue;
          }
          if (!draftKeys.has(key)) continue;
          if (option.kind === "point") {
            if (option.anchor.mode === "reference") selected.add(option.anchor.pointId);
            else if (option.anchor.mode === "derived") selected.add(option.anchor.elementId);
          } else if (option.kind === "line") {
            selected.add(option.lineId);
          } else if (option.kind === "numericReference") {
            selected.add(candidate.elementId);
          }
        }
      }
    };
    collect(sharedPickCandidates);
    collect(numericPickCandidates);
    return selected;
  }, [numericPickCandidates, pickModeSession?.draft, sharedPickCandidates]);
  const [imageRenderVersion, scheduleImageRender] = useReducer((version: number) => version + 1, 0);
  const activeProvenPointDrag = showCanvasDraggableTargets && isPointDragging && !canvasModalMode
    ? pointDragRef.current : null;
  const activeDragDocument = activeProvenPointDrag ? hostAdapter.getCurrentCanonicalDocument() : null;
  const activeAdmittedPointId = activeProvenPointDrag &&
    activeDragDocument?.sourceRevision === activeProvenPointDrag.sourceRevision &&
    activeDragDocument.sourceText === activeProvenPointDrag.sourceText ? activeProvenPointDrag.elementId : undefined;
  const {
    lines,
    arcs,
    curves,
    offsetLines,
    joinedPaths,
    polylines,
    points,
    visibleElementIds,
    selectionEligibleElementIds: geometrySelectionEligibleIds,
    overlayLines,
    overlayPoints,
    overlayArcs,
    overlayCurves,
    overlayOffsetLines,
    overlayJoinedPaths,
    overlayPolylines,
    overlayImages,
    overlayTexts,
    overlayIdentityCandidates: computedOverlayIdentityCandidates,
    overlayPointPickCandidates,
    overlayNumericReferenceCandidates,
    selectedBezierEditingHelper,
    selectedExtractEditingHelper,
    selectedBezierHandles,
    draggablePointIds,
    draggableHandleIds
  } = useCanvasOverlayData({
    compiledDocument: hostAdapter.compiledDocument,
    evaluation,
    elements,
    selectedElementId: selectionContainsReadOnly ? null : selectedElementId,
    pointPickCandidates: isPointPickActive ? pointPickCandidates : [],
    excludedInteractionElementIds: previewElementIds,
    viewportSize,
    canvasViewport,
    canvasLayerPresentation: hostAdapter.canvasLayerPresentation,
    moduleMaterialization: canvasModuleMaterialization ?? moduleSemanticContext.moduleMaterialization,
    showCanvasPoints,
    activeAdmittedPointId,
    relativePathStationIds:showCanvasDraggableTargets&&!isPointDragging&&!isBezierHandleDragging?hostAdapter.relativePathStationIds:undefined,
    // The active gesture uses its admitted snapshot. Do not rebuild the
    // operation menu while transient preview geometry tracks pointer motion.
    draggableSourceProof: showCanvasDraggableTargets && !canvasModalMode && !selectStaleReference &&
      !isPointDragging && !isBezierHandleDragging &&
      evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision) ? hostAdapter.draggableSourceProof : undefined,
    resolveImageSourceUrl: retainedImageSourceUrl ?? hostAdapter.resolveImageSourceUrl
  });
  // Hypothetical candidate arrays are only visual. The original hook above
  // remains the sole owner of selection, hit testing, Pick and Reveal.
  const lockedCandidateEvaluation = lockedBezierDrawing?.evaluation ?? null;
  const lockedOverlay = useCanvasOverlayData({
    evaluation: lockedCandidateEvaluation ?? EMPTY_LOCKED_BEZIER_EVALUATION,
    elements: lockedCandidateEvaluation ? elements : EMPTY_LOCKED_BEZIER_ELEMENTS,
    selectedElementId: lockedCandidateEvaluation ? selectedElementId : null,
    pointPickCandidates: EMPTY_LOCKED_BEZIER_PICK,
    viewportSize, canvasViewport, canvasLayerPresentation: hostAdapter.canvasLayerPresentation,
    moduleMaterialization: canvasModuleMaterialization ?? moduleSemanticContext.moduleMaterialization,
    showCanvasPoints, resolveImageSourceUrl: retainedImageSourceUrl ?? hostAdapter.resolveImageSourceUrl
  });
  const paintEvaluation = lockedCandidateEvaluation ?? evaluation;
  const paintVisibleElementIds = lockedCandidateEvaluation ? lockedOverlay.visibleElementIds : visibleElementIds;
  // The eligible owners belong to the current rendered frame, not to the
  // viewport or provisional selection used to display the overlap menu.
  const currentMirrorFrame = evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision) &&
    evaluationState?.status !== "failed" && evaluationState?.status !== "evaluating";
  const mirrorNavigationGroups = useMemo(() => {
    const groupsByOwner = new Map<ElementId, {
      name: string; groups: ReturnType<typeof visibleMirrorCopyPreviewGroups>
    }>();
    if (!currentMirrorFrame || !evaluation.mirrorCopyPreviews?.size) return groupsByOwner;
    const owners = new Map(elements.map(owner => [owner.id, owner]));
    for (const id of evaluation.mirrorCopyPreviews.keys()) {
      const owner = owners.get(id);
      if (!owner || previewElementIds.has(id) ||
          (hostAdapter.runtimeElementIds?.has(id) && !hostAdapter.directExternalMirrorNavigationIds?.has(id))) continue;
      const groups = navigableMirrorCopyPreviewGroups(owner, evaluation, visibleElementIds);
      if (groups.length) groupsByOwner.set(id, { name: owner.name, groups });
    }
    return groupsByOwner;
  }, [currentMirrorFrame, elements, evaluation, hostAdapter.directExternalMirrorNavigationIds,
    hostAdapter.runtimeElementIds, previewElementIds, visibleElementIds]);
  // These are navigation hit paths, never computed geometry or Pick inputs.
  const mirrorNavigation = useMemo(() => {
    const paths: NonNullable<Parameters<typeof hitTestCanvasGeometryFrame>[0]["mirrorPreviewLines"]>[number][] = [];
    const identities = new Map<ElementId, CanvasIdentityCandidate>();
    const selectionPaths: MirrorCopySelectionPath[] = [];
    for (const [id, { name, groups }] of mirrorNavigationGroups) {
      const screenPaths = groups.flatMap(group => group.segments.map(segment => {
        const points = samplePathSegmentScreenPoints(segment,
          point => worldToScreen(point, viewportSize, canvasViewport));
        if (points.length > 1) selectionPaths.push({ ownerId: id, points, widthPx: group.stroke.widthPx });
        return points;
      }));
      const first = screenPaths[0]?.[0];
      if (!first) continue;
      paths.push({ elementId: id, name, paths: screenPaths });
      identities.set(id, { elementId: id, kind: "line", name, representativeScreen: first });
    }
    return { paths, identities, selectionPaths };
  }, [canvasViewport, mirrorNavigationGroups, viewportSize]);
  const selectionEligibleElementIds = useMemo(() => mirrorNavigationGroups.size
    ? new Set([...geometrySelectionEligibleIds, ...mirrorNavigationGroups.keys()])
    : geometrySelectionEligibleIds, [geometrySelectionEligibleIds, mirrorNavigationGroups]);
  const canvasReadOnlyIds = useMemo(() => mirrorNavigationGroups.size
    ? new Set([...(hostAdapter.runtimeElementIds ?? []), ...mirrorNavigationGroups.keys()])
    : hostAdapter.runtimeElementIds, [hostAdapter.runtimeElementIds, mirrorNavigationGroups]);
  const mirrorCopyPreviewLabels = useMemo<MirrorCopyPreviewLabel[]>(() => {
    if (!showCanvasGeometryNames) return [];
    const elementById = new Map(elements.map((element) => [element.id, element]));
    const labels: MirrorCopyPreviewLabel[] = [];
    for (const [ownerId, preview] of evaluation.mirrorCopyPreviews ?? []) {
      const owner = elementById.get(ownerId);
      if (!owner?.name?.trim()) continue;
      const firstSegment = visibleMirrorCopyPreviewGroups(ownerId, preview, visibleElementIds)[0]?.segments[0];
      if (!firstSegment) continue;
      labels.push({
        ownerId,
        name: owner.name,
        anchor: worldToScreen(firstSegment.start, viewportSize, canvasViewport)
      });
    }
    return labels;
  }, [
    canvasViewport,
    elements,
    evaluation.mirrorCopyPreviews,
    showCanvasGeometryNames,
    visibleElementIds,
    viewportSize
  ]);
  const releaseVisible = Boolean(releasedDrag && !canvasModalMode &&
    releasedDrag.action.baseEvaluation === evaluation && canRenderReleasedDrag?.(releasedDrag.receipt));
  // When the markers are off, prove only the explicitly chosen point.
  // Do not build or expose the marker/handle sets for the rest of the Canvas.
  const overlapPointSourceProof = hostAdapter.pointOverlapDragSourceProof;
  const overlapMixedPolarConstraintFor = hostAdapter.mixedPolarDragFor;
  const canGripHiddenExplicitPoint = useCallback((elementId: ElementId) => {
    const proof = overlapPointSourceProof;
    if (!proof || canvasModalMode || selectStaleReference || previewElementIds.has(elementId) ||
        !evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision)) return false;
    const element = elements.find(item => item.id === elementId);
    if (!element || evaluation.computedGeometry.get(elementId)?.kind !== "point") return false;
    if (element.type === "freePoint") return proof(element, ["x", "y"]);
    // Use the same exact mixed-polar authority as the normal draggable
    // marker and commit. An explicit overlap grip must not silently fall
    // back to another drawable simply because the general markers are off.
    return element.type === "polarOffsetPoint" && Boolean(overlapMixedPolarConstraintFor?.(element)) &&
      proof(element, ["angleDeg", "distance"]);
  }, [canvasModalMode, compiledDocumentRevision, elements, evaluation, evaluationState, overlapPointSourceProof,
    overlapMixedPolarConstraintFor, previewElementIds, selectStaleReference]);

  const hiddenGripPresentationIsCurrent = useCallback((grip: HiddenExplicitPointGrip) =>
    !showCanvasDraggableTargets && grip.panX === canvasViewport.panX && grip.panY === canvasViewport.panY &&
    grip.zoom === canvasViewport.zoom && grip.showCanvasFills === showCanvasFills &&
    grip.viewportSize.width === viewportSize.width && grip.viewportSize.height === viewportSize.height,
  [canvasViewport, showCanvasDraggableTargets, showCanvasFills, viewportSize]);

  const hiddenExplicitPointIsCurrent = useCallback((retention: HiddenPointGripRetention, elementId: ElementId, waitForWritableProof = false) => {
    const selection = hostAdapter.getCanvasSelectionSnapshot();
    return retention.scope === hostAdapter.selectionSessionScope && hiddenGripPresentationIsCurrent(retention.hiddenExplicitPoint) &&
      selection.selectedElementId === elementId && selection.selectedElementIds.length === 1 &&
      selection.selectedElementIds[0] === elementId && !selection.generatedSelection &&
      selectionEligibleElementIds.has(elementId) && !canvasReadOnlyIds?.has(elementId) &&
      (waitForWritableProof || canGripHiddenExplicitPoint(elementId));
  }, [canGripHiddenExplicitPoint, canvasReadOnlyIds, hiddenGripPresentationIsCurrent, hostAdapter, selectionEligibleElementIds]);

  // Give the exact selected point one more grip after the Host verified
  // its write. Do not restore a selection that the user has changed.
  useLayoutEffect(() => {
    const pending = pendingPointGrip.current;
    if (!pending) return;
    const hidden = pending.retention === "marker" ? undefined : pending.retention;
    if (canvasModalMode || selectStaleReference ||
        (hidden ? hidden.scope !== hostAdapter.selectionSessionScope || !hiddenGripPresentationIsCurrent(hidden.hiddenExplicitPoint)
          : !showCanvasDraggableTargets)) {
      pendingPointGrip.current = null;
      return;
    }
    const formalId = formalReleasedPoint?.(pending.receipt, pending.elementId);
    const selection = hostAdapter.getCanvasSelectionSnapshot();
    // During the accepted edit's rebind selection may briefly be empty. A
    // different explicit selection (or a new multi-selection) is not a rebind
    // of the original point: retire the permission even before the formal frame.
    if (hidden && (selection.selectedElementIds.length > 1 || selection.generatedSelection ||
        (selection.selectedElementId !== null && selection.selectedElementId !== pending.elementId &&
          selection.selectedElementId !== formalId))) {
      pendingPointGrip.current = null;
      return;
    }
    if (!formalId) {
      if (!canRenderReleasedDrag?.(pending.receipt)) pendingPointGrip.current = null;
      return;
    }
    if (formalId !== selection.selectedElementId) {
      pendingPointGrip.current = null;
      return;
    }
    if (hidden ? !hiddenExplicitPointIsCurrent(hidden, formalId)
      : !selectionEligibleElementIds.has(formalId) || canvasReadOnlyIds?.has(formalId) || !draggablePointIds?.has(formalId)) {
      pendingPointGrip.current = null;
      return;
    }
    pendingPointGrip.current = null;
    const document = hostAdapter.getCurrentCanonicalDocument();
    confirmedDragOverlapRef.current = {
      elementId: formalId,
      pointOnly: true,
      afterRelease: true,
      ...(hidden ? { hiddenExplicitPoint: hidden.hiddenExplicitPoint } : {}),
      evaluation,
      sourceRevision: document.sourceRevision,
      compiledDocumentRevision: document.compiledDocumentRevision,
      scope: hostAdapter.selectionSessionScope
    };
    if (!hidden) setConfirmedDragIdentity({ elementId: formalId, pointOnly: true });
  }, [canRenderReleasedDrag, canvasModalMode, canvasReadOnlyIds, draggablePointIds, evaluation,
    formalReleasedPoint, hiddenExplicitPointIsCurrent, hiddenGripPresentationIsCurrent, hostAdapter,
    selectStaleReference, selectionEligibleElementIds, showCanvasDraggableTargets]);

  const visualDragAction = activeVisualDrag ?? (releaseVisible ? releasedDrag?.action ?? null : null);
  const pairedObservedAction=onPairedDragPaint?visualDragAction:null;
  const discardReleasedDrag = useCallback(() => {
    if (!releasedDrag) return;
    onDiscardReleasedDrag?.(releasedDrag.receipt);
    setReleasedDrag(null);
  }, [onDiscardReleasedDrag, releasedDrag]);
  useLayoutEffect(() => {
    if (!releaseVisible) discardReleasedDrag();
  }, [discardReleasedDrag, releaseVisible]);

  const projectedDrawing = useMemo(
    () => projectDragDrawing(visualDragAction, { points, lines, curves }),
    [visualDragAction, curves, lines, points]
  );
  const labelPreviewAction = visualDragAction && isVisualBezierDrag(visualDragAction) ? visualDragAction : null;
  const labelPreview = labelPreviewAction?.labelPreview;
  const labelPreviewDocument = labelPreview ? hostAdapter.getCurrentCanonicalDocument() : undefined;
  const labelPreviewCurrent = Boolean(labelPreview && labelPreviewAction && labelPreviewDocument &&
    (releaseVisible || labelPreview.formalTexts === overlayTexts) && labelPreviewAction.baseEvaluation === evaluation &&
    !hostAdapter.runtimeElementIds?.has(labelPreviewAction.elementId) &&
    (releaseVisible || (!canvasModalMode && labelPreview.compiled === hostAdapter.compiledDocument &&
    labelPreviewDocument.elements === labelPreview.origin.baseElements &&
    labelPreviewDocument.sourceRevision === labelPreview.origin.sourceRevision &&
    labelPreviewDocument.sourceText === labelPreview.origin.sourceText &&
    labelPreviewDocument.compiledDocumentRevision === labelPreview.origin.compiledDocumentRevision &&
    evaluationStateIsCurrentFor(evaluationState, labelPreviewDocument.compiledDocumentRevision) &&
    (!evaluationState || (evaluationState.evaluation === evaluation &&
      evaluationState.evaluationRequestRevision === labelPreview.evaluationRequestRevision &&
      (evaluationState.status === "ready" || evaluationState.status === "idle"))))));
  useLayoutEffect(() => {
    if (!labelPreview || labelPreviewCurrent) return;
    // Do not resurrect an old plan when a stale or hidden frame reappears.
    const drag = bezierHandleDragRef.current;
    if (drag && drag.labelPreview === labelPreview) drag.labelPreview = undefined;
    setVisualDragAction(action => action && "bezierHandleRole" in action && action.labelPreview === labelPreview
      ? { ...action, labelPreview: undefined }
      : action);
  }, [labelPreview, labelPreviewCurrent]);
  const resolvedLabelFont = useLocalLabelFont(paintEvaluation.labelPresentation?.face);
  const nativeLabelFontRequired = import.meta.env.VITE_EVALUATION_ENGINE === "rust";
  const labelFontReady = !paintEvaluation.labelPresentation ? !nativeLabelFontRequired : resolvedLabelFont?.ready === true;
  const labelFontFamily = resolvedLabelFont?.ready ? resolvedLabelFont.family : undefined;
  const visibleLabelTexts = [...paintEvaluation.computedGeometry.values()].filter(text =>
    text.kind === "text" && paintVisibleElementIds.has(text.elementId));
  // Geometry may already be current while the admitted local face is still
  // loading in the Webview. The terminal current-frame receipt must describe
  // the label paint too, or an explicitly unsupported presentation.
  const labelFontLoading = Boolean(paintEvaluation.labelPresentation?.face && !resolvedLabelFont &&
    visibleLabelTexts.some(text => text.kind === "text" && labelReceiptForText(paintEvaluation.labelPresentation, text.text)));
  const labelFontUnavailable = paintEvaluation.labelPresentation ? resolvedLabelFont?.error === true ||
    !paintEvaluation.labelPresentation.face || visibleLabelTexts.some(text => text.kind === "text" &&
      !labelReceiptForText(paintEvaluation.labelPresentation, text.text)) : nativeLabelFontRequired;
  const labelProjection = useMemo(() => {
    const projected = projectedDrawing && "drawnBezier" in projectedDrawing ? projectedDrawing.drawnBezier : null;
    if (!labelFontReady) return { texts: [], unsupported: false };
    if (!labelPreview || !labelPreviewCurrent || !projected) return { texts: overlayTexts, unsupported: false };
    const labels = renderBezierDragLabels(labelPreview.plan, projected);
    let unsupported = false;
    const texts = overlayTexts.flatMap(label => {
      // A resize/viewport change rebuilds screen wrappers, not the computed
      // text itself. Only substitute the exact texts proven at drag admission.
      const text = labelPreview.provenTexts.has(label.text) ? labels.get(label.text.elementId) : undefined;
      if (text === undefined) return [label];
      const labelReceipt = labelReceiptForNumericProjection(evaluation.labelPresentation, label.text.text, text);
      if (evaluation.labelPresentation && !labelReceipt) { unsupported = true; return []; }
      return [{ ...label, labelReceipt, text: { ...label.text, text } }];
    });
    return { texts, unsupported };
  }, [labelPreview, labelPreviewCurrent, overlayTexts, projectedDrawing, labelFontReady, evaluation.labelPresentation]);
  const displayOverlayTexts = useMemo(() => lockedCandidateEvaluation ? (labelFontReady ? lockedOverlay.overlayTexts : []) : labelProjection.texts,
    [lockedCandidateEvaluation, labelFontReady, lockedOverlay.overlayTexts, labelProjection.texts]);
  const displayBezierHandles = useMemo(() => {
    if (lockedCandidateEvaluation) return lockedOverlay.selectedBezierHandles;
    const curve = projectedDrawing?.authored;
    if (!curve) return selectedBezierHandles;
    return selectedBezierHandles.map((handle) => {
      if (handle.curveId !== curve.elementId) return handle;
      const segment = curveSegmentForDrag(curve, handle.role, handle.intermediatePointId);
      if (!segment) return handle;
      const outgoing = handle.role === "start" || handle.role === "intermediateOutgoing";
      return { ...handle, control: worldToScreen(
        outgoing ? segment.control1 : segment.control2, viewportSize, canvasViewport
      ) };
    });
  }, [canvasViewport, projectedDrawing, selectedBezierHandles, viewportSize, lockedCandidateEvaluation, lockedOverlay.selectedBezierHandles]);
  const displayBezierEditingHelper = useMemo(() => {
    if (lockedCandidateEvaluation) return lockedOverlay.selectedBezierEditingHelper;
    const curve = projectedDrawing?.authored;
    if (!curve || selectedBezierEditingHelper?.curve.elementId !== curve.elementId) return selectedBezierEditingHelper;
    return { curve, points: sampleBezierCurveScreenPoints(curve, (point) => worldToScreen(point, viewportSize, canvasViewport)) };
  }, [canvasViewport, projectedDrawing, selectedBezierEditingHelper, viewportSize, lockedCandidateEvaluation, lockedOverlay.selectedBezierEditingHelper]);
  const displayOverlayPoints = useMemo(() => {
    if (lockedCandidateEvaluation) return lockedOverlay.overlayPoints;
    if (!projectedDrawing || !visualDragAction || "bezierHandleRole" in visualDragAction) return overlayPoints;
    const movedPoint = projectedDrawing.points.find((point) => point.elementId === visualDragAction.elementId);
    return movedPoint ? overlayPoints.map((entry) => entry.point.elementId === movedPoint.elementId
      ? { point: movedPoint, screen: worldToScreen(movedPoint, viewportSize, canvasViewport) }
      : entry
    ) : overlayPoints;
  }, [canvasViewport, overlayPoints, projectedDrawing, viewportSize, visualDragAction, lockedCandidateEvaluation, lockedOverlay.overlayPoints]);
  const moduleInstanceSelectionFrames = useMemo(() => moduleInstanceSelectionFrameOverlays({
    selectedElementIds:selectedElementIds.filter(id=>!hostAdapter.temporaryInstanceRevealFrameIds?.has(id)),
    elements,
    evaluation,
    moduleMaterialization: canvasModuleMaterialization ?? moduleSemanticContext.moduleMaterialization,
    canvasLayerPresentation: hostAdapter.canvasLayerPresentation,showCanvasPoints,
    viewportSize,
    canvasViewport
  }), [
    canvasViewport,
    elements,
    evaluation,
    hostAdapter.canvasLayerPresentation,
    hostAdapter.temporaryInstanceRevealFrameIds,
    showCanvasPoints,canvasModuleMaterialization,
    moduleSemanticContext.moduleMaterialization,
    selectedElementIds,
    viewportSize,
  ]);
  const interactiveOverlayLines = useMemo(
    () => overlayLines.filter(({ line }) =>
      !previewElementIds.has(line.elementId) && selectionEligibleElementIds.has(line.elementId)
    ),
    [overlayLines, previewElementIds, selectionEligibleElementIds]
  );
  const interactiveOverlayPoints = useMemo(
    () => overlayPoints.filter(({ point }) =>
      !previewElementIds.has(point.elementId) && selectionEligibleElementIds.has(point.elementId)
    ),
    [overlayPoints, previewElementIds, selectionEligibleElementIds]
  );
  const interactiveOverlayArcs = useMemo(
    () => overlayArcs.filter(({ arc }) =>
      !previewElementIds.has(arc.elementId) && selectionEligibleElementIds.has(arc.elementId)
    ),
    [overlayArcs, previewElementIds, selectionEligibleElementIds]
  );
  const interactiveOverlayCurves = useMemo(
    () => overlayCurves.filter(({ curve }) =>
      !previewElementIds.has(curve.elementId) && selectionEligibleElementIds.has(curve.elementId)
    ),
    [overlayCurves, previewElementIds, selectionEligibleElementIds]
  );
  const interactiveOverlayOffsetLines = useMemo(
    () => overlayOffsetLines.filter(({ line }) =>
      !previewElementIds.has(line.elementId) && selectionEligibleElementIds.has(line.elementId)
    ),
    [overlayOffsetLines, previewElementIds, selectionEligibleElementIds]
  );
  const interactiveOverlayJoinedPaths = useMemo(
    () => overlayJoinedPaths.filter(({ line }) =>
      !previewElementIds.has(line.elementId) && selectionEligibleElementIds.has(line.elementId)
    ),
    [overlayJoinedPaths, previewElementIds, selectionEligibleElementIds]
  );
  const interactiveOverlayPolylines = useMemo(
    () => overlayPolylines.filter(({ polyline }) =>
      !previewElementIds.has(polyline.elementId) && selectionEligibleElementIds.has(polyline.elementId)
    ),
    [overlayPolylines, previewElementIds, selectionEligibleElementIds]
  );
  const interactiveOverlayImages = useMemo(
    () => overlayImages.filter(({ image }) =>
      !previewElementIds.has(image.elementId) && selectionEligibleElementIds.has(image.elementId)
    ),
    [overlayImages, previewElementIds, selectionEligibleElementIds]
  );
  const interactiveOverlayTexts = useMemo(
    () => overlayTexts.filter(({ text }) =>
      !previewElementIds.has(text.elementId) && selectionEligibleElementIds.has(text.elementId)
    ),
    [overlayTexts, previewElementIds, selectionEligibleElementIds]
  );
  const generatedAndAuthoredHitOverlays = useMemo(() => {
    if (!generatedHitEligibility?.size) return null;
    const selectable = (id: ElementId) => !previewElementIds.has(id) &&
      (selectionEligibleElementIds.has(id) || generatedHitEligibility.has(id));
    return {
      lines: overlayLines.filter(({ line }) => selectable(line.elementId)),
      arcs: overlayArcs.filter(({ arc }) => selectable(arc.elementId)),
      curves: overlayCurves.filter(({ curve }) => selectable(curve.elementId)),
      offsetLines: overlayOffsetLines.filter(({ line }) => selectable(line.elementId)),
      joinedPaths: overlayJoinedPaths.filter(({ line }) => selectable(line.elementId)),
      polylines: overlayPolylines.filter(({ polyline }) => selectable(polyline.elementId)),
      images: overlayImages.filter(({ image }) => selectable(image.elementId)),
      texts: overlayTexts.filter(({ text }) => selectable(text.elementId)),
      points: overlayPoints.filter(({ point }) => selectable(point.elementId))
    };
  }, [generatedHitEligibility, overlayArcs, overlayCurves, overlayImages, overlayJoinedPaths, overlayLines,
    overlayOffsetLines, overlayPoints, overlayPolylines, overlayTexts, previewElementIds, selectionEligibleElementIds]);
  const commitRectangleSelectionAt = useCallback((
    start: ScreenPoint,
    end: ScreenPoint,
    updateMode: CanvasRectangleSelectionUpdateMode
  ) => {
    const membershipMode: CanvasRectangleMembershipMode = end.x >= start.x ? "window" : "crossing";
    const memberIds = canvasRectangleMemberIds({
      rectangle: screenSelectionRectangleBetween(start, end),
      mode: membershipMode,
      lines: generatedAndAuthoredHitOverlays?.lines ?? interactiveOverlayLines,
      arcs: generatedAndAuthoredHitOverlays?.arcs ?? interactiveOverlayArcs,
      curves: generatedAndAuthoredHitOverlays?.curves ?? interactiveOverlayCurves,
      offsetLines: generatedAndAuthoredHitOverlays?.offsetLines ?? interactiveOverlayOffsetLines,
      joinedPaths: generatedAndAuthoredHitOverlays?.joinedPaths ?? interactiveOverlayJoinedPaths,
      polylines: generatedAndAuthoredHitOverlays?.polylines ?? interactiveOverlayPolylines,
      images: generatedAndAuthoredHitOverlays?.images ?? interactiveOverlayImages,
      texts: generatedAndAuthoredHitOverlays?.texts ?? interactiveOverlayTexts,
      points: generatedAndAuthoredHitOverlays?.points ?? interactiveOverlayPoints
    });
    hostAdapter.commitCanvasRectangleSelection(memberIds, updateMode);
  }, [
    generatedAndAuthoredHitOverlays,
    hostAdapter,
    interactiveOverlayArcs,
    interactiveOverlayCurves,
    interactiveOverlayJoinedPaths,
    interactiveOverlayImages,
    interactiveOverlayLines,
    interactiveOverlayOffsetLines,
    interactiveOverlayPoints,
    interactiveOverlayPolylines,
    interactiveOverlayTexts
  ]);
  const generatedDisplayNames = hostAdapter.generatedSelection?.displayNames;
  const displayIdentityName = useCallback((candidate: CanvasIdentityCandidate) => {
    const name = generatedDisplayNames?.get(candidate.elementId);
    const template = generatedHitEligibility?.get(candidate.elementId)?.templateElementId;
    const ownerPath = hostAdapter.identityOwnerPaths?.get(template ?? candidate.elementId);
    const ownerCaptions=hostAdapter.identityOwnerCaptions?.get(template??candidate.elementId);
    return name===undefined&&ownerPath===undefined&&ownerCaptions===undefined?candidate:{
      ...candidate,...(name!==undefined?{name}:{}),...(ownerPath!==undefined?{ownerPath}:{}),
      ...(ownerCaptions!==undefined?{ownerCaptions}:{})
    };
  },[generatedDisplayNames,generatedHitEligibility,hostAdapter.identityOwnerPaths,hostAdapter.identityOwnerCaptions]);
  const interactiveOverlayIdentityCandidates = useMemo(
    () => computedOverlayIdentityCandidates.filter(({ elementId }) =>
      !previewElementIds.has(elementId) && selectionEligibleElementIds.has(elementId)
    ),
    [computedOverlayIdentityCandidates, previewElementIds, selectionEligibleElementIds]
  );
  // Generated points use current read-only hit proof for labels, not authored selection eligibility.
  const displayOverlayIdentityCandidates = useMemo(
    () => {
      const authoredElementIds = new Set(elements.map(({ id }) => id));
      return computedOverlayIdentityCandidates.filter(({ elementId, kind }) =>
        !previewElementIds.has(elementId) && (
          selectionEligibleElementIds.has(elementId) ||
          (!authoredElementIds.has(elementId) &&
            (kind !== "point" || generatedHitEligibility?.has(elementId)))
        )
      ).map(displayIdentityName);
    },
    [computedOverlayIdentityCandidates, displayIdentityName, elements, generatedHitEligibility, previewElementIds, selectionEligibleElementIds]
  );
  const interactiveOverlayIdentityCandidatesById = useMemo(
    () => new Map(interactiveOverlayIdentityCandidates.map((candidate) => [candidate.elementId, candidate])),
    [interactiveOverlayIdentityCandidates]
  );
  const hoveredElementIds = useMemo(
    () => new Set(hoverIdentityState?.candidates.map((candidate) => candidate.elementId) ?? []),
    [hoverIdentityState]
  );
  const hoverRepresentativeElementId = hoverIdentityState?.candidates.length === 1
    ? hoverIdentityState.candidates[0]?.elementId ?? null
    : null;
  const primaryIdentityLabelId = hostAdapter.generatedSelection?.highlightedElementId ?? selectedElementId;
  const hoverIdentityCandidatePopup = useMemo(() => {
    const popup = hoverPopupFor(hoverIdentityState, primaryIdentityLabelId, showCanvasPointNames, showCanvasGeometryNames);
    return popup && { ...popup, candidates: popup.candidates.map(displayIdentityName) };
  }, [displayIdentityName, hoverIdentityState, primaryIdentityLabelId, showCanvasGeometryNames, showCanvasPointNames]);
  const displayedOverlapCandidateSession = useMemo(() =>
    overlapCandidateSession && (generatedDisplayNames?.size || hostAdapter.identityOwnerPaths?.size || hostAdapter.identityOwnerCaptions?.size)
      ? { ...overlapCandidateSession, candidates: overlapCandidateSession.candidates.map(displayIdentityName) }
      : overlapCandidateSession,
  [displayIdentityName, generatedDisplayNames, hostAdapter.identityOwnerPaths,hostAdapter.identityOwnerCaptions, overlapCandidateSession]);
  const canvasFills = useMemo(() => projectCanvasFills(evaluation), [evaluation]);
  const canvasPaintOrder = useMemo(() => canvasAuthoredPaintOrder(elements, evaluation), [elements, evaluation]);
  const paintFills = useMemo(() => lockedCandidateEvaluation ? projectCanvasFills(lockedCandidateEvaluation) : canvasFills, [lockedCandidateEvaluation,canvasFills]);
  const paintOrder = useMemo(() => lockedCandidateEvaluation ? canvasAuthoredPaintOrder(elements,lockedCandidateEvaluation) : canvasPaintOrder, [lockedCandidateEvaluation,elements,canvasPaintOrder]);
  const isFilledInterior = useMemo(() => canvasFillInteriorHitTest(
    canvasFills, viewportSize, canvasViewport, () => canvasRef.current?.getContext("2d") ?? null
  ), [canvasFills, viewportSize, canvasViewport]);
  // Invalidate the receipt as the committed UI frame changes, before the
  // passive canvas draw replaces the pixels.
  const fillFrameKey = useMemo(() => ({
    canvasViewport, viewportSize, canvasFills, canvasPaintOrder, visibleElementIds, evaluationState,
    compiledDocumentRevision, showCanvasFills, projectedDrawing, lockedBezierDrawing
  }), [
    canvasViewport, viewportSize, canvasFills, canvasPaintOrder, visibleElementIds, evaluationState,
    compiledDocumentRevision, showCanvasFills, projectedDrawing, lockedBezierDrawing
  ]);
  const { zoom: fillZoom, panX: fillPanX, panY: fillPanY } = canvasViewport;
  const { width: fillWidth, height: fillHeight } = viewportSize;
  // A semantically identical redraw may renew the receipt, but a change of
  // Source/Graph revision, Fill state or CSS viewport retires old gestures.
  const fillDrawMayAuthorize = showCanvasFills && !projectedDrawing && !lockedBezierDrawing &&
    evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision);
  const fillGestureScope = useMemo(() => ({
    compiledDocumentRevision, fillDrawMayAuthorize, fillZoom, fillPanX, fillPanY, fillWidth, fillHeight
  }), [compiledDocumentRevision, fillDrawMayAuthorize, fillZoom, fillPanX, fillPanY, fillWidth, fillHeight]);
  const paintedFillReceipt = useRef<{
    key: object;
    scope: object;
    ranks: ReadonlyMap<ElementId, number>;
  } | null>(null);
  const committedFillFrame = useRef<{ key: typeof fillFrameKey; scope: object } | null>(null);
  useLayoutEffect(() => {
    committedFillFrame.current = { key: fillFrameKey, scope: fillGestureScope };
    return () => { committedFillFrame.current = null; };
  }, [fillFrameKey, fillGestureScope]);
  const paintedFillHit = useCallback<NonNullable<CanvasHostOverlayLayout["paintedFillHit"]>>((geometry, screen) => {
    const receipt = paintedFillReceipt.current;
    if (receipt?.key !== fillFrameKey) return undefined;
    const rank = receipt.ranks.get(geometry.elementId);
    const fill = canvasFills.get(geometry.elementId);
    if (rank === undefined || !fill || !sameCanvasFillPath(fill.geometry, geometry) ||
        !isFilledInterior(geometry.elementId, screen)) return undefined;
    const scope = receipt.scope;
    return { rank, isCurrent: () => {
      const live = committedFillFrame.current;
      const painted = paintedFillReceipt.current;
      if (live?.scope !== scope || painted?.scope !== scope || live.key.projectedDrawing ||
          !evaluationStateIsCurrentFor(live.key.evaluationState, live.key.compiledDocumentRevision) ||
          !live.key.visibleElementIds.has(geometry.elementId) || !painted.ranks.has(geometry.elementId)) return false;
      const currentFill = live.key.canvasFills.get(geometry.elementId);
      // The original Path2D hit still proves containment: the CSS viewport and
      // exact traced contour must be unchanged. A redraw needs no second hit.
      return Boolean(currentFill && sameCanvasFillPath(currentFill.geometry, geometry));
    } };
  }, [fillFrameKey, canvasFills, isFilledInterior]);
  const hitFrameAt = useCallback((screen: ScreenPoint, includeGenerated = false, includeFilledInterior = false, includeNavigation = false) => hitTestCanvasGeometryFrame({
    screen,
    ...(!canvasModalMode ? { paintRank: canvasPaintOrder.rankById } : {}),
    ...(includeNavigation && !canvasModalMode ? { mirrorPreviewLines: mirrorNavigation.paths } : {}),
    ...(includeFilledInterior && showCanvasFills && !canvasModalMode &&
      evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision) ? { isFilledInterior } : {}),
    ...(includeGenerated && generatedAndAuthoredHitOverlays ? generatedAndAuthoredHitOverlays : {
      lines: interactiveOverlayLines,
      arcs: interactiveOverlayArcs,
      curves: interactiveOverlayCurves,
      offsetLines: interactiveOverlayOffsetLines,
      joinedPaths: interactiveOverlayJoinedPaths,
      polylines: interactiveOverlayPolylines,
      images: interactiveOverlayImages,
      texts: interactiveOverlayTexts,
      points: interactiveOverlayPoints
    })
  }), [canvasModalMode, canvasPaintOrder, mirrorNavigation.paths, compiledDocumentRevision, evaluationState, isFilledInterior, showCanvasFills, generatedAndAuthoredHitOverlays, interactiveOverlayArcs, interactiveOverlayCurves, interactiveOverlayImages,
    interactiveOverlayJoinedPaths, interactiveOverlayLines, interactiveOverlayOffsetLines, interactiveOverlayPoints,
    interactiveOverlayPolylines, interactiveOverlayTexts]);
  const hitCandidatesAt = useCallback((screen: ScreenPoint, includeGenerated = false, includeFilledInterior = false, includeNavigation = false) =>
    hitFrameAt(screen, includeGenerated, includeFilledInterior, includeNavigation).hits, [hitFrameAt]);
  const generatedIdentityCandidatesById = useMemo(() => new Map(computedOverlayIdentityCandidates
    .filter(candidate => generatedHitEligibility?.has(candidate.elementId))
    .map(candidate => [candidate.elementId, candidate])), [computedOverlayIdentityCandidates, generatedHitEligibility]);
  const identityCandidatesForHits = useCallback(
    (hits: readonly { elementId: ElementId }[], includeGenerated = false) => hits.flatMap((hit) => {
      const candidate = interactiveOverlayIdentityCandidatesById.get(hit.elementId) ??
        (includeGenerated ? generatedIdentityCandidatesById.get(hit.elementId) : undefined) ??
        mirrorNavigation.identities.get(hit.elementId);
      return candidate ? [candidate] : [];
    }),
    [generatedIdentityCandidatesById, interactiveOverlayIdentityCandidatesById, mirrorNavigation.identities]
  );
  const reusableDragEvaluation = useCallback((snapshotElements: typeof elements) => {
    if (evaluationState?.isStale) return undefined;
    if ((evaluation.evaluationLimitIndex ?? snapshotElements.length) !== snapshotElements.length) {
      return undefined;
    }
    if (
      evaluation.evaluatedElementIds &&
      snapshotElements.some((element) => !evaluation.evaluatedElementIds?.has(element.id))
    ) {
      return undefined;
    }
    return evaluation;
  }, [evaluation, evaluationState?.isStale]);
  const currentDocumentDragBase = useCallback(() => {
    const state = hostAdapter.getCurrentCanonicalDocument();
    return {
      baseElements: state.elements,
      baseEvaluation: reusableDragEvaluation(state.elements),
      dragCompiledDocument: hostAdapter.compiledDocument,
      visualBaseEvaluation: evaluation,
      sourceRevision: state.sourceRevision,
      compiledDocumentRevision: state.compiledDocumentRevision,
      sourceText: state.sourceText
    };
  }, [evaluation, hostAdapter, reusableDragEvaluation]);
  const currentBezierHandleDragBase = useCallback((elementId: ElementId) => {
    const documentState = hostAdapter.getCurrentCanonicalDocument();
    if (!evaluationStateIsCurrentFor(evaluationState, documentState.compiledDocumentRevision)) return null;
    if (evaluationState && evaluationState.evaluation !== evaluation) return null;
    if (evaluation.preMutationGeometry?.get(elementId)?.kind !== "bezierCurve") return null;
    return {
      baseElements: documentState.elements,
      baseEvaluation: evaluation,
      visualBaseEvaluation: evaluation,
      sourceRevision: documentState.sourceRevision,
      compiledDocumentRevision: documentState.compiledDocumentRevision,
      sourceText: documentState.sourceText
    };
  }, [evaluation, evaluationState, hostAdapter]);

  const canvasModeChrome = hostAdapter.renderCanvasModeChrome?.() ?? null;
  const hasCanvasModeChrome = canvasModeChrome !== null && canvasModeChrome !== undefined && canvasModeChrome !== false;
  const canvasModeChromeRef = useRef<HTMLDivElement>(null);
  const [canvasModeChromeHeight, setCanvasModeChromeHeight] = useState(0);

  useLayoutEffect(() => {
    const chrome = canvasModeChromeRef.current;
    if (!hasCanvasModeChrome || !chrome) {
      setCanvasModeChromeHeight((current) => current === 0 ? current : 0);
      return;
    }

    const updateHeight = () => {
      const height = chrome.getBoundingClientRect().height;
      const nextHeight = Number.isFinite(height) ? Math.max(height, 0) : 0;
      setCanvasModeChromeHeight((current) => current === nextHeight ? current : nextHeight);
    };
    updateHeight();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateHeight);
    observer.observe(chrome);
    return () => observer.disconnect();
  }, [hasCanvasModeChrome]);

  useEffect(() => {
    const viewport = canvasFocusRef.current;
    if (!viewport) return;

    const updateSize = () => {
      setViewportSize({
        width: Math.max(viewport.clientWidth, 0),
        height: Math.max(viewport.clientHeight, 0)
      });
    };
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [canvasFocusRef]);

  useEffect(() => {
    paintedFillReceipt.current = null;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || viewportSize.width <= 0 || viewportSize.height <= 0) return;

    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(viewportSize.width * ratio);
    canvas.height = Math.round(viewportSize.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    const isCurrent = evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision) && !labelFontLoading && !lockedBezierDrawing;
    measureCanvasDraw(
      evaluation,
      isCurrent,
      () => {
        const result = renderCanvasGeometry({
          ctx,
          size: viewportSize,
          viewport: canvasViewport,
          lines: lockedCandidateEvaluation ? lockedOverlay.lines : projectedDrawing?.lines ?? lines,
          arcs: lockedCandidateEvaluation ? lockedOverlay.arcs : arcs,
          curves: lockedCandidateEvaluation ? lockedOverlay.curves : projectedDrawing?.curves ?? curves,
          offsetLines: lockedCandidateEvaluation ? lockedOverlay.offsetLines : offsetLines,
          joinedPaths: lockedCandidateEvaluation ? lockedOverlay.joinedPaths : joinedPaths,
          polylines: lockedCandidateEvaluation ? lockedOverlay.polylines : polylines,
          mirrorCopyPreviews: paintEvaluation.mirrorCopyPreviews,
          images: lockedCandidateEvaluation ? lockedOverlay.overlayImages : overlayImages,
          points: lockedCandidateEvaluation ? lockedOverlay.points : projectedDrawing?.points ?? points,
          drawingOrder: paintOrder,
          texts: displayOverlayTexts,
          fontFamily: labelFontFamily ?? (window.getComputedStyle(canvas).fontFamily || undefined),
          visibleElementIds: paintVisibleElementIds,
          selectedElementIdSet: paintedSelection,
          selectedElementId: readOnlyHighlight ?? selectedElementId,
          effectiveDrawingModifierStrokes: paintEvaluation.effectiveDrawingModifierStrokes,
          effectiveDrawingModifierResolutions: effectiveDrawingModifierResolutionsFromResult(paintEvaluation),
          canvasFills: paintFills,
          showCanvasFills,
          canvasTheme,
          canvasGridSettings,
          showCanvasPoints,
          retainedErrorGeometry,
          showCanvasGeometryNames,
          showCanvasPointNames,
          isPointPickActive,
          isNumericReferencePickActive,
          isLinePickActive,
          onImageAssetSettled: scheduleImageRender
        });
        if (isCurrent && !projectedDrawing) {
          if (showCanvasFills) paintedFillReceipt.current = { key: fillFrameKey, scope: fillGestureScope, ranks: result };
          notifyProductionDrawCompleted(compiledDocumentRevision, true);
        }
        if (onProductionDrawCompleted) {
          const drawablePrimitiveCount = [
            ...(lockedCandidateEvaluation ? lockedOverlay.lines : projectedDrawing?.lines ?? lines),
            ...(lockedCandidateEvaluation ? lockedOverlay.arcs : arcs),
            ...(lockedCandidateEvaluation ? lockedOverlay.curves : projectedDrawing?.curves ?? curves),
            ...(lockedCandidateEvaluation ? lockedOverlay.offsetLines : offsetLines),
            ...(lockedCandidateEvaluation ? lockedOverlay.joinedPaths : joinedPaths),
            ...(lockedCandidateEvaluation ? lockedOverlay.polylines : polylines),
            ...(lockedCandidateEvaluation ? lockedOverlay.points : projectedDrawing?.points ?? points)
          ].filter((primitive) => paintVisibleElementIds.has(primitive.elementId)).length;
          const visibleMirrorCopyPrimitiveCount = [...(paintEvaluation.mirrorCopyPreviews ?? [])].reduce((sum, [ownerId, preview]) =>
            sum + (paintVisibleElementIds.has(ownerId)
              ? preview.groups.reduce((groupSum, group) => groupSum + (
                  group.sourceElementId && !paintVisibleElementIds.has(group.sourceElementId) ? 0 : group.segments.length
                ), 0)
              : 0), 0);
          onProductionDrawCompleted({
            drawablePrimitiveCount: drawablePrimitiveCount + visibleMirrorCopyPrimitiveCount,
            isCurrentDraw: isCurrent,
            isProjectedDraw: Boolean(projectedDrawing || lockedBezierDrawing)
          });
        }
        if(onPairedDragPaint){
          // Exact production painter arguments (including projected points and
          // curves), not evaluation/store snapshots. No admission or mutation.
          const primitives={points:lockedCandidateEvaluation?lockedOverlay.points:projectedDrawing?.points??points,
            lines:lockedCandidateEvaluation?lockedOverlay.lines:projectedDrawing?.lines??lines,
            curves:lockedCandidateEvaluation?lockedOverlay.curves:projectedDrawing?.curves??curves,
            visibleElementIds:paintVisibleElementIds,
            otherVisiblePrimitives:[...(lockedCandidateEvaluation?lockedOverlay.arcs:arcs),...(lockedCandidateEvaluation?lockedOverlay.offsetLines:offsetLines),
              ...(lockedCandidateEvaluation?lockedOverlay.joinedPaths:joinedPaths),...(lockedCandidateEvaluation?lockedOverlay.polylines:polylines)].filter(p=>paintVisibleElementIds.has(p.elementId)).length+
              displayOverlayTexts.length+(lockedCandidateEvaluation?lockedOverlay.overlayImages:overlayImages).length+(paintEvaluation.mirrorCopyPreviews?.size??0)};
          onPairedDragPaint({primitives,viewport:canvasViewport,
            surface:{cssWidthPx:viewportSize.width,cssHeightPx:viewportSize.height,backingWidthPx:canvas.width,backingHeightPx:canvas.height,devicePixelRatio:ratio},
            kind:lockedBezierDrawing?"preview":projectedDrawing?"projected":isCurrent?"formal":"unavailable",
            ...(projectedDrawing&&pairedObservedAction&&!isVisualBezierDrag(pairedObservedAction)?{action:{elementId:pairedObservedAction.elementId,dx:pairedObservedAction.dx,dy:pairedObservedAction.dy}}:{})});
        }
        if (projectedDrawing) onProjectedReleaseDraw?.();
        if (isCurrent && !projectedDrawing) onCanvasFrameDrawn?.();
        return result;
      }
    );
  }, [
    isPointPickActive,
    isNumericReferencePickActive,
    isLinePickActive,
    fillFrameKey,
    fillGestureScope,
    arcs,
    canvasViewport,
    compiledDocumentRevision,
    canvasTheme,
    canvasGridSettings,
    canvasFills,
    canvasPaintOrder,
    displayOverlayTexts,
    labelFontFamily,
    labelFontLoading,
    lockedBezierDrawing, lockedCandidateEvaluation, lockedOverlay.lines, lockedOverlay.arcs, lockedOverlay.curves,
    lockedOverlay.offsetLines, lockedOverlay.joinedPaths, lockedOverlay.polylines, lockedOverlay.overlayImages, lockedOverlay.points,
    paintEvaluation, paintVisibleElementIds, paintFills, paintOrder,
    showCanvasFills,
    curves,
    evaluation.effectiveDrawingModifierStrokes,
    evaluation,
    evaluationState,
    onProductionDrawCompleted,
    onCanvasFrameDrawn,
    onProjectedReleaseDraw,onPairedDragPaint,pairedObservedAction,
    imageRenderVersion,
    offsetLines,
    joinedPaths,
    polylines,
    overlayImages,
    lines,
    points,
    projectedDrawing,
    selectedElementId,
    paintedSelection,
    readOnlyHighlight,
    showCanvasPoints,
    viewportSize,
    visibleElementIds,
    retainedErrorGeometry,
    showCanvasGeometryNames,
    showCanvasPointNames
  ]);

  const clearPointDragFeedback = useCallback(() => {
    shiftKeyRef.current = false;
    setPointDragFeedback(null);
    setMixedPolarDragFeedback(null);
  }, []);

  const dragIsCurrent = useCallback((drag: DragBase | PointDragState) => {
    if ("retainSelectionOnCommit" in drag && drag.retainSelectionOnCommit && drag.retainSelectionOnCommit !== "marker" &&
        !hiddenExplicitPointIsCurrent(drag.retainSelectionOnCommit, drag.elementId)) return false;
    if (!renderDragProjection) return true;
    const current = hostAdapter.getCurrentCanonicalDocument();
    return !canvasModalMode && current.elements === drag.baseElements &&
      current.sourceRevision === drag.sourceRevision && current.sourceText === drag.sourceText &&
      current.compiledDocumentRevision === drag.compiledDocumentRevision;
  }, [canvasModalMode, hiddenExplicitPointIsCurrent, hostAdapter, renderDragProjection]);

  const cancelGeometryDrag = useCallback((pointerId?: number) => {
    const drag = pointDragRef.current ?? bezierHandleDragRef.current;
    if (!drag) {
      if (pointerId === undefined && hostAdapter.cancelLockedBezierStartLength?.()) return true;
      if (pointerId !== undefined || !releasedDrag) return false;
      discardReleasedDrag();
      return true;
    }
    if (pointerId !== undefined && drag.pointerId !== pointerId) return false;
    if(pointDragRef.current?.relativePathGestureId!==undefined)hostAdapter.cancelLockedBezierStartLength?.(pointDragRef.current.relativePathGestureId);
    if (bezierHandleDragRef.current?.lockedBezierGestureId !== undefined) hostAdapter.cancelLockedBezierStartLength?.(bezierHandleDragRef.current.lockedBezierGestureId);
    discardReleasedDrag();
    pointDragRef.current = null;
    bezierHandleDragRef.current = null;
    captureLedger.release(drag.pointerId);
    clearPointDragFeedback();
    setIsPointDragging(false);
    setIsBezierHandleDragging(false);
    setVisualDragAction(null);
    cancelHostDragPreview?.();
    return true;
  }, [cancelHostDragPreview, captureLedger, clearPointDragFeedback, discardReleasedDrag, releasedDrag, hostAdapter]);

  useLayoutEffect(() => {
    const drag = pointDragRef.current ?? bezierHandleDragRef.current;
    if (drag && !dragIsCurrent(drag)) cancelGeometryDrag();
  }, [cancelGeometryDrag, dragIsCurrent]);

  const previewPointDragAtLastPointer = useCallback((drag: PointDragState) => {
    if (!dragIsCurrent(drag)) {
      cancelGeometryDrag(drag.pointerId);
      return;
    }
    if (drag.mixedPolar) setMixedPolarDragFeedback(drag.mixedPolar);
    if(drag.relativePathGestureId!==undefined&&drag.relativePathTrace){
      const samples=canvasPointerWorldSamples(drag.relativePathTrace,drag.zoom);
      if(!samples){cancelGeometryDrag(drag.pointerId);return;}
      const result=hostAdapter.movePointElementByDelta({elementId:drag.elementId,dx:0,dy:0,
        relativePathMotion:{gestureId:drag.relativePathGestureId,samples},dragCompiledDocument:drag.dragCompiledDocument,
        angleLocked:false,distanceLocked:false,commitMode:"preview",baseElements:drag.baseElements,baseEvaluation:drag.baseEvaluation});
      if(isRejectedDocumentMutation(result))cancelGeometryDrag(drag.pointerId);
      return result;
    }
    const worldDelta = pointDragDeltaForScreenDisplacement({
      originWorldPoint: drag.originWorldPoint,
      screenDx: drag.lastClientX - drag.startClientX,
      screenDy: drag.lastClientY - drag.startClientY,
      zoom: drag.zoom,
      shiftKey: !drag.mixedPolar && shiftKeyRef.current,
      snapEnabled: !drag.mixedPolar && canvasGridSettings.snapEnabled,
      spacingMm: canvasGridSettings.spacingMm
    });
    const action: CanvasPointDragAction = {
      elementId: drag.elementId,
      dx: worldDelta.dx,
      dy: worldDelta.dy,
      mixedPolar: drag.mixedPolar,
      dragCompiledDocument: drag.dragCompiledDocument,
      angleLocked: false,
      distanceLocked: false,
      commitMode: "preview",
      baseElements: drag.baseElements,
      baseEvaluation: drag.baseEvaluation
    };
    if (renderDragProjection) {
      if (hostAdapter.runtimeElementIds?.has(action.elementId)) {
        cancelGeometryDrag(drag.pointerId);
        return;
      }
      onPairedDragInput?.({pointerId:drag.pointerId,elementId:action.elementId,dx:action.dx,dy:action.dy});
      setVisualDragAction({ ...action, baseEvaluation: drag.visualBaseEvaluation });
      if (drag.mixedPolar || !cancelHostDragPreview) return;
    }
    const result = hostAdapter.movePointElementByDelta(action);
    if (isRejectedDocumentMutation(result)) cancelGeometryDrag(drag.pointerId);
    return result;
  }, [cancelGeometryDrag, cancelHostDragPreview, canvasGridSettings.snapEnabled, canvasGridSettings.spacingMm, dragIsCurrent, hostAdapter, renderDragProjection,onPairedDragInput]);

  const moveBezierHandleDragAt = useCallback((
    drag: BezierHandleDragState,
    clientX: number,
    clientY: number,
    commitMode: "preview" | "commit"
  ) => {
    const action: CanvasBezierHandleDragAction = {
      elementId: drag.elementId,
      bezierHandleRole: drag.role,
      lockedBezierGestureId: drag.lockedBezierGestureId,
      intermediatePointId: drag.intermediatePointId,
      dx: (clientX - drag.startClientX) / drag.zoom,
      dy: -(clientY - drag.startClientY) / drag.zoom,
      angleLocked: drag.lockedBezierGestureId !== undefined || shiftKeyRef.current,
      distanceLocked: false,
      commitMode,
      baseElements: drag.baseElements,
      baseEvaluation: drag.baseEvaluation
    };
    if (drag.lockedBezierGestureId !== undefined) return hostAdapter.moveBezierHandleByDelta(action);
    if (commitMode === "preview" && renderDragProjection) {
      if (hostAdapter.runtimeElementIds?.has(action.elementId)) {
        cancelGeometryDrag(drag.pointerId);
        return;
      }
      setVisualDragAction({ ...action, baseEvaluation: drag.visualBaseEvaluation, labelPreview: drag.labelPreview });
      if (!cancelHostDragPreview) return;
    }
    if (commitMode === "commit" && renderDragProjection && action.dx === 0 && action.dy === 0) return;
    const result = hostAdapter.moveBezierHandleByDelta(action);
    const receipt = commitMode === "commit" ? canvasDragReleaseReceipt(result) : null;
    if (renderDragProjection && receipt) setReleasedDrag({
      action: { ...action, baseEvaluation: drag.visualBaseEvaluation, labelPreview: drag.labelPreview }, receipt
    });
    return result;
  }, [cancelGeometryDrag, cancelHostDragPreview, hostAdapter, renderDragProjection]);

  const previewBezierHandleDragAtLastPointer = useCallback((drag: BezierHandleDragState) => {
    if (!dragIsCurrent(drag)) {
      cancelGeometryDrag(drag.pointerId);
      return;
    }
    const result = moveBezierHandleDragAt(
      drag,
      drag.lastClientX,
      drag.lastClientY,
      "preview"
    );
    if (isRejectedDocumentMutation(result)) cancelGeometryDrag(drag.pointerId);
    return result;
  }, [cancelGeometryDrag, dragIsCurrent, moveBezierHandleDragAt]);

  useEffect(() => {
    const setDragLockKey = (event: KeyboardEvent, isPressed: boolean) => {
      const key = event.key.toLowerCase();
      if (key !== "shift") return;
      const pointDrag = pointDragRef.current;
      const bezierHandleDrag = bezierHandleDragRef.current;
      if (pointDrag || bezierHandleDrag) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      if (shiftKeyRef.current === isPressed) return;
      shiftKeyRef.current = isPressed;
      if (pointDrag) {
        setPointDragFeedback((feedback) => feedback
          ? { ...feedback, shiftKey: isPressed }
          : feedback);
        if (pointDrag.dragActivated) previewPointDragAtLastPointer(pointDrag);
      }
      if (bezierHandleDrag) previewBezierHandleDragAtLastPointer(bezierHandleDrag);
    };

    const clearDragLockKeys = () => {
      const shiftWasPressed = shiftKeyRef.current;
      shiftKeyRef.current = false;
      setPointDragFeedback((feedback) => feedback
        ? { ...feedback, shiftKey: false }
        : feedback);
      const bezierHandleDrag = bezierHandleDragRef.current;
      if (bezierHandleDrag?.lockedBezierGestureId !== undefined) {
        cancelGeometryDrag(bezierHandleDrag.pointerId);
        return;
      }
      // After pointer-up the dedicated Host commit may still be pending.
      // Losing window focus retires that gesture as well, not ordinary drags.
      if (!bezierHandleDrag && hostAdapter.cancelLockedBezierStartLength?.()) return;
      if (shiftWasPressed && bezierHandleDrag) {
        previewBezierHandleDragAtLastPointer(bezierHandleDrag);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => setDragLockKey(event, true);
    const onKeyUp = (event: KeyboardEvent) => setDragLockKey(event, false);

    window.addEventListener("keydown", onKeyDown, { capture: true });
    window.addEventListener("keyup", onKeyUp, { capture: true });
    window.addEventListener("blur", clearDragLockKeys);
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener("keyup", onKeyUp, { capture: true });
      window.removeEventListener("blur", clearDragLockKeys);
    };
  }, [previewBezierHandleDragAtLastPointer, previewPointDragAtLastPointer, cancelGeometryDrag, hostAdapter]);

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (hostAdapter.canvasReferenceCopyPopupOpen) return;
    if (viewportSize.width <= 0 || viewportSize.height <= 0) return;
    const popup = canvasCandidatePopupForWheel(event.nativeEvent);
    // The active ordinary popup owns its wheel at the native, non-passive
    // boundary. Do not dispatch it again through React's passive listener.
    if (popup?.parentElement === event.currentTarget && popup.classList.contains(ORDINARY_OVERLAP_MENU_CLASS)) return;
    event.preventDefault();

    if (overlapCandidateSessionRef.current) {
      cycleOverlapCandidateOnWheel(event);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const anchor = {
      x: event.clientX - rect.left - event.currentTarget.clientLeft,
      y: event.clientY - rect.top - event.currentTarget.clientTop,
      width: event.currentTarget.clientWidth,
      height: event.currentTarget.clientHeight
    };
    hostAdapter.zoomCanvasViewportAt(Math.pow(VIEWPORT_ZOOM_STEP, -event.deltaY / 100), anchor);
  };

  const applyMeasurementCandidate = useCallback((candidate: LineMeasurementCandidate) => {
    const numericPick = numericPickExpressions.get(`${candidate.line.elementId}:${candidate.property}`);
    const expression = numericPick?.expression ?? `${candidate.line.elementId}.${candidate.property}`;
    if (isNumericReferencePickActive && activeNumericReferencePickTarget) {
      hostAdapter.applyPickedNumericReference(expression, numericPick?.candidateElementId ?? candidate.line.elementId);
    } else {
      if (!measurementCandidateMenu) return;
      hostAdapter.applyNumericExpressionReference({
        elementId: measurementCandidateMenu.targetElementId,
        parameterKey: measurementCandidateMenu.targetParameterKey,
        numericExpression: expression
      });
    }
    setMeasurementCandidateMenu(null);
  }, [activeNumericReferencePickTarget, hostAdapter, isNumericReferencePickActive, measurementCandidateMenu, numericPickExpressions]);
  const applyLinePickCandidate = useCallback((candidate: LinePickCandidate) => {
    hostAdapter.applyPickedLine({
      pickedLineId: candidate.line.elementId,
      ...(candidate.candidateElementId ? { pickedLineCandidateElementId: candidate.candidateElementId } : {}),
      ...(candidate.sourceReference ? { pickedLineSourceReference: candidate.sourceReference } : {})
    });
    setLinePickCandidateMenu(null);
  }, [hostAdapter]);
  const applyPointPickCandidate = useCallback((candidate: PointPickCandidate) => {
    hostAdapter.applyPickedPoint({
      pickedPointAnchor: candidate.anchor,
      ...(candidate.candidateElementId ? { pickedPointCandidateElementId: candidate.candidateElementId } : {}),
      ...(candidate.sourceReference ? { pickedPointSourceReference: candidate.sourceReference } : {})
    });
    setPointPickCandidateMenu(null);
  }, [hostAdapter]);
  const conversionMenuCandidates = useCallback((menu: ConversionPointMenu) => {
    const current = hostAdapter.getCurrentCanonicalDocument();
    if (menu.requestId !== hostAdapter.conversionPointPickRequestId || !isPointPickActive ||
        overlapPopupViewport?.ownerDocument.visibilityState === "hidden" ||
        !evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision) ||
        menu.scope !== hostAdapter.selectionSessionScope || menu.evaluation !== evaluation ||
        menu.viewport !== canvasViewport || menu.size !== viewportSize ||
        menu.sourceRevision !== current.sourceRevision || menu.compiledRevision !== current.compiledDocumentRevision) return null;
    const hits = hitTestPointPickCandidates(menu.anchor, overlayPointPickCandidates, POINT_PICK_CANDIDATE_RADIUS_PX);
    return hits.length === menu.ids.length && hits.every((point, index) => conversionPointCandidateId(point) === menu.ids[index])
      ? hits : null;
  }, [canvasViewport, compiledDocumentRevision, evaluation, evaluationState, hostAdapter,
    isPointPickActive, overlapPopupViewport, overlayPointPickCandidates, viewportSize]);

  useLayoutEffect(() => {
    const menu = conversionPointMenuRef.current;
    if (menu && !conversionMenuCandidates(menu)) updateConversionPointMenu(null);
  }, [conversionMenuCandidates, updateConversionPointMenu]);

  useEffect(() => {
    const ownerDocument = overlapPopupViewport?.ownerDocument;
    if (!ownerDocument || hostAdapter.conversionPointPickRequestId === undefined) return;
    const onVisibilityChange = () => {
      if (ownerDocument.visibilityState === "hidden" && conversionPointMenuRef.current) {
        updateConversionPointMenu(null);
      }
    };
    ownerDocument.addEventListener("visibilitychange", onVisibilityChange);
    return () => ownerDocument.removeEventListener("visibilitychange", onVisibilityChange);
  }, [hostAdapter.conversionPointPickRequestId, overlapPopupViewport, updateConversionPointMenu]);

  const openConversionPointMenu = useCallback((anchor: ScreenPoint, points: PointPickCandidate[]) => {
    const requestId = hostAdapter.conversionPointPickRequestId;
    if (requestId === undefined) return;
    const ids = points.map(conversionPointCandidateId);
    if (!ids.every((id): id is string => id !== null) || new Set(ids).size !== ids.length) return;
    const current = hostAdapter.getCurrentCanonicalDocument();
    updateConversionPointMenu({ identity: ++conversionPointMenuIdentity.current, requestId,
      sourceRevision: current.sourceRevision, compiledRevision: current.compiledDocumentRevision,
      scope: hostAdapter.selectionSessionScope, evaluation, viewport: canvasViewport, size: viewportSize,
      anchor, ids, activeIndex: 0, previews: {} });
  }, [canvasViewport, evaluation, hostAdapter, updateConversionPointMenu, viewportSize]);

  const chooseConversionPoint = (identity: number, id: string | undefined) => {
    const menu = conversionPointMenuRef.current;
    if (!menu || menu.identity !== identity || !id) return;
    const point = conversionMenuCandidates(menu)?.find(candidate => conversionPointCandidateId(candidate) === id);
    updateConversionPointMenu(null);
    if (point) applyPointPickCandidate(point);
    canvasFocusRef.current?.focus();
  };
  const cycleConversionPoint = useCallback((cycles: number) => {
    const menu = conversionPointMenuRef.current;
    if (!menu || !conversionMenuCandidates(menu)) return;
    const count = menu.ids.length;
    updateConversionPointMenu({ ...menu, activeIndex: ((menu.activeIndex + cycles) % count + count) % count, previews: {} });
  }, [conversionMenuCandidates, updateConversionPointMenu]);

  useEffect(() => {
    if (!overlapPopupViewport) return;
    const onWheel = (event: WheelEvent) => {
      const menu = conversionPointMenuRef.current;
      const popup = canvasCandidatePopupForWheel(event);
      if (!menu || !popup?.classList.contains("conversion-point-candidate-menu") || !conversionMenuCandidates(menu)) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      const scrollport = canvasCandidatePopupScrollport(popup, event);
      if (scrollport) {
        // Own the wheel inside the portaled list; don't chain the scroll into the Canvas.
        scrollport.scrollTop += canvasCandidateWheelPixels(event.deltaY, event.deltaMode, scrollport.clientHeight);
        return;
      }
      const wheel = candidateWheelDeltaFor({
        remainder: conversionPointWheelRemainder.current,
        deltaY: event.deltaY, deltaMode: event.deltaMode, viewportHeight: viewportSize.height
      });
      conversionPointWheelRemainder.current = wheel.remainder;
      if (wheel.cycles) cycleConversionPoint(wheel.cycles);
    };
    overlapPopupViewport.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => overlapPopupViewport.removeEventListener("wheel", onWheel, { capture: true });
  }, [conversionMenuCandidates, cycleConversionPoint, overlapPopupViewport, viewportSize.height]);

  /** Resolves a drawn overlay line to the id a line pick would apply, || null when
   * the line is not pickable for the active line-pick target. */
  const pickableLineIdForLinePick = useCallback((lineElementId: ElementId) => {
    if (!isLinePickActive) return null;
    const refKey = pickRefKey(pickRefForOption(lineElementId, {
      kind: "line",
      label: "",
      lineId: lineElementId
    }));
    return sharedLinePickRefKeys.has(refKey) ? lineElementId : null;
  }, [isLinePickActive, sharedLinePickRefKeys]);
  const isPickableForNumericReference = useCallback((lineElementId: ElementId) => {
    if (!isNumericReferencePickActive) return false;
    const activeTarget = activeNumericReferencePickTarget;
    if (!activeTarget) return false;
    if (!isSemanticGeometryCandidateAllowed({
      candidateElementId: lineElementId,
      targetElementId: activeTarget.elementId,
      context: moduleSemanticContext
    })) return false;
    return (
      lineElementId !== activeTarget.elementId &&
      pickSourcePrecedesTarget(elements, activeTarget.elementId, lineElementId, activeTarget.insertionIndex)
    );
  }, [activeNumericReferencePickTarget, elements, isNumericReferencePickActive, moduleSemanticContext]);
  const pickCandidateLineIds = useMemo(() => {
    const ids = new Set<ElementId>();
    if (!isLinePickActive && !isNumericReferencePickActive) return ids;
    for (const { line } of overlayNumericReferenceCandidates) {
      if (previewElementIds.has(line.elementId)) continue;
      if (isNumericReferencePickActive && activeNumericReferencePickTarget
        ? isPickableForNumericReference(line.elementId)
        : pickableLineIdForLinePick(line.elementId) !== null) {
        ids.add(line.elementId);
      }
    }
    return ids;
  }, [
    activeNumericReferencePickTarget,
    isLinePickActive,
    isNumericReferencePickActive,
    isPickableForNumericReference,
    overlayNumericReferenceCandidates,
    previewElementIds,
    pickableLineIdForLinePick
  ]);
  const linePickCandidatesAt = useCallback((screen: ScreenPoint) => {
    if (!isLinePickActive) return [];

    const uniqueCandidates = new Map<ElementId, LinePickCandidate>();
    for (const candidate of hitTestLineMeasurementCandidates({
      screen,
      lines: overlayNumericReferenceCandidates.filter(({ line }) => !previewElementIds.has(line.elementId))
    })) {
      const lineId = pickableLineIdForLinePick(candidate.line.elementId);
      if (!lineId) continue;
      uniqueCandidates.set(lineId, {
        candidateElementId: sharedLineCandidateElementIds.get(lineId) ?? lineId,
        line: candidate.line,
        ...(sharedLineSourceReferences.get(lineId) ? {
          sourceReference: sharedLineSourceReferences.get(lineId)
        } : {})
      });
    }
    return Array.from(uniqueCandidates.values());
  }, [isLinePickActive, overlayNumericReferenceCandidates, pickableLineIdForLinePick, previewElementIds, sharedLineCandidateElementIds, sharedLineSourceReferences]);
  const numericReferenceCandidatesAt = useCallback((screen: ScreenPoint) => {
    if (!isNumericReferencePickActive || !activeNumericReferencePickTarget) return [];

    const uniqueCandidates = new Map<string, LineMeasurementCandidate>();
    for (const line of hitTestLineCandidates({
      screen,
      lines: overlayNumericReferenceCandidates.filter(({ line: candidate }) => !previewElementIds.has(candidate.elementId))
    })) {
      if (!isPickableForNumericReference(line.elementId)) continue;
      const sourceElement = elements.find((element) => element.id === line.elementId);
      for (const property of numericReferencePropertiesForGeometry(
        line,
        sourceElement
          ? numericGeometryStaticTargetForElementInDocument(sourceElement, elements)
          : undefined
      )) {
        uniqueCandidates.set(`${line.elementId}:${property}`, { line, property });
      }
    }
    return Array.from(uniqueCandidates.values());
  }, [activeNumericReferencePickTarget, elements, isNumericReferencePickActive, isPickableForNumericReference, overlayNumericReferenceCandidates, previewElementIds]);

  const applyPendingPointerTransition = useCallback((transition: PendingCanvasPointerTransition) => {
    if (pendingPointerStateRef.current.kind === "waiting" && transition.state.kind === "idle" &&
        !transition.resolve && confirmedDragOverlapRef.current?.hiddenExplicitPoint) {
      clearConfirmedDragOverlap();
    }
    pendingPointerStateRef.current = transition.state;
    if (transition.state.kind === "idle") deferredBlankGestureRef.current = null;
    setPendingPointerState(transition.state);
    if (transition.releasePointerId !== undefined) captureLedger.release(transition.releasePointerId);
    return transition.resolve;
  }, [captureLedger, clearConfirmedDragOverlap]);

  const referenceCopyClick = useRef<{
    elementId: ElementId;
    screen: ScreenPoint;
    evaluation: EvaluationResult;
    viewport: CanvasViewport;
    size: ViewportSize;
    scope?: string;
    revision: number;
    selection: ReturnType<typeof useCadUiStore.getState>["selectionSubject"];
    selectedElementIds: readonly ElementId[];
  } | null>(null);
  const rememberReferenceCopyClick = useCallback((elementId: ElementId, screen: ScreenPoint) => {
    if (!hostAdapter.publishCanvasReferenceCopyReady ||
        !hitCandidatesAt(screen, true).some(candidate => candidate.elementId === elementId)) return;
    const ui = useCadUiStore.getState();
    const selection = ui.selectionSubject;
    const selected = selection.kind === "generated" ? selection.generatedElementId === elementId
      : selection.kind === "elements" && ui.selectedElementIds.length === 1 && ui.selectedElementIds[0] === elementId;
    if (!selected) return;
    referenceCopyClick.current = {
      elementId, screen, evaluation, viewport: canvasViewport, size: viewportSize,
      scope: hostAdapter.selectionSessionScope,
      revision: hostAdapter.getCurrentCanonicalDocument().sourceRevision,
      selection, selectedElementIds: ui.selectedElementIds
    };
  }, [canvasViewport, evaluation, hitCandidatesAt, hostAdapter, viewportSize]);
  const referenceCopyAnchorFor = (elementId: ElementId): ScreenPoint | null => {
    const geometry = evaluation.computedGeometry.get(elementId);
    if (!geometry || (!visibleElementIds.has(elementId) && !generatedHitEligibility?.has(elementId))) return null;
    const click = referenceCopyClick.current;
    const ui = useCadUiStore.getState();
    if (click?.elementId === elementId &&
        click.evaluation === evaluation && click.viewport === canvasViewport && click.size === viewportSize &&
        click.scope === hostAdapter.selectionSessionScope &&
        click.revision === hostAdapter.getCurrentCanonicalDocument().sourceRevision &&
        click.selection === ui.selectionSubject && click.selectedElementIds === ui.selectedElementIds) return click.screen;
    // A keyboard/Palette selection or changed viewport uses this drawable's
    // actual render geometry. The existing bounds routine receives one entry.
    const bounds = canvasDrawingBoundsForVisibleIds({
      evaluation: { ...evaluation, computedGeometry: new Map([[elementId, geometry]]) },
      visibleIds: new Set([elementId]),
      elementById: new Map()
    });
    if (!bounds) return null;
    const point = worldToScreen(
      { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 },
      viewportSize, canvasViewport
    );
    return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
  };

  const selectionModeFor = (intent: PendingCanvasPointerIntent) => clickSelectionModeForModifiers(intent.modifiers);

  const retireHoverRequest = useCallback(() => {
    hoverPointerRef.current = null;
    const pending = hoverFrameRef.current;
    hoverFrameRef.current = null;
    pending?.cancel();
  }, []);
  const clearHoveredElement = useCallback(() => {
    retireHoverRequest();
    setHoverIdentityState(null);
  }, [retireHoverRequest]);

  const markReactPointerEvent = (event: ReactPointerEvent): void => {
    reactHandledPointerEvents.add(event.nativeEvent ?? event as unknown as Event);
  };

  const claimPrimaryPointerDown = (event: ReactPointerEvent): boolean => {
    if (event.type !== "pointerdown" || event.button !== 0) return true;
    if (recentPrimaryPointerIdsRef.current.has(event.pointerId)) return false;
    recentPrimaryPointerIdsRef.current.add(event.pointerId);
    return true;
  };

  const observeNativeReleasePointer = useCallback((observation: NativeReleaseCanvasPointerObservation): void => {
    if (!onNativeReleasePointerObservation) return;
    try { onNativeReleasePointerObservation(observation); } catch { /* Diagnostics cannot affect Canvas input. */ }
  }, [onNativeReleasePointerObservation]);

  const observeResolvedPointerDrag = useCallback((pointerId: number): void => {
    if (!onNativeReleasePointerObservation) return;
    const point = pointDragRef.current;
    if (point?.pointerId === pointerId) {
      observeNativeReleasePointer({ stage: "admitted", eventType: "pointerdown", pointerId,
        dragKind: "point", targetElementId: point.elementId });
      return;
    }
    const bezier = bezierHandleDragRef.current;
    if (bezier?.pointerId === pointerId) {
      observeNativeReleasePointer({ stage: "admitted", eventType: "pointerdown", pointerId,
        dragKind: "bezier-handle", targetElementId: bezier.elementId });
      return;
    }
    if (panDragRef.current?.pointerId === pointerId) {
      observeNativeReleasePointer({ stage: "admitted", eventType: "pointerdown", pointerId, dragKind: "canvas-pan" });
      return;
    }
    if (coordinatePointCreationGestureRef.current?.pointerId === pointerId) {
      observeNativeReleasePointer({ stage: "admitted", eventType: "pointerdown", pointerId, dragKind: "coordinate-point-creation" });
      return;
    }
    if (rectangleSelectionRef.current?.pointerId === pointerId) {
      observeNativeReleasePointer({ stage: "admitted", eventType: "pointerdown", pointerId, dragKind: "rectangle-selection" });
      return;
    }
    if (clickSelectionGesture.current?.intent.pointerId === pointerId) {
      observeNativeReleasePointer({ stage: "admitted", eventType: "pointerdown", pointerId, dragKind: clickSelectionGesture.current.kind === "generated" ? "generated-selection" : "ordinary-overlap-selection" });
      return;
    }
    observeNativeReleasePointer({ stage: "rejected", eventType: "pointerdown", pointerId,
      condition: "intent-resolved-without-drag-admission" });
  }, [observeNativeReleasePointer, onNativeReleasePointerObservation]);

  const setOverlapSession = useCallback((session: CanvasOverlapSessionState | null) => {
    overlapCandidateSessionRef.current = session;
    setOverlapCandidateSession(session);
  }, []);

  const previewOverlapSelection = useCallback((
    previousSelection: SelectionSnapshot,
    elementId: ElementId,
    selectionMode: CanvasSelectionMode
  ) => {
    hostAdapter.previewCanvasSelection(previousSelection, elementId, selectionMode);
  }, [hostAdapter]);

  const finalizeOverlapSelection = useCallback((previousSelection: SelectionSnapshot) => {
    hostAdapter.finalizeCanvasSelectionSession(previousSelection);
  }, [hostAdapter]);

  const generatedVisibilityTokensAreCurrent = useCallback((tokens?: ReadonlyMap<ElementId, object>) =>
    !tokens || [...tokens].every(([id, visibilityToken]) =>
      generatedHitEligibility?.get(id)?.visibilityToken === visibilityToken
    ), [generatedHitEligibility]);
  const generatedVisibilityTokensFor = useCallback((candidates: readonly CanvasIdentityCandidate[]) => {
    const tokens = new Map<ElementId, object>();
    for (const candidate of candidates) {
      const proof = generatedHitEligibility?.get(candidate.elementId);
      if (proof?.visibilityToken) tokens.set(candidate.elementId, proof.visibilityToken);
    }
    return tokens;
  }, [generatedHitEligibility]);
  const overlapGeneratedProofsAreCurrent = useCallback((session: CanvasOverlapSessionState) =>
    generatedVisibilityTokensAreCurrent(session.generatedVisibilityTokens), [generatedVisibilityTokensAreCurrent]);

  const overlapAuthorityIsCurrent = useCallback((session: CanvasOverlapSessionState) => {
    const document = hostAdapter.getCurrentCanonicalDocument();
    return session.authority.scope === hostAdapter.selectionSessionScope &&
      (session.dragFrame
        ? session.dragFrame.evaluation === evaluation &&
          session.dragFrame.compiledDocumentRevision === document.compiledDocumentRevision &&
          session.authority.sourceRevision === document.sourceRevision
        : !document.sourceReset || session.authority.sourceRevision === document.sourceRevision);
  }, [evaluation, hostAdapter]);

  const finishOverlapSession = useCallback((commit: boolean) => {
    const session = overlapCandidateSessionRef.current;
    if (!session) return false;
    setOverlapSession(null);
    hostAdapter.publishOverlapFocusWatch?.(session.menuIdentity, false);
    overlapWheelDeltaRef.current = 0;
    clearHoveredElement();
    if (overlapAuthorityIsCurrent(session)) {
      if (commit && overlapGeneratedProofsAreCurrent(session)) {
        finalizeOverlapSelection(session.selectionBefore);
      } else {
        hostAdapter.cancelCanvasSelectionSession(session.selectionBefore, selectionEligibleElementIds);
      }
    }
    return true;
  }, [clearHoveredElement, finalizeOverlapSelection, hostAdapter, overlapAuthorityIsCurrent,
    overlapGeneratedProofsAreCurrent, selectionEligibleElementIds, setOverlapSession]);
  const cancelOverlapSession = useCallback(() => finishOverlapSession(false), [finishOverlapSession]);
  useLayoutEffect(() => {
    cancelOverlapSessionRef.current = cancelOverlapSession;
  }, [cancelOverlapSession]);

  const activateOverlapCandidate = useCallback((index: number) => {
    const session = overlapCandidateSessionRef.current;
    if (!session || session.candidates.length === 0 ||
        !overlapAuthorityIsCurrent(session) || !overlapGeneratedProofsAreCurrent(session)) return;
    const wrappedIndex = ((index % session.candidates.length) + session.candidates.length) % session.candidates.length;
    const candidate = session.candidates[wrappedIndex];
    if (!candidate) return;
    previewOverlapSelection(session.selectionBefore, candidate.elementId, session.selectionMode);
    const next = { ...session, activeIndex: wrappedIndex };
    overlapCandidateSessionRef.current = next;
    setOverlapCandidateSession(next);
  }, [overlapAuthorityIsCurrent, overlapGeneratedProofsAreCurrent, previewOverlapSelection]);

  const hasEditableOverlapPoint = useCallback((candidates: readonly CanvasIdentityCandidate[], front: ElementId) =>
    candidates.some(candidate => candidate.kind === "point" && candidate.elementId !== front &&
      !canvasReadOnlyIds?.has(candidate.elementId) &&
      (draggablePointIds?.has(candidate.elementId) || canGripHiddenExplicitPoint(candidate.elementId))),
  [canGripHiddenExplicitPoint, canvasReadOnlyIds, draggablePointIds]);

  const confirmOverlapCandidate = useCallback((index: number, menuIdentity: number, rowIdentity: CanvasOverlapRowIdentity) => {
    const session = overlapCandidateSessionRef.current;
    if (!session || session.menuIdentity !== menuIdentity || !Number.isInteger(index) || index < 0 || index >= session.candidates.length) return;
    const candidate = canvasOverlapCandidateAt(session.candidates, index, rowIdentity);
    if (!candidate || !overlapAuthorityIsCurrent(session) || !overlapGeneratedProofsAreCurrent(session) ||
        (candidate.bezierHandle && !draggableHandleIds?.has(candidate.bezierHandle.id)) ||
        (!selectionEligibleElementIds.has(candidate.elementId) && !session.generatedVisibilityTokens?.has(candidate.elementId))) {
      cancelOverlapSession();
      return;
    }
    if (index !== session.activeIndex) activateOverlapCandidate(index);
    finishOverlapSession(true);
    const hasHandle = session.candidates.some(choice => choice.bezierHandle);
    const document = hostAdapter.getCurrentCanonicalDocument();
    const pointOnly = !hasHandle && session.selectionMode === "replace" &&
      !session.generatedVisibilityTokens?.size && (showCanvasDraggableTargets
        ? candidate.kind === "point" && draggablePointIds?.has(candidate.elementId) &&
          session.candidates.some(choice => choice.kind === "point" && choice.elementId !== candidate.elementId)
        : candidate.kind === "point" && session.hiddenPointChoiceFrame?.evaluation === evaluation &&
          session.hiddenPointChoiceFrame.compiledDocumentRevision === document.compiledDocumentRevision &&
          session.authority.sourceRevision === document.sourceRevision && canGripHiddenExplicitPoint(candidate.elementId));
    if (hasHandle || pointOnly) {
      confirmedDragOverlapRef.current = {
        elementId: candidate.elementId,
        handleId: candidate.bezierHandle?.id,
        ...(pointOnly ? { pointOnly: true } : {}),
        ...(pointOnly && showCanvasDraggableTargets && session.candidates.some(choice => choice.kind !== "point")
          ? { mixedExplicitPoint: true as const } : {}),
        ...(pointOnly && !showCanvasDraggableTargets ? { hiddenExplicitPoint: {
          ...canvasViewport, showCanvasFills, viewportSize: { ...viewportSize }
        } } : {}),
        evaluation,
        sourceRevision: document.sourceRevision,
        compiledDocumentRevision: document.compiledDocumentRevision,
        scope: hostAdapter.selectionSessionScope
      };
      if (showCanvasDraggableTargets || hasHandle) {
        setConfirmedDragIdentity({ elementId: candidate.elementId, handleId: candidate.bezierHandle?.id,
          ...(pointOnly ? { pointOnly: true } : {}) });
      }
      if (hasHandle) return;
    }
    const frame = session.referenceCopyFrame;
    if (session.selectionMode === "replace" && frame?.evaluation === evaluation &&
        frame.viewport === canvasViewport && frame.size === viewportSize) {
      rememberReferenceCopyClick(candidate.elementId, session.anchor);
    }
  }, [activateOverlapCandidate, cancelOverlapSession, canGripHiddenExplicitPoint, canvasViewport, draggableHandleIds, draggablePointIds, evaluation, finishOverlapSession, hostAdapter, overlapAuthorityIsCurrent,
    overlapGeneratedProofsAreCurrent, rememberReferenceCopyClick, selectionEligibleElementIds, showCanvasDraggableTargets,
    showCanvasFills, viewportSize]);

  const cycleOverlapCandidate = useCallback((offset: number) => {
    const session = overlapCandidateSessionRef.current;
    if (!session) return;
    activateOverlapCandidate(session.activeIndex + offset);
  }, [activateOverlapCandidate]);

  const cycleOverlapCandidateOnWheel = useCallback(({ deltaY, deltaMode }: Pick<WheelEvent, "deltaY" | "deltaMode">) => {
    const next = candidateWheelDeltaFor({
      remainder: overlapWheelDeltaRef.current,
      deltaY,
      deltaMode,
      viewportHeight: viewportSize.height
    });
    overlapWheelDeltaRef.current = next.remainder;
    if (next.cycles !== 0) cycleOverlapCandidate(next.cycles);
  }, [cycleOverlapCandidate, viewportSize.height]);

  const ordinaryOverlapMenuIdentity = overlapCandidateSession?.menuIdentity;
  const canvasReferenceCopyPopupOpen = hostAdapter.canvasReferenceCopyPopupOpen;
  useLayoutEffect(() => {
    if (ordinaryOverlapMenuIdentity === undefined || canvasReferenceCopyPopupOpen ||
        viewportSize.width <= 0 || viewportSize.height <= 0) return;
    const popup = overlapPopupViewport?.querySelector<HTMLElement>(`:scope > .${ORDINARY_OVERLAP_MENU_CLASS}`);
    if (!popup) return;
    const onWheel = (event: WheelEvent) => {
      if (overlapCandidateSessionRef.current?.menuIdentity !== ordinaryOverlapMenuIdentity || !event.cancelable) return;
      // Cancel the browser's native list scroll first, or it can undo the
      // selected row's scrollIntoView after the React commit.
      event.preventDefault();
      cycleOverlapCandidateOnWheel(event);
    };
    popup.addEventListener("wheel", onWheel, { passive: false });
    return () => popup.removeEventListener("wheel", onWheel);
  }, [canvasReferenceCopyPopupOpen, cycleOverlapCandidateOnWheel, ordinaryOverlapMenuIdentity, overlapPopupViewport,
    viewportSize.height, viewportSize.width]);

  const openOverlapSession = useCallback((
    anchor: ScreenPoint,
    candidates: CanvasIdentityCandidate[],
    selectionMode: CanvasSelectionMode,
    selectionBefore?: SelectionSnapshot
  ) => {
    if (canvasModalMode || candidates.length < 2 || !canvasOverlapRowsAreUnambiguous(candidates)) return false;
    const first = candidates[0];
    if (!first) return false;
    const before = selectionBefore ?? hostAdapter.getCanvasSelectionSnapshot();
    const generatedVisibilityTokens = generatedVisibilityTokensFor(candidates);
    previewOverlapSelection(before, first.elementId, selectionMode);
    const menuIdentity = ++nextOverlapMenuToken;
    setOverlapSession({
      anchor,
      candidates: [...candidates],
      activeIndex: 0,
      selectionMode,
      selectionBefore: before,
      menuIdentity,
      ...(hostAdapter.publishCanvasReferenceCopyReady
        ? { referenceCopyFrame: { evaluation, viewport: canvasViewport, size: viewportSize } }
        : {}),
      ...(candidates.some(candidate => candidate.bezierHandle) ||
        (showCanvasDraggableTargets && !generatedVisibilityTokens.size && candidates.some(candidate =>
          candidate.kind === "point" && draggablePointIds?.has(candidate.elementId) &&
          candidates.some(other => other.kind === "point" && other.elementId !== candidate.elementId))) ? {
        dragFrame: { evaluation, compiledDocumentRevision: hostAdapter.getCurrentCanonicalDocument().compiledDocumentRevision }
      } : {}),
      // Do not invalidate the ordinary selection menu for the hidden grip.
      // A refreshed frame may still accept a selection, but not arm a write.
      ...(!showCanvasDraggableTargets && hostAdapter.pointOverlapDragSourceProof &&
        !generatedVisibilityTokens.size && candidates.some(candidate => candidate.kind === "point") ? {
          hiddenPointChoiceFrame: { evaluation, compiledDocumentRevision: hostAdapter.getCurrentCanonicalDocument().compiledDocumentRevision }
        } : {}),
      authority: {
        scope: hostAdapter.selectionSessionScope,
        sourceRevision: hostAdapter.getCurrentCanonicalDocument().sourceRevision
      },
      ...(generatedVisibilityTokens.size > 0 ? { generatedVisibilityTokens } : {})
    });
    hostAdapter.publishOverlapFocusWatch?.(menuIdentity, true);
    clearHoveredElement();
    return true;
  }, [
    canvasModalMode,
    canvasViewport,
    draggablePointIds,
    clearHoveredElement,
    evaluation,
    generatedVisibilityTokensFor,
    hostAdapter,
    previewOverlapSelection,
    setOverlapSession,
    showCanvasDraggableTargets,
    viewportSize
  ]);

  useLayoutEffect(() => {
    const session = overlapCandidateSessionRef.current;
    if (session?.dragFrame && (!overlapAuthorityIsCurrent(session) ||
        session.candidates.some(candidate => candidate.bezierHandle && !draggableHandleIds?.has(candidate.bezierHandle.id)))) {
      cancelOverlapSession();
    }
  }, [cancelOverlapSession, draggableHandleIds, overlapAuthorityIsCurrent]);

  const matchesConfirmedDragFrame = useCallback((
    choice: NonNullable<typeof confirmedDragOverlapRef.current>,
    waitForWritableProof = false
  ) => {
    const document = hostAdapter.getCurrentCanonicalDocument();
    return choice.evaluation === evaluation && choice.sourceRevision === document.sourceRevision &&
      choice.compiledDocumentRevision === document.compiledDocumentRevision &&
      choice.scope === hostAdapter.selectionSessionScope &&
      selectionEligibleElementIds.has(choice.elementId) &&
      (!choice.handleId || draggableHandleIds?.has(choice.handleId)) &&
      (!choice.pointOnly || (choice.hiddenExplicitPoint
        ? hiddenExplicitPointIsCurrent({hiddenExplicitPoint:choice.hiddenExplicitPoint,scope:choice.scope},choice.elementId,waitForWritableProof)
        : draggablePointIds?.has(choice.elementId)));
  }, [draggableHandleIds, draggablePointIds, evaluation, hiddenExplicitPointIsCurrent, hostAdapter,
    selectionEligibleElementIds]);

  useLayoutEffect(() => {
    const choice = confirmedDragOverlapRef.current;
    // Readiness may lag pointerdown even though the exact frame still owns the
    // choice. A deferred pointer must re-prove writability when it resolves.
    const waitingForCurrentEvaluation = pendingPointerStateRef.current.kind === "waiting";
    if (choice && ((!showCanvasDraggableTargets && !choice.hiddenExplicitPoint) || canvasModalMode || selectStaleReference ||
        !matchesConfirmedDragFrame(choice, waitingForCurrentEvaluation) ||
        hostAdapter.getCanvasSelectionSnapshot().selectedElementId !== choice.elementId)) {
      if (choice.hiddenExplicitPoint && waitingForCurrentEvaluation) {
        applyPendingPointerTransition(cancelPendingCanvasPointer(pendingPointerStateRef.current));
      } else {
        clearConfirmedDragOverlap();
      }
    }
  }, [applyPendingPointerTransition, canvasModalMode, clearConfirmedDragOverlap, hostAdapter, matchesConfirmedDragFrame,
    selectStaleReference, showCanvasDraggableTargets]);

  const canvasReferenceCopyReady = !canvasModalMode &&
    !isPanning && !isPointDragging && !isBezierHandleDragging && !rectangleSelectionSession &&
    !overlapCandidateSession && pendingPointerState.kind !== "waiting";
  const publishCanvasReferenceCopyReady = hostAdapter.publishCanvasReferenceCopyReady;
  useLayoutEffect(() => {
    publishCanvasReferenceCopyReady?.(canvasReferenceCopyReady);
  }, [canvasReferenceCopyReady, publishCanvasReferenceCopyReady]);

  const hoverSuppressed = Boolean(
    hostAdapter.canvasReferenceCopyPopupOpen ||
    isPanning ||
    isPointDragging ||
    isBezierHandleDragging ||
    rectangleSelectionSession ||
    pendingPointerState.kind === "waiting" ||
    Boolean(canvasModalMode) ||
    overlapCandidateSession ||
    !evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision)
  );

  // This is the identity of the committed factual hit/owner projection,
  // not a second hover-specific geometry model. A new presentation retires
  // both the pending request and the painted highlight before the next paint.
  const hoverAuthority = useMemo(() => ({
    hitFrameAt, identityCandidatesForHits, hoverSuppressed, evaluation,
    compiledDocumentRevision, scope: hostAdapter.selectionSessionScope,
    visibleElementIds, selectionEligibleElementIds,
    panX: canvasViewport.panX, panY: canvasViewport.panY, zoom: canvasViewport.zoom,
    width: viewportSize.width, height: viewportSize.height
  }), [
    hitFrameAt, identityCandidatesForHits, hoverSuppressed, evaluation,
    compiledDocumentRevision, hostAdapter.selectionSessionScope,
    visibleElementIds, selectionEligibleElementIds,
    canvasViewport.panX, canvasViewport.panY, canvasViewport.zoom,
    viewportSize.width, viewportSize.height
  ]);
  useLayoutEffect(() => {
    committedHoverAuthorityRef.current = hoverAuthority;
    clearHoveredElement();
    return () => {
      if (committedHoverAuthorityRef.current === hoverAuthority) {
        committedHoverAuthorityRef.current = null;
        retireHoverRequest();
      }
    };
  }, [hoverAuthority, clearHoveredElement, retireHoverRequest]);

  const scheduleHoverAt = useCallback((screen: ScreenPoint) => {
    if (hoverSuppressed || committedHoverAuthorityRef.current !== hoverAuthority) {
      clearHoveredElement();
      return;
    }
    hoverPointerRef.current = screen;
    if (hoverFrameRef.current !== null) return;
    const request = { cancel: () => {} };
    hoverFrameRef.current = request;
    const resolveCurrentFrame = () => {
      // A canceled callback must not clear or consume a newer frame's
      // pointer. Commit only against the authority that scheduled it.
      if (hoverFrameRef.current !== request ||
          committedHoverAuthorityRef.current !== hoverAuthority) return;
      hoverFrameRef.current = null;
      const pointer = hoverPointerRef.current;
      if (!pointer) return;
      const namedCandidates: CanvasIdentityCandidate[] = [];
      const seen = new Set<ElementId>();
      for (const candidate of identityCandidatesForHits(hitCandidatesAt(pointer, true, true, true), true)) {
        if (seen.has(candidate.elementId) || !candidate.name) continue;
        seen.add(candidate.elementId);
        namedCandidates.push(candidate);
      }
      setHoverIdentityState(namedCandidates.length > 0
        ? { pointer, candidates: namedCandidates }
        : null);
    };
    if (typeof window.requestAnimationFrame === "function") {
      const id = window.requestAnimationFrame(resolveCurrentFrame);
      request.cancel = () => window.cancelAnimationFrame?.(id);
    } else {
      const id = window.setTimeout(resolveCurrentFrame, 0);
      request.cancel = () => window.clearTimeout(id);
    }
  }, [clearHoveredElement, hitCandidatesAt, hoverAuthority, hoverSuppressed, identityCandidatesForHits]);

  useEffect(() => {
    if (!evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision)) return;
    useCadUiStore.getState().setCanvasSelectionEligibility(elements, selectionEligibleElementIds, canvasReadOnlyIds);
  }, [canvasReadOnlyIds, compiledDocumentRevision, elements, evaluationState, selectionEligibleElementIds]);

  useEffect(() => {
    const previous = canvasInvalidationInputsRef.current;
    const fillChanged = previous.showCanvasFills !== undefined && previous.showCanvasFills !== showCanvasFills;
    const hasChanged = previous.evaluation !== null && (
      fillChanged ||
      previous.evaluation !== evaluation ||
      previous.visibleElementIds !== visibleElementIds ||
      previous.selectionEligibleElementIds !== selectionEligibleElementIds ||
      previous.canvasViewport?.panX !== canvasViewport.panX ||
      previous.canvasViewport?.panY !== canvasViewport.panY ||
      previous.canvasViewport?.zoom !== canvasViewport.zoom ||
      previous.viewportSize?.width !== viewportSize.width ||
      previous.viewportSize?.height !== viewportSize.height
    );
    canvasInvalidationInputsRef.current = {
      evaluation,
      visibleElementIds,
      selectionEligibleElementIds,
      canvasViewport: { ...canvasViewport },
      viewportSize: { ...viewportSize },
      showCanvasFills
    };
    const click = clickSelectionGesture.current;
    if (click?.kind === "readonlyPointOverlap" &&
        !sameCanvasClickPresentation(click.presentation, canvasInvalidationInputsRef.current)) cancelReadonlyOverlapClick();
    const session = overlapCandidateSessionRef.current;
    if (!session || (!hasChanged && overlapAuthorityIsCurrent(session) && overlapGeneratedProofsAreCurrent(session))) return;
    cancelOverlapSession();
  }, [
    canvasViewport,
    evaluation,
    cancelOverlapSession,
    overlapAuthorityIsCurrent,
    overlapGeneratedProofsAreCurrent,
    selectionEligibleElementIds,
    visibleElementIds,
    viewportSize,
    showCanvasFills,
    cancelReadonlyOverlapClick
  ]);

  const pendingReadonlyOverlapOriginIsCurrent = useCallback((origin:PendingReadonlyOverlapOrigin) => {
    const document=hostAdapter.getCurrentCanonicalDocument();
    return !origin.cancelled && !canvasModalMode && !selectStaleReference && !isCoordinatePointCreationActive &&
      !hostAdapter.canvasReferenceCopyPopupOpen && document.sourceRevision===origin.sourceRevision &&
      document.compiledDocumentRevision===origin.compiledDocumentRevision && document.sourceText===origin.sourceText &&
      document.docText===origin.sourceText && hostAdapter.selectionSessionScope===origin.scope &&
      origin.showCanvasDraggableTargets===showCanvasDraggableTargets && origin.showCanvasPoints===showCanvasPoints &&
      sameCanvasClickViewport(origin,{canvasViewport,viewportSize}) &&
      (origin.hiddenLayerIds?.size??0)===(hostAdapter.canvasLayerPresentation?.hiddenLayerIds.size??0) &&
      (!origin.hiddenLayerIds||[...origin.hiddenLayerIds].every(id=>hostAdapter.canvasLayerPresentation?.hiddenLayerIds.has(id))) &&
      sameClickSelectionSubject(origin.selectionSubject,useCadUiStore.getState().selectionSubject) &&
      canvasSelectionSnapshotEqual(origin.selectionBefore,hostAdapter.getCanvasSelectionSnapshot());
  }, [hostAdapter,canvasModalMode,selectStaleReference,isCoordinatePointCreationActive,showCanvasDraggableTargets,showCanvasPoints,
    canvasViewport,viewportSize]);

  const readonlyOverlapFrameIsCurrent = useCallback((click: Extract<CanvasClickSelectionGesture, {kind:"readonlyPointOverlap"}>) => {
    const document = hostAdapter.getCurrentCanonicalDocument();
    return !canvasModalMode && !selectStaleReference && !isCoordinatePointCreationActive && !hostAdapter.canvasReferenceCopyPopupOpen &&
      evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision) &&
      document.sourceRevision === click.intent.sourceRevision && document.compiledDocumentRevision === click.intent.compiledDocumentRevision &&
      document.sourceText === click.sourceText && document.docText === click.sourceText &&
      hostAdapter.selectionSessionScope === click.scope && click.showCanvasDraggableTargets === showCanvasDraggableTargets &&
      click.showCanvasPoints === showCanvasPoints &&
      sameCanvasClickPresentation(click.presentation, canvasInvalidationInputsRef.current) &&
      generatedVisibilityTokensAreCurrent(click.generatedVisibilityTokens) &&
      sameClickSelectionSubject(click.selectionSubject, useCadUiStore.getState().selectionSubject) &&
      canvasSelectionSnapshotEqual(click.selectionBefore, hostAdapter.getCanvasSelectionSnapshot()) &&
      canvasReadOnlyIds?.has(click.elementId) === true;
  }, [canvasModalMode, selectStaleReference, isCoordinatePointCreationActive, hostAdapter, evaluationState, compiledDocumentRevision,
    showCanvasDraggableTargets, showCanvasPoints, generatedVisibilityTokensAreCurrent, canvasReadOnlyIds]);

  useEffect(() => {
    const click = clickSelectionGesture.current;
    if (click?.kind === "readonlyPointOverlap" && !readonlyOverlapFrameIsCurrent(click)) cancelReadonlyOverlapClick();
    const origin=deferredBlankGestureRef.current?.readonlyOverlapOrigin;
    if(origin&&!pendingReadonlyOverlapOriginIsCurrent(origin))origin.cancelled=true;
    if (overlapCandidateSession && canvasModalMode) {
      cancelOverlapSession();
    }
  }, [
    canvasModalMode,
    cancelOverlapSession,
    overlapCandidateSession,
    readonlyOverlapFrameIsCurrent, pendingReadonlyOverlapOriginIsCurrent, cancelReadonlyOverlapClick, selectionSubject, selectedElementId, selectedElementIds
  ]);

  const capturePointer = useCallback((viewport: HTMLDivElement, pointerId: number) => {
    try {
      captureLedger.capture(viewport, pointerId);
    } catch (error) {
      // WebViews reject setPointerCapture for an untrusted synthetic pointer
      // id. Keep the DOM event on the production canvas path while preserving
      // the normal error behavior for trusted user input.
      if (
        !syntheticPointerEventRef.current ||
        !(error instanceof DOMException) ||
        error.name !== "NotFoundError"
      ) {
        throw error;
      }
    }
  }, [captureLedger]);

  const createCoordinatePointAtScreen = useCallback((screen: ScreenPoint) => {
    if (!isCoordinatePointCreationActive || viewportSize.width <= 0 || viewportSize.height <= 0) return;
    const pointer = screenToWorld(screen, viewportSize, canvasViewport);
    if (!Number.isFinite(pointer.x) || !Number.isFinite(pointer.y)) return;
    hostAdapter.publishCanvasPointerPosition?.(pointer);
    hostAdapter.createCoordinatePointAtPointer?.(
      canvasGridSettings.snapEnabled
        ? snapWorldPointToGrid(pointer, canvasGridSettings.spacingMm)
        : pointer
    );
  }, [canvasGridSettings.snapEnabled, canvasGridSettings.spacingMm, canvasViewport, hostAdapter, isCoordinatePointCreationActive, viewportSize]);

  const cancelCoordinatePointCreationGesture = useCallback(() => {
    const gesture = coordinatePointCreationGestureRef.current;
    if (!gesture) return;
    captureLedger.release(gesture.pointerId);
    coordinatePointCreationGestureRef.current = null;
  }, [captureLedger]);

  const stopCoordinatePointCreation = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = coordinatePointCreationGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return false;
    captureLedger.release(event.pointerId);
    coordinatePointCreationGestureRef.current = null;
    const movement = Math.hypot(
      event.clientX - gesture.startClientX,
      event.clientY - gesture.startClientY
    );
    if (movement < POINT_DRAG_THRESHOLD_PX) {
      const screen = screenPointForClientCoordinates(event.currentTarget, {
        clientX: gesture.startClientX,
        clientY: gesture.startClientY
      });
      createCoordinatePointAtScreen(screen);
    }
    return true;
  }, [captureLedger, createCoordinatePointAtScreen]);

  useEffect(() => {
    if (!isCoordinatePointCreationActive) cancelCoordinatePointCreationGesture();
  }, [cancelCoordinatePointCreationGesture, isCoordinatePointCreationActive]);

  const beginRectangleSelection = useCallback((
    viewport: HTMLDivElement,
    intent: PendingCanvasPointerIntent,
    start: ScreenPoint,
    canClearOnClick: boolean,
    peakHeldDistance: number,
    onInteriorClick?: () => void
  ) => {
    if (intent.pointerReleased) return;
    capturePointer(viewport, intent.pointerId);
    const current = screenPointForClientCoordinates(viewport, intent.latest);
    const session = {
      pointerId: intent.pointerId,
      start,
      current,
      updateMode: rectangleSelectionModeFor(intent),
      canClearOnClick,
      activated: Math.max(
        peakHeldDistance, Math.hypot(current.x - start.x, current.y - start.y)
      ) >= POINT_DRAG_THRESHOLD_PX
    } satisfies CanvasRectangleSelectionSessionState;
    rectangleSelectionRef.current = session;
    filledInteriorClickRef.current = onInteriorClick ?? null;
    setRectangleSelectionSession(session);
    clearHoveredElement();
  }, [capturePointer, clearHoveredElement]);

  const cancelRectangleSelection = useCallback(() => {
    const session = rectangleSelectionRef.current;
    if (!session) return;
    captureLedger.release(session.pointerId);
    rectangleSelectionRef.current = null;
    filledInteriorClickRef.current = null;
    setRectangleSelectionSession(null);
  }, [captureLedger]);

  const stopRectangleSelection = useCallback((
    event: ReactPointerEvent<HTMLDivElement>,
    commit: boolean
  ) => {
    const session = rectangleSelectionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const current = screenPointForClientCoordinates(event.currentTarget, event);
    const nextSession = {
      ...session,
      current,
      activated: session.activated || Math.hypot(current.x - session.start.x, current.y - session.start.y) >= POINT_DRAG_THRESHOLD_PX
    };
    captureLedger.release(event.pointerId);
    rectangleSelectionRef.current = null;
    const onInteriorClick = filledInteriorClickRef.current;
    filledInteriorClickRef.current = null;
    setRectangleSelectionSession(null);
    if (!commit) return;
    if (nextSession.activated) {
      commitRectangleSelectionAt(nextSession.start, nextSession.current, nextSession.updateMode);
    } else if (onInteriorClick && event.type === "pointerup" && event.button === 0 &&
               !canvasModalMode && !isCoordinatePointCreationActive && !selectStaleReference) {
      onInteriorClick();
    } else if (event.type === "pointerup" && event.button === 0 && nextSession.canClearOnClick &&
               !event.shiftKey && !event.metaKey && !event.ctrlKey &&
               !canvasModalMode && !isCoordinatePointCreationActive && !selectStaleReference) {
      hostAdapter.clearCanvasSelection();
    }
  }, [canvasModalMode, captureLedger, commitRectangleSelectionAt, hostAdapter, isCoordinatePointCreationActive, selectStaleReference]);

  // Normal Canvas selection reserves a Source Editor focus handoff for once the
  // gesture settles. Reference picking, blank clicks, && panning never call this,
  // so they never move focus off the canvas.
  const scheduleEditorFocus = useCallback((pointerId: number, pointerReleased: boolean) => {
    if (pointerReleased) {
      pendingEditorFocusRef.current = null;
      cancelOverlapSession();
      hostAdapter.focusSourceEditor();
      return;
    }
    pendingEditorFocusRef.current = { pointerId };
  }, [cancelOverlapSession, hostAdapter]);

  const resolveEditorFocusReservation = useCallback((pointerId: number) => {
    if (pendingEditorFocusRef.current?.pointerId !== pointerId) return;
    pendingEditorFocusRef.current = null;
    cancelOverlapSessionRef.current();
    hostAdapter.focusSourceEditor();
  }, [hostAdapter]);

  const discardEditorFocusReservation = useCallback((pointerId: number) => {
    if (pendingEditorFocusRef.current?.pointerId === pointerId) {
      pendingEditorFocusRef.current = null;
    }
  }, []);

  useImperativeHandle(ref, () => ({
    hasUnsettledNativeEdit: () => Boolean(pointDragRef.current||bezierHandleDragRef.current||releasedDrag),
    hasProvisionalOverlap: (menuToken) => overlapCandidateSessionRef.current !== null &&
      (menuToken === undefined || overlapCandidateSessionRef.current.menuIdentity === menuToken),
    cancelProvisionalOverlap: (menuToken) =>
      (menuToken === undefined || overlapCandidateSessionRef.current?.menuIdentity === menuToken) &&
      cancelOverlapSession(),
    isCanvasReferenceCopyReady: () => canvasReferenceCopyReady && !clickSelectionGesture.current && !staleReferenceClick.current &&
      !overlapCandidateSessionRef.current && !panDragRef.current &&
      pendingPointerStateRef.current.kind !== "waiting",
    isCanvasEmptyCopyReady: () => canvasReferenceCopyReady && !hostAdapter.canvasReferenceCopyPopupOpen &&
      !clickSelectionGesture.current && !staleReferenceClick.current && !overlapCandidateSessionRef.current &&
      !panDragRef.current && !pointDragRef.current && !bezierHandleDragRef.current && !rectangleSelectionRef.current &&
      pendingPointerStateRef.current.kind !== "waiting",
    isStaleReferenceCopyElementVisible: id => Boolean(selectStaleReference && selectionEligibleElementIds.has(id) &&
      !previewElementIds.has(id)),
    clearPendingCanvasPointerIntent: () => {
      if (!cancelReadonlyOverlapClick() && clickSelectionGesture.current) clickSelectionGesture.current.cancelled = true;
      applyPendingPointerTransition(cancelPendingCanvasPointer(pendingPointerStateRef.current));
    },
    clearEditorFocusReservation: () => {
      pendingEditorFocusRef.current = null;
    },
    finalizeCanvasInteraction: () => {
      clearConfirmedDragOverlap();
      if (!cancelReadonlyOverlapClick() && clickSelectionGesture.current) clickSelectionGesture.current.cancelled = true;
      if (renderDragProjection) cancelGeometryDrag();
      cancelCoordinatePointCreationGesture();
      cancelRectangleSelection();
      cancelOverlapSession();
      clearHoveredElement();
    }
  }), [applyPendingPointerTransition, cancelReadonlyOverlapClick, cancelCoordinatePointCreationGesture, cancelGeometryDrag, cancelRectangleSelection, canvasReferenceCopyReady, clearConfirmedDragOverlap, clearHoveredElement, cancelOverlapSession, hostAdapter.canvasReferenceCopyPopupOpen, previewElementIds, releasedDrag, renderDragProjection, selectStaleReference, selectionEligibleElementIds]);

  const commitPointDrag = useCallback((action: CanvasPointDragAction, retention?: PointGripRetention) => {
    const wasSelected = retention && formalReleasedPoint &&
      hostAdapter.getCanvasSelectionSnapshot().selectedElementId === action.elementId;
    const receipt = canvasDragReleaseReceipt(hostAdapter.movePointElementByDelta(action));
    if (receipt && retention && wasSelected && (action.dx !== 0 || action.dy !== 0)) {
      pendingPointGrip.current = { elementId: action.elementId, receipt, retention };
    }
    return receipt;
  }, [formalReleasedPoint, hostAdapter]);

  /**
   * Resolves an intent only against the current render.  The original pointer
   * carries coordinates && modifiers, never an old hit-test result.  The
   * gesture target is always identified at the pointerdown position
   * (intent.start); intent.latest contributes only the drag delta, so a drag
   * moves the element grabbed at the press position even when the drop
   * position is blank || covers a different element.
   */
  const resolvePrimaryPointerIntent = useCallback((
    intent: PendingCanvasPointerIntent,
    viewport: HTMLDivElement,
    allowGenerated = false,
    deferredBlank?: DeferredBlankGesture
  ) => {
    if (intent.button !== 0 || viewportSize.width <= 0 || viewportSize.height <= 0) return;
    const rect = viewport.getBoundingClientRect();
    const screen = {
      x: intent.start.clientX - rect.left - viewport.clientLeft,
      y: intent.start.clientY - rect.top - viewport.clientTop
    };
    const latestScreen = screenPointForClientCoordinates(viewport, intent.latest);
    const movement = pendingCanvasPointerDistance(intent);
    const beginCapture = () => {
      if (intent.pointerReleased) return;
      capturePointer(viewport, intent.pointerId);
    };
    const focusCanvas = () => viewport.focus();
    if (deferredBlank?.blankOnlyAfterCaptureLoss) {
      // After capture loss never replay an ordinary pending action. Only
      // an unmodified short release that is still truly blank may clear.
      if (!deferredBlank.preserveSelectionOnClick && !canvasModalMode && !isCoordinatePointCreationActive &&
          !isLinePickActive && !isPointPickActive && !isNumericReferencePickActive &&
          !selectStaleReference && !overlapCandidateSessionRef.current && !panDragRef.current &&
          !hitTestBezierHandle(screen, selectedBezierHandles, BEZIER_HANDLE_HIT_RADIUS_PX) &&
          hitCandidatesAt(screen, true).length === 0) {
        focusCanvas();
        hostAdapter.clearCanvasSelection();
      }
      return;
    }
    if (isCoordinatePointCreationActive) {
      focusCanvas();
      clearHoveredElement();
      setPointPickCandidateMenu(null);
      setLinePickCandidateMenu(null);
      setMeasurementCandidateMenu(null);
      if (intent.pointerReleased) {
        if (movement < POINT_DRAG_THRESHOLD_PX) createCoordinatePointAtScreen(screen);
        return;
      }
      beginCapture();
      coordinatePointCreationGestureRef.current = {
        pointerId: intent.pointerId,
        startClientX: intent.start.clientX,
        startClientY: intent.start.clientY
      };
      return;
    }
    let handle = hitTestBezierHandle(
      screen,
      deferredBlank?.preserveSelectionOnClick
        ? selectedBezierHandles.filter(candidate => candidate.curveId === hostAdapter.getCanvasSelectionSnapshot().selectedElementId)
        : selectedBezierHandles,
      BEZIER_HANDLE_HIT_RADIUS_PX
    );

    if (isLinePickActive) {
      const candidates = linePickCandidatesAt(screen);
      focusCanvas();
      if (candidates.length === 1) applyLinePickCandidate(candidates[0]);
      else if (candidates.length > 1) setLinePickCandidateMenu({ screen, candidates });
      else setLinePickCandidateMenu(null);
      setMeasurementCandidateMenu(null);
      setPointPickCandidateMenu(null);
      return;
    }
    if (isPointPickActive) {
      const candidates = hitTestPointPickCandidates(screen, overlayPointPickCandidates, POINT_PICK_CANDIDATE_RADIUS_PX);
      focusCanvas();
      if (candidates.length === 1) applyPointPickCandidate(candidates[0]);
      else if (candidates.length > 1 && hostAdapter.conversionPointPickRequestId !== undefined) {
        openConversionPointMenu(screen, candidates);
      } else if (candidates.length > 1) setPointPickCandidateMenu({ screen, candidates });
      else setPointPickCandidateMenu(null);
      return;
    }
    if (isNumericReferencePickActive && activeNumericReferencePickTarget) {
      const candidates = numericReferenceCandidatesAt(screen);
      focusCanvas();
      if (candidates.length > 0) {
        setMeasurementCandidateMenu({
          screen,
          candidates,
          targetElementId: activeNumericReferencePickTarget.elementId,
          targetParameterKey: activeNumericReferencePickTarget.parameterKey
        });
      } else {
        setMeasurementCandidateMenu(null);
      }
      setPointPickCandidateMenu(null);
      setLinePickCandidateMenu(null);
      return;
    }

    // Pick-owned pointer semantics above are the only left-click path that
    // may run while an explicit Pick session is active. Keep ordinary
    // selection, rectangle selection, overlap activation, and drag setup out
    // of the same gesture; the VS Code host adapter remains the authoritative
    // execution guard for any command that reaches it.
    if (canvasModalMode) {
      focusCanvas();
      return;
    }

    setPointPickCandidateMenu(null);
    setLinePickCandidateMenu(null);
    setMeasurementCandidateMenu(null);
    const chosenDrag = confirmedDragOverlapRef.current;
    if (chosenDrag) clearConfirmedDragOverlap();
    let confirmedElementId: ElementId | undefined;
    const confirmedPoint = chosenDrag?.pointOnly && !intent.modifiers.altKey && !deferredBlank?.preserveSelectionOnClick &&
      selectionModeFor(intent) === "replace" && matchesConfirmedDragFrame(chosenDrag) &&
      hostAdapter.getCanvasSelectionSnapshot().selectedElementId === chosenDrag.elementId &&
      hitCandidatesAt(screen, false).some(hit => hit.kind === "point" && hit.elementId === chosenDrag.elementId);
    if (confirmedPoint) {
      handle = null;
      confirmedElementId = chosenDrag.elementId;
    } else if (draggableHandleIds?.size && !deferredBlank?.preserveSelectionOnClick) {
      const provenHits = hitTestBezierHandles(screen, selectedBezierHandles, BEZIER_HANDLE_HIT_RADIUS_PX)
        .filter(candidate => draggableHandleIds.has(candidate.id));
      if (provenHits.length) {
        const handleOwners = new Set(provenHits.map(candidate => candidate.curveId));
        const geometryHits = hitCandidatesAt(screen, false);
        const otherHits = identityCandidatesForHits(geometryHits).filter(candidate => !handleOwners.has(candidate.elementId));
        const liveChoice = chosenDrag && !chosenDrag.pointOnly && matchesConfirmedDragFrame(chosenDrag) &&
          chosenDrag.elementId === hostAdapter.getCanvasSelectionSnapshot().selectedElementId ? chosenDrag : null;
        const chosenHandle = liveChoice?.handleId ? provenHits.find(candidate => candidate.id === liveChoice.handleId) : undefined;
        const chosenGeometry = !chosenHandle && liveChoice && !liveChoice.handleId
          ? otherHits.find(candidate => candidate.elementId === liveChoice.elementId) : undefined;
        if (chosenHandle) handle = chosenHandle;
        else if (chosenGeometry) {
          handle = null;
          confirmedElementId = chosenGeometry.elementId;
        } else if (provenHits.length + otherHits.length > 1) {
          focusCanvas();
          const handles = provenHits.map((candidate): CanvasIdentityCandidate => ({
            elementId: candidate.curveId,
            name: interactiveOverlayIdentityCandidatesById.get(candidate.curveId)?.name ?? null,
            kind: "bezierCurve",
            representativeScreen: candidate.control,
            bezierHandle: candidate
          }));
          openOverlapSession(screen, [...handles, ...otherHits], selectionModeFor(intent));
          return;
        } else handle = provenHits[0]!;
      }
    }
    if (handle) {
      focusCanvas();
      const selectionMode = selectionModeFor(intent);
      const dragUi = useCadUiStore.getState();
      const replacesSelection = selectionMode === "replace" && draggableHandleIds?.has(handle.id);
      if (replacesSelection ? dragUi.canvasReadOnlyElementIds?.has(handle.curveId)
          : canvasSelectionContainsReadOnly(dragUi, handle.curveId)) return;
      hostAdapter.selectElement(handle.curveId, selectionMode);
      if (replacesSelection && canvasSelectionContainsReadOnly(useCadUiStore.getState(), handle.curveId)) return;
      const dragBase = currentBezierHandleDragBase(handle.curveId);
      if (!dragBase) {
        scheduleEditorFocus(intent.pointerId, intent.pointerReleased);
        return;
      }
      const lockedBezierGestureId = handle.role === "start" && hostAdapter.lockedBezierStartLengthIds?.has(handle.curveId)
        ? ++nextLockedBezierGestureId : undefined;
      if (intent.pointerReleased) {
        const shiftHeldAtRelease = deferredPointerReleaseShiftRef.current?.pointerId === intent.pointerId
          ? deferredPointerReleaseShiftRef.current.shiftKey
          : intent.modifiers.shiftKey;
        if (movement >= DEFERRED_BEZIER_HANDLE_DRAG_THRESHOLD_PX) {
          if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "release-mutation-attempted", eventType: "pointerup",
            pointerId: intent.pointerId, dragKind: "bezier-handle", targetElementId: handle.curveId,
            clientX: intent.latest.clientX, clientY: intent.latest.clientY, movementPx: movement });
          hostAdapter.moveBezierHandleByDelta({
            elementId: handle.curveId,
            bezierHandleRole: handle.role,
            lockedBezierGestureId,
            intermediatePointId: handle.intermediatePointId,
            dx: (intent.latest.clientX - intent.start.clientX) / canvasViewport.zoom,
            dy: -(intent.latest.clientY - intent.start.clientY) / canvasViewport.zoom,
            angleLocked: lockedBezierGestureId !== undefined || shiftHeldAtRelease,
            distanceLocked: false,
            commitMode: "commit",
            baseElements: dragBase.baseElements,
            baseEvaluation: dragBase.baseEvaluation
          });
        }
        scheduleEditorFocus(intent.pointerId, true);
        return;
      }
      scheduleEditorFocus(intent.pointerId, false);
      beginCapture();
      const compiled = hostAdapter.compiledDocument;
      const plan = lockedBezierGestureId === undefined && renderDragProjection && !hostAdapter.runtimeElementIds?.has(handle.curveId) &&
        (!evaluationState || evaluationState.status === "ready" || evaluationState.status === "idle")
        ? prepareBezierDragLabels(compiled, dragBase.visualBaseEvaluation, handle.curveId,
            new Set(overlayTexts.map(label => label.text.elementId)))
        : null;
      bezierHandleDragRef.current = {
        lockedBezierGestureId,
        labelPreview: plan ? {
          plan, compiled, formalTexts: overlayTexts,
          provenTexts: new Set(overlayTexts.filter(({ text }) => plan.has(text.elementId)).map(({ text }) => text)),
          origin: dragBase,
          evaluationRequestRevision: evaluationState?.evaluationRequestRevision
        } : undefined,
        pointerId: intent.pointerId,
        elementId: handle.curveId,
        role: handle.role,
        intermediatePointId: handle.intermediatePointId,
        startClientX: intent.start.clientX,
        startClientY: intent.start.clientY,
        lastClientX: intent.latest.clientX,
        lastClientY: intent.latest.clientY,
        zoom: canvasViewport.zoom,
        ...dragBase
      };
      setIsBezierHandleDragging(true);
      return;
    }

    const selectionMode = selectionModeFor(intent);
    const includeGenerated = allowGenerated && !intent.pointerReleased;
    const shortClick = Math.max(movement, deferredBlank?.peakHeldDistance ?? 0) < POINT_DRAG_THRESHOLD_PX;
    const hitFrame = hitFrameAt(screen, includeGenerated, !selectStaleReference && shortClick, !selectStaleReference && shortClick);
    const allHits = hitFrame.hits;
    const hitCandidates = confirmedElementId ? allHits.filter(candidate => candidate.elementId === confirmedElementId) : allHits;
    // These one-shot grips do not reorder an ordinary short-click menu.
    const identityCandidates = identityCandidatesForHits(
      confirmedPoint && (chosenDrag.afterRelease || chosenDrag.hiddenExplicitPoint || chosenDrag.mixedExplicitPoint)
        ? allHits : hitCandidates,
      includeGenerated
    );
    const frontmostCandidate = hitCandidates[0];
    const pendingReadonlyOrigin=deferredBlank?.readonlyOverlapOrigin;
    if(pendingReadonlyOrigin?.candidates&&(!pendingReadonlyOverlapOriginIsCurrent(pendingReadonlyOrigin)||
      screen.x!==pendingReadonlyOrigin.anchor.x||screen.y!==pendingReadonlyOrigin.anchor.y||
      !sameOrderedCanvasOverlapCandidates(identityCandidates,pendingReadonlyOrigin.candidates)))return;

    if (frontmostCandidate && !intent.pointerReleased && showCanvasFills &&
        !hitFrame.hasNonFillHit) {
      focusCanvas();
      // Until release, keep the same rectangle gesture as an unfilled interior.
      // Reuse the ordinary click candidates, but never create a copy/drag proof
      // from a fill-only target. Any presentation change invalidates the click.
      const presentation = canvasInvalidationInputsRef.current;
      const generated = includeGenerated ? generatedHitEligibility?.get(frontmostCandidate.elementId) : undefined;
      beginRectangleSelection(viewport, intent, screen, false, deferredBlank?.peakHeldDistance ?? 0, () => {
        const current = canvasInvalidationInputsRef.current;
        if (!sameCanvasClickPresentation(current, presentation)) return;
        if (identityCandidates.length > 1) openOverlapSession(screen, identityCandidates, selectionMode);
        else if (generated) hostAdapter.generatedSelection?.onSelect(
          generated.generatedElementId, selectionMode === "replace" ? undefined : selectionMode
        );
        else {
          hostAdapter.selectElement(frontmostCandidate.elementId, selectionMode);
          scheduleEditorFocus(intent.pointerId, true);
        }
      });
      return;
    }
    if (!frontmostCandidate) {
      focusCanvas();
      const mode = rectangleSelectionModeFor(intent);
      // Deferred/modifier paths may omit generated hits for selection. A
      // visible generated hit still isn't empty Canvas.
      const canClearOnClick = mode === "replace" && !selectStaleReference && !deferredBlank?.preserveSelectionOnClick &&
        (includeGenerated || hitCandidatesAt(screen, true, !selectStaleReference).length === 0);
      const peakHeldDistance = deferredBlank?.peakHeldDistance ?? 0;
      if (intent.pointerReleased) {
        const release = deferredBlank?.release;
        const end = release ? screenPointForClientCoordinates(viewport, release) : latestScreen;
        if (Math.max(peakHeldDistance, Math.hypot(end.x - screen.x, end.y - screen.y)) >= POINT_DRAG_THRESHOLD_PX) {
          commitRectangleSelectionAt(screen, end, mode);
        } else if (canClearOnClick && release?.unmodifiedPrimary) {
          hostAdapter.clearCanvasSelection();
        }
      } else {
        beginRectangleSelection(viewport, intent, screen, canClearOnClick, peakHeldDistance);
      }
      return;
    }

    const generated = includeGenerated ? generatedHitEligibility?.get(frontmostCandidate.elementId) : undefined;
    if (generated) {
      focusCanvas();
      clickSelectionGesture.current = {
        kind: "generated", intent, selectionMode, visibilityToken: generated.visibilityToken, elementId: generated.generatedElementId
      };
      beginCapture();
      return;
    }
    const isPointCandidate = frontmostCandidate.kind === "point";
    // A read-only materialized point cannot own a drag. The ordinary
    // mixed-point choice is instead admitted by the same click-only gesture
    // lifecycle used by generated selection, without changing selection yet.
    if (isPointCandidate && canvasReadOnlyIds?.has(frontmostCandidate.elementId) &&
        identityCandidates.length > 1 && hasEditableOverlapPoint(identityCandidates, frontmostCandidate.elementId)) {
      if(deferredBlank?.wasDeferred&&(!pendingReadonlyOrigin||!pendingReadonlyOverlapOriginIsCurrent(pendingReadonlyOrigin)||
        screen.x!==pendingReadonlyOrigin.anchor.x||screen.y!==pendingReadonlyOrigin.anchor.y))return;
      focusCanvas();
      if (intent.pointerReleased) {
        if (shortClick) openOverlapSession(screen, identityCandidates, selectionMode);
        return;
      }
      const document = hostAdapter.getCurrentCanonicalDocument();
      clickSelectionGesture.current = {
        kind: "readonlyPointOverlap", intent, elementId: frontmostCandidate.elementId, selectionMode,
        // Deferred input may have already moved beyond the click threshold
        // while the fresh frame was unavailable, then returned to its origin.
        cancelled: !shortClick,
        presentation: canvasInvalidationInputsRef.current, anchor: screen,
        generatedVisibilityTokens: generatedVisibilityTokensFor(identityCandidates), candidates: identityCandidates, includeGenerated, selectionBefore: hostAdapter.getCanvasSelectionSnapshot(),
        selectionSubject: useCadUiStore.getState().selectionSubject,
        sourceText: document.sourceText, scope: hostAdapter.selectionSessionScope, showCanvasDraggableTargets, showCanvasPoints
      };
      beginCapture();
      return;
    }
    if (identityCandidates.length > 1 && (!isPointCandidate || (intent.pointerReleased && movement < POINT_DRAG_THRESHOLD_PX))) {
      focusCanvas();
      openOverlapSession(screen, identityCandidates, selectionMode);
      return;
    }

    const elementId = frontmostCandidate.elementId;

    focusCanvas();
    const overlapSelectionBefore = identityCandidates.length > 1
      ? hostAdapter.getCanvasSelectionSnapshot()
      : undefined;
    if (identityCandidates.length > 1 && isPointCandidate && !intent.pointerReleased && overlapSelectionBefore) {
      previewOverlapSelection(overlapSelectionBefore, elementId, selectionMode);
    } else {
      hostAdapter.selectElement(elementId, selectionMode);
      if (selectionMode === "replace") rememberReferenceCopyClick(elementId, screen);
    }
    if (canvasSelectionContainsReadOnly(useCadUiStore.getState(), elementId) ||
        !interactiveOverlayPoints.some(({ point }) => point.elementId === elementId)) {
      // A point which cannot start a drag must not swallow the provisional
      // overlap choice. Open the existing selection session with its original
      // snapshot; the selected drawable remains read-only.
      if (overlapSelectionBefore && isPointCandidate &&
          openOverlapSession(screen, identityCandidates, selectionMode, overlapSelectionBefore)) return;
      scheduleEditorFocus(intent.pointerId, intent.pointerReleased);
      return;
    }
    const retainSelectionOnCommit: PointGripRetention | undefined = selectionMode === "replace" && !intent.modifiers.altKey
      ? showCanvasDraggableTargets && draggablePointIds?.has(elementId) === true ? "marker"
        : confirmedPoint && chosenDrag.hiddenExplicitPoint && chosenDrag.elementId === elementId &&
          !intent.modifiers.ctrlKey && !intent.modifiers.metaKey && !intent.modifiers.shiftKey
          ? { hiddenExplicitPoint: chosenDrag.hiddenExplicitPoint, scope: chosenDrag.scope }
          : undefined
      : undefined;
    const dragBase = currentDocumentDragBase();
    const dragElement = dragBase.baseElements.find(element => element.id === elementId);
    const mixedPolar = dragElement && hostAdapter.mixedPolarDragFor?.(dragElement);
    if (mixedPolar === null || (mixedPolar && !dragBase.baseEvaluation)) {
      if (overlapSelectionBefore && isPointCandidate &&
          openOverlapSession(screen, identityCandidates, selectionMode, overlapSelectionBefore)) return;
      scheduleEditorFocus(intent.pointerId, intent.pointerReleased);
      return;
    }
    const relativePathGestureId=hostAdapter.relativePathStationIds?.has(elementId)?++nextLockedBezierGestureId:undefined;
    const relativePathTrace=relativePathGestureId===undefined?undefined:
      intent.trace??appendCanvasPointerTrace([intent.start],[intent.latest]);
    const relativeMovement=relativePathTrace?relativePathTrace.some(sample=>
      Math.hypot(sample.clientX-intent.start.clientX,sample.clientY-intent.start.clientY)>=POINT_DRAG_THRESHOLD_PX):false;
    const originWorldPoint = pointWorldPositionFor(evaluation, elementId) ??
      pointWorldPositionFor(dragBase.baseEvaluation, elementId);
    if (intent.pointerReleased) {
      if(relativePathGestureId!==undefined&&relativePathTrace){
        const samples=canvasPointerWorldSamples(relativePathTrace,canvasViewport.zoom);
        if(relativeMovement&&samples)commitPointDrag({elementId,dx:0,dy:0,
          relativePathMotion:{gestureId:relativePathGestureId,samples},
          dragCompiledDocument:dragBase.dragCompiledDocument,angleLocked:false,distanceLocked:false,commitMode:"commit",
          baseElements:dragBase.baseElements,baseEvaluation:dragBase.baseEvaluation});
      }else if (movement >= POINT_DRAG_THRESHOLD_PX) {
        const worldDelta = pointDragDeltaForScreenDisplacement({
          originWorldPoint,
          screenDx: intent.latest.clientX - intent.start.clientX,
          screenDy: intent.latest.clientY - intent.start.clientY,
          zoom: canvasViewport.zoom,
          shiftKey: !mixedPolar && intent.modifiers.shiftKey,
          snapEnabled: !mixedPolar && canvasGridSettings.snapEnabled,
          spacingMm: canvasGridSettings.spacingMm
        });
        if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "release-mutation-attempted", eventType: "pointerup",
          pointerId: intent.pointerId, dragKind: "point", targetElementId: elementId,
          clientX: intent.latest.clientX, clientY: intent.latest.clientY, movementPx: movement });
        commitPointDrag({
          elementId,
          dx: worldDelta.dx,
          dy: worldDelta.dy,
          mixedPolar,
          dragCompiledDocument: dragBase.dragCompiledDocument,
          angleLocked: false,
          distanceLocked: false,
          commitMode: "commit",
          baseElements: dragBase.baseElements,
          baseEvaluation: dragBase.baseEvaluation
        }, retainSelectionOnCommit);
      }
      scheduleEditorFocus(intent.pointerId, true);
      return;
    }
    scheduleEditorFocus(intent.pointerId, false);
    beginCapture();
    pointDragRef.current = {
      pointerId: intent.pointerId,
      elementId,
      startClientX: intent.start.clientX,
      startClientY: intent.start.clientY,
      lastClientX: relativePathTrace?intent.latest.clientX:intent.start.clientX,
      lastClientY: relativePathTrace?intent.latest.clientY:intent.start.clientY,
      zoom: canvasViewport.zoom,
      originWorldPoint,
      dragActivated: relativeMovement,
      mixedPolar,
      relativePathGestureId,
      relativePathTrace,
      ...(retainSelectionOnCommit ? { retainSelectionOnCommit } : {}),
      ...dragBase,
      ...(identityCandidates.length > 1 && isPointCandidate && overlapSelectionBefore ? {
        overlapCandidates: identityCandidates,
        overlapSelectionBefore,
        overlapSelectionMode: selectionMode
      } : {})
    };
    setPointDragFeedback(mixedPolar||relativePathTrace ? null : {
      origin: screen,
      current: screen,
      shiftKey: shiftKeyRef.current
    });
    setIsPointDragging(true);
    if(relativeMovement&&pointDragRef.current)previewPointDragAtLastPointer(pointDragRef.current);
  }, [
    activeNumericReferencePickTarget,
    canvasReadOnlyIds,
    hasEditableOverlapPoint,
    pendingReadonlyOverlapOriginIsCurrent,
    generatedVisibilityTokensFor,
    showCanvasPoints,
    applyLinePickCandidate,
    applyPointPickCandidate,
    openConversionPointMenu,
    beginRectangleSelection,
    commitPointDrag,
    previewPointDragAtLastPointer,
    showCanvasFills,
    canvasViewport.zoom,
    canvasGridSettings.snapEnabled,
    canvasGridSettings.spacingMm,
    capturePointer,
    commitRectangleSelectionAt,
    currentBezierHandleDragBase,
    currentDocumentDragBase,
    createCoordinatePointAtScreen,
    clearHoveredElement,
    isLinePickActive,
    isNumericReferencePickActive,
    isPointPickActive,
    canvasModalMode,
    isCoordinatePointCreationActive,
    linePickCandidatesAt,
    numericReferenceCandidatesAt,
    hitCandidatesAt,
    hitFrameAt,
    generatedHitEligibility,
    identityCandidatesForHits,
    overlayPointPickCandidates,
    overlayTexts,
    renderDragProjection,
    interactiveOverlayPoints,
    evaluation,
    evaluationState,
    scheduleEditorFocus,
    selectStaleReference,
    selectedBezierHandles,
    hostAdapter,
    clearConfirmedDragOverlap,
    draggableHandleIds,
    draggablePointIds,
    showCanvasDraggableTargets,
    interactiveOverlayIdentityCandidatesById,
    matchesConfirmedDragFrame,
    openOverlapSession,
    previewOverlapSelection,
    viewportSize.height,
    viewportSize.width,
    rememberReferenceCopyClick,
    observeNativeReleasePointer,
    onNativeReleasePointerObservation
  ]);

  const staleTargetHintAt = (event: ReactPointerEvent<HTMLDivElement>): ElementId | null => {
    const rect = event.currentTarget.getBoundingClientRect();
    const screen = {
      x: event.clientX - rect.left - event.currentTarget.clientLeft,
      y: event.clientY - rect.top - event.currentTarget.clientTop
    };
    const handle = hitTestBezierHandle(screen, selectedBezierHandles, BEZIER_HANDLE_HIT_RADIUS_PX);
    if (handle) return handle.curveId;
    // Protect the same frontmost authored target that the presented ordinary
    // frame would choose, not a shape-kind winner from an auxiliary hit path.
    // Generated edit identities still require their dedicated replay authority.
    return hitCandidatesAt(screen, false, true)[0]?.elementId ?? null;
  };

  const terminalPendingPointer = useCallback((message: string) => {
    const transition = cancelPendingCanvasPointer(pendingPointerStateRef.current);
    applyPendingPointerTransition(transition);
    hostAdapter.setCommandErrorMessage(message);
  }, [applyPendingPointerTransition, hostAdapter]);

  useEffect(() => {
    if (pendingPointerState.kind !== "waiting") return;
    const intent = pendingPointerState.intent;
    const documentState = hostAdapter.getCurrentCanonicalDocument();
    if (documentState.docText !== documentState.sourceText) {
      terminalPendingPointer(hostAdapter.presentation?.text(
        "canvas.pending.syntaxError",
        "DSLの構文エラーを修復してからキャンバス操作を実行してください。"
      ) ?? "DSLの構文エラーを修復してからキャンバス操作を実行してください。");
      return;
    }
    if (
      documentState.sourceRevision !== intent.sourceRevision ||
      documentState.compiledDocumentRevision !== intent.compiledDocumentRevision
    ) {
      applyPendingPointerTransition(retargetPendingCanvasPointer(
        pendingPointerStateRef.current,
        documentState.sourceRevision,
        documentState.compiledDocumentRevision
      ));
      return;
    }
    if (
      evaluationState?.evaluationRevision === compiledDocumentRevision &&
      evaluationState.status === "failed"
    ) {
      terminalPendingPointer(hostAdapter.presentation?.text(
        "canvas.pending.evaluationFailed",
        "評価に失敗したためキャンバス操作を続行できませんでした。"
      ) ?? "評価に失敗したためキャンバス操作を続行できませんでした。");
      return;
    }
    if (!evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision)) return;
    if (intent.staleTargetHint && !documentState.elements.some((element) => element.id === intent.staleTargetHint)) {
      terminalPendingPointer(hostAdapter.presentation?.text(
        "canvas.pending.targetDeleted",
        "操作対象が更新中に削除されたためキャンバス操作を取り消しました。"
      ) ?? "操作対象が更新中に削除されたためキャンバス操作を取り消しました。");
      return;
    }
    const deferredBlank = deferredBlankGestureRef.current;
    const resolved = applyPendingPointerTransition(resolvePendingCanvasPointer(pendingPointerStateRef.current));
    const viewport = canvasFocusRef.current;
    if (resolved && viewport) {
      resolvePrimaryPointerIntent(
        resolved, viewport, false, deferredBlank?.pointerId === resolved.pointerId ? deferredBlank : undefined
      );
      if (onNativeReleasePointerObservation) observeResolvedPointerDrag(resolved.pointerId);
      if (deferredPointerReleaseShiftRef.current?.pointerId === resolved.pointerId) {
        deferredPointerReleaseShiftRef.current = null;
      }
    }
  }, [
    applyPendingPointerTransition,
    canvasFocusRef,
    evaluationState,
    compiledDocumentRevision,
    hostAdapter,
    pendingPointerState,
    resolvePrimaryPointerIntent,
    observeResolvedPointerDrag,
    onNativeReleasePointerObservation,
    terminalPendingPointer
  ]);

  useEffect(() => {
    if (pendingPointerState.kind !== "waiting") return;
    const pointerId = pendingPointerState.intent.pointerId;
    const timeout = window.setTimeout(() => {
      if (pendingPointerStateRef.current.kind !== "waiting" || pendingPointerStateRef.current.intent.pointerId !== pointerId) return;
      terminalPendingPointer(hostAdapter.presentation?.text(
        "canvas.pending.timeout",
        "評価の待機がタイムアウトしたためキャンバス操作を取り消しました。"
      ) ?? "評価の待機がタイムアウトしたためキャンバス操作を取り消しました。");
    }, Math.max(0, pendingPointerState.intent.deadlineAt - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [hostAdapter.presentation, pendingPointerState, terminalPendingPointer]);

  useEffect(() => () => {
    const drag = pointDragRef.current ?? bezierHandleDragRef.current;
    pointDragRef.current = null;
    bezierHandleDragRef.current = null;
    if (drag) captureLedger.release(drag.pointerId);
    retireClickSelectionGesture();
    const transition = cancelPendingCanvasPointer(pendingPointerStateRef.current);
    if (transition.releasePointerId !== undefined) captureLedger.release(transition.releasePointerId);
    pendingPointerStateRef.current = transition.state;
    cancelRectangleSelection();
    cancelOverlapSessionRef.current();
    spaceInput.current.release();
    clearPendingSpacePickApply();
    panDragRef.current = null;
  }, [cancelRectangleSelection, clearPendingSpacePickApply, captureLedger, retireClickSelectionGesture]);

  const stopPanningSession = useCallback((pointerId?: number, captureTarget?: HTMLDivElement) => {
    const pan = panDragRef.current;
    if (!pan || (pointerId !== undefined && pan.pointerId !== pointerId)) return;
    const target = captureTarget ?? canvasFocusRef.current;
    try {
      target?.releasePointerCapture(pan.pointerId);
    } catch {
      // Pointer capture can already be gone after pointercancel/lostpointercapture.
    }
    panDragRef.current = null;
    setIsPanning(false);
  }, [canvasFocusRef]);

  const stopPanning = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    stopPanningSession(event.pointerId, event.currentTarget);
  }, [stopPanningSession]);

  useEffect(() => {
    const ownerDocument = canvasFocusRef.current?.ownerDocument;
    const hidden = () => {
      if (ownerDocument?.visibilityState === "hidden") cancelReadonlyOverlapClick();
    };
    window.addEventListener("blur", cancelReadonlyOverlapClick);
    ownerDocument?.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("blur", cancelReadonlyOverlapClick);
      ownerDocument?.removeEventListener("visibilitychange", hidden);
    };
  }, [canvasFocusRef, cancelReadonlyOverlapClick]);

  const handleCanvasBlur = useCallback((event: ReactFocusEvent<HTMLDivElement>) => {
    const destination = event.relatedTarget;
    if (!(destination instanceof Element) || !event.currentTarget.contains(destination)) cancelReadonlyOverlapClick();
    if (conversionPointMenuRef.current &&
        (!(destination instanceof Element) || !event.currentTarget.contains(destination))) updateConversionPointMenu(null);
    if (destination instanceof Element &&
        !event.currentTarget.contains(destination) &&
        !destination.closest(".canvas-overlap-candidate-menu--ordinary")) {
      cancelOverlapSessionRef.current();
    }
    spaceInput.current.release();
    clearPendingSpacePickApply();
    if (panDragRef.current?.mode === "space-primary") stopPanningSession();
  }, [cancelReadonlyOverlapClick, clearPendingSpacePickApply, stopPanningSession, updateConversionPointMenu]);

  useEffect(() => {
    if (!hostAdapter.spacePrimaryPanEnabled) {
      spaceInput.current.release();
      clearPendingSpacePickApply();
      return;
    }
    const clearSpace = () => {
      spaceInput.current.release();
      clearPendingSpacePickApply();
      if (panDragRef.current?.mode === "space-primary") stopPanningSession();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (!isCanvasSpaceKey(event)) return;
      spaceInput.current.release();
      if (panDragRef.current?.mode === "space-primary") stopPanningSession();
      applyPendingSpacePickRef.current();
    };
    window.addEventListener("keyup", onKeyUp, { capture: true });
    window.addEventListener("blur", clearSpace);
    return () => {
      window.removeEventListener("keyup", onKeyUp, { capture: true });
      window.removeEventListener("blur", clearSpace);
      clearSpace();
    };
  }, [clearPendingSpacePickApply, hostAdapter.spacePrimaryPanEnabled, stopPanningSession]);

  const stopPointDragging = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = pointDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    if (!dragIsCurrent(drag)) {
      cancelGeometryDrag(event.pointerId);
      return;
    }
    pointDragRef.current = null;
    captureLedger.release(event.pointerId);
    setVisualDragAction(null);

    const screenDx = event.clientX - drag.startClientX;
    const screenDy = event.clientY - drag.startClientY;
    const movement = Math.hypot(screenDx, screenDy);
    const relativeTrace=drag.relativePathTrace?appendCanvasPointerTrace(drag.relativePathTrace,
      [...(event.nativeEvent.getCoalescedEvents?.()??[]),event]):undefined;
    const dragActivated = drag.dragActivated || movement >= POINT_DRAG_THRESHOLD_PX ||
      !!relativeTrace?.some(sample=>Math.hypot(sample.clientX-drag.startClientX,sample.clientY-drag.startClientY)>=POINT_DRAG_THRESHOLD_PX);
    if (drag.overlapCandidates && drag.overlapSelectionBefore && !dragActivated) {
      const rect = event.currentTarget.getBoundingClientRect();
      const screen = {
        x: drag.startClientX - rect.left - event.currentTarget.clientLeft,
        y: drag.startClientY - rect.top - event.currentTarget.clientTop
      };
      clearPointDragFeedback();
      setIsPointDragging(false);
      discardEditorFocusReservation(event.pointerId);
      openOverlapSession(
        screen,
        drag.overlapCandidates,
        drag.overlapSelectionMode ?? "replace",
        drag.overlapSelectionBefore
      );
      return;
    }
    if (!dragActivated) {
      clearPointDragFeedback();
      setIsPointDragging(false);
      return;
    }
    if (drag.overlapSelectionBefore) {
      finalizeOverlapSelection(drag.overlapSelectionBefore);
    }
    if(drag.relativePathGestureId!==undefined&&relativeTrace){
      const samples=canvasPointerWorldSamples(relativeTrace,drag.zoom);
      if(samples)commitPointDrag({elementId:drag.elementId,dx:0,dy:0,
        relativePathMotion:{gestureId:drag.relativePathGestureId,samples},dragCompiledDocument:drag.dragCompiledDocument,
        angleLocked:false,distanceLocked:false,commitMode:"commit",baseElements:drag.baseElements,baseEvaluation:drag.baseEvaluation});
      else hostAdapter.cancelLockedBezierStartLength?.(drag.relativePathGestureId);
      clearPointDragFeedback();setIsPointDragging(false);return;
    }
    const worldDelta = pointDragDeltaForScreenDisplacement({
      originWorldPoint: drag.originWorldPoint,
      screenDx,
      screenDy,
      zoom: drag.zoom,
      shiftKey: !drag.mixedPolar && shiftKeyRef.current,
      snapEnabled: !drag.mixedPolar && canvasGridSettings.snapEnabled,
      spacingMm: canvasGridSettings.spacingMm
    });

    if (!renderDragProjection || worldDelta.dx !== 0 || worldDelta.dy !== 0) {
      const action: CanvasPointDragAction = {
        elementId: drag.elementId,
        dx: worldDelta.dx,
        dy: worldDelta.dy,
        mixedPolar: drag.mixedPolar,
        dragCompiledDocument: drag.dragCompiledDocument,
        angleLocked: false,
        distanceLocked: false,
        commitMode: "commit",
        baseElements: drag.baseElements,
        baseEvaluation: drag.baseEvaluation
      };
      if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "release-mutation-attempted", eventType: "pointerup",
        pointerId: drag.pointerId, dragKind: "point", targetElementId: drag.elementId,
        clientX: event.clientX, clientY: event.clientY, movementPx: movement });
      const receipt = commitPointDrag(action, drag.retainSelectionOnCommit);
      if (renderDragProjection && receipt) setReleasedDrag({
        action: { ...action, baseEvaluation: drag.visualBaseEvaluation }, receipt
      });
    }

    cancelHostDragPreview?.();
    clearPointDragFeedback();
    setIsPointDragging(false);
  };

  const stopBezierHandleDragging = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = bezierHandleDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    if (!dragIsCurrent(drag)) {
      cancelGeometryDrag(event.pointerId);
      return;
    }
    bezierHandleDragRef.current = null;
    captureLedger.release(event.pointerId);
    if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "release-mutation-attempted", eventType: "pointerup",
      pointerId: drag.pointerId, dragKind: "bezier-handle", targetElementId: drag.elementId,
      clientX: event.clientX, clientY: event.clientY,
      movementPx: Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) });
    moveBezierHandleDragAt(drag, event.clientX, event.clientY, "commit");
    cancelHostDragPreview?.();
    setVisualDragAction(null);
    shiftKeyRef.current = false;
    setIsBezierHandleDragging(false);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "handler-reached", eventType: "pointerdown", pointerId: event.pointerId,
      clientX: event.clientX, clientY: event.clientY });
    if (hostAdapter.canvasReferenceCopyPopupOpen) {
      if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "rejected", eventType: "pointerdown", pointerId: event.pointerId,
        condition: "reference-copy-popup-open" });
      return;
    }
    if (!claimPrimaryPointerDown(event)) {
      if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "rejected", eventType: "pointerdown", pointerId: event.pointerId,
        condition: "duplicate-primary-pointer" });
      return;
    }
    markReactPointerEvent(event);
    pendingPointGrip.current = null;
    if (conversionPointMenuRef.current) updateConversionPointMenu(null);
    cancelReadonlyOverlapClick();
    if (event.button === 0) retireClickSelectionGesture();
    if (event.button === 0 && renderDragProjection) cancelGeometryDrag();
    const spacePanActive = hostAdapter.spacePrimaryPanEnabled && spaceInput.current.held;
    const confirmedOverlap = confirmedDragOverlapRef.current;
    if (confirmedOverlap && (event.button !== 0 || spacePanActive || canvasModalMode || selectStaleReference ||
        (confirmedOverlap.hiddenExplicitPoint && pendingPointerStateRef.current.kind === "waiting"))) {
      clearConfirmedDragOverlap();
    }
    if (event.button === 0 && spacePanActive) {
      if (!canvasPointerBoundaryFallbackShouldRun(
        (event.nativeEvent ?? event) as unknown as PointerEvent
      )) {
        if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "rejected", eventType: "pointerdown", pointerId: event.pointerId,
          condition: "native-pointer-boundary-fallback-rejected" });
        return;
      }
      event.preventDefault();
      cancelOverlapSession();
      clearPendingSpacePickApply();
      if (pendingPointerStateRef.current.kind === "waiting") {
        applyPendingPointerTransition(cancelPendingCanvasPointer(pendingPointerStateRef.current));
      }
      setMeasurementCandidateMenu(null);
      event.currentTarget.setPointerCapture(event.pointerId);
      panDragRef.current = {
        pointerId: event.pointerId,
        lastX: event.clientX,
        lastY: event.clientY,
        mode: "space-primary"
      };
      setIsPanning(true);
      if (onNativeReleasePointerObservation) observeResolvedPointerDrag(event.pointerId);
      return;
    }
    if (event.button === 0 && hostAdapter.spacePrimaryPanEnabled && spaceInput.current.held) return;
    if (event.button === 0 && selectStaleReference) {
      staleReferenceClick.current = null;
      if (!canvasReferenceCopyReady || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
          !canvasPointerBoundaryFallbackShouldRun(event.nativeEvent ?? event as unknown as Event)) {
        if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "rejected", eventType: "pointerdown", pointerId: event.pointerId,
          condition: "stale-reference-click-guard-rejected" });
        return;
      }
      event.preventDefault();
      cancelOverlapSession();
      event.currentTarget.focus();
      staleReferenceClick.current = {
        pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, select: selectStaleReference
      };
      if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "admitted", eventType: "pointerdown", pointerId: event.pointerId,
        dragKind: "generated-selection" });
      return;
    }
    const flushResult = hostAdapter.flushSourceEditorOnCanvasPointerDown();
    if (flushResult === "blocked-composition") {
      if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "rejected", eventType: "pointerdown", pointerId: event.pointerId,
        condition: "source-editor-composition-blocked" });
      hostAdapter.setCommandErrorMessage(
        hostAdapter.presentation?.text(
          "canvas.pending.composition",
          "日本語入力の確定中はキャンバス操作を開始できません。入力を確定してから再操作してください。"
        ) ?? "日本語入力の確定中はキャンバス操作を開始できません。入力を確定してから再操作してください。"
      );
      return;
    }
    publishWorldPointerForScreen(screenPointForPointerEvent(event));
    const cancelledOverlap = cancelOverlapSession();
    if (event.button === 0) {
      // Cancellation consumes a blank click, not a drag starting on blank Canvas.
      const blankGesture: DeferredBlankGesture = {
        pointerId: event.pointerId, peakHeldDistance: 0, release: null,
        blankOnlyAfterCaptureLoss: false, preserveSelectionOnClick: cancelledOverlap
      };
      deferredPointerReleaseShiftRef.current = null;
      shiftKeyRef.current = event.shiftKey;
      syntheticPointerEventRef.current = event.isTrusted === false;
      const documentState = hostAdapter.getCurrentCanonicalDocument();
      // Immediate hit testing is only allowed against a render that reflects
      // the current document. A pointerdown flush, a stale || in-flight
      // evaluation (e.g. the editor's own debounced commit already flushed),
      // || an earlier intent still waiting all defer this gesture to the
      // resolution effect; a new gesture replaces any waiting intent so the
      // older intent can never resolve after it.
      const deferToFreshEvaluation =
        flushResult === "flushed" ||
        pendingPointerStateRef.current.kind === "waiting" ||
        !evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision);
      const intent = {
        pointerId: event.pointerId,
        button: event.button,
        start: { clientX: event.clientX, clientY: event.clientY },
        latest: { clientX: event.clientX, clientY: event.clientY },
        modifiers: { altKey: event.altKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey },
        sourceRevision: documentState.sourceRevision,
        compiledDocumentRevision: documentState.compiledDocumentRevision,
        deadlineAt: Date.now() + DEFERRED_POINTER_TIMEOUT_MS,
        staleTargetHint: deferToFreshEvaluation ? staleTargetHintAt(event) : null
      };
      if (deferToFreshEvaluation) {
        blankGesture.wasDeferred=true;
        const anchor=screenPointForPointerEvent(event);
        const hits=hitCandidatesAt(anchor,false,true,true);
        const candidates=identityCandidatesForHits(hits,false);
        const front=hits[0];
        const hasPresentedReadonlyOverlap=front?.kind==="point"&&canvasReadOnlyIds?.has(front.elementId)&&
          candidates.some(candidate=>candidate.kind==="point"&&candidate.elementId!==front.elementId&&!canvasReadOnlyIds?.has(candidate.elementId)&&
            elements.some(element=>element.id===candidate.elementId&&element.type==="freePoint"));
        blankGesture.readonlyOverlapOrigin={
          sourceRevision:documentState.sourceRevision,compiledDocumentRevision:documentState.compiledDocumentRevision,
          sourceText:documentState.sourceText,scope:hostAdapter.selectionSessionScope,
          canvasViewport:{...canvasViewport},viewportSize:{...viewportSize},anchor,
          ...(hasPresentedReadonlyOverlap?{candidates}:{}),
          hiddenLayerIds:hostAdapter.canvasLayerPresentation?.hiddenLayerIds,
          selectionBefore:hostAdapter.getCanvasSelectionSnapshot(),selectionSubject:useCadUiStore.getState().selectionSubject,
          showCanvasDraggableTargets,showCanvasPoints
        };
        const chosenPoint = confirmedDragOverlapRef.current;
        if (chosenPoint?.hiddenExplicitPoint && (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
            !hitCandidatesAt(screenPointForPointerEvent(event), false).some(hit =>
              hit.kind === "point" && hit.elementId === chosenPoint.elementId))) {
          clearConfirmedDragOverlap();
        }
        if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "deferred", eventType: "pointerdown", pointerId: event.pointerId,
          condition: "waiting-for-current-evaluation" });
        event.preventDefault();
        // Transition first so a replaced intent releases its own capture
        // before this gesture acquires one; the ledger entry then belongs to
        // the new gesture even when the pointer id is reused.
        applyPendingPointerTransition(beginPendingCanvasPointer(pendingPointerStateRef.current, intent));
        deferredBlankGestureRef.current = blankGesture;
        capturePointer(event.currentTarget, event.pointerId);
        return;
      }
      resolvePrimaryPointerIntent({ ...intent, pointerReleased: false }, event.currentTarget, !event.altKey, blankGesture);
      if (onNativeReleasePointerObservation) observeResolvedPointerDrag(event.pointerId);
      return;
    }

    if (event.button !== 1) {
      if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "rejected", eventType: "pointerdown", pointerId: event.pointerId,
        condition: "unsupported-pointer-button" });
      return;
    }
    setMeasurementCandidateMenu(null);
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    panDragRef.current = {
      pointerId: event.pointerId,
      lastX: event.clientX,
      lastY: event.clientY,
      mode: "middle"
    };
    setIsPanning(true);
    if (onNativeReleasePointerObservation) observeResolvedPointerDrag(event.pointerId);
  };

  const handleCanvasKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (hostAdapter.canvasReferenceCopyPopupOpen) return;
    const conversionSession = conversionPointMenuRef.current;
    const conversionRow = event.target instanceof Element
      ? event.target.closest<HTMLButtonElement>(".conversion-point-candidate-menu [role=option]") : null;
    if (conversionSession && (conversionRow || event.currentTarget === document.activeElement) &&
        !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey &&
        ["ArrowDown", "ArrowUp", "Enter", "Escape", " "].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Enter") {
        const id = conversionRow ? conversionRow.id.slice("conversion-point-candidate-".length)
          : conversionSession.ids[conversionSession.activeIndex];
        chooseConversionPoint(conversionSession.identity, id);
      } else if (event.key === "Escape") {
        updateConversionPointMenu(null);
        event.currentTarget.focus();
      } else if (event.key !== " ") {
        cycleConversionPoint(event.key === "ArrowDown" ? 1 : -1);
        event.currentTarget.focus();
      }
      return;
    }
    if (
      hostAdapter.spacePrimaryPanEnabled &&
      (event.key === " " || event.code === "Space") &&
      event.currentTarget === document.activeElement
    ) {
      event.preventDefault();
      event.stopPropagation();
      spaceInput.current.press(event.repeat,!event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.shiftKey,
        isPickModeActive?pickModeSession:null);
      return;
    }
    if (
      isCoordinatePointCreationActive &&
      event.currentTarget === document.activeElement &&
      !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey &&
      (event.key === "Enter" || event.key === "Escape")
    ) {
      event.preventDefault();
      event.stopPropagation();
      cancelCoordinatePointCreationGesture();
      hostAdapter.finishCoordinatePointCreation?.();
      return;
    }
    const overlapSession = overlapCandidateSessionRef.current;
    const focusedOverlapRow = event.target instanceof Element
      ? event.target.closest<HTMLButtonElement>(".canvas-overlap-candidate-menu--ordinary [role='option']")
      : null;
    if (overlapSession && (event.currentTarget === document.activeElement || focusedOverlapRow)) {
      if (focusedOverlapRow && (event.key === " " || event.code === "Space")) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        cycleOverlapCandidate(event.key === "ArrowDown" ? 1 : -1);
        if (focusedOverlapRow) {
          const current = overlapCandidateSessionRef.current;
          const active = current?.candidates[current.activeIndex];
          const menu = focusedOverlapRow.closest(".canvas-overlap-candidate-menu--ordinary");
          const row = active && focusedOverlapRow.ownerDocument.getElementById(canvasOverlapOptionDomId(canvasOverlapRowIdentity(active)));
          if (row && menu?.contains(row)) row.focus({ preventScroll: true });
        }
        return;
      }
      if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        const active = overlapSession.candidates[overlapSession.activeIndex];
        if (event.key === "Enter" && active) confirmOverlapCandidate(overlapSession.activeIndex, overlapSession.menuIdentity,
          canvasOverlapRowIdentity(active));
        else cancelOverlapSession();
        event.currentTarget.focus();
        return;
      }
    }
    const pickCandidateMenuIsOpen = Boolean(
      pointPickCandidateMenu || linePickCandidateMenu || measurementCandidateMenu
    );
    const pickCandidateMenuHasFocus = event.currentTarget === document.activeElement ||
      (event.target instanceof Element && Boolean(event.target.closest(
        ".numeric-reference-candidate-menu, .measurement-candidate-menu, .line-pick-candidate-menu"
      )));
    if (
      pickCandidateMenuIsOpen &&
      pickCandidateMenuHasFocus &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey
    ) {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        if (pointPickCandidateMenu) {
          const candidate = pointPickCandidateMenu.candidates[0];
          if (candidate) applyPointPickCandidate(candidate);
        } else if (linePickCandidateMenu) {
          const candidate = linePickCandidateMenu.candidates[0];
          if (candidate) applyLinePickCandidate(candidate);
        } else if (measurementCandidateMenu) {
          const candidate = measurementCandidateMenu.candidates[0];
          if (candidate) applyMeasurementCandidate(candidate);
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (pointPickCandidateMenu) setPointPickCandidateMenu(null);
        else if (linePickCandidateMenu) setLinePickCandidateMenu(null);
        else setMeasurementCandidateMenu(null);
        return;
      }
    }
    const activePickTarget = isPointPickActive
      ? "point"
      : isNumericReferencePickActive
        ? "numeric"
        : isLinePickActive
          ? "line"
          : null;
    if (activePickTarget && event.currentTarget === document.activeElement) {
      let commandId: CanvasPickKeyboardCommandId | null = null;
      if (!event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        commandId = event.key === "ArrowUp"
          ? "selectPreviousPickCandidate"
          : event.key === "ArrowDown"
            ? "selectNextPickCandidate"
            : event.key === "ArrowLeft"
              ? "selectPreviousPickOption"
              : event.key === "ArrowRight"
                ? "selectNextPickOption"
                : event.key === "Enter"
                  ? "finishPickMode"
                  : event.key === " "
                    ? "applySelectedPickCandidate"
                  : null;
      }
      if (event.key === "Escape" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        commandId = "cancelPickMode";
      }
      if (commandId) {
        event.preventDefault();
        event.stopPropagation();
        if (commandId === "finishPickMode" || commandId.startsWith("cancel")) {
          clearPendingSpacePickApply();
        }
        if (commandId === "cancelPickMode" && hostAdapter.cancelCanvasPickOperation) {
          hostAdapter.cancelCanvasPickOperation();
        } else if (hostAdapter.dispatchCanvasPickCommand) {
          if (commandId === "applySelectedPickCandidate") {
            dispatchSelectedPickCandidate();
          } else {
            if (pickCandidateAuthority) {
              hostAdapter.dispatchCanvasPickCommand(commandId, undefined, pickCandidateAuthority);
            } else {
              hostAdapter.dispatchCanvasPickCommand(commandId);
            }
          }
        } else {
          dispatchCommand(commandId);
        }
        return;
      }
    }
    if (event.key !== "Escape" || event.currentTarget !== document.activeElement) return;
    if (cancelReadonlyOverlapClick()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    pendingPointGrip.current = null;
    if (confirmedDragOverlapRef.current) clearConfirmedDragOverlap();
    if (event.repeat) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (renderDragProjection && cancelGeometryDrag()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (isNumericReferencePickActive || isLinePickActive) return;
    if (isPointPickActive) {
      if (hostAdapter.cancelCanvasPickOperation) {
        event.preventDefault();
        event.stopPropagation();
        hostAdapter.cancelCanvasPickOperation();
      }
      return;
    }
    if (showCanvasDraggableTargets && !selectStaleReference && !canvasModalMode && hostAdapter.hideCanvasDraggableTargets &&
        !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      hostAdapter.hideCanvasDraggableTargets();
      return;
    }
    event.preventDefault();
    if (selectStaleReference) selectStaleReference(null);
    else hostAdapter.clearCanvasSelection();
  };

  const screenPointForPointerEvent = (event: { currentTarget: HTMLDivElement; clientX: number; clientY: number }): ScreenPoint => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: event.clientX - rect.left - event.currentTarget.clientLeft,
      y: event.clientY - rect.top - event.currentTarget.clientTop
    };
  };

  const publishWorldPointerForScreen = (screen: ScreenPoint): CanvasWorldPoint | null => {
    if (viewportSize.width <= 0 || viewportSize.height <= 0) return null;
    const world = screenToWorld(screen, viewportSize, canvasViewport);
    if (!Number.isFinite(world.x) || !Number.isFinite(world.y)) return null;
    hostAdapter.publishCanvasPointerPosition?.(world);
    return world;
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (hostAdapter.canvasReferenceCopyPopupOpen) { event.preventDefault(); return; }
    if (conversionPointMenuRef.current) updateConversionPointMenu(null);
    const screen = screenPointForPointerEvent(event);
    const pointer = publishWorldPointerForScreen(screen);
    const kind = evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision) &&
      hitCandidatesAt(screen, !canvasModalMode).length > 0 ? "element" : "blank";
    const eventTarget = event.target instanceof Element ? event.target : null;
    if (!eventTarget?.closest(".canvas-overlap-candidate-menu--ordinary")) {
      pendingPointGrip.current = null;
      cancelOverlapSession();
      if (confirmedDragOverlapRef.current) clearConfirmedDragOverlap();
    }
    const contextOnBezierHandle = Boolean(
      eventTarget?.closest(".overlay-bezier-handle") ||
      hitTestBezierHandle(screen, selectedBezierHandles, BEZIER_HANDLE_HIT_RADIUS_PX)
    );
    const contextOnHoverIdentityCandidates = Boolean(
      eventTarget?.closest(".canvas-hover-identity-candidate-menu")
    );
    hostAdapter.publishCanvasContextMenu?.({
      kind,
      selectionPriorityEligible: canvasPointerBoundaryFallbackShouldRun(event.nativeEvent) &&
        !canvasModalMode &&
        !overlapCandidateSessionRef.current &&
        !isPointDragging &&
        !isBezierHandleDragging &&
        !rectangleSelectionSession &&
        pendingPointerState.kind !== "waiting" &&
        !contextOnBezierHandle &&
        !contextOnHoverIdentityCandidates,
      ...(kind === "blank" && pointer ? { pointer } : {})
    });
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "handler-reached", eventType: "pointermove", pointerId: event.pointerId,
      clientX: event.clientX, clientY: event.clientY });
    if (hostAdapter.canvasReferenceCopyPopupOpen) {
      if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "rejected", eventType: "pointermove", pointerId: event.pointerId,
        condition: "reference-copy-popup-open" });
      return;
    }
    if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "matching-pointermove", eventType: "pointermove", pointerId: event.pointerId,
      ...(pointDragRef.current?.pointerId === event.pointerId ? {
        dragKind: "point" as const, targetElementId: pointDragRef.current.elementId
      } : bezierHandleDragRef.current?.pointerId === event.pointerId ? {
        dragKind: "bezier-handle" as const, targetElementId: bezierHandleDragRef.current.elementId
      } : {}),
      clientX: event.clientX, clientY: event.clientY });
    markReactPointerEvent(event);
    const screen = screenPointForPointerEvent(event);
    publishWorldPointerForScreen(screen);
    const staleClick = staleReferenceClick.current;
    if (staleClick?.pointerId === event.pointerId) {
      if (Math.hypot(event.clientX - staleClick.clientX, event.clientY - staleClick.clientY) >= POINT_DRAG_THRESHOLD_PX) {
        staleReferenceClick.current = null;
      }
      return;
    }
    const click = clickSelectionGesture.current;
    if (click?.intent.pointerId === event.pointerId) {
      const { clientX, clientY } = click.intent.start;
      if ((event.buttons & 1) === 0 ||
          Math.hypot(event.clientX - clientX, event.clientY - clientY) >= POINT_DRAG_THRESHOLD_PX) {
        click.cancelled = true;
      }
      return;
    }
    const pointerMoveEntry = capturePointerMoveEntry();
    const pan = panDragRef.current;
    if (pan?.mode === "space-primary" && pan.pointerId === event.pointerId) {
      if ((event.buttons & 1) === 0) {
        stopPanning(event);
        return;
      }
      event.preventDefault();
      hostAdapter.panCanvasViewport(event.clientX - pan.lastX, event.clientY - pan.lastY);
      panDragRef.current = { ...pan, lastX: event.clientX, lastY: event.clientY };
      return;
    }
    const coordinatePointCreationGesture = coordinatePointCreationGestureRef.current;
    if (coordinatePointCreationGesture?.pointerId === event.pointerId) {
      if ((event.buttons & 1) === 0) {
        cancelCoordinatePointCreationGesture();
        return;
      }
      clearHoveredElement();
      event.preventDefault();
      return;
    }
    const pending = pendingPointerStateRef.current;
    if (pending.kind === "waiting") {
      const deferredBlank = deferredBlankGestureRef.current;
      if(deferredBlank?.pointerId===event.pointerId&&deferredBlank.readonlyOverlapOrigin&&(event.buttons&1)===0)
        deferredBlank.readonlyOverlapOrigin.cancelled=true;
      if (deferredBlank?.pointerId === event.pointerId && !deferredBlank.release && (event.buttons & 1) !== 0) {
        const { start } = pending.intent;
        deferredBlank.peakHeldDistance = Math.max(deferredBlank.peakHeldDistance,
          Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY));
      }
      if (deferredBlank?.blankOnlyAfterCaptureLoss) return;
      applyPendingPointerTransition(movePendingCanvasPointer(
        pending,
        event.pointerId,
        { clientX: event.clientX, clientY: event.clientY },
        event.nativeEvent.getCoalescedEvents?.()??[]
      ));
      return;
    }
    const bezierHandleDrag = bezierHandleDragRef.current;
    if (bezierHandleDrag?.pointerId === event.pointerId) {
      if ((event.buttons & 1) === 0) {
        if (renderDragProjection) cancelGeometryDrag(event.pointerId);
        else stopBezierHandleDragging(event);
        return;
      }

      claimPointerMoveEntry(pointerMoveEntry, "bezier-handle");
      event.preventDefault();
      const dragAtPointer = {
        ...bezierHandleDrag,
        lastClientX: event.clientX,
        lastClientY: event.clientY
      };
      bezierHandleDragRef.current = dragAtPointer;
      previewBezierHandleDragAtLastPointer(dragAtPointer);
      return;
    }

    const pointDrag = pointDragRef.current;
    if (pointDrag?.pointerId === event.pointerId) {
      if ((event.buttons & 1) === 0) {
        if (renderDragProjection) cancelGeometryDrag(event.pointerId);
        else stopPointDragging(event);
        return;
      }

      const screenDx = event.clientX - pointDrag.startClientX;
      const screenDy = event.clientY - pointDrag.startClientY;
      const movement = Math.hypot(screenDx, screenDy);
      if (movement >= POINT_DRAG_THRESHOLD_PX && onNativeReleasePointerObservation) {
        observeNativeReleasePointer({ stage: "threshold-reached", eventType: "pointermove", pointerId: event.pointerId,
          dragKind: "point", targetElementId: pointDrag.elementId, clientX: event.clientX, clientY: event.clientY,
          movementPx: movement });
      }
      let activePointDrag: PointDragState = {
        ...pointDrag,
        lastClientX: event.clientX,
        lastClientY: event.clientY,
        relativePathTrace:pointDrag.relativePathTrace?appendCanvasPointerTrace(pointDrag.relativePathTrace,
          [...(event.nativeEvent.getCoalescedEvents?.()??[]),event]):undefined
      };
      pointDragRef.current = activePointDrag;
      setPointDragFeedback((feedback) => feedback
        ? {
            ...feedback,
            current: {
              x: feedback.origin.x + screenDx,
              y: feedback.origin.y + screenDy
            }
          }
        : feedback);
      if (!pointDrag.dragActivated && movement < POINT_DRAG_THRESHOLD_PX &&
          !activePointDrag.relativePathTrace?.some(sample=>Math.hypot(sample.clientX-pointDrag.startClientX,sample.clientY-pointDrag.startClientY)>=POINT_DRAG_THRESHOLD_PX)) return;

      if (!pointDrag.dragActivated) {
        activePointDrag = { ...activePointDrag, dragActivated: true };
        pointDragRef.current = activePointDrag;
      }

      claimPointerMoveEntry(pointerMoveEntry, "point");
      event.preventDefault();
      if (activePointDrag.overlapSelectionBefore) {
        finalizeOverlapSelection(activePointDrag.overlapSelectionBefore);
        activePointDrag = {
          ...activePointDrag,
          overlapSelectionBefore: undefined
        };
        pointDragRef.current = activePointDrag;
      }
      previewPointDragAtLastPointer(activePointDrag);
      return;
    }

    const rectangleSelection = rectangleSelectionRef.current;
    if (rectangleSelection?.pointerId === event.pointerId) {
      if ((event.buttons & 1) === 0) {
        stopRectangleSelection(event, true);
        return;
      }

      const current = screen;
      const nextRectangleSelection = {
        ...rectangleSelection,
        current,
        activated: rectangleSelection.activated ||
          Math.hypot(current.x - rectangleSelection.start.x, current.y - rectangleSelection.start.y) >= POINT_DRAG_THRESHOLD_PX
      };
      rectangleSelectionRef.current = nextRectangleSelection;
      setRectangleSelectionSession(nextRectangleSelection);
      clearHoveredElement();
      event.preventDefault();
      return;
    }

    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      if (event.buttons === 0) {
        scheduleHoverAt(screen);
      } else {
        clearHoveredElement();
      }
      return;
    }
    if ((event.buttons & 4) === 0) {
      stopPanning(event);
      return;
    }

    const dx = event.clientX - drag.lastX;
    const dy = event.clientY - drag.lastY;
    hostAdapter.panCanvasViewport(dx, dy);
    panDragRef.current = {
      ...drag,
      lastX: event.clientX,
      lastY: event.clientY
    };
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "handler-reached", eventType: "pointerup", pointerId: event.pointerId,
      clientX: event.clientX, clientY: event.clientY });
    if (hostAdapter.canvasReferenceCopyPopupOpen) {
      if (clickSelectionGesture.current?.kind === "readonlyPointOverlap") retireClickSelectionGesture(event.pointerId);
      if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "rejected", eventType: "pointerup", pointerId: event.pointerId,
        condition: "reference-copy-popup-open" });
      return;
    }
    if (onNativeReleasePointerObservation) observeNativeReleasePointer({ stage: "matching-pointerup", eventType: "pointerup", pointerId: event.pointerId,
      ...(pointDragRef.current?.pointerId === event.pointerId ? {
        dragKind: "point" as const, targetElementId: pointDragRef.current.elementId
      } : bezierHandleDragRef.current?.pointerId === event.pointerId ? {
        dragKind: "bezier-handle" as const, targetElementId: bezierHandleDragRef.current.elementId
      } : {}),
      clientX: event.clientX, clientY: event.clientY });
    markReactPointerEvent(event);
    deferPointerGestureCleanup(() => recentPrimaryPointerIdsRef.current.delete(event.pointerId));
    const click = clickSelectionGesture.current;
    if (click?.intent.pointerId === event.pointerId) {
      retireClickSelectionGesture(event.pointerId);
      const { clientX, clientY } = click.intent.start;
      if (click.cancelled || canvasModalMode || overlapCandidateSessionRef.current || panDragRef.current ||
          !clickReleaseMatches(event,click.selectionMode) ||
          Math.hypot(event.clientX - clientX, event.clientY - clientY) >= POINT_DRAG_THRESHOLD_PX) return;
      const screen = screenPointForPointerEvent({ currentTarget: event.currentTarget, clientX, clientY });
      if (click.kind === "readonlyPointOverlap") {
        if (!readonlyOverlapFrameIsCurrent(click) || screen.x !== click.anchor.x || screen.y !== click.anchor.y) return;
        const hits = hitCandidatesAt(screen, click.includeGenerated, true, true);
        const candidates = identityCandidatesForHits(hits, click.includeGenerated);
        if (hits[0]?.elementId !== click.elementId || !sameOrderedCanvasOverlapCandidates(candidates,click.candidates) ||
            !hasEditableOverlapPoint(candidates, click.elementId)) return;
        openOverlapSession(screen, candidates, click.selectionMode, click.selectionBefore);
        return;
      }
      if (click.visibilityToken && generatedHitEligibility?.get(click.elementId)?.visibilityToken === click.visibilityToken) {
        const hits = hitCandidatesAt(screen, true, true, true);
        if (hits[0]?.elementId !== click.elementId) return;
        const candidates = identityCandidatesForHits(hits, true);
        if (candidates.length > 1) openOverlapSession(screen, candidates, click.selectionMode);
        else if (click.selectionMode === "replace") {
          hostAdapter.generatedSelection?.onSelect(click.elementId);
          rememberReferenceCopyClick(click.elementId, screen);
        } else {
          hostAdapter.generatedSelection?.onSelect(click.elementId, click.selectionMode);
        }
      }
      return;
    }
    const staleClick = staleReferenceClick.current;
    if (staleClick?.pointerId === event.pointerId) {
      staleReferenceClick.current = null;
      if (event.button === 0 && !event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey &&
          selectStaleReference === staleClick.select && canvasReferenceCopyReady &&
          Math.hypot(event.clientX - staleClick.clientX, event.clientY - staleClick.clientY) < POINT_DRAG_THRESHOLD_PX) {
        const anchor = screenPointForPointerEvent(event);
        const ids = [...new Set(hitCandidatesAt(anchor).map(hit => hit.elementId))];
        if (hostAdapter.staleReferenceCopy?.onInspect) hostAdapter.staleReferenceCopy.onInspect(ids, anchor);
        else staleClick.select(ids[0] ?? null);
      }
      return;
    }
    if (pendingPointerStateRef.current.kind === "waiting") {
      const deferredBlank = deferredBlankGestureRef.current;
      if (deferredBlank?.blankOnlyAfterCaptureLoss) return;
      if (deferredBlank?.pointerId === event.pointerId && !deferredBlank.release) {
        const pending=pendingPointerStateRef.current;
        if(deferredBlank.readonlyOverlapOrigin&&pending.kind==="waiting"&&!clickReleaseMatches(event,selectionModeFor(pending.intent)))
          deferredBlank.readonlyOverlapOrigin.cancelled=true;
        deferredBlank.release = {
          clientX: event.clientX, clientY: event.clientY,
          unmodifiedPrimary: event.button === 0 && !event.shiftKey && !event.metaKey && !event.ctrlKey
        };
      }
      const released = releasePendingCanvasPointer(
        pendingPointerStateRef.current,
        event.pointerId,
        { clientX: event.clientX, clientY: event.clientY },
        event.nativeEvent.getCoalescedEvents?.()??[]
      );
      if (released.state.kind === "waiting") {
        if (released.state.intent.pointerReleased && released.state.intent.pointerId === event.pointerId) {
          deferredPointerReleaseShiftRef.current = {
            pointerId: event.pointerId,
            shiftKey: shiftKeyRef.current
          };
        }
        applyPendingPointerTransition(released);
      } else {
        applyPendingPointerTransition(released);
      }
      return;
    }
    if (stopCoordinatePointCreation(event)) return;
    stopBezierHandleDragging(event);
    stopPointDragging(event);
    stopRectangleSelection(event, true);
    stopPanning(event);
    resolveEditorFocusReservation(event.pointerId);
  };

  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    retireClickSelectionGesture(event.pointerId);
    if (staleReferenceClick.current?.pointerId === event.pointerId) staleReferenceClick.current = null;
    markReactPointerEvent(event);
    deferPointerGestureCleanup(() => recentPrimaryPointerIdsRef.current.delete(event.pointerId));
    const pending = pendingPointerStateRef.current;
    if (pending.kind === "waiting") {
      const deferredBlank = deferredBlankGestureRef.current;
      const release = deferredBlank?.release;
      if (event.type === "lostpointercapture" && pending.intent.pointerReleased &&
          pending.intent.pointerId === event.pointerId && deferredBlank?.pointerId === event.pointerId &&
          pending.intent.staleTargetHint === null && release?.unmodifiedPrimary &&
          rectangleSelectionModeFor(pending.intent) === "replace" &&
          deferredBlank.peakHeldDistance < POINT_DRAG_THRESHOLD_PX &&
          Math.hypot(release.clientX - pending.intent.start.clientX, release.clientY - pending.intent.start.clientY) <
            POINT_DRAG_THRESHOLD_PX &&
          !canvasModalMode && !isCoordinatePointCreationActive &&
          !isLinePickActive && !isPointPickActive && !isNumericReferencePickActive && !selectStaleReference) {
        deferredBlank.blankOnlyAfterCaptureLoss = true;
        return;
      }
      applyPendingPointerTransition(cancelPendingCanvasPointer(pending, event.pointerId));
      if (deferredPointerReleaseShiftRef.current?.pointerId === event.pointerId) {
        deferredPointerReleaseShiftRef.current = null;
      }
      discardEditorFocusReservation(event.pointerId);
      return;
    }
    if (coordinatePointCreationGestureRef.current?.pointerId === event.pointerId) {
      cancelCoordinatePointCreationGesture();
      return;
    }
    if (renderDragProjection) {
      cancelGeometryDrag(event.pointerId);
    } else {
      stopBezierHandleDragging(event);
      stopPointDragging(event);
    }
    stopRectangleSelection(event, false);
    stopPanning(event);
    discardEditorFocusReservation(event.pointerId);
  };

  const handlePointerLeave = (event: ReactPointerEvent<HTMLDivElement>) => {
    const deferred=deferredBlankGestureRef.current;
    if(deferred?.pointerId===event.pointerId&&deferred.readonlyOverlapOrigin)deferred.readonlyOverlapOrigin.cancelled=true;
    if (clickSelectionGesture.current?.intent.pointerId === event.pointerId) clickSelectionGesture.current.cancelled = true;
    if (staleReferenceClick.current?.pointerId === event.pointerId) staleReferenceClick.current = null;
    markReactPointerEvent(event);
    clearHoveredElement();
  };

  useNativePointerBoundaryFallback({
    targetRef: canvasFocusRef,
    enabled: nativePointerBoundaryFallback,
    handlers: {
      pointerdown: handlePointerDown,
      pointermove: handlePointerMove,
      pointerup: handlePointerUp,
      pointercancel: handlePointerCancel,
      lostpointercapture: handlePointerCancel,
      pointerleave: handlePointerLeave
    },
    reactHandledEvents: reactHandledPointerEvents,
    shouldFallback: nativePointerBoundaryFallback ? canvasPointerBoundaryFallbackShouldRun : undefined
  });

  const conversionCandidates = conversionPointMenu && conversionMenuCandidates(conversionPointMenu);
  const conversionPreviewId = conversionPointMenu?.previews.pointer ?? conversionPointMenu?.previews.focus ??
    conversionPointMenu?.ids[conversionPointMenu.activeIndex];
  const conversionPreview = conversionCandidates && conversionCandidates.find(candidate =>
    conversionPointCandidateId(candidate) === conversionPreviewId);

  return (
    <section className="canvas-panel" style={{ backgroundColor: LEGACY_CANVAS_THEME.background }}>
      <div
        className={[
          "canvas-viewport",
          isPanning ? "is-panning" : "",
          isPointDragging ? "is-point-dragging" : "",
          isBezierHandleDragging ? "is-bezier-handle-dragging" : "",
          rectangleSelectionSession ? "is-rectangle-selecting" : "",
          isPointPickActive ? "is-point-picking" : "",
          isNumericReferencePickActive ? "is-numeric-reference-picking" : "",
          isLinePickActive ? "is-line-picking" : "",
          isCoordinatePointCreationActive ? "is-coordinate-point-creation" : ""
        ].filter(Boolean).join(" ")}
        style={canvasThemeCssVariables(canvasTheme)}
        ref={bindCanvasViewport}
        tabIndex={-1}
        data-canvas-viewport="true"
        data-vscode-context={hostAdapter.canvasContextMenuData}
        onBlur={handleCanvasBlur}
        onKeyDown={handleCanvasKeyDown}
        onContextMenu={handleContextMenu}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handlePointerCancel}
        onPointerLeave={handlePointerLeave}
        onAuxClick={(event) => event.preventDefault()}
      >
        {(labelFontUnavailable || labelProjection.unsupported) && visibleLabelTexts.length > 0 ? (
          <div className="canvas-mode-chrome" role="alert" style={{pointerEvents:"none"}}>
            {hostAdapter.presentation?.text("canvas.labelFontUnavailable", "Local label font unavailable or unsupported; affected labels are not displayed.") ??
              "Local label font unavailable or unsupported; affected labels are not displayed."}
          </div>
        ) : null}
        {hasCanvasModeChrome ? (
          <div
            ref={canvasModeChromeRef}
            className="canvas-mode-chrome"
            data-canvas-mode-chrome="true"
            onPointerDown={(event) => event.stopPropagation()}
            onPointerMove={(event) => event.stopPropagation()}
            onPointerUp={(event) => event.stopPropagation()}
            onPointerCancel={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
            onContextMenu={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            {canvasModeChrome}
          </div>
        ) : null}
        <div
          className="canvas-drawing-layer"
          data-canvas-mode-crop-height={canvasModeChromeHeight}
          style={canvasModeChromeHeight > 0
            ? { clipPath: `inset(${canvasModeChromeHeight}px 0 0 0)` }
            : undefined}
        >
          <canvas
            ref={canvasRef}
            aria-label={hostAdapter.presentation?.text("canvas.ariaLabel", "CAD drawing canvas") ?? "CAD drawing canvas"}
          />
          <CanvasOverlay
            viewportSize={viewportSize}
            moduleInstanceSelectionFrames={moduleInstanceSelectionFrames}
            overlayLines={lockedCandidateEvaluation ? lockedOverlay.overlayLines : overlayLines}
            overlayArcs={lockedCandidateEvaluation ? lockedOverlay.overlayArcs : overlayArcs}
            overlayCurves={lockedCandidateEvaluation ? lockedOverlay.overlayCurves : overlayCurves}
            overlayOffsetLines={lockedCandidateEvaluation ? lockedOverlay.overlayOffsetLines : overlayOffsetLines}
            overlayJoinedPaths={lockedCandidateEvaluation ? lockedOverlay.overlayJoinedPaths : overlayJoinedPaths}
            overlayPolylines={lockedCandidateEvaluation ? lockedOverlay.overlayPolylines : overlayPolylines}
            rectangleSelection={rectangleSelectionSession?.activated ? {
              rectangle: screenSelectionRectangleBetween(
                rectangleSelectionSession.start,
                rectangleSelectionSession.current
              ),
              mode: rectangleSelectionSession.current.x >= rectangleSelectionSession.start.x
                ? "window"
                : "crossing"
            } : null}
            overlayPoints={displayOverlayPoints}
            overlayTexts={displayOverlayTexts}
            labelFontFamily={labelFontFamily}
            ordinaryLabelsPainted
            selectedBezierHandles={displayBezierHandles}
            draggablePointIds={draggablePointIds}
            draggableHandleIds={draggableHandleIds}
            confirmedDraggablePointId={showCanvasDraggableTargets && confirmedDragIdentity?.pointOnly
              ? confirmedDragIdentity.elementId : undefined}
            highlightedDragIdentity={showCanvasDraggableTargets ? (
              overlapCandidateSession?.candidates.some(candidate => candidate.bezierHandle)
                ? overlapCandidateSession.candidates[overlapCandidateSession.activeIndex]
                : confirmedDragIdentity
            ) : null}
            selectedBezierEditingHelper={displayBezierEditingHelper}
            selectedExtractEditingHelper={selectedExtractEditingHelper}
            overlayPointPickCandidates={overlayPointPickCandidates}
            selectedElementIdSet={paintedSelection}
            draftLinePickElementIds={draftLinePickElementIds}
            pickSelectedElementIdSet={pickSelectedElementIdSet}
            draftPointPickReferenceKeys={draftPointPickReferenceKeys}
            pickCandidateLineIds={pickCandidateLineIds}
            selectedElementId={primaryIdentityLabelId}
            generatedPrimaryElementId={generatedHighlight}
            canvasTheme={canvasTheme}
            effectiveDrawingModifierStrokes={paintEvaluation.effectiveDrawingModifierStrokes}
            overlayIdentityCandidates={lockedCandidateEvaluation ? lockedOverlay.overlayIdentityCandidates : displayOverlayIdentityCandidates}
            mirrorCopyPreviewLabels={mirrorCopyPreviewLabels}
            mirrorCopySelectionPaths={mirrorNavigation.selectionPaths}
            showCanvasPointNames={showCanvasPointNames}
            showCanvasGeometryNames={showCanvasGeometryNames}
            hoveredElementIds={hoveredElementIds}
            hoverRepresentativeElementId={hoverRepresentativeElementId}
            showCanvasPoints={showCanvasPoints}
            showCanvasDirectionArrows={showCanvasDirectionArrows}
            isPointPickActive={isPointPickActive}
            isNumericReferencePickActive={isNumericReferencePickActive}
            isLinePickActive={isLinePickActive}
          />
          {mixedPolarDragFeedback ? (
            <MixedPolarDragGuide constraint={mixedPolarDragFeedback} viewportSize={viewportSize}
              viewport={canvasViewport} canvasTheme={canvasTheme} />
          ) : null}
          {pointDragFeedback ? (
            <PointDragAxisLockFeedback
              feedback={pointDragFeedback}
              viewportSize={viewportSize}
              canvasTheme={canvasTheme}
              presentation={hostAdapter.presentation?.axisLock}
            />
          ) : null}
          {hostAdapter.renderHostDrawingOverlay?.(viewportSize, {
            canvasModeChromeHeight,
            ...(showCanvasFills && canvasFills.size ? { paintedFillHit } : {}),
            referenceCopyAnchorFor: hostAdapter.canvasReferenceCopyPopupOpen ? referenceCopyAnchorFor : undefined
          })}
          {conversionPreview && conversionPreviewId ? (
            <svg className="drawing-overlay" style={{ pointerEvents: "none" }} aria-hidden="true"
              viewBox={`0 0 ${viewportSize.width} ${viewportSize.height}`}>
              <CanvasPointCandidatePreview candidateId={conversionPreviewId} screen={conversionPreview.screen} />
            </svg>
          ) : null}
          <CanvasCandidateMenus
            conversionPointMenu={conversionPointMenu && conversionCandidates ? {
              anchor: conversionPointMenu.anchor,
              rows: conversionCandidates.map((candidate, index) => ({
                id: conversionPointMenu.ids[index]!, name: candidate.label,
                detail: hostAdapter.presentation?.text("canvas.referencePick.target.point", "点") ?? "点"
              })),
              activeIndex: conversionPointMenu.activeIndex,
              visibleTopInset: canvasModeChromeHeight,
              onActivate: index => chooseConversionPoint(conversionPointMenu.identity, conversionPointMenu.ids[index]),
              onPreview: (index, input, active) => {
                const current = conversionPointMenuRef.current;
                const id = conversionPointMenu.ids[index];
                if (!current || current.identity !== conversionPointMenu.identity || !id ||
                    (!active && current.previews[input] !== id)) return;
                updateConversionPointMenu({ ...current, previews: { ...current.previews, [input]: active ? id : undefined } });
              }
            } : null}
            measurementCandidateMenu={measurementCandidateMenu}
            pointPickCandidateMenu={pointPickCandidateMenu}
            linePickCandidateMenu={linePickCandidateMenu}
            overlapCandidateSession={displayedOverlapCandidateSession}
            overlapElements={elements}
            draggablePointIds={draggablePointIds}
            overlapPopupViewport={overlapPopupViewport}
            hoverIdentityCandidatePopup={hoverIdentityCandidatePopup}
            viewportSize={viewportSize}
            onApplyMeasurementCandidate={applyMeasurementCandidate}
            onApplyPointPickCandidate={applyPointPickCandidate}
            onApplyLinePickCandidate={applyLinePickCandidate}
            onActivateOverlapCandidate={(index, rowIdentity) => {
              if (overlapCandidateSession) confirmOverlapCandidate(index, overlapCandidateSession.menuIdentity, rowIdentity);
            }}
            onFocusCanvas={() => canvasFocusRef.current?.focus()}
            presentation={hostAdapter.presentation}
          />
        </div>
        {hostAdapter.renderHostOverlay?.(viewportSize, { canvasModeChromeHeight,labelFontFamily,labelFontReady })}
        {renderFixedCanvasChrome ? (
          <div
            className="canvas-display-controls"
            aria-label={hostAdapter.presentation?.text("canvas.displaySettings", "キャンバス表示設定") ?? "キャンバス表示設定"}
            style={{ top: Math.max(10, canvasModeChromeHeight + 10) }}
          >
            <button
              type="button"
              className={showCanvasPointNames ? "active-toggle" : ""}
              aria-pressed={showCanvasPointNames}
              onClick={() => hostAdapter.toggleCanvasPointNames?.()}
            >
              {hostAdapter.presentation?.text("canvas.display.pointNames", "点名") ?? "点名"}
            </button>
            <button
              type="button"
              className={showCanvasGeometryNames ? "active-toggle" : ""}
              aria-pressed={showCanvasGeometryNames}
              onClick={() => hostAdapter.toggleCanvasGeometryNames?.()}
            >
              {hostAdapter.presentation?.text("canvas.display.geometryNames", "図形名") ?? "図形名"}
            </button>
            <button
              type="button"
              className={showCanvasPoints ? "active-toggle" : ""}
              aria-pressed={showCanvasPoints}
              onClick={() => hostAdapter.toggleCanvasPoints()}
            >
              {hostAdapter.presentation?.text("canvas.display.points", "点") ?? "点"}
            </button>
            <button
              type="button"
              className={showCanvasDirectionArrows ? "active-toggle" : ""}
              aria-pressed={showCanvasDirectionArrows}
              onClick={() => hostAdapter.toggleCanvasDirectionArrows?.()}
            >
              {hostAdapter.presentation?.text("canvas.display.directionArrows", "方向") ?? "方向"}
            </button>
            <button
              type="button"
              className={showCanvasFills ? "active-toggle" : ""}
              aria-pressed={showCanvasFills}
              onClick={() => hostAdapter.toggleCanvasFills?.()}
            >
              {hostAdapter.presentation?.text("canvas.display.fills", "塗り") ?? "塗り"}
            </button>
          </div>
        ) : null}
        {renderFixedCanvasChrome && !suppressEvaluationCountOverlay && evaluation.errors.length + evaluation.warnings.length > 0 ? (
          <div className="canvas-warning" style={{ top: Math.max(12, canvasModeChromeHeight + 12) }}>
            {hostAdapter.presentation?.text(
              "canvas.warning",
              "⚠ {count} 件のエラー/警告があります",
              { count: evaluation.errors.length + evaluation.warnings.length }
            ) ?? `⚠ ${evaluation.errors.length + evaluation.warnings.length} 件のエラー/警告があります`}
          </div>
        ) : null}
        {renderFixedCanvasChrome ? (
          <div className="canvas-scale-overlay">
            {hostAdapter.presentation?.text("canvas.scale", "縮尺 {scale}px/mm", {
              scale: canvasViewport.zoom.toFixed(2)
            }) ?? `縮尺 ${canvasViewport.zoom.toFixed(2)}px/mm`}
          </div>
        ) : null}
      </div>
    </section>
  );
});
