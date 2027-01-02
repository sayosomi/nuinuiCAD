import type { ContainerRevealProjection } from "./containerRevealProjection";
import type { GeneratedOccurrenceRevealReceipt } from "./generatedOccurrenceReveal";
import type {ImmutableGeometryReveal} from "./canvasImmutableGeometryReveal";
import type { LockedBezierStartLengthRequest, LockedBezierStartLengthCancel, LockedBezierStartLengthResult } from "./lockedBezierStartLengthProtocol";
import type { GeometryRetargetCanvasCandidateProof } from "./geometryReferenceRetargetCanvasProof";
import type { VscodeCanvasLayerDeclarationDefinition, VscodeCanvasLayerBindingDefinition, VscodeCanvasLayerViewUpdate, VscodeCanvasLayerViewRestore } from "./canvasLayerVisibilityProtocol";
import type { NativeReleaseHostEvidence } from "../performance/nativeCanvasReleaseHostTimeline";
import type {
  CanvasGeneratedDefinitionConfirm, CanvasGeneratedDefinitionConfirmation,
  CanvasGeneratedSelectionProof, CanvasGeneratedSelectionPublication
} from "./canvasGeneratedSelectionProtocol";
import type { CanvasReferenceCopyFromWebview, CanvasReferenceCopyToWebview } from "./canvasReferenceCopyProtocol";
import type { BenchmarkFixtureManifestEntry } from "../performance/benchmarkFixtureManifest";
import type { BenchmarkMachine, BenchmarkRenderSurface } from "../performance/benchmarkResultSchema";
import type { CanvasOpenFrameRejectReason, CanvasOpenPanelConfig } from "../performance/canvasOpenCapture";
import type { CanvasOpenFrameAcknowledgement } from "../performance/canvasOpenFrameObserver";
import type { LineSplice } from "@nuinuicad/nui-language/document";
import type { NormalizedSourceRange } from "@nuinuicad/nui-language";
import type {
  DslCanvasRevealDegradation,
  DslCanvasRevealFailureReason,
  DslCanvasRevealHiddenLayer,
  DslCanvasRevealSourceTarget
} from "@nuinuicad/nui-language";
import type { DslRevealRuntimeNavigationProjection } from "@nuinuicad/nui-language";
import type {
  VscodeCanvasRibbonId,
  VscodeCanvasRibbonPositions
} from "./vscodeCanvasRibbonConfig";
import type { VscodeCanvasHoverPublication, VscodeCanvasHoverReceipt } from "./canvasHoverProtocol";
import type { VscodeCanvasObservationToExtensionMessage } from "./canvasObservationProtocol";
import type { VscodeCanvasThemeToExtensionMessage } from "./vscodeCanvasThemeProtocol";
import type { VscodeMultiDocumentGraphPublication } from "./multiDocumentGraphTransport";
import type {
  VscodeExtensionToOutputPreviewMessage,
  VscodeOutputPreviewToExtensionMessage
} from "./outputPreviewProtocol";
import type {
  VscodeExtensionToReferencePickMessage,
  VscodeReferencePickToExtensionMessage
} from "./referencePickProtocol";
import type { VscodeRuntimeDiagnosticsToExtensionMessage } from "./runtimeDiagnosticsProtocol";
import type {
  VscodeCanvasUpdateProgressStart,
  VscodeSurfaceFeedbackIncarnationAcknowledgement,
  VscodeSurfaceFeedbackIncarnationChallenge,
  VscodeSurfaceCompilerFailureToWebview,
  VscodeWebviewReady,
  VscodeSurfaceFeedbackToExtensionMessage
} from "./surfaceFeedbackProtocol";
import type {
  VscodeInlineModuleCanvasTargetsPublication,
  VscodeInlineModuleSelectionResult,
  VscodeInlineModuleSelectionRequest
} from "./inlineModuleProtocol";
import type { VscodeWebviewPresentation } from "./webviewPresentation";
import type { CanvasGridSettings } from "../components/canvasGrid";

