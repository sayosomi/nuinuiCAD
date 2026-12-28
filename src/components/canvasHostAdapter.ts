import type { CanvasPaintedFillHitReceipt } from "./DrawingCanvasHitTest";
import type { SourceLexicalCaption } from "../model/sourceLexicalCaptions";
import type { MixedPolarDragConstraint } from "../model/mixedPolarDrag";
import type { GeneratedCanvasSelectionIndex } from "../model/generatedCanvasSelection";
import type {
  ReactNode } from "react";
import type { BezierHandleRole } from "../model/elementDragTransforms";
import type { ModuleSemanticCandidateContext } from "../model/moduleSemanticCandidateBoundary";
import type { CanvasRectangleSelectionUpdateMode } from "../commands/canvasRectangleSelectionCommands";
import type { CanvasSelectionMode } from "../commands/selectionCommands";
import type {
  ActiveLinePickTarget,
  ActiveNumericReferencePickTarget,
  ActivePointPickTarget,
  ActivePickCursor,
  CanvasViewport
} from "../state/cadUiStore";
import type {
  CadElement,
  ComputedGeometry,
  ElementId,
  EvaluationResult,
  PointAnchor,
} from "../types/geometry";
import type { SelectionSnapshot } from "../state/cadDocumentStore";
import type { CanonicalGeometrySourceReference } from "../model/moduleSemanticCandidateBoundary";
import type { ViewportSize } from "./canvasViewport";
import type { CanvasTheme } from "./canvasTheme";
import type { CanvasGridSettings } from "./canvasGrid";
import type { PickCandidate } from "../model/pickCandidates";
import type { PickModeSession } from "../model/pickModeSession";
import type { CanvasModuleMaterialization } from "@nuinuicad/nui-language";
import type { CommandId } from "../commands/commandTypes";
import type { CanvasPresentation } from "./canvasPresentation";
import type { CanvasModalMode } from "../vscode/pickModeCanvasPolicy";
import type { CanvasLayerPresentation } from "../model/canvasLayerPresentation";
import type { CompiledDslDocument } from "@nuinuicad/nui-language";

export type CanvasCommitMode = "preview" | "commit";
export type { CanvasSelectionMode };

export type CanvasPickKeyboardCommandId = Extract<CommandId,
  | "selectPreviousPickCandidate"
  | "selectNextPickCandidate"
  | "selectPreviousPickOption"
  | "selectNextPickOption"
  | "applySelectedPickCandidate"
  | "finishPickMode"
  | "cancelPickMode"
  | "cancelPointPick"
  | "cancelNumericReferencePick"
  | "cancelLinePick"
>;

export type CanvasContextMenuKind = "blank" | "element";

export type CanvasWorldPoint = { x: number; y: number };

export type CanvasHostOverlayLayout = {
  canvasModeChromeHeight: number;
  labelFontFamily?:string;
  labelFontReady?:boolean;
  /** A current painted interior hit, with a live check for deferred selection/confirmation. */
  paintedFillHit?: (geometry: ComputedGeometry, screen: { x: number; y: number }) =>
    CanvasPaintedFillHitReceipt | undefined;
  /** Current rendered position for an already-authorized copy target. */
  referenceCopyAnchorFor?: (elementId: ElementId) => { x: number; y: number } | null;
};

export type CanvasPointPickAction = {
  pickedPointAnchor: PointAnchor;
  pickedPointCandidateElementId?: ElementId;
  pickedPointSourceReference?: CanonicalGeometrySourceReference;
};

export type CanvasPointDragAction = {
  elementId: ElementId;
  dx: number;
  dy: number;
  angleLocked: boolean;
  distanceLocked: boolean;
  mixedPolar?: MixedPolarDragConstraint;
  relativePathMotion?: {gestureId:number;samples:readonly {dx:number;dy:number}[]};
  commitMode: CanvasCommitMode;
  baseElements: CadElement[];
  baseEvaluation?: EvaluationResult;
  dragCompiledDocument?: CompiledDslDocument;
};

export type CanvasBezierHandleDragAction = {
  elementId: ElementId;
  bezierHandleRole: BezierHandleRole;
  /** A bounded Host-evaluated, drawing-only authored start-length gesture. */
  lockedBezierGestureId?: number;
  intermediatePointId?: string;
  dx: number;
  dy: number;
  angleLocked: boolean;
  distanceLocked: boolean;
  commitMode: CanvasCommitMode;
  baseElements: CadElement[];
  baseEvaluation?: EvaluationResult;
};

export type CanvasCanonicalDocumentSnapshot = {
  elements: CadElement[];
  sourceRevision: number;
  sourceReset?: boolean;
  compiledDocumentRevision: number;
  sourceText: string;
  docText: string;
};

/** Render-only correlation for a successfully posted geometry release. */
export type CanvasDragReleaseReceipt = {
  operationId: number | null;
  sourceText: string;
  sourceRevision: number;
  documentEpoch: number;
};

