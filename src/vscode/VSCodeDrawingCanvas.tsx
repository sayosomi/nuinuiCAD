import {equalFinite as sameRangeLayerOverrides} from "../geometry/runtimePublicationEquality";
import {belongingRangeFrameBounds} from "./belongingRangeFrame";
import type {BelongingRangeSubject} from "../model/belongingRangeSelection";
import { CanvasContainerFrame } from "../components/CanvasContainerFrame";
import { containerScreenFrame } from "../components/moduleInstanceSelectionFrame";
import type { LogicalContainerRevealPresentation } from "./logicalContainerReveal";
import { resolveRelativePathStation } from "../geometry/relativePathStationInput";
import type { EvaluateDocumentInput } from "../geometry/rustEvaluationInput";
import { canvasIdentityOwnerCaptionsFor,canvasIdentityOwnerPathsFromCaptions } from "../model/referencePickPresentationPath";
import { LockedBezierStartLengthClient, sameLockedBezierFrame, type LockedBezierDrawing, type LockedBezierFrame } from "./lockedBezierStartLengthClient";
import type { LockedBezierStartLengthRequest, LockedBezierStartLengthCancel, LockedBezierStartLengthResult } from "./lockedBezierStartLengthProtocol";
import type { ReferencePickCandidatePreview } from "./referencePickCanvasSession";
import type { CanvasLayerDefinitionSelection, CanvasLayerRow, CanvasLayerViewOverride } from "../model/canvasLayerPresentation";
import { mixedPolarDragConstraintFor } from "./canvasMixedPolarDrag";
import { projectMixedPolarDrag, sameMixedPolarDragConstraint, type MixedPolarDragConstraint } from "../model/mixedPolarDrag";
import { SeamHighlightOverlay } from "./SeamHighlightOverlay";
import { ImmutableGeometryRevealOverlay } from "./ImmutableGeometryRevealOverlay";
import type { TemporaryRevealPresentation } from "./canvasTemporaryRevealGeometry";
import { loadedImageAssetForSource } from "../components/imageAssetCache";
import { sourceOwnerCaptionText } from "../model/sourceLexicalCaptions";
import { sameCanvasLayerViewFrame, type CanvasLayerSourceDefault, type VscodeCanvasLocalLayerBindingWitness } from "./canvasLayerVisibilityProtocol";
import { isEditableFocusTarget } from "./webviewEditableFocus";
import { measureNativeReleaseWork } from "../performance/nativeCanvasReleaseWebviewTiming";
import type { NativeReleaseCanvasPointerObservation } from "../performance/nativeCanvasReleaseTrace";
import type { CanvasDragReleaseReceipt } from "../components/canvasHostAdapter";
import { isPrivateModuleReferenceOrigin } from "../model/moduleSemanticCandidateBoundary";
import type { CanvasGeneratedSelectionDraft, CanvasGeneratedSelectionProof } from "./canvasGeneratedSelectionProtocol";
import { indexGeneratedCanvasSelection, type GeneratedCanvasSelectionIndex } from "../model/generatedCanvasSelection";
import { canvasGeneratedSelectionEligibility, canvasPresentationEligibleElementIds, evaluationWithCanvasPresentationVisibility } from "../geometry/canvasDrawingBounds";
import { canvasExampleCopyOccurrenceFor, hostCanvasExampleCopyOccurrenceFor, type CanvasExampleCopyOccurrence, canvasReferenceCopyBodyGeometrySupported, canvasReferenceCopyLeavesForCandidate } from "./canvasReferenceCopy";
import type { CanvasReferenceCopyFromWebview, CanvasReferenceCopyIdentity, CanvasReferenceCopyToWebview } from "./canvasReferenceCopyProtocol";
import {
  generatedCanvasReferenceName, generatedCanvasReferenceRoots,
  referencePickCandidateForSelectedElement, referencePickCandidateForSelectedGeneratedOccurrence
} from "../model/referencePickCandidates";
import { canvasReferenceArrayPreviewIsReadable, canvasReferenceCopyPopupFits, sameRetainableCopyAuthority, useVSCodeCanvasReferenceCopy, type CanvasReferenceCopyPreparation } from "./useVSCodeCanvasReferenceCopy";
import { VSCodeCanvasReferenceCopyPopup } from "./VSCodeCanvasReferenceCopyPopup";
import { CanvasOverlapCandidateMenu } from "../components/CanvasOverlapCandidateMenu";
import type { CanvasErrorShape } from "../model/canvasOccurrencePresentation";
import { canvasImageSourceUrl } from "./canvasImageResources";
import type { CanvasRefusalDisplayIdentity, VscodeCanvasGraphCommitAuthority, VscodeCanvasImageResources } from "./protocol";
import type { RefObject } from "react";
import { shallow } from "zustand/shallow";
import { useShallow } from "zustand/react/shallow";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dispatchCommand } from "../commands/commands";
import type { CommandContext, CommandId } from "../commands/commandTypes";
import { commitCanvasRectangleSelection } from "../commands/canvasRectangleSelectionCommands";
import {
  canvasSelectionSnapshot,
  selectCanvasElement,
  cancelCanvasSelectionSession,
  finalizeCanvasSelectionSession,
  previewCanvasSelection,
  resolveOwningModuleInstanceId
} from "../commands/selectionCommands";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import {
  evaluationStateIsCurrentFor,
  type EvaluationEngineState
} from "../geometry/useEvaluationEngine";
import {
  effectiveCompiledDocument,
  effectiveElements,
  useCadDocumentStore
} from "../state/cadDocumentStore";
import { canvasSelectionContainsReadOnly, canvasSelectionMemberCount, canvasSelectionMemberId, orderedCanvasSelection, useCadUiStore } from "../state/cadUiStore";
import type { CadElement, ElementId, EvaluationResult, ForGroupGeneratedRow } from "../types/geometry";
import { sourceOwnerForRuntimeElementId } from "@nuinuicad/nui-language";
import { DrawingCanvas } from "../components/DrawingCanvas";
import { CanvasModeStatus } from "../components/CanvasModeStatus";
import type { DrawingCanvasHandle } from "../components/DrawingCanvas";
import type {
  CanvasHostAdapter,
  CanvasPointDragAction,
  CanvasBezierHandleDragAction,
  CanvasPointPickAction
} from "../components/canvasHostAdapter";
import { webviewCanvasPresentationFor } from "./webviewCanvasPresentation";
import { webviewPresentationTextFor, type VscodeWebviewPresentation } from "./webviewPresentation";
import {
  VSCODE_SURFACE_FEEDBACK_INCARNATION_ID,
  type VscodeCanvasFeedbackGraphIdentity,
  type VscodeCanvasFrameIdentity
} from "./surfaceFeedbackProtocol";
import { useRevisionCoherentCanvasPresentation } from "../components/canvasRevisionPresentation";
import { buildModuleOwnerElementPatch, buildModuleModelPatch, geometryDragSourceProofFor, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { projectIncompleteReferencePickCandidate } from "./referencePickCandidateProjection";
import { referencePickCanvasEvaluationFor } from "./referencePickCanvasSession";
import { VscodeDragPreviewScheduler } from "./vscodeDragPreviewScheduler";
import type { VscodeCanvasRibbonPositions } from "./vscodeCanvasRibbonConfig";
import { vscodeCanvasRibbonCommandFor } from "./vscodeCanvasRibbonCatalog";
import { VSCodeCanvasRibbonOverlay } from "./VSCodeCanvasRibbonOverlay";
import { VSCodeReferencePickOverlay } from "./VSCodeReferencePickOverlay";
import { VSCodeReferencePickModeStatus } from "./VSCodeReferencePickModeStatus";
import { CommandLineBar } from "../components/CommandLineBar";
import { PickModeStatus, PickModeStatusView } from "../components/PickModeStatus";
import { pointAnchorName } from "../components/commandLineProgress";
import { sourceReferenceText } from "../model/moduleSemanticCandidateBoundary";
import type { RibbonPosition } from "../components/commandRibbonFloatingGeometry";
import type { CommandRibbonPresentationActionItem } from "../components/CommandRibbonView";
import { LEGACY_CANVAS_THEME, type CanvasTheme } from "../components/canvasTheme";
import { staleCopyStatusColors } from "./vscodeCanvasTheme";
import {
  DEFAULT_CANVAS_GRID_SETTINGS,
  type CanvasGridSettings
} from "../components/canvasGrid";
import { vscodeCanvasContextDataFor, type VscodeCanvasPointer } from "./protocol";
import {
  useVSCodeReferencePickSession,
  type VscodeReferencePickAuthorityFor,
  type VscodeReferencePickCurrentContext
} from "./useVSCodeReferencePickSession";
import { useVSCodeGeometryReferenceRetargetSession } from "./useVSCodeGeometryReferenceRetargetSession";
import type { VscodeReferencePickStartRequest } from "./referencePickProtocol";
import {
  useVSCodeCoordinatePointConversionSession,
  type VscodeCoordinatePointConversionAuthority,
  type VscodeCoordinatePointConversionCurrentContext
} from "./useVSCodeCoordinatePointConversionSession";
import { coordinatePointConversionTargetEligibility } from "../commands/coordinatePointConversion";
import {
  coordinatePointConversionBaseKeyForPick,
  isCoordinatePointConversionPickTarget
} from "./coordinatePointConversionPick";
import { vscodeWebviewApi } from "./vscodeWebviewApiContext";
import type { VscodeMultiDocumentCanvasRuntimePresentation } from "./multiDocumentRuntimeTransport";
import { canvasLayerSourceDefault, projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { CanvasLayerPanel } from "../components/CanvasLayerPanel";
import {
  canvasModalCanvasCommandAllowed,
  canvasModalCanvasOperationAllowed,
  canvasModalModeFor
} from "./pickModeCanvasPolicy";
import {
  activatePickModeDraftEntry,
  matchingPickModeSessionForTargets,
  pickModeDraftEntryForOption
} from "../model/pickModeSession";

const EMPTY_IMAGE_RESOURCES: VscodeCanvasImageResources = {};
const NO_RUNTIME_ONLY_ELEMENTS: ReadonlySet<ElementId> = new Set();
const EMPTY_CANVAS_EVALUATION = emptyEvaluationResult([]);

export type CanvasDragReleaseTarget = {
  elementId: ElementId;
  sourceStatementId?: string;
};

export type CanvasDragReleaseHostStatus = {
  operationId: number;
  expectedDocumentVersion: number;
  authoritativeDocumentVersion: number | null;
  acknowledgedDocumentVersion: number | null;
  sourceText: string;
  sourceRevision: number;
  documentEpoch: number;
  rootDocumentId?: string | null;
  baseEvaluationRevision?: number;
  baseEvaluationRequestRevision?: number;
  committedGraphRevision?: number | null;
  target: CanvasDragReleaseTarget;
};

type VSCodeDrawingCanvasProps = {
  seamHighlight?: import("./protocol").SewingHighlight | null;
  immutableGeometryReveal?: TemporaryRevealPresentation | LogicalContainerRevealPresentation | null;
  imageResources?: VscodeCanvasImageResources;
  evaluation: EvaluationResult;
  evaluationState?: EvaluationEngineState;
  onNativeProjectedReleaseDraw?: () => void;
  onCanvasLayerViewFrameEligible?: (frame: VscodeCanvasFrameIdentity, drawn: boolean) => void;
  onNativeReleaseFormalDraw?: (identity: VscodeCanvasFrameIdentity, evaluation: EvaluationResult) => void;
  onNativeReleasePointerObservation?: (observation: NativeReleaseCanvasPointerObservation) => void;
  onProductionDrawCompleted?: (draw: {
    drawablePrimitiveCount: number;
    isCurrentDraw: boolean;
    isProjectedDraw: boolean;
  }) => void;
  canvasUpdateProgress?: { generation: number; documentVersion: number } | null;
  surfaceFeedbackIncarnationId?: string;
  canvasUpdateTerminal?: "failed" | "unavailable" | null;
  compilerFailureMessage?: string | null;
  authoringDraft?: LastGoodDslDocument;
  suppressUnverifiedGeometry?: boolean;
  canvasFocusRef: RefObject<HTMLDivElement | null>;
  postCanonicalSourceText: (
    sourceText: string,
    operationId?: number,
    graphAuthority?: VscodeCanvasGraphCommitAuthority
  ) => void;
  postTrackedGeometryRelease?: (
    sourceText: string,
    operationId: number,
    graphAuthority?: VscodeCanvasGraphCommitAuthority,
    target?: CanvasDragReleaseTarget
  ) => boolean;
  canvasDragReleaseHostStatus?: CanvasDragReleaseHostStatus | null;
  onDiscardGeometryRelease?: (operationId: number) => void;
  postCanvasCommit?: (operationId?: number, coordinatePointConversionRequestId?: number, sourceText?:string, graphAuthority?:undefined, releaseTarget?:undefined, sourceBaseReference?:string) => void;
  layerViewFrame?: VscodeCanvasFrameIdentity | null;
  draftLayerViewOverrides?: ReadonlyMap<string, CanvasLayerViewOverride>;
  onDraftLayerViewEvaluated?: (documentVersion: number, identity: VscodeCanvasFeedbackGraphIdentity,
    defaults: readonly CanvasLayerSourceDefault[]) => void;
  postLayerViewUpdate?: (overlays: ReadonlyMap<string, CanvasLayerViewOverride>, sourceRevision: number, graphRevision?: number) => void;
  postLayerDeclarationDefinition?: (selection: CanvasLayerDefinitionSelection, sourceRevision: number, graphRevision?: number) => void;
  postLayerBindingDefinition?: (bindingId: string, sourceRevision: number, graphRevision?: number,
    localWitness?: VscodeCanvasLocalLayerBindingWitness) => void;
  postCanvasPointerPosition?: (pointer: VscodeCanvasPointer) => void;
  canvasTheme?: CanvasTheme;
  canvasGridSettings?: CanvasGridSettings;
  canvasRibbonPositions?: VscodeCanvasRibbonPositions;
  onCanvasRibbonPositionCommit?: (ribbonId: string, position: RibbonPosition) => void;
  onToggleCanvasGrid?: () => void;
  onConfigureCanvasGrid?: () => void;
  onToggleCanvasGridSnap?: () => void;
  multiDocumentRuntimePresentation?: VscodeMultiDocumentCanvasRuntimePresentation | null;
  retainedGraphErrorGeometry?: readonly CanvasErrorShape[];
  staleCanvasPresentation?: {
    status: "loading" | "ready" | "failed";
    currentGraphRevision: number;
    currentSourceRevision: number;
    lastGoodGraphRevision: number;
    lastGoodSourceRevision: number;
  } | null;
  documentVersion?: number | null;
  currentSelectionGeneration?: () => number;
  canSelectBelongingRange?:()=>boolean;
  retireBelongingRange?:()=>void;
  belongingRangeSubjectIsCurrent?:(subject:BelongingRangeSubject,evaluation:object,frameToken:object,layers:ReturnType<typeof projectCanvasLayerPresentation>,generatedTokens:GeneratedCanvasSelectionIndex|null)=>boolean;
  emptyCopyDisplay?: CanvasRefusalDisplayIdentity | null;
  retireDefinitionRefusalFocus?: () => void;
  publishEmptyCopyDisplay?: (gate: number, display: CanvasRefusalDisplayIdentity | null, documentVersion: number) => void;
  missingDefinitionDisplay?: CanvasRefusalDisplayIdentity | null;
  publishMissingDefinitionDisplay?: (gate: number, display: CanvasRefusalDisplayIdentity | null, documentVersion: number) => void;
  feedbackGraphIdentity?: VscodeCanvasFeedbackGraphIdentity | null;
  verifiedLocalFrameGraphAssociation?: {
    normalizedSource: string;
    graphIdentity: VscodeCanvasFeedbackGraphIdentity;
    localExampleCopyOccurrences?: readonly CanvasExampleCopyOccurrence[];
  } | null;
  hostRootDocumentId?: string | null;
  hostDocumentEpoch?: number;
  awaitingHostGraph?: boolean;
  webviewPresentation?: VscodeWebviewPresentation | null;
  onNativeDragBusyChanged?: (busy:boolean) => void;
  postLockedBezierStartLength?: (message: LockedBezierStartLengthRequest | LockedBezierStartLengthCancel) => void;
  postCanvasReferenceCopy?: (message: CanvasReferenceCopyFromWebview) => void;
  generatedLocalGraphIdentityOnly?: boolean;
  publishGeneratedSelection?: (
    draft: CanvasGeneratedSelectionDraft | null,
    isStillSelected?: () => boolean
  ) => CanvasGeneratedSelectionProof | null;
  canvasReferenceCopyEvaluationRequestId?: number | null;
  localNativeDragFrame?:LockedBezierFrame|null;
  localRelativePathStationIds?:ReadonlySet<string>;
  nativeDragInput?:EvaluateDocumentInput;
  staleCanvasReferenceCopyFrame?: Omit<NonNullable<CanvasReferenceCopyIdentity["staleGraph"]>,
    "sourceDocumentId" | "sourceStatementId" | "instancePath"> | null;
  isCanvasReferenceCopyAuthorityCurrent?: (identity: Omit<CanvasReferenceCopyIdentity, "generation">) => boolean;
  currentReferencePickAuthorityFor: VscodeReferencePickAuthorityFor;
  evaluateReferencePickCandidate?: (compiled: LastGoodDslDocument) => Promise<EvaluationResult>;
  currentCoordinatePointConversionAuthorityFor?: (
    expectedDocumentVersion: number
  ) => VscodeCoordinatePointConversionAuthority | null;
  coordinatePointCreationActive?: boolean;
  onFinishCoordinatePointCreation?: () => void;
  postCoordinatePointCreationClick?: (pointer: VscodeCanvasPointer) => void;
};

const normalizedSourceFor = (sourceText: string): string => sourceText.replace(/\r\n/g, "\n");

const mutationWasApplied = (value: unknown): boolean =>
  typeof value === "object" && value !== null && "status" in value && value.status === "applied";

const mutationFeedbackMessage = (value: unknown): string | null =>
  typeof value === "object" && value !== null && "feedbackMessage" in value &&
  typeof value.feedbackMessage === "string"
    ? value.feedbackMessage
    : null;

export type VSCodeDrawingCanvasHandle = DrawingCanvasHandle & {
  hasCurrentCanvasLayerViewFrame?: (frame: VscodeCanvasFrameIdentity) => boolean;
  temporaryRevealNameFor?: (elementId:ElementId,evaluation:EvaluationResult,fallbackName?:string)=>string|undefined;
  temporaryRevealImageFor?: (image:import("../types/geometry").ComputedImage,evaluation:EvaluationResult)=>HTMLImageElement|undefined;
  belongingRangeFrameFor?: (evaluation: EvaluationResult) => {frameToken:object; layers:ReturnType<typeof projectCanvasLayerPresentation>; generatedTokens:GeneratedCanvasSelectionIndex|null}|null;
  generatedRevealPresentationFor?: (evaluation: EvaluationResult) => {index:GeneratedCanvasSelectionIndex;eligibility:GeneratedCanvasSelectionIndex}|null;
  receiveLockedBezierStartLength?: (message: LockedBezierStartLengthResult) => void;
  receiveCanvasReferenceCopy?: (message: CanvasReferenceCopyToWebview) => void;
  isReferencePickActive: () => boolean;
  activeEditPickRequestId: () => number | undefined;
  hasCurrentMultiCopyRefusal?: () => boolean;
  hasCurrentMultiDefinitionRefusal?: () => boolean;
  hasCurrentEmptyCopyDisplay?: (gate: number) => boolean;
  hasCurrentMissingDefinitionDisplay?: (gate: number) => boolean;
  fitDrawing: () => void;
};

export const VSCodeDrawingCanvas = forwardRef<VSCodeDrawingCanvasHandle, VSCodeDrawingCanvasProps>(
  function VSCodeDrawingCanvas({
    imageResources = EMPTY_IMAGE_RESOURCES,
    immutableGeometryReveal, seamHighlight,
    evaluation,
    evaluationState,
    onProductionDrawCompleted,
    onCanvasLayerViewFrameEligible,
    onNativeReleaseFormalDraw,
    onNativeProjectedReleaseDraw,
    onNativeReleasePointerObservation,
    canvasUpdateProgress = null,
    surfaceFeedbackIncarnationId = VSCODE_SURFACE_FEEDBACK_INCARNATION_ID,
    canvasUpdateTerminal = null,
    compilerFailureMessage = null,
    authoringDraft,
    suppressUnverifiedGeometry = false,
    canvasFocusRef,
    postCanonicalSourceText,
    postTrackedGeometryRelease,
    canvasDragReleaseHostStatus,
    onDiscardGeometryRelease,
    postCanvasCommit,
    postLayerViewUpdate,
    layerViewFrame,
    draftLayerViewOverrides,
    onDraftLayerViewEvaluated,
    postLayerBindingDefinition,
    postLayerDeclarationDefinition,
    postCanvasPointerPosition,
    canvasTheme = LEGACY_CANVAS_THEME,
    canvasGridSettings = DEFAULT_CANVAS_GRID_SETTINGS,
    canvasRibbonPositions = {},
    onCanvasRibbonPositionCommit,
    onToggleCanvasGrid,
    onConfigureCanvasGrid,
    onToggleCanvasGridSnap,
    multiDocumentRuntimePresentation: runtimePresentation = null,
    retainedGraphErrorGeometry,
    staleCanvasPresentation = null,
    documentVersion = null,
    feedbackGraphIdentity = null,
    currentSelectionGeneration,
    canSelectBelongingRange,
    belongingRangeSubjectIsCurrent,
    retireBelongingRange,
    emptyCopyDisplay = null,
    publishEmptyCopyDisplay,
    retireDefinitionRefusalFocus,
    missingDefinitionDisplay = null,
    publishMissingDefinitionDisplay,
    verifiedLocalFrameGraphAssociation = null,
    hostRootDocumentId = runtimePresentation?.rootDocumentId,
    hostDocumentEpoch = 0,
    awaitingHostGraph = false,
    webviewPresentation = null,
    postLockedBezierStartLength,
    onNativeDragBusyChanged,
    postCanvasReferenceCopy,
    publishGeneratedSelection,
    generatedLocalGraphIdentityOnly = false,
    canvasReferenceCopyEvaluationRequestId = null,
    localNativeDragFrame,
    localRelativePathStationIds,
    nativeDragInput,
    staleCanvasReferenceCopyFrame = null,
    isCanvasReferenceCopyAuthorityCurrent,
    currentReferencePickAuthorityFor,
    evaluateReferencePickCandidate,
    currentCoordinatePointConversionAuthorityFor,
    coordinatePointCreationActive = false,
    onFinishCoordinatePointCreation,
    postCoordinatePointCreationClick
  }, ref) {
    const compilerEditingBlocked = Boolean(authoringDraft || compilerFailureMessage || suppressUnverifiedGeometry || runtimePresentation?.evaluationOnly);
    const drawingCanvasRef = useRef<DrawingCanvasHandle>(null);
    const runtimePresentationForRoot = runtimePresentation?.rootDocumentId === hostRootDocumentId
      ? runtimePresentation
      : null;
    const referencePickActiveRef = useRef(false);
    const activeEditPickRequestId = useRef<number | undefined>(undefined);
    const nextSourceCommitOperationIdRef = useRef(-1);
    const preparedGraphCommitAuthorityRef = useRef<{
      elementId: ElementId;
      authority: VscodeCanvasGraphCommitAuthority;
    } | null>(null);
    const ownedDragPreviewElementsRef = useRef<CadElement[] | null>(null);
    const elements = useCadDocumentStore(effectiveElements);
    const canonicalElements = useCadDocumentStore((state) => state.elements);
    const hasPreviewElements = useCadDocumentStore((state) => state.previewElements !== null);
    const compiledDocument = useCadDocumentStore(effectiveCompiledDocument);
    const sourceText = useCadDocumentStore((state) => state.sourceText);
    const sourceMatchesLastGoodDocument = useCadDocumentStore((state) => state.sourceText === state.docText);
    const sourceMutationRevision = useCadDocumentStore((state) => state.sourceRevision);
    const currentSourceRevision = useCadDocumentStore((state) => state.currentSourceRevision);
    const evaluationLimitIndex = useCadDocumentStore((state) => state.evaluationLimitIndex);
    const compiledDocumentRevision = useCadDocumentStore((state) => state.compiledDocumentRevision);
    const moduleMaterialization = useCadDocumentStore((state) => state.doc.moduleMaterialization);
    const moduleSemanticAnalysis = useCadDocumentStore((state) => state.doc.moduleSemanticAnalysis);
    const sourceLexicalNamespace = useCadDocumentStore((state) => state.doc.sourceLexicalNamespace);
    const statementInfoByElementId = useCadDocumentStore((state) => state.doc.statementMap?.byElementId);
    const holdLastStableCanvasPresentation = useCadDocumentStore((state) => {
      if (state.sourceUpdate.kind !== "editor") return false;
      if (state.bindingIssueDiagnostics.some(diagnostic => diagnostic.severity === "error")) return true;
      return state.diagnostics.some(diagnostic => {
        if (diagnostic.severity !== "error") return false;
        const owner = diagnostic.isolatedExtractPart;
        const compiled = state.currentCompiled;
        const member = owner && compiled.statements[owner.statementIndex];
        const declaration = member?.kind === "element" && member.extractPart
          ? compiled.statements[member.extractPart.declarationIndex] : undefined;
        // The current local compiler already admits this isolated member.
        // Its error must not pin independently evaluated geometry to an old frame.
        return state.sourceText !== state.docText || !compiled.document ||
          diagnostic.code !== "module-undefined-geometry-reference" ||
          diagnostic.physicalSpan?.sourceRevision !== state.currentSourceRevision ||
          owner?.boundary !== "source" ||
          compiled.statementMap?.statementIdByStatementIndex?.get(owner.statementIndex) !== owner.sourceStatementId ||
          declaration?.kind !== "extract" || declaration.declaration !== "transformCopy" || Boolean(declaration.enclosing);
      });
    });
    const selectedElementId = useCadUiStore((state) => state.selectedElementId);
    const selectedElementIds = useCadUiStore(useShallow((state) => state.selectedElementIds));
    const selectionAnchorElementId = useCadUiStore((state) => state.selectionAnchorElementId);
    const canvasViewport = useCadUiStore((state) => state.canvasViewport);
    const showCanvasPointNames = useCadUiStore((state) => state.showCanvasPointNames);
    const showCanvasGeometryNames = useCadUiStore((state) => state.showCanvasGeometryNames);
    const showCanvasPoints = useCadUiStore((state) => state.showCanvasPoints);
    const showCanvasDirectionArrows = useCadUiStore((state) => state.showCanvasDirectionArrows);
    const showCanvasFills = useCadUiStore((state) => state.showCanvasFills);
    const showCanvasDraggableTargets = useCadUiStore(state => state.showCanvasDraggableTargets);
    const draggableTargetReadOnlyIds = useCadUiStore(state =>
      state.showCanvasDraggableTargets ? state.canvasReadOnlyElementIds : null);
    const hiddenCanvasLayerIds = useCadUiStore((state) => state.hiddenCanvasLayerIds);
    const surfaceFeedbackPresentationIdRef = useRef(0);
    const activePointPickTarget = useCadUiStore((state) => state.activePointPickTarget);
    const activeNumericReferencePickTarget = useCadUiStore((state) => state.activeNumericReferencePickTarget);
    const activeLinePickTarget = useCadUiStore((state) => state.activeLinePickTarget);
    const activePickModeSession = useCadUiStore((state) => state.activePickModeSession);
    const rootOnlySourceEditing = runtimePresentationForRoot?.sourceEditing;
    const rootOnlySourceElementIds = new Set(rootOnlySourceEditing?.compiled.document.elements.map((element) => element.id) ?? []);
    const rootOnlyRuntimeElementIds = new Set(runtimePresentationForRoot?.elements.map((element) => element.id) ?? []);
    const rootOnlySourceAuthorityIsCurrent = Boolean(
      runtimePresentationForRoot?.rootOnly &&
      rootOnlySourceEditing &&
      rootOnlySourceEditing.sourceText.replace(/\r\n/g, "\n") === sourceText.replace(/\r\n/g, "\n") &&
      rootOnlySourceEditing.sourceRevision === runtimePresentationForRoot.rootSourceRevision &&
      rootOnlySourceEditing.compiled.spans.sourceMap.source === rootOnlySourceEditing.sourceText &&
      rootOnlySourceEditing.compiled.spans.sourceMap.sourceRevision === rootOnlySourceEditing.sourceRevision &&
      rootOnlySourceEditing.compiled.statementMap.sourceRevision === rootOnlySourceEditing.sourceRevision &&
      rootOnlySourceElementIds.size === rootOnlyRuntimeElementIds.size &&
      [...rootOnlyRuntimeElementIds].every((elementId) => rootOnlySourceElementIds.has(elementId))
    );
    const graphAuthoringDraft = Boolean(runtimePresentationForRoot?.unassignedReferenceDraft &&
      runtimePresentationForRoot.evaluationOnly && !staleCanvasPresentation);
    const rejectedRootOnlyPresentation = Boolean(
      runtimePresentation?.rootOnly && (!runtimePresentationForRoot || (!graphAuthoringDraft && !rootOnlySourceAuthorityIsCurrent))
    );
    const multiDocumentRuntimePresentation = runtimePresentationForRoot && (
      !runtimePresentationForRoot.rootOnly || rootOnlySourceAuthorityIsCurrent || graphAuthoringDraft
    ) ? runtimePresentationForRoot : null;
    const stalePresentationIsCurrent = Boolean(
      staleCanvasPresentation?.status === "ready" &&
      multiDocumentRuntimePresentation &&
      multiDocumentRuntimePresentation.graphRevision === staleCanvasPresentation.lastGoodGraphRevision &&
      multiDocumentRuntimePresentation.rootSourceRevision === staleCanvasPresentation.lastGoodSourceRevision &&
      multiDocumentRuntimePresentation.rootDocumentId === hostRootDocumentId &&
      (staleCanvasPresentation.currentGraphRevision > staleCanvasPresentation.lastGoodGraphRevision ||
        staleCanvasPresentation.currentSourceRevision > staleCanvasPresentation.lastGoodSourceRevision)
    );
    const rejectedGraphPresentation = Boolean(
      runtimePresentation && (!runtimePresentationForRoot || rejectedRootOnlyPresentation)
    );
    const runtimeOnlyElementIds = useMemo(() => {
      if (!multiDocumentRuntimePresentation) {
        return sourceMatchesLastGoodDocument
          ? NO_RUNTIME_ONLY_ELEMENTS
          : new Set(canonicalElements.map((element) => element.id));
      }
      const sourceEditing = multiDocumentRuntimePresentation.sourceEditing;
      if (sourceEditing) {
        if (
          sourceEditing.sourceText.replace(/\r\n/g, "\n") !== sourceText.replace(/\r\n/g, "\n") ||
          sourceEditing.sourceRevision !== multiDocumentRuntimePresentation.rootSourceRevision ||
          sourceEditing.compiled.spans.sourceMap.source !== sourceEditing.sourceText ||
          sourceEditing.compiled.spans.sourceMap.sourceRevision !== sourceEditing.sourceRevision ||
          sourceEditing.compiled.statementMap.sourceRevision !== sourceEditing.sourceRevision
        ) return new Set(multiDocumentRuntimePresentation.elements.map((element) => element.id));
        return new Set(multiDocumentRuntimePresentation.elements.flatMap((element) => {
          const owner = sourceOwnerForRuntimeElementId(sourceEditing.compiled, element.id);
          const editable = owner?.kind === "ordinary" ||
            (owner?.kind === "moduleBody" && owner.sourceDocumentId === multiDocumentRuntimePresentation.rootDocumentId);
          return editable ? [] : [element.id];
        }));
      }
      const canonicalIds = new Set(canonicalElements.map((element) => element.id));
      return new Set(multiDocumentRuntimePresentation.elements
        .filter((element) => !canonicalIds.has(element.id))
        .map((element) => element.id));
    }, [canonicalElements, multiDocumentRuntimePresentation, sourceMatchesLastGoodDocument, sourceText]);
    const presentationCompiledDocumentRevision = multiDocumentRuntimePresentation?.graphRevision ??
      authoringDraft?.spans.sourceMap.sourceRevision ?? compiledDocumentRevision;
    const graphSourceEditing = multiDocumentRuntimePresentation?.sourceEditing;
    const graphSourceEditingIsCurrent = Boolean(
      !staleCanvasPresentation &&
      multiDocumentRuntimePresentation && graphSourceEditing &&
      graphSourceEditing.sourceText.replace(/\r\n/g, "\n") === sourceText.replace(/\r\n/g, "\n") &&
      graphSourceEditing.sourceRevision === multiDocumentRuntimePresentation.rootSourceRevision &&
      graphSourceEditing.compiled.spans.sourceMap.source === graphSourceEditing.sourceText &&
      graphSourceEditing.compiled.spans.sourceMap.sourceRevision === graphSourceEditing.sourceRevision &&
      graphSourceEditing.compiled.statementMap.sourceRevision === graphSourceEditing.sourceRevision
    );
    const currentGraphCommitAuthority = useMemo(() => graphSourceEditingIsCurrent && multiDocumentRuntimePresentation
      ? {
          rootDocumentId: multiDocumentRuntimePresentation.rootDocumentId,
          graphRevision: multiDocumentRuntimePresentation.graphRevision
        }
      : undefined, [graphSourceEditingIsCurrent, multiDocumentRuntimePresentation]);
    const postCanvasSourceText = useCallback((
      nextSourceText: string,
      operationId?: number,
      graphAuthority?: VscodeCanvasGraphCommitAuthority,
      releaseTarget?: CanvasDragReleaseTarget
    ) => {
      if (compilerEditingBlocked) {
        useCadUiStore.getState().setCommandErrorMessage(
          "Canvas editing is disabled because the current Source could not be compiled."
        );
        return false;
      }
      if (staleCanvasPresentation) {
        useCadUiStore.getState().setCommandErrorMessage(
          "Canvas editing is disabled while the displayed geometry is stale. Review Source diagnostics and restore a current graph first."
        );
        return false;
      }
      if (rejectedRootOnlyPresentation) {
        useCadUiStore.getState().setCommandErrorMessage(
          "Canvas editing was rejected because the Host Source or graph authority is no longer current."
        );
        return false;
      }
      const authority = graphAuthority ?? currentGraphCommitAuthority;
      if (releaseTarget && operationId !== undefined && postTrackedGeometryRelease) {
        return postTrackedGeometryRelease(nextSourceText, operationId, authority, releaseTarget);
      }
      if (authority) return postCanonicalSourceText(nextSourceText, operationId, authority);
      if (operationId !== undefined) return postCanonicalSourceText(nextSourceText, operationId);
      return postCanonicalSourceText(nextSourceText);
    },
    [compilerEditingBlocked, currentGraphCommitAuthority, postCanonicalSourceText, postTrackedGeometryRelease, rejectedRootOnlyPresentation, staleCanvasPresentation]);
    const graphRuntimeElementIds = useMemo(
      () => new Set(multiDocumentRuntimePresentation?.elements.map((element) => element.id) ?? []),
      [multiDocumentRuntimePresentation]
    );
    const graphRuntimeImageIds = useMemo(
      () => new Set(multiDocumentRuntimePresentation?.elements
        .filter((element) => element.type === "image")
        .map((element) => element.id) ?? []),
      [multiDocumentRuntimePresentation]
    );
    const graphImageRowsByGeneratedId = useMemo(() => {
      const graph = multiDocumentRuntimePresentation;
      if (
        !graph ||
        !evaluationState ||
        evaluationState.evaluation !== evaluation ||
        evaluationState.evaluationRevision !== graph.graphRevision ||
        !evaluationStateIsCurrentFor(evaluationState, graph.graphRevision) ||
        !Array.isArray(evaluation.forGroupGeneratedRows)
      ) return null;

      const rowsByGeneratedId = new Map<ElementId, ForGroupGeneratedRow[]>();
      for (const row of evaluation.forGroupGeneratedRows) {
        if (!row || typeof row.generatedElementId !== "string" || row.generatedElementId.length === 0) continue;
        const rows = rowsByGeneratedId.get(row.generatedElementId) ?? [];
        rows.push(row);
        rowsByGeneratedId.set(row.generatedElementId, rows);
      }
      return rowsByGeneratedId;
    }, [evaluation, evaluationState, multiDocumentRuntimePresentation]);
    const presentationEvaluationLimitIndex = multiDocumentRuntimePresentation
      ? multiDocumentRuntimePresentation.evaluationLimitIndex
      : evaluationLimitIndex;
    const moduleSemanticContext = useMemo(() => ({
      moduleMaterialization,
      moduleSemanticAnalysis,
      sourceLexicalNamespace,
      statementInfoByElementId
    }), [moduleMaterialization, moduleSemanticAnalysis, sourceLexicalNamespace, statementInfoByElementId]);
    const commitMultiDocumentSourceElements = useCallback((nextElements: CadElement[]) => {
      if (compilerEditingBlocked) return {
        status: "rejected" as const,
        reason: "invalid-change" as const,
        feedbackMessage: "Canvas editing is disabled because the current Source could not be compiled."
      };
      const sourceEditing = multiDocumentRuntimePresentation?.sourceEditing;
      const current = useCadDocumentStore.getState();
      const reject = (feedbackMessage: string) => ({
        status: "rejected" as const,
        reason: "invalid-change" as const,
        feedbackMessage
      });
      if (
        staleCanvasPresentation ||
        !sourceEditing ||
        sourceEditing.sourceText.replace(/\r\n/g, "\n") !== sourceText.replace(/\r\n/g, "\n") ||
        sourceEditing.compiled.spans.sourceMap.source !== sourceEditing.sourceText ||
        sourceEditing.compiled.spans.sourceMap.sourceRevision !== sourceEditing.sourceRevision ||
        sourceEditing.compiled.statementMap.sourceRevision !== sourceEditing.sourceRevision ||
        sourceEditing.sourceRevision !== multiDocumentRuntimePresentation?.rootSourceRevision ||
        current.sourceRevision !== sourceMutationRevision ||
        current.sourceText !== sourceText
      ) {
        return reject(
          !sourceEditing
            ? "The current imported Source document is unavailable. Refresh the Canvas before editing."
            : "The Source text or revision no longer matches the imported Canvas graph. No Source edit was committed."
        );
      }

      const patch = measureNativeReleaseWork("module-patch", () => buildModuleModelPatch({
        sourceText,
        docText: sourceEditing.sourceText,
        doc: sourceEditing.compiled as LastGoodDslDocument,
        diagnostics: [],
        bindingIssueDiagnostics: []
      }, {
        ...sourceEditing.compiled.document,
        elements: nextElements
      }));
      if (patch.status === "noop") return { status: "noop" } as const;
      if (patch.status !== "ready") return reject(patch.reason);
      const previousCommandError = useCadUiStore.getState().commandErrorMessage;
      const result = current.commitAuthoritativeSourceSplices(
        { sourceText, sourceRevision: sourceMutationRevision },
        patch.splices
      );
      if (
        result.status === "rejected" &&
        useCadUiStore.getState().commandErrorMessage === previousCommandError
      ) {
        return {
          ...result,
          feedbackMessage: "The Source changed before the Canvas patch could be committed. No Source edit was committed."
        };
      }
      return result;
    }, [compilerEditingBlocked, multiDocumentRuntimePresentation, sourceMutationRevision, sourceText, staleCanvasPresentation]);
    const resolveImageSourceUrl = useCallback(
      (sourcePath: string, elementId?: ElementId) => {
        const graph = multiDocumentRuntimePresentation;
        if (!graph) return canvasImageSourceUrl(sourcePath, imageResources);

        // Inline image sources carry no Host filesystem grant and remain valid
        // independently of graph ownership.
        const inlineSourceUrl = canvasImageSourceUrl(sourcePath, EMPTY_IMAGE_RESOURCES);
        if (inlineSourceUrl !== "data:,") return inlineSourceUrl;

        if (!elementId) return "data:,";

        let graphImageId = elementId;
        if (!graphRuntimeImageIds.has(graphImageId)) {
          if (!graphImageRowsByGeneratedId) return "data:,";
          const visited = new Set<ElementId>();
          while (!graphRuntimeImageIds.has(graphImageId)) {
            if (visited.has(graphImageId)) return "data:,";
            visited.add(graphImageId);
            const rows = graphImageRowsByGeneratedId.get(graphImageId);
            if (!rows || rows.length !== 1) return "data:,";
            const row = rows[0];
            if (
              row.elementType !== "image" ||
              row.generatedElementId !== graphImageId ||
              typeof row.templateElementId !== "string" ||
              row.templateElementId.length === 0 ||
              typeof row.forGroupId !== "string" ||
              row.forGroupId.length === 0 ||
              !Number.isInteger(row.iterationIndex) ||
              row.iterationIndex < 0 ||
              !Array.isArray(row.occurrencePath) ||
              typeof row.variableName !== "string" ||
              typeof row.variableValue !== "number" ||
              !Number.isFinite(row.variableValue) ||
              typeof row.elementName !== "string"
            ) return "data:,";
            graphImageId = row.templateElementId;
          }
        }

        if (!graphRuntimeElementIds.has(graphImageId)) return "data:,";
        const origins = graph.moduleMaterialization?.originByRuntimeElementId;
        if (!origins) return "data:,";
        if (origins.has(graphImageId)) {
          const origin = origins.get(graphImageId);
          if (!origin || origin.sourceDocumentId !== graph.rootDocumentId) return "data:,";
        }
        return canvasImageSourceUrl(sourcePath, imageResources);
      },
      [
        graphImageRowsByGeneratedId,
        graphRuntimeElementIds,
        graphRuntimeImageIds,
        imageResources,
        multiDocumentRuntimePresentation
      ]
    );
    const currentCanvasPresentation = useMemo(() => ({
      graphRootDocumentId: multiDocumentRuntimePresentation?.rootDocumentId,
      canvasModuleMaterialization: multiDocumentRuntimePresentation?.moduleMaterialization,
      resolveImageSourceUrl,
      elements: suppressUnverifiedGeometry || rejectedRootOnlyPresentation ? [] :
        multiDocumentRuntimePresentation?.elements ?? authoringDraft?.document.elements ?? elements,
      canonicalElements: suppressUnverifiedGeometry || rejectedRootOnlyPresentation ? [] :
        multiDocumentRuntimePresentation?.elements ?? authoringDraft?.document.elements ?? canonicalElements,
      compiledDocument: suppressUnverifiedGeometry
        ? undefined
        : multiDocumentRuntimePresentation
        ? multiDocumentRuntimePresentation.sourceEditing?.compiled
        : rejectedRootOnlyPresentation ? undefined : authoringDraft ?? compiledDocument,
      evaluationLimitIndex: presentationEvaluationLimitIndex,
      moduleSemanticContext,
      canvasLayerSourceDocuments: suppressUnverifiedGeometry ? [] : multiDocumentRuntimePresentation?.layerSourceDocuments ?? [],
      canvasLayerMaterialization: suppressUnverifiedGeometry || rejectedRootOnlyPresentation
        ? undefined
        : multiDocumentRuntimePresentation?.revealMaterialization ??
          (multiDocumentRuntimePresentation ? undefined : moduleMaterialization)
    }), [
      authoringDraft,
      resolveImageSourceUrl,
      canonicalElements,
      compiledDocument,
      elements,
      presentationEvaluationLimitIndex,
      multiDocumentRuntimePresentation,
      rejectedRootOnlyPresentation,
      moduleMaterialization,
      moduleSemanticContext,
      suppressUnverifiedGeometry,
    ]);
    const canvasPresentationAdapter = useMemo(
      () => webviewCanvasPresentationFor(webviewPresentation),
      [webviewPresentation]
    );
    // Keep only the already-coherent render snapshot while this exact Source
    // operation settles. The suppression and editing authority guards below
    // still apply to hit testing, frame acknowledgements and commands.
    const releaseHostStatusIsCurrent = Boolean(canvasDragReleaseHostStatus &&
      canvasDragReleaseHostStatus.sourceText === sourceText &&
      canvasDragReleaseHostStatus.sourceRevision === currentSourceRevision &&
      canvasDragReleaseHostStatus.documentEpoch === hostDocumentEpoch &&
      (canvasDragReleaseHostStatus.rootDocumentId == null ||
        canvasDragReleaseHostStatus.rootDocumentId === hostRootDocumentId) &&
      (documentVersion === canvasDragReleaseHostStatus.expectedDocumentVersion ||
        documentVersion === canvasDragReleaseHostStatus.authoritativeDocumentVersion));
    const releasePresentationAvailable = releaseHostStatusIsCurrent &&
      !canvasUpdateTerminal && !compilerFailureMessage && !staleCanvasPresentation && !rejectedGraphPresentation;
    const waitingForReleaseHost = releasePresentationAvailable && canvasDragReleaseHostStatus &&
      (canvasDragReleaseHostStatus.authoritativeDocumentVersion === null ||
       canvasDragReleaseHostStatus.acknowledgedDocumentVersion !== canvasDragReleaseHostStatus.authoritativeDocumentVersion);
    const releaseGraphRevision = canvasDragReleaseHostStatus?.committedGraphRevision;
    const releaseEvaluationSettled = Boolean(releaseGraphRevision != null && canvasDragReleaseHostStatus &&
      !waitingForReleaseHost && !awaitingHostGraph && evaluationState &&
      (evaluationState.status === "ready" || evaluationState.status === "idle") &&
      evaluationState.error === null && evaluationState.evaluation === evaluation &&
      (evaluationState.evaluationRevision !== canvasDragReleaseHostStatus.baseEvaluationRevision ||
        evaluationState.evaluationRequestRevision !== canvasDragReleaseHostStatus.baseEvaluationRequestRevision) &&
      evaluationState.evaluationRevision === presentationCompiledDocumentRevision &&
      evaluationStateIsCurrentFor(evaluationState, presentationCompiledDocumentRevision) &&
      feedbackGraphIdentity?.graphRevision === releaseGraphRevision &&
      feedbackGraphIdentity.hostDocumentUri === canvasDragReleaseHostStatus.rootDocumentId &&
      (multiDocumentRuntimePresentation
        ? multiDocumentRuntimePresentation.graphRevision === releaseGraphRevision &&
          multiDocumentRuntimePresentation.rootSourceRevision === feedbackGraphIdentity.sourceRevision &&
          graphSourceEditingIsCurrent
        : verifiedLocalFrameGraphAssociation?.graphIdentity.graphRevision === releaseGraphRevision &&
          verifiedLocalFrameGraphAssociation.graphIdentity.sourceRevision === feedbackGraphIdentity.sourceRevision &&
          verifiedLocalFrameGraphAssociation.normalizedSource === normalizedSourceFor(sourceText)));
    const target = canvasDragReleaseHostStatus?.target;
    const formalStatements = currentCanvasPresentation.compiledDocument?.statementMap;
    const formalTargetIndex = target?.sourceStatementId === undefined
      ? undefined
      : formalStatements?.statementIndexByStatementId?.get(target.sourceStatementId);
    const formalTargetId = formalTargetIndex === undefined
      ? (target?.sourceStatementId === undefined ? target?.elementId : undefined)
      : formalStatements?.elementIdByStatementIndex.get(formalTargetIndex);
    const releaseTargetIsFormal = Boolean(releaseEvaluationSettled &&
      formalTargetId && evaluation.computedGeometry.has(formalTargetId));
    // A graph that completed without the committed occurrence is not a reason
    // to keep a provisional shape. Let the ordinary current frame own display.
    const invalidatedReleaseEvaluation = evaluationState?.status === "failed" ||
      (releaseEvaluationSettled && !releaseTargetIsFormal);
    // Root-only drag can start before the first Host graph. Its local
    // evaluation is not a matching formal frame until that graph arrives.
    const waitingForReleaseEvaluation = Boolean(releasePresentationAvailable && canvasDragReleaseHostStatus &&
      !releaseTargetIsFormal && !invalidatedReleaseEvaluation);
    const canvasPresentation = useRevisionCoherentCanvasPresentation({
      current: currentCanvasPresentation,
      evaluation: suppressUnverifiedGeometry || rejectedGraphPresentation ? EMPTY_CANVAS_EVALUATION : evaluation,
      compiledDocumentRevision: presentationCompiledDocumentRevision,
      evaluationState: suppressUnverifiedGeometry && !waitingForReleaseHost ? undefined : evaluationState,
      holdLastStable: !authoringDraft && !graphAuthoringDraft && (Boolean(waitingForReleaseHost) || waitingForReleaseEvaluation ||
        (!suppressUnverifiedGeometry && (stalePresentationIsCurrent || (rejectedGraphPresentation && !rejectedRootOnlyPresentation) ||
          (multiDocumentRuntimePresentation
            ? evaluationState?.evaluation !== evaluation || Boolean(graphSourceEditing && !graphSourceEditingIsCurrent)
            : holdLastStableCanvasPresentation)))),
      allowCoherentPinnedCurrent: !suppressUnverifiedGeometry && stalePresentationIsCurrent,
      retainLastStable: !authoringDraft && !graphAuthoringDraft && (Boolean(waitingForReleaseHost) || (!rejectedRootOnlyPresentation && !suppressUnverifiedGeometry)),
      scopeKey: authoringDraft || graphAuthoringDraft
        ? JSON.stringify([hostRootDocumentId, hostDocumentEpoch, "authoringDraft"])
        : hostRootDocumentId ? JSON.stringify([hostRootDocumentId, hostDocumentEpoch]) : undefined,
      awaitingGraph: !authoringDraft && !graphAuthoringDraft && awaitingHostGraph,
      ...(!runtimePresentation && hostRootDocumentId ? { localOccurrenceScope: {
        rootDocumentId: hostRootDocumentId,
        sourceRevision: currentSourceRevision,
        canRetain: sourceMatchesLastGoodDocument && elements === canonicalElements
      } } : {})
    });
    const viewOverrides = useCadUiStore(state => state.canvasLayerViewOverrides);
    const displayedLayerOverrides = graphAuthoringDraft && !canvasPresentation.isPinned && !suppressUnverifiedGeometry
      ? draftLayerViewOverrides ?? viewOverrides : viewOverrides;
    const canvasLayerPresentation = useMemo(() => projectCanvasLayerPresentation({
      rootDocumentId: canvasPresentation.graphRootDocumentId,
      compiledDocument: canvasPresentation.compiledDocument,
      sourceDocuments: canvasPresentation.canvasLayerSourceDocuments,
      moduleMaterialization: canvasPresentation.canvasLayerMaterialization ??
        canvasPresentation.moduleSemanticContext.moduleMaterialization,
      elements: canvasPresentation.elements,
      evaluation: canvasPresentation.renderEvaluation,
      hiddenLayerIds: hiddenCanvasLayerIds,
      sourceVisibility: Boolean(postLayerViewUpdate),
      // A retained/preview frame preserves its display gates without becoming
      // an authority for a new toggle or a stale Source edit.
      viewOverrides: displayedLayerOverrides
    }), [
      canvasPresentation.canvasLayerMaterialization,
      canvasPresentation.graphRootDocumentId,
      canvasPresentation.canvasLayerSourceDocuments,
      canvasPresentation.compiledDocument,
      canvasPresentation.elements,
      canvasPresentation.moduleSemanticContext.moduleMaterialization,
      canvasPresentation.renderEvaluation,
      displayedLayerOverrides,
      hiddenCanvasLayerIds,
      postLayerViewUpdate
    ]);
    const frameEvaluationState = canvasPresentation.renderEvaluationState;
    const frameSourceRevision = canvasPresentation.compiledDocument?.spans.sourceMap.sourceRevision;
    const hasFeedbackGraphIdentity = feedbackGraphIdentity !== null;
    const feedbackGraphHostDocumentUri = feedbackGraphIdentity?.hostDocumentUri;
    const feedbackGraphRevision = feedbackGraphIdentity?.graphRevision;
    const feedbackGraphSourceRevision = feedbackGraphIdentity?.sourceRevision;
    const frameSourceText = canvasPresentation.compiledDocument?.spans.sourceMap.source;
    const hasRuntimePresentationForRoot = Boolean(runtimePresentationForRoot);
    const runtimeGraphRootDocumentId = runtimePresentationForRoot?.rootDocumentId;
    const runtimeGraphRevision = runtimePresentationForRoot?.graphRevision;
    const runtimeGraphSourceRevision = runtimePresentationForRoot?.rootSourceRevision;
    // The synchronous Rust-ineligible route has no async work: its completed
    // evaluation is idle. Require a non-placeholder local result and Host
    // association; the real renderer still owns the completion callback.
    const completedLocalReferenceFrame = !hasRuntimePresentationForRoot &&
      verifiedLocalFrameGraphAssociation !== null &&
      frameEvaluationState?.status === "idle" && frameEvaluationState.source === "reference" &&
      !frameEvaluationState.rustEligible && frameEvaluationState.error === null &&
      frameEvaluationState.evaluation === evaluation && canvasPresentation.renderEvaluation === evaluation &&
      evaluation.computedGeometry.size > 0 && (evaluation.geometryValueErrors?.length ?? 0) === 0 &&
      !hasPreviewElements && !suppressUnverifiedGeometry && !rejectedGraphPresentation &&
      !canvasPresentation.isPinned && canvasPresentation.hasCoherentSnapshot &&
      !staleCanvasPresentation && !awaitingHostGraph;
    const frameGraphIdentity = useMemo(() => {
      if (!hasFeedbackGraphIdentity ||
          (hostRootDocumentId && feedbackGraphHostDocumentUri !== hostRootDocumentId)) return undefined;
      const graphIdentity = {
        hostDocumentUri: feedbackGraphHostDocumentUri!,
        graphRevision: feedbackGraphRevision!,
        sourceRevision: feedbackGraphSourceRevision!
      };
      if (hasRuntimePresentationForRoot) {
        if (frameSourceRevision !== feedbackGraphSourceRevision ||
            runtimeGraphRootDocumentId !== feedbackGraphHostDocumentUri ||
            runtimeGraphRevision !== feedbackGraphRevision ||
            runtimeGraphSourceRevision !== feedbackGraphSourceRevision) return undefined;
        return graphIdentity;
      }
      const association = verifiedLocalFrameGraphAssociation;
      if (!association || frameSourceRevision === undefined || frameSourceText === undefined ||
          normalizedSourceFor(frameSourceText) !== association.normalizedSource ||
          association.graphIdentity.hostDocumentUri !== graphIdentity.hostDocumentUri ||
          association.graphIdentity.graphRevision !== graphIdentity.graphRevision ||
          association.graphIdentity.sourceRevision !== graphIdentity.sourceRevision ||
          !frameEvaluationState || (frameEvaluationState.status !== "ready" && !completedLocalReferenceFrame) ||
          frameEvaluationState.isStale ||
          frameEvaluationState.evaluationRevision !== presentationCompiledDocumentRevision ||
          !evaluationStateIsCurrentFor(frameEvaluationState, presentationCompiledDocumentRevision) ||
          frameEvaluationState.evaluation.errors.length > 0) return undefined;
      return association.graphIdentity;
    }, [
      completedLocalReferenceFrame,
      feedbackGraphHostDocumentUri,
      feedbackGraphRevision,
      feedbackGraphSourceRevision,
      frameEvaluationState,
      frameSourceRevision,
      frameSourceText,
      hasFeedbackGraphIdentity,
      hasRuntimePresentationForRoot,
      hostRootDocumentId,
      presentationCompiledDocumentRevision,
      runtimeGraphRevision,
      runtimeGraphRootDocumentId,
      runtimeGraphSourceRevision,
      verifiedLocalFrameGraphAssociation
    ]);
    const hasStaleCanvasPresentation = staleCanvasPresentation !== null;
    const sourceHasCurrentErrors = holdLastStableCanvasPresentation && !sourceMatchesLastGoodDocument &&
      !graphSourceEditingIsCurrent;
    const editorHasBindingErrors = useCadDocumentStore(state =>
      state.sourceUpdate.kind === "editor" &&
      state.bindingIssueDiagnostics.some(diagnostic => diagnostic.severity === "error"));
    // The local compiler can admit current Source with binding errors while
    // presentation deliberately retains the last valid frame. Once the current
    // local evaluation settles, finish as stale; the pinned frame is not a draw
    // for this generation.
    const settledPinnedBindingError = editorHasBindingErrors && sourceMatchesLastGoodDocument &&
      canvasPresentation.isPinned && canvasPresentation.hasCoherentSnapshot &&
      !awaitingHostGraph && !suppressUnverifiedGeometry && !hasPreviewElements &&
      runtimePresentation === null && feedbackGraphIdentity !== null &&
      feedbackGraphIdentity.hostDocumentUri === hostRootDocumentId &&
      compiledDocument?.spans.sourceMap.sourceRevision === currentSourceRevision &&
      compiledDocument.spans.sourceMap.source === normalizedSourceFor(sourceText) &&
      evaluationState?.status === "ready" && evaluationState.evaluation === evaluation &&
      evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision);
    const currentSourceUnavailable = sourceHasCurrentErrors || settledPinnedBindingError;
    const frameIdentity = useMemo<VscodeCanvasFrameIdentity | null>(() => {
      if (!canvasUpdateProgress || documentVersion !== canvasUpdateProgress.documentVersion ||
          frameSourceRevision === undefined || !frameEvaluationState ||
          (frameEvaluationState.status !== "ready" && (!completedLocalReferenceFrame || !frameGraphIdentity)) ||
          frameEvaluationState.isStale || frameEvaluationState.evaluationRevision !== presentationCompiledDocumentRevision ||
          !evaluationStateIsCurrentFor(frameEvaluationState, presentationCompiledDocumentRevision) ||
          frameEvaluationState.evaluation.errors.length > 0 || canvasUpdateTerminal !== null || sourceHasCurrentErrors ||
          canvasPresentation.isPinned || hasStaleCanvasPresentation || awaitingHostGraph) return null;
      return {
        documentVersion: canvasUpdateProgress.documentVersion,
        updateGeneration: canvasUpdateProgress.generation,
        sourceRevision: frameSourceRevision,
        ...(frameGraphIdentity ? { graphIdentity: frameGraphIdentity } : {}),
        evaluationRevision: frameEvaluationState.evaluationRevision,
        evaluationRequestRevision: frameEvaluationState.evaluationRequestRevision
      };
    }, [
      awaitingHostGraph,
      canvasPresentation.isPinned,
      canvasUpdateProgress,
      canvasUpdateTerminal,
      completedLocalReferenceFrame,
      documentVersion,
      frameEvaluationState,
      frameGraphIdentity,
      frameSourceRevision,
      hasStaleCanvasPresentation,
      presentationCompiledDocumentRevision,
      sourceHasCurrentErrors
    ]);
    const layerSourceDefaults = useMemo(() => postLayerViewUpdate ? canvasLayerPresentation.layers.flatMap(row => {
      const sourceVisible = canvasLayerSourceDefault(row);
      return typeof sourceVisible === "boolean" ? [{ rowId: row.id, sourceVisible } satisfies CanvasLayerSourceDefault] : [];
    }) : undefined, [canvasLayerPresentation, postLayerViewUpdate]);
    const hasCurrentCanvasLayerViewFrame = useCallback((frame: VscodeCanvasFrameIdentity) =>
      Boolean(frameIdentity && !compilerEditingBlocked && !rejectedGraphPresentation && !hasPreviewElements &&
        sameCanvasLayerViewFrame(frameIdentity, frame)), [frameIdentity, compilerEditingBlocked, rejectedGraphPresentation, hasPreviewElements]);
    const onCanvasFrameDrawn = useCallback(() => {
      if (!frameIdentity) return;
      if (onNativeReleaseFormalDraw && frameEvaluationState?.source === "rust") {
        onNativeReleaseFormalDraw(frameIdentity, frameEvaluationState.evaluation);
      }
      const currentLayerDefaults = hasCurrentCanvasLayerViewFrame(frameIdentity) ? layerSourceDefaults : undefined;
      if (currentLayerDefaults) onCanvasLayerViewFrameEligible?.(frameIdentity, true);
      vscodeWebviewApi()?.postMessage({ type: "canvasFrameDrawn", incarnationId: surfaceFeedbackIncarnationId, ...frameIdentity,
        ...(currentLayerDefaults ? { layerSourceDefaults: currentLayerDefaults } : {}) });
    }, [frameIdentity, frameEvaluationState, hasCurrentCanvasLayerViewFrame, layerSourceDefaults, onCanvasLayerViewFrameEligible,
      onNativeReleaseFormalDraw, surfaceFeedbackIncarnationId]);
    useLayoutEffect(() => {
      // A Pick draft deliberately lacks ordinary layer-edit frame authority.
      // Its rendered evaluation can still prove the effective Source default.
      if (!onDraftLayerViewEvaluated || !draftLayerViewOverrides || !graphAuthoringDraft ||
          documentVersion === null || !hasFeedbackGraphIdentity || !layerSourceDefaults ||
          !feedbackGraphHostDocumentUri || feedbackGraphRevision === undefined || feedbackGraphSourceRevision === undefined ||
          feedbackGraphHostDocumentUri !== runtimeGraphRootDocumentId ||
          feedbackGraphRevision !== runtimeGraphRevision ||
          feedbackGraphSourceRevision !== runtimeGraphSourceRevision ||
          canvasPresentation.graphRootDocumentId !== runtimeGraphRootDocumentId ||
          canvasPresentation.isPinned || hasPreviewElements || suppressUnverifiedGeometry || awaitingHostGraph ||
          frameEvaluationState?.status !== "ready" || frameEvaluationState.isStale ||
          frameEvaluationState.evaluation !== canvasPresentation.renderEvaluation ||
          !evaluationStateIsCurrentFor(frameEvaluationState, feedbackGraphRevision) ||
          frameEvaluationState.evaluation.errors.length > 0) return;
      onDraftLayerViewEvaluated(documentVersion, {
        hostDocumentUri: feedbackGraphHostDocumentUri,
        graphRevision: feedbackGraphRevision,
        sourceRevision: feedbackGraphSourceRevision
      }, layerSourceDefaults);
    }, [awaitingHostGraph, canvasPresentation.graphRootDocumentId, canvasPresentation.isPinned,
      canvasPresentation.renderEvaluation, documentVersion, draftLayerViewOverrides, feedbackGraphHostDocumentUri,
      feedbackGraphRevision, feedbackGraphSourceRevision, frameEvaluationState, graphAuthoringDraft,
      hasFeedbackGraphIdentity, hasPreviewElements, layerSourceDefaults, onDraftLayerViewEvaluated,
      runtimeGraphRevision, runtimeGraphRootDocumentId, runtimeGraphSourceRevision, suppressUnverifiedGeometry]);
    useLayoutEffect(() => {
      const api = vscodeWebviewApi();
      if (!api || documentVersion === null) return;

      const diagnostics: Array<{
        id: string;
        severity: "error" | "warning";
        message: string;
        elementId?: string;
      }> = [];
      let terminal = canvasUpdateTerminal !== null || currentSourceUnavailable;
      if (compilerFailureMessage) {
        terminal = true;
        diagnostics.push({
          id: "canvas-update-unavailable",
          severity: "error",
          message: `Canvas is unavailable because ${compilerFailureMessage}`
        });
      }
      if (staleCanvasPresentation) {
        const status = staleCanvasPresentation.status;
        terminal ||= status === "ready" || status === "failed";
        diagnostics.push({
          id: "canvas-stale-geometry",
          severity: status === "failed" ? "error" : "warning",
          message: webviewPresentationTextFor(
            webviewPresentation,
            `canvas.staleFeedback.${status}`,
            status === "failed"
              ? "Current Canvas geometry is unavailable. The last valid frame from graph revision {lastGraphRevision} and Source revision {lastSourceRevision} could not be evaluated for graph revision {currentGraphRevision} and Source revision {currentSourceRevision}."
              : status === "ready"
                ? "Canvas is showing stale geometry from graph revision {lastGraphRevision} and Source revision {lastSourceRevision}; current graph revision {currentGraphRevision} and Source revision {currentSourceRevision} have unresolved geometry. The frame is display only and edits are disabled."
                : "Current Canvas geometry is unavailable while the last valid frame from graph revision {lastGraphRevision} and Source revision {lastSourceRevision} loads for graph revision {currentGraphRevision} and Source revision {currentSourceRevision}.",
            {
              lastGraphRevision: staleCanvasPresentation.lastGoodGraphRevision,
              lastSourceRevision: staleCanvasPresentation.lastGoodSourceRevision,
              currentGraphRevision: staleCanvasPresentation.currentGraphRevision,
              currentSourceRevision: staleCanvasPresentation.currentSourceRevision
            }
          )
        });
      } else if (currentSourceUnavailable) {
        const retainedFrame = canvasPresentation.isPinned && canvasPresentation.hasCoherentSnapshot;
        diagnostics.push({
          id: retainedFrame ? "canvas-update-stale" : "canvas-update-unavailable",
          severity: retainedFrame ? "warning" : "error",
          message: webviewPresentationTextFor(
            webviewPresentation,
            retainedFrame ? "canvas.updateStale" : "canvas.updateUnavailable",
            retainedFrame
              ? "Canvas is showing the last valid frame while the current Source or dependency graph is unavailable."
              : "Current Canvas geometry is unavailable."
          )
        });
      } else {
        const expectedRevision = presentationCompiledDocumentRevision;
        const displayedState = canvasPresentation.renderEvaluationState;
        const displayedReferenceErrorIsCurrent = displayedState?.status === "idle" &&
          displayedState.source === "reference" &&
          !displayedState.rustEligible &&
          !awaitingHostGraph &&
          canvasPresentation.renderEvaluation.errors.length > 0;
        const displayedStateIsCurrent = displayedState !== undefined &&
          (displayedState?.status === "ready" || displayedReferenceErrorIsCurrent) &&
          !canvasPresentation.isPinned &&
          !displayedState.isStale &&
          displayedState.evaluationRevision === expectedRevision &&
          evaluationStateIsCurrentFor(displayedState, expectedRevision);
        if (displayedStateIsCurrent) {
          canvasPresentation.renderEvaluation.errors.forEach((error, index) => {
            diagnostics.push({
              id: `canvas-evaluation-error:${error.elementId}:${error.missingDependencyId}:${index}`,
              severity: "error",
              message: error.message,
              elementId: error.elementId
            });
          });
          if (canvasPresentation.renderEvaluation.errors.length > 0) terminal = true;
          canvasPresentation.renderEvaluation.warnings.forEach((warning, index) => {
            diagnostics.push({
              id: `canvas-evaluation-warning:${warning.elementId}:${index}`,
              severity: "warning",
              message: warning.message,
              elementId: warning.elementId
            });
          });
        } else if (
          evaluationState?.status === "failed" &&
          !evaluationState.isStale &&
          evaluationState.evaluationRevision === expectedRevision
        ) {
          const detail = evaluationState.error instanceof Error
            ? evaluationState.error.message
            : evaluationState.error === null ? "unknown error" : String(evaluationState.error);
          diagnostics.push({
            id: "canvas-evaluation-failed",
            severity: "error",
            message: `Canvas evaluation failed: ${detail}`
          });
          terminal = true;
        }
      }
      if (canvasUpdateTerminal === "unavailable" && !compilerFailureMessage && !staleCanvasPresentation && !currentSourceUnavailable) {
        const retainedFrame = canvasPresentation.isPinned && canvasPresentation.hasCoherentSnapshot;
        diagnostics.push({
          id: retainedFrame ? "canvas-update-stale" : "canvas-update-unavailable",
          severity: retainedFrame ? "warning" : "error",
          message: webviewPresentationTextFor(
            webviewPresentation,
            retainedFrame ? "canvas.updateStale" : "canvas.updateUnavailable",
            retainedFrame
              ? "Canvas is showing the last valid frame while the current Source or dependency graph is unavailable."
              : "Current Canvas geometry is unavailable."
          )
        });
      }

      api.postMessage({
        type: "surfaceDiagnosticsPublication",
        incarnationId: surfaceFeedbackIncarnationId,
        surface: "canvas",
        documentVersion,
        presentationId: ++surfaceFeedbackPresentationIdRef.current,
        ...(feedbackGraphIdentity ? { graphIdentity: feedbackGraphIdentity } : {}),
        ...(canvasUpdateProgress ? {
          canvasUpdate: terminal
            ? { generation: canvasUpdateProgress.generation, outcome: "terminal" as const }
            : {
                generation: canvasUpdateProgress.generation,
                ...(frameIdentity ? { frameIdentity } : {})
              }
        } : {}),
        diagnostics
      });
    }, [
      canvasPresentation.renderEvaluation,
      canvasPresentation.renderEvaluationState,
      canvasPresentation.hasCoherentSnapshot,
      canvasPresentation.isPinned,
      awaitingHostGraph,
      documentVersion,
      canvasUpdateProgress,
      canvasUpdateTerminal,
      compilerFailureMessage,
      evaluationState,
      feedbackGraphIdentity,
      currentSourceUnavailable,
      presentationCompiledDocumentRevision,
      staleCanvasPresentation,
      frameIdentity,
      surfaceFeedbackIncarnationId,
      webviewPresentation
    ]);
    const graphFramePinned = canvasPresentation.isPinned && Boolean(canvasPresentation.graphRootDocumentId);
    const usableLayerSourceRevision = (() => {
      if (compilerEditingBlocked || canvasPresentation.isPinned) return undefined;
      if (!runtimePresentation) {
        return sourceMatchesLastGoodDocument
          ? canvasPresentation.compiledDocument?.spans.sourceMap.sourceRevision : undefined;
      }
      // A current source-backed graph owns imported Source even when the
      // independent local compiler could not replace its last good document.
      if (!multiDocumentRuntimePresentation || !graphSourceEditingIsCurrent || !graphSourceEditing ||
          runtimePresentation.rootDocumentId !== hostRootDocumentId ||
          canvasPresentation.graphRootDocumentId !== hostRootDocumentId ||
          !canvasPresentation.hasCoherentSnapshot || staleCanvasPresentation ||
          !evaluationStateIsCurrentFor(canvasPresentation.renderEvaluationState, runtimePresentation.graphRevision) ||
          canvasPresentation.compiledDocument?.spans.sourceMap.sourceRevision !== graphSourceEditing.sourceRevision) return undefined;
      return graphSourceEditing.sourceRevision;
    })();
    const usableLayerGraphRevision = runtimePresentation?.graphRevision;
    const layerViewSourceRevision = awaitingHostGraph || rejectedGraphPresentation || hasPreviewElements ||
      (layerViewFrame !== undefined && (!layerViewFrame || !hasCurrentCanvasLayerViewFrame(layerViewFrame))) ||
      (evaluationState !== undefined && (!canvasPresentation.hasCoherentSnapshot ||
        !evaluationStateIsCurrentFor(canvasPresentation.renderEvaluationState, presentationCompiledDocumentRevision)))
      ? undefined : usableLayerSourceRevision;
    const commandEvaluation = graphFramePinned ? EMPTY_CANVAS_EVALUATION : canvasPresentation.renderEvaluation;
    const changeLayerView = useCallback((rows: readonly CanvasLayerRow[], visible?: boolean) => {
      if (!postLayerViewUpdate || layerViewSourceRevision === undefined) return;
      const current = useCadUiStore.getState().canvasLayerViewOverrides;
      const next = new Map(current);
      let changed = false;
      for (const row of rows) {
        const sourceVisible = canvasLayerSourceDefault(row);
        if (typeof sourceVisible !== "boolean") continue;
        if (visible === undefined || visible === sourceVisible) changed = next.delete(row.id) || changed;
        else if (current.get(row.id)?.visible !== visible || current.get(row.id)?.sourceVisible !== sourceVisible) {
          next.set(row.id, { rowId: row.id, sourceVisible, visible });
          changed = true;
        }
      }
      if (changed) postLayerViewUpdate(next, layerViewSourceRevision, usableLayerGraphRevision);
    }, [postLayerViewUpdate, layerViewSourceRevision, usableLayerGraphRevision]);
    const generatedSelectionSubject = useCadUiStore(state => state.selectionSubject);
    // A verified identity-only graph can arrive after the local Rust frame.
    // Its publication retires existing selection without changing the geometry
    // or the runtime presentation. Publish a new frame under that graph.
    // Reference acknowledgement does not grant new generated-selection authority.
    const generatedFrameGraphIdentity = completedLocalReferenceFrame ? undefined : frameGraphIdentity;
    const generatedGraphRevision = generatedFrameGraphIdentity?.graphRevision;
    const generatedGraphSourceRevision = generatedFrameGraphIdentity?.sourceRevision;
    const generatedFrameIsCurrent = !hasPreviewElements && !staleCanvasPresentation && !suppressUnverifiedGeometry && !rejectedGraphPresentation &&
      !graphFramePinned && !canvasPresentation.isPinned && canvasPresentation.hasCoherentSnapshot &&
      !compilerEditingBlocked && canvasPresentation.renderEvaluation === evaluation &&
      (!hasFeedbackGraphIdentity || generatedFrameGraphIdentity !== undefined) &&
      evaluationStateIsCurrentFor(evaluationState, presentationCompiledDocumentRevision);
    const generatedIndex = useMemo(() => {
      if (!generatedFrameIsCurrent || !evaluation.forGroupGeneratedRows?.length) return null;
      const frame = {
        hostRootDocumentId, hostDocumentEpoch, documentVersion, sourceRevision: currentSourceRevision,
        graphRevision: generatedGraphRevision, graphSourceRevision: generatedGraphSourceRevision,
        evaluationRequestRevision: evaluationState?.evaluationRequestRevision,
        incarnationId: surfaceFeedbackIncarnationId
      };
      return indexGeneratedCanvasSelection({ frame, evaluation, elements: canvasPresentation.elements });
    }, [canvasPresentation.elements, currentSourceRevision, documentVersion, evaluation, evaluationState?.evaluationRequestRevision,
      generatedFrameIsCurrent, generatedGraphRevision, generatedGraphSourceRevision,
      hostDocumentEpoch, hostRootDocumentId, surfaceFeedbackIncarnationId]);
    const generatedEligibility = useMemo(() => generatedIndex ? canvasGeneratedSelectionEligibility({
      elements: canvasPresentation.elements,
      evaluation,
      canvasLayerPresentation,
      showCanvasPoints
    }, generatedIndex) : null, [canvasLayerPresentation,
      canvasPresentation.elements, evaluation, generatedIndex, showCanvasPoints]);
    const ordinaryRangeFrameToken=useMemo(()=>({elements:canvasPresentation.elements,evaluation,current:generatedFrameIsCurrent,showCanvasPoints}),[canvasPresentation.elements,evaluation,generatedFrameIsCurrent,showCanvasPoints]);
    const currentGeneratedEligibility = useCadUiStore(state => state.generatedCanvasSelectionEligibility);
    const generatedHits = useMemo(() => generatedEligibility && currentGeneratedEligibility
      ? new Map([...currentGeneratedEligibility].filter(([id, proof]) => generatedEligibility.get(id)?.frame === proof.frame))
      : null, [currentGeneratedEligibility, generatedEligibility]);
    const publishedGeneratedEligibility = useRef<typeof generatedEligibility>(null);
    useLayoutEffect(() => {
      useCadUiStore.getState().setGeneratedCanvasSelectionEligibility(generatedEligibility);
      publishedGeneratedEligibility.current = useCadUiStore.getState().generatedCanvasSelectionEligibility;
    }, [generatedEligibility]);
    useLayoutEffect(() => {
      const retire = () => {
        const state = useCadUiStore.getState();
        if (state.generatedCanvasSelectionEligibility === publishedGeneratedEligibility.current) {
          state.setGeneratedCanvasSelectionEligibility(null);
        }
      };
      // Retire before a Source history restore can apply another snapshot,
      // not merely after React paints the replacement frame.
      const stop = useCadDocumentStore.subscribe((next, previous) => {
        if (next.sourceRevision !== previous.sourceRevision ||
            next.compiledDocumentRevision !== previous.compiledDocumentRevision ||
            next.previewElements !== previous.previewElements ||
            next.evaluationLimitIndex !== previous.evaluationLimitIndex) retire();
      });
      return () => { stop(); retire(); };
    }, []);
    const selectedRange=generatedSelectionSubject.kind==="range"?generatedSelectionSubject.subject:null;
    const currentRangeFrameToken=generatedIndex?.values().next().value?.frame??ordinaryRangeFrameToken;
    const rangeIsCurrent=!!selectedRange&&generatedFrameIsCurrent&&belongingRangeSubjectIsCurrent?.(selectedRange,evaluation,
      currentRangeFrameToken,canvasLayerPresentation,currentGeneratedEligibility)===true;
    const rangeBounds=useMemo(()=>rangeIsCurrent&&selectedRange?belongingRangeFrameBounds(selectedRange,evaluation):null,
      [rangeIsCurrent,selectedRange,evaluation]);
    const generatedHighlights = useMemo(() => {
      const members = generatedSelectionSubject.kind === "canvas" ? generatedSelectionSubject.canvasMembers
        : generatedSelectionSubject.kind === "generated" ? [generatedSelectionSubject] : [];
      return members.flatMap(member => member.kind === "generated" && member.visibilityToken &&
        generatedHits?.get(member.generatedElementId)?.visibilityToken === member.visibilityToken
        ? [member.generatedElementId] : []);
    }, [generatedHits, generatedSelectionSubject]);
    const generatedHighlight = generatedSelectionSubject.kind === "canvas"
      ? generatedHighlights.find(id => id === generatedSelectionSubject.canvasPrimaryId) ?? null
      : generatedHighlights[0] ?? null;
    const currentReferencePickContext = useCallback(() => {
      const state = useCadDocumentStore.getState();
      if (
        effectiveElements(state) !== elements ||
        state.compiledDocumentRevision !== compiledDocumentRevision ||
        state.sourceText !== sourceText ||
        state.currentSourceRevision !== currentSourceRevision
      ) return null;
      const normalizedSource = state.sourceText.replace(/\r\n/g, "\n");
      const effectiveCompiled = effectiveCompiledDocument(state);
      if (state.previewElements !== null && effectiveCompiled.spans.sourceMap.source !== normalizedSource) return null;
      const compiled = effectiveCompiled.spans.sourceMap.source === normalizedSource
        ? effectiveCompiled
        : state.currentCompiled;
      if (
        compiled.spans.sourceMap.source !== normalizedSource ||
        compiled.spans.sourceMap.sourceRevision !== state.currentSourceRevision
      ) return null;
      const evaluationIsCurrent = evaluationStateIsCurrentFor(
        canvasPresentation.renderEvaluationState,
        state.compiledDocumentRevision
      ) && canvasPresentation.compiledDocument === compiled;
      const canvasSnapshot = !evaluationIsCurrent &&
        canvasPresentation.isPinned &&
        !graphFramePinned &&
        canvasPresentation.hasCoherentSnapshot &&
        canvasPresentation.compiledDocument
        ? {
            source: {
              normalizedSource: canvasPresentation.compiledDocument.spans.sourceMap.source,
              sourceRevision: canvasPresentation.compiledDocument.spans.sourceMap.sourceRevision
            },
            compiled: canvasPresentation.compiledDocument,
            evaluation: canvasPresentation.renderEvaluation
          }
        : undefined;
      return {
        source: {
          normalizedSource,
          sourceRevision: compiled.spans.sourceMap.sourceRevision
        },
        compiled,
        evaluation: commandEvaluation,
        evaluationIsCurrent,
        ...(multiDocumentRuntimePresentation ? { graph: {
          rootDocumentId: multiDocumentRuntimePresentation.rootDocumentId,
          sourceRevision: multiDocumentRuntimePresentation.rootSourceRevision,
          graphRevision: multiDocumentRuntimePresentation.graphRevision,
          ready: evaluationStateIsCurrentFor(canvasPresentation.renderEvaluationState, multiDocumentRuntimePresentation.graphRevision),
          failed: canvasPresentation.renderEvaluationState?.status === "failed"
        } } : frameGraphIdentity && evaluationIsCurrent ? {graph:{
          rootDocumentId:frameGraphIdentity.hostDocumentUri,
          sourceRevision:frameGraphIdentity.sourceRevision,
          graphRevision:frameGraphIdentity.graphRevision,ready:true,localFrame:true as const
        }} : {}),
        ...(feedbackGraphHostDocumentUri && hostRootDocumentId === feedbackGraphHostDocumentUri &&
          feedbackGraphRevision !== undefined && feedbackGraphSourceRevision !== undefined ? { terminalGraph: {
            rootDocumentId: feedbackGraphHostDocumentUri, graphRevision: feedbackGraphRevision,
            sourceRevision: feedbackGraphSourceRevision, ready: false
          } } : {}),
        ...(canvasSnapshot ? { canvasSnapshot } : {})
      };
    }, [
      multiDocumentRuntimePresentation,
      feedbackGraphHostDocumentUri, feedbackGraphRevision, feedbackGraphSourceRevision, hostRootDocumentId, frameGraphIdentity,
      canvasPresentation.renderEvaluation,
      canvasPresentation.renderEvaluationState,
      canvasPresentation.hasCoherentSnapshot,
      canvasPresentation.isPinned,
      graphFramePinned,
      canvasPresentation.compiledDocument,
      commandEvaluation,
      compiledDocumentRevision,
      elements,
      sourceText,
      currentSourceRevision
    ]);
    const localGeneratedNameCompiled = useMemo(() => {
      if (multiDocumentRuntimePresentation || !generatedFrameIsCurrent || !evaluation.forGroupGeneratedRows?.length || awaitingHostGraph ||
          (hasFeedbackGraphIdentity && !generatedFrameGraphIdentity)) return undefined;
      const context = currentReferencePickContext();
      return context?.evaluationIsCurrent && context.evaluation === evaluation ? context.compiled : undefined;
    }, [awaitingHostGraph, currentReferencePickContext, evaluation, generatedFrameGraphIdentity, generatedFrameIsCurrent,
      hasFeedbackGraphIdentity, multiDocumentRuntimePresentation]);
    const localGeneratedReferenceRoots = useMemo(() => localGeneratedNameCompiled
      ? generatedCanvasReferenceRoots(localGeneratedNameCompiled) : undefined, [localGeneratedNameCompiled]);
    const generatedDisplayNames = useMemo(() => {
      if (!generatedIndex?.size || !generatedFrameIsCurrent || awaitingHostGraph) return undefined;
      const graph = multiDocumentRuntimePresentation;
      const graphRoots = graph && graphSourceEditingIsCurrent && !graph.evaluationOnly &&
        generatedFrameGraphIdentity?.graphRevision === graph.graphRevision &&
        generatedFrameGraphIdentity.sourceRevision === graph.rootSourceRevision &&
        generatedFrameGraphIdentity.hostDocumentUri === graph.rootDocumentId
        ? graph.generatedReferenceRoots : undefined;
      const roots = graph ? graphRoots : localGeneratedReferenceRoots;
      if (!roots?.size) return undefined;
      const statementMap = graph?.sourceEditing?.compiled.statementMap;
      const result = new Map<ElementId, string>();
      for (const [id, proof] of generatedIndex) {
        if (graph) {
          const root = roots.get(proof.templateElementId);
          const index = statementMap?.byElementId.get(proof.templateElementId)?.statementIndex;
          if (!root || index === undefined ||
              statementMap?.elementIdByStatementIndex.get(index) !== proof.templateElementId ||
              statementMap.statementIdByStatementIndex?.get(index) !== root.sourceStatementId ||
              graph.moduleMaterialization.originByRuntimeElementId.has(proof.templateElementId)) continue;
        }
        const name = generatedCanvasReferenceName(roots, proof, evaluation.computedGeometry.get(id));
        if (name !== undefined) result.set(id, name);
      }
      return result;
    }, [awaitingHostGraph, evaluation, generatedFrameGraphIdentity, generatedFrameIsCurrent, generatedIndex,
      graphSourceEditingIsCurrent, localGeneratedReferenceRoots, multiDocumentRuntimePresentation]);
    const prepareCandidateSnapshot = useCallback(async (
      request: VscodeReferencePickStartRequest,
      current: VscodeReferencePickCurrentContext
    ) => {
      if (!evaluateReferencePickCandidate) return null;
      const targetCandidate = projectIncompleteReferencePickCandidate({ ...current, request });
      if (!targetCandidate) return null;
      const compiled = targetCandidate;
      const evaluation = await evaluateReferencePickCandidate(compiled);
      if (evaluation.errors.length) return null;
      return {
        source: {
          normalizedSource: compiled.spans.sourceMap.source,
          sourceRevision: compiled.spans.sourceMap.sourceRevision
        },
        compiled,
        evaluation,
        ...(targetCandidate && request.targetProof && request.targetProof.range.from === request.targetProof.range.to &&
          compiled.spans.sourceMap.source === current.source.normalizedSource.slice(0, request.targetProof.range.from) + "end" + current.source.normalizedSource.slice(request.targetProof.range.to)
          ? { temporaryExtract: true as const } : {})
      };
    }, [evaluateReferencePickCandidate]);
    const {
      session: referencePickSession,
      candidateSnapshot: referencePickCandidateSnapshot,
      pickLayerPresentation: referencePickLayerPresentation,
      rankPointHits: rankReferencePickPointHits,
      setHover: setReferencePickHover,
      select: selectReferencePick,
      selectNumericProperty: selectReferencePickNumericProperty,
      moveDraftEntry: moveReferencePickDraftEntry,
      removeDraftEntry: removeReferencePickDraftEntry,
      confirm: confirmReferencePick,
      cancel: cancelReferencePick
    } = useVSCodeReferencePickSession({
      api: vscodeWebviewApi(),
      currentContextFor: currentReferencePickContext,
      currentReferencePickAuthorityFor,
      pointRankingIsCurrent: (request, compiled) => {
        const state = useCadDocumentStore.getState();
        if (request.documentVersion !== documentVersion ||
          state.compiledDocumentRevision !== compiledDocumentRevision ||
          state.currentSourceRevision !== compiled.spans.sourceMap.sourceRevision ||
          (state.currentCompiled !== compiled && effectiveCompiledDocument(state) !== compiled)) return false;
        const snapshot = request.graphSnapshot;
        return !snapshot || Boolean(multiDocumentRuntimePresentation &&
          multiDocumentRuntimePresentation.rootDocumentId === snapshot.rootDocumentId &&
          multiDocumentRuntimePresentation.rootSourceRevision === snapshot.source.sourceRevision &&
          multiDocumentRuntimePresentation.graphRevision === snapshot.graphRevision &&
          evaluationStateIsCurrentFor(canvasPresentation.renderEvaluationState, snapshot.graphRevision));
      },
      canvasLayerPresentation,
      ...(evaluateReferencePickCandidate ? { prepareCandidateSnapshot } : {}),
      onBeforeSessionStart: () => {
        const canvas = drawingCanvasRef.current;
        canvas?.clearPendingCanvasPointerIntent();
        canvas?.clearEditorFocusReservation();
        canvas?.finalizeCanvasInteraction();
      },
      canStart: (request) => (!suppressUnverifiedGeometry && !staleCanvasPresentation || Boolean(request.graphSnapshot?.terminalFrame)) &&
        !compilerFailureMessage && !coordinatePointCreationActive && !(
        useCadUiStore.getState().activePickModeSession || referencePickActiveRef.current
      )
    });
    const pickFillSnapshot = referencePickSession?.snapshot;
    const pickFillDrawIsCurrent = !!referencePickSession && pickFillSnapshot?.matchesCurrentSource &&
      !canvasPresentation.isPinned && !suppressUnverifiedGeometry && !awaitingHostGraph &&
      !referencePickCandidateSnapshot?.temporaryExtract &&
      !referencePickCandidateSnapshot?.terminalRuntime && referencePickSession.request.documentVersion === documentVersion &&
      (multiDocumentRuntimePresentation
        ? graphSourceEditingIsCurrent && pickFillSnapshot.graphRevision === multiDocumentRuntimePresentation.graphRevision &&
          pickFillSnapshot.sourceRevision === multiDocumentRuntimePresentation.rootSourceRevision
        : pickFillSnapshot.graphRevision === undefined && pickFillSnapshot.sourceRevision === currentSourceRevision);
    const dismissReferencePickByEscape = useCallback(() => cancelReferencePick("escape"), [cancelReferencePick]);
    const retarget = useVSCodeGeometryReferenceRetargetSession({
      api: vscodeWebviewApi(),
      currentContextFor: () => suppressUnverifiedGeometry || staleCanvasPresentation || canvasPresentation.isPinned ||
        hasPreviewElements || awaitingHostGraph || compilerFailureMessage || coordinatePointCreationActive ||
        referencePickSession || useCadUiStore.getState().activePickModeSession
        ? null : currentReferencePickContext(),
      currentAuthorityFor: currentReferencePickAuthorityFor,
      canvasLayerPresentation,
      canStart: () => !referencePickActiveRef.current,
      onBeforeStart: () => {
        referencePickActiveRef.current = true;
        const canvas = drawingCanvasRef.current;
        canvas?.clearPendingCanvasPointerIntent();
        canvas?.clearEditorFocusReservation();
        canvas?.finalizeCanvasInteraction();
      }
    });
    const [referencePickCandidatePreview, setReferencePickCandidatePreview] = useState<ReferencePickCandidatePreview | null>(null);
    const overlayPickSession = referencePickSession ?? retarget.session;
    referencePickActiveRef.current = overlayPickSession !== null;
    activeEditPickRequestId.current = referencePickSession?.request.requestId;
    const effectivePickModeActive = Boolean(activePickModeSession || overlayPickSession);
    useLayoutEffect(()=>{retireBelongingRange?.();},[effectivePickModeActive,retireBelongingRange]);
    const canvasModalMode = canvasModalModeFor({
      pickModeActive: effectivePickModeActive,
      coordinatePointCreationActive
    });
    // The refusal and reference copy both depend on the current visible selection.
    const copyHiddenLayerIds = useCadUiStore(useShallow(state => state.hiddenCanvasLayerIds));
    const [referenceCopyReady, setReferenceCopyReady] = useState(false);
    const selectionSubject = useCadUiStore(state => state.selectionSubject);
    const selectionContainsReadOnly = useCadUiStore(state => canvasSelectionContainsReadOnly(state));
    const missingDefinitionOffer = useMemo(() => {
      if (!missingDefinitionDisplay || documentVersion === null || !graphFramePinned ||
          !canvasPresentation.hasCoherentSnapshot || canvasPresentation.graphRootDocumentId !== hostRootDocumentId ||
          frameSourceText !== normalizedSourceFor(sourceText) || suppressUnverifiedGeometry || canvasModalMode ||
          selectionSubject.kind !== "elements" || selectedElementId === null ||
          selectedElementIds.length !== 1 || selectedElementIds[0] !== selectedElementId ||
          !canvasPresentationEligibleElementIds({
            elements: canvasPresentation.elements, evaluation: canvasPresentation.renderEvaluation,
            // The overlay renders a selected ordinary point even when unselected points are hidden.
            canvasLayerPresentation, showCanvasPoints: true
          }).has(selectedElementId)) return null;
      return { display: missingDefinitionDisplay, documentVersion, selectedElementId, selectionSubject,
        frame: canvasPresentation.renderEvaluationState, hiddenLayers: copyHiddenLayerIds, viewOverrides };
    }, [missingDefinitionDisplay, documentVersion, graphFramePinned, canvasPresentation.hasCoherentSnapshot,
      canvasPresentation.graphRootDocumentId, hostRootDocumentId, frameSourceText, sourceText,
      suppressUnverifiedGeometry, canvasModalMode, selectionSubject, selectedElementId, selectedElementIds,
      canvasPresentation.elements, canvasPresentation.renderEvaluation, canvasPresentation.renderEvaluationState,
      canvasLayerPresentation, copyHiddenLayerIds, viewOverrides]);
    const missingDefinitionGate = useRef(0);
    const missingDefinitionOfferRef = useRef<typeof missingDefinitionOffer>(null);
    useLayoutEffect(() => {
      const hadOffer = missingDefinitionOfferRef.current !== null;
      missingDefinitionOfferRef.current = missingDefinitionOffer;
      if ((missingDefinitionOffer || hadOffer) && documentVersion !== null) {
        publishMissingDefinitionDisplay?.(++missingDefinitionGate.current, missingDefinitionOffer?.display ?? null, documentVersion);
      }
    }, [missingDefinitionOffer, documentVersion, publishMissingDefinitionDisplay]);
    const hasCurrentMissingDefinitionDisplay = useCallback((gate: number): boolean => {
      const offer = missingDefinitionOfferRef.current;
      const ui = useCadUiStore.getState();
      return Boolean(offer && !referencePickActiveRef.current && missingDefinitionGate.current === gate && ui.selectionSubject === offer.selectionSubject &&
        ui.selectedElementId === offer.selectedElementId && ui.selectedElementIds.length === 1 &&
        ui.selectedElementIds[0] === offer.selectedElementId &&
        shallow(ui.hiddenCanvasLayerIds, offer.hiddenLayers) && ui.canvasLayerViewOverrides === offer.viewOverrides && !ui.activePickModeSession &&
        useCadDocumentStore.getState().previewElements === null && !drawingCanvasRef.current?.hasProvisionalOverlap?.());
    }, []);
    const copyEligible = useCadUiStore(state => selectedElementId !== null &&
      state.canvasSelectionEligibleElementIds?.has(selectedElementId) === true);
    const copySurfaceCurrent = referenceCopyReady && !canvasModalMode &&
      !compilerEditingBlocked && !graphFramePinned && !canvasPresentation.isPinned &&
      canvasPresentation.hasCoherentSnapshot && !staleCanvasPresentation && !awaitingHostGraph &&
      evaluationStateIsCurrentFor(canvasPresentation.renderEvaluationState, presentationCompiledDocumentRevision);
    const draftCopyFrameCurrent = referenceCopyReady && !canvasModalMode &&
      multiDocumentRuntimePresentation?.unassignedReferenceDraft === true &&
      !suppressUnverifiedGeometry && !graphFramePinned && !canvasPresentation.isPinned &&
      canvasPresentation.hasCoherentSnapshot && !staleCanvasPresentation && !awaitingHostGraph &&
      evaluationStateIsCurrentFor(canvasPresentation.renderEvaluationState, presentationCompiledDocumentRevision) && copyEligible;
    const copyFrameCurrent = (copySurfaceCurrent && copyEligible) || draftCopyFrameCurrent;
    const staleCopyFrame = stalePresentationIsCurrent && !suppressUnverifiedGeometry &&
      canvasPresentation.renderEvaluation === evaluation && canvasPresentation.hasCoherentSnapshot && !canvasModalMode && postCanvasReferenceCopy ? staleCanvasReferenceCopyFrame : null;
    const staleCopyStatus = useMemo(
      () => staleCopyFrame ? staleCopyStatusColors(canvasTheme) : null,
      [canvasTheme, staleCopyFrame]
    );
    const [staleCopySubject, setStaleCopySubject] = useState<{
      frame: NonNullable<typeof staleCopyFrame>;
      elementId: string;
      hiddenLayers: typeof copyHiddenLayerIds;
      layerView: typeof viewOverrides;
      showPoints: boolean;
    } | null>(null);
    const prepareStaleCopy = useCallback((id: string): CanvasReferenceCopyPreparation | null => {
      if (staleCopyFrame && referenceCopyReady && evaluation.computedGeometry.has(id) && multiDocumentRuntimePresentation &&
          documentVersion === staleCopyFrame.documentVersion && hostRootDocumentId === staleCopyFrame.hostDocumentUri &&
          surfaceFeedbackIncarnationId === staleCopyFrame.incarnationId) {
        const runtime = multiDocumentRuntimePresentation;
        const provenance = runtime.sourceOwnership;
        if (provenance?.rootDocumentId !== runtime.rootDocumentId || provenance.graphRevision !== runtime.graphRevision ||
            provenance.rootSourceRevision !== runtime.rootSourceRevision) return null;
        const owner = provenance.owners.find(entry => entry.runtimeElementId === id);
        const origin = runtime.moduleMaterialization.originByRuntimeElementId.get(id);
        const sourceDocumentId = owner?.sourceDocumentId ?? owner?.source?.documentId ??
          (owner?.kind === "ordinary" && !origin ? provenance.rootDocumentId : undefined);
        if (!owner?.sourceStatementId || !sourceDocumentId || (origin
          ? origin.kind !== "moduleBody" || origin.sourceDocumentId !== sourceDocumentId || origin.sourceStatementId !== owner.sourceStatementId
          : owner.kind !== "ordinary" || sourceDocumentId !== runtime.rootDocumentId)) return null;
        return { hiddenLayerIds: copyHiddenLayerIds, layerView: viewOverrides, identity: {
          runtimeElementId: id,
          normalizedSource: normalizedSourceFor(sourceText),
          incarnationId: staleCopyFrame.incarnationId,
          documentVersion: staleCopyFrame.documentVersion,
          hostDocumentUri: staleCopyFrame.hostDocumentUri,
          staleGraph: { ...staleCopyFrame, sourceDocumentId, sourceStatementId: owner.sourceStatementId, instancePath: origin?.instancePath ?? [] }
        } };
      }
      return null;
    }, [documentVersion, copyHiddenLayerIds, viewOverrides, evaluation.computedGeometry, hostRootDocumentId, multiDocumentRuntimePresentation,
      referenceCopyReady, sourceText, staleCopyFrame, surfaceFeedbackIncarnationId]);
    const staleCopyPreparation = useMemo(() => staleCopySubject && staleCopySubject.frame === staleCopyFrame &&
      staleCopySubject.hiddenLayers === copyHiddenLayerIds && staleCopySubject.layerView === viewOverrides && staleCopySubject.showPoints === showCanvasPoints
      ? prepareStaleCopy(staleCopySubject.elementId) : null,
    [copyHiddenLayerIds, prepareStaleCopy, showCanvasPoints, staleCopyFrame, staleCopySubject, viewOverrides]);
    const [staleCopyChoices, setStaleCopyChoices] = useState<{
      ids: readonly string[]; anchor: { x: number; y: number }; activeIndex: number;
    } | null>(null);
    const staleChoiceRound = useRef(0);
    const staleChoiceIndex = useRef(0);
    const staleChoicePending = useRef(false);
    const staleChoiceMenuLive = useRef(false);
    const prepareOrdinaryCopy = useCallback((selectedElementId: string, forBatch = false): CanvasReferenceCopyPreparation | null => {
      if (!postCanvasReferenceCopy || (!copySurfaceCurrent && (forBatch || !draftCopyFrameCurrent)) || documentVersion === null || !hostRootDocumentId ||
          !surfaceFeedbackIncarnationId || (!forBatch && !copyFrameCurrent)) return null;
      if (canvasPresentation.renderEvaluation.mirrorCopyPreviews?.has(selectedElementId)) return null;
      const ui = useCadUiStore.getState();
      const state = useCadDocumentStore.getState();
      const eligibleIds = ui.canvasSelectionEligibleElementIds;
      const normalizedSource = normalizedSourceFor(sourceText);
      if ((!forBatch && ui.selectionSubject.kind !== "elements") || !eligibleIds?.has(selectedElementId) ||
        state.sourceText !== sourceText || state.previewElements !== null) return null;
      const identity = { documentVersion, incarnationId: surfaceFeedbackIncarnationId, hostDocumentUri: hostRootDocumentId, normalizedSource, runtimeElementId: selectedElementId };
      if (multiDocumentRuntimePresentation) {
        const runtime = multiDocumentRuntimePresentation;
        if (canvasReferenceCopyEvaluationRequestId === null || runtime.rootDocumentId !== hostRootDocumentId) return null;
        if (!forBatch && !canvasPresentation.renderEvaluation.computedGeometry.has(selectedElementId)) return null;
        const origin = runtime.moduleMaterialization?.originByRuntimeElementId.get(selectedElementId);
        if (origin && !origin.sourceDocumentId) return null;
        let draftOrdinaryStatementId:string|undefined;
        if(draftCopyFrameCurrent){
          const geometry=canvasPresentation.renderEvaluation.computedGeometry.get(selectedElementId);
          if(forBatch||(geometry?.kind!=="point"&&geometry?.kind!=="line")||origin&&origin.kind!=="moduleBody")return null;
          if(!origin){
            const provenance=runtime.sourceOwnership;
            if(provenance?.rootDocumentId!==runtime.rootDocumentId||provenance.graphRevision!==runtime.graphRevision||
              provenance.rootSourceRevision!==runtime.rootSourceRevision)return null;
            const owner=provenance.owners.find(row=>row.runtimeElementId===selectedElementId);
            if(owner?.kind!=="ordinary"||!owner.sourceStatementId||
                (owner.sourceDocumentId??owner.source?.documentId??provenance.rootDocumentId)!==runtime.rootDocumentId)return null;
            draftOrdinaryStatementId=owner.sourceStatementId;
          }
        }
        return { hiddenLayerIds: copyHiddenLayerIds, layerView: viewOverrides, identity: { ...identity, graph: {
          rootDocumentId: runtime.rootDocumentId,
          graphRevision: runtime.graphRevision,
          sourceRevision: runtime.rootSourceRevision,
          evaluationRequestId: canvasReferenceCopyEvaluationRequestId,
          sourceDocumentId: origin?.sourceDocumentId ?? runtime.rootDocumentId,
          sourceStatementId: origin?.sourceStatementId??draftOrdinaryStatementId,
          instancePath: origin?.instancePath ?? []
        } } };
      }
      if (hasFeedbackGraphIdentity && (!verifiedLocalFrameGraphAssociation ||
        verifiedLocalFrameGraphAssociation.normalizedSource !== normalizedSource ||
        verifiedLocalFrameGraphAssociation.graphIdentity.hostDocumentUri !== feedbackGraphHostDocumentUri ||
        verifiedLocalFrameGraphAssociation.graphIdentity.graphRevision !== feedbackGraphRevision ||
        verifiedLocalFrameGraphAssociation.graphIdentity.sourceRevision !== feedbackGraphSourceRevision)) return null;
      const local = currentReferencePickContext();
      if (!local?.evaluationIsCurrent) return null;
      const authoredRoles = local.compiled.stagedRootScalarReferenceRoles;
      const localLeaves = canvasReferenceCopyLeavesForCandidate(referencePickCandidateForSelectedElement({
        compiled: local.compiled, evaluation: local.evaluation, selectedElementId,
        canvasEligibleElementIds: eligibleIds, stagedAuthoredMembers: authoredRoles, singleCanvasCopy: !forBatch
      }), authoredRoles).filter(leaf => !leaf.exampleTailScope);
      const localExample = !forBatch && !localLeaves.length
        ? hostCanvasExampleCopyOccurrenceFor(local.compiled, selectedElementId,
          verifiedLocalFrameGraphAssociation?.localExampleCopyOccurrences ?? [])
        : null;
      // While the Host publication is pending, an own-Example part is
      // unproven, not private outside its owner. Never advertise that refusal.
      const waitingForExample = !localExample && !forBatch && !localLeaves.length &&
        canvasExampleCopyOccurrenceFor(local.compiled, selectedElementId) !== null;
      const localPrivateModule = !localExample && !waitingForExample && localLeaves.length === 0 && isPrivateModuleReferenceOrigin(selectedElementId, {
        moduleMaterialization: local.compiled.moduleMaterialization,
        moduleSemanticAnalysis: local.compiled.moduleSemanticAnalysis,
        moduleRuntimeContext: local.compiled.moduleRuntimeContext
      });
      return localLeaves.length || localPrivateModule || localExample || forBatch ? { hiddenLayerIds: copyHiddenLayerIds, layerView: viewOverrides,
        ...(localPrivateModule ? { localPrivateModule: true } : {}),
        ...(localExample ? { presentationElementId: selectedElementId } : {}), identity: {
        ...identity,
        ...(localExample ? { runtimeElementId: localExample.runtimeElementId, localExample: true } : {}),
        ...(hasFeedbackGraphIdentity && verifiedLocalFrameGraphAssociation ? { localGraph: {
          graphRevision: verifiedLocalFrameGraphAssociation.graphIdentity.graphRevision,
          sourceRevision: verifiedLocalFrameGraphAssociation.graphIdentity.sourceRevision
        } } : {})
      }, localLeaves } : null;
    }, [
      canvasPresentation.renderEvaluation, canvasReferenceCopyEvaluationRequestId, copyFrameCurrent, copySurfaceCurrent,
      currentReferencePickContext, documentVersion, draftCopyFrameCurrent, feedbackGraphHostDocumentUri, feedbackGraphRevision,
      feedbackGraphSourceRevision, hasFeedbackGraphIdentity, copyHiddenLayerIds, viewOverrides, hostRootDocumentId,
      multiDocumentRuntimePresentation, postCanvasReferenceCopy, sourceText, surfaceFeedbackIncarnationId,
      verifiedLocalFrameGraphAssociation
    ]);
    // The single-selection copy input is the ID, not the array that holds it.
    // Keep the other inputs to prepareOrdinaryCopy responsible for authority changes.
    const ordinaryCopySelectionId =
      selectedElementId !== null && selectedElementIds.length === 1 && selectedElementIds[0] === selectedElementId
        ? selectedElementId : null;
    const [ordinaryCopySelectionEpoch, advanceOrdinaryCopySelectionEpoch] = useState(0);
    const currentCopyPreparation = useMemo(() => {
      // A new selection lifetime invalidates the memo even if the ID returned.
      const prepared = ordinaryCopySelectionId === null ? null : prepareOrdinaryCopy(ordinaryCopySelectionId);
      return prepared?.identity.graph && !draftCopyFrameCurrent
        ? { ...prepared, ordinarySelectionEpoch: ordinaryCopySelectionEpoch }
        : prepared;
    }, [prepareOrdinaryCopy, ordinaryCopySelectionId, ordinaryCopySelectionEpoch, draftCopyFrameCurrent]);
    const selectedGeneratedOccurrence = generatedSelectionSubject.kind === "generated" && generatedHighlight !== null
      ? generatedSelectionSubject : null;
    // Layer controls can become ready without changing the generated-selection
    // authority. The evaluation result's request, not its React state wrapper,
    // is the identity sent to the Host for navigation and reference copy.
    const generatedEvaluationRequestRevision = evaluationState?.evaluation === evaluation
      ? evaluationState.evaluationRequestRevision : undefined;
    const nativeGeneratedSelectionDraft = useMemo<CanvasGeneratedSelectionDraft | null>(() => {
      const selected = selectedGeneratedOccurrence;
      if (!selected?.visibilityToken || !publishGeneratedSelection || !generatedFrameIsCurrent || !referenceCopyReady ||
          canvasModalMode || awaitingHostGraph ||
          documentVersion === null || !hostRootDocumentId || !surfaceFeedbackIncarnationId || generatedEvaluationRequestRevision === undefined) return null;
      const normalizedSource = normalizedSourceFor(sourceText);
      const runtime = multiDocumentRuntimePresentation;
      const template = selected.templateElementId;
      const graph = runtime && runtime.rootDocumentId === hostRootDocumentId && canvasReferenceCopyEvaluationRequestId !== null
        ? { rootDocumentId: runtime.rootDocumentId, graphRevision: runtime.graphRevision,
            sourceRevision: runtime.rootSourceRevision, evaluationRequestId: canvasReferenceCopyEvaluationRequestId }
        : undefined;
      if (runtime && !graph) return null;
      const association = verifiedLocalFrameGraphAssociation;
      const localGraph = !runtime && hasFeedbackGraphIdentity && association?.normalizedSource === normalizedSource &&
        association.graphIdentity.hostDocumentUri === hostRootDocumentId &&
        association.graphIdentity.graphRevision === feedbackGraphRevision &&
        association.graphIdentity.sourceRevision === feedbackGraphSourceRevision
        ? { rootDocumentId: hostRootDocumentId, graphRevision: feedbackGraphRevision, sourceRevision: feedbackGraphSourceRevision,
            identityOnly: generatedLocalGraphIdentityOnly }
        : undefined;
      if (!runtime && hasFeedbackGraphIdentity && !localGraph) return null;
      const sourceEditing = runtime?.sourceEditing;
      const localTemplateIndex = compiledDocument.statementMap?.byElementId.get(template)?.statementIndex;
      const canDefine = runtime
        ? Boolean(sourceEditing && sourceEditing.sourceText === normalizedSource &&
            sourceEditing.sourceRevision === runtime.rootSourceRevision &&
            (sourceEditing.compiled.statementMap.byElementId.has(template) ||
              runtime.moduleMaterialization.originByRuntimeElementId.has(template)))
        : Boolean(compiledDocument.spans.sourceMap.source === normalizedSource &&
            (localTemplateIndex !== undefined ||
              (!localGraph?.identityOnly && compiledDocument.moduleMaterialization?.originByRuntimeElementId.has(template))));
      return {
        generatedElementId: selected.generatedElementId, templateElementId: template, elementType: selected.elementType,
        ordinal: selected.ordinal, occurrencePath: selected.occurrencePath,
        documentVersion, documentEpoch: hostDocumentEpoch, hostDocumentUri: hostRootDocumentId, incarnationId: surfaceFeedbackIncarnationId,
        normalizedSource, sourceRevision: currentSourceRevision, evaluationRequestRevision: generatedEvaluationRequestRevision,
        canDefine, ...(graph ? { graph } : {}),
        ...(localGraph ? { localGraph, templateStatementIndex: localTemplateIndex } : {})
      };
    }, [
      awaitingHostGraph, canvasModalMode, canvasReferenceCopyEvaluationRequestId, compiledDocument,
      currentSourceRevision, documentVersion, generatedEvaluationRequestRevision, feedbackGraphRevision, feedbackGraphSourceRevision,
      generatedFrameIsCurrent, generatedLocalGraphIdentityOnly, hasFeedbackGraphIdentity, hostDocumentEpoch, hostRootDocumentId, multiDocumentRuntimePresentation,
      publishGeneratedSelection, referenceCopyReady, selectedGeneratedOccurrence, sourceText, surfaceFeedbackIncarnationId,
      verifiedLocalFrameGraphAssociation
    ]);
    const nativeGeneratedSelectionRef = useRef<CanvasGeneratedSelectionProof | null>(null);
    useLayoutEffect(() => {
      const draft = nativeGeneratedSelectionDraft;
      const selected = selectedGeneratedOccurrence;
      if (!publishGeneratedSelection || !draft || !selected) return;
      const stillSelected = () => {
        const ui = useCadUiStore.getState();
        return ui.selectionSubject === selected &&
          ui.generatedCanvasSelectionEligibility?.get(selected.generatedElementId)?.visibilityToken === selected.visibilityToken &&
          Boolean(drawingCanvasRef.current?.isCanvasReferenceCopyReady?.());
      };
      const retire = () => {
        if (!nativeGeneratedSelectionRef.current) return;
        nativeGeneratedSelectionRef.current = null;
        publishGeneratedSelection(null);
      };
      nativeGeneratedSelectionRef.current = publishGeneratedSelection(draft, stillSelected);
      const unsubscribe = useCadUiStore.subscribe((next, previous) => {
        if (next.selectionSubject !== selected || next.hiddenCanvasLayerIds !== previous.hiddenCanvasLayerIds || next.canvasLayerViewOverrides !== previous.canvasLayerViewOverrides ||
            next.showCanvasPoints !== previous.showCanvasPoints ||
            next.generatedCanvasSelectionEligibility?.get(selected.generatedElementId)?.visibilityToken !== selected.visibilityToken) retire();
      });
      return () => { unsubscribe(); retire(); };
    }, [nativeGeneratedSelectionDraft, publishGeneratedSelection, selectedGeneratedOccurrence]);
    const prepareGeneratedCopy = useCallback((occurrence: typeof selectedGeneratedOccurrence, forBatch = false): CanvasReferenceCopyPreparation | null => {
      if (!occurrence?.visibilityToken || !postCanvasReferenceCopy || !generatedFrameIsCurrent ||
          !referenceCopyReady || canvasModalMode || awaitingHostGraph ||
          documentVersion === null || !hostRootDocumentId || !surfaceFeedbackIncarnationId ||
          !evaluationState) return null;
      const id = occurrence.generatedElementId;
      const normalizedSource = normalizedSourceFor(sourceText);
      const identity = {
        documentVersion, incarnationId: surfaceFeedbackIncarnationId, hostDocumentUri: hostRootDocumentId,
        normalizedSource, runtimeElementId: id
      };
      const buildOccurrence = (sourceStatementId: string, sourceRevision: number) => ({
        sourceStatementId, sourceDocumentId: hostRootDocumentId, sourceRevision,
        templateElementId: occurrence.templateElementId, ordinal: occurrence.ordinal, occurrencePath: occurrence.occurrencePath,
        evaluationRequestRevision: evaluationState.evaluationRequestRevision
      });
      const presentation = {
        hiddenLayerIds: copyHiddenLayerIds, layerView: viewOverrides, generatedVisibilityToken: occurrence.visibilityToken
      };
      if (multiDocumentRuntimePresentation) {
        const runtime = multiDocumentRuntimePresentation;
        const editing = runtime.sourceEditing;
        if (canvasReferenceCopyEvaluationRequestId === null || runtime.rootDocumentId !== hostRootDocumentId ||
            !editing || editing.sourceText !== normalizedSource || editing.sourceRevision !== runtime.rootSourceRevision) return null;
        const moduleOrigin = runtime.moduleMaterialization.originByRuntimeElementId.get(occurrence.templateElementId);
        if (moduleOrigin) {
          if (moduleOrigin.kind !== "moduleBody" || !moduleOrigin.sourceDocumentId || !moduleOrigin.sourceStatementId) return null;
          return { ...presentation, graphPrivateTemplateId: occurrence.templateElementId, identity: {
            ...identity, graph: {
              rootDocumentId: runtime.rootDocumentId, graphRevision: runtime.graphRevision,
              sourceRevision: runtime.rootSourceRevision, evaluationRequestId: canvasReferenceCopyEvaluationRequestId,
              sourceDocumentId: moduleOrigin.sourceDocumentId, sourceStatementId: moduleOrigin.sourceStatementId,
              instancePath: moduleOrigin.instancePath
            }
          } };
        }
        const { statementMap } = editing.compiled;
        const info = statementMap.byElementId.get(occurrence.templateElementId);
        const statementId = info && statementMap.statementIdByStatementIndex?.get(info.statementIndex);
        if (!statementId || statementMap.elementIdByStatementIndex.get(info.statementIndex) !== occurrence.templateElementId) return null;
        return { ...presentation, identity: {
          ...identity, generated: buildOccurrence(statementId, runtime.rootSourceRevision),
          graph: {
            rootDocumentId: runtime.rootDocumentId, graphRevision: runtime.graphRevision,
            sourceRevision: runtime.rootSourceRevision, evaluationRequestId: canvasReferenceCopyEvaluationRequestId,
            sourceDocumentId: runtime.rootDocumentId, sourceStatementId: statementId, instancePath: []
          }
        } };
      }
      if (hasFeedbackGraphIdentity && (!verifiedLocalFrameGraphAssociation ||
          verifiedLocalFrameGraphAssociation.normalizedSource !== normalizedSource ||
          verifiedLocalFrameGraphAssociation.graphIdentity.hostDocumentUri !== feedbackGraphHostDocumentUri ||
          verifiedLocalFrameGraphAssociation.graphIdentity.graphRevision !== feedbackGraphRevision ||
          verifiedLocalFrameGraphAssociation.graphIdentity.sourceRevision !== feedbackGraphSourceRevision)) return null;
      const local = currentReferencePickContext();
      if (!local?.evaluationIsCurrent || local.evaluation !== evaluation) return null;
      const eligibleOccurrences = useCadUiStore.getState().generatedCanvasSelectionEligibility;
      if (eligibleOccurrences?.get(id)?.visibilityToken !== occurrence.visibilityToken) return null;
      const authoredRoles = local.compiled.stagedRootScalarReferenceRoles;
      const candidate = referencePickCandidateForSelectedGeneratedOccurrence({
        compiled: local.compiled, evaluation, selectedElementId: id, eligibleOccurrences, stagedAuthoredMembers: authoredRoles
      });
      const localLeaves = canvasReferenceCopyLeavesForCandidate(candidate, authoredRoles);
      if (!candidate || !localLeaves.length) {
        if (!isPrivateModuleReferenceOrigin(occurrence.templateElementId, {
          moduleMaterialization: local.compiled.moduleMaterialization,
          moduleSemanticAnalysis: local.compiled.moduleSemanticAnalysis,
          moduleRuntimeContext: local.compiled.moduleRuntimeContext
        })) {
          if (!forBatch) return null;
          return { ...presentation, identity: {
            ...identity,
            ...(hasFeedbackGraphIdentity && verifiedLocalFrameGraphAssociation ? { localGraph: {
              graphRevision: verifiedLocalFrameGraphAssociation.graphIdentity.graphRevision,
              sourceRevision: verifiedLocalFrameGraphAssociation.graphIdentity.sourceRevision
            } } : {})
          } };
        }
        return { ...presentation, localPrivateModule: true, identity: {
          ...identity, ...(hasFeedbackGraphIdentity && verifiedLocalFrameGraphAssociation ? { localGraph: {
            graphRevision: verifiedLocalFrameGraphAssociation.graphIdentity.graphRevision,
            sourceRevision: verifiedLocalFrameGraphAssociation.graphIdentity.sourceRevision
          } } : {})
        } };
      }
      return { ...presentation, localLeaves, identity: {
        ...identity, generated: buildOccurrence(candidate.identity.sourceStatementId, currentSourceRevision),
        ...(hasFeedbackGraphIdentity && verifiedLocalFrameGraphAssociation ? { localGraph: {
          graphRevision: verifiedLocalFrameGraphAssociation.graphIdentity.graphRevision,
          sourceRevision: verifiedLocalFrameGraphAssociation.graphIdentity.sourceRevision
        } } : {})
      } };
    }, [
      awaitingHostGraph, canvasModalMode, canvasReferenceCopyEvaluationRequestId,
      currentReferencePickContext, currentSourceRevision, documentVersion, evaluation, evaluationState,
      feedbackGraphHostDocumentUri, feedbackGraphRevision, feedbackGraphSourceRevision, generatedFrameIsCurrent,
      hasFeedbackGraphIdentity, copyHiddenLayerIds, viewOverrides, hostRootDocumentId, multiDocumentRuntimePresentation,
      postCanvasReferenceCopy, referenceCopyReady, sourceText, surfaceFeedbackIncarnationId,
      verifiedLocalFrameGraphAssociation
    ]);
    const generatedCopyPreparation = useMemo(() => prepareGeneratedCopy(selectedGeneratedOccurrence),
      [prepareGeneratedCopy, selectedGeneratedOccurrence]);
    const collectBatchCopy = useCallback((generation: number, count: number, incarnationId: string): CanvasReferenceCopyPreparation | null => {
      if (currentSelectionGeneration?.() !== generation || surfaceFeedbackIncarnationId !== incarnationId ||
          !copySurfaceCurrent || !drawingCanvasRef.current?.isCanvasReferenceCopyReady?.() ||
          referencePickActiveRef.current) return null;
      const ui = useCadUiStore.getState();
      const ordered = orderedCanvasSelection(ui)?.canvasMembers ??
        ui.selectedElementIds.map(elementId => ({ kind: "ordinary" as const, elementId }));
      if (count < 2 || ordered.length !== count) return null;
      const members: CanvasReferenceCopyPreparation[] = [];
      for (const member of ordered) {
        const prepared = member.kind === "ordinary"
          ? prepareOrdinaryCopy(member.elementId, true) : prepareGeneratedCopy({ ...member, kind: "generated" }, true);
        if (!prepared) return null;
        const geometry = canvasPresentation.renderEvaluation.computedGeometry.get(canvasSelectionMemberId(member));
        members.push({ ...prepared,
          displayName: geometry?.name || undefined,
          ...(geometry && !prepared.identity.graph && !canvasReferenceCopyBodyGeometrySupported(geometry) ? { localUnsupported: true } : {}),
          identity: { ...prepared.identity, batchSelectionGeneration: generation }
        });
      }
      const first = members[0];
      return first && members.length > 1 ? { ...first, batch: members } : null;
    }, [canvasPresentation.renderEvaluation, copySurfaceCurrent, currentSelectionGeneration, prepareGeneratedCopy,
      prepareOrdinaryCopy, surfaceFeedbackIncarnationId]);
    const copyPreparation = staleCopyPreparation ?? generatedCopyPreparation ?? currentCopyPreparation;
    const copyPreparationRef = useRef(copyPreparation);
    useLayoutEffect(() => {
      copyPreparationRef.current = copyPreparation;
    }, [copyPreparation]);
    const copySelectionIsCurrent = useCallback((prepared: CanvasReferenceCopyPreparation) => {
      const currentPreparation = copyPreparationRef.current;
      if ((!prepared.batch && currentPreparation?.identity !== prepared.identity &&
          (!currentPreparation || !sameRetainableCopyAuthority(prepared, currentPreparation))) ||
        !drawingCanvasRef.current?.isCanvasReferenceCopyReady?.() ||
        referencePickActiveRef.current || !isCanvasReferenceCopyAuthorityCurrent?.(prepared.identity)) return false;
      const ui = useCadUiStore.getState();
      const state = useCadDocumentStore.getState();
      const selected = prepared.presentationElementId ?? prepared.identity.runtimeElementId;
      if (ui.activePickModeSession || !shallow(ui.hiddenCanvasLayerIds, prepared.hiddenLayerIds) ||
          ui.canvasLayerViewOverrides !== prepared.layerView || state.previewElements !== null) return false;
      if (prepared.batch) {
        const ordered = orderedCanvasSelection(ui)?.canvasMembers ??
          ui.selectedElementIds.map(elementId => ({ kind: "ordinary" as const, elementId }));
        return currentSelectionGeneration?.() === prepared.identity.batchSelectionGeneration &&
          ordered.length === prepared.batch.length && prepared.batch.every((member, index) => {
            const selection = ordered[index];
            if (!selection || canvasSelectionMemberId(selection) !== member.identity.runtimeElementId ||
                !isCanvasReferenceCopyAuthorityCurrent?.(member.identity)) return false;
            return selection.kind === "generated"
              ? selection.visibilityToken === member.generatedVisibilityToken &&
                ui.generatedCanvasSelectionEligibility?.get(selection.generatedElementId)?.visibilityToken === member.generatedVisibilityToken
              : ui.canvasSelectionEligibleElementIds?.has(selection.elementId) === true;
          });
      }
      if (canvasSelectionMemberCount(ui.selectionSubject, ui.selectedElementIds.length) > 1) return false;
      if (prepared.identity.staleGraph) return drawingCanvasRef.current?.isStaleReferenceCopyElementVisible?.(selected) === true;
      if (prepared.generatedVisibilityToken) {
        const subject = ui.selectionSubject;
        return Boolean(prepared.generatedVisibilityToken && subject.kind === "generated" &&
          subject.generatedElementId === selected && subject.visibilityToken === prepared.generatedVisibilityToken &&
          ui.generatedCanvasSelectionEligibility?.get(selected)?.visibilityToken === prepared.generatedVisibilityToken);
      }
      if (ui.canvasSelectionEligibleElementIds?.has(selected) !== true || ui.selectionSubject.kind !== "elements" ||
        ui.selectedElementId !== selected || ui.selectedElementIds.length !== 1 || ui.selectedElementIds[0] !== selected) return false;
      return true;
    }, [currentSelectionGeneration, isCanvasReferenceCopyAuthorityCurrent]);
    const copyPopupFits = useCallback((batch?: true, requireRenderedPreview?: true) => {
      const viewport = canvasFocusRef.current;
      return Boolean(viewport && canvasReferenceCopyPopupFits(
        { width: viewport.clientWidth, height: viewport.clientHeight },
        viewport.querySelector(".canvas-mode-chrome")?.getBoundingClientRect().height ?? 0,
        batch
      ) && (!requireRenderedPreview || canvasReferenceArrayPreviewIsReadable(viewport, false)));
    }, [canvasFocusRef]);
    const referenceCopy = useVSCodeCanvasReferenceCopy({
      preparation: copyPreparation, collectBatch: collectBatchCopy, incarnationId: surfaceFeedbackIncarnationId,
      post: postCanvasReferenceCopy,
      isCurrent: copySelectionIsCurrent,
      popupFits: copyPopupFits
    });
    const [emptyCopyBoundaryEpoch, setEmptyCopyBoundaryEpoch] = useState(0);
    const emptyCopyOffer = useMemo(() => emptyCopyDisplay && copySurfaceCurrent &&
      documentVersion !== null && !suppressUnverifiedGeometry && !staleCopySubject && !referenceCopy.popup &&
      selectionSubject.kind === "elements" && selectedElementId === null && selectedElementIds.length === 0
      ? { display: emptyCopyDisplay, documentVersion, sourceText, displayed: canvasPresentation.renderEvaluationState, boundaryEpoch: emptyCopyBoundaryEpoch }
      : null, [emptyCopyDisplay, copySurfaceCurrent, documentVersion, suppressUnverifiedGeometry, staleCopySubject,
      referenceCopy.popup, selectionSubject, selectedElementId, selectedElementIds, sourceText, canvasPresentation.renderEvaluationState, emptyCopyBoundaryEpoch]);
    const currentEmptyCopyOffer = useRef<typeof emptyCopyOffer>(null);
    const emptyCopyGate = useRef(0);
    const emptyCopyWindowBlurred = useRef(false);
    const hasEmptyCopyFocus = useCallback(() => {
      const viewport = canvasFocusRef.current;
      const owner = viewport?.ownerDocument;
      // An open webview can own keyboard focus before any child gets DOM focus.
      return Boolean(viewport && owner && !emptyCopyWindowBlurred.current && owner.hasFocus() &&
        (owner.activeElement === owner.body || viewport.contains(owner.activeElement)));
    }, [canvasFocusRef]);
    const hasCurrentMultiCopyRefusal = useCallback(() => {
      const state = useCadUiStore.getState();
      return copySurfaceCurrent && hasEmptyCopyFocus() && !referenceCopy.popup &&
        !referencePickActiveRef.current && !state.activePickModeSession &&
        canvasSelectionMemberCount(state.selectionSubject, state.selectedElementIds.length) > 1 &&
        drawingCanvasRef.current?.isCanvasReferenceCopyReady?.() === true;
    }, [copySurfaceCurrent, hasEmptyCopyFocus, referenceCopy.popup]);
    const hasCurrentMultiDefinitionRefusal = useCallback(() => {
      const state = useCadUiStore.getState();
      return copySurfaceCurrent && hasEmptyCopyFocus() && !referenceCopy.popup &&
        !referencePickActiveRef.current && !state.activePickModeSession &&
        useCadDocumentStore.getState().previewElements === null &&
        canvasSelectionMemberCount(state.selectionSubject, state.selectedElementIds.length) > 1 &&
        drawingCanvasRef.current?.isCanvasEmptyCopyReady?.() === true;
    }, [copySurfaceCurrent, hasEmptyCopyFocus, referenceCopy.popup]);
    const retireEmptyCopyOffer = useCallback(() => {
      const prior = currentEmptyCopyOffer.current;
      if (!prior) return;
      currentEmptyCopyOffer.current = null;
      publishEmptyCopyDisplay?.(++emptyCopyGate.current, null, prior.documentVersion);
    }, [publishEmptyCopyDisplay]);
    useLayoutEffect(() => {
      const viewport = canvasFocusRef.current;
      const owner = viewport?.ownerDocument;
      const view = owner?.defaultView;
      if (!viewport || !owner || !view || !publishEmptyCopyDisplay) return;
      const isCanvasFocusTarget = (target: EventTarget | null) =>
        target instanceof Node && (target === owner.body || canvasFocusRef.current?.contains(target) === true);
      const refresh = () => setEmptyCopyBoundaryEpoch(epoch => epoch + 1);
      const blur = () => {
        emptyCopyWindowBlurred.current = true;
        retireDefinitionRefusalFocus?.();
        retireEmptyCopyOffer();
      };
      const focus = () => {
        emptyCopyWindowBlurred.current = false;
        refresh();
      };
      const onFocusIn = (event: FocusEvent) => {
        if (isCanvasFocusTarget(event.target)) {
          // The shared editable-focus publisher can coalesce a same-turn return.
          if (event.target instanceof Element && isEditableFocusTarget(event.target)) {
            retireDefinitionRefusalFocus?.();
          }
          if (!currentEmptyCopyOffer.current) refresh();
        } else retireEmptyCopyOffer();
      };
      const onFocusOut = (event: FocusEvent) => {
        if (isCanvasFocusTarget(event.relatedTarget)) return;
        // Retire synchronously, even if focus leaves and returns before React commits.
        retireDefinitionRefusalFocus?.();
        retireEmptyCopyOffer();
      };
      owner.addEventListener("focusin", onFocusIn, true);
      owner.addEventListener("focusout", onFocusOut, true);
      view.addEventListener("blur", blur);
      view.addEventListener("focus", focus);
      return () => {
        owner.removeEventListener("focusin", onFocusIn, true);
        owner.removeEventListener("focusout", onFocusOut, true);
        view.removeEventListener("blur", blur);
        view.removeEventListener("focus", focus);
      };
    }, [canvasFocusRef, publishEmptyCopyDisplay, retireDefinitionRefusalFocus, retireEmptyCopyOffer]);
    useLayoutEffect(() => {
      if (!publishEmptyCopyDisplay) return;
      // Invalidate even an empty → selected → empty cycle batched into one
      // render. This observes selection; it does not own or mutate it.
      return useCadUiStore.subscribe((next, previous) => {
        if (!currentEmptyCopyOffer.current || (next.selectedElementId === previous.selectedElementId &&
            next.selectedElementIds === previous.selectedElementIds && next.selectionSubject === previous.selectionSubject &&
            next.activePickModeSession === previous.activePickModeSession &&
            next.hiddenCanvasLayerIds === previous.hiddenCanvasLayerIds && next.canvasLayerViewOverrides === previous.canvasLayerViewOverrides)) return;
        retireEmptyCopyOffer();
        setEmptyCopyBoundaryEpoch(epoch => epoch + 1);
      });
    }, [publishEmptyCopyDisplay, retireEmptyCopyOffer]);
    useLayoutEffect(() => {
      if (!emptyCopyOffer || !hasEmptyCopyFocus()) {
        retireEmptyCopyOffer();
        return;
      }
      currentEmptyCopyOffer.current = emptyCopyOffer;
      publishEmptyCopyDisplay?.(++emptyCopyGate.current, emptyCopyOffer.display, emptyCopyOffer.documentVersion);
    }, [emptyCopyOffer, hasEmptyCopyFocus, publishEmptyCopyDisplay, retireEmptyCopyOffer]);
    const hasCurrentEmptyCopyDisplay = useCallback((gate: number): boolean => {
      const offer = currentEmptyCopyOffer.current;
      const ui = useCadUiStore.getState();
      const doc = useCadDocumentStore.getState();
      return Boolean(offer && hasEmptyCopyFocus() && gate === emptyCopyGate.current && doc.sourceText === offer.sourceText &&
        doc.previewElements === null && ui.selectionSubject.kind === "elements" &&
        ui.selectedElementId === null && ui.selectedElementIds.length === 0 && !ui.activePickModeSession &&
        !referencePickActiveRef.current && drawingCanvasRef.current?.isCanvasEmptyCopyReady?.());
    }, [hasEmptyCopyFocus]);
    const { currentPreparation: currentReferenceCopyPreparation, retire: retireReferenceCopy, probeStaleCandidates } = referenceCopy;
    const selectStaleReference = useCallback((elementId: string | null) => {
      staleChoiceRound.current++;
      staleChoicePending.current = false;
      staleChoiceMenuLive.current = false;
      staleChoiceIndex.current = 0;
      retireReferenceCopy();
      setStaleCopyChoices(null);
      setStaleCopySubject(elementId === null || !staleCopyFrame ? null : {
        frame: staleCopyFrame, elementId, hiddenLayers: copyHiddenLayerIds, layerView: viewOverrides, showPoints: showCanvasPoints
      });
    }, [copyHiddenLayerIds, retireReferenceCopy, showCanvasPoints, staleCopyFrame, viewOverrides]);
    const examineStaleReferenceHits = useCallback((ids: readonly string[], anchor: { x: number; y: number }) => {
      selectStaleReference(ids.length === 1 ? ids[0]! : null);
      if (!staleCopyFrame || ids.length < 2) return;
      const candidates = ids.flatMap(id => {
        const prepared = drawingCanvasRef.current?.isStaleReferenceCopyElementVisible?.(id) ? prepareStaleCopy(id) : null;
        return prepared ? [prepared] : [];
      });
      const round = staleChoiceRound.current;
      staleChoicePending.current = true;
      probeStaleCandidates(candidates, eligible => {
        if (staleChoiceRound.current !== round) return;
        staleChoicePending.current = false;
        if (isEditableFocusTarget(document.activeElement) ||
            !candidates.every(candidate => isCanvasReferenceCopyAuthorityCurrent?.(candidate.identity)) ||
            !eligible.every(id => drawingCanvasRef.current?.isStaleReferenceCopyElementVisible?.(id))) return;
        if (eligible.length === 1) selectStaleReference(eligible[0]!);
        else if (eligible.length > 1) {
          staleChoiceMenuLive.current = true;
          setStaleCopyChoices({ ids: eligible, anchor, activeIndex: 0 });
        }
      });
    }, [isCanvasReferenceCopyAuthorityCurrent, prepareStaleCopy, probeStaleCandidates, selectStaleReference, staleCopyFrame]);
    useLayoutEffect(() => {
      if (!staleCopyFrame) {
        staleChoiceRound.current++;
        staleChoicePending.current = false;
        staleChoiceMenuLive.current = false;
        setStaleCopySubject(null);
        setStaleCopyChoices(null);
        return;
      }
      selectStaleReference(null);
      const onVisibility = () => {
        if (document.visibilityState === "hidden") selectStaleReference(null);
      };
      const onBlur = () => { if (staleChoicePending.current) selectStaleReference(null); };
      const onProbeOutside = (event: Event) => {
        const viewport = canvasFocusRef.current;
        if (!staleChoicePending.current || !viewport || !(event.target instanceof Node) || viewport.contains(event.target)) return;
        selectStaleReference(null);
      };
      document.addEventListener("visibilitychange", onVisibility);
      document.addEventListener("focusin", onProbeOutside);
      document.addEventListener("pointerdown", onProbeOutside, true);
      window.addEventListener("blur", onBlur);
      return () => {
        document.removeEventListener("visibilitychange", onVisibility);
        document.removeEventListener("focusin", onProbeOutside);
        document.removeEventListener("pointerdown", onProbeOutside, true);
        window.removeEventListener("blur", onBlur);
      };
    }, [canvasFocusRef, selectStaleReference, staleCopyFrame, referenceCopyReady, sourceText]);
    const staleChoicesOpen = staleCopyChoices !== null;
    useEffect(() => {
      if (!staleChoicesOpen) return;
      const outside = (event: Event) => {
        if (staleChoiceMenuLive.current &&
            (!(event.target instanceof Element) || !event.target.closest(".canvas-overlap-candidate-menu--stale-reference")))
          selectStaleReference(null);
      };
      const onBlur = () => { if (staleChoiceMenuLive.current) selectStaleReference(null); };
      document.addEventListener("focusin", outside);
      document.addEventListener("pointerdown", outside, true);
      window.addEventListener("blur", onBlur);
      return () => {
        document.removeEventListener("focusin", outside);
        document.removeEventListener("pointerdown", outside, true);
        window.removeEventListener("blur", onBlur);
      };
    }, [selectStaleReference, staleChoicesOpen]);
    useLayoutEffect(() => {
      if (!staleChoicesOpen) return;
      // The measured popup starts hidden; native div autoFocus is not reliable.
      const frame = window.requestAnimationFrame(() => {
        if (!staleChoiceMenuLive.current) return;
        const menu = canvasFocusRef.current?.querySelector<HTMLElement>(".canvas-overlap-candidate-menu--stale-reference");
        if (menu && window.getComputedStyle(menu).visibility !== "hidden" && window.getComputedStyle(menu).display !== "none")
          menu.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(frame);
    }, [canvasFocusRef, staleChoicesOpen]);
    const activateStaleCopyChoice = useCallback((index: number) => {
      const id = staleCopyChoices?.ids[index];
      const prepared = id && prepareStaleCopy(id);
      const selected = id && prepared && isCanvasReferenceCopyAuthorityCurrent?.(prepared.identity) &&
        drawingCanvasRef.current?.isStaleReferenceCopyElementVisible?.(id) ? id : null;
      selectStaleReference(selected);
      canvasFocusRef.current?.focus({ preventScroll: true });
    }, [canvasFocusRef, isCanvasReferenceCopyAuthorityCurrent, prepareStaleCopy, selectStaleReference, staleCopyChoices]);
    const staleCopyChoiceRows = useMemo(() => {
      if (!staleCopyChoices) return [];
      const rows = staleCopyChoices.ids.map(id => {
        const geometry = evaluation.computedGeometry.get(id);
        return { id, name: geometry?.name ?? null, detail: geometry?.kind ?? "" };
      });
      return rows.map((row, index) =>
        rows.some(other => other.id !== row.id && other.name === row.name && other.detail === row.detail)
          ? { ...row, detail: `${row.detail} · ${index + 1}` } : row);
    }, [evaluation.computedGeometry, staleCopyChoices]);
    const staleCopyHighlight = referenceCopy.available?.identity.staleGraph &&
      referenceCopy.available.identity === copyPreparation?.identity
      ? referenceCopy.available.identity.runtimeElementId : null;
    const staleCopyRefused = referenceCopy.refused !== null && referenceCopy.refused.identity === staleCopyPreparation?.identity;
    useLayoutEffect(() => {
      if (!postCanvasReferenceCopy) return;
      const stopUi = useCadUiStore.subscribe((next, previous) => {
        const prepared = currentReferenceCopyPreparation() ?? copyPreparationRef.current;
        const members = prepared?.batch ?? (prepared ? [prepared] : []);
        const eligibilityChanged = members.some(member => !member.identity.staleGraph && (
          member.generatedVisibilityToken
            ? next.generatedCanvasSelectionEligibility?.get(member.identity.runtimeElementId)?.visibilityToken !== member.generatedVisibilityToken
            : next.canvasSelectionEligibleElementIds?.has(member.presentationElementId ?? member.identity.runtimeElementId) !== true
        ));
        const selectionChanged = next.selectedElementId !== previous.selectedElementId ||
          !shallow(next.selectedElementIds, previous.selectedElementIds) || next.selectionSubject !== previous.selectionSubject;
        if (selectionChanged ||
          !shallow(next.hiddenCanvasLayerIds, previous.hiddenCanvasLayerIds) || next.canvasLayerViewOverrides !== previous.canvasLayerViewOverrides ||
          next.activePickModeSession !== previous.activePickModeSession ||
          (prepared?.identity.staleGraph && next.showCanvasPoints !== previous.showCanvasPoints) ||
          eligibilityChanged) {
          retireReferenceCopy();
          // React can batch a real A→B→A selection or an explicit repeat
          // click into the same rendered ID. Only these semantic boundaries,
          // not a new equal ID array, ask for another ordinary proof.
          if (selectionChanged && prepared && !prepared.batch &&
              !prepared.generatedVisibilityToken && !prepared.identity.staleGraph) {
            advanceOrdinaryCopySelectionEpoch(epoch => epoch + 1);
          }
        }
      });
      const stopDocument = useCadDocumentStore.subscribe((next, previous) => {
        if (next.sourceText !== previous.sourceText || next.currentSourceRevision !== previous.currentSourceRevision ||
          next.compiledDocumentRevision !== previous.compiledDocumentRevision || next.previewElements !== previous.previewElements) {
          retireReferenceCopy();
        }
      });
      return () => { stopUi(); stopDocument(); };
    }, [currentReferenceCopyPreparation, postCanvasReferenceCopy, retireReferenceCopy]);
    const restoreReferenceCopyFocus = useCallback(() => {
      if (document.hasFocus()) canvasFocusRef.current?.focus({ preventScroll: true });
    }, [canvasFocusRef]);
    const referencePickPresentationContext = referencePickSession
      ? currentReferencePickContext()
      : null;
    const currentCoordinatePointConversionContext = useCallback((): VscodeCoordinatePointConversionCurrentContext | null => {
      const state = useCadDocumentStore.getState();
      if (
        state.previewElements !== null ||
        effectiveElements(state) !== elements ||
        state.compiledDocumentRevision !== compiledDocumentRevision ||
        state.sourceText !== sourceText ||
        state.currentSourceRevision !== currentSourceRevision
      ) return null;
      const compiled = state.doc;
      const normalizedSource = normalizedSourceFor(state.sourceText);
      if (
        compiled.spans.sourceMap.source !== normalizedSource ||
        compiled.spans.sourceMap.sourceRevision !== state.currentSourceRevision ||
        state.docText !== state.sourceText
      ) return null;
      return {
        document: {
          sourceText: state.sourceText,
          doc: state.doc,
          docText: state.docText,
          diagnostics: state.diagnostics,
          bindingIssueDiagnostics: state.bindingIssueDiagnostics,
          typedDependencyGraph: state.typedDependencyGraph
        },
        source: {
          normalizedSource,
          sourceRevision: state.currentSourceRevision
        },
        evaluation: commandEvaluation,
        evaluationIsCurrent: evaluationStateIsCurrentFor(
          canvasPresentation.renderEvaluationState,
          state.compiledDocumentRevision
        )
      };
    }, [canvasPresentation.renderEvaluationState, commandEvaluation, compiledDocumentRevision, currentSourceRevision, elements, sourceText]);
    const {
      session: coordinatePointConversionSession,
      canvasBasePick: coordinatePointConversionCanvasBasePick,
      setQuery: setCoordinatePointConversionQuery,
      selectBase: selectCoordinatePointConversionBase,
      startPick: startCoordinatePointConversionPick,
      confirm: confirmCoordinatePointConversion,
      cancel: cancelCoordinatePointConversion
    } = useVSCodeCoordinatePointConversionSession({
      api: vscodeWebviewApi(),
      currentContextFor: currentCoordinatePointConversionContext,
      currentAuthorityFor: currentCoordinatePointConversionAuthorityFor ?? currentReferencePickAuthorityFor,
      postCanvasCommit: (operationId,requestId,baseReference)=>postCanvasCommit?.(operationId,requestId,undefined,undefined,undefined,baseReference),
      presentation: canvasPresentationAdapter,
      currentSelectionGeneration,
      canStart: () => !compilerEditingBlocked && !staleCanvasPresentation && !coordinatePointCreationActive && !(
        useCadUiStore.getState().activePickModeSession || referencePickActiveRef.current
      )
    });
    const hasCoordinatePointConversionTarget = useMemo(() => {
      if (selectionContainsReadOnly || !evaluationStateIsCurrentFor(canvasPresentation.renderEvaluationState, compiledDocumentRevision)) return false;
      const state = useCadDocumentStore.getState();
      return selectedElementIds.some((elementId) => coordinatePointConversionTargetEligibility({
        document: {
          sourceText: state.sourceText,
          doc: state.doc,
          docText: state.docText,
          diagnostics: state.diagnostics,
          bindingIssueDiagnostics: state.bindingIssueDiagnostics,
          typedDependencyGraph: state.typedDependencyGraph
        },
        evaluation: canvasPresentation.renderEvaluation
      }, elementId).eligible);
    }, [canvasPresentation.renderEvaluation, canvasPresentation.renderEvaluationState, compiledDocumentRevision, selectedElementIds, selectionContainsReadOnly]);

    const mixedPolarCompiled = graphSourceEditing?.compiled ?? canvasPresentation.compiledDocument;
    const mixedPolarDragFor = useMemo(() => {
      const cache = new Map<ElementId, MixedPolarDragConstraint | null>();
      return (element: CadElement) => {
        if (element.type !== "polarOffsetPoint" ||
            (typeof element.angleDeg === "number" && typeof element.distance === "number")) return undefined;
        if (canvasModalMode || !mixedPolarCompiled ||
            compilerEditingBlocked || graphFramePinned || runtimeOnlyElementIds.has(element.id) ||
            suppressUnverifiedGeometry || !canvasPresentation.hasCoherentSnapshot ||
            (runtimePresentation && !graphSourceEditingIsCurrent) ||
            !evaluationStateIsCurrentFor(canvasPresentation.renderEvaluationState, compiledDocumentRevision) ||
            !canvasPresentation.renderEvaluation.effectiveVisibleElementIds?.has(element.id) ||
            !canvasPresentation.renderEvaluation.effectiveEnabledElementIds?.has(element.id)) return null;
        if (!cache.has(element.id)) {
          const dependencyCount = runtimePresentation
            ? runtimePresentation.savedDependencyCount
            : mixedPolarCompiled.statements.some(statement => statement.kind === "import") ? undefined : 0;
          if (dependencyCount === undefined) return null;
          cache.set(element.id, mixedPolarDragConstraintFor(
            mixedPolarCompiled, canvasPresentation.renderEvaluation, element,
            runtimePresentation ? runtimePresentation.polarNumericBindings ?? [] : undefined,
            runtimePresentation ? runtimePresentation.mixedPolarInputInvariants ?? [] : undefined
          ));
        }
        return cache.get(element.id);
      };
    }, [canvasModalMode, canvasPresentation.hasCoherentSnapshot, canvasPresentation.renderEvaluation,
      canvasPresentation.renderEvaluationState, compiledDocumentRevision, compilerEditingBlocked, graphFramePinned,
      graphSourceEditingIsCurrent, mixedPolarCompiled, runtimeOnlyElementIds, runtimePresentation, suppressUnverifiedGeometry]);

    const pointOverlapDragSourceProof = useMemo(() => {
      if (canvasModalMode || usableLayerSourceRevision === undefined ||
          suppressUnverifiedGeometry || !canvasPresentation.hasCoherentSnapshot) return undefined;
      const graph = runtimePresentation ? graphSourceEditing : undefined;
      if (runtimePresentation && !graph) return undefined;
      const compiled = graph?.compiled ?? canvasPresentation.compiledDocument;
      if (!compiled || compiled.spans.sourceMap.sourceRevision !== usableLayerSourceRevision) return undefined;
      let proof: ReturnType<typeof geometryDragSourceProofFor> | undefined;
      return (element: CadElement, parameterKeys: readonly string[]) => {
        if (runtimeOnlyElementIds.has(element.id) || draggableTargetReadOnlyIds?.has(element.id)) return false;
        if(element.type==="divisionPoint"||element.type==="lineDivisionPoint")return false; // native station proof owns these targets
        if (element.type === "polarOffsetPoint" && parameterKeys.includes("angleDeg") && parameterKeys.includes("distance")) {
          const mixed = mixedPolarDragFor(element);
          if (mixed !== undefined) return mixed !== null;
        }
        proof ??= geometryDragSourceProofFor(compiled, graph || compiled.moduleMaterialization ? "module" : "root");
        return proof(element, parameterKeys);
      };
    }, [canvasModalMode, canvasPresentation.compiledDocument, canvasPresentation.hasCoherentSnapshot,
      draggableTargetReadOnlyIds, graphSourceEditing, mixedPolarDragFor, runtimeOnlyElementIds, runtimePresentation,
      suppressUnverifiedGeometry, usableLayerSourceRevision]);

    const draggableSourceProof = showCanvasDraggableTargets ? pointOverlapDragSourceProof : undefined;

    const ribbonCommandContext = useMemo(() => ({
      showCanvasPointNames,
      showCanvasGeometryNames,
      showCanvasPoints,
      showCanvasDirectionArrows,
      showCanvasFills,
      showCanvasDraggableTargets,
      canvasGridEnabled: canvasGridSettings.enabled,
      canvasGridSpacingMm: canvasGridSettings.spacingMm,
      canvasGridMajorEvery: canvasGridSettings.majorEvery,
      canvasGridSnapEnabled: canvasGridSettings.snapEnabled,
      canvasGridSnapAvailable: true,
      pickModeActive: effectivePickModeActive,
      canvasModalMode
    }), [canvasGridSettings.enabled, canvasGridSettings.majorEvery, canvasGridSettings.spacingMm, canvasGridSettings.snapEnabled, canvasModalMode, effectivePickModeActive, showCanvasDirectionArrows, showCanvasDraggableTargets, showCanvasFills, showCanvasGeometryNames, showCanvasPointNames, showCanvasPoints]);

    const dispatchSharedCanvasCommand = useCallback((commandId: CommandId) => {
      drawingCanvasRef.current?.finalizeCanvasInteraction();
      const pick = referencePickSession?.draft.status === "active" ? referencePickSession : null;
      const pickElements = referencePickCandidateSnapshot?.terminalRuntime?.elements ?? referencePickCandidateSnapshot?.compiled.document?.elements ?? canvasPresentation.elements;
      const pickEvaluation = pick ? referencePickCanvasEvaluationFor(
        pick, referencePickCandidateSnapshot?.evaluation ?? canvasPresentation.renderEvaluation
      ) : undefined;
      // Filter live layer membership without switching to normal Canvas Fit,
      // which excludes points when the ordinary point display toggle is off.
      const pickFitEvaluation = pickEvaluation && commandId === "fitDrawing"
        ? evaluationWithCanvasPresentationVisibility({
          elements: pickElements, evaluation: pickEvaluation, canvasLayerPresentation: referencePickLayerPresentation
        })
        : pickEvaluation;
      dispatchCommand(commandId, {
        evaluation: pick ? pickFitEvaluation : commandId === "fitDrawing" ? canvasPresentation.renderEvaluation : evaluation,
        ...(commandId === "fitDrawing" ? {
          getCanvasFitDrawingPresentation: () => pick ? ({
            elements: pickElements,
            canvasBackground: canvasTheme.background
          }) : ({
            elements: canvasPresentation.elements,
            canvasBackground: canvasTheme.background,
            includeMirrorPreviews: canvasPresentation.hasCoherentSnapshot && !canvasPresentation.isPinned &&
              evaluationStateIsCurrentFor(canvasPresentation.renderEvaluationState, presentationCompiledDocumentRevision),
            canvasLayerPresentation
          })
        } : {}),
        getCanvasViewportRect: () => canvasFocusRef.current?.getBoundingClientRect() ?? null,
        recordSelectionHistory: true,
        finalizeCanvasInteraction: () => drawingCanvasRef.current?.finalizeCanvasInteraction(),
        focusCanvas: () => canvasFocusRef.current?.focus()
      });
      canvasFocusRef.current?.focus();
    }, [canvasFocusRef, canvasLayerPresentation, canvasPresentation, canvasTheme.background, evaluation, presentationCompiledDocumentRevision, referencePickCandidateSnapshot, referencePickLayerPresentation, referencePickSession]);

    const executeRibbonCommand = useCallback((item: CommandRibbonPresentationActionItem) => {
      const currentUiState = useCadUiStore.getState();
      if (!canvasModalCanvasCommandAllowed(item.commandId, canvasModalMode)) return;
      const definition = vscodeCanvasRibbonCommandFor(item.commandId);
      if (!definition || !definition.isAvailable({
        showCanvasPointNames: currentUiState.showCanvasPointNames,
        showCanvasGeometryNames: currentUiState.showCanvasGeometryNames,
        showCanvasPoints: currentUiState.showCanvasPoints,
        showCanvasDirectionArrows: currentUiState.showCanvasDirectionArrows,
        showCanvasFills: currentUiState.showCanvasFills,
        showCanvasDraggableTargets: currentUiState.showCanvasDraggableTargets,
        canvasGridEnabled: canvasGridSettings.enabled,
        canvasGridSpacingMm: canvasGridSettings.spacingMm,
        canvasGridMajorEvery: canvasGridSettings.majorEvery,
        canvasGridSnapEnabled: canvasGridSettings.snapEnabled,
        canvasGridSnapAvailable: true,
        pickModeActive: canvasModalMode !== null,
        canvasModalMode
      })) return;
      if (definition.sharedCommandId === "toggleCanvasFills" || definition.sharedCommandId === "toggleCanvasDraggableTargets") {
        dispatchCommand(definition.sharedCommandId);
        return;
      }
      drawingCanvasRef.current?.finalizeCanvasInteraction();
      if (definition.hostAction === "toggleCanvasGrid") {
        onToggleCanvasGrid?.();
        return;
      }
      if (definition.hostAction === "configureCanvasGrid") {
        onConfigureCanvasGrid?.();
        return;
      }
      if (definition.hostAction === "toggleCanvasGridSnap") {
        onToggleCanvasGridSnap?.();
        return;
      }
      if (!definition.sharedCommandId) return;
      dispatchSharedCanvasCommand(definition.sharedCommandId);
    }, [canvasGridSettings.enabled, canvasGridSettings.majorEvery, canvasGridSettings.spacingMm, canvasGridSettings.snapEnabled, canvasModalMode, dispatchSharedCanvasCommand, onConfigureCanvasGrid, onToggleCanvasGrid, onToggleCanvasGridSnap]);

    // Mixed polar previews are local overlays. Only release needs the current
    // evaluated constraint; that changing frame must not reset the legacy preview queue.
    const commitMixedPolarDrag = useCallback((action: CanvasPointDragAction) => {
      if (action.commitMode !== "commit" || !action.mixedPolar) return false;
      const state = useCadDocumentStore.getState();
      const before = action.baseElements.find(element => element.id === action.elementId);
      const compiled = mixedPolarCompiled;
      const rejected = { status: "rejected" as const, reason: "invalid-change" as const };
      if (before?.type !== "polarOffsetPoint" || !sameMixedPolarDragConstraint(mixedPolarDragFor(before), action.mixedPolar) ||
          !compiled?.document || !compiled.statementMap || state.sourceText !== sourceText ||
          state.sourceRevision !== sourceMutationRevision ||
          compiled.spans.sourceMap.source !== sourceText.replace(/\r\n/g, "\n") ||
          compiled.statementMap.sourceRevision !== compiled.spans.sourceMap.sourceRevision) return rejected;
      const owner = sourceOwnerForRuntimeElementId({ ...compiled, statementMap: compiled.statementMap }, before.id);
      if (!owner || owner.kind === "moduleInstance" || owner.source?.kind === "dependency-saved") return rejected;
      const projected = projectMixedPolarDrag(action.mixedPolar, action.dx, action.dy);
      if (!projected) return { status: "noop" as const };
      const after = action.mixedPolar.fixed === "angle" ? { ...before, distance: projected.value } :
        { ...before, angleDeg: projected.value };
      const patch = buildModuleOwnerElementPatch({
        sourceText, docText: sourceText, doc: compiled as LastGoodDslDocument,
        diagnostics: [], bindingIssueDiagnostics: []
      }, owner, before, after);
      if (patch.status === "noop") return { status: "noop" as const };
      if (patch.status !== "ready") return rejected;
      return state.commitAuthoritativeSourceSplices({ sourceText, sourceRevision: sourceMutationRevision }, patch.splices);
    }, [mixedPolarCompiled, mixedPolarDragFor, sourceMutationRevision, sourceText]);

    const dispatchGeometryAction = useMemo(
      () => (action: CanvasPointDragAction | CanvasBezierHandleDragAction) => {
        if (compilerEditingBlocked || graphFramePinned || runtimeOnlyElementIds.has(action.elementId) ||
            canvasSelectionContainsReadOnly(useCadUiStore.getState(), action.elementId)) return false;
        if (!("bezierHandleRole" in action) && action.mixedPolar) return false;
        if (action.commitMode === "preview") {
          preparedGraphCommitAuthorityRef.current = currentGraphCommitAuthority
            ? { elementId: action.elementId, authority: currentGraphCommitAuthority }
            : null;
        }
        const commandContext = multiDocumentRuntimePresentation?.sourceEditing
          ? { ...action, commitCanvasSourceElements: commitMultiDocumentSourceElements }
          : action;
        const before = useCadDocumentStore.getState().previewElements;
        const result = dispatchCommand(
          "bezierHandleRole" in action ? "moveBezierHandleByDelta" : "movePointElementByDelta", commandContext
        );
        const after = useCadDocumentStore.getState().previewElements;
        if (action.commitMode === "preview" && after !== before) {
          ownedDragPreviewElementsRef.current = after;
        }
        return result;
      },
      [commitMultiDocumentSourceElements, compilerEditingBlocked, currentGraphCommitAuthority, graphFramePinned, multiDocumentRuntimePresentation, runtimeOnlyElementIds]
    );
    const dragPreviewScheduler = useMemo(
      () => new VscodeDragPreviewScheduler(dispatchGeometryAction),
      [dispatchGeometryAction]
    );
    const cancelHostDragPreview = useCallback(() => {
      dragPreviewScheduler.cancel();
      preparedGraphCommitAuthorityRef.current = null;
      const ownedElements = ownedDragPreviewElementsRef.current;
      ownedDragPreviewElementsRef.current = null;
      const document = useCadDocumentStore.getState();
      if (ownedElements && document.previewElements === ownedElements) document.clearPreviewDocumentChange();
    }, [dragPreviewScheduler]);

    useLayoutEffect(() => useCadUiStore.subscribe((state, previous) => {
      if (canvasSelectionContainsReadOnly(state) && !canvasSelectionContainsReadOnly(previous)) cancelHostDragPreview();
    }), [cancelHostDragPreview]);

    const creationCommandContext = useMemo<CommandContext>(() => ({
      evaluation: commandEvaluation,
      evaluationIsCurrent: evaluationStateIsCurrentFor(
        canvasPresentation.renderEvaluationState,
        compiledDocumentRevision
      ),
      getCanvasViewportRect: () => canvasFocusRef.current?.getBoundingClientRect() ?? null,
      recordSelectionHistory: true,
      finalizeCanvasInteraction: () => drawingCanvasRef.current?.finalizeCanvasInteraction(),
      focusCanvas: () => canvasFocusRef.current?.focus(),
      clearPendingCanvasPointerIntent: () => drawingCanvasRef.current?.clearPendingCanvasPointerIntent(),
      clearSourceEditorFocusReservation: () => drawingCanvasRef.current?.clearEditorFocusReservation(),
      postCanonicalSourceText: postCanvasSourceText
    }), [canvasFocusRef, canvasPresentation.renderEvaluationState, commandEvaluation, compiledDocumentRevision, postCanvasSourceText]);

    useEffect(() => () => {
      dragPreviewScheduler.dispose();
      cancelHostDragPreview();
    }, [cancelHostDragPreview, dragPreviewScheduler]);
    useEffect(() => {
      if (!evaluationState) return;
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) dragPreviewScheduler.observeEvaluationState(evaluationState);
      });
      return () => {
        cancelled = true;
      };
    }, [dragPreviewScheduler, evaluationState]);

    const canRenderReleasedDrag = useCallback((receipt: CanvasDragReleaseReceipt) => {
      if (rejectedGraphPresentation || staleCanvasPresentation || canvasUpdateTerminal || compilerFailureMessage ||
          receipt.documentEpoch !== hostDocumentEpoch || receipt.sourceRevision !== currentSourceRevision ||
          receipt.sourceText !== sourceText) return false;
      if (!postTrackedGeometryRelease) return !suppressUnverifiedGeometry && receipt.operationId === null;
      if (suppressUnverifiedGeometry && !waitingForReleaseHost) return false;
      return releasePresentationAvailable && !releaseTargetIsFormal && !invalidatedReleaseEvaluation &&
        receipt.operationId === canvasDragReleaseHostStatus?.operationId;
    }, [canvasDragReleaseHostStatus?.operationId, canvasUpdateTerminal, compilerFailureMessage,
      currentSourceRevision, hostDocumentEpoch, releasePresentationAvailable, postTrackedGeometryRelease,
      rejectedGraphPresentation, sourceText, staleCanvasPresentation, suppressUnverifiedGeometry, waitingForReleaseHost,
      releaseTargetIsFormal, invalidatedReleaseEvaluation]);

    const formalReleasedPoint = useCallback((receipt: CanvasDragReleaseReceipt, originalId: ElementId) => {
      const release = canvasDragReleaseHostStatus;
      if (!releasePresentationAvailable || !releaseTargetIsFormal || !release ||
          receipt.operationId === null || release.operationId !== receipt.operationId ||
          receipt.documentEpoch !== hostDocumentEpoch || receipt.sourceRevision !== currentSourceRevision ||
          receipt.sourceText !== sourceText || release.target?.elementId !== originalId ||
          formalTargetIndex === undefined || !formalTargetId ||
          evaluation.computedGeometry.get(formalTargetId)?.kind !== "point") return undefined;
      return formalTargetId;
    }, [canvasDragReleaseHostStatus, currentSourceRevision, evaluation, formalTargetId, formalTargetIndex,
      hostDocumentEpoch, releasePresentationAvailable, releaseTargetIsFormal, sourceText]);

    const onDiscardReleasedDrag = useCallback((receipt: CanvasDragReleaseReceipt) => {
      if (receipt.operationId !== null) onDiscardGeometryRelease?.(receipt.operationId);
    }, [onDiscardGeometryRelease]);

    const commitGeometryCommand = useMemo(() => {
      const postRelease = (result: unknown, elementId: ElementId, graphBacked: boolean,
        graphAuthority?: VscodeCanvasGraphCommitAuthority) => {
        const { currentSourceRevision: sourceRevision, sourceText } = useCadDocumentStore.getState();
        const operationId = postTrackedGeometryRelease || graphBacked ? nextSourceCommitOperationIdRef.current-- : undefined;
        const statements = (multiDocumentRuntimePresentation?.sourceEditing?.compiled ?? compiledDocument)?.statementMap;
        const owner = statements?.byElementId.get(elementId);
        const sourceStatementId = owner === undefined
          ? undefined
          : statements?.statementIdByStatementIndex?.get(owner.statementIndex);
        const posted = postCanvasSourceText(sourceText, operationId, graphAuthority, { elementId, sourceStatementId });
        if (posted === false || (postTrackedGeometryRelease && posted !== true)) return result;
        const releaseReceipt: CanvasDragReleaseReceipt = {
          operationId: postTrackedGeometryRelease ? operationId ?? null : null,
          sourceText, sourceRevision, documentEpoch: hostDocumentEpoch
        };
        return { ...(result as { status: "applied" }), releaseReceipt };
      };
      return {
      movePointElementByDelta: (action: Parameters<NonNullable<CanvasHostAdapter["movePointElementByDelta"]>>[0]) => {
        if (compilerEditingBlocked || graphFramePinned || runtimeOnlyElementIds.has(action.elementId) ||
            canvasSelectionContainsReadOnly(useCadUiStore.getState(), action.elementId)) return false;
        const prepared = preparedGraphCommitAuthorityRef.current;
        const graphAuthority = prepared?.elementId === action.elementId
          ? prepared.authority
          : currentGraphCommitAuthority;
        if (prepared?.elementId === action.elementId) preparedGraphCommitAuthorityRef.current = null;
        const graphBacked = graphAuthority !== undefined || Boolean(multiDocumentRuntimePresentation?.sourceEditing);
        const previousCommandError = useCadUiStore.getState().commandErrorMessage;
        const result = measureNativeReleaseWork("dispatch-mutation", () => {
          if (!action.mixedPolar) return dragPreviewScheduler.dispatchCommit(action);
          dragPreviewScheduler.cancel();
          return commitMixedPolarDrag(action);
        });
        if (mutationWasApplied(result)) {
          return postRelease(result, action.elementId, graphBacked, graphAuthority);
        } else if (graphBacked &&
          !(typeof result === "object" && result !== null && "status" in result && result.status === "noop")) {
          const feedbackMessage = mutationFeedbackMessage(result);
          if (feedbackMessage) {
            useCadUiStore.getState().setCommandErrorMessage(feedbackMessage);
          } else if (useCadUiStore.getState().commandErrorMessage === previousCommandError) {
            useCadUiStore.getState().setCommandErrorMessage(
              "The Canvas edit was rejected because the current Source or imported graph changed. No Source edit was committed."
            );
          }
        }
        return result;
      },
      moveBezierHandleByDelta: (action: Parameters<NonNullable<CanvasHostAdapter["moveBezierHandleByDelta"]>>[0]) => {
        if (compilerEditingBlocked || graphFramePinned || runtimeOnlyElementIds.has(action.elementId) ||
            canvasSelectionContainsReadOnly(useCadUiStore.getState(), action.elementId)) return false;
        const prepared = preparedGraphCommitAuthorityRef.current;
        const graphAuthority = prepared?.elementId === action.elementId
          ? prepared.authority
          : currentGraphCommitAuthority;
        if (prepared?.elementId === action.elementId) preparedGraphCommitAuthorityRef.current = null;
        const graphBacked = graphAuthority !== undefined || Boolean(multiDocumentRuntimePresentation?.sourceEditing);
        const previousCommandError = useCadUiStore.getState().commandErrorMessage;
        const result = measureNativeReleaseWork("dispatch-mutation", () => dragPreviewScheduler.dispatchCommit(action));
        if (mutationWasApplied(result)) {
          return postRelease(result, action.elementId, graphBacked, graphAuthority);
        } else if (graphBacked &&
          !(typeof result === "object" && result !== null && "status" in result && result.status === "noop")) {
          const feedbackMessage = mutationFeedbackMessage(result);
          if (feedbackMessage) {
            useCadUiStore.getState().setCommandErrorMessage(feedbackMessage);
          } else if (useCadUiStore.getState().commandErrorMessage === previousCommandError) {
            useCadUiStore.getState().setCommandErrorMessage(
              "The Canvas edit was rejected because the current Source or imported graph changed. No Source edit was committed."
            );
          }
        }
        return result;
      }
      };
    }, [commitMixedPolarDrag, compiledDocument, compilerEditingBlocked, currentGraphCommitAuthority, dragPreviewScheduler, graphFramePinned, hostDocumentEpoch,
      multiDocumentRuntimePresentation, postCanvasSourceText, postTrackedGeometryRelease, runtimeOnlyElementIds]);

    const applyCoordinatePointConversionBasePick = useCallback((action: CanvasPointPickAction) => {
      const currentTarget = useCadUiStore.getState().activePointPickTarget;
      if (!coordinatePointConversionSession || !isCoordinatePointConversionPickTarget(currentTarget)) return false;
      const baseKey = coordinatePointConversionBaseKeyForPick({
        session: coordinatePointConversionSession,
        anchor: action.pickedPointAnchor,
        ...(action.pickedPointSourceReference
          ? { sourceReference: action.pickedPointSourceReference }
          : {})
      });
      const base = baseKey
        ? coordinatePointConversionSession.baseCandidates.find((candidate) => candidate.key === baseKey)
        : null;
      const pickModeSession = useCadUiStore.getState().activePickModeSession;
      if (!base || !pickModeSession || pickModeSession.kind !== "point" || pickModeSession.targetElementId === null ||
        !isCoordinatePointConversionPickTarget({
          elementId: pickModeSession.targetElementId,
          parameterKey: pickModeSession.targetParameterKey
        })) return false;
      const draftEntry = pickModeDraftEntryForOption(
        action.pickedPointCandidateElementId ?? base.sourceElementId,
        {
          kind: "point",
          label: "",
          anchor: action.pickedPointAnchor,
          ...(action.pickedPointSourceReference
            ? { sourceReference: action.pickedPointSourceReference }
            : {})
        }
      );
      useCadUiStore.setState({
        activePickModeSession: activatePickModeDraftEntry(pickModeSession, draftEntry),
        activePickCursor: null
      });
      // A mouse-selected candidate row may own focus and is removed by its
      // caller immediately after applying the draft. Return focus within the
      // current Canvas before that removal, rather than letting it fall to body.
      const viewport = canvasFocusRef.current;
      const owner = viewport?.ownerDocument;
      if (viewport?.isConnected && owner?.hasFocus() && owner.activeElement !== viewport &&
          (owner.activeElement === owner.body || viewport.contains(owner.activeElement))) {
        viewport.focus({ preventScroll: true });
      }
      return true;
    }, [canvasFocusRef, coordinatePointConversionSession]);

    const finishCoordinateConversionPick = useCallback(() => {
      const ui = useCadUiStore.getState();
      if (compilerEditingBlocked || graphFramePinned || !coordinatePointConversionSession ||
          !isCoordinatePointConversionPickTarget(ui.activePointPickTarget)) return false;
      const entry = ui.activePickModeSession?.draft.find(candidate => candidate.kind === "point");
      if (!entry || entry.kind !== "point") return false;
      const baseKey = coordinatePointConversionBaseKeyForPick({
        session: coordinatePointConversionSession,
        anchor: entry.anchor,
        ...(entry.sourceReference ? { sourceReference: entry.sourceReference } : {})
      });
      return baseKey ? confirmCoordinatePointConversion({
        requestId: coordinatePointConversionSession.requestId, baseKey
      }) : false;
    }, [compilerEditingBlocked, confirmCoordinatePointConversion, coordinatePointConversionSession, graphFramePinned]);

    const sourceConversionPickId = coordinatePointConversionCanvasBasePick && coordinatePointConversionSession?.origin === "source"
      ? coordinatePointConversionSession.requestId : null;
    const focusedConversionPickId = useRef<number | null>(null);
    useEffect(() => {
      if (sourceConversionPickId === null || !isCoordinatePointConversionPickTarget(activePointPickTarget)) return;
      const viewport = canvasFocusRef.current;
      const owner = viewport?.ownerDocument;
      const view = owner?.defaultView;
      if (!viewport || !owner || !view) return;
      const isCurrentPick = () => canvasFocusRef.current === viewport && viewport.isConnected &&
        useCadUiStore.getState().activePointPickTarget === activePointPickTarget;
      let blurred = false;
      const focusInitially = () => {
        if (!owner.hasFocus() || focusedConversionPickId.current === sourceConversionPickId || !isCurrentPick()) return;
        viewport.focus({ preventScroll: true });
        if (owner.activeElement === viewport) focusedConversionPickId.current = sourceConversionPickId;
      };
      const onBlur = () => {
        blurred = focusedConversionPickId.current === sourceConversionPickId && isCurrentPick();
      };
      const onFocus = () => {
        const returning = blurred;
        blurred = false;
        if (focusedConversionPickId.current !== sourceConversionPickId) {
          focusInitially();
          return;
        }
        // On a real webview return, restore dropped focus only. An explicit
        // input, ribbon button or other focused element keeps keyboard ownership.
        if (returning && owner.hasFocus() && owner.activeElement === owner.body && isCurrentPick()) {
          viewport.focus({ preventScroll: true });
        }
      };
      focusInitially();
      view.addEventListener("blur", onBlur);
      view.addEventListener("focus", onFocus);
      return () => {
        view.removeEventListener("blur", onBlur);
        view.removeEventListener("focus", onFocus);
      };
    }, [canvasFocusRef, sourceConversionPickId, activePointPickTarget]);

    const conversionDraft = isCoordinatePointConversionPickTarget(activePointPickTarget) && activePickModeSession?.kind === "point"
      ? activePickModeSession.draft.find(entry => entry.kind === "point") : undefined;
    const conversionDraftLabel = conversionDraft?.kind === "point"
      ? sourceReferenceText(conversionDraft.sourceReference ?? null, coordinatePointConversionSession?.stagedAuthoredGeometry) ??
        pointAnchorName(conversionDraft.anchor, canvasPresentation.elements)
      : null;

    const [lockedBezierDrawing, setLockedBezierDrawing] = useState<LockedBezierDrawing | null>(null);
    const [ordinaryNativeDragBusy,setOrdinaryNativeDragBusy]=useState(false);
    useLayoutEffect(()=>{
      onNativeDragBusyChanged?.(ordinaryNativeDragBusy||lockedBezierDrawing!==null);
    },[ordinaryNativeDragBusy,lockedBezierDrawing,onNativeDragBusyChanged]);

    const lockedBezierError = canvasPresentationAdapter.text("canvas.commandError.lockedBezierLength",
      "The handle length could not be changed while preserving its angle. Source was not changed.");
    const relativePathError=canvasPresentationAdapter.text("canvas.commandError.relativePathStation",
      "The point's position on its path could not be changed. Source was not changed.");
    const nativeDragErrorRef=useRef(lockedBezierError);
    const lockedBezierClient = useMemo(() => postLockedBezierStartLength
      ? new LockedBezierStartLengthClient(postLockedBezierStartLength, setLockedBezierDrawing,
          () => useCadUiStore.getState().setCommandErrorMessage(nativeDragErrorRef.current))
      : null, [postLockedBezierStartLength]);
    const lockedBezierFrame = useMemo<LockedBezierFrame | null>(() => {
      if(!lockedBezierClient||graphFramePinned||canvasPresentation.isPinned||!canvasPresentation.hasCoherentSnapshot||compilerEditingBlocked||
        canvasModalMode||suppressUnverifiedGeometry||documentVersion===null)return null;
      if(!runtimePresentation)return localRelativePathStationIds?.size&&localNativeDragFrame?.documentVersion===documentVersion?localNativeDragFrame:null;
      if(!(runtimePresentation.lockedBezierStartLengthIds?.size||runtimePresentation.relativePathStationIds?.size)||!graphSourceEditingIsCurrent||
        canvasReferenceCopyEvaluationRequestId===null||!evaluationStateIsCurrentFor(canvasPresentation.renderEvaluationState,runtimePresentation.graphRevision))return null;
      return { documentVersion, graphRevision:runtimePresentation.graphRevision, sourceRevision:runtimePresentation.rootSourceRevision,
        evaluationRequestId:canvasReferenceCopyEvaluationRequestId };
    }, [lockedBezierClient,runtimePresentation,graphSourceEditingIsCurrent,graphFramePinned,canvasPresentation.isPinned,
      canvasPresentation.hasCoherentSnapshot,canvasPresentation.renderEvaluationState,compilerEditingBlocked,canvasModalMode,
      suppressUnverifiedGeometry,documentVersion,canvasReferenceCopyEvaluationRequestId,localNativeDragFrame,localRelativePathStationIds]);
    useLayoutEffect(() => { lockedBezierClient?.invalidateUnless(lockedBezierFrame,surfaceFeedbackIncarnationId); },
      [lockedBezierClient,lockedBezierFrame,surfaceFeedbackIncarnationId]);
    useEffect(() => () => { lockedBezierClient?.cancel(); }, [lockedBezierClient]);
    const lockedBezierDrawingCurrent = lockedBezierDrawing && lockedBezierFrame &&
      sameLockedBezierFrame(lockedBezierDrawing.frame,lockedBezierFrame) ? lockedBezierDrawing : null;
    const dispatchLockedBezierStartLength = useCallback((action: Parameters<CanvasHostAdapter["moveBezierHandleByDelta"]>[0]) => {
      if (!lockedBezierClient || !lockedBezierFrame || !action.lockedBezierGestureId || action.bezierHandleRole !== "start" ||
          !runtimePresentation?.lockedBezierStartLengthIds?.has(action.elementId) || action.baseEvaluation !== commandEvaluation ||
          canvasSelectionContainsReadOnly(useCadUiStore.getState(),action.elementId)) return { status:"rejected" };
      nativeDragErrorRef.current=lockedBezierError;
      const admitted = lockedBezierClient.request({ incarnationId:surfaceFeedbackIncarnationId,gestureId:action.lockedBezierGestureId,
        frame:lockedBezierFrame,elementId:action.elementId,phase:action.commitMode,dx:action.dx,dy:action.dy });
      if (admitted && useCadUiStore.getState().commandErrorMessage === lockedBezierError) {
        useCadUiStore.getState().setCommandErrorMessage(null);
      }
      return admitted ? { status:"pending" } : { status:"rejected" };
    }, [lockedBezierClient,lockedBezierFrame,runtimePresentation,commandEvaluation,surfaceFeedbackIncarnationId,lockedBezierError]);

    const relativePathStationIds=useMemo(()=>{
      const candidates=runtimePresentation?.relativePathStationIds??localRelativePathStationIds;
      if(!lockedBezierFrame||!nativeDragInput||!candidates?.size)return undefined;
      return new Set([...candidates].filter(id=>!!resolveRelativePathStation(nativeDragInput,commandEvaluation,id)));
    },[lockedBezierFrame,nativeDragInput,runtimePresentation,localRelativePathStationIds,commandEvaluation]);
    const dispatchRelativePathStation=useCallback((action:Parameters<CanvasHostAdapter["movePointElementByDelta"]>[0])=>{
      const motion=action.relativePathMotion;
      if(!lockedBezierClient||!lockedBezierFrame||!motion||
         !relativePathStationIds?.has(action.elementId)||action.baseEvaluation!==commandEvaluation||
         canvasSelectionContainsReadOnly(useCadUiStore.getState(),action.elementId))return {status:"rejected"};
      nativeDragErrorRef.current=relativePathError;
      const admitted=lockedBezierClient.request({incarnationId:surfaceFeedbackIncarnationId,gestureId:motion.gestureId,
        frame:lockedBezierFrame,elementId:action.elementId,phase:action.commitMode,dx:action.dx,dy:action.dy,
        relativePathSamples:motion.samples});
      if(admitted&&useCadUiStore.getState().commandErrorMessage===relativePathError)useCadUiStore.getState().setCommandErrorMessage(null);
      return admitted?{status:"pending"}:{status:"rejected"};
    },[lockedBezierClient,lockedBezierFrame,relativePathStationIds,commandEvaluation,surfaceFeedbackIncarnationId,relativePathError]);

    const identityOwnerPresentation=useMemo(()=>{
      if(!canvasPresentation.hasCoherentSnapshot||canvasPresentation.isPinned||graphFramePinned)return;
      if(multiDocumentRuntimePresentation)return graphSourceEditingIsCurrent
        ?{paths:multiDocumentRuntimePresentation.identityOwnerPaths,captions:multiDocumentRuntimePresentation.identityOwnerCaptions}:undefined;
      const exact=canvasPresentation.compiledDocument;
      const captions=exact?canvasIdentityOwnerCaptionsFor(exact):undefined;
      return captions?{captions,paths:canvasIdentityOwnerPathsFromCaptions(captions)}:undefined;
    },[graphSourceEditingIsCurrent,graphFramePinned,multiDocumentRuntimePresentation,
      canvasPresentation.compiledDocument,canvasPresentation.hasCoherentSnapshot,canvasPresentation.isPinned]);
    const identityOwnerPaths=identityOwnerPresentation?.paths;
    const identityOwnerCaptions=identityOwnerPresentation?.captions;
    const hostAdapter = useMemo<CanvasHostAdapter>(() => ({
      temporaryInstanceRevealFrameIds:immutableGeometryReveal?.kind==="cohort"&&immutableGeometryReveal.instanceFrames
        ?new Set(immutableGeometryReveal.instanceFrames.map(frame=>frame.instanceId)):undefined,
      compiledDocument: canvasPresentation.compiledDocument,
      identityOwnerPaths,
      identityOwnerCaptions,
      elements: canvasPresentation.elements,
      canonicalElements: canvasPresentation.canonicalElements,
      runtimeElementIds: runtimeOnlyElementIds,
      directExternalMirrorNavigationIds: graphSourceEditingIsCurrent && !graphFramePinned && !canvasPresentation.isPinned
        ? multiDocumentRuntimePresentation?.directExternalMirrorNavigationIds : undefined,
      evaluationLimitIndex: canvasPresentation.evaluationLimitIndex,
      compiledDocumentRevision: presentationCompiledDocumentRevision,
      canvasTheme,
      canvasGridSettings,
      canvasModalMode,
      presentation: canvasPresentationAdapter,
      canvasLayerPresentation,
      moduleSemanticContext: canvasPresentation.moduleSemanticContext,
      canvasModuleMaterialization: canvasPresentation.canvasModuleMaterialization,
      selectedElementId,
      selectedElementIds,
      selectionAnchorElementId,
      canvasViewport,
      showCanvasPointNames,
      showCanvasGeometryNames,
      showCanvasPoints,
      showCanvasDirectionArrows,
      showCanvasFills,
      showCanvasDraggableTargets,
      draggableSourceProof,
      mixedPolarDragFor,
      pointOverlapDragSourceProof,
      hideCanvasDraggableTargets: () => useCadUiStore.getState().setShowCanvasDraggableTargets(false),
      spacePrimaryPanEnabled: true,
      renderFixedCanvasChrome: false,
      activePointPickTarget,
      activeNumericReferencePickTarget,
      activeLinePickTarget,
      activePickModeSession,
      canvasContextMenuData: vscodeCanvasContextDataFor(
        "blank",
        selectedElementIds.length > 0,
        undefined,
        false,
        hasCoordinatePointConversionTarget,
        {
          showCanvasPointNames,
          showCanvasGeometryNames,
          showCanvasPoints,
          showCanvasDirectionArrows,
          showCanvasFills,
          showCanvasDraggableTargets,
          canvasGridEnabled: canvasGridSettings.enabled,
          canvasGridSnapEnabled: canvasGridSettings.snapEnabled
        }
      ),
      publishCanvasPointerPosition: postCanvasPointerPosition,
      publishCanvasReferenceCopyReady: postCanvasReferenceCopy ? setReferenceCopyReady : undefined,
      canvasReferenceCopyPopupOpen: Boolean(referenceCopy.popup),
      generatedSelection: generatedHits ? {
        eligible: generatedHits,
        displayNames: generatedDisplayNames,
        highlightedElementId: generatedHighlight,
        highlightedElementIds: generatedHighlights,
        onSelect: (elementId, selectionMode = "replace") => {
          if (graphFramePinned || !canvasModalCanvasOperationAllowed("normal-selection", canvasModalMode) ||
              !useCadUiStore.getState().generatedCanvasSelectionEligibility?.has(elementId)) return;
          selectCanvasElement(elementId, selectionMode, true,
            multiDocumentRuntimePresentation ? canvasPresentation.elements : undefined);
        }
      } : undefined,
      staleReferenceCopy: staleCanvasPresentation && !canvasModalMode ? {
        highlightedElementId: staleCopyHighlight,
        onSelect: selectStaleReference,
        onInspect: examineStaleReferenceHits
      } : undefined,
      publishCanvasContextMenu: ({ kind, pointer, selectionPriorityEligible }) => {
        const viewport = canvasFocusRef.current;
        if (!viewport) return;
        if (staleCanvasPresentation) {
          const available = referenceCopy.available;
          const copy = selectionPriorityEligible && staleCopyHighlight && available?.identity.staleGraph &&
            !referenceCopy.popup && copySelectionIsCurrent(available) ? available : null;
          viewport.dataset.vscodeContext = copy
            ? vscodeCanvasContextDataFor("staleReferenceCopy", false, undefined, false, false, undefined, {
                generation: copy.generation, documentUri: copy.identity.hostDocumentUri, incarnationId: copy.identity.incarnationId
              })
            : vscodeCanvasContextDataFor("blank", false);
          return;
        }
        const currentSelection = useCadUiStore.getState();
        const currentDocument = useCadDocumentStore.getState();
        const containsMirrorPreview = currentSelection.selectedElementIds.some(id =>
          canvasPresentation.renderEvaluation.mirrorCopyPreviews?.has(id));
        const hasCurrentActionableSelection =
          currentSelection.selectionSubject.kind === "elements" &&
          currentSelection.selectedElementIds.length > 0 &&
          currentSelection.selectedElementId !== null &&
          currentSelection.selectedElementIds.includes(currentSelection.selectedElementId) &&
          currentSelection.selectedElementIds.every((elementId) =>
            canvasPresentation.elements.some((element) => element.id === elementId) &&
            currentSelection.canvasSelectionEligibleElementIds?.has(elementId) === true
          );
        const currentPresentationIsActionable =
          !compilerEditingBlocked &&
          !graphFramePinned &&
          !canvasPresentation.isPinned &&
          canvasPresentation.hasCoherentSnapshot &&
          !staleCanvasPresentation &&
          canvasModalCanvasOperationAllowed("normal-selection", canvasModalMode) &&
          evaluationStateIsCurrentFor(
            canvasPresentation.renderEvaluationState,
            presentationCompiledDocumentRevision
          ) &&
          currentDocument.previewElements === null &&
          effectiveElements(currentDocument) === elements &&
          effectiveCompiledDocument(currentDocument) === compiledDocument &&
          currentDocument.sourceText === sourceText &&
          currentDocument.currentSourceRevision === currentSourceRevision &&
          currentDocument.compiledDocumentRevision === compiledDocumentRevision;
        const generatedContext = selectionPriorityEligible && currentPresentationIsActionable &&
          currentSelection.selectionSubject.kind === "generated" && drawingCanvasRef.current?.isCanvasReferenceCopyReady?.()
          ? nativeGeneratedSelectionRef.current ?? undefined : undefined;
        const ordinaryDefinition = selectionPriorityEligible && currentPresentationIsActionable &&
          hasCurrentActionableSelection && currentSelection.selectedElementIds.length === 1 &&
          currentSelectionGeneration && hostRootDocumentId && surfaceFeedbackIncarnationId
          ? { generation: currentSelectionGeneration(), documentUri: hostRootDocumentId, incarnationId: surfaceFeedbackIncarnationId }
          : undefined;
        const multiCopy = !containsMirrorPreview && selectionPriorityEligible && currentPresentationIsActionable &&
          canvasSelectionMemberCount(currentSelection.selectionSubject, currentSelection.selectedElementIds.length) > 1 &&
          currentSelectionGeneration && hostRootDocumentId && surfaceFeedbackIncarnationId
          ? { generation: currentSelectionGeneration(), documentUri: hostRootDocumentId, incarnationId: surfaceFeedbackIncarnationId }
          : undefined;
        const promotesBlankContext = kind === "blank" &&
          selectionPriorityEligible === true &&
          currentPresentationIsActionable &&
          (hasCurrentActionableSelection || Boolean(generatedContext) || Boolean(multiCopy) ||
            Boolean(referenceCopy.available?.identity.generated && copySelectionIsCurrent(referenceCopy.available)));
        const effectiveKind = promotesBlankContext ? "element" : kind;
        // The native menu can open before VS Code publishes the active tab. Carry
        // only the already presented selection, never the active tab or a copy proof.
        const evaluationRequestRevision = canvasPresentation.renderEvaluationState?.evaluationRequestRevision;
        const readOnlyPublicSnapshot=currentSelection.selectionSubject.kind==="elements"&&
          currentSelection.selectedElementIds.length===1&&canvasSelectionContainsReadOnly(currentSelection)&&
          multiDocumentRuntimePresentation?.nestedPublicSnapshotIds?.has(currentSelection.selectedElementIds[0]!);
        const snapshot = selectionPriorityEligible && currentPresentationIsActionable &&
          hasCurrentActionableSelection && !containsMirrorPreview && (!canvasSelectionContainsReadOnly(currentSelection)||readOnlyPublicSnapshot) &&
          evaluationRequestRevision !== undefined && documentVersion !== null &&
          currentSelectionGeneration && hostRootDocumentId && surfaceFeedbackIncarnationId
          ? {
              documentUri: hostRootDocumentId,
              documentVersion,
              incarnationId: surfaceFeedbackIncarnationId,
              generation: currentSelectionGeneration(),
              selectionCount:currentSelection.selectedElementIds.length,
              ...(readOnlyPublicSnapshot?{readOnlyPublic:true as const}:{}),
              compiledDocumentRevision: presentationCompiledDocumentRevision,
              evaluationRequestRevision
            }
          : undefined;
        const canSelectInstance = !graphFramePinned && effectiveKind === "element" && resolveOwningModuleInstanceId({
          selectedElementId: currentSelection.selectedElementId,
          elements: canvasPresentation.elements,
          moduleMaterialization: multiDocumentRuntimePresentation?.moduleMaterialization ??
            canvasPresentation.moduleSemanticContext.moduleMaterialization
        }) !== null;
        viewport.dataset.vscodeContext = vscodeCanvasContextDataFor(
          effectiveKind,
          currentSelection.selectedElementIds.length > 0,
          effectiveKind === "blank" ? pointer : undefined,
          canSelectInstance,
          hasCoordinatePointConversionTarget,
          {
            showCanvasPointNames: currentSelection.showCanvasPointNames,
            showCanvasGeometryNames: currentSelection.showCanvasGeometryNames,
            showCanvasPoints: currentSelection.showCanvasPoints,
            showCanvasDirectionArrows: currentSelection.showCanvasDirectionArrows,
            showCanvasFills: currentSelection.showCanvasFills,
            showCanvasDraggableTargets: currentSelection.showCanvasDraggableTargets,
            canvasGridEnabled: canvasGridSettings.enabled,
            canvasGridSnapEnabled: canvasGridSettings.snapEnabled
          },
          !containsMirrorPreview && selectionPriorityEligible && currentPresentationIsActionable && referenceCopy.available && !referenceCopy.popup &&
            copySelectionIsCurrent(referenceCopy.available)
            ? { generation: referenceCopy.available.generation, documentUri: referenceCopy.available.identity.hostDocumentUri, incarnationId: referenceCopy.available.identity.incarnationId }
            : undefined,
          generatedContext,
          multiCopy,
          ordinaryDefinition,
          containsMirrorPreview,
          snapshot,
          {available:canSelectBelongingRange?.()===true,selected:currentSelection.selectionSubject.kind==="range"}
        );
      },
      flushSourceEditorOnCanvasPointerDown: () => "clean",
      setCommandErrorMessage: (message) => useCadUiStore.getState().setCommandErrorMessage(message),
      focusSourceEditor: () => undefined,
      getCurrentCanonicalDocument: () => {
        const state = useCadDocumentStore.getState();
        const graph = multiDocumentRuntimePresentation;
        const sourceEditing = graph?.sourceEditing;
        if (
          graph && sourceEditing &&
          sourceEditing.sourceText.replace(/\r\n/g, "\n") === state.sourceText.replace(/\r\n/g, "\n") &&
          sourceEditing.sourceRevision === graph.rootSourceRevision &&
          sourceEditing.compiled.spans.sourceMap.source === sourceEditing.sourceText &&
          sourceEditing.compiled.spans.sourceMap.sourceRevision === sourceEditing.sourceRevision &&
          sourceEditing.compiled.statementMap.sourceRevision === sourceEditing.sourceRevision
        ) {
          return {
            elements: graph.elements,
            sourceRevision: sourceEditing.sourceRevision,
            sourceReset: state.sourceUpdate.kind === "reset",
            compiledDocumentRevision: graph.graphRevision,
            sourceText: state.sourceText,
            docText: sourceEditing.sourceText
          };
        }
        return {
          elements: state.elements,
          sourceRevision: state.sourceRevision,
          sourceReset: state.sourceUpdate.kind === "reset",
          compiledDocumentRevision: state.compiledDocumentRevision,
          sourceText: state.sourceText,
          docText: state.docText
        };
      },
      panCanvasViewport: (dx, dy) => useCadUiStore.getState().panCanvasViewport(dx, dy),
      zoomCanvasViewportAt: (zoomFactor, anchor) => useCadUiStore.getState().zoomCanvasViewportAt(zoomFactor, anchor),
      selectElement: (elementId, selectionMode, recordHistory) => {
        if (graphFramePinned || !canvasModalCanvasOperationAllowed("normal-selection", canvasModalMode)) {
          return false;
        }
        const subject = useCadUiStore.getState().selectionSubject;
        if (multiDocumentRuntimePresentation || subject.kind === "canvas" || subject.kind === "generated") {
          return selectCanvasElement(elementId, selectionMode,
            recordHistory ?? !multiDocumentRuntimePresentation,
            multiDocumentRuntimePresentation ? canvasPresentation.elements : undefined);
        }
        return dispatchCommand("selectElement", {
          elementId,
          selectionMode,
          recordSelectionHistory: recordHistory ?? true
        });
      },
      getCanvasSelectionSnapshot: () => canvasSelectionSnapshot(),
      selectionSessionScope: JSON.stringify([hostRootDocumentId, hostDocumentEpoch, surfaceFeedbackIncarnationId]),
      publishOverlapFocusWatch: (menuToken, active) => {
        if (documentVersion !== null && surfaceFeedbackIncarnationId) {
          vscodeWebviewApi()?.postMessage({
            type: "canvasOverlapFocusWatch", documentVersion, incarnationId: surfaceFeedbackIncarnationId,
            menuToken, active
          });
        }
      },
      cancelCanvasSelectionSession: (previousSelection, currentEligibleIds) =>
        cancelCanvasSelectionSession(previousSelection, canvasPresentation.elements, currentEligibleIds),
      previewCanvasSelection: (previousSelection, elementId, selectionMode) =>
        compilerEditingBlocked || graphFramePinned || !canvasModalCanvasOperationAllowed("normal-selection", canvasModalMode)
          ? false
          : multiDocumentRuntimePresentation
          ? previewCanvasSelection(previousSelection, elementId, selectionMode, canvasPresentation.elements)
          : previewCanvasSelection(previousSelection, elementId, selectionMode),
      finalizeCanvasSelectionSession: (previousSelection) =>
        canvasModalCanvasOperationAllowed("normal-selection", canvasModalMode)
          ? finalizeCanvasSelectionSession(previousSelection)
          : false,
      commitCanvasRectangleSelection: (memberIds, mode) =>
        compilerEditingBlocked || graphFramePinned || !canvasModalCanvasOperationAllowed("rectangle-selection", canvasModalMode)
          ? false
          : multiDocumentRuntimePresentation
          ? commitCanvasRectangleSelection(memberIds, mode, true, canvasPresentation.elements)
          : commitCanvasRectangleSelection(memberIds, mode, true),
      clearCanvasSelection: () => canvasModalCanvasOperationAllowed("clear-selection", canvasModalMode)
        ? dispatchCommand("clearCanvasSelection", { recordSelectionHistory: true })
        : false,
      movePointElementByDelta: (action) => action.relativePathMotion?dispatchRelativePathStation(action):
        action.baseElements.some(element=>element.id===action.elementId&&(element.type==="divisionPoint"||element.type==="lineDivisionPoint"))?{status:"rejected"}:
        action.commitMode === "preview"
        ? compilerEditingBlocked || graphFramePinned || !canvasModalCanvasOperationAllowed("point-drag", canvasModalMode)
          ? false
          : runtimeOnlyElementIds.has(action.elementId) ? false : dragPreviewScheduler.dispatchPreview(action, evaluationState)
        : !compilerEditingBlocked && !graphFramePinned && canvasModalCanvasOperationAllowed("point-drag", canvasModalMode)
          ? commitGeometryCommand.movePointElementByDelta(action)
          : false,
      lockedBezierStartLengthIds: lockedBezierFrame ? runtimePresentation?.lockedBezierStartLengthIds : undefined,
      relativePathStationIds:lockedBezierFrame?relativePathStationIds:undefined,
      cancelLockedBezierStartLength: (gestureId) => lockedBezierClient?.cancel(gestureId) ?? false,
      moveBezierHandleByDelta: (action) => action.lockedBezierGestureId ? dispatchLockedBezierStartLength(action) : action.commitMode === "preview"
        ? compilerEditingBlocked || graphFramePinned || !canvasModalCanvasOperationAllowed("bezier-drag", canvasModalMode)
          ? false
          : runtimeOnlyElementIds.has(action.elementId) ? false : dragPreviewScheduler.dispatchPreview(action, evaluationState)
        : !compilerEditingBlocked && !graphFramePinned && canvasModalCanvasOperationAllowed("bezier-drag", canvasModalMode)
          ? commitGeometryCommand.moveBezierHandleByDelta(action)
          : false,
      applyPickedNumericReference: (numericReferenceExpression, candidateElementId) => compilerEditingBlocked || graphFramePinned ? false : dispatchCommand("applyPickedNumericReference", {
        ...creationCommandContext,
        numericReferenceExpression,
        ...(candidateElementId ? { numericReferenceCandidateElementId: candidateElementId } : {})
      }),
      applyNumericExpressionReference: (action) => compilerEditingBlocked || graphFramePinned ? false : dispatchCommand("applyNumericExpressionReference", action),
      applyPickedLine: (action) => compilerEditingBlocked || graphFramePinned ? false : dispatchCommand("applyPickedLine", {
        ...creationCommandContext,
        ...action
      }),
      applyPickedPoint: (action) => {
        if (compilerEditingBlocked || graphFramePinned) return false;
        const currentTarget = useCadUiStore.getState().activePointPickTarget;
        if (coordinatePointConversionSession && isCoordinatePointConversionPickTarget(currentTarget)) {
          applyCoordinatePointConversionBasePick(action);
          return;
        }
        return dispatchCommand("applyPickedPoint", {
          ...creationCommandContext,
          ...action
        });
      },
      dispatchCanvasPickCommand: (commandId, pointPickAction, pickCandidateAuthority) => {
        if (compilerEditingBlocked || graphFramePinned) return false;
        const currentTarget = useCadUiStore.getState().activePointPickTarget;
        const coordinatePointConversionCanvasBasePick = coordinatePointConversionSession &&
          isCoordinatePointConversionPickTarget(currentTarget);
        if (coordinatePointConversionCanvasBasePick && commandId === "applySelectedPickCandidate" && pointPickAction) {
          return applyCoordinatePointConversionBasePick(pointPickAction);
        }
        if (coordinatePointConversionCanvasBasePick && commandId === "finishPickMode") {
          return finishCoordinateConversionPick();
        }
        const commandContext = pickCandidateAuthority
          ? { ...creationCommandContext, pickCandidateAuthority }
          : creationCommandContext;
        return dispatchCommand(commandId, commandContext);
      },
      conversionPointPickRequestId: coordinatePointConversionCanvasBasePick &&
        isCoordinatePointConversionPickTarget(activePointPickTarget) ? coordinatePointConversionSession?.requestId : undefined,
      filterPointPickCandidates: coordinatePointConversionSession &&
        isCoordinatePointConversionPickTarget(activePointPickTarget)
        ? (candidates) => candidates
            .map((candidate) => ({
              ...candidate,
              options: candidate.options.filter((option) => option.kind === "point" &&
                coordinatePointConversionBaseKeyForPick({
                  session: coordinatePointConversionSession,
                  anchor: option.anchor,
                  ...(option.sourceReference ? { sourceReference: option.sourceReference } : {})
                }) !== null)
            }))
            .filter((candidate) => candidate.options.length > 0)
        : undefined,
      cancelCanvasPickOperation: coordinatePointConversionSession ? cancelCoordinatePointConversion : undefined,
      createCoordinatePointAtPointer: compilerEditingBlocked || graphFramePinned ? undefined : postCoordinatePointCreationClick,
      finishCoordinatePointCreation: onFinishCoordinatePointCreation,
      toggleCanvasPointNames: () => dispatchCommand("toggleCanvasPointNames"),
      toggleCanvasGeometryNames: () => dispatchCommand("toggleCanvasGeometryNames"),
      toggleCanvasDirectionArrows: () => dispatchCommand("toggleCanvasDirectionArrows"),
      toggleCanvasFills: () => dispatchCommand("toggleCanvasFills"),
      toggleCanvasPoints: () => dispatchCommand("toggleCanvasPoints"),
      resolveImageSourceUrl: graphFramePinned
        ? (sourcePath) => canvasImageSourceUrl(sourcePath, EMPTY_IMAGE_RESOURCES)
        : canvasPresentation.resolveImageSourceUrl ?? resolveImageSourceUrl,
      renderCanvasModeChrome: () => canvasModalMode === "coordinate-point-creation" ? (
        <CanvasModeStatus model={{
          title: "COORDINATE POINTS",
          instruction: canvasPresentationAdapter.text(
            "canvas.coordinatePointCreation.instruction",
            "Click the Canvas to create coordinate points"
          ),
          finishLabel: canvasPresentationAdapter.text(
            "canvas.coordinatePointCreation.finish",
            "Finish"
          ),
          finishHint: canvasPresentationAdapter.text(
            "canvas.coordinatePointCreation.finishHint",
            "Press Enter to finish"
          ),
          onFinish: onFinishCoordinatePointCreation ?? (() => undefined)
        }} />
      ) : retarget.session ? (
        <CanvasModeStatus model={{
          title: "PICK MODE",
          targetLabel: canvasPresentationAdapter.text("canvas.retarget.target", "Replace Geometry References"),
          instruction: canvasPresentationAdapter.text("canvas.retarget.instruction", "Select replacement geometry on Canvas"),
          currentSelection: retarget.session.draft.draftReferences[0]?.base ?? null,
          finishLabel: canvasPresentationAdapter.text("canvas.retarget.finish", "Replace references"),
          finishHint: canvasPresentationAdapter.text("canvas.retarget.finishHint", "Press Enter to replace references"),
          finishDisabled: retarget.session.draft.draftReferences.length !== 1,
          onFinish: retarget.confirm
        }} />
      ) : referencePickSession && referencePickPresentationContext &&
        referencePickSession.draft.status === "active" ? (
        <VSCodeReferencePickModeStatus
          session={referencePickSession}
          context={referencePickPresentationContext}
          candidatePreview={referencePickCandidatePreview}
          documentVersion={documentVersion}
          onFinish={confirmReferencePick}
          onCancel={cancelReferencePick}
          onMoveDraftEntry={moveReferencePickDraftEntry}
          onRemoveDraftEntry={removeReferencePickDraftEntry}
        />
      ) : coordinatePointConversionSession && isCoordinatePointConversionPickTarget(activePointPickTarget) ? (
        <PickModeStatusView model={{
          targetLabel: activePickModeSession?.targetDisplayLabel ?? "__coordinate-point-conversion__ / base",
          instruction: "Canvasから点を選択",
          currentSelection: conversionDraftLabel,
          finishDisabled: !conversionDraftLabel,
          onFinish: finishCoordinateConversionPick
        }} />
      ) : matchingPickModeSessionForTargets(activePickModeSession, {
        point: activePointPickTarget,
        numericReference: activeNumericReferencePickTarget,
        line: activeLinePickTarget
      }) ? <PickModeStatus /> : null,
      renderHostDrawingOverlay: referenceCopy.popup ? (viewportSize, layout = { canvasModeChromeHeight: 0 }) => (
        <VSCodeCanvasReferenceCopyPopup
          key={referenceCopy.popup!.id}
          viewportSize={viewportSize}
          visibleTopInset={layout.canvasModeChromeHeight}
          selectionAnchor={layout.referenceCopyAnchorFor?.(referenceCopy.popup!.proof.presentationElementId ?? referenceCopy.popup!.proof.identity.runtimeElementId)}
          focusRef={canvasFocusRef}
          restoreFocus={restoreReferenceCopyFocus}
          elementId={referenceCopy.popup!.proof.presentationElementId ?? referenceCopy.popup!.proof.identity.runtimeElementId}
          leaves={referenceCopy.popup!.proof.leaves}
          batchPreview={referenceCopy.popup!.batchPresentation?.kind === "preview" ? referenceCopy.popup!.batchPresentation : undefined}
          label={document.documentElement.lang.startsWith("ja") ? "参照をコピー" : "Copy Reference"}
          onChoose={referenceCopy.choose}
          onCancel={referenceCopy.cancel}
        />
      ) : overlayPickSession ? (viewportSize, layout = { canvasModeChromeHeight: 0 }) => (
        <VSCodeReferencePickOverlay
          canvasFocusRef={canvasFocusRef}
          viewportSize={viewportSize}
          visibleTopInset={layout.canvasModeChromeHeight}
          canvasViewport={canvasViewport}
          canvasTheme={canvasTheme}
          elements={referencePickCandidateSnapshot?.terminalRuntime?.elements ?? referencePickCandidateSnapshot?.compiled.document?.elements ?? canvasPresentation.elements}
          evaluation={referencePickCandidateSnapshot?.evaluation ?? canvasPresentation.renderEvaluation}
          canvasLayerPresentation={referencePickLayerPresentation}
          paintedFillHit={pickFillDrawIsCurrent || retarget.session ? layout.paintedFillHit : undefined}
          session={overlayPickSession}
          rankPointHits={referencePickSession ? rankReferencePickPointHits : undefined}
          showCanvasGeometryNames={showCanvasGeometryNames}
          onCandidatePreview={referencePickSession ? setReferencePickCandidatePreview : undefined}
          onHover={retarget.session ? retarget.setHover : setReferencePickHover}
          onSelect={retarget.session ? retarget.select : selectReferencePick}
          onSelectNumericProperty={retarget.session ? undefined : selectReferencePickNumericProperty}
          onConfirm={retarget.session ? retarget.confirm : confirmReferencePick}
          onCancel={retarget.session ? retarget.cancel : dismissReferencePickByEscape}
          presentation={canvasPresentationAdapter}
        />
      ) : undefined,
      renderHostOverlay: (viewportSize, layout = { canvasModeChromeHeight: 0 }) => (
        <>
          {rangeBounds&&selectedRange?<svg aria-hidden="true" data-belonging-range-selection="true"
            style={{position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none"}}>
            <CanvasContainerFrame frame={{name:selectedRange.displayName,...containerScreenFrame(rangeBounds,viewportSize,canvasViewport)}}
              identity={{kind:"range",key:selectedRange.key,containerKind:selectedRange.declaration.kind}}/>
          </svg>:null}
          {seamHighlight && hasCurrentCanvasLayerViewFrame(seamHighlight.frame) &&
            <SeamHighlightOverlay traces={seamHighlight.traces} size={viewportSize} viewport={canvasViewport} />}
          {immutableGeometryReveal && (immutableGeometryReveal.kind!=="logical-container"||immutableGeometryReveal.shapes.length) ?
            <ImmutableGeometryRevealOverlay shape={immutableGeometryReveal.kind==="logical-container"?{kind:"cohort",shapes:immutableGeometryReveal.shapes}:immutableGeometryReveal}
              size={viewportSize} viewport={canvasViewport} theme={canvasTheme} showPointNames={showCanvasPointNames}
              showGeometryNames={showCanvasGeometryNames} labelFontFamily={layout.labelFontFamily} labelFontReady={layout.labelFontReady} /> : null}
          {immutableGeometryReveal?.kind==="logical-container" ? <svg aria-hidden="true" data-logical-container-reveal="true"
            style={{position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none"}}>
            {immutableGeometryReveal.frames.map(frame=><CanvasContainerFrame key={frame.ownerId??frame.statementId}
              frame={{name:frame.name,...containerScreenFrame(frame.bounds,viewportSize,canvasViewport)}}
              identity={{kind:"reveal",statementId:frame.statementId,containerKind:frame.containerKind,ownerId:frame.ownerId}} />)}
          </svg>:null}
          {immutableGeometryReveal?.kind==="cohort"&&immutableGeometryReveal.instanceFrames?.length ? <svg
            aria-hidden="true" data-temporary-instance-reveal="true"
            style={{position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none"}}>
            {immutableGeometryReveal.instanceFrames.map(frame=><CanvasContainerFrame key={frame.instanceId}
              frame={{name:frame.name,...containerScreenFrame(frame.bounds,viewportSize,canvasViewport)}}
              identity={{kind:"temporary-instance",instanceId:frame.instanceId}} />)}
          </svg>:null}
          {staleCopyStatus ? (
            <div aria-hidden="true" data-stale-reference-copy-indicator="true" style={{
              position: "absolute", inset: 0, pointerEvents: "none",
              boxShadow: `inset 0 0 0 5px ${staleCopyStatus.edge}`
            }} />
          ) : null}
          {staleCopyChoices && staleCopyFrame ? (
            <CanvasOverlapCandidateMenu
              anchor={staleCopyChoices.anchor}
              candidates={staleCopyChoiceRows}
              activeIndex={staleCopyChoices.activeIndex}
              viewportSize={viewportSize}
              visibleTopInset={layout.canvasModeChromeHeight}
              className="canvas-overlap-candidate-menu--stale-reference"
              idPrefix="stale-reference-copy-candidate"
              ariaLabel={canvasPresentationAdapter.text("canvas.staleReferenceCopy.candidates",
                document.documentElement.lang.startsWith("ja") ? "コピーする図形を選択" : "Choose geometry to copy")}
              autoFocus
              onFocusViewport={() => {}}
              onActivate={activateStaleCopyChoice}
              onOptionPreview={(index, input, active) => {
                if (input !== "focus" || !active || !staleChoiceMenuLive.current) return;
                staleChoiceIndex.current = index;
                setStaleCopyChoices(current => current ? { ...current, activeIndex: index } : null);
              }}
              onKeyDown={event => {
                if (!["ArrowUp", "ArrowDown", "Enter", "Escape"].includes(event.key)) return;
                event.preventDefault();
                event.stopPropagation();
                const focusedOption = event.target instanceof Element ? event.target.closest('[role="option"]') : null;
                const focusedIndex = focusedOption && event.currentTarget.contains(focusedOption)
                  ? staleCopyChoices.ids.findIndex(id => focusedOption.id === `stale-reference-copy-candidate-${id}`) : -1;
                const currentIndex = focusedIndex >= 0 ? focusedIndex : staleChoiceIndex.current;
                if (event.key === "Escape") {
                  selectStaleReference(null);
                  canvasFocusRef.current?.focus({ preventScroll: true });
                } else if (event.key === "Enter") {
                  activateStaleCopyChoice(currentIndex);
                } else {
                  const offset = event.key === "ArrowUp" ? -1 : 1;
                  const count = staleCopyChoices.ids.length;
                  const activeIndex = (currentIndex + offset + count) % count;
                  if (focusedOption) event.currentTarget.focus({ preventScroll: true });
                  staleChoiceIndex.current = activeIndex;
                  setStaleCopyChoices(current => current ? { ...current, activeIndex } : null);
                }
              }}
            />
          ) : null}
          {staleCopyStatus || staleCopyHighlight || staleCopyRefused ? (
            <div role="status" data-stale-reference-copy-selection={staleCopyHighlight ?? undefined}
              data-stale-reference-copy-refused={staleCopyRefused ? true : undefined} style={{
              position: "absolute", bottom: 8, left: "50%", transform: "translateX(-50%)",
              boxSizing: "border-box", width: "max-content", maxWidth: "calc(100% - 24px)",
              padding: "8px 14px", borderRadius: 4, fontWeight: 600, textAlign: "center", pointerEvents: "none", zIndex: 2,
              background: staleCopyStatus?.edge ?? "var(--vscode-editor-background, Canvas)",
              color: staleCopyStatus?.text ?? "var(--vscode-editor-foreground, CanvasText)"
            }}>
              {staleCopyRefused
                ? canvasPresentationAdapter.text("canvas.staleReferenceCopy.refused", document.documentElement.lang.startsWith("ja")
                  ? "この図形の参照は確認できません。別の図形を選ぶか、Sourceで修正してください。"
                  : "No proven reference for this geometry. Choose another drawable or edit the Source manually.")
                : canvasPresentationAdapter.text("canvas.staleReferenceCopy.unverified", document.documentElement.lang.startsWith("ja")
                  ? "参照コピー専用・旧フレームの参照（未検証）"
                  : "Copy only · Unverified reference from the last valid frame")}
            </div>
          ) : null}
          <CanvasLayerPanel
            layers={canvasLayerPresentation.layers}
            namedGroups={canvasLayerPresentation.namedGroups}
            hiddenLayerIds={postLayerViewUpdate ? canvasLayerPresentation.hiddenLayerIds : hiddenCanvasLayerIds}
            sourceEdits={Boolean(postLayerViewUpdate)}
            sourceEditsDisabled={layerViewSourceRevision === undefined}
            viewOnly={Boolean(postLayerViewUpdate)}
            onToggle={(id) => {
              if (!postLayerViewUpdate) {
                useCadUiStore.getState().toggleCanvasLayerVisibility(id);
                return;
              }
              const row = canvasLayerPresentation.layers.find(layer => layer.id === id);
              if (row?.sourceTarget && typeof row.viewVisible === "boolean") changeLayerView([row], !row.viewVisible);
            }}
            onNamedToggle={name => {
              const group = canvasLayerPresentation.namedGroups?.find(group => group.name === name);
              if (group?.editableName) changeLayerView(group.rows, group.state !== "on");
            }}
            onNamedReset={name => {
              const group = canvasLayerPresentation.namedGroups?.find(group => group.name === name);
              if (group) changeLayerView(group.rows);
            }}
            onLayerDefinition={postLayerDeclarationDefinition && usableLayerSourceRevision !== undefined ? (target) => {
              if ("rows" in target) {
                postLayerDeclarationDefinition({ kind: "group", name: target.name }, usableLayerSourceRevision, usableLayerGraphRevision);
              } else if (target.definition) {
                postLayerDeclarationDefinition({ kind: "row", name: target.name, ...target.definition.nameRange,
                  ...(usableLayerGraphRevision !== undefined ? { rowId: target.id } : {})
                }, usableLayerSourceRevision, usableLayerGraphRevision);
              }
            } : undefined}
            onGroupDefinition={sourceMatchesLastGoodDocument ? (bindingId) => {
              const revision = canvasPresentation.compiledDocument?.spans.sourceMap.sourceRevision;
              if (revision !== undefined && !compilerEditingBlocked && !canvasPresentation.isPinned && sourceMatchesLastGoodDocument) {
                const graphRevision = multiDocumentRuntimePresentation?.graphRevision;
                const localWitness = graphRevision === undefined
                  ? canvasLayerPresentation.layers.map((row): VscodeCanvasLocalLayerBindingWitness | undefined => {
                    const { sourceGroup, sourceTarget, sourceControl } = row;
                    if (!sourceGroup || sourceGroup.bindingId !== bindingId || sourceGroup.sourceOffset === undefined ||
                        sourceControl?.kind !== "binding") return undefined;
                    const terminalOffset = sourceGroup.sourceOffset;
                    if (sourceTarget?.kind === "default") return { kind: "default", terminalOffset };
                    if (sourceTarget?.kind !== "declaration" || !sourceTarget.sourceNameRange) return undefined;
                    return { kind: "declaration", ...sourceTarget.sourceNameRange, terminalOffset };
                  }).find(witness => witness !== undefined)
                  : undefined;
                postLayerBindingDefinition?.(bindingId, revision, graphRevision, localWitness);
              }
            } : undefined}
            onResetToModuleDefault={(id) => {
              const row = canvasLayerPresentation.layers.find(layer => layer.id === id);
              if (row) changeLayerView([row]);
            }}
            onMouseToggleComplete={(control) => {
              const viewport = canvasFocusRef.current;
              if (viewport?.isConnected && viewport.contains(control) &&
                  viewport.ownerDocument.activeElement === control && viewport.ownerDocument.hasFocus()) {
                viewport.focus({ preventScroll: true });
              }
            }}
            topInset={layout.canvasModeChromeHeight}
          />
          {coordinatePointConversionSession && !coordinatePointConversionCanvasBasePick ? (
            <CommandLineBar
              coordinatePointConversion={{
                session: coordinatePointConversionSession,
                onQuery: setCoordinatePointConversionQuery,
                onSelectBase: selectCoordinatePointConversionBase,
                onStartPick: startCoordinatePointConversionPick,
                onConfirm: confirmCoordinatePointConversion,
                onCancel: cancelCoordinatePointConversion
              }}
              presentation={canvasPresentationAdapter}
            />
          ) : null}
          <VSCodeCanvasRibbonOverlay
            canvasFocusRef={canvasFocusRef}
            canvasViewport={canvasViewport}
            canvasRibbonPositions={canvasRibbonPositions}
            viewportSize={viewportSize}
            canvasModeChromeHeight={layout.canvasModeChromeHeight}
            ribbonCommandContext={ribbonCommandContext}
            presentation={canvasPresentationAdapter}
            onCommand={executeRibbonCommand}
            onPositionCommit={onCanvasRibbonPositionCommit}
          />
        </>
      )
    }), [
      resolveImageSourceUrl,
      graphFramePinned,
      compiledDocument,
      compiledDocumentRevision,
      currentSourceRevision,
      elements,
      sourceText,
      staleCanvasPresentation,
      activeLinePickTarget,
      activeNumericReferencePickTarget,
      activePointPickTarget,
      activePickModeSession,
      canvasPresentation,
      canvasPresentationAdapter,
      canvasLayerPresentation,
      canvasViewport,
      canvasModalMode,
      commitGeometryCommand,
      compilerEditingBlocked,
      canvasTheme, staleCopyStatus, immutableGeometryReveal, seamHighlight, hasCurrentCanvasLayerViewFrame,
      canvasGridSettings,
      dragPreviewScheduler,
      lockedBezierClient, lockedBezierFrame, dispatchLockedBezierStartLength, dispatchRelativePathStation, relativePathStationIds, runtimePresentation,
      evaluationState,
      onFinishCoordinatePointCreation,
      postCoordinatePointCreationClick,
      multiDocumentRuntimePresentation,
      presentationCompiledDocumentRevision,
      graphSourceEditingIsCurrent,
      runtimeOnlyElementIds,
      selectedElementId,
      selectedElementIds,
      selectionAnchorElementId,
      showCanvasPointNames,
      showCanvasGeometryNames,
      showCanvasPoints,
      showCanvasDirectionArrows,
      showCanvasDraggableTargets,
      draggableSourceProof,
      mixedPolarDragFor,
      pointOverlapDragSourceProof,
      showCanvasFills,
      hiddenCanvasLayerIds,
      postLayerViewUpdate,
      changeLayerView,
      layerViewSourceRevision,
      usableLayerSourceRevision,
      usableLayerGraphRevision,
      postLayerBindingDefinition,
      postLayerDeclarationDefinition,
      sourceMatchesLastGoodDocument,
      executeRibbonCommand,
      onCanvasRibbonPositionCommit,
      canvasRibbonPositions,
      ribbonCommandContext,
      canvasFocusRef,
      creationCommandContext,
      referencePickPresentationContext,
      referencePickCandidatePreview,
      referencePickSession,
      overlayPickSession, retarget,
      rankReferencePickPointHits,
      setReferencePickHover,
      referencePickCandidateSnapshot,
      pickFillDrawIsCurrent,
      referencePickLayerPresentation,
      selectReferencePick,
      selectReferencePickNumericProperty,
      moveReferencePickDraftEntry,
      removeReferencePickDraftEntry,
      confirmReferencePick,
      cancelReferencePick,
      dismissReferencePickByEscape,
      postCanvasPointerPosition,
      postCanvasReferenceCopy,
      hostRootDocumentId,
      hostDocumentEpoch,
      surfaceFeedbackIncarnationId,
      documentVersion,
      referenceCopy.available,
      referenceCopy.popup,
      referenceCopy.choose,
      referenceCopy.cancel,
      generatedHits,
      generatedDisplayNames,
      identityOwnerPaths,
      identityOwnerCaptions,
      generatedHighlight,
      generatedHighlights,
      selectedRange,
      rangeBounds,
      currentSelectionGeneration,
      canSelectBelongingRange,
      staleCopyHighlight,
      staleCopyRefused,
      selectStaleReference, examineStaleReferenceHits, staleCopyChoices, staleCopyChoiceRows, activateStaleCopyChoice, staleCopyFrame,
      copySelectionIsCurrent,
      restoreReferenceCopyFocus,
      coordinatePointConversionSession,
      applyCoordinatePointConversionBasePick,
      coordinatePointConversionCanvasBasePick,
      setCoordinatePointConversionQuery,
      selectCoordinatePointConversionBase,
      startCoordinatePointConversionPick,
      confirmCoordinatePointConversion,
      cancelCoordinatePointConversion,
      finishCoordinateConversionPick,
      conversionDraftLabel,
      hasCoordinatePointConversionTarget
    ]);

    useImperativeHandle(ref, () => ({
      clearPendingCanvasPointerIntent: () => drawingCanvasRef.current?.clearPendingCanvasPointerIntent(),
      clearEditorFocusReservation: () => drawingCanvasRef.current?.clearEditorFocusReservation(),
      finalizeCanvasInteraction: () => drawingCanvasRef.current?.finalizeCanvasInteraction(),
      hasUnsettledNativeEdit: () => Boolean(drawingCanvasRef.current?.hasUnsettledNativeEdit?.() || lockedBezierClient?.isBusy()),
      hasProvisionalOverlap: (menuToken) => drawingCanvasRef.current?.hasProvisionalOverlap?.(menuToken) ?? false,
      cancelProvisionalOverlap: (menuToken) => drawingCanvasRef.current?.cancelProvisionalOverlap?.(menuToken) ?? false,
      isReferencePickActive: () => referencePickActiveRef.current,
      activeEditPickRequestId: () => activeEditPickRequestId.current,
      receiveLockedBezierStartLength: message => lockedBezierClient?.receive(message),
      receiveCanvasReferenceCopy: referenceCopy.receive,
      hasCurrentCanvasLayerViewFrame,
      temporaryRevealNameFor:(id,expected,fallbackName)=>{
        if(expected!==evaluation||canvasPresentation.renderEvaluation!==expected||!canvasPresentation.hasCoherentSnapshot||canvasPresentation.isPinned)return;
        const generated=generatedIndex?.get(id);
        const owner=identityOwnerCaptions?.get(generated?.templateElementId??id);
        const name=generatedDisplayNames?.get(id)??fallbackName;
        return name&&owner?.some(caption=>caption.kind==="instance")?`${sourceOwnerCaptionText(owner)} › ${name}`:name;
      },
      temporaryRevealImageFor:(image,expected)=>{
        if(expected!==evaluation||canvasPresentation.renderEvaluation!==expected||!canvasPresentation.hasCoherentSnapshot||canvasPresentation.isPinned||
          expected.computedGeometry.get(image.elementId)!==image)return;
        const url=resolveImageSourceUrl(image.sourcePath,image.elementId);
        return url==="data:,"?undefined:loadedImageAssetForSource(url);
      },
      belongingRangeFrameFor: expected => {
        const ui=useCadUiStore.getState(),published=ui.generatedCanvasSelectionEligibility;
        if(!generatedFrameIsCurrent||expected!==evaluation||ui.showCanvasPoints!==showCanvasPoints||
          !shallow(ui.hiddenCanvasLayerIds,hiddenCanvasLayerIds)||
          (ui.canvasLayerViewOverrides!==viewOverrides&&!sameRangeLayerOverrides(ui.canvasLayerViewOverrides,viewOverrides))||
          published!==publishedGeneratedEligibility.current||ui.canvasSelectionEligibleElementIds===null)return null;
        const frameToken=generatedIndex?.values().next().value?.frame??ordinaryRangeFrameToken;
        return {frameToken,layers:canvasLayerPresentation,generatedTokens:published};
      },
      generatedRevealPresentationFor: expected => {
        const ui=useCadUiStore.getState(),published=ui.generatedCanvasSelectionEligibility;
        // The current evaluation alone does not prove a visibility token after
        // a store update but before the matching Canvas layout publication.
        return generatedFrameIsCurrent && expected===evaluation && generatedIndex && published &&
          ui.showCanvasPoints===showCanvasPoints&&ui.hiddenCanvasLayerIds===hiddenCanvasLayerIds&&
          ui.canvasLayerViewOverrides===viewOverrides&&published===publishedGeneratedEligibility.current
          ? {index:generatedIndex,eligibility:published} : null;
      },
      hasCurrentMissingDefinitionDisplay,
      hasCurrentEmptyCopyDisplay,
      hasCurrentMultiCopyRefusal,
      hasCurrentMultiDefinitionRefusal,
      hasCurrentPrivateCopyRefusal: referenceCopy.hasCurrentPrivateRefusal,
      fitDrawing: () => dispatchSharedCanvasCommand("fitDrawing")
    }), [dispatchSharedCanvasCommand, hasCurrentCanvasLayerViewFrame, hasCurrentMissingDefinitionDisplay, hasCurrentEmptyCopyDisplay, hasCurrentMultiCopyRefusal, hasCurrentMultiDefinitionRefusal, referenceCopy.hasCurrentPrivateRefusal, referenceCopy.receive, lockedBezierClient, generatedFrameIsCurrent, evaluation, generatedIndex, ordinaryRangeFrameToken, canvasLayerPresentation, generatedDisplayNames, identityOwnerCaptions, canvasPresentation, resolveImageSourceUrl, showCanvasPoints, hiddenCanvasLayerIds, viewOverrides]);
    useLayoutEffect(() => {
      if (frameIdentity && hasCurrentCanvasLayerViewFrame(frameIdentity)) {
        onCanvasLayerViewFrameEligible?.(frameIdentity, false);
      }
    }, [frameIdentity, hasCurrentCanvasLayerViewFrame, onCanvasLayerViewFrameEligible]);

    // An imported graph's ephemeral edit preview stays in the shared edit
    // boundary. The graph evaluator and canonical frame read the Host snapshot.
    return (
      <>
        <DrawingCanvas
          ref={drawingCanvasRef}
          evaluation={canvasPresentation.renderEvaluation}
          retainedErrorGeometry={canvasPresentation.isPinned || awaitingHostGraph || suppressUnverifiedGeometry
            ? undefined
            : multiDocumentRuntimePresentation ? retainedGraphErrorGeometry : canvasPresentation.retainedErrorGeometry}
          evaluationState={canvasPresentation.renderEvaluationState}
          onProductionDrawCompleted={onProductionDrawCompleted}
          onCanvasFrameDrawn={frameIdentity ? onCanvasFrameDrawn : undefined}
          onProjectedReleaseDraw={onNativeProjectedReleaseDraw}
          onNativeReleasePointerObservation={onNativeReleasePointerObservation}
          canvasFocusRef={canvasFocusRef}
          hostAdapter={hostAdapter}
          retainedImageSourceUrl={graphFramePinned ? canvasPresentation.resolveImageSourceUrl : undefined}
          renderDragProjection
          lockedBezierDrawing={lockedBezierDrawingCurrent}
          canRenderReleasedDrag={canRenderReleasedDrag}
          formalReleasedPoint={formalReleasedPoint}
          onDiscardReleasedDrag={onDiscardReleasedDrag}
          onNativeDragBusyChanged={setOrdinaryNativeDragBusy}
          cancelHostDragPreview={multiDocumentRuntimePresentation ? cancelHostDragPreview : undefined}
          nativePointerBoundaryFallback
          suppressEvaluationCountOverlay
        />
      </>
    );
  }
);