export type {
  VscodeCanvasObservationElementSource,
  VscodeCanvasObservationIssueSummary,
  VscodeCanvasObservationPublication,
  VscodeCanvasObservationSelectionSubject,
  VscodeCanvasObservationSnapshot,
  VscodeCanvasObservationToExtensionMessage
} from "./canvasObservationProtocol";
export type { VscodeCanvasThemePublication } from "./vscodeCanvasThemeProtocol";
export type {
  VscodeExtensionToOutputPreviewMessage,
  VscodeOutputPreviewExportAvailability,
  VscodeOutputPreviewExportFormat,
  VscodeOutputPreviewExportRequest,
  VscodeOutputPreviewExportResult,
  VscodeOutputPreviewPlaceCommit,
  VscodeOutputPreviewPlaceCoordinatePatch,
  VscodeOutputPreviewRevealFailureReason,
  VscodeOutputPreviewRevealRequest,
  VscodeOutputPreviewRevealResult,
  VscodeOutputPreviewToExtensionMessage
} from "./outputPreviewProtocol";
export type {
  VscodeExtensionToReferencePickMessage,
  VscodeReferencePickCancelRequest,
  VscodeReferencePickConfirmedResult,
  VscodeReferencePickNumericCandidate,
  VscodeReferencePickNumericPropertyDraft,
  VscodeReferencePickResult,
  VscodeReferencePickStartedResult,
  VscodeReferencePickStartRequest,
  VscodeReferencePickTargetProof,
  VscodeReferencePickTerminalResult,
  VscodeReferencePickToExtensionMessage
} from "./referencePickProtocol";
export type {
  VscodeRuntimeDiagnosticsPublication,
  VscodeRuntimeDiagnosticsToExtensionMessage
} from "./runtimeDiagnosticsProtocol";
export type {
  VscodeCanvasFeedbackGraphIdentity,
  VscodeCanvasFrameDrawn,
  VscodeCanvasFrameIdentity,
  VscodeCanvasUpdateProgressStart,
  VscodeSurfaceFeedbackIncarnationAcknowledgement,
  VscodeSurfaceFeedbackIncarnationChallenge,
  VscodeSurfaceDiagnosticsPublication,
  VscodeSurfaceCompilerFailure,
  VscodeSurfaceCompilerFailureToWebview,
  VscodeSurfaceFeedbackDiagnostic,
  VscodeSurfaceFeedbackToExtensionMessage,
  VscodeSurfaceOperationFailure,
  VscodeWebviewReady
} from "./surfaceFeedbackProtocol";
export type {
  VscodeMultiDocumentGraphPublication,
  VscodeMultiDocumentGraphSnapshot,
  VscodeMultiDocumentSemanticIdentity,
  VscodeMultiDocumentSourceLocation,
  VscodeMultiDocumentSourceSnapshot
} from "./multiDocumentGraphTransport";
export type {
  VscodeInlineModuleCanvasTargetProof,
  VscodeInlineModuleCanvasTargetsPublication,
  VscodeInlineModuleGeneratedGroupProof,
  VscodeInlineModuleSelectionRequest,
  VscodeInlineModuleSelectionResult
} from "./inlineModuleProtocol";
export type { VscodeWebviewLocale, VscodeWebviewPresentation } from "./webviewPresentation";

export const vscodeWebviewSurfaceKinds = [
  "canvas",
  "outputPreview"
] as const;
export type VscodeWebviewSurfaceKind = (typeof vscodeWebviewSurfaceKinds)[number];

export const vscodeWebviewSurfaceDataAttribute = "data-nuinui-surface";

export type VscodeCanvasContextMenuKind = "blank" | "element" | "ribbon" | "staleReferenceCopy";

export type VscodeCanvasPointer = { x: number; y: number };

export type VscodeCanvasDisplayState = {
  showCanvasPointNames: boolean;
  showCanvasGeometryNames: boolean;
  showCanvasPoints: boolean;
  showCanvasDirectionArrows?: boolean;
  showCanvasFills?: boolean;
  showCanvasDraggableTargets?: boolean;
  canvasGridEnabled?: boolean;
  canvasGridSnapEnabled?: boolean;
};

export const vscodeCanvasPointerContextKeys = {
  x: "nuinuiCAD.canvasPointerWorldX",
  y: "nuinuiCAD.canvasPointerWorldY"
} as const;

export const VSCODE_CANVAS_HAS_COORDINATE_POINT_CONVERSION_TARGET_CONTEXT_KEY =
  "nuinuiCAD.canvasHasCoordinatePointConversionTarget";

export const VSCODE_CANVAS_GRID_SNAP_ENABLED_CONTEXT_KEY =
  "nuinuiCAD.canvasGridSnapEnabled";

export const VSCODE_CANVAS_GRID_ENABLED_CONTEXT_KEY =
  "nuinuiCAD.canvasGridEnabled";

export const isVscodeCanvasPointer = (value: unknown): value is VscodeCanvasPointer => {
  if (typeof value !== "object" || value === null) return false;
  const pointer = value as Partial<VscodeCanvasPointer>;
  return Number.isFinite(pointer.x) && Number.isFinite(pointer.y);
};

export const vscodeWebviewContextDataFor = (
  section: string,
  values: Readonly<Record<string, string | number | boolean>> = {}
): string => JSON.stringify({
  webviewSection: section,
  ...values,
  preventDefaultContextMenuItems: true
});