export const canvasDragReleaseReceipt = (result: unknown): CanvasDragReleaseReceipt | null => {
  if (typeof result !== "object" || !result || !("releaseReceipt" in result)) return null;
  const receipt = result.releaseReceipt;
  if (typeof receipt !== "object" || !receipt ||
      !("operationId" in receipt) || (receipt.operationId !== null && typeof receipt.operationId !== "number") ||
      !("sourceText" in receipt) || typeof receipt.sourceText !== "string" ||
      !("sourceRevision" in receipt) || typeof receipt.sourceRevision !== "number" ||
      !("documentEpoch" in receipt) || typeof receipt.documentEpoch !== "number") return null;
  return receipt as CanvasDragReleaseReceipt;
};

export type CanvasHostAdapter = {
  /** Exact presentation compiler snapshot for source-owned editing helpers. */
  compiledDocument?: CompiledDslDocument;
  /** Current, display-only lexical/instance owner captions. */
  identityOwnerPaths?: ReadonlyMap<ElementId,string>;
  identityOwnerCaptions?: ReadonlyMap<ElementId,readonly SourceLexicalCaption[]>;
  /** Effective runtime elements, including an active ephemeral preview. */
  elements: CadElement[];
  /** Canonical document elements used for document-order and drag snapshots. */
  canonicalElements: CadElement[];
  /** Runtime-only IDs are real Canvas candidates, not ephemeral creation previews. */
  runtimeElementIds?: ReadonlySet<ElementId>;
  /** Current Host-proved runtime-only mirror IDs, for ordinary navigation selection only. */
  directExternalMirrorNavigationIds?: ReadonlySet<ElementId>;
  evaluationLimitIndex: number | undefined;
  compiledDocumentRevision: number;
  canvasTheme: CanvasTheme;
  canvasGridSettings?: CanvasGridSettings;
  presentation?: CanvasPresentation;
  moduleSemanticContext: ModuleSemanticCandidateContext;
  /** Presentation-only materialization; canonical semantic context remains root-owned. */
  canvasModuleMaterialization?: CanvasModuleMaterialization;
  /** Shared layer projection for rendering, hit-testing, and ordinary selection. */
  canvasLayerPresentation?: CanvasLayerPresentation;
  /** Exact Reveal presentation supplies a replacement frame, not selection authority. */
  temporaryInstanceRevealFrameIds?:ReadonlySet<ElementId>;
  selectedElementId: ElementId | null;
  selectedElementIds: ElementId[];
  selectionAnchorElementId?: ElementId | null;
  canvasViewport: CanvasViewport;
  showCanvasPointNames: boolean;
  showCanvasGeometryNames: boolean;
  showCanvasPoints: boolean;
  /** Whether the Canvas-only direction-arrow overlay is enabled. */
  showCanvasDirectionArrows?: boolean;
  showCanvasFills?: boolean;
  /** Whether the host wants the shared fixed Canvas controls/status chrome. */
  renderFixedCanvasChrome?: boolean;
  /** Enables Space-primary temporary pan for this DrawingCanvas host. */
  spacePrimaryPanEnabled?: boolean;
  publishCanvasReferenceCopyReady?: (ready: boolean) => void;
  canvasReferenceCopyPopupOpen?: boolean;
  /** Read-only hits kept out of the ordinary edit/drag element set. */
  generatedSelection?: {
    eligible: GeneratedCanvasSelectionIndex;
    /** Optional proven display names; never an interaction or selection authority. */
    displayNames?: ReadonlyMap<ElementId, string>;
    highlightedElementId: ElementId | null;
    highlightedElementIds?: readonly ElementId[];
    onSelect: (id: ElementId, mode?: CanvasSelectionMode) => void;
  };
  /** A separate, presentation-only gesture. Never updates normal selection. */
  staleReferenceCopy?: {
    onSelect: (id: ElementId | null) => void;
    onInspect?: (ids: readonly ElementId[], anchor: { x: number; y: number }) => void;
    highlightedElementId: ElementId | null;
  };
  /** Optional host projection for the semantic context of the latest right click. */
  canvasContextMenuData?: string;
  publishCanvasContextMenu?: (context: {
    kind: CanvasContextMenuKind;
    pointer?: CanvasWorldPoint;
    /** True only for an ordinary Canvas context-menu event outside transient UI. */
    selectionPriorityEligible?: boolean;
  }) => void;
  /** Publishes the latest finite pointer position in world millimetres. */
  publishCanvasPointerPosition?: (pointer: CanvasWorldPoint) => void;
  activePointPickTarget: ActivePointPickTarget | null;
  activeNumericReferencePickTarget: ActiveNumericReferencePickTarget | null;
  activeLinePickTarget: ActiveLinePickTarget | null;
  /** Explicit Pick Mode authority; semantic targets above remain candidate data. */
  activePickModeSession?: PickModeSession | null;
  /** Exact current transient Canvas modal workflow. */
  canvasModalMode?: CanvasModalMode | null;
  /** Optional host-owned candidate authority for an ephemeral Pick Mode target. */
  pickModeCandidates?: PickCandidate[];
  /** Optional host-owned cursor for an ephemeral Pick Mode target. */
  activePickCursor?: ActivePickCursor | null;
  setActivePickCursor?: (cursor: ActivePickCursor | null) => unknown;

  flushSourceEditorOnCanvasPointerDown: () => "blocked-composition" | "flushed" | "clean";
  setCommandErrorMessage: (message: string) => void;
  focusSourceEditor: () => void;
  getCurrentCanonicalDocument: () => CanvasCanonicalDocumentSnapshot;
  panCanvasViewport: (dx: number, dy: number) => void;
  zoomCanvasViewportAt: (
    zoomFactor: number,
    anchor?: { x: number; y: number; width: number; height: number }
  ) => void;
  selectElement: (elementId: ElementId, selectionMode: CanvasSelectionMode, recordHistory?: boolean) => unknown;
  getCanvasSelectionSnapshot: () => SelectionSnapshot;
  /** Identifies the active document/host, independent of a particular evaluation. */
  selectionSessionScope?: string;
  publishOverlapFocusWatch?: (menuToken: number, active: boolean) => void;
  cancelCanvasSelectionSession: (
    previousSelection: SelectionSnapshot,
    currentEligibleIds: ReadonlySet<ElementId>
  ) => unknown;
  previewCanvasSelection: (
    previousSelection: SelectionSnapshot,
    elementId: ElementId,
    selectionMode: CanvasSelectionMode
  ) => unknown;
  finalizeCanvasSelectionSession: (previousSelection: SelectionSnapshot) => unknown;
  commitCanvasRectangleSelection: (
    memberIds: readonly ElementId[],
    mode: CanvasRectangleSelectionUpdateMode
  ) => unknown;
  clearCanvasSelection: () => unknown;
  movePointElementByDelta: (action: CanvasPointDragAction) => unknown;
  moveBezierHandleByDelta: (action: CanvasBezierHandleDragAction) => unknown;
  lockedBezierStartLengthIds?: ReadonlySet<ElementId>;
  relativePathStationIds?: ReadonlySet<ElementId>;
  cancelLockedBezierStartLength?: (gestureId?: number) => boolean;
  applyPickedNumericReference: (numericReferenceExpression: string, candidateElementId?: ElementId) => unknown;
  applyNumericExpressionReference: (action: {
    elementId: ElementId;
    parameterKey: string;
    numericExpression: string;
  }) => unknown;
  applyPickedLine: (action: {
    pickedLineId: ElementId;
    pickedLineCandidateElementId?: ElementId;
    pickedLineSourceReference?: CanonicalGeometrySourceReference;
  }) => unknown;
  applyPickedPoint: (action: CanvasPointPickAction) => unknown;
  /** Routes one coordinate-point creation click to the Extension Host. */
  createCoordinatePointAtPointer?: (pointer: CanvasWorldPoint) => unknown;
  /** Ends the exact current coordinate-point creation mode. */
  finishCoordinatePointCreation?: () => unknown;
  /** Shared Canvas keyboard boundary for the active pick scope. */
  dispatchCanvasPickCommand?: (
    commandId: CanvasPickKeyboardCommandId,
    pointPickAction?: CanvasPointPickAction,
    /** The exact candidate list rendered by DrawingCanvas for host-specific Pick flows. */
    pickCandidateAuthority?: readonly PickCandidate[]
  ) => unknown;
  /** Optional host filter layered over the shared point-pick candidates. */
  conversionPointPickRequestId?: number;
  filterPointPickCandidates?: (candidates: PickCandidate[]) => PickCandidate[];
  /** Cancels a host-owned Canvas pick flow while Canvas has focus. */
  cancelCanvasPickOperation?: () => unknown;
  toggleCanvasPointNames?: () => unknown;
  toggleCanvasGeometryNames?: () => unknown;
  toggleCanvasDirectionArrows?: () => unknown;
  toggleCanvasFills?: () => unknown;
  showCanvasDraggableTargets?: boolean;
  /** On-demand authority for an explicit point choice; independent of whether targets are shown. */
  /** undefined keeps the ordinary path; null refuses an unsupported mixed gesture. */
  mixedPolarDragFor?: (element: CadElement) => MixedPolarDragConstraint | null | undefined;
  pointOverlapDragSourceProof?: (element: CadElement, parameterKeys: readonly string[]) => boolean;
  draggableSourceProof?: (element: CadElement, parameterKeys: readonly string[]) => boolean;
  hideCanvasDraggableTargets?: () => void;
  toggleCanvasPoints: () => unknown;
  resolveImageSourceUrl: (sourcePath: string, elementId?: ElementId) => string;
  /** Shared Canvas mode status row rendered above the clipped world-space layer. */
  renderCanvasModeChrome?: () => ReactNode;
  /** Host-owned overlays that use Canvas/world-space coordinates. */
  renderHostDrawingOverlay?: (
    viewportSize: ViewportSize,
    layout?: CanvasHostOverlayLayout
  ) => ReactNode;
  /** Host-owned Canvas UI chrome, outside the clipped world-space layer. */
  renderHostOverlay?: (
    viewportSize: ViewportSize,
    layout?: CanvasHostOverlayLayout
  ) => ReactNode;
};
