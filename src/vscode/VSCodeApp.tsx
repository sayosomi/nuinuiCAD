import { installPairedDragBrowserObserver } from "../performance/pairedDragBrowserInstall";
import type { PairedDragBrowserObserver } from "../performance/pairedDragBrowserObserver";
import { legacyPairedDragPaintGeometry, legacyPairedDragPathForRuntimeElement, type LegacyPairedDragInputObservation, type LegacyPairedDragPaintObservation } from "../performance/pairedDragGeometry";
import type { GeneratedCanvasSelectionIndex } from "../model/generatedCanvasSelection";
import { projectLogicalContainerReveal,type LogicalContainerRevealPresentation } from "./logicalContainerReveal";
import { belongingRangeChoiceItems, createBelongingRangeSelectionIndexFromTemplates, prepareBelongingRangeTemplateInventory, type BelongingRangeSelection, type BelongingRangeSubject } from "../model/belongingRangeSelection";
import { decodeBelongingRangeTemplates, decodeContainerReveal } from "./containerRevealProjection";
import { resolveContainerMembershipFrames } from "../model/containerRevealMembership";
import {prepareGeneratedOccurrenceInputInspection,parseGeneratedOccurrenceInputInspectionResult} from "../geometry/generatedOccurrenceInputInspection";
import {proveGeneratedOccurrenceInputSite} from "@nuinuicad/nui-language";
import {equalFinite as sameGeneratedRevealProof} from "../geometry/runtimePublicationEquality";
import { runtimeTemplateIdsByGeneratedId } from "../model/runtimeOccurrence";
import type { CanvasLayerDefinitionSelection, CanvasLayerViewOverride } from "../model/canvasLayerPresentation";
import { currentImmutableRevealGeometry, immutableRevealGeometryBounds } from "./canvasImmutableGeometryReveal";
import { canvasRevealLayerOnlyCohort } from "./canvasRevealLayerOnlyCohort";
import { projectTemporaryLayerReveal, type TemporaryRevealPresentation } from "./canvasTemporaryRevealGeometry";
import { isCanvasLayerViewOverrides, sameCanvasLayerViewFrame, type CanvasLayerSourceDefault, type VscodeCanvasLocalLayerBindingWitness, type VscodeCanvasLayerViewRestore, type VscodeCanvasLayerViewUpdate } from "./canvasLayerVisibilityProtocol";
import type { EvaluationResult } from "../types/geometry";
import { isEditableFocusTarget } from "./webviewEditableFocus";
import type { CanvasGeneratedSelectionDraft, CanvasGeneratedSelectionProof } from "./canvasGeneratedSelectionProtocol";
import { currentCanvasReferenceCopyGeneratedFrame, type CanvasReferenceCopyFromWebview, type CanvasReferenceCopyIdentity } from "./canvasReferenceCopyProtocol";
import type {
  VscodeCanvasImageResources,
  VscodeSurfaceCompilerFailure
} from "./protocol";
import { createVscodeSurfaceFeedbackIncarnationId, type VscodeCanvasFeedbackGraphIdentity, type VscodeCanvasFrameIdentity } from "./surfaceFeedbackProtocol";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { shallow } from "zustand/shallow";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import { evaluateElementsWithEngine } from "../geometry/evaluationEngineRouting";
import type { EvaluateDocumentInput } from "../geometry/rustEvaluationInput";
import { useCanvasOpenPhaseAwareRustTransport } from "./useCanvasOpenPhaseAwareRustTransport";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { isLastGoodDslDocument, relativePathStationSourceProofFor, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluationStateIsCurrentFor, useEvaluationEngine } from "../geometry/useEvaluationEngine";
import {
  effectiveCompiledDocument,
  effectiveElements,
  effectiveEvaluationLimitIndex,
  useCadDocumentStore
} from "../state/cadDocumentStore";
import { canvasSelectionContainsReadOnly, canvasSelectionMemberCount, MAX_CANVAS_ZOOM, useCadUiStore } from "../state/cadUiStore";
import { VSCodeDrawingCanvas } from "./VSCodeDrawingCanvas";
import type { CanvasDragReleaseHostStatus, CanvasDragReleaseTarget, VSCodeDrawingCanvasHandle } from "./VSCodeDrawingCanvas";
import { dispatchCommand } from "../commands/commands";
import { NativeCanvasReleaseWebview } from "../performance/nativeCanvasReleaseWebview";
import type { NativeReleaseCanvasPointerObservation } from "../performance/nativeCanvasReleaseTrace";
import { VSCodeBenchmarkCaptureRunner } from "./VSCodeBenchmarkCaptureRunner";
import { VscodeRustTransport } from "./vscodeRustTransport";
import { isStaleHostDocumentVersion } from "./hostDocumentVersion";
import { LEGACY_CANVAS_THEME, type CanvasTheme } from "../components/canvasTheme";
import {
  DEFAULT_CANVAS_GRID_SETTINGS,
  normalizeCanvasGridSettings,
  type CanvasGridSettings
} from "../components/canvasGrid";
import { parseCssColor, readVSCodeCanvasTheme } from "./vscodeCanvasTheme";
import {
  isDslRevealRuntimeSemanticProjection,
  queryDslCanvasSourceDefinition,
  sourceOwnerForRuntimeElementId, authoredNamespaceRuntimeDescendants
} from "@nuinuicad/nui-language";
import { containerMembershipDeclarationFor, selectContainerDeclarationTemplates, isGeneratedRevealDeclaration, projectDslRevealImmutableGeometry, projectDslRevealRuntimeStatementOwner, projectDslRevealRuntimeTarget, queryDslCanvasRevealSourceTarget } from "@nuinuicad/nui-language";
import {
  queryDslCanvasRevealRuntimeSemantic,
  queryDslCanvasRevealRuntimeStatementOwner,
  queryDslCanvasRevealRuntimeTarget, resolveGeneratedDeclarationReveal, resolveGeneratedOccurrenceReveal, exactDslCanvasRevealCandidates, exactRevealDegradationsAfterTemporary
} from "../dsl/dslCanvasRevealRuntime";
import { runtimeScalarDiagnostics } from "../scalars/runtimeScalarDiagnostics";
import { runtimeGeometryDiagnostics } from "../geometry/runtimeGeometryDiagnostics";
import { canvasDrawablePresentationElementIds, canvasDrawingBoundsForVisibleIds, canvasElementDrawingBounds, canvasPathSegmentsDrawingBounds, effectiveCanvasVisibleElementIds } from "../geometry/canvasDrawingBounds";
import { navigableMirrorCopyPreviewGroups } from "../geometry/mirrorCopyPreviewPresentation";
import { projectCanvasLayerPresentation, canvasLayerVisibleElementIds, type CanvasLayerPresentation } from "../model/canvasLayerPresentation";
import {
  canvasSelectionEligibleElementIds as computeCanvasSelectionEligibleElementIds
} from "../geometry/canvasSelectionEligibility";
import { CANVAS_FIT_PADDING_PX, fitCanvasViewportToBounds } from "../geometry/canvasViewportFit";
import {
  isVscodeCanvasRibbonId,
  normalizeVscodeCanvasRibbonPositions,
  type VscodeCanvasRibbonPositions
} from "./vscodeCanvasRibbonConfig";
import { getSelectedElementIds } from "../commands/commandRuntime";
import { replaceCanvasSelection, replaceCanvasSelectionMembers, resolveOwningModuleInstanceId } from "../commands/selectionCommands";
import { canvasObservationSnapshot } from "./canvasObservation";
import { canvasRevealHiddenLayers } from "./canvasRevealHiddenLayers";
import { canvasNavigationContainerTarget } from "./canvasNavigationContainerTarget";
import {
  canvasModalCanvasCommandAllowed,
  canvasModalCanvasOperationAllowed,
  canvasModalModeFor
} from "./pickModeCanvasPolicy";
import { effectiveDrawElementIds, effectiveEvaluationElementIds } from "@nuinuicad/nui-language";
import { creationPlacementForTarget, applyCreationPlacement } from "../model/elementCreationPlacement";
import { emitCreationRecipe, creationRecipeForType } from "../commands/creationRecipes";
import {
  sourceCreationTextForElements,
  sourceCreationInsertionUnsafeError,
  sourceTextInsertionAtOffset,
  sourceOffsetForLineCharacter
} from "../commands/sourceCreationInsertion";
import type { SelectionSnapshot } from "../state/cadDocumentStore";
import type { ElementId } from "../types/geometry";
import { legacyPairedCanvasGeometry } from "../performance/pairedCanvasGeometry";
import {
  createCanvasOpenFrameObserver,
  type CanvasOpenFrameObserver
} from "../performance/canvasOpenFrameObserver";
import type {
  CanvasOpenFrameEvidence,
  CanvasOpenPanelConfig
} from "../performance/canvasOpenCapture";
import { createCanvasOpenPhaseRecorder, type CanvasOpenPhaseIdentityPatch } from "../performance/canvasOpenPhaseTracker";
import type { BenchmarkRenderSurface } from "../performance/benchmarkResultSchema";
import type {
  CanvasRefusalDisplayIdentity,
  ExtensionToVscodeMessage,
  VscodeBenchmarkConfig,
  VscodeWebviewApi,
  VscodeCanvasPointer,
  VscodeCanvasGraphCommitAuthority
} from "./protocol";
import {
  canvasRuntimePresentationFor,
  type VscodeMultiDocumentCanvasRuntimePresentation,
  type VscodeMultiDocumentCanvasRuntimeSnapshot
} from "./multiDocumentRuntimeTransport";
import { inlineModuleCanvasTargetProofsFor } from "./inlineModuleCanvas";
import { currentRuntimeElementIdsForSourceStatementIndexes } from "./coordinatePointConversionSelection";
import { coordinatePointCreationOffDocumentVersionFor } from "./coordinatePointCreationModeVersion";
import { useVscodeMultiDocumentRuntimeEvaluation } from "./useVscodeMultiDocumentRuntimeEvaluation";
import type { VscodeMultiDocumentGraphPublication } from "./multiDocumentGraphTransport";
import { canvasNavigationFreshnessFor } from "./canvasNavigationFreshness";
import {
  canvasHoverCompletionIsCurrent,
  canvasHoverTargets,
  createCanvasHoverPublisher,
  graphCanvasHoverOwners,
  localCanvasHoverOwners
} from "./canvasHoverPublication";
import {
  useVscodeWebviewPresentation,
  webviewPresentationTextFor
} from "./webviewPresentation";



type AuthoritativeHostSourceSnapshot = {
  hoverSourceGeneration?: number;
  documentVersion: number;
  documentEpoch: number;
  normalizedSource: string;
  hostDocumentUri?: string;
};

type CoordinatePointCreationModeRun = {
  modeRunId: number;
  startDocumentVersion: number;
};

const normalizedSourceFor = (sourceText: string): string => sourceText.replace(/\r\n/g, "\n");

type CurrentCanvasGraph = Extract<VscodeMultiDocumentGraphPublication, { status: "current" }>;
type TrackedCanvasDragRelease = CanvasDragReleaseHostStatus & {
  baseSourceText: string;
  baseGraph: CurrentCanvasGraph | null;
  committedGraph: CurrentCanvasGraph | null;
};

// A root-only drag can start before graph publication. A delayed first
// publication of that exact original document is a predecessor, not another
// commit or a conflicting graph. Admit it only once as the release's base.
const graphCompletesCanvasDragBase = (release: TrackedCanvasDragRelease, publication: CurrentCanvasGraph) => {
  const { graph } = publication;
  return release.baseGraph === null && release.committedGraph === null &&
    release.authoritativeDocumentVersion === null &&
    publication.documentVersion === release.expectedDocumentVersion &&
    publication.hostDocumentUri === release.rootDocumentId && graph.rootDocumentId === release.rootDocumentId &&
    graph.rootSource.documentId === graph.rootDocumentId && graph.rootSource.normalizedSource === release.baseSourceText &&
    graph.valid && graph.nodes.length === 1 && graph.edges.length === 0 && graph.dependencyFingerprints.length === 0 &&
    !publication.canvasRuntime?.staleForCurrent && !publication.canvasRuntime?.evaluationOnly;
};

// The Host emits the graph's "building" notification synchronously when
// Source changes, before publishing the completed snapshot. It does not
// attest to graph identity or replace either graph tracked by the release.
const graphBuildMayBelongToCanvasDragRelease = (release: TrackedCanvasDragRelease, publication: VscodeMultiDocumentGraphPublication) => {
  const version = publication.documentVersion;
  if (publication.status !== "building" || publication.hostDocumentUri !== release.rootDocumentId ||
      version === null || release.committedGraph !== null) return false;
  if (version === release.expectedDocumentVersion) {
    return release.baseGraph === null && release.authoritativeDocumentVersion === null;
  }
  return version > release.expectedDocumentVersion &&
    (release.authoritativeDocumentVersion === null || version === release.authoritativeDocumentVersion) &&
    (release.acknowledgedDocumentVersion === null || version === release.acknowledgedDocumentVersion);
};

const graphAdvancesCanvasDragRelease = (release: TrackedCanvasDragRelease, graph: VscodeMultiDocumentGraphPublication) => {
  if (graph.status !== "current" || !graph.graph.valid ||
      graph.hostDocumentUri !== release.rootDocumentId || graph.graph.rootDocumentId !== release.rootDocumentId ||
      graph.graph.rootSource.documentId !== graph.graph.rootDocumentId ||
      graph.documentVersion === null || graph.documentVersion <= release.expectedDocumentVersion ||
      graph.graph.rootSource.normalizedSource !== normalizedSourceFor(release.sourceText) ||
      (release.authoritativeDocumentVersion !== null && graph.documentVersion !== release.authoritativeDocumentVersion) ||
      (release.acknowledgedDocumentVersion !== null && graph.documentVersion !== release.acknowledgedDocumentVersion)) return false;
  // A second publication is a replacement, not the first graph compiled for
  // our Source commit. Compare saved dependencies, not just the root revision.
  if (release.committedGraph !== null) return false;
  const before = release.baseGraph?.graph.dependencyFingerprints ?? [];
  const after = new Map(graph.graph.dependencyFingerprints.map(item => [item.documentId, item.savedSourceFingerprint]));
  return after.size === before.length && before.every(item => after.get(item.documentId) === item.savedSourceFingerprint);
};

const canvasOpenRenderSurfaceFor = (viewport: HTMLElement | null): BenchmarkRenderSurface | null => {
  if (!viewport) return null;
  const canvas = viewport.querySelector<HTMLCanvasElement>("canvas");
  if (!canvas) return null;
  return {
    cssWidthPx: viewport.clientWidth,
    cssHeightPx: viewport.clientHeight,
    backingWidthPx: canvas.width,
    backingHeightPx: canvas.height,
    devicePixelRatio: window.devicePixelRatio || 1
  };
};

const sourcePositionAtOffset = (sourceText: string, offset: number): { line: number; character: number } => {
  const prefix = normalizedSourceFor(sourceText.slice(0, offset));
  const line = prefix.split("\n").length - 1;
  return { line, character: prefix.length - prefix.lastIndexOf("\n") - 1 };
};

type PendingCanvasFreePointCommit = {
  requestId: number;
  expectedDocumentVersion: number;
  previousSourceText: string;
  previousSelection: SelectionSnapshot;
  selectionIntent: PendingCanvasFreePointSelection;
  nextSourcePosition: { line: number; character: number };
};

type PendingCanvasFreePointSelection = {
  requestId: number;
  lastDocumentGeneration: number;
  lastDocumentVersion: number;
  previousSourceText: string;
  expectedDocumentVersion: number;
  expectedSourceText: string;
  selectedElementId: ElementId;
  selectedElementIds: ElementId[];
  selectionAnchorElementId: ElementId;
  sourceStatementIndex?: number;
  acceptedDocumentVersion: number | null;
  authoritativeDocumentGeneration: number | null;
  status: "pending" | "applied" | "undone";
};

type PendingCanvasSelectionRestore = {
  sourceText: string;
  sourceRevision: number;
  hostDocumentGeneration: number;
  selection: SelectionSnapshot;
};

type PendingCoordinatePointConversionSelection = {
  requestId: number;
  documentVersion: number;
  successfulTargetSourceStatementIndexes: number[];
  expectedDocumentGeneration: number;
};

type PendingCanvasSourceCommit = {
  operationId: number | null;
  expectedDocumentVersion: number;
  previousSourceText: string;
  expectedSourceText: string;
  accepted: boolean;
  authoritativeDocumentVersion: number | null;
};