type CanvasSnapshotMenuSelection = {
  documentUri: string;
  documentVersion: number;
  incarnationId: string;
  generation: number;
  selectionCount?:number;
  readOnlyPublic?:true;
  compiledDocumentRevision: number;
  evaluationRequestRevision: number;
};

export const vscodeCanvasContextDataFor = (
  kind: VscodeCanvasContextMenuKind,
  hasSelection: boolean,
  pointer?: VscodeCanvasPointer,
  canSelectInstance = false,
  hasCoordinatePointConversionTarget = false,
  displayState?: VscodeCanvasDisplayState,
  referenceCopy?: { generation: number; documentUri: string; incarnationId: string },
  generatedSelection?: Pick<CanvasGeneratedSelectionProof, "generation" | "hostDocumentUri" | "incarnationId" | "canDefine">,
  multiCopy?: { generation: number; documentUri: string; incarnationId: string },
  ordinaryDefinition?: { generation: number; documentUri: string; incarnationId: string },
  selectionReadOnly = false,
  snapshot?: CanvasSnapshotMenuSelection,
  belongingRange?:{available:boolean;selected:boolean}
): string => vscodeWebviewContextDataFor(kind, {
  ...(kind === "element" && !selectionReadOnly && snapshot ? {
    ...(snapshot.readOnlyPublic?{"nuinuiCAD.canvasPublicSnapshotReady":true}:{"nuinuiCAD.canvasSnapshotReady":true}),
    "nuinuiCAD.canvasSnapshotDocument": snapshot.documentUri,
    "nuinuiCAD.canvasSnapshotDocumentVersion": snapshot.documentVersion,
    "nuinuiCAD.canvasSnapshotIncarnation": snapshot.incarnationId,
    "nuinuiCAD.canvasSnapshotGeneration": snapshot.generation,
    ...(snapshot.selectionCount===undefined?{}:{"nuinuiCAD.canvasSnapshotSelectionCount":snapshot.selectionCount}),
    "nuinuiCAD.canvasSnapshotCompiledRevision": snapshot.compiledDocumentRevision,
    "nuinuiCAD.canvasSnapshotEvaluationRequestRevision": snapshot.evaluationRequestRevision
  } : {}),
  ...((kind === "element" || kind === "staleReferenceCopy") && referenceCopy ? {
    "nuinuiCAD.canvasCanCopyReference": true,
    "nuinuiCAD.canvasReferenceCopyGeneration": referenceCopy.generation,
    "nuinuiCAD.canvasReferenceCopyDocument": referenceCopy.documentUri,
    "nuinuiCAD.canvasReferenceCopyIncarnation": referenceCopy.incarnationId
  } : {}),
  ...(kind === "element" && multiCopy ? {
    "nuinuiCAD.canvasCanExplainMultiCopy": true,
    "nuinuiCAD.canvasMultiCopyGeneration": multiCopy.generation,
    "nuinuiCAD.canvasMultiCopyDocument": multiCopy.documentUri,
    "nuinuiCAD.canvasMultiCopyIncarnation": multiCopy.incarnationId
  } : {}),
  ...(kind === "element" && ordinaryDefinition ? {
    "nuinuiCAD.canvasOrdinaryDefinitionGeneration": ordinaryDefinition.generation,
    "nuinuiCAD.canvasOrdinaryDefinitionDocument": ordinaryDefinition.documentUri,
    "nuinuiCAD.canvasOrdinaryDefinitionIncarnation": ordinaryDefinition.incarnationId
  } : {}),
  "nuinuiCAD.canvasHasSelection": hasSelection,
  ...(selectionReadOnly ? { "nuinuiCAD.canvasSelectionReadOnly": true } : {}),
  ...(generatedSelection ? {
    "nuinuiCAD.canvasHasGeneratedSelection": true,
    "nuinuiCAD.canvasCanDefineGeneratedSelection": generatedSelection.canDefine,
    "nuinuiCAD.canvasGeneratedSelectionGeneration": generatedSelection.generation,
    "nuinuiCAD.canvasGeneratedSelectionDocument": generatedSelection.hostDocumentUri,
    "nuinuiCAD.canvasGeneratedSelectionIncarnation": generatedSelection.incarnationId
  } : {}),
  "nuinuiCAD.canvasCanSelectInstance": canSelectInstance,
  ...(belongingRange?{"nuinuiCAD.canvasCanSelectBelongingRange":belongingRange.available,"nuinuiCAD.canvasHasRangeSelection":belongingRange.selected}:{}),
  ...(displayState ? {
    "nuinuiCAD.showCanvasPointNames": displayState.showCanvasPointNames,
    "nuinuiCAD.showCanvasGeometryNames": displayState.showCanvasGeometryNames,
    "nuinuiCAD.showCanvasPoints": displayState.showCanvasPoints,
    ...(displayState.showCanvasDirectionArrows === undefined
      ? {}
      : { "nuinuiCAD.showCanvasDirectionArrows": displayState.showCanvasDirectionArrows }),
    ...(displayState.showCanvasFills === undefined ? {} : { "nuinuiCAD.showCanvasFills": displayState.showCanvasFills }),
    ...(displayState.showCanvasDraggableTargets === undefined ? {} : { "nuinuiCAD.showCanvasDraggableTargets": displayState.showCanvasDraggableTargets }),
    ...(displayState.canvasGridEnabled === undefined
      ? {}
      : { [VSCODE_CANVAS_GRID_ENABLED_CONTEXT_KEY]: displayState.canvasGridEnabled }),
    ...(displayState.canvasGridSnapEnabled === undefined
      ? {}
      : { [VSCODE_CANVAS_GRID_SNAP_ENABLED_CONTEXT_KEY]: displayState.canvasGridSnapEnabled })
  } : {}),
  ...(hasCoordinatePointConversionTarget
    ? { [VSCODE_CANVAS_HAS_COORDINATE_POINT_CONVERSION_TARGET_CONTEXT_KEY]: true }
    : {}),
  ...(kind === "blank" && pointer && isVscodeCanvasPointer(pointer)
    ? {
        [vscodeCanvasPointerContextKeys.x]: pointer.x,
        [vscodeCanvasPointerContextKeys.y]: pointer.y
      }
    : {})
});

