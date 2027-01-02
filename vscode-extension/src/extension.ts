import { createPairedNativeDragHostObservation,pairedNativeDragCaptureEnabled } from "./pairedNativeDragHostObservation";
import { readPairedSourceOracle, verifyImportedPairGeometry } from "../../src/performance/pairedNamedGeometryOracle.cjs";
import { isPairedNativeSourceCycleConfig, pairedNativeSourceCycleSlots } from "../../src/performance/pairedNativeSourceCycles";
import { registerTypeScriptPointConversionRefactor } from "./typeScriptPointConversionRefactor";
import { createTypeScriptCanvasFeature, isTypeScriptCanvasSource } from './typeScriptCanvasFeature';
import { sewingPickDrawing } from "@nuinuicad/nui-language";
import {nativeShowQuickPick} from "./nativeQuickInput";
import { createPrintCalibrationProfiles } from "./printCalibrationProfiles";
import { readBundledPrintCalibrationSource } from "./printCalibrationSource";
import { createCanvasCustomEditorLifecycle, revealExistingCanvas } from "./canvasCustomEditorLifecycle";
import { saveStandaloneSnapshot } from "./standaloneSnapshotSave";
import {isDirectGeneratedOccurrenceReveal,resolveGeneratedOccurrenceReveal,type GeneratedOccurrenceRevealReceipt} from "../../src/vscode/generatedOccurrenceReveal";
import {resolveCalculationOnlyReveal} from "../../src/vscode/calculationOnlyReveal";
import { verifyNativeEvaluationPayload, verifiedNativeScheduleForPayload, needsNativeScheduleReceipt } from "../../src/node/nativeRuntimePublication";
import { successfulFormalFrameMatchesAuthoring } from "../../src/geometry/extractFailureIsolation";
import type { RustEvaluationTransport } from "../../src/geometry/rustEvaluationRunner";
import { projectCanvasLayerPresentation } from "../../src/model/canvasLayerPresentation";
import { relativePathStationCandidateMatches, prepareRelativePathStationCandidate, proveLocalRelativePathFormalInput } from "./relativePathStationCandidate";
import { lockedBezierStartLengthCandidateMatches, prepareLockedBezierStartLengthCandidate } from "./lockedBezierStartLengthCandidate";
import type { LockedBezierStartLengthRequest, LockedBezierStartLengthCancel } from "../../src/vscode/lockedBezierStartLengthProtocol";
import { showCanvasLayerDeclarationDefinition } from "./canvasLayerDeclarationDefinition";
import { canvasLayerViewDefaults, sameCanvasLayerViewFrame, type VscodeCanvasLayerViewRestore } from "../../src/vscode/canvasLayerVisibilityProtocol";
import {
  canvasDisplayDefaultsDataAttribute, encodeCanvasDisplayDefaults, resolveCanvasDisplayDefaults,
  type CanvasDisplayDefaults
} from "../../src/state/canvasDisplayDefaults";
import { registerVscodeMoveElementToGroupCommandFeature } from "./moveElementToGroupCommandFeature";
import { NativeCanvasReleaseHostTimeline } from "../../src/performance/nativeCanvasReleaseHostTimeline";
import { exampleTransformCopyReference, isPrivateModuleReferenceOrigin } from "../../src/model/moduleSemanticCandidateBoundary";
import {
  validCanvasGeneratedSelectionProof, type CanvasGeneratedSelectionProof
} from "../../src/vscode/canvasGeneratedSelectionProtocol";
import { indexGeneratedCanvasSelection, type GeneratedCanvasSelectionIndex } from "../../src/model/generatedCanvasSelection";
import { evaluationPayloadToResult, type EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { canvasPartialExampleTailCopyLeaf, canvasExampleTailPublicCopyLeaves, canvasModuleDefinitionReferenceCopyLeaf, canvasReferenceCopyBodyGeometrySupported, canvasReferenceCopyLeavesForCandidate, type CanvasReferenceCopyLeaf } from "../../src/vscode/canvasReferenceCopy";
import { MAX_STALE_REFERENCE_COPY_CANDIDATES, validCanvasReferenceCopyGeneratedIdentity, type CanvasReferenceCopyBatchMember, type CanvasReferenceCopyIdentity } from "../../src/vscode/canvasReferenceCopyProtocol";
import { canvasGeneratedSelectionEligibility, canvasPresentationEligibleElementIds } from "../../src/geometry/canvasDrawingBounds";
import { proveStaleCanvasReference, type StaleReferenceContinuity } from "../../src/model/staleCanvasReferenceProof";
import { referencePickCandidateForSelectedElement, referencePickCandidateForSelectedGeneratedOccurrence, referencePickIdentityForSelectedElement } from "../../src/model/referencePickCandidates";
import { createCanvasReferenceCopyFeature } from "./canvasReferenceCopyFeature";
import {
  ReferencePickGraphEvaluationReuse,
  isReferencePickGraphRuntimeReusable,
  referencePickEvaluationWire
} from "./referencePickGraphEvaluationReuse";
import {
  CANVAS_OPEN_CAPTURE_SCHEMA_VERSION,
  type CanvasOpenFrameRejectReason,
  type CanvasOpenHostConfig,
  type CanvasOpenPairedSample,
  type CanvasOpenPairedSourceEdit,
  type CanvasOpenPairedSourceCycleOperation,
  type PairedNativeSourceCycleSlot,
  type CanvasOpenHostRunResult,
  type CanvasOpenPanelConfig,
  type CanvasOpenPhase,
  type CanvasOpenRawSample
} from "../../src/performance/canvasOpenCapture";
import { analyzeCanvasOpenPhaseEvidence, createCanvasOpenPhaseRecorder, type CanvasOpenPhaseRecorder } from "../../src/performance/canvasOpenPhaseTracker";
import type { CanvasOpenFrameAcknowledgement } from "../../src/performance/canvasOpenFrameObserver";
import { isScopedNativeCanvasReleaseCommit, publishNativeCanvasReleaseResult, resolveNativeCanvasReleaseSandbox } from "../../src/performance/nativeCanvasReleaseScope";
import { tmpdir } from "node:os";
import { createNuiRuntimeEvaluationService,requestCorrelatedNativeEvaluation } from "./runtimeEvaluationService";
import { registerVscodeShowEvaluationResultFeature } from "./showEvaluationResultCommandFeature";
import { registerSeamLengths } from "./sewingLengthPanel";
import type { SewingHost } from "./sewingExport";
import { registerSewingExport } from "./sewingExport";
import { createOutputPreviewExportValidity } from "./outputPreviewExportValidity";
import { CanvasImageResources } from "./canvasImageResources";
import type { VscodeCanvasImageResources, VscodeCanvasStaleRustIdentity, VscodeCanvasLocalDragIdentity } from "../../src/vscode/protocol";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import * as vscode from "vscode";
import { nativeCanvasWritePermission, nativeCanvasWritePermissionIsCurrent } from "./canvasNativeWritePermission";
import { applyLineSplices, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  outputPreviewLayoutSourceRangeFor,
  outputPreviewSourceDiagnosticIdentityFor,
  outputPreviewSourceDiagnosticIdentityMatchesFor
} from "../../src/vscode/outputPreviewDiagnostics";
import { outputPreviewCandidateForKey, outputPreviewCandidatesFor } from "../../src/vscode/outputPreviewSelection";
import { createNuiDiagnosticSourceProjection, analyzeDslLintDiagnostics, queryDslFixedColors, sourceOwnerForRuntimeElementId, exactAuthoredRuntimeSourceOccurrenceFor, usesLocalModuleGraphForGeometryConstConversion, type DslDiagnostic } from "@nuinuicad/nui-language";
import type { CompiledDslDocument, NormalizedSourceRange, SourceSnapshot } from "@nuinuicad/nui-language";
import { currentCompiledSemanticSnapshotFor, qualifySourceLocation, sourceIdentityOf } from "@nuinuicad/nui-language/workspace";
import { canvasDraftSourceDefinitionTarget } from "./canvasDraftSourceDefinition";
import { RustEvaluationProcess } from "./rustEvaluationProcess";
import { RustEvaluationProcessOwner } from "./rustEvaluationProcessOwner";
import {
  toCompilerDiagnostic,
  type CompilerDiagnostic,
  type CompilerDiagnosticRange
} from "./compilerDiagnostics";
import type { NuiLanguageAnalysisSession } from "./languageAnalysisSession";
import { createOpenDocumentAnalysisRegistry, type OpenDocumentAnalysisRegistry } from "./openDocumentAnalysisRegistry";
import {
  createNuiCompletionProvider,
  nuiCompletionSelector,
  nuiCompletionTriggerCharacters
} from "./completionProvider";
import {
  createNuiColorProvider,
  nuiColorSelector
} from "./colorProvider";
import {
  createNuiSignatureHelpProvider,
  nuiSignatureHelpSelector,
  nuiSignatureHelpTriggerCharacters
} from "./signatureHelpProvider";
import {
  createNuiDefinitionProvider,
  nuiDefinitionSelector
} from "./definitionProvider";
import {
  createNuiRenameProvider,
  nuiRenameSelector
} from "./renameProvider";
import {
  createNuiReferenceProvider,
  nuiReferenceSelector
} from "./referenceProvider";
import {
  createNuiChoiceQuickFixApplyHandler,
  createNuiChoiceQuickFixProvider,
  nuiChoiceQuickFixSelector,
  NUI_CHOICE_QUICK_FIX_APPLY_COMMAND
} from "./choiceQuickFixProvider";
import {
  createNuiFoldingProvider,
  nuiFoldingSelector
} from "./foldingProvider";
import { registerNuiFormattingProviders } from "./formattingProvider";
import {
  createNuiDocumentSymbolProvider,
  nuiDocumentSymbolSelector
} from "./documentSymbolProvider";
import {
  registerVscodeCoordinatePointConversionFeature,
  coordinatePointConversionCanvasTargetsFor,
  coordinatePointConversionCanvasSelectionGenerationFor,
  type CoordinatePointConversionCanvasEndpoint,
  type VscodeCoordinatePointConversionFeature
} from "./coordinatePointConversionCommandFeature";
import {
  registerVscodeInlineModuleCommandFeature,
  type InlineModuleCanvasEndpoint,
  type VscodeInlineModuleCommandFeature
} from "./inlineModuleCommandFeature";
import {
  registerVscodeExtractModuleCommandFeature,
  type ExtractModuleCanvasEndpoint,
  type CanvasNavigationHandoffResult,
  type VscodeExtractModuleCommandFeature
} from "./extractModuleCommandFeature";
import { registerNuiHoverFeature } from "./hoverFeature";
import {
  canvasHoverPositiveInteger,
  canvasHoverProjectionFor,
  currentCanvasHoverGraphIdentity
} from "./canvasHoverProjection";
import {
  graphCanvasHoverOwners, localCanvasHoverOwners
} from "../../src/vscode/canvasHoverPublication";
import type { VscodeCanvasHoverPublication } from "../../src/vscode/canvasHoverProtocol";
import type { DslHoverQueryView } from "@nuinuicad/nui-language/workspace";
import type { GeometryHoverPresentation } from "../../src/geometry/geometryHoverPresentation";
import {
  localRevealSourceTargetForEditor,
  outputPreviewGraphSnapshotFor,
  outputPreviewRevealSourceTargetForEditor,
  revealInCanvasSourceTargetForEditor,
  registerVscodeReferencePickFeature,
  revalidateOutputPreviewGraphAuthority,
  type VscodeReferencePickCanvasEndpoint
} from "./referencePickCommandFeature";
import { geometryConstCanvasOwnerCaretFor, registerVscodeGeometryConstConversionFeature } from "./geometryConstConversionCommandFeature";
import { singleCanvasSourceSelectionFor,ordinaryCanvasSelectionGenerationFor } from "./canvasSelectionAuthority";
import { registerVscodeCoordinateOffsetConversionFeature } from "./coordinateOffsetConversionCommandFeature";
import { registerVscodeSourceGeometryReferenceCopyFeature } from "./sourceGeometryReferenceCopyFeature";
import { queryDslSourceGeometryReferenceCopy } from "@nuinuicad/nui-language";
import { registerVscodeReferenceSpellingFeature, type ReferenceSpellingExecutionAuthority } from "./referenceSpellingCommandFeature";
import { geometryReferenceRetargetTranslatorFor } from "./geometryReferenceRetargetLocalization";
import { registerVscodeGeometryReferenceRetargetFeature } from "./geometryReferenceRetargetCommandFeature";
import {
  createNuiRefactorCodeActionProvider,
  nuiRefactorCodeActionKinds,
  nuiRefactorCodeActionSelector
} from "./refactorCodeActionProvider";
import {
  registerVscodeCanvasFreePointAtPointerFeature,
  isVscodeCanvasBlankContext,
  type VscodeCanvasFreePointAtPointerEndpoint,
  type VscodeCanvasFreePointAtPointerFeature
} from "./canvasFreePointAtPointerFeature";
import { registerVscodeSourceAuthoringPositionFeature } from "./sourceAuthoringPositionFeature";
import { isVscodeCanvasPointer, requestsGeneratedOccurrenceInspection, requestsHostOnlyLocalRangeGeneratedInput } from "../../src/vscode/protocol";
import type { VscodeCanvasPointer } from "../../src/vscode/protocol";
import { registerVscodeSourceValueStepFeature } from "./sourceValueStepCommandFeature";
import { registerVscodeGenerateRandomNumberFeature } from "./generateRandomNumberCommandFeature";
import type {
  ExtensionToVscodeMessage,
  VscodeCanvasCommandId,
  VscodeBenchmarkConfig,
  VscodeDocumentChangeReason,
  VscodeCanvasNavigationRequest,
  VscodeToExtensionMessage
} from "../../src/vscode/protocol";
import {
  isVscodeSurfaceDiagnosticsPublication,
  isVscodeSurfaceCompilerFailure,
  isVscodeSurfaceOperationFailure,
  isVscodeCanvasFrameDrawn,
  isVscodeSurfaceFeedbackIncarnationAcknowledgement,
  isVscodeWebviewReady,
  type VscodeCanvasFeedbackGraphIdentity,
  type VscodeCanvasFrameDrawn,
  type VscodeCanvasFrameIdentity,
  type VscodeSurfaceDiagnosticsPublication,
  type VscodeSurfaceFeedbackDiagnostic
} from "../../src/vscode/surfaceFeedbackProtocol";
import {
  vscodeWebviewSurfaceDataAttribute,
  type VscodeWebviewSurfaceKind
} from "../../src/vscode/protocol";
import { webviewPresentationFor, webviewPresentationTextFor } from "./webviewPresentationLocalization";
import { registerWebviewContextCommandAliases } from "./webviewContextCommandAliases";
import {
  registerCanvasGridCommandFeature,
  type CanvasGridSettingKey
} from "./canvasGridCommandFeature";
import {
  latestVscodeMultiDocumentGraphPublicationFor,
  VscodeWebviewSessionRegistry,
  type VscodeWebviewSessionBase
} from "../../src/vscode/vscodeWebviewSession";
import {
  activeVscodeMultiDocumentHost,
  canonicalVscodeDocumentId,
  observeVscodeMultiDocumentGraphPhases,
  type CanvasDefinitionDirtyDependencyProof,
  type VscodeCanvasSourceDefinitionTarget,
  type VscodeMultiDocumentHost,
  type VscodeMultiDocumentDiagnostic,
  type VscodeMultiDocumentDiagnosticSnapshot,
  type VscodeMultiDocumentDiagnosticsState
} from "./multiDocumentHost";
import { runtimeGeometryDiagnostics } from "../../src/geometry/runtimeGeometryDiagnostics";
import type { VscodeMultiDocumentGraphPublication } from "../../src/vscode/multiDocumentGraphTransport";
import type {
  DocumentQualifiedSourceLocation,
  DocumentSourceIdentity,
  MultiDocumentSourceSnapshot
} from "@nuinuicad/nui-language/workspace";
import {
  normalizeVscodeCanvasRibbonPositions,
  patchVscodeCanvasRibbonPosition,
  type VscodeCanvasRibbonPositions
} from "../../src/vscode/vscodeCanvasRibbonConfig";
import {
  CANVAS_GRID_ENABLED_SETTING,
  CANVAS_GRID_MAJOR_EVERY_SETTING,
  CANVAS_GRID_SETTING_KEYS,
  CANVAS_GRID_SNAP_ENABLED_SETTING,
  CANVAS_GRID_SPACING_SETTING,
  normalizeCanvasGridSettings,
  type CanvasGridSettings
} from "../../src/components/canvasGrid";
import { normalizedOffsetAt, normalizedOffsetFromRaw, normalizedSourceFor, vscodeRangeForNormalized } from "./sourceOffsetAdapter";
import { canvasPresentationTextFor } from "./canvasPresentationLocalization";
import { presentVscodeDiagnostic } from "./vscodeDiagnosticPresentation";
import {
  revealInCanvasNotificationFor,
  type RevealInCanvasPresentationOutcome
} from "./revealInCanvasPresentation";
import { registerVscodeObservationFeature } from "./vscodeObservationFeature";
import { vscodeObservationState } from "./vscodeObservationState";
import type {
  VscodeObservationHostDocument,
  VscodeObservationHostFacts
} from "./vscodeObservationState";
import {
  createCanvasThemeWarningFeature,
  type CanvasThemeWarning
} from "./canvasThemeWarningFeature";
import {
  registerOutputPreviewFeature,
  type OutputPreviewSession
} from "./outputPreviewFeature";
import {
  SurfaceFeedbackDiagnostics,
  type SurfaceFeedbackSession,
  type SurfaceFeedbackSourceProjection
} from "./surfaceFeedbackDiagnostics";
import { applySourceLineSplices, textEditForLineSplice } from "./textDocumentLineSplices";
import type { WebviewEditableFocusContext } from "./webviewEditableFocusContext";

type CanvasGraphDiagnosticRequest = {
  id: number;
  publication: Extract<VscodeMultiDocumentGraphPublication, { status: "current" }>;
  resultFingerprint: string | null;
  copyResult?: {
    payload: EvaluationPayload;
    process: RustEvaluationProcess;
    decoded?: ReturnType<typeof evaluationPayloadToResult>;
    /** Derived once in the accepted normal result's own lifetime. */
    generatedEligibility?: GeneratedCanvasSelectionIndex;
  };
};

type CanvasStaleCopyEvaluation = {
  identity: VscodeCanvasStaleRustIdentity;
  requestId: number;
  incarnationId: string;
  continuity: StaleReferenceContinuity;
  publication: Extract<VscodeMultiDocumentGraphPublication, { status: "current" }>;
  result?: ReturnType<typeof evaluationPayloadToResult>;
  delivered: boolean;
};

type DocumentSession = VscodeWebviewSessionBase & {
  surfaceKind: "canvas";
  documentUri: string;
  hostDocumentUri: string;
  document: vscode.TextDocument;
  panel: vscode.WebviewPanel;
  surfaceFeedbackSession: SurfaceFeedbackSession;
  canvasLayerViewOverrides?: VscodeCanvasLayerViewRestore["overlays"];
  canvasLayerViewProof?: { incarnationId: string; frame: VscodeCanvasFrameIdentity; defaults: ReadonlyMap<string, boolean>; requestId: number };
  canvasGraphObservationKey?: string;
  canvasGraphUpdateDocumentVersion?: number;
  canvasCurrentGraphIdentityKey?: string;
  graphDiagnosticRequest?: CanvasGraphDiagnosticRequest;
  localDragEvaluation?:{id:number;identity:VscodeCanvasLocalDragIdentity;rawSource:string;input:unknown;
    payload?:EvaluationPayload; proof?:NonNullable<ReturnType<typeof proveLocalRelativePathFormalInput>>};
  staleCopyEvaluation?: CanvasStaleCopyEvaluation;
  lastStaleRustRequest?: { incarnationId: string; id: number };
  referencePickGraphReuse?: ReferencePickGraphEvaluationReuse;
  referenceCopy?: ReturnType<typeof createCanvasReferenceCopyFeature>;
  disposables: vscode.Disposable[];
  lastCanvasHistoryRequest?: { incarnationId: string; requestId: number };
  webviewReady: boolean;
  authoritativeDocumentVersion: number | null;
  hoverReady?: { generation: number; incarnation: string };
  hoverSequence?: { incarnation: string; sequence: number };
  hoverProjection?: {
    view: DslHoverQueryView;
    source: CanvasHoverDispatchedSource;
    incarnation: string;
    builtAt: number;
    readable: boolean;
    presentations: ReadonlyMap<string, GeometryHoverPresentation>;
    graph?: Extract<VscodeMultiDocumentGraphPublication, { status: "current" }>;
    rustRequest?: CanvasGraphDiagnosticRequest;
  };
  compilerFailureDocumentVersion?: number;
  compilerFailureMessage?: string;
  pendingCanvasNavigation: {
    request: VscodeCanvasNavigationRequest;
    sourceAnchor?: { editor: vscode.TextEditor; rawSource: string };
  } | null;
  inFlightCanvasNavigation: {
    requestId: number;
    documentVersion: number;
    graphRevision?: number;
    focusSent: boolean;
  } | null;
  pendingCanvasFocus: { requestId: number } | null;
  pendingSourceDefinitionRequest: {
    requestId: number;
    generated: CanvasGeneratedSelectionProof | null;
    focus?: ReturnType<typeof generatedDefinitionFocusFor>;
    noticeIsCurrent?: (runtimeElementId: string, documentVersion: number) => boolean;
    ordinaryNoticeGraph?: VscodeMultiDocumentDiagnosticSnapshot["graph"];
    draftShortcut?: true;
    draftIdle?: () => boolean;
    draftFocus?: ReturnType<typeof generatedDefinitionFocusFor>;
    ordinarySelectionIsCurrent?: () => boolean;
    received?: true;
    confirmGenerated?: () => Promise<void>;
  } | null;
  generatedSelection: CanvasGeneratedSelectionProof | null;
  generatedSelectionGeneration: number;
  generatedSelectionIncarnation?: string;
  pendingCoordinatePointCreationStart: { requestId: number; documentVersion: number } | null;
  lastCanvasPointer: VscodeCanvasPointer | null;
  canvasOpenCapture?: {
    config: CanvasOpenPanelConfig;
    phaseRecorder: CanvasOpenPhaseRecorder;
    startedAt: number;
    webviewReadyAt: number | null;
    authoritativeDocumentAt: number | null;
    rustRequests: Map<number, { status: "pending" | "ready" | "failed"; serviceMs: number | null }>;
    timeout: ReturnType<typeof setTimeout> | null;
    closingForNext: boolean;
  };
};

type WebviewSession = DocumentSession | OutputPreviewSession;

export const extensionDisplayLanguage = (): string => {
  try {
    return vscode.env?.language ?? "en";
  } catch {
    return "en";
  }
};

const benchmarkConfigFromEnvironment = (): VscodeBenchmarkConfig | null => {
  const raw = process.env.NUINUICAD_VSCODE_BENCHMARK_CONFIG;
  if (!raw) return null;
  return JSON.parse(raw) as VscodeBenchmarkConfig;
};

const canvasOpenCaptureConfigFromEnvironment = (): CanvasOpenHostConfig | null => {
  const raw = process.env.NUINUICAD_VSCODE_CANVAS_OPEN_CAPTURE_CONFIG;
  if (!raw) return null;
  const value = JSON.parse(raw) as Partial<CanvasOpenHostConfig>;
  if (
    value.schemaVersion !== CANVAS_OPEN_CAPTURE_SCHEMA_VERSION ||
    typeof value.runId !== "string" ||
    typeof value.resultPath !== "string" ||
    typeof value.statusPath !== "string" ||
    (value.mode !== "cold" && value.mode !== "warm") ||
    !Number.isSafeInteger(value.warmupCount) || value.warmupCount! < 0 ||
    !Number.isSafeInteger(value.measuredSampleCount) || value.measuredSampleCount! < 1 ||
    !Number.isFinite(value.panelTimeoutMs) || value.panelTimeoutMs! < 1 ||
    !Number.isFinite(value.hostTimeoutMs) || value.hostTimeoutMs! < value.panelTimeoutMs! ||
    !value.fixture || typeof value.fixture.id !== "string" ||
    typeof value.fixture.hash !== "string" || !/^sha256:[0-9a-f]{64}$/i.test(value.fixture.hash) ||
    typeof value.fixture.rootSourceSha256 !== "string" || !/^[0-9a-f]{64}$/i.test(value.fixture.rootSourceSha256) ||
    (value.fixture.kind !== "single-root" && value.fixture.kind !== "imported") ||
    !Number.isSafeInteger(value.fixture.expectedDependencyCount) || value.fixture.expectedDependencyCount! < 0 ||
    !Number.isSafeInteger(value.fixture.minimumRuntimeElementCount) || value.fixture.minimumRuntimeElementCount! < 1 ||
    !Number.isSafeInteger(value.fixture.minimumComputedGeometryCount) || value.fixture.minimumComputedGeometryCount! < 1 ||
    !Number.isSafeInteger(value.fixture.minimumDrawablePrimitiveCount) || value.fixture.minimumDrawablePrimitiveCount! < 1 ||
    (value.capturePairedGeometry!==undefined&&(value.capturePairedGeometry!==true||value.fixture.id!=="imported")) ||
    (value.pairedNativeSourceEdit!==undefined&&(!value.pairedNativeSourceEdit||value.capturePairedGeometry!==true||value.mode!=="warm"||
      !Number.isSafeInteger(value.pairedNativeSourceEdit.start)||value.pairedNativeSourceEdit.start<0||
      value.pairedNativeSourceEdit.oldText!=="-180"||value.pairedNativeSourceEdit.newText!=="-179"||
      !/^[0-9a-f]{64}$/.test(value.pairedNativeSourceEdit.afterRootSha256)||
      (value.pairedNativeSourceEdit.cycles!==undefined&&!isPairedNativeSourceCycleConfig(value.pairedNativeSourceEdit.cycles))))
  ) throw new Error("Invalid VS Code Canvas-open capture configuration");
  return value as CanvasOpenHostConfig;
};

const nonce = () => randomBytes(16).toString("hex");

const monotonicDurationMs = (start: number | null, end: number | null): number | null =>
  start === null || end === null || !Number.isFinite(start) || !Number.isFinite(end) || end < start
    ? null
    : end - start;

type CanvasConfiguration = {
  get: <T>(section: string) => T | undefined;
  inspect: (section: string) => {
    globalValue?: unknown;
    workspaceValue?: unknown;
  } | undefined;
  update: (section: string, value: unknown, target: unknown) => Thenable<void>;
};

const canvasConfiguration = (): CanvasConfiguration | null => {
  const getConfiguration = (vscode.workspace as typeof vscode.workspace & {
    getConfiguration?: (section?: string) => CanvasConfiguration;
  }).getConfiguration;
  if (typeof getConfiguration !== "function") return null;
  return getConfiguration.call(vscode.workspace);
};

const CANVAS_RIBBON_POSITIONS_STATE_KEY = "nuinuiCAD.canvasRibbonPositions";

export const normalizedCanvasGridConfiguration = (): CanvasGridSettings => {
  const configuration = canvasConfiguration();
  return normalizeCanvasGridSettings({
    enabled: configuration?.get<unknown>(CANVAS_GRID_ENABLED_SETTING),
    spacingMm: configuration?.get<unknown>(CANVAS_GRID_SPACING_SETTING),
    majorEvery: configuration?.get<unknown>(CANVAS_GRID_MAJOR_EVERY_SETTING),
    snapEnabled: configuration?.get<unknown>(CANVAS_GRID_SNAP_ENABLED_SETTING)
  });
};

const canvasGridConfigurationTargetFor = (
  inspection: ReturnType<NonNullable<CanvasConfiguration["inspect"]>>
): unknown => {
  const targets = (vscode as typeof vscode & {
    ConfigurationTarget?: { Global?: unknown; Workspace?: unknown };
  }).ConfigurationTarget;
  if (inspection?.workspaceValue !== undefined) return targets?.Workspace ?? 2;
  if (inspection?.globalValue !== undefined) return targets?.Global ?? 1;
  return targets?.Global ?? 1;
};

const postCanvasRibbonPositions = (
  panel: vscode.WebviewPanel,
  positions: VscodeCanvasRibbonPositions
): void => {
  void panel.webview.postMessage({
    type: "canvasRibbonPositions",
    positions
  } satisfies ExtensionToVscodeMessage);
};

const postCanvasGridConfiguration = (
  panel: vscode.WebviewPanel,
  settings: CanvasGridSettings = normalizedCanvasGridConfiguration()
): void => {
  void panel.webview.postMessage({
    type: "canvasGridConfiguration",
    settings
  } satisfies ExtensionToVscodeMessage);
};

const fullDocumentRange = (document: vscode.TextDocument): vscode.Range =>
  new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length));

const toVscodeDiagnosticRange = (range: CompilerDiagnosticRange): vscode.Range =>
  new vscode.Range(
    new vscode.Position(range.start.line, range.start.character),
    new vscode.Position(range.end.line, range.end.character)
  );

const toVscodeDiagnostic = (
  document: vscode.TextDocument,
  diagnostic: CompilerDiagnostic,
  displayLanguage: string = extensionDisplayLanguage()
): vscode.Diagnostic => presentVscodeDiagnostic(
  diagnostic,toVscodeDiagnosticRange(diagnostic.range),diagnostic.source,
  (diagnostic.relatedInformation??[]).map(related=>({
    ...related,location:new vscode.Location(document.uri,toVscodeDiagnosticRange(related.range))
  })),displayLanguage
);

const toVscodeCanvasThemeWarningDiagnostic = (
  document: vscode.TextDocument,
  rawSource: string,
  warning: CanvasThemeWarning
): vscode.Diagnostic => {
  const result = new vscode.Diagnostic(
    vscodeRangeForNormalized(document, rawSource, warning.range),
    warning.message,
    vscode.DiagnosticSeverity.Warning
  );
  result.code = warning.code;
  result.source = warning.source;
  return result;
};

const presentRevealInCanvasOutcome = (outcome: RevealInCanvasPresentationOutcome): void => {
  const displayLanguage = (vscode as typeof vscode & { env?: { language?: string } }).env?.language ?? "en";
  const notification = revealInCanvasNotificationFor(outcome, displayLanguage);
  if (!notification) return;
  if (notification.severity === "warning") {
    void vscode.window.showWarningMessage(notification.message);
  } else {
    void vscode.window.showErrorMessage(notification.message);
  }
};

const webviewHtml = (
  panel: vscode.WebviewPanel,
  context: vscode.ExtensionContext,
  surfaceKind: VscodeWebviewSurfaceKind,
  initialCanvasDisplay?: CanvasDisplayDefaults
): string => {
  const presentation = webviewPresentationFor(extensionDisplayLanguage());
  const script = panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "dist", "webview.js"));
  const style = panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "dist", "webview.css"));
  const contentNonce = nonce();
  const displayBootstrap = surfaceKind === "canvas" && initialCanvasDisplay
    ? ` ${canvasDisplayDefaultsDataAttribute}="${encodeCanvasDisplayDefaults(initialCanvasDisplay)}"`
    : "";
  const pairedDragAttribute=surfaceKind==="canvas"&&pairedNativeDragCaptureEnabled(context)?' data-paired-native-drag-capture="true"':"";
  return `<!doctype html>
<html lang="${presentation.locale}" ${vscodeWebviewSurfaceDataAttribute}="${surfaceKind}"${pairedDragAttribute}>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="stylesheet" href="${style}" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${panel.webview.cspSource}; ${surfaceKind === "canvas" ? `img-src ${panel.webview.cspSource} blob: data:; ` : ""}script-src 'nonce-${contentNonce}';" />
  </head>
  <body class="vscode-canvas-webview">
    <div id="root"${displayBootstrap}></div>
    <script nonce="${contentNonce}" src="${script}"></script>
  </body>
</html>`;
};

const postWebviewPresentation = (panel: vscode.WebviewPanel): void => {
  void panel.webview.postMessage({
    type: "webviewPresentation",
    presentation: webviewPresentationFor(extensionDisplayLanguage())
  } satisfies ExtensionToVscodeMessage);
};

const rustBinaryPath = (context: vscode.ExtensionContext): string =>
  process.env.NUINUICAD_RUST_EVALUATION_BINARY ?? resolve(context.extensionPath, "..", "rust-evaluator", "target", "debug", "evaluation_stdio");

const hostDocumentUriByWebviewPanel = new WeakMap<vscode.WebviewPanel, string>();

type CanvasHoverDispatchedSource = {
  generation: number;
  document: vscode.TextDocument;
  version: number;
  raw: string;
};
const canvasHoverSourceByPanel = new WeakMap<vscode.WebviewPanel, {
  document: vscode.TextDocument;
  source?: CanvasHoverDispatchedSource;
}>();
let nextCanvasHoverSourceGeneration = 1;

const canvasHoverSourceDispatch = (panel: vscode.WebviewPanel, version: number, raw: string) => {
  const owner = canvasHoverSourceByPanel.get(panel);
  if (!owner || owner.document.version !== version) return {};
  if (owner.source?.version !== version || owner.source.raw !== raw) {
    owner.source = { generation: nextCanvasHoverSourceGeneration++, document: owner.document, version, raw };
  }
  return { hoverSourceGeneration: owner.source.generation };
};

const dispatchDocumentText = (
  panel: vscode.WebviewPanel,
  sourceText: string,
  documentVersion: number,
  reason: VscodeDocumentChangeReason,
  imageResources?: VscodeCanvasImageResources,
  hostDocumentUri?: string,
  namespaceTransition?: true
): void => {
  const hostDocumentUriForMessage = hostDocumentUri ?? hostDocumentUriByWebviewPanel.get(panel);
  void panel.webview.postMessage({
    type: "commitText",
    sourceText,
    documentVersion,
    reason,
    ...(namespaceTransition ? { namespaceTransition } : {}),
    ...canvasHoverSourceDispatch(panel, documentVersion, sourceText),
    ...(hostDocumentUriForMessage ? { hostDocumentUri: hostDocumentUriForMessage } : {}),
    ...(imageResources ? { imageResources } : {})
  } satisfies ExtensionToVscodeMessage);
};

const documentChangeReasonFor = (reason: vscode.TextDocumentChangeReason | undefined): VscodeDocumentChangeReason =>
  reason === vscode.TextDocumentChangeReason.Undo
    ? "undo"
    : reason === vscode.TextDocumentChangeReason.Redo
      ? "redo"
      : "edit";

const dispatchAuthoritativeDocument = (panel: vscode.WebviewPanel, document: vscode.TextDocument, imageResources?: VscodeCanvasImageResources, namespaceTransition?: true): void => {
  const hostDocumentUri = String(canonicalVscodeDocumentId(document.uri));
  hostDocumentUriByWebviewPanel.set(panel, hostDocumentUri);
  const sourceText = document.getText();
  void panel.webview.postMessage({
    type: "replaceTextDocument",
    ...(namespaceTransition ? { namespaceTransition } : {}),
    sourceText,
    documentVersion: document.version,
    ...canvasHoverSourceDispatch(panel, document.version, sourceText),
    hostDocumentUri,
    ...(imageResources ? { imageResources } : {})
  } satisfies ExtensionToVscodeMessage);
};

const postCanvasThemeGeneration = (panel: vscode.WebviewPanel, generation: number): void => {
  void panel.webview.postMessage({
    type: "canvasThemeChanged",
    generation
  } satisfies ExtensionToVscodeMessage);
};

const documentKey = (document: vscode.TextDocument): string => document.uri.toString();

const sameDocument = (left: vscode.TextDocument, right: vscode.TextDocument): boolean =>
  left === right || documentKey(left) === documentKey(right);

const isSupportedNuiDocument = (document: vscode.TextDocument): boolean =>
  document.uri.scheme === "file" && document.fileName.endsWith(".nui");

const activeNuiEditor = (): vscode.TextEditor | undefined => {
  const editor = vscode.window.activeTextEditor;
  return editor && isSupportedNuiDocument(editor.document) ? editor : undefined;
};

const activeEditorTabInput = (): vscode.Tab["input"] | undefined =>
  vscode.window.tabGroups.activeTabGroup.activeTab?.input;

const nuiCanvasViewType = "nuinuiCAD.canvas";
const nuiOutputPreviewViewType = "nuinuiCAD.outputPreview";
const dynamicNuiOutputPreviewViewType = `mainThreadWebview-${nuiOutputPreviewViewType}`;

const providerViewTypeForTabInput = (viewType: string): string =>
  viewType === dynamicNuiOutputPreviewViewType ? nuiOutputPreviewViewType : viewType;

const isNuiCanvasTab = (input: vscode.Tab["input"] | undefined): input is vscode.TabInputCustom =>
  input instanceof vscode.TabInputCustom && input.viewType === nuiCanvasViewType;
const canvasTabForDocument = (input: vscode.Tab["input"] | undefined, document: vscode.TextDocument): boolean =>
  isNuiCanvasTab(input) && input.uri.toString() === document.uri.toString();

const isNuiOutputPreviewTab = (input: vscode.Tab["input"] | undefined): input is vscode.TabInputWebview =>
  input instanceof vscode.TabInputWebview && providerViewTypeForTabInput(input.viewType) === nuiOutputPreviewViewType;

const activeNuiTextEditorForCommand = (): vscode.TextEditor | undefined => {
  const input = activeEditorTabInput();
  if (!(input instanceof vscode.TabInputText)) return undefined;
  const editor = activeNuiEditor();
  return editor && editor.document.uri.toString() === input.uri.toString() ? editor : undefined;
};

// The active text editor may be retained when a webview gets focus. Observe
// the actual tab/group and remember every departure, even if focus comes back.
const generatedDefinitionFocusFor = (panel: vscode.WebviewPanel) => {
  let originGroup = vscode.window.tabGroups.activeTabGroup;
  let originTab = originGroup.activeTab;
  if (!panel.active || !isNuiCanvasTab(originTab?.input)) return undefined;
  const originColumn = originGroup.viewColumn;
  let openedBeside: vscode.TabGroup | undefined;
  let enteredEmptySplit = false;
  let transfer: (CanvasDefinitionPlacement & { document: vscode.TextDocument }) | undefined;
  let source: { group: vscode.TabGroup; tab: vscode.Tab; editor?: vscode.TextEditor } | undefined;
  let retired = false;
  let originDeactivated = false;
  const observe = (changedPanel?: vscode.WebviewPanel, groupsChanged?: vscode.TabGroupChangeEvent): boolean => {
    if (retired) return false;
    if (transfer && !canvasDefinitionPlacementIsCurrent(transfer)) {
      retired = true;
      return false;
    }
    const group = vscode.window.tabGroups.activeTabGroup;
    const tab = group.activeTab;
    if (transfer?.column === vscode.ViewColumn.Beside && !source && !openedBeside &&
        groupsChanged?.opened.length === 1 && groupsChanged.closed.length === 0) {
      // Older VS Code versions recreate every Tab/TabGroup wrapper when a
      // group is opened. Reacquire only the still-active initiating Canvas,
      // and only during the native Beside open that requested the new group.
      const replacement = groupsChanged.changed.find(candidate => candidate.viewColumn === originColumn);
      if (panel.active && !originDeactivated && replacement === group && isNuiCanvasTab(tab?.input)) {
        originGroup = group;
        originTab = tab;
        openedBeside = groupsChanged.opened[0];
      } else if (group === groupsChanged.opened[0]) {
        openedBeside = group;
      }
    }
    const onOrigin = group === originGroup && tab === originTab;
    if (changedPanel === panel && !panel.active) originDeactivated = true;
    if (
      (changedPanel && changedPanel !== panel && changedPanel.active) ||
      (changedPanel === panel && panel.active && originDeactivated)
    ) {
      retired = true;
    } else if (!transfer) {
      retired = !onOrigin || !panel.active;
    } else if (source) {
      retired = group !== source.group || tab !== source.tab ||
        (source.editor !== undefined && activeNuiTextEditorForCommand() !== source.editor);
    } else if (!onOrigin) {
      const correctColumn = transfer.column === vscode.ViewColumn.Beside
        ? (openedBeside ? group === openedBeside : group !== originGroup)
        : group.viewColumn === transfer.column && (!transfer.group || group === transfer.group);
      if (group === openedBeside && !tab) {
        enteredEmptySplit = true;
      } else if (tab && correctColumn && (!transfer.group || tab === transfer.tab) &&
          tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === documentKey(transfer.document)) {
        source = { group, tab };
      } else retired = true;
    } else if (enteredEmptySplit) retired = true;
    return !retired;
  };
  return {
    observe,
    beginTransfer(document: vscode.TextDocument, placement: CanvasDefinitionPlacement): boolean {
      if (!observe() || !canvasDefinitionPlacementIsCurrent(placement)) return false;
      transfer = { document, ...placement };
      return true;
    },
    bindSource(editor: vscode.TextEditor): boolean {
      if (!observe() || !source || editor.document !== transfer?.document ||
          editor.viewColumn !== source.group.viewColumn || activeNuiTextEditorForCommand() !== editor) return false;
      source.editor = editor;
      return true;
    }
  };
};

const isOpenDocument = (document: vscode.TextDocument): boolean =>
  vscode.workspace.textDocuments.some((candidate) => sameDocument(candidate, document));

const visibleEditorFor = (document: vscode.TextDocument): vscode.TextEditor | undefined =>
  vscode.window.visibleTextEditors.find((editor) => sameDocument(editor.document, document));

// TabGroups includes inactive Source tabs, unlike visibleTextEditors. Use the
// native URI, not graph identity, and prefer another group over the Canvas group.
const canvasDefinitionPlacementFor = (
  target: vscode.TextDocument,
  fallbackRoot?: vscode.TextDocument
) => {
  const visibleColumn = visibleEditorFor(target)?.viewColumn;
  if (visibleColumn !== undefined) return { column: visibleColumn };
  const canvasColumn = vscode.window.tabGroups.activeTabGroup.viewColumn;
  const groups = vscode.window.tabGroups.all;
  const uri = documentKey(target);
  let canvasTab: { group: vscode.TabGroup; tab: vscode.Tab } | undefined;
  for (const group of groups) {
    const tab = group.tabs.find(({ input }) =>
      input instanceof vscode.TabInputText && input.uri.toString() === uri);
    if (!tab) continue;
    if (group.viewColumn !== canvasColumn) return { column: group.viewColumn, group, tab };
    canvasTab = { group, tab };
  }
  if (canvasTab) return { column: canvasTab.group.viewColumn, ...canvasTab };
  return { column: (fallbackRoot && visibleEditorFor(fallbackRoot)?.viewColumn) ?? vscode.ViewColumn.Beside };
};

type CanvasDefinitionPlacement = ReturnType<typeof canvasDefinitionPlacementFor>;

const canvasDefinitionPlacementIsCurrent = (placement: CanvasDefinitionPlacement) =>
  !placement.group || (placement.group.viewColumn === placement.column &&
    vscode.window.tabGroups.all.includes(placement.group) && placement.group.tabs.includes(placement.tab));

const disposeSessionListeners = (session: WebviewSession): void => {
  for (const disposable of session.disposables.splice(0)) disposable.dispose();
};

let activeCanvasThemeGeneration = 0;

export const currentCanvasThemeGeneration = (): number => activeCanvasThemeGeneration;

export const activate = (
  context: vscode.ExtensionContext,
  webviewEditableFocusContext?: WebviewEditableFocusContext,
  sharedOpenDocumentAnalysis?: OpenDocumentAnalysisRegistry
): void => {
  activeCanvasThemeGeneration = 0;
  const sessions = new VscodeWebviewSessionRegistry<WebviewSession>();
  const pairedDragHost=pairedNativeDragCaptureEnabled(context)
    ?createPairedNativeDragHostObservation(()=>performance.now()):undefined;
  const typeScriptCanvas = createTypeScriptCanvasFeature(context, normalizedCanvasGridConfiguration, {
    get:()=>({positions:canvasRibbonPositions(),presentation:webviewPresentationFor(extensionDisplayLanguage()),display:resolveCanvasDisplayDefaults(setting=>canvasConfiguration()?.get<unknown>(setting))}),
    commit:(ribbonId,x,y)=>commitCanvasRibbonPosition(ribbonId,x,y)
  },webviewEditableFocusContext,()=>reportNativeEditBusy(),pairedDragHost?.observe);
  context.subscriptions.push(typeScriptCanvas);
  context.subscriptions.push(vscode.commands.registerCommand("nuinuiCAD.addReturnGeometry",typeScriptCanvas.addReturnGeometry),
    vscode.commands.registerCommand("nuinuiCAD.addNamedObjectGeometry",typeScriptCanvas.addNamedObjectGeometry),
    vscode.commands.registerCommand("nuinuiCAD.editNamedObjectMembers",typeScriptCanvas.editNamedObjectMembers),
    vscode.commands.registerCommand("nuinuiCAD.cancelTypeScriptPaintSourceIntent",typeScriptCanvas.cancelPaintSourceIntent));
  if (context.extensionMode !== undefined && context.extensionMode === vscode.ExtensionMode.Test) {
    context.subscriptions.push(vscode.commands.registerCommand("nuinuiCAD.testTsCanvasObservation", typeScriptCanvas.observation),
      vscode.commands.registerCommand("nuinuiCAD.testTsCanvasInput", typeScriptCanvas.testInput),
      vscode.commands.registerCommand("nuinuiCAD.testTsSelectiveRead", typeScriptCanvas.testSelectiveRead),
      vscode.commands.registerCommand("nuinuiCAD.testTsCanvasDiscovery", typeScriptCanvas.discovery),
      vscode.commands.registerCommand("nuinuiCAD.testTsCanvasCommandContext", typeScriptCanvas.commandContext),
      vscode.commands.registerCommand("nuinuiCAD.testTsCanvasHistory", typeScriptCanvas.history),
      vscode.commands.registerCommand("nuinuiCAD.testTsNativeHistoryFrame", typeScriptCanvas.testNativeHistoryFrame),
      vscode.commands.registerCommand("nuinuiCAD.testTsPointConversionDecision", typeScriptCanvas.setPointConversionDecision),
      vscode.commands.registerCommand("nuinuiCAD.testTsPointConversionHold", typeScriptCanvas.setHoldPointConversionProof),
      vscode.commands.registerCommand("nuinuiCAD.testTsCanvasHold", typeScriptCanvas.setHoldCandidate),
      vscode.commands.registerCommand("nuinuiCAD.testTsCanvasHoldNativeResult", typeScriptCanvas.setHoldNativeResult),
      vscode.commands.registerCommand("nuinuiCAD.testTsSourceStepHold", typeScriptCanvas.setHoldNativeSourceStep),
      vscode.commands.registerCommand("nuinuiCAD.testTsCanvasHoldPick", typeScriptCanvas.setHoldPickVerification),
      vscode.commands.registerCommand("nuinuiCAD.testTsCanvasPaintRefreshFailure",typeScriptCanvas.testPaintRefreshFailure),
      vscode.commands.registerCommand("nuinuiCAD.testTsCanvasNumericStart", typeScriptCanvas.testNumericStart),
      vscode.commands.registerCommand("nuinuiCAD.testTsCanvasCertifiedStep", typeScriptCanvas.testCertifiedStep),
      vscode.commands.registerCommand("nuinuiCAD.testTsCanvasKeyboardRoster", typeScriptCanvas.testKeyboardRoster),
      vscode.commands.registerCommand("nuinuiCAD.testTsCanvasDraggableRoster", typeScriptCanvas.testDraggableRoster));
  }
  if(pairedDragHost)context.subscriptions.push(vscode.commands.registerCommand("nuinuiCAD.testPairedNativeDragHostRequests",(kind?:unknown)=>kind==="interaction"?typeScriptCanvas.pairedDragStatus():pairedDragHost.read()));
  const openDocumentAnalysis = sharedOpenDocumentAnalysis ?? createOpenDocumentAnalysisRegistry();
  // The Host registry owns interpretation for the entire session, including
  // provisional/fatal Source. The Webview never infers a mode from syntax.
  const postAuthoritativeDocument = (panel: vscode.WebviewPanel, document: vscode.TextDocument, resources?: VscodeCanvasImageResources) =>
    dispatchAuthoritativeDocument(panel, document, resources, openDocumentAnalysis.namespaceTransition);
  // Resource grants are a visual publication for an exact Source, not a new
  // document incarnation. In particular, an async graph refresh must never
  // replace the document or reset its edit/selection history.
  const postCanvasImageResources = (panel: vscode.WebviewPanel, document: vscode.TextDocument, imageResources: VscodeCanvasImageResources) => {
    void panel.webview.postMessage({
      type: "canvasImageResources", sourceText: document.getText(), documentVersion: document.version,
      hostDocumentUri: String(canonicalVscodeDocumentId(document.uri)), imageResources
    } satisfies ExtensionToVscodeMessage);
  };
  const postDocumentText = (panel: vscode.WebviewPanel, sourceText: string, version: number,
    reason: VscodeDocumentChangeReason, resources?: VscodeCanvasImageResources, uri?: string) =>
    dispatchDocumentText(panel, sourceText, version, reason, resources, uri, openDocumentAnalysis.namespaceTransition);

  if (!sharedOpenDocumentAnalysis) {
    openDocumentAnalysis.start();
    context.subscriptions.push(openDocumentAnalysis);
  }
  const compilerDiagnosticCollection = vscode.languages.createDiagnosticCollection("nuinuiCAD");
  const surfaceFeedbackDiagnostics = new SurfaceFeedbackDiagnostics((key, parameters) =>
    webviewPresentationTextFor(key, extensionDisplayLanguage(), parameters));
  const operationFailureEventsBySession = new WeakMap<DocumentSession, Set<string>>();
  type CanvasRefusalReason = "overlap" | "private-module" | "missing-dependency" | "no-copy-selection" | "multi-copy-selection" | "no-definition-selection" | "multi-definition-selection";
  type CanvasEmptyCopyOffer = Extract<VscodeToExtensionMessage, { type: "canvasEmptyCopyOffer" }>;
  const canvasEmptyCopyOffers = new WeakMap<DocumentSession, CanvasEmptyCopyOffer>();
  type CanvasMissingDefinitionOffer = Extract<VscodeToExtensionMessage, { type: "canvasMissingDefinitionDisplay" }>;
  const canvasMissingDefinitionOffers = new WeakMap<DocumentSession, CanvasMissingDefinitionOffer>();
  type CanvasRefusalOperation = "copy" | "source-definition";
  const canvasMissingDefinitionOfferedVersion = new WeakMap<DocumentSession, number>();
  type CanvasRefusalRequest = { reason: CanvasRefusalReason; operation: CanvasRefusalOperation; gate: number; documentVersion: number; incarnationId: string; missingProof?: { isCurrent(): boolean; confirmMissing(): Promise<boolean> }; definitionProof?: () => boolean; phase?: "reading" | "final"; focus?: ReturnType<typeof generatedDefinitionFocusFor> };
  type SnapshotSavePlan = Extract<VscodeToExtensionMessage, { type: "canvasSnapshotSavePlan" }>;
  const pendingSnapshotSaves = new WeakMap<DocumentSession, {
    requestId: number;
    incarnationId: string;
    saving: boolean;
    interrupted: boolean;
    consume: (plan: SnapshotSavePlan) => Promise<void>;
    validation?: { id: number; resolve: (current: boolean) => void };
    planTimeout?: ReturnType<typeof setTimeout>;
  }>();
  let nextSnapshotSaveRequest = 0;
  let nextSnapshotSaveValidation = 0;
  const finishUnplannedSnapshotSave = (session: DocumentSession, requestId: number, explanation?: string) => {
    const pending = pendingSnapshotSaves.get(session);
    if (!pending || pending.saving || pending.requestId !== requestId) return;
    clearTimeout(pending.planTimeout);
    pendingSnapshotSaves.delete(session);
    void vscode.window.showErrorMessage(explanation || canvasPresentationTextFor("canvas.snapshotSaveStale", extensionDisplayLanguage()));
    if (sessions.get(session.documentUri,"canvas") === session) {
      try {
        void Promise.resolve(session.panel.webview.postMessage({type:"canvasSnapshotSaveFinished",requestId} satisfies ExtensionToVscodeMessage)).catch(()=>undefined);
      } catch { /* The native error has already been reported; there is no live receiver. */ }
    }
  };
  const canvasOverlapWatchBySession = new WeakMap<DocumentSession, Extract<VscodeToExtensionMessage, { type: "canvasOverlapFocusWatch" }>>();
  const canvasRefusalEditableSessions = new WeakSet<DocumentSession>();
  const canvasRefusalRequests = new WeakMap<DocumentSession, Map<number, CanvasRefusalRequest>>();
  let nextCanvasRefusalRequest = 1;

  const terminatedRustProcesses = new WeakSet<RustEvaluationProcess>();
  const rustProcessOwner = new RustEvaluationProcessOwner(onTerminated => {
    const process = new RustEvaluationProcess(rustBinaryPath(context), { localLabelPresentation: true, scheduleReceipt:needsNativeScheduleReceipt, onTerminated: () => {
      terminatedRustProcesses.add(process);
      onTerminated();
      for (const session of sessions.values()) {
        if (session.surfaceKind === "canvas") session.referencePickGraphReuse?.retireProcess(process);
      }
    } });
    return process;
  });
  const benchmarkConfig = benchmarkConfigFromEnvironment();
  const legacyBenchmark = Boolean(benchmarkConfig && !benchmarkConfig.nativeRelease);
  const nativeReleaseSandbox = benchmarkConfig?.nativeRelease && context.extensionMode === vscode.ExtensionMode.Development
    ? resolveNativeCanvasReleaseSandbox({
      fixturePath: benchmarkConfig.nativeRelease.fixturePath, resultPath: benchmarkConfig.resultPath
    }, tmpdir(), context.globalStorageUri.fsPath)
    : null;
  if (benchmarkConfig?.nativeRelease && !nativeReleaseSandbox) {
    throw new Error("Native release capture needs its disposable fixture and isolated development profile");
  }
  let nativeReleaseBenchmarkDocument: vscode.TextDocument | null = null;
  const isNativeReleaseBenchmarkSession = (session: DocumentSession) =>
    nativeReleaseBenchmarkDocument !== null && session.document === nativeReleaseBenchmarkDocument;
  const nativeReleaseHostTimelines = new WeakMap<DocumentSession, NativeCanvasReleaseHostTimeline>();
  const publishNativeReleaseHostTimeline = (session: DocumentSession, timeline: NativeCanvasReleaseHostTimeline): void => {
    if (benchmarkConfig?.nativeRelease && nativeReleaseHostTimelines.get(session) === timeline &&
        isNativeReleaseBenchmarkSession(session) && sessions.get(session.documentUri, "canvas") === session) {
      void session.panel.webview.postMessage({
        type: "nativeReleaseHostEvidence", runId: benchmarkConfig.runId, evidence: timeline.evidence()
      } satisfies ExtensionToVscodeMessage);
    }
  };
  const canvasOpenConfig = canvasOpenCaptureConfigFromEnvironment();
  if (benchmarkConfig && canvasOpenConfig) throw new Error("Only one VS Code benchmark capture protocol can be active");
  if(canvasOpenConfig?.pairedNativeSourceEdit&&context.extensionMode!==vscode.ExtensionMode.Test)
    throw new Error("Paired native Source capture requires the isolated test Host");
  const sourceCycleConfig=canvasOpenConfig?.pairedNativeSourceEdit?.cycles;
  const sourceCycleSlots=sourceCycleConfig?pairedNativeSourceCycleSlots(sourceCycleConfig):[];
  const sourceCycleOracle=sourceCycleConfig?readPairedSourceOracle(sourceCycleConfig.oraclePath,sourceCycleConfig.oracleSha256):undefined;
  let canvasOpenRun: {
    config: CanvasOpenHostConfig;
    document: vscode.TextDocument | null;
    documentToken: string;
    completedWarmups: number;
    measuredSamples: CanvasOpenRawSample[];
    pairedSamples: CanvasOpenPairedSample[];
    pairedSourceEdit?: CanvasOpenPairedSourceEdit;
    pairedSourceCycles: CanvasOpenPairedSourceCycleOperation[];
    latestStatus: {
      reason: CanvasOpenFrameRejectReason | string;
      documentVersion: number | null;
      sourceRevision: number | null;
      graphRevision: number | null;
      rustEvaluationRequestId: number | null;
    } | null;
  } | null = canvasOpenConfig ? {
    config: canvasOpenConfig,
    document: null,
    documentToken: nonce(),
    completedWarmups: 0,
    measuredSamples: [],
    pairedSamples: [],
    pairedSourceCycles: [],
    latestStatus: null
  } : null;
  type PairedSourcePending={
    session:DocumentSession; panelOpenId:string; beforeVersion:number; beforeText:string; afterText:string;
    config:CanvasOpenPanelConfig; cycle?:PairedNativeSourceCycleSlot; listener?:vscode.Disposable; resolveArmed?:(armed:boolean)=>void;
    inputAt?:number; sourceCommitAt?:number; firstResponseAt?:number; firstResponseCurrent?:boolean; firstResponseProjected?:boolean; editorResultAt?:number; frameAcceptedAt?:number;
    sourceWrites:number; frame?:CanvasOpenPairedSample
  };
  let pairedSourcePending:PairedSourcePending|undefined;
  const retirePairedSourcePending=()=>{
    const pending=pairedSourcePending;pairedSourcePending=undefined;
    pending?.listener?.dispose();pending?.resolveArmed?.(false);
  };
  let canvasOpenStarted = false;
  const recordCanvasOpenHostPhase = (
    session: DocumentSession,
    name: string,
    identity: { documentVersion?: number | null; sourceRevision?: number | null; graphRevision?: number | null; rustEvaluationRequestId?: number | null; graphBuildRequestRevision?: number | null },
    atMs = performance.now()
  ): void => {
    session.canvasOpenCapture?.phaseRecorder.record(name, identity, atMs);
  };
  if (canvasOpenConfig) {
    context.subscriptions.push(observeVscodeMultiDocumentGraphPhases((event) => {
      const session = sessions.get(event.documentUri, "canvas");
      if (!session) return;
      recordCanvasOpenHostPhase(session, event.name, {
        documentVersion: event.documentVersion,
        sourceRevision: event.sourceRevision,
        graphRevision: event.graphRevision,
        graphBuildRequestRevision: event.graphBuildRequestRevision
      }, event.atMs);
    }));
  }
  let benchmarkStarted = false;
  let benchmarkEditorListener: vscode.Disposable | null = null;
  const activeCanvasTabContextKey = "nuinuiCAD.activeCanvasTab";
  const canvasCoordinatePointCreationContextKey = "nuinuiCAD.canvasCoordinatePointCreationActive";
  const canvasCoordinatePointCreationAvailabilityContextKey = "nuinuiCAD.canvasCoordinatePointCreationAvailable";
  let lastActiveCanvasSession: DocumentSession | null = null;
  let definitionShortcutProbeSequence = 0;
  let pendingDefinitionShortcut: {
    session: DocumentSession;
    probeId: number;
    documentVersion: number;
    selection?: { runtimeElementId: string; selectionGeneration: number };
    activePickAtInvocation?: { requestId: number; graphRequest: CanvasGraphDiagnosticRequest };
    draftIdle?: () => boolean;
    verifyingActivePick?: true;
    activePickFocusConfirmation?: { id: number; isCurrent: () => boolean };
  } | null = null;
  const coordinatePointCreationModeRuns = new Map<DocumentSession, number>();
  const surfaceDiagnosticsByUri = new Map<string, vscode.Diagnostic[]>();
  const explicitUnusedItemsByUri = new Map<string, {
    isCurrent: () => boolean;
    diagnostics: vscode.Diagnostic[];
  }>();
  const unusedItemsRequestByDocument = new WeakMap<vscode.TextDocument, object>();
  let latestUnusedItemsRequest: object | undefined;
  let unusedItemsDisposed = false;
  const multiDocumentDiagnosticsByRoot = new Map<string, Map<string, vscode.Diagnostic[]>>();
  type AutomaticUnusedBucket = {
    document: vscode.TextDocument;
    snapshot: VscodeMultiDocumentDiagnosticSnapshot;
    rows: readonly VscodeMultiDocumentDiagnostic[];
    targetKeys: ReadonlySet<string>;
  };
  const automaticUnusedByRoot = new Map<string, AutomaticUnusedBucket>();
  const retainedNonAutomaticDiagnostics = new Map<string, readonly vscode.Diagnostic[]>();
  const publishedUnusedKeysByTarget = new Map<string, string>();
  const installedDiagnosticIdentity = new WeakMap<vscode.TextDocument, string>();
  const compilerFailuresByDocument = new WeakMap<vscode.TextDocument, {
    documentVersion: number; message: string; graphOnly: boolean
  }>();
  let nextNavigationRequestId = 1;
  const hiddenDragObservers = new Set<{ observe(): boolean; retire(): void }>();
  type DragAttempt = { stopObservingSource?: () => void };
  const dispatchedDragSourceObservers = new WeakMap<DocumentSession, Set<(document: vscode.TextDocument) => void>>();
  const currentDragAttempts = new WeakMap<DocumentSession, DragAttempt>();
  const canvasCommitsInFlight = new WeakMap<DocumentSession, number>();
  const nativeEditFenceBySession = new WeakMap<DocumentSession,boolean>();
  const updateNativeEditFenceContext=()=>{
    const active=sessions.valuesForSurface("canvas").find(session=>session.panel.active&&canvasTabForDocument(activeEditorTabInput(),session.document));
    void vscode.commands.executeCommand("setContext","nuinuiCAD.canvasNativeEditPending",
      Boolean(active&&(canvasCommitsInFlight.has(active)||nativeEditFenceBySession.get(active))));
  };
  const reportNativeEditBusy=()=>void vscode.window.showInformationMessage(canvasPresentationTextFor("canvas.nativeEditBusy",extensionDisplayLanguage()));

  let generatedDefinitionSession: DocumentSession | undefined;
  let definitionNoticeFocus: ReturnType<typeof generatedDefinitionFocusFor>;
  let inactiveDefinitionTransfer: { requestId: number; focus: NonNullable<typeof definitionNoticeFocus> } | undefined;
  const observeGeneratedDefinitionFocus = (
    changedPanel?: vscode.WebviewPanel, groupsChanged?: vscode.TabGroupChangeEvent
  ): void => {
    for (const watch of hiddenDragObservers) watch.observe();
    for (const canvas of sessions.valuesForSurface("canvas")) {
      const requests = canvasRefusalRequests.get(canvas);
      for (const [id, request] of requests ?? []) {
        if (request.focus && !request.focus.observe(changedPanel, groupsChanged)) requests?.delete(id);
      }
    }
    if (!definitionNoticeFocus?.observe(changedPanel, groupsChanged)) definitionNoticeFocus = undefined;
    inactiveDefinitionTransfer?.focus.observe(changedPanel, groupsChanged);
    const session = generatedDefinitionSession;
    const pending = session?.pendingSourceDefinitionRequest;
    if (!pending?.focus?.observe(changedPanel, groupsChanged)) {
      if (session && pending?.focus) session.pendingSourceDefinitionRequest = null;
      generatedDefinitionSession = undefined;
    }
  };
  const generatedDefinitionFocusListener = vscode.window.onDidChangeActiveTextEditor(
    () => observeGeneratedDefinitionFocus()
  );
  let nextCoordinatePointCreationStartRequestId = 1;
  let refreshNativeColorProvider: () => void = () => undefined;
  let canvasFreePointAtPointerFeature: VscodeCanvasFreePointAtPointerFeature | null = null;
  let coordinatePointConversionOutputChannel: vscode.OutputChannel | null = null;
  let handleCoordinatePointConversionCommitStart: VscodeCoordinatePointConversionFeature["handleCommitStart"] = () => false;
  let handleCoordinatePointConversionDocumentChange = (_document: vscode.TextDocument): void => { void _document; };
  let handleCoordinatePointConversionDocumentClose = (_document: vscode.TextDocument): void => { void _document; };
  let handleInlineModuleCanvasTargetsPublication: VscodeInlineModuleCommandFeature["handleCanvasTargetsPublication"] = () => undefined;
  let handleInlineModuleCanvasViewStateChange: VscodeInlineModuleCommandFeature["handleCanvasViewStateChange"] = () => undefined;
  let handleInlineModuleCanvasAuthoritativeDocumentReady: VscodeInlineModuleCommandFeature["handleCanvasAuthoritativeDocumentReady"] = () => undefined;
  let handleInlineModuleDocumentChange: VscodeInlineModuleCommandFeature["handleDocumentChange"] = () => undefined;
  let handleInlineModuleDocumentClose: VscodeInlineModuleCommandFeature["handleDocumentClose"] = () => undefined;
  let handleExtractModuleCanvasAuthoritativeDocumentReady: VscodeExtractModuleCommandFeature["handleCanvasAuthoritativeDocumentReady"] = () => undefined;
  let handleExtractModuleCanvasViewStateChange: VscodeExtractModuleCommandFeature["handleCanvasViewStateChange"] = () => undefined;
  let handleExtractModuleCanvasObservationPublication: VscodeExtractModuleCommandFeature["handleCanvasObservationPublication"] = () => undefined;
  let handleExtractModuleCanvasSessionDispose: VscodeExtractModuleCommandFeature["handleCanvasSessionDispose"] = () => undefined;
  let handleExtractModuleDocumentChange: VscodeExtractModuleCommandFeature["handleDocumentChange"] = () => undefined;
  let handleExtractModuleDocumentClose: VscodeExtractModuleCommandFeature["handleDocumentClose"] = () => undefined;
  let updateCoordinatePointCreationContext: () => void = () => undefined;
  const sourceAuthoringPositionFeature = registerVscodeSourceAuthoringPositionFeature({
    onDocumentInvalidated: (document) => {
      canvasFreePointAtPointerFeature?.handleSourceDocumentInvalidated(document);
      updateCoordinatePointCreationContext();
    },
    onSourceAuthoringPositionChanged: () => {
      updateCoordinatePointCreationContext();
    }
  });

  const coordinatePointConversionOutputChannelFor = (): vscode.OutputChannel => {
    if (coordinatePointConversionOutputChannel) return coordinatePointConversionOutputChannel;
    coordinatePointConversionOutputChannel = vscode.window.createOutputChannel("nuinuiCAD Coordinate Conversion");
    context.subscriptions.push(coordinatePointConversionOutputChannel);
    return coordinatePointConversionOutputChannel;
  };

  const staleCopyEvaluationIsCurrent = (session: DocumentSession, request: CanvasStaleCopyEvaluation): boolean =>
    sessions.get(session.documentUri, "canvas") === session &&
    session.staleCopyEvaluation === request &&
    surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, request.incarnationId) &&
    session.document.version === request.identity.documentVersion &&
    latestVscodeMultiDocumentGraphPublicationFor(session.documentUri) === request.publication &&
    request.continuity.isCurrent();

  const staleCopyEvaluationFor = (
    session: DocumentSession,
    message: Extract<VscodeToExtensionMessage, { type: "rustEvaluationRequest" }>
  ): CanvasStaleCopyEvaluation | null => {
    const identity = message.canvasStaleGraphIdentity;
    if (!identity || message.canvasGraphIdentity || legacyBenchmark || canvasOpenConfig ||
        identity.hostDocumentUri !== session.hostDocumentUri ||
        identity.documentVersion !== session.document.version ||
        sessions.get(session.documentUri, "canvas") !== session) return null;
    const { incarnationId } = identity;
    const continuity = activeVscodeMultiDocumentHost()?.staleCanvasReferenceContinuityFor(session.document);
    const publication = latestVscodeMultiDocumentGraphPublicationFor(session.documentUri);
    if (!surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, incarnationId) ||
        !continuity || publication?.status !== "current" ||
        publication.documentVersion !== identity.documentVersion || publication.hostDocumentUri !== identity.hostDocumentUri ||
        publication.graph.rootDocumentId !== identity.hostDocumentUri ||
        publication.graph.revision !== identity.currentGraphRevision ||
        publication.graph.rootSource.sourceRevision !== identity.currentSourceRevision) return null;
    const runtime = publication.canvasRuntime;
    const stale = runtime?.staleForCurrent;
    if (!runtime || !stale || stale.graphRevision !== identity.currentGraphRevision ||
        stale.sourceRevision !== identity.currentSourceRevision ||
        runtime.graphRevision !== identity.oldGraphRevision ||
        runtime.rootSourceRevision !== identity.oldSourceRevision) return null;
    const wire = referencePickEvaluationWire(message.input);
    if (wire === null || referencePickEvaluationWire(continuity.oldPrepared.input) !== wire) return null;
    return { identity, requestId: message.id, incarnationId, continuity, publication, delivered: false };
  };

  const handleRustEvaluationRequest = async (
    session: WebviewSession,
    message: Extract<VscodeToExtensionMessage, { type: "rustEvaluationRequest" }>
  ): Promise<void> => {
    const staleIdentity = message.canvasStaleGraphIdentity;
    const staleIncarnationId = staleIdentity?.incarnationId;
    if (staleIdentity && (typeof staleIncarnationId !== "string" || !staleIncarnationId ||
        !Number.isSafeInteger(message.id) || message.id <= 0)) return;
    // A replaced Webview cannot supersede the new sender's proof, even
    // when the same numeric request ID and publication are used.
    const senderRetired = () => session.surfaceKind === "canvas" && (
      sessions.get(session.documentUri, "canvas") !== session ||
      (typeof staleIncarnationId === "string" &&
        surfaceFeedbackDiagnostics.isRetiredIncarnation(session.surfaceFeedbackSession, staleIncarnationId))
    );
    if (senderRetired()) return;
    // The structured native request cannot be dispatched with a non-object
    // payload. Reject before either publication lane acquires state.
    if (typeof message.input !== "object" || message.input === null || Array.isArray(message.input)) {
      void session.panel.webview.postMessage({
        type: "rustEvaluationError", id: message.id, error: "Invalid native evaluation input",
        ...(staleIdentity ? { staleIncarnationId } : {})
      } satisfies ExtensionToVscodeMessage);
      return;
    }
    if(requestsHostOnlyLocalRangeGeneratedInput(message.input)){
      void session.panel.webview.postMessage({type:"rustEvaluationError",id:message.id,
        error:"Selected Source inspection is unavailable from a Webview"} satisfies ExtensionToVscodeMessage);
      return;
    }
    // Explicit selected Reveal uses an isolated native request, not the
    // ordinary Canvas evaluation/diagnostics/drag publication lane.
    if(requestsGeneratedOccurrenceInspection(message.input)){
      try{
        const payload=await requestCorrelatedNativeEvaluation(rustProcessOwner.get(),message.input);
        if(!senderRetired())void session.panel.webview.postMessage({type:"rustEvaluationResponse",id:message.id,payload} satisfies ExtensionToVscodeMessage);
      }catch(error){
        if(!senderRetired())void session.panel.webview.postMessage({type:"rustEvaluationError",id:message.id,error:error instanceof Error?error.message:String(error)} satisfies ExtensionToVscodeMessage);
      }
      return;
    }
    const confirmedStaleSender = session.surfaceKind === "canvas" && typeof staleIncarnationId === "string" &&
      surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, staleIncarnationId);
    if (confirmedStaleSender) {
      const last = session.lastStaleRustRequest;
      if (last?.incarnationId === staleIncarnationId && message.id <= last.id) return;
      session.lastStaleRustRequest = { incarnationId: staleIncarnationId, id: message.id };
    }
    const capture = session.surfaceKind === "canvas" ? session.canvasOpenCapture : undefined;
    const staleCopyRequest = confirmedStaleSender ? staleCopyEvaluationFor(session, message) : null;
    if (session.surfaceKind === "canvas" && (!staleIdentity || confirmedStaleSender)) {
      if (session.staleCopyEvaluation || staleCopyRequest) session.referenceCopy?.invalidate();
      session.staleCopyEvaluation = staleCopyRequest ?? undefined;
    }
    const identity = message.canvasStaleGraphIdentity ? undefined : message.canvasGraphIdentity;
    const graphPublication = session.surfaceKind === "canvas" && identity
      ? currentCanvasGraphRuntimePublicationFor(session.document) : null;
    const inputWire = graphPublication?.canvasRuntime ? referencePickEvaluationWire(message.input) : null;
    const graphRequest: CanvasGraphDiagnosticRequest | null = graphPublication?.canvasRuntime &&
      identity?.documentVersion === graphPublication.documentVersion &&
      identity.hostDocumentUri === graphPublication.hostDocumentUri &&
      identity.graphRevision === graphPublication.graph.revision &&
      identity.sourceRevision === graphPublication.graph.rootSource.sourceRevision &&
      inputWire !== null && referencePickEvaluationWire(graphPublication.canvasRuntime.preparedRustEvaluation.input) === inputWire
      ? { id: message.id, publication: graphPublication, resultFingerprint: null }
      : null;
    if (session.surfaceKind === "canvas" && graphRequest) {
      session.referenceCopy?.invalidate();
      session.graphDiagnosticRequest = graphRequest;
    }
    const localIdentity=message.canvasLocalDragIdentity;
    const localDragRequest=session.surfaceKind==="canvas"&&localIdentity&&!identity&&!staleIdentity&&
      localIdentity.documentVersion===session.document.version&&localIdentity.hostDocumentUri===session.hostDocumentUri&&
      typeof localIdentity.incarnationId==="string"&&Number.isSafeInteger(message.id)&&
      !surfaceFeedbackDiagnostics.isRetiredIncarnation(session.surfaceFeedbackSession,localIdentity.incarnationId)&&
      Array.isArray(localIdentity.statementIds)
      ?{id:message.id,identity:localIdentity,rawSource:session.document.getText(),input:message.input} satisfies DocumentSession["localDragEvaluation"]:undefined;
    if(session.surfaceKind==="canvas"&&!staleIdentity&&Number.isSafeInteger(message.id)&&message.id>0){
      const confirmed=surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession);
      if(!localIdentity||!confirmed||localIdentity.incarnationId===confirmed){
        // The ordinary transport serializes actual sends, but request IDs
        // are allocated at enqueue time (retained Source may send later).
        // Arrival of a new ordinary native request supersedes the receipt;
        // the identity of its async result, not numeric ID order, owns it.
        session.localDragEvaluation=localDragRequest;
      }
    }
    const nativeOwner = session.surfaceKind === "canvas" ? session : null;
    const nativeTimeline = nativeOwner ? nativeReleaseHostTimelines.get(nativeOwner) : undefined;
    // Association for imported roots is authoritative on this request. A
    // root-only request without that identity remains unclassified rather
    // than being attributed to a nearby graph or preview.
    const nativeRequest = nativeTimeline && graphRequest && identity &&
      nativeTimeline.beginRustRequest(message.id, identity.documentVersion, identity.graphRevision)
      ? nativeTimeline : undefined;
    const requestStartedAt = performance.now();
    const authority = capture ? activeVscodeMultiDocumentHost()?.canvasOpenMeasurementAuthorityFor(session.document) : null;
    const rustIdentity = {
      documentVersion: authority?.documentVersion ?? session.document.version,
      sourceRevision: authority?.sourceRevision ?? null,
      graphRevision: authority?.graphRevision ?? null,
      rustEvaluationRequestId: message.id
    };
    if (capture) {
      capture.rustRequests.set(message.id, { status: "pending", serviceMs: null });
      recordCanvasOpenHostPhase(session as DocumentSession, "rustRequestReceived", rustIdentity, requestStartedAt);
    }
    const reuseAttempt: {
      shared?: { owner: ReferencePickGraphEvaluationReuse; entry: ReturnType<ReferencePickGraphEvaluationReuse["request"]> };
      failed: boolean;
    } = { failed: false };
    try {
      const process = rustProcessOwner.get();
      const send = () => {
        nativeRequest?.rustSent(message.id);
        return process.request(message.input) as Promise<EvaluationPayload>;
      };
      const reusable = !legacyBenchmark && (!canvasOpenConfig||capture?.config.pairedSourceEdit===true) && session.surfaceKind === "canvas" && graphRequest && inputWire !== null &&
        isReusableReferencePickGraphPublication(graphRequest.publication) &&
        sessions.get(session.documentUri, "canvas") === session && vscode.workspace.textDocuments.includes(session.document)
        ? session.referencePickGraphReuse : undefined;
      const stillEligible = (): boolean => {
        const host = activeVscodeMultiDocumentHost();
        const state = host?.diagnosticsStateFor(session.document);
        return !reuseAttempt.failed && !terminatedRustProcesses.has(process) &&
          sessions.get(session.documentUri, "canvas") === session && vscode.workspace.textDocuments.includes(session.document) &&
          typeof host?.hasPendingSavedPickGraphObservation === "function" &&
          state?.status === "current" && state.owner === "multi-document" &&
          graphRequest?.publication === currentCanvasGraphRuntimePublicationFor(session.document, state) &&
          !host.hasPendingSavedPickGraphObservation(state.snapshot);
      };
      let ordinary: ReturnType<typeof send> | undefined;
      if (reusable && graphRequest && inputWire !== null) {
        const { publication } = graphRequest;
        const remember = (run: typeof send) => {
          reuseAttempt.shared = { owner: reusable, entry: reusable.request(publication, process, inputWire, run) };
        };
        if (reusable.wasIssued(publication) && stillEligible()) {
          remember(send);
        } else {
          const issue = reusable.pendingIssue(publication);
          if (issue) {
            // The renderer can respond before VS Code acknowledges delivery.
            // Run Canvas normally, and share this work only after delivery succeeds.
            const request = ordinary = send();
            void issue.then(accepted => {
              if (accepted && reusable.wasIssued(publication) && stillEligible()) remember(() => request);
            }).catch(() => undefined);
          } else {
            reusable.retire();
          }
        }
      }
      const payload = await (reuseAttempt.shared?.entry.payload ?? ordinary ?? send());
      if (senderRetired()) return;
      if(session.surfaceKind==="canvas"&&localDragRequest&&session.localDragEvaluation===localDragRequest&&
         session.document.version===localDragRequest.identity.documentVersion&&session.document.getText()===localDragRequest.rawSource)
        session.localDragEvaluation.payload=payload;
      if (nativeOwner && nativeRequest) {
        nativeRequest.rustFinished(message.id, false);
        publishNativeReleaseHostTimeline(nativeOwner, nativeRequest);
      }
      let retainedErrorGeometry: ReturnType<VscodeMultiDocumentHost["recordCanvasEvaluationShapes"]> | undefined;
      if (session.surfaceKind === "canvas" && graphRequest && session.graphDiagnosticRequest === graphRequest &&
        sessions.get(session.documentUri, "canvas") === session && isOpenDocument(session.document) &&
        graphRequest.publication === currentCanvasGraphRuntimePublicationFor(session.document)) {
        graphRequest.copyResult = { payload, process };
        graphRequest.resultFingerprint = JSON.stringify({
          errors: payload.errors,
          geometryValueErrors: payload.geometryValueErrors ?? []
        });
        retainedErrorGeometry = activeVscodeMultiDocumentHost()?.recordCanvasEvaluationShapes?.(
          session.document, graphRequest.publication.graph.revision, payload
        );
      }
      if (session.surfaceKind === "canvas" && staleCopyRequest && staleCopyEvaluationIsCurrent(session, staleCopyRequest) &&
          payload.errors.length === 0 && (payload.geometryValueErrors?.length ?? 0) === 0) {
        staleCopyRequest.result = evaluationPayloadToResult(payload);
      }
      const serviceCompletedAt = capture ? performance.now() : null;
      if (capture && serviceCompletedAt !== null) {
        capture.rustRequests.set(message.id, {
          status: "ready",
          serviceMs: monotonicDurationMs(requestStartedAt, serviceCompletedAt)
        });
        recordCanvasOpenHostPhase(session as DocumentSession, "rustServiceCompleted", rustIdentity, serviceCompletedAt);
      }
      const delivered = session.panel.webview.postMessage({
        type: "rustEvaluationResponse", id: message.id, payload,
        ...(staleIdentity ? { staleIncarnationId } : {}),
        ...(retainedErrorGeometry?.length ? { retainedErrorGeometry } : {})
      } satisfies ExtensionToVscodeMessage);
      if (session.surfaceKind === "canvas" && staleCopyRequest) {
        const canvas = session;
        void Promise.resolve(delivered).then(accepted => {
          if (staleCopyEvaluationIsCurrent(canvas, staleCopyRequest)) staleCopyRequest.delivered = accepted;
        }).catch(() => undefined);
      }
      if (capture) {
        const responseAt = performance.now();
        recordCanvasOpenHostPhase(session as DocumentSession, "rustResponseDispatched", rustIdentity, responseAt);
      }
    } catch (error) {
      if (nativeOwner && nativeRequest) {
        nativeRequest.rustFinished(message.id, true);
        publishNativeReleaseHostTimeline(nativeOwner, nativeRequest);
      }
      reuseAttempt.failed = true;
      const shared = reuseAttempt.shared;
      if (shared) shared.owner.retireIfCurrent(shared.entry);
      if (capture) capture.rustRequests.set(message.id, {
        status: "failed",
        serviceMs: Math.max(0, performance.now() - requestStartedAt)
      });
      if (senderRetired()) return;
      void session.panel.webview.postMessage({
        type: "rustEvaluationError",
        ...(staleIdentity ? { staleIncarnationId } : {}),
        id: message.id,
        error: error instanceof Error ? error.message : String(error)
      } satisfies ExtensionToVscodeMessage);
      if (capture) recordCanvasOpenHostPhase(session as DocumentSession, "rustEvaluationFailed", rustIdentity);
    }
  };

  const canvasRibbonPositions = (): VscodeCanvasRibbonPositions =>
    normalizeVscodeCanvasRibbonPositions(context.globalState.get<unknown>(CANVAS_RIBBON_POSITIONS_STATE_KEY));

  const broadcastCanvasRibbonPositions = (): void => {
    const positions = canvasRibbonPositions();
    typeScriptCanvas.broadcastRibbon();
    for (const session of sessions.valuesForSurface("canvas")) postCanvasRibbonPositions(session.panel, positions);
  };

  const commitCanvasRibbonPosition = async (ribbonId:string,x:number,y:number): Promise<void> => {
    if (!ribbonId || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const current = context.globalState.get<unknown>(CANVAS_RIBBON_POSITIONS_STATE_KEY);
    const patched = patchVscodeCanvasRibbonPosition(current,ribbonId,{x,y});
    if (!patched) return;
    await context.globalState.update(CANVAS_RIBBON_POSITIONS_STATE_KEY, patched);
    broadcastCanvasRibbonPositions();
  };

  const broadcastCanvasGridConfiguration = (): void => {
    const settings = normalizedCanvasGridConfiguration();
    typeScriptCanvas.broadcastGrid(settings);
    for (const session of sessions.valuesForSurface("canvas")) postCanvasGridConfiguration(session.panel, settings);
  };



  const activeCanvasTabContextAvailable = (): boolean =>
    isNuiCanvasTab(activeEditorTabInput()) && sessions.valuesForSurface("canvas").some((session) =>
      sessions.get(session.documentUri, "canvas") === session && session.panel.visible && canvasTabForDocument(activeEditorTabInput(), session.document)
    );

  const canvasMissingDefinitionFor = (session: DocumentSession) => {
    const offer = canvasMissingDefinitionOffers.get(session);
    const display = offer?.display;
    const publication = latestVscodeMultiDocumentGraphPublicationFor(session.documentUri);
    if (!offer || !display || !session.panel.visible || !session.panel.active ||
        canvasSessionForCommand() !== session || canvasRefusalEditableSessions.has(session) ||
        canvasCommitsInFlight.has(session) || !isOpenDocument(session.document) ||
        session.document.version !== offer.documentVersion ||
        session.authoritativeDocumentVersion !== offer.documentVersion ||
        !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, offer.incarnationId) ||
        display.hostDocumentUri !== session.hostDocumentUri || publication?.status !== "current" ||
        publication.graph.valid || publication.documentVersion !== offer.documentVersion ||
        publication.hostDocumentUri !== display.hostDocumentUri || publication.graph.revision !== display.graphRevision ||
        publication.graph.rootSource.sourceRevision !== display.sourceRevision) return null;
    const host = activeVscodeMultiDocumentHost();
    if (!host?.hasCanvasMissingDefinition(session.document, display)) return null;
    return { offer, display, publication, host };
  };
  const canvasEmptyCopyGateFor = (session: DocumentSession): number | undefined => {
    const offer = canvasEmptyCopyOffers.get(session);
    const display = offer?.display;
    const publication = latestVscodeMultiDocumentGraphPublicationFor(session.documentUri);
    return offer && display && vscode.window.state.focused && session.panel.active && session.panel.visible &&
      !canvasCommitsInFlight.has(session) && !canvasRefusalEditableSessions.has(session) && isOpenDocument(session.document) &&
      session.authoritativeDocumentVersion === offer.documentVersion && session.document.version === offer.documentVersion &&
      surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, offer.incarnationId) &&
      display.hostDocumentUri === session.hostDocumentUri &&
      publication?.status === "current" && publication.graph.valid &&
      publication.documentVersion === offer.documentVersion && publication.hostDocumentUri === display.hostDocumentUri &&
      publication.graph.revision === display.graphRevision && publication.graph.rootSource.sourceRevision === display.sourceRevision
        ? offer.gate : undefined;
  };

  const definitionSelectionRefusal = (session: DocumentSession, multiple: boolean) => {
    const publication = latestVscodeMultiDocumentGraphPublicationFor(session.documentUri);
    const snapshot = ordinaryDefinitionObservation(session);
    const selection = snapshot?.nativeSelection;
    if (benchmarkConfig || !vscode.window.state.focused || !session.panel.active || !session.panel.visible ||
        canvasRefusalEditableSessions.has(session) || canvasCommitsInFlight.has(session) || !isOpenDocument(session.document) || session.authoritativeDocumentVersion !== session.document.version ||
        !surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession) ||
        publication?.status !== "current" || !publication.graph.valid ||
        publication.documentVersion !== session.document.version || publication.hostDocumentUri !== session.hostDocumentUri ||
        !snapshot?.isCurrent || snapshot.isStale || snapshot.previewActive ||
        snapshot.documentVersion !== session.document.version || snapshot.selectionSubject.kind !== "elements" || !selection) return undefined;
    if (multiple) {
      if (selection.count <= 1) return undefined;
      return { gate: selection.generation, publication, snapshot };
    }
    const gate = canvasEmptyCopyGateFor(session);
    if (selection.count !== 0 || snapshot.selectedElementIds.length !== 0 || gate === undefined) return undefined;
    return { gate, publication, snapshot };
  };

  const isDefinitionSelectionRefusal = (reason: CanvasRefusalReason) =>
    reason === "no-definition-selection" || reason === "multi-definition-selection";

  const canvasRefusalGateFor = (session: DocumentSession, reason: CanvasRefusalReason): number | undefined => {
    if (reason === "private-module") return session.referenceCopy?.privateRefusalGeneration();
    if (reason === "missing-dependency") return canvasMissingDefinitionFor(session)?.offer.gate;
    if (isDefinitionSelectionRefusal(reason)) return definitionSelectionRefusal(session, reason === "multi-definition-selection")?.gate;
    if (reason === "no-copy-selection") return canvasEmptyCopyGateFor(session);
    if (reason === "multi-copy-selection") {
      const snapshot = ordinaryDefinitionObservation(session);
      const selection = snapshot?.nativeSelection;
      return snapshot?.documentVersion === session.document.version && snapshot.isCurrent && !snapshot.isStale &&
        selection && selection.count > 1 ? selection.generation : undefined;
    }
    const watch = canvasOverlapWatchBySession.get(session);
    return watch?.active && watch.documentVersion === session.document.version &&
      surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, watch.incarnationId)
      ? watch.menuToken : undefined;
  };

  const requestCanvasRefusal = (session: DocumentSession, operation: CanvasRefusalOperation, reason: CanvasRefusalReason): boolean => {
    const gate = canvasRefusalGateFor(session, reason);
    const incarnationId = surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession);
    const documentVersion = session.document.version;
    if (gate === undefined || !incarnationId || !session.panel.active || !session.panel.visible ||
        canvasRefusalEditableSessions.has(session) || !isOpenDocument(session.document) || canvasCommitsInFlight.has(session) || session.authoritativeDocumentVersion !== documentVersion) return false;
    const requests = canvasRefusalRequests.get(session) ?? new Map<number, CanvasRefusalRequest>();
    canvasRefusalRequests.set(session, requests);
    for (const [id, request] of requests) {
      if (request.documentVersion !== documentVersion || request.incarnationId !== incarnationId ||
          canvasRefusalGateFor(session, request.reason) !== request.gate) requests.delete(id);
    }
    if (requests.size >= 32) return true;
    const requestId = nextCanvasRefusalRequest++;
    const definition = isDefinitionSelectionRefusal(reason);
    const mustProveFocus = definition || reason === "no-copy-selection" || reason === "multi-copy-selection";
    const focus = mustProveFocus ? generatedDefinitionFocusFor(session.panel) : undefined;
    if (mustProveFocus && (!focus || operation !== (definition ? "source-definition" : "copy"))) return false;
    const request: CanvasRefusalRequest = { reason, operation, gate, documentVersion, incarnationId, ...(focus ? { focus } : {}) };
    let definitionFrame: Extract<ExtensionToVscodeMessage, { type: "canvasOperationRefusalCheck" }>["definitionFrame"];
    if (definition) {
      const multiple = reason === "multi-definition-selection";
      const first = definitionSelectionRefusal(session, multiple);
      if (!first) return false;
      definitionFrame = {
        graphRevision: first.publication.graph.revision,
        sourceRevision: first.publication.graph.rootSource.sourceRevision,
        compiledDocumentRevision: first.snapshot.compiledDocumentRevision,
        evaluationRevision: first.snapshot.evaluationRevision,
        evaluationRequestRevision: first.snapshot.evaluationRequestRevision
      };
      request.definitionProof = () => {
        const now = definitionSelectionRefusal(session, multiple);
        return !!now && now.gate === first.gate && now.publication.graph === first.publication.graph &&
          now.snapshot.compiledDocumentRevision === first.snapshot.compiledDocumentRevision &&
          now.snapshot.evaluationRevision === first.snapshot.evaluationRevision &&
          now.snapshot.evaluationRequestRevision === first.snapshot.evaluationRequestRevision &&
          now.snapshot.nativeSelection?.generation === first.snapshot.nativeSelection?.generation;
      };
    }
    requests.set(requestId, request);
    const send = () => void Promise.resolve(session.panel.webview.postMessage({
      type: "canvasOperationRefusalCheck", requestId, reason, operation, gate, documentVersion, incarnationId,
      ...(definitionFrame ? { definitionFrame } : {})
    } satisfies ExtensionToVscodeMessage)).then(delivered => {
      if (!delivered) requests.delete(requestId);
    }, () => requests.delete(requestId));
    if (reason === "missing-dependency") {
      const authority = canvasMissingDefinitionFor(session);
      const focus = generatedDefinitionFocusFor(session.panel);
      const proof = authority?.host.captureCanvasMissingDefinition(session.document, authority.display);
      if (!authority || !proof || !focus || authority.offer.gate !== gate) {
        requests.delete(requestId);
        return true;
      }
      request.focus = focus;
      const isCurrent = () => focus.observe() && activeVscodeMultiDocumentHost() === authority.host &&
        latestVscodeMultiDocumentGraphPublicationFor(session.documentUri) === authority.publication &&
        canvasMissingDefinitionOffers.get(session) === authority.offer && proof.isCurrent();
      request.missingProof = { isCurrent, confirmMissing: proof.confirmMissing };
    }
    send();
    return true;
  };

  const updateCanvasEmptyCopyContext = (): void => {
    const session = canvasSessionForCommand();
    void vscode.commands.executeCommand("setContext", "nuinuiCAD.canvasCanExplainEmptyCopy",
      Boolean(session && canvasEmptyCopyGateFor(session) !== undefined));
    void vscode.commands.executeCommand("setContext", "nuinuiCAD.canvasCanExplainEmptyDefinition",
      Boolean(session && definitionSelectionRefusal(session, false)));
    void vscode.commands.executeCommand("setContext", "nuinuiCAD.canvasCanExplainMultiDefinition",
      Boolean(session && definitionSelectionRefusal(session, true)));
  };

  const updateCanvasReferenceCopyContext = (): void => {
    const session = canvasSessionForCommand();
    void vscode.commands.executeCommand(
      "setContext", "nuinuiCAD.canvasCanCopyReference",
      session?.referenceCopy?.availableGeneration() !== undefined
    );
    void vscode.commands.executeCommand(
      "setContext", "nuinuiCAD.canvasCanExplainOverlap",
      Boolean(session && canvasRefusalGateFor(session, "overlap") !== undefined)
    );
    void vscode.commands.executeCommand(
      "setContext", "nuinuiCAD.canvasCanExplainPrivateCopy",
      Boolean(session && canvasRefusalGateFor(session, "private-module") !== undefined)
    );
    void vscode.commands.executeCommand("setContext", "nuinuiCAD.canvasCanExplainMultiCopy",
      Boolean(session && canvasRefusalGateFor(session, "multi-copy-selection") !== undefined));
    updateCanvasEmptyCopyContext();
  };

  let emptyCopyWindowFocused = vscode.window.state.focused;
  const emptyCopyWindowFocusListener = vscode.window.onDidChangeWindowState(({ focused }) => {
    if (!focused) {
      pendingDefinitionShortcut = null;
      for (const watch of hiddenDragObservers) watch.retire();
    }
    if (focused === emptyCopyWindowFocused) return;
    emptyCopyWindowFocused = focused;
    if (!focused) {
      for (const session of sessions.valuesForSurface("canvas")) {
        const requests = canvasRefusalRequests.get(session);
        for (const [id, request] of requests ?? []) {
          if (request.reason === "no-copy-selection" || request.reason === "multi-copy-selection" ||
              isDefinitionSelectionRefusal(request.reason)) requests?.delete(id);
        }
      }
    }
    updateCanvasEmptyCopyContext();
  });

  let missingDefinitionContext: boolean | undefined;
  let missingDefinitionContextWrite = Promise.resolve();
  const updateCanvasMissingDefinitionContext = (): void => {
    const session = canvasSessionForCommand();
    const available = Boolean(session && canvasMissingDefinitionFor(session));
    if (available && session) canvasMissingDefinitionOfferedVersion.set(session, session.document.version);
    if (missingDefinitionContext === available) return;
    missingDefinitionContext = available;
    // Native context writes control availability only, never invocation routing.
    missingDefinitionContextWrite = missingDefinitionContextWrite.then(async () => {
      await vscode.commands.executeCommand("setContext", "nuinuiCAD.canvasCanExplainMissingDefinition", available);
    }).catch(() => undefined);
  };

  const updateActiveCanvasTabContext = (): void => {
    updateNativeEditFenceContext();
    updateCanvasReferenceCopyContext();
    updateCanvasMissingDefinitionContext();
    updateGeneratedSelectionContext();
    void vscode.commands.executeCommand(
      "setContext",
      activeCanvasTabContextKey,
      activeCanvasTabContextAvailable()
    );
  };

  const canvasSessionForCommand = (): DocumentSession | null => {
    if (!isNuiCanvasTab(activeEditorTabInput())) return null;
    const activeSession = sessions.valuesForSurface("canvas").find((candidate) => candidate.panel.active && canvasTabForDocument(activeEditorTabInput(), candidate.document));
    if (activeSession) {
      lastActiveCanvasSession = activeSession;
      return activeSession;
    }
    const remembered = lastActiveCanvasSession;
    return remembered && sessions.get(remembered.documentUri, "canvas") === remembered && remembered.panel.visible &&
      canvasTabForDocument(activeEditorTabInput(), remembered.document) ? remembered
      : null;
  };

  const updateCanvasGridSetting = async (
    setting: CanvasGridSettingKey,
    value: boolean | number
  ): Promise<void> => {
    const configuration = canvasConfiguration();
    if (!configuration) return;
    await configuration.update(
      setting,
      value,
      canvasGridConfigurationTargetFor(configuration.inspect(setting))
    );
  };

  const gridSession = () => canvasSessionForCommand() ?? typeScriptCanvas.activeCanvas();
  const toggleCanvasGridSnap = async (): Promise<void> => {
    if (!gridSession()) return;
    const configuration = canvasConfiguration();
    if (!configuration) return;
    const snapEnabled = normalizeCanvasGridSettings({
      snapEnabled: configuration.get<unknown>(CANVAS_GRID_SNAP_ENABLED_SETTING)
    }).snapEnabled;
    await updateCanvasGridSetting(CANVAS_GRID_SNAP_ENABLED_SETTING, !snapEnabled);
  };

  const canvasSessionForFreePointCommand = (context?: unknown): DocumentSession | null => {
    const activeSession = canvasSessionForCommand();
    if (activeSession || !isVscodeCanvasBlankContext(context)) return activeSession;
    const remembered = lastActiveCanvasSession;
    return remembered && sessions.get(remembered.documentUri, "canvas") === remembered && remembered.panel.visible
      ? remembered
      : null;
  };

  updateCoordinatePointCreationContext = (): void => {
    const activeSession = isNuiCanvasTab(activeEditorTabInput())
      ? sessions.valuesForSurface("canvas").find((candidate) => candidate.panel.active && canvasTabForDocument(activeEditorTabInput(), candidate.document)) ?? null
      : null;
    const active = activeSession !== null && coordinatePointCreationModeRuns.has(activeSession);
    const available = activeSession !== null &&
      sessions.get(activeSession.documentUri, "canvas") === activeSession &&
      isOpenDocument(activeSession.document) &&
      activeSession.webviewReady &&
      !canvasCommitsInFlight.has(activeSession) &&
      activeSession.authoritativeDocumentVersion === activeSession.document.version;
    void vscode.commands.executeCommand("setContext", canvasCoordinatePointCreationContextKey, active);
    void vscode.commands.executeCommand("setContext", canvasCoordinatePointCreationAvailabilityContextKey, available);
  };

  const activeCanvasSessionForOpenCommand = (): DocumentSession | null => {
    if (!isNuiCanvasTab(activeEditorTabInput())) return null;
    return sessions.valuesForSurface("canvas").find((candidate) => candidate.panel.active && canvasTabForDocument(activeEditorTabInput(), candidate.document)) ?? null;
  };

  const normalizedPositionAt = (source: string, offset: number): vscode.Position => {
    const clamped = Math.max(0, Math.min(offset, source.length));
    let line = 0;
    let lineStart = 0;
    for (let index = 0; index < clamped; index += 1) {
      if (source[index] === "\n") {
        line += 1;
        lineStart = index + 1;
      }
    }
    return new vscode.Position(line, clamped - lineStart);
  };

  const normalizedRangeFor = (
    source: string,
    range: { from: number; to: number }
  ): vscode.Range => new vscode.Range(
    normalizedPositionAt(source, range.from),
    normalizedPositionAt(source, range.to)
  );

  const normalizedRangeIsSafe = (
    document: vscode.TextDocument,
    range: NormalizedSourceRange
  ): boolean => {
    const normalizedSource = normalizedSourceFor(document.getText());
    return Number.isInteger(range.from) &&
      Number.isInteger(range.to) &&
      range.from >= 0 &&
      range.to > range.from &&
      range.to <= normalizedSource.length;
  };

  const canvasImageRuntime = createNuiRuntimeEvaluationService({
    rustProcessOwner,
    isDocumentCurrent: (uri, version) => vscode.workspace.textDocuments.some((document) =>
      documentKey(document) === uri && document.version === version
    )
  });
  context.subscriptions.push({ dispose: () => canvasImageRuntime.dispose() });
  const outputPreviewExportValidity = createOutputPreviewExportValidity({
    documentKey,
    canonicalDocumentUri: document => String(canonicalVscodeDocumentId(document.uri)),
    isOpenDocument: document => vscode.workspace.textDocuments.includes(document),
    analysisFor: document => languageAnalysisSessionFor(document),
    graphHost: activeVscodeMultiDocumentHost,
    runtime: canvasImageRuntime,
    rustTransport: input => rustProcessOwner.get().request(input) as Promise<EvaluationPayload>
  });

  const sewingHost: SewingHost = {
    activeEditor: activeNuiTextEditorForCommand,
    analysisFor: document => languageAnalysisSessionFor(document),
    graphHost: activeVscodeMultiDocumentHost,
    rust: input => rustProcessOwner.get().request(input) as Promise<EvaluationPayload>
  };
  let seamSequence = 0;
  const seamLengths = registerSeamLengths(sewingHost, {
    open: async document => Boolean(await createCanvasPanel(document, true)),
    show(document, graph, traces, fit) {
      const session = sessions.get(documentKey(document), "canvas");
      if (!session || session.document !== document) return "closed";
      const post = (display: import("../../src/vscode/protocol").SewingHighlight | null) =>
        void session.panel.webview.postMessage({ type: "canvasSeamHighlight", sequence: ++seamSequence, display } satisfies ExtensionToVscodeMessage);
      if (!traces) { post(null); return "off"; }
      const proof = session.canvasLayerViewProof;
      if (!session.panel.visible) return "closed";
      if (!proof || !isOpenDocument(document) || proof.frame.documentVersion !== document.version ||
          session.authoritativeDocumentVersion !== document.version || session.compilerFailureDocumentVersion === document.version ||
          surfaceFeedbackDiagnostics.currentCanvasUpdate(session.surfaceFeedbackSession) ||
          !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, proof.incarnationId) ||
          !canvasLayerViewAuthorityIsCurrent(session, proof.frame) ||
          graph && (proof.frame.graphIdentity?.graphRevision !== graph.graphRevision ||
            proof.frame.graphIdentity.sourceRevision !== graph.graph.rootSource.sourceRevision)) return "pending";
      post({ hostDocumentUri: session.hostDocumentUri, incarnationId: proof.incarnationId, frame: proof.frame, traces, fit: !!fit });
      return "shown";
    }
  });
  context.subscriptions.push(registerSewingExport(sewingHost), seamLengths);

  const outputPreviewFeature = registerOutputPreviewFeature({
    registry: {
      get: (documentUri) => sessions.get(documentUri, "outputPreview"),
      set: (session) => sessions.set(session),
      delete: (documentUri) => sessions.delete(documentUri, "outputPreview"),
      values: () => sessions.valuesForSurface("outputPreview"),
      replayGraph: (session) => sessions.replayLatestMultiDocumentGraphPublication(session)
    },
    extensionUri: context.extensionUri,
    webviewHtml: (panel) => webviewHtml(panel, context, "outputPreview"),
    postAuthoritativeDocument: (panel, document) => {
      const failure = compilerFailuresByDocument.get(document);
      if (failure?.documentVersion === document.version) {
        const session = sessions.forDocument(documentKey(document)).find((candidate) =>
          candidate.surfaceKind === "outputPreview" && candidate.panel === panel
        );
        if (session?.surfaceKind === "outputPreview") {
          session.authoritativeDocumentVersion = null;
          session.compilerFailureDocumentVersion = document.version;
          session.compilerFailureMessage = failure.message;
          session.graphRequired = true;
          session.graphContext = null;
          session.exportAvailability = null;
          outputPreviewFeature.refreshExportState(session);
          session.pendingReveal = null;
          session.inFlightRevealRequestId = null;
          session.latestRevealRequestId = null;
          if (session.surfaceFeedbackSession) surfaceFeedbackDiagnostics.markUnavailable(
            session.surfaceFeedbackSession,
            document.version,
            { id: "output-preview-unavailable", severity: "error", message: `Output Preview is unavailable because ${failure.message}` }
          );
        }
        const incarnationId = session?.surfaceFeedbackSession
          ? surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession)
          : null;
        if (incarnationId) void panel.webview.postMessage({
          type: "surfaceCompilerFailure",
          incarnationId,
          surface: "outputPreview",
          documentUri: String(canonicalVscodeDocumentId(document.uri)),
          documentVersion: document.version,
          message: failure.message
        } satisfies ExtensionToVscodeMessage);
      }
      postAuthoritativeDocument(panel, document);
    },
    postDocumentText: (panel, sourceText, documentVersion, reason) => {
      const document = vscode.workspace.textDocuments.find((candidate) =>
        sessions.forDocument(documentKey(candidate)).some((session) =>
          session.surfaceKind === "outputPreview" && session.panel === panel
        ) && candidate.version === documentVersion
      );
      const failure = document ? compilerFailuresByDocument.get(document) : undefined;
      if (document && failure?.documentVersion === documentVersion) {
        const outputSession = sessions.forDocument(documentKey(document)).find((candidate) =>
          candidate.surfaceKind === "outputPreview" && candidate.panel === panel
        );
        const incarnationId = outputSession?.surfaceFeedbackSession
          ? surfaceFeedbackDiagnostics.confirmedIncarnationId(outputSession.surfaceFeedbackSession)
          : null;
        if (incarnationId) void panel.webview.postMessage({
          type: "surfaceCompilerFailure",
          incarnationId,
          surface: "outputPreview",
          documentUri: String(canonicalVscodeDocumentId(document.uri)),
          documentVersion,
          message: failure.message
        } satisfies ExtensionToVscodeMessage);
      }
      postDocumentText(panel, sourceText, documentVersion, reason);
    },
    documentChangeReasonFor,
    documentKey,
    canonicalDocumentUri: (document) => String(canonicalVscodeDocumentId(document.uri)),
    graphSnapshotFor: outputPreviewGraphSnapshotFor,
    revalidateGraphAuthority: revalidateOutputPreviewGraphAuthority,
    exportValidity: outputPreviewExportValidity,
    printCalibrationProfiles: createPrintCalibrationProfiles(context.globalState),
    readPrintCalibrationSource: () => readBundledPrintCalibrationSource(context.extensionPath),
    sameDocument,
    isOpenDocument,
    visibleEditorFor,
    isNormalizedRangeSafe: normalizedRangeIsSafe,
    requestRustEvaluation: (input) => rustProcessOwner.get().request(input) as Promise<EvaluationPayload>,
    exportOutput: async (request) => {
      await rustProcessOwner.get().exportOutput(request);
    },
    activeNuiTextEditorForCommand,
    outputPreviewRevealSourceTargetForEditor: (editor) => {
      if (compilerFailuresByDocument.get(editor.document)?.documentVersion === editor.document.version) {
        return { status: "failed", reason: "analysis-unavailable" };
      }
      return outputPreviewRevealSourceTargetForEditor(editor, languageAnalysisSessionFor(editor.document));
    },
    activeCanvasDocumentForOpenCommand: () => activeCanvasSessionForOpenCommand()?.document ?? null,
    isOutputPreviewTabActive: () => isNuiOutputPreviewTab(activeEditorTabInput()),
    attachWebviewEditableFocus: webviewEditableFocusContext?.attach,
    surfaceFeedbackDiagnostics
  });

  const activeOutputPreviewSessionForOpenCommand = (): OutputPreviewSession | null =>
    outputPreviewFeature.activeSessionForOpenCommand();

  const sourceIdentityKeyFor = (source: DocumentSourceIdentity): string => source.kind === "root-current"
    ? JSON.stringify([source.kind, String(source.documentId), source.sourceRevision])
    : JSON.stringify([source.kind, String(source.documentId), String(source.savedSourceFingerprint)]);

  const sourceSnapshotFor = (
    snapshot: VscodeMultiDocumentDiagnosticSnapshot,
    location: DocumentQualifiedSourceLocation
  ): MultiDocumentSourceSnapshot | null => {
    const source = snapshot.graph.nodes.get(location.source.documentId)?.artifact.source;
    return source && sourceIdentityKeyFor(source) === sourceIdentityKeyFor(location.source) ? source : null;
  };

  const targetDocumentFor = (documentId: string): vscode.TextDocument | undefined =>
    vscode.workspace.textDocuments.find((candidate) => documentKey(candidate) === documentId);

  const currentDiagnosticSourceFor = (
    snapshot: VscodeMultiDocumentDiagnosticSnapshot,
    source: MultiDocumentSourceSnapshot,
    document: vscode.TextDocument | undefined
  ): boolean => {
    if (document && normalizedSourceFor(document.getText()) !== source.normalizedSource) return false;
    if (document && source.kind === "dependency-saved" && document.isDirty) return false;
    if (document && source.kind === "root-current" && document.version !== snapshot.documentVersion) return false;
    return true;
  };

  const surfaceProjectionForRange = (
    source: MultiDocumentSourceSnapshot,
    range: NormalizedSourceRange,
    snapshot: VscodeMultiDocumentDiagnosticSnapshot,
    documentId: string
  ): SurfaceFeedbackSourceProjection => {
    const sourceLocation = qualifySourceLocation(sourceIdentityOf(source), range);
    const currentSource = sourceSnapshotFor(snapshot, sourceLocation);
    const targetDocument = targetDocumentFor(documentId);
    if (!currentSource || !currentDiagnosticSourceFor(snapshot, currentSource, targetDocument)) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.canvasSourceIdentityStale" };
    }
    if (range.from < 0 || range.to <= range.from || range.to > currentSource.normalizedSource.length ||
        !Number.isInteger(range.from) || !Number.isInteger(range.to)) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.canvasInvalidSourceRange" };
    }
    return {
      kind: "source",
      uri: targetDocument?.uri.toString() ?? documentId,
      range: normalizedRangeFor(currentSource.normalizedSource, range)
    };
  };

  const currentMultiDocumentSnapshotFor = (
    document: vscode.TextDocument
  ): VscodeMultiDocumentDiagnosticSnapshot | null => {
    const state = activeVscodeMultiDocumentHost()?.diagnosticsStateFor(document);
    return state?.status === "current" && state.owner === "multi-document" &&
      state.documentVersion === document.version && state.snapshot.documentVersion === document.version
      ? state.snapshot
      : null;
  };

  function currentOutputSourceDiagnosticsFor(document: vscode.TextDocument): readonly {
    documentUri: string;
    diagnostic: unknown;
  }[] {
    const documentId = canonicalVscodeDocumentId(document.uri);
    const documentUri = String(documentId);
    const analysis = openDocumentAnalysis.peek(document);
    const local = analysis?.getSource() === document.getText()
      ? [
          ...analysis.getDiagnostics(),
          ...(analysis.runtimeDiagnosticsSnapshotFor(document.version, runtimeDiagnosticGraphIdentityFor(document))?.diagnostics ?? [])
        ]
      : [];
    const graph = currentMultiDocumentSnapshotFor(document);
    return [
      ...local.map((diagnostic) => ({ documentUri, diagnostic })),
      ...(graph?.diagnostics ?? [])
        .filter((diagnostic) => diagnostic.location.source.kind === "root-current" &&
          String(diagnostic.location.source.documentId) === documentUri)
        .map((diagnostic) => ({ documentUri, diagnostic })),
      ...(graph?.graph.diagnostics ?? [])
        .filter((diagnostic) => diagnostic.location.source.kind === "root-current" &&
          String(diagnostic.location.source.documentId) === documentUri)
        .map((diagnostic) => ({ documentUri, diagnostic })),
      ...(graph?.graph.nodes.get(documentId)?.sourceDiagnostics ?? [])
        .map((diagnostic) => ({ documentUri, diagnostic })),
      ...(graph?.compiled?.diagnostics ?? []).map((diagnostic) => ({ documentUri, diagnostic })),
      ...(graph?.compiled?.bindingIssueDiagnostics ?? []).map((diagnostic) => ({ documentUri, diagnostic }))
    ];
  }

  const currentSourceDiagnosticSpanFor = (
    value: unknown,
    document: vscode.TextDocument,
    currentSourceRevision?: number
  ): {
    sourceRevision: number;
    from: number;
    to: number;
  } | null => {
    if (!value || typeof value !== "object") return null;
    const diagnostic = value as Record<string, unknown>;
    const physicalSpan = diagnostic.physicalSpan;
    if (physicalSpan && typeof physicalSpan === "object") {
      const span = physicalSpan as { sourceRevision?: unknown; segments?: unknown };
      const segment = Array.isArray(span.segments) && span.segments.length === 1
        ? span.segments[0] as { from?: unknown; to?: unknown }
        : undefined;
      if (Number.isSafeInteger(span.sourceRevision) && segment &&
          Number.isSafeInteger(segment.from) && Number.isSafeInteger(segment.to) &&
          Number(segment.to) > Number(segment.from)) {
        return { sourceRevision: Number(span.sourceRevision), from: Number(segment.from), to: Number(segment.to) };
      }
    }
    const location = diagnostic.location;
    if (location && typeof location === "object") {
      const sourceLocation = (location as Record<string, unknown>).source;
      const range = (location as Record<string, unknown>).range;
      if (!sourceLocation || typeof sourceLocation !== "object" || !range || typeof range !== "object") return null;
      const source = sourceLocation as { kind?: unknown; sourceRevision?: unknown };
      const physicalRange = range as { from?: unknown; to?: unknown };
      if (source.kind !== "root-current" || !Number.isSafeInteger(source.sourceRevision) ||
          !Number.isSafeInteger(physicalRange.from) || !Number.isSafeInteger(physicalRange.to) ||
          Number(physicalRange.to) <= Number(physicalRange.from)) return null;
      return {
        sourceRevision: Number(source.sourceRevision),
        from: Number(physicalRange.from),
        to: Number(physicalRange.to)
      };
    }
    const range = diagnostic.range;
    if (!range || typeof range !== "object" || currentSourceRevision === undefined ||
        !Number.isSafeInteger(currentSourceRevision)) return null;
    const positions = range as {
      start?: { line?: unknown; character?: unknown };
      end?: { line?: unknown; character?: unknown };
    };
    if (!positions.start || !positions.end ||
        !Number.isSafeInteger(positions.start.line) || !Number.isSafeInteger(positions.start.character) ||
        !Number.isSafeInteger(positions.end.line) || !Number.isSafeInteger(positions.end.character)) return null;
    const normalizedSource = normalizedSourceFor(document.getText());
    const from = normalizedOffsetAt(normalizedSource, new vscode.Position(
      Number(positions.start.line), Number(positions.start.character)
    ));
    const to = normalizedOffsetAt(normalizedSource, new vscode.Position(
      Number(positions.end.line), Number(positions.end.character)
    ));
    if (to <= from) return null;
    return { sourceRevision: currentSourceRevision, from, to };
  };

  const surfaceFeedbackSourceProjectionFor = (
    surfaceFeedbackSession: SurfaceFeedbackSession,
    publication: VscodeSurfaceDiagnosticsPublication | null,
    diagnostic: VscodeSurfaceFeedbackDiagnostic
  ): SurfaceFeedbackSourceProjection => {
    const document = vscode.workspace.textDocuments.find((candidate) =>
      documentKey(candidate) === surfaceFeedbackSession.documentUri
    );
    if (!document || !isOpenDocument(document)) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.documentNotOpen" };
    }
    if (!publication || publication.surface !== surfaceFeedbackSession.surface ||
        publication.documentVersion !== document.version) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.olderDocumentVersion" };
    }

    if (surfaceFeedbackSession.surface === "canvas") {
      if (!diagnostic.elementId) {
        return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.canvasNoElementId" };
      }
      const canvasSession = sessions.get(surfaceFeedbackSession.documentUri, "canvas");
      if (!canvasSession || canvasSession.surfaceFeedbackSession !== surfaceFeedbackSession ||
          canvasSession.authoritativeDocumentVersion !== document.version) {
        return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.canvasVersionUnconfirmed" };
      }
      const analysis = openDocumentAnalysis.peek(document);
      const canonicalRuntime = analysis?.runtimeDiagnosticsSnapshotFor(
        document.version, runtimeDiagnosticGraphIdentityFor(document)
      );
      if (analysis?.getSource() === document.getText() && canonicalRuntime?.diagnostics.some(existing =>
        existing.elementId === diagnostic.elementId && existing.severity === diagnostic.severity &&
        existing.message === diagnostic.message
      )) return { kind: "represented" };
      const graphIdentity = publication.graphIdentity;
      if (!graphIdentity) {
        return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.canvasGraphIdentityMissing" };
      }
      const snapshot = currentMultiDocumentSnapshotFor(document);
      if (!snapshot || graphIdentity.hostDocumentUri !== canvasSession.hostDocumentUri ||
          graphIdentity.hostDocumentUri !== String(snapshot.graph.rootDocumentId) ||
          graphIdentity.graphRevision !== snapshot.graphRevision ||
          graphIdentity.sourceRevision !== snapshot.graph.rootSource.sourceRevision) {
        return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.canvasGraphStale" };
      }
      const compiled = snapshot.compiled;
      if (!compiled?.statementMap || compiled.spans.sourceMap.source !== snapshot.graph.rootSource.normalizedSource ||
          compiled.spans.sourceMap.sourceRevision !== snapshot.graph.rootSource.sourceRevision) {
        return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.canvasSourceMapUnavailable" };
      }
      const owner = sourceOwnerForRuntimeElementId({
        statementMap: compiled.statementMap,
        statements: compiled.statements,
        moduleMaterialization: compiled.moduleMaterialization,
        moduleRuntimeContext: compiled.moduleRuntimeContext
      }, diagnostic.elementId);
      if (!owner) {
        return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.canvasElementOwnerMissing" };
      }
      let sourceLocation = owner.sourceLocation;
      if (!sourceLocation) {
        const statement = compiled.statements[owner.sourceStatementIndex];
        if (!statement || statement.sourceRevision !== compiled.statementMap.sourceRevision ||
            statement.sourceRevision !== snapshot.graph.rootSource.sourceRevision) {
          return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.canvasElementStatementStale" };
        }
        sourceLocation = qualifySourceLocation(
          sourceIdentityOf(snapshot.graph.rootSource),
          statement.documentRange
        );
      }
      const source = sourceSnapshotFor(snapshot, sourceLocation);
      if (!source || !currentDiagnosticSourceFor(snapshot, source, targetDocumentFor(String(source.documentId)))) {
        return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.canvasSourceIdentityStale" };
      }
      if (!Number.isInteger(sourceLocation.range.from) || !Number.isInteger(sourceLocation.range.to) ||
          sourceLocation.range.from < 0 || sourceLocation.range.to <= sourceLocation.range.from ||
          sourceLocation.range.to > source.normalizedSource.length) {
        return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.canvasInvalidSourceRange" };
      }
      const targetDocument = targetDocumentFor(String(source.documentId));
      return {
        kind: "source",
        uri: targetDocument?.uri.toString() ?? String(source.documentId),
        range: normalizedRangeFor(source.normalizedSource, sourceLocation.range)
      };
    }

    const outputSession = sessions.get(surfaceFeedbackSession.documentUri, "outputPreview");
    if (!outputSession || outputSession.surfaceFeedbackSession !== surfaceFeedbackSession ||
        outputSession.authoritativeDocumentVersion !== document.version) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputVersionUnconfirmed" };
    }
    const physicalSpan = diagnostic.physicalSpan;
    const provenance = diagnostic.sourceProvenance;
    if (!physicalSpan || !provenance) {
      return {
        kind: "fallback",
        reasonKey: diagnostic.id.startsWith("physical-paper-overflow:")
          ? "surfaceFeedback.fallbackReason.outputNoCurrentSourceSpan"
          : "surfaceFeedback.fallbackReason.outputNoExactSource"
      };
    }
    if (provenance.documentUri !== String(canonicalVscodeDocumentId(document.uri)) &&
        provenance.documentUri !== document.uri.toString()) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputDocumentMismatch" };
    }
    if (provenance.sourceRevision !== physicalSpan.sourceRevision) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputSourceStale" };
    }
    if (physicalSpan.segments.length !== 1) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputMultipleSourceSpans" };
    }
    const range = physicalSpan.segments[0];
    if (!range || !normalizedRangeIsSafe(document, range)) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputInvalidCurrentSpan" };
    }

    const graphAuthority = provenance.graphAuthority;
    if (provenance.kind === "related-output" &&
        (publication.outputIdentity?.outputKey !== provenance.outputKey ||
         publication.outputIdentity?.outputId !== provenance.outputId ||
         publication.outputIdentity?.layoutId !== provenance.layoutId)) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputDocumentMismatch" };
    }
    const representedGraphSourceDiagnostic = provenance.kind === "diagnostic" &&
      currentOutputSourceDiagnosticsFor(document).some(({ documentUri: sourceDocumentUri, diagnostic }) => {
        const sourceSpan = currentSourceDiagnosticSpanFor(diagnostic, document, provenance.sourceRevision);
        return sourceSpan?.sourceRevision === provenance.sourceRevision &&
          sourceDocumentUri === provenance.documentUri &&
          sourceSpan.from === range.from && sourceSpan.to === range.to &&
          outputPreviewSourceDiagnosticIdentityFor(
            sourceDocumentUri,
            provenance.sourceRevision,
            diagnostic
          ) === provenance.diagnosticIdentity;
      });
    if (outputSession.graphRequired || graphAuthority) {
      if (provenance.kind === "diagnostic" && !representedGraphSourceDiagnostic) {
        return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputSourceStale" };
      }
      const publicationAuthority = publication.graphAuthority;
      const snapshot = currentMultiDocumentSnapshotFor(document);
      const currentAuthority = outputSession.graphContext?.authority;
      if (!graphAuthority || !snapshot ||
          graphAuthority.hostDocumentUri !== String(canonicalVscodeDocumentId(document.uri)) ||
          (publicationAuthority && (
            graphAuthority.hostDocumentUri !== publicationAuthority.hostDocumentUri ||
            graphAuthority.documentVersion !== publicationAuthority.documentVersion ||
            graphAuthority.graphRevision !== publicationAuthority.graphRevision ||
            graphAuthority.rootSourceRevision !== publicationAuthority.rootSourceRevision
          )) ||
          graphAuthority.documentVersion !== document.version ||
          graphAuthority.graphRevision !== snapshot.graphRevision ||
          graphAuthority.rootSourceRevision !== snapshot.graph.rootSource.sourceRevision ||
          (currentAuthority && (
            currentAuthority.graphRevision !== graphAuthority.graphRevision ||
            currentAuthority.rootSourceRevision !== graphAuthority.rootSourceRevision
          )) ||
          physicalSpan.sourceRevision !== snapshot.graph.rootSource.sourceRevision) {
        return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputGraphStale" };
      }
      const source = snapshot.graph.rootSource;
      if (representedGraphSourceDiagnostic) return { kind: "represented" };
      return surfaceProjectionForRange(source, range, snapshot, String(source.documentId));
    }

    const analysis = openDocumentAnalysis.peek(document);
    const proof = outputSession.standaloneSourceRevisionProof;
    const currentHostSourceRevision = analysis?.getSourceRevision();
    const normalizedSource = normalizedSourceFor(document.getText());
    if (!proof || proof.documentVersion !== publication.documentVersion ||
        proof.incarnationId !== publication.incarnationId ||
        physicalSpan.sourceRevision !== proof.sourceRevision ||
        provenance.sourceRevision !== proof.sourceRevision ||
        !analysis || analysis.getSource() !== document.getText() ||
        !Number.isSafeInteger(currentHostSourceRevision) || currentHostSourceRevision! < 0) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputSourceStale" };
    }

    if (provenance.kind === "diagnostic") {
      const representedSourceDiagnostic = diagnostic.severity === "error" &&
        currentOutputSourceDiagnosticsFor(document).some(({ documentUri: sourceDocumentUri, diagnostic: hostDiagnostic }) => {
          const sourceSpan = currentSourceDiagnosticSpanFor(hostDiagnostic, document, currentHostSourceRevision);
          const hostSeverity = hostDiagnostic && typeof hostDiagnostic === "object"
            ? (hostDiagnostic as Record<string, unknown>).severity
            : undefined;
          return hostSeverity === "error" &&
            sourceSpan !== null && sourceSpan.sourceRevision === currentHostSourceRevision &&
            sourceDocumentUri === provenance.documentUri &&
            sourceSpan.from === range.from && sourceSpan.to === range.to &&
            outputPreviewSourceDiagnosticIdentityMatchesFor(
              provenance.documentUri,
              proof.sourceRevision,
              provenance.diagnosticIdentity ?? "",
              hostDiagnostic
            );
        });
      if (!representedSourceDiagnostic) {
        return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputSourceStale" };
      }
      return { kind: "represented" };
    }

    const sourceSnapshot = analysis?.runtimeEvaluationSnapshot();
    if (!sourceSnapshot || sourceSnapshot.sourceRevision !== currentHostSourceRevision ||
        sourceSnapshot.compiled.spans.sourceMap.source !== normalizedSource) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputSourceStale" };
    }
    const candidates = outputPreviewCandidatesFor(document.getText(), sourceSnapshot.compiled);
    const outputKind = publication.outputIdentity?.kind;
    if (!outputKind || provenance.outputKey !== `${outputKind}:${provenance.outputId}`) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputDocumentMismatch" };
    }
    const candidateByPublishedKey = outputPreviewCandidateForKey(candidates, provenance.outputKey ?? null);
    const candidatesForPublishedLayout = candidateByPublishedKey
      ? [candidateByPublishedKey]
      : candidates.filter((currentCandidate) => {
          const currentLayoutRange = outputPreviewLayoutSourceRangeFor(
            document.getText(),
            currentHostSourceRevision!,
            sourceSnapshot.compiled,
            currentCandidate.output.layoutId
          );
          return currentLayoutRange !== null &&
            currentLayoutRange.from === range.from && currentLayoutRange.to === range.to;
        });
    if (candidatesForPublishedLayout.length !== 1) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputDocumentMismatch" };
    }
    // Host and Webview compilers allocate statement IDs independently. When
    // their output keys differ, join only through a unique compiler-owned
    // layout range in the exact current Source snapshot.
    const candidate = outputPreviewCandidateForKey(candidates, candidatesForPublishedLayout[0]!.key);
    if (!candidate || candidate.kind !== outputKind ||
        (candidateByPublishedKey && candidate.output.id !== provenance.outputId) ||
        candidate.kind !== publication.outputIdentity?.kind ||
        (candidateByPublishedKey && candidate.output.layoutId !== provenance.layoutId)) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputDocumentMismatch" };
    }
    const layoutRange = outputPreviewLayoutSourceRangeFor(
      document.getText(),
      currentHostSourceRevision,
      sourceSnapshot.compiled,
      candidate.output.layoutId
    );
    if (!layoutRange || layoutRange.from !== range.from || layoutRange.to !== range.to) {
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.outputSourceStale" };
    }
    return {
      kind: "source",
      uri: document.uri.toString(),
      range: normalizedRangeFor(normalizedSource, range)
    };
  };

  surfaceFeedbackDiagnostics.setSourceLocationResolver(surfaceFeedbackSourceProjectionFor);

  const toVscodeMultiDocumentDiagnostic = (
    root: { document: vscode.TextDocument; normalizedSource: string },
    snapshot: VscodeMultiDocumentDiagnosticSnapshot,
    diagnostic: VscodeMultiDocumentDiagnostic,
    positionProjectionFor: (source: string) => ReturnType<typeof createNuiDiagnosticSourceProjection>
  ): { key: string; diagnostic: vscode.Diagnostic } | null => {
    const projectionFor = (location: DocumentQualifiedSourceLocation) => {
      const source = sourceSnapshotFor(snapshot, location);
      if (!source) return null;
      const range=positionProjectionFor(source.normalizedSource).fromOffsets(location.range);
      if (!range) return null;
      // diagnosticsStateFor(root) proves the open owner. A root-current
      // location must never fall back to the graph's canonical URI.
      if (source.kind === "root-current") {
        return source.documentId === snapshot.graph.rootDocumentId &&
          source.normalizedSource === root.normalizedSource && root.document.version === snapshot.documentVersion
          ? { source, document: root.document, range }
          : null;
      }
      const document = targetDocumentFor(String(source.documentId));
      if (!currentDiagnosticSourceFor(snapshot, source, document)) return null;
      return { source, document, range };
    };
    const projection = projectionFor(diagnostic.location);
    if (!projection) return null;
    const { source, document, range } = projection;
    const relatedInformation=(diagnostic.relatedInformation??[]).flatMap(related=>{
      const projection=projectionFor(related.location);
      if(!projection)return [];
      const uri=projection.document?.uri??vscode.Uri.parse(String(projection.source.documentId));
      return [{...related,location:new vscode.Location(uri,toVscodeDiagnosticRange(projection.range))}];
    });
    const result=presentVscodeDiagnostic(diagnostic,toVscodeDiagnosticRange(range),"nuinuiCAD",
      relatedInformation,extensionDisplayLanguage());
    return { key: document?.uri.toString() ?? String(source.documentId), diagnostic: result };
  };

  const refreshDiagnosticCollectionFor = (keys: ReadonlySet<string>, automaticOnly = false, additionalAutomaticKeys: ReadonlySet<string> = new Set()): void => {
    const host = activeVscodeMultiDocumentHost();
    const buckets = [...automaticUnusedByRoot.values()];
    const automatic = new Map<string, vscode.Diagnostic[]>();
    const outputKeys = new Set(keys);
    if (keys.size === 0 && additionalAutomaticKeys.size === 0) return;
    const targets = new Set<string>();
    for (const key of [...keys, ...additionalAutomaticKeys]) {
      targets.add(key);
      for (const [id, lastKey] of publishedUnusedKeysByTarget) if (lastKey === key) targets.add(id);
    }
    for (const bucket of buckets) for (const id of bucket.targetKeys) if (keys.has(id)) targets.add(id);
    const openByTarget = new Map<string, vscode.TextDocument | null>();
    const registerOpenTarget = (key: string, document: vscode.TextDocument) => {
      const previous = openByTarget.get(key);
      openByTarget.set(key, previous !== undefined && previous !== document ? null : document);
    };
    if (buckets.some(bucket => [...bucket.targetKeys].some(key => targets.has(key))) ||
        [...targets].some(key => publishedUnusedKeysByTarget.has(key))) {
      for (const document of vscode.workspace.textDocuments) {
        if (!isSupportedNuiDocument(document) || !openDocumentAnalysis.isOpen(document)) continue;
        const uri = documentKey(document);
        const id = host?.installedDiagnosticTargetId?.(document) ?? installedDiagnosticIdentity.get(document);
        if (id !== undefined && targets.has(String(id))) registerOpenTarget(String(id), document);
        if (targets.has(uri)) registerOpenTarget(uri, document);
      }
    }
    for (const id of targets) {
      const previous = publishedUnusedKeysByTarget.get(id);
      if (previous !== undefined) outputKeys.add(previous);
      const open = openByTarget.get(id);
      const key = open ? documentKey(open) : id;
      if (previous !== undefined || buckets.some(bucket => bucket.targetKeys.has(id))) {
        outputKeys.add(key);
        publishedUnusedKeysByTarget.delete(id);
      }
    }
    const seen = new Set<string>();
    const automaticPositionProjections=new Map<string,ReturnType<typeof createNuiDiagnosticSourceProjection>>();
    const automaticPositionProjectionFor=(source:string)=>{
      const cached=automaticPositionProjections.get(source);
      if(cached)return cached;
      const projection=createNuiDiagnosticSourceProjection(source);
      automaticPositionProjections.set(source,projection);
      return projection;
    };
    for (const bucket of buckets) {
      if (!host || ![...bucket.targetKeys].some(id => targets.has(id)) ||
          !host.isCurrentUnusedImportDiagnosticSnapshot?.(bucket.document, bucket.snapshot) ||
          compilerFailuresByDocument.get(bucket.document)?.documentVersion === bucket.document.version) continue;
      let pending: boolean | undefined;
      for (const row of bucket.rows) {
        const { location } = row;
        const id = String(location.source.documentId);
        if (!targets.has(id)) continue;
        const source = sourceSnapshotFor(bucket.snapshot, location);
        if (!source || location.range.from < 0 || location.range.to <= location.range.from ||
            location.range.to > source.normalizedSource.length) continue;
        const open = openByTarget.get(id);
        if (open === null) continue;
        if (open ? source.kind !== "root-current" || open !== bucket.document :
          source.kind !== "dependency-saved" ||
          bucket.snapshot.graph.dependencyFingerprints.get(source.documentId) !== source.savedSourceFingerprint ||
          (pending ??= host.hasPendingSavedPickGraphObservation(bucket.snapshot))) continue;
        const identity = JSON.stringify([sourceIdentityKeyFor(source), location.range.from, location.range.to, row.code, row.severity]);
        if (seen.has(identity)) continue;
        seen.add(identity);
        const key = open ? documentKey(open) : id;
        const range=automaticPositionProjectionFor(source.normalizedSource).fromOffsets(location.range);
        if(!range)continue;
        const diagnostic=presentVscodeDiagnostic(row,toVscodeDiagnosticRange(range),"nuinuiCAD",[],extensionDisplayLanguage());
        const current = automatic.get(key);
        if (current) current.push(diagnostic);
        else automatic.set(key, [diagnostic]);
        publishedUnusedKeysByTarget.set(id, key);
      }
    }
    for (const key of outputKeys) {
      if (!automaticOnly && keys.has(key)) {
        const multiDocumentDiagnostics = [...multiDocumentDiagnosticsByRoot.values()]
          .flatMap(byUri => byUri.get(key) ?? []);
        const unusedItems = explicitUnusedItemsByUri.get(key);
        const hasCurrentUnusedItems = unusedItems?.isCurrent() ?? false;
        if (unusedItems && !hasCurrentUnusedItems) explicitUnusedItemsByUri.delete(key);
        const nonAutomatic = [
          ...(surfaceDiagnosticsByUri.get(key) ?? []),
          ...multiDocumentDiagnostics,
          ...(hasCurrentUnusedItems ? unusedItems?.diagnostics ?? [] : [])
        ];
        if (nonAutomatic.length) retainedNonAutomaticDiagnostics.set(key, nonAutomatic);
        else retainedNonAutomaticDiagnostics.delete(key);
      }
      const uri = !automaticOnly && keys.has(key)
        ? targetDocumentFor(key)?.uri ?? vscode.Uri.parse(key)
        : vscode.Uri.parse(key);
      compilerDiagnosticCollection.set(uri, [
        ...(retainedNonAutomaticDiagnostics.get(key) ?? []),
        ...(automatic.get(key) ?? [])
      ]);
    }
  };

  const sameDiagnosticsState = (
    left: VscodeMultiDocumentDiagnosticsState | null,
    right: VscodeMultiDocumentDiagnosticsState | null
  ): boolean => {
    if (!left || !right) return left === right;
    if (left.status !== right.status || left.rootGeneration !== right.rootGeneration) return false;
    if (left.status !== "current" || right.status !== "current") return true;
    if (left.owner !== right.owner || left.documentVersion !== right.documentVersion) return false;
    if (left.owner !== "multi-document" || right.owner !== "multi-document") return true;
    return left.snapshot.graphRevision === right.snapshot.graphRevision &&
      left.snapshot.rootGeneration === right.snapshot.rootGeneration;
  };

  const currentCanvasGraphRuntimePublicationFor = (
    document: vscode.TextDocument,
    state = activeVscodeMultiDocumentHost()?.diagnosticsStateFor(document)
  ): Extract<VscodeMultiDocumentGraphPublication, { status: "current" }> | null => {
    if (state?.status !== "current" || state.owner !== "multi-document" ||
      state.documentVersion !== document.version) return null;
    const uri = String(canonicalVscodeDocumentId(document.uri));
    const publication = latestVscodeMultiDocumentGraphPublicationFor(documentKey(document));
    if (publication?.status !== "current" || publication.documentVersion !== document.version ||
      publication.hostDocumentUri !== uri || publication.graph.rootDocumentId !== uri ||
      publication.graph.rootSource.sourceRevision !== state.snapshot.graph.rootSource.sourceRevision ||
      publication.graph.revision !== state.snapshot.graphRevision ||
      publication.graph.rootSource.normalizedSource !== normalizedSourceFor(document.getText()) ||
      !publication.canvasRuntime || publication.canvasRuntime.identityOnly || publication.canvasRuntime.staleForCurrent ||
      publication.canvasRuntime.graphRevision !== publication.graph.revision ||
      publication.canvasRuntime.rootDocumentId !== uri ||
      publication.canvasRuntime.rootSourceRevision !== publication.graph.rootSource.sourceRevision) return null;
    return publication;
  };

  const isReusableReferencePickGraphPublication = (
    publication: NonNullable<ReturnType<typeof currentCanvasGraphRuntimePublicationFor>>
  ): boolean => {
    return publication.graph.valid &&
      isReferencePickGraphRuntimeReusable(publication.canvasRuntime, publication.graph.dependencyFingerprints.length);
  };

  const currentCanvasReferenceCopyGraph = (session: DocumentSession, identity: {
    graph?: Pick<NonNullable<CanvasReferenceCopyIdentity["graph"]>, "rootDocumentId" | "graphRevision" | "sourceRevision" | "evaluationRequestId">;
  }) => {
    const state = activeVscodeMultiDocumentHost()?.diagnosticsStateFor(session.document);
    const publication = currentCanvasGraphRuntimePublicationFor(session.document, state);
    const request = session.graphDiagnosticRequest;
    const graph = identity.graph;
    if (!graph || !publication || !publication.graph.valid || !request?.copyResult ||
      publication !== request.publication || request.id !== graph.evaluationRequestId ||
      publication.graph.rootDocumentId !== graph.rootDocumentId ||
      publication.graph.revision !== graph.graphRevision ||
      publication.graph.rootSource.sourceRevision !== graph.sourceRevision ||
      state?.status !== "current" || state.owner !== "multi-document" || !state.snapshot.compiled) return null;
    return { compiled: state.snapshot.compiled, result: request.copyResult };
  };

  const currentNativeGeneratedSelection = (session: DocumentSession): CanvasGeneratedSelectionProof | null => {
    const proof = session.generatedSelection;
    if (!proof || !session.webviewReady || !session.panel.visible ||
        sessions.get(session.documentUri, "canvas") !== session || !isOpenDocument(session.document) ||
        canvasCommitsInFlight.has(session) ||
        !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, proof.incarnationId) ||
        session.hostDocumentUri !== proof.hostDocumentUri || session.document.version !== proof.documentVersion ||
        session.authoritativeDocumentVersion !== proof.documentVersion ||
        normalizedSourceFor(session.document.getText()) !== proof.normalizedSource) return null;
    if (proof.graph) return currentCanvasReferenceCopyGraph(session, { graph: proof.graph }) ? proof : null;
    const publication = latestVscodeMultiDocumentGraphPublicationFor(session.documentUri);
    if (!publication) return proof.localGraph ? null : proof;
    return publication.status === "current" && publication.graph.valid &&
      publication.hostDocumentUri === proof.hostDocumentUri && publication.documentVersion === proof.documentVersion &&
      publication.graph.rootSource.normalizedSource === proof.normalizedSource &&
      (publication.canvasRuntime ? publication.canvasRuntime.identityOnly === true : publication.graph.nodes.length === 1) &&
      proof.localGraph?.graphRevision === publication.graph.revision &&
      proof.localGraph?.sourceRevision === publication.graph.rootSource.sourceRevision &&
      proof.localGraph?.identityOnly === (publication.canvasRuntime?.identityOnly === true) ? proof : null;
  };

  const updateGeneratedSelectionContext = (): void => {
    const session = canvasSessionForCommand();
    const proof = session ? currentNativeGeneratedSelection(session) : null;
    void vscode.commands.executeCommand("setContext", "nuinuiCAD.canvasHasGeneratedSelection", Boolean(proof));
    void vscode.commands.executeCommand("setContext", "nuinuiCAD.canvasCanDefineGeneratedSelection", Boolean(proof?.canDefine));
  };

  const currentStaleCanvasReferenceCopy = (session: DocumentSession, identity: CanvasReferenceCopyIdentity) => {
    const graph = identity.staleGraph;
    const captured = session.staleCopyEvaluation;
    if (!graph || graph.documentVersion !== identity.documentVersion ||
        graph.hostDocumentUri !== identity.hostDocumentUri || identity.graph || identity.localGraph ||
        !captured?.result || !captured.delivered || graph.evaluationRequestId !== captured.requestId ||
        identity.incarnationId !== captured.incarnationId ||
        graph.currentGraphRevision !== captured.identity.currentGraphRevision ||
        graph.currentSourceRevision !== captured.identity.currentSourceRevision ||
        graph.oldGraphRevision !== captured.identity.oldGraphRevision ||
        graph.oldSourceRevision !== captured.identity.oldSourceRevision ||
        captured.identity.documentVersion !== identity.documentVersion ||
        captured.identity.hostDocumentUri !== identity.hostDocumentUri ||
        !staleCopyEvaluationIsCurrent(session, captured)) return null;
    return { ...captured, result: captured.result };
  };

  // A native ordinary selection is a separate authority from the evaluated
  // graph. Bind each accepted copy offer to that selection lifetime; a
  // correct graph/owner alone does not mean it is still the selected shape.
  const ordinaryGraphCopySelectionGeneration = (session: DocumentSession, identity: CanvasReferenceCopyIdentity): number | null => {
    const observation = ordinaryDefinitionObservation(session);
    const selection = observation?.nativeSelection;
    return identity.graph && observation?.documentVersion === identity.documentVersion &&
      observation.compiledDocumentRevision === identity.graph.graphRevision &&
      observation.selectionSubject.kind === "elements" && !observation.previewActive &&
      selection?.count === 1 && !selection.containsGenerated &&
      observation.selectedElementIds.length === 1 && observation.selectedElementIds[0] === identity.runtimeElementId
      ? selection.generation : null;
  };
  const graphCopySelectionByIdentity = new WeakMap<CanvasReferenceCopyIdentity,
    { kind: "ordinary"; generation: number } | { kind: "generated-private"; proof: CanvasGeneratedSelectionProof }>();
  const copySelectionForGraphIdentityIsCurrent = (session: DocumentSession, identity: CanvasReferenceCopyIdentity): boolean => {
    const stamp = graphCopySelectionByIdentity.get(identity);
    return stamp?.kind === "ordinary"
      ? ordinaryGraphCopySelectionGeneration(session, identity) === stamp.generation
      : stamp?.kind === "generated-private" && currentNativeGeneratedSelection(session) === stamp.proof;
  };

  const canvasReferenceCopyIdentityIsCurrent = (session: DocumentSession, identity: CanvasReferenceCopyIdentity, forBatch = false): boolean => {
    if (!validCanvasReferenceCopyGeneratedIdentity(identity) ||
      !session.webviewReady || !session.panel.visible ||
      sessions.get(session.documentUri, "canvas") !== session ||
      !isOpenDocument(session.document) || canvasCommitsInFlight.has(session) ||
      !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, identity.incarnationId) ||
      session.hostDocumentUri !== identity.hostDocumentUri ||
      session.document.version !== identity.documentVersion ||
      session.authoritativeDocumentVersion !== identity.documentVersion ||
      normalizedSourceFor(session.document.getText()) !== identity.normalizedSource) return false;
    if (!forBatch && (ordinaryDefinitionObservation(session)?.nativeSelection?.count ?? 0) > 1) return false;
    if (identity.staleGraph) return currentStaleCanvasReferenceCopy(session, identity) !== null;
    if (identity.graph) return (forBatch || identity.generated !== undefined || copySelectionForGraphIdentityIsCurrent(session, identity)) &&
      currentCanvasReferenceCopyGraph(session, identity) !== null;
    const publication = latestVscodeMultiDocumentGraphPublicationFor(session.documentUri);
    if (!publication) return !identity.localGraph;
    return publication.status === "current" && publication.graph.valid &&
      publication.hostDocumentUri === identity.hostDocumentUri && publication.documentVersion === identity.documentVersion &&
      publication.graph.rootSource.normalizedSource === identity.normalizedSource &&
      (publication.canvasRuntime ? publication.canvasRuntime.identityOnly === true : publication.graph.nodes.length === 1) &&
      identity.localGraph?.graphRevision === publication.graph.revision &&
      identity.localGraph?.sourceRevision === publication.graph.rootSource.sourceRevision;
  };

  const partialCopyIdleByIdentity = new WeakMap<CanvasReferenceCopyIdentity, () => boolean>();
  const partialReferenceCopyAuthority = (session: DocumentSession, identity: CanvasReferenceCopyIdentity) => {
    const host = activeVscodeMultiDocumentHost();
    const state = host?.diagnosticsStateFor(session.document);
    const runtime = currentCanvasGraphRuntimePublicationFor(session.document, state)?.canvasRuntime;
    // Copy is an ordinary selection operation, not an Esc-only Pick receipt.
    // Reuse the native Pick-idleness epoch so a later Pick (including a
    // start followed by cancellation) can never revive an earlier chooser.
    const idleFence = partialCopyIdleByIdentity.get(identity) ?? referencePickFeature.captureDraftDefinitionIdle();
    if (!host || state?.status !== "current" || state.owner !== "multi-document" ||
        !runtime?.unassignedReferenceDraft || !runtime.evaluationOnly || !runtime.partialEvaluation ||
        !identity.graph || identity.staleGraph || identity.localGraph || identity.localExample || identity.generated ||
        identity.batchSelectionGeneration !== undefined ||
        !idleFence?.() || graphCopySelectionByIdentity.get(identity)?.kind !== "ordinary" ||
        referencePickFeature.isActiveFor(session.document) ||
        !canvasReferenceCopyIdentityIsCurrent(session, identity)) return null;
    const accepted = currentCanvasReferenceCopyGraph(session, identity);
    if (!accepted || accepted.compiled !== state.snapshot.compiled) return null;
    const compiled = accepted.compiled;
    const draft = compiled.unassignedReferenceDraft?.compiled;
    const owner=draft?.statementMap?exactAuthoredRuntimeSourceOccurrenceFor({...draft,statementMap:draft.statementMap},identity.runtimeElementId)?.owner:undefined;
    if(!owner||(owner.kind!=="moduleBody"&&owner.kind!=="ordinary")||
        (owner.sourceDocumentId??owner.source?.documentId??(owner.kind==="ordinary"?identity.graph.rootDocumentId:undefined))!==identity.graph.sourceDocumentId||
        owner.sourceStatementId!==identity.graph.sourceStatementId||
        JSON.stringify(owner.origin?.instancePath??[])!==JSON.stringify(identity.graph.instancePath))return null;
    return { host, snapshot: state.snapshot, accepted, idleFence };
  };

  const clearCanvasReferenceCopy = (session: DocumentSession): void => {
    session.staleCopyEvaluation = undefined;
    // Keep the existing diagnostic-request lifecycle and fingerprint unchanged.
    if (session.graphDiagnosticRequest) session.graphDiagnosticRequest.copyResult = undefined;
    session.referenceCopy?.invalidate();
  };

  const runtimeDiagnosticGraphIdentityFor = (
    document: vscode.TextDocument,
    state?: VscodeMultiDocumentDiagnosticsState | null
  ) => {
    const publication = currentCanvasGraphRuntimePublicationFor(document, state ?? undefined);
    return publication?.hostDocumentUri ? {
      hostDocumentUri: publication.hostDocumentUri,
      graphRevision: publication.graph.revision,
      sourceRevision: publication.graph.rootSource.sourceRevision
    } : undefined;
  };

  const publishCurrentDiagnostics = (
    document: vscode.TextDocument,
    session: NuiLanguageAnalysisSession
  ): void => {
    const key = documentKey(document);
    const version = document.version;
    const sourceFailureIsCurrent = () => compilerFailuresByDocument.get(document)?.documentVersion === version;
    if (sourceFailureIsCurrent()) return;
    const sourceText = document.getText();
    const multiDocumentHost = activeVscodeMultiDocumentHost();
    const capturedState = multiDocumentHost?.diagnosticsStateFor(document) ?? null;
    if (
      !isOpenDocument(document) ||
      openDocumentAnalysis.peek(document) !== session ||
      session.getSource() !== sourceText
    ) return;

    const runtimeDiagnostics = session
      .runtimeDiagnosticsSnapshotFor(document.version, runtimeDiagnosticGraphIdentityFor(document, capturedState))
      ?.diagnostics ?? [];
    const projectedRuntimeDiagnostics = runtimeDiagnostics
      .filter(diagnostic => {
        if (!diagnostic.isolatedExtractPart || !diagnostic.physicalSpan) return true;
        const span = diagnostic.physicalSpan.segments[0];
        if (capturedState?.status !== "current" || capturedState.owner !== "multi-document") {
          const projected = toCompilerDiagnostic(sourceText, diagnostic);
          return !projected || !session.getDiagnostics().some(existing =>
            existing.code === projected.code &&
            existing.range.start.line === projected.range.start.line &&
            existing.range.start.character === projected.range.start.character &&
            existing.range.end.line === projected.range.end.line &&
            existing.range.end.character === projected.range.end.character
          );
        }
        return !capturedState.snapshot.diagnostics.some(existing =>
            existing.code === diagnostic.code && existing.location.source.kind === "root-current" &&
            String(existing.location.source.documentId) === String(capturedState.snapshot.graph.rootDocumentId) &&
            existing.location.range.from === span?.from && existing.location.range.to === span?.to
          );
      })
      .map((diagnostic) => toCompilerDiagnostic(sourceText, diagnostic))
      .filter((diagnostic): diagnostic is CompilerDiagnostic => diagnostic !== null)
      .map((diagnostic) => toVscodeDiagnostic(document, diagnostic));
    const canvasSession = sessions.get(key, "canvas");
    const fixedColorsForCurrentOwner = () => {
      if (!capturedState || (capturedState.status === "current" && capturedState.owner === "local")) {
        return session.fixedColors();
      }
      // When the saved graph owns this root, the standalone cascade does not
      // describe an imported or inherited label. Never use it for a stale graph.
      if (capturedState.status !== "current") return [];
      const { compiled, graph } = capturedState.snapshot;
      const source = graph.rootSource;
      if (!compiled || capturedState.documentVersion !== version ||
          source.normalizedSource !== normalizedSourceFor(sourceText) ||
          compiled.spans.sourceMap.source !== source.normalizedSource ||
          compiled.spans.sourceMap.sourceRevision !== source.sourceRevision) return [];
      return queryDslFixedColors({ source, semantic: { sourceRevision: source.sourceRevision, compiled } });
    };
    const canvasThemeWarnings = canvasSession
      ? canvasThemeWarningFeature.warningsFor({
          sessionToken: canvasSession,
          documentUri: key,
          documentVersion: document.version,
          fixedColors: fixedColorsForCurrentOwner()
        })
      : [];

    const localCompilerDiagnostics = !capturedState ||
      (capturedState.status === "current" && capturedState.owner === "local")
      ? session.getDiagnostics().map((diagnostic) => toVscodeDiagnostic(document, diagnostic))
      : [];
    const surfaceDiagnostics = [
      ...localCompilerDiagnostics,
      ...projectedRuntimeDiagnostics,
      ...canvasThemeWarnings.map((warning) =>
        toVscodeCanvasThemeWarningDiagnostic(document, sourceText, warning)
      )
    ];
    const previousMultiDocumentDiagnostics = multiDocumentDiagnosticsByRoot.get(key);
    const affectedUris = new Set<string>([
      key,
      ...(previousMultiDocumentDiagnostics?.keys() ?? [])
    ]);
    let nextMultiDocumentDiagnostics: Map<string, vscode.Diagnostic[]> | undefined;
    const automaticKeys = new Set(automaticUnusedByRoot.get(key)?.targetKeys ?? []);
    const knownTarget = multiDocumentHost?.installedDiagnosticTargetId?.(document);
    if (knownTarget !== undefined) automaticKeys.add(String(knownTarget));
    let nextAutomatic: AutomaticUnusedBucket | undefined;

    if (capturedState?.status === "current" && capturedState.owner === "multi-document") {
      const projectedByUri = new Map<string, vscode.Diagnostic[]>();
      const root = { document, normalizedSource: normalizedSourceFor(sourceText) };
      const rows = capturedState.snapshot.diagnostics.filter(row => row.code === "unused-import");
      const targetKeys = new Set(rows.map(row => String(row.location.source.documentId)));
      for (const id of targetKeys) automaticKeys.add(id);
      if (rows.length) nextAutomatic = { document, snapshot: capturedState.snapshot, rows, targetKeys };
      const positionProjections=new Map<string,ReturnType<typeof createNuiDiagnosticSourceProjection>>();
      const positionProjectionFor=(source:string)=>{
        const cached=positionProjections.get(source);
        if(cached)return cached;
        const projection=createNuiDiagnosticSourceProjection(source);
        positionProjections.set(source,projection);
        return projection;
      };
      for (const diagnostic of capturedState.snapshot.diagnostics) {
        if (diagnostic.code === "unused-import") continue;
        const projected = toVscodeMultiDocumentDiagnostic(root, capturedState.snapshot, diagnostic, positionProjectionFor);
        if (!projected) continue;
        const bucket = projectedByUri.get(projected.key) ?? [];
        bucket.push(projected.diagnostic);
        projectedByUri.set(projected.key, bucket);
        affectedUris.add(projected.key);
      }
      nextMultiDocumentDiagnostics = projectedByUri;
    }

    if (
      documentKey(document) !== key ||
      document.version !== version || sourceFailureIsCurrent() ||
      !openDocumentAnalysis.isOpen(document) ||
      document.version !== capturedState?.documentVersion && capturedState?.status === "current" ||
      openDocumentAnalysis.peek(document) !== session ||
      session.getSource() !== sourceText ||
      !sameDiagnosticsState(capturedState, multiDocumentHost?.diagnosticsStateFor(document) ?? null)
    ) return;
    if (knownTarget !== undefined) installedDiagnosticIdentity.set(document, String(knownTarget));
    if (nextAutomatic) automaticUnusedByRoot.set(key, nextAutomatic);
    else automaticUnusedByRoot.delete(key);
    multiDocumentDiagnosticsByRoot.delete(key);
    if (nextMultiDocumentDiagnostics) multiDocumentDiagnosticsByRoot.set(key, nextMultiDocumentDiagnostics);
    surfaceDiagnosticsByUri.set(key, surfaceDiagnostics);
    refreshDiagnosticCollectionFor(affectedUris, false, automaticKeys);
    surfaceFeedbackDiagnostics.refreshSourceLocations();
  };

  const findUnusedItemsCommand = vscode.commands.registerCommand("nuinuiCAD.findUnusedItems", async () => {
    const document = activeNuiTextEditorForCommand()?.document;
    if (!document || unusedItemsDisposed) return;
    const key = documentKey(document);
    const version = document.version;
    const rawSource = document.getText();
    const normalizedSource = normalizedSourceFor(rawSource);
    const request = {};
    unusedItemsRequestByDocument.set(document, request);
    latestUnusedItemsRequest = request;

    const documentIsCurrent = (): boolean =>
      !unusedItemsDisposed &&
      openDocumentAnalysis.isOpen(document) &&
      documentKey(document) === key &&
      document.version === version &&
      document.getText() === rawSource;
    // A newer inspection in another Source supersedes pending work, not
    // warnings already published for a still-current document.
    const canFinishRequest = (): boolean =>
      latestUnusedItemsRequest === request &&
      unusedItemsRequestByDocument.get(document) === request &&
      activeNuiTextEditorForCommand()?.document === document &&
      documentIsCurrent();
    const reportUnavailable = (sourceError = false) => {
      if (!canFinishRequest()) return;
      if (explicitUnusedItemsByUri.delete(key)) refreshDiagnosticCollectionFor(new Set([key]));
      const japanese = extensionDisplayLanguage().toLowerCase().split("-")[0] === "ja";
      const message = sourceError
        ? (japanese
          ? "ソースにエラーがあるため、未使用項目を検出できません。問題パネルでエラーを確認し、修正してから再試行してください。"
          : "Cannot find unused items because the Source contains errors. Check the Problems panel, fix the errors, and try again.")
        : (japanese
          ? "現在のソースでは未使用項目を検出できません。"
          : "Cannot find unused items in the current Source.");
      void vscode.window.showWarningMessage(message);
    };

    // Borrow the existing Source authority; never acquire a session or ask
    // the graph host to build one just to run this optional inspection.
    const session = openDocumentAnalysis.peek(document);
    const host = activeVscodeMultiDocumentHost();
    const state = host?.diagnosticsStateFor(document);
    if (!host || !session || session.getSource() !== rawSource ||
        state?.status !== "current" || state.documentVersion !== version ||
        compilerFailuresByDocument.get(document)?.documentVersion === version) {
      reportUnavailable();
      return;
    }
    const sourceRevision = session.getSourceRevision();
    const graph = state.owner === "multi-document" ? state.snapshot : undefined;
    const compiled = graph
      ? graph.compiled
      : currentCompiledSemanticSnapshotFor(session)?.compiled;
    if (!compiled ||
        compiled.spans.sourceMap.source !== normalizedSource ||
        compiled.spans.sourceMap.sourceRevision !== sourceRevision ||
        graph?.diagnostics.some(diagnostic => diagnostic.severity === "error")) {
      reportUnavailable();
      return;
    }

    // Published warnings remain valid until Source authority changes.
    // Reinspection owns only the in-flight result, not the prior publication.
    const authorityIsCurrent = (): boolean => {
      if (!documentIsCurrent() || activeVscodeMultiDocumentHost() !== host ||
          openDocumentAnalysis.peek(document) !== session ||
          session.getSource() !== rawSource ||
          session.getSourceRevision() !== sourceRevision ||
          compilerFailuresByDocument.get(document)?.documentVersion === version) return false;
      const latest = host.diagnosticsStateFor(document);
      if (latest.status !== "current" || latest.documentVersion !== version ||
          latest.rootGeneration !== state.rootGeneration || latest.owner !== state.owner) return false;
      return graph
        ? latest.owner === "multi-document" && latest.snapshot === graph
        : currentCompiledSemanticSnapshotFor(session)?.compiled === compiled;
    };
    const proveSavedGraph = async (): Promise<boolean> => {
      try {
        return !!graph && await host.isSavedGraphSnapshotCurrent(document, graph);
      } catch {
        // A failed saved proof must not be presented as a successful empty inspection.
        return false;
      }
    };
    const canPublish = () => canFinishRequest() && authorityIsCurrent();
    if (!canPublish() || graph && (!(await proveSavedGraph()) || !canPublish())) {
      reportUnavailable();
      return;
    }

    let available = true;
    let sourceError = false;
    const warnings = analyzeDslLintDiagnostics(compiled, reason => {
      available = false;
      sourceError = reason === "source-error";
    });
    const diagnostics = warnings
      .map(warning => toCompilerDiagnostic(rawSource, warning))
      .filter((warning): warning is CompilerDiagnostic => warning !== null)
      .map(warning => toVscodeDiagnostic(document, warning));
    // Saved bytes can change while lint is computing, before VS Code's
    // watcher publishes an invalidation. Re-prove them at the commit boundary.
    if (!available) {
      // Only a local exact-current snapshot proves that the inspected
      // Source itself caused this refusal. Keep ambiguous graph cases generic.
      reportUnavailable(sourceError && !graph && canPublish());
      return;
    }
    if (!canPublish() || graph && (!(await proveSavedGraph()) || !canPublish())) {
      reportUnavailable();
      return;
    }
    explicitUnusedItemsByUri.set(key, { isCurrent: authorityIsCurrent, diagnostics });
    refreshDiagnosticCollectionFor(new Set([key]));
  });
  const unusedItemsLifecycle = {
    dispose: () => {
      unusedItemsDisposed = true;
      latestUnusedItemsRequest = undefined;
      explicitUnusedItemsByUri.clear();
      automaticUnusedByRoot.clear();
      retainedNonAutomaticDiagnostics.clear();
      publishedUnusedKeysByTarget.clear();
    }
  };

  const publishCompilerDiagnostics = (document: vscode.TextDocument): void => {
    if (!isSupportedNuiDocument(document) || !openDocumentAnalysis.isOpen(document)) return;

    const key = documentKey(document);
    const capturedUri = key;
    const capturedVersion = document.version;
    const existingFailure = compilerFailuresByDocument.get(document);
    const recovered = existingFailure?.graphOnly && activeVscodeMultiDocumentHost()?.diagnosticsStateFor(document);
    const recoveredAtCurrentVersion = recovered && recovered.status === "current" &&
      recovered.documentVersion === capturedVersion;
    if (existingFailure && existingFailure.documentVersion >= capturedVersion && !recoveredAtCurrentVersion) return;
    if (existingFailure) compilerFailuresByDocument.delete(document);
    for (const session of sessions.forDocument(key)) {
      if (session.document === document && session.compilerFailureDocumentVersion !== undefined &&
          (session.compilerFailureDocumentVersion < capturedVersion ||
            recoveredAtCurrentVersion && session.compilerFailureDocumentVersion === capturedVersion &&
            session.compilerFailureMessage === existingFailure?.message)) {
        session.compilerFailureDocumentVersion = undefined;
        session.compilerFailureMessage = undefined;
      }
    }
    let session: NuiLanguageAnalysisSession;
    try {
      session = openDocumentAnalysis.getOrSync(document);
    } catch (error) {
      recordCompilerFailure(document, capturedVersion, error);
      return;
    }

    if (
      documentKey(document) !== capturedUri ||
      openDocumentAnalysis.peek(document) !== session ||
      !isOpenDocument(document) ||
      document.version !== capturedVersion
    ) return;
    const hostDiagnosticsState = activeVscodeMultiDocumentHost()?.diagnosticsStateFor(document);
    if (hostDiagnosticsState?.status === "unavailable" && hostDiagnosticsState.documentVersion === capturedVersion) {
      recordCompilerFailure(document, capturedVersion, new Error("The document compiler failed before publishing a current graph."), true);
      return;
    }
    publishCurrentDiagnostics(document, session);
    if (recoveredAtCurrentVersion) {
      const canvas = sessions.get(key, "canvas");
      if (canvas?.document === document && canvas.webviewReady && document.version === capturedVersion &&
          openDocumentAnalysis.peek(document) === session &&
          compilerFailuresByDocument.get(document)?.documentVersion !== capturedVersion) {
        // The previous send could not authorize graph-owned image resources.
        // Revalidate them through the same current-graph and saved-file path.
        canvas.authoritativeDocumentVersion = null;
        postAuthoritativeDocument(canvas.panel, document, imageResourcesFor(canvas.panel, document));
      }
    }
  };

  const multiDocumentDiagnosticsHost = activeVscodeMultiDocumentHost();
  const multiDocumentDiagnosticsListener = multiDocumentDiagnosticsHost?.onDiagnosticsChanged((documentUri) => {
    const document = vscode.workspace.textDocuments.find((candidate) => documentKey(candidate) === documentUri);
    if (document) publishCompilerDiagnostics(document);
  });

  const savedDiagnosticObservationListener = multiDocumentDiagnosticsHost?.onSavedDiagnosticObservationChanged?.(event => {
    const keys = new Set<string>();
    for (const bucket of automaticUnusedByRoot.values()) {
      if (multiDocumentDiagnosticsHost.isSavedDiagnosticObservationRelevant(bucket.snapshot, event)) {
        for (const key of bucket.targetKeys) keys.add(key);
      }
    }
    if (keys.size > 0) refreshDiagnosticCollectionFor(keys, true);
  });

  const canvasThemeWarningFeature = createCanvasThemeWarningFeature({
    currentThemeGeneration: currentCanvasThemeGeneration,
    displayLanguageFor: extensionDisplayLanguage,
    onPreviewThemeChanged: () => refreshNativeColorProvider(),
    onDiagnosticsChanged: (documentUri) => {
      const document = vscode.workspace.textDocuments.find((candidate) => documentKey(candidate) === documentUri);
      const session = document ? openDocumentAnalysis.peek(document) : undefined;
      if (document && session) publishCurrentDiagnostics(document, session);
    }
  });

  const languageAnalysisSessionFor = (document: vscode.TextDocument): NuiLanguageAnalysisSession => {
    const failure = compilerFailuresByDocument.get(document);
    if (failure?.documentVersion === document.version) {
      throw new Error(failure.message);
    }
    return openDocumentAnalysis.getOrSync(document);
  };

  const canvasImageResources = new WeakMap<vscode.WebviewPanel, CanvasImageResources>();
  const imageResourcesFor = (panel: vscode.WebviewPanel, document: vscode.TextDocument): VscodeCanvasImageResources => {
    if (!openDocumentAnalysis.isOpen(document)) return {};
    let resources = canvasImageResources.get(panel);
    if (!resources) {
      resources = new CanvasImageResources(vscode.Uri.joinPath(context.extensionUri, "dist"));
      canvasImageResources.set(panel, resources);
    }
    const documentUri = documentKey(document);
    const documentVersion = document.version;
    const documentSource = document.getText();
    const normalizedDocumentSource = normalizedSourceFor(documentSource);
    const session = sessions.get(documentUri, "canvas");
    const sessionIsCurrent = (): boolean => Boolean(
      session &&
      sessions.get(documentUri, "canvas") === session &&
      session.document === document &&
      session.panel === panel &&
      documentKey(document) === documentUri &&
      document.version === documentVersion &&
      compilerFailuresByDocument.get(document)?.documentVersion !== documentVersion &&
      normalizedSourceFor(document.getText()) === normalizedDocumentSource &&
      openDocumentAnalysis.isOpen(document)
    );
    // Canvas readiness must not reclassify a known graph publication failure
    // as a local compile error. Its existing failure remains authoritative
    // until the exact graph recovers.
    if (compilerFailuresByDocument.get(document)?.documentVersion === documentVersion) return {};
    let analysis: NuiLanguageAnalysisSession;
    try {
      analysis = languageAnalysisSessionFor(document);
      if (analysis.getSource() !== documentSource || document.version !== documentVersion) return {};
    } catch (error) {
      recordCompilerFailure(document, documentVersion, error);
      return {};
    }
    const standaloneSnapshot = analysis.runtimeEvaluationSnapshot();
    const standaloneHasErrors = analysis.diagnostics().some((diagnostic) => diagnostic.severity === "error");
    const standaloneAuthorityIsUsable = standaloneSnapshot !== null && !standaloneHasErrors;
    const published = resources.publishDocument(
      panel.webview,
      document,
      analysis,
      canvasImageRuntime,
      sessionIsCurrent,
      (resolved) => {
        if (sessionIsCurrent()) postCanvasImageResources(panel, document, resolved);
      }
    );

    if (standaloneAuthorityIsUsable || !sessionIsCurrent()) return published;
    const host = activeVscodeMultiDocumentHost();
    if (
      !host ||
      typeof host.languageSemanticSnapshotFor !== "function" ||
      typeof host.isSavedGraphSnapshotCurrent !== "function"
    ) return published;

    const graphRequestIsCurrent = (): boolean =>
      activeVscodeMultiDocumentHost() === host && sessionIsCurrent();
    void (async () => {
      const snapshot = await host.languageSemanticSnapshotFor(document);
      if (
        !snapshot ||
        !graphRequestIsCurrent() ||
        snapshot.documentVersion !== documentVersion ||
        snapshot.sourceDocumentUri !== documentUri ||
        snapshot.sourceText !== normalizedDocumentSource ||
        snapshot.compiled.spans.sourceMap.source !== snapshot.sourceText ||
        snapshot.compiled.spans.sourceMap.sourceRevision !== snapshot.sourceRevision
      ) return;

      const diagnostics = host.diagnosticsStateFor(document);
      if (
        diagnostics.status !== "current" || diagnostics.owner !== "multi-document" ||
        diagnostics.snapshot.documentVersion !== snapshot.documentVersion ||
        diagnostics.snapshot.graphRevision !== snapshot.graphRevision ||
        diagnostics.snapshot.compiled !== snapshot.compiled ||
        String(diagnostics.snapshot.graph.rootDocumentId) !== snapshot.rootDocumentId ||
        diagnostics.snapshot.graph.rootSource.sourceRevision !== snapshot.sourceRevision
      ) return;
      const graph = diagnostics.snapshot;
      const graphIsCurrent = (): boolean => {
        if (!graphRequestIsCurrent()) return false;
        const latest = host.diagnosticsStateFor(document);
        return latest.status === "current" && latest.owner === "multi-document" && latest.snapshot === graph;
      };
      if (!(await host.isSavedGraphSnapshotCurrent(document, graph)) || !graphIsCurrent()) return;

      const graphPublished = resources.publishGraphDocument(panel.webview, document, snapshot, graphIsCurrent);
      if (!graphPublished || !graphIsCurrent()) return;
      postCanvasImageResources(panel, document, graphPublished);
    })().catch(() => {
      // A missing or stale graph snapshot leaves this panel's last-good grants in place.
    });

    return published;
  };

  const acceptRuntimeDiagnosticsPublication = (
    session: DocumentSession,
    message: Extract<VscodeToExtensionMessage, { type: "runtimeDiagnosticsPublication" }>
  ): void => {
    if (
      sessions.get(session.documentUri, "canvas") !== session ||
      !openDocumentAnalysis.isOpen(session.document) ||
      compilerFailuresByDocument.get(session.document)?.documentVersion === message.documentVersion ||
      session.authoritativeDocumentVersion !== message.documentVersion ||
      session.document.version !== message.documentVersion
    ) return;

    const analysis = openDocumentAnalysis.peek(session.document);
    if (!analysis || analysis.getSource() !== session.document.getText()) return;
    const state = activeVscodeMultiDocumentHost()?.diagnosticsStateFor(session.document);
    const currentGraph = runtimeDiagnosticGraphIdentityFor(session.document, state);
    const diagnosticRequest = session.graphDiagnosticRequest;
    if (message.graphIdentity) {
      if (!currentGraph || state?.status !== "current" || state.owner !== "multi-document" ||
        !state.snapshot.compiled ||
        !diagnosticRequest?.resultFingerprint || diagnosticRequest.id !== message.rustRequestId ||
        diagnosticRequest.resultFingerprint !== JSON.stringify(message.runtimeGeometry) ||
        diagnosticRequest.publication !== currentCanvasGraphRuntimePublicationFor(session.document, state) ||
        message.graphIdentity.hostDocumentUri !== currentGraph.hostDocumentUri ||
        message.graphIdentity.graphRevision !== currentGraph.graphRevision ||
        message.graphIdentity.sourceRevision !== currentGraph.sourceRevision) return;
      const diagnostics = runtimeGeometryDiagnostics({
        errors: message.runtimeGeometry.errors,
        geometryValueErrors: message.runtimeGeometry.geometryValueErrors,
        compiledDocument: state.snapshot.compiled,
        rootDocumentId: currentGraph.hostDocumentUri
      });
      if (!analysis.acceptRuntimeDiagnostics(session.document.version, { ...message, diagnostics }, currentGraph, session)) return;
    } else if (!analysis.acceptRuntimeDiagnostics(session.document.version, message, currentGraph, session)) return;
    publishCurrentDiagnostics(session.document, analysis);
  };

  const acceptSurfaceOperationFailure = (
    session: DocumentSession,
    message: Extract<VscodeToExtensionMessage, { type: "surfaceOperationFailure" }>
  ): void => {
    if (
      sessions.get(session.documentUri, "canvas") !== session ||
      !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
      !isOpenDocument(session.document) ||
      session.authoritativeDocumentVersion !== message.documentVersion ||
      session.document.version !== message.documentVersion
    ) return;
    const seen = operationFailureEventsBySession.get(session) ?? new Set<string>();
    const eventKey = `${message.incarnationId}:${message.eventId}`;
    if (seen.has(eventKey)) return;
    seen.add(eventKey);
    operationFailureEventsBySession.set(session, seen);
    void vscode.window.showErrorMessage(message.message);
  };

  const acceptCanvasSurfaceDiagnostics = (
    session: DocumentSession,
    message: Extract<VscodeToExtensionMessage, { type: "surfaceDiagnosticsPublication" }>
  ): void => {
    if (
      message.surface !== "canvas" ||
      sessions.get(session.documentUri, "canvas") !== session ||
      !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
      !isOpenDocument(session.document) ||
      session.authoritativeDocumentVersion !== message.documentVersion ||
      session.document.version !== message.documentVersion
    ) return;
    const graphIdentity = message.graphIdentity;
    if (graphIdentity) {
      const graphHost = activeVscodeMultiDocumentHost();
      const current = graphHost?.canvasOpenMeasurementAuthorityFor?.(session.document);
      if (!current ||
          graphIdentity.hostDocumentUri !== session.hostDocumentUri ||
          current.documentVersion !== message.documentVersion ||
          current.rootDocumentId !== graphIdentity.hostDocumentUri ||
          current.graphRevision !== graphIdentity.graphRevision ||
          current.sourceRevision !== graphIdentity.sourceRevision) return;
    }

    const analysis = openDocumentAnalysis.peek(session.document);
    const currentGraph = currentMultiDocumentSnapshotFor(session.document);
    const representedDiagnostics: readonly DslDiagnostic[] = [
      ...(analysis?.getSource() === session.document.getText()
        ? analysis.runtimeDiagnosticsSnapshotFor(session.document.version, runtimeDiagnosticGraphIdentityFor(session.document))?.diagnostics ?? []
        : []),
      ...(currentGraph ? [...currentGraph.graph.nodes.values()].flatMap((node) => node.sourceDiagnostics) : []),
      ...(currentGraph?.compiled?.diagnostics ?? []),
      ...(currentGraph?.compiled?.bindingIssueDiagnostics ?? [])
    ];
    const diagnostics = message.diagnostics.filter((item) => !item.elementId ||
      !representedDiagnostics.some((represented) => represented.elementId === item.elementId &&
        represented.severity === item.severity && represented.message === item.message));
    surfaceFeedbackDiagnostics.accept(session.surfaceFeedbackSession, { ...message, diagnostics });
  };

  const canvasUpdateMessage = (): string =>
    webviewPresentationFor(extensionDisplayLanguage()).strings["canvas.updateProgress"] ?? "Updating Canvas…";
  const canvasUnavailableMessage = (): string =>
    webviewPresentationFor(extensionDisplayLanguage()).strings["canvas.updateUnavailable"] ?? "Current Canvas geometry is unavailable.";
  const beginCanvasUpdate = (
    session: DocumentSession,
    documentVersion: number,
    forceNewGeneration = false
  ) => {
    const update = surfaceFeedbackDiagnostics.beginCanvasUpdate(session.surfaceFeedbackSession, {
      documentVersion,
      message: canvasUpdateMessage(),
      ...(forceNewGeneration ? { forceNewGeneration: true } : {})
    });
    if (update) {
      void session.panel.webview.postMessage({
        type: "canvasUpdateProgress",
        documentVersion: update.documentVersion,
        generation: update.generation
      } satisfies ExtensionToVscodeMessage);
    }
    return update;
  };
  const postCurrentCanvasUpdate = (session: DocumentSession): void => {
    const update = surfaceFeedbackDiagnostics.currentCanvasUpdate(session.surfaceFeedbackSession);
    if (!update) return;
    void session.panel.webview.postMessage({
      type: "canvasUpdateProgress",
      documentVersion: update.documentVersion,
      generation: update.generation
    } satisfies ExtensionToVscodeMessage);
  };
  const invalidateCanvasNavigationReadiness = (session: DocumentSession): void => {
    session.authoritativeDocumentVersion = null;
    session.hoverReady = undefined;
    const hoverSource = canvasHoverSourceByPanel.get(session.panel);
    if (hoverSource) hoverSource.source = undefined;
    session.pendingCanvasFocus = null;
    session.inFlightCanvasNavigation = null;
  };
  const challengeCanvasIncarnation = (session: DocumentSession): void => {
    const challengeId = surfaceFeedbackDiagnostics.beginIncarnationChallenge(session.surfaceFeedbackSession);
    if (!challengeId) return;
    invalidateCanvasNavigationReadiness(session);
    void session.panel.webview.postMessage({
      type: "surfaceFeedbackIncarnationChallenge",
      challengeId
    } satisfies ExtensionToVscodeMessage);
  };
  const syncCanvasVisibility = (session: DocumentSession): void => {
    const visible = session.panel.visible;
    if (!surfaceFeedbackDiagnostics.setVisible(session.surfaceFeedbackSession, visible)) return;
    if (visible) challengeCanvasIncarnation(session);
    else invalidateCanvasNavigationReadiness(session);
  };
  const revealCanvasForNavigation = (session: DocumentSession): void => {
    // VS Code can update panel.visible in reveal() before delivering view-state
    // events. Record the actual hidden state first so old ACKs cannot be reused.
    syncCanvasVisibility(session);
    revealExistingCanvas(session.panel, true);
    syncCanvasVisibility(session);
  };
  const postCanvasCompilerFailure = (session: DocumentSession): void => {
    const incarnationId = surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession);
    if (!incarnationId || session.compilerFailureDocumentVersion !== session.document.version || !session.compilerFailureMessage) return;
    void session.panel.webview.postMessage({
      type: "surfaceCompilerFailure",
      incarnationId,
      surface: "canvas",
      documentUri: session.hostDocumentUri,
      documentVersion: session.document.version,
      message: session.compilerFailureMessage
    } satisfies ExtensionToVscodeMessage);
  };
  const terminateCanvasUpdate = (session: DocumentSession, documentVersion: number): void => {
    const update = surfaceFeedbackDiagnostics.currentCanvasUpdate(session.surfaceFeedbackSession);
    if (!update || update.documentVersion !== documentVersion) return;
    surfaceFeedbackDiagnostics.terminateCanvasUpdate(session.surfaceFeedbackSession, {
      generation: update.generation,
      documentVersion,
      diagnostic: { id: "canvas-update-unavailable", severity: "error", message: canvasUnavailableMessage() }
    });
  };
  const recordCompilerFailure = (
    document: vscode.TextDocument,
    documentVersion: number,
    error: unknown,
    graphOnly = false
  ): void => {
    const documentUri = documentKey(document);
    const hostDocumentUri = String(canonicalVscodeDocumentId(document.uri));
    if (!openDocumentAnalysis.isOpen(document) || document.version !== documentVersion || documentKey(document) !== documentUri) return;
    const existing = compilerFailuresByDocument.get(document);
    if (existing && existing.documentVersion > documentVersion) return;
    const details = error instanceof Error ? error.message : String(error);
    const message = `Unexpected internal compiler failure: ${details}`;
    compilerFailuresByDocument.set(document, { documentVersion, message, graphOnly });
    const previousRootDiagnostics = multiDocumentDiagnosticsByRoot.get(documentUri);
    const affectedUris = new Set<string>([
      documentUri,
      ...(previousRootDiagnostics?.keys() ?? [])
    ]);
    const failedAutomatic = automaticUnusedByRoot.get(documentUri);
    const automaticKeys = failedAutomatic?.document === document ? failedAutomatic.targetKeys : undefined;
    if (failedAutomatic?.document === document) automaticUnusedByRoot.delete(documentUri);
    multiDocumentDiagnosticsByRoot.delete(documentUri);
    let endPosition = new vscode.Position(0, 0);
    try {
      endPosition = document.positionAt(document.getText().length);
    } catch {
      // The document may be the source of the exception; keep a zero-width internal diagnostic.
    }
    const diagnostic = new vscode.Diagnostic(
      new vscode.Range(new vscode.Position(0, 0), endPosition),
      message,
      vscode.DiagnosticSeverity.Error
    );
    diagnostic.code = "nui-internal-compiler-failure";
    diagnostic.source = "nuinuiCAD";
    surfaceDiagnosticsByUri.set(documentUri, [diagnostic]);
    refreshDiagnosticCollectionFor(affectedUris, false, automaticKeys);
    surfaceFeedbackDiagnostics.refreshSourceLocations();
    observationFeature.invalidateDocumentRuntime(documentUri);

    for (const session of sessions.forDocument(documentUri)) {
      if (session.document !== document || session.document.version !== documentVersion) continue;
      // Canvas already receives the unavailable graph publication. A sticky
      // compiler-failure message would forbid that renderer from accepting a
      // subsequent valid graph for the same Source version.
      if (graphOnly && session.surfaceKind === "canvas") continue;
      session.authoritativeDocumentVersion = null;
      session.compilerFailureDocumentVersion = documentVersion;
      session.compilerFailureMessage = message;
      if (session.surfaceKind === "canvas") {
        session.pendingCanvasNavigation = null;
        session.inFlightCanvasNavigation = null;
        session.pendingCanvasFocus = null;
        beginCanvasUpdate(session, documentVersion, true);
        terminateCanvasUpdate(session, documentVersion);
        surfaceFeedbackDiagnostics.markUnavailable(session.surfaceFeedbackSession, documentVersion, {
          id: "canvas-update-unavailable",
          severity: "error",
          message: `Canvas is unavailable because ${message}`
        });
      } else {
        session.graphRequired = true;
        session.graphContext = null;
        session.exportAvailability = null;
        outputPreviewFeature.refreshExportState(session);
        session.pendingReveal = null;
        session.inFlightRevealRequestId = null;
        session.latestRevealRequestId = null;
        if (session.surfaceFeedbackSession) {
          surfaceFeedbackDiagnostics.markUnavailable(session.surfaceFeedbackSession, documentVersion, {
            id: "output-preview-unavailable",
            severity: "error",
            message: `Output Preview is unavailable because ${message}`
          });
        }
      }
      if (session.surfaceKind === "canvas") postCanvasCompilerFailure(session);
      else if (session.surfaceFeedbackSession) {
        const incarnationId = surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession);
        if (!incarnationId) continue;
        void session.panel.webview.postMessage({
          type: "surfaceCompilerFailure",
          incarnationId,
          surface: session.surfaceKind,
          documentUri: hostDocumentUri,
          documentVersion,
          message
        } satisfies ExtensionToVscodeMessage);
      }
    }
  };
  const observeCanvasGraphPublication = (
    session: DocumentSession,
    publication: VscodeMultiDocumentGraphPublication
  ): void => {
    if (publication.hostDocumentUri !== session.hostDocumentUri) return;
    const nativeTimeline = nativeReleaseHostTimelines.get(session);
    if (nativeTimeline && publication.status === "current" && publication.graph.valid &&
        publication.documentVersion !== null && nativeTimeline.observeGraph(
          publication.documentVersion, publication.graph.revision, publication.graph.rootSource.normalizedSource
        )) {
      publishNativeReleaseHostTimeline(session, nativeTimeline);
    }
    const observationKey = JSON.stringify({
      documentVersion: publication.documentVersion,
      status: publication.status,
      graph: publication.status === "current" ? {
        rootDocumentId: publication.graph.rootDocumentId,
        revision: publication.graph.revision,
        sourceRevision: publication.graph.rootSource.sourceRevision,
        valid: publication.graph.valid
      } : null
    });
    if (session.canvasGraphObservationKey === observationKey) return;
    session.canvasGraphObservationKey = observationKey;
    updateCanvasReferenceCopyContext();
    updateCanvasMissingDefinitionContext();
    updateGeneratedSelectionContext();

    if (session.hoverProjection?.graph && publication !== session.hoverProjection.graph) {
      session.hoverProjection = undefined;
    }
    if (publication.status !== "current" || publication !== session.graphDiagnosticRequest?.publication) {
      clearCanvasReferenceCopy(session);
    }
    const documentVersion = publication.documentVersion ?? session.document.version;
    if (documentVersion !== session.document.version) return;
    if (publication.status === "invalidated" || publication.status === "building") {
      if (session.canvasGraphUpdateDocumentVersion !== documentVersion) {
        beginCanvasUpdate(session, documentVersion, true);
        session.canvasGraphUpdateDocumentVersion = documentVersion;
      }
      return;
    }
    if (publication.status === "unavailable") {
      session.canvasGraphUpdateDocumentVersion = undefined;
      session.canvasCurrentGraphIdentityKey = undefined;
      const current = surfaceFeedbackDiagnostics.currentCanvasUpdate(session.surfaceFeedbackSession);
      if (!current || current.documentVersion !== documentVersion) beginCanvasUpdate(session, documentVersion, true);
      terminateCanvasUpdate(session, documentVersion);
      return;
    }

    if (publication.status !== "current") return;
    session.canvasGraphUpdateDocumentVersion = undefined;
    const graphIdentity: VscodeCanvasFeedbackGraphIdentity = {
      hostDocumentUri: publication.graph.rootDocumentId,
      graphRevision: publication.graph.revision,
      sourceRevision: publication.graph.rootSource.sourceRevision
    };
    const graphIdentityKey = JSON.stringify([documentVersion, graphIdentity]);
    let update = surfaceFeedbackDiagnostics.currentCanvasUpdate(session.surfaceFeedbackSession);
    if (!update || update.documentVersion !== documentVersion) {
      if (session.canvasCurrentGraphIdentityKey !== graphIdentityKey || !publication.graph.valid) {
        update = beginCanvasUpdate(session, documentVersion, !publication.graph.valid);
      }
    }
    session.canvasCurrentGraphIdentityKey = graphIdentityKey;
    if (update && update.documentVersion === documentVersion) {
      surfaceFeedbackDiagnostics.setCanvasUpdateGraphIdentity(session.surfaceFeedbackSession, update, graphIdentity);
    }
    if (!publication.graph.valid) {
      session.canvasCurrentGraphIdentityKey = undefined;
      terminateCanvasUpdate(session, documentVersion);
    }
  };
  const publishCanvasLayerView = (session: DocumentSession, requestId?: number): void => {
    const proof = session.canvasLayerViewProof;
    if (!proof) return;
    void session.panel.webview.postMessage({
      type: "canvasLayerViewRestore", hostDocumentUri: session.hostDocumentUri,
      incarnationId: proof.incarnationId, frame: proof.frame, overlays: session.canvasLayerViewOverrides ?? [],
      ...(requestId === undefined ? {} : { requestId })
    } satisfies VscodeCanvasLayerViewRestore);
  };

  const canvasLayerViewAuthorityIsCurrent = (session: DocumentSession, frame: VscodeCanvasFrameIdentity): boolean => {
    const host = activeVscodeMultiDocumentHost();
    const state = host?.diagnosticsStateFor(session.document);
    if (state?.status !== "current" || state.documentVersion !== frame.documentVersion) return false;
    if (frame.graphIdentity) {
      const current = host?.canvasOpenMeasurementAuthorityFor?.(session.document);
      if (!current || current.documentVersion !== frame.documentVersion ||
          current.rootDocumentId !== session.hostDocumentUri || current.rootDocumentId !== frame.graphIdentity.hostDocumentUri ||
          current.graphRevision !== frame.graphIdentity.graphRevision || current.sourceRevision !== frame.graphIdentity.sourceRevision) return false;
    }
    if (state.owner === "multi-document") {
      const publication = currentCanvasGraphRuntimePublicationFor(session.document, state);
      return Boolean(publication?.graph.valid && !publication.canvasRuntime?.evaluationOnly &&
        session.hostDocumentUri === frame.graphIdentity?.hostDocumentUri &&
        publication.graph.revision === frame.graphIdentity.graphRevision &&
        publication.graph.rootSource.sourceRevision === frame.graphIdentity.sourceRevision);
    }
    return true;
  };

  const acceptCanvasFrameDrawn = (session: DocumentSession, message: VscodeCanvasFrameDrawn): void => {
    if (!isVscodeCanvasFrameDrawn(message) ||
        sessions.get(session.documentUri, "canvas") !== session ||
        !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
        !isOpenDocument(session.document) ||
        session.authoritativeDocumentVersion !== message.documentVersion ||
      session.document.version !== message.documentVersion ||
      session.compilerFailureDocumentVersion === message.documentVersion) return;
    const update = surfaceFeedbackDiagnostics.currentCanvasUpdate(session.surfaceFeedbackSession);
    if (!update || update.documentVersion !== message.documentVersion || update.generation !== message.updateGeneration) return;
    if (message.graphIdentity) {
      const current = activeVscodeMultiDocumentHost()?.canvasOpenMeasurementAuthorityFor?.(session.document);
      if (!current || message.graphIdentity.hostDocumentUri !== session.hostDocumentUri ||
          current.documentVersion !== message.documentVersion ||
          current.rootDocumentId !== message.graphIdentity.hostDocumentUri ||
          current.graphRevision !== message.graphIdentity.graphRevision ||
          current.sourceRevision !== message.graphIdentity.sourceRevision) return;
    }
    if (!surfaceFeedbackDiagnostics.completeCanvasUpdate(session.surfaceFeedbackSession, message)) return;
    const defaults = canvasLayerViewDefaults(message.layerSourceDefaults);
    if (!defaults || !canvasLayerViewAuthorityIsCurrent(session, message)) return;
    const { incarnationId, documentVersion, updateGeneration, sourceRevision, graphIdentity,
      evaluationRevision, evaluationRequestRevision } = message;
    const frame = { documentVersion, updateGeneration, sourceRevision, graphIdentity, evaluationRevision, evaluationRequestRevision };
    const previous = session.canvasLayerViewProof;
    session.canvasLayerViewProof = { incarnationId, frame, defaults,
      requestId: previous?.incarnationId === incarnationId ? previous.requestId : 0 };
    session.canvasLayerViewOverrides = (session.canvasLayerViewOverrides ?? []).filter(row =>
      !defaults.has(row.rowId) || defaults.get(row.rowId) === row.sourceVisible);
    publishCanvasLayerView(session);
    seamLengths.canvasChanged(session.document);
  };

  const graphHoverViewFor = (document: vscode.TextDocument, raw: string) =>
    activeVscodeMultiDocumentHost()?.peekSourceHoverGraph(document, raw);
  const currentCanvasHoverSource = (session: DocumentSession, incarnation: string, generation: number) => {
    const source = canvasHoverSourceByPanel.get(session.panel)?.source;
    if (!source || source.generation !== generation || source.document !== session.document ||
        source.version !== session.document.version || source.version !== session.authoritativeDocumentVersion ||
        session.hoverReady?.generation !== generation || session.hoverReady?.incarnation !== incarnation ||
        sessions.get(session.documentUri, "canvas") !== session || !session.panel.visible ||
        session.compilerFailureDocumentVersion === source.version ||
        compilerFailuresByDocument.get(session.document)?.documentVersion === source.version ||
        !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, incarnation)) return undefined;
    return source;
  };

  const receiveCanvasHover = (session: DocumentSession, message: VscodeCanvasHoverPublication): void => {
    if (!canvasHoverPositiveInteger(message.sequence) ||
        !canvasHoverPositiveInteger(message.sourceGeneration) || typeof message.incarnationId !== "string") return;
    const source = currentCanvasHoverSource(session, message.incarnationId, message.sourceGeneration);
    if (!source || message.documentVersion !== source.version ||
        (session.hoverSequence?.incarnation === message.incarnationId &&
          message.sequence <= session.hoverSequence.sequence)) return;
    session.hoverSequence = { incarnation: message.incarnationId, sequence: message.sequence };
    const stored = session.hoverProjection;
    if (stored) stored.readable = false;
    if (message.status === "revoked") return;
    if (message.status === "requalified") {
      if (!stored || stored.incarnation !== message.incarnationId || stored.builtAt !== message.builtAt ||
          stored.source.document !== source.document || stored.source.version !== source.version ||
          stored.source.raw !== source.raw ||
          (stored.graph && latestVscodeMultiDocumentGraphPublicationFor(session.documentUri) !== stored.graph) ||
          (stored.rustRequest && session.graphDiagnosticRequest !== stored.rustRequest)) return;
      const local = openDocumentAnalysis.peekSourceHover(session.document, source.raw);
      if (!local || stored.view !== (local.hasImports || stored.rustRequest
        ? activeVscodeMultiDocumentHost()?.peekSourceHoverGraph(session.document, source.raw, { receiveCompletionWhilePending: true })
        : local)) return;
      stored.source = source;
      stored.readable = true;
      return;
    }
    session.hoverProjection = undefined;
    if (message.status !== "current" || !message.evaluation || typeof message.evaluation !== "object") return;

    const local = openDocumentAnalysis.peekSourceHover(session.document, source.raw);
    if (!local) return;
    const evaluation = message.evaluation;
    let view: DslHoverQueryView | undefined;
    let graph: NonNullable<DocumentSession["hoverProjection"]>["graph"];
    let rustRequest: CanvasGraphDiagnosticRequest | undefined;
    let owners: ReadonlyMap<string, string>;
    if (evaluation.kind === "local") {
      if (evaluation.association !== undefined) {
        const publication = latestVscodeMultiDocumentGraphPublicationFor(session.documentUri);
        if (publication?.status !== "current" || publication.documentVersion !== source.version ||
            !publication.graph.valid || publication.graph.rootSource.normalizedSource !== local.source.normalizedSource ||
            (publication.canvasRuntime && !publication.canvasRuntime.identityOnly) ||
            !publication.hostDocumentUri ||
            !currentCanvasHoverGraphIdentity(evaluation.association, {
              hostDocumentUri: publication.hostDocumentUri, graphRevision: publication.graph.revision,
              sourceRevision: publication.graph.rootSource.sourceRevision
            })) return;
        graph = publication;
      }
      if (local.hasImports && !graph) return;
      view = local.hasImports
        ? activeVscodeMultiDocumentHost()?.peekSourceHoverGraph(session.document, source.raw, { receiveCompletionWhilePending: true })
        : local;
      if (!view) return;
      owners = localCanvasHoverOwners(view.artifact);
    } else if (evaluation.kind === "graph") {
      graph = currentCanvasGraphRuntimePublicationFor(session.document) ?? undefined;
      rustRequest = session.graphDiagnosticRequest;
      view = activeVscodeMultiDocumentHost()?.peekSourceHoverGraph(session.document, source.raw, { receiveCompletionWhilePending: true });
      if (!graph?.canvasRuntime || !graph.hostDocumentUri || !view || !rustRequest ||
          rustRequest.resultFingerprint === null || rustRequest.publication !== graph ||
          rustRequest.id !== evaluation.rustRequestId ||
          !currentCanvasHoverGraphIdentity(evaluation.graph, {
            hostDocumentUri: graph.hostDocumentUri, graphRevision: graph.graph.revision,
            sourceRevision: graph.graph.rootSource.sourceRevision
          })) return;
      owners = graphCanvasHoverOwners(graph.canvasRuntime);
    } else return;
    const presentations = canvasHoverProjectionFor(message.targets, owners, view.geometryElement);
    if (!presentations) return;
    session.hoverProjection = { view, source, incarnation: message.incarnationId, builtAt: message.sequence,
      readable: true, presentations, graph, rustRequest };
    void session.panel.webview.postMessage({
      type: "canvasHoverReceipt", sourceGeneration: source.generation, documentVersion: source.version,
      incarnationId: message.incarnationId, builtAt: message.sequence
    } satisfies ExtensionToVscodeMessage);
  };

  const hoverFeature = registerNuiHoverFeature({
    prepareSourceViews: () => openDocumentAnalysis.enableSourceHover(),
    sourceViewFor: (document, rawSource) => openDocumentAnalysis.peekSourceHover(document, rawSource),
    graphViewFor: graphHoverViewFor,
    presentationFor: (document, rawSource, view, elementId) => {
      const session = sessions.get(document.uri.toString(), "canvas");
      const projection = session?.hoverProjection;
      if (!session || session.document !== document || !projection?.readable || projection.view !== view ||
          projection.source.raw !== rawSource ||
          currentCanvasHoverSource(session, projection.incarnation, projection.source.generation) !== projection.source ||
          (projection.graph && latestVscodeMultiDocumentGraphPublicationFor(session.documentUri) !== projection.graph) ||
          (projection.rustRequest && session.graphDiagnosticRequest !== projection.rustRequest)) return undefined;
      return projection.presentations.get(elementId);
    },
    displayLanguageFor: extensionDisplayLanguage
  });

  const observationHostFacts = (
    documents = vscode.workspace.textDocuments.filter(isSupportedNuiDocument)
  ): VscodeObservationHostFacts[] => {
    const activeSourceEditor = activeNuiTextEditorForCommand();
    const activeCanvasSession = activeCanvasSessionForOpenCommand();
    const activeOutputPreviewSession = activeOutputPreviewSessionForOpenCommand();

    return documents.map((document) => {
      const documentUri = documentKey(document);
      const sourceEditorIsActive = activeSourceEditor !== undefined && sameDocument(activeSourceEditor.document, document);
      const canvasIsActive = activeCanvasSession !== null && sameDocument(activeCanvasSession.document, document);
      const outputPreviewIsActive = activeOutputPreviewSession !== null && sameDocument(activeOutputPreviewSession.document, document);
      const selection = sourceEditorIsActive ? activeSourceEditor.selection : null;

      return {
        documentUri,
        documentPath: document.fileName,
        documentVersion: document.version,
        isDirty: document.isDirty,
        activeSurface: sourceEditorIsActive
          ? "source"
          : canvasIsActive
            ? "canvas"
            : outputPreviewIsActive
              ? "outputPreview"
              : "none",
        sourceSelection: selection
          ? {
              anchor: { line: selection.anchor.line, character: selection.anchor.character },
              active: { line: selection.active.line, character: selection.active.character },
              start: { line: selection.start.line, character: selection.start.character },
              end: { line: selection.end.line, character: selection.end.character },
              isEmpty: selection.anchor.line === selection.active.line &&
                selection.anchor.character === selection.active.character
            }
          : null,
        canvasSessionPresent: sessions.get(documentUri, "canvas") !== undefined,
        outputPreviewSessionPresent: sessions.get(documentUri, "outputPreview") !== undefined
      } satisfies VscodeObservationHostFacts;
    });
  };

  const observationHostDocuments = (): VscodeObservationHostDocument[] => {
    const documents = vscode.workspace.textDocuments.filter(isSupportedNuiDocument);
    const factsByUri = new Map(observationHostFacts(documents).map((facts) => [facts.documentUri, facts]));
    return documents.flatMap((document) => {
      const facts = factsByUri.get(documentKey(document));
      if (!facts) return [];
      const analysis = openDocumentAnalysis.peek(document);
      const sourceText = document.getText();
      return [{
        ...facts,
        diagnostics: analysis?.getSource() === sourceText ? analysis.getDiagnostics() : []
      }];
    });
  };

  const observationFeature = registerVscodeObservationFeature({
    hostDocuments: observationHostDocuments,
    hostFacts: () => observationHostFacts()
  });

  const compilerDiagnosticOpenListener = vscode.workspace.onDidOpenTextDocument((document) => {
    publishCompilerDiagnostics(document);
  });
  const compilerDiagnosticChangeListener = vscode.workspace.onDidChangeTextDocument((event) => {
    if (!isSupportedNuiDocument(event.document) || !openDocumentAnalysis.isOpen(event.document)) return;
    if (event.contentChanges.length > 0) {
      const key = documentKey(event.document);
      unusedItemsRequestByDocument.delete(event.document);
      if (explicitUnusedItemsByUri.delete(key)) refreshDiagnosticCollectionFor(new Set([key]));
      openDocumentAnalysis.clearRuntimeDiagnostics(event.document);
      observationFeature.invalidateDocumentRuntime(key);
      handleCoordinatePointConversionDocumentChange(event.document);
      handleInlineModuleDocumentChange(event.document);
      handleExtractModuleDocumentChange(event.document);
    }
    publishCompilerDiagnostics(event.document);
  });
  const compilerDiagnosticCloseListener = vscode.workspace.onDidCloseTextDocument((document) => {
    if (!isSupportedNuiDocument(document)) return;
    if (vscode.workspace.textDocuments.some(candidate =>
      candidate !== document && documentKey(candidate) === documentKey(document)
    )) return;
    handleInlineModuleDocumentClose(document);
    handleExtractModuleDocumentClose(document);
    const key = documentKey(document);
    unusedItemsRequestByDocument.delete(document);
    explicitUnusedItemsByUri.delete(key);
    const previousMultiDocumentDiagnostics = multiDocumentDiagnosticsByRoot.get(key);
    const affectedUris = new Set<string>([
      key,
      ...(previousMultiDocumentDiagnostics?.keys() ?? [])
    ]);
    const closedAutomatic = automaticUnusedByRoot.get(key);
    const automaticKeys = new Set(closedAutomatic?.document === document ? closedAutomatic.targetKeys : []);
    if (closedAutomatic?.document === document) automaticUnusedByRoot.delete(key);
    const canonical = installedDiagnosticIdentity.get(document) ?? activeVscodeMultiDocumentHost()?.installedDiagnosticTargetId?.(document);
    if (canonical !== undefined) automaticKeys.add(String(canonical));
    automaticKeys.add(key);
    multiDocumentDiagnosticsByRoot.delete(key);
    surfaceDiagnosticsByUri.delete(key);
    retainedNonAutomaticDiagnostics.delete(key);
    compilerFailuresByDocument.delete(document);
    compilerDiagnosticCollection.delete(document.uri);
    affectedUris.delete(key);
    if ([...multiDocumentDiagnosticsByRoot.values()].some((byUri) => byUri.has(key))) {
      affectedUris.add(key);
    }
    refreshDiagnosticCollectionFor(affectedUris, false, automaticKeys);
    surfaceFeedbackDiagnostics.refreshSourceLocations();
    observationFeature.removeDocument(key);
    handleCoordinatePointConversionDocumentClose(document);
  });
  const completionProvider = vscode.languages.registerCompletionItemProvider(
    nuiCompletionSelector,
    createNuiCompletionProvider(languageAnalysisSessionFor),
    ...nuiCompletionTriggerCharacters
  );
  const signatureHelpProvider = vscode.languages.registerSignatureHelpProvider(
    nuiSignatureHelpSelector,
    createNuiSignatureHelpProvider(languageAnalysisSessionFor),
    ...nuiSignatureHelpTriggerCharacters
  );
  const definitionProvider = vscode.languages.registerDefinitionProvider(
    nuiDefinitionSelector,
    createNuiDefinitionProvider(languageAnalysisSessionFor)
  );
  const renameProvider = vscode.languages.registerRenameProvider(
    nuiRenameSelector,
    createNuiRenameProvider(languageAnalysisSessionFor)
  );
  const referenceProvider = vscode.languages.registerReferenceProvider(
    nuiReferenceSelector,
    createNuiReferenceProvider(languageAnalysisSessionFor)
  );
  // Add the read-only TypeScript Named provider after the legacy language
  // providers. Their existing registration and native TS fallbacks are not
  // replaced by Canvas/source authority.
  typeScriptCanvas.registerNamedSourceProviders();
  const choiceQuickFixProvider = vscode.languages.registerCodeActionsProvider(
    nuiChoiceQuickFixSelector,
    createNuiChoiceQuickFixProvider(languageAnalysisSessionFor),
    { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }
  );
  const foldingProvider = vscode.languages.registerFoldingRangeProvider(
    nuiFoldingSelector,
    createNuiFoldingProvider(languageAnalysisSessionFor)
  );
  const formattingProviderRegistrations = registerNuiFormattingProviders();
  const nativeDocumentSymbolProvider = createNuiDocumentSymbolProvider(languageAnalysisSessionFor);
  const documentSymbolProvider = vscode.languages.registerDocumentSymbolProvider(
    nuiDocumentSymbolSelector,
    nativeDocumentSymbolProvider
  );
  const documentSymbolCacheCloseListener = vscode.workspace.onDidCloseTextDocument((document) => {
    nativeDocumentSymbolProvider.invalidateDocument(document);
  });
  let colorProviderRegistration: vscode.Disposable | null = null;
  const refreshColorProvider = (): void => {
    colorProviderRegistration?.dispose();
    colorProviderRegistration = vscode.languages.registerColorProvider(
      nuiColorSelector,
      createNuiColorProvider(
        languageAnalysisSessionFor,
        canvasThemeWarningFeature.currentCanvasTheme
      )
    );
  };
  refreshNativeColorProvider = refreshColorProvider;
  const colorProviderLifecycle: vscode.Disposable = {
    dispose: () => {
      colorProviderRegistration?.dispose();
      colorProviderRegistration = null;
    }
  };
  refreshColorProvider();
  context.subscriptions.push(
    findUnusedItemsCommand,
    unusedItemsLifecycle,
    compilerDiagnosticCollection,
    surfaceFeedbackDiagnostics,
    observationFeature,
    canvasThemeWarningFeature,
    compilerDiagnosticOpenListener,
    compilerDiagnosticChangeListener,
    compilerDiagnosticCloseListener,
    ...(multiDocumentDiagnosticsListener ? [multiDocumentDiagnosticsListener] : []),
    ...(savedDiagnosticObservationListener ? [savedDiagnosticObservationListener] : []),
    hoverFeature,
    completionProvider,
    colorProviderLifecycle,
    signatureHelpProvider,
    definitionProvider,
    renameProvider,
    referenceProvider,
    choiceQuickFixProvider,
    foldingProvider,
    ...formattingProviderRegistrations,
    documentSymbolProvider,
    documentSymbolCacheCloseListener
  );
  for (const document of vscode.workspace.textDocuments) publishCompilerDiagnostics(document);

  const resync = (session: DocumentSession): void => {
    session.pendingCanvasFocus = null;
    if (sessions.get(session.documentUri, "canvas") !== session || !isOpenDocument(session.document)) return;
    session.authoritativeDocumentVersion = null;
    canvasThemeWarningFeature.invalidateCanvasSession({
      sessionToken: session,
      sessionDocumentUri: session.documentUri
    });
    postAuthoritativeDocument(session.panel, session.document, imageResourcesFor(session.panel, session.document));
  };

  const canvasNavigationSourceReady = (session: DocumentSession): boolean =>
    sessions.get(session.documentUri, "canvas") === session &&
    session.panel.visible &&
    session.webviewReady &&
    surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession) !== null &&
    session.authoritativeDocumentVersion === session.document.version;

  const deliverPendingCanvasNavigation = (session: DocumentSession): void => {
    const pending = session.pendingCanvasNavigation;
    if (!pending) return;
    const { request, sourceAnchor } = pending;
    if (
      request.documentVersion !== session.document.version ||
      (sourceAnchor && (
        vscode.window.activeTextEditor !== sourceAnchor.editor ||
        !sameDocument(sourceAnchor.editor.document, session.document) ||
        sourceAnchor.editor.document.getText() !== sourceAnchor.rawSource ||
        normalizedOffsetFromRaw(sourceAnchor.rawSource, sourceAnchor.editor.document.offsetAt(sourceAnchor.editor.selection.active))
          !== request.normalizedSourceOffset
      ))
    ) {
      session.pendingCanvasNavigation = null;
      return;
    }
    if (
      !canvasNavigationSourceReady(session) ||
      canvasCommitsInFlight.has(session)
    ) return;
    session.pendingCanvasNavigation = null;
    session.pendingCanvasFocus = null;
    session.inFlightCanvasNavigation = {
      requestId: request.requestId,
      documentVersion: request.documentVersion,
      graphRevision: request.graphRevision,
      focusSent: false
    };
    void session.panel.webview.postMessage(request satisfies ExtensionToVscodeMessage);
  };

  const ordinaryDefinitionObservation = (session: DocumentSession) =>
    vscodeObservationState.cachedSnapshot().documents.find(doc => doc.documentUri === session.documentUri)?.canvas;
  const ordinaryDefinitionGraph = (session: DocumentSession) => {
    const state = activeVscodeMultiDocumentHost()?.diagnosticsStateFor(session.document);
    return state?.status === "current" && state.owner === "multi-document" &&
      currentCanvasGraphRuntimePublicationFor(session.document, state)?.graph.valid
      ? state.snapshot : undefined;
  };
  const presentDirtyCanvasDefinition = async (
    proof: CanvasDefinitionDirtyDependencyProof | undefined, noticeIsCurrent: () => boolean
  ): Promise<void> => {
    if (proof && noticeIsCurrent() && await proof() && noticeIsCurrent()) {
      void vscode.window.showErrorMessage(canvasPresentationTextFor(
        "canvas.sourceDefinitionDirtyDependency", extensionDisplayLanguage()
      ));
    }
  };

  const matchesOpenCanvasDefinitionRoot = (
    session: DocumentSession,
    target: VscodeCanvasSourceDefinitionTarget
  ): boolean =>
    target.sourceIdentity.kind === "root-current" &&
    String(target.sourceIdentity.documentId) === session.hostDocumentUri &&
    target.targetUri.toString() === session.documentUri &&
    documentKey(session.document) === session.documentUri &&
    openDocumentAnalysis.isOpen(session.document) &&
    target.rootAuthorityIsCurrent?.() === true;

  const beginGeneratedSourceDefinition = async (
    session: DocumentSession,
    pending: NonNullable<DocumentSession["pendingSourceDefinitionRequest"]>,
    message: Extract<VscodeToExtensionMessage, { type: "canvasSourceDefinitionResult" }>
  ): Promise<void> => {
    const { generated: proof, focus } = pending;
    if (!proof || !focus || pending.received || message.generatedGeneration !== proof.generation ||
        message.documentVersion !== proof.documentVersion || !message.runtimeElementId) return;
    pending.received = true;
    const requestIsCurrent = () => session.pendingSourceDefinitionRequest === pending &&
      session.generatedSelection === proof && nextNavigationRequestId === message.requestId + 1 &&
      currentNativeGeneratedSelection(session) === proof;
    const host = activeVscodeMultiDocumentHost();
    const beforeNativeFocus = focus.observe;
    if (!requestIsCurrent() || !beforeNativeFocus()) return;
    const localPublication = proof.localGraph ? latestVscodeMultiDocumentGraphPublicationFor(session.documentUri) : null;
    const identityOnly = localPublication?.status === "current" && localPublication.canvasRuntime?.identityOnly === true;
    if (proof.graph) {
      if (message.runtimeElementId !== proof.templateElementId) return;
      const accepted = currentCanvasReferenceCopyGraph(session, { graph: proof.graph });
      if (!accepted?.compiled.document) return;
      const { document } = accepted.compiled;
      const { result } = accepted;
      const evaluation = result.decoded ??= evaluationPayloadToResult(result.payload);
      const eligibility = result.generatedEligibility ??= canvasGeneratedSelectionEligibility({
        elements: document.elements,
        evaluation, showCanvasPoints: true
      }, indexGeneratedCanvasSelection({ elements: document.elements, evaluation, frame: {} }));
      const occurrence = eligibility.get(proof.generatedElementId);
      if (!occurrence || occurrence.templateElementId !== proof.templateElementId ||
          occurrence.elementType !== proof.elementType || occurrence.ordinal !== proof.ordinal ||
          occurrence.occurrencePath.length !== proof.occurrencePath.length ||
          !occurrence.occurrencePath.every((step, index) =>
            step.iterationIndex === proof.occurrencePath[index]?.iterationIndex &&
            step.templateForGroupId === proof.occurrencePath[index]?.templateForGroupId)) return;
    } else if (identityOnly) {
      if (!localPublication.canvasRuntime?.sourceElementRuntimeIdsByStatementIndex?.some(([index, id]) =>
          index === proof.templateStatementIndex && id === message.runtimeElementId)) return;
    } else if (message.runtimeElementId !== proof.templateElementId) return;
    const graph = proof.graph ?? proof.localGraph;
    const noticeIsCurrent = () => requestIsCurrent() && beforeNativeFocus() &&
      pending.noticeIsCurrent?.(message.runtimeElementId!, proof.documentVersion) === true;
    const graphIsCurrent = async (report?: (proof: CanvasDefinitionDirtyDependencyProof) => void) => requestIsCurrent() &&
      (!graph || Boolean(await host?.isCanvasGraphCommitAuthorityCurrent(session.document, graph, report))) &&
      requestIsCurrent();
    let dirtyDependency: CanvasDefinitionDirtyDependencyProof | undefined;
    if (!await graphIsCurrent(noticeIsCurrent() ? proof => { dirtyDependency = proof; } : undefined)) {
      await presentDirtyCanvasDefinition(dirtyDependency, noticeIsCurrent);
      if (session.pendingSourceDefinitionRequest === pending) session.pendingSourceDefinitionRequest = null;
      return;
    }
    if (!beforeNativeFocus()) return;

    const targetDocument = session.document;
    const rootSource = targetDocument.getText();
    const rootNormalizedSource = normalizedSourceFor(rootSource);
    let normalizedSource = proof.normalizedSource;
    let range = message.range;
    let rootAuthorityIsCurrent: (() => boolean) | undefined;
    let revalidateSourceAuthority: (() => Promise<boolean>) | undefined;
    if (proof.graph || identityOnly) {
      if (!host) return;
      const resolution = await host.canvasSourceDefinitionFor(
        session.document, message.runtimeElementId, { requireCurrentSnapshot: true }
      );
      if (!requestIsCurrent() || !beforeNativeFocus()) return;
      if (resolution.handled) {
        // All generated definitions navigate to the root document. The
        // qualified query redirects imported Module bodies to its callee.
        if (!resolution.value || !matchesOpenCanvasDefinitionRoot(session, resolution.value)) return;
        const target = resolution.value;
        normalizedSource = target.normalizedSource;
        range = target.range;
        rootAuthorityIsCurrent = target.rootAuthorityIsCurrent;
        revalidateSourceAuthority = target.revalidateSourceAuthority;
      } else return; // A qualified graph cannot fall back to a local range.
    }
    if (!range || !requestIsCurrent() || !beforeNativeFocus()) return;
    const targetNormalizedRange = range;
    const targetVersion = targetDocument.version;
    const targetIsCurrent = () => openDocumentAnalysis.isOpen(targetDocument) &&
      targetDocument.version === targetVersion && targetDocument.getText() === rootSource &&
      rootNormalizedSource === normalizedSource &&
      normalizedRangeIsSafe(targetDocument, targetNormalizedRange) &&
      rootAuthorityIsCurrent?.() !== false;
    const allAuthoritiesCurrent = async () => await graphIsCurrent() &&
      (!revalidateSourceAuthority || await revalidateSourceAuthority()) && requestIsCurrent() && targetIsCurrent();
    if (!await allAuthoritiesCurrent() || !beforeNativeFocus()) return;

    const placement = canvasDefinitionPlacementFor(targetDocument, session.document);
    if (!focus.beginTransfer(targetDocument, placement)) return;
    let editor: vscode.TextEditor;
    try {
      editor = await vscode.window.showTextDocument(targetDocument, {
        viewColumn: placement.column, preserveFocus: false, preview: false
      });
    } catch {
      return;
    }
    if (!focus.bindSource(editor)) return;
    const editorIsCurrent = focus.observe;
    if (!editorIsCurrent() || !await allAuthoritiesCurrent() || !editorIsCurrent()) return;

    pending.confirmGenerated = async () => {
      if (!editorIsCurrent() || !await allAuthoritiesCurrent() || !editorIsCurrent()) return;
      const targetRange = vscodeRangeForNormalized(targetDocument, targetDocument.getText(), targetNormalizedRange);
      // No awaits between the final guard and the Source-side effects.
      editor.selection = new vscode.Selection(targetRange.start, targetRange.start);
      canvasFreePointAtPointerFeature?.setExplicitSourceAuthoringPosition(targetDocument, {
        documentVersion: targetVersion, line: targetRange.start.line, character: targetRange.start.character
      });
      editor.revealRange(targetRange, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
      try {
        await vscode.commands.executeCommand("editor.unfold");
      } catch {
        // The guarded navigation is already complete; folding is auxiliary.
      }
    };
    void session.panel.webview.postMessage({
      type: "canvasGeneratedDefinitionConfirm", requestId: message.requestId, generation: proof.generation,
      runtimeElementId: message.runtimeElementId, localRange: message.range
    } satisfies ExtensionToVscodeMessage);
  };

  const handleCanvasSourceDefinitionResult = async (
    session: DocumentSession,
    message: Extract<VscodeToExtensionMessage, { type: "canvasSourceDefinitionResult" }>
  ): Promise<void> => {
    if (
      session.pendingSourceDefinitionRequest?.requestId !== message.requestId ||
      !session.panel.active ||
      canvasCommitsInFlight.has(session)
    ) return;
    const pending = session.pendingSourceDefinitionRequest;
    if (pending.generated) {
      await beginGeneratedSourceDefinition(session, pending, message);
      return;
    }
    if (message.generatedGeneration !== undefined) return;
    session.pendingSourceDefinitionRequest = null;
    if (
      message.documentVersion === null ||
      session.document.version !== message.documentVersion
    ) return;

    const sourceDefinitionRequestIsCurrent = () =>
      pending.ordinarySelectionIsCurrent?.() === true && nextNavigationRequestId === message.requestId + 1 &&
      sessions.get(session.documentUri, "canvas") === session &&
      session.document.version === message.documentVersion &&
      !canvasCommitsInFlight.has(session);
    if (!sourceDefinitionRequestIsCurrent()) return;
    const beginInactiveTransfer = (document: vscode.TextDocument, placement: CanvasDefinitionPlacement) => {
      // A delayed Host lookup must not open Source or replace a newer focus guard.
      if ((!placement.group && !pending.draftShortcut) || !sourceDefinitionRequestIsCurrent()) return undefined;
      const focus = pending.draftShortcut ? pending.draftFocus : generatedDefinitionFocusFor(session.panel);
      if (!focus?.beginTransfer(document, placement)) return undefined;
      inactiveDefinitionTransfer = { requestId: message.requestId, focus };
      return focus;
    };

    const activeHost = activeVscodeMultiDocumentHost();
    if (activeHost) {
      if (!message.runtimeElementId) return;
      const runtimeElementId = message.runtimeElementId;
      const documentVersion = message.documentVersion;
      const noticeIsCurrent = () => pending.noticeIsCurrent?.(runtimeElementId, documentVersion) === true;
      let dirtyDependency: CanvasDefinitionDirtyDependencyProof | undefined;
      const resolveDraft = async (): Promise<VscodeCanvasSourceDefinitionTarget | undefined> => {
        const stamp = message.partialGraph;
        if (!pending.draftShortcut || !stamp || pending.draftIdle?.() !== true ||
            ordinaryDefinitionObservation(session)?.selectedElementIds[0] !== runtimeElementId) return;
        const current = () => {
          if (!sourceDefinitionRequestIsCurrent() || activeVscodeMultiDocumentHost() !== activeHost ||
              pending.draftIdle?.() !== true || referencePickFeature.isActiveFor(session.document) || pending.draftFocus?.observe() !== true ||
              ordinaryDefinitionObservation(session)?.selectedElementIds[0] !== runtimeElementId) return null;
          const state = activeHost.diagnosticsStateFor(session.document);
          if (state?.status !== "current" || state.owner !== "multi-document") return null;
          const runtime = currentCanvasGraphRuntimePublicationFor(session.document, state)?.canvasRuntime;
          const accepted = currentCanvasReferenceCopyGraph(session, { graph: stamp });
          if (!runtime?.unassignedReferenceDraft || !runtime.evaluationOnly || !runtime.partialEvaluation ||
              !accepted || accepted.compiled !== state.snapshot.compiled) return null;
          return { snapshot: state.snapshot, accepted };
        };
        const authority = current();
        if (!authority) return;
        const { snapshot, accepted } = authority;
        const evaluation = accepted.result.decoded ??= evaluationPayloadToResult(accepted.result.payload);
        const target = canvasDraftSourceDefinitionTarget(accepted.compiled, snapshot.graph, evaluation, runtimeElementId);
        if (!target) return;
        const rootIsCurrent = () => {
          const now = current();
          return now?.snapshot === snapshot && now.accepted.result === accepted.result;
        };
        const check = async () => {
          if (!rootIsCurrent()) return false;
          const saved = await activeHost.verifySavedUnassignedPickGraph(session.document, snapshot);
          return Boolean(saved?.() && rootIsCurrent());
        };
        if (!await check()) return;
        return {
          normalizedSource: snapshot.graph.rootSource.normalizedSource, sourceIdentity: target.source, range: target.range,
          targetUri: session.document.uri, rootAuthorityIsCurrent: rootIsCurrent, revalidateSourceAuthority: check
        };
      };
      const resolved = pending.draftShortcut || message.partialGraph
        ? { handled: true as const, value: await resolveDraft() }
        : pending.ordinaryNoticeGraph && noticeIsCurrent()
        ? await activeHost.canvasSourceDefinitionFor(session.document, runtimeElementId, {
          requireCurrentSnapshot: false,
          expectedDirtyDependencyGraph: pending.ordinaryNoticeGraph,
          reportDirtyDependency: proof => { dirtyDependency = proof; }
        })
        : await activeHost.canvasSourceDefinitionFor(session.document, runtimeElementId);
      if (sessions.get(session.documentUri, "canvas") !== session) return;
      if (resolved.handled) {
        if (!resolved.value) {
          await presentDirtyCanvasDefinition(dirtyDependency, noticeIsCurrent);
          return;
        }
        const target = resolved.value;
        const redirected = target.revalidateSourceAuthority;
        const rootSource = target.sourceIdentity.kind === "root-current" ? session.document.getText() : undefined;
        const requestIsCurrent = () => sourceDefinitionRequestIsCurrent() &&
          (rootSource === undefined || (session.document.getText() === rootSource &&
            matchesOpenCanvasDefinitionRoot(session, target)));
        let targetDocument = session.document;
        if (rootSource === undefined) {
          try {
            targetDocument = await vscode.workspace.openTextDocument(target.targetUri);
          } catch {
            return;
          }
        }
        if (
          !requestIsCurrent() ||
          normalizedSourceFor(targetDocument.getText()) !== target.normalizedSource ||
          (target.sourceIdentity.kind === "dependency-saved" && targetDocument.isDirty) ||
          !normalizedRangeIsSafe(targetDocument, target.range)
        ) return;
        if (redirected && (!requestIsCurrent() || !(await redirected()) ||
            !requestIsCurrent() || !session.panel.active)) return;
        const targetRange = vscodeRangeForNormalized(
          targetDocument,
          targetDocument.getText(),
          target.range
        );
        const placement = canvasDefinitionPlacementFor(targetDocument, session.document);
        const deferredSelection = redirected || rootSource !== undefined || placement.group || pending.ordinarySelectionIsCurrent !== undefined;
        const focus = beginInactiveTransfer(targetDocument, placement);
        if ((placement.group || pending.draftShortcut) && !focus) return;
        let editor: vscode.TextEditor | undefined;
        try {
          editor = await vscode.window.showTextDocument(targetDocument, {
            viewColumn: placement.column,
            preserveFocus: false,
            preview: false,
            ...(deferredSelection
              ? {} : { selection: new vscode.Range(targetRange.start, targetRange.start) })
          });
        } catch {
          return;
        }
        if (
          !editor ||
          (focus && !focus.bindSource(editor)) ||
          (rootSource !== undefined && (editor.document !== session.document || !requestIsCurrent())) ||
          normalizedSourceFor(targetDocument.getText()) !== target.normalizedSource ||
          (target.sourceIdentity.kind === "dependency-saved" && targetDocument.isDirty)
        ) return;
        if (deferredSelection) {
          // Opening the editor is asynchronous. Do not move its caret until
          // the original graph-backed request and destination are still exact.
          if (!requestIsCurrent() || (redirected && !(await redirected())) || !requestIsCurrent() ||
              focus?.observe() === false) return;
          editor.selection = new vscode.Selection(targetRange.start, targetRange.start);
        }
        try {
          await vscode.commands.executeCommand("editor.unfold");
        } catch {
          return;
        }
        if (!requestIsCurrent() || (redirected && (!(await redirected()) || !requestIsCurrent())) ||
            focus?.observe() === false) return;
        canvasFreePointAtPointerFeature?.setExplicitSourceAuthoringPosition(targetDocument, {
          documentVersion: targetDocument.version,
          line: targetRange.start.line,
          character: targetRange.start.character
        });
        editor.revealRange(targetRange, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
        return;
      }
    }

    // The Host can decline after a newer request already showed Source.
    // Check ownership before selecting any placement, not just inactive reuse.
    if (!sourceDefinitionRequestIsCurrent() || !message.range ||
        !normalizedRangeIsSafe(session.document, message.range)) return;
    const placement = canvasDefinitionPlacementFor(session.document);
    const focus = beginInactiveTransfer(session.document, placement);
    if (placement.group && !focus) return;
    const range = vscodeRangeForNormalized(session.document, session.document.getText(), message.range);
    let editor: vscode.TextEditor | undefined;
    try {
      editor = await vscode.window.showTextDocument(session.document, {
        viewColumn: placement.column,
        preserveFocus: false,
        preview: false,
        ...(placement.group || pending.ordinarySelectionIsCurrent ? {} : { selection: new vscode.Range(range.start, range.start) })
      });
    } catch {
      return;
    }
    if (!editor || !sourceDefinitionRequestIsCurrent() || (focus && !focus.bindSource(editor))) return;
    if (placement.group || pending.ordinarySelectionIsCurrent) editor.selection = new vscode.Selection(range.start, range.start);
    try {
      await vscode.commands.executeCommand("editor.unfold");
    } catch {
      return;
    }
    if (!sourceDefinitionRequestIsCurrent() || focus?.observe() === false) return;
    canvasFreePointAtPointerFeature?.setExplicitSourceAuthoringPosition(session.document, {
      documentVersion: message.documentVersion,
      line: range.start.line,
      character: range.start.character
    });
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  };

  const flushPendingCanvasFocus = (session: DocumentSession): void => {
    const pending = session.pendingCanvasFocus;
    const inFlight = session.inFlightCanvasNavigation;
    if (!pending) return;
    if (!inFlight || inFlight.requestId !== pending.requestId) {
      session.pendingCanvasFocus = null;
      return;
    }
    if (!session.panel.active || !canvasNavigationSourceReady(session)) return;
    if (inFlight.focusSent) {
      session.pendingCanvasFocus = null;
      return;
    }
    session.pendingCanvasFocus = null;
    inFlight.focusSent = true;
    void session.panel.webview.postMessage({ type: "focusCanvas", requestId: pending.requestId } satisfies ExtensionToVscodeMessage);
  };

  const handleCanvasNavigationResult = (
    session: DocumentSession,
    message: Extract<VscodeToExtensionMessage, { type: "canvasNavigationResult" }>
  ): void => {
    const inFlight = session.inFlightCanvasNavigation;
    if (!inFlight || inFlight.requestId !== message.requestId || !canvasNavigationSourceReady(session)) return;
    if (message.status === "resolved") {
      if (
        session.document.version !== inFlight.documentVersion ||
        canvasCommitsInFlight.has(session)
      ) {
        session.pendingCanvasFocus = null;
        session.inFlightCanvasNavigation = null;
        return;
      }
      presentRevealInCanvasOutcome({ status: "resolved", degradations: message.degradations });
      if (inFlight.focusSent) return;
      session.pendingCanvasFocus = { requestId: message.requestId };
      revealExistingCanvas(session.panel, false);
      flushPendingCanvasFocus(session);
      return;
    }
    if (message.status === "focused") {
      session.pendingCanvasFocus = null;
      session.inFlightCanvasNavigation = null;
      return;
    }
    session.pendingCanvasFocus = null;
    session.inFlightCanvasNavigation = null;
    const currentGraph = message.hiddenLayers && inFlight.graphRevision !== undefined
      ? latestVscodeMultiDocumentGraphPublicationFor(session.documentUri) : undefined;
    const layerEvidenceCurrent = session.document.version === inFlight.documentVersion &&
      !canvasCommitsInFlight.has(session) && (inFlight.graphRevision === undefined ||
        (currentGraph?.status === "current" && currentGraph.graph.revision === inFlight.graphRevision));
    if (!message.hiddenLayers || layerEvidenceCurrent) {
      presentRevealInCanvasOutcome({
        status: "failed", reason: message.reason,
        ...(message.hiddenLayers ? { hiddenLayers: message.hiddenLayers } : {})
      });
    }
    deliverPendingCanvasNavigation(session);
  };

  const activeColorThemeListener = vscode.window.onDidChangeActiveColorTheme(() => {
    activeCanvasThemeGeneration += 1;
    canvasThemeWarningFeature.invalidateCanvasThemeGeneration(activeCanvasThemeGeneration);
    const canvasSessions = sessions.valuesForSurface("canvas");
    for (const session of canvasSessions) {
      postCanvasThemeGeneration(session.panel, activeCanvasThemeGeneration);
    }
    for (const session of sessions.valuesForSurface("outputPreview")) {
      postCanvasThemeGeneration(session.panel, activeCanvasThemeGeneration);
    }
  });
  context.subscriptions.push(activeColorThemeListener);

  const canvasGridConfigurationListener = vscode.workspace.onDidChangeConfiguration?.((event) => {
    if (!CANVAS_GRID_SETTING_KEYS.some((key) => event.affectsConfiguration(key))) return;
    broadcastCanvasGridConfiguration();
  });
  if (canvasGridConfigurationListener) context.subscriptions.push(canvasGridConfigurationListener);

  const postCanvasCommitResult = (
    session: DocumentSession,
    message: Extract<VscodeToExtensionMessage, { type: "canvasCommit" }>,
    status: "accepted" | "rejected",
    documentVersion = session.document.version
  ): void => {
    if (message.operationId === undefined || sessions.get(session.documentUri, "canvas") !== session) return;
    void session.panel.webview.postMessage({
      type: "canvasCommitResult",
      operationId: message.operationId,
      status,
      documentVersion
    } satisfies ExtensionToVscodeMessage);
  };

  // When Canvas owns the only open editor, no hidden Source tab is needed.
  // Observe the exact active native custom editor, including focus ABA, until
  // the versioned document edit has been dispatched.
  const captureHiddenDragPlacement = (session: DocumentSession, document: vscode.TextDocument) => {
    const tabs = vscode.window.tabGroups;
    const group = tabs.activeTabGroup;
    const tab = group.activeTab;
    let retired = false;
    const retire = () => { retired = true; };
    const observe = () => {
      if (retired || !vscode.window.state.focused || !session.panel.active || !session.panel.visible ||
          !tab || !canvasTabForDocument(tab.input,document) || tabs.activeTabGroup !== group ||
          group.activeTab !== tab || !tabs.all.includes(group) || !group.tabs.includes(tab) ||
          !vscode.workspace.textDocuments.includes(document)) retire();
      return !retired;
    };
    return observe()?{observe,retire}:undefined;
  };

  const applyCanvasCommitWithPlacement = async (
    session: DocumentSession,
    message: Extract<VscodeToExtensionMessage, { type: "canvasCommit" }>,
    placement: ReturnType<typeof captureHiddenDragPlacement>,
    attempt: DragAttempt | undefined,
    candidateIsCurrent?: () => boolean
  ): Promise<boolean | void> => {
    const document = session.document;
    const documentUri = document.uri.toString();
    const sourceText = document.getText();
    const drag = message.dragOrigin;
    const pointCreation=message.coordinatePointCreationRequestId!==undefined;
    const pointPlacementForCommit=()=>pointCreation&&message.operationId===message.coordinatePointCreationRequestId&&
      message.mutationKind==="text-insertion"&&message.textInsertion&&vscode.workspace.textDocuments.includes(document)&&!drag&&message.coordinatePointConversionRequestId===undefined
      ?canvasFreePointAtPointerFeature?.commitPlacement(session,document,message.coordinatePointCreationRequestId!,message.textInsertion.offset)
      :undefined;
    const dragIsCurrent = () => attempt !== undefined && currentDragAttempts.get(session) === attempt &&
      sessions.get(session.documentUri, "canvas") === session && !!drag &&
      typeof drag.incarnationId === "string" &&
      surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, drag.incarnationId);
    const reject = (reason: "canvas.dragSourcePlacement" | "canvas.dragSourceEdit" = "canvas.dragSourcePlacement") => {
      resync(session);
      postCanvasCommitResult(session, message, "rejected");
      if (dragIsCurrent()) void vscode.window.showErrorMessage(canvasPresentationTextFor(reason, extensionDisplayLanguage()));
    };
    const nativeTimeline = nativeReleaseHostTimelines.get(session);
    const canvasSessionAndDocumentAreCurrent = (): boolean =>
      (!candidateIsCurrent || candidateIsCurrent()) && sessions.get(session.documentUri, "canvas") === session &&
      session.document === document &&
      session.documentUri === documentUri &&
      document.uri.toString() === documentUri &&
      vscode.workspace.textDocuments.includes(document) && !document.isClosed &&
      isSupportedNuiDocument(document) && vscode.workspace.fs.isWritableFileSystem(document.uri.scheme)!==false &&
      document.version === message.expectedDocumentVersion &&
      document.getText() === sourceText;

    if (
      !canvasSessionAndDocumentAreCurrent() ||
      (drag !== undefined && (!dragIsCurrent() || (!candidateIsCurrent && (typeof message.operationId !== "number" || !Number.isSafeInteger(message.operationId))) ||
        message.mutationKind !== "model-patch" || message.hostDocumentUri !== session.hostDocumentUri ||
        message.coordinatePointConversionRequestId !== undefined || !vscode.workspace.textDocuments.includes(document))) ||
      (message.hostDocumentUri !== undefined && message.hostDocumentUri !== session.hostDocumentUri) ||
      (message.mutationKind === "text-insertion" && message.hostDocumentUri !== session.hostDocumentUri)
    ) {
      reject();
      return;
    }
    if (drag && message.sourceText === sourceText) {
      postCanvasCommitResult(session, message, "rejected");
      return;
    }

    if (!message.graphAuthority) {
      const partial = await activeVscodeMultiDocumentHost()?.isCanvasEvaluationOnlyFor?.(session.document);
      if (partial || !canvasSessionAndDocumentAreCurrent()) {
        reject();
        return;
      }
    }

    const pointPlacement=pointPlacementForCommit();
    if(pointCreation&&!pointPlacement){reject();return;}
    const editor = vscode.window.visibleTextEditors.find(editor=>editor.document===document);
    const nativeWorkspaceWrite = pointPlacement==="hidden" || Boolean(drag && !editor && placement?.observe());
    if (!editor && !nativeWorkspaceWrite) {
      reject();
      return;
    }
    if (nativeWorkspaceWrite && !await nativeCanvasWritePermission(document)) { reject("canvas.dragSourceEdit"); return; }

    const lineEdits: Array<{ range: vscode.Range; replacement: string }> = [];
    let textInsertionEdit: { position: vscode.Position; insertedText: string } | null = null;
    if (message.mutationKind === "model-patch") {
      if (!message.splices) {
        reject();
        return;
      }
      try {
        const patchedText = applyLineSplices(sourceText, message.splices);
        if (patchedText !== message.sourceText) {
          reject();
          return;
        }
        lineEdits.push(...message.splices.map((splice) => textEditForLineSplice(session.document, sourceText, splice)));
      } catch {
        reject();
        return;
      }
    } else if (message.mutationKind === "text-insertion") {
      const insertion = message.textInsertion;
      if (
        !insertion ||
        typeof insertion.originalSourceText !== "string" ||
        typeof insertion.insertedText !== "string" ||
        insertion.insertedText.length === 0 ||
        !Number.isInteger(insertion.offset) ||
        insertion.offset < 0 ||
        insertion.offset > insertion.originalSourceText.length ||
        sourceText !== insertion.originalSourceText ||
        `${insertion.originalSourceText.slice(0, insertion.offset)}${insertion.insertedText}${insertion.originalSourceText.slice(insertion.offset)}` !== message.sourceText
      ) {
        reject();
        return;
      }
      const position = session.document.positionAt(insertion.offset);
      if (session.document.offsetAt(position) !== insertion.offset) {
        reject();
        return;
      }
      textInsertionEdit = { position, insertedText: insertion.insertedText };
    }
    if (message.graphAuthority) {
      const graphAuthorityCurrent = await activeVscodeMultiDocumentHost()
        ?.isCanvasGraphCommitAuthorityCurrent(session.document, message.graphAuthority);
      if (!graphAuthorityCurrent || !canvasSessionAndDocumentAreCurrent()) {
        reject();
        return;
      }
    }
    if (message.mutationKind === "text-insertion") {
      const insertion = message.textInsertion;
      if (
        !insertion ||
        !isOpenDocument(session.document) ||
        session.document.version !== message.expectedDocumentVersion ||
        message.hostDocumentUri !== session.hostDocumentUri ||
        session.document.getText() !== insertion.originalSourceText
      ) {
        reject();
        return;
      }
    }
    if ((placement && (!placement.observe() || !dragIsCurrent())) ||
        (drag && (!dragIsCurrent() || (!nativeWorkspaceWrite && (!editor || !vscode.window.visibleTextEditors.includes(editor)))))) {
      reject();
      return;
    }
    if (pointCreation && message.operationId !== undefined) {
      canvasFreePointAtPointerFeature?.markCanvasEdit(message.operationId,message.textInsertion);
    }
    if (message.coordinatePointConversionRequestId !== undefined &&
        (message.operationId === undefined ||
        (message.coordinatePointConversionBaseReference!==undefined&&message.mutationKind!=="model-patch")||
        !await handleCoordinatePointConversionCommitStart(
          document,
          session.panel,
          message.coordinatePointConversionRequestId,
          message.operationId,
          normalizedSourceFor(message.sourceText),
          message.coordinatePointConversionBaseReference
        ))) {
      reject();
      return;
    }
    if ((candidateIsCurrent||message.coordinatePointConversionRequestId!==undefined) && !canvasSessionAndDocumentAreCurrent()) { reject(); return; }
    if(pointCreation&&(!canvasSessionAndDocumentAreCurrent()||pointPlacementForCommit()!==pointPlacement)){reject();return;}
    if (nativeWorkspaceWrite && !nativeCanvasWritePermissionIsCurrent(document)) { reject("canvas.dragSourceEdit"); return; }
    if(!canvasSessionAndDocumentAreCurrent() || (placement&&!placement.observe()) ||
        (pointCreation && pointPlacementForCommit()!==pointPlacement)){reject();return;}
    let appliedVersion: number | undefined;
    const observeAppliedSource = (changed: vscode.TextDocument) => {
      if (appliedVersion === undefined && changed === document &&
          changed.version > message.expectedDocumentVersion && changed.getText() === message.sourceText) {
        appliedVersion = changed.version;
      }
    };
    let editResult: Thenable<boolean>;
    try {
      nativeTimeline?.beginEditorEdit();
      if (attempt) {
        // Admission tracks the latest attempt, but observed Source belongs to
        // the specific native edit until that edit's promise settles.
        let observers = dispatchedDragSourceObservers.get(session);
        if (!observers) {
          observers = new Set();
          dispatchedDragSourceObservers.set(session, observers);
        }
        const active = observers;
        active.add(observeAppliedSource);
        attempt.stopObservingSource = () => {
          active.delete(observeAppliedSource);
          if (!active.size) dispatchedDragSourceObservers.delete(session);
        };
      }
      if(nativeWorkspaceWrite){
        const edit=new vscode.WorkspaceEdit();
        if(message.mutationKind==="model-patch"){
          for(const change of lineEdits)edit.replace(document.uri,change.range,change.replacement);
        }else if(message.mutationKind==="text-insertion"&&textInsertionEdit){
          edit.replace(document.uri,new vscode.Range(textInsertionEdit.position,textInsertionEdit.position),textInsertionEdit.insertedText);
        }else{
          reject();return;
        }
        // Text-only workspace edits address the actual live TextDocument;
        // the native extension host captures the version at dispatch.
        editResult=vscode.workspace.applyEdit(edit);
      }else{
        if(!editor){reject();return;}
        editResult = editor.edit((editBuilder) => {
          if (message.mutationKind === "model-patch") {
            for (const edit of lineEdits) editBuilder.replace(edit.range, edit.replacement);
            return;
          }
          if (message.mutationKind === "text-insertion" && textInsertionEdit) {
            editBuilder.insert(textInsertionEdit.position, textInsertionEdit.insertedText);
            return;
          }
          editBuilder.replace(fullDocumentRange(session.document), message.sourceText);
        }, { undoStopBefore: true, undoStopAfter: true });
      }
    } catch {
      reject("canvas.dragSourceEdit");
      return;
    }

    try {
      const editCompleted = await editResult;
      if (nativeTimeline) {
        nativeTimeline.editorEditFinished();
        publishNativeReleaseHostTimeline(session, nativeTimeline);
      }
      if ((attempt||pointCreation) && session.document === document && vscode.workspace.textDocuments.includes(document)) {
        observeAppliedSource(document);
      }
      if (!editCompleted || ((drag||pointCreation) && appliedVersion === undefined)) {
        reject("canvas.dragSourceEdit");
        return;
      }
      postCanvasCommitResult(session, message, "accepted", appliedVersion);
      return true;
    } catch {
      reject("canvas.dragSourceEdit");
    }
  };

  const applyCanvasCommit = async (session: DocumentSession, message: Extract<VscodeToExtensionMessage, { type: "canvasCommit" }>, candidateIsCurrent?: () => boolean) => {
    const attempt: DragAttempt | undefined = message.dragOrigin ? {} : undefined;
    if (attempt) currentDragAttempts.set(session, attempt);
    else currentDragAttempts.delete(session);
    const placement = attempt && !vscode.window.visibleTextEditors.some(editor=>editor.document===session.document)
      ? captureHiddenDragPlacement(session,session.document) : undefined;
    if (placement) hiddenDragObservers.add(placement);
    canvasCommitsInFlight.set(session, (canvasCommitsInFlight.get(session) ?? 0) + 1);
    updateNativeEditFenceContext();
    try {
      return await applyCanvasCommitWithPlacement(session, message, placement, attempt, candidateIsCurrent);
    } finally {
      const remaining = (canvasCommitsInFlight.get(session) ?? 1) - 1;
      if (remaining > 0) canvasCommitsInFlight.set(session, remaining);
      else canvasCommitsInFlight.delete(session);
      updateNativeEditFenceContext();
      if (placement) hiddenDragObservers.delete(placement);
      attempt?.stopObservingSource?.();
      if (attempt && currentDragAttempts.get(session) === attempt) currentDragAttempts.delete(session);
    }
  };

  // Separate from graphDiagnosticRequest and formal Rust reuse. A late
  // hypothetical result can never retire or replace real graph authority.
  const lockedBezierGestures = new WeakMap<DocumentSession, { incarnationId: string; gestureId: number; requestId: number;
    retired: boolean; elementId?:string; frame?:LockedBezierStartLengthRequest["frame"];
    relativePathSamples?:LockedBezierStartLengthRequest["relativePathSamples"] }>();
  const cancelLockedBezierGesture = (session: DocumentSession, message: LockedBezierStartLengthCancel) => {
    if (sessions.get(session.documentUri, "canvas") !== session ||
        !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
        !Number.isSafeInteger(message.gestureId) || message.gestureId <= 0) return;
    const active = lockedBezierGestures.get(session);
    if (active?.incarnationId === message.incarnationId && message.gestureId < active.gestureId) return;
    lockedBezierGestures.set(session, { incarnationId: message.incarnationId, gestureId: message.gestureId,
      requestId: active?.gestureId === message.gestureId ? active.requestId : 0, retired: true });
  };
  const handleLockedBezierStartLengthRequest = async (session: DocumentSession, message: LockedBezierStartLengthRequest) => {
    if (!message.frame || typeof message.elementId !== "string" || !message.elementId ||
        !Number.isSafeInteger(message.gestureId) || message.gestureId <= 0 || !Number.isSafeInteger(message.requestId) || message.requestId <= 0 ||
        (message.phase !== "preview" && message.phase !== "commit") ||
        !Number.isFinite(message.dx) || !Number.isFinite(message.dy) ||
        (message.relativePathSamples!==undefined&&(!Array.isArray(message.relativePathSamples)||
          message.relativePathSamples.some(sample=>!sample||!Number.isFinite(sample.dx)||!Number.isFinite(sample.dy)))) ||
        sessions.get(session.documentUri, "canvas") !== session ||
        !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId)) return;
    const previous = lockedBezierGestures.get(session);
    if (previous?.incarnationId === message.incarnationId) {
      if (message.gestureId < previous.gestureId ||
          (message.gestureId === previous.gestureId && message.requestId <= previous.requestId)) return;
      if (message.gestureId === previous.gestureId && previous.retired) {
        // Release may have superseded a preview before its rejection reached
        // the Webview. Resolve that newer commit without reopening the gesture;
        // its own terminal reply is required even if the old reply is ignored.
        if (message.phase === "commit") {
          previous.requestId = message.requestId;
          await session.panel.webview.postMessage({ type: "lockedBezierStartLengthResult", incarnationId: message.incarnationId,
            gestureId: message.gestureId, requestId: message.requestId, status: "rejected" } satisfies ExtensionToVscodeMessage);
        }
        return;
      }
    }
    const active = { incarnationId: message.incarnationId, gestureId: message.gestureId, requestId: message.requestId, retired: false,
      elementId:message.elementId,frame:message.frame,relativePathSamples:message.relativePathSamples };
    const previousSameGesture=previous?.incarnationId===message.incarnationId&&previous.gestureId===message.gestureId;
    const previousSamples=previousSameGesture?previous.relativePathSamples:undefined;
    const motionChanged=previousSameGesture&&(
      previous.elementId!==message.elementId||previous.frame?.documentVersion!==message.frame.documentVersion||
      previous.frame?.sourceRevision!==message.frame.sourceRevision||previous.frame?.graphRevision!==message.frame.graphRevision||
      previous.frame?.evaluationRequestId!==message.frame.evaluationRequestId||
      (previousSamples===undefined)!==(message.relativePathSamples===undefined)||
      previousSamples?.some((sample,index)=>sample.dx!==message.relativePathSamples?.[index]?.dx||
        sample.dy!==message.relativePathSamples?.[index]?.dy));
    lockedBezierGestures.set(session, active);
    const latest = () => lockedBezierGestures.get(session) === active && !active.retired &&
      sessions.get(session.documentUri, "canvas") === session &&
      surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId);
    const reply = (result: { status: "candidate"; payload: EvaluationPayload } | { status: "rejected" | "committed" | "noop" }) => {
      if (!latest()) return;
      return session.panel.webview.postMessage({ type: "lockedBezierStartLengthResult", incarnationId: message.incarnationId,
        gestureId: message.gestureId, requestId: message.requestId, ...result } satisfies ExtensionToVscodeMessage);
    };
    const reject = () => { void reply({ status: "rejected" }); if (latest()) active.retired = true; };
    if(motionChanged){reject();return;}
    const document = session.document, rawSource = document.getText(), frame=message.frame;
    const host = activeVscodeMultiDocumentHost();
    const state = host?.diagnosticsStateFor(document);
    if(!host||state?.status!=="current"||frame.documentVersion!==document.version){reject();return;}
    const commonCurrent=()=>latest()&&session.document===document&&document.version===frame.documentVersion&&
      document.getText()===rawSource&&vscode.window.state.focused&&session.panel.visible&&isOpenDocument(document);
    try {
      let compiled:NonNullable<ReturnType<typeof proveLocalRelativePathFormalInput>>["compiled"];
      let formalInput:NonNullable<ReturnType<typeof proveLocalRelativePathFormalInput>>["input"]|undefined;
      let formalPayload:EvaluationPayload;
      let current:()=>boolean;
      let verify:()=>Promise<boolean>;
      let graphAuthority:{rootDocumentId:string;graphRevision:number}|undefined;
      if(frame.graphRevision===null){
        const receipt=session.localDragEvaluation;
        if(message.relativePathSamples===undefined||state.owner!=="local"||!receipt?.payload||receipt.id!==frame.evaluationRequestId||
           receipt.identity.documentVersion!==frame.documentVersion||receipt.identity.sourceRevision!==frame.sourceRevision||
           receipt.identity.incarnationId!==message.incarnationId||receipt.rawSource!==rawSource){reject();return;}
        const snapshot=await host.languageSemanticSnapshotFor(document);
        if(!snapshot||!isLastGoodDslDocument(snapshot.compiled)||snapshot.documentVersion!==document.version){reject();return;}
        current=()=>{
          const latestState=host.diagnosticsStateFor(document);
          return commonCurrent()&&session.localDragEvaluation===receipt&&latestState.status==="current"&&latestState.owner==="local"&&latestState.rootGeneration===state.rootGeneration;
        };
        verify=async()=>current()&&(await host.languageSemanticSnapshotFor(document))?.compiled===snapshot.compiled&&current();
        if(!await verify()){reject();return;}
        const proof=receipt.proof??proveLocalRelativePathFormalInput({authority:snapshot.compiled,rawSource,
          sourceRevision:frame.sourceRevision,statementIds:receipt.identity.statementIds,formalInput:receipt.input,formalPayload:receipt.payload});
        if(!proof||!current()){reject();return;}
        receipt.proof=proof;compiled=proof.compiled;formalInput=proof.input;formalPayload=receipt.payload;
      }else{
        const publication=currentCanvasGraphRuntimePublicationFor(document,state);
        const formal=session.graphDiagnosticRequest;
        if(state.owner!=="multi-document"||!publication||!formal?.copyResult||formal.publication!==publication||formal.id!==frame.evaluationRequestId||
          frame.graphRevision!==publication.graph.revision||frame.sourceRevision!==publication.graph.rootSource.sourceRevision||
          !state.snapshot.compiled||!isLastGoodDslDocument(state.snapshot.compiled)){reject();return;}
        const snapshot=state.snapshot;
        compiled=state.snapshot.compiled;formalInput=publication.canvasRuntime?.preparedRustEvaluation.input;formalPayload=formal.copyResult.payload;
        let fence:(()=>boolean)|null=null;
        current=()=>commonCurrent()&&session.graphDiagnosticRequest===formal&&currentCanvasGraphRuntimePublicationFor(document)===publication&&!!fence?.();
        verify=async()=>!!await host.verifySavedPickGraph(document,snapshot)&&current();
        fence=await host.verifySavedPickGraph(document,snapshot);
        if(!current()){reject();return;}
        graphAuthority={rootDocumentId:publication.graph.rootDocumentId,graphRevision:frame.graphRevision};
      }
      const candidate=message.relativePathSamples!==undefined
        ?formalInput&&prepareRelativePathStationCandidate({compiled,rawSource,formalInput,formal:formalPayload,elementId:message.elementId,samples:message.relativePathSamples})
        :frame.graphRevision!==null&&prepareLockedBezierStartLengthCandidate({compiled,rawSource,graphRevision:frame.graphRevision,
          formal:formalPayload,elementId:message.elementId,dx:message.dx,dy:message.dy});
      if(!candidate||!current()){reject();return;}
      if(candidate.status==="noop"){
        if(message.phase==="preview")await reply({status:"candidate",payload:formalPayload});
        else{void reply({status:"noop"});active.retired=true;}
        return;
      }
      const result=await rustProcessOwner.get().request(candidate.input) as EvaluationPayload;
      if(!current()||result.errors.length||(result.geometryValueErrors?.length??0)||
        !("nextValue" in candidate?relativePathStationCandidateMatches(candidate,result):lockedBezierStartLengthCandidateMatches(candidate,result))||
        !await verify()||!current()){reject();return;}
      await reply({status:"candidate",payload:result});
      if(message.phase!=="commit")return;
      if(!current()){reject();return;}
      const applied=await applyCanvasCommit(session,{type:"canvasCommit",sourceText:candidate.sourceText,
        expectedDocumentVersion:frame.documentVersion,hostDocumentUri:session.hostDocumentUri,
        dragOrigin:{incarnationId:message.incarnationId},
        ...(graphAuthority?{graphAuthority}:{}),mutationKind:"model-patch",splices:candidate.splices},current);
      if(latest()){void reply({status:applied?"committed":"rejected"});active.retired=true;}
    } catch { reject(); }
  };

  const disposeCanvasSession = (session: DocumentSession, panelClosed = false): void => {
    if (sessions.get(session.documentUri, "canvas") !== session) return;
    // Native onDidDispose can run while the tab still denotes this Canvas.
    // Retire exact registry and remembered ownership before any callbacks.
    sessions.delete(session.documentUri, "canvas");
    canvasLifecycle.retireDocument(session.document);
    nativeEditFenceBySession.delete(session);
    const snapshotSave = pendingSnapshotSaves.get(session);
    if (snapshotSave?.saving) {
      snapshotSave.interrupted = true;
      snapshotSave.validation?.resolve(false);
    } else if (snapshotSave) finishUnplannedSnapshotSave(session, snapshotSave.requestId);
    if (lastActiveCanvasSession === session) lastActiveCanvasSession = null;
    session.pendingCanvasFocus = null;
    session.pendingCanvasNavigation = null;
    session.inFlightCanvasNavigation = null;
    session.pendingSourceDefinitionRequest = null;
    session.generatedSelection = null;
    session.staleCopyEvaluation = undefined;
    session.graphDiagnosticRequest = undefined;
    session.hoverProjection = undefined;
    canvasHoverSourceByPanel.delete(session.panel);
    session.referenceCopy?.retire();

    // Observation removal is URI-scoped; do not remove a newly registered
    // replacement if a synchronous teardown callback already opened one.
    if (!sessions.get(session.documentUri, "canvas")) observationFeature.removeCanvasSession(session.documentUri);
    seamLengths.canvasChanged(session.document);
    handleExtractModuleCanvasSessionDispose(session.document, session.panel);
    session.referencePickGraphReuse?.invalidateDelivery();
    surfaceFeedbackDiagnostics.disposeSession(session.surfaceFeedbackSession);
    coordinatePointCreationModeRuns.delete(session);
    sourceAuthoringPositionFeature.disposeSession(session, session.document);
    canvasFreePointAtPointerFeature?.disposeSession(session, session.document);
    canvasThemeWarningFeature.removeCanvasSession({
      sessionToken: session,
      sessionDocumentUri: session.documentUri
    });
    disposeSessionListeners(session);
    updatePanelTitles();
    updateActiveCanvasTabContext();
    updateCoordinatePointCreationContext();

    const capture = session.canvasOpenCapture;
    if (capture?.timeout) clearTimeout(capture.timeout);
    if (panelClosed && capture && !capture.closingForNext &&
        canvasOpenRun?.config.runId === capture.config.runId) {
      failCanvasOpenRun("canvas-panel-closed-before-current-frame", canvasOpenRun.latestStatus);
    }
    if (panelClosed && benchmarkConfig && (!benchmarkConfig.nativeRelease || isNativeReleaseBenchmarkSession(session)) &&
        !existsSync(benchmarkConfig.resultPath) && !existsSync(`${benchmarkConfig.resultPath}.error.json`)) {
      writeFileSync(`${benchmarkConfig.resultPath}.error.json`, JSON.stringify({ runId: benchmarkConfig.runId, error: "Performance PoC panel closed before completion" }, null, 2), "utf8");
    }
  };

  const disposeSession = (session: WebviewSession): void => {
    if (session.surfaceKind === "canvas") disposeCanvasSession(session);
    else outputPreviewFeature.disposeSession(session);
  };

  const updatePanelTitles = (): void => {
    const sessionsByBasename = new Map<string, DocumentSession[]>();
    for (const session of sessions.valuesForSurface("canvas")) {
      const name = basename(session.document.fileName);
      const group = sessionsByBasename.get(name) ?? [];
      group.push(session);
      sessionsByBasename.set(name, group);
    }

    for (const [name, matchingSessions] of sessionsByBasename) {
      for (const session of matchingSessions) {
        const documentName = matchingSessions.length === 1
          ? name
          : vscode.workspace.asRelativePath(session.document.uri, true);
        session.panel.title = `${documentName} — nuinuiCAD`;
      }
    }
  };

  let failCanvasOpenRun: (reason: string, details?: unknown) => void = () => undefined;
  let openNextCanvasPanel: (document: vscode.TextDocument, phase: CanvasOpenPhase, sampleIndex: number) => void = () => undefined;
  let handleCanvasOpenFrameAcknowledgement: (
    session: DocumentSession,
    acknowledgement: CanvasOpenFrameAcknowledgement
  ) => void = () => undefined;
  let handleCanvasOpenFrameStatus: (
    session: DocumentSession,
    status: Extract<VscodeToExtensionMessage, { type: "canvasOpenFrameStatus" }>
  ) => void = () => undefined;

  const initializeCanvasPanel = (
    document: vscode.TextDocument,
    panel: vscode.WebviewPanel,
    canvasOpenPanelConfig?: CanvasOpenPanelConfig
  ): DocumentSession | undefined => {
    const documentUri = documentKey(document);
    if (sessions.get(documentUri, "canvas") || !isSupportedNuiDocument(document) ||
        !vscode.workspace.textDocuments.includes(document)) return undefined;
    const graphAuthorityAtPanelOpen = canvasOpenPanelConfig
      ? activeVscodeMultiDocumentHost()?.canvasOpenMeasurementAuthorityFor(document) ?? null
      : null;
    const canvasOpenStartedAt = canvasOpenPanelConfig ? performance.now() : null;
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, "dist")]
    };
    const configuration = canvasConfiguration();
    const initialDisplay = resolveCanvasDisplayDefaults(setting => configuration?.get<unknown>(setting));
    panel.webview.html = webviewHtml(panel, context, "canvas", initialDisplay);
    const session: DocumentSession = {
      documentUri,
      hostDocumentUri: String(canonicalVscodeDocumentId(document.uri)),
      surfaceKind: "canvas",
      document,
      panel,
      surfaceFeedbackSession: surfaceFeedbackDiagnostics.createSession("canvas", documentUri, panel.visible),
      canvasGraphObservationKey: undefined,
      canvasGraphUpdateDocumentVersion: undefined,
      canvasCurrentGraphIdentityKey: undefined,
      disposables: [],
      webviewReady: false,
      authoritativeDocumentVersion: null,
      pendingCanvasNavigation: null,
      inFlightCanvasNavigation: null,
      pendingCanvasFocus: null,
      pendingSourceDefinitionRequest: null,
      generatedSelection: null,
      generatedSelectionGeneration: -1,
      pendingCoordinatePointCreationStart: null,
      lastCanvasPointer: null
    };
    canvasHoverSourceByPanel.set(panel, { document });
    beginCanvasUpdate(session, document.version);
    if (canvasOpenPanelConfig && canvasOpenStartedAt !== null) {
      const phaseRecorder = createCanvasOpenPhaseRecorder(canvasOpenPanelConfig, "extension-host", () => performance.now());
      phaseRecorder.record("panelOpenStarted", {}, canvasOpenStartedAt);
      if (graphAuthorityAtPanelOpen && graphAuthorityAtPanelOpen.documentVersion === document.version) {
        phaseRecorder.record("graphAlreadyCurrentAtPanelOpen", {
          documentVersion: graphAuthorityAtPanelOpen.documentVersion,
          sourceRevision: graphAuthorityAtPanelOpen.sourceRevision,
          graphRevision: graphAuthorityAtPanelOpen.graphRevision
        }, canvasOpenStartedAt);
      } else {
        phaseRecorder.record("graphNotCurrentAtPanelOpen", {}, canvasOpenStartedAt);
      }
      session.canvasOpenCapture = {
        config: canvasOpenPanelConfig,
        phaseRecorder,
        startedAt: canvasOpenStartedAt,
        webviewReadyAt: null,
        authoritativeDocumentAt: null,
        rustRequests: new Map(),
        timeout: setTimeout(() => {
          failCanvasOpenRun("panel-timeout", canvasOpenRun?.latestStatus ?? { phase: canvasOpenPanelConfig.phase, sampleIndex: canvasOpenPanelConfig.sampleIndex });
        }, canvasOpenConfig?.panelTimeoutMs ?? 60_000),
        closingForNext: false
      };
    }
    session.observeMultiDocumentGraphPublication = (kind, publication) => {
      observeCanvasGraphPublication(session, publication);
      if (!session.canvasOpenCapture) return;
      const graph = publication.status === "current" ? publication.graph : null;
      recordCanvasOpenHostPhase(session, kind === "replay" ? "graphPublicationReplayed" : "graphPublicationDispatched", {
        documentVersion: publication.documentVersion,
        sourceRevision: graph?.rootSource.sourceRevision ?? null,
        graphRevision: graph?.revision ?? null
      });
    };
    session.trackMultiDocumentGraphDelivery = (publication, delivered) => {
      if (legacyBenchmark || canvasOpenConfig&&!session.canvasOpenCapture?.config.pairedSourceEdit) return;
      const owner = session.referencePickGraphReuse ??= new ReferencePickGraphEvaluationReuse();
      owner.trackDelivery(publication, delivered, () =>
        publication.status === "current" && isReusableReferencePickGraphPublication(publication) &&
        sessions.get(session.documentUri, "canvas") === session && vscode.workspace.textDocuments.includes(session.document) &&
        publication === currentCanvasGraphRuntimePublicationFor(session.document));
    };
    session.referenceCopy = createCanvasReferenceCopyFeature({
      current: identity => currentCanvasGraphRuntimePublicationFor(session.document)?.canvasRuntime?.unassignedReferenceDraft
        ? partialReferenceCopyAuthority(session, identity) !== null
        : canvasReferenceCopyIdentityIsCurrent(session, identity),
      stagedAuthoredGeometry: identity => {
        // Formatting is owned by the same accepted compile as the copy
        // identity. Never select a grammar from a webview label or token.
        const local = !identity.graph && !identity.staleGraph ? openDocumentAnalysis.peek(session.document) : undefined;
        const compiled = identity.staleGraph ? currentStaleCanvasReferenceCopy(session, identity)?.continuity.oldCompiled
          : identity.graph ? currentCanvasReferenceCopyGraph(session, identity)?.compiled
          : local && normalizedSourceFor(local.getSource()) === identity.normalizedSource
            ? currentCompiledSemanticSnapshotFor(local)?.compiled : undefined;
        return (compiled?.moduleSemanticAnalysis ?? compiled?.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
      },
      currentBatchStamp: (generation, count, incarnationId) =>
        canvasRefusalGateFor(session, "multi-copy-selection") === generation &&
        ordinaryDefinitionObservation(session)?.nativeSelection?.count === count &&
        surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, incarnationId) &&
        !canvasRefusalEditableSessions.has(session) && canvasRefusalGateFor(session, "overlap") === undefined,
      currentBatch: identities => {
        const selection = ordinaryDefinitionObservation(session)?.nativeSelection;
        const gate = canvasRefusalGateFor(session, "multi-copy-selection");
        return gate !== undefined && selection?.count === identities.length &&
          !canvasRefusalEditableSessions.has(session) && canvasRefusalGateFor(session, "overlap") === undefined &&
          identities.every(identity => identity.batchSelectionGeneration === gate &&
            canvasReferenceCopyIdentityIsCurrent(session, identity, true));
      },
      rejectBatch: rejections => {
        const locale = extensionDisplayLanguage();
        const counts = new Map<string, number>();
        for (const { displayName } of rejections) {
          if (displayName) counts.set(displayName, (counts.get(displayName) ?? 0) + 1);
        }
        const details = rejections.map(({ identity, displayName, reason }) =>
          `${displayName ? (counts.get(displayName) === 1 ? displayName : `${displayName} (${identity.runtimeElementId})`) : identity.runtimeElementId}: ${canvasPresentationTextFor(reason === "private-module"
            ? "canvas.multiCopyPrivate" : reason === "unsupported" ? "canvas.multiCopyUnsupported" : "canvas.multiCopyUnproven", locale)}`);
        void vscode.window.showErrorMessage(
          `${canvasPresentationTextFor("canvas.multiCopyRejected", locale)} ${details.join("; ")}`);
      },
      active: () => canvasSessionForCommand() === session && session.panel.active,
      checkGraph: async identity => {
        const host = activeVscodeMultiDocumentHost();
        if (currentCanvasGraphRuntimePublicationFor(session.document)?.canvasRuntime?.unassignedReferenceDraft) {
          const current = () => partialReferenceCopyAuthority(session, identity);
          const authority = current();
          if (!authority) return false;
          const saved = await authority.host.verifySavedUnassignedPickGraph(session.document, authority.snapshot);
          const now = current();
          return Boolean(saved?.() && now?.snapshot === authority.snapshot &&
            now?.accepted.result === authority.accepted.result);
        }
        if (identity.staleGraph) {
          if (!host || !currentStaleCanvasReferenceCopy(session, identity)) return false;
          const state = host.diagnosticsStateFor(session.document);
          if (state.status !== "current" || state.owner !== "multi-document") return false;
          const verified = await host.verifySavedPickGraph(session.document, state.snapshot);
          return Boolean(verified?.() && currentStaleCanvasReferenceCopy(session, identity));
        }
        const authority = identity.graph ?? (identity.localGraph
          ? { ...identity.localGraph, rootDocumentId: identity.hostDocumentUri }
          : null);
        return Boolean(authority && await host?.isCanvasGraphCommitAuthorityCurrent(session.document, authority));
      },
      post: message => panel.webview.postMessage(message),
      availabilityChanged: updateCanvasReferenceCopyContext
    });
    sessions.set(session);
    updateActiveCanvasTabContext();
    updatePanelTitles();

    const isCurrentCanvasSession = () => sessions.get(documentUri, "canvas") === session;
    const post = (message: ExtensionToVscodeMessage) => {
      if (isCurrentCanvasSession()) void panel.webview.postMessage(message);
    };
    if (!benchmarkConfig || isNativeReleaseBenchmarkSession(session)) {
      session.disposables.push(vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document === session.document && openDocumentAnalysis.isOpen(event.document) &&
            sessions.get(session.documentUri, "canvas") === session) {
          if (event.contentChanges.length === 0) return;
          session.hoverProjection = undefined;
          session.hoverReady = undefined;
          for (const observe of dispatchedDragSourceObservers.get(session) ?? []) observe(event.document);
          const nativeTimeline = nativeReleaseHostTimelines.get(session);
          if (nativeTimeline?.observeDocumentChange(event.document.version, normalizedSourceFor(event.document.getText()))) {
            publishNativeReleaseHostTimeline(session, nativeTimeline);
          }
          session.referencePickGraphReuse?.invalidateDelivery();
          clearCanvasReferenceCopy(session);

          const compilerFailure = compilerFailuresByDocument.get(session.document);
          if (compilerFailure?.documentVersion === event.document.version) {
            postCanvasCompilerFailure(session);
            postDocumentText(
              panel,
              event.document.getText(),
              event.document.version,
              documentChangeReasonFor(event.reason),
              undefined,
              session.hostDocumentUri
            );
            return;
          }

          beginCanvasUpdate(session, event.document.version);
          session.authoritativeDocumentVersion = null;
          updateCanvasMissingDefinitionContext();
          updateCoordinatePointCreationContext();
          canvasThemeWarningFeature.invalidateCanvasSession({
            sessionToken: session,
            sessionDocumentUri: session.documentUri
          });
          session.pendingCanvasNavigation = null;
          session.pendingCanvasFocus = null;
          session.inFlightCanvasNavigation = null;
          session.pendingSourceDefinitionRequest = null;
          session.generatedSelection = null;
          updateGeneratedSelectionContext();
          observationFeature.invalidateDocumentRuntime(session.documentUri);

          const sourceText = event.document.getText();
          postDocumentText(
            panel,
            sourceText,
            event.document.version,
            documentChangeReasonFor(event.reason),
            imageResourcesFor(panel, event.document),
            session.hostDocumentUri
          );
        }
      }));
    }

    // Focus loss is addressed to the specific menu that observed this host
    // state, so delivery cannot cancel a later menu in the same document.
    let overlapFocusWatch: Extract<VscodeToExtensionMessage, { type: "canvasOverlapFocusWatch" }> | null = null;
    let latestOverlapFocusToken: { incarnationId: string; menuToken: number } | null = null;
    const notifyOverlapFocusLost = () => {
      const watch = overlapFocusWatch;
      if (!watch || panel.active || (!vscode.window.state?.focused && panel.visible)) return;
      overlapFocusWatch = null;
      // Keep the command gate until the Webview retires this menu. Sending a
      // focus-loss message does not mean it has reached the renderer yet.
      if (watch.documentVersion !== session.document.version ||
          !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, watch.incarnationId)) return;
      void panel.webview.postMessage({
        type: "canvasOverlapFocusLost", documentVersion: watch.documentVersion,
        incarnationId: watch.incarnationId, menuToken: watch.menuToken
      } satisfies ExtensionToVscodeMessage);
    };
    session.disposables.push(panel.onDidChangeViewState(() => {
      if (!isCurrentCanvasSession()) return;
      observeGeneratedDefinitionFocus(panel);
      if (!panel.active) {
        session.referenceCopy?.cancel();
        canvasRefusalRequests.delete(session);
        canvasRefusalEditableSessions.delete(session);
      }
      notifyOverlapFocusLost();
      syncCanvasVisibility(session);
      seamLengths.canvasChanged(session.document);
      updateActiveCanvasTabContext();
      if (panel.active) {
        lastActiveCanvasSession = session;
      }
      flushPendingCanvasFocus(session);
      completeCanvasDefinitionShortcut();
      handleInlineModuleCanvasViewStateChange();
      handleExtractModuleCanvasViewStateChange();
      updateCoordinatePointCreationContext();
    }));

    session.disposables.push(panel.webview.onDidReceiveMessage(async (message: VscodeToExtensionMessage) => {
      if (!isCurrentCanvasSession()) return;
      if (message.type === "canvasHoverPublication") {
        receiveCanvasHover(session, message);
        return;
      }
      if (message.type === "canvasOverlapFocusWatch") {
        if (message.documentVersion !== session.document.version ||
            !Number.isSafeInteger(message.menuToken) || message.menuToken < 1 ||
            !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId)) return;
        const priorToken = latestOverlapFocusToken?.incarnationId === message.incarnationId
          ? latestOverlapFocusToken.menuToken : 0;
        if (message.menuToken < priorToken || (message.menuToken === priorToken && message.active)) return;
        latestOverlapFocusToken = { incarnationId: message.incarnationId, menuToken: message.menuToken };
        overlapFocusWatch = message.active ? message : null;
        if (message.active) {
          canvasOverlapWatchBySession.set(session, message);
          const snapshotSave = pendingSnapshotSaves.get(session);
          if (snapshotSave?.saving) snapshotSave.interrupted = true;
        } else canvasOverlapWatchBySession.delete(session);
        notifyOverlapFocusLost();
        updateCanvasReferenceCopyContext();
        return;
      }
      if (message.type === "webviewEditableFocus") {
        if (message.focused === true) {
          if (session.panel.active) definitionNoticeFocus = undefined;
          canvasRefusalEditableSessions.add(session);
          canvasRefusalRequests.delete(session);
        } else if (message.focused === false) canvasRefusalEditableSessions.delete(session);
        updateCanvasReferenceCopyContext();
        updateCanvasMissingDefinitionContext();
        return;
      }
      if (message.type === "canvasEmptyCopyOffer") {
        const prior = canvasEmptyCopyOffers.get(session);
        if (!Number.isSafeInteger(message.gate) || message.gate < 1 ||
            message.documentVersion !== session.document.version ||
            !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
            (prior?.incarnationId === message.incarnationId && message.gate <= prior.gate)) return;
        canvasEmptyCopyOffers.set(session, message);
        updateCanvasEmptyCopyContext();
        return;
      }
      if (message.type === "canvasMissingDefinitionDisplay") {
        const prior = canvasMissingDefinitionOffers.get(session);
        if (!Number.isSafeInteger(message.gate) || message.gate < 1 ||
            message.documentVersion !== session.document.version ||
            !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
            (prior?.incarnationId === message.incarnationId && message.gate <= prior.gate)) return;
        canvasMissingDefinitionOffers.set(session, message);
        updateCanvasMissingDefinitionContext();
        return;
      }
      if (message.type === "canvasDefinitionRefusalFocusLost") {
        if (message.documentVersion !== session.document.version ||
            !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId)) return;
        // A DOM focus departure can occur without changing the native editor tab.
        const requests = canvasRefusalRequests.get(session);
        for (const [id, request] of requests ?? []) {
          if (isDefinitionSelectionRefusal(request.reason)) requests?.delete(id);
        }
        return;
      }
      if (message.type === "canvasOperationRefusalChecked") {
        const requests = canvasRefusalRequests.get(session);
        const request = requests?.get(message.requestId);
        if (!requests || !request || request.phase === "reading" || request.phase !== message.phase ||
            request.incarnationId !== message.incarnationId || request.documentVersion !== message.documentVersion) return;
        const isCurrent = () => session.panel.active && session.panel.visible &&
          !canvasRefusalEditableSessions.has(session) && isOpenDocument(session.document) &&
          canvasSessionForCommand() === session && !canvasCommitsInFlight.has(session) &&
          session.document.version === request.documentVersion && session.authoritativeDocumentVersion === request.documentVersion &&
          surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, request.incarnationId) &&
          canvasRefusalGateFor(session, request.reason) === request.gate &&
          (request.reason === "overlap" || canvasRefusalGateFor(session, "overlap") === undefined) &&
          (!isDefinitionSelectionRefusal(request.reason) || (request.focus?.observe() === true && request.definitionProof?.() === true)) &&
          (request.reason !== "multi-copy-selection" || request.focus?.observe() === true) &&
          (request.reason !== "no-copy-selection" || (request.focus?.observe() === true &&
            canvasRefusalGateFor(session, "private-module") === undefined));
        if (message.current !== true || !isCurrent()) {
          requests.delete(message.requestId);
          return;
        }
        if (request.reason === "missing-dependency") {
          const proof = request.missingProof;
          if (!request.phase) {
            request.phase = "reading";
            const missing = proof?.isCurrent() && await proof.confirmMissing().catch(() => false);
            if (canvasRefusalRequests.get(session) !== requests || requests.get(message.requestId) !== request) return;
            if (!missing || !isCurrent() || !proof?.isCurrent()) {
              requests.delete(message.requestId);
              return;
            }
            // Renderer updates are asynchronous: require the original offer to
            // still describe the actual display after the disk read, not just
            // the last availability message that the Host happened to process.
            request.phase = "final";
            void Promise.resolve(session.panel.webview.postMessage({
              type: "canvasOperationRefusalCheck", requestId: message.requestId, reason: request.reason,
              operation: request.operation, gate: request.gate, documentVersion: request.documentVersion,
              incarnationId: request.incarnationId, phase: "final"
            } satisfies ExtensionToVscodeMessage)).then(delivered => {
              if (!delivered) requests.delete(message.requestId);
            }, () => requests.delete(message.requestId));
            return;
          }
          requests.delete(message.requestId);
          // The saved read and final renderer reply are separate observations.
          // Drop any intervening invalidation known to the Host before calling
          // the native notice; do not claim atomicity across the two surfaces.
          if (!proof?.isCurrent()) return;
        } else requests.delete(message.requestId);
        const key = request.reason === "no-definition-selection" ? "canvas.definitionNoSelection"
          : request.reason === "multi-definition-selection" ? "canvas.definitionMultipleSelection"
          : request.reason === "overlap" ? "canvas.refusalOverlap" : request.reason === "missing-dependency"
          ? "canvas.sourceDefinitionMissingDependency" : request.reason === "no-copy-selection"
            ? "canvas.referenceCopyNoSelection" : request.reason === "multi-copy-selection"
              ? "canvas.refusalMultiCopy" : "canvas.refusalPrivateModule";
        void vscode.window.showErrorMessage(canvasPresentationTextFor(key, extensionDisplayLanguage()));
        return;
      }
      if (isVscodeSurfaceCompilerFailure(message)) {
        if (message.surface !== "canvas" ||
            sessions.get(session.documentUri, "canvas") !== session ||
            !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
            !isOpenDocument(session.document) ||
            message.documentUri !== session.hostDocumentUri ||
            message.documentVersion !== session.document.version) return;
        session.authoritativeDocumentVersion = null;
        session.compilerFailureDocumentVersion = message.documentVersion;
        session.compilerFailureMessage = message.message;
        session.pendingCanvasNavigation = null;
        session.inFlightCanvasNavigation = null;
        session.pendingCanvasFocus = null;
        beginCanvasUpdate(session, message.documentVersion, true);
        terminateCanvasUpdate(session, message.documentVersion);
        surfaceFeedbackDiagnostics.markUnavailable(session.surfaceFeedbackSession, message.documentVersion, {
          id: "canvas-update-unavailable",
          severity: "error",
          message: `Canvas is unavailable because ${message.message}`
        });
        return;
      }
      if (isVscodeSurfaceOperationFailure(message)) {
        acceptSurfaceOperationFailure(session, message);
        return;
      }
      if (isVscodeSurfaceDiagnosticsPublication(message)) {
        acceptCanvasSurfaceDiagnostics(session, message);
        return;
      }
      if (isVscodeCanvasFrameDrawn(message)) {
        acceptCanvasFrameDrawn(session, message);
        return;
      }
      if (isVscodeWebviewReady(message)) {
        if (sessions.get(session.documentUri, "canvas") !== session || !panel.visible ||
            surfaceFeedbackDiagnostics.isRetiredIncarnation(session.surfaceFeedbackSession, message.incarnationId)) return;
        challengeCanvasIncarnation(session);
        return;
      }
      if (isVscodeSurfaceFeedbackIncarnationAcknowledgement(message)) {
        if (sessions.get(session.documentUri, "canvas") !== session || !openDocumentAnalysis.isOpen(session.document) || !panel.visible) return;
        const confirmation=surfaceFeedbackDiagnostics.confirmIncarnation(session.surfaceFeedbackSession, message);
        if(!confirmation)return;
        if(confirmation==="new"){
          nativeEditFenceBySession.delete(session);
          updateNativeEditFenceContext();
        }
        session.referencePickGraphReuse?.invalidateDelivery();
        clearCanvasReferenceCopy(session);
        session.referenceCopy?.reset();
        overlapFocusWatch = null;
        const webviewReadyAt = session.canvasOpenCapture ? performance.now() : null;
        session.webviewReady = true;
        if (webviewReadyAt !== null) {
          session.canvasOpenCapture!.webviewReadyAt = webviewReadyAt;
          recordCanvasOpenHostPhase(session, "webviewReadyReceived", { documentVersion: session.document.version }, webviewReadyAt);
        }
        const endedModeRunId = coordinatePointCreationModeRuns.get(session);
        if (endedModeRunId !== undefined) {
          canvasFreePointAtPointerFeature?.cancelCoordinatePointCreationRun(session, endedModeRunId);
        }
        coordinatePointCreationModeRuns.delete(session);
        session.authoritativeDocumentVersion = null;
        const hadPriorLayerFrame = session.canvasLayerViewProof !== undefined;
        session.canvasLayerViewProof = undefined;
        if (hadPriorLayerFrame && !surfaceFeedbackDiagnostics.currentCanvasUpdate(session.surfaceFeedbackSession)) {
          beginCanvasUpdate(session, session.document.version, true);
        }
        observationFeature.invalidateDocumentRuntime(session.documentUri);
        updateCanvasMissingDefinitionContext();
        session.pendingCanvasFocus = null;
        session.pendingCoordinatePointCreationStart = null;
        if (session.canvasOpenCapture) {
          post({ type: "canvasOpenCaptureConfig", config: session.canvasOpenCapture.config });
        }
        postCanvasThemeGeneration(panel, activeCanvasThemeGeneration);
        postWebviewPresentation(panel);
        postCurrentCanvasUpdate(session);
        if (session.canvasOpenCapture) {
          const authority = activeVscodeMultiDocumentHost()?.canvasOpenMeasurementAuthorityFor(session.document);
          recordCanvasOpenHostPhase(session, "authoritativeSourceDispatched", {
            documentVersion: session.document.version,
            sourceRevision: authority?.sourceRevision ?? null,
            graphRevision: authority?.graphRevision ?? null
          });
        }
        postAuthoritativeDocument(panel, session.document, imageResourcesFor(panel, session.document));
        postCanvasRibbonPositions(panel, canvasRibbonPositions());
        postCanvasGridConfiguration(panel, normalizedCanvasGridConfiguration());
        postCanvasCompilerFailure(session);
        updateCoordinatePointCreationContext();
        if (benchmarkConfig && (!benchmarkConfig.nativeRelease || isNativeReleaseBenchmarkSession(session))) {
          post({ type: "benchmarkConfig", config: benchmarkConfig });
        }
        return;
      }
      if (message.type === "canvasCoordinatePointCreationState") {
        if (
          !session.webviewReady ||
          sessions.get(session.documentUri, "canvas") !== session ||
          !isOpenDocument(session.document) ||
          !Number.isInteger(message.modeRunId)
        ) return;
        if (message.active) {
          const pending = session.pendingCoordinatePointCreationStart;
          if (
            !pending ||
            pending.requestId !== message.modeRunId ||
            pending.documentVersion !== message.documentVersion ||
            session.document.version !== message.documentVersion
          ) return;
          coordinatePointCreationModeRuns.set(session, message.modeRunId);
        } else {
          if (coordinatePointCreationModeRuns.get(session) !== message.modeRunId) return;
          coordinatePointCreationModeRuns.delete(session);
          if (session.pendingCoordinatePointCreationStart?.requestId === message.modeRunId) {
            session.pendingCoordinatePointCreationStart = null;
          }
          canvasFreePointAtPointerFeature?.cancelCoordinatePointCreationRun(session, message.modeRunId);
        }
        updateCoordinatePointCreationContext();
        return;
      }
      if (message.type === "canvasCoordinatePointCreationClick") {
        if (
          !isVscodeCanvasPointer(message.pointer) ||
          !Number.isInteger(message.modeRunId) ||
          !session.webviewReady ||
          sessions.get(session.documentUri, "canvas") !== session ||
          !isOpenDocument(session.document) ||
          coordinatePointCreationModeRuns.get(session) !== message.modeRunId ||
          !Number.isInteger(message.documentVersion)
        ) return;
        canvasFreePointAtPointerFeature?.handleCoordinatePointCreationClick(
          canvasFreePointEndpointFor(session),
          message.documentVersion,
          message.pointer,
          message.modeRunId
        );
        return;
      }
      if (message.type === "canvasPointerPublication") {
        if (
          !isVscodeCanvasPointer(message.pointer) ||
          !session.webviewReady ||
          sessions.get(session.documentUri, "canvas") !== session ||
          !isOpenDocument(session.document) ||
          session.authoritativeDocumentVersion !== message.documentVersion ||
          session.document.version !== message.documentVersion
        ) return;
        session.lastCanvasPointer = message.pointer;
        return;
      }
      if (message.type === "canvasFreePointAtPointerResult") {
        canvasFreePointAtPointerFeature?.handleResult(session, session.document, message);
        return;
      }
      if (message.type === "canvasCoordinatePointCreationStartResult") {
        const pending = session.pendingCoordinatePointCreationStart;
        if (
          !pending ||
          pending.requestId !== message.requestId ||
          pending.documentVersion !== message.documentVersion
        ) return;
        session.pendingCoordinatePointCreationStart = null;
        if (
          message.status === "rejected" &&
          pending.documentVersion === message.documentVersion &&
          session.hostDocumentUri === String(canonicalVscodeDocumentId(session.document.uri))
        ) {
          void vscode.window.showErrorMessage(message.errorMessage ?? canvasPresentationTextFor("canvas.staleSourceAnchor", vscode.env?.language ?? "en"));
        }
        return;
      }
      if (message.type === "runtimeDiagnosticsPublication") {
        acceptRuntimeDiagnosticsPublication(session, message);
        return;
      }
      if (message.type === "canvasThemePublication") {
        canvasThemeWarningFeature.acceptCanvasThemePublication({
          ...message,
          sessionToken: session,
          sessionDocumentUri: session.documentUri,
          sessionIsCurrent: sessions.get(session.documentUri, "canvas") === session &&
            isOpenDocument(session.document) &&
            session.authoritativeDocumentVersion === message.documentVersion,
          currentDocumentVersion: session.document.version
        });
        return;
      }
      if (message.type === "canvasActivePickDefinitionFocusProof") {
        const pending = pendingDefinitionShortcut;
        const confirmation = pending?.activePickFocusConfirmation;
        if (!pending || pending.session !== session || pending.probeId !== message.probeId ||
            !confirmation || confirmation.id !== message.confirmationId) return;
        try {
          if (message.current === true && confirmation.isCurrent()) {
            void vscode.window.showInformationMessage(canvasPresentationTextFor("canvas.sourceDefinitionClosePick", extensionDisplayLanguage()));
          }
        } catch {
          // A recheck that cannot prove current authority produces no notice.
        } finally {
          if (pendingDefinitionShortcut === pending) pendingDefinitionShortcut = null;
        }
        return;
      }
      if (message.type === "canvasSourceDefinitionShortcutProof") {
        const pending = pendingDefinitionShortcut;
        if (!pending || pending.session !== session || pending.probeId !== message.probeId || pending.verifyingActivePick) return;
        const activePick = message.activePick;
        if (activePick !== undefined) {
          // Claim this reply before reading saved bytes. A duplicate cannot start
          // a second check, and a new key or retired ticket supersedes this one.
          pending.verifyingActivePick = true;
          const host = activeVscodeMultiDocumentHost();
          const authority = () => {
            if (!host || activeVscodeMultiDocumentHost() !== host || pendingDefinitionShortcut !== pending ||
                !activePick || !Number.isSafeInteger(activePick.requestId) || !activePick.frame ||
                pending.activePickAtInvocation?.requestId !== activePick.requestId ||
                pending.activePickAtInvocation.graphRequest !== session.graphDiagnosticRequest ||
                sessions.get(session.documentUri, "canvas") !== session || !isOpenDocument(session.document) ||
                pending.documentVersion !== session.document.version || session.authoritativeDocumentVersion !== pending.documentVersion ||
                !session.panel.active || !session.panel.visible || canvasSessionForCommand() !== session ||
                !vscode.window.state.focused || canvasRefusalEditableSessions.has(session) ||
                canvasCommitsInFlight.has(session) || referencePickFeature.currentDraftDefinitionPickRequestFor(session.document, session.panel) !== activePick.requestId) return null;
            const state = host.diagnosticsStateFor(session.document);
            const accepted = currentCanvasReferenceCopyGraph(session, { graph: activePick.frame });
            return state.status === "current" && state.owner === "multi-document" &&
              accepted && state.snapshot.compiled === accepted.compiled
              ? { snapshot: state.snapshot, result: accepted.result } : null;
          };
          try {
            const atReply = authority();
            if (!host || !atReply) return;
            const saved = await host.verifySavedUnassignedPickGraph(session.document, atReply.snapshot, { observeOnly: true });
            const isCurrent = () => {
              const now = authority();
              return Boolean(saved?.() && now?.snapshot === atReply.snapshot && now.result === atReply.result);
            };
            if (!isCurrent()) return;
            const confirmationId = ++definitionShortcutProbeSequence;
            pending.activePickFocusConfirmation = { id: confirmationId, isCurrent };
            // Window and panel focus do not prove that the Canvas viewport
            // still has DOM focus after the asynchronous saved-file read.
            if (!await session.panel.webview.postMessage({
              type: "canvasActivePickDefinitionFocusProbe", probeId: pending.probeId, confirmationId
            } satisfies ExtensionToVscodeMessage)) pending.activePickFocusConfirmation = undefined;
          } catch {
            // A failed saved-byte or renderer proof cannot authorize guidance.
            pending.activePickFocusConfirmation = undefined;
          } finally {
            if (pendingDefinitionShortcut === pending && !pending.activePickFocusConfirmation) pendingDefinitionShortcut = null;
          }
          return;
        }
        const proof = message.selection;
        if (!proof || proof.documentVersion !== pending.documentVersion ||
            !Number.isSafeInteger(proof.selectionGeneration) || !proof.runtimeElementId) {
          pendingDefinitionShortcut = null;
          return;
        }
        pending.selection = proof;
        completeCanvasDefinitionShortcut();
        return;
      }
      if(message.type==="canvasBelongingRangeChoiceRequest"){
        const current=()=>session.surfaceKind==="canvas"&&sessions.get(session.documentUri,"canvas")===session&&
          isOpenDocument(session.document)&&session.document.version===message.documentVersion;
        if(!current()||!Number.isSafeInteger(message.requestId)||message.items.length<2||
          new Set(message.items.map(item=>item.key)).size!==message.items.length)return;
        const selected=await nativeShowQuickPick(message.items.map(item=>({...item})),{
          placeHolder:extensionDisplayLanguage().startsWith("ja")?"所属範囲を選択":"Select belonging range"
        });
        if(current())void session.panel.webview.postMessage({type:"canvasBelongingRangeChoiceResult",
          requestId:message.requestId,documentVersion:message.documentVersion,key:selected?.key??null} satisfies ExtensionToVscodeMessage);
        return;
      }
      if (message.type === "canvasObservationPublication") {
        const previousSelection = ordinaryDefinitionObservation(session)?.nativeSelection;
        const accepted = observationFeature.acceptCanvasPublication({
          sessionDocumentUri: session.documentUri,
          sessionSurfaceKind: session.surfaceKind,
          sessionIsCurrent: sessions.get(session.documentUri, "canvas") === session && isOpenDocument(session.document),
          currentDocumentVersion: session.document.version,
          ...(message.snapshot === null
            ? { snapshot: null, documentVersion: message.documentVersion }
            : { snapshot: message.snapshot })
        });
        if (accepted && (previousSelection || message.snapshot?.nativeSelection)) {
          const nextSelection = message.snapshot?.nativeSelection;
          if (!nextSelection ||
              (previousSelection && nextSelection.generation !== previousSelection.generation)) {
            session.referenceCopy?.cancel();
          }
          updateCanvasReferenceCopyContext();
        }
        handleExtractModuleCanvasObservationPublication(session.document);
        if (accepted) completeCanvasDefinitionShortcut();
        return;
      }
      if (message.type === "inlineModuleCanvasTargetsPublication") {
        if (
          !session.webviewReady ||
          !isOpenDocument(session.document) ||
          sessions.get(session.documentUri, "canvas") !== session ||
          session.authoritativeDocumentVersion !== message.documentVersion ||
          session.document.version !== message.documentVersion
        ) return;
        handleInlineModuleCanvasTargetsPublication(session.document, message);
        return;
      }
      if (message.type === "canvasRibbonPositionCommit") {
        await commitCanvasRibbonPosition(message.ribbonId,message.x,message.y);
        return;
      }
      if (message.type === "toggleCanvasGridSnap") {
        await vscode.commands.executeCommand("nuinuiCAD.toggleCanvasGridSnap");
        return;
      }
      if (message.type === "toggleCanvasGrid") {
        await vscode.commands.executeCommand("nuinuiCAD.toggleCanvasGrid");
        return;
      }
      if (message.type === "configureCanvasGrid") {
        await vscode.commands.executeCommand("nuinuiCAD.configureCanvasGrid");
        return;
      }
      if (message.type === "webviewAuthoritativeDocumentReady") {
        const documentReadyReceivedAt = session.canvasOpenCapture ? performance.now() : null;
        if (
          message.documentVersion !== session.document.version ||
          !panel.visible ||
          !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
          session.compilerFailureDocumentVersion === message.documentVersion ||
          compilerFailuresByDocument.get(session.document)?.documentVersion === message.documentVersion ||
          sessions.get(session.documentUri, "canvas") !== session ||
          !openDocumentAnalysis.isOpen(session.document)
        ) return;
        session.authoritativeDocumentVersion = message.documentVersion;
        const hoverSource = canvasHoverSourceByPanel.get(panel)?.source;
        if (hoverSource && hoverSource.generation === message.hoverSourceGeneration &&
            hoverSource.version === message.documentVersion && hoverSource.raw === session.document.getText()) {
          session.hoverReady = { generation: hoverSource.generation, incarnation: message.incarnationId };
        }
        updateCanvasReferenceCopyContext();
        postCurrentCanvasUpdate(session);
        if (documentReadyReceivedAt !== null) {
          session.canvasOpenCapture!.authoritativeDocumentAt = documentReadyReceivedAt;
          const authority = activeVscodeMultiDocumentHost()?.canvasOpenMeasurementAuthorityFor(session.document);
          recordCanvasOpenHostPhase(session, "authoritativeDocumentReadyReceived", {
            documentVersion: message.documentVersion,
            sourceRevision: authority?.sourceRevision ?? null,
            graphRevision: authority?.graphRevision ?? null
          }, documentReadyReceivedAt);
        }
        updateCoordinatePointCreationContext();
        canvasFreePointAtPointerFeature?.handleAuthoritativeDocumentReady(
          session,
          session.document,
          message.documentVersion
        );
        handleInlineModuleCanvasAuthoritativeDocumentReady(session.document, message.documentVersion);
        handleExtractModuleCanvasAuthoritativeDocumentReady(session.document, message.documentVersion);
        deliverPendingCanvasNavigation(session);
        sessions.replayLatestMultiDocumentGraphPublication(session);
        return;
      }
      if (message.type === "canvasGeneratedSelection") {
        if (session.surfaceKind !== "canvas" || !Number.isSafeInteger(message.generation) ||
            !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId)) return;
        if (session.generatedSelectionIncarnation !== message.incarnationId) {
          session.generatedSelectionIncarnation = message.incarnationId;
          session.generatedSelectionGeneration = -1;
        }
        if (message.generation <= session.generatedSelectionGeneration) return;
        const proof = message.proof;
        session.generatedSelectionGeneration = message.generation;
        session.generatedSelection = proof && proof.generation === message.generation &&
          proof.incarnationId === message.incarnationId && validCanvasGeneratedSelectionProof(proof) ? proof : null;
        if (session.pendingSourceDefinitionRequest?.generated &&
            session.pendingSourceDefinitionRequest.generated !== session.generatedSelection) {
          session.pendingSourceDefinitionRequest = null;
        }
        updateGeneratedSelectionContext();
        return;
      }
      if (message.type === "canvasGeneratedDefinitionConfirmation") {
        const pending = session.pendingSourceDefinitionRequest;
        if (pending?.requestId !== message.requestId || pending.generated?.generation !== message.generation ||
            !pending.confirmGenerated) return;
        const complete = pending.confirmGenerated;
        pending.confirmGenerated = undefined;
        try { if (message.current === true) await complete(); }
        finally {
          if (session.pendingSourceDefinitionRequest === pending) session.pendingSourceDefinitionRequest = null;
        }
        return;
      }
      if (message.type === "canvasSourceDefinitionResult") {
        try { await handleCanvasSourceDefinitionResult(session, message); }
        finally {
          if (inactiveDefinitionTransfer?.requestId === message.requestId) inactiveDefinitionTransfer = undefined;
        }
        return;
      }
      if (message.type === "canvasNavigationResult") {
        handleCanvasNavigationResult(session, message);
        return;
      }
      if (message.type === "canvasLayerDeclarationDefinition") {
        const document = session.document;
        const authority = readSourceConversionAuthority(document);
        const panel = session.panel;
        const tabs = vscode.window.tabGroups;
        const originGroup = tabs.activeTabGroup;
        const originTab = originGroup.activeTab;
        if (!authority || !panel.active || !isNuiCanvasTab(originTab?.input)) return;
        const originEditor = vscode.window.activeTextEditor ?? undefined;
        let retired = false;
        const observeDeparture = () => {
          const editor = vscode.window.activeTextEditor ?? undefined;
          // Quick Pick can temporarily take focus without changing the
          // workbench's active tab or selecting another text editor.
          retired ||= !panel.visible || !vscode.window.state.focused ||
            tabs.activeTabGroup !== originGroup || originGroup.activeTab !== originTab ||
            (editor !== undefined && editor !== originEditor);
        };
        const stillCurrent = () => {
          observeDeparture();
          return !retired && session.surfaceKind === "canvas" && session.document === document &&
            sessions.get(session.documentUri, "canvas") === session && isOpenDocument(document) &&
            message.documentUri === session.hostDocumentUri && message.documentVersion === document.version;
        };
        const observers = [
          tabs.onDidChangeTabs(observeDeparture), tabs.onDidChangeTabGroups(observeDeparture),
          vscode.window.onDidChangeActiveTextEditor(editor => {
            if (editor !== undefined && editor !== originEditor) retired = true;
            observeDeparture();
          }),
          vscode.window.onDidChangeWindowState(observeDeparture),
          panel.onDidChangeViewState(observeDeparture)
        ];
        try {
          await showCanvasLayerDeclarationDefinition(document, message, authority, stillCurrent,
            extensionDisplayLanguage(), target => {
              const placement = canvasDefinitionPlacementFor(target, document);
              return canvasDefinitionPlacementIsCurrent(placement) ? placement.column : undefined;
            });
        } finally {
          for (const observer of observers) observer.dispose();
        }
        return;
      }
      if (message.type === "canvasLayerBindingDefinition") {
        const document = session.document;
        const authority = readSourceConversionAuthority(document);
        if (!authority || message.documentUri !== session.hostDocumentUri || message.documentVersion !== document.version ||
            message.sourceRevision !== authority.sourceRevision || message.graphRevision !== authority.graphRevision ||
            typeof message.bindingId !== "string") return;
        const compiled = authority.compiled;
        const data = compiled.document;
        const slots = data?.sourcePublicLayerVisibilitySlots ?? [];
        const controls = data?.sourceLayerBindingControls ?? [];
        const publicSlot = slots.find(slot => slot.definitionControl?.key === message.bindingId);
        const callerSlot = slots.find(slot => slot.callerParameter?.key === message.bindingId);
        const exactControls = controls.filter(control => control.bindingId === message.bindingId);
        let offset = exactControls[0]?.sourceOffset ?? callerSlot?.callerParameter?.sourceOffset ??
          publicSlot?.definitionControl?.sourceOffset;
        if (message.localWitness !== undefined || message.normalizedSource !== undefined) {
          const witness = message.localWitness;
          const source = compiled.spans.sourceMap.source;
          if (!witness || typeof witness !== "object" || Array.isArray(witness) ||
              authority.graphRevision !== undefined || publicSlot || callerSlot ||
              message.normalizedSource !== source || !Number.isSafeInteger(witness.terminalOffset) ||
              witness.terminalOffset < 0 || witness.terminalOffset >= source.length) return;
          const keys = Object.keys(witness).sort().join(",");
          if (witness.kind === "default") {
            if (keys !== "kind,terminalOffset") return;
          } else if (witness.kind === "declaration") {
            if (keys !== "from,kind,terminalOffset,to" || !Number.isSafeInteger(witness.from) ||
                !Number.isSafeInteger(witness.to) || witness.from < 0 || witness.from >= witness.to ||
                witness.to > source.length) return;
          } else return;
          const scopes = compiled.sourceLexicalNamespace?.scopeIndex;
          if (!scopes) return;
          const indexes = compiled.statements.flatMap((statement, index) => {
            if (statement.kind !== "layerDeclaration") return [];
            const span = statement.namePhysicalSpan;
            const name = span?.sourceRevision === authority.sourceRevision && span.segments.length === 1
              ? span.segments[0] : undefined;
            if (!name) return [];
            const scopeId = scopes?.scopeOfStatement.get(index);
            const scopeKind = scopeId === undefined ? undefined : scopes?.scopes.get(scopeId)?.kind;
            if (witness.kind === "default") {
              return statement.configuration?.kind === "default" && scopeId === scopes?.rootScopeId ? [index] : [];
            }
            if (statement.configuration || (scopeKind !== "root" && scopeKind !== "group" && scopeKind !== "example") ||
                name.from !== witness.from || name.to !== witness.to) return [];
            // A Group nested in a Module is still definition-owned. Only
            // ordinary local Layer declarations can prove this route.
            for (let owner = scopeId; owner != null;) {
              const scope = scopes?.scopes.get(owner);
              if (!scope || scope.kind === "module") return [];
              owner = scope.parentId ?? undefined;
            }
            return [index];
          });
          if (indexes.length !== 1) return;
          const value = data?.sourceLayerVisibilityValues?.get(indexes[0]!);
          if (value?.kind !== "binding") return;
          const bySource = controls.filter(control => control.sourceBindingId === value.bindingId);
          if (bySource.length !== 1) return;
          const terminal = bySource[0]!;
          if (terminal.sourceOffset !== witness.terminalOffset ||
              exactControls.some(control => control.bindingId !== terminal.bindingId ||
                control.sourceOffset !== terminal.sourceOffset)) return;
          offset = terminal.sourceOffset;
        }
        const stillCurrent = () => authority.isCurrent() && session.document === document &&
          sessions.get(session.documentUri, "canvas") === session && isOpenDocument(document);
        if (offset === undefined || !stillCurrent() || !await authority.savedDependenciesAreCurrent() || !stillCurrent()) return;
        const context = authority.compiled.moduleRuntimeContext;
        const definition = publicSlot && [...context?.documentsById.values() ?? []].find(source =>
          source.documentId === publicSlot.definitionDocumentId);
        if (publicSlot?.definitionDocumentId && !definition) return;
        let targetDocument = document;
        if (definition?.source.kind === "dependency-saved") {
          try {
            targetDocument = await vscode.workspace.openTextDocument(vscode.Uri.parse(String(definition.documentId)));
          } catch {
            return;
          }
          if (!stillCurrent() || targetDocument.isDirty ||
              normalizedSourceFor(targetDocument.getText()) !== definition.source.normalizedSource ||
              !await authority.savedDependenciesAreCurrent() || !stillCurrent() ||
              targetDocument.isDirty || normalizedSourceFor(targetDocument.getText()) !== definition.source.normalizedSource) return;
        }
        const normalized = normalizedSourceFor(targetDocument.getText());
        if (offset < 0 || offset >= normalized.length) return;
        const line = normalized.slice(0, offset).split("\n").length - 1;
        const lastNewline = normalized.lastIndexOf("\n", offset - 1);
        const caret = new vscode.Position(line, offset - lastNewline - 1);
        await vscode.window.showTextDocument(targetDocument, { selection: new vscode.Range(caret, caret) });
        return;
      }

      if (message.type === "canvasLayerViewUpdate") {
        const proof = session.canvasLayerViewProof;
        const version = session.document.version;
        if (!proof || sessions.get(session.documentUri, "canvas") !== session || !panel.visible ||
            !isOpenDocument(session.document) || message.hostDocumentUri !== session.hostDocumentUri ||
            proof.frame.documentVersion !== version || session.authoritativeDocumentVersion !== version ||
            session.compilerFailureDocumentVersion === version ||
            surfaceFeedbackDiagnostics.currentCanvasUpdate(session.surfaceFeedbackSession) ||
            proof.incarnationId !== message.incarnationId ||
            !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId) ||
            !sameCanvasLayerViewFrame(proof.frame, message.frame) ||
            !Number.isSafeInteger(message.requestId) || message.requestId <= proof.requestId ||
            !Array.isArray(message.changes) || !canvasLayerViewAuthorityIsCurrent(session, proof.frame)) return;
        // Process row deltas, not an optimistic whole-map replacement. Rapid
        // independent requests cannot overwrite one another or unproven rows.
        const next = new Map((session.canvasLayerViewOverrides ?? []).map(row => [row.rowId, row]));
        const seen = new Set<string>();
        for (const change of message.changes) {
          if (!change || typeof change.rowId !== "string" || seen.has(change.rowId) ||
              (change.visible !== null && typeof change.visible !== "boolean")) return;
          const sourceVisible = proof.defaults.get(change.rowId);
          if (sourceVisible === undefined) return;
          seen.add(change.rowId);
          if (change.visible === null || change.visible === sourceVisible) next.delete(change.rowId);
          else next.set(change.rowId, { rowId: change.rowId, sourceVisible, visible: change.visible });
        }
        session.canvasLayerViewOverrides = [...next.values()];
        proof.requestId = message.requestId;
        // The selected/visible occurrence changed, not the accepted saved
        // graph evaluation. Keep its Rust result for the next Copy proof.
        session.referenceCopy?.invalidate();
        publishCanvasLayerView(session, message.requestId);
        return;
      }

      if (message.type === "lockedBezierStartLengthCancel") {
        cancelLockedBezierGesture(session, message);
        return;
      }
      if (message.type === "lockedBezierStartLengthRequest") {
        await handleLockedBezierStartLengthRequest(session, message);
        return;
      }

      if (message.type === "canvasNativeEditFence" || message.type === "canvasNativeEditBusy") {
        if (!surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession,message.incarnationId)) return;
        if(message.type==="canvasNativeEditFence"){
          nativeEditFenceBySession.set(session,message.busy===true);
          updateNativeEditFenceContext();
        }else if(canvasSessionForCommand()===session)reportNativeEditBusy();
        return;
      }
      if (message.type === "canvasSnapshotSaveRejected") {
        const pending = pendingSnapshotSaves.get(session);
        if (pending?.requestId === message.requestId && pending.incarnationId === message.incarnationId &&
            surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId)) {
          finishUnplannedSnapshotSave(session, message.requestId,
            typeof message.explanation === "string" ? message.explanation : undefined);
        }
        return;
      }
      if (message.type === "canvasSnapshotSaveValidated") {
        const pending=pendingSnapshotSaves.get(session);
        if(pending?.requestId===message.requestId && pending.validation?.id===message.validationId)
          pending.validation.resolve(message.current===true);
        return;
      }
      if (message.type === "canvasSnapshotSavePlan") {
        const pending = pendingSnapshotSaves.get(session);
        if (!pending || pending.saving || pending.requestId !== message.requestId) return;
        pending.saving = true;
        clearTimeout(pending.planTimeout);
        try { await pending.consume(message); }
        finally {
          if (pendingSnapshotSaves.get(session) === pending) pendingSnapshotSaves.delete(session);
          if(sessions.get(session.documentUri,"canvas")===session)
            void session.panel.webview.postMessage({type:"canvasSnapshotSaveFinished",requestId:message.requestId} satisfies ExtensionToVscodeMessage);
        }
        return;
      }

      if (message.type === "canvasCommit") {
        if (message.nativeReleaseCapture && !benchmarkConfig?.nativeRelease) return;
        if (benchmarkConfig && (!isNativeReleaseBenchmarkSession(session) ||
            !isScopedNativeCanvasReleaseCommit(message, {
              runId: benchmarkConfig.runId, hostDocumentUri: session.hostDocumentUri, originalSource: benchmarkConfig.fixtureSource
            }))) return;
        if (message.nativeReleaseCapture?.purpose === "release" && message.operationId !== undefined) {
          nativeReleaseHostTimelines.set(session, new NativeCanvasReleaseHostTimeline(
            message.operationId, message.expectedDocumentVersion, normalizedSourceFor(message.sourceText), () => performance.now()
          ));
        } else if (message.nativeReleaseCapture?.purpose === "reset") {
          nativeReleaseHostTimelines.delete(session);
        }
        if(pairedDragHost&&message.dragOrigin&&message.operationId!==undefined)pairedDragHost.observe({side:"legacy",documentUri:session.document.uri.toString(),version:message.expectedDocumentVersion,operationId:message.operationId});
        await applyCanvasCommit(session, message);
        return;
      }
      if (message.type === "canvasReferenceCopyProof" || message.type === "canvasReferenceCopyBatchProof" ||
          message.type === "canvasReferenceCopyStaleCandidates") {
        if (benchmarkConfig || !session.referenceCopy ||
          !surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, message.incarnationId)) return;
        if (message.type === "canvasReferenceCopyProof" && !message.identity) {
          session.referenceCopy.publish(message.generation, null, []);
          return;
        }
        if (message.type === "canvasReferenceCopyProof" && !session.referenceCopy.canPublish(message.generation)) return;
        const prepare = (member: CanvasReferenceCopyBatchMember, forBatch: boolean) => {
          const { identity } = member;
          if (!forBatch && identity.graph && !identity.generated) {
            if (member.graphPrivateTemplateId) {
              const proof = currentNativeGeneratedSelection(session);
              if (proof?.generatedElementId !== identity.runtimeElementId ||
                  proof.templateElementId !== member.graphPrivateTemplateId ||
                  proof.graph?.evaluationRequestId !== identity.graph.evaluationRequestId) {
                return { identity, leaves: [], privateModule: false, unsupported: false, displayName: undefined };
              }
              graphCopySelectionByIdentity.set(identity, { kind: "generated-private", proof });
            } else {
              const generation = ordinaryGraphCopySelectionGeneration(session, identity);
              if (generation === null) {
                return { identity, leaves: [], privateModule: false, unsupported: false, displayName: undefined };
              }
              graphCopySelectionByIdentity.set(identity, { kind: "ordinary", generation });
            }
          }
          if (currentCanvasGraphRuntimePublicationFor(session.document)?.canvasRuntime?.unassignedReferenceDraft) {
            const authority = forBatch ? null : partialReferenceCopyAuthority(session, identity);
            const accepted = authority?.accepted;
            const leaf = accepted ? canvasPartialExampleTailCopyLeaf(accepted.compiled,
              accepted.result.decoded ??= evaluationPayloadToResult(accepted.result.payload), identity.runtimeElementId) : null;
            if (authority && leaf) partialCopyIdleByIdentity.set(identity, authority.idleFence);
            return { identity, leaves: leaf ? [leaf] : [], privateModule: false, unsupported: false, displayName: undefined };
          }
          // Admission and publish stay synchronous; publish still validates freshness
          // after leaf construction. Replay must not reconstruct graph candidates.
          let displayName = !identity.graph && typeof member.displayName === "string" ? member.displayName : undefined;
          let unsupported = !identity.graph && member.localUnsupported === true;
          let privateModule = member.localPrivateModule === true &&
            !identity.graph && !identity.staleGraph && !identity.generated && !member.localLeaves?.length;
          let leaves: readonly CanvasReferenceCopyLeaf[] = identity.graph || identity.staleGraph ||
            identity.localExample || member.localPrivateModule ? [] :
            (member.localLeaves ?? []).filter(leaf => !leaf.moduleDefinitionScope && !leaf.exampleTailScope);
          if (identity.localExample === true) {
            // A local Example request names only the canonical Host occurrence.
            // Do not combine a rendered client ID with independent Source claims.
            const publication = latestVscodeMultiDocumentGraphPublicationFor(session.documentUri);
            if (!forBatch && !identity.graph && !identity.staleGraph && !identity.generated && identity.localGraph &&
                canvasReferenceCopyIdentityIsCurrent(session, identity) && publication?.status === "current" &&
                publication.localExampleCopyOccurrences?.some(occurrence =>
                  occurrence.runtimeElementId === identity.runtimeElementId)) {
              const provenLeaves = activeVscodeMultiDocumentHost()?.localExampleReferenceCopyLeavesFor(session.document, {
                ...identity.localGraph, rootDocumentId: publication.graph.rootDocumentId
              }, identity.runtimeElementId);
              if (provenLeaves) leaves = provenLeaves;
            }
            return { identity, leaves, privateModule: false, displayName, unsupported };
          }
          if (identity.staleGraph && !member.localLeaves && canvasReferenceCopyIdentityIsCurrent(session, identity, forBatch)) {
            const stale = currentStaleCanvasReferenceCopy(session, identity);
            const document = stale?.continuity.oldCompiled.document;
            if (stale && document) {
              const eligible = canvasPresentationEligibleElementIds({
                elements: document.elements,
                evaluation: stale.result, showCanvasPoints: true,
                canvasLayerPresentation: projectCanvasLayerPresentation({
                  rootDocumentId: session.hostDocumentUri,
                  compiledDocument: stale.continuity.oldCompiled,
                  moduleMaterialization: stale.continuity.oldCompiled.moduleMaterialization,
                  elements: document.elements, evaluation: stale.result, sourceVisibility: true,
                  viewOverrides: new Map((session.canvasLayerViewOverrides ?? []).map(row => [row.rowId, row]))
                })
              });
              const proof = proveStaleCanvasReference({
                continuity: stale.continuity, elementId: identity.runtimeElementId,
                accepted: { prepared: stale.continuity.oldPrepared, evaluation: stale.result },
                oldCanvasEligibleElementIds: eligible
              });
              if (proof.status === "unverified") {
                const owner = referencePickIdentityForSelectedElement(stale.continuity.oldCompiled, identity.runtimeElementId)?.identity;
                const historical = identity.staleGraph;
                if (owner?.sourceDocumentId === historical.sourceDocumentId &&
                    owner?.sourceStatementId === historical.sourceStatementId &&
                    JSON.stringify(owner?.instancePath) === JSON.stringify(historical.instancePath)) leaves = proof.leaves;
              }
            }
          }
          if (identity.graph && canvasReferenceCopyIdentityIsCurrent(session, identity, forBatch)) {
            const authority = currentCanvasReferenceCopyGraph(session, identity);
            if (authority) {
              const { compiled, result } = authority;
              result.decoded ??= evaluationPayloadToResult(result.payload);
              const evaluation = result.decoded;
              const geometry = evaluation.computedGeometry.get(identity.runtimeElementId);
              displayName = geometry?.name;
              unsupported = Boolean(geometry && !canvasReferenceCopyBodyGeometrySupported(geometry));
              const generated = identity.generated;
              const document = compiled.document;
              if ((generated || member.graphPrivateTemplateId) && document) {
                result.generatedEligibility ??= canvasGeneratedSelectionEligibility({
                  elements: document.elements,
                  evaluation, showCanvasPoints: true
                }, indexGeneratedCanvasSelection({ elements: document.elements, evaluation, frame: {} }));
              }
              const templateId = member.graphPrivateTemplateId;
              const native = templateId ? currentNativeGeneratedSelection(session) : null;
              const originId = templateId ?? identity.runtimeElementId;
              const owner = compiled.moduleMaterialization?.originByRuntimeElementId.get(originId);
              if (forBatch && displayName && owner?.kind === "moduleBody") {
                const instanceNames = owner.instancePath.map(id =>
                  compiled.moduleSemanticAnalysis?.instancesByStatementId.get(id)?.name ?? id);
                if (instanceNames.length > 0) {
                  const match = /^(\[i=.*?\] )(.*)$/.exec(displayName);
                  displayName = match
                    ? match[1] + [...instanceNames, match[2]].join("::")
                    : [...instanceNames, displayName].join("::");
                }
              }
              const exactModuleCopyOwner = !generated && owner?.kind === "moduleBody" &&
                  owner.sourceDocumentId === identity.graph.sourceDocumentId &&
                  owner.sourceStatementId === identity.graph.sourceStatementId &&
                  JSON.stringify(owner.instancePath) === JSON.stringify(identity.graph.instancePath) &&
                  evaluation.computedGeometry.has(identity.runtimeElementId) &&
                  (!templateId || (forBatch
                    ? result.generatedEligibility?.get(identity.runtimeElementId)?.templateElementId === templateId
                    : native?.generatedElementId === identity.runtimeElementId &&
                      native.templateElementId === templateId && native.graph?.evaluationRequestId === identity.graph.evaluationRequestId));
              const publicExampleLeaves = !forBatch && exactModuleCopyOwner && !templateId
                ? canvasExampleTailPublicCopyLeaves(compiled, geometry, identity.runtimeElementId) : [];
              if (publicExampleLeaves.length) return { identity, leaves: publicExampleLeaves, displayName, unsupported: false, privateModule: false };
              if (exactModuleCopyOwner) {
                privateModule = isPrivateModuleReferenceOrigin(originId, compiled) &&
                  (forBatch || !!templateId || !exampleTransformCopyReference(compiled, originId));
              }
              const definitionLeaf = !forBatch && exactModuleCopyOwner && !templateId
                ? canvasModuleDefinitionReferenceCopyLeaf(compiled, identity.runtimeElementId, identity.graph.rootDocumentId) : null;
              if (definitionLeaf) {
                leaves = [definitionLeaf];
                privateModule = false;
              }
              const authoredRoles = (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
              const selectionInput = { compiled, evaluation, selectedElementId: identity.runtimeElementId, stagedAuthoredMembers: authoredRoles };
              const candidate = (privateModule && (forBatch || !exactModuleCopyOwner)) || templateId ? null : generated
                ? result.generatedEligibility && referencePickCandidateForSelectedGeneratedOccurrence({
                    ...selectionInput, eligibleOccurrences: result.generatedEligibility
                  })
                : referencePickCandidateForSelectedElement({
                    ...selectionInput, singleCanvasCopy: !forBatch, canvasEligibleElementIds: new Set([identity.runtimeElementId])
                  });
              const occurrence = candidate?.identity.generated;
              const occurrenceMatches = !generated || Boolean(occurrence &&
                occurrence.templateElementId === generated.templateElementId && occurrence.ordinal === generated.ordinal &&
                occurrence.occurrencePath.length === generated.occurrencePath.length &&
                occurrence.occurrencePath.every((step, i) => step.iterationIndex === generated.occurrencePath[i]?.iterationIndex &&
                  step.templateForGroupId === generated.occurrencePath[i]?.templateForGroupId));
              if (candidate && (!privateModule || candidate.savedGeneratedPublicCopy) && occurrenceMatches && candidate.identity.sourceDocumentId === identity.graph.sourceDocumentId &&
                (candidate.identity.sourceStatementId === identity.graph.sourceStatementId ||
                  (identity.graph.sourceStatementId === undefined && candidate.identity.instancePath.length === 0 &&
                    identity.graph.sourceDocumentId === identity.graph.rootDocumentId)) &&
                JSON.stringify(candidate.identity.instancePath) === JSON.stringify(identity.graph.instancePath)) {
                leaves = [...canvasReferenceCopyLeavesForCandidate(candidate, authoredRoles), ...leaves];
                if(candidate.savedGeneratedPublicCopy&&leaves.length)privateModule=false;
              }
            }
          }
          return { identity, leaves, privateModule, displayName, unsupported };
        };
        if (message.type === "canvasReferenceCopyStaleCandidates") {
          if (!session.referenceCopy.canPublish(message.generation) || typeof message.normalizedSource !== "string" ||
              !Array.isArray(message.identities) ||
              message.identities.length === 0 || message.identities.length > MAX_STALE_REFERENCE_COPY_CANDIDATES) return;
          const first = message.identities[0]?.staleGraph;
          const seen = new Set<string>();
          if (!first || !message.identities.every(identity => {
            const stale = identity?.staleGraph;
            if (!stale || identity.incarnationId !== message.incarnationId ||
                identity.generation !== message.generation || identity.graph !== undefined ||
                identity.generated !== undefined || identity.localGraph !== undefined ||
                identity.batchSelectionGeneration !== undefined || typeof identity.runtimeElementId !== "string" ||
                !identity.runtimeElementId || seen.has(identity.runtimeElementId) ||
                typeof stale.sourceDocumentId !== "string" || typeof stale.sourceStatementId !== "string" ||
                !Array.isArray(stale.instancePath) || !stale.instancePath.every((part: unknown) => typeof part === "string") ||
                stale.incarnationId !== first.incarnationId || stale.hostDocumentUri !== first.hostDocumentUri ||
                stale.documentVersion !== first.documentVersion || stale.evaluationRequestId !== first.evaluationRequestId ||
                stale.oldGraphRevision !== first.oldGraphRevision || stale.oldSourceRevision !== first.oldSourceRevision ||
                stale.currentGraphRevision !== first.currentGraphRevision || stale.currentSourceRevision !== first.currentSourceRevision) return false;
            seen.add(identity.runtimeElementId);
            return true;
          })) return;
          // Reserve the generation and invalidate earlier native availability.
          // The probe cannot retain a proof, copy leaf, or command authority.
          session.referenceCopy.publish(message.generation, null, []);
          const eligibleIds = message.identities.flatMap(identity =>
            prepare({ identity: { ...identity, normalizedSource: message.normalizedSource } }, false).leaves.length
              ? [identity.runtimeElementId] : []);
          void panel.webview.postMessage({
            type: "canvasReferenceCopyStaleCandidatesResult", generation: message.generation,
            incarnationId: message.incarnationId, eligibleIds
          } satisfies ExtensionToVscodeMessage);
          return;
        }
        if (message.type === "canvasReferenceCopyBatchProof") {
          const selection = ordinaryDefinitionObservation(session)?.nativeSelection;
          if (!Array.isArray(message.members) || !session.referenceCopy.canReceiveBatch(message.requestId,
                message.generation, message.incarnationId, message.members.length) ||
              selection?.count !== message.members.length ||
              !message.members.every(member => member?.identity?.incarnationId === message.incarnationId &&
                member.identity.generation === message.generation &&
                member.identity.batchSelectionGeneration === selection.generation &&
                !member.identity.staleGraph && canvasReferenceCopyIdentityIsCurrent(session, member.identity, true))) return;
          await session.referenceCopy.publishBatch(message.requestId, message.generation, message.members.map(member => {
            const prepared = prepare(member, true);
            return { identity: prepared.identity, leaves: prepared.leaves, displayName: prepared.displayName,
              ...(prepared.privateModule ? { refusal: "private-module" as const } :
                prepared.unsupported ? { refusal: "unsupported" as const } : {}) };
          }));
          return;
        }
        if (!message.identity || message.identity.incarnationId !== message.incarnationId ||
            message.identity.batchSelectionGeneration !== undefined) return;
        const { identity, leaves, privateModule } = prepare({ ...message, identity: message.identity }, false);
        const acceptedLeaves = session.referenceCopy.publish(message.generation, identity, leaves, privateModule);
        if (acceptedLeaves !== null) {
          void panel.webview.postMessage({
            type: "canvasReferenceCopyProofResult", generation: message.generation, leaves: acceptedLeaves,
            ...(identity.staleGraph && acceptedLeaves.length ? { unverified: true as const } : {}),
            ...(session.referenceCopy.privateRefusalGeneration() === message.generation ? { privateModule: true as const } : {})
          } satisfies ExtensionToVscodeMessage);
        }
        return;
      }
      if (message.type === "canvasReferenceCopyLeaf" || message.type === "canvasReferenceCopyConfirmed" ||
        message.type === "canvasReferenceCopyCancel") {
        if (!benchmarkConfig) await session.referenceCopy?.receive(message);
        return;
      }
      if (message.type === "rustEvaluationRequest") {
        await handleRustEvaluationRequest(session, message);
        return;
      }
      if(message.type==="canvasOpenPairedSourceArmed"||message.type==="canvasOpenPairedSourceReaction"){
        const pending=pairedSourcePending;
        if(session.surfaceKind!=="canvas"||!pending||pending.session!==session||
          pending.config.runId!==message.runId||pending.config.openId!==message.openId||pending.config.documentToken!==message.documentToken)return;
        if(message.type==="canvasOpenPairedSourceArmed"){
          const resolve=pending.resolveArmed;pending.resolveArmed=undefined;resolve?.(true);
        }else if(pending.inputAt!==undefined&&pending.sourceCommitAt!==undefined&&pending.firstResponseAt===undefined&&
          message.documentVersion===pending.config.expectedDocumentVersion&&session.document.version===message.documentVersion&&session.document.getText()===pending.afterText){
          pending.firstResponseAt=performance.now();pending.firstResponseCurrent=message.isCurrentDraw;pending.firstResponseProjected=message.isProjectedDraw;
        }
        return;
      }
      if (message.type === "canvasOpenFrameStatus") {
        if (session.surfaceKind !== "canvas") return;
        handleCanvasOpenFrameStatus(session, message);
        return;
      }
      if (message.type === "canvasOpenFrameAcknowledgement") {
        if (session.surfaceKind !== "canvas") return;
        handleCanvasOpenFrameAcknowledgement(session, message.acknowledgement);
        return;
      }
      if (message.type === "nativeReleaseBenchmarkResult") {
        if (!benchmarkConfig?.nativeRelease || !isNativeReleaseBenchmarkSession(session) ||
            message.runId !== benchmarkConfig.runId) return;
        const result = message.result as { schema?: unknown; runId?: unknown; execution?: unknown } | null;
        if (!result || result.schema !== "native-canvas-release-v1" ||
            result.runId !== benchmarkConfig.runId || result.execution !== "vscode-development-host" ||
            existsSync(benchmarkConfig.resultPath)) return;
        publishNativeCanvasReleaseResult(benchmarkConfig.resultPath, `${JSON.stringify(result, null, 2)}\n`);
        return;
      }
      if (message.type === "benchmarkResult") {
        if (!benchmarkConfig || benchmarkConfig.nativeRelease) return; // Legacy schema only.
        mkdirSync(resolve(benchmarkConfig.resultPath, ".."), { recursive: true });
        writeFileSync(benchmarkConfig.resultPath, `${JSON.stringify(message.result, null, 2)}\n`, "utf8");
        return;
      }
      if (message.type === "benchmarkError") {
        if (!benchmarkConfig || (benchmarkConfig.nativeRelease && !isNativeReleaseBenchmarkSession(session))) return;
        const errorPath = `${benchmarkConfig.resultPath}.error.json`;
        if (benchmarkConfig.nativeRelease && existsSync(errorPath)) return;
        writeFileSync(errorPath, JSON.stringify({ runId: benchmarkConfig.runId, error: message.error }, null, 2), {
          encoding: "utf8", flag: benchmarkConfig.nativeRelease ? "wx" : "w"
        });
      }
    }));
    const editableFocusAttachment = webviewEditableFocusContext?.attach(panel.webview);
    if (editableFocusAttachment) session.disposables.push(editableFocusAttachment);

    session.disposables.push(panel.onDidDispose(() => disposeCanvasSession(session, true)));
    return session;
  };

  const canvasLifecycle = createCanvasCustomEditorLifecycle<
    vscode.TextDocument, vscode.WebviewPanel, DocumentSession, CanvasOpenPanelConfig
  >({
    key: documentKey,
    isLiveDocument: document => isSupportedNuiDocument(document) && vscode.workspace.textDocuments.includes(document),
    currentSession: key => sessions.get(key, "canvas"),
    documentForSession: session => session.document,
    openNative: (document, preserveFocus) => vscode.commands.executeCommand("vscode.openWith",
      document.uri, nuiCanvasViewType, { viewColumn: vscode.ViewColumn.Beside, preserveFocus, preview:false }),
    reveal: (session, preserveFocus) => revealExistingCanvas(session.panel,preserveFocus),
    initialize: initializeCanvasPanel,
    disposePanel: panel => panel.dispose()
  });
  const canvasProvider = vscode.window.registerCustomEditorProvider(nuiCanvasViewType, {
    resolveCustomTextEditor(document, panel, token) {
      canvasLifecycle.resolve(document, panel, token.isCancellationRequested);
    }
  });
  const createCanvasPanel = canvasLifecycle.open;

  const writeCanvasOpenStatus = (status: Record<string, unknown>): void => {
    const run = canvasOpenRun;
    if (!run) return;
    writeFileSync(run.config.statusPath, `${JSON.stringify({ runId: run.config.runId, ...status }, null, 2)}\n`, "utf8");
  };

  failCanvasOpenRun = (reason, details) => {
    const run = canvasOpenRun;
    if (!run) return;
    const safeDetails = details && typeof details === "object"
      ? Object.fromEntries(["phase", "sampleIndex", "reason", "documentVersion", "sourceRevision", "graphRevision", "rustEvaluationRequestId"]
        .filter((key) => key in details)
        .map((key) => [key, (details as Record<string, unknown>)[key]]))
      : undefined;
    const pending=pairedSourcePending;
    if(pending?.session.canvasOpenCapture?.timeout)clearTimeout(pending.session.canvasOpenCapture.timeout);
    retirePairedSourcePending();
    const error = {
      schemaVersion: CANVAS_OPEN_CAPTURE_SCHEMA_VERSION,
      runId: run.config.runId,
      mode: run.config.mode,
      fixtureId: run.config.fixture.id,
      reason,
      latestFrameStatus: run.latestStatus,
      details: safeDetails,
      ...(run.config.capturePairedGeometry?{pairedSamples:run.pairedSamples}:{}),
      ...(sourceCycleConfig?{pairedSourceCycles:run.pairedSourceCycles}:{}),
      ...(pending?{pairedSourcePartial:{panelOpenId:pending.panelOpenId,operationId:pending.config.openId,beforeVersion:pending.beforeVersion,cycle:pending.cycle,
        sourceWrites:pending.sourceWrites,inputAt:pending.inputAt,sourceCommitAt:pending.sourceCommitAt,firstResponseAt:pending.firstResponseAt,
        editorResultAt:pending.editorResultAt,frameAcceptedAt:pending.frameAcceptedAt,frame:pending.frame}}:{})
    };
    writeFileSync(`${run.config.resultPath}.error.json`, `${JSON.stringify(error, null, 2)}\n`, "utf8");
    writeCanvasOpenStatus({ status: "failed", reason, latestFrameStatus: run.latestStatus, details: safeDetails });
    canvasOpenRun = null;
    void vscode.commands.executeCommand("workbench.action.quit");
  };

  const completeCanvasOpenRun = (): void => {
    const run = canvasOpenRun;
    if (!run) return;
    const result: CanvasOpenHostRunResult = {
      schemaVersion: CANVAS_OPEN_CAPTURE_SCHEMA_VERSION,
      runId: run.config.runId,
      mode: run.config.mode,
      status: "complete",
      hostPid: process.pid,
      fixtureId: run.config.fixture.id,
      fixtureHash: run.config.fixture.hash,
      warmupCount: run.config.warmupCount,
      measuredSampleCount: run.config.measuredSampleCount,
      samples: run.measuredSamples,
      ...(run.config.capturePairedGeometry?{pairedSamples:run.pairedSamples}:{}),
      ...(run.pairedSourceEdit?{pairedSourceEdit:run.pairedSourceEdit}:{}),
      ...(sourceCycleConfig?{pairedSourceCycles:run.pairedSourceCycles}:{})
    };
    writeFileSync(run.config.resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
    writeCanvasOpenStatus({ status: "complete", mode: run.config.mode, measuredSamples: run.measuredSamples.length });
    canvasOpenRun = null;
    void vscode.commands.executeCommand("workbench.action.quit");
  };

  const finishPairedNativeSourceEdit=()=>{
    const pending=pairedSourcePending,run=canvasOpenRun;
    if(!pending||!run||!pending.frame||pending.inputAt===undefined||pending.sourceCommitAt===undefined||
      pending.firstResponseAt===undefined||pending.firstResponseCurrent===undefined||pending.firstResponseProjected===undefined||pending.editorResultAt===undefined||pending.frameAcceptedAt===undefined)return;
    const {session,config}=pending;
    const authority=activeVscodeMultiDocumentHost()?.canvasOpenMeasurementAuthorityFor(session.document),identity=pending.frame.identity;
    if(!authority||!authority.graphValid||authority.rootDocumentId!==session.hostDocumentUri||authority.documentVersion!==identity.documentVersion||
      authority.sourceRevision!==identity.sourceRevision||authority.graphRevision!==identity.graphRevision||
      session.authoritativeDocumentVersion!==config.expectedDocumentVersion||
      sessions.get(session.documentUri,"canvas")!==session||session.canvasOpenCapture?.config!==config||!session.panel.visible||
      session.document.version!==config.expectedDocumentVersion||session.document.getText()!==pending.afterText||pending.sourceWrites!==1||
      pending.sourceCommitAt<pending.inputAt||pending.firstResponseAt<pending.sourceCommitAt||pending.frameAcceptedAt<pending.firstResponseAt||
      pending.editorResultAt<pending.sourceCommitAt){
      failCanvasOpenRun("paired-native-source-final-authority-mismatch");return;
    }
    const receipt:CanvasOpenPairedSourceEdit={panelOpenId:pending.panelOpenId,operationId:config.openId,beforeVersion:pending.beforeVersion,afterVersion:session.document.version,
      sourceWrites:1,inputAt:pending.inputAt,sourceCommitAt:pending.sourceCommitAt,firstResponseAt:pending.firstResponseAt,
      firstResponseCurrent:pending.firstResponseCurrent,firstResponseProjected:pending.firstResponseProjected,editorResultAt:pending.editorResultAt,frameAcceptedAt:pending.frameAcceptedAt,bufferSourceText:session.document.getText(),frame:pending.frame};
    if(session.canvasOpenCapture?.timeout){clearTimeout(session.canvasOpenCapture.timeout);session.canvasOpenCapture.timeout=null}
    if(sourceCycleConfig){
      const cycle=pending.cycle,expected=sourceCycleSlots[run.pairedSourceCycles.length];
      if(!cycle||cycle!==expected||!sourceCycleOracle){failCanvasOpenRun("paired-native-source-cycle-slot-mismatch");return}
      // Preserve the completed native transaction even if its independent
      // geometry/reset oracle fails; a failure cannot start the next input.
      run.pairedSourceCycles.push({...receipt,...cycle});
      try{
        const original=run.pairedSamples.at(-1)!;
        if(JSON.stringify(receipt.frame.renderSurface)!==JSON.stringify(original.renderSurface)||receipt.frame.webviewUserAgent!==original.webviewUserAgent)throw Error("Paired Source render surface changed");
        verifyImportedPairGeometry(receipt.frame.pairedGeometry.rows,cycle.direction==="edit"?sourceCycleOracle.after:sourceCycleOracle.before)
      }
      catch(error){failCanvasOpenRun("paired-native-source-cycle-geometry-mismatch",{reason:String(error)});return}
      retirePairedSourcePending();
      if(run.pairedSourceCycles.length<sourceCycleSlots.length){void startPairedNativeSourceEdit(session);return}
      completeCanvasOpenRun();return;
    }
    run.pairedSourceEdit=receipt;
    retirePairedSourcePending();completeCanvasOpenRun();
  };
  const startPairedNativeSourceEdit=async(session:DocumentSession)=>{
    const run=canvasOpenRun,prior=session.canvasOpenCapture,patch=run?.config.pairedNativeSourceEdit;
    if(!run||!prior||!patch||pairedSourcePending||context.extensionMode!==vscode.ExtensionMode.Test){
      failCanvasOpenRun("paired-native-source-invalid-start");return;
    }
    const cycle=sourceCycleConfig?sourceCycleSlots[run.pairedSourceCycles.length]:undefined;
    const original=run.pairedSamples.at(-1),predecessor=run.pairedSourceCycles.at(-1)?.frame??original;
    if(sourceCycleConfig&&(!cycle||!original||!predecessor||predecessor.openId!==prior.config.openId||predecessor.identity.documentVersion!==session.document.version||
      session.authoritativeDocumentVersion!==session.document.version||!sourceCycleOracle)){
      failCanvasOpenRun("paired-native-source-cycle-predecessor-mismatch");return;
    }
    if(sourceCycleConfig&&run.pairedSourceCycles.length===0){
      try{verifyImportedPairGeometry(original!.pairedGeometry.rows,sourceCycleOracle!.before)}
      catch(error){failCanvasOpenRun("paired-native-source-cycle-initial-geometry-mismatch",{reason:String(error)});return}
    }
    const edit=cycle?.direction==="reset"?{...patch,oldText:patch.newText,newText:patch.oldText,afterRootSha256:run.config.fixture.rootSourceSha256}:patch;
    const document=session.document,beforeText=document.getText(),beforeVersion=document.version;
    const afterText=beforeText.slice(0,edit.start)+edit.newText+beforeText.slice(edit.start+edit.oldText.length);
    if(beforeText.slice(edit.start,edit.start+edit.oldText.length)!==edit.oldText||
      createHash("sha256").update(beforeText,"utf8").digest("hex")!==prior.config.fixture.rootSourceSha256||
      createHash("sha256").update(afterText,"utf8").digest("hex")!==edit.afterRootSha256){
      failCanvasOpenRun("paired-native-source-fixture-mismatch");return;
    }
    try{
      // Same native editor API used by the TS capture; setup/focus is outside
      // the timed edit and the currently accepted Canvas panel remains open.
      const editor=await vscode.window.showTextDocument(document,{viewColumn:vscode.ViewColumn.One,preserveFocus:false,preview:false});
      const currentBefore=()=>canvasOpenRun===run&&sessions.get(session.documentUri,"canvas")===session&&session.panel.visible&&
        isOpenDocument(document)&&editor.document===document&&vscode.window.activeTextEditor===editor&&document.version===beforeVersion&&document.getText()===beforeText;
      if(!currentBefore()){failCanvasOpenRun("paired-native-source-before-identity-mismatch");return}
      const config:CanvasOpenPanelConfig={...prior.config,openId:nonce(),phase:cycle?.phase??prior.config.phase,sampleIndex:cycle?.index??0,expectedDocumentVersion:beforeVersion+1,
        pairedSourceEdit:true,fixture:{...prior.config.fixture,rootSourceSha256:edit.afterRootSha256}};
      const phaseRecorder=createCanvasOpenPhaseRecorder(config,"extension-host",()=>performance.now());
      const capture:NonNullable<DocumentSession["canvasOpenCapture"]>={config,phaseRecorder,startedAt:0,webviewReadyAt:null,authoritativeDocumentAt:null,
        rustRequests:new Map(),timeout:setTimeout(()=>failCanvasOpenRun("paired-native-source-timeout",run.latestStatus),run.config.panelTimeoutMs),closingForNext:false};
      session.canvasOpenCapture=capture;
      const pending:PairedSourcePending={session,panelOpenId:original?.openId??prior.config.openId,beforeVersion,beforeText,afterText,config,cycle,sourceWrites:0};
      pairedSourcePending=pending;
      pending.listener=vscode.workspace.onDidChangeTextDocument(event=>{
        if(pairedSourcePending!==pending||event.document!==document||!event.contentChanges.length)return;
        const change=event.contentChanges[0]!;
        if(pending.inputAt===undefined||pending.sourceWrites!==0||event.contentChanges.length!==1||
          event.document.version!==config.expectedDocumentVersion||change.rangeOffset!==edit.start||change.rangeLength!==edit.oldText.length||
          change.text!==edit.newText||document.getText()!==afterText){
          failCanvasOpenRun("paired-native-source-unexpected-document-change");return;
        }
        pending.sourceWrites++;pending.sourceCommitAt=performance.now();
        phaseRecorder.record("nativeSourceDocumentChange",{documentVersion:document.version},pending.sourceCommitAt);
      });
      const armed=new Promise<boolean>(resolve=>{pending.resolveArmed=resolve});
      const delivered=await session.panel.webview.postMessage({type:"canvasOpenCaptureConfig",config} satisfies ExtensionToVscodeMessage);
      if(!delivered){failCanvasOpenRun("paired-native-source-observer-delivery-refused");return}
      if(!await armed||pairedSourcePending!==pending||!currentBefore()){if(canvasOpenRun===run)failCanvasOpenRun("paired-native-source-not-armed");return}
      const range=new vscode.Range(document.positionAt(edit.start),document.positionAt(edit.start+edit.oldText.length));
      pending.inputAt=performance.now();capture.startedAt=pending.inputAt;
      phaseRecorder.record("nativeSourceInput",{documentVersion:beforeVersion},pending.inputAt);
      const applied=await editor.edit(builder=>builder.replace(range,edit.newText),{undoStopBefore:true,undoStopAfter:true});
      if(pairedSourcePending!==pending)return;
      if(!applied){failCanvasOpenRun("paired-native-source-native-edit-refused");return}
      pending.editorResultAt=performance.now();
      finishPairedNativeSourceEdit();
    }catch(error){if(canvasOpenRun===run)failCanvasOpenRun("paired-native-source-execution-failed",{reason:String(error)})}
  };

  const startCanvasOpenPanel = (document: vscode.TextDocument, phase: CanvasOpenPhase, sampleIndex: number): void => {
    const run = canvasOpenRun;
    if (!run || run.document !== document) return;
    const panelConfig: CanvasOpenPanelConfig = {
      runId: run.config.runId,
      openId: nonce(),
      documentToken: run.documentToken,
      mode: run.config.mode,
      phase,
      sampleIndex,
      expectedDocumentVersion: document.version,
      ...(run.config.capturePairedGeometry?{capturePairedGeometry:true as const}:{}),
      fixture: run.config.fixture
    };
    void createCanvasPanel(document, false, panelConfig).then(session => {
      if (!session) failCanvasOpenRun("canvas-provider-open-unavailable", { phase, sampleIndex });
    });
  };
  openNextCanvasPanel = startCanvasOpenPanel;

  const closePanelAndContinue = (
    session: DocumentSession,
    next: { phase: CanvasOpenPhase; sampleIndex: number } | null
  ): void => {
    const capture = session.canvasOpenCapture;
    if (!capture) return;
    capture.closingForNext = true;
    if (capture.timeout) {
      clearTimeout(capture.timeout);
      capture.timeout = null;
    }
    session.panel.dispose();
    if (next) {
      setTimeout(() => {
        const run = canvasOpenRun;
        if (run?.document) openNextCanvasPanel(run.document, next.phase, next.sampleIndex);
      }, 0);
    }
  };

  handleCanvasOpenFrameStatus = (session, status) => {
    const capture = session.canvasOpenCapture;
    const run = canvasOpenRun;
    if (!capture || !run || capture.config.runId !== status.runId ||
      capture.config.openId !== status.openId || capture.config.documentToken !== status.documentToken) return;
    run.latestStatus = {
      reason: status.reason,
      documentVersion: status.documentVersion,
      sourceRevision: status.sourceRevision,
      graphRevision: status.graphRevision,
      rustEvaluationRequestId: status.rustEvaluationRequestId
    };
    writeCanvasOpenStatus({
      status: "waiting-for-current-frame",
      mode: capture.config.mode,
      phase: capture.config.phase,
      sampleIndex: capture.config.sampleIndex,
      latestFrameStatus: run.latestStatus
    });
  };

  handleCanvasOpenFrameAcknowledgement = (session, acknowledgement) => {
    const capture = session.canvasOpenCapture;
    const run = canvasOpenRun;
    if (!capture || !run) return;
    const acknowledgementReceivedAt = performance.now();
    const config = capture.config;
    const identityMatches = acknowledgement.runId === config.runId &&
      acknowledgement.openId === config.openId &&
      acknowledgement.documentToken === config.documentToken &&
      acknowledgement.mode === config.mode &&
      acknowledgement.phase === config.phase &&
      acknowledgement.sampleIndex === config.sampleIndex;
    if (!identityMatches) {
      run.latestStatus = {
        reason: "panel-identity-mismatch",
        documentVersion: acknowledgement.documentVersion,
        sourceRevision: acknowledgement.sourceRevision,
        graphRevision: acknowledgement.graphRevision,
        rustEvaluationRequestId: acknowledgement.rustEvaluationRequestId
      };
      return;
    }
    if (
      run.document !== session.document ||
      sessions.get(session.documentUri, "canvas") !== session ||
      !isOpenDocument(session.document) ||
      session.document.version !== acknowledgement.documentVersion ||
      acknowledgement.documentVersion !== config.expectedDocumentVersion ||
      session.authoritativeDocumentVersion !== acknowledgement.documentVersion
    ) {
      run.latestStatus = {
        reason: "document-version-mismatch",
        documentVersion: acknowledgement.documentVersion,
        sourceRevision: acknowledgement.sourceRevision,
        graphRevision: acknowledgement.graphRevision,
        rustEvaluationRequestId: acknowledgement.rustEvaluationRequestId
      };
      return;
    }

    const acceptedIdentity = {
      runId: config.runId,
      openId: config.openId,
      documentToken: config.documentToken,
      documentVersion: acknowledgement.documentVersion,
      sourceRevision: acknowledgement.sourceRevision,
      graphRevision: acknowledgement.graphRevision,
      rustEvaluationRequestId: acknowledgement.rustEvaluationRequestId
    };
    const authority = activeVscodeMultiDocumentHost()?.canvasOpenMeasurementAuthorityFor(session.document);
    if (
      !authority ||
      authority.documentVersion !== acknowledgement.documentVersion ||
      authority.rootDocumentId !== session.hostDocumentUri ||
      authority.sourceRevision !== acknowledgement.sourceRevision ||
      authority.graphRevision !== acknowledgement.graphRevision ||
      authority.dependencyCount !== config.fixture.expectedDependencyCount ||
      !authority.graphValid ||
      (config.fixture.kind === "imported" && authority.resolvedImportCount < 1) ||
      (config.fixture.kind === "single-root" && authority.dependencyCount !== 0)
    ) {
      run.latestStatus = {
        reason: !authority ? "graphless" : !authority.graphValid ? "invalid-graph" : "graph-runtime-mismatch",
        documentVersion: acknowledgement.documentVersion,
        sourceRevision: acknowledgement.sourceRevision,
        graphRevision: acknowledgement.graphRevision,
        rustEvaluationRequestId: acknowledgement.rustEvaluationRequestId
      };
      return;
    }
    const rootSourceHash = createHash("sha256").update(session.document.getText(), "utf8").digest("hex");
    if (rootSourceHash !== config.fixture.rootSourceSha256) {
      failCanvasOpenRun("fixture-source-hash-mismatch", {
        phase: config.phase,
        sampleIndex: config.sampleIndex
      });
      return;
    }
    const rustRequest = capture.rustRequests.get(acknowledgement.rustEvaluationRequestId);
    if (!rustRequest || rustRequest.status !== "ready") {
      run.latestStatus = {
        reason: "rust-request-not-completed",
        documentVersion: acknowledgement.documentVersion,
        sourceRevision: acknowledgement.sourceRevision,
        graphRevision: acknowledgement.graphRevision,
        rustEvaluationRequestId: acknowledgement.rustEvaluationRequestId
      };
      return;
    }
    const fixture = config.fixture;
    const surface = acknowledgement.renderSurface;
    const surfaceIsCoherent = surface.backingWidthPx === Math.round(surface.cssWidthPx * surface.devicePixelRatio) &&
      surface.backingHeightPx === Math.round(surface.cssHeightPx * surface.devicePixelRatio) &&
      [surface.cssWidthPx, surface.cssHeightPx, surface.backingWidthPx, surface.backingHeightPx, surface.devicePixelRatio]
        .every((value) => Number.isFinite(value) && value > 0);
    if (
      acknowledgement.runtimeElementCount < fixture.minimumRuntimeElementCount ||
      acknowledgement.computedGeometryCount < fixture.minimumComputedGeometryCount ||
      acknowledgement.drawablePrimitiveCount < fixture.minimumDrawablePrimitiveCount ||
      !surfaceIsCoherent ||
      (acknowledgement.webviewElapsedMs !== null &&
        (!Number.isFinite(acknowledgement.webviewElapsedMs) || acknowledgement.webviewElapsedMs < 0))
    ) {
      run.latestStatus = {
        reason: !surfaceIsCoherent ? "render-surface-unavailable" : "blank-frame",
        documentVersion: acknowledgement.documentVersion,
        sourceRevision: acknowledgement.sourceRevision,
        graphRevision: acknowledgement.graphRevision,
        rustEvaluationRequestId: acknowledgement.rustEvaluationRequestId
      };
      return;
    }

    if(config.capturePairedGeometry&&(!acknowledgement.pairedGeometry||acknowledgement.pairedGeometry.rows.length!==1024)){
      failCanvasOpenRun("paired-geometry-unavailable",{phase:config.phase,sampleIndex:config.sampleIndex});return;
    }
    recordCanvasOpenHostPhase(session, "validatedCurrentFrameAcknowledgementReceived", acceptedIdentity, acknowledgementReceivedAt);
    if (capture.timeout&&!config.pairedSourceEdit) {
      clearTimeout(capture.timeout);
      capture.timeout = null;
    }
    if (config.phase === "measured" || config.capturePairedGeometry) {
      const hostElapsedMs = Math.max(0, performance.now() - capture.startedAt);
      const hostPhaseEvidence = capture.phaseRecorder.evidence();
      const webviewPhaseEvidence = acknowledgement.phaseEvidence?.clockOrigin === "webview" && Array.isArray(acknowledgement.phaseEvidence.events)
        ? acknowledgement.phaseEvidence
        : { clockOrigin: "webview" as const, events: [] };
      const hostPhaseAnalysis = analyzeCanvasOpenPhaseEvidence(hostPhaseEvidence, acceptedIdentity);
      const webviewPhaseAnalysis = analyzeCanvasOpenPhaseEvidence(webviewPhaseEvidence, acceptedIdentity);
      const sample: CanvasOpenRawSample = {
        mode: config.mode,
        sampleIndex: config.sampleIndex,
        hostElapsedMs,
        hostPid: process.pid,
        identity: {
          documentVersion: acknowledgement.documentVersion,
          sourceRevision: acknowledgement.sourceRevision,
          graphRevision: acknowledgement.graphRevision,
          rustEvaluationRequestId: acknowledgement.rustEvaluationRequestId
        },
        fixtureId: fixture.id,
        fixtureHash: fixture.hash,
        runtimeElementCount: acknowledgement.runtimeElementCount,
        computedGeometryCount: acknowledgement.computedGeometryCount,
        drawablePrimitiveCount: acknowledgement.drawablePrimitiveCount,
        webviewElapsedMs: acknowledgement.webviewElapsedMs,
        webviewUserAgent: acknowledgement.webviewUserAgent,
        renderSurface: surface,
        hostPhases: {
          panelOpenToWebviewReadyMs: monotonicDurationMs(capture.startedAt, capture.webviewReadyAt),
          panelOpenToAuthoritativeDocumentMs: monotonicDurationMs(capture.startedAt, capture.authoritativeDocumentAt),
          rustRequestServiceMs: rustRequest.serviceMs
        },
        phaseEvidence: {
          host: hostPhaseEvidence,
          webview: webviewPhaseEvidence,
          durationsMs: { ...hostPhaseAnalysis.durationsMs, ...webviewPhaseAnalysis.durationsMs },
          completeness: { ...hostPhaseAnalysis.completeness, ...webviewPhaseAnalysis.completeness }
        }
      };
      if(config.pairedSourceEdit){
        const pending=pairedSourcePending;
        if(!pending||pending.session!==session||pending.config!==config||!acknowledgement.pairedGeometry||
          pending.inputAt===undefined||pending.sourceCommitAt===undefined||pending.firstResponseAt===undefined||pending.frame){
          failCanvasOpenRun("paired-native-source-frame-without-current-transaction");return;
        }
        pending.frame={...sample,phase:config.phase,openId:config.openId,pairedGeometry:acknowledgement.pairedGeometry};
        pending.frameAcceptedAt=performance.now();
        // The actual frame may arrive before the native edit promise settles.
        // Retain the timer until both receipts are observed and authority checked.
        finishPairedNativeSourceEdit();return;
      }
      if(config.phase==="measured")run.measuredSamples.push(sample);
      if(config.capturePairedGeometry&&acknowledgement.pairedGeometry)
        run.pairedSamples.push({...sample,phase:config.phase,openId:config.openId,pairedGeometry:acknowledgement.pairedGeometry});
    }
    if (config.phase === "warmup") run.completedWarmups += 1;

    if (run.config.mode === "cold") {
      completeCanvasOpenRun();
      return;
    }
    if (config.phase === "prime") {
      closePanelAndContinue(session, run.config.warmupCount > 0
        ? { phase: "warmup", sampleIndex: 0 }
        : { phase: "measured", sampleIndex: 0 });
      return;
    }
    if (config.phase === "warmup") {
      closePanelAndContinue(session, run.completedWarmups < run.config.warmupCount
        ? { phase: "warmup", sampleIndex: run.completedWarmups }
        : { phase: "measured", sampleIndex: 0 });
      return;
    }
    if (run.measuredSamples.length < run.config.measuredSampleCount) {
      closePanelAndContinue(session, { phase: "measured", sampleIndex: run.measuredSamples.length });
      return;
    }
    if(run.config.pairedNativeSourceEdit){void startPairedNativeSourceEdit(session);return}
    completeCanvasOpenRun();
  };

  const inlineModuleFeature: VscodeInlineModuleCommandFeature = registerVscodeInlineModuleCommandFeature({
    languageAnalysisSessionFor,
    activeSourceEditor: activeNuiTextEditorForCommand,
    sourceEditorForDocument: visibleEditorFor,
    activeCanvasEndpoint: (): InlineModuleCanvasEndpoint | null => {
      const session = canvasSessionForCommand();
      if (
        !session ||
        !session.webviewReady ||
        !isOpenDocument(session.document) ||
        sessions.get(session.documentUri, "canvas") !== session ||
        canvasCommitsInFlight.has(session)
      ) return null;
      return {
        document: session.document,
        panel: session.panel,
        selectionGeneration: () => {
          const current = ordinaryDefinitionObservation(session)?.nativeSelection;
          return current && !current.containsGenerated && !current.containsReadOnlyOrdinary ? current.generation : null;
        },
        isAuthoritativeReady: () =>
          sessions.get(session.documentUri, "canvas") === session &&
          session.webviewReady &&
          session.authoritativeDocumentVersion === session.document.version &&
          !canvasCommitsInFlight.has(session)
      };
    },
    applySourceLineSplices
  });
  handleInlineModuleCanvasTargetsPublication = inlineModuleFeature.handleCanvasTargetsPublication;
  handleInlineModuleCanvasViewStateChange = inlineModuleFeature.handleCanvasViewStateChange;
  handleInlineModuleCanvasAuthoritativeDocumentReady = inlineModuleFeature.handleCanvasAuthoritativeDocumentReady;
  handleInlineModuleDocumentChange = inlineModuleFeature.handleDocumentChange;
  handleInlineModuleDocumentClose = inlineModuleFeature.handleDocumentClose;

  const extractModuleFeature: VscodeExtractModuleCommandFeature = registerVscodeExtractModuleCommandFeature({
    languageAnalysisSessionFor,
    activeSourceEditor: activeNuiTextEditorForCommand,
    sourceEditorForDocument: visibleEditorFor,
    activeCanvasEndpoint: (): ExtractModuleCanvasEndpoint | null => {
      const session = canvasSessionForCommand();
      if (
        !session ||
        !session.webviewReady ||
        !isOpenDocument(session.document) ||
        sessions.get(session.documentUri, "canvas") !== session ||
        canvasCommitsInFlight.has(session)
      ) return null;
      return {
        document: session.document,
        panel: session.panel,
        isAuthoritativeReady: () =>
          sessions.get(session.documentUri, "canvas") === session &&
          session.webviewReady &&
          session.authoritativeDocumentVersion === session.document.version &&
          !canvasCommitsInFlight.has(session),
        observation: () => {
          const snapshot = vscodeObservationState.canvasContextSnapshot();
          return snapshot.documents.find((document) =>
            document.documentUri === session.documentUri && document.activeSurface === "canvas"
          )?.canvas ?? null;
        }
      };
    },
    navigateCanvasToSourceOffset: (endpoint, normalizedSourceOffset) => {
      const session = sessions.get(documentKey(endpoint.document), "canvas");
      if (!session || session.panel !== endpoint.panel || !sameDocument(session.document, endpoint.document) ||
          !isOpenDocument(session.document)) {
        return { accepted: false, retryable: false } satisfies CanvasNavigationHandoffResult;
      }
      if (
        canvasSessionForCommand() !== session ||
        !session.webviewReady ||
        canvasCommitsInFlight.has(session)
      ) return { accepted: false, retryable: true } satisfies CanvasNavigationHandoffResult;
      const requestId = nextNavigationRequestId++;
      session.pendingCanvasNavigation = { request: {
        type: "canvasNavigationRequest",
        requestId,
        documentVersion: session.document.version,
        normalizedSourceOffset
      } };
      session.pendingCanvasFocus = null;
      session.inFlightCanvasNavigation = null;
      revealCanvasForNavigation(session);
      deliverPendingCanvasNavigation(session);
      return { accepted: true } satisfies CanvasNavigationHandoffResult;
    },
    applySourceLineSplices
  });
  handleExtractModuleCanvasAuthoritativeDocumentReady = extractModuleFeature.handleCanvasAuthoritativeDocumentReady;
  handleExtractModuleCanvasViewStateChange = extractModuleFeature.handleCanvasViewStateChange;
  handleExtractModuleCanvasObservationPublication = extractModuleFeature.handleCanvasObservationPublication;
  handleExtractModuleCanvasSessionDispose = extractModuleFeature.handleCanvasSessionDispose;
  handleExtractModuleDocumentChange = extractModuleFeature.handleDocumentChange;
  handleExtractModuleDocumentClose = extractModuleFeature.handleDocumentClose;

  const readSourceConversionAuthority = (
    document: vscode.TextDocument,
    includeLocalModuleGraph: boolean | ((compiled: CompiledDslDocument, source: SourceSnapshot) => boolean) = false
  ) => {
    const host = activeVscodeMultiDocumentHost();
    const session = openDocumentAnalysis.peek(document);
    const version = document.version;
    const raw = document.getText();
    const state = host?.diagnosticsStateFor(document);
    if (!host || !session || session.getSource() !== raw || state?.status !== "current" ||
      state.documentVersion !== version || compilerFailuresByDocument.get(document)?.documentVersion === version) return null;
    const sourceRevision = session.getSourceRevision();
    const graph = state.owner === "multi-document" ? state.snapshot : undefined;
    const publication = includeLocalModuleGraph && state.owner === "local"
      ? host.captureReferenceSpellingPublication(document, raw) : null;
    const localPublication = publication?.owner === "local" ? publication : undefined;
    const source = { normalizedSource: normalizedSourceFor(raw), sourceRevision };
    const localCandidate = localPublication?.moduleCompiled;
    const localGraph = localCandidate &&
      (typeof includeLocalModuleGraph !== "function" || includeLocalModuleGraph(localCandidate, source))
      ? localCandidate : undefined;
    const compiled = graph ? graph.compiled : localGraph ?? currentCompiledSemanticSnapshotFor(session)?.compiled;
    if (!compiled || compiled.spans.sourceMap.source !== source.normalizedSource ||
      compiled.spans.sourceMap.sourceRevision !== sourceRevision ||
      (graph && !compiled.moduleRuntimeContext)) return null;
    const isCurrent = () => {
      if (activeVscodeMultiDocumentHost() !== host || openDocumentAnalysis.peek(document) !== session ||
        document.version !== version || session.getSource() !== raw || session.getSourceRevision() !== sourceRevision ||
        compilerFailuresByDocument.get(document)?.documentVersion === version) return false;
      const current = host.diagnosticsStateFor(document);
      if (current.status !== "current" || current.documentVersion !== version ||
        current.rootGeneration !== state.rootGeneration || current.owner !== state.owner) return false;
      return graph ? current.owner === "multi-document" && current.snapshot === graph
        : localGraph ? localPublication?.moduleCompiledIsCurrent?.() === true
          : currentCompiledSemanticSnapshotFor(session)?.compiled === compiled;
    };
    const currentNativeFrame = graph ? (input: Parameters<RustEvaluationTransport>[0]) => {
        if (!isCurrent() || host.hasPendingSavedPickGraphObservation(graph)) return undefined;
        const canvas = sessions.get(documentKey(document), "canvas");
        const request = canvas?.graphDiagnosticRequest;
        const current = currentCanvasGraphRuntimePublicationFor(document);
        if (!canvas || canvas.document !== document || !request?.copyResult || !current?.graph.valid ||
            request.publication !== current || !current.canvasRuntime || current.canvasRuntime.partialEvaluation ||
            current.canvasRuntime.evaluationOnly || current.canvasRuntime.rootOnly ||
            !successfulFormalFrameMatchesAuthoring(input, current.canvasRuntime.preparedRustEvaluation.input, request.copyResult.payload) ||
            terminatedRustProcesses.has(request.copyResult.process) ||
            rustProcessOwner.get() !== request.copyResult.process || request.copyResult.payload.errors.length ||
            request.copyResult.payload.geometryValueErrors?.length||
            !verifyNativeEvaluationPayload(request.copyResult.process,current.canvasRuntime.preparedRustEvaluation.input,request.copyResult.payload)) return undefined;
        return {payload:request.copyResult.payload,process:request.copyResult.process,input:current.canvasRuntime.preparedRustEvaluation.input};
      } : undefined;
    return {
      compiled, sourceRevision, isCurrent,
      ...(graph&&currentNativeFrame ? { graphRevision:graph.graphRevision,
        currentNativeEvaluation:(input:Parameters<RustEvaluationTransport>[0])=>currentNativeFrame(input)?.payload,
        currentNativeSchedule:(input:Parameters<RustEvaluationTransport>[0],payload:EvaluationPayload)=>{
          const frame=currentNativeFrame(input);
          return frame?.payload===payload?verifiedNativeScheduleForPayload(frame.process,frame.input,payload):undefined;
        }
      } : {}),
      savedDependenciesAreCurrent: async () => graph ? host.isSavedGraphSnapshotCurrent(document, graph) : true
    };
  };
  const coordinateOffsetConversionFeature = registerVscodeCoordinateOffsetConversionFeature({
    convertTypeScriptSource: () => typeScriptCanvas.convertPoint("point"),
    activeSourceEditor: activeNuiTextEditorForCommand,
    displayLanguageFor: extensionDisplayLanguage,
    transport: input => rustProcessOwner.get().request(input) as Promise<EvaluationPayload>,
    verifyNativeSchedule: (input,payload)=>verifiedNativeScheduleForPayload(rustProcessOwner.get(),input,payload),
    readAuthority: readSourceConversionAuthority
  });
  const coordinatePointConversionFeature: VscodeCoordinatePointConversionFeature = registerVscodeCoordinatePointConversionFeature({
    convertTypeScriptSource: mode => typeScriptCanvas.convertPoint(mode === "xy" ? "offset" : "polar"),
    sourceToOffset: coordinateOffsetConversionFeature.sourceToOffset,
    readModuleSourceAuthority: document => readSourceConversionAuthority(document, true),
    readSourceAuthority: document => readSourceConversionAuthority(document),
    graphAuthorityFor: document => {
      const host = activeVscodeMultiDocumentHost();
      if (!host || compilerFailuresByDocument.get(document)?.documentVersion === document.version) return null;
      const authority = host.captureGraphScalarEvaluation(document);
      return authority ? { ...authority, isCurrent: () => activeVscodeMultiDocumentHost() === host &&
        compilerFailuresByDocument.get(document)?.documentVersion !== document.version && authority.isCurrent() } : null;
    },
    sourceToPolar: coordinateOffsetConversionFeature.sourceToPolar,
    languageAnalysisSessionFor,
    rustProcessOwner,
    ensureCanvas: async (document): Promise<CoordinatePointConversionCanvasEndpoint | null> => {
      const key = documentKey(document);
      let session = sessions.get(key, "canvas");
      if ((session && canvasCommitsInFlight.has(session))) return null;
      if (!session) session = await createCanvasPanel(document, true);
      if (!session || session.document !== document || canvasCommitsInFlight.has(session)) return null;
      const matchingSession = session;
      return {
        document: matchingSession.document,
        panel: matchingSession.panel,
        isAuthoritativeReady: () =>
          sessions.get(key, "canvas") === matchingSession &&
          matchingSession.webviewReady &&
          matchingSession.authoritativeDocumentVersion === matchingSession.document.version,
        targetSources: () => []
      };
    },
    activeCanvasEndpoint: (): CoordinatePointConversionCanvasEndpoint | null => {
      const session = canvasSessionForCommand();
      // Keep the active Canvas route even during an observation gap. A
      // proofless Canvas invocation must not fall back to the Source caret.
      if (!session || !isOpenDocument(session.document) ||
          sessions.get(session.documentUri, "canvas") !== session) return null;
      const busyAtCapture = canvasCommitsInFlight.has(session);
      const captured = busyAtCapture ? undefined : ordinaryDefinitionObservation(session);
      const generation = coordinatePointConversionCanvasSelectionGenerationFor(captured);
      const incarnationId = surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession);
      const isAuthoritativeReady = () =>
        sessions.get(session.documentUri, "canvas") === session &&
        isOpenDocument(session.document) && session.webviewReady &&
        session.authoritativeDocumentVersion === session.document.version && !busyAtCapture;
      return {
        document: session.document,
        selectionGeneration: generation,
        canvasSelectionIsCurrent: () => {
          const current = ordinaryDefinitionObservation(session);
          return Boolean(isAuthoritativeReady() && incarnationId &&
            surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, incarnationId) &&
            captured && generation !== undefined && current &&
            coordinatePointConversionCanvasSelectionGenerationFor(current) === generation &&
            current.documentVersion === captured.documentVersion &&
            current.documentVersion === session.document.version &&
            current.compiledDocumentRevision === captured.compiledDocumentRevision &&
            current.evaluationRequestRevision === captured.evaluationRequestRevision);
        },
        panel: session.panel,
        isAuthoritativeReady,
        targetSources: () => coordinatePointConversionCanvasTargetsFor(captured)
      };
    },
    applySourceLineSplices,
    output: () => coordinatePointConversionOutputChannelFor()
  });
  handleCoordinatePointConversionCommitStart = coordinatePointConversionFeature.handleCommitStart;
  handleCoordinatePointConversionDocumentChange = coordinatePointConversionFeature.handleDocumentChange;
  handleCoordinatePointConversionDocumentClose = coordinatePointConversionFeature.handleDocumentClose;

  const referencePickFeature = registerVscodeReferencePickFeature({
    languageAnalysisSessionFor,
    typeScriptPick: editor => { if(!isTypeScriptCanvasSource(editor.document))return false;typeScriptCanvas.pick(editor);return true; },
    rustTransport: input => rustProcessOwner.get().request(input) as Promise<EvaluationPayload>,
    nativeProcess:()=>rustProcessOwner.get(),
    ensureCanvas: async (document): Promise<VscodeReferencePickCanvasEndpoint | null> => {
      const key = documentKey(document);
      let session = sessions.get(key, "canvas");
      if ((session && canvasCommitsInFlight.has(session))) return null;
      if (!session) session = await createCanvasPanel(document, true);
      if (!session || session.document !== document || canvasCommitsInFlight.has(session)) return null;
      const matchingSession = session;
      return {
        document: matchingSession.document,
        panel: matchingSession.panel,
        captureDraftCanvasFence: semantic => {
          const doc = matchingSession.document;
          const publication = currentCanvasGraphRuntimePublicationFor(doc);
          const incarnationId = surfaceFeedbackDiagnostics.confirmedIncarnationId(matchingSession.surfaceFeedbackSession);
          const runtime = publication?.canvasRuntime;
          if (!incarnationId || !publication || !runtime?.unassignedReferenceDraft || !runtime.partialEvaluation ||
              !runtime.evaluationOnly || publication.documentVersion !== semantic.documentVersion ||
              publication.graph.rootDocumentId !== semantic.rootDocumentId || publication.graph.revision !== semantic.graphRevision ||
              publication.graph.rootSource.sourceRevision !== semantic.sourceRevision ||
              publication.graph.rootSource.normalizedSource !== semantic.sourceText) return null;
          return () => sessions.get(key, "canvas") === matchingSession && matchingSession.document === doc &&
            !canvasCommitsInFlight.has(matchingSession) &&
            surfaceFeedbackDiagnostics.isConfirmedIncarnation(matchingSession.surfaceFeedbackSession, incarnationId) &&
            currentCanvasGraphRuntimePublicationFor(doc) === publication;
        },
        verifyPreparedGraph: async semantic => {
          const doc = matchingSession.document;
          const host = activeVscodeMultiDocumentHost();
          if (doc !== document || sessions.get(key, "canvas") !== matchingSession || !vscode.workspace.textDocuments.includes(doc)) return null;
          const state = host?.diagnosticsStateFor(doc);
          if (!host || state?.status !== "current") return null;
          if(state.owner==="local"){
            const valid=await host.verifyLocalCompletedPickGraph(doc,semantic);
            return valid ? () => sessions.get(key,"canvas")===matchingSession&&vscode.workspace.textDocuments.includes(doc)&&
              activeVscodeMultiDocumentHost()===host&&valid() : null;
          }
          if (!state.snapshot.compiled || sewingPickDrawing(state.snapshot.compiled) !== semantic.compiled || state.snapshot.graphRevision !== semantic.graphRevision) return null;
          const isSavedGraphCurrent = semantic.sewingSource || semantic.compiled.graphUnassignedReferenceTargets
            ? await host.verifySavedUnassignedPickGraph(doc, state.snapshot)
            : await host.verifySavedPickGraph(doc, state.snapshot);
          if (!isSavedGraphCurrent) {
            // Only retire work belonging to this still-matching publication.
            const current = currentCanvasGraphRuntimePublicationFor(doc);
            if (current?.graph.revision === semantic.graphRevision && current.documentVersion === semantic.documentVersion) {
              matchingSession.referencePickGraphReuse?.retire();
            }
            return null;
          }
          return () =>
            sessions.get(key, "canvas") === matchingSession && vscode.workspace.textDocuments.includes(doc) &&
            activeVscodeMultiDocumentHost() === host && isSavedGraphCurrent();
        },
        evaluatePreparedGraph: (semantic, prepared) => {
          const doc = matchingSession.document;
          if (benchmarkConfig || canvasOpenConfig || doc !== document || sessions.get(key, "canvas") !== matchingSession || !vscode.workspace.textDocuments.includes(doc) ||
              !prepared.rustEligible || semantic.documentVersion !== doc.version ||
              semantic.sourceDocumentUri !== doc.uri.toString()) return undefined;
          const state = activeVscodeMultiDocumentHost()?.diagnosticsStateFor(doc);
          const publication = currentCanvasGraphRuntimePublicationFor(doc, state);
          const runtime = publication?.canvasRuntime;
          if (!publication || !runtime || !isReusableReferencePickGraphPublication(publication) ||
              state?.status !== "current" || state.owner !== "multi-document") return undefined;
          const graph = state.snapshot.graph;
          if (state.snapshot.compiled !== semantic.compiled || semantic.compiled.moduleRuntimeContext?.graph !== graph ||
              publication.graph.rootDocumentId !== semantic.rootDocumentId || publication.graph.revision !== semantic.graphRevision ||
              publication.graph.rootSource.sourceRevision !== semantic.sourceRevision ||
              publication.graph.rootSource.normalizedSource !== semantic.sourceText ||
              graph.dependencyFingerprints.size !== publication.graph.dependencyFingerprints.length) return undefined;
          const fingerprints = new Map([...graph.dependencyFingerprints].map(([id, value]) => [String(id), String(value)]));
          if (!publication.graph.dependencyFingerprints.every(({ documentId, savedSourceFingerprint }) =>
            fingerprints.get(documentId) === savedSourceFingerprint
          )) return undefined;
          const wire = referencePickEvaluationWire(prepared.input);
          if (wire === null || wire !== referencePickEvaluationWire(runtime.preparedRustEvaluation.input)) return undefined;
          const reuse = matchingSession.referencePickGraphReuse;
          if (!reuse?.wasIssued(publication)) return undefined;
          const process = rustProcessOwner.get();
          const entry = reuse.request(publication, process, wire, () => process.request(prepared.input) as Promise<EvaluationPayload>);
          return reuse.decoded(entry);
        },
        isAuthoritativeReady: () =>
          sessions.get(key, "canvas") === matchingSession &&
          matchingSession.webviewReady &&
          matchingSession.authoritativeDocumentVersion === matchingSession.document.version &&
          !canvasCommitsInFlight.has(matchingSession)
      };
    }
  });
  let nextGeometryRetargetCanvasRequest = 0;
  let retireGeometryRetargetCanvasRequest: (() => void) | null = null;
  const geometryReferenceRetargetFeature = registerVscodeGeometryReferenceRetargetFeature({
    languageAnalysisSessionFor,
    chooseCanvasCandidate: async ({ editor, documentVersion, normalizedSource, proofs, isSourceCurrent }) => {
      retireGeometryRetargetCanvasRequest?.();
      const document = editor.document;
      const key = documentKey(document);
      const authority = readSourceConversionAuthority(document);
      const unavailable = () => void vscode.window.showInformationMessage(
        geometryReferenceRetargetTranslatorFor(extensionDisplayLanguage())("geometryReferenceRetarget.canvasUnavailable")
      );
      const hasSource = () => isSourceCurrent() && isOpenDocument(document) && authority?.isCurrent() === true;
      if (!authority || !hasSource() || !await authority.savedDependenciesAreCurrent() ||
          !hasSource()) {
        unavailable();
        return null;
      }
      const existing = sessions.get(key, "canvas");
      const session = existing ?? await createCanvasPanel(document, true);
      if (!session || session.document !== document || canvasCommitsInFlight.has(session)) {
        unavailable();
        return null;
      }
      const { panel } = session;
      const request = {
        type: "geometryReferenceRetargetCanvasStart",
        requestId: ++nextGeometryRetargetCanvasRequest, documentUri: session.hostDocumentUri,
        documentVersion, normalizedSource, proofs
      } satisfies ExtensionToVscodeMessage;
      return new Promise<number | null>((resolve) => {
        let done = false;
        let started = false;
        let settling = false;
        let pendingConfirmation: { confirmationId: string; candidateIndex: number } | undefined;
        let admittedCanvasIndexes: ReadonlySet<number>;
        let confirmationTimer: ReturnType<typeof setTimeout> | undefined;
        let incarnationId: string | undefined;
        const listeners: vscode.Disposable[] = [];
        const current = () => hasSource() && sessions.get(key, "canvas") === session &&
          panel.visible && !canvasCommitsInFlight.has(session);
        const ready = () => current() && session.webviewReady &&
          session.authoritativeDocumentVersion === documentVersion &&
          surfaceFeedbackDiagnostics.currentCanvasUpdate(session.surfaceFeedbackSession) === null;
        const ownsFrame = () => ready() && incarnationId !== undefined &&
          surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, incarnationId);
        const send = async (message: ExtensionToVscodeMessage): Promise<boolean> => {
          try {
            return await panel.webview.postMessage(message);
          } catch {
            return false;
          }
        };
        const release = () => {
          if (done) return false;
          done = true;
          clearTimeout(timer);
          if (confirmationTimer !== undefined) clearTimeout(confirmationTimer);
          listeners.forEach(listener => listener.dispose());
          if (retireGeometryRetargetCanvasRequest === cancel) retireGeometryRetargetCanvasRequest = null;
          return true;
        };
        const cancel = (report = false) => {
          if (!release()) return;
          if (incarnationId !== undefined) void send({
            type: "geometryReferenceRetargetCanvasCancel", requestId: request.requestId,
            documentVersion, documentUri: request.documentUri
          });
          if (report) unavailable();
          resolve(null);
        };
        const tryStart = () => {
          if (done || incarnationId !== undefined || !ready()) return;
          incarnationId = surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession) ?? undefined;
          if (incarnationId === undefined) return;
          void send(request).then(delivered => { if (!delivered) cancel(true); });
        };
        const finish = async (candidateIndex: number | null) => {
          if (settling || done) return;
          settling = true;
          try {
            if (!ownsFrame() || !started || (candidateIndex !== null &&
              (!await authority.savedDependenciesAreCurrent() || !ownsFrame() || !panel.active))) {
              cancel(candidateIndex !== null && hasSource());
              return;
            }
            if (panel.active && hasSource()) {
              const restored = await vscode.window.showTextDocument(document, {
                viewColumn: editor.viewColumn, preserveFocus: false, preview: false
              });
              if (restored !== editor || !ownsFrame() || !hasSource()) {
                cancel();
                return;
              }
            }
            if (release()) resolve(candidateIndex);
          } catch {
            cancel(hasSource());
          }
        };
        const timer = setTimeout(() => cancel(true), 15_000);
        retireGeometryRetargetCanvasRequest = cancel;
        listeners.push(panel.webview.onDidReceiveMessage((message: VscodeToExtensionMessage) => {
          if (done) return;
          if (message.type === "webviewAuthoritativeDocumentReady" || message.type === "canvasFrameDrawn") {
            tryStart();
            return;
          }
          if (message.type !== "geometryReferenceRetargetCanvasResult" ||
            message.requestId !== request.requestId || message.documentVersion !== documentVersion ||
            message.documentUri !== request.documentUri || incarnationId === undefined) return;
          if (message.status === "started") {
            if (!ownsFrame()) { cancel(hasSource()); return; }
            if (started) return;
            const indexes = message.visibleCandidateIndexes;
            if (!Array.isArray(indexes) || !indexes.length ||
                new Set(indexes).size !== indexes.length ||
                !indexes.every(index => proofs.some(proof => proof.candidateIndex === index))) {
              cancel(hasSource());
              return;
            }
            admittedCanvasIndexes = new Set(indexes);
            started = true;
            clearTimeout(timer);
            revealExistingCanvas(panel, false);
          } else if (message.status === "confirmationRequested" && started && panel.active && ownsFrame() &&
                     admittedCanvasIndexes.has(message.candidateIndex)) {
            if (pendingConfirmation || settling) return;
            // A renderer reply cannot acknowledge a check that has not been
            // delivered by guessing a sequence number from another operation.
            pendingConfirmation = { confirmationId: randomBytes(16).toString("hex"), candidateIndex: message.candidateIndex };
            confirmationTimer = setTimeout(() => cancel(hasSource()), 15_000);
            const { requestId, documentUri } = request;
            void send({ type: "geometryReferenceRetargetCanvasCheckConfirmation", requestId, documentUri,
              documentVersion, ...pendingConfirmation }).then(delivered => { if (!delivered) cancel(hasSource()); });
          } else if (message.status === "confirmed" && pendingConfirmation &&
                     message.confirmationId === pendingConfirmation.confirmationId &&
                     message.candidateIndex === pendingConfirmation.candidateIndex && started && panel.active && ownsFrame()) {
            void finish(message.candidateIndex);
          } else if (message.status === "canceled" && started) {
            void finish(null);
          } else {
            cancel(message.status !== "canceled" && hasSource());
          }
        }), panel.onDidDispose(() => cancel()), panel.onDidChangeViewState(() => {
          if (settling) return;
          if (!current() || (started && !panel.active)) cancel();
          else tryStart();
        }), vscode.window.onDidChangeActiveTextEditor(next => {
          if (next && next !== editor) cancel();
        }), vscode.window.onDidChangeTextEditorSelection(event => {
          if (event.textEditor === editor && !hasSource()) cancel();
        }), vscode.workspace.onDidChangeTextDocument(event => {
          if (event.document === document) cancel();
        }), vscode.workspace.onDidCloseTextDocument(closed => {
          if (closed === document) cancel();
        }));
        if (existing && !panel.visible) revealExistingCanvas(panel, true);
        tryStart();
      });
    }
  });
  context.subscriptions.push({ dispose: () => retireGeometryRetargetCanvasRequest?.() });
  // Tickets contain a lifetime stamp, never a plan or semantic object.
  // The keys are existing compiler/graph publications; the map retains none.
  const referenceSpellingPublications = new WeakMap<object, number>();
  let nextReferenceSpellingPublication = 0;
  const referenceSpellingPublicationStamp = (publication: object) => {
    const existing = referenceSpellingPublications.get(publication);
    if (existing !== undefined) return existing;
    const stamp = ++nextReferenceSpellingPublication;
    referenceSpellingPublications.set(publication, stamp);
    return stamp;
  };
  const readReferenceSpellingAuthority = (
    document: vscode.TextDocument, raw: string, capturedLocal?: CompiledDslDocument | null,
    publication?: ReturnType<VscodeMultiDocumentHost["captureReferenceSpellingPublication"]>
  ): ReferenceSpellingExecutionAuthority | null => {
    const host = activeVscodeMultiDocumentHost();
    const version = document.version;
    if (!host || !vscode.workspace.textDocuments.includes(document) ||
        compilerFailuresByDocument.get(document)?.documentVersion === version) return null;
    const current = publication === undefined ? host.captureReferenceSpellingPublication(document, raw) : publication;
    if (!current) return null;
    const isCurrent = () => activeVscodeMultiDocumentHost() === host &&
      vscode.workspace.textDocuments.includes(document) &&
      compilerFailuresByDocument.get(document)?.documentVersion !== version && current.isCurrent();
    const { sourceRevision, rootGeneration } = current;
    const hostStamp = referenceSpellingPublicationStamp(host);
    if (current.owner === "multi-document") {
      const { snapshot, compiled, graphRevision, documentId } = current;
      return {
        compiled, sourceRevision, isCurrent,
        stamp: { owner: current.owner, host: hostStamp, publication: referenceSpellingPublicationStamp(snapshot), rootGeneration, graphRevision, rootId: documentId },
        verifySavedGraph: () => host.verifySavedPickGraph(document, snapshot)
      };
    }
    const source = { normalizedSource: normalizedSourceFor(raw), sourceRevision };
    const { session } = current;
    const compiled = capturedLocal === undefined ? currentCompiledSemanticSnapshotFor(session)?.compiled : capturedLocal;
    if (!compiled?.document || compiled.spans.sourceMap.source !== source.normalizedSource ||
        compiled.spans.sourceMap.sourceRevision !== sourceRevision || compiled.statementMap?.sourceRevision !== sourceRevision) return null;
    return {
      compiled, sourceRevision,
      stamp: { owner: current.owner, host: hostStamp, publication: referenceSpellingPublicationStamp(compiled), rootGeneration },
      isCurrent: () => isCurrent() && currentCompiledSemanticSnapshotFor(session)?.compiled === compiled
    };
  };
  const referenceSpellingFeature = registerVscodeReferenceSpellingFeature({
    activeSourceEditor: activeNuiTextEditorForCommand,
    readExecutionAuthority: readReferenceSpellingAuthority,
    displayLanguageFor: extensionDisplayLanguage
  });
  const sourceGeometryReferenceCopyFeature = registerVscodeSourceGeometryReferenceCopyFeature({
    activeSourceEditor: activeNuiTextEditorForCommand,
    readAuthority: readReferenceSpellingAuthority,
    query: queryDslSourceGeometryReferenceCopy,
    language: extensionDisplayLanguage
  });
  const geometryConstConversionFeature = registerVscodeGeometryConstConversionFeature({
    activeSourceEditor: activeNuiTextEditorForCommand,
    editorForCanvasDocument: async document=>visibleEditorFor(document)??
      await vscode.window.showTextDocument(document,{preserveFocus:true,preview:false}),
    activeCanvasInvocation:context=>{
      const fromMenu=context!==undefined&&!(typeof context==="object"&&context!==null&&"uri" in context);
      if(!fromMenu&&!isNuiCanvasTab(activeEditorTabInput()))return null;
      const unavailable={status:"unavailable"} as const;
      const session=fromMenu?canvasSnapshotMenuSessionFor(context):canvasSessionForCommand();
      if(fromMenu&&(!(typeof context==="object"&&context!==null)||
        (context as Record<string,unknown>)["nuinuiCAD.canvasSnapshotSelectionCount"]!==1))return unavailable;
      if(!session||!isOpenDocument(session.document))return unavailable;
      const captured=ordinaryDefinitionObservation(session);
      const selected=singleCanvasSourceSelectionFor(captured);
      const incarnation=surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession);
      const publication=currentCanvasGraphRuntimePublicationFor(session.document);
      const authority=readSourceConversionAuthority(session.document,true);
      if(!captured||!selected||!incarnation||!authority)return unavailable;
      const raw=session.document.getText(),version=session.document.version;
      const caret=geometryConstCanvasOwnerCaretFor(captured,authority,raw,publication?.graph.revision);
      const generation=ordinaryCanvasSelectionGenerationFor(captured);
      const isCurrent=()=>{
        const live=ordinaryDefinitionObservation(session);
        return Boolean((fromMenu?canvasSnapshotMenuSessionFor(context)===session:canvasSessionForCommand()===session)&&sessions.get(session.documentUri,"canvas")===session&&
          isOpenDocument(session.document)&&session.webviewReady&&session.authoritativeDocumentVersion===version&&
          session.document.version===version&&session.document.getText()===raw&&
          !canvasCommitsInFlight.has(session)&&
          !referencePickFeature.isActiveFor(session.document)&&!canvasRefusalEditableSessions.has(session)&&canvasRefusalGateFor(session,"overlap")===undefined&&
          surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession,incarnation)&&authority.isCurrent()&&
          live&&live.documentVersion===captured.documentVersion&&live.documentVersion===version&&
          generation!==undefined&&ordinaryCanvasSelectionGenerationFor(live)===generation&&
          live.compiledDocumentRevision===captured.compiledDocumentRevision&&
          live.evaluationRequestRevision===captured.evaluationRequestRevision&&
          JSON.stringify(singleCanvasSourceSelectionFor(live))===JSON.stringify(selected)&&
          currentCanvasGraphRuntimePublicationFor(session.document)===publication);
      };
      return caret===null||!isCurrent()?unavailable:{status:"ready",document:session.document,
        authority,normalizedCaret:caret,isCurrent};
    },
    displayLanguageFor: extensionDisplayLanguage,
    transport: input => rustProcessOwner.get().request(input) as Promise<EvaluationPayload>,
    verifyNativeEvaluation: (input,payload)=>verifyNativeEvaluationPayload(rustProcessOwner.get(),input,payload),
    verifyNativeSchedule: (input,payload)=>verifiedNativeScheduleForPayload(rustProcessOwner.get(),input,payload),
    readAuthority: (document, caret, direction) => readSourceConversionAuthority(document, direction === "to-const" &&
      ((compiled, source) => usesLocalModuleGraphForGeometryConstConversion(source, compiled, caret)))
  });
  const moveElementToGroupFeature = registerVscodeMoveElementToGroupCommandFeature({
    activeSourceEditor: activeNuiTextEditorForCommand,
    languageAnalysisSessionFor,
    transport: input => rustProcessOwner.get().request(input) as Promise<EvaluationPayload>,
    canProveCanvasOrder: document => !referencePickFeature.isActiveFor(document) &&
      !referencePickFeature.currentDraftEscapeFor(document),
    readModuleAuthority: async document => {
      const host = activeVscodeMultiDocumentHost();
      if (!host) return null;
      const snapshot = await host.languageSemanticSnapshotFor(document);
      const context = snapshot?.compiled.moduleRuntimeContext;
      if (!snapshot || !context?.valid || snapshot.documentVersion !== document.version) return null;
      const state = host.diagnosticsStateFor(document);
      if (state.status !== "current" || state.documentVersion !== document.version ||
          (state.owner === "multi-document" ? state.snapshot.compiled !== snapshot.compiled || state.snapshot.graph !== context.graph
            : context.graph.dependencyFingerprints.size !== 0)) return null;
      const isCurrent = () => {
        if (activeVscodeMultiDocumentHost() !== host || document.isClosed || document.version !== snapshot.documentVersion ||
            normalizedSourceFor(document.getText()) !== snapshot.sourceText) return false;
        const latest = host.diagnosticsStateFor(document);
        return latest.status === "current" && latest.rootGeneration === state.rootGeneration &&
          (state.owner === "multi-document" ? latest.owner === "multi-document" && latest.snapshot === state.snapshot : latest.owner === "local");
      };
      const verify = async () => isCurrent() && (state.owner === "multi-document"
        ? await host.isSavedGraphSnapshotCurrent(document, state.snapshot) &&
          (!state.snapshot.formalOutput || await host.isSavedGraphSnapshotCurrent(document, state.snapshot.formalOutput))
        : (await host.languageSemanticSnapshotFor(document))?.compiled === snapshot.compiled) && isCurrent();
      return await verify() ? {
        compiled: snapshot.compiled, sourceRevision: snapshot.sourceRevision, isCurrent, verify,
        formal: candidate => {
          const formalOutput = state.owner === "multi-document" ? state.snapshot.formalOutput : undefined;
          return {
            before: formalOutput?.compiled ?? snapshot.compiled,
            candidate: async () => {
              if (!isCurrent()) return null;
              if (!formalOutput) return isLastGoodDslDocument(candidate) ? candidate : null;
              return state.owner === "multi-document"
                ? host.compileFormalStaticSegmentMove(document, state.snapshot, candidate) : null;
            }
          };
        }
      } : null;
    },
    displayLanguageFor: extensionDisplayLanguage
  });
  const typeScriptPointConversionRefactor = registerTypeScriptPointConversionRefactor(typeScriptCanvas.pointConversionOffer,typeScriptCanvas.convertPoint);
  const refactorCodeActionProvider = vscode.languages.registerCodeActionsProvider(
    nuiRefactorCodeActionSelector,
    createNuiRefactorCodeActionProvider({
      activeModuleSourceEditor: activeNuiTextEditorForCommand,
      currentSourceFor: (document, includeGraphCoordinates) => {
        const version = document.version;
        const captured = openDocumentAnalysis.peekWithSource(document);
        if (!captured || document.isClosed || compilerFailuresByDocument.get(document)?.documentVersion === version) return null;
        const { rawSource, session } = captured;
        if (rawSource !== session.getSource()) return null;
        const source = { normalizedSource: normalizedSourceFor(rawSource), sourceRevision: session.getSourceRevision() };
        const exactSource = (value: CompiledDslDocument | null | undefined): value is CompiledDslDocument =>
          !!value && value.spans.sourceMap.source === source.normalizedSource &&
          value.spans.sourceMap.sourceRevision === source.sourceRevision &&
          value.statementMap?.sourceRevision === source.sourceRevision;
        const snapshot = currentCompiledSemanticSnapshotFor(session);
        const compiled = snapshot?.sourceText === source.normalizedSource && snapshot.sourceRevision === source.sourceRevision &&
          exactSource(snapshot.compiled) ? snapshot.compiled : null;
        const host = includeGraphCoordinates ? activeVscodeMultiDocumentHost() : undefined;
        const publication = host?.captureReferenceSpellingPublication(document, rawSource) ?? null;
        const graphCandidate = publication?.owner === "multi-document" ? publication.compiled : publication?.moduleCompiled;
        const graphCoordinateCompiled = exactSource(graphCandidate) ? graphCandidate : undefined;
        const spellingAuthority = includeGraphCoordinates
          ? readReferenceSpellingAuthority(document, rawSource, compiled, publication) ?? undefined : undefined;
        // Borrow the already-settled authority. Never substitute a local parse
        // for a missing or stale saved graph on these conversion rows.
        const conversionCompiled = publication?.owner === "multi-document" ? graphCoordinateCompiled
          : publication?.owner === "local" ? compiled ?? undefined : undefined;
        const localModuleConstCompiled = publication?.owner === "local" ? graphCoordinateCompiled : undefined;
        return compiled || graphCoordinateCompiled
          ? { rawSource, source, compiled, graphCoordinateCompiled, conversionCompiled, localModuleConstCompiled, spellingAuthority } : null;
      },
      referenceSpellingFor: referenceSpellingFeature.availableFor,
      displayLanguageFor: extensionDisplayLanguage
    }),
    { providedCodeActionKinds: [...nuiRefactorCodeActionKinds] }
  );
  const showEvaluationResultFeature = registerVscodeShowEvaluationResultFeature({
    inspectTypeScript: () => { typeScriptCanvas.noteCommand('inspect:registered-command');const editor=vscode.window.activeTextEditor; if(!editor||!isTypeScriptCanvasSource(editor.document))return false;typeScriptCanvas.noteCommand('inspect:ts-target');typeScriptCanvas.inspect(editor);return true; },
    activeSourceEditor: activeNuiTextEditorForCommand,
    rustProcessOwner,
    language: extensionDisplayLanguage,
    publishedRootsForDependency: document => activeVscodeMultiDocumentHost()?.publishedScalarInspectionRootsForDependency(document) ?? null,
    authorityFor: (document) => {
      const host = activeVscodeMultiDocumentHost();
      const state = host?.diagnosticsStateFor(document, { exactOpenObject: true });
      if (!host || state?.status !== "current" || state.documentVersion !== document.version ||
          compilerFailuresByDocument.get(document)?.documentVersion === document.version) return null;
      if (state.owner === "multi-document") {
        const graphAuthority = host.captureGraphScalarEvaluation(document);
        return graphAuthority ? { host, rootGeneration: state.rootGeneration, session: graphAuthority.session,
          graphAuthority: { ...graphAuthority,
            isCurrent: () => activeVscodeMultiDocumentHost() === host &&
              compilerFailuresByDocument.get(document)?.documentVersion !== document.version && graphAuthority.isCurrent()
          }
        } : null;
      }
      const session = openDocumentAnalysis.peek(document);
      return session ? { host, rootGeneration: state.rootGeneration, session } : null;
    }
  });
  const sourceValueStepFeature = registerVscodeSourceValueStepFeature({
    languageAnalysisSessionFor,
    typeScriptStep: async (editor,direction) => { if(!isTypeScriptCanvasSource(editor.document))return false;await typeScriptCanvas.step(editor,direction);return true; },
    graphAuthorityFor: async (document) => {
      const host = activeVscodeMultiDocumentHost();
      if (!host) return null;
      const snapshot = await host.languageSemanticSnapshotFor(document);
      const diagnostics = host.diagnosticsStateFor(document);
      if (!snapshot || snapshot.documentVersion !== document.version ||
          snapshot.sourceDocumentUri !== document.uri.toString() ||
          diagnostics.status !== "current" || diagnostics.owner !== "multi-document" ||
          diagnostics.snapshot.compiled !== snapshot.compiled ||
          diagnostics.snapshot.graphRevision !== snapshot.graphRevision ||
          String(diagnostics.snapshot.graph.rootDocumentId) !== snapshot.rootDocumentId) return null;
      const graph = diagnostics.snapshot;
      const isCurrent = () => {
        if (activeVscodeMultiDocumentHost() !== host || document.version !== snapshot.documentVersion) return false;
        const latest = host.diagnosticsStateFor(document);
        return latest.status === "current" && latest.owner === "multi-document" && latest.snapshot === graph;
      };
      return isCurrent() && await host.isSavedGraphSnapshotCurrent(document, graph) && isCurrent()
        ? { semantic: snapshot, isCurrent } : null;
    }
  });
  const generateRandomNumberFeature = registerVscodeGenerateRandomNumberFeature({
    languageAnalysisSessionFor
  });
  const canvasFreePointEndpointFor = (session: DocumentSession): VscodeCanvasFreePointAtPointerEndpoint => {
    const isCurrent = (): boolean =>
      sessions.get(session.documentUri, "canvas") === session &&
      isOpenDocument(session.document) &&
      session.webviewReady;
    return {
      sessionToken: session,
      document: session.document,
      isCurrent,
      isAuthoritativeReady: () =>
        isCurrent() &&
        !canvasCommitsInFlight.has(session) &&
        session.authoritativeDocumentVersion === session.document.version,
      isCoordinatePointCreationActive: () => coordinatePointCreationModeRuns.has(session),
      lastCanvasPointer: () => session.lastCanvasPointer,
      postCoordinatePointCreationStart: (documentVersion) => {
        if (!isCurrent() || session.document.version !== documentVersion ||
            coordinatePointCreationModeRuns.has(session) || session.pendingCoordinatePointCreationStart !== null) return;
        const requestId = nextCoordinatePointCreationStartRequestId++;
        session.pendingCoordinatePointCreationStart = { requestId, documentVersion };
        void session.panel.webview.postMessage({
          type: "canvasCoordinatePointCreationStart",
          requestId,
          documentVersion,
          hostDocumentUri: session.hostDocumentUri
        } satisfies ExtensionToVscodeMessage);
      },
      postCoordinatePointCreationAbort: modeRunId=>{
        if(coordinatePointCreationModeRuns.get(session)!==modeRunId)return;
        coordinatePointCreationModeRuns.delete(session);
        session.pendingCoordinatePointCreationStart=null;
        if(isCurrent())void session.panel.webview.postMessage({type:"canvasCoordinatePointCreationAbort",modeRunId} satisfies ExtensionToVscodeMessage);
        updateCoordinatePointCreationContext();
      },
      postFreePointAtPointer: (request) => {
        if (!isCurrent()) return;
        void session.panel.webview.postMessage({
          type: "canvasFreePointAtPointer",
          ...request
        } satisfies ExtensionToVscodeMessage);
      }
    };
  };

  canvasFreePointAtPointerFeature = registerVscodeCanvasFreePointAtPointerFeature({
    sourceAuthoringPosition: sourceAuthoringPositionFeature,
    createTypeScriptPoint:typeScriptCanvas.createPoint,
    activeCanvasEndpoint: (context?: unknown): VscodeCanvasFreePointAtPointerEndpoint | null => {
      const session = canvasSessionForFreePointCommand(context);
      if (
        !session ||
        !session.webviewReady ||
        !isOpenDocument(session.document) ||
        sessions.get(session.documentUri, "canvas") !== session
      ) return null;
      return canvasFreePointEndpointFor(session);
    }
  });

  const executeCanvasCommandForSession = (session: DocumentSession, commandId: VscodeCanvasCommandId): void => {
    if (commandId === "duplicateAsSnapshot") {
      const previousSnapshotSave=pendingSnapshotSaves.get(session);
      if (previousSnapshotSave) return;
      if (canvasRefusalGateFor(session, "overlap") !== undefined) {
        void vscode.window.showInformationMessage(canvasPresentationTextFor("canvas.refusalOverlap", extensionDisplayLanguage()));
        return;
      }
      const observation = ordinaryDefinitionObservation(session);
      const selected = observation?.nativeSelection;
      const graphPublication = currentCanvasGraphRuntimePublicationFor(session.document);
      const readOnlyPublicMemberId = selected?.containsReadOnlyOrdinary && selected.readOnlyPublicSnapshot &&
        selected.count===1 && observation?.selectedElementIds.length===1 &&
        graphPublication?.canvasRuntime?.modulePresentation.nestedPublicSnapshotIds?.includes(observation.selectedElementIds[0]!)
        ? observation.selectedElementIds[0] : undefined;
      const incarnationId = surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession);
      if (!session.webviewReady || !isOpenDocument(session.document) ||
          sessions.get(session.documentUri, "canvas") !== session ||
          session.authoritativeDocumentVersion !== session.document.version ||
          canvasCommitsInFlight.has(session) || observation?.documentVersion !== session.document.version || !incarnationId ||
          !observation.isCurrent || observation.isStale || observation.previewActive ||
          !selected || !Number.isSafeInteger(selected.generation) || selected.count < 1 ||
          selected.containsGenerated || (selected.containsReadOnlyOrdinary&&!readOnlyPublicMemberId) ||
          selected.count !== observation.selectedElementIds.length) {
        void vscode.window.showErrorMessage(canvasPresentationTextFor(
          "canvas.snapshotSelectionRequired", extensionDisplayLanguage()
        ));
        return;
      }
      const document = session.document;
      if (document.uri.scheme !== "file") {
        void vscode.window.showErrorMessage(canvasPresentationTextFor("canvas.snapshotDestinationUnavailable", extensionDisplayLanguage()));
        return;
      }
      const expectedVersion = document.version;
      const exactSource = document.getText();
      const requestId = ++nextSnapshotSaveRequest;
      const expectedGraph = graphPublication ? {
        rootDocumentId: graphPublication.graph.rootDocumentId, graphRevision: graphPublication.graph.revision
      } : undefined;
      const pending: NonNullable<ReturnType<typeof pendingSnapshotSaves.get>> = {
        requestId, incarnationId, saving: false, interrupted: false,
        consume: async (plan: SnapshotSavePlan): Promise<void> => {
          const notice = (key: Parameters<typeof canvasPresentationTextFor>[0]) =>
            void vscode.window.showErrorMessage(canvasPresentationTextFor(key, extensionDisplayLanguage()));
          const sameSelectionIds = (ids: readonly string[]) =>
            ids.length === observation.selectedElementIds.length && ids.every((id,index) => id === observation.selectedElementIds[index]);
          const isCurrent = () => {
            const live = ordinaryDefinitionObservation(session);
            return pendingSnapshotSaves.get(session) === pending && !pending.interrupted &&
              sessions.get(session.documentUri, "canvas") === session && session.document === document &&
              session.panel.visible && isOpenDocument(document) && document.version === expectedVersion &&
              document.getText() === exactSource && session.authoritativeDocumentVersion === expectedVersion &&
              !canvasCommitsInFlight.has(session) && surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, incarnationId) &&
              canvasRefusalGateFor(session, "overlap") === undefined &&
              currentCanvasGraphRuntimePublicationFor(document) === graphPublication &&
              live?.documentVersion === expectedVersion && live.isCurrent && !live.isStale && !live.previewActive &&
              live.compiledDocumentRevision === observation.compiledDocumentRevision &&
              live.evaluationRequestRevision === observation.evaluationRequestRevision &&
              live.nativeSelection?.generation === plan.selectionGeneration &&
              live.nativeSelection.count === selected.count && !live.nativeSelection.containsGenerated &&
              (readOnlyPublicMemberId
                ? live.nativeSelection.containsReadOnlyOrdinary===true&&live.nativeSelection.readOnlyPublicSnapshot===true&&
                  live.nativeSelection.count===1&&live.selectedElementIds[0]===readOnlyPublicMemberId
                : !live.nativeSelection.containsReadOnlyOrdinary) &&
              sameSelectionIds(live.selectedElementIds);
          };
          if (plan.documentVersion !== expectedVersion || plan.hostDocumentUri !== session.hostDocumentUri ||
              plan.incarnationId !== incarnationId || !Number.isSafeInteger(plan.selectionGeneration) ||
              plan.selectionGeneration !== selected.generation ||
              plan.compiledDocumentRevision !== observation.compiledDocumentRevision ||
              plan.evaluationRequestRevision !== observation.evaluationRequestRevision ||
              !Array.isArray(plan.selectedElementIds) || !sameSelectionIds(plan.selectedElementIds) ||
              plan.graphAuthority?.rootDocumentId !== expectedGraph?.rootDocumentId ||
              plan.graphAuthority?.graphRevision !== expectedGraph?.graphRevision ||
              typeof plan.sourceText !== "string" || !plan.sourceText.startsWith("nui 1\n") ||
              !isCurrent()) { notice("canvas.snapshotSaveStale"); return; }
          // A fresh webview round-trip, not just the most recently delivered
          // observation, revalidates the actual selection after the dialog.
          const validateWebview = async (): Promise<boolean> => {
            if(!isCurrent())return false;
            const id=++nextSnapshotSaveValidation;
            return new Promise<boolean>(resolve=>{
              const timer=setTimeout(()=>finish(false),5000);
              const finish=(current:boolean)=>{
                clearTimeout(timer);
                if(pending.validation?.id===id)pending.validation=undefined;
                resolve(current&&isCurrent());
              };
              pending.validation={id,resolve:finish};
              void session.panel.webview.postMessage({type:"canvasSnapshotSaveValidate",requestId,validationId:id} satisfies ExtensionToVscodeMessage)
                .then(delivered=>{if(!delivered)finish(false);},()=>finish(false));
            });
          };
          let dependencyChecks=0;
          const result = await saveStandaloneSnapshot({
            sourcePath: document.uri.fsPath, sourceText: plan.sourceText, isCurrent,
            revalidateDependencies: async () => {
              dependencyChecks++;
              if(dependencyChecks>1&&!await validateWebview())return false;
              // Check the actual saved files *after* the asynchronous webview
              // receipt: a saved dependency may change during that round-trip
              // without a graph-publication or document-version change.
              const host = activeVscodeMultiDocumentHost();
              return expectedGraph ? Boolean(await host?.isCanvasGraphCommitAuthorityCurrent(document,expectedGraph))
                : !await host?.isCanvasEvaluationOnlyFor?.(document);
            },
            openPaths: () => vscode.workspace.textDocuments.filter(doc=>doc.uri.scheme==="file"&&!doc.isClosed).map(doc=>doc.uri.fsPath),
            chooseDestination: async suggestedPath => vscode.window.showSaveDialog({
              defaultUri: vscode.Uri.file(suggestedPath), filters: { "NUI": ["nui"] },
              saveLabel: canvasPresentationTextFor("canvas.snapshotSaveLabel", extensionDisplayLanguage())
            }),
            openSource: async path => {
              const saved = await vscode.workspace.openTextDocument(vscode.Uri.file(path));
              await vscode.window.showTextDocument(saved, {preview:false});
            }
          });
          if (result.status === "stale") notice("canvas.snapshotSaveStale");
          else if (result.status === "destination-unavailable") notice("canvas.snapshotDestinationUnavailable");
          else if (result.status === "write-failed") notice("canvas.snapshotSaveFailed");
          else if (result.status === "saved-source-open-failed") notice("canvas.snapshotSourceOpenFailed");
        }
      };
      pendingSnapshotSaves.set(session,pending);
      pending.planTimeout=setTimeout(()=>finishUnplannedSnapshotSave(session,requestId),5000);
      const command = {
        type: "canvasCommand", commandId,
        hostDocumentUri: session.hostDocumentUri,
        snapshotSaveRequestId: requestId,
        snapshotSelection: {
          incarnationId, generation: selected.generation,
          compiledDocumentRevision: observation.compiledDocumentRevision,
          evaluationRequestRevision: observation.evaluationRequestRevision,
          ...(readOnlyPublicMemberId?{readOnlyPublicMemberId}:{})
        }
      } satisfies ExtensionToVscodeMessage;
      try {
        void Promise.resolve(session.panel.webview.postMessage(command)).then(delivered=>{
          if(delivered === false)finishUnplannedSnapshotSave(session,requestId);
        },()=>finishUnplannedSnapshotSave(session,requestId));
      } catch {
        finishUnplannedSnapshotSave(session,requestId);
      }
      return;
    }
    void session.panel.webview.postMessage({ type: "canvasCommand", commandId } satisfies ExtensionToVscodeMessage);
  };

  const executeCanvasCommand = (commandId: VscodeCanvasCommandId): void => {
    const session = canvasSessionForCommand();
    if (!session) {
      void vscode.window.showErrorMessage(canvasPresentationTextFor("canvas.noActiveCanvas", extensionDisplayLanguage()));
      return;
    }
    executeCanvasCommandForSession(session, commandId);
  };

  const canvasSnapshotMenuSessionFor = (context?: unknown): DocumentSession | null => {
    if (typeof context !== "object" || context === null || !vscode.window.state.focused) return null;
    const captured = context as Record<string, unknown>;
    const documentUri = captured["nuinuiCAD.canvasSnapshotDocument"];
    const incarnationId = captured["nuinuiCAD.canvasSnapshotIncarnation"];
    if (captured.webview !== nuiCanvasViewType || captured.webviewSection !== "element" ||
        (captured["nuinuiCAD.canvasSnapshotReady"] !== true && captured["nuinuiCAD.canvasPublicSnapshotReady"]!==true) ||
        typeof documentUri !== "string" || !documentUri || typeof incarnationId !== "string" || !incarnationId) return null;
    const matching = sessions.valuesForSurface("canvas").filter(candidate =>
      candidate.panel.visible && candidate.hostDocumentUri === documentUri &&
      surfaceFeedbackDiagnostics.isConfirmedIncarnation(candidate.surfaceFeedbackSession, incarnationId));
    if (matching.length !== 1) return null;
    const [session] = matching;
    if (!session || session.document.version !== captured["nuinuiCAD.canvasSnapshotDocumentVersion"]) return null;
    const observation = ordinaryDefinitionObservation(session);
    if (!observation?.nativeSelection ||
        observation.nativeSelection.generation !== captured["nuinuiCAD.canvasSnapshotGeneration"] ||
        observation.compiledDocumentRevision !== captured["nuinuiCAD.canvasSnapshotCompiledRevision"] ||
        observation.evaluationRequestRevision !== captured["nuinuiCAD.canvasSnapshotEvaluationRequestRevision"]) return null;
    return session;
  };

  const duplicateAsSnapshotFromCanvasMenu = (context?: unknown): void => {
    const session=canvasSnapshotMenuSessionFor(context);
    if(!session)return;
    executeCanvasCommandForSession(session, "duplicateAsSnapshot");
  };

  const goToSourceDefinition = (context?: unknown, shortcutProbeId?: number, draftIdle?: () => boolean): void => {
    pendingDefinitionShortcut = null;
    const session = canvasSessionForCommand();
    if (
      !session ||
      canvasCommitsInFlight.has(session)
    ) return;
    if (canvasRefusalGateFor(session, "overlap") !== undefined) {
      // The provisional menu owns this invocation even if focus or Source
      // authority prevents showing a reason. Never enqueue ordinary F12.
      if (context === undefined) requestCanvasRefusal(session, "source-definition", "overlap");
      return;
    }
    // A settled missing graph never grants a navigation request, including a stale
    // enablement or a refusal that becomes ineligible while its proof is checked.
    const publication = latestVscodeMultiDocumentGraphPublicationFor(session.documentUri);
    if (publication?.status === "current" && publication.canvasRuntime?.unassignedReferenceDraft &&
        (shortcutProbeId === undefined || draftIdle?.() !== true)) return;
    if (publication?.status === "current" && !publication.graph.valid &&
        publication.graph.edges.some(edge => edge.status === "failed" && edge.failureReason === "missing")) {
      if (context === undefined) requestCanvasRefusal(session, "source-definition", "missing-dependency");
      return;
    }
    if ((ordinaryDefinitionObservation(session)?.nativeSelection?.count ?? 0) > 1) {
      if (context === undefined) requestCanvasRefusal(session, "source-definition", "multi-definition-selection");
      return;
    }
    const captured = context && typeof context === "object" ? context as Record<string, unknown> : undefined;
    const menuGeneration = captured?.["nuinuiCAD.canvasGeneratedSelectionGeneration"];
    const generated = currentNativeGeneratedSelection(session);
    if (menuGeneration !== undefined && (!generated || menuGeneration !== generated.generation ||
        captured?.["nuinuiCAD.canvasGeneratedSelectionDocument"] !== generated.hostDocumentUri ||
        captured?.["nuinuiCAD.canvasGeneratedSelectionIncarnation"] !== generated.incarnationId)) return;
    if (session.generatedSelection && !generated?.canDefine) return;
    const observation = generated ? null : ordinaryDefinitionObservation(session);
    const selectedCapability = observation?.nativeSelection;
    if (captured?.webviewSection !== undefined) {
      if (captured.webviewSection !== "element") return;
      if (generated) {
        if (menuGeneration === undefined) return;
      } else if (!selectedCapability ||
          captured["nuinuiCAD.canvasOrdinaryDefinitionGeneration"] !== selectedCapability.generation ||
          captured["nuinuiCAD.canvasOrdinaryDefinitionDocument"] !== session.hostDocumentUri ||
          captured["nuinuiCAD.canvasOrdinaryDefinitionIncarnation"] !==
            surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession)) return;
    }
    const ordinaryElementId = observation?.selectedElementIds[0];
    if (!generated && (!session.panel.visible || !observation || !observation.isCurrent || observation.isStale ||
        observation.documentVersion !== session.document.version || observation.selectionSubject.kind !== "elements" ||
        !selectedCapability || selectedCapability.count !== 1 || selectedCapability.containsGenerated ||
        observation.selectedElementIds.length !== 1 || !ordinaryElementId)) return;
    const ordinaryNoticeGraph = observation ? ordinaryDefinitionGraph(session) : undefined;
    const ordinaryIncarnation = surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession);
    const ordinarySelectionIsCurrent = observation && selectedCapability ? () => {
      const current = ordinaryDefinitionObservation(session);
      const currentPublication = latestVscodeMultiDocumentGraphPublicationFor(session.documentUri);
      const samePublication = publication?.status === "current"
        ? currentPublication?.status === "current" && currentPublication.graph === publication.graph &&
          currentPublication.documentVersion === publication.documentVersion
        : currentPublication === publication;
      return Boolean(ordinaryIncarnation &&
        surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, ordinaryIncarnation) &&
        !canvasRefusalEditableSessions.has(session) &&
        canvasRefusalGateFor(session, "overlap") === undefined && !session.generatedSelection &&
        current?.isCurrent && !current.isStale && current.documentVersion === observation.documentVersion &&
        current.documentVersion === session.authoritativeDocumentVersion &&
        current.selectionSubject.kind === "elements" && current.selectedElementIds.length === 1 &&
        current.selectedElementIds[0] === ordinaryElementId &&
        current.nativeSelection?.generation === selectedCapability.generation &&
        current.nativeSelection.count === 1 && !current.nativeSelection.containsGenerated &&
        current.compiledDocumentRevision === observation.compiledDocumentRevision &&
        current.evaluationRequestRevision === observation.evaluationRequestRevision &&
        samePublication && ordinaryDefinitionGraph(session)?.graph === ordinaryNoticeGraph?.graph);
    } : undefined;
    const feedbackVersion = canvasMissingDefinitionOfferedVersion.get(session);
    if (feedbackVersion !== undefined) {
      // Classify this invocation at actual handler entry. The native contexts
      // can lag; only this session's fresh navigation proof can retire its
      // missing-frame guard. A Source edit may publish a fresh local frame.
      const version = session.document.version;
      const currentSelection = observation?.isCurrent && !observation.isStale &&
        observation.documentVersion === version && observation.selectionSubject.kind === "elements" &&
        observation.selectedElementIds.length > 0;
      const verified = session.authoritativeDocumentVersion === version &&
        (generated?.canDefine || (currentSelection && (version !== feedbackVersion ||
          (publication?.status === "current" && publication.graph.valid && publication.documentVersion === version &&
            ordinaryNoticeGraph?.graphRevision === publication.graph.revision &&
            observation.compiledDocumentRevision === publication.graph.revision))));
      if (!verified) return;
      canvasMissingDefinitionOfferedVersion.delete(session);
    }
    if (!generated && ordinarySelectionIsCurrent?.() !== true) return;
    const focus = generated ? generatedDefinitionFocusFor(session.panel) : undefined;
    if (generated && !focus) return;
    const requestId = nextNavigationRequestId++;
    generatedDefinitionSession = focus ? session : undefined;
    const noticeFocus = canvasRefusalEditableSessions.has(session) ? undefined : generatedDefinitionFocusFor(session.panel);
    definitionNoticeFocus = noticeFocus;
    const version = session.document.version;
    const incarnationId = surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession);
    // A same-version dependency rebuild may preserve an imported runtime ID.
    const noticeIsCurrent = (runtimeElementId: string, documentVersion: number) =>
      Boolean(noticeFocus && definitionNoticeFocus === noticeFocus && noticeFocus.observe() &&
        nextNavigationRequestId === requestId + 1 && session.panel.visible &&
        !canvasRefusalEditableSessions.has(session) && canvasRefusalGateFor(session, "overlap") === undefined &&
        sessions.get(session.documentUri, "canvas") === session && isOpenDocument(session.document) &&
        !canvasCommitsInFlight.has(session) &&
        version === documentVersion && version === session.document.version && version === session.authoritativeDocumentVersion &&
        incarnationId && surfaceFeedbackDiagnostics.isConfirmedIncarnation(session.surfaceFeedbackSession, incarnationId) &&
        (generated ? currentNativeGeneratedSelection(session) === generated
          : !session.generatedSelection && observation && observation.isCurrent && !observation.isStale &&
            observation.selectionSubject.kind === "elements" && observation.selectedElementIds.includes(runtimeElementId) &&
            ordinaryDefinitionObservation(session) === observation && ordinaryNoticeGraph &&
            observation.compiledDocumentRevision === ordinaryNoticeGraph.graphRevision &&
            ordinaryDefinitionGraph(session)?.graph === ordinaryNoticeGraph.graph));
    session.pendingSourceDefinitionRequest = {
      requestId, generated, focus, noticeIsCurrent, ordinaryNoticeGraph: ordinaryNoticeGraph?.graph, ordinarySelectionIsCurrent,
      ...(!generated && shortcutProbeId !== undefined && publication?.status === "current" &&
        publication.canvasRuntime?.unassignedReferenceDraft ? { draftShortcut: true as const, draftFocus: noticeFocus, draftIdle } : {})
    };
    void session.panel.webview.postMessage({
      type: "canvasSourceDefinitionRequest", requestId,
      ...(shortcutProbeId === undefined ? {} : { shortcutProbeId }),
      ...(generated ? { generatedGeneration: generated.generation }
        : { selectionGeneration: selectedCapability!.generation, selectedRuntimeElementId: ordinaryElementId! })
    } satisfies ExtensionToVscodeMessage);
  };

  const completeCanvasDefinitionShortcut = (): void => {
    const ticket = pendingDefinitionShortcut;
    if (!ticket) return;
    const { session, documentVersion, selection } = ticket;
    if (!session.panel.visible || sessions.get(session.documentUri, "canvas") !== session ||
        session.document.version !== documentVersion || session.authoritativeDocumentVersion !== documentVersion ||
        canvasCommitsInFlight.has(session) || canvasRefusalGateFor(session, "overlap") !== undefined) {
      pendingDefinitionShortcut = null;
      return;
    }
    if (!selection || !session.panel.active || canvasSessionForCommand() !== session) return;
    const observation = ordinaryDefinitionObservation(session);
    const actual = observation?.nativeSelection;
    if (!actual || actual.generation < selection.selectionGeneration) return;
    if (actual.generation !== selection.selectionGeneration || actual.containsGenerated ||
        observation?.selectedElementIds.length !== 1 || observation.selectedElementIds[0] !== selection.runtimeElementId) {
      pendingDefinitionShortcut = null;
      return;
    }
    goToSourceDefinition(undefined, ticket.probeId, ticket.draftIdle);
  };

  const canvasDefinitionShortcutSession = (): DocumentSession | undefined => {
    const active = canvasSessionForCommand();
    const visible = sessions.valuesForSurface("canvas").filter(session => session.panel.visible);
    // A key can arrive before the Workbench's active editor update reaches
    // the extension. Only the visible Canvas paired with that Source qualifies.
    return active?.panel.active ? active : visible.length === 1 && visible[0] === lastActiveCanvasSession &&
      vscode.window.activeTextEditor?.document === visible[0]?.document ? visible[0] : undefined;
  };

  const retireCanvasDefinitionShortcut = (
    session = canvasDefinitionShortcutSession(), invokedAt = performance.timeOrigin + performance.now()
  ): void => {
    pendingDefinitionShortcut = null;
    if (!session?.webviewReady) return;
    void session.panel.webview.postMessage({ type: "canvasSourceDefinitionShortcutRetire", invokedAt } satisfies ExtensionToVscodeMessage);
  };

  const isCanvasDefinitionShortcut = (context: unknown): boolean =>
    typeof context === "object" && context !== null && "canvasDefinitionShortcut" in context &&
    context.canvasDefinitionShortcut === true;

  const goToSourceDefinitionFromCanvasShortcut = (): void => {
    if (typeScriptCanvas.definition()) return;
    const invokedAt = performance.timeOrigin + performance.now();
    pendingDefinitionShortcut = null;
    const session = canvasDefinitionShortcutSession();
    const activePickRequestId = session && referencePickFeature.currentDraftDefinitionPickRequestFor(session.document, session.panel);
    if (activePickRequestId === undefined && session?.panel.active &&
        (session.generatedSelection || canvasRefusalGateFor(session, "overlap") !== undefined ||
        canvasMissingDefinitionFor(session) || (ordinaryDefinitionObservation(session)?.nativeSelection?.count ?? 0) > 1)) {
      retireCanvasDefinitionShortcut(session, invokedAt);
      goToSourceDefinition();
      return;
    }
    if (!session?.webviewReady) return;
    if (session.authoritativeDocumentVersion !== session.document.version) {
      retireCanvasDefinitionShortcut(session, invokedAt);
      return;
    }
    const probeId = ++definitionShortcutProbeSequence;
    const documentVersion = session.document.version;
    const graphRequest = session.graphDiagnosticRequest;
    pendingDefinitionShortcut = {
      session, probeId, documentVersion, draftIdle: referencePickFeature.captureDraftDefinitionIdle() ?? undefined,
      ...(activePickRequestId !== undefined && graphRequest?.copyResult &&
          graphRequest.publication.canvasRuntime?.unassignedReferenceDraft
        ? { activePickAtInvocation: { requestId: activePickRequestId, graphRequest } } : {})
    };
    void session.panel.webview.postMessage({
      type: "canvasSourceDefinitionShortcutProbe", probeId, documentVersion, invokedAt
    } satisfies ExtensionToVscodeMessage);
  };

  const latestSourceRevealRequest = new WeakMap<vscode.TextDocument, number>();
  const revealInCanvas = (): void | Promise<void> => {
    typeScriptCanvas.noteCommand("reveal:registered-command");
    const tsEditor = vscode.window.activeTextEditor;
    const tsTab = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    if (tsEditor && isTypeScriptCanvasSource(tsEditor.document) && tsTab instanceof vscode.TabInputText && tsTab.uri.toString() === tsEditor.document.uri.toString()) {
      typeScriptCanvas.noteCommand("reveal:ts-target");
      typeScriptCanvas.reveal(tsEditor);
      return;
    }
    const editor = activeNuiEditor();
    if (!editor) return;
    const document = editor.document;
    const key = documentKey(document);
    const requestId = nextNavigationRequestId++;
    latestSourceRevealRequest.set(document, requestId);
    const isCurrent = () =>
      vscode.window.activeTextEditor === editor && editor.document === document &&
      latestSourceRevealRequest.get(document) === requestId;
    // Dismiss the old overlay even if no legal target is found, without
    // opening or focusing a Canvas just to clear the transient line.
    const existing = sessions.get(key, "canvas");
    if (existing && sameDocument(existing.document, document)) {
      existing.pendingCanvasNavigation = null;
      existing.pendingCanvasFocus = null;
      existing.inFlightCanvasNavigation = null;
      if (existing.webviewReady) {
        void existing.panel.webview.postMessage({ type: "canvasRevealStarted", requestId } satisfies ExtensionToVscodeMessage);
      }
    }
    const sessionForDocument = languageAnalysisSessionFor(document);
    const startNavigation = async (resolved: Awaited<ReturnType<typeof revealInCanvasSourceTargetForEditor>>): Promise<void> => {
      if (!isCurrent()) return;
      if (resolved.status === "failed") {
        presentRevealInCanvasOutcome({ status: "failed", reason: resolved.reason });
        return;
      }

      const target = resolved.value;
      if (
        editor.document.version !== target.documentVersion ||
        normalizedOffsetFromRaw(
          editor.document.getText(),
          editor.document.offsetAt(editor.selection.active)
        ) !== target.normalizedSourceOffset
      ) {
        presentRevealInCanvasOutcome({ status: "failed", reason: "source-mismatch" });
        return;
      }
      const targetCurrent=()=>isCurrent()&&document.version===target.documentVersion&&
        normalizedOffsetFromRaw(document.getText(),document.offsetAt(editor.selection.active))===target.normalizedSourceOffset;
      const graphAuthority=target.graphRevision!==null?activeVscodeMultiDocumentHost()?.captureGraphScalarEvaluation?.(document):undefined;
      const localSnapshot=sessionForDocument.runtimeEvaluationSnapshot();
      const compiled=target.graphRevision===null?localSnapshot?.compiled:
        graphAuthority?.snapshot.graphRevision===target.graphRevision?graphAuthority.compiled:undefined;
      const queryCurrent=()=>targetCurrent()&&(graphAuthority?graphAuthority.isCurrent():sessionForDocument.runtimeEvaluationSnapshot()?.compiled===compiled);
      let generatedOccurrenceReveal:GeneratedOccurrenceRevealReceipt|undefined;
      let generatedOccurrenceUnavailable=false;
      const generatedOccurrenceLocalQuery=target.graphRevision===null&&isDirectGeneratedOccurrenceReveal(target.target,compiled)&&
        target.target.kind==="semantic";
      if(!generatedOccurrenceLocalQuery&&isDirectGeneratedOccurrenceReveal(target.target,compiled)){
        if(!compiled||!isLastGoodDslDocument(compiled)||compiled.spans.sourceMap.sourceRevision!==target.sourceRevision){
          presentRevealInCanvasOutcome({status:"failed",reason:"source-mismatch"});return;
        }
        const publication=currentCanvasGraphRuntimePublicationFor(document);
        const prepared=publication?.canvasRuntime?.preparedRustEvaluation;
        if(!publication||!prepared?.rustEligible||publication.graph.revision!==target.graphRevision){
          presentRevealInCanvasOutcome({status:"failed",reason:"source-mismatch"});return;
        }
        const exactCurrent=()=>queryCurrent()&&currentCanvasGraphRuntimePublicationFor(document)===publication&&
          (!existing||sessions.get(key,"canvas")===existing);
        const query=await resolveGeneratedOccurrenceReveal(compiled,target.target,prepared.input,
          input=>requestCorrelatedNativeEvaluation(rustProcessOwner.get(),input),exactCurrent,
          graphAuthority?()=>graphAuthority.verifySaved(exactCurrent):undefined);
        if(!exactCurrent())return;
        if(query.status==="unavailable")generatedOccurrenceUnavailable=true;
        if(query.status==="ready")generatedOccurrenceReveal=query.receipt;
      }
      let calculationOnlyReveal:import("../../src/vscode/canvasImmutableGeometryReveal").ImmutableGeometryReveal|undefined;
      if(target.target.kind!=="container-declaration"&&!generatedOccurrenceReveal&&!generatedOccurrenceUnavailable&&!generatedOccurrenceLocalQuery&&compiled&&isLastGoodDslDocument(compiled)&&compiled.moduleMaterialization?.calculationOnlyInstanceIds?.size&&
        compiled.spans.sourceMap.sourceRevision===target.sourceRevision){
        const query=await resolveCalculationOnlyReveal(compiled,target.target,
          input=>rustProcessOwner.get().request(input) as Promise<EvaluationPayload>,queryCurrent,
          graphAuthority?()=>graphAuthority.verifySaved(queryCurrent):undefined);
        if(!queryCurrent())return;
        if(query.status==="unavailable"){
          presentRevealInCanvasOutcome({status:"failed",reason:"no-revealable-runtime-target"});return;
        }
        if(query.status==="ready")calculationOnlyReveal=query.shape;
      }
      if(!targetCurrent())return;
      let session = sessions.get(key, "canvas");
      if ((session !== undefined && canvasCommitsInFlight.has(session))) {
        presentRevealInCanvasOutcome({ status: "failed", reason: "canvas-history-busy" });
        return;
      }
      if (!session) session = await createCanvasPanel(editor.document, true);
      if (!session || !targetCurrent() || session.document !== document || canvasCommitsInFlight.has(session)) return;

      const baseRequest = {
        type: "canvasNavigationRequest" as const,
        requestId,
        documentVersion: target.documentVersion,
        normalizedSourceOffset: target.normalizedSourceOffset,
        ...(calculationOnlyReveal?{calculationOnlyReveal}:{}),
        ...(generatedOccurrenceReveal?{generatedOccurrenceReveal}:{}),
        ...(generatedOccurrenceUnavailable?{generatedOccurrenceUnavailable:true as const}:{}),
        ...(generatedOccurrenceLocalQuery?{generatedOccurrenceLocalQuery:true as const}:{})
      };
      session.pendingCanvasNavigation = {
        sourceAnchor: { editor, rawSource: editor.document.getText() },
        request: target.graphRevision === null
          ? baseRequest
          : {
              ...baseRequest,
              sourceTarget: target.target,
              sourceRevision: target.sourceRevision,
              graphRevision: target.graphRevision,
              ...(target.runtimeProjection === undefined ? {} : { runtimeProjection: target.runtimeProjection }),
              ...(target.containerProjection === undefined ? {} : { containerProjection: target.containerProjection })
            }
      };
      session.pendingCanvasFocus = null;
      session.inFlightCanvasNavigation = null;
      revealCanvasForNavigation(session);
      deliverPendingCanvasNavigation(session);
    };

    const host = activeVscodeMultiDocumentHost();
    if (!host || typeof host.languageSemanticSnapshotFor !== "function") {
      return startNavigation(localRevealSourceTargetForEditor(editor, sessionForDocument)).catch(() => {
        if(isCurrent())presentRevealInCanvasOutcome({status:"failed",reason:"analysis-unavailable"});
      });
    }
    // Return the existing request lifecycle to the registered command caller.
    // This resolves after the request is handed to Canvas or refused, not
    // after user interaction with Canvas. No polling or detached completion.
    return revealInCanvasSourceTargetForEditor(editor, sessionForDocument)
      .then(startNavigation)
      .catch(() => {
        if (isCurrent()) {
          presentRevealInCanvasOutcome({ status: "failed", reason: "analysis-unavailable" });
        }
      });
  };

  const startBenchmark = (editor: vscode.TextEditor): void => {
    if (!benchmarkConfig || benchmarkStarted) return;
    if (nativeReleaseSandbox) {
      if (editor.document.uri.scheme !== "file" || editor.document.getText() !== benchmarkConfig.fixtureSource) return;
      try {
        if (realpathSync(editor.document.uri.fsPath) !== nativeReleaseSandbox.fixturePath) return;
      } catch {
        return;
      }
      nativeReleaseBenchmarkDocument = editor.document;
    }
    benchmarkStarted = true;
    benchmarkEditorListener?.dispose();
    benchmarkEditorListener = null;
    void createCanvasPanel(editor.document);
  };

  const startCanvasOpenBenchmark = (editor: vscode.TextEditor): void => {
    if (!canvasOpenRun || canvasOpenStarted) return;
    canvasOpenStarted = true;
    canvasOpenRun.document = editor.document;
    benchmarkEditorListener?.dispose();
    benchmarkEditorListener = null;
    openNextCanvasPanel(
      editor.document,
      canvasOpenRun.config.mode === "cold" ? "measured" : "prime",
      canvasOpenRun.config.mode === "cold" ? 0 : -1
    );
  };

  const command = vscode.commands.registerCommand("nuinuiCAD.openCanvas", async () => {
    typeScriptCanvas.noteCommand("open:registered-command");
    const outputPreviewSession = activeOutputPreviewSessionForOpenCommand();
    if (outputPreviewSession) {
      if (!await createCanvasPanel(outputPreviewSession.document))
        void vscode.window.showErrorMessage(canvasPresentationTextFor("canvas.noActiveCanvas",extensionDisplayLanguage()));
      return;
    }

    if (isNuiOutputPreviewTab(activeEditorTabInput())) {
      void vscode.window.showErrorMessage(canvasPresentationTextFor("canvas.matchingOutputPreview", extensionDisplayLanguage()));
      return;
    }

    const editor = activeNuiTextEditorForCommand();
    if (editor) {
      if (canvasOpenRun) {
        startCanvasOpenBenchmark(editor);
        return;
      }
      if (benchmarkConfig) {
        startBenchmark(editor);
        return;
      }
      if (!await createCanvasPanel(editor.document))
        void vscode.window.showErrorMessage(canvasPresentationTextFor("canvas.noActiveCanvas",extensionDisplayLanguage()));
      return;
    }

    const tsEditor = vscode.window.activeTextEditor;
    const tsTab = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    if (tsEditor && isTypeScriptCanvasSource(tsEditor.document) && tsTab instanceof vscode.TabInputText && tsTab.uri.toString() === tsEditor.document.uri.toString()) {
      typeScriptCanvas.noteCommand("open:ts-target");
      await typeScriptCanvas.open(tsEditor.document);
      return;
    }
    void vscode.window.showErrorMessage(canvasPresentationTextFor("canvas.sourceOrOutputPreview", extensionDisplayLanguage()));
  });
  const explainUnavailableDraftCopy = (session: DocumentSession): boolean => {
    const state=activeVscodeMultiDocumentHost()?.diagnosticsStateFor(session.document);
    if(!session.panel.active||!session.panel.visible||!vscode.window.state.focused||
        !isOpenDocument(session.document)||session.authoritativeDocumentVersion!==session.document.version||
        state?.status!=="current"||state.owner!=="multi-document"||
        !state.snapshot.compiled?.graphUnassignedReferenceTargets?.size||
        session.referenceCopy?.availableGeneration()!==undefined)return false;
    const key=referencePickFeature.isActiveFor(session.document)?"canvas.draftCopyActivePick":"canvas.draftCopyUnavailable";
    void vscode.window.showErrorMessage(canvasPresentationTextFor(key,extensionDisplayLanguage()));
    return true;
  };
  const copyCanvasReferenceCommand = vscode.commands.registerCommand("nuinuiCAD.copyCanvasReference", (context?: unknown) => {
    if(typeScriptCanvas.copy())return;
    const session = canvasSessionForCommand();
    if (!session?.referenceCopy || benchmarkConfig) return;
    const shortcut = typeof context === "object" && context !== null &&
      "canvasCopyShortcut" in context && context.canvasCopyShortcut === true && !("webviewSection" in context);
    const requestBatch = () => {
      const selection = ordinaryDefinitionObservation(session)?.nativeSelection;
      const generation = canvasRefusalGateFor(session, "multi-copy-selection");
      const incarnationId = surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession);
      if (!selection || generation === undefined || !incarnationId) return;
      return session.referenceCopy?.requestBatch({ generation, count: selection.count, incarnationId });
    };
    if (context === undefined || shortcut) {
      if (canvasRefusalGateFor(session, "overlap") !== undefined) {
        requestCanvasRefusal(session, "copy", "overlap");
        return;
      }
      if ((ordinaryDefinitionObservation(session)?.nativeSelection?.count ?? 0) > 1) return requestBatch();
      if (requestCanvasRefusal(session, "copy", "private-module")) return;
      if(explainUnavailableDraftCopy(session))return;
      return session.referenceCopy.open();
    }
    if ((ordinaryDefinitionObservation(session)?.nativeSelection?.count ?? 0) > 1) {
      const menu = context && typeof context === "object" ? context as Record<string, unknown> : null;
      if (menu?.webviewSection === "element" &&
          canvasRefusalGateFor(session, "overlap") === undefined &&
          menu["nuinuiCAD.canvasMultiCopyGeneration"] === canvasRefusalGateFor(session, "multi-copy-selection") &&
          typeof menu["nuinuiCAD.canvasMultiCopyGeneration"] === "number" &&
          menu["nuinuiCAD.canvasMultiCopyDocument"] === session.hostDocumentUri &&
          menu["nuinuiCAD.canvasMultiCopyIncarnation"] === surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession)) {
        return requestBatch();
      }
      return;
    }
    if (typeof context !== "object" || context === null || !("webviewSection" in context) ||
      (context.webviewSection !== "element" && context.webviewSection !== "staleReferenceCopy") ||
      !("nuinuiCAD.canvasReferenceCopyGeneration" in context) ||
      typeof context["nuinuiCAD.canvasReferenceCopyGeneration"] !== "number" ||
      !("nuinuiCAD.canvasReferenceCopyDocument" in context) ||
      context["nuinuiCAD.canvasReferenceCopyDocument"] !== session.hostDocumentUri ||
      !("nuinuiCAD.canvasReferenceCopyIncarnation" in context) ||
      context["nuinuiCAD.canvasReferenceCopyIncarnation"] !== surfaceFeedbackDiagnostics.confirmedIncarnationId(session.surfaceFeedbackSession)) return;
    return session.referenceCopy.open(context["nuinuiCAD.canvasReferenceCopyGeneration"]);
  });
  const explainEmptyCanvasCopyShortcutCommand = vscode.commands.registerCommand(
    "nuinuiCAD.explainEmptyCanvasCopyShortcut", () => {
      const session = canvasSessionForCommand();
      if (!session?.referenceCopy || benchmarkConfig ||
          session.referenceCopy.availableGeneration() !== undefined ||
          (ordinaryDefinitionObservation(session)?.nativeSelection?.count ?? 0) > 1 ||
          canvasRefusalGateFor(session, "overlap") !== undefined ||
          canvasRefusalGateFor(session, "private-module") !== undefined) return;
      if(!explainUnavailableDraftCopy(session))requestCanvasRefusal(session, "copy", "no-copy-selection");
    }
  );
  const explainEmptyCanvasDefinitionShortcutCommand = vscode.commands.registerCommand(
    "nuinuiCAD.explainEmptyCanvasDefinitionShortcut", (context?: unknown) => {
      if (isCanvasDefinitionShortcut(context)) {
        const session = canvasDefinitionShortcutSession();
        if (session && referencePickFeature.currentDraftDefinitionPickRequestFor(session.document, session.panel) !== undefined) {
          goToSourceDefinitionFromCanvasShortcut();
          return;
        }
        retireCanvasDefinitionShortcut(session);
      } else if (context !== undefined) return;
      const session = canvasSessionForCommand();
      if (!session || canvasRefusalGateFor(session, "overlap") !== undefined ||
          canvasMissingDefinitionFor(session) || currentNativeGeneratedSelection(session)?.canDefine) return;
      requestCanvasRefusal(session, "source-definition", "no-definition-selection");
    }
  );
  const goToSourceDefinitionCommand = vscode.commands.registerCommand(
    "nuinuiCAD.goToSourceDefinition", (context?: unknown) => {
      if (typeScriptCanvas.definition()) return;
      if (isCanvasDefinitionShortcut(context)) {
        const session = canvasDefinitionShortcutSession();
        // Both native F12 bindings must correlate a draft request with the
        // renderer key receipt. Do not change the completed/generated route.
        if (session && (
          referencePickFeature.currentDraftDefinitionPickRequestFor(session.document, session.panel) !== undefined ||
          (!session.generatedSelection &&
            currentCanvasGraphRuntimePublicationFor(session.document)?.canvasRuntime?.unassignedReferenceDraft)
        )) {
          goToSourceDefinitionFromCanvasShortcut();
          return;
        }
        retireCanvasDefinitionShortcut();
        goToSourceDefinition();
      } else goToSourceDefinition(context);
    }
  );
  const goToSourceDefinitionShortcutCommand = vscode.commands.registerCommand(
    "nuinuiCAD.goToSourceDefinitionFromCanvasShortcut", goToSourceDefinitionFromCanvasShortcut
  );
  const revealInCanvasCommand = vscode.commands.registerCommand(
    "nuinuiCAD.revealInCanvas",
    revealInCanvas
  );
  const choiceQuickFixApplyCommand = vscode.commands.registerCommand(
    NUI_CHOICE_QUICK_FIX_APPLY_COMMAND,
    createNuiChoiceQuickFixApplyHandler(languageAnalysisSessionFor)
  );
  const toggleCanvasGridSnapCommand = vscode.commands.registerCommand(
    "nuinuiCAD.toggleCanvasGridSnap",
    toggleCanvasGridSnap
  );
  const canvasGridCommandFeature = registerCanvasGridCommandFeature({
    hasActiveCanvas: () => !!gridSession(),
    activeSession: gridSession,
    getSettings: normalizedCanvasGridConfiguration,
    updateSetting: updateCanvasGridSetting,
    text: (key, parameters) => canvasPresentationTextFor(key, extensionDisplayLanguage(), parameters)
  });
  const canvasCommandDisposables = [
    ["nuinuiCAD.clearCanvasSelection", "clearCanvasSelection"],
    ["nuinuiCAD.selectParentGroup", "selectParentGroup"],
    ["nuinuiCAD.selectInstance", "selectInstance"],
    ["nuinuiCAD.zoomInCanvas", "zoomInCanvas"],
    ["nuinuiCAD.zoomOutCanvas", "zoomOutCanvas"],
    ["nuinuiCAD.resetCanvasView", "resetCanvasView"],
    ["nuinuiCAD.fitDrawing", "fitDrawing"],
    ["nuinuiCAD.toggleCanvasPointNames", "toggleCanvasPointNames"],
    ["nuinuiCAD.toggleCanvasGeometryNames", "toggleCanvasGeometryNames"],
    ["nuinuiCAD.toggleCanvasDirectionArrows", "toggleCanvasDirectionArrows"],
    ["nuinuiCAD.toggleCanvasFills", "toggleCanvasFills"],
    ["nuinuiCAD.toggleCanvasDraggableTargets", "toggleCanvasDraggableTargets"],
    ["nuinuiCAD.toggleCanvasElementNames", "toggleCanvasElementNames"],
    ["nuinuiCAD.toggleCanvasPoints", "toggleCanvasPoints"],
    ["nuinuiCAD.duplicateAsSnapshot", "duplicateAsSnapshot"]
  ].map(([command, commandId]) => vscode.commands.registerCommand(command, () => {
    // The retained legacy alias has always toggled point names (not both
    // name settings). Route it through the same current TS display owner.
    if (commandId === "toggleCanvasElementNames") {
      const preview = typeScriptCanvas.activeCanvas();
      if (preview) return preview.command("toggleCanvasPointNames");
    }
    if (commandId === "zoomInCanvas" || commandId === "zoomOutCanvas" ||
        commandId === "resetCanvasView" || commandId === "fitDrawing" ||
        commandId === "toggleCanvasPoints" || commandId === "toggleCanvasPointNames" ||
        commandId === "toggleCanvasGeometryNames" || commandId === "toggleCanvasDirectionArrows" || commandId === "toggleCanvasFills" || commandId === "toggleCanvasDraggableTargets" || commandId === "clearCanvasSelection" || commandId === "selectInstance" || commandId === "selectParentGroup") {
      const preview = typeScriptCanvas.activeCanvas();
      if (preview) return preview.command(commandId);
    }
    executeCanvasCommand(commandId as VscodeCanvasCommandId);
  }));
  const webviewContextCommandAliases = registerWebviewContextCommandAliases();

  const closeDocumentListener = vscode.workspace.onDidCloseTextDocument((document) => {
    canvasLifecycle.retireDocument(document);
    const key = documentKey(document);
    const reopened = vscode.workspace.textDocuments.some(candidate =>
      candidate !== document && documentKey(candidate) === key
    );
    if (!reopened) {
      canvasImageRuntime.closeDocument(key);
      observationFeature.removeDocument(key);
    }
    for (const session of sessions.forDocument(key)) {
      if (session.document === document) session.panel.dispose();
    }
  });
  const disposeAllSessions = {
    dispose: () => {
      for (const session of [...sessions.values()]) disposeSession(session);
      sessions.clear();
      updateActiveCanvasTabContext();
    }
  };
  const disposeRustProcess = {
    dispose: () => rustProcessOwner.dispose()
  };
  context.subscriptions.push(
    vscode.commands.registerCommand("nuinuiCAD.canvasNativeEditBusy",()=>{
      if(typeScriptCanvas.reportBusy("binding"))return;
      const session=canvasSessionForCommand();
      if(session&&(canvasCommitsInFlight.has(session)||nativeEditFenceBySession.get(session)))reportNativeEditBusy();
      else void vscode.window.showInformationMessage(canvasPresentationTextFor("canvas.nativeEditShortcutSuperseded",extensionDisplayLanguage()));
    }),
    canvasProvider,
    command,
    outputPreviewFeature,
    coordinatePointConversionFeature,
    coordinateOffsetConversionFeature,
    inlineModuleFeature,
    extractModuleFeature,
    copyCanvasReferenceCommand,
    explainEmptyCanvasCopyShortcutCommand,
    explainEmptyCanvasDefinitionShortcutCommand,
    goToSourceDefinitionCommand,
    goToSourceDefinitionShortcutCommand,
    generatedDefinitionFocusListener,
    emptyCopyWindowFocusListener,
    revealInCanvasCommand,
    referencePickFeature,
    geometryReferenceRetargetFeature,
    referenceSpellingFeature,
    sourceGeometryReferenceCopyFeature,
    geometryConstConversionFeature,
    moveElementToGroupFeature,
    refactorCodeActionProvider,
    typeScriptPointConversionRefactor,
    sourceValueStepFeature,
    showEvaluationResultFeature,
    generateRandomNumberFeature,
    canvasFreePointAtPointerFeature,
    sourceAuthoringPositionFeature,
    choiceQuickFixApplyCommand,
    toggleCanvasGridSnapCommand,
    canvasGridCommandFeature,
    ...canvasCommandDisposables,
    vscode.commands.registerCommand("nuinuiCAD.webview.duplicateAsSnapshot", duplicateAsSnapshotFromCanvasMenu),
    webviewContextCommandAliases,
    closeDocumentListener,
    disposeAllSessions,
    disposeRustProcess
  );
  if (webviewEditableFocusContext) context.subscriptions.push(webviewEditableFocusContext);

  if (benchmarkConfig) {
    const startWhenEditorIsReady = () => {
      const editor = activeNuiEditor();
      if (editor) startBenchmark(editor);
    };
    if (activeNuiEditor()) {
      startWhenEditorIsReady();
    } else {
      benchmarkEditorListener = vscode.window.onDidChangeActiveTextEditor(startWhenEditorIsReady);
      context.subscriptions.push(benchmarkEditorListener);
    }
  } else if (canvasOpenRun) {
    const startWhenEditorIsReady = () => {
      const editor = activeNuiEditor();
      if (editor) startCanvasOpenBenchmark(editor);
    };
    if (activeNuiEditor()) {
      startWhenEditorIsReady();
    } else {
      benchmarkEditorListener = vscode.window.onDidChangeActiveTextEditor(startWhenEditorIsReady);
      context.subscriptions.push(benchmarkEditorListener);
    }
  }

  const handleActiveCanvasTabChange = (groupsChanged?: vscode.TabGroupChangeEvent) => {
    observeGeneratedDefinitionFocus(undefined, groupsChanged);
    updateActiveCanvasTabContext();
    completeCanvasDefinitionShortcut();
  };
  const activeCanvasTabContextListeners = vscode.Disposable.from(
    vscode.window.tabGroups.onDidChangeTabs(() => handleActiveCanvasTabChange()),
    vscode.window.tabGroups.onDidChangeTabGroups(handleActiveCanvasTabChange)
  );
  updateActiveCanvasTabContext();
  context.subscriptions.push(
    activeCanvasTabContextListeners,
    vscode.window.tabGroups.onDidChangeTabs(outputPreviewFeature.refreshExportContext),
    vscode.window.tabGroups.onDidChangeTabGroups(outputPreviewFeature.refreshExportContext)
  );
  outputPreviewFeature.refreshExportContext();
};

export const deactivate = (): void => {
};