export const VSCodeApp = ({ api }: { api: VscodeWebviewApi }) => {
  const [surfaceFeedbackIncarnationId] = useState(createVscodeSurfaceFeedbackIncarnationId);
  const webviewPresentation = useVscodeWebviewPresentation();
  const staleSourceAnchorError = webviewPresentationTextFor(
    webviewPresentation,
    "canvas.commandError.staleSourceAnchor",
    "現在のSource位置が古くなっています。現在のSourceでキャレットを再確定してから再試行してください。"
  );
  const canvasPointerError = webviewPresentationTextFor(
    webviewPresentation,
    "canvas.commandError.pointer",
    "Canvas上にポインターを置いてから実行してください。"
  );
  const sourceInsertionError = webviewPresentationTextFor(
    webviewPresentation,
    "canvas.commandError.sourceInsertion",
    "現在のDSLテキストにはこの操作を適用できません。"
  );
  const importedGraphAuthorityError = "The imported Canvas graph is stale, invalid, or belongs to a different Host document. Refresh the Canvas before editing.";
  const importedGraphUriError = "Canvas editing was rejected because the imported graph belongs to a different Host document.";
  const elements = useCadDocumentStore(effectiveElements);
  const evaluationLimitIndex = useCadDocumentStore(effectiveEvaluationLimitIndex);
  const evaluationDocument = useCadDocumentStore(effectiveCompiledDocument);
  const compiledDocumentRevision = useCadDocumentStore((state) => state.compiledDocumentRevision);
  const sourceText = useCadDocumentStore((state) => state.sourceText);
  const sourceRevision = useCadDocumentStore((state) => state.sourceRevision);
  const currentSourceRevision = useCadDocumentStore((state) => state.currentSourceRevision);
  const currentCompiledDocument = useCadDocumentStore((state) => state.currentCompiled);
  const lastGoodDocumentText = useCadDocumentStore((state) => state.docText);
  const previewActive = useCadDocumentStore((state) => state.previewElements !== null);
  const observationSelectionSubject = useCadUiStore((state) => state.selectionSubject);
  const observationReadOnlyElementIds = useCadUiStore(state => state.canvasReadOnlyElementIds);
  const observationSelectedElementIds = useCadUiStore(useShallow((state) => state.selectedElementIds));
  const canvasSelectionEligibleElementIds = useCadUiStore((state) => state.canvasSelectionEligibleElementIds);
  const commandErrorEvent = useCadUiStore((state) => state.commandErrorEvent);
  const lastPublishedCommandErrorEventIdRef = useRef<number | null>(null);
  const [benchmarkConfig, setBenchmarkConfig] = useState<VscodeBenchmarkConfig | null>(null);
  const nativeReleaseCaptureRef = useRef<NativeCanvasReleaseWebview | null>(null);
  const [canvasOpenCaptureConfig, setCanvasOpenCaptureConfig] = useState<CanvasOpenPanelConfig | null>(null);
  const canvasOpenCaptureConfigRef = useRef<CanvasOpenPanelConfig | null>(null);
  const canvasOpenPhaseRecorderRef = useRef<ReturnType<typeof createCanvasOpenPhaseRecorder> | null>(null);
  const canvasOpenPhaseOnceRef = useRef(new Set<string>());
  const [localRustRequestIdentity, setLocalRustRequestIdentity] = useState<{
    requestRevision: number;
    requestId: number;
  } | null>(null);
  const localEvaluationRequestRevisionRef = useRef<number | null>(null);
  const localGeneratedRevealInputRef = useRef<{input:EvaluateDocumentInput;requestRevision:number;documentVersion:number|null}|null>(null);
  const canvasOpenFrameObserverRef = useRef<CanvasOpenFrameObserver | null>(null);
  const canvasOpenFrameEvidenceRef = useRef<Omit<CanvasOpenFrameEvidence, "drawablePrimitiveCount">>({
    runId: "",
    openId: "",
    documentToken: "",
    documentVersion: null,
    sourceRevision: null,
    graphRevision: null,
    rustEvaluationRequestId: null,
    activeDocumentMatches: false,
    sourceMatchesCurrentDocument: false,
    graphCurrent: false,
    graphValid: false,
    graphMatchesRuntime: false,
    dependencyCount: null,
    rustStatus: "idle",
    rustSource: null,
    rustEligible: false,
    evaluationIsCurrent: false,
    evaluationErrorCount: 0,
    lastGoodFallback: false,
    placeholderPaint: true,
    runtimeElementCount: 0,
    computedGeometryCount: 0,
    evaluationRequestRevision: null,
    renderSurface: null,
    webviewUserAgent: "unknown"
  });
  const [imageResources, setImageResources] = useState<VscodeCanvasImageResources>({});
  // Keep at most the current publication and one future revision. A delayed
  // duplicate Source delivery must not overwrite already-resolved resources.
  const imageResourcePublicationsRef = useRef(new Map<number, Extract<ExtensionToVscodeMessage, { type: "canvasImageResources" }>>());
  const imageResourcesForSourceMessage = useCallback((message: Extract<ExtensionToVscodeMessage, { type: "replaceTextDocument" | "commitText" }>, hostDocumentUri?: string) => {
    const publications = imageResourcePublicationsRef.current;
    for (const [version, resource] of publications) {
      if (version < message.documentVersion || resource.hostDocumentUri !== hostDocumentUri ||
          (version === message.documentVersion && normalizedSourceFor(resource.sourceText) !== normalizedSourceFor(message.sourceText))) {
        publications.delete(version);
      }
    }
    return publications.get(message.documentVersion)?.imageResources ?? message.imageResources ?? {};
  }, []);
  const [canvasUpdateProgress, setCanvasUpdateProgress] = useState<{ documentVersion: number; generation: number } | null>(null);
  const [canvasTheme, setCanvasTheme] = useState(LEGACY_CANVAS_THEME);
  const [canvasGridSettings, setCanvasGridSettings] = useState<CanvasGridSettings>(DEFAULT_CANVAS_GRID_SETTINGS);
  const [canvasRibbonPositions, setCanvasRibbonPositions] = useState<VscodeCanvasRibbonPositions>({});
  const [multiDocumentGraphPublication, setMultiDocumentGraphPublication] = useState<VscodeMultiDocumentGraphPublication | null>(null);
  const [latestHostDocumentVersion, setLatestHostDocumentVersion] = useState<number | null>(null);
  const [latestHostDocumentUri, setLatestHostDocumentUri] = useState<string | undefined>(undefined);
  useLayoutEffect(() => {
    useCadUiStore.getState().setShowCanvasDraggableTargets(false);
  }, [latestHostDocumentUri]);
  const [surfaceCompilerFailure, setSurfaceCompilerFailure] = useState<VscodeSurfaceCompilerFailure | null>(null);
  const [coordinatePointCreationActive, setCoordinatePointCreationActive] = useState(false);
  const coordinatePointCreationModeRunRef = useRef<CoordinatePointCreationModeRun | null>(null);
  const [authoritativeHostSourceSnapshot, setAuthoritativeHostSourceSnapshot] = useState<AuthoritativeHostSourceSnapshot | null>(null);
  const [canvasDocumentEpoch, setCanvasDocumentEpoch] = useState(0);
  const canvasDocumentEpochRef = useRef(0);
  const advanceCanvasDocumentEpoch = () => {
    const nextEpoch = canvasDocumentEpochRef.current + 1;
    canvasDocumentEpochRef.current = nextEpoch;
    setCanvasDocumentEpoch(nextEpoch);
    return nextEpoch;
  };
  const canvasThemeRef = useRef<CanvasTheme>(LEGACY_CANVAS_THEME);
  const canvasThemeGenerationRef = useRef<number | null>(null);
  const latestHostDocumentVersionRef = useRef<number | null>(null);
  const surfaceCompilerFailureRef = useRef<VscodeSurfaceCompilerFailure | null>(null);
  const multiDocumentGraphPublicationRef = useRef<VscodeMultiDocumentGraphPublication | null>(null);
  const publishedGraphObservationRef = useRef<{ documentVersion: number; hostDocumentUri: string } | null>(null);
  const lastGraphPublicationRef = useRef<{ rootDocumentId: string; revision: number } | null>(null);
  const evaluationOnlySourceRef = useRef<{
    documentVersion: number; hostDocumentUri: string; normalizedSource: string;
  } | null>(null);
  const multiDocumentRuntimePresentationRef = useRef<VscodeMultiDocumentCanvasRuntimePresentation | null>(null);
  const hostDocumentGenerationRef = useRef(0);
  const lastAuthoritativeHostSourceSnapshotRef = useRef<AuthoritativeHostSourceSnapshot | null>(null);
  const lastDrawnLayerViewFrame = useRef<VscodeCanvasFrameIdentity | null>(null);
  const pendingLayerView = useRef<VscodeCanvasLayerViewRestore | null>(null);
  const acceptedLayerView = useRef<VscodeCanvasLayerViewRestore | null>(null);
  // The last acknowledged display choices survive Source changes separately
  // from the revocable frame receipt. Drafts cannot use them to edit.
  const [draftLayerMemory, setDraftLayerMemory] = useState<{
    hostDocumentUri: string;
    incarnationId: string;
    acknowledgedVersion: number;
    overrides: ReadonlyMap<string, CanvasLayerViewOverride>;
  } | null>(null);
  const [layerViewFrame, setLayerViewFrame] = useState<VscodeCanvasFrameIdentity | null>(null);
  const [seamHighlight, setSeamHighlight] = useState<import("./protocol").SewingHighlight | null>(null);
  const seamSequence = useRef(0);
  const nextLayerViewId = useRef(0);
  const invalidateLayerView = useCallback(() => {
    setSeamHighlight(null);
    lastDrawnLayerViewFrame.current = null;
    pendingLayerView.current = null;
    if (!acceptedLayerView.current) return;
    acceptedLayerView.current = null;
    setLayerViewFrame(null);
    if (useCadUiStore.getState().canvasLayerViewOverrides.size > 0) {
      useCadUiStore.setState({ canvasLayerViewOverrides: new Map(), canvasSelectionEligibleElementIds: null });
    }
  }, []);
  const currentCanvasOpenRustIdentityRef = useRef<CanvasOpenPhaseIdentityPatch>({});
  const staleCanvasOpenRustIdentityRef = useRef<CanvasOpenPhaseIdentityPatch>({});
  const recordCanvasOpenWebviewPhase = useCallback((
    name: string,
    identity: CanvasOpenPhaseIdentityPatch = {},
    atMs = performance.now()
  ): void => {
    canvasOpenPhaseRecorderRef.current?.record(name, identity, atMs);
  }, []);
  const recordCanvasOpenWebviewPhaseOnce = useCallback((
    name: string,
    identity: CanvasOpenPhaseIdentityPatch = {},
    atMs = performance.now()
  ): void => {
    const key = JSON.stringify([name, identity]);
    if (canvasOpenPhaseOnceRef.current.has(key)) return;
    canvasOpenPhaseOnceRef.current.add(key);
    recordCanvasOpenWebviewPhase(name, identity, atMs);
  }, [recordCanvasOpenWebviewPhase]);
  const latestCanvasNavigationRequestRef = useRef<number | null>(null);
  const deferredCanvasNavigationRequestRef = useRef<
    Extract<ExtensionToVscodeMessage, { type: "canvasNavigationRequest" }> | null
  >(null);
  const deferredInlineModuleSelectionRequestRef = useRef<
    Extract<ExtensionToVscodeMessage, { type: "inlineModuleSelectionRequest" }> | null
  >(null);
  const pendingCanvasFocusRequestRef = useRef<number | null>(null);
  const pendingCanvasFreePointCommitRef = useRef<PendingCanvasFreePointCommit | null>(null);
  const pendingCanvasFreePointSelectionRef = useRef<PendingCanvasFreePointSelection | null>(null);
  const pendingCanvasSelectionRestoreRef = useRef<PendingCanvasSelectionRestore | null>(null);
  const pendingCoordinatePointConversionSelectionRef = useRef<PendingCoordinatePointConversionSelection | null>(null);
  const pendingCanvasSourceCommitRef = useRef<PendingCanvasSourceCommit | null>(null);
  const [canvasDragReleaseHostStatus, setCanvasDragReleaseHostStatus] = useState<TrackedCanvasDragRelease | null>(null);
  const discardCanvasDragRelease = useCallback((operationId: number) => {
    setCanvasDragReleaseHostStatus(current => current?.operationId === operationId ? null : current);
  }, []);
  const canvasFocusRef = useRef<HTMLDivElement>(null);
  const pairedDragCapture=typeof document!=="undefined"&&document.documentElement.dataset.pairedNativeDragCapture==="true";
  const pairedDragObserverRef=useRef<PairedDragBrowserObserver|undefined>(undefined);
  const pairedDragFormalPaint=useRef<{observation:LegacyPairedDragPaintObservation;geometry:NonNullable<ReturnType<typeof legacyPairedDragPaintGeometry>>}|undefined>(undefined);
  useLayoutEffect(()=>{
    if(!pairedDragCapture||pairedDragObserverRef.current||!canvasFocusRef.current)return;
    const observer=installPairedDragBrowserObserver(canvasFocusRef.current);
    pairedDragObserverRef.current=observer;
    const source=lastAuthoritativeHostSourceSnapshotRef.current;
    if(source)observer?.source(source.documentVersion,source.normalizedSource);
  });
  const latestRevealStartRef = useRef(0);
  const cancelledRevealRequestRef=useRef(0);
  const revealPresentationGenerationRef=useRef(0);
  const revealStartPresentationRef=useRef<{requestId:number;generation:number}|null>(null);
  useLayoutEffect(()=>{
    const unsubscribeUi=useCadUiStore.subscribe((next,prior)=>{
      if(next.selectionSubject!==prior.selectionSubject||next.selectedElementId!==prior.selectedElementId||
        next.selectionAnchorElementId!==prior.selectionAnchorElementId||
        !sameGeneratedRevealProof(next.selectedElementIds,prior.selectedElementIds)||
        next.showCanvasPoints!==prior.showCanvasPoints||next.hiddenCanvasLayerIds!==prior.hiddenCanvasLayerIds||
        next.canvasLayerViewOverrides!==prior.canvasLayerViewOverrides||
        next.activePickModeSession!==prior.activePickModeSession||
        next.activeMeasurementInsertTarget!==prior.activeMeasurementInsertTarget)
        revealPresentationGenerationRef.current++;
    });
    const unsubscribeDocument=useCadDocumentStore.subscribe((next,prior)=>{
      if(next.selectionPast!==prior.selectionPast||next.selectionFuture!==prior.selectionFuture)
        revealPresentationGenerationRef.current++;
    });
    return ()=>{unsubscribeUi();unsubscribeDocument();};
  },[]);
  const [immutableGeometryReveal, setImmutableGeometryReveal] = useState<{
    requestId: number;
    shape: TemporaryRevealPresentation | LogicalContainerRevealPresentation;
    evaluation: EvaluationResult;
    documentVersion: number;
    graphRevision: number | null;
    localGraph: boolean;
  } | null>(null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape"){
        cancelledRevealRequestRef.current=Math.max(latestRevealStartRef.current,latestCanvasNavigationRequestRef.current??0);
        revealPresentationGenerationRef.current++;
        setImmutableGeometryReveal(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
  useLayoutEffect(()=>useCadUiStore.subscribe((next,prior)=>{
    if(next.showCanvasPoints!==prior.showCanvasPoints||next.hiddenCanvasLayerIds!==prior.hiddenCanvasLayerIds||
       next.canvasLayerViewOverrides!==prior.canvasLayerViewOverrides) {
      setImmutableGeometryReveal(value=>value?.shape.kind==="cohort"||value?.shape.kind==="logical-container"?null:value);
    }
    if(next.selectionSubject!==prior.selectionSubject||next.selectedElementId!==prior.selectedElementId||
       next.selectionAnchorElementId!==prior.selectionAnchorElementId||
       !sameGeneratedRevealProof(next.selectedElementIds,prior.selectedElementIds)||
       next.activePickModeSession!==prior.activePickModeSession||
       next.activeMeasurementInsertTarget!==prior.activeMeasurementInsertTarget) {
      setImmutableGeometryReveal(value=>value?.shape.kind==="logical-container"||value?.shape.kind==="cohort"&&value.shape.instanceFrames?.length?null:value);
    }
  }),[]);
  const drawingCanvasRef = useRef<VSCodeDrawingCanvasHandle>(null);
  const [nativeDragBusy,setNativeDragBusy]=useState(false);
  const isNativeEditPending=useCallback(()=>Boolean(pendingCanvasSourceCommitRef.current||drawingCanvasRef.current?.hasUnsettledNativeEdit?.()),[]);
  useEffect(()=>{
    const guard=(event:KeyboardEvent)=>{
      const key=event.key.toLowerCase();
      if(!(event.metaKey||event.ctrlKey)||event.altKey||!["s","z","y"].includes(key)||
          (key!=="s"&&isEditableFocusTarget(document.activeElement))||!isNativeEditPending())return;
      event.preventDefault();event.stopImmediatePropagation();
      api.postMessage({type:"canvasNativeEditBusy",incarnationId:surfaceFeedbackIncarnationId});
    };
    window.addEventListener("keydown",guard,true);
    return()=>window.removeEventListener("keydown",guard,true);
  },[api,isNativeEditPending,surfaceFeedbackIncarnationId]);
  useLayoutEffect(()=>{
    api.postMessage({type:"canvasNativeEditFence",incarnationId:surfaceFeedbackIncarnationId,
      busy:nativeDragBusy||Boolean(pendingCanvasSourceCommitRef.current)});
  },[api,nativeDragBusy,canvasDragReleaseHostStatus,surfaceFeedbackIncarnationId]);

  const canvasLayerViewReceiptMatchesAuthority = useCallback((receipt: VscodeCanvasLayerViewRestore | import("./protocol").SewingHighlight) => {
    const host = lastAuthoritativeHostSourceSnapshotRef.current;
    const publication = multiDocumentGraphPublicationRef.current;
    const { frame } = receipt;
    if (!frame || !host || receipt.incarnationId !== surfaceFeedbackIncarnationId ||
        receipt.hostDocumentUri !== host.hostDocumentUri || host.documentVersion !== frame.documentVersion ||
        latestHostDocumentVersionRef.current !== frame.documentVersion ||
        surfaceCompilerFailureRef.current?.documentVersion === frame.documentVersion ||
        normalizedSourceFor(useCadDocumentStore.getState().sourceText) !== host.normalizedSource) return false;
    if (!publication) return !frame.graphIdentity;
    if (publication.status !== "current" || !publication.graph.valid ||
        publication.documentVersion !== frame.documentVersion || publication.hostDocumentUri !== receipt.hostDocumentUri ||
        publication.graph.rootSource.normalizedSource !== host.normalizedSource) return false;
    return frame.graphIdentity ? frame.graphIdentity.hostDocumentUri === receipt.hostDocumentUri &&
      frame.graphIdentity.sourceRevision === publication.graph.rootSource.sourceRevision &&
      frame.graphIdentity.graphRevision === publication.graph.revision : !publication.canvasRuntime;
  }, [surfaceFeedbackIncarnationId]);
  const canvasLayerViewFrameIsCurrent = useCallback((receipt: VscodeCanvasLayerViewRestore) =>
    canvasLayerViewReceiptMatchesAuthority(receipt) &&
    Boolean(drawingCanvasRef.current?.hasCurrentCanvasLayerViewFrame?.(receipt.frame)),
  [canvasLayerViewReceiptMatchesAuthority]);
  const onCanvasLayerViewFrameEligible = useCallback((frame: VscodeCanvasFrameIdentity, drawn: boolean) => {
    if (drawn) lastDrawnLayerViewFrame.current = frame;
    const receipt = pendingLayerView.current;
    if (!receipt) return;
    const sameFrame = sameCanvasLayerViewFrame(receipt.frame, frame);
    // A newer draw retires the in-flight receipt; canceling a drag can
    // instead make the very same authoritative frame eligible again.
    if (!drawn && !sameFrame) return;
    pendingLayerView.current = null;
    if (!sameFrame || !canvasLayerViewReceiptMatchesAuthority(receipt)) return;
    acceptedLayerView.current = receipt;
    setLayerViewFrame(frame);
    const current = useCadUiStore.getState().canvasLayerViewOverrides;
    const next = new Map(receipt.overlays.map(row => [row.rowId, row]));
    setDraftLayerMemory(next.size ? {
      hostDocumentUri: receipt.hostDocumentUri, incarnationId: receipt.incarnationId,
      acknowledgedVersion: receipt.frame.documentVersion, overrides: next
    } : null);
    if (current.size !== next.size || receipt.overlays.some(row =>
      current.get(row.rowId)?.sourceVisible !== row.sourceVisible || current.get(row.rowId)?.visible !== row.visible)) {
      useCadUiStore.setState({ canvasLayerViewOverrides: next, canvasSelectionEligibleElementIds: null });
    }
  }, [canvasLayerViewReceiptMatchesAuthority]);
  const canvasPickModeActive = useCallback(
    () => Boolean(useCadUiStore.getState().activePickModeSession || drawingCanvasRef.current?.isReferencePickActive()),
    []
  );
  const canvasModalMode = useCallback(
    () => canvasModalModeFor({
      pickModeActive: canvasPickModeActive(),
      coordinatePointCreationActive
    }),
    [canvasPickModeActive, coordinatePointCreationActive]
  );
  const rustTransport = useMemo(() => new VscodeRustTransport(api.postMessage), [api]);
  useEffect(() => {
    const config = canvasOpenCaptureConfig;
    if (!config) {
      rustTransport.setPhaseObserver(undefined);
      return;
    }
    rustTransport.setPhaseObserver((event) => {
      canvasOpenPhaseRecorderRef.current?.record(event.name, {
        ...event.identity,
        rustEvaluationRequestId: event.id
      }, event.atMs);
    });
    return () => rustTransport.setPhaseObserver(undefined);
  }, [canvasOpenCaptureConfig, rustTransport]);
  const registerCanvasOpenRustPhaseIdentity = useCallback((
    input: Parameters<VscodeRustTransport["transport"]>[0],
    identity: CanvasOpenPhaseIdentityPatch
  ): void => {
    const config = canvasOpenCaptureConfigRef.current;
    if (!config) return;
    rustTransport.setPhaseIdentityForInput(input, {
      documentVersion: latestHostDocumentVersionRef.current ?? config.expectedDocumentVersion,
      ...identity
    });
  }, [rustTransport]);
  const evaluateReferencePickCandidate = useCallback((compiled: LastGoodDslDocument) =>
    evaluateElementsWithEngine(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled,
      evaluationLimitIndex: compiled.document.evaluationLimitIndex,purpose:"canvas-authoring"
    }), rustTransport.transport), [rustTransport]);
  useEffect(() => () => rustTransport.dispose(), [rustTransport]);
  useEffect(() => {
    api.postMessage({ type: "webviewReady", incarnationId: surfaceFeedbackIncarnationId });
  }, [api, surfaceFeedbackIncarnationId]);
  useEffect(() => {
    const event = commandErrorEvent;
    const documentVersion = latestHostDocumentVersion;
    if (!event || documentVersion === null || lastPublishedCommandErrorEventIdRef.current === event.id) return;
    lastPublishedCommandErrorEventIdRef.current = event.id;
    if (event.alreadyReportedByHost) return;
    api.postMessage({
      type: "surfaceOperationFailure",
      incarnationId: surfaceFeedbackIncarnationId,
      eventId: event.id,
      documentVersion,
      message: event.message
    });
  }, [api, commandErrorEvent, latestHostDocumentVersion, surfaceFeedbackIncarnationId]);
  const draftCandidate = currentCompiledDocument.unassignedReferenceDraft?.compiled;
  const authoringDraft = draftCandidate && isLastGoodDslDocument(draftCandidate) && !previewActive &&
    draftCandidate.spans.sourceMap.source === normalizedSourceFor(sourceText) &&
    draftCandidate.spans.sourceMap.sourceRevision === currentSourceRevision ? draftCandidate : undefined;
  const localEvaluationDocument = authoringDraft ?? evaluationDocument;
  const localEvaluationElements = authoringDraft?.document.elements ?? elements;
  const localEvaluationLimit = authoringDraft?.document.evaluationLimitIndex ?? evaluationLimitIndex;
  const localEvaluationRevision = authoringDraft ? currentSourceRevision : compiledDocumentRevision;
  const evaluationOptions = useMemo(
    () => buildEvaluationOptions({ compiledDocument: localEvaluationDocument, evaluationLimitIndex: localEvaluationLimit,purpose:"canvas-authoring" }),
    [localEvaluationDocument, localEvaluationLimit]
  );
  const currentHostGraph = useMemo(() => {
    const publication = multiDocumentGraphPublication;
    if (publication?.status !== "current") return null;
    const { graph } = publication;
    const authoritative = authoritativeHostSourceSnapshot;
    if (
      !graph.valid ||
      publication.documentVersion !== latestHostDocumentVersion ||
      authoritative?.documentVersion !== publication.documentVersion ||
      authoritative?.hostDocumentUri !== latestHostDocumentUri ||
      authoritative?.normalizedSource !== normalizedSourceFor(sourceText) ||
      !authoritative.hostDocumentUri ||
      publication.hostDocumentUri !== authoritative.hostDocumentUri ||
      graph.rootDocumentId !== authoritative.hostDocumentUri ||
      graph.rootSource.documentId !== graph.rootDocumentId ||
      graph.rootSource.normalizedSource !== authoritative.normalizedSource
    ) return null;
    return publication;
  }, [authoritativeHostSourceSnapshot, latestHostDocumentUri, latestHostDocumentVersion, multiDocumentGraphPublication, sourceText]);
  const missingDefinitionDisplay = useMemo<CanvasRefusalDisplayIdentity | null>(() => {
    const publication = multiDocumentGraphPublication;
    const authority = authoritativeHostSourceSnapshot;
    if (publication?.status !== "current" || publication.graph.valid ||
        !authority?.hostDocumentUri || publication.hostDocumentUri !== authority.hostDocumentUri ||
        publication.graph.rootDocumentId !== authority.hostDocumentUri ||
        publication.graph.rootSource.documentId !== authority.hostDocumentUri ||
        publication.documentVersion !== latestHostDocumentVersion || publication.documentVersion !== authority.documentVersion ||
        publication.graph.rootSource.normalizedSource !== authority.normalizedSource ||
        authority.normalizedSource !== normalizedSourceFor(sourceText) || authority.documentEpoch !== canvasDocumentEpoch ||
        !publication.graph.edges.some(edge => edge.status === "failed" && edge.failureReason === "missing")) return null;
    return { hostDocumentUri: authority.hostDocumentUri, graphRevision: publication.graph.revision,
      sourceRevision: publication.graph.rootSource.sourceRevision, documentEpoch: authority.documentEpoch };
  }, [authoritativeHostSourceSnapshot, canvasDocumentEpoch, latestHostDocumentVersion, multiDocumentGraphPublication, sourceText]);
  const lastMissingDefinitionDisplay = useRef<CanvasRefusalDisplayIdentity | null>(null);
  const publishMissingDefinitionDisplay = useCallback((gate: number, display: CanvasRefusalDisplayIdentity | null, documentVersion: number) => {
    lastMissingDefinitionDisplay.current = display;
    api.postMessage({ type: "canvasMissingDefinitionDisplay", gate, display, documentVersion, incarnationId: surfaceFeedbackIncarnationId });
  }, [api, surfaceFeedbackIncarnationId]);
  const emptyCopyDisplay = useMemo<CanvasRefusalDisplayIdentity | null>(() => {
    if (!currentHostGraph?.hostDocumentUri || authoritativeHostSourceSnapshot?.documentEpoch !== canvasDocumentEpoch) return null;
    return { hostDocumentUri: currentHostGraph.hostDocumentUri, graphRevision: currentHostGraph.graph.revision,
      sourceRevision: currentHostGraph.graph.rootSource.sourceRevision, documentEpoch: canvasDocumentEpoch };
  }, [currentHostGraph, authoritativeHostSourceSnapshot?.documentEpoch, canvasDocumentEpoch]);
  const lastEmptyCopyDisplay = useRef<CanvasRefusalDisplayIdentity | null>(null);
  const publishEmptyCopyDisplay = useCallback((gate: number, display: CanvasRefusalDisplayIdentity | null, documentVersion: number) => {
    lastEmptyCopyDisplay.current = display;
    api.postMessage({ type: "canvasEmptyCopyOffer", gate, display, documentVersion, incarnationId: surfaceFeedbackIncarnationId });
  }, [api, surfaceFeedbackIncarnationId]);
  const retireDefinitionRefusalFocus = useCallback(() => {
    const documentVersion = latestHostDocumentVersionRef.current;
    if (documentVersion !== null) {
      api.postMessage({ type: "canvasDefinitionRefusalFocusLost", documentVersion, incarnationId: surfaceFeedbackIncarnationId });
    }
  }, [api, surfaceFeedbackIncarnationId]);
  const multiDocumentRuntimeSnapshot = useMemo<VscodeMultiDocumentCanvasRuntimeSnapshot | null>(() => {
    if (!currentHostGraph?.canvasRuntime) return null;
    const { canvasRuntime: runtime, graph } = currentHostGraph;
    if (
      runtime.staleForCurrent ||
      runtime.graphRevision !== graph.revision ||
      runtime.rootDocumentId !== graph.rootDocumentId ||
      runtime.rootSourceRevision !== graph.rootSource.sourceRevision
    ) return null;
    return runtime;
  }, [currentHostGraph]);
  const activeMultiDocumentRuntimeSnapshot = multiDocumentRuntimeSnapshot?.identityOnly
    ? null
    : multiDocumentRuntimeSnapshot;
  const graphAuthoringDraft = Boolean(activeMultiDocumentRuntimeSnapshot?.unassignedReferenceDraft &&
    activeMultiDocumentRuntimeSnapshot.evaluationOnly && activeMultiDocumentRuntimeSnapshot.partialEvaluation);
  const localSourceIsCurrentAndValid =
    currentCompiledDocument.document !== null &&
    currentCompiledDocument.statementMap !== null &&
    currentCompiledDocument.spans.sourceMap.source === normalizedSourceFor(sourceText) &&
    currentCompiledDocument.spans.sourceMap.sourceRevision === currentSourceRevision &&
    normalizedSourceFor(lastGoodDocumentText) === normalizedSourceFor(sourceText);
  const authoritativeHostSourceIsApplied = Boolean(
    authoritativeHostSourceSnapshot &&
    latestHostDocumentVersion !== null &&
    authoritativeHostSourceSnapshot.documentVersion === latestHostDocumentVersion &&
    authoritativeHostSourceSnapshot.documentEpoch === canvasDocumentEpoch &&
    authoritativeHostSourceSnapshot.hostDocumentUri === latestHostDocumentUri
  );
  // Keep the empty Rust placeholder used by incomplete target-pick flows. It
  // cannot expose stale geometry, and this branch excludes imported sources.
  const invalidLocalEmptyPlaceholder =
    currentCompiledDocument.document === null &&
    currentCompiledDocument.spans.sourceMap.source === normalizedSourceFor(sourceText) &&
    currentCompiledDocument.spans.sourceMap.sourceRevision === currentSourceRevision &&
    normalizedSourceFor(lastGoodDocumentText) !== normalizedSourceFor(sourceText) &&
    elements.length === 0 &&
    !currentCompiledDocument.statements.some(statement => statement.kind === "import");
  const localEvaluationIsActive = authoritativeHostSourceIsApplied && !activeMultiDocumentRuntimeSnapshot &&
    (previewActive || localSourceIsCurrentAndValid || invalidLocalEmptyPlaceholder || Boolean(authoringDraft));
  const staleMultiDocumentRuntimeSnapshot = useMemo<VscodeMultiDocumentCanvasRuntimeSnapshot | null>(() => {
    const publication = currentHostGraph;
    const stale = publication?.canvasRuntime;
    const marker = stale?.staleForCurrent;
    if (
      !publication ||
      !stale ||
      !marker ||
      marker.status !== "stale" ||
      marker.graphRevision !== publication.graph.revision ||
      marker.sourceRevision !== publication.graph.rootSource.sourceRevision ||
      stale.rootDocumentId !== publication.graph.rootDocumentId ||
      stale.graphRevision >= publication.graph.revision ||
      stale.rootSourceRevision > publication.graph.rootSource.sourceRevision ||
      stale.identityOnly ||
      !stale.preparedRustEvaluation.rustEligible
    ) return null;
    return stale;
  }, [currentHostGraph]);
  useLayoutEffect(() => {
    if (!canvasOpenCaptureConfig) return;
    const documentVersion = latestHostDocumentVersion ?? canvasOpenCaptureConfig.expectedDocumentVersion;
    const currentIdentity: CanvasOpenPhaseIdentityPatch = {
      documentVersion,
      sourceRevision: currentHostGraph?.graph.rootSource.sourceRevision ?? sourceRevision,
      graphRevision: currentHostGraph?.graph.revision ?? null
    };
    currentCanvasOpenRustIdentityRef.current = currentIdentity;
    staleCanvasOpenRustIdentityRef.current = staleMultiDocumentRuntimeSnapshot ? {
      documentVersion,
      sourceRevision: staleMultiDocumentRuntimeSnapshot.rootSourceRevision,
      graphRevision: staleMultiDocumentRuntimeSnapshot.graphRevision
    } : currentIdentity;
  }, [canvasOpenCaptureConfig, currentHostGraph, latestHostDocumentVersion, sourceRevision, staleMultiDocumentRuntimeSnapshot]);
  const observeCurrentCanvasOpenRustRequest = useCallback((input: EvaluateDocumentInput) => {
    registerCanvasOpenRustPhaseIdentity(input, currentCanvasOpenRustIdentityRef.current);
  }, [registerCanvasOpenRustPhaseIdentity]);
  const observeStaleCanvasOpenRustRequest = useCallback((input: EvaluateDocumentInput) => {
    registerCanvasOpenRustPhaseIdentity(input, staleCanvasOpenRustIdentityRef.current);
  }, [registerCanvasOpenRustPhaseIdentity]);
  const selectedSourceEvaluationTransport = authoritativeHostSourceSnapshot
    ? rustTransport.automaticSourceTransport
    : rustTransport.transport;
  const sourceEvaluationTransport = useCanvasOpenPhaseAwareRustTransport(
    selectedSourceEvaluationTransport,
    canvasOpenCaptureConfigRef,
    observeCurrentCanvasOpenRustRequest
  );
  const [localNativeDragReceipt,setLocalNativeDragReceipt]=useState<{frame:{documentVersion:number;sourceRevision:number;graphRevision:null;evaluationRequestId:number};input:EvaluateDocumentInput}|null>(null);
  const localNativeDragFrame=localNativeDragReceipt?.frame;
  const localNativeDragSource=useRef<{documentVersion:number;hostDocumentUri:string;sourceRevision:number;incarnationId:string;
    statementIds:readonly (readonly [number,string])[]}|null>(null);
  const localRelativePathStationIds=useMemo(()=>{
    if(activeMultiDocumentRuntimeSnapshot||!isLastGoodDslDocument(localEvaluationDocument))return undefined;
    const proof=relativePathStationSourceProofFor(localEvaluationDocument);
    const ids=localEvaluationDocument.document.elements.filter(proof).map(element=>element.id);
    return ids.length?new Set(ids):undefined;
  },[activeMultiDocumentRuntimeSnapshot,localEvaluationDocument]);
  const localDragSourceIdentity=useMemo(()=>{
  if(!authoringDraft&&!previewActive&&localRelativePathStationIds?.size&&authoritativeHostSourceSnapshot?.hostDocumentUri&&
      authoritativeHostSourceSnapshot.documentVersion===latestHostDocumentVersion&&isLastGoodDslDocument(localEvaluationDocument)&&
      localEvaluationDocument.spans.sourceMap.source===authoritativeHostSourceSnapshot.normalizedSource&&
      localEvaluationDocument.statementMap.statementIdByStatementIndex){
    return {documentVersion:authoritativeHostSourceSnapshot.documentVersion,
      hostDocumentUri:authoritativeHostSourceSnapshot.hostDocumentUri,sourceRevision:localEvaluationDocument.spans.sourceMap.sourceRevision,
      incarnationId:surfaceFeedbackIncarnationId,statementIds:[...localEvaluationDocument.statementMap.statementIdByStatementIndex]};
  }
  return null;
  },[authoringDraft,previewActive,localRelativePathStationIds,authoritativeHostSourceSnapshot,latestHostDocumentVersion,localEvaluationDocument,surfaceFeedbackIncarnationId]);
  useLayoutEffect(()=>{localNativeDragSource.current=localDragSourceIdentity;},[localDragSourceIdentity]);
  const localEvaluationTransport = useCallback((input: EvaluateDocumentInput) => {
    const identity=localNativeDragSource.current;
    if(identity)rustTransport.setCanvasLocalDragIdentityForInput(input,identity);
    const result = sourceEvaluationTransport(input);
    const requestId = rustTransport.requestIdForInput(input);
    setLocalNativeDragReceipt(identity&&requestId!==null?{frame:{documentVersion:identity.documentVersion,sourceRevision:identity.sourceRevision,
      graphRevision:null,evaluationRequestId:requestId},input}:null);
    const requestRevision = localEvaluationRequestRevisionRef.current;
    localGeneratedRevealInputRef.current=requestId!==null&&requestRevision!==null?{
      input,requestRevision,documentVersion:latestHostDocumentVersionRef.current}:null;
    if (canvasOpenCaptureConfigRef.current && requestId !== null && requestRevision !== null) {
      setLocalRustRequestIdentity({ requestRevision, requestId });
    }
    return result;
  }, [rustTransport, sourceEvaluationTransport]);
  const savedRuntimeDependencyCount = currentHostGraph?.graph.dependencyFingerprints.length;
  const multiDocumentRuntimePresentation = useMemo(
    () => activeMultiDocumentRuntimeSnapshot
      ? canvasRuntimePresentationFor(activeMultiDocumentRuntimeSnapshot, savedRuntimeDependencyCount)
      : null,
    [activeMultiDocumentRuntimeSnapshot, savedRuntimeDependencyCount]
  );
  useEffect(() => {
    if (currentHostGraph) {
      evaluationOnlySourceRef.current = currentHostGraph.canvasRuntime?.evaluationOnly && currentHostGraph.hostDocumentUri
        ? {
            documentVersion: currentHostGraph.documentVersion,
            hostDocumentUri: currentHostGraph.hostDocumentUri,
            normalizedSource: currentHostGraph.graph.rootSource.normalizedSource
          }
        : null;
    }
    multiDocumentGraphPublicationRef.current = multiDocumentGraphPublication;
    multiDocumentRuntimePresentationRef.current = multiDocumentRuntimePresentation;
  }, [currentHostGraph, multiDocumentGraphPublication, multiDocumentRuntimePresentation]);
  const importedReleaseTransport = useCanvasOpenPhaseAwareRustTransport(
    rustTransport.importedCanvasReleaseTransport, canvasOpenCaptureConfigRef, observeCurrentCanvasOpenRustRequest
  );
  const quietExemptGraphRef = useRef<CurrentCanvasGraph | null>(null);
  const lastAdmittedGraphRef = useRef<CurrentCanvasGraph | null>(null);
  // Read authority for the first admission without making ACK/receipt/paint
  // updates dependencies of the runtime evaluation callback.
  useLayoutEffect(() => {
    const release = canvasDragReleaseHostStatus;
    const runtime = activeMultiDocumentRuntimeSnapshot;
    const graph = currentHostGraph;
    const source = authoritativeHostSourceSnapshot;
    // committedGraph is assigned only for the first exact publication whose
    // dependency fingerprints match the release's base (graphAdvances...).
    quietExemptGraphRef.current = graph && release && source && runtime &&
      release.committedGraph === graph && graph !== lastAdmittedGraphRef.current &&
      release.committedGraphRevision === runtime.graphRevision && runtime.graphRevision === graph.graph.revision &&
      runtime.rootSourceRevision === graph.graph.rootSource.sourceRevision &&
      graph.graph.dependencyFingerprints.length > 0 && release.baseGraph &&
      !runtime.rootOnly && !runtime.identityOnly && !runtime.evaluationOnly && !runtime.partialEvaluation &&
      !runtime.staleForCurrent && runtime.preparedRustEvaluation.rustEligible &&
      source.hostDocumentUri === release.rootDocumentId && runtime.rootDocumentId === release.rootDocumentId &&
      source.documentEpoch === release.documentEpoch && source.documentEpoch === canvasDocumentEpoch &&
      release.sourceRevision === currentSourceRevision &&
      source.documentVersion === graph.documentVersion &&
      source.documentVersion === release.authoritativeDocumentVersion &&
      (release.acknowledgedDocumentVersion === null || release.acknowledgedDocumentVersion === source.documentVersion) &&
      source.normalizedSource === normalizedSourceFor(release.sourceText)
      ? graph : null;
  }, [activeMultiDocumentRuntimeSnapshot, authoritativeHostSourceSnapshot, canvasDocumentEpoch,
    canvasDragReleaseHostStatus, currentHostGraph, currentSourceRevision]);
  const graphEvaluationTransport = useCallback((input: EvaluateDocumentInput) => {
    if (activeMultiDocumentRuntimeSnapshot && currentHostGraph) {
      rustTransport.setCanvasGraphIdentityForInput(input, {
        documentVersion: currentHostGraph.documentVersion,
        hostDocumentUri: activeMultiDocumentRuntimeSnapshot.rootDocumentId,
        graphRevision: activeMultiDocumentRuntimeSnapshot.graphRevision,
        sourceRevision: activeMultiDocumentRuntimeSnapshot.rootSourceRevision
      });
      if (activeMultiDocumentRuntimeSnapshot.preparedRustEvaluation.input === input) {
        const quietExempt = quietExemptGraphRef.current === currentHostGraph &&
          lastAdmittedGraphRef.current !== currentHostGraph;
        lastAdmittedGraphRef.current = currentHostGraph;
        if (quietExempt) return importedReleaseTransport(input);
      }
    }
    return sourceEvaluationTransport(input);
  }, [activeMultiDocumentRuntimeSnapshot, currentHostGraph, importedReleaseTransport, rustTransport, sourceEvaluationTransport]);
  const multiDocumentRuntimeEvaluationState = useVscodeMultiDocumentRuntimeEvaluation(
    activeMultiDocumentRuntimeSnapshot,
    graphEvaluationTransport
  );
  const staleRuntimeEvaluationTransport = useCanvasOpenPhaseAwareRustTransport(
    selectedSourceEvaluationTransport,
    canvasOpenCaptureConfigRef,
    observeStaleCanvasOpenRustRequest
  );
  const staleGraphEvaluationTransport = useCallback((input: EvaluateDocumentInput) => {
    const stale = currentHostGraph?.canvasRuntime?.staleForCurrent;
    if (stale && staleMultiDocumentRuntimeSnapshot && currentHostGraph.hostDocumentUri) {
      rustTransport.setCanvasStaleGraphIdentityForInput(input, {
        incarnationId: surfaceFeedbackIncarnationId,
        hostDocumentUri: currentHostGraph.hostDocumentUri,
        documentVersion: currentHostGraph.documentVersion,
        currentGraphRevision: stale.graphRevision,
        currentSourceRevision: stale.sourceRevision,
        oldGraphRevision: staleMultiDocumentRuntimeSnapshot.graphRevision,
        oldSourceRevision: staleMultiDocumentRuntimeSnapshot.rootSourceRevision
      });
    }
    return staleRuntimeEvaluationTransport(input);
  }, [currentHostGraph, staleMultiDocumentRuntimeSnapshot, rustTransport, staleRuntimeEvaluationTransport, surfaceFeedbackIncarnationId]);
  const staleMultiDocumentRuntimeEvaluationState = useVscodeMultiDocumentRuntimeEvaluation(
    staleMultiDocumentRuntimeSnapshot,
    staleGraphEvaluationTransport
  );
  const staleCanvasRuntimeReady = Boolean(
    staleMultiDocumentRuntimeSnapshot &&
    staleMultiDocumentRuntimeEvaluationState.status === "ready" &&
    staleMultiDocumentRuntimeEvaluationState.evaluationRevision === staleMultiDocumentRuntimeSnapshot.graphRevision &&
    staleMultiDocumentRuntimeEvaluationState.rustEligible &&
    staleMultiDocumentRuntimeEvaluationState.evaluation.errors.length === 0
  );
  const staleCopyEvaluationRequestId = staleCanvasRuntimeReady && staleMultiDocumentRuntimeSnapshot
    ? rustTransport.requestIdForInput(staleMultiDocumentRuntimeSnapshot.preparedRustEvaluation.input)
    : null;
  const staleCanvasReferenceCopyFrame = useMemo(() => {
    if (!staleCanvasRuntimeReady || !staleMultiDocumentRuntimeSnapshot || !currentHostGraph?.hostDocumentUri) return null;
    const runtime = staleMultiDocumentRuntimeSnapshot;
    if (staleCopyEvaluationRequestId === null) return null;
    return {
      incarnationId: surfaceFeedbackIncarnationId,
      hostDocumentUri: currentHostGraph.hostDocumentUri,
      documentVersion: currentHostGraph.documentVersion,
      currentGraphRevision: currentHostGraph.graph.revision,
      currentSourceRevision: currentHostGraph.graph.rootSource.sourceRevision,
      oldGraphRevision: runtime.graphRevision,
      oldSourceRevision: runtime.rootSourceRevision,
      evaluationRequestId: staleCopyEvaluationRequestId
    };
  }, [currentHostGraph, staleCanvasRuntimeReady, staleCopyEvaluationRequestId,
    staleMultiDocumentRuntimeSnapshot, surfaceFeedbackIncarnationId]);
  const staleMultiDocumentRuntimePresentation = useMemo(
    () => staleCanvasRuntimeReady && staleMultiDocumentRuntimeSnapshot
      ? canvasRuntimePresentationFor(staleMultiDocumentRuntimeSnapshot)
      : null,
    [staleCanvasRuntimeReady, staleMultiDocumentRuntimeSnapshot]
  );
  const staleCanvasPresentation = staleMultiDocumentRuntimeSnapshot && currentHostGraph?.canvasRuntime?.staleForCurrent
    ? {
        status: staleCanvasRuntimeReady
          ? "ready" as const
          : staleMultiDocumentRuntimeEvaluationState.status === "failed"
            ? "failed" as const
            : "loading" as const,
        currentGraphRevision: currentHostGraph.canvasRuntime.staleForCurrent.graphRevision,
        currentSourceRevision: currentHostGraph.canvasRuntime.staleForCurrent.sourceRevision,
        lastGoodGraphRevision: staleMultiDocumentRuntimeSnapshot.graphRevision,
        lastGoodSourceRevision: staleMultiDocumentRuntimeSnapshot.rootSourceRevision
      }
    : null;
  const localEvaluationState = useEvaluationEngine(
    localEvaluationElements,
    evaluationOptions,
    localEvaluationRevision,
    activeMultiDocumentRuntimeSnapshot ? undefined : authoringDraft ? rustTransport.transport : localEvaluationTransport,
    localEvaluationIsActive
  );
  useLayoutEffect(() => {
    localEvaluationRequestRevisionRef.current = localEvaluationState.evaluationRequestRevision;
  }, [localEvaluationState.evaluationRequestRevision]);
  // The evaluation hook preserves stale results for its default callers. At
  // the VS Code presentation boundary, an empty current Source (including the
  // incomplete target-pick placeholder) must not paint the prior document's
  // geometry while the matching empty evaluation is pending.
  const localPresentationEvaluationState =
    localEvaluationState.isStale && (authoringDraft ||
      (elements.length === 0 && (localSourceIsCurrentAndValid || invalidLocalEmptyPlaceholder)))
      ? { ...localEvaluationState, evaluation: emptyEvaluationResult(localEvaluationElements, evaluationOptions) }
      : localEvaluationState;
  const evaluationState = activeMultiDocumentRuntimeSnapshot
    ? multiDocumentRuntimeEvaluationState
    : localPresentationEvaluationState;
  const graphPublication = multiDocumentGraphPublication?.status === "current"
    ? multiDocumentGraphPublication
    : null;
  const graphSnapshot = graphPublication?.graph ?? null;
  const runtimeSnapshot = activeMultiDocumentRuntimeSnapshot;
  const runtimeRootId = authoritativeHostSourceSnapshot?.hostDocumentUri;
  const rootSourceRevision = graphSnapshot?.rootSource.sourceRevision ?? null;
  const graphCurrent = Boolean(
    graphPublication &&
    latestHostDocumentVersion !== null &&
    graphPublication.documentVersion === latestHostDocumentVersion &&
    graphPublication.hostDocumentUri === runtimeRootId &&
    graphSnapshot?.rootDocumentId === runtimeRootId
  );
  const sourceMatchesCurrentDocument = Boolean(
    graphCurrent &&
    authoritativeHostSourceSnapshot?.documentVersion === latestHostDocumentVersion &&
    authoritativeHostSourceSnapshot.normalizedSource === normalizedSourceFor(sourceText) &&
    graphSnapshot?.rootSource.normalizedSource === normalizedSourceFor(sourceText) &&
    graphSnapshot.rootSource.sourceRevision === rootSourceRevision
  );
  const localEvaluationIsCurrent = Boolean(
    localEvaluationState.evaluationRevision === compiledDocumentRevision &&
    evaluationStateIsCurrentFor(localEvaluationState, compiledDocumentRevision)
  );
  const verifiedLocalFrameGraphAssociation = useMemo(() => {
    if (!currentHostGraph || !currentHostGraph.hostDocumentUri ||
        (currentHostGraph.canvasRuntime
          ? currentHostGraph.canvasRuntime.identityOnly !== true
          : currentHostGraph.graph.nodes.length !== 1) ||
        runtimeSnapshot || !graphCurrent || !sourceMatchesCurrentDocument || !graphSnapshot?.valid ||
        !authoritativeHostSourceSnapshot || !localEvaluationIsCurrent) return null;
    return {
      normalizedSource: authoritativeHostSourceSnapshot.normalizedSource,
      localExampleCopyOccurrences: currentHostGraph.localExampleCopyOccurrences,
      graphIdentity: {
        hostDocumentUri: currentHostGraph.hostDocumentUri,
        graphRevision: currentHostGraph.graph.revision,
        sourceRevision: currentHostGraph.graph.rootSource.sourceRevision
      }
    };
  }, [
    authoritativeHostSourceSnapshot,
    currentHostGraph,
    graphCurrent,
    graphSnapshot,
    localEvaluationIsCurrent,
    runtimeSnapshot,
    sourceMatchesCurrentDocument
  ]);
  const hoverPublisher = useMemo(() => createCanvasHoverPublisher(message => api.postMessage(message)), [api]);
  const publishHover = hoverPublisher.publish;
  useLayoutEffect(() => {
    const source = authoritativeHostSourceSnapshot;
    if (!source?.hoverSourceGeneration || !authoritativeHostSourceIsApplied ||
        source.normalizedSource !== normalizedSourceFor(sourceText) || previewActive ||
        surfaceCompilerFailure?.documentVersion === source.documentVersion) {
      publishHover(undefined, undefined);
      return;
    }
    const authority = {
      sourceGeneration: source.hoverSourceGeneration,
      documentVersion: source.documentVersion,
      incarnationId: surfaceFeedbackIncarnationId
    };
    if (activeMultiDocumentRuntimeSnapshot) {
      const runtime = activeMultiDocumentRuntimeSnapshot;
      const rustRequestId = rustTransport.requestIdForInput(runtime.preparedRustEvaluation.input);
      if (rustRequestId === null || !currentHostGraph || !runtime.preparedRustEvaluation.rustEligible ||
          !canvasHoverCompletionIsCurrent(multiDocumentRuntimeEvaluationState, runtime.graphRevision)) {
        publishHover(authority, undefined);
        return;
      }
      const evaluation = multiDocumentRuntimeEvaluationState.evaluation;
      publishHover(authority, {
        result: evaluation,
        artifact: runtime,
        evaluation: {
          kind: "graph",
          graph: {
            hostDocumentUri: runtime.rootDocumentId,
            graphRevision: runtime.graphRevision,
            sourceRevision: runtime.rootSourceRevision
          },
          rustRequestId
        },
        targets: () => canvasHoverTargets(runtime.preparedRustEvaluation.input.elements, evaluation,
          graphCanvasHoverOwners(runtime), !!(runtime.partialEvaluation || runtime.evaluationOnly))
      });
      return;
    }
    const imports = currentCompiledDocument.statements.some(statement => statement.kind === "import");
    const association = imports || currentHostGraph?.canvasRuntime?.identityOnly
      ? verifiedLocalFrameGraphAssociation?.graphIdentity : undefined;
    if (!localSourceIsCurrentAndValid || (imports && !association) ||
        !canvasHoverCompletionIsCurrent(localEvaluationState, compiledDocumentRevision)) {
      publishHover(authority, undefined);
      return;
    }
    const evaluation = localEvaluationState.evaluation;
    publishHover(authority, {
      result: evaluation,
      artifact: currentCompiledDocument,
      evaluation: { kind: "local", ...(association ? { association } : {}) },
      targets: () => canvasHoverTargets(currentCompiledDocument.document?.elements ?? [], evaluation,
        localCanvasHoverOwners(currentCompiledDocument), false)
    });
  }, [activeMultiDocumentRuntimeSnapshot, authoritativeHostSourceIsApplied, authoritativeHostSourceSnapshot,
    compiledDocumentRevision, currentCompiledDocument, currentHostGraph, localEvaluationState, localSourceIsCurrentAndValid,
    multiDocumentRuntimeEvaluationState, previewActive, publishHover, rustTransport, sourceText,
    surfaceCompilerFailure, surfaceFeedbackIncarnationId, verifiedLocalFrameGraphAssociation]);

  const graphMatchesRuntime = Boolean(
    runtimeSnapshot
      ? graphCurrent &&
        graphSnapshot &&
        runtimeSnapshot.graphRevision === graphSnapshot.revision &&
        runtimeSnapshot.rootDocumentId === graphSnapshot.rootDocumentId &&
        runtimeSnapshot.rootSourceRevision === graphSnapshot.rootSource.sourceRevision &&
        runtimeSnapshot.preparedRustEvaluation.rustEligible
      : graphCurrent &&
        sourceMatchesCurrentDocument &&
        graphSnapshot?.valid &&
        graphSnapshot.dependencyFingerprints.length === 0 &&
        localEvaluationState.source === "rust" &&
        localEvaluationState.rustEligible &&
        localEvaluationIsCurrent
  );
  const canvasOpenFrameEvidence: Omit<CanvasOpenFrameEvidence, "drawablePrimitiveCount"> | null = canvasOpenCaptureConfig ? {
    runId: canvasOpenCaptureConfig.runId,
    openId: canvasOpenCaptureConfig.openId,
    documentToken: canvasOpenCaptureConfig.documentToken,
    documentVersion: latestHostDocumentVersion,
    sourceRevision: rootSourceRevision,
    graphRevision: graphSnapshot?.revision ?? null,
    rustEvaluationRequestId: runtimeSnapshot
      ? rustTransport.requestIdForInput(runtimeSnapshot.preparedRustEvaluation.input)
      : localRustRequestIdentity !== null &&
        localRustRequestIdentity.requestRevision === localEvaluationState.evaluationRequestRevision
        ? localRustRequestIdentity.requestId
        : null,
    activeDocumentMatches: Boolean(
      canvasOpenCaptureConfig &&
      latestHostDocumentVersion === canvasOpenCaptureConfig.expectedDocumentVersion &&
      authoritativeHostSourceSnapshot?.documentVersion === latestHostDocumentVersion
    ),
    sourceMatchesCurrentDocument,
    graphCurrent,
    graphValid: graphSnapshot?.valid ?? false,
    graphMatchesRuntime,
    dependencyCount: graphSnapshot?.dependencyFingerprints.length ?? null,
    rustStatus: evaluationState.status,
    rustSource: evaluationState.source,
    rustEligible: evaluationState.rustEligible,
    evaluationIsCurrent: Boolean(
      runtimeSnapshot
        ? multiDocumentRuntimeEvaluationState.evaluationRevision === runtimeSnapshot.graphRevision &&
          evaluationStateIsCurrentFor(multiDocumentRuntimeEvaluationState, runtimeSnapshot.graphRevision)
        : localEvaluationIsCurrent
    ),
    evaluationErrorCount: evaluationState.evaluation.errors.length,
    lastGoodFallback: runtimeSnapshot !== null && Boolean(
      staleMultiDocumentRuntimeSnapshot ||
      graphPublication?.canvasRuntime?.staleForCurrent ||
      graphPublication?.canvasRuntime?.identityOnly
    ),
    placeholderPaint: Boolean(
      runtimeSnapshot
        ? multiDocumentRuntimeEvaluationState.status !== "ready" ||
          multiDocumentRuntimeEvaluationState.evaluationRevision !== runtimeSnapshot.graphRevision
        : localEvaluationState.status !== "ready" ||
          localEvaluationState.source !== "rust" ||
          !localEvaluationIsCurrent
    ),
    runtimeElementCount: multiDocumentRuntimePresentation?.elements.length ?? elements.length,
    computedGeometryCount: evaluationState.evaluation.computedGeometry.size,
    evaluationRequestRevision: runtimeSnapshot
      ? multiDocumentRuntimeEvaluationState.evaluationRequestRevision
      : localEvaluationState.evaluationRequestRevision,
    renderSurface: null,
    webviewUserAgent: typeof navigator === "undefined" ? "unknown" : navigator.userAgent
  } : null;
  useLayoutEffect(() => {
    if (!canvasOpenCaptureConfig || !canvasOpenFrameEvidence) return;
    const identity = {
      documentVersion: canvasOpenFrameEvidence.documentVersion,
      sourceRevision: canvasOpenFrameEvidence.sourceRevision,
      graphRevision: canvasOpenFrameEvidence.graphRevision
    };
    if (currentHostGraph && graphCurrent && sourceMatchesCurrentDocument) {
      recordCanvasOpenWebviewPhaseOnce("graphPublicationAccepted", identity);
    }
    if (multiDocumentRuntimePresentation && graphCurrent && sourceMatchesCurrentDocument) {
      recordCanvasOpenWebviewPhaseOnce("runtimePresentationAvailable", identity);
    }
    if (
      canvasOpenFrameEvidence.rustEvaluationRequestId !== null &&
      canvasOpenFrameEvidence.graphMatchesRuntime &&
      canvasOpenFrameEvidence.evaluationIsCurrent &&
      canvasOpenFrameEvidence.rustStatus === "ready" &&
      canvasOpenFrameEvidence.rustSource === "rust" &&
      canvasOpenFrameEvidence.rustEligible &&
      canvasOpenFrameEvidence.evaluationErrorCount === 0
    ) {
      recordCanvasOpenWebviewPhaseOnce("currentRustEvaluationReady", {
        ...identity,
        rustEvaluationRequestId: canvasOpenFrameEvidence.rustEvaluationRequestId
      });
    }
  });
  const pairedCanvasOpenGeometryRef=useRef<(() => ReturnType<typeof legacyPairedCanvasGeometry>)|undefined>(undefined);
  useLayoutEffect(() => {
    if (canvasOpenFrameEvidence) canvasOpenFrameEvidenceRef.current = canvasOpenFrameEvidence;
    pairedCanvasOpenGeometryRef.current=canvasOpenCaptureConfig?.capturePairedGeometry&&multiDocumentRuntimePresentation
      ?()=>legacyPairedCanvasGeometry(multiDocumentRuntimePresentation.elements,evaluationState.evaluation.computedGeometry,multiDocumentRuntimePresentation.moduleMaterialization)
      :undefined;
  });
  useLayoutEffect(() => {
    if (!canvasOpenCaptureConfig) return;
    const observer = createCanvasOpenFrameObserver({
      getCurrentEvidence: () => canvasOpenFrameEvidenceRef.current,
      requestAnimationFrame: (callback) => window.requestAnimationFrame(callback),
      now: () => performance.now(),
      pairedGeometryAtAcknowledgement:()=>pairedCanvasOpenGeometryRef.current?.(),
      postPairedSourceReaction:reaction=>{if(document.visibilityState==="visible")api.postMessage({type:"canvasOpenPairedSourceReaction",...reaction})},
      postAcknowledgement: (acknowledgement) => api.postMessage({
        type: "canvasOpenFrameAcknowledgement",
        acknowledgement
      }),
      phaseEvidenceAtAcknowledgement: (identity, atMs) => {
        canvasOpenPhaseRecorderRef.current?.record("rafAcknowledgementBoundary", {
          documentVersion: identity.documentVersion,
          sourceRevision: identity.sourceRevision,
          graphRevision: identity.graphRevision,
          rustEvaluationRequestId: identity.rustEvaluationRequestId
        }, atMs);
        return canvasOpenPhaseRecorderRef.current?.evidence() ?? { clockOrigin: "webview", events: [] };
      },
      postStatus: (status) => api.postMessage({
        type: "canvasOpenFrameStatus",
        ...status
      })
    });
    canvasOpenFrameObserverRef.current = observer;
    observer.configure(canvasOpenCaptureConfig);
    if(canvasOpenCaptureConfig.pairedSourceEdit)api.postMessage({type:"canvasOpenPairedSourceArmed",runId:canvasOpenCaptureConfig.runId,
      openId:canvasOpenCaptureConfig.openId,documentToken:canvasOpenCaptureConfig.documentToken});
    return () => {
      observer.dispose();
      if (canvasOpenFrameObserverRef.current === observer) canvasOpenFrameObserverRef.current = null;
    };
  }, [api, canvasOpenCaptureConfig]);
  const notifyCanvasOpenDraw = useCallback((draw: {
    drawablePrimitiveCount: number;
    isCurrentDraw: boolean;
    isProjectedDraw: boolean;
  }) => {
    canvasOpenFrameEvidenceRef.current = {
      ...canvasOpenFrameEvidenceRef.current,
      renderSurface: canvasOpenRenderSurfaceFor(canvasFocusRef.current)
    };
    const evidence = canvasOpenFrameEvidenceRef.current;
    if (draw.isCurrentDraw && !draw.isProjectedDraw) {
      recordCanvasOpenWebviewPhaseOnce("productionDrawCompleted", {
        documentVersion: evidence.documentVersion,
        sourceRevision: evidence.sourceRevision,
        graphRevision: evidence.graphRevision,
        rustEvaluationRequestId: evidence.rustEvaluationRequestId
      });
    }
    canvasOpenFrameObserverRef.current?.notifyProductionDrawCompleted(
      draw.drawablePrimitiveCount,
      draw.isCurrentDraw,
      draw.isProjectedDraw
    );
  }, [recordCanvasOpenWebviewPhaseOnce]);
  useLayoutEffect(() => {
    const capture = nativeReleaseCaptureRef.current;
    if (!capture || !currentHostGraph?.hostDocumentUri || currentHostGraph.documentVersion === null ||
        !graphMatchesRuntime || evaluationState.status !== "ready" || evaluationState.source !== "rust" ||
        evaluationState.isStale) return;
    capture.observeRustReady({
      rootUri: currentHostGraph.hostDocumentUri, documentVersion: currentHostGraph.documentVersion,
      sourceRevision: currentHostGraph.graph.rootSource.sourceRevision, graphRevision: currentHostGraph.graph.revision,
      evaluationRequestRevision: evaluationState.evaluationRequestRevision
    });
  }, [currentHostGraph, evaluationState, graphMatchesRuntime]);

  const evaluationRef = useRef(evaluationState.evaluation);
  const evaluationStateRef = useRef(evaluationState);
  useEffect(() => {
    evaluationRef.current = evaluationState.evaluation;
    evaluationStateRef.current = evaluationState;
    const deferredCanvasNavigation = deferredCanvasNavigationRequestRef.current;
    if (deferredCanvasNavigation) {
      if (latestCanvasNavigationRequestRef.current !== deferredCanvasNavigation.requestId) {
        deferredCanvasNavigationRequestRef.current = null;
      } else {
        const runtimePresentation = multiDocumentRuntimePresentationRef.current;
        const graphReady = deferredCanvasNavigation.graphRevision === undefined || (
          runtimePresentation?.graphRevision === deferredCanvasNavigation.graphRevision &&
          runtimePresentation.rootSourceRevision === deferredCanvasNavigation.sourceRevision
        );
        const presentationRevision = runtimePresentation?.graphRevision ?? compiledDocumentRevision;
        if (graphReady && evaluationStateIsCurrentFor(evaluationState, presentationRevision)) {
          deferredCanvasNavigationRequestRef.current = null;
          window.dispatchEvent(new MessageEvent("message", { data: deferredCanvasNavigation }));
        }
      }
    }
    const deferredInlineModuleSelection = deferredInlineModuleSelectionRequestRef.current;
    if (
      deferredInlineModuleSelection &&
      evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision)
    ) {
      deferredInlineModuleSelectionRequestRef.current = null;
      window.dispatchEvent(new MessageEvent("message", { data: deferredInlineModuleSelection }));
    }
  }, [compiledDocumentRevision, evaluationState, multiDocumentRuntimePresentation]);

  const restoreCanvasFocus = useCallback((afterFocus?: () => void) => {
    queueMicrotask(() => {
      canvasFocusRef.current?.focus();
      afterFocus?.();
    });
  }, []);

  const tryCompleteCanvasFocus = useCallback((requestId: number) => {
    if (pendingCanvasFocusRequestRef.current !== requestId) return;
    if (latestCanvasNavigationRequestRef.current !== requestId) {
      pendingCanvasFocusRequestRef.current = null;
      return;
    }
    const viewport = canvasFocusRef.current;
    if (!viewport) return;
    viewport.focus();
    if (pendingCanvasFocusRequestRef.current !== requestId) return;
    if (latestCanvasNavigationRequestRef.current !== requestId) return;
    if (!document.hasFocus() || document.activeElement !== viewport) return;
    pendingCanvasFocusRequestRef.current = null;
    latestCanvasNavigationRequestRef.current = null;
    api.postMessage({ type: "canvasNavigationResult", requestId, status: "focused" });
  }, [api]);

  useEffect(() => {
    const onWindowFocus = () => {
      const requestId = pendingCanvasFocusRequestRef.current;
      if (requestId !== null) tryCompleteCanvasFocus(requestId);
    };
    window.addEventListener("focus", onWindowFocus);
    return () => {
      window.removeEventListener("focus", onWindowFocus);
      pendingCanvasFocusRequestRef.current = null;
    };
  }, [tryCompleteCanvasFocus]);

  const completePendingCanvasSourceCommit = useCallback(() => {
    const pending = pendingCanvasSourceCommitRef.current;
    if (!pending || !pending.accepted || pending.authoritativeDocumentVersion === null) return false;
    pendingCanvasSourceCommitRef.current = null;
    api.postMessage({type:"canvasNativeEditFence",incarnationId:surfaceFeedbackIncarnationId,busy:Boolean(drawingCanvasRef.current?.hasUnsettledNativeEdit?.())});
    return true;
  }, [api,surfaceFeedbackIncarnationId]);

  const currentGraphIsEvaluationOnly = useCallback((documentVersion: number) => {
    const partial = evaluationOnlySourceRef.current;
    const source = lastAuthoritativeHostSourceSnapshotRef.current;
    return partial?.documentVersion === documentVersion && source?.documentVersion === documentVersion &&
      partial.hostDocumentUri === source.hostDocumentUri && partial.normalizedSource === source.normalizedSource;
  }, []);

  const postCanvasCommit = useCallback((
    operationId?: number,
    coordinatePointConversionRequestId?: number,
    sourceTextOverride?: string,
    graphAuthority?: VscodeCanvasGraphCommitAuthority,
    releaseTarget?: CanvasDragReleaseTarget,
    sourceBaseReference?:string
  ) => {
    const expectedDocumentVersion = latestHostDocumentVersionRef.current;
    if (expectedDocumentVersion === null || currentGraphIsEvaluationOnly(expectedDocumentVersion)) return false;
    const sourceText = sourceTextOverride ?? useCadDocumentStore.getState().sourceText;
    const sourceUpdate = useCadDocumentStore.getState().sourceUpdate;
    const mutationKind = sourceUpdate.kind === "model-patch"
      ? "model-patch"
      : sourceUpdate.kind === "text-insertion"
        ? "text-insertion"
        : "reset";
    const expectedSourceText = normalizedSourceFor(sourceText);
    const previousSourceText = lastAuthoritativeHostSourceSnapshotRef.current?.normalizedSource ?? "";
    const hostDocumentUri = lastAuthoritativeHostSourceSnapshotRef.current?.hostDocumentUri;
    let nativeReleaseCapture: ReturnType<NativeCanvasReleaseWebview["takeReleaseCommit"]> = null;
    if (benchmarkConfig) {
      const capture = nativeReleaseCaptureRef.current;
      if (!benchmarkConfig.nativeRelease || capture?.runId !== benchmarkConfig.runId || !hostDocumentUri ||
          !releaseTarget || operationId === undefined || coordinatePointConversionRequestId !== undefined ||
          mutationKind !== "model-patch") return false;
      nativeReleaseCapture = capture.takeReleaseCommit({
        document: { rootUri: hostDocumentUri, documentVersion: expectedDocumentVersion },
        elementId: releaseTarget.elementId, operationId, source: sourceText
      });
      if (!nativeReleaseCapture) return false;
    }
    pendingCanvasSourceCommitRef.current = {
      operationId: operationId ?? null,
      expectedDocumentVersion,
      previousSourceText,
      expectedSourceText,
      accepted: operationId === undefined,
      authoritativeDocumentVersion: null
    };
    api.postMessage({type:"canvasNativeEditFence",incarnationId:surfaceFeedbackIncarnationId,busy:true});
    const publication = multiDocumentGraphPublicationRef.current;
    const baseGraph = publication?.status === "current" && publication.documentVersion === expectedDocumentVersion
      ? publication
      : null;
    setCanvasDragReleaseHostStatus(releaseTarget && operationId !== undefined
      ? {
          operationId, expectedDocumentVersion, authoritativeDocumentVersion: null, acknowledgedDocumentVersion: null,
          sourceText, sourceRevision: useCadDocumentStore.getState().currentSourceRevision,
          documentEpoch: canvasDocumentEpochRef.current,
          rootDocumentId: lastAuthoritativeHostSourceSnapshotRef.current?.hostDocumentUri ?? null,
          baseEvaluationRevision: evaluationStateRef.current.evaluationRevision,
          baseEvaluationRequestRevision: evaluationStateRef.current.evaluationRequestRevision,
          baseSourceText: previousSourceText, baseGraph, committedGraph: null, committedGraphRevision: null,
          target: releaseTarget
        }
      : null);
    if(releaseTarget&&!benchmarkConfig&&mutationKind==="model-patch"&&operationId!==undefined)pairedDragObserverRef.current?.release(releaseTarget.elementId,operationId);
    api.postMessage({
      type: "canvasCommit",
      sourceText,
      expectedDocumentVersion,
      ...(lastAuthoritativeHostSourceSnapshotRef.current?.hostDocumentUri
        ? { hostDocumentUri: lastAuthoritativeHostSourceSnapshotRef.current.hostDocumentUri }
        : {}),
      ...(graphAuthority ? { graphAuthority } : {}),
      ...(nativeReleaseCapture ? { nativeReleaseCapture } : {}),
      ...(releaseTarget && !benchmarkConfig && mutationKind === "model-patch" && operationId !== undefined
        ? { dragOrigin: { incarnationId: surfaceFeedbackIncarnationId } } : {}),
      mutationKind,
      ...(sourceUpdate.kind === "text-insertion" ? {
        textInsertion: {
          originalSourceText: sourceUpdate.originalSourceText,
          offset: sourceUpdate.offset,
          insertedText: sourceUpdate.insertedText
        }
      } : {}),
      ...(operationId === undefined ? {} : { operationId }),
      ...(coordinatePointConversionRequestId === undefined ? {} : { coordinatePointConversionRequestId }),
      ...(operationId!==undefined&&pendingCanvasFreePointCommitRef.current?.requestId===operationId
        ?{coordinatePointCreationRequestId:operationId}:{}),
      ...(sourceBaseReference===undefined?{}:{coordinatePointConversionBaseReference:sourceBaseReference}),
      ...(sourceUpdate.kind === "model-patch" ? { splices: sourceUpdate.splices } : {})
    });
    return true;
  }, [api, benchmarkConfig, currentGraphIsEvaluationOnly, surfaceFeedbackIncarnationId]);

  const currentHostSourceAuthorityFor = useCallback((expectedDocumentVersion: number) => {
    const state = useCadDocumentStore.getState();
    const normalizedSource = normalizedSourceFor(state.sourceText);
    const authoritative = lastAuthoritativeHostSourceSnapshotRef.current;
    if (
      latestHostDocumentVersionRef.current !== expectedDocumentVersion ||
      authoritative?.documentVersion !== expectedDocumentVersion ||
      authoritative.normalizedSource !== normalizedSource
    ) return null;
    return {
      state,
      source: { normalizedSource, hostDocumentUri: authoritative.hostDocumentUri }
    };
  }, []);

  const canvasAuthorityRejectionErrorFor = useCallback((expectedDocumentVersion: number): string => {
    const authority = lastAuthoritativeHostSourceSnapshotRef.current;
    if (
      latestHostDocumentVersionRef.current !== expectedDocumentVersion ||
      authority?.documentVersion !== expectedDocumentVersion ||
      authority.normalizedSource !== normalizedSourceFor(useCadDocumentStore.getState().sourceText)
    ) return staleSourceAnchorError;
    const publication = multiDocumentGraphPublicationRef.current;
    if (!authority.hostDocumentUri || !publication) return importedGraphAuthorityError;
    if (
      publication.hostDocumentUri !== authority.hostDocumentUri ||
      (publication.status === "current" && publication.graph.rootDocumentId !== authority.hostDocumentUri)
    ) return importedGraphUriError;
    if (publication.status !== "current" || !publication.graph.valid) return importedGraphAuthorityError;
    if (publication.graph.rootSource.normalizedSource !== authority.normalizedSource) {
      return "Canvas editing was rejected because the imported graph does not match the current Source.";
    }
    return staleSourceAnchorError;
  }, [importedGraphAuthorityError, importedGraphUriError, staleSourceAnchorError]);

  const currentAuthoritativeDocument = useCallback((expectedDocumentVersion: number) => {
    const currentHostSource = currentHostSourceAuthorityFor(expectedDocumentVersion);
    if (!currentHostSource || currentGraphIsEvaluationOnly(expectedDocumentVersion)) return null;
    const compiled = effectiveCompiledDocument(currentHostSource.state);
    if (
      !compiled.document ||
      !compiled.statementMap ||
      compiled.spans.sourceMap.source !== currentHostSource.source.normalizedSource ||
      compiled.spans.sourceMap.sourceRevision !== currentHostSource.state.doc.statementMap.sourceRevision
    ) return null;
    return {
      state: currentHostSource.state,
      compiled,
      source: {
        normalizedSource: currentHostSource.source.normalizedSource,
        hostDocumentUri: currentHostSource.source.hostDocumentUri,
        sourceRevision: compiled.spans.sourceMap.sourceRevision
      }
    };
  }, [currentGraphIsEvaluationOnly, currentHostSourceAuthorityFor]);

  const currentCanvasReferenceCopyRuntime = useCallback((expectedVersion: number) => {
    const host = currentHostSourceAuthorityFor(expectedVersion);
    const publication = multiDocumentGraphPublicationRef.current;
    const runtime = publication?.status === "current" ? publication.canvasRuntime : null;
    const present = multiDocumentRuntimePresentationRef.current;
    if (!host || !runtime || !present || runtime.identityOnly || runtime.staleForCurrent ||
      publication?.status !== "current" || !publication.graph.valid || publication.documentVersion !== expectedVersion ||
      publication.hostDocumentUri !== host.source.hostDocumentUri || runtime.rootDocumentId !== host.source.hostDocumentUri ||
      publication.graph.rootSource.normalizedSource !== host.source.normalizedSource ||
      present.graphRevision !== runtime.graphRevision || present.rootSourceRevision !== runtime.rootSourceRevision ||
      !evaluationStateIsCurrentFor(evaluationStateRef.current, runtime.graphRevision)) return null;
    const evaluationRequestId = rustTransport.requestIdForInput(runtime.preparedRustEvaluation.input);
    if (evaluationRequestId === null) return null;
    return { runtime, present, evaluationRequestId };
  }, [currentHostSourceAuthorityFor, rustTransport]);

  const generatedSelectionGeneration = useRef(0);
  const publishedGeneratedSelection = useRef<{
    proof: CanvasGeneratedSelectionProof;
    isStillSelected: () => boolean;
  } | null>(null);
  const lastGeneratedDefinitionRequest = useRef<{
    requestId: number;
    generation: number;
    runtimeElementId: string;
    range: ReturnType<typeof queryDslCanvasSourceDefinition>;
  } | null>(null);
  const publishGeneratedSelection = useCallback((
    draft: CanvasGeneratedSelectionDraft | null, isStillSelected?: () => boolean
  ): CanvasGeneratedSelectionProof | null => {
    const previous = publishedGeneratedSelection.current;
    if (!draft && !previous) return null;
    const generation = ++generatedSelectionGeneration.current;
    const proof = draft && isStillSelected ? { ...draft, generation } : null;
    publishedGeneratedSelection.current = proof && isStillSelected ? { proof, isStillSelected } : null;
    lastGeneratedDefinitionRequest.current = null;
    api.postMessage({
      type: "canvasGeneratedSelection", generation,
      incarnationId: draft?.incarnationId ?? previous?.proof.incarnationId ?? surfaceFeedbackIncarnationId,
      proof
    });
    return proof;
  }, [api, surfaceFeedbackIncarnationId]);

  const currentGeneratedDefinitionProof = useCallback((generation: number): CanvasGeneratedSelectionProof | null => {
    const current = publishedGeneratedSelection.current;
    const proof = current?.proof;
    if (!current || !proof?.canDefine || proof.generation !== generation || !current.isStillSelected() ||
        isEditableFocusTarget(document.activeElement) || proof.documentEpoch !== canvasDocumentEpochRef.current ||
        proof.incarnationId !== surfaceFeedbackIncarnationId ||
        pendingCanvasSourceCommitRef.current !== null ||
        useCadDocumentStore.getState().currentSourceRevision !== proof.sourceRevision ||
        proof.evaluationRequestRevision !== evaluationStateRef.current.evaluationRequestRevision) return null;
    const source = currentHostSourceAuthorityFor(proof.documentVersion);
    if (!source || source.source.hostDocumentUri !== proof.hostDocumentUri ||
        source.source.normalizedSource !== proof.normalizedSource) return null;
    if (proof.graph) {
      const graph = currentCanvasReferenceCopyRuntime(proof.documentVersion);
      return graph && graph.runtime.graphRevision === proof.graph.graphRevision &&
        graph.runtime.rootSourceRevision === proof.graph.sourceRevision &&
        graph.evaluationRequestId === proof.graph.evaluationRequestId ? proof : null;
    }
    const publication = multiDocumentGraphPublicationRef.current;
    if (publication) {
      if (publication.status !== "current" || !publication.graph.valid ||
          publication.documentVersion !== proof.documentVersion ||
          publication.hostDocumentUri !== proof.hostDocumentUri ||
          publication.graph.rootSource.normalizedSource !== proof.normalizedSource ||
          (publication.canvasRuntime && !publication.canvasRuntime.identityOnly) ||
          proof.localGraph?.graphRevision !== publication.graph.revision ||
          proof.localGraph?.sourceRevision !== publication.graph.rootSource.sourceRevision ||
          proof.localGraph?.identityOnly !== (publication.canvasRuntime?.identityOnly === true)) return null;
    } else if (proof.localGraph) return null;
    return currentAuthoritativeDocument(proof.documentVersion) ? proof : null;
  }, [currentAuthoritativeDocument, currentCanvasReferenceCopyRuntime, currentHostSourceAuthorityFor, surfaceFeedbackIncarnationId]);

  const isCanvasReferenceCopyAuthorityCurrent = useCallback((identity: Omit<CanvasReferenceCopyIdentity, "generation">) => {
    const host = currentHostSourceAuthorityFor(identity.documentVersion);
    if (!host || identity.incarnationId !== surfaceFeedbackIncarnationId || host.source.hostDocumentUri !== identity.hostDocumentUri ||
      host.source.normalizedSource !== identity.normalizedSource) return false;
    if (!currentCanvasReferenceCopyGeneratedFrame(identity, evaluationStateRef.current?.evaluationRequestRevision,
        useCadDocumentStore.getState().currentSourceRevision)) return false;
    const publication = multiDocumentGraphPublicationRef.current;
    if (publication && (publication.status !== "current" || !publication.graph.valid ||
      publication.documentVersion !== identity.documentVersion || publication.hostDocumentUri !== identity.hostDocumentUri ||
      publication.graph.rootSource.normalizedSource !== identity.normalizedSource)) return false;
    if (identity.staleGraph) {
      const stale = identity.staleGraph;
      const runtime = publication?.status === "current" ? publication.canvasRuntime : null;
      return !identity.graph && !identity.localGraph && staleCanvasReferenceCopyFrame !== null &&
        publication?.status === "current" && runtime !== null && runtime !== undefined &&
        runtime.staleForCurrent?.graphRevision === stale.currentGraphRevision &&
        runtime.staleForCurrent.sourceRevision === stale.currentSourceRevision &&
        runtime.graphRevision === stale.oldGraphRevision && runtime.rootSourceRevision === stale.oldSourceRevision &&
        runtime.rootDocumentId === identity.hostDocumentUri && stale.incarnationId === surfaceFeedbackIncarnationId &&
        stale.documentVersion === identity.documentVersion && stale.hostDocumentUri === identity.hostDocumentUri &&
        staleCanvasReferenceCopyFrame.currentGraphRevision === stale.currentGraphRevision &&
        staleCanvasReferenceCopyFrame.currentSourceRevision === stale.currentSourceRevision &&
        staleCanvasReferenceCopyFrame.evaluationRequestId === stale.evaluationRequestId &&
        rustTransport.requestIdForInput(runtime.preparedRustEvaluation.input) === stale.evaluationRequestId;
    }
    if (!identity.graph) {
      return Boolean(currentAuthoritativeDocument(identity.documentVersion)) && (publication
        ? (!publication.canvasRuntime || publication.canvasRuntime.identityOnly === true) &&
          identity.localGraph?.graphRevision === publication.graph.revision &&
          identity.localGraph?.sourceRevision === publication.graph.rootSource.sourceRevision
        : !identity.localGraph);
    }
    const graph = currentCanvasReferenceCopyRuntime(identity.documentVersion);
    return graph !== null && graph.evaluationRequestId === identity.graph.evaluationRequestId &&
      graph.runtime.rootDocumentId === identity.graph.rootDocumentId &&
      graph.runtime.graphRevision === identity.graph.graphRevision &&
      graph.runtime.rootSourceRevision === identity.graph.sourceRevision;
  }, [currentAuthoritativeDocument, currentCanvasReferenceCopyRuntime, currentHostSourceAuthorityFor, rustTransport, staleCanvasReferenceCopyFrame, surfaceFeedbackIncarnationId]);

  const currentAuthoritativeCanvasSourceDocument = useCallback((expectedDocumentVersion: number) => {
    const hostSource = currentHostSourceAuthorityFor(expectedDocumentVersion);
    if (!hostSource || currentGraphIsEvaluationOnly(expectedDocumentVersion)) return null;
    const publication = multiDocumentGraphPublicationRef.current;
    if (publication?.status === "current" && (
      !hostSource.source.hostDocumentUri ||
      publication.hostDocumentUri !== hostSource.source.hostDocumentUri ||
      publication.graph.rootDocumentId !== hostSource.source.hostDocumentUri ||
      publication.graph.rootSource.documentId !== hostSource.source.hostDocumentUri
    )) return null;

    const current = currentAuthoritativeDocument(expectedDocumentVersion);
    if (current) {
      return {
        state: current.state,
        source: current.source,
        elements: current.state.elements,
        statementMap: current.compiled.statementMap,
        evaluationLimitIndex: current.state.evaluationLimitIndex,
        sourceEditing: null,
        graphAuthority: undefined
      };
    }

    const runtime = multiDocumentRuntimePresentationRef.current;
    const graph = publication?.status === "current" ? publication.graph : null;
    const sourceEditing = runtime?.sourceEditing;
    const sourceEditingMatchesHost = Boolean(sourceEditing &&
      sourceEditing.sourceText === hostSource.source.normalizedSource &&
      publication?.status === "current" &&
      sourceEditing.sourceRevision === publication.graph.rootSource.sourceRevision &&
      runtime &&
      runtime.rootDocumentId === hostSource.source.hostDocumentUri &&
      runtime.graphRevision === publication.graph.revision &&
      runtime.rootSourceRevision === sourceEditing.sourceRevision &&
      sourceEditing.compiled.statementMap.sourceRevision === sourceEditing.sourceRevision);
    const rootIdentityMatches = publication === null
      ? true
      : hostSource.source.hostDocumentUri !== undefined &&
        publication.hostDocumentUri === hostSource.source.hostDocumentUri &&
        (publication.status !== "current" || (
          publication.graph.rootDocumentId === hostSource.source.hostDocumentUri &&
          publication.graph.rootSource.documentId === hostSource.source.hostDocumentUri
        ));

    if (rootIdentityMatches && !sourceEditingMatchesHost) {
      const currentCompiled = hostSource.state.currentCompiled;
      const sourceRevision = hostSource.state.currentSourceRevision;
      if (
        currentCompiled.spans.sourceMap.source === hostSource.source.normalizedSource &&
        currentCompiled.spans.sourceMap.sourceRevision === sourceRevision
      ) {
        return {
          state: hostSource.state,
          source: {
            normalizedSource: hostSource.source.normalizedSource,
            hostDocumentUri: hostSource.source.hostDocumentUri,
            sourceRevision
          },
          elements: hostSource.state.elements,
          statementMap: currentCompiled.statementMap,
          evaluationLimitIndex: hostSource.state.evaluationLimitIndex,
          sourceEditing: null,
          graphAuthority: undefined
        };
      }
    }

    if (
      !hostSource ||
      !publication ||
      publication.status !== "current" ||
      publication.documentVersion !== expectedDocumentVersion ||
      !graph?.valid ||
      !runtime ||
      !sourceEditing ||
      graph.rootDocumentId !== runtime.rootDocumentId ||
      publication.hostDocumentUri !== hostSource.source.hostDocumentUri ||
      graph.rootDocumentId !== hostSource.source.hostDocumentUri ||
      graph.rootSource.documentId !== graph.rootDocumentId ||
      graph.rootSource.normalizedSource !== hostSource.source.normalizedSource ||
      runtime.graphRevision !== graph.revision ||
      runtime.rootSourceRevision !== graph.rootSource.sourceRevision ||
      sourceEditing.sourceText !== hostSource.source.normalizedSource ||
      sourceEditing.sourceRevision !== graph.rootSource.sourceRevision ||
      sourceEditing.compiled.statementMap.sourceRevision !== sourceEditing.sourceRevision
    ) return null;

    const elements = [...sourceEditing.compiled.sourceElementsByStatementIndex.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, element]) => element);
    return {
      state: hostSource.state,
      source: {
        normalizedSource: hostSource.source.normalizedSource,
        hostDocumentUri: hostSource.source.hostDocumentUri,
        sourceRevision: sourceEditing.sourceRevision
      },
      elements,
      statementMap: sourceEditing.compiled.statementMap,
      evaluationLimitIndex: sourceEditing.compiled.document.evaluationLimitIndex,
      sourceEditing,
      graphAuthority: {
        rootDocumentId: graph.rootDocumentId,
        graphRevision: graph.revision
      }
    };
  }, [currentAuthoritativeDocument, currentGraphIsEvaluationOnly, currentHostSourceAuthorityFor]);

  const finishCoordinatePointCreation = useCallback(() => {
    const modeRun = coordinatePointCreationModeRunRef.current;
    if (!modeRun) return;
    coordinatePointCreationModeRunRef.current = null;
    setCoordinatePointCreationActive(false);
    api.postMessage({
      type: "canvasCoordinatePointCreationState",
      active: false,
      modeRunId: modeRun.modeRunId,
      documentVersion: coordinatePointCreationOffDocumentVersionFor(
        latestHostDocumentVersionRef.current,
        modeRun.startDocumentVersion
      )
    });
  }, [api]);

  const startCoordinatePointCreation = useCallback((
    requestId: number,
    documentVersion: number,
    hostDocumentUri: string
  ): "started" | "ignored" | "rejected" => {
    if (coordinatePointCreationActive || coordinatePointCreationModeRunRef.current !== null || canvasModalMode() !== null) {
      api.postMessage({
        type: "canvasCoordinatePointCreationStartResult",
        requestId,
        documentVersion,
        status: "ignored"
      });
      return "ignored";
    }
    const localDocument = currentAuthoritativeDocument(documentVersion);
    const hostSource = currentHostSourceAuthorityFor(documentVersion);
    const graphDocument = currentAuthoritativeCanvasSourceDocument(documentVersion);
    const publication = multiDocumentGraphPublicationRef.current;
    const graphCanvasStale = publication?.status === "current" &&
      publication.canvasRuntime?.staleForCurrent !== undefined;
    const graphRootIdentityMismatch = publication?.status === "current" && (
      publication.hostDocumentUri !== hostDocumentUri ||
      publication.graph.rootDocumentId !== hostDocumentUri ||
      publication.graph.rootSource.documentId !== hostDocumentUri
    );
    if (
      latestHostDocumentVersionRef.current !== documentVersion ||
      graphCanvasStale ||
      !hostSource ||
      hostSource.source.hostDocumentUri !== hostDocumentUri ||
      graphRootIdentityMismatch ||
      (!localDocument && (!graphDocument || graphDocument.source.hostDocumentUri !== hostDocumentUri))
    ) {
      const errorMessage = graphCanvasStale
        ? "Coordinate point creation was rejected because the displayed Canvas geometry is stale. Restore a current graph first."
        : hostSource && hostSource.source.hostDocumentUri !== hostDocumentUri
        ? "Coordinate point creation was rejected because the Canvas belongs to a different Host document."
        : hostSource && !localDocument && !graphDocument
          ? canvasAuthorityRejectionErrorFor(documentVersion)
          : staleSourceAnchorError;
      useCadUiStore.getState().setCommandErrorMessage(errorMessage, { alreadyReportedByHost: true });
      api.postMessage({
        type: "canvasCoordinatePointCreationStartResult",
        requestId,
        documentVersion,
        status: "rejected",
        errorMessage
      });
      return "rejected";
    }
    drawingCanvasRef.current?.clearPendingCanvasPointerIntent();
    drawingCanvasRef.current?.finalizeCanvasInteraction();
    coordinatePointCreationModeRunRef.current = { modeRunId: requestId, startDocumentVersion: documentVersion };
    setCoordinatePointCreationActive(true);
    api.postMessage({
      type: "canvasCoordinatePointCreationState",
      active: true,
      modeRunId: requestId,
      documentVersion
    });
    api.postMessage({
      type: "canvasCoordinatePointCreationStartResult",
      requestId,
      documentVersion,
      status: "started"
    });
    canvasFocusRef.current?.focus();
    return "started";
  }, [api, canvasAuthorityRejectionErrorFor, canvasFocusRef, canvasModalMode, coordinatePointCreationActive, currentAuthoritativeCanvasSourceDocument, currentAuthoritativeDocument, currentHostSourceAuthorityFor, staleSourceAnchorError]);

  const postCoordinatePointCreationClick = useCallback((pointer: VscodeCanvasPointer) => {
    const modeRun = coordinatePointCreationModeRunRef.current;
    const documentVersion = latestHostDocumentVersionRef.current;
    if (
      !coordinatePointCreationActive ||
      !modeRun ||
      documentVersion === null ||
      pendingCanvasSourceCommitRef.current !== null
    ) return;
    api.postMessage({
      type: "canvasCoordinatePointCreationClick",
      modeRunId: modeRun.modeRunId,
      documentVersion,
      pointer
    });
  }, [api, coordinatePointCreationActive]);

  const currentReferencePickAuthorityFor = useCallback((expectedDocumentVersion: number) => {
    const currentHostSource = currentHostSourceAuthorityFor(expectedDocumentVersion);
    return currentHostSource
      ? {
          documentVersion: expectedDocumentVersion,
          normalizedSource: currentHostSource.source.normalizedSource,
          hostDocumentUri: currentHostSource.source.hostDocumentUri
        }
      : null;
  }, [currentHostSourceAuthorityFor]);

  const sameRangeLayers=useCallback((left:CanvasLayerPresentation,right:CanvasLayerPresentation)=>left===right||(
    shallow(left.hiddenLayerIds,right.hiddenLayerIds)&&shallow(left.layerIdByElementId,right.layerIdByElementId)&&
    shallow(left.unmappedModuleDrawableIds,right.unmappedModuleDrawableIds)&&
    shallow(left.calculationOnlyElementIds,right.calculationOnlyElementIds)
  ),[]);
  const belongingRangeCache=useRef<{
    authority:object; version:number; evaluation:object; frameToken:object; layers:CanvasLayerPresentation; generatedTokens:GeneratedCanvasSelectionIndex|null;
    index:ReturnType<typeof createBelongingRangeSelectionIndexFromTemplates>
  }|null>(null);
  const currentBelongingRange=useCallback(()=>{
    const version=latestHostDocumentVersionRef.current,ui=useCadUiStore.getState(),subject=ui.selectionSubject;
    if(version===null||canvasModalMode()||ui.activeMeasurementInsertTarget||subject.kind==="binding"||
      subject.kind==="elements"&&!ui.selectedElementIds.length)return null;
    const host=currentHostSourceAuthorityFor(version);
    if(!host||host.state.previewElements!==null)return null;
    const runtime=multiDocumentRuntimePresentationRef.current;
    const publication=multiDocumentGraphPublicationRef.current;
    const graph=runtime&&publication?.status==="current"&&publication.documentVersion===version&&
      publication.graph.valid&&publication.hostDocumentUri===host.source.hostDocumentUri&&
      publication.graph.rootSource.normalizedSource===host.source.normalizedSource&&
      runtime.graphRevision===publication.canvasRuntime?.graphRevision;
    const local=runtime?null:currentAuthoritativeDocument(version);
    if(runtime&&!graph||!runtime&&!local)return null;
    const revision=runtime?.graphRevision??local!.state.compiledDocumentRevision;
    const status=evaluationStateRef.current;
    if(!evaluationStateIsCurrentFor(status,revision))return null;
    const frame=drawingCanvasRef.current?.belongingRangeFrameFor?.(status.evaluation);
    if(!frame)return null;
    const authority=runtime??local!.compiled;
    const cached=belongingRangeCache.current;
    let index=cached?.authority===authority&&cached.version===version&&cached.evaluation===status.evaluation&&cached.frameToken===frame.frameToken&&
      sameRangeLayers(cached.layers,frame.layers)&&shallow(cached.generatedTokens,frame.generatedTokens)?cached.index:null;
    if(!index){
      const templates=runtime?decodeBelongingRangeTemplates(runtime):prepareBelongingRangeTemplateInventory(local!.compiled);
      if(!templates)return null;
      index=createBelongingRangeSelectionIndexFromTemplates({templates,elements:runtime?.elements??local!.state.elements,
        evaluation:status.evaluation,frameToken:frame.frameToken,showCanvasPoints:useCadUiStore.getState().showCanvasPoints,
        canvasLayerPresentation:frame.layers,generatedSelectionTokens:frame.generatedTokens??undefined});
      belongingRangeCache.current={authority,version,evaluation:status.evaluation,frameToken:frame.frameToken,layers:frame.layers,
        generatedTokens:frame.generatedTokens,index};
    }
    const selection:BelongingRangeSelection=subject.kind==="range"?subject:
      subject.kind==="generated"?{kind:"drawables",ordinaryIds:[],generated:[subject]}:
      subject.kind==="canvas"?{kind:"drawables",ordinaryIds:subject.canvasMembers.flatMap(m=>m.kind==="ordinary"?[m.elementId]:[]),
        generated:subject.canvasMembers.filter(m=>m.kind==="generated")}:
      {kind:"drawables",ordinaryIds:ui.selectedElementIds,generated:[]};
    const result=index.resolve(selection);
    return result.status==="ready"?{index,candidates:result.candidates,selectionGeneration:nativeSelectionGenerationRef.current,version}:null;
  },[canvasModalMode,currentAuthoritativeDocument,currentHostSourceAuthorityFor,sameRangeLayers]);
  const belongingRangeSubjectIsCurrent=useCallback((subject:BelongingRangeSubject,evaluation:object,frameToken:object,layers:CanvasLayerPresentation,generatedTokens:GeneratedCanvasSelectionIndex|null)=>{
    const cached=belongingRangeCache.current,version=latestHostDocumentVersionRef.current;
    return cached!==null&&version!==null&&cached.version===version&&cached.evaluation===evaluation&&
      cached.frameToken===frameToken&&sameRangeLayers(cached.layers,layers)&&shallow(cached.generatedTokens,generatedTokens)&&
      currentHostSourceAuthorityFor(version)!==null&&
      (multiDocumentRuntimePresentationRef.current??currentAuthoritativeDocument(version)?.compiled)===cached.authority&&
      cached.index.subjects.includes(subject);
  },[currentAuthoritativeDocument,currentHostSourceAuthorityFor,sameRangeLayers]);
  const canSelectBelongingRange=useCallback(()=>Boolean(currentBelongingRange()?.candidates.length),[currentBelongingRange]);
  const pendingBelongingRangeChoice=useRef<ReturnType<typeof currentBelongingRange> & {requestId:number}|null>(null);
  const belongingRangeRequestId=useRef(0);
  const [belongingRangeAvailabilityEpoch,setBelongingRangeAvailabilityEpoch]=useState(0);
  const belongingRangeObservationLifetime=useRef<{queued:boolean}|null>(null);
  useLayoutEffect(()=>{
    const lifetime={queued:false};
    belongingRangeObservationLifetime.current=lifetime;
    return ()=>{if(belongingRangeObservationLifetime.current===lifetime)belongingRangeObservationLifetime.current=null;};
  },[]);
  const retireBelongingRange=useCallback(()=>{
    const ui=useCadUiStore.getState();
    const hasRange=ui.selectionSubject.kind==="range";
    const hasSelection=hasRange||ui.selectionSubject.kind==="canvas"||ui.selectionSubject.kind==="generated"||
      ui.selectionSubject.kind==="elements"&&ui.selectedElementIds.length>0;
    const needsPublication=hasSelection||pendingBelongingRangeChoice.current!==null;
    pendingBelongingRangeChoice.current=null;
    belongingRangeCache.current=null;
    if(hasRange)ui.clearElementSelection();
    if(!needsPublication)return;
    const lifetime=belongingRangeObservationLifetime.current;
    if(lifetime&&!lifetime.queued){
      lifetime.queued=true;
      queueMicrotask(()=>{
        if(belongingRangeObservationLifetime.current!==lifetime)return;
        lifetime.queued=false;
        setBelongingRangeAvailabilityEpoch(epoch=>epoch+1);
      });
    }
  },[]);
  useLayoutEffect(()=>useCadUiStore.subscribe((next,previous)=>{
    if(next.showCanvasPoints!==previous.showCanvasPoints||!shallow(next.hiddenCanvasLayerIds,previous.hiddenCanvasLayerIds)||
      (next.canvasLayerViewOverrides!==previous.canvasLayerViewOverrides&&
      !sameGeneratedRevealProof(next.canvasLayerViewOverrides,previous.canvasLayerViewOverrides))||next.activePickModeSession!==previous.activePickModeSession||
      next.activeMeasurementInsertTarget!==previous.activeMeasurementInsertTarget)retireBelongingRange();
    else if(next.selectionSubject!==previous.selectionSubject||!shallow(next.selectedElementIds,previous.selectedElementIds))
      pendingBelongingRangeChoice.current=null;
  }),[retireBelongingRange]);
  useLayoutEffect(()=>useCadDocumentStore.subscribe((next,previous)=>{
    if(next.sourceRevision!==previous.sourceRevision||next.compiledDocumentRevision!==previous.compiledDocumentRevision||
      next.previewElements!==previous.previewElements||next.evaluationLimitIndex!==previous.evaluationLimitIndex)retireBelongingRange();
  }),[retireBelongingRange]);
  useLayoutEffect(()=>{retireBelongingRange();},[coordinatePointCreationActive,retireBelongingRange]);

  const commitBelongingRange=useCallback((subject:BelongingRangeSubject)=>{
    const ui=useCadUiStore.getState(),owner=subject.membership.owner;
    if(subject.declaration.kind==="moduleInstance"&&owner&&!owner.generatedOccurrence&&
      owner.runtimeElementId===owner.templateElementId){
      const elements=multiDocumentRuntimePresentationRef.current?.elements??useCadDocumentStore.getState().elements;
      return ui.canvasSelectionEligibleElementIds?.has(owner.runtimeElementId)===true&&replaceCanvasSelection(
        [owner.runtimeElementId],owner.runtimeElementId,true,"requested",ui.canvasSelectionEligibleElementIds,elements);
    }
    ui.setBelongingRangeSelection(subject);
    return true;
  },[]);
  const selectActiveBelongingRange=useCallback(()=>{
    const current=currentBelongingRange();
    pendingBelongingRangeChoice.current=null;
    if(!current?.candidates.length)return false;
    if(current.candidates.length===1){
      return commitBelongingRange(current.candidates[0]!);
    }
    const requestId=++belongingRangeRequestId.current;
    pendingBelongingRangeChoice.current={...current,requestId};
    api.postMessage({type:"canvasBelongingRangeChoiceRequest",requestId,documentVersion:current.version,
      items:belongingRangeChoiceItems(current.candidates,document.documentElement.lang.startsWith("ja"))});
    return true;
  },[api,currentBelongingRange,commitBelongingRange]);
  const selectActiveCanvasInstance = useCallback((): boolean => {
    const state = useCadDocumentStore.getState();
    const runtimePresentation = multiDocumentRuntimePresentationRef.current;
    const activeElements = runtimePresentation?.elements ?? state.elements;
    const ownerId = resolveOwningModuleInstanceId({
      selectedElementId: useCadUiStore.getState().selectedElementId,
      elements: activeElements,
      moduleMaterialization: runtimePresentation?.moduleMaterialization ?? state.doc.moduleMaterialization
    });
    return ownerId
      ? replaceCanvasSelection(
          [ownerId],
          ownerId,
          true,
          "requested",
          useCadUiStore.getState().canvasSelectionEligibleElementIds ?? undefined,
          activeElements
        )
      : false;
  }, []);

  const tryApplyPendingCanvasSelectionRestore = useCallback(() => {
    const pending = pendingCanvasFreePointSelectionRef.current;
    if (pending) {
      const documentState = useCadDocumentStore.getState();
      const currentSourceText = normalizedSourceFor(documentState.sourceText);
      const sourceIsKnown = currentSourceText === pending.expectedSourceText || currentSourceText === pending.previousSourceText;
      if (!sourceIsKnown) {
        pendingCanvasFreePointSelectionRef.current = null;
      } else if (pending.status === "pending" && (
        pending.authoritativeDocumentGeneration === null
          ? latestHostDocumentVersionRef.current !== pending.expectedDocumentVersion
          : pending.acceptedDocumentVersion !== null && (
              latestHostDocumentVersionRef.current !== pending.acceptedDocumentVersion ||
              hostDocumentGenerationRef.current !== pending.authoritativeDocumentGeneration
            )
      )) {
        pendingCanvasFreePointSelectionRef.current = null;
      } else if (
        pending.status === "pending" &&
        pending.acceptedDocumentVersion !== null &&
        pending.acceptedDocumentVersion > pending.expectedDocumentVersion
      ) {
        const runtimePresentation = multiDocumentRuntimePresentationRef.current;
        const graphRuntimeIsCurrent = runtimePresentation?.sourceEditing?.sourceText === currentSourceText &&
          runtimePresentation.rootSourceRevision === runtimePresentation.sourceEditing.sourceRevision;
        const graphRuntimeElementId = pending.sourceStatementIndex === undefined || !graphRuntimeIsCurrent
          ? null
          : runtimePresentation?.revealMaterialization?.elementIdBySourceStatementIndex.get(pending.sourceStatementIndex) ?? null;
        const selectionElements = graphRuntimeElementId && runtimePresentation
          ? runtimePresentation.elements
          : documentState.elements;
        const selectedElementId = graphRuntimeElementId ?? pending.selectedElementId;
        const selectedElementIds = graphRuntimeElementId
          ? [graphRuntimeElementId]
          : pending.selectedElementIds;
        if (selectionElements.some((element) => element.id === selectedElementId)) {
          const eligibility = useCadUiStore.getState().canvasSelectionEligibleElementIds;
          if (eligibility?.has(selectedElementId)) {
            pending.status = "applied";
            useCadUiStore.getState().applySelection(selectionElements, {
              selectedElementId,
              selectedElementIds,
              selectionAnchorElementId: selectedElementId
            });
          }
        }
      }
    }

    const restore = pendingCanvasSelectionRestoreRef.current;
    if (!restore) return;
    const documentState = useCadDocumentStore.getState();
    if (
      normalizedSourceFor(documentState.sourceText) !== restore.sourceText ||
      documentState.sourceRevision !== restore.sourceRevision ||
      hostDocumentGenerationRef.current !== restore.hostDocumentGeneration
    ) {
      pendingCanvasSelectionRestoreRef.current = null;
      return;
    }
    const hasSelection = restore.selection.selectedElementId !== null || restore.selection.selectedElementIds.length > 0;
    if (hasSelection && useCadUiStore.getState().canvasSelectionEligibleElementIds === null) return;
    pendingCanvasSelectionRestoreRef.current = null;
    useCadUiStore.getState().applySelection(documentState.elements, restore.selection);
  }, []);

  useEffect(() => {
    tryApplyPendingCanvasSelectionRestore();
  }, [canvasSelectionEligibleElementIds, compiledDocumentRevision, elements, sourceRevision, sourceText, tryApplyPendingCanvasSelectionRestore]);

  const nativeSelectionGenerationRef = useRef(0);
  const snapshotSaveAuthorityRef = useRef<{ requestId: number; current: () => boolean } | null>(null);
  // This snapshot is only a read-only F12 receipt. It never upgrades the draft
  // to a Source-editing or general authoritative-document snapshot.
  const draftDefinitionFrameFor = useCallback((version: number, whilePicking = false) => {
    const publication = multiDocumentGraphPublicationRef.current;
    if (publication?.status !== "current" || !publication.canvasRuntime?.unassignedReferenceDraft ||
        (!whilePicking && canvasPickModeActive())) return null;
    const presented = currentCanvasReferenceCopyRuntime(version);
    if (!presented?.runtime.unassignedReferenceDraft ||
        !presented.runtime.evaluationOnly || !presented.runtime.partialEvaluation) return null;
    return {
      rootDocumentId: presented.runtime.rootDocumentId,
      graphRevision: presented.runtime.graphRevision,
      sourceRevision: presented.runtime.rootSourceRevision,
      evaluationRequestId: presented.evaluationRequestId
    };
  }, [canvasPickModeActive, currentCanvasReferenceCopyRuntime]);

  const nativeDefinitionShortcutProbe = useRef<{
    probeId: number;
    partialGraph: ReturnType<typeof draftDefinitionFrameFor>;
  } | null>(null);
  const activePickDefinitionReceipt = useRef<{
    probeId: number;
    documentVersion: number;
    requestId: number;
    frame: NonNullable<ReturnType<typeof draftDefinitionFrameFor>>;
  } | null>(null);
  const nativeDefinitionKeys = useRef<Array<{
    at: number; documentVersion: number | null; runtimeElementId: string | null; selectionGeneration: number;
    activePickRequestId?: number;
    activePickFrame: ReturnType<typeof draftDefinitionFrameFor>;
    partialGraph: ReturnType<typeof draftDefinitionFrameFor>;
  }> | null>([]);
  useEffect(() => {
    const recordKey = (event: KeyboardEvent) => {
      if (event.key === "F12") activePickDefinitionReceipt.current = null;
      if (event.key !== "F12" || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          isEditableFocusTarget(document.activeElement) ||
          (event.target instanceof Element && isEditableFocusTarget(event.target))) return;
      const keys = nativeDefinitionKeys.current;
      if (!keys) return;
      if (keys.length >= 8) {
        // An unpaired burst is ambiguous until this focus epoch ends.
        nativeDefinitionKeys.current = null;
        return;
      }
      const state = useCadUiStore.getState();
      const id = state.selectedElementId;
      const version = latestHostDocumentVersionRef.current;
      const canvasFocused = canvasFocusRef.current === document.activeElement;
      const pickRequestId = !event.repeat && canvasFocused && document.hasFocus()
        ? drawingCanvasRef.current?.activeEditPickRequestId?.() : undefined;
      const eligible = !event.repeat && canvasFocused && pickRequestId === undefined &&
        state.selectionSubject.kind === "elements" && state.selectedElementIds.length === 1;
      keys.push({
        at: event.timeStamp >= 1e12 ? event.timeStamp : performance.timeOrigin + event.timeStamp,
        documentVersion: version, runtimeElementId: eligible ? id : null,
        selectionGeneration: nativeSelectionGenerationRef.current,
        activePickRequestId: pickRequestId,
        activePickFrame: pickRequestId !== undefined && version !== null ? draftDefinitionFrameFor(version, true) : null,
        partialGraph: eligible && version !== null ? draftDefinitionFrameFor(version) : null
      });
      // Listen only for correlation: the native VS Code resolver still owns F12.
    };
    const invalidate = () => {
      nativeDefinitionShortcutProbe.current = null;
      activePickDefinitionReceipt.current = null;
      nativeDefinitionKeys.current = [];
    };
    window.addEventListener("keydown", recordKey, true);
    window.addEventListener("blur", invalidate);
    return () => {
      window.removeEventListener("keydown", recordKey, true);
      window.removeEventListener("blur", invalidate);
    };
  }, [draftDefinitionFrameFor]);
  const currentSelectionGeneration = useCallback(() => nativeSelectionGenerationRef.current, []);
  useLayoutEffect(() => useCadUiStore.subscribe((current, previous) => {
    if (current.selectionSubject === previous.selectionSubject &&
        current.selectedElementId === previous.selectedElementId &&
        current.selectionAnchorElementId === previous.selectionAnchorElementId &&
        current.selectedElementIds.length === previous.selectedElementIds.length &&
        current.selectedElementIds.every((id, index) => id === previous.selectedElementIds[index] &&
          Boolean(current.canvasReadOnlyElementIds?.has(id)) === Boolean(previous.canvasReadOnlyElementIds?.has(id)))) return;
    nativeSelectionGenerationRef.current += 1;
    const documentVersion = latestHostDocumentVersionRef.current;
    if (documentVersion !== null) {
      api.postMessage({ type: "canvasObservationPublication", snapshot: null, documentVersion });
    }
  }), [api]);

  const publishCanvasObservation = useCallback((documentVersion: number) => {
    const currentHost = currentHostSourceAuthorityFor(documentVersion);
    const publication = multiDocumentGraphPublicationRef.current;
    const runtimePresentation = multiDocumentRuntimePresentationRef.current;
    const hostDocumentUri = currentHost?.source.hostDocumentUri;
    const before=useCadUiStore.getState();
    const range=currentBelongingRange();
    if(before.selectionSubject.kind==="range"&&!range)before.clearElementSelection();
    const uiState = useCadUiStore.getState();
    // Only the validated, non-identity runtime is installed alongside its
    // publication; a newly received publication clears the runtime immediately.
    if (
      currentHost &&
      hostDocumentUri &&
      runtimePresentation &&
      publication?.status === "current" &&
      publication.documentVersion === documentVersion &&
      publication.hostDocumentUri === hostDocumentUri &&
      publication.graph.rootSource.normalizedSource === currentHost.source.normalizedSource &&
      lastAuthoritativeHostSourceSnapshotRef.current?.documentEpoch === canvasDocumentEpochRef.current
    ) {
      const selectedElementIds = uiState.selectionSubject.kind === "elements"
        ? uiState.selectedElementIds.filter(id =>
            uiState.canvasSelectionEligibleElementIds?.has(id) &&
            runtimePresentation.elements.some(element => element.id === id))
        : [];
      const selectedElementId = uiState.selectedElementId;
      api.postMessage({
        type: "canvasObservationPublication",
        snapshot: canvasObservationSnapshot({
          documentVersion,
          selectedElementIds,
          selectedElementId: selectedElementId && selectedElementIds.includes(selectedElementId)
            ? selectedElementId
            : null,
          elements: runtimePresentation.elements,
          moduleMaterialization: runtimePresentation.moduleMaterialization,
          selectionSubject: uiState.selectionSubject,
          canvasCanSelectBelongingRange:Boolean(range?.candidates.length),
          selectionGeneration: nativeSelectionGenerationRef.current,
          canvasReadOnlyElementIds: uiState.canvasReadOnlyElementIds,
          nestedPublicSnapshotIds:runtimePresentation.nestedPublicSnapshotIds,
          compiledDocumentRevision: runtimePresentation.graphRevision,
          previewActive: currentHost.state.previewElements !== null,
          evaluationState: evaluationStateRef.current,
          runtimePresentationActive: true
        })
      });
      publishedGraphObservationRef.current = { documentVersion, hostDocumentUri };
      return;
    }

    const current = currentAuthoritativeDocument(documentVersion);
    const publishedGraph = publishedGraphObservationRef.current;
    if (!current) {
      const authority = lastAuthoritativeHostSourceSnapshotRef.current;
      if (publishedGraph?.documentVersion === documentVersion &&
        publishedGraph.hostDocumentUri === authority?.hostDocumentUri &&
        authority?.documentVersion === documentVersion) {
        api.postMessage({ type: "canvasObservationPublication", snapshot: null, documentVersion });
        publishedGraphObservationRef.current = null;
      }
      return;
    }
    publishedGraphObservationRef.current = null;
    api.postMessage({
      type: "canvasObservationPublication",
      snapshot: canvasObservationSnapshot({
        documentVersion,
        selectedElementId: uiState.selectedElementId,
        selectedElementIds: uiState.selectedElementIds,
        document: {
          sourceText: current.state.sourceText,
          doc: current.state.doc,
          docText: current.state.docText,
          diagnostics: current.state.diagnostics,
          bindingIssueDiagnostics: current.state.bindingIssueDiagnostics,
          typedDependencyGraph: current.state.typedDependencyGraph
        },
        elements: current.state.elements,
        moduleMaterialization: current.state.doc.moduleMaterialization,
        selectionSubject: uiState.selectionSubject,
        canvasCanSelectBelongingRange:Boolean(range?.candidates.length),
        selectionGeneration: nativeSelectionGenerationRef.current,
        canvasReadOnlyElementIds: uiState.canvasReadOnlyElementIds,
        compiledDocumentRevision: current.state.compiledDocumentRevision,
        previewActive: current.state.previewElements !== null,
        evaluationState: evaluationStateRef.current
      })
    });
  }, [api, currentAuthoritativeDocument, currentHostSourceAuthorityFor,currentBelongingRange]);

  const postCanvasReferenceCopy = useCallback((message: CanvasReferenceCopyFromWebview) => {
    if (benchmarkConfig) return;
    if (message.type === "canvasReferenceCopyProof" && message.identity?.graph &&
        multiDocumentRuntimePresentationRef.current?.unassignedReferenceDraft) {
      // A draft copy must name the selected drawable in the current delivered
      // frame. Refresh that existing observation before publishing the proof.
      publishCanvasObservation(message.identity.documentVersion);
    }
    api.postMessage(message);
  }, [api, benchmarkConfig, publishCanvasObservation]);

  const applyPendingCoordinatePointConversionSelection = useCallback(() => {
    const pending = pendingCoordinatePointConversionSelectionRef.current;
    if (!pending) return;
    const current = currentAuthoritativeDocument(pending.documentVersion);
    if (!current) return;
    pendingCoordinatePointConversionSelectionRef.current = null;
    const currentRuntimeElementIds = currentRuntimeElementIdsForSourceStatementIndexes(
      current.compiled,
      pending.successfulTargetSourceStatementIndexes
    );
    if (!currentRuntimeElementIds) return;
    drawingCanvasRef.current?.clearPendingCanvasPointerIntent();
    if (replaceCanvasSelection(
      currentRuntimeElementIds,
      currentRuntimeElementIds.at(-1),
      false,
      "requested",
      new Set(currentRuntimeElementIds),
      current.compiled.document.elements
    )) publishCanvasObservation(pending.documentVersion);
  }, [currentAuthoritativeDocument, publishCanvasObservation]);

  const deferCoordinatePointConversionSelection = useCallback((
    message: Extract<ExtensionToVscodeMessage, { type: "coordinatePointConversionSelection" }>
  ): void => {
    const currentDocumentVersion = latestHostDocumentVersionRef.current;
    if (currentDocumentVersion === null || message.documentVersion <= currentDocumentVersion) return;
    pendingCoordinatePointConversionSelectionRef.current = {
      requestId: message.requestId,
      documentVersion: message.documentVersion,
      successfulTargetSourceStatementIndexes: [...message.successfulTargetSourceStatementIndexes],
      expectedDocumentGeneration: hostDocumentGenerationRef.current
    };
  }, []);

  const publishInlineModuleCanvasTargets = useCallback((documentVersion: number) => {
    const current = currentAuthoritativeDocument(documentVersion);
    if (!current) return;
    const uiState = useCadUiStore.getState();
    const runtimePresentation = multiDocumentRuntimePresentationRef.current;
    const elements = runtimePresentation?.elements ?? current.state.elements;
    const moduleMaterialization = runtimePresentation?.moduleMaterialization ?? current.compiled.moduleMaterialization;
    const targets = canvasSelectionContainsReadOnly(uiState) ? [] : inlineModuleCanvasTargetProofsFor({
      source: current.source,
      compiled: current.compiled,
      elements,
      selectedElementIds: uiState.selectedElementIds,
      moduleMaterialization
    });
    api.postMessage({
      type: "inlineModuleCanvasTargetsPublication",
      documentVersion,
      normalizedSource: current.source.normalizedSource,
      selectionGeneration: nativeSelectionGenerationRef.current,
      targets
    });
  }, [api, currentAuthoritativeDocument]);

  const publishCanvasTheme = useCallback((
    documentVersion: number,
    theme: CanvasTheme,
    generation: number
  ) => {
    if (!currentAuthoritativeDocument(documentVersion) || !parseCssColor(theme.background)) return;
    api.postMessage({
      type: "canvasThemePublication",
      documentVersion,
      generation,
      theme
    });
  }, [api, currentAuthoritativeDocument]);

  const publishCurrentCanvasTheme = useCallback((documentVersion: number) => {
    const generation = canvasThemeGenerationRef.current;
    if (generation === null) return;
    publishCanvasTheme(documentVersion, canvasThemeRef.current, generation);
  }, [publishCanvasTheme]);

  const refreshCanvasTheme = useCallback((generation: number | null) => {
    const resolvedTheme = readVSCodeCanvasTheme();
    canvasThemeRef.current = resolvedTheme;
    canvasThemeGenerationRef.current = generation;
    setCanvasTheme(resolvedTheme);
    const documentVersion = latestHostDocumentVersionRef.current;
    if (generation !== null && documentVersion !== null) {
      publishCanvasTheme(documentVersion, resolvedTheme, generation);
    }
  }, [publishCanvasTheme]);

  const publishCanonicalRuntimeDiagnostics = useCallback((documentVersion: number) => {
    const publication = multiDocumentGraphPublicationRef.current;
    const runtime = publication?.status === "current" ? publication.canvasRuntime : null;
    if (runtime && !runtime.identityOnly && !runtime.staleForCurrent) {
      const source = lastAuthoritativeHostSourceSnapshotRef.current;
      const active = evaluationStateRef.current;
      const rustRequestId = rustTransport.requestIdForInput(runtime.preparedRustEvaluation.input);
      if (latestHostDocumentVersionRef.current !== documentVersion ||
        publication?.status !== "current" || publication.canvasRuntime !== runtime ||
        publication.documentVersion !== documentVersion || publication.hostDocumentUri !== runtime.rootDocumentId ||
        source?.documentVersion !== documentVersion || source.hostDocumentUri !== runtime.rootDocumentId ||
        source.normalizedSource !== publication.graph.rootSource.normalizedSource ||
        normalizedSourceFor(useCadDocumentStore.getState().sourceText) !== source.normalizedSource ||
        multiDocumentRuntimePresentationRef.current?.graphRevision !== runtime.graphRevision ||
        !evaluationStateIsCurrentFor(active, runtime.graphRevision) || rustRequestId === null) return;

      api.postMessage({
        type: "runtimeDiagnosticsPublication",
        documentVersion,
        graphIdentity: {
          hostDocumentUri: runtime.rootDocumentId,
          graphRevision: runtime.graphRevision,
          sourceRevision: runtime.rootSourceRevision
        },
        evaluationRequestRevision: active.evaluationRequestRevision,
        rustRequestId,
        runtimeGeometry: {
          errors: active.evaluation.errors,
          geometryValueErrors: active.evaluation.geometryValueErrors ?? []
        }
      });
      return;
    }

    const current = currentAuthoritativeDocument(documentVersion);
    if (
      !current ||
      current.state.previewElements !== null ||
      current.state.docText !== current.state.sourceText ||
      lastAuthoritativeHostSourceSnapshotRef.current?.documentEpoch !== canvasDocumentEpochRef.current ||
      !evaluationStateIsCurrentFor(
        evaluationStateRef.current,
        current.state.compiledDocumentRevision
      )
    ) return;

    const bindingAnalysis = current.compiled.bindingAnalysis;
    const scalarDiagnostics = bindingAnalysis
      ? runtimeScalarDiagnostics({
          computedScalarBindings: evaluationRef.current.computedScalarBindings,
          bindingAnalysis,
          bindingIssueDiagnostics: current.compiled.bindingIssueDiagnostics,
          statements: current.compiled.statements,
          spans: current.compiled.spans,
          elementIdByStatementIndex: current.compiled.statementMap.elementIdByStatementIndex,
          propertySourcesByOccurrenceKey: current.compiled.propertyBindings ?? new Map(),
          occurrenceKeysByBindingId: current.compiled.occurrenceKeysByBindingId ?? new Map(),
          numericConsumerReferencesByBindingId: current.compiled.numericConsumerReferencesByBindingId ?? new Map(),
          elements: current.state.elements,
          freshness: { isSourceDirty: false, isEvaluationStale: false }
        })
      : [];
    const diagnostics = [
      ...scalarDiagnostics,
      ...runtimeGeometryDiagnostics({
        errors: evaluationRef.current.errors,
        geometryValueErrors: evaluationRef.current.geometryValueErrors,
        forGroupGeneratedRows: evaluationRef.current.forGroupGeneratedRows,
        compiledDocument: current.compiled,
        localModuleIntersections: true
      })
    ];
    api.postMessage({
      type: "runtimeDiagnosticsPublication",
      documentVersion,
      // Keep the Extension Host protocol strictly JSON-safe even if the
      // host-neutral diagnostic type later gains readonly/prototype-backed data.
      diagnostics: JSON.parse(JSON.stringify(diagnostics)) as typeof diagnostics
    });
  }, [api, currentAuthoritativeDocument, rustTransport]);

  useEffect(() => {
    const documentVersion = latestHostDocumentVersionRef.current;
    if (documentVersion !== null) publishCanonicalRuntimeDiagnostics(documentVersion);
  }, [evaluationState, publishCanonicalRuntimeDiagnostics]);

  useEffect(() => {
    const documentVersion = latestHostDocumentVersionRef.current;
    if (documentVersion !== null) publishCanvasObservation(documentVersion);
  }, [
    canvasSelectionEligibleElementIds,
    compiledDocumentRevision,
    evaluationState,
    multiDocumentGraphPublication,
    multiDocumentRuntimePresentation,
    observationSelectedElementIds,
    observationSelectionSubject,
    observationReadOnlyElementIds,
    belongingRangeAvailabilityEpoch,
    previewActive,
    publishCanvasObservation
  ]);

  useEffect(() => {
    const documentVersion = latestHostDocumentVersionRef.current;
    if (documentVersion !== null) publishInlineModuleCanvasTargets(documentVersion);
  }, [
    compiledDocumentRevision,
    evaluationState,
    multiDocumentRuntimePresentation,
    observationSelectedElementIds,
    observationSelectionSubject,
    previewActive,
    publishInlineModuleCanvasTargets
  ]);

  useEffect(() => {
    refreshCanvasTheme(canvasThemeGenerationRef.current);
    const observeHostSourceMessage = (
      message: Extract<ExtensionToVscodeMessage, { type: "replaceTextDocument" | "commitText" }>,
      provenHistory = false
    ): void => {
      const nextGeneration = hostDocumentGenerationRef.current + 1;
      const pendingSelectionRestore = pendingCanvasSelectionRestoreRef.current;
      if (pendingSelectionRestore && pendingSelectionRestore.hostDocumentGeneration !== nextGeneration) {
        pendingCanvasSelectionRestoreRef.current = null;
      }
      const pendingCoordinateSelection = pendingCoordinatePointConversionSelectionRef.current;
      if (pendingCoordinateSelection && (
        message.documentVersion !== pendingCoordinateSelection.documentVersion ||
        nextGeneration !== pendingCoordinateSelection.expectedDocumentGeneration + 1
      )) {
        pendingCoordinatePointConversionSelectionRef.current = null;
      }
      const pending = pendingCanvasFreePointSelectionRef.current;
      const isPendingCreationEcho = message.type === "commitText" &&
        message.reason === "edit" &&
        pending !== null &&
        pending.status !== "undone" &&
        nextGeneration === pending.lastDocumentGeneration + 1 &&
        message.documentVersion >= pending.lastDocumentVersion &&
        message.documentVersion > pending.expectedDocumentVersion &&
        normalizedSourceFor(message.sourceText) === pending.expectedSourceText &&
        (pending.acceptedDocumentVersion === null || pending.acceptedDocumentVersion === message.documentVersion);
      const isPendingCreationUndo = provenHistory && message.type === "commitText" &&
        message.reason === "undo" &&
        pending !== null &&
        pending.status !== "undone" &&
        nextGeneration === pending.lastDocumentGeneration + 1 &&
        message.documentVersion > pending.lastDocumentVersion &&
        normalizedSourceFor(message.sourceText) === pending.previousSourceText;
      const isPendingCreationRedo = provenHistory && message.type === "commitText" &&
        message.reason === "redo" &&
        pending?.status === "undone" &&
        nextGeneration === pending.lastDocumentGeneration + 1 &&
        message.documentVersion > pending.lastDocumentVersion &&
        normalizedSourceFor(message.sourceText) === pending.expectedSourceText;
      if (isPendingCreationEcho && pending) {
        pending.authoritativeDocumentGeneration = nextGeneration;
        pending.lastDocumentGeneration = nextGeneration;
        pending.lastDocumentVersion = message.documentVersion;
      } else if (isPendingCreationUndo && pending) {
        pending.status = "undone";
        pending.acceptedDocumentVersion = null;
        pending.authoritativeDocumentGeneration = null;
        pending.lastDocumentGeneration = nextGeneration;
        pending.lastDocumentVersion = message.documentVersion;
      } else if (isPendingCreationRedo && pending) {
        pending.status = "pending";
        pending.acceptedDocumentVersion = message.documentVersion;
        pending.authoritativeDocumentGeneration = nextGeneration;
        pending.lastDocumentGeneration = nextGeneration;
        pending.lastDocumentVersion = message.documentVersion;
      } else if (pending) {
        pendingCanvasFreePointSelectionRef.current = null;
      }
      hostDocumentGenerationRef.current = nextGeneration;
    };
    const isDuplicateHostSourceMessage = (
      message: Extract<ExtensionToVscodeMessage, { type: "replaceTextDocument" | "commitText" }>
    ): boolean => {
      const authoritative = lastAuthoritativeHostSourceSnapshotRef.current;
      return latestHostDocumentVersionRef.current === message.documentVersion &&
        authoritative?.documentVersion === message.documentVersion &&
        authoritative.hostDocumentUri === message.hostDocumentUri &&
        authoritative.normalizedSource === normalizedSourceFor(message.sourceText) &&
        normalizedSourceFor(useCadDocumentStore.getState().sourceText) === authoritative.normalizedSource;
    };

    const observePendingCanvasSourceCommit = (
      message: Extract<ExtensionToVscodeMessage, { type: "replaceTextDocument" | "commitText" }>
    ): boolean => {
      const pending = pendingCanvasSourceCommitRef.current;
      if (
        !pending ||
        message.type !== "commitText" ||
        message.reason !== "edit" ||
        message.documentVersion <= pending.expectedDocumentVersion ||
        normalizedSourceFor(message.sourceText) !== pending.expectedSourceText ||
        pending.previousSourceText === pending.expectedSourceText
      ) return false;
      pending.authoritativeDocumentVersion = message.documentVersion;
      setCanvasDragReleaseHostStatus(current => {
        if (!current || current.operationId !== pending.operationId) return current;
        if ((current.acknowledgedDocumentVersion !== null && current.acknowledgedDocumentVersion !== message.documentVersion) ||
            (current.committedGraph && current.committedGraph.documentVersion !== message.documentVersion)) return null;
        return { ...current, authoritativeDocumentVersion: message.documentVersion };
      });
      completePendingCanvasSourceCommit();
      return true;
    };

    const observeCanvasCommitResult = (
      message: Extract<ExtensionToVscodeMessage, { type: "canvasCommitResult" }>
    ): void => {
      const pending = pendingCanvasSourceCommitRef.current;
      if (!pending || pending.operationId !== message.operationId) return;
      if (message.status === "rejected") {
        pendingCanvasSourceCommitRef.current = null;
        api.postMessage({type:"canvasNativeEditFence",incarnationId:surfaceFeedbackIncarnationId,busy:Boolean(drawingCanvasRef.current?.hasUnsettledNativeEdit?.())});
        setCanvasDragReleaseHostStatus(current => current?.operationId === message.operationId ? null : current);
        useCadUiStore.getState().setCommandErrorMessage(staleSourceAnchorError);
        return;
      }
      if (
        message.documentVersion <= pending.expectedDocumentVersion ||
        pending.previousSourceText === pending.expectedSourceText
      ) return;
      pending.accepted = true;
      if (
        pending.authoritativeDocumentVersion === null &&
        latestHostDocumentVersionRef.current === message.documentVersion &&
        lastAuthoritativeHostSourceSnapshotRef.current?.documentVersion === message.documentVersion &&
        lastAuthoritativeHostSourceSnapshotRef.current.normalizedSource === pending.expectedSourceText
      ) {
        pending.authoritativeDocumentVersion = message.documentVersion;
      }
      setCanvasDragReleaseHostStatus(current => {
        if (!current || current.operationId !== message.operationId) return current;
        if ((pending.authoritativeDocumentVersion !== null && pending.authoritativeDocumentVersion !== message.documentVersion) ||
            (current.committedGraph && current.committedGraph.documentVersion !== message.documentVersion)) return null;
        return {
          ...current, acknowledgedDocumentVersion: message.documentVersion,
          authoritativeDocumentVersion: pending.authoritativeDocumentVersion
        };
      });
      completePendingCanvasSourceCommit();
    };

    const prepareCanvasDuplicateAsSnapshot = (
      message: Extract<ExtensionToVscodeMessage, { type: "canvasCommand" }>,
      onPlanSent: () => void
    ) => {
      if (message.commandId !== "duplicateAsSnapshot") return;
      snapshotSaveAuthorityRef.current=null;
      const invocation = message.snapshotSelection;
      const operationSelectionGeneration = invocation?.generation;
      const selectedReadOnlyPublicId = () => {
        const ui=useCadUiStore.getState(), runtime=multiDocumentRuntimePresentationRef.current;
        const id=ui.selectedElementIds[0];
        return ui.selectionSubject.kind==="elements"&&ui.selectedElementIds.length===1&&id&&
          runtime?.nestedPublicSnapshotIds?.has(id)&&invocation?.readOnlyPublicMemberId===id ? id : undefined;
      };
      const currentSnapshotSelection = () => invocation?.incarnationId === surfaceFeedbackIncarnationId &&
        nativeSelectionGenerationRef.current === operationSelectionGeneration &&
        evaluationStateRef.current.evaluationRequestRevision === invocation.evaluationRequestRevision &&
        (multiDocumentRuntimePresentationRef.current?.graphRevision ??
          useCadDocumentStore.getState().compiledDocumentRevision) === invocation.compiledDocumentRevision &&
        (invocation.readOnlyPublicMemberId
          ? Boolean(selectedReadOnlyPublicId())&&canvasSelectionContainsReadOnly(useCadUiStore.getState())
          : !canvasSelectionContainsReadOnly(useCadUiStore.getState()));
      if (!currentSnapshotSelection()) {
        useCadUiStore.getState().setCommandErrorMessage(
          canvasSelectionContainsReadOnly(useCadUiStore.getState())
            ? "編集できない図形を含む選択は、キャンバスから編集できません。"
            : "現在のSource、Canvas選択、評価結果を確認できないため、スナップショットを中止しました。"
        );
        return;
      }
      const expectedDocumentVersion = latestHostDocumentVersionRef.current;
      const hostUri = lastAuthoritativeHostSourceSnapshotRef.current?.hostDocumentUri;
      if (!Number.isSafeInteger(message.snapshotSaveRequestId) || !hostUri || message.hostDocumentUri !== hostUri || expectedDocumentVersion === null) {
        useCadUiStore.getState().setCommandErrorMessage(
          "現在のCanvasとSourceを確認できないため、スナップショット保存を中止しました。"
        );
        return;
      }
      const initialState = useCadDocumentStore.getState();
      const initialCompiled = effectiveCompiledDocument(initialState);
      const initialElements = effectiveElements(initialState);
      const initialCompiledDocumentRevision = initialState.compiledDocumentRevision;
      const capturedEvaluation = evaluationRef.current;
      const runtimePresentation = multiDocumentRuntimePresentationRef.current;
      const graphPublication = multiDocumentGraphPublicationRef.current;
      if (graphPublication?.status === "current" && graphPublication.canvasRuntime?.staleForCurrent) {
        useCadUiStore.getState().setCommandErrorMessage(
          "Canvas editing is disabled while the displayed geometry is stale. Review Source diagnostics and restore a current graph first."
        );
        return;
      }
      const graphBacked = Boolean(runtimePresentation || (
        graphPublication?.status === "current" && graphPublication.canvasRuntime &&
        !graphPublication.canvasRuntime.identityOnly && !graphPublication.canvasRuntime.staleForCurrent
      ));
      const graphAuthority = graphBacked && graphPublication?.status === "current" && graphPublication.canvasRuntime
        ? {
            rootDocumentId: graphPublication.graph.rootDocumentId,
            graphRevision: graphPublication.graph.revision,
            rootSourceRevision: graphPublication.graph.rootSource.sourceRevision
          }
        : undefined;
      const graphCompiled = graphBacked ? runtimePresentation?.sourceEditing?.compiled : undefined;
      const graphSourceText = graphBacked ? runtimePresentation?.sourceEditing?.sourceText : undefined;
      const commandElements = graphBacked ? runtimePresentation?.elements : initialElements;
      const commandCompiled = graphBacked ? graphCompiled : initialCompiled;
      // Graph authority proves normalized text; the editor caret addresses raw Source.
      const initialSourceText = initialState.sourceText;
      const initialNormalizedSource = normalizedSourceFor(initialSourceText);
      const initialSourceRevision = graphBacked
        ? runtimePresentation?.sourceEditing?.sourceRevision
        : initialCompiled.statementMap.sourceRevision;
      const initialEvaluationRevision = graphBacked
        ? runtimePresentation?.graphRevision
        : initialCompiledDocumentRevision;
      if (drawingCanvasRef.current?.hasProvisionalOverlap?.()) return;
      const initialSelectionState = useCadUiStore.getState();
      if (!currentSnapshotSelection()) return;
      const selectedElementIds = graphBacked
        ? initialSelectionState.selectionSubject?.kind === "elements"
          ? [...initialSelectionState.selectedElementIds]
          : []
        : getSelectedElementIds();
      const layerPresentation = projectCanvasLayerPresentation({
        compiledDocument: commandCompiled ?? initialCompiled,
        sourceDocuments: runtimePresentation?.layerSourceDocuments,
        moduleMaterialization: runtimePresentation?.revealMaterialization ?? commandCompiled?.moduleMaterialization,
        elements: commandElements ?? initialElements,
        evaluation: capturedEvaluation,
        viewOverrides: useCadUiStore.getState().canvasLayerViewOverrides,
        sourceVisibility: true
      });
      const canvasUi = useCadUiStore.getState();
      const selectionIsCurrent = () => {
        const currentUi = useCadUiStore.getState();
        if (!currentSnapshotSelection() || currentUi.canvasLayerViewOverrides !== canvasUi.canvasLayerViewOverrides) return false;
        const currentSelection = graphBacked
          ? currentUi.selectionSubject?.kind === "elements" ? currentUi.selectedElementIds : []
          : getSelectedElementIds();
        return currentSelection.length === selectedElementIds.length &&
          currentSelection.every((id, index) => id === selectedElementIds[index]);
      };
      const authorityIsCurrent = () => {
        if (expectedDocumentVersion === null) return false;
        const currentHost = currentHostSourceAuthorityFor(expectedDocumentVersion);
        const currentState = useCadDocumentStore.getState();
        if (!currentHost || currentHost.source.hostDocumentUri !== message.hostDocumentUri ||
            !initialSourceText || currentState.sourceText !== initialSourceText ||
            (graphBacked && graphSourceText !== initialNormalizedSource) ||
            (!graphBacked && currentState.docText !== initialSourceText) || !selectionIsCurrent() ||
            evaluationRef.current !== capturedEvaluation ||
            evaluationStateRef.current.evaluation !== capturedEvaluation) return false;
        if (graphBacked) {
          const publication = multiDocumentGraphPublicationRef.current;
          const currentRuntime = multiDocumentRuntimePresentationRef.current;
          const ownership = runtimePresentation?.sourceOwnership;
          const graph = publication?.status === "current" ? publication.graph : null;
          const publishedRuntime = publication?.status === "current" ? publication.canvasRuntime : null;
          if (!graphAuthority || !ownership || !runtimePresentation?.sourceEditing || !graph ||
              !publishedRuntime || publishedRuntime.identityOnly || publishedRuntime.staleForCurrent ||
              publication?.status !== "current" || publication.documentVersion !== expectedDocumentVersion ||
              publication.hostDocumentUri !== currentHost.source.hostDocumentUri ||
              currentHost.source.hostDocumentUri !== graphAuthority.rootDocumentId ||
              graph.rootDocumentId !== graphAuthority.rootDocumentId ||
              graph.rootSource.documentId !== graphAuthority.rootDocumentId ||
              graph.rootSource.kind !== "root-current" ||
              graph.revision !== graphAuthority.graphRevision ||
              graph.rootSource.sourceRevision !== graphAuthority.rootSourceRevision ||
              graph.rootSource.normalizedSource !== currentHost.source.normalizedSource ||
              runtimePresentation !== currentRuntime ||
              runtimePresentation.rootDocumentId !== graph.rootDocumentId ||
              runtimePresentation.graphRevision !== graph.revision ||
              runtimePresentation.rootSourceRevision !== graph.rootSource.sourceRevision ||
              runtimePresentation.sourceEditing.sourceText !== currentHost.source.normalizedSource ||
              runtimePresentation.sourceEditing.sourceRevision !== graph.rootSource.sourceRevision ||
              runtimePresentation.sourceEditing.compiled.spans.sourceMap.source !== currentHost.source.normalizedSource ||
              runtimePresentation.sourceEditing.compiled.spans.sourceMap.sourceRevision !== graph.rootSource.sourceRevision ||
              runtimePresentation.sourceEditing.compiled.statementMap.sourceRevision !== graph.rootSource.sourceRevision ||
              ownership.rootDocumentId !== graph.rootDocumentId ||
              ownership.graphRevision !== graph.revision ||
              ownership.rootSourceRevision !== graph.rootSource.sourceRevision ||
              publishedRuntime.graphRevision !== runtimePresentation.graphRevision ||
              publishedRuntime.rootDocumentId !== runtimePresentation.rootDocumentId ||
              publishedRuntime.rootSourceRevision !== runtimePresentation.rootSourceRevision ||
              JSON.stringify(publishedRuntime.modulePresentation.sourceOwnership) !== JSON.stringify(ownership) ||
              JSON.stringify(publishedRuntime.preparedRustEvaluation.input.elements.map(({ id }) => id)) !==
                JSON.stringify(runtimePresentation.elements.map(({ id }) => id))) return false;
          const currentDependencies = [...graph.dependencyFingerprints]
            .map(({ documentId, savedSourceFingerprint }) => ({ documentId, savedSourceFingerprint }))
            .sort((left, right) => left.documentId.localeCompare(right.documentId));
          const capturedDependencies = [...ownership.dependencySourceIdentities]
            .sort((left, right) => left.documentId.localeCompare(right.documentId));
          if (JSON.stringify(currentDependencies) !== JSON.stringify(capturedDependencies)) return false;
          return evaluationStateIsCurrentFor(evaluationStateRef.current, graph.revision) &&
            evaluationStateRef.current.evaluationRevision === graph.revision;
        }
        const current = currentAuthoritativeDocument(expectedDocumentVersion);
        return Boolean(current && current.state.compiledDocumentRevision === initialCompiledDocumentRevision &&
          currentState.sourceText === initialSourceText && currentState.docText === initialSourceText &&
          current.compiled.statementMap.sourceRevision === initialSourceRevision &&
          evaluationStateIsCurrentFor(evaluationStateRef.current, initialCompiledDocumentRevision));
      };
      dispatchCommand("duplicateAsSnapshot", {
        evaluation: capturedEvaluation,
        baseEvaluation: capturedEvaluation,
        evaluationIsCurrent: authorityIsCurrent(),
        duplicateSnapshotSelectedElementIds: selectedElementIds,
        duplicateSnapshotReadOnlyPublicMemberId:selectedReadOnlyPublicId(),
        duplicateSnapshotOwnerCaptions: runtimePresentation?.identityOwnerCaptions,
        duplicateSnapshotSaveSource: sourceText => {
          snapshotSaveAuthorityRef.current = { requestId: message.snapshotSaveRequestId,
            current: () => currentSnapshotSelection() && authorityIsCurrent() &&
              !drawingCanvasRef.current?.hasProvisionalOverlap?.() };
          // Publish the exact current selection receipt before the plan.
          publishCanvasObservation(expectedDocumentVersion);
          api.postMessage({
            type: "canvasSnapshotSavePlan", requestId: message.snapshotSaveRequestId,
            documentVersion: expectedDocumentVersion, hostDocumentUri: hostUri,
            incarnationId: invocation.incarnationId,
            selectionGeneration: nativeSelectionGenerationRef.current, selectedElementIds,
            compiledDocumentRevision: invocation.compiledDocumentRevision,
            evaluationRequestRevision: invocation.evaluationRequestRevision,
            ...(graphAuthority ? { graphAuthority } : {}), sourceText
          });
          onPlanSent();
        },
        duplicateSnapshotGraphBacked: graphBacked,
        duplicateSnapshotCompiledDocument: graphBacked ? graphCompiled : undefined,
        duplicateSnapshotSourceText: graphBacked ? initialSourceText : undefined,
        duplicateSnapshotElements: graphBacked ? runtimePresentation?.elements : undefined,
        duplicateSnapshotEvaluationRevision: graphBacked ? initialEvaluationRevision : undefined,
        duplicateSnapshotRuntimeSourceOwnership: graphBacked ? runtimePresentation?.sourceOwnership : undefined,
        duplicateSnapshotGraphAuthority: graphAuthority,
        duplicateSnapshotAuthorityIsCurrent: authorityIsCurrent,
        duplicateSnapshotSelectionIsCurrent: selectionIsCurrent,
        duplicateSnapshotCanvasPresentation: {
          showCanvasPoints: canvasUi.showCanvasPoints,
          canvasLayerPresentation: layerPresentation
        },
        recordSelectionHistory: true,
        finalizeCanvasInteraction: () => drawingCanvasRef.current?.finalizeCanvasInteraction(),
        nativeDocumentHistory: true
      });
    };

    const runCanvasDuplicateAsSnapshot = (
      message: Extract<ExtensionToVscodeMessage, { type: "canvasCommand" }>
    ) => {
      if (message.commandId !== "duplicateAsSnapshot") return;
      let planSent = false;
      const previousError = useCadUiStore.getState().commandErrorEvent;
      try {
        prepareCanvasDuplicateAsSnapshot(message, () => { planSent = true; });
      } finally {
        if (!planSent && Number.isSafeInteger(message.snapshotSaveRequestId)) {
          const event = useCadUiStore.getState().commandErrorEvent;
          const explanation = event !== previousError ? event?.message : undefined;
          if (explanation) useCadUiStore.getState().setCommandErrorMessage(explanation,{alreadyReportedByHost:true});
          api.postMessage({type:"canvasSnapshotSaveRejected",requestId:message.snapshotSaveRequestId,
            incarnationId:surfaceFeedbackIncarnationId, ...(explanation ? {explanation} : {})});
        }
      }
    };

    const runCanvasFreePointAtPointer = (
      message: Extract<ExtensionToVscodeMessage, { type: "canvasFreePointAtPointer" }>
    ): void => {
      const reject = (rejectionReason: string): void => {
        useCadUiStore.getState().setCommandErrorMessage(rejectionReason, { alreadyReportedByHost: true });
        api.postMessage({
          type: "canvasFreePointAtPointerResult",
          requestId: message.requestId,
          status: "rejected",
          documentVersion: latestHostDocumentVersionRef.current ?? message.documentVersion,
          rejectionReason
        });
      };
      if (pendingCanvasFreePointCommitRef.current !== null) {
        reject(staleSourceAnchorError);
        return;
      }
      if (!Number.isFinite(message.pointer.x) || !Number.isFinite(message.pointer.y)) {
        reject(canvasPointerError);
        return;
      }
      if (!Number.isFinite(message.documentVersion) || !Number.isInteger(message.documentVersion)) {
        reject(sourceCreationInsertionUnsafeError);
        return;
      }

      const current = currentAuthoritativeCanvasSourceDocument(message.documentVersion);
      if (!current) {
        reject(canvasAuthorityRejectionErrorFor(message.documentVersion));
        return;
      }
      const graphAuthority = current.graphAuthority;

      const sourceTextLines = current.source.normalizedSource.split("\n");
      const requestedSourcePosition = message.sourcePosition;
      const requestedPositionIsCurrentAndValid =
        requestedSourcePosition.documentVersion === message.documentVersion &&
        Number.isInteger(requestedSourcePosition.line) &&
        requestedSourcePosition.line >= 0 &&
        requestedSourcePosition.line < sourceTextLines.length &&
        Number.isInteger(requestedSourcePosition.character) &&
        requestedSourcePosition.character >= 0 &&
        requestedSourcePosition.character <= (sourceTextLines[requestedSourcePosition.line]?.length ?? -1);
      const sourceInsertionOffset = requestedPositionIsCurrentAndValid
        ? sourceOffsetForLineCharacter(
            current.state.sourceText,
            requestedSourcePosition.line,
            requestedSourcePosition.character
          )
        : null;
      if (sourceInsertionOffset === null) {
        reject(sourceCreationInsertionUnsafeError);
        return;
      }

      const placement = creationPlacementForTarget(
        current.elements,
        { insertionIndex: 0 },
        current.evaluationLimitIndex
      );
      const recipe = creationRecipeForType("freePoint");
      if (!recipe) {
        reject(sourceCreationInsertionUnsafeError);
        return;
      }
      const element = applyCreationPlacement(
        emitCreationRecipe(recipe, {
          x: message.pointer.x,
          y: message.pointer.y
        }, {
          elements: current.elements,
          referenceElements: placement.referenceElements
        }),
        placement
      );
      const revalidated = currentAuthoritativeCanvasSourceDocument(message.documentVersion);
      if (
        !revalidated ||
        revalidated.source.sourceRevision !== current.source.sourceRevision ||
        revalidated.source.normalizedSource !== current.source.normalizedSource ||
        revalidated.state.sourceRevision !== current.state.sourceRevision ||
        revalidated.state.sourceText !== current.state.sourceText ||
        revalidated.sourceEditing?.sourceText !== current.sourceEditing?.sourceText
      ) {
        reject(canvasAuthorityRejectionErrorFor(message.documentVersion));
        return;
      }

      const uiState = useCadUiStore.getState();
      const previousSelection: SelectionSnapshot = {
        selectedElementId: uiState.selectedElementId,
        selectedElementIds: [...uiState.selectedElementIds],
        selectionAnchorElementId: uiState.selectionAnchorElementId
      };
      const previousSourceText = useCadDocumentStore.getState().sourceText;
      const declarationText = sourceCreationTextForElements([element]);
      const textInsertion = declarationText === null ? null : sourceTextInsertionAtOffset({
        sourceText: current.state.sourceText,
        offset: sourceInsertionOffset,
        declarationText
      });
      if (!textInsertion) {
        reject(sourceInsertionError);
        return;
      }
      const sourceCommitResult = useCadDocumentStore.getState().commitAuthoritativeSourceInsertion(
        {
          sourceText: current.state.sourceText,
          sourceRevision: current.state.sourceRevision
        },
        sourceInsertionOffset,
        textInsertion.insertedText,
        { createdElementIds: [element.id] }
      );
      const insertedElementIds: ElementId[] = [element.id];
      const selectedElementId: ElementId | null = element.id;
      const compiled = useCadDocumentStore.getState().currentCompiled;
      const selectedSourceStatementIndex = [...compiled.sourceElementsByStatementIndex.entries()]
        .find(([, sourceElement]) => sourceElement.id === element.id)?.[0];
      if (sourceCommitResult.status !== "applied") {
        reject(
          sourceCommitResult.status === "rejected"
            ? canvasAuthorityRejectionErrorFor(message.documentVersion)
            : sourceInsertionError
        );
        return;
      }

      const committedSourceText = useCadDocumentStore.getState().sourceText;
      const declarationEndOffset = textInsertion.declarationOffset + textInsertion.declarationLength;
      const selectionIntent: PendingCanvasFreePointSelection = {
        requestId: message.requestId,
        lastDocumentGeneration: hostDocumentGenerationRef.current,
        lastDocumentVersion: message.documentVersion,
        previousSourceText: normalizedSourceFor(previousSourceText),
        expectedDocumentVersion: message.documentVersion,
        expectedSourceText: normalizedSourceFor(committedSourceText),
        selectedElementId,
        selectedElementIds: insertedElementIds,
        selectionAnchorElementId: selectedElementId,
        ...(selectedSourceStatementIndex !== undefined ? { sourceStatementIndex: selectedSourceStatementIndex } : {}),
        acceptedDocumentVersion: null,
        authoritativeDocumentGeneration: null,
        status: "pending"
      };
      pendingCanvasFreePointSelectionRef.current = selectionIntent;
      pendingCanvasFreePointCommitRef.current = {
        requestId: message.requestId,
        expectedDocumentVersion: message.documentVersion,
        previousSourceText,
        previousSelection,
        selectionIntent,
        nextSourcePosition: sourcePositionAtOffset(committedSourceText, declarationEndOffset)
      };
      postCanvasCommit(message.requestId, undefined, undefined, graphAuthority);
    };

    const handleInlineModuleSelectionRequest = (
      message: Extract<ExtensionToVscodeMessage, { type: "inlineModuleSelectionRequest" }>
    ): void => {
      const current = currentAuthoritativeDocument(message.documentVersion);
      if (!current || current.source.normalizedSource !== message.normalizedSource) {
        api.postMessage({
          type: "inlineModuleSelectionResult",
          requestId: message.requestId,
          documentVersion: message.documentVersion,
          status: "rejected"
        });
        return;
      }
      if (!evaluationStateIsCurrentFor(evaluationStateRef.current, current.state.compiledDocumentRevision)) {
        deferredInlineModuleSelectionRequestRef.current = message;
        return;
      }

      const currentEvaluation = evaluationRef.current;
      const runtimeElements = effectiveElements(current.state);
      const runtimePresentation = multiDocumentRuntimePresentationRef.current;
      const layerPresentation = projectCanvasLayerPresentation({
        compiledDocument: current.compiled,
        sourceDocuments: runtimePresentation?.layerSourceDocuments,
        moduleMaterialization: runtimePresentation?.revealMaterialization ?? current.compiled.moduleMaterialization,
        elements: runtimeElements,
        evaluation: currentEvaluation,
        viewOverrides: useCadUiStore.getState().canvasLayerViewOverrides,
        sourceVisibility: true
      });
      const selectionEligibleIds = computeCanvasSelectionEligibleElementIds({
        elements: runtimeElements,
        evaluation: currentEvaluation,
        moduleMaterialization: runtimePresentation?.revealMaterialization ?? current.compiled.moduleMaterialization,
        showCanvasPoints: useCadUiStore.getState().showCanvasPoints,
        canvasLayerPresentation: layerPresentation
      });
      const selectionIds: string[] = [];
      const seenSelectionIds = new Set<string>();
      for (const proof of message.generatedGroups) {
        const statement = current.compiled.statements[proof.sourceStatementIndex];
        const statementId = current.compiled.statementMap?.statementIdByStatementIndex?.get(proof.sourceStatementIndex);
        if (
          !statementId ||
          !statement ||
          statement.kind !== "namespace" ||
          statement.name !== proof.generatedGroupName ||
          statement.sourceRevision !== current.source.sourceRevision ||
          statement.documentRange.from !== proof.sourceRange.from ||
          statement.documentRange.to !== proof.sourceRange.to
        ) continue;
        for (const id of authoredNamespaceRuntimeDescendants(
          { ...current.compiled, moduleMaterialization: runtimePresentation?.revealMaterialization ?? current.compiled.moduleMaterialization,
            statementMap: current.compiled.statementMap! },
          proof.sourceStatementIndex, runtimeElements, runtimeTemplateIdsByGeneratedId(currentEvaluation.forGroupGeneratedRows)
        )) {
          if (!selectionEligibleIds.has(id) || seenSelectionIds.has(id)) continue;
          seenSelectionIds.add(id);
          selectionIds.push(id);
        }
      }

      if (selectionIds.length === 0 || !replaceCanvasSelection(
        selectionIds,
        selectionIds[0],
        false,
        "requested",
        selectionEligibleIds
      )) {
        api.postMessage({
          type: "inlineModuleSelectionResult",
          requestId: message.requestId,
          documentVersion: message.documentVersion,
          status: "rejected"
        });
        return;
      }
      api.postMessage({
        type: "inlineModuleSelectionResult",
        requestId: message.requestId,
        documentVersion: message.documentVersion,
        status: "selected",
        selectedRuntimeElementIds: selectionIds
      });
    };

    const recordLocalCompilerFailure = (documentUri: string | undefined, documentVersion: number, error: unknown): void => {
      if (!documentUri || latestHostDocumentVersionRef.current !== documentVersion) return;
      const currentSource = lastAuthoritativeHostSourceSnapshotRef.current;
      const previousFailure = surfaceCompilerFailureRef.current;
      if ((currentSource && currentSource.hostDocumentUri !== documentUri) ||
          (previousFailure && previousFailure.documentVersion > documentVersion)) return;
      const details = error instanceof Error ? error.message : String(error);
      const failure: VscodeSurfaceCompilerFailure = {
        type: "surfaceCompilerFailure",
        incarnationId: surfaceFeedbackIncarnationId,
        surface: "canvas",
        documentUri,
        documentVersion,
        message: `Unexpected internal compiler failure: ${details}`
      };
      invalidateLayerView();
      surfaceCompilerFailureRef.current = failure;
      setSurfaceCompilerFailure(failure);
      multiDocumentGraphPublicationRef.current = null;
      multiDocumentRuntimePresentationRef.current = null;
      setMultiDocumentGraphPublication(null);
      api.postMessage(failure);
    };

    const onMessage = (event: MessageEvent<ExtensionToVscodeMessage>) => {
      const message = event.data;
      if (rustTransport.handleMessage(message)) return;
      if (message.type === "lockedBezierStartLengthResult") {
        drawingCanvasRef.current?.receiveLockedBezierStartLength?.(message);
        return;
      }
      if (message.type === "canvasSnapshotSaveFinished") {
        if(snapshotSaveAuthorityRef.current?.requestId===message.requestId)snapshotSaveAuthorityRef.current=null;
        return;
      }
      if (message.type === "canvasSnapshotSaveValidate") {
        const held = snapshotSaveAuthorityRef.current;
        const current = held?.requestId === message.requestId && held.current();
        if(current && latestHostDocumentVersionRef.current !== null) publishCanvasObservation(latestHostDocumentVersionRef.current);
        api.postMessage({type:"canvasSnapshotSaveValidated",requestId:message.requestId,validationId:message.validationId,current:Boolean(current)});
        if(held?.requestId===message.requestId)snapshotSaveAuthorityRef.current=null;
        return;
      }
      if (message.type === "canvasOperationRefusalCheck") {
        const carriesDefinitionSelection = message.reason === "no-definition-selection" ||
          message.reason === "multi-definition-selection";
        const definitionFrameIsCurrent = () => {
          const frame = message.definitionFrame;
          const publication = multiDocumentGraphPublicationRef.current;
          const runtime = multiDocumentRuntimePresentationRef.current;
          const revision = runtime?.graphRevision ?? currentAuthoritativeDocument(message.documentVersion)?.state.compiledDocumentRevision;
          const evaluation = evaluationStateRef.current;
          return !!frame && publication?.status === "current" && publication.graph.valid &&
            publication.documentVersion === message.documentVersion &&
            publication.graph.revision === frame.graphRevision && publication.graph.rootSource.sourceRevision === frame.sourceRevision &&
            revision === frame.compiledDocumentRevision && evaluation.evaluationRevision === frame.evaluationRevision &&
            evaluation.evaluationRequestRevision === frame.evaluationRequestRevision;
        };
        const current = message.incarnationId === surfaceFeedbackIncarnationId &&
          message.documentVersion === latestHostDocumentVersionRef.current &&
          currentHostSourceAuthorityFor(message.documentVersion) !== null &&
          !isEditableFocusTarget(document.activeElement) &&
          pendingCanvasSourceCommitRef.current === null &&
          (!carriesDefinitionSelection || definitionFrameIsCurrent()) &&
          (message.reason === "overlap"
            ? drawingCanvasRef.current?.hasProvisionalOverlap?.(message.gate) === true
            : message.reason === "missing-dependency" && message.operation === "source-definition"
              ? (() => {
                  const display = lastMissingDefinitionDisplay.current;
                  const publication = multiDocumentGraphPublicationRef.current;
                  return Boolean(display && display.documentEpoch === canvasDocumentEpochRef.current &&
                    display.hostDocumentUri === lastAuthoritativeHostSourceSnapshotRef.current?.hostDocumentUri &&
                    publication?.status === "current" && !publication.graph.valid &&
                    publication.hostDocumentUri === display.hostDocumentUri &&
                    publication.documentVersion === message.documentVersion && publication.graph.revision === display.graphRevision &&
                    publication.graph.rootSource.sourceRevision === display.sourceRevision &&
                    drawingCanvasRef.current?.hasCurrentMissingDefinitionDisplay?.(message.gate));
                })()
              : message.reason === "multi-copy-selection" && message.operation === "copy"
                ? message.gate === nativeSelectionGenerationRef.current &&
                  drawingCanvasRef.current?.hasCurrentMultiCopyRefusal?.() === true
                : message.reason === "multi-definition-selection" && message.operation === "source-definition"
                  ? message.gate === nativeSelectionGenerationRef.current &&
                    drawingCanvasRef.current?.hasCurrentMultiDefinitionRefusal?.() === true
                : ((message.reason === "no-copy-selection" && message.operation === "copy") ||
                    (message.reason === "no-definition-selection" && message.operation === "source-definition"))
                ? (() => {
                    const display = lastEmptyCopyDisplay.current;
                    const publication = multiDocumentGraphPublicationRef.current;
                    return Boolean(display && display.documentEpoch === canvasDocumentEpochRef.current &&
                      display.hostDocumentUri === lastAuthoritativeHostSourceSnapshotRef.current?.hostDocumentUri &&
                      publication?.status === "current" && publication.graph.valid &&
                      publication.hostDocumentUri === display.hostDocumentUri &&
                      publication.documentVersion === message.documentVersion && publication.graph.revision === display.graphRevision &&
                      publication.graph.rootSource.sourceRevision === display.sourceRevision &&
                      drawingCanvasRef.current?.hasCurrentEmptyCopyDisplay?.(message.gate));
                  })()
                : message.reason === "private-module" && message.operation === "copy" &&
              drawingCanvasRef.current?.hasProvisionalOverlap?.() !== true &&
              drawingCanvasRef.current?.hasCurrentPrivateCopyRefusal?.(message.gate) === true);
        api.postMessage({
          type: "canvasOperationRefusalChecked", requestId: message.requestId,
          documentVersion: message.documentVersion, incarnationId: surfaceFeedbackIncarnationId, current,
          ...(message.phase ? { phase: message.phase } : {})
        });
        return;
      }
      if (message.type === "canvasReferenceCopyProofResult" || message.type === "canvasReferenceCopyStaleCandidatesResult" ||
        message.type === "canvasReferenceCopyOpen" ||
        message.type === "canvasReferenceCopyConfirm" || message.type === "canvasReferenceCopyFinish" ||
        message.type === "canvasReferenceCopyCollectBatch") {
        const receive = drawingCanvasRef.current?.receiveCanvasReferenceCopy;
        if (receive) receive(message);
        else if (message.type === "canvasReferenceCopyCollectBatch") api.postMessage({
          type: "canvasReferenceCopyCancel", requestId: message.requestId, generation: message.generation
        });
        return;
      }
      if (message.type === "canvasHoverReceipt") {
        hoverPublisher.acknowledge(message);
        return;
      }
      if (message.type === "surfaceFeedbackIncarnationChallenge") {
        api.postMessage({
          type: "surfaceFeedbackIncarnationAcknowledgement",
          challengeId: message.challengeId,
          incarnationId: surfaceFeedbackIncarnationId
        });
        return;
      } else if (message.type === "surfaceCompilerFailure") {
        if (message.surface !== "canvas" || message.incarnationId !== surfaceFeedbackIncarnationId) return;
        const currentSource = lastAuthoritativeHostSourceSnapshotRef.current;
        const currentVersion = latestHostDocumentVersionRef.current;
        const previousFailure = surfaceCompilerFailureRef.current;
        if ((currentSource && currentSource.hostDocumentUri !== message.documentUri) ||
            (currentVersion !== null && message.documentVersion < currentVersion) ||
            (previousFailure && previousFailure.documentVersion > message.documentVersion)) return;
        invalidateLayerView();
        surfaceCompilerFailureRef.current = message;
        setSurfaceCompilerFailure(message);
        latestHostDocumentVersionRef.current = message.documentVersion;
        setLatestHostDocumentVersion(message.documentVersion);
        const failureDocumentEpoch = advanceCanvasDocumentEpoch();
        if (currentSource && currentSource.documentVersion === message.documentVersion &&
            currentSource.hostDocumentUri === message.documentUri &&
            currentSource.normalizedSource === normalizedSourceFor(useCadDocumentStore.getState().sourceText)) {
          lastAuthoritativeHostSourceSnapshotRef.current = {
            ...currentSource,
            documentEpoch: failureDocumentEpoch
          };
          setAuthoritativeHostSourceSnapshot(lastAuthoritativeHostSourceSnapshotRef.current);
        }
        multiDocumentGraphPublicationRef.current = null;
        multiDocumentRuntimePresentationRef.current = null;
        setMultiDocumentGraphPublication(null);
        return;
      } else if (message.type === "canvasUpdateProgress") {
        const trackedFrame = lastDrawnLayerViewFrame.current;
        if (trackedFrame && message.generation > trackedFrame.updateGeneration) invalidateLayerView();
        setCanvasUpdateProgress(current => {
          if (current && message.generation < current.generation) return current;
          if (current && message.generation === current.generation) return current;
          return { documentVersion: message.documentVersion, generation: message.generation };
        });
        return;
      } else if (message.type === "canvasCoordinatePointCreationAbort") {
        if(coordinatePointCreationModeRunRef.current?.modeRunId===message.modeRunId)finishCoordinatePointCreation();
        return;
      } else if (message.type === "canvasCoordinatePointCreationStart") {
        startCoordinatePointCreation(message.requestId, message.documentVersion, message.hostDocumentUri);
        return;
      } else if (message.type === "multiDocumentGraphPublication") {
        const publicationGraph = message.status === "current" ? message.graph : null;
        recordCanvasOpenWebviewPhase("graphPublicationReceived", {
          documentVersion: message.documentVersion,
          sourceRevision: publicationGraph?.rootSource.sourceRevision ?? null,
          graphRevision: publicationGraph?.revision ?? null
        });
        const openRoot = lastAuthoritativeHostSourceSnapshotRef.current?.hostDocumentUri;
        if (message.documentVersion !== null &&
          isStaleHostDocumentVersion(latestHostDocumentVersionRef.current, message.documentVersion)) return;
        if (message.status === "current" && message.hostDocumentUri === message.graph.rootDocumentId &&
          (!openRoot || openRoot === message.hostDocumentUri)) {
          const last = lastGraphPublicationRef.current;
          const { rootDocumentId, revision } = message.graph;
          if (last?.rootDocumentId === rootDocumentId && revision <= last.revision) return;
          lastGraphPublicationRef.current = { rootDocumentId, revision };
        }
        setCanvasDragReleaseHostStatus(current => {
          if (!current || current.baseGraph === message || current.committedGraph === message ||
              graphBuildMayBelongToCanvasDragRelease(current, message)) return current;
          if (message.status !== "current") return null;
          if (graphCompletesCanvasDragBase(current, message)) return { ...current, baseGraph: message };
          if (!graphAdvancesCanvasDragRelease(current, message)) return null;
          return { ...current, committedGraph: message, committedGraphRevision: message.graph.revision };
        });
        useCadUiStore.getState().setGeneratedCanvasSelectionEligibility(null);
        const trackedFrame = lastDrawnLayerViewFrame.current;
        if (trackedFrame && (message.status !== "current" || !message.graph.valid ||
            trackedFrame.graphIdentity?.graphRevision !== message.graph.revision)) invalidateLayerView();
        multiDocumentGraphPublicationRef.current = message;
        if (nativeReleaseCaptureRef.current && message.status === "current" &&
            message.documentVersion !== null && message.hostDocumentUri === message.graph.rootDocumentId) {
          nativeReleaseCaptureRef.current.observeGraph({
            rootUri: message.hostDocumentUri, documentVersion: message.documentVersion,
            sourceRevision: message.graph.rootSource.sourceRevision, graphRevision: message.graph.revision
          }, message.graph.rootSource.normalizedSource);
        } else if (nativeReleaseCaptureRef.current && message.status !== "current") {
          const rootUri = message.hostDocumentUri ?? openRoot;
          const documentVersion = message.documentVersion ?? latestHostDocumentVersionRef.current;
          if (rootUri && documentVersion !== null) {
            nativeReleaseCaptureRef.current.invalidateGraph({ rootUri, documentVersion });
          }
        }
        multiDocumentRuntimePresentationRef.current = null;
        setMultiDocumentGraphPublication(message);
        return;
      } else if (message.type === "canvasFreePointAtPointer") {
        runCanvasFreePointAtPointer(message);
        return;
      } else if (message.type === "canvasSeamHighlight") {
        if (message.sequence <= seamSequence.current) return;
        seamSequence.current = message.sequence;
        const display = message.display, drawn = lastDrawnLayerViewFrame.current;
        if (!display || !drawn || !sameCanvasLayerViewFrame(drawn, display.frame) ||
            !canvasLayerViewReceiptMatchesAuthority(display)) {
          setSeamHighlight(null);
          return;
        }
        setSeamHighlight(display);
        if (display.fit && drawingCanvasRef.current?.hasCurrentCanvasLayerViewFrame?.(display.frame)) {
          const rect = canvasFocusRef.current?.getBoundingClientRect();
          const bounds = sewingBounds(display.traces);
          const ui = useCadUiStore.getState();
          const fitted = rect && bounds && fitCanvasViewportToBounds({
            bounds, size: { width: rect.width, height: rect.height }, currentZoom: ui.canvasViewport.zoom,
            paddingPx: CANVAS_FIT_PADDING_PX, maxZoom: MAX_CANVAS_ZOOM
          });
          if (fitted) ui.setCanvasViewport(fitted);
        }
        return;
      } else if (message.type === "canvasLayerViewRestore") {
        const lastDrawn = lastDrawnLayerViewFrame.current;
        if (!isCanvasLayerViewOverrides(message.overlays) || !canvasLayerViewReceiptMatchesAuthority(message) ||
            !lastDrawn || !sameCanvasLayerViewFrame(lastDrawn, message.frame)) return;
        const previous = pendingLayerView.current ?? acceptedLayerView.current;
        if (previous && sameCanvasLayerViewFrame(previous.frame, message.frame) &&
            (message.requestId ?? 0) <= (previous.requestId ?? 0)) return;
        // An acknowledged receipt can arrive while a transient drag preview
        // owns the display. Do not project it until its exact frame resumes.
        pendingLayerView.current = message;
        if (canvasLayerViewFrameIsCurrent(message)) onCanvasLayerViewFrameEligible(message.frame, false);
        return;
      } else if (message.type === "canvasCommitResult") {
        nativeReleaseCaptureRef.current?.observeAck(message.operationId, message.documentVersion, message.status === "accepted");
        observeCanvasCommitResult(message);
        const pending = pendingCanvasFreePointCommitRef.current;
        if (!pending || pending.requestId !== message.operationId) return;
        pendingCanvasFreePointCommitRef.current = null;
        if (
          pendingCanvasFreePointSelectionRef.current !== pending.selectionIntent ||
          (message.status === "accepted" && pending.selectionIntent.status === "undone")
        ) {
          api.postMessage({
            type: "canvasFreePointAtPointerResult",
            requestId: pending.requestId,
            status: "rejected",
            documentVersion: latestHostDocumentVersionRef.current ?? message.documentVersion
          });
          return;
        }
        if (
          message.status !== "accepted" ||
          !Number.isInteger(message.documentVersion) ||
          message.documentVersion < pending.expectedDocumentVersion
        ) {
          pendingCanvasFreePointSelectionRef.current = null;
          useCadDocumentStore.getState().replaceTextDocument(pending.previousSourceText, {
            currentFilePath: null,
            dirtySinceSave: false,
            namespaceTransition: useCadDocumentStore.getState().currentCompiled.namespaceTransition
          });
          pendingCanvasSelectionRestoreRef.current = {
            sourceText: normalizedSourceFor(pending.previousSourceText),
            sourceRevision: useCadDocumentStore.getState().sourceRevision,
            hostDocumentGeneration: hostDocumentGenerationRef.current,
            selection: pending.previousSelection
          };
          tryApplyPendingCanvasSelectionRestore();
          const rejectionReason = staleSourceAnchorError;
          useCadUiStore.getState().setCommandErrorMessage(rejectionReason, { alreadyReportedByHost: true });
          api.postMessage({
            type: "canvasFreePointAtPointerResult",
            requestId: pending.requestId,
            status: "rejected",
            documentVersion: message.documentVersion,
            rejectionReason
          });
          return;
        }
        if (
          pendingCanvasFreePointSelectionRef.current === pending.selectionIntent &&
          pending.selectionIntent.status === "pending" &&
          message.documentVersion > pending.expectedDocumentVersion
        ) {
          pending.selectionIntent.acceptedDocumentVersion = message.documentVersion;
          pending.selectionIntent.lastDocumentVersion = message.documentVersion;
          tryApplyPendingCanvasSelectionRestore();
        }
        api.postMessage({
          type: "canvasFreePointAtPointerResult",
          requestId: pending.requestId,
          status: "applied",
          documentVersion: message.documentVersion,
          nextSourcePosition: pending.nextSourcePosition
        });
        return;
      } else if (message.type === "coordinatePointConversionSelection") {
        const current = currentAuthoritativeDocument(message.documentVersion);
        if (message.successfulTargetSourceStatementIndexes.length === 0) return;
        if (!current) {
          deferCoordinatePointConversionSelection(message);
          return;
        }
        pendingCoordinatePointConversionSelectionRef.current = null;
        const currentRuntimeElementIds = currentRuntimeElementIdsForSourceStatementIndexes(
          current.compiled,
          message.successfulTargetSourceStatementIndexes
        );
        if (!currentRuntimeElementIds) return;
        drawingCanvasRef.current?.clearPendingCanvasPointerIntent();
        if (replaceCanvasSelection(
          currentRuntimeElementIds,
          currentRuntimeElementIds.at(-1),
          false,
          "requested",
          new Set(currentRuntimeElementIds),
          current.compiled.document.elements
        )) publishCanvasObservation(message.documentVersion);
        return;
      } else if (message.type === "canvasThemeChanged") {
        if (Number.isInteger(message.generation)) refreshCanvasTheme(message.generation);
      } else if (message.type === "canvasRibbonPositions") {
        setCanvasRibbonPositions(normalizeVscodeCanvasRibbonPositions(message.positions));
      } else if (message.type === "canvasGridConfiguration") {
        setCanvasGridSettings(normalizeCanvasGridSettings(message.settings));
      } else if (message.type === "canvasCommand") {
        if (message.commandId === "undo" || message.commandId === "redo") return;
        if (!canvasModalCanvasCommandAllowed(message.commandId, canvasModalMode())) {
          if (message.commandId === "duplicateAsSnapshot" && Number.isSafeInteger(message.snapshotSaveRequestId))
            api.postMessage({type:"canvasSnapshotSaveRejected", requestId:message.snapshotSaveRequestId,
              incarnationId:surfaceFeedbackIncarnationId});
          return;
        }
        if (message.commandId === "duplicateAsSnapshot") {
          runCanvasDuplicateAsSnapshot(message);
          return;
        }
        if (message.commandId === "fitDrawing") {
          drawingCanvasRef.current?.fitDrawing();
          return;
        }
        dispatchCommand(message.commandId, {
          evaluation: evaluationRef.current,
          baseEvaluation: evaluationRef.current,
          evaluationIsCurrent: evaluationStateIsCurrentFor(
            evaluationStateRef.current,
            useCadDocumentStore.getState().compiledDocumentRevision
          ),
          getCanvasViewportRect: () => canvasFocusRef.current?.getBoundingClientRect() ?? null,
          recordSelectionHistory: true,
          selectInstance: selectActiveCanvasInstance,
          selectBelongingRange: selectActiveBelongingRange,
          finalizeCanvasInteraction: () => drawingCanvasRef.current?.finalizeCanvasInteraction(),
          nativeDocumentHistory: true
        });

      } else if(message.type==="canvasBelongingRangeChoiceResult"){
        const pending=pendingBelongingRangeChoice.current;
        if(pending?.requestId!==message.requestId)return;
        pendingBelongingRangeChoice.current=null;
        const current=currentBelongingRange();
        if(!current||pending.version!==message.documentVersion||current.version!==pending.version||
          current.index!==pending.index||current.selectionGeneration!==pending.selectionGeneration)return;
        const chosen=current.candidates.find(subject=>subject.key===message.key);
        if(chosen&&pending.candidates.includes(chosen))commitBelongingRange(chosen);
      } else if (message.type === "canvasGeneratedDefinitionConfirm") {
        const pending = lastGeneratedDefinitionRequest.current;
        const matches = pending?.requestId === message.requestId && pending.generation === message.generation;
        if (matches) lastGeneratedDefinitionRequest.current = null;
        api.postMessage({
          type: "canvasGeneratedDefinitionConfirmation", requestId: message.requestId, generation: message.generation,
          current: matches && pending.runtimeElementId === message.runtimeElementId &&
            (pending.range === null ? message.localRange === null
              : pending.range.from === message.localRange?.from && pending.range.to === message.localRange?.to) &&
            currentGeneratedDefinitionProof(message.generation) !== null
        });
      } else if (message.type === "canvasSourceDefinitionShortcutRetire") {
        activePickDefinitionReceipt.current = null;
        const keys = nativeDefinitionKeys.current;
        const key = keys?.[0];
        // Normal F12 (including a native refusal) owns one receipt, even
        // when it produces no navigation request. Menus never retire a key.
        if (key && key.at <= message.invokedAt) keys?.shift();
      } else if (message.type === "canvasSourceDefinitionShortcutProbe") {
        nativeDefinitionShortcutProbe.current = null;
        activePickDefinitionReceipt.current = null;
        const state = useCadUiStore.getState();
        const id = state.selectedElementId;
        const version = message.documentVersion;
        const keys = nativeDefinitionKeys.current;
        const key = keys?.[0];
        // Match native dispatch in key order, not to the last key sampled.
        // A second key must never become the proof for the earlier invocation.
        if (key && key.at <= message.invokedAt) keys?.shift();
        const selection = key && key.at <= message.invokedAt && key.documentVersion === version &&
          key.runtimeElementId === id && key.selectionGeneration === nativeSelectionGenerationRef.current &&
          key.activePickRequestId === undefined && drawingCanvasRef.current?.activeEditPickRequestId?.() === undefined &&
          latestHostDocumentVersionRef.current === version && document.hasFocus() &&
          canvasFocusRef.current === document.activeElement && pendingCanvasSourceCommitRef.current === null &&
          !drawingCanvasRef.current?.hasProvisionalOverlap?.() && state.selectionSubject.kind === "elements" &&
          state.selectedElementIds.length === 1 && id && state.canvasSelectionEligibleElementIds?.has(id)
          ? { documentVersion: version, runtimeElementId: id, selectionGeneration: key.selectionGeneration }
          : null;
        if (selection) {
          nativeDefinitionShortcutProbe.current = { probeId: message.probeId, partialGraph: key?.partialGraph ?? null };
          publishCanvasObservation(version);
        }
        const activePickRequestId = key?.activePickRequestId;
        const frameAtKey = key?.activePickFrame;
        const frameNow = activePickRequestId === undefined ? null : draftDefinitionFrameFor(version, true);
        const activePick = key && key.at <= message.invokedAt && activePickRequestId !== undefined &&
          frameAtKey && frameNow && frameAtKey.rootDocumentId === frameNow.rootDocumentId &&
          frameAtKey.graphRevision === frameNow.graphRevision && frameAtKey.sourceRevision === frameNow.sourceRevision &&
          frameAtKey.evaluationRequestId === frameNow.evaluationRequestId &&
          key.documentVersion === version && latestHostDocumentVersionRef.current === version &&
          document.hasFocus() && canvasFocusRef.current === document.activeElement &&
          !isEditableFocusTarget(document.activeElement) && pendingCanvasSourceCommitRef.current === null &&
          drawingCanvasRef.current?.activeEditPickRequestId?.() === activePickRequestId;
        if (activePick && keys?.length === 0) {
          activePickDefinitionReceipt.current = {
            probeId: message.probeId, documentVersion: version, requestId: activePickRequestId, frame: frameNow
          };
        }
        api.postMessage({ type: "canvasSourceDefinitionShortcutProof", probeId: message.probeId, selection,
          ...(activePick ? { activePick: { requestId: activePickRequestId, frame: frameNow } } : {}) });
      } else if (message.type === "canvasActivePickDefinitionFocusProbe") {
        const receipt = activePickDefinitionReceipt.current;
        if (receipt?.probeId !== message.probeId) {
          api.postMessage({ type: "canvasActivePickDefinitionFocusProof", probeId: message.probeId,
            confirmationId: message.confirmationId, current: false });
          return;
        }
        activePickDefinitionReceipt.current = null;
        const frame = draftDefinitionFrameFor(receipt.documentVersion, true);
        const current = frame?.rootDocumentId === receipt.frame.rootDocumentId &&
          frame.graphRevision === receipt.frame.graphRevision && frame.sourceRevision === receipt.frame.sourceRevision &&
          frame.evaluationRequestId === receipt.frame.evaluationRequestId &&
          latestHostDocumentVersionRef.current === receipt.documentVersion && document.hasFocus() &&
          canvasFocusRef.current === document.activeElement && !isEditableFocusTarget(document.activeElement) &&
          pendingCanvasSourceCommitRef.current === null &&
          drawingCanvasRef.current?.activeEditPickRequestId?.() === receipt.requestId;
        api.postMessage({ type: "canvasActivePickDefinitionFocusProof", probeId: message.probeId,
          confirmationId: message.confirmationId, current });
      } else if (message.type === "canvasSourceDefinitionRequest") {
        const shortcut = nativeDefinitionShortcutProbe.current;
        const shortcutProbeIsCurrent = message.shortcutProbeId === undefined ||
          (shortcut?.probeId === message.shortcutProbeId && document.hasFocus() &&
            canvasFocusRef.current === document.activeElement);
        if (message.shortcutProbeId !== undefined) nativeDefinitionShortcutProbe.current = null;
        lastGeneratedDefinitionRequest.current = null;
        const expectedDocumentVersion = latestHostDocumentVersionRef.current;
        const generatedGeneration = message.generatedGeneration;
        const generatedProof = generatedGeneration === undefined ? null : currentGeneratedDefinitionProof(generatedGeneration);
        const generatedHandoff = generatedGeneration === undefined ? {} : { generatedGeneration };
        const currentSelection = useCadUiStore.getState();
        const singleOrdinary = currentSelection.selectionSubject.kind === "elements" &&
          canvasSelectionMemberCount(currentSelection.selectionSubject, currentSelection.selectedElementIds.length) === 1;
        if (!shortcutProbeIsCurrent || expectedDocumentVersion === null || pendingCanvasSourceCommitRef.current !== null ||
            drawingCanvasRef.current?.hasProvisionalOverlap?.() ||
            (generatedGeneration !== undefined ? !generatedProof :
              message.selectionGeneration !== nativeSelectionGenerationRef.current)) {
          api.postMessage({
            type: "canvasSourceDefinitionResult",
            ...generatedHandoff,
            requestId: message.requestId,
            documentVersion: null,
            runtimeElementId: null,
            range: null
          });
          return;
        }
        if (generatedGeneration === undefined && (!singleOrdinary ||
            (!message.selectedRuntimeElementId || message.selectedRuntimeElementId !== currentSelection.selectedElementId))) {
          api.postMessage({
            type: "canvasSourceDefinitionResult", requestId: message.requestId,
            documentVersion: expectedDocumentVersion, runtimeElementId: null, range: null
          });
          return;
        }
        const current = currentAuthoritativeDocument(expectedDocumentVersion);
        const selectedElementId = generatedProof?.templateElementId ?? useCadUiStore.getState().selectedElementId;
        const publication = multiDocumentGraphPublicationRef.current;
        const publishedGraphRuntime = publication?.status === "current" ? publication.canvasRuntime : null;
        const graphRuntime = publishedGraphRuntime?.staleForCurrent ? null : publishedGraphRuntime;
        let runtimeElementId: string | null = selectedElementId;
        let range: ReturnType<typeof queryDslCanvasSourceDefinition> = null;
        if (graphRuntime?.rootOnly) {
          runtimeElementId = null;
          const hostSource = currentHostSourceAuthorityFor(expectedDocumentVersion);
          const graph = publication?.status === "current" ? publication.graph : null;
          const sourceEditing = multiDocumentRuntimePresentationRef.current?.sourceEditing;
          const sourceAuthorityIsCurrent = Boolean(
            graphRuntime.identityOnly !== true &&
            hostSource?.source.hostDocumentUri &&
            publication?.status === "current" &&
            publication.documentVersion === expectedDocumentVersion &&
            graph?.valid &&
            publication.hostDocumentUri === hostSource.source.hostDocumentUri &&
            graph.rootDocumentId === hostSource.source.hostDocumentUri &&
            graph.rootSource.documentId === graph.rootDocumentId &&
            graph.rootSource.normalizedSource === hostSource.source.normalizedSource &&
            graphRuntime.rootDocumentId === graph.rootDocumentId &&
            graphRuntime.graphRevision === graph.revision &&
            graphRuntime.rootSourceRevision === graph.rootSource.sourceRevision &&
            sourceEditing &&
            sourceEditing.sourceText === hostSource.source.normalizedSource &&
            sourceEditing.sourceRevision === graph.rootSource.sourceRevision &&
            sourceEditing.compiled.spans.sourceMap.source === sourceEditing.sourceText &&
            sourceEditing.compiled.spans.sourceMap.sourceRevision === sourceEditing.sourceRevision &&
            sourceEditing.compiled.statementMap.sourceRevision === sourceEditing.sourceRevision
          );
          if (sourceAuthorityIsCurrent && selectedElementId && hostSource && graph && sourceEditing) {
            const rootRange = queryDslCanvasSourceDefinition({
              source: {
                normalizedSource: hostSource.source.normalizedSource,
                sourceRevision: graph.rootSource.sourceRevision
              },
              compiled: sourceEditing.compiled,
              runtimeElementId: selectedElementId
            });
            if (rootRange) {
              runtimeElementId = selectedElementId;
              range = rootRange;
            }
          }
        } else if (graphRuntime?.identityOnly) {
          runtimeElementId = null;
          const graph = publication?.status === "current" ? publication.graph : null;
          const projectionIsCurrent = Boolean(
            current &&
            publication?.status === "current" &&
            publication.documentVersion === expectedDocumentVersion &&
            graph?.valid &&
            graph.rootDocumentId === graphRuntime.rootDocumentId &&
            graph.rootSource.normalizedSource === current.source.normalizedSource &&
            graphRuntime.graphRevision === graph.revision &&
            graphRuntime.rootSourceRevision === graph.rootSource.sourceRevision
          );
          const localOwner = current && selectedElementId && current.compiled.statementMap
            ? sourceOwnerForRuntimeElementId(current.compiled, selectedElementId)
            : null;
          if (projectionIsCurrent && localOwner?.kind === "ordinary") {
            runtimeElementId = new Map(graphRuntime.sourceElementRuntimeIdsByStatementIndex ?? [])
              .get(localOwner.sourceStatementIndex) ?? null;
          }
        }
        if (!graphRuntime?.rootOnly && current && selectedElementId) {
          range = queryDslCanvasSourceDefinition({
            source: current.source,
            compiled: current.compiled,
            runtimeElementId: selectedElementId
          });
        }
        const pressedFrame = message.shortcutProbeId !== undefined && !generatedProof ? shortcut?.partialGraph : null;
        const liveFrame = pressedFrame ? draftDefinitionFrameFor(expectedDocumentVersion) : null;
        const partialGraph = pressedFrame && liveFrame && selectedElementId &&
          currentSelection.canvasSelectionEligibleElementIds?.has(selectedElementId) &&
          liveFrame.rootDocumentId === pressedFrame.rootDocumentId &&
          liveFrame.graphRevision === pressedFrame.graphRevision &&
          liveFrame.sourceRevision === pressedFrame.sourceRevision &&
          liveFrame.evaluationRequestId === pressedFrame.evaluationRequestId ? liveFrame : null;
        if (graphRuntime?.unassignedReferenceDraft) {
          runtimeElementId = partialGraph ? selectedElementId : null;
          range = null;
        }
        if (generatedProof && runtimeElementId !== null) lastGeneratedDefinitionRequest.current = {
          requestId: message.requestId, generation: generatedProof.generation, runtimeElementId, range
        };
        api.postMessage({
          type: "canvasSourceDefinitionResult",
          ...generatedHandoff,
          requestId: message.requestId,
          documentVersion: expectedDocumentVersion,
          runtimeElementId,
          range,
          ...(partialGraph ? { partialGraph } : {})
        });
      } else if (message.type === "inlineModuleSelectionRequest") {
        handleInlineModuleSelectionRequest(message);
      } else if (message.type === "canvasRevealStarted") {
        latestRevealStartRef.current = Math.max(latestRevealStartRef.current, message.requestId);
        if(message.requestId===latestRevealStartRef.current)
          revealStartPresentationRef.current={requestId:message.requestId,generation:revealPresentationGenerationRef.current};
        if (latestCanvasNavigationRequestRef.current !== null &&
            latestCanvasNavigationRequestRef.current < message.requestId) {
          latestCanvasNavigationRequestRef.current = null;
          pendingCanvasFocusRequestRef.current = null;
          deferredCanvasNavigationRequestRef.current = null;
        }
        setImmutableGeometryReveal(reveal => reveal && reveal.requestId < message.requestId ? null : reveal);
      } else if (message.type === "canvasNavigationRequest") {
        if (message.requestId < latestRevealStartRef.current || message.requestId <= cancelledRevealRequestRef.current) {
          api.postMessage({
            type: "canvasNavigationResult", requestId: message.requestId, status: "failed", reason: "source-mismatch"
          });
          return;
        }
        setImmutableGeometryReveal(null);
        pendingCanvasFocusRequestRef.current = null;
        deferredCanvasNavigationRequestRef.current = null;
        latestCanvasNavigationRequestRef.current = message.requestId;
        if (pendingCanvasSourceCommitRef.current !== null) {
          api.postMessage({
            type: "canvasNavigationResult",
            requestId: message.requestId,
            status: "failed",
            reason: "source-mismatch"
          });
          return;
        }
        const graphBackedRequest = message.graphRevision !== undefined &&
          message.sourceRevision !== undefined &&
          message.sourceTarget !== undefined;
        const runtimeProjection = graphBackedRequest ? message.runtimeProjection : undefined;
        const graphBackedProjectedRequest = graphBackedRequest &&
          (message.sourceTarget.kind === "statement-owner" || message.sourceTarget.kind === "container-declaration" || runtimeProjection !== undefined);
        const currentHostSource = currentHostSourceAuthorityFor(message.documentVersion);
        const current = graphBackedProjectedRequest
          ? null
          : currentAuthoritativeDocument(message.documentVersion);
        const freshness = canvasNavigationFreshnessFor(graphBackedRequest
          ? {
              authoritativeDocumentAvailable: graphBackedProjectedRequest
                ? currentHostSource !== null
                : current !== null,
              graphBackedRequest: true,
              documentVersion: message.documentVersion,
              normalizedSource: (graphBackedProjectedRequest
                ? currentHostSource?.source.normalizedSource
                : current?.source.normalizedSource) ?? "",
              sourceRevision: message.sourceRevision,
              graphRevision: message.graphRevision,
              publication: multiDocumentGraphPublicationRef.current,
              runtimePresentation: multiDocumentRuntimePresentationRef.current
            }
          : {
              authoritativeDocumentAvailable: current !== null,
              graphBackedRequest: false
            });
        if (freshness.status === "failed") {
          api.postMessage({
            type: "canvasNavigationResult",
            requestId: message.requestId,
            status: "failed",
            reason: "source-mismatch"
          });
          return;
        }
        if (freshness.status === "defer") {
          deferredCanvasNavigationRequestRef.current = message;
          return;
        }
        if (!graphBackedProjectedRequest && !current) return;
        const sourceTarget = graphBackedRequest
          ? { status: "resolved" as const, target: message.sourceTarget }
          : queryDslCanvasRevealSourceTarget({
              source: current!.source,
              compiled: current!.compiled,
              position: message.normalizedSourceOffset
            });
        if (sourceTarget.status === "failed") {
          api.postMessage({
            type: "canvasNavigationResult",
            requestId: message.requestId,
            status: "failed",
            reason: sourceTarget.reason
          });
          return;
        }

        if (sourceTarget.target.kind === "container-declaration") {
          const target = sourceTarget.target;
          const startPresentation=revealStartPresentationRef.current;
          if(startPresentation?.requestId===message.requestId&&startPresentation.generation!==revealPresentationGenerationRef.current){
            api.postMessage({type:"canvasNavigationResult",requestId:message.requestId,status:"failed",reason:"source-mismatch"});
            return;
          }
          const runtime = multiDocumentRuntimePresentationRef.current;
          const carriesGeometryProof = !!(message.calculationOnlyReveal || message.generatedOccurrenceReveal ||
            message.generatedOccurrenceUnavailable || (!graphBackedRequest && message.generatedOccurrenceLocalQuery));
          const selection = carriesGeometryProof ? null : graphBackedRequest
            ? runtimeProjection === undefined && target.documentId === currentHostSource?.source.hostDocumentUri && runtime
              ? decodeContainerReveal(target, message.containerProjection, runtime) : null
            : current ? selectContainerDeclarationTemplates(current.compiled, containerMembershipDeclarationFor(target)) : null;
          if (!selection) {
            api.postMessage({ type: "canvasNavigationResult", requestId: message.requestId,
              status: "failed", reason: "source-mismatch" });
            return;
          }
          const revision = runtime?.graphRevision ?? (graphBackedProjectedRequest
            ? currentHostSource!.state.compiledDocumentRevision : current!.state.compiledDocumentRevision);
          if (!evaluationStateIsCurrentFor(evaluationStateRef.current, revision)) {
            deferredCanvasNavigationRequestRef.current = message;
            return;
          }
          const membershipElements = runtime?.elements ?? current?.compiled.document.elements;
          const evaluation=evaluationRef.current;
          const viewport=canvasFocusRef.current;
          if (!membershipElements || (graphBackedRequest&&!runtime?.revealMaterialization)) {
            api.postMessage({ type: "canvasNavigationResult", requestId: message.requestId,
              status: "failed", reason: "source-mismatch" });
            return;
          }
          const membership=resolveContainerMembershipFrames(selection,membershipElements,evaluation);
          if(membership.status!=="ready"){
            api.postMessage({type:"canvasNavigationResult",requestId:message.requestId,status:"failed",reason:"source-mismatch"});
            return;
          }
          const state=graphBackedProjectedRequest?currentHostSource!.state:current!.state;
          const moduleMaterialization=graphBackedRequest?runtime?.revealMaterialization:current!.compiled.moduleMaterialization;
          const modifiers=state.modifiers??[];
          const ui=useCadUiStore.getState();
          const layers=projectCanvasLayerPresentation({
            compiledDocument:graphBackedProjectedRequest?effectiveCompiledDocument(state):current!.compiled,
            sourceDocuments:runtime?.layerSourceDocuments,moduleMaterialization,elements:membershipElements,evaluation,
            viewOverrides:ui.canvasLayerViewOverrides,sourceVisibility:true
          });
          const generatedFrame=drawingCanvasRef.current?.generatedRevealPresentationFor?.(evaluation);
          const byId=new Map(membershipElements.map(element=>[element.id,element]));
          const projected= !canvasModalMode()&&viewport ? projectLogicalContainerReveal({
            membership,name:target.name,elements:membershipElements,evaluation,layers,moduleMaterialization,
            showCanvasPoints:ui.showCanvasPoints,generatedIndex:generatedFrame?.index,
            effectiveVisibleElementIds:effectiveDrawElementIds(membershipElements,modifiers),
            effectiveEnabledElementIds:effectiveEvaluationElementIds(membershipElements,modifiers),
            ownerName:(id,templateId,ordinal)=>{
              const templateName=byId.get(templateId)?.name;
              return drawingCanvasRef.current?.temporaryRevealNameFor?.(id,evaluation,
                templateName&&ordinal!==undefined?`${templateName}[${ordinal}]`:templateName) ??
                (templateName&&ordinal!==undefined?`${templateName}[${ordinal}]`:templateName);
            },
            nameFor:piece=>drawingCanvasRef.current?.temporaryRevealNameFor?.(piece.id,evaluation,
              piece.kind==="drawable"?piece.geometry.name:byId.get(piece.id)?.name),
            imageAssetFor:image=>drawingCanvasRef.current?.temporaryRevealImageFor?.(image,evaluation)
          }):null;
          const rect=viewport?.getBoundingClientRect();
          const fittedViewport=projected&&rect&&fitCanvasViewportToBounds({
            bounds:projected.bounds,size:{width:rect.width,height:rect.height},currentZoom:ui.canvasViewport.zoom,
            paddingPx:CANVAS_FIT_PADDING_PX,maxZoom:MAX_CANVAS_ZOOM
          });
          if(!projected||!fittedViewport){
            api.postMessage({type:"canvasNavigationResult",requestId:message.requestId,status:"failed",reason:"no-revealable-runtime-target"});
            return;
          }
          ui.setCanvasViewport(fittedViewport);
          const publication=multiDocumentGraphPublicationRef.current;
          setImmutableGeometryReveal({requestId:message.requestId,shape:projected.presentation,evaluation,
            documentVersion:message.documentVersion,localGraph:!graphBackedRequest,
            graphRevision:graphBackedRequest?message.graphRevision:publication?.status==="current"?publication.graph.revision:null});
          api.postMessage({type:"canvasNavigationResult",requestId:message.requestId,status:"resolved",
            degradations:projected.omittedCount?[{kind:"partial-targets",omittedCount:projected.omittedCount,
              causes:["runtime-target-unavailable"]}]:[]});
          return;
        }
        const geometryTarget = sourceTarget.target;
        const projectedSemantic = isDslRevealRuntimeSemanticProjection(runtimeProjection) ? runtimeProjection : undefined;
        if (graphBackedProjectedRequest && (
          runtimeProjection === undefined ||
          (message.sourceTarget.kind === "semantic") !== (projectedSemantic !== undefined) ||
          (projectedSemantic !== undefined && (
            !currentHostSource?.source.hostDocumentUri ||
            multiDocumentGraphPublicationRef.current?.hostDocumentUri !== currentHostSource.source.hostDocumentUri ||
            multiDocumentRuntimePresentationRef.current?.rootDocumentId !== currentHostSource.source.hostDocumentUri
          ))
        )) {
          api.postMessage({
            type: "canvasNavigationResult",
            requestId: message.requestId,
            status: "failed",
            reason: "source-mismatch"
          });
          return;
        }
        if (graphBackedRequest && message.containerProjection !== undefined) {
          api.postMessage({ type: "canvasNavigationResult", requestId: message.requestId,
            status: "failed", reason: "source-mismatch" });
          return;
        }
        const currentEvaluation = evaluationRef.current;
        const runtimePresentation = multiDocumentRuntimePresentationRef.current;
        const presentationRevision = runtimePresentation?.graphRevision ?? (
          graphBackedProjectedRequest
            ? currentHostSource!.state.compiledDocumentRevision
            : current!.state.compiledDocumentRevision
        );
        const currentEvaluationIsCurrent = evaluationStateIsCurrentFor(
          evaluationStateRef.current,
          presentationRevision
        );
        if (!currentEvaluationIsCurrent) {
          deferredCanvasNavigationRequestRef.current = message;
          return;
        }

        const isSelectedOccurrence=!!message.generatedOccurrenceUnavailable||!!message.generatedOccurrenceReveal||(!graphBackedRequest&&!!message.generatedOccurrenceLocalQuery);
        const startPresentation=revealStartPresentationRef.current;
        if(isSelectedOccurrence&&startPresentation?.requestId===message.requestId&&
            startPresentation.generation!==revealPresentationGenerationRef.current){
          api.postMessage({type:"canvasNavigationResult",requestId:message.requestId,status:"failed",reason:"source-mismatch"});
          return;
        }
        if(!graphBackedRequest&&message.generatedOccurrenceLocalQuery&&!message.generatedOccurrenceReveal){
          const captured=localGeneratedRevealInputRef.current,state=evaluationStateRef.current;
          const proof=current&&proveGeneratedOccurrenceInputSite(current.source,current.compiled,sourceTarget.target);
          const prepared=proof&&captured?.documentVersion===message.documentVersion&&state?.source==="rust"&&state.status==="ready"&&
            captured.requestRevision===state.evaluationRequestRevision&&prepareGeneratedOccurrenceInputInspection(proof,captured.input);
          const failed=()=>api.postMessage({type:"canvasNavigationResult",requestId:message.requestId,status:"failed",reason:"no-revealable-runtime-target"});
          const unavailable=()=>onMessage(new MessageEvent<ExtensionToVscodeMessage>("message",{data:{...message,
            generatedOccurrenceLocalQuery:undefined,generatedOccurrenceUnavailable:true}}));
          if(!prepared||!proof){unavailable();return;}
          const presentationGeneration=revealPresentationGenerationRef.current;
          const currentFence=()=>latestCanvasNavigationRequestRef.current===message.requestId&&
            revealPresentationGenerationRef.current===presentationGeneration&&
            latestHostDocumentVersionRef.current===message.documentVersion&&evaluationRef.current===currentEvaluation&&
            localGeneratedRevealInputRef.current===captured;
          void rustTransport.evaluateSelectedInspection(prepared).then(payload=>{
            if(!currentFence()){if(latestCanvasNavigationRequestRef.current===message.requestId)failed();return;}
            const native=parseGeneratedOccurrenceInputInspectionResult(payload.generatedOccurrenceInputInspectionResult);
            if(!native||native.status==="unavailable"){unavailable();return;}
            // Re-enter the same presentation/selection boundary once with
            // the exact native receipt, never a speculative normal frame.
            onMessage(new MessageEvent<ExtensionToVscodeMessage>("message",{data:{...message,
              generatedOccurrenceLocalQuery:undefined,generatedOccurrenceReveal:{proof,native}}}));
          }).catch(()=>{if(currentFence())unavailable();});
          return;
        }
        const localImmutableGeometry = !graphBackedRequest && !runtimePresentation && current
          ? projectDslRevealImmutableGeometry({
              target: sourceTarget.target, compiled: current.compiled,
              moduleGeometryRuntime: current.compiled.moduleGeometryRuntime, elements: current.compiled.document?.elements??[]
            }) : undefined;
        const occurrence = graphBackedProjectedRequest ? projectedSemantic?.immutableGeometry : localImmutableGeometry;
        if (!isSelectedOccurrence&&(occurrence !== undefined || message.calculationOnlyReveal)) {
          const shape = message.calculationOnlyReveal ?? (occurrence ? currentImmutableRevealGeometry(currentEvaluation, occurrence, runtimePresentation?.elements ?? current?.compiled.document?.elements ?? []) : null);
          const bounds=shape&&immutableRevealGeometryBounds(shape);
          const viewport = canvasFocusRef.current;
          if (!shape || !bounds || !viewport) {
            api.postMessage({ type: "canvasNavigationResult", requestId: message.requestId,
              status: "failed", reason: "no-revealable-runtime-target" });
            return;
          }
          const rect = viewport.getBoundingClientRect();
          const uiState = useCadUiStore.getState();
          const fittedViewport = fitCanvasViewportToBounds({
            bounds,
            size: { width: rect.width, height: rect.height },
            currentZoom: uiState.canvasViewport.zoom,
            paddingPx: CANVAS_FIT_PADDING_PX, maxZoom: MAX_CANVAS_ZOOM
          });
          if (fittedViewport) uiState.setCanvasViewport(fittedViewport);
          const publication = multiDocumentGraphPublicationRef.current;
          setImmutableGeometryReveal({ requestId: message.requestId, shape, evaluation: currentEvaluation,
            documentVersion: message.documentVersion, localGraph: !graphBackedRequest,
            graphRevision: graphBackedRequest ? message.graphRevision
              : publication?.status === "current" ? publication.graph.revision : null });
          api.postMessage({ type: "canvasNavigationResult", requestId: message.requestId,
            status: "resolved", degradations: [] });
          return;
        }

        const runtimeElements = runtimePresentation?.elements ?? effectiveElements(
          graphBackedProjectedRequest ? currentHostSource!.state : current!.state
        );
        const revealCompiled = graphBackedProjectedRequest
          ? null
          : graphBackedRequest && runtimePresentation?.revealMaterialization
            ? { ...current!.compiled, moduleMaterialization: runtimePresentation.revealMaterialization }
            : current!.compiled;
        const runtimeModuleMaterialization = graphBackedRequest
          ? runtimePresentation?.revealMaterialization
          : current!.compiled.moduleMaterialization;
        if (graphBackedRequest && !runtimePresentation?.revealMaterialization) {
          api.postMessage({
            type: "canvasNavigationResult",
            requestId: message.requestId,
            status: "failed",
            reason: "no-revealable-runtime-target"
          });
          return;
        }
        const currentState = graphBackedProjectedRequest
          ? currentHostSource!.state
          : current!.state;
        const drawingModifiers = currentState.modifiers ?? [];
        const effectiveVisibleElementIds = effectiveDrawElementIds(runtimeElements, drawingModifiers);
        const effectiveEnabledElementIds = effectiveEvaluationElementIds(runtimeElements, drawingModifiers);
        const layerPresentation = projectCanvasLayerPresentation({
          compiledDocument: graphBackedProjectedRequest
            ? effectiveCompiledDocument(currentHostSource!.state)
            : current!.compiled,
          sourceDocuments: runtimePresentation?.layerSourceDocuments,
          moduleMaterialization: runtimeModuleMaterialization,
          elements: runtimeElements,
          evaluation: currentEvaluation,
          viewOverrides: useCadUiStore.getState().canvasLayerViewOverrides,
          sourceVisibility: true
        });
        // Render-only mirrors may participate in Reveal for an exact authored
        // declaration. Graph-backed Module bodies require one current,
        // same-document owner; no matching by name or by a visible subset.
        const authoredCompile = runtimePresentation?.sourceEditing?.compiled ?? effectiveCompiledDocument(currentState);
        const statementIndex = sourceTarget.target.kind === "statement-owner" ? sourceTarget.target.sourceStatementIndex : undefined;
        const statement = statementIndex === undefined ? undefined : authoredCompile?.statements[statementIndex];
        const mirrorStatement = statement?.kind === "element" && statement.type === "symmetricCopyLine" ? statement : undefined;
        const authoredMirror = mirrorStatement && statementIndex !== undefined
          ? authoredCompile?.sourceElementsByStatementIndex.get(statementIndex) : undefined;
        const projectedId = graphBackedProjectedRequest && runtimeProjection?.candidates.length === 1
          ? runtimeProjection.candidates[0] : undefined;
        const rootId = authoredMirror && !mirrorStatement?.enclosing &&
          (!graphBackedProjectedRequest || projectedId === authoredMirror.id) ? authoredMirror.id : undefined;
        const moduleId = mirrorStatement?.enclosing && graphBackedProjectedRequest && projectedId &&
          runtimeModuleMaterialization?.rootDocumentId === runtimePresentation?.rootDocumentId
          ? projectedId : undefined;
        const mirrorId = rootId ?? moduleId;
        const mirrorOwner = mirrorId && authoredCompile?.statementMap
          ? sourceOwnerForRuntimeElementId({ ...authoredCompile, moduleMaterialization: runtimeModuleMaterialization }, mirrorId)
          : null;
        const exactOwner = mirrorOwner && mirrorOwner.sourceStatementIndex === statementIndex &&
          (rootId ? mirrorOwner.kind === "ordinary" : mirrorOwner.kind === "moduleBody" &&
            mirrorOwner.source?.kind === "root-current" &&
            mirrorOwner.sourceDocumentId === runtimePresentation?.rootDocumentId);
        const revealMirror = exactOwner
          ? runtimeElements.find(element => element.id === mirrorId && element.type === "symmetricCopyLine")
          : undefined;
        // The diagnostic replays this same presentation query, never the evaluator.
        const showCanvasPoints = useCadUiStore.getState().showCanvasPoints;
        const resolveRevealForLayers = (layers: typeof layerPresentation, ownerOnly=false) => {
          const selectionEligibleIds = computeCanvasSelectionEligibleElementIds({
            elements: runtimeElements,
            evaluation: currentEvaluation,
            moduleMaterialization: runtimeModuleMaterialization,
            showCanvasPoints,
            canvasLayerPresentation: layers
          });
          const mirrorBounds = revealMirror && !canvasModalMode()
            ? canvasPathSegmentsDrawingBounds(navigableMirrorCopyPreviewGroups(
                revealMirror,
                currentEvaluation,
                effectiveCanvasVisibleElementIds({ elements: runtimeElements, evaluation: currentEvaluation, canvasLayerPresentation: layers })
              ).flatMap(group => group.segments))
            : null;
          const revealEligibility = revealMirror && mirrorBounds
            ? new Set([...selectionEligibleIds, revealMirror.id])
            : selectionEligibleIds;
          const revealPresentation = {
            elements: runtimeElements,
            effectiveVisibleElementIds: canvasLayerVisibleElementIds(effectiveVisibleElementIds, layers),
            effectiveEnabledElementIds,
            selectionEligibleElementIds: revealEligibility
          };
          const ownerProjection=ownerOnly&&sourceTarget.target.kind==="semantic"?
            graphBackedProjectedRequest?projectedSemantic:revealCompiled?projectDslRevealRuntimeTarget({target:sourceTarget.target,compiled:revealCompiled,elements:runtimeElements}):undefined:undefined;
          const revealResult = ownerProjection&&sourceTarget.target.kind==="semantic"
            ? queryDslCanvasRevealRuntimeSemantic(sourceTarget.target,{...ownerProjection,candidates:[],unresolvedCause:"unresolved"},revealPresentation)
            : ownerOnly ? {status:"failed" as const,reason:"no-revealable-runtime-target" as const}
            : graphBackedProjectedRequest
            ? sourceTarget.target.kind === "semantic" && projectedSemantic
              ? queryDslCanvasRevealRuntimeSemantic(sourceTarget.target, projectedSemantic, revealPresentation)
              : queryDslCanvasRevealRuntimeStatementOwner({
                  ...revealPresentation, candidates: runtimeProjection!.candidates
                })
            : queryDslCanvasRevealRuntimeTarget({
                ...revealPresentation,
                target: geometryTarget,
                compiled: revealCompiled!,
                moduleGeometryRuntime: current!.compiled.moduleGeometryRuntime
              });
          return { mirrorBounds, revealEligibility, revealResult, revealPresentation };
        };
        const declarationProjection = statementIndex === undefined ? undefined : graphBackedProjectedRequest
          ? runtimeProjection : revealCompiled ? projectDslRevealRuntimeStatementOwner(revealCompiled, statementIndex) : undefined;
        const generatedDeclaration = declarationProjection?.generatedDeclaration === true;
        const occurrenceReceipt=message.generatedOccurrenceReveal;
        // Only the actual current drawing publication can authorize generated
        // selection. The hypothetical layer query below is for ordinary
        // Reveal diagnostics, not a means to manufacture visibility tokens.
        const generatedOwnersMatch=(ownerIndex:number|undefined,candidates:readonly (string|null)[])=>{
          const declarationId=ownerIndex===undefined?undefined:authoredCompile?.statementMap?.statementIdByStatementIndex?.get(ownerIndex);
          return ownerIndex!==undefined&&!!declarationId&&!!authoredCompile?.statementMap&&
            isGeneratedRevealDeclaration(authoredCompile,ownerIndex)&&candidates.every(id=>{
              if(id===null)return true; // Unavailable owners are counted as partial.
              const owner=sourceOwnerForRuntimeElementId({...authoredCompile,statementMap:authoredCompile.statementMap!,
                moduleMaterialization:runtimeModuleMaterialization},id);
              return owner?.sourceStatementIndex===ownerIndex&&owner.sourceStatementId===declarationId&&
                (owner.kind==="ordinary"||owner.kind==="moduleBody"&&(!graphBackedProjectedRequest||
                  owner.sourceDocumentId===runtimePresentation?.rootDocumentId&&owner.source?.kind==="root-current"&&
                  owner.source.sourceRevision===message.sourceRevision));
            });
        };
        const currentGeneratedFrame=drawingCanvasRef.current?.generatedRevealPresentationFor?.(currentEvaluation);
        const generatedFrame=generatedDeclaration&&generatedOwnersMatch(statementIndex,declarationProjection!.candidates)||isSelectedOccurrence
          ?currentGeneratedFrame:null;
        const graphInput=graphBackedProjectedRequest&&multiDocumentGraphPublicationRef.current?.status==="current"
          ? multiDocumentGraphPublicationRef.current.canvasRuntime?.preparedRustEvaluation?.input:undefined;
        const localInput=localGeneratedRevealInputRef.current;
        const stateForReceipt=evaluationStateRef.current;
        const localProof=occurrenceReceipt&&!graphBackedProjectedRequest&&current
          ? proveGeneratedOccurrenceInputSite(current.source,current.compiled,sourceTarget.target):null;
        const receiptInput=occurrenceReceipt&&stateForReceipt?.source==="rust"&&stateForReceipt.status==="ready"
          ? graphBackedProjectedRequest?graphInput:localInput?.documentVersion===message.documentVersion&&
            localInput.requestRevision===stateForReceipt.evaluationRequestRevision&&sameGeneratedRevealProof(localProof,occurrenceReceipt.proof)
            ?localInput.input:undefined : undefined;
        let generatedReveal = generatedFrame && occurrenceReceipt && receiptInput
          ? resolveGeneratedOccurrenceReveal({receipt:occurrenceReceipt,input:receiptInput,evaluation:currentEvaluation,...generatedFrame})
          : generatedFrame && generatedDeclaration && declarationProjection && !occurrenceReceipt
            ? resolveGeneratedDeclarationReveal({candidates:declarationProjection.candidates,
                evaluation:currentEvaluation,...generatedFrame}) : null;
        // Only a proved exact authored/receipt roster may contribute layer-only
        // shapes. Never consume the unrelated visible statement-owner fallback.
        const canTryTemporary=!canvasModalMode()&&layerPresentation.hiddenLayerIds.size>0&&currentEvaluation.computedGeometry instanceof Map;
        const exactProjection=!canTryTemporary||generatedDeclaration||isSelectedOccurrence?undefined:graphBackedProjectedRequest?runtimeProjection:revealCompiled?
          projectDslRevealRuntimeTarget({target:sourceTarget.target,compiled:revealCompiled,elements:runtimeElements,
            moduleGeometryRuntime:current!.compiled.moduleGeometryRuntime}):undefined;
        const exactCandidates=generatedDeclaration||isSelectedOccurrence
          ? generatedReveal?.roster.flatMap(entry=>entry.kind==="candidate"?[entry.id]:[])??[]
          : exactProjection?exactDslCanvasRevealCandidates(sourceTarget.target,exactProjection):[];
        const temporary = canTryTemporary
          ? projectTemporaryLayerReveal(canvasRevealLayerOnlyCohort({
              candidates:exactCandidates,elements:runtimeElements,evaluation:currentEvaluation,layers:layerPresentation,showCanvasPoints,
              moduleMaterialization:runtimeModuleMaterialization,generatedIndex:currentGeneratedFrame?.index,includeCurrentTargets:true,
              exactMirrorIds:revealMirror?new Set([revealMirror.id]):undefined,effectiveVisibleElementIds,effectiveEnabledElementIds
            }),currentEvaluation,
            piece=>drawingCanvasRef.current?.temporaryRevealNameFor?.(piece.id,currentEvaluation,
              piece.kind==="drawable"?piece.geometry.name:revealMirror?.name??runtimeElements.find(element=>element.id===piece.id)?.name)
              ?? (piece.kind==="drawable"?piece.geometry.name:runtimeElements.find(element=>element.id===piece.id)?.name),
            image=>drawingCanvasRef.current?.temporaryRevealImageFor?.(image,currentEvaluation))
          : null;
        const temporaryReady=Boolean(temporary?.shapes.length&&temporary.bounds&&canvasFocusRef.current);
        // Ordinary or generated exact hidden success precedes owner fallback.
        let ownerOnly=isSelectedOccurrence&&generatedReveal?.result.status!=="resolved"&&!temporaryReady;
        if(ownerOnly&&generatedFrame&&sourceTarget.target.kind==="semantic"){
          const index=sourceTarget.target.ownerSourceStatementIndex;
          const candidates=graphBackedProjectedRequest?projectedSemantic?.ownerCandidates:
            index===null||!revealCompiled?undefined:projectDslRevealRuntimeStatementOwner(revealCompiled,index).candidates;
          if(candidates&&generatedOwnersMatch(index??undefined,candidates)){
            const fallback=resolveGeneratedDeclarationReveal({candidates,evaluation:currentEvaluation,...generatedFrame});
            if(fallback.result.status==="resolved"){
              generatedReveal={...fallback,result:{...fallback.result,degradations:[{kind:"owner-fallback",
                cause:"runtime-target-unavailable",referenceText:sourceTarget.target.semantic.referenceText},...fallback.result.degradations]}};
              ownerOnly=false;
            }
          }
        }
        const generatedSelection = generatedDeclaration||isSelectedOccurrence&&!ownerOnly;
        const ordinaryResolution=generatedSelection?null:resolveRevealForLayers(layerPresentation,ownerOnly);
        const mirrorBounds=ordinaryResolution?.mirrorBounds??null;
        const revealEligibility=ordinaryResolution?.revealEligibility;
        const revealResult=generatedSelection
          ? generatedReveal?.result??{status:"failed" as const,reason:"no-revealable-runtime-target" as const}
          : temporaryReady
            ? queryDslCanvasRevealRuntimeStatementOwner({...ordinaryResolution!.revealPresentation,candidates:exactCandidates})
            : ordinaryResolution!.revealResult;
        const temporaryDegradations=temporaryReady&&temporary
          ? exactRevealDegradationsAfterTemporary({
              candidates:exactCandidates,presentation:ordinaryResolution?.revealPresentation,
              generatedRoster:generatedSelection?generatedReveal?.roster:undefined,
              visibleIds:new Set(revealResult.status==="resolved"?revealResult.runtimeElementIds:[]),
              completeTargetIds:temporary.completeTargetIds,incompleteTargetIds:temporary.incompleteTargetIds
            }):null;
        const publishTemporaryReveal=(bounds:NonNullable<typeof temporary>["bounds"])=>{
          if(!temporaryReady||!temporary||!bounds)return;
          const viewport=canvasFocusRef.current;
          if(!viewport)return;
          const rect=viewport.getBoundingClientRect();
          const uiState=useCadUiStore.getState();
          const fittedViewport=fitCanvasViewportToBounds({bounds,size:{width:rect.width,height:rect.height},
            currentZoom:uiState.canvasViewport.zoom,paddingPx:CANVAS_FIT_PADDING_PX,maxZoom:MAX_CANVAS_ZOOM});
          if(fittedViewport)uiState.setCanvasViewport(fittedViewport);
          const publication=multiDocumentGraphPublicationRef.current;
          const instanceFrames=sourceTarget.target.kind==="statement-owner"&&!generatedSelection
            ?runtimeElements.flatMap(element=>{
              if(element.type!=="moduleInstance"||!exactCandidates.includes(element.id)||
                !(temporary.completeTargetIds.has(element.id)||temporary.incompleteTargetIds.has(element.id)))return [];
              const instanceBounds=temporary.boundsByTarget.get(element.id);
              return instanceBounds?[{instanceId:element.id,name:element.name,bounds:instanceBounds}]:[];
            }):[];
          setImmutableGeometryReveal({requestId:message.requestId,shape:{kind:"cohort",shapes:temporary.shapes,
              ...(instanceFrames.length?{instanceFrames}:{})},
            evaluation:currentEvaluation,documentVersion:message.documentVersion,localGraph:!graphBackedRequest,
            graphRevision:graphBackedRequest?message.graphRevision:publication?.status==="current"?publication.graph.revision:null});
        };
        if(revealResult.status==="failed"&&temporaryReady){
          // Entire exact roster hidden: like const Reveal, do not create or
          // replace a selection, history entry, visibility token, or drawable.
          publishTemporaryReveal(temporary!.bounds);
          api.postMessage({type:"canvasNavigationResult",requestId:message.requestId,status:"resolved",
            degradations:temporaryDegradations??[]});
          return;
        }
        if (revealResult.status === "failed") {
          const hiddenLayers = !generatedSelection && !ownerOnly && revealResult.reason === "no-revealable-runtime-target" &&
              !canvasModalMode() && currentEvaluation.computedGeometry instanceof Map
            ? canvasRevealHiddenLayers(layerPresentation, (layers) => {
                const proposed = resolveRevealForLayers(layers);
                if (proposed.revealResult.status !== "resolved" || proposed.revealResult.degradations.length > 0) return false;
                const [id, ...otherIds] = proposed.revealResult.runtimeElementIds;
                if (!id || otherIds.length || currentEvaluation.errors.some(error => error.elementId === id)) return false;
                if (id === revealMirror?.id) return Boolean(proposed.mirrorBounds);
                // Group selection bounds may include points that are not drawn
                // with Points off. Use real presented descendants (including
                // proved generated geometry) for diagnosis only, not selection.
                const drawableIds = canvasDrawablePresentationElementIds({
                  elements: runtimeElements,
                  evaluation: currentEvaluation,
                  canvasLayerPresentation: layers,
                  showCanvasPoints
                });
                const presentedEvaluation = { ...currentEvaluation, effectiveVisibleElementIds: drawableIds };
                const container = canvasNavigationContainerTarget({
                  runtimeElementIds: [id],
                  elements: runtimeElements,
                  evaluation: presentedEvaluation,
                  evaluationIsCurrent: currentEvaluationIsCurrent,
                  moduleMaterialization: runtimeModuleMaterialization,
                });
                return container.status === "ready" || (container.status === "ordinary" && drawableIds.has(id) &&
                  Boolean(canvasElementDrawingBounds({
                    elementId: id,
                    elements: runtimeElements,
                    evaluation: presentedEvaluation
                  })));
              })
            : undefined;
          api.postMessage({
            type: "canvasNavigationResult",
            requestId: message.requestId,
            status: "failed",
            reason: revealResult.reason,
            ...(hiddenLayers ? { hiddenLayers } : {})
          });
          return;
        }

        const selectionIds = [...revealResult.runtimeElementIds];
        const primarySelectionId = revealResult.primaryRuntimeElementId;
        let revealBounds = primarySelectionId === revealMirror?.id ? mirrorBounds : null;
        if (!generatedSelection && selectionIds.length === 1 && !revealBounds) {
          const containerTarget = canvasNavigationContainerTarget({
            runtimeElementIds: selectionIds,
            elements: runtimeElements,
            evaluation: currentEvaluation,
            evaluationIsCurrent: currentEvaluationIsCurrent,
            moduleMaterialization: runtimeModuleMaterialization,
            canvasLayerPresentation: layerPresentation,showCanvasPoints,
          });
          if (containerTarget.status === "stale") {
            deferredCanvasNavigationRequestRef.current = message;
            return;
          }
          if (containerTarget.status === "ready") revealBounds = containerTarget.bounds;
        }

        drawingCanvasRef.current?.cancelProvisionalOverlap?.();
        const selectionOptions = { preservePickMode: canvasModalCanvasOperationAllowed("reveal", canvasModalMode()) };
        const selected = generatedSelection
          ? !!generatedReveal && replaceCanvasSelectionMembers(generatedReveal.members,runtimeElements,true,selectionOptions)
          : replaceCanvasSelection(
              selectionIds, primarySelectionId, true, "requested",
              currentEvaluationIsCurrent ? revealEligibility : undefined, runtimeElements, selectionOptions
            );
        if (!selected) {
          api.postMessage({
            type: "canvasNavigationResult",
            requestId: message.requestId,
            status: "failed",
            reason: "no-revealable-runtime-target"
          });
          return;
        }

        const viewport = canvasFocusRef.current;
        if (viewport) {
          const rect = viewport.getBoundingClientRect();
          // Declaration Reveal has proved and atomically committed the entire
          // eligible generated roster. Fit that exact subset, while leaving
          // the ordered selection's primary (and history/focus) unchanged.
          const declarationBounds = generatedDeclaration && selectionIds.length > 1 &&
            currentEvaluationIsCurrent && currentEvaluation?.computedGeometry instanceof Map
            ? canvasDrawingBoundsForVisibleIds({
                evaluation: currentEvaluation,
                visibleIds: new Set(selectionIds),
                elementById: new Map(runtimeElements.map(element => [element.id, element]))
              })
            : null;
          const bounds = revealBounds ?? declarationBounds ?? (
            currentEvaluation &&
            currentEvaluationIsCurrent &&
            currentEvaluation.computedGeometry instanceof Map
              ? canvasElementDrawingBounds({
                  elementId: primarySelectionId,
                  elements: runtimeElements,
                  evaluation: currentEvaluation,
                })
              : null
          );
          if(temporaryReady&&temporary){
            // The same exact current/unmasked projection already contributed
            // all actual visible and temporary pieces (including containers).
            publishTemporaryReveal(temporary.bounds);
          } else if (bounds) {
            const uiState = useCadUiStore.getState();
            const fittedViewport = fitCanvasViewportToBounds({
              bounds,
              size: { width: rect.width, height: rect.height },
              currentZoom: uiState.canvasViewport.zoom,
              paddingPx: CANVAS_FIT_PADDING_PX,
              maxZoom: MAX_CANVAS_ZOOM
            });
            if (fittedViewport) uiState.setCanvasViewport(fittedViewport);
          }
        }
        api.postMessage({
          type: "canvasNavigationResult",
          requestId: message.requestId,
          status: "resolved",
          degradations: temporaryDegradations??revealResult.degradations
        });
      } else if (message.type === "canvasOverlapFocusLost") {
        if (message.documentVersion === latestHostDocumentVersionRef.current &&
            message.incarnationId === surfaceFeedbackIncarnationId &&
            Number.isSafeInteger(message.menuToken) && message.menuToken > 0) {
          drawingCanvasRef.current?.cancelProvisionalOverlap?.(message.menuToken);
        }
      } else if (message.type === "focusCanvas") {
        if (latestCanvasNavigationRequestRef.current !== message.requestId) return;
        drawingCanvasRef.current?.finalizeCanvasInteraction();
        pendingCanvasFocusRequestRef.current = message.requestId;
        tryCompleteCanvasFocus(message.requestId);
      } else if (message.type === "canvasImageResources") {
        // A resource publication may precede the matching Source message. It
        // cannot advance document authority, reset selection or acknowledge an edit.
        const authoritative = lastAuthoritativeHostSourceSnapshotRef.current;
        const version = latestHostDocumentVersionRef.current;
        if (isStaleHostDocumentVersion(version, message.documentVersion) ||
            (authoritative?.hostDocumentUri && authoritative.hostDocumentUri !== message.hostDocumentUri)) return;
        const currentSource = normalizedSourceFor(message.sourceText);
        if (authoritative?.documentVersion === message.documentVersion &&
            authoritative.normalizedSource !== currentSource) return;
        const publications = imageResourcePublicationsRef.current;
        if (message.documentVersion !== version) {
          const future = [...publications.keys()].find(candidate => candidate !== version);
          if (future !== undefined && future > message.documentVersion) return;
          if (future !== undefined && future !== message.documentVersion) publications.delete(future);
        }
        publications.set(message.documentVersion, message);
        if (authoritative?.documentVersion === message.documentVersion &&
            authoritative.hostDocumentUri === message.hostDocumentUri && authoritative.normalizedSource === currentSource &&
            normalizedSourceFor(useCadDocumentStore.getState().sourceText) === currentSource) setImageResources(message.imageResources);
        return;
      } else if (message.type === "replaceTextDocument") {
        if (isStaleHostDocumentVersion(latestHostDocumentVersionRef.current, message.documentVersion)) return;
        const hostDocumentUri = message.hostDocumentUri ?? lastAuthoritativeHostSourceSnapshotRef.current?.hostDocumentUri;
        setDraftLayerMemory(memory => memory?.hostDocumentUri === hostDocumentUri ? memory : null);
        setLatestHostDocumentUri(hostDocumentUri);
        const currentFailure = surfaceCompilerFailureRef.current;
        if (currentFailure && currentFailure.documentVersion === message.documentVersion &&
            currentFailure.documentUri === hostDocumentUri) {
          latestHostDocumentVersionRef.current = message.documentVersion;
          setLatestHostDocumentVersion(message.documentVersion);
          setImageResources(imageResourcesForSourceMessage(message, hostDocumentUri));
          multiDocumentGraphPublicationRef.current = null;
          multiDocumentRuntimePresentationRef.current = null;
          setMultiDocumentGraphPublication(null);
          return;
        }
        if (currentFailure && (currentFailure.documentUri !== hostDocumentUri || currentFailure.documentVersion < message.documentVersion)) {
          surfaceCompilerFailureRef.current = null;
          setSurfaceCompilerFailure(null);
        }
        recordCanvasOpenWebviewPhase("authoritativeSourceReceived", {
          documentVersion: message.documentVersion,
          sourceRevision: null,
          graphRevision: null
        });
        setImageResources(imageResourcesForSourceMessage(message, hostDocumentUri));
        pairedDragObserverRef.current?.source(message.documentVersion,message.sourceText);
        if (hostDocumentUri) nativeReleaseCaptureRef.current?.observeSource(
          { rootUri: hostDocumentUri, documentVersion: message.documentVersion }, message.sourceText
        );
        observePendingCanvasSourceCommit(message);
        if (isDuplicateHostSourceMessage(message)) {
          const previous = lastAuthoritativeHostSourceSnapshotRef.current;
          if (previous && message.hoverSourceGeneration !== undefined &&
              message.hoverSourceGeneration > (previous.hoverSourceGeneration ?? 0)) {
            const updated = { ...previous, hoverSourceGeneration: message.hoverSourceGeneration };
            lastAuthoritativeHostSourceSnapshotRef.current = updated;
            setAuthoritativeHostSourceSnapshot(updated);
          }
          recordCanvasOpenWebviewPhase("sourceReplacementSkippedAsDuplicate", { documentVersion: message.documentVersion });
          recordCanvasOpenWebviewPhase("documentReadyAcknowledgementDispatched", {
            documentVersion: message.documentVersion,
            sourceRevision: useCadDocumentStore.getState().sourceRevision
          });
          api.postMessage({
            type: "webviewAuthoritativeDocumentReady",
            documentVersion: message.documentVersion,
            incarnationId: surfaceFeedbackIncarnationId,
            ...(lastAuthoritativeHostSourceSnapshotRef.current?.hoverSourceGeneration !== undefined
              ? { hoverSourceGeneration: lastAuthoritativeHostSourceSnapshotRef.current.hoverSourceGeneration } : {})
          });
          return;
        }
        const appliedDocumentEpoch = advanceCanvasDocumentEpoch();
        lastAuthoritativeHostSourceSnapshotRef.current = null;
        setAuthoritativeHostSourceSnapshot(null);
        lastGraphPublicationRef.current = null;
        observeHostSourceMessage(message);
        pendingCanvasFocusRequestRef.current = null;
        latestCanvasNavigationRequestRef.current = null;
        deferredCanvasNavigationRequestRef.current = null;
        deferredInlineModuleSelectionRequestRef.current = null;
        if (lastDrawnLayerViewFrame.current?.documentVersion !== message.documentVersion) invalidateLayerView();
        latestHostDocumentVersionRef.current = message.documentVersion;
        setLatestHostDocumentVersion(message.documentVersion);
        multiDocumentGraphPublicationRef.current = null;
        multiDocumentRuntimePresentationRef.current = null;
        setMultiDocumentGraphPublication(null);
        try {
          useCadDocumentStore.getState().replaceTextDocument(message.sourceText, {
            currentFilePath: null,
            dirtySinceSave: false,
            namespaceTransition: message.namespaceTransition
          });
        } catch (error) {
          recordLocalCompilerFailure(hostDocumentUri, message.documentVersion, error);
          return;
        }
        const replacedSourceRevision = useCadDocumentStore.getState().sourceRevision;
        if (normalizedSourceFor(useCadDocumentStore.getState().sourceText) !== normalizedSourceFor(message.sourceText)) {
          recordLocalCompilerFailure(hostDocumentUri, message.documentVersion, new Error("Host Source replacement did not apply the requested Source."));
          return;
        }
        lastAuthoritativeHostSourceSnapshotRef.current = {
          documentVersion: message.documentVersion,
          documentEpoch: appliedDocumentEpoch,
          normalizedSource: normalizedSourceFor(message.sourceText),
          hostDocumentUri,
          hoverSourceGeneration: message.hoverSourceGeneration
        };
        setAuthoritativeHostSourceSnapshot(lastAuthoritativeHostSourceSnapshotRef.current);
        recordCanvasOpenWebviewPhase("sourceReplacementCompleted", {
          documentVersion: message.documentVersion,
          sourceRevision: replacedSourceRevision
        });
        pendingCanvasSourceCommitRef.current = null;
        api.postMessage({type:"canvasNativeEditFence",incarnationId:surfaceFeedbackIncarnationId,busy:Boolean(drawingCanvasRef.current?.hasUnsettledNativeEdit?.())});
        setCanvasDragReleaseHostStatus(null);
        recordCanvasOpenWebviewPhase("documentReadyAcknowledgementDispatched", {
          documentVersion: message.documentVersion,
          sourceRevision: replacedSourceRevision
        });
        api.postMessage({
          type: "webviewAuthoritativeDocumentReady",
          documentVersion: message.documentVersion,
          incarnationId: surfaceFeedbackIncarnationId,
          ...(lastAuthoritativeHostSourceSnapshotRef.current?.hoverSourceGeneration !== undefined
            ? { hoverSourceGeneration: lastAuthoritativeHostSourceSnapshotRef.current.hoverSourceGeneration } : {})
        });
        publishCurrentCanvasTheme(message.documentVersion);
        publishCanonicalRuntimeDiagnostics(message.documentVersion);
        publishCanvasObservation(message.documentVersion);
        publishInlineModuleCanvasTargets(message.documentVersion);
        tryApplyPendingCanvasSelectionRestore();
        applyPendingCoordinatePointConversionSelection();
      } else if (message.type === "commitText") {
        if (isStaleHostDocumentVersion(latestHostDocumentVersionRef.current, message.documentVersion)) return;
        const hostDocumentUri = message.hostDocumentUri ?? lastAuthoritativeHostSourceSnapshotRef.current?.hostDocumentUri;
        setDraftLayerMemory(memory => memory?.hostDocumentUri === hostDocumentUri ? memory : null);
        setLatestHostDocumentUri(hostDocumentUri);
        const currentFailure = surfaceCompilerFailureRef.current;
        if (currentFailure && currentFailure.documentVersion === message.documentVersion &&
            currentFailure.documentUri === hostDocumentUri) {
          latestHostDocumentVersionRef.current = message.documentVersion;
          setLatestHostDocumentVersion(message.documentVersion);
          setImageResources(imageResourcesForSourceMessage(message, hostDocumentUri));
          multiDocumentGraphPublicationRef.current = null;
          multiDocumentRuntimePresentationRef.current = null;
          setMultiDocumentGraphPublication(null);
          return;
        }
        if (currentFailure && (currentFailure.documentUri !== hostDocumentUri || currentFailure.documentVersion < message.documentVersion)) {
          surfaceCompilerFailureRef.current = null;
          setSurfaceCompilerFailure(null);
        }
        setImageResources(imageResourcesForSourceMessage(message, hostDocumentUri));
        pairedDragObserverRef.current?.source(message.documentVersion,message.sourceText);
        if (hostDocumentUri) nativeReleaseCaptureRef.current?.observeSource(
          { rootUri: hostDocumentUri, documentVersion: message.documentVersion }, message.sourceText
        );
        observePendingCanvasSourceCommit(message);
        if (isDuplicateHostSourceMessage(message)) {
          const previous = lastAuthoritativeHostSourceSnapshotRef.current;
          if (previous && message.hoverSourceGeneration !== undefined &&
              message.hoverSourceGeneration > (previous.hoverSourceGeneration ?? 0)) {
            const updated = { ...previous, hoverSourceGeneration: message.hoverSourceGeneration };
            lastAuthoritativeHostSourceSnapshotRef.current = updated;
            setAuthoritativeHostSourceSnapshot(updated);
          }
          api.postMessage({
            type: "webviewAuthoritativeDocumentReady",
            documentVersion: message.documentVersion,
            incarnationId: surfaceFeedbackIncarnationId,
            ...(lastAuthoritativeHostSourceSnapshotRef.current?.hoverSourceGeneration !== undefined
              ? { hoverSourceGeneration: lastAuthoritativeHostSourceSnapshotRef.current.hoverSourceGeneration } : {})
          });
          return;
        }
        if (!lastAuthoritativeHostSourceSnapshotRef.current?.hostDocumentUri ||
            lastAuthoritativeHostSourceSnapshotRef.current.hostDocumentUri === hostDocumentUri) {
          drawingCanvasRef.current?.cancelProvisionalOverlap?.();
        }
        if (lastDrawnLayerViewFrame.current?.documentVersion !== message.documentVersion) invalidateLayerView();
        latestHostDocumentVersionRef.current = message.documentVersion;
        setLatestHostDocumentVersion(message.documentVersion);
        const previousAuthority = lastAuthoritativeHostSourceSnapshotRef.current;
        const stateBeforeHistory = useCadDocumentStore.getState();
        const previousVersion = previousAuthority?.documentVersion;
        const history = message.reason === "undo" ? stateBeforeHistory.past : stateBeforeHistory.future;
        const adjacentCheckpoint = message.reason === "undo" ? history.at(-1) : history[0];
        const incomingSource = normalizedSourceFor(message.sourceText);
        const currentSource = normalizedSourceFor(stateBeforeHistory.sourceText);
        const attributableHistory = (message.reason === "undo" || message.reason === "redo") &&
            previousVersion !== undefined && message.documentVersion === previousVersion + 1 &&
            previousAuthority?.hostDocumentUri === hostDocumentUri &&
            previousAuthority?.normalizedSource === currentSource && incomingSource !== currentSource &&
            adjacentCheckpoint?.text === message.sourceText &&
            [...stateBeforeHistory.past, ...stateBeforeHistory.future]
              .filter(checkpoint => normalizedSourceFor(checkpoint.text) === incomingSource).length === 1;
        lastAuthoritativeHostSourceSnapshotRef.current = null;
        setAuthoritativeHostSourceSnapshot(null);
        observeHostSourceMessage(message, attributableHistory);
        pendingCanvasFocusRequestRef.current = null;
        latestCanvasNavigationRequestRef.current = null;
        deferredCanvasNavigationRequestRef.current = null;
        deferredInlineModuleSelectionRequestRef.current = null;
        // The Host's graph publication and Source commit are independent
        // messages. Keep an already-delivered exact graph (or a newer graph
        // waiting for its own Source); the normal currentHostGraph proof still
        // requires the matching URI, version and Source before admission.
        const deliveredGraph = multiDocumentGraphPublicationRef.current;
        const preserveDeliveredGraph = deliveredGraph !== null && deliveredGraph.hostDocumentUri === hostDocumentUri &&
          deliveredGraph.documentVersion !== null && (
            deliveredGraph.documentVersion > message.documentVersion ||
            (deliveredGraph.documentVersion === message.documentVersion &&
              (deliveredGraph.status !== "current" ||
                (deliveredGraph.graph.rootDocumentId === hostDocumentUri &&
                  deliveredGraph.graph.rootSource.normalizedSource === incomingSource)))
          );
        if (!preserveDeliveredGraph) {
          multiDocumentGraphPublicationRef.current = null;
          setMultiDocumentGraphPublication(null);
        }
        multiDocumentRuntimePresentationRef.current = null;
        if (message.reason === "undo" || message.reason === "redo") {
          const adjacentSelection = attributableHistory && adjacentCheckpoint
            ? {
                selectedElementId: adjacentCheckpoint.selection.selectedElementId,
                selectedElementIds: [...adjacentCheckpoint.selection.selectedElementIds],
                selectionAnchorElementId: adjacentCheckpoint.selection.selectionAnchorElementId
              }
            : null;
          let historyOutcome: "reconciled" | "reset";
          try {
            historyOutcome = stateBeforeHistory.reconcileAuthoritativeHistory(
              message.sourceText, message.reason, { requireReset: !attributableHistory }
            );
          } catch (error) {
            recordLocalCompilerFailure(hostDocumentUri, message.documentVersion, error);
            return;
          }
          if (historyOutcome === "reconciled" && adjacentSelection) {
            const reconciledState = useCadDocumentStore.getState();
            pendingCanvasSelectionRestoreRef.current = {
              sourceText: normalizedSourceFor(reconciledState.sourceText),
              sourceRevision: reconciledState.sourceRevision,
              hostDocumentGeneration: hostDocumentGenerationRef.current,
              selection: adjacentSelection
            };
            tryApplyPendingCanvasSelectionRestore();
          }
          if (historyOutcome !== "reconciled") {
            pendingCanvasSourceCommitRef.current = null;
            api.postMessage({type:"canvasNativeEditFence",incarnationId:surfaceFeedbackIncarnationId,busy:Boolean(drawingCanvasRef.current?.hasUnsettledNativeEdit?.())});
            pendingCanvasFreePointSelectionRef.current = null;
          }
        } else {
          try {
            useCadDocumentStore.getState().commitText(message.sourceText, "editor", {
              cursorLineAtBurstStart: null
            });
          } catch (error) {
            recordLocalCompilerFailure(hostDocumentUri, message.documentVersion, error);
            return;
          }
        }
        const committedSourceText = useCadDocumentStore.getState().sourceText;
        if (normalizedSourceFor(committedSourceText) !== normalizedSourceFor(message.sourceText)) {
          recordLocalCompilerFailure(hostDocumentUri, message.documentVersion, new Error("Host Source update did not apply the requested Source."));
          return;
        }
        lastAuthoritativeHostSourceSnapshotRef.current = {
          documentVersion: message.documentVersion,
          documentEpoch: canvasDocumentEpochRef.current,
          normalizedSource: normalizedSourceFor(message.sourceText),
          hostDocumentUri,
          hoverSourceGeneration: message.hoverSourceGeneration
        };
        setAuthoritativeHostSourceSnapshot(lastAuthoritativeHostSourceSnapshotRef.current);
        const committedDocument = useCadDocumentStore.getState();
        const committedSelection = useCadUiStore.getState();
        const committedElementIds = new Set(committedDocument.elements.map((element) => element.id));
        const editorHasErrors = committedDocument.sourceUpdate.kind === "editor" && (
          committedDocument.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
          committedDocument.bindingIssueDiagnostics.some((diagnostic) => diagnostic.severity === "error")
        );
        const editorErrors = [
          ...committedDocument.diagnostics,
          ...committedDocument.bindingIssueDiagnostics
        ].filter((diagnostic) => diagnostic.severity === "error");
        const currentCompiled = committedDocument.currentCompiled;
        const fatalSourceStatementsByElementId = currentCompiled.statementMap === null
          ? new Map([...currentCompiled.sourceElementsByStatementIndex].flatMap(([statementIndex, element]) => {
              const statement = currentCompiled.statements[statementIndex];
              return statement ? [[element.id, statement] as const] : [];
            }))
          : null;
        const hasStaleElementSelection = committedSelection.selectionSubject.kind === "elements" && [
          ...committedSelection.selectedElementIds,
          committedSelection.selectedElementId,
          committedSelection.selectionAnchorElementId
        ].some((elementId) => {
          if (elementId === null) return false;
          if (!committedElementIds.has(elementId)) return true;
          const statement = currentCompiled.statementMap?.byElementId.get(elementId);
          const fatalStatement = fatalSourceStatementsByElementId?.get(elementId);
          if (!statement && currentCompiled.statementMap !== null) return false;
          if (!statement && !fatalStatement) return true;
          const statementStartLine = statement?.range.startLine ?? fatalStatement!.line;
          const statementEndLine = statement?.range.endLine ?? fatalStatement!.endLine;
          return editorErrors.some((diagnostic) =>
            diagnostic.line >= statementStartLine &&
            diagnostic.line <= statementEndLine
          );
        });
        if (editorHasErrors && hasStaleElementSelection) {
          pendingCanvasSelectionRestoreRef.current = null;
          committedSelection.clearElementSelection();
        }
        api.postMessage({
          type: "webviewAuthoritativeDocumentReady",
          documentVersion: message.documentVersion,
          incarnationId: surfaceFeedbackIncarnationId,
          ...(lastAuthoritativeHostSourceSnapshotRef.current?.hoverSourceGeneration !== undefined
            ? { hoverSourceGeneration: lastAuthoritativeHostSourceSnapshotRef.current.hoverSourceGeneration } : {})
        });
        publishCurrentCanvasTheme(message.documentVersion);
        publishCanonicalRuntimeDiagnostics(message.documentVersion);
        publishCanvasObservation(message.documentVersion);
        publishInlineModuleCanvasTargets(message.documentVersion);
        tryApplyPendingCanvasSelectionRestore();
        applyPendingCoordinatePointConversionSelection();
      } else if (message.type === "nativeReleaseHostEvidence") {
        nativeReleaseCaptureRef.current?.observeHostEvidence(message.runId, message.evidence);
      } else if (message.type === "benchmarkConfig") {
        if (message.config.nativeRelease && nativeReleaseCaptureRef.current?.runId !== message.config.runId) {
          const capture = new NativeCanvasReleaseWebview(
            message.config.runId, () => performance.now(), message.config.nativeRelease.smoke
          );
          const source = lastAuthoritativeHostSourceSnapshotRef.current;
          if (source?.hostDocumentUri) capture.observeSource(
            { rootUri: source.hostDocumentUri, documentVersion: source.documentVersion }, source.normalizedSource
          );
          const publication = multiDocumentGraphPublicationRef.current;
          if (publication?.status === "current" && publication.documentVersion !== null &&
              publication.hostDocumentUri === publication.graph.rootDocumentId) {
            capture.observeGraph({
              rootUri: publication.hostDocumentUri, documentVersion: publication.documentVersion,
              sourceRevision: publication.graph.rootSource.sourceRevision, graphRevision: publication.graph.revision
            }, publication.graph.rootSource.normalizedSource);
          }
          nativeReleaseCaptureRef.current = capture;
        }
        setBenchmarkConfig(message.config);
      } else if (message.type === "canvasOpenCaptureConfig") {
        canvasOpenCaptureConfigRef.current = message.config;
        canvasOpenPhaseOnceRef.current.clear();
        const phaseRecorder = createCanvasOpenPhaseRecorder(message.config, "webview", () => performance.now());
        canvasOpenPhaseRecorderRef.current = phaseRecorder;
        phaseRecorder.record("captureConfigReceived");
        setLocalRustRequestIdentity(null);
        setCanvasOpenCaptureConfig(message.config);
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
    };
  }, [api, imageResourcesForSourceMessage, applyPendingCoordinatePointConversionSelection, canvasAuthorityRejectionErrorFor, canvasLayerViewFrameIsCurrent, canvasLayerViewReceiptMatchesAuthority, onCanvasLayerViewFrameEligible, invalidateLayerView, canvasModalMode, canvasPickModeActive, completePendingCanvasSourceCommit, draftDefinitionFrameFor, currentAuthoritativeCanvasSourceDocument, currentAuthoritativeDocument, currentGeneratedDefinitionProof, currentHostSourceAuthorityFor, deferCoordinatePointConversionSelection, postCanvasCommit, publishCanvasObservation, publishCanonicalRuntimeDiagnostics, publishCurrentCanvasTheme, publishInlineModuleCanvasTargets, hoverPublisher, refreshCanvasTheme, finishCoordinatePointCreation, recordCanvasOpenWebviewPhase, restoreCanvasFocus, rustTransport, selectActiveCanvasInstance, selectActiveBelongingRange, currentBelongingRange, commitBelongingRange, setMultiDocumentGraphPublication, sourceInsertionError, startCoordinatePointCreation, staleSourceAnchorError, surfaceFeedbackIncarnationId, canvasPointerError, tryApplyPendingCanvasSelectionRestore, tryCompleteCanvasFocus]);

  // A valid import graph can settle without a Canvas runtime. When the
  // exact current Source also has no local or retained render path, finish
  // the update as unavailable rather than waiting for a draw that cannot occur.
  const settledImportedCanvasUnavailable =
    currentHostGraph?.canvasRuntime === null &&
    currentHostGraph.documentVersion === canvasUpdateProgress?.documentVersion &&
    authoritativeHostSourceIsApplied &&
    currentHostGraph.graph.edges.some(edge =>
      edge.importerDocumentId === currentHostGraph.graph.rootDocumentId && edge.status === "resolved") &&
    !localEvaluationIsActive && !previewActive && staleCanvasPresentation === null &&
    elements.length === 0 && evaluationState.evaluation.computedGeometry.size === 0 &&
    currentCompiledDocument.document === null &&
    currentCompiledDocument.spans.sourceMap.source === currentHostGraph.graph.rootSource.normalizedSource &&
    currentCompiledDocument.spans.sourceMap.sourceRevision === currentSourceRevision &&
    currentCompiledDocument.diagnostics.some(diagnostic =>
      diagnostic.code === "undefined-geometry-reference" && diagnostic.severity === "warning" &&
      diagnostic.exactSpanOnly && diagnostic.physicalSpan?.sourceRevision === currentSourceRevision);
  const canvasUpdateGraphIsTerminal = Boolean(
    canvasUpdateProgress &&
    multiDocumentGraphPublication &&
    authoritativeHostSourceSnapshot &&
    multiDocumentGraphPublication?.hostDocumentUri === authoritativeHostSourceSnapshot?.hostDocumentUri &&
    (
      (multiDocumentGraphPublication.status === "unavailable" &&
        (multiDocumentGraphPublication.documentVersion === canvasUpdateProgress.documentVersion ||
         (multiDocumentGraphPublication.documentVersion === null && latestHostDocumentVersion === null))) ||
      (multiDocumentGraphPublication.status === "current" &&
        multiDocumentGraphPublication.documentVersion === canvasUpdateProgress.documentVersion &&
        !multiDocumentGraphPublication.graph.valid)
    )
  );
  const currentCompilerFailure = surfaceCompilerFailure &&
    surfaceCompilerFailure.documentVersion === latestHostDocumentVersion &&
    (!authoritativeHostSourceSnapshot ||
      authoritativeHostSourceSnapshot.hostDocumentUri === surfaceCompilerFailure.documentUri)
    ? surfaceCompilerFailure
    : null;
  const getNativeReleaseCapture = useCallback((runId: string) => {
    const capture = nativeReleaseCaptureRef.current;
    return capture?.runId === runId ? capture : null;
  }, []);

  const closeNativeReleaseCapture = useCallback((runId: string) => {
    if (nativeReleaseCaptureRef.current?.runId === runId) nativeReleaseCaptureRef.current = null;
  }, []);

  const observeNativeReleasePointer = useCallback((observation: NativeReleaseCanvasPointerObservation) => {
    nativeReleaseCaptureRef.current?.observeCanvasPointer(observation);
    const observer=pairedDragObserverRef.current,runtime=multiDocumentRuntimePresentationRef.current;
    if(observer&&runtime&&observation.stage==="admitted"&&observation.targetElementId){
      const path=legacyPairedDragPathForRuntimeElement(runtime.elements,runtime.moduleMaterialization,observation.targetElementId);
      if(path)observer.admit({pointerId:observation.pointerId,targetPath:path,producer:observation.targetElementId,ordinary:observation.dragKind==="point"});
    }
  }, []);
  const observePairedDragInput=useCallback((input:LegacyPairedDragInputObservation)=>{
    pairedDragObserverRef.current?.input(input.elementId,JSON.stringify([input.dx,input.dy]));
  },[]);
  const observePairedDragPaint=useCallback((observation:LegacyPairedDragPaintObservation)=>{
    const observer=pairedDragObserverRef.current,runtime=multiDocumentRuntimePresentationRef.current;
    if(!observer)return;
    observer.paintOccurred();pairedDragFormalPaint.current=undefined;
    if(!runtime||observation.kind==="unavailable")return;
    const geometry=legacyPairedDragPaintGeometry(runtime.elements,runtime.moduleMaterialization,observation.primitives);
    if(!geometry)return;
    if(observation.kind==="formal")pairedDragFormalPaint.current={observation,geometry};
    else if(observation.action)observer.motionPaint({producer:observation.action.elementId,key:JSON.stringify([observation.action.dx,observation.action.dy]),kind:observation.kind,geometry,surface:observation.surface,
      stillCurrent:()=>multiDocumentRuntimePresentationRef.current===runtime&&document.visibilityState==="visible"});
  },[]);

  const observeNativeReleaseFormalDraw = useCallback((frame: VscodeCanvasFrameIdentity, evaluation: EvaluationResult) => {
    const observer=pairedDragObserverRef.current,paint=pairedDragFormalPaint.current,runtime=multiDocumentRuntimePresentationRef.current;
    if(observer&&paint&&runtime&&frame.graphIdentity&&frame.documentVersion===latestHostDocumentVersionRef.current&&
      frame.graphIdentity.graphRevision===runtime.graphRevision&&frame.graphIdentity.sourceRevision===runtime.rootSourceRevision){
      observer.formalPaint({sourceVersion:frame.documentVersion,geometry:paint.geometry,surface:paint.observation.surface,zoom:paint.observation.viewport.zoom,viewport:paint.observation.viewport,
        stillCurrent:()=>pairedDragFormalPaint.current===paint&&multiDocumentRuntimePresentationRef.current===runtime&&latestHostDocumentVersionRef.current===frame.documentVersion&&document.visibilityState==="visible"});
    }
    const capture = nativeReleaseCaptureRef.current;
    const graph = frame.graphIdentity;
    if (capture && graph) {
      const identity = {
        rootUri: graph.hostDocumentUri, sourceRevision: graph.sourceRevision, graphRevision: graph.graphRevision,
        documentVersion: frame.documentVersion, evaluationRequestRevision: frame.evaluationRequestRevision
      };
      capture.observeFormalDraw(identity, evaluation, callback => { requestAnimationFrame(callback); });
    }
  }, []);

  const observeNativeProjectedDraw = useCallback(() => {
    nativeReleaseCaptureRef.current?.observeProjection();
  }, []);

  const resetNativeReleaseFixture = useCallback((operationId: number, documentVersion: number) => {
    const capture = nativeReleaseCaptureRef.current;
    const source = lastAuthoritativeHostSourceSnapshotRef.current;
    if (!benchmarkConfig?.nativeRelease || capture?.runId !== benchmarkConfig.runId || !source?.hostDocumentUri ||
        latestHostDocumentVersionRef.current !== documentVersion || source.documentVersion !== documentVersion ||
        source.normalizedSource === normalizedSourceFor(benchmarkConfig.fixtureSource)) return false;
    api.postMessage({
      type: "canvasCommit", operationId, expectedDocumentVersion: documentVersion,
      hostDocumentUri: source.hostDocumentUri, mutationKind: "reset", sourceText: benchmarkConfig.fixtureSource,
      nativeReleaseCapture: { runId: benchmarkConfig.runId, purpose: "reset" }
    });
    return true;
  }, [api, benchmarkConfig]);

  const postLayerViewUpdate = useCallback((
    overlays: ReadonlyMap<string, CanvasLayerViewOverride>,
    sourceRevision: number,
    graphRevision?: number
  ) => {
    const hostSource = lastAuthoritativeHostSourceSnapshotRef.current;
    const state = useCadDocumentStore.getState();
    const present = multiDocumentRuntimePresentationRef.current;
    if (!hostSource?.hostDocumentUri || latestHostDocumentVersionRef.current !== hostSource.documentVersion ||
        normalizedSourceFor(state.sourceText) !== hostSource.normalizedSource) return;
    if (graphRevision === undefined) {
      if (present || state.sourceText !== state.docText ||
          effectiveCompiledDocument(state)?.spans.sourceMap.sourceRevision !== sourceRevision) return;
    } else {
      const publication = multiDocumentGraphPublicationRef.current;
      const runtime = publication?.status === "current" ? publication.canvasRuntime : null;
      const sourceEditing = present?.sourceEditing;
      if (publication?.status !== "current" || !publication.graph.valid || !runtime || runtime.identityOnly ||
          runtime.evaluationOnly || runtime.staleForCurrent || !present || !sourceEditing ||
          publication.documentVersion !== hostSource.documentVersion ||
          publication.hostDocumentUri !== hostSource.hostDocumentUri ||
          publication.graph.rootDocumentId !== hostSource.hostDocumentUri ||
          publication.graph.rootSource.normalizedSource !== hostSource.normalizedSource ||
          publication.graph.revision !== graphRevision || publication.graph.rootSource.sourceRevision !== sourceRevision ||
          runtime.rootDocumentId !== hostSource.hostDocumentUri || runtime.graphRevision !== graphRevision ||
          runtime.rootSourceRevision !== sourceRevision || present.rootDocumentId !== hostSource.hostDocumentUri ||
          present.graphRevision !== graphRevision || present.rootSourceRevision !== sourceRevision ||
          sourceEditing.sourceRevision !== sourceRevision || sourceEditing.sourceText !== hostSource.normalizedSource ||
          sourceEditing.compiled.spans.sourceMap.source !== sourceEditing.sourceText ||
          sourceEditing.compiled.spans.sourceMap.sourceRevision !== sourceRevision ||
          sourceEditing.compiled.statementMap.sourceRevision !== sourceRevision) return;
    }
    const receipt = acceptedLayerView.current;
    if (!receipt || !canvasLayerViewFrameIsCurrent(receipt)) return;
    const current = useCadUiStore.getState().canvasLayerViewOverrides;
    const changes: VscodeCanvasLayerViewUpdate["changes"][number][] = [];
    for (const row of overlays.values()) if (current.get(row.rowId)?.visible !== row.visible) {
      changes.push({ rowId: row.rowId, visible: row.visible });
    }
    for (const row of current.values()) if (!overlays.has(row.rowId)) changes.push({ rowId: row.rowId, visible: null });
    if (changes.length) api.postMessage({ type: "canvasLayerViewUpdate", hostDocumentUri: receipt.hostDocumentUri,
      frame: receipt.frame, incarnationId: receipt.incarnationId, requestId: ++nextLayerViewId.current, changes });
  }, [api, canvasLayerViewFrameIsCurrent]);

  const postLayerDeclarationDefinition = useCallback((
    selection: CanvasLayerDefinitionSelection, sourceRevision: number, graphRevision?: number
  ) => {
    const source = lastAuthoritativeHostSourceSnapshotRef.current;
    const state = useCadDocumentStore.getState();
    const present = multiDocumentRuntimePresentationRef.current;
    if (!source?.hostDocumentUri || latestHostDocumentVersionRef.current !== source.documentVersion ||
        normalizedSourceFor(state.sourceText) !== source.normalizedSource) return;
    if (graphRevision === undefined) {
      if (present || state.sourceText !== state.docText || state.doc.spans.sourceMap.sourceRevision !== sourceRevision) return;
    } else {
      const publication = multiDocumentGraphPublicationRef.current;
      if (publication?.status !== "current" || !publication.graph.valid ||
          publication.documentVersion !== source.documentVersion || publication.hostDocumentUri !== source.hostDocumentUri ||
          present?.rootDocumentId !== source.hostDocumentUri || present.graphRevision !== graphRevision ||
          present.sourceEditing?.sourceRevision !== sourceRevision || present.sourceEditing.sourceText !== source.normalizedSource) return;
    }
    api.postMessage({ type: "canvasLayerDeclarationDefinition", documentUri: source.hostDocumentUri,
      documentVersion: source.documentVersion, sourceRevision, graphRevision, normalizedSource: source.normalizedSource, selection });
  }, [api]);

  const postLayerBindingDefinition = useCallback((
    _bindingId: string, _sourceRevision: number, _graphRevision?: number,
    _localWitness?: VscodeCanvasLocalLayerBindingWitness
  ) => { void _bindingId; void _sourceRevision; void _graphRevision; void _localWitness; /* Source Layer visibility bindings are retired. */ }, []);

  const currentImmutableGeometryReveal = immutableGeometryReveal &&
    immutableGeometryReveal.documentVersion === latestHostDocumentVersion &&
    (immutableGeometryReveal.localGraph
      ? !multiDocumentRuntimePresentation &&
        (immutableGeometryReveal.graphRevision === null ? multiDocumentGraphPublication === null
          : multiDocumentGraphPublication?.status === "current" &&
            multiDocumentGraphPublication.graph.valid &&
            immutableGeometryReveal.graphRevision === multiDocumentGraphPublication.graph.revision) &&
        evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision)
      : immutableGeometryReveal.graphRevision !== null &&
        immutableGeometryReveal.graphRevision === multiDocumentRuntimePresentation?.graphRevision &&
        multiDocumentGraphPublication?.status === "current" &&
        immutableGeometryReveal.graphRevision === multiDocumentGraphPublication.graph.revision &&
        evaluationStateIsCurrentFor(evaluationState, immutableGeometryReveal.graphRevision)) &&
    authoritativeHostSourceIsApplied &&
    immutableGeometryReveal.evaluation === evaluationState.evaluation
    ? immutableGeometryReveal.shape : null;
  useEffect(() => {
    if (immutableGeometryReveal && !currentImmutableGeometryReveal) {
      queueMicrotask(() => setImmutableGeometryReveal(value => value === immutableGeometryReveal ? null : value));
    }
  }, [immutableGeometryReveal, currentImmutableGeometryReveal]);

  const draftLayerDisplay = graphAuthoringDraft && authoritativeHostSourceIsApplied && currentHostGraph &&
    currentHostGraph.documentVersion !== null && draftLayerMemory &&
    draftLayerMemory.hostDocumentUri === currentHostGraph.hostDocumentUri &&
    draftLayerMemory.incarnationId === surfaceFeedbackIncarnationId &&
    draftLayerMemory.acknowledgedVersion < currentHostGraph.documentVersion
    ? draftLayerMemory : null;
  const onDraftLayerViewEvaluated = useCallback((documentVersion: number, identity: VscodeCanvasFeedbackGraphIdentity,
    defaults: readonly CanvasLayerSourceDefault[]) => {
    const host = lastAuthoritativeHostSourceSnapshotRef.current;
    if (!draftLayerDisplay || !currentHostGraph || multiDocumentGraphPublicationRef.current !== currentHostGraph ||
        latestHostDocumentVersionRef.current !== documentVersion || host?.documentVersion !== documentVersion ||
        host.hostDocumentUri !== draftLayerDisplay.hostDocumentUri ||
        host.normalizedSource !== currentHostGraph.graph.rootSource.normalizedSource ||
        host.normalizedSource !== normalizedSourceFor(useCadDocumentStore.getState().sourceText) ||
        documentVersion !== currentHostGraph.documentVersion || identity.hostDocumentUri !== currentHostGraph.hostDocumentUri ||
        identity.graphRevision !== currentHostGraph.graph.revision ||
        identity.sourceRevision !== currentHostGraph.graph.rootSource.sourceRevision) return;
    // Only a proved new Source default retires a choice; a missing row
    // in a partial projection is not proof of declaration deletion.
    const changed = defaults.filter(row => {
      const prior = draftLayerDisplay.overrides.get(row.rowId);
      return prior && prior.sourceVisible !== row.sourceVisible;
    });
    if (!changed.length) return;
    setDraftLayerMemory(memory => {
      if (memory !== draftLayerDisplay) return memory;
      const overrides = new Map(memory.overrides);
      for (const { rowId } of changed) overrides.delete(rowId);
      return overrides.size ? { ...memory, overrides } : null;
    });
  }, [currentHostGraph, draftLayerDisplay]);

  const surfaceStyle = benchmarkConfig?.expectedRenderSurface
    ? {
        width: `${benchmarkConfig.expectedRenderSurface.cssWidthPx}px`,
        height: `${benchmarkConfig.expectedRenderSurface.cssHeightPx}px`
      }
    : { width: "100vw", height: "100vh" };

  return (
    <main className="canvas-workspace" style={surfaceStyle}>
      <VSCodeDrawingCanvas
        ref={drawingCanvasRef}
        canSelectBelongingRange={canSelectBelongingRange}
        belongingRangeSubjectIsCurrent={belongingRangeSubjectIsCurrent}
        retireBelongingRange={retireBelongingRange}
        seamHighlight={authoritativeHostSourceIsApplied && seamHighlight && layerViewFrame &&
          sameCanvasLayerViewFrame(seamHighlight.frame, layerViewFrame) ? seamHighlight : null}
        immutableGeometryReveal={currentImmutableGeometryReveal}
        postLayerViewUpdate={postLayerViewUpdate}
        layerViewFrame={layerViewFrame}
        draftLayerViewOverrides={draftLayerDisplay?.overrides}
        onDraftLayerViewEvaluated={onDraftLayerViewEvaluated}
        onCanvasLayerViewFrameEligible={onCanvasLayerViewFrameEligible}
        postLayerBindingDefinition={postLayerBindingDefinition}
        postLayerDeclarationDefinition={postLayerDeclarationDefinition}
        onProductionDrawCompleted={canvasOpenCaptureConfig ? notifyCanvasOpenDraw : undefined}
        onNativeProjectedReleaseDraw={benchmarkConfig?.nativeRelease ? observeNativeProjectedDraw : undefined}
        onNativeReleaseFormalDraw={benchmarkConfig?.nativeRelease||pairedDragCapture ? observeNativeReleaseFormalDraw : undefined}
        onNativeReleasePointerObservation={benchmarkConfig?.nativeRelease?.smoke||pairedDragCapture ? observeNativeReleasePointer : undefined}
        onPairedDragPaint={pairedDragCapture?observePairedDragPaint:undefined}
        onPairedDragInput={pairedDragCapture?observePairedDragInput:undefined}
        imageResources={imageResources}
        evaluation={staleCanvasRuntimeReady
          ? staleMultiDocumentRuntimeEvaluationState.evaluation
          : evaluationState.evaluation}
        evaluationState={staleCanvasRuntimeReady
          ? staleMultiDocumentRuntimeEvaluationState
          : evaluationState}
        multiDocumentRuntimePresentation={multiDocumentRuntimePresentation ?? staleMultiDocumentRuntimePresentation}
        retainedGraphErrorGeometry={activeMultiDocumentRuntimeSnapshot &&
          evaluationStateIsCurrentFor(evaluationState, activeMultiDocumentRuntimeSnapshot.graphRevision)
          ? rustTransport.retainedErrorGeometryForInput(activeMultiDocumentRuntimeSnapshot.preparedRustEvaluation.input)
          : undefined}
        staleCanvasPresentation={staleCanvasPresentation}
        authoringDraft={authoringDraft}
        canvasUpdateProgress={canvasUpdateProgress}
        surfaceFeedbackIncarnationId={surfaceFeedbackIncarnationId}
        canvasUpdateTerminal={!authoringDraft && !graphAuthoringDraft && (currentCompilerFailure || canvasUpdateGraphIsTerminal || settledImportedCanvasUnavailable)
          ? "unavailable"
          : null}
        compilerFailureMessage={authoringDraft || graphAuthoringDraft ? null : currentCompilerFailure?.message ?? null}
        suppressUnverifiedGeometry={!authoritativeHostSourceIsApplied || Boolean(!authoringDraft && !graphAuthoringDraft && currentCompilerFailure && !staleCanvasPresentation)}
        documentVersion={latestHostDocumentVersion}
        currentSelectionGeneration={currentSelectionGeneration}
        emptyCopyDisplay={emptyCopyDisplay}
        publishEmptyCopyDisplay={publishEmptyCopyDisplay}
        retireDefinitionRefusalFocus={retireDefinitionRefusalFocus}
        missingDefinitionDisplay={missingDefinitionDisplay}
        publishMissingDefinitionDisplay={publishMissingDefinitionDisplay}
        feedbackGraphIdentity={multiDocumentGraphPublication?.status === "current" &&
          multiDocumentGraphPublication.hostDocumentUri
          ? {
              hostDocumentUri: multiDocumentGraphPublication.hostDocumentUri,
              graphRevision: multiDocumentGraphPublication.graph.revision,
              sourceRevision: multiDocumentGraphPublication.graph.rootSource.sourceRevision
            }
          : null}
        verifiedLocalFrameGraphAssociation={verifiedLocalFrameGraphAssociation}
        hostRootDocumentId={
          multiDocumentGraphPublication?.status === "unavailable" ||
          (multiDocumentGraphPublication &&
            multiDocumentGraphPublication.hostDocumentUri !== authoritativeHostSourceSnapshot?.hostDocumentUri)
            ? null
            : authoritativeHostSourceSnapshot?.hostDocumentUri ?? null
        }
        hostDocumentEpoch={canvasDocumentEpoch}
        awaitingHostGraph={!currentHostGraph || Boolean(currentHostGraph.canvasRuntime && !multiDocumentRuntimeSnapshot)}
        webviewPresentation={webviewPresentation}
        canvasFocusRef={canvasFocusRef}
        canvasTheme={canvasTheme}
        canvasGridSettings={canvasGridSettings}
        coordinatePointCreationActive={coordinatePointCreationActive}
        onFinishCoordinatePointCreation={finishCoordinatePointCreation}
        postCoordinatePointCreationClick={postCoordinatePointCreationClick}
        canvasRibbonPositions={canvasRibbonPositions}
        postCanvasPointerPosition={(pointer: VscodeCanvasPointer) => {
          const documentVersion = latestHostDocumentVersionRef.current;
          if (documentVersion === null || !currentAuthoritativeDocument(documentVersion)) return;
          api.postMessage({
            type: "canvasPointerPublication",
            documentVersion,
            pointer
          });
        }}
        onCanvasRibbonPositionCommit={(ribbonId, position) => {
          if (!isVscodeCanvasRibbonId(ribbonId)) return;
          api.postMessage({
            type: "canvasRibbonPositionCommit",
            ribbonId,
            x: position.x,
            y: position.y
          });
        }}
        onToggleCanvasGrid={() => api.postMessage({ type: "toggleCanvasGrid" })}
        onConfigureCanvasGrid={() => api.postMessage({ type: "configureCanvasGrid" })}
        onToggleCanvasGridSnap={() => api.postMessage({ type: "toggleCanvasGridSnap" })}
        postLockedBezierStartLength={benchmarkConfig ? undefined : api.postMessage}
        onNativeDragBusyChanged={setNativeDragBusy}
        postCanvasReferenceCopy={benchmarkConfig ? undefined : postCanvasReferenceCopy}
        publishGeneratedSelection={benchmarkConfig ? undefined : publishGeneratedSelection}
        generatedLocalGraphIdentityOnly={multiDocumentGraphPublication?.status === "current" &&
          multiDocumentGraphPublication.canvasRuntime?.identityOnly === true}
        localNativeDragFrame={!activeMultiDocumentRuntimeSnapshot&&localDragSourceIdentity&&
          localNativeDragFrame?.documentVersion===localDragSourceIdentity.documentVersion&&
          localNativeDragFrame.sourceRevision===localDragSourceIdentity.sourceRevision&&
          evaluationStateIsCurrentFor(evaluationState,localEvaluationRevision)?localNativeDragFrame:null}
        localRelativePathStationIds={localDragSourceIdentity?localRelativePathStationIds:undefined}
        nativeDragInput={activeMultiDocumentRuntimeSnapshot?.preparedRustEvaluation.input??localNativeDragReceipt?.input}
        canvasReferenceCopyEvaluationRequestId={activeMultiDocumentRuntimeSnapshot &&
          evaluationStateIsCurrentFor(evaluationState, activeMultiDocumentRuntimeSnapshot.graphRevision)
          ? rustTransport.requestIdForInput(activeMultiDocumentRuntimeSnapshot.preparedRustEvaluation.input)
          : null}
        staleCanvasReferenceCopyFrame={staleCanvasReferenceCopyFrame}
        isCanvasReferenceCopyAuthorityCurrent={isCanvasReferenceCopyAuthorityCurrent}
        currentReferencePickAuthorityFor={currentReferencePickAuthorityFor}
        evaluateReferencePickCandidate={evaluateReferencePickCandidate}
        currentCoordinatePointConversionAuthorityFor={currentReferencePickAuthorityFor}
        postCanvasCommit={postCanvasCommit}
        canvasDragReleaseHostStatus={canvasDragReleaseHostStatus}
        onDiscardGeometryRelease={discardCanvasDragRelease}
        postTrackedGeometryRelease={(sourceText, operationId, graphAuthority, target) =>
          postCanvasCommit(operationId, undefined, sourceText, graphAuthority, target)}
        postCanonicalSourceText={(sourceText, operationId, graphAuthority) => {
          if (benchmarkConfig) return;
          postCanvasCommit(operationId, undefined, sourceText, graphAuthority);
        }}
      />
      <VSCodeBenchmarkCaptureRunner
        config={benchmarkConfig}
        getNativeReleaseCapture={getNativeReleaseCapture}
        closeNativeReleaseCapture={closeNativeReleaseCapture}
        resetNativeReleaseFixture={resetNativeReleaseFixture}
        evaluation={evaluationState.evaluation}
        evaluationState={evaluationState}
        compiledDocumentRevision={compiledDocumentRevision}
        canvasFocusRef={canvasFocusRef}
        api={api}
      />
    </main>
  );
};

function sewingBounds(traces: import("./protocol").SewingHighlight["traces"]) {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const trace of traces) for (const path of trace.paths) for (const [x, y] of path) {
    bounds.minX = Math.min(bounds.minX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.maxY = Math.max(bounds.maxY, y);
  }
  return Number.isFinite(bounds.minX) ? bounds : undefined;
}