export const isVscodeWebviewSurfaceKind = (value: unknown): value is VscodeWebviewSurfaceKind =>
  typeof value === "string" &&
  (vscodeWebviewSurfaceKinds as readonly string[]).includes(value);

export const parseVscodeWebviewSurfaceKind = (value: unknown): VscodeWebviewSurfaceKind | null =>
  isVscodeWebviewSurfaceKind(value) ? value : null;

/** Dual identity for the already-requested last-good Canvas frame. Never
 * interchangeable with current evaluation/diagnostics authority. */
export type VscodeCanvasStaleRustIdentity = {
  incarnationId: string;
  hostDocumentUri: string;
  documentVersion: number;
  currentGraphRevision: number;
  currentSourceRevision: number;
  oldGraphRevision: number;
  oldSourceRevision: number;
};

/** Current ordinary native input's source-owned identity table. The Host
 * verifies the current document and recompiles this table only on drag use. */
export type VscodeCanvasLocalDragIdentity = {
  documentVersion:number; hostDocumentUri:string; sourceRevision:number; incarnationId:string;
  statementIds:readonly (readonly [number,string])[];
};
/** Route selected inspection independently of ordinary native evaluation.
 * This checks only the mode; the native decoder still owns payload validation. */
export const requestsGeneratedOccurrenceInspection = (input: unknown): input is {
  inspectionSelector: { mode: "generatedOccurrenceInputs" };
} => {
  if (typeof input !== "object" || input === null || !("inspectionSelector" in input)) return false;
  const selector = input.inspectionSelector;
  return typeof selector === "object" && selector !== null && "mode" in selector &&
    selector.mode === "generatedOccurrenceInputs";
};

/** The paired const-name inspection belongs to the current Source command,
 * never to a Webview request (including the ordinary publication lane). */
export const requestsHostOnlyLocalRangeGeneratedInput = (input: unknown): boolean => {
  if (typeof input !== "object" || input === null || !("inspectionSelector" in input)) return false;
  const selector = input.inspectionSelector;
  return typeof selector === "object" && selector !== null && "mode" in selector &&
    selector.mode === "localRangeGeneratedInput";
};

export type VscodeRustEvaluationRequest = {
  type: "rustEvaluationRequest";
  id: number;
  input: unknown;
  canvasGraphIdentity?: import("./surfaceFeedbackProtocol").VscodeCanvasFeedbackGraphIdentity & { documentVersion: number };
  canvasStaleGraphIdentity?: VscodeCanvasStaleRustIdentity;
  canvasLocalDragIdentity?:VscodeCanvasLocalDragIdentity;
};

export type VscodeDocumentChangeReason = "edit" | "undo" | "redo";

export type VscodeCanvasNavigationResult =
  | { type: "canvasNavigationResult"; requestId: number; status: "resolved"; degradations: readonly DslCanvasRevealDegradation[] }
  | { type: "canvasNavigationResult"; requestId: number; status: "failed"; reason: DslCanvasRevealFailureReason; hiddenLayers?: readonly DslCanvasRevealHiddenLayer[] }
  | { type: "canvasNavigationResult"; requestId: number; status: "focused" };

export type VscodeCanvasNavigationRequest =
  | {
      type: "canvasNavigationRequest";
      requestId: number;
      documentVersion: number;
      normalizedSourceOffset: number;
      calculationOnlyReveal?: ImmutableGeometryReveal;
      generatedOccurrenceReveal?: GeneratedOccurrenceRevealReceipt;
      generatedOccurrenceUnavailable?: true;
      generatedOccurrenceLocalQuery?: true;
      sourceTarget?: never;
      containerProjection?: never;
      sourceRevision?: never;
      graphRevision?: never;
    }
  | {
      type: "canvasNavigationRequest";
      requestId: number;
      documentVersion: number;
      normalizedSourceOffset: number;
      calculationOnlyReveal?: ImmutableGeometryReveal;
      generatedOccurrenceReveal?: GeneratedOccurrenceRevealReceipt;
      generatedOccurrenceUnavailable?: true;
      sourceTarget: DslCanvasRevealSourceTarget;
      sourceRevision: number;
      graphRevision: number;
      runtimeProjection?: DslRevealRuntimeNavigationProjection;
      containerProjection?: ContainerRevealProjection;
    };

/** Host-checkable identity of the imported graph used to prepare a Canvas edit. */
export type VscodeCanvasGraphCommitAuthority = {
  rootDocumentId: string;
  graphRevision: number;
};

export type VscodeCanvasTextInsertion = {
  originalSourceText: string;
  offset: number;
  insertedText: string;
};

export type CanvasRefusalDisplayIdentity = {
  hostDocumentUri: string;
  graphRevision: number;
  sourceRevision: number;
  documentEpoch: number;
};

export type VscodeCoordinatePointConversionStartIdentity = {
  requestId: number;
  documentUri: string;
  documentVersion: number;
  sourceStatementIndex: number;
};

/** Exact evaluation presented by an unfinished authoring draft, not edit authority. */
export type CanvasDraftDefinitionFrameProof = {
  rootDocumentId: string;
  graphRevision: number;
  sourceRevision: number;
  evaluationRequestId: number;
};

export type GeometryReferenceRetargetCanvasTicket = {
  requestId: number;
  documentUri: string;
  documentVersion: number;
};

export type GeometryReferenceRetargetCanvasStart = GeometryReferenceRetargetCanvasTicket & {
  type: "geometryReferenceRetargetCanvasStart";
  normalizedSource: string;
  proofs: readonly GeometryRetargetCanvasCandidateProof[];
};

export type GeometryReferenceRetargetCanvasCancel = GeometryReferenceRetargetCanvasTicket & {
  type: "geometryReferenceRetargetCanvasCancel";
};

export type GeometryReferenceRetargetCanvasCheckConfirmation = GeometryReferenceRetargetCanvasTicket & {
  type: "geometryReferenceRetargetCanvasCheckConfirmation";
  confirmationId: string;
  candidateIndex: number;
};

export type GeometryReferenceRetargetCanvasResult = GeometryReferenceRetargetCanvasTicket & {
  type: "geometryReferenceRetargetCanvasResult";
} & (
  | { status: "started"; visibleCandidateIndexes: readonly number[] }
  | { status: "canceled" | "stale" }
  | { status: "confirmationRequested"; candidateIndex: number }
  | { status: "confirmed"; candidateIndex: number; confirmationId: string }
);

export type VscodeToExtensionMessage =
  | {type:"canvasBelongingRangeChoiceRequest";requestId:number;documentVersion:number;items:readonly {key:string;label:string;description:string}[]}
  | LockedBezierStartLengthRequest
  | LockedBezierStartLengthCancel
  | VscodeCanvasLayerViewUpdate
  | VscodeCanvasLayerDeclarationDefinition
  | VscodeCanvasLayerBindingDefinition
  | CanvasReferenceCopyFromWebview
  | { type: "canvasSnapshotSavePlan"; requestId: number; documentVersion: number; hostDocumentUri: string;
      incarnationId: string; selectionGeneration: number; selectedElementIds: readonly string[];
      compiledDocumentRevision: number; evaluationRequestRevision: number;
      graphAuthority?: VscodeCanvasGraphCommitAuthority; sourceText: string }
  | { type: "canvasNativeEditFence"; incarnationId:string; busy:boolean }
  | { type: "canvasNativeEditBusy"; incarnationId:string }
  | { type: "canvasSnapshotSaveRejected"; requestId: number; incarnationId: string; explanation?: string }
  | { type: "canvasSnapshotSaveValidated"; requestId: number; validationId: number; current: boolean }
  | VscodeWebviewReady
  | { type: "webviewReady" }
  | VscodeSurfaceFeedbackIncarnationAcknowledgement
  | { type: "webviewEditableFocus"; focused: boolean }
  | { type: "canvasOverlapFocusWatch"; documentVersion: number; incarnationId: string; menuToken: number; active: boolean }
  | { type: "canvasEmptyCopyOffer"; documentVersion: number; incarnationId: string; gate: number;
      display: CanvasRefusalDisplayIdentity | null }
  | { type: "canvasMissingDefinitionDisplay"; documentVersion: number; incarnationId: string; gate: number;
      display: CanvasRefusalDisplayIdentity | null }
  | { type: "canvasDefinitionRefusalFocusLost"; documentVersion: number; incarnationId: string }
  | { type: "canvasOperationRefusalChecked"; requestId: number; documentVersion: number; incarnationId: string; current: boolean; phase?: "final" }
  | {
      type: "canvasCoordinatePointCreationState";
      active: boolean;
      modeRunId: number;
      documentVersion: number;
    }
  | {
      type: "canvasCoordinatePointCreationClick";
      modeRunId: number;
      documentVersion: number;
      pointer: VscodeCanvasPointer;
    }
  | { type: "canvasRibbonPositionCommit"; ribbonId: VscodeCanvasRibbonId; x: number; y: number }
  | { type: "toggleCanvasGrid" }
  | { type: "configureCanvasGrid" }
  | { type: "toggleCanvasGridSnap" }
  | { type: "webviewAuthoritativeDocumentReady"; documentVersion: number; incarnationId: string; sourceRevision?: number; hoverSourceGeneration?: number }
  | VscodeSurfaceFeedbackToExtensionMessage
  | VscodeRuntimeDiagnosticsToExtensionMessage
  | VscodeCanvasObservationToExtensionMessage
  | VscodeCanvasHoverPublication
  | CanvasGeneratedSelectionPublication
  | CanvasGeneratedDefinitionConfirmation
  | VscodeInlineModuleCanvasTargetsPublication
  | VscodeInlineModuleSelectionResult
  | VscodeCanvasThemeToExtensionMessage
  | VscodeReferencePickToExtensionMessage
  | GeometryReferenceRetargetCanvasResult
  | { type: "canvasActivePickDefinitionFocusProof"; probeId: number; confirmationId: number; current: boolean }
  | {
      type: "canvasSourceDefinitionShortcutProof";
      probeId: number;
      activePick?: { requestId: number; frame: CanvasDraftDefinitionFrameProof };
      selection: { documentVersion: number; runtimeElementId: string; selectionGeneration: number } | null;
    }
  | {
      type: "canvasSourceDefinitionResult";
      requestId: number;
      generatedGeneration?: number;
      documentVersion: number | null;
      runtimeElementId: string | null;
      range: NormalizedSourceRange | null;
      partialGraph?: CanvasDraftDefinitionFrameProof;
    }
  | VscodeCanvasNavigationResult
  | VscodeRustEvaluationRequest
  | {
      type: "canvasPointerPublication";
      documentVersion: number;
      pointer: VscodeCanvasPointer;
    }
  | {
      type: "canvasFreePointAtPointerResult";
      requestId: number;
      status: "applied" | "rejected";
      documentVersion: number;
      rejectionReason?: string;
      nextSourcePosition?: { line: number; character: number };
    }
  | {
      type: "canvasCoordinatePointCreationStartResult";
      requestId: number;
      documentVersion: number;
      status: "started" | "ignored" | "rejected";
      errorMessage?: string;
    }
  | {
      type: "canvasCommit";
      sourceText: string;
      expectedDocumentVersion: number;
      hostDocumentUri?: string;
      graphAuthority?: VscodeCanvasGraphCommitAuthority;
      mutationKind: "model-patch" | "text-insertion" | "reset";
      splices?: readonly LineSplice[];
      textInsertion?: VscodeCanvasTextInsertion;
      operationId?: number;
      nativeReleaseCapture?: { runId: string; purpose: "release" | "reset" };
      dragOrigin?: { incarnationId: string };
      coordinatePointConversionRequestId?: number;
      coordinatePointCreationRequestId?: number;
      coordinatePointConversionBaseReference?: string;
    }
  | ({ type: "coordinatePointConversionStarted"; checked?: true } & VscodeCoordinatePointConversionStartIdentity)
  | ({ type: "coordinatePointConversionInvalidated" } & VscodeCoordinatePointConversionStartIdentity)
  | {
      type: "coordinatePointConversionResult";
      requestId: number;
      operationId: number;
      documentUri: string;
      documentVersion: number;
      origin: "source" | "canvas";
      mode: "xy" | "angle-distance";
      status: "applied" | "noop" | "rejected" | "canceled";
      classification: "all-success" | "partial-success" | "all-skipped";
      successfulTargetIds: readonly string[];
      successfulTargetCount: number;
      skippedTargets: readonly {
        targetId: string;
        reason: { code: string; message: string };
      }[];
      skippedTargetCount: number;
    }
  | { type: "benchmarkResult"; result: unknown }
  | { type: "nativeReleaseBenchmarkResult"; runId: string; result: unknown }
  | { type: "benchmarkError"; error: string }
  | { type:"canvasOpenPairedSourceArmed";runId:string;openId:string;documentToken:string }
  | { type:"canvasOpenPairedSourceReaction";runId:string;openId:string;documentToken:string;documentVersion:number|null;
      isCurrentDraw:boolean;isProjectedDraw:boolean }
  | {
      type: "canvasOpenFrameAcknowledgement";
      acknowledgement: CanvasOpenFrameAcknowledgement;
    }
  | {
      type: "canvasOpenFrameStatus";
      runId: string;
      openId: string;
      documentToken: string;
      reason: CanvasOpenFrameRejectReason;
      documentVersion: number | null;
      sourceRevision: number | null;
      graphRevision: number | null;
      rustEvaluationRequestId: number | null;
    }
  | VscodeOutputPreviewToExtensionMessage;

export type VscodeCanvasCommandId =
  | "undo"
  | "redo"
  | "clearCanvasSelection"
  | "selectParentGroup"
  | "selectInstance"
  | "resetCanvasView"
  | "fitDrawing"
  | "toggleCanvasPointNames"
  | "toggleCanvasGeometryNames"
  | "toggleCanvasDirectionArrows"
  | "toggleCanvasFills"
  | "toggleCanvasDraggableTargets"
  /** @deprecated Compatibility alias for Point Names. */
  | "toggleCanvasElementNames"
  | "toggleCanvasPoints"
  | "duplicateAsSnapshot";

export type VscodeBenchmarkConfig = {
  runId: string;
  fixtureId: string;
  fixtureHash: string;
  fixtureSource: string;
  fixture: BenchmarkFixtureManifestEntry;
  build: {
    gitCommit: string;
    appVersion: string;
    machine: BenchmarkMachine;
  };
  expectedRenderSurface?: BenchmarkRenderSurface;
  nativeRelease?: {
    fixturePath: string;
    smoke: boolean;
    fileSha256: Readonly<Record<string, string>>;
    rustBinarySha256: string;
  };
  resultPath: string;
};

/** Presentation URLs belonging to the source snapshot in the same host message. */
export type VscodeCanvasImageResources = Readonly<Record<string, string>>;

export type SewingHighlight = {
  frame: import("./surfaceFeedbackProtocol").VscodeCanvasFrameIdentity;
  incarnationId: string;
  hostDocumentUri: string;
  traces: import("../output/sewingTraces").SewingTrace[];
  fit: boolean;
};

export type ExtensionToVscodeMessage =
  | { type: "canvasSeamHighlight"; sequence: number; display: SewingHighlight | null }
  | {type:"canvasBelongingRangeChoiceResult";requestId:number;documentVersion:number;key:string|null}
  | LockedBezierStartLengthResult
  | VscodeCanvasHoverReceipt
  | VscodeCanvasLayerViewRestore
  | { type: "nativeReleaseHostEvidence"; runId: string; evidence: NativeReleaseHostEvidence }
  | CanvasReferenceCopyToWebview
  | { type: "webviewPresentation"; presentation: VscodeWebviewPresentation }
  | VscodeSurfaceFeedbackIncarnationChallenge
  | VscodeCanvasUpdateProgressStart
  | VscodeSurfaceCompilerFailureToWebview
  | {
      type: "canvasCoordinatePointCreationStart";
      requestId: number;
      documentVersion: number;
      hostDocumentUri: string;
    }
  | { type: "canvasCoordinatePointCreationAbort"; modeRunId: number }
  | { type: "replaceTextDocument"; sourceText: string; documentVersion: number; hostDocumentUri?: string; imageResources?: VscodeCanvasImageResources; hoverSourceGeneration?: number; namespaceTransition?: true }
  | { type: "commitText"; sourceText: string; documentVersion: number; reason: VscodeDocumentChangeReason; hostDocumentUri?: string; imageResources?: VscodeCanvasImageResources; hoverSourceGeneration?: number; namespaceTransition?: true }
  | { type: "canvasImageResources"; sourceText: string; documentVersion: number; hostDocumentUri: string; imageResources: VscodeCanvasImageResources }
  | VscodeMultiDocumentGraphPublication
  | VscodeExtensionToReferencePickMessage
  | GeometryReferenceRetargetCanvasStart
  | GeometryReferenceRetargetCanvasCancel
  | GeometryReferenceRetargetCanvasCheckConfirmation
  | { type: "canvasSourceDefinitionShortcutProbe"; probeId: number; documentVersion: number; invokedAt: number }
  | { type: "canvasActivePickDefinitionFocusProbe"; probeId: number; confirmationId: number }
  | { type: "canvasSourceDefinitionShortcutRetire"; invokedAt: number }
  | { type: "canvasSourceDefinitionRequest"; requestId: number; generatedGeneration?: number; selectionGeneration?: number; selectedRuntimeElementId?: string; shortcutProbeId?: number }
  | CanvasGeneratedDefinitionConfirm
  | { type: "canvasRevealStarted"; requestId: number }
  | VscodeCanvasNavigationRequest
  | VscodeInlineModuleSelectionRequest
  | { type: "focusCanvas"; requestId: number }
  | { type: "canvasOverlapFocusLost"; documentVersion: number; incarnationId: string; menuToken: number }
  | { type: "canvasSnapshotSaveValidate"; requestId: number; validationId: number }
  | { type: "canvasSnapshotSaveFinished"; requestId: number }
  | { type: "canvasOperationRefusalCheck"; requestId: number; documentVersion: number; incarnationId: string;
      reason: "overlap" | "private-module" | "missing-dependency" | "no-copy-selection" | "multi-copy-selection" | "no-definition-selection" | "multi-definition-selection"; operation: "copy" | "source-definition"; gate: number; phase?: "final";
      definitionFrame?: { graphRevision: number; sourceRevision: number; compiledDocumentRevision: number;
        evaluationRevision: number; evaluationRequestRevision: number } }
  | { type: "canvasThemeChanged"; generation: number }
  | { type: "canvasRibbonPositions"; positions: VscodeCanvasRibbonPositions }
  | { type: "canvasGridConfiguration"; settings: CanvasGridSettings }
  | {
      type: "canvasFreePointAtPointer";
      requestId: number;
      documentVersion: number;
      pointer: VscodeCanvasPointer;
      sourcePosition: { documentVersion: number; line: number; character: number };
    }
  | {
      type: "canvasCommitResult";
      operationId: number;
      status: "accepted" | "rejected";
      documentVersion: number;
    }
  | {
      type: "coordinatePointConversionStart";
      requestId: number;
      documentUri: string;
      documentVersion: number;
      mode: "xy" | "angle-distance";
      targetIds: readonly string[];
      origin: "source" | "canvas";
      /** Source-only lookup proof; targetIds for Source are not Canvas identities. */
      sourceTarget?: { sourceStatementIndex: number; normalizedSource: string; hostDocumentUri: string };
      /** The existing conversion session is being used as a Canvas base-pick adapter. */
      canvasBasePick?: boolean;
      selectionGeneration?: number;
    }
  | ({ type: "coordinatePointConversionCheckStarted" } & VscodeCoordinatePointConversionStartIdentity)
  | { type: "coordinatePointConversionCancel"; requestId: number }
  | {
      type: "coordinatePointConversionSelection";
      requestId: number;
      documentVersion: number;
      successfulTargetSourceStatementIndexes: readonly number[];
    }
  | {
      type: "canvasCommand";
      commandId: Exclude<VscodeCanvasCommandId, "duplicateAsSnapshot">;
    }
  | {
      type: "canvasCommand";
      commandId: "duplicateAsSnapshot";
      hostDocumentUri: string;
      snapshotSaveRequestId: number;
      /** Native Snapshot must operate on the whole selection observed at invocation. */
      snapshotSelection: {
        incarnationId: string;
        generation: number;
        compiledDocumentRevision: number;
        evaluationRequestRevision: number;
        readOnlyPublicMemberId?:string;
      };
    }
  | {
    type: "rustEvaluationResponse"; id: number; payload: unknown;
    staleIncarnationId?: string;
    retainedErrorGeometry?: readonly import("../model/canvasOccurrencePresentation").CanvasErrorShape[];
  }
  | { type: "rustEvaluationError"; id: number; error: string; staleIncarnationId?: string }
  | { type: "benchmarkConfig"; config: VscodeBenchmarkConfig }
  | { type: "canvasOpenCaptureConfig"; config: CanvasOpenPanelConfig }
  | VscodeExtensionToOutputPreviewMessage;

export type VscodeWebviewApi = {
  postMessage: (message: VscodeToExtensionMessage) => void;
  getState?: () => unknown;
  setState?: (state: unknown) => void;
};
