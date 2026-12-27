import { recordNativeReleasePointerUp, type NativeReleaseSyncSpan } from "../performance/nativeCanvasReleaseWebviewTiming";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import type { NativeCanvasReleaseWebview } from "../performance/nativeCanvasReleaseWebview";
import type { CanvasDragReleaseHostStatus, CanvasDragReleaseTarget } from "./VSCodeDrawingCanvas";
import type { CanvasReferenceCopyToWebview } from "./canvasReferenceCopyProtocol";
import type { VscodeMultiDocumentCanvasRuntimeSnapshot } from "./multiDocumentRuntimeTransport";
import type { VscodeCanvasImageResources } from "./protocol";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { RefObject } from "react";
import { useEffect, useMemo } from "react";
import { afterEach, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { projectDslRevealRuntimeStatementOwner } from "@nuinuicad/nui-language";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { replaceCanvasSelection, selectCanvasElement, selectElement } from "../commands/selectionCommands";
import * as commandRegistry from "../commands/commands";
import * as evaluationEngineRouting from "../geometry/evaluationEngineRouting";
import { planInlineModule } from "@nuinuicad/nui-language/document";
import { applyLineSplices } from "@nuinuicad/nui-language/document";
import { dslTextForElements } from "@nuinuicad/nui-language";
import { materializedRuntimeElementId } from "@nuinuicad/nui-language";
import { queryDslCanvasSourceDefinition, sourceOwnerByRuntimeElementId, sourceOwnerForRuntimeElementId } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { evaluateElements } from "../geometry/evaluate";
import { evaluationResultToPayload } from "../geometry/evaluationPayload";
import type { CadElement, ComputedGeometry, EvaluationResult } from "../types/geometry";
import type { CanvasGridSettings } from "../components/canvasGrid";
import { effectiveCompiledDocument, initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { VSCodeApp as VSCodeAppForTest } from "./VSCodeApp";
import { bindCanvasPanelUiState } from "./canvasPanelUiState";
import { useCanvasOpenPhaseAwareRustTransport } from "./useCanvasOpenPhaseAwareRustTransport";
import { coordinatePointCreationOffDocumentVersionFor } from "./coordinatePointCreationModeVersion";
import type { VscodeMultiDocumentGraphPublication } from "./multiDocumentGraphTransport";
import { vscodeMultiDocumentGraphSnapshot } from "./multiDocumentGraphTransport";
import type {
  VscodeMultiDocumentCanvasRuntimePresentation,
  VscodeMultiDocumentRevealMaterialization
} from "./multiDocumentRuntimeTransport";
import {
  canvasRuntimePresentationFor, projectVscodeMultiDocumentCanvasIdentity,
  projectVscodeMultiDocumentCanvasRuntime
} from "./multiDocumentRuntimeTransport";
import type { VscodeReferencePickAuthorityFor } from "./useVSCodeReferencePickSession";
import type { VscodeWebviewApi } from "./protocol";
import type { CanvasOpenPanelConfig } from "../performance/canvasOpenCapture";
import { VscodeRustTransport } from "./vscodeRustTransport";
import { webviewPresentationFor } from "../../vscode-extension/src/webviewPresentationLocalization";
import {
  buildImportedRevealFreshnessFixture,
  importedRevealDocumentVersion,
  importedRevealGraphRevision,
  importedRevealGraphRootSourceRevision,
  importedRevealRootSource
} from "./testSupport/importedRevealFreshnessFixture";
import { canvasNavigationFreshnessFor } from "./canvasNavigationFreshness";
import { canvasLayerVisibleElementIds, projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import {
  buildIssue1651ImportedModuleCanvasEditFixture,
  issue1651DocumentVersion,
  issue1651RootDocumentUri,
  issue1651RootSourceFor
} from "./testSupport/issue1651ImportedModuleCanvasEditFixture";
import { issue1664CoordinatePointCreationCases } from "./testSupport/issue1664CoordinatePointCreationFixture";

const drawingCanvasProps = vi.hoisted(() => ({
  imageResources: {} as VscodeCanvasImageResources,
  postLayerDeclarationDefinition: null as ((selection: import("../model/canvasLayerPresentation").CanvasLayerDefinitionSelection, sourceRevision: number, graphRevision?: number) => void) | null,
  postLayerBindingDefinition: null as ((bindingId: string, sourceRevision: number, graphRevision?: number, witness?: import("./canvasLayerVisibilityProtocol").VscodeCanvasLocalLayerBindingWitness) => void) | null,
  currentLayerViewFrame: null as import("./surfaceFeedbackProtocol").VscodeCanvasFrameIdentity | null,
  onCanvasLayerViewFrameEligible: null as ((frame: import("./surfaceFeedbackProtocol").VscodeCanvasFrameIdentity, drawn: boolean) => void) | null,
  postLayerViewUpdate: null as ((overlays: ReadonlyMap<string, import("../model/canvasLayerPresentation").CanvasLayerViewOverride>, sourceRevision: number, graphRevision?: number) => void) | null,
  postCanvasCommit: null as ((operationId?: number, coordinatePointConversionRequestId?: number, sourceText?: string, graphAuthority?: { rootDocumentId: string; graphRevision: number }) => void) | null,
  postCanonicalSourceText: null as ((sourceText: string, operationId?: number, graphAuthority?: { rootDocumentId: string; graphRevision: number }) => void) | null,
  postTrackedGeometryRelease: null as ((sourceText: string, operationId: number, graphAuthority?: undefined, target?: CanvasDragReleaseTarget) => boolean) | null,
  canvasDragReleaseHostStatus: null as CanvasDragReleaseHostStatus | null,
  postCoordinatePointCreationClick: null as ((pointer: { x: number; y: number }) => void) | null,
  evaluateReferencePickCandidate: null as ((compiled: unknown) => Promise<EvaluationResult>) | null,
  onFinishCoordinatePointCreation: null as (() => void) | null,
  onProductionDrawCompleted: null as ((draw: { drawablePrimitiveCount: number; isCurrentDraw: boolean; isProjectedDraw: boolean }) => void) | null,
  canvasUpdateProgress: null as { documentVersion: number; generation: number } | null,
  canvasUpdateTerminal: null as "failed" | "unavailable" | null,
  compilerFailureMessage: null as string | null,
  suppressUnverifiedGeometry: false,
  fitDrawingOperation: vi.fn(),
  receiveCanvasReferenceCopy: vi.fn<(message: CanvasReferenceCopyToWebview) => void>(),
  canvasReferenceCopyEvaluationRequestId: null as number | null,
  currentReferencePickAuthorityFor: null as VscodeReferencePickAuthorityFor | null,
  multiDocumentRuntimePresentation: null as VscodeMultiDocumentCanvasRuntimePresentation | null,
  hostRootDocumentId: null as string | null,
  hostDocumentEpoch: 0,
  awaitingHostGraph: false,
  canvasGridSettings: null as CanvasGridSettings | null,
  onToggleCanvasGrid: null as (() => void) | null,
  onConfigureCanvasGrid: null as (() => void) | null,
  onToggleCanvasGridSnap: null as (() => void) | null,
  evaluation: { computedGeometry: new Map(), errors: [], warnings: [] } as EvaluationResult,
  presentedEvaluation: { computedGeometry: new Map(), errors: [], warnings: [] } as EvaluationResult
}));

const dragReleaseIntegration = vi.hoisted(() => ({
  useRealCanvas: false,
  holdPointerEvaluation: false,
  pointerEvaluationGeneration: 0,
  draw: vi.fn<(frame: { isCurrentDraw: boolean; isProjectedDraw: boolean; drawablePrimitiveCount: number }) => void>()
}));
const evaluationStateControl = vi.hoisted(() => ({ isCurrent: true }));
const localEvaluationStateControl = vi.hoisted(() => ({ enabled: false, holdResults: false }));
const evaluationRevisionCapture = vi.hoisted(() => ({ revisions: [] as number[] }));
const buildEvaluationOptionsMock = vi.hoisted(() => vi.fn(() => ({})));
const evaluationTransportCapture = vi.hoisted(() => ({
  local: null as unknown,
  localElements: [] as unknown[],
  localActive: true,
  multiDocument: null as unknown,
  multiDocumentSnapshot: null as VscodeMultiDocumentCanvasRuntimeSnapshot | null,
  currentGraphTransport: null as unknown,
}));

const completeGraphSnapshotEvaluationFor = (elements: readonly CadElement[]): EvaluationResult => ({
  computedGeometry: new Map(elements
    .filter((element) => element.type === "freePoint")
    .map((element) => [element.id, {
      kind: "point" as const,
      elementId: element.id,
      name: element.name,
      x: element.name === "Imported" ? 50 : 0,
      y: 0
    }])),
  errors: [],
  warnings: [],
  evaluatedElementIds: new Set(elements.map(({ id }) => id)),
  effectiveEnabledElementIds: new Set(elements.map(({ id }) => id)),
  effectiveVisibleElementIds: new Set(elements.map(({ id }) => id))
});

vi.mock("../geometry/productionEvaluationContext", () => ({
  buildEvaluationOptions: buildEvaluationOptionsMock
}));

vi.mock("../geometry/evaluationEngine", () => ({
  emptyEvaluationResult: () => ({
    computedGeometry: new Map(),
    errors: [],
    warnings: [],
    evaluatedElementIds: new Set(),
    effectiveEnabledElementIds: new Set(),
    effectiveVisibleElementIds: new Set()
  }),
}));

vi.mock("../geometry/useEvaluationEngine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../geometry/useEvaluationEngine")>();
  return {
    evaluationStateIsCurrentFor: (state: Parameters<typeof actual.evaluationStateIsCurrentFor>[0], revision: number) => {
      if (dragReleaseIntegration.useRealCanvas) {
        return !dragReleaseIntegration.holdPointerEvaluation && actual.evaluationStateIsCurrentFor(state, revision);
      }
      evaluationRevisionCapture.revisions.push(revision);
      return evaluationStateControl.isCurrent;
    },
    useEvaluationEngine: (elements: unknown, _options: unknown, revision: unknown, transport: unknown, active = true) => {
      evaluationTransportCapture.local = transport ?? null;
      evaluationTransportCapture.localElements = Array.isArray(elements) ? elements : [];
      evaluationTransportCapture.localActive = active;
      const localResult = useMemo(() => dragReleaseIntegration.useRealCanvas && localEvaluationStateControl.enabled
        ? evaluateElements(elements as CadElement[])
        : null, [elements]);
      return {
        evaluation: localResult ?? drawingCanvasProps.evaluation,
        ...(localEvaluationStateControl.enabled ? {
          evaluationRevision: typeof revision === "number" ? revision : 0,
          evaluationRequestRevision: dragReleaseIntegration.useRealCanvas ? revision : 1,
          mode: "rust",
          source: "rust",
          status: localEvaluationStateControl.holdResults ? "evaluating" : "ready",
          rustEligible: true,
          isStale: false,
          error: null
        } : {})
      };
    }
  };
});

vi.mock("./VSCodeDrawingCanvas", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./VSCodeDrawingCanvas")>();
  const React = await import("react");
  type TestCanvasHandle = {
    clearPendingCanvasPointerIntent: () => void;
    clearEditorFocusReservation: () => void;
    finalizeCanvasInteraction: () => void;
    isReferencePickActive: () => boolean;
    fitDrawing: () => void;
    hasCurrentCanvasLayerViewFrame: (frame: import("./surfaceFeedbackProtocol").VscodeCanvasFrameIdentity) => boolean;
  };
  type TestCanvasProps = {
    evaluation: EvaluationResult;
    imageResources?: VscodeCanvasImageResources;
    canvasFocusRef: RefObject<HTMLDivElement | null>;
    onCanvasLayerViewFrameEligible: NonNullable<typeof drawingCanvasProps.onCanvasLayerViewFrameEligible>;
    postLayerViewUpdate: NonNullable<typeof drawingCanvasProps.postLayerViewUpdate>;
    postLayerDeclarationDefinition: NonNullable<typeof drawingCanvasProps.postLayerDeclarationDefinition>;
    postLayerBindingDefinition: NonNullable<typeof drawingCanvasProps.postLayerBindingDefinition>;
    postCanvasCommit: (operationId?: number, coordinatePointConversionRequestId?: number, sourceText?: string, graphAuthority?: { rootDocumentId: string; graphRevision: number }) => void;
    postCanonicalSourceText: (sourceText: string, operationId?: number, graphAuthority?: { rootDocumentId: string; graphRevision: number }) => void;
    postTrackedGeometryRelease: NonNullable<typeof drawingCanvasProps.postTrackedGeometryRelease>;
    canvasDragReleaseHostStatus: CanvasDragReleaseHostStatus | null;
    currentReferencePickAuthorityFor: VscodeReferencePickAuthorityFor;
    multiDocumentRuntimePresentation?: VscodeMultiDocumentCanvasRuntimePresentation | null;
    hostRootDocumentId: string | null;
    hostDocumentEpoch: number;
    awaitingHostGraph: boolean;
    canvasGridSettings?: CanvasGridSettings;
    onToggleCanvasGrid?: () => void;
    onConfigureCanvasGrid?: () => void;
    onToggleCanvasGridSnap?: () => void;
    postCoordinatePointCreationClick: (pointer: { x: number; y: number }) => void;
    evaluateReferencePickCandidate: (compiled: unknown) => Promise<EvaluationResult>;
    onFinishCoordinatePointCreation?: () => void;
    onProductionDrawCompleted?: (draw: { drawablePrimitiveCount: number; isCurrentDraw: boolean; isProjectedDraw: boolean }) => void;
    canvasReferenceCopyEvaluationRequestId?: number | null;
    canvasUpdateProgress?: { documentVersion: number; generation: number } | null;
    canvasUpdateTerminal?: "failed" | "unavailable" | null;
    compilerFailureMessage?: string | null;
    suppressUnverifiedGeometry?: boolean;
  };
  const MockCanvas = React.forwardRef<TestCanvasHandle, TestCanvasProps>(({
    imageResources,
    canvasFocusRef,
    postLayerViewUpdate,
    onCanvasLayerViewFrameEligible,
    postLayerBindingDefinition,
    postLayerDeclarationDefinition,
    postCanvasCommit,
    postCanonicalSourceText,
    postTrackedGeometryRelease,
    canvasDragReleaseHostStatus,
    currentReferencePickAuthorityFor,
    multiDocumentRuntimePresentation,
    hostRootDocumentId,
    hostDocumentEpoch,
    awaitingHostGraph,
    canvasGridSettings,
    onToggleCanvasGrid,
    onConfigureCanvasGrid,
    onToggleCanvasGridSnap,
    postCoordinatePointCreationClick,
    evaluateReferencePickCandidate,
    onFinishCoordinatePointCreation,
    onProductionDrawCompleted,
    canvasReferenceCopyEvaluationRequestId,
    canvasUpdateProgress,
    canvasUpdateTerminal,
    compilerFailureMessage,
    suppressUnverifiedGeometry,
    evaluation
  }, ref) => {
    React.useImperativeHandle(ref, () => ({
      clearPendingCanvasPointerIntent: () => undefined,
      clearEditorFocusReservation: () => undefined,
      finalizeCanvasInteraction: () => undefined,
      isReferencePickActive: () => false,
      fitDrawing: drawingCanvasProps.fitDrawingOperation,
      hasCurrentCanvasLayerViewFrame: frame => frame === drawingCanvasProps.currentLayerViewFrame,
      receiveCanvasReferenceCopy: drawingCanvasProps.receiveCanvasReferenceCopy
    }), []);
    drawingCanvasProps.imageResources = imageResources ?? {};
    drawingCanvasProps.onCanvasLayerViewFrameEligible = onCanvasLayerViewFrameEligible;
    drawingCanvasProps.postLayerViewUpdate = postLayerViewUpdate;
    drawingCanvasProps.postLayerBindingDefinition = postLayerBindingDefinition;
    drawingCanvasProps.postLayerDeclarationDefinition = postLayerDeclarationDefinition;
    drawingCanvasProps.postCanvasCommit = postCanvasCommit;
    drawingCanvasProps.postCanonicalSourceText = postCanonicalSourceText;
    drawingCanvasProps.postTrackedGeometryRelease = postTrackedGeometryRelease;
    drawingCanvasProps.canvasDragReleaseHostStatus = canvasDragReleaseHostStatus;
    drawingCanvasProps.currentReferencePickAuthorityFor = currentReferencePickAuthorityFor;
    drawingCanvasProps.multiDocumentRuntimePresentation = multiDocumentRuntimePresentation ?? null;
    drawingCanvasProps.hostRootDocumentId = hostRootDocumentId;
    drawingCanvasProps.hostDocumentEpoch = hostDocumentEpoch;
    drawingCanvasProps.awaitingHostGraph = awaitingHostGraph;
    drawingCanvasProps.canvasGridSettings = canvasGridSettings ?? null;
    drawingCanvasProps.onToggleCanvasGrid = onToggleCanvasGrid ?? null;
    drawingCanvasProps.onConfigureCanvasGrid = onConfigureCanvasGrid ?? null;
    drawingCanvasProps.onToggleCanvasGridSnap = onToggleCanvasGridSnap ?? null;
    drawingCanvasProps.postCoordinatePointCreationClick = postCoordinatePointCreationClick;
    drawingCanvasProps.evaluateReferencePickCandidate = evaluateReferencePickCandidate;
    drawingCanvasProps.onFinishCoordinatePointCreation = onFinishCoordinatePointCreation ?? null;
    drawingCanvasProps.onProductionDrawCompleted = onProductionDrawCompleted ?? null;
    drawingCanvasProps.canvasReferenceCopyEvaluationRequestId = canvasReferenceCopyEvaluationRequestId ?? null;
    drawingCanvasProps.canvasUpdateProgress = canvasUpdateProgress ?? null;
    drawingCanvasProps.canvasUpdateTerminal = canvasUpdateTerminal ?? null;
    drawingCanvasProps.compilerFailureMessage = compilerFailureMessage ?? null;
    drawingCanvasProps.suppressUnverifiedGeometry = suppressUnverifiedGeometry ?? false;
    drawingCanvasProps.presentedEvaluation = evaluation;
    return <div ref={canvasFocusRef} data-testid="canvas" tabIndex={-1} />;
  });
  return {
    VSCodeDrawingCanvas: React.forwardRef<import("./VSCodeDrawingCanvas").VSCodeDrawingCanvasHandle,
      React.ComponentProps<typeof actual.VSCodeDrawingCanvas>>((props, ref) =>
      dragReleaseIntegration.useRealCanvas
        ? React.createElement(actual.VSCodeDrawingCanvas, { ...props, ref, onProductionDrawCompleted: frame => {
          dragReleaseIntegration.draw(frame);
          props.onProductionDrawCompleted?.(frame);
        } })
        : React.createElement(MockCanvas, { ...props, ref } as unknown as TestCanvasProps & { ref: React.Ref<TestCanvasHandle> }))
  };
});

const nativeBenchmarkPort = vi.hoisted(() => ({
  get: undefined as ((runId: string) => NativeCanvasReleaseWebview | null) | undefined,
  close: undefined as ((runId: string) => void) | undefined,
  reset: undefined as ((operationId: number, documentVersion: number) => boolean) | undefined
}));

vi.mock("./VSCodeBenchmarkCaptureRunner", () => ({
  VSCodeBenchmarkCaptureRunner: (props: import("react").ComponentProps<
    typeof import("./VSCodeBenchmarkCaptureRunner").VSCodeBenchmarkCaptureRunner
  >) => {
    nativeBenchmarkPort.get = props.getNativeReleaseCapture;
    nativeBenchmarkPort.close = props.closeNativeReleaseCapture;
    nativeBenchmarkPort.reset = props.resetNativeReleaseFixture;
    return null;
  }
}));

vi.mock("./useVscodeMultiDocumentRuntimeEvaluation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./useVscodeMultiDocumentRuntimeEvaluation")>();
  return {
    useVscodeMultiDocumentRuntimeEvaluation: (snapshot: VscodeMultiDocumentCanvasRuntimeSnapshot | null,
      transport: Parameters<typeof actual.useVscodeMultiDocumentRuntimeEvaluation>[1]) => {
      const realState = actual.useVscodeMultiDocumentRuntimeEvaluation(
        dragReleaseIntegration.useRealCanvas ? snapshot : null, transport);
      const generation = dragReleaseIntegration.pointerEvaluationGeneration;
      const resumed = useMemo(() => generation > 0 && realState ? { ...realState } : realState, [generation, realState]);
      if (dragReleaseIntegration.useRealCanvas) return resumed;
      evaluationTransportCapture.multiDocument = transport;
      if (snapshot && !snapshot.staleForCurrent) {
        evaluationTransportCapture.multiDocumentSnapshot = snapshot;
        evaluationTransportCapture.currentGraphTransport = transport;
      }
      return {
        evaluation: drawingCanvasProps.evaluation,
        evaluationRevision: snapshot?.graphRevision ?? 0,
        evaluationRequestRevision: snapshot?.graphRevision ?? 0,
        mode: "rust",
        source: "rust",
        status: "ready",
        rustEligible: true,
        isStale: false,
        error: null
      };
    }
  };
});

const canvasHistoryReplyFor = (
  api: { postMessage: { mock: { calls: unknown[][] } } },
  status: "handed-off" | "refused" | "failed" = "handed-off"
) => {
  const request = api.postMessage.mock.calls.map(([value]) => value as
    { type: string; expectedDocumentVersion: number; requestId: number; direction: "undo" | "redo"; incarnationId: string }
  ).filter(value => value?.type === "canvasHistoryRequest").at(-1);
  if (!request) throw new Error("Expected a Canvas history handoff request");
  return { ...request, type: "canvasHistoryResult", status };
};

const sourceForSelectionChronology = (x: number) => dslTextForElements([
  { id: "a", name: "A", type: "freePoint", activity: "visible", x, y: 0 },
  { id: "b", name: "B", type: "freePoint", activity: "visible", x: x + 10, y: 0 }
]);

const identityChangingPointSourceForSelectionChronology = (target: "coordinate" | "between") => [
  "nui 1",
  "point A = coordinate(x: 0, y: 0)",
  "point C = coordinate(x: 20, y: 0)",
  target === "coordinate"
    ? "point B = coordinate(x: 10, y: 0)"
    : "point B = between(start: A, end: C, ratio: 0.5)"
].join("\n");

const h3Source = [
  "nui 1",
  "point Left = coordinate(x: -50, y: 0)",
  "point Right = coordinate(x: 50, y: 0)",
  "line Guide = segment(start: Left, end: Right)"
].join("\n");


const multiDocumentRuntimePublicationFor = (
  source: string,
  documentVersion: number,
  graphSourceRevision: number,
  runtimeRootSourceRevision: number,
  elements: CadElement[]
): VscodeMultiDocumentGraphPublication => ({
  type: "multiDocumentGraphPublication",
  documentVersion,
  status: "current",
  hostDocumentUri: "file:///workspace/root.nui",
  graph: {
    revision: 12,
    rootDocumentId: "file:///workspace/root.nui",
    rootSource: {
      kind: "root-current",
      documentId: "file:///workspace/root.nui",
      normalizedSource: source,
      sourceRevision: graphSourceRevision
    },
    valid: true,
    nodes: [],
    edges: [],
    dependencyFingerprints: [],
    diagnostics: []
  },
  canvasRuntime: {
    graphRevision: 12,
    rootDocumentId: "file:///workspace/root.nui",
    rootSourceRevision: runtimeRootSourceRevision,
    preparedRustEvaluation: {
      rustEligible: true,
      input: {
        elements,
        evaluationLimitIndex: elements.length
      }
    },


    modulePresentation: {
      instanceBaseGeometrySnapshots: [],
      layerSourceDocuments: [],
      origins: []
    }
  }
});

const issue1609LibrarySource = [
  "nui 1",
  "export record SeamSettings(width: number, cornerAngle: number)"
].join("\n");

const issue1609RootSourceFor = (testCase: "A" | "B" | "C" | "D" | "E" | "F") => {
  if (testCase === "A") return [
      "nui 1",
      'import "./record-settings-lib.nui" as lib',
      "const settings: lib::SeamSettings = lib::SeamSettings(width: 5, cornerAngle: 45)",
      "const seam_width: number = settings.width",
      "line Seam = segment(start: (0, 0), end: (seam_width, 0))",
      'text = label(text: "seam width = ${seam_width}", anchor: (0, 20), size: 6)'
    ].join("\n");
  if (testCase === "B") return [
      "nui 1",
      'import "./record-settings-lib.nui" as lib',
      "const seam_width: number = 5",
      "line Seam = segment(start: (0, 0), end: (seam_width, 0))",
      'text = label(text: "seam width = ${seam_width}", anchor: (0, 20), size: 6)'
    ].join("\n");
  if (testCase === "C") return [
      "nui 1",
      "record SeamSettings(width: number)",
      "const settings: SeamSettings = SeamSettings(width: 5)",
      "line Seam = segment(start: (0, 0), end: (settings.width, 0))",
      'text = label(text: "seam width = ${settings.width}", anchor: (0, 20), size: 6)'
    ].join("\n");
  if (testCase === "D") return [
      "nui 1",
      'import "./record-settings-lib.nui" as lib',
      "const settings: lib::SeamSettings = lib::SeamSettings(width: 5, cornerAngle: 45)",
      "const seam_width: number = settings.width",
      "line Control = segment(start: (0, 0), end: (50, 0))",
      'text = label(text: "control = 50", anchor: (0, 20), size: 6)'
    ].join("\n");
  if (testCase === "E") return [
      "nui 1",
      'import "./record-settings-lib.nui" as lib',
      "const settings: lib::SeamSettings = lib::SeamSettings(width: 5, cornerAngle: 45)",
      "line Control = segment(start: (0, 0), end: (50, 0))",
      'text = label(text: "control = 50", anchor: (0, 20), size: 6)'
    ].join("\n");
  return [
      "nui 1",
      'import "./record-settings-lib.nui" as lib',
      "const settings: lib::SeamSettings? = none",
      "line Control = segment(start: (0, 0), end: (50, 0))",
      'text = label(text: "control = 50", anchor: (0, 20), size: 6)'
    ].join("\n");
};

const issue1609HostPublicationFor = async (
  source: string,
  revisions: { documentVersion?: number; graphRevision?: number; sourceRevision?: number } = {}
) => {
  const rootDocumentUri = "file:///workspace/issue-1609-root.nui";
  const dependencyDocumentUri = "file:///workspace/record-settings-lib.nui";
  const rootDocumentId = documentIdFromHost(rootDocumentUri);
  const dependencyDocumentId = documentIdFromHost(dependencyDocumentUri);
  const sourceRevision = revisions.sourceRevision ?? 1;
  const graphRevision = revisions.graphRevision ?? 42;
  const documentVersion = revisions.documentVersion ?? 17;
  const root = {
    kind: "root-current" as const,
    documentId: rootDocumentId,
    normalizedSource: source,
    sourceRevision
  };
  const dependency = {
    kind: "dependency-saved" as const,
    documentId: dependencyDocumentId,
    savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:issue-1609-record-settings-lib"),
    normalizedSource: issue1609LibrarySource
  };
  const graph = await buildMultiDocumentImportGraph({
    root,
    declarationContributors: [moduleDeclarationContributor],
    loader: {
      async loadSavedDependency(importerDocumentId, relativePath) {
        return importerDocumentId === rootDocumentId && relativePath === "./record-settings-lib.nui"
          ? { status: "loaded" as const, snapshot: dependency }
          : { status: "failed" as const, reason: "missing" as const };
      }
    }
  });
  const semanticAnalysis = analyzeMultiDocumentModuleSemantics(graph);
  const moduleRuntimeContext = createModuleRuntimeContext(graph, semanticAnalysis);
  const rootNode = graph.nodes.get(rootDocumentId);
  if (!graph.valid || !semanticAnalysis.valid || !moduleRuntimeContext.valid || !rootNode) {
    throw new Error("Issue 1609 Host graph could not be compiled from the saved dependency");
  }
  const compiled = compileDslDocument(source, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext
  });
  const canvasRuntime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision }) ??
    projectVscodeMultiDocumentCanvasIdentity({ graph, compiled, graphRevision });
  if (!canvasRuntime) throw new Error("Issue 1609 Host did not publish a Canvas runtime");
  const publication: VscodeMultiDocumentGraphPublication = {
    type: "multiDocumentGraphPublication",
    documentVersion,
    status: "current",
    hostDocumentUri: String(rootDocumentId),
    graph: vscodeMultiDocumentGraphSnapshot(graph, graphRevision),
    canvasRuntime
  };
  return { compiled, canvasRuntime, documentVersion, graphRevision, publication, rootDocumentUri, sourceRevision };
};

const publishAllCurrentElementsAsPresented = () => {
  const elements = useCadDocumentStore.getState().elements;
  useCadUiStore.getState().setCanvasSelectionEligibility(
    elements,
    new Set(elements.map((element) => element.id))
  );
};

const establishPendingCoordinateOffsetHistoryRestore = async (api: VscodeWebviewApi) => {
  const oldSource = identityChangingPointSourceForSelectionChronology("coordinate");
  const newSource = identityChangingPointSourceForSelectionChronology("between");
  render(<VSCodeAppForTest api={api} />);

  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", {
      data: { type: "replaceTextDocument", sourceText: oldSource, documentVersion: 1 }
    }));
    publishAllCurrentElementsAsPresented();
  });
  const oldB = useCadDocumentStore.getState().elements.find((element) => element.name === "B")!;
  selectElement(oldB.id, "replace", true);
  useCadDocumentStore.getState().commitText(newSource, "command");
  publishAllCurrentElementsAsPresented();
  const newB = useCadDocumentStore.getState().elements.find((element) => element.name === "B")!;
  expect(newB.id).not.toBe(oldB.id);
  replaceCanvasSelection([newB.id], newB.id, false);
  drawingCanvasProps.postCanvasCommit!(315);

  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", {
      data: { type: "canvasCommitResult", operationId: 315, status: "accepted", documentVersion: 2 }
    }));
    window.dispatchEvent(new MessageEvent("message", {
      data: { type: "commitText", sourceText: newSource, documentVersion: 2, reason: "edit" }
    }));
  });
  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", {
      data: { type: "canvasCommand", commandId: "undo" }
    }));
    window.dispatchEvent(new MessageEvent("message", {
      data: { type: "commitText", sourceText: oldSource, documentVersion: 3, reason: "undo" }
    }));
  });
  expect(useCadUiStore.getState().canvasSelectionEligibleElementIds).toBeNull();
  expect(useCadUiStore.getState().selectedElementId).toBeNull();
  return { oldSource, newSource, oldB, newB };
};

const revealMaterializationFor = (
  instanceId: string,
  sourceStatementIndex: number
): VscodeMultiDocumentRevealMaterialization => ({
  executionStatements: [{
    statement: {} as never,
    sourceStatementId: "imported-instance",
    sourceStatementIndex,
    runtimeElementId: instanceId,
    type: "moduleInstance",
    sourceBlockChild: false,
    executionUnitStatementIndex: sourceStatementIndex,
    instancePath: ["imported-instance"]
  }],
  sourceExecutionUnits: [],
  elementIdBySourceStatementIndex: [],
  sourceExecutionPositionByRuntimeElementId: [],
  originByRuntimeElementId: [],
  runtimeIdentityByElementId: [],
  instanceBaseGeometrySnapshots: [],
  evaluationLimitIndex: 2
});

const observedOrdinaryDefinitionRequest = (
  api: { postMessage: { mock: { calls: readonly (readonly unknown[])[] } } }, requestId: number
) => {
  const publication = api.postMessage.mock.calls.map(([message]) => message as {
    type?: string;
    snapshot?: { selectedElementIds: readonly string[]; nativeSelection?: { generation: number; count: number } } | null;
  }).reverse().find(message => message.type === "canvasObservationPublication");
  const snapshot = publication?.snapshot;
  if (!snapshot?.nativeSelection || snapshot.nativeSelection.count !== 1 || snapshot.selectedElementIds.length !== 1) {
    throw new Error("Expected exact single Canvas observation before requesting a definition");
  }
  return { type: "canvasSourceDefinitionRequest", requestId,
    selectionGeneration: snapshot.nativeSelection.generation, selectedRuntimeElementId: snapshot.selectedElementIds[0] };
};

const observedSnapshotSelection = (
  api: { postMessage: { mock: { calls: readonly (readonly unknown[])[] } } }
) => {
  const messages = api.postMessage.mock.calls.map(([message]) => message as {
    type?: string;
    incarnationId?: string;
    snapshot?: {
      nativeSelection?: { generation: number };
      compiledDocumentRevision: number;
      evaluationRequestRevision: number;
    } | null;
  }).reverse();
  const snapshot = messages.find(message => message.type === "canvasObservationPublication" && message.snapshot)?.snapshot;
  const incarnationId = messages.find(message => message.type === "webviewReady")?.incarnationId;
  if (!snapshot?.nativeSelection || !incarnationId) throw new Error("Expected a Canvas selection observation");
  return {
    incarnationId,
    generation: snapshot.nativeSelection.generation,
    compiledDocumentRevision: snapshot.compiledDocumentRevision,
    evaluationRequestRevision: snapshot.evaluationRequestRevision
  };
};

describe("VSCodeApp Canvas history coordinator", () => {
  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    localEvaluationStateControl.enabled = false;
    evaluationStateControl.isCurrent = true;
    drawingCanvasProps.evaluation = { computedGeometry: new Map(), errors: [], warnings: [] } as EvaluationResult;
    drawingCanvasProps.presentedEvaluation = { computedGeometry: new Map(), errors: [], warnings: [] } as EvaluationResult;
    drawingCanvasProps.postCanvasCommit = null;
    drawingCanvasProps.postCanonicalSourceText = null;
    drawingCanvasProps.currentReferencePickAuthorityFor = null;
    drawingCanvasProps.multiDocumentRuntimePresentation = null;
    drawingCanvasProps.canvasGridSettings = null;
    drawingCanvasProps.onToggleCanvasGrid = null;
    drawingCanvasProps.onConfigureCanvasGrid = null;
    drawingCanvasProps.onToggleCanvasGridSnap = null;
    drawingCanvasProps.onFinishCoordinatePointCreation = null;
    drawingCanvasProps.onProductionDrawCompleted = null;
    drawingCanvasProps.canvasUpdateProgress = null;
    drawingCanvasProps.canvasUpdateTerminal = null;
    drawingCanvasProps.evaluateReferencePickCandidate = null;
    drawingCanvasProps.fitDrawingOperation.mockReset();
    drawingCanvasProps.evaluation = { computedGeometry: new Map(), errors: [], warnings: [] };
    evaluationStateControl.isCurrent = true;
    evaluationRevisionCapture.revisions = [];
    evaluationTransportCapture.local = null;
    evaluationTransportCapture.localElements = [];
    evaluationTransportCapture.localActive = true;
    evaluationTransportCapture.multiDocument = null;
    evaluationTransportCapture.multiDocumentSnapshot = null;
    evaluationTransportCapture.currentGraphTransport = null;
  });

  afterEach(() => vi.restoreAllMocks());

  it("starts the Canvas without evaluating or presenting geometry before Host Source delivery", () => {
    const api = { postMessage: vi.fn() };

    render(<VSCodeAppForTest api={api} />);

    expect.soft(useCadDocumentStore.getState().elements).toHaveLength(0);
    expect.soft(evaluationTransportCapture.localElements).toHaveLength(0);
    expect.soft(evaluationTransportCapture.localActive).toBe(false);
    expect.soft(drawingCanvasProps.suppressUnverifiedGeometry).toBe(true);
    expect.soft(api.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "rustEvaluationRequest" }));
    expect.soft(useCadUiStore.getState().canvasSelectionEligibleElementIds).toBeNull();
    expect.soft(useCadUiStore.getState().selectedElementIds).toEqual([]);
  });

  it("presents only the applied Host Source geometry after delayed evaluation completion", async () => {
    const api = { postMessage: vi.fn() };
    const sourceText = [
      "nui 1",
      "point HostA = coordinate(x: 123, y: -45)",
      "point HostB = coordinate(x: 234, y: -67)"
    ].join("\n");
    const view = render(<VSCodeAppForTest api={api} />);

    expect(drawingCanvasProps.presentedEvaluation.computedGeometry.size).toBe(0);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "replaceTextDocument",
          sourceText,
          documentVersion: 1,
          hostDocumentUri: "file:///workspace/issue-1829-a1.nui"
        }
      }));
    });

    const sourceElements = useCadDocumentStore.getState().elements;
    expect(sourceElements.map((element) => element.name)).toEqual(["HostA", "HostB"]);
    expect(evaluationTransportCapture.localElements).toEqual(sourceElements);
    expect(evaluationTransportCapture.localActive).toBe(true);
    expect(drawingCanvasProps.suppressUnverifiedGeometry).toBe(false);
    expect(drawingCanvasProps.presentedEvaluation.computedGeometry.size).toBe(0);
    expect(api.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "rustEvaluationRequest" }));

    const resolvedEvaluation: EvaluationResult = {
      computedGeometry: new Map(sourceElements.map((element) => [element.id, {
        kind: "point",
        elementId: element.id,
        name: element.name,
        x: element.name === "HostA" ? 123 : 234,
        y: element.name === "HostA" ? -45 : -67
      }])) as EvaluationResult["computedGeometry"],
      errors: [],
      warnings: []
    };
    drawingCanvasProps.evaluation = resolvedEvaluation;
    view.rerender(<VSCodeAppForTest api={api} />);

    expect([...drawingCanvasProps.presentedEvaluation.computedGeometry.values()]).toEqual([
      expect.objectContaining({ name: "HostA", x: 123, y: -45 }),
      expect.objectContaining({ name: "HostB", x: 234, y: -67 })
    ]);
    expect(drawingCanvasProps.presentedEvaluation.errors).toEqual([]);
  });

  it("distinguishes an internal empty startup state from an applied empty Host Source", async () => {
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    expect(evaluationTransportCapture.localActive).toBe(false);
    expect(drawingCanvasProps.suppressUnverifiedGeometry).toBe(true);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: "nui 1", documentVersion: 1 }
      }));
    });

    expect(useCadDocumentStore.getState().elements).toEqual([]);
    expect(useCadDocumentStore.getState().diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
    expect(evaluationTransportCapture.localActive).toBe(true);
    expect(drawingCanvasProps.suppressUnverifiedGeometry).toBe(false);
  });

  it("contains cold-open and incremental compiler exceptions and recovers the current Canvas revision", async () => {
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    const incarnationId = (api.postMessage.mock.calls.find(([message]) => message.type === "webviewReady")?.[0] as { incarnationId: string }).incarnationId;
    const uri = "file:///workspace/canvas-compiler-failure.nui";
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const sourceStore = useCadDocumentStore.getState();
    const replaceSpy = vi.spyOn(sourceStore, "replaceTextDocument").mockImplementation(() => {
      throw new Error("injected cold-open compiler exception");
    });
    const publish = async (message: unknown) => {
      await act(async () => { window.dispatchEvent(new MessageEvent("message", { data: message })); });
    };

    await publish({ type: "replaceTextDocument", sourceText: source, documentVersion: 1, hostDocumentUri: uri });
    replaceSpy.mockRestore();
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "surfaceCompilerFailure",
      surface: "canvas",
      documentUri: uri,
      documentVersion: 1,
      message: "Unexpected internal compiler failure: injected cold-open compiler exception"
    }));
    expect(api.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 }));
    expect(drawingCanvasProps.canvasUpdateTerminal).toBe("unavailable");
    expect(drawingCanvasProps.compilerFailureMessage).toContain("injected cold-open compiler exception");
    expect(drawingCanvasProps.suppressUnverifiedGeometry).toBe(true);

    await publish({ type: "replaceTextDocument", sourceText: source, documentVersion: 2, hostDocumentUri: uri });
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "webviewAuthoritativeDocumentReady", documentVersion: 2, incarnationId: expect.any(String) }));
    expect(drawingCanvasProps.canvasUpdateTerminal).toBeNull();
    expect(drawingCanvasProps.suppressUnverifiedGeometry).toBe(false);

    const commitSpy = vi.spyOn(useCadDocumentStore.getState(), "commitText").mockImplementation(() => {
      throw new Error("injected incremental compiler exception");
    });
    await publish({
      type: "commitText",
      sourceText: `${source}\n// failed revision`,
      documentVersion: 3,
      hostDocumentUri: uri,
      reason: "edit"
    });
    commitSpy.mockRestore();
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "surfaceCompilerFailure",
      surface: "canvas",
      documentUri: uri,
      documentVersion: 3,
      message: "Unexpected internal compiler failure: injected incremental compiler exception"
    }));
    expect(api.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "webviewAuthoritativeDocumentReady", documentVersion: 3 }));
    expect(drawingCanvasProps.canvasUpdateTerminal).toBe("unavailable");

    await publish({
      type: "commitText",
      sourceText: `${source}\n// recovered revision`,
      documentVersion: 4,
      hostDocumentUri: uri,
      reason: "edit"
    });
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "webviewAuthoritativeDocumentReady", documentVersion: 4, incarnationId: expect.any(String) }));
    await publish({
      type: "surfaceCompilerFailure",
      incarnationId: "retired-canvas-incarnation",
      surface: "canvas",
      documentUri: uri,
      documentVersion: 4,
      message: "stale earlier failure"
    });
    expect(drawingCanvasProps.compilerFailureMessage).toBeNull();
    expect(drawingCanvasProps.suppressUnverifiedGeometry).toBe(false);
    await publish({
      type: "surfaceCompilerFailure",
      incarnationId,
      surface: "canvas",
      documentUri: uri,
      documentVersion: 4,
      message: "current incarnation failure"
    });
    expect(drawingCanvasProps.compilerFailureMessage).toBe("current incarnation failure");
  });

  it("accepts the latest Host Canvas update progress and ignores stale generations", async () => {
    render(<VSCodeAppForTest api={{ postMessage: vi.fn() }} />);
    const publish = async (message: unknown) => {
      await act(async () => { window.dispatchEvent(new MessageEvent("message", { data: message })); });
    };

    await publish({ type: "canvasUpdateProgress", documentVersion: 4, generation: 7 });
    expect(drawingCanvasProps.canvasUpdateProgress).toEqual({ documentVersion: 4, generation: 7 });

    await publish({ type: "canvasUpdateProgress", documentVersion: 5, generation: 6 });
    await publish({ type: "canvasUpdateProgress", documentVersion: 3, generation: 7 });
    expect(drawingCanvasProps.canvasUpdateProgress).toEqual({ documentVersion: 4, generation: 7 });

    await publish({ type: "canvasUpdateProgress", documentVersion: 5, generation: 8 });
    expect(drawingCanvasProps.canvasUpdateProgress).toEqual({ documentVersion: 5, generation: 8 });
  });

  it("delivers host image resources to Canvas with their accepted source revision", async () => {
    render(<VSCodeAppForTest api={{ postMessage: vi.fn() }} />);
    const sourceText = 'nui 1\nimage Ref = image(source: "a.png", origin: (0, 0))';
    const publish = async (data: unknown) => {
      await act(async () => { window.dispatchEvent(new MessageEvent("message", { data })); });
    };
    const first = { "a.png": "https://resource/first/a.png" };
    await publish({ type: "replaceTextDocument", documentVersion: 1, sourceText, imageResources: first });
    expect(drawingCanvasProps.imageResources).toEqual(first);
    const next = { "a.png": "https://resource/next/a.png" };
    await publish({ type: "commitText", documentVersion: 3, sourceText: sourceText + "\n// edit", reason: "edit", imageResources: next });
    await publish({ type: "commitText", documentVersion: 2, sourceText, reason: "edit", imageResources: first });
    expect(drawingCanvasProps.imageResources).toEqual(next);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText + "\n// edit");
    const revision = useCadDocumentStore.getState().sourceRevision;
    const resolved = { "a.png": "https://resource/evaluated/a.png" };
    await publish({ type: "replaceTextDocument", documentVersion: 3, sourceText: sourceText + "\n// edit", imageResources: resolved });
    expect(drawingCanvasProps.imageResources).toEqual(resolved);
    expect(useCadDocumentStore.getState().sourceRevision).toBe(revision);
    await publish({ type: "replaceTextDocument", documentVersion: 4, sourceText: "nui 1" });
    expect(drawingCanvasProps.imageResources).toEqual({});
  });

  it("#3227 applies image-only publications to the exact source without replacing it", async () => {
    const root = "file:///workspace/image.nui";
    const source = 'nui 1\nimage Ref = image(source: "a.png", origin: (0, 0))';
    const nextSource = source + "\n// changed";
    const first = { "a.png": "https://resource/first/a.png" };
    const resolved = { "a.png": "https://resource/evaluated/a.png" };
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    const publish = async (data: unknown) => {
      await act(async () => { window.dispatchEvent(new MessageEvent("message", { data })); });
    };
    await publish({ type: "replaceTextDocument", hostDocumentUri: root, documentVersion: 1, sourceText: source, imageResources: first });
    const before = useCadDocumentStore.getState();
    const message = { type: "canvasImageResources", hostDocumentUri: root, documentVersion: 2, sourceText: nextSource, imageResources: resolved };
    api.postMessage.mockClear();
    await publish(message);
    expect(drawingCanvasProps.imageResources).toEqual(first);
    expect(useCadDocumentStore.getState().sourceRevision).toBe(before.sourceRevision);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(api.postMessage.mock.calls.some(([item]) => item.type === "webviewAuthoritativeDocumentReady")).toBe(false);
    await publish({ type: "commitText", hostDocumentUri: root, documentVersion: 2, sourceText: nextSource, reason: "edit", imageResources: first });
    expect(drawingCanvasProps.imageResources).toEqual(resolved);
    const committed = useCadDocumentStore.getState();
    await publish({ ...message, hostDocumentUri: "file:///workspace/other.nui", imageResources: {} });
    await publish({ ...message, documentVersion: 1, sourceText: source, imageResources: {} });
    await publish({ ...message, sourceText: source, imageResources: {} });
    expect(drawingCanvasProps.imageResources).toEqual(resolved);
    await publish({ type: "replaceTextDocument", hostDocumentUri: root, documentVersion: 2, sourceText: nextSource, imageResources: first });
    expect(drawingCanvasProps.imageResources).toEqual(resolved);
    expect(useCadDocumentStore.getState().sourceRevision).toBe(committed.sourceRevision);
    expect(useCadDocumentStore.getState().past).toBe(committed.past);
    await publish({ type: "commitText", hostDocumentUri: root, documentVersion: 3, sourceText: "nui 1", reason: "edit" });
    expect(drawingCanvasProps.imageResources).toEqual({});
  });

  it("wires the host capture config to production draw observation and reports graphless paints", async () => {
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    const sourceText = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText, documentVersion: 1 }
      }));
    });
    const config: CanvasOpenPanelConfig = {
      runId: "run-1",
      openId: "open-1",
      documentToken: "document-1",
      mode: "cold",
      phase: "measured",
      sampleIndex: 0,
      expectedDocumentVersion: 1,
      fixture: {
        id: "single-root",
        hash: `sha256:${"a".repeat(64)}`,
        rootSourceSha256: "b".repeat(64),
        kind: "single-root",
        expectedDependencyCount: 0,
        minimumRuntimeElementCount: 1,
        minimumComputedGeometryCount: 1,
        minimumDrawablePrimitiveCount: 1
      }
    };
    api.postMessage.mockClear();
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasOpenCaptureConfig", config }
      }));
    });

    drawingCanvasProps.onProductionDrawCompleted?.({
      drawablePrimitiveCount: 10,
      isCurrentDraw: true,
      isProjectedDraw: false
    });

    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasOpenFrameStatus",
      runId: "run-1",
      openId: "open-1",
      documentToken: "document-1",
      reason: "graphless"
    }));
    expect(api.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasOpenFrameAcknowledgement" }));
  });

  it("keeps the phase-aware Rust transport stable when only authoritative snapshot identity changes", async () => {
    const captureConfigRef = { current: {} as CanvasOpenPanelConfig | null };
    const identityRef = { current: { documentVersion: 1, sourceRevision: 10, graphRevision: 20 } };
    const observedIdentities: Array<typeof identityRef.current> = [];
    const observeRequest = vi.fn(() => observedIdentities.push(identityRef.current));
    const automaticTransport = vi.fn(async () => ({}));
    const immediateTransport = vi.fn(async () => ({}));
    const evaluationEffect = vi.fn();
    const initialTransport = automaticTransport as unknown as Parameters<typeof useCanvasOpenPhaseAwareRustTransport>[0];
    const { result, rerender } = renderHook(({
      selectedTransport
    }: { selectedTransport: typeof initialTransport }) => {
      const transport = useCanvasOpenPhaseAwareRustTransport(
        selectedTransport,
        captureConfigRef,
        observeRequest
      );
      useEffect(() => {
        evaluationEffect();
        void transport({ elements: [] }).catch(() => undefined);
      }, [transport]);
      return transport;
    }, { initialProps: { selectedTransport: initialTransport } });

    const firstWrapper = result.current;
    expect(evaluationEffect).toHaveBeenCalledTimes(1);
    expect(automaticTransport).toHaveBeenCalledTimes(1);
    identityRef.current = { documentVersion: 2, sourceRevision: 11, graphRevision: 21 };
    rerender({ selectedTransport: initialTransport });
    expect(result.current).toBe(firstWrapper);
    expect(evaluationEffect).toHaveBeenCalledTimes(1);
    expect(automaticTransport).toHaveBeenCalledTimes(1);

    await act(async () => { await result.current({ elements: [] }); });
    expect(automaticTransport).toHaveBeenCalledTimes(2);
    expect(observeRequest).toHaveBeenCalledTimes(2);
    expect(observedIdentities).toEqual([
      { documentVersion: 1, sourceRevision: 10, graphRevision: 20 },
      { documentVersion: 2, sourceRevision: 11, graphRevision: 21 }
    ]);

    const switchedTransport = immediateTransport as unknown as typeof initialTransport;
    rerender({ selectedTransport: switchedTransport });
    expect(result.current).not.toBe(firstWrapper);
    expect(evaluationEffect).toHaveBeenCalledTimes(2);
    expect(immediateTransport).toHaveBeenCalledTimes(1);
  });

  it("keeps both evaluation transport identities stable across authoritative Host Source snapshots", async () => {
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    const sourceText = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText, documentVersion: 1, hostDocumentUri: "file:///workspace/root.nui" }
      }));
    });
    const localTransport = evaluationTransportCapture.local;
    const graphTransport = evaluationTransportCapture.multiDocument;
    expect(localTransport).toBeTypeOf("function");
    expect(graphTransport).toBeTypeOf("function");

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: `${sourceText}\n// next`, documentVersion: 2, reason: "edit" }
      }));
    });

    expect(evaluationTransportCapture.local).toBe(localTransport);
    expect(evaluationTransportCapture.multiDocument).toBe(graphTransport);
    expect(api.postMessage.mock.calls.filter(([message]) => message.type === "rustEvaluationRequest")).toEqual([]);
  });

  it("#1761 routes copy only to the Canvas and exposes the exact normal Rust request", async () => {
    const source = sourceForSelectionChronology(0);
    const hostDocumentUri = "file:///workspace/root.nui";
    const postMessage = vi.fn();
    const api = { postMessage };
    const publish = (message: unknown) => act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: message }));
    });
    const app = render(<VSCodeAppForTest api={api} />);
    await publish({ type: "replaceTextDocument", sourceText: source, documentVersion: 7, hostDocumentUri });
    await publish(multiDocumentRuntimePublicationFor(source, 7, 37, 37, useCadDocumentStore.getState().elements));
    expect(drawingCanvasProps.canvasReferenceCopyEvaluationRequestId).toBeNull();
    const snapshot = evaluationTransportCapture.multiDocumentSnapshot;
    if (!snapshot) throw new Error("Missing current graph runtime");
    const input = snapshot.preparedRustEvaluation.input;
    const transport = evaluationTransportCapture.currentGraphTransport as (prepared: typeof input) => Promise<unknown>;
    let rustResult: Promise<unknown>;
    act(() => { rustResult = transport(input); });
    const request = await vi.waitFor(() => {
      const sent = postMessage.mock.calls.map(([message]) => message).find(message => message.type === "rustEvaluationRequest");
      expect(sent).toMatchObject({
        type: "rustEvaluationRequest",
        canvasGraphIdentity: { hostDocumentUri, documentVersion: 7, graphRevision: 12, sourceRevision: 37 }
      });
      return sent;
    });
    await publish({ type: "rustEvaluationResponse", id: request.id, payload: {} });
    await rustResult!;
    app.rerender(<VSCodeAppForTest api={api} />);
    expect(drawingCanvasProps.canvasReferenceCopyEvaluationRequestId).toBe(request.id);
    const open = { type: "canvasReferenceCopyOpen", requestId: 3, generation: 6 };
    await publish(open);
    expect(drawingCanvasProps.receiveCanvasReferenceCopy).toHaveBeenLastCalledWith(open);
    expect(postMessage.mock.calls.filter(([message]) => message.type === "rustEvaluationRequest")).toHaveLength(1);
    await publish({ type: "commitText", sourceText: source + "\n// new Source", documentVersion: 8, reason: "edit" });
    expect(drawingCanvasProps.canvasReferenceCopyEvaluationRequestId).toBeNull();
  });

  it("carries current Source, graph, Rust, production draw, and rAF phases through the frame acknowledgement", async () => {
    const api = { postMessage: vi.fn() };
    localEvaluationStateControl.enabled = true;
    render(<VSCodeAppForTest api={api} />);
    const sourceText = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const hostDocumentUri = "file:///workspace/root.nui";
    const config: CanvasOpenPanelConfig = {
      runId: "phase-run",
      openId: "phase-open",
      documentToken: "phase-document",
      mode: "cold",
      phase: "measured",
      sampleIndex: 0,
      expectedDocumentVersion: 7,
      fixture: {
        id: "single-root",
        hash: `sha256:${"e".repeat(64)}`,
        rootSourceSha256: "f".repeat(64),
        kind: "single-root",
        expectedDependencyCount: 0,
        minimumRuntimeElementCount: 1,
        minimumComputedGeometryCount: 1,
        minimumDrawablePrimitiveCount: 1
      }
    };
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: "canvasOpenCaptureConfig", config } }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText, documentVersion: 7, hostDocumentUri }
      }));
    });
    const sourceRevision = useCadDocumentStore.getState().sourceRevision;
    const elements = useCadDocumentStore.getState().elements;
    drawingCanvasProps.evaluation = completeGraphSnapshotEvaluationFor(elements);
    const graphPublication = {
      ...multiDocumentRuntimePublicationFor(sourceText, 7, sourceRevision, sourceRevision, elements),
      canvasRuntime: undefined
    } as VscodeMultiDocumentGraphPublication;
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: graphPublication }));
    });
    let rustRequest: unknown;
    await act(async () => {
      const transport = evaluationTransportCapture.local as ((input: { elements: CadElement[] }) => Promise<unknown>) | null;
      if (!transport) throw new Error("local Rust transport was not registered");
      const evaluationPromise = transport({ elements });
      void evaluationPromise.catch(() => undefined);
      rustRequest = api.postMessage.mock.calls.find(([message]) => (message as { type?: string }).type === "rustEvaluationRequest")?.[0];
    });
    expect(rustRequest).toMatchObject({ type: "rustEvaluationRequest", id: expect.any(Number) });
    const requestId = (rustRequest as { id: number }).id;
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "rustEvaluationResponse", id: requestId, payload: {} }
      }));
    });
    const canvas = screen.getByTestId("canvas");
    Object.defineProperty(canvas, "clientWidth", { configurable: true, value: 800 });
    Object.defineProperty(canvas, "clientHeight", { configurable: true, value: 600 });
    const drawingSurface = document.createElement("canvas");
    drawingSurface.width = 800;
    drawingSurface.height = 600;
    canvas.append(drawingSurface);
    await act(async () => {
      drawingCanvasProps.onProductionDrawCompleted?.({
        drawablePrimitiveCount: 1,
        isCurrentDraw: true,
        isProjectedDraw: false
      });
    });
    await waitFor(() => expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasOpenFrameAcknowledgement",
      acknowledgement: expect.objectContaining({
        runId: config.runId,
        openId: config.openId,
        documentVersion: 7,
        sourceRevision,
        graphRevision: 12,
        rustEvaluationRequestId: requestId
      })
    })));
    const acknowledgementMessage = api.postMessage.mock.calls
      .map(([message]) => message as { type?: string; acknowledgement?: { phaseEvidence?: { events?: readonly Record<string, unknown>[] } } })
      .find((message) => message.type === "canvasOpenFrameAcknowledgement");
    const phaseEvents = acknowledgementMessage?.acknowledgement?.phaseEvidence?.events ?? [];
    const eventNames = phaseEvents.map((event) => event.name);
    expect(eventNames).toEqual(expect.arrayContaining([
      "captureConfigReceived",
      "authoritativeSourceReceived",
      "sourceReplacementCompleted",
      "documentReadyAcknowledgementDispatched",
      "graphPublicationReceived",
      "graphPublicationAccepted",
      "rustRequestEnqueued",
      "rustRequestSent",
      "rustResponseReceived",
      "currentRustEvaluationReady",
      "productionDrawCompleted",
      "rafAcknowledgementBoundary"
    ]));
    expect(phaseEvents.find((event) => event.name === "rustRequestEnqueued")).toMatchObject({
      runId: config.runId,
      openId: config.openId,
      documentToken: config.documentToken,
      documentVersion: 7,
      sourceRevision,
      graphRevision: 12,
      rustEvaluationRequestId: requestId
    });
  });

  it("uses shared Canvas grid defaults and applies received configuration without source mutation", async () => {
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    expect(drawingCanvasProps.canvasGridSettings).toEqual({ enabled: true, spacingMm: 10, majorEvery: 5, snapEnabled: false });
    const sourceBefore = useCadDocumentStore.getState().sourceText;

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasGridConfiguration",
          settings: { enabled: false, spacingMm: 2.5, majorEvery: 1, snapEnabled: true }
        }
      }));
    });

    expect(drawingCanvasProps.canvasGridSettings).toEqual({ enabled: false, spacingMm: 2.5, majorEvery: 1, snapEnabled: true });
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceBefore);
  });

  it("#2310 never sends retired source visibility binding witness", async () => {
    const api = { postMessage: vi.fn(), getState: () => undefined, setState: vi.fn() };
    const mounted = render(<VSCodeAppForTest api={api} />);
    const sourceText = "nui 1\r\nconst Show: boolean = true\r\nlayer Guide\r\n";
    const normalizedSource = sourceText.replace(/\r\n/g, "\n");
    const documentUri = "file:///layer-definition.nui";
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: {
        type: "replaceTextDocument", sourceText, documentVersion: 4, hostDocumentUri: documentUri
      } }));
    });
    const state = useCadDocumentStore.getState();
    const revision = state.doc.spans.sourceMap.sourceRevision;
    const witness = { kind: "declaration" as const, from: normalizedSource.indexOf("Guide"),
      to: normalizedSource.indexOf("Guide") + 5, terminalOffset: normalizedSource.indexOf("Show:") };
    const post = drawingCanvasProps.postLayerBindingDefinition!;
    const requests = () => api.postMessage.mock.calls.map(([entry]) => entry)
      .filter(entry => entry.type === "canvasLayerBindingDefinition");
    post("canvas-group", revision, undefined, witness);
    expect(requests()).toEqual([]);
    post("canvas-group", revision, 123, witness);
    try {
      act(() => useCadDocumentStore.setState({ sourceText: state.sourceText + " " }));
      post("canvas-group", revision, undefined, witness);
      expect(requests()).toHaveLength(0);
    } finally {
      act(() => useCadDocumentStore.setState({ sourceText: state.sourceText }));
      mounted.unmount();
    }
  });

  it("#2636 sends a declaration request only for the current acknowledged Source", async () => {
    const api = { postMessage: vi.fn(), getState: () => undefined, setState: vi.fn() };
    const mounted = render(<VSCodeAppForTest api={api} />);
    const sourceText = "nui 1\r\nlayer Seam\r\n";
    const documentUri = "file:///layer-definition.nui";
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: {
        type: "replaceTextDocument", sourceText, documentVersion: 4, hostDocumentUri: documentUri
      } }));
    });
    const state = useCadDocumentStore.getState();
    const revision = state.doc.spans.sourceMap.sourceRevision;
    const selection = { kind: "group" as const, name: "Seam" };
    const post = drawingCanvasProps.postLayerDeclarationDefinition!;
    const requests = () => api.postMessage.mock.calls.map(([entry]) => entry)
      .filter(entry => entry.type === "canvasLayerDeclarationDefinition");
    post(selection, revision + 1);
    post(selection, revision, 123);
    post(selection, revision);
    expect(requests()).toEqual([{ type: "canvasLayerDeclarationDefinition", documentUri, documentVersion: 4,
      sourceRevision: revision, graphRevision: undefined, normalizedSource: sourceText.replace(/\r\n/g, "\n"), selection }]);
    try {
      act(() => useCadDocumentStore.setState({ sourceText: state.sourceText + " " }));
      post(selection, revision);
      expect(requests()).toHaveLength(1);
    } finally {
      act(() => useCadDocumentStore.setState({ sourceText: state.sourceText }));
      mounted.unmount();
    }
  });

  it("#2766 applies only a current accepted Layer frame and waits for its Host acknowledgement", async () => {
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(true);
    const runtime = fixture.runtimePresentation;
    const api = { postMessage: vi.fn() };
    const mounted = render(<VSCodeAppForTest api={api} />);
    const send = (data: unknown) => act(() => window.dispatchEvent(new MessageEvent("message", { data })));
    const ready = api.postMessage.mock.calls.map(([message]) => message).find(item => item.type === "webviewReady");
    const { documentVersion } = fixture.publication;
    const { rootSourceRevision: sourceRevision, graphRevision, rootDocumentId: hostDocumentUri } = runtime;
    const frame = { documentVersion, updateGeneration: 1, sourceRevision, evaluationRevision: graphRevision,
      evaluationRequestRevision: 1, graphIdentity: { hostDocumentUri, sourceRevision, graphRevision } };
    const receipt = { type: "canvasLayerViewRestore", hostDocumentUri, incarnationId: ready.incarnationId, frame, overlays: [] };
    const change = { rowId: "source-layer:builtin:default", sourceVisible: true, visible: false };
    const overlays = new Map([[change.rowId, change]]);
    try {
      send({ type: "replaceTextDocument", sourceText: fixture.source, documentVersion, hostDocumentUri });
      send({ ...receipt, overlays: [change] }); // same Source is not a matching renderer/Graph proof.
      expect(useCadUiStore.getState().canvasLayerViewOverrides.size).toBe(0);
      send(fixture.publication);
      expect(drawingCanvasProps.multiDocumentRuntimePresentation?.sourceEditing?.sourceText).toBe(fixture.source);
      const post = drawingCanvasProps.postLayerViewUpdate!;
      const messages = () => api.postMessage.mock.calls.map(([message]) => message)
        .filter(message => message.type === "canvasLayerViewUpdate");
      post(overlays, sourceRevision, graphRevision);
      expect(messages()).toEqual([]);
      drawingCanvasProps.currentLayerViewFrame = frame;
      drawingCanvasProps.onCanvasLayerViewFrameEligible!(frame, true);
      send(receipt);
      post(overlays, sourceRevision, graphRevision - 1);
      post(overlays, sourceRevision - 1, graphRevision);
      expect(messages()).toEqual([]);
      post(overlays, sourceRevision, graphRevision);
      expect(messages()).toEqual([{
        type: "canvasLayerViewUpdate", hostDocumentUri, frame, incarnationId: ready.incarnationId, requestId: 1,
        changes: [{ rowId: change.rowId, visible: false }]
      }]);
      expect(useCadUiStore.getState().canvasLayerViewOverrides.size).toBe(0);
      send({ ...receipt, requestId: 1, overlays: [change] });
      expect(useCadUiStore.getState().canvasLayerViewOverrides).toEqual(overlays);
      send({ type: "multiDocumentGraphPublication", status: "invalidated", documentVersion, hostDocumentUri, graph: null });
      send({ ...receipt, requestId: 2, overlays: [change] });
      expect(useCadUiStore.getState().canvasLayerViewOverrides.size).toBe(0);
      post(overlays, sourceRevision, graphRevision);
      expect(messages()).toHaveLength(1);
    } finally {
      drawingCanvasProps.currentLayerViewFrame = null;
      mounted.unmount();
    }
  });

  it("keeps source Layer membership stable through edit, Undo, Redo and panel recreation", async () => {
    let saved: unknown;
    const api = { postMessage: vi.fn(), getState: () => saved,
      setState: vi.fn((value: unknown) => { saved = JSON.parse(JSON.stringify(value)); }) };
    let stop = bindCanvasPanelUiState(api);
    let mounted = render(<VSCodeAppForTest api={api} />);
    try {
      const source = "nui 1\nlayer seam\npoint P in seam = coordinate(x: 0, y: 0)";
      const editedSource = source.replace("x: 0","x: 3");
      const hostDocumentUri = "file:///layer-e2e.nui";

      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "replaceTextDocument", sourceText: source, documentVersion: 1, hostDocumentUri }
        }));
      });
      expect(useCadUiStore.getState().hiddenCanvasLayerIds).toEqual(new Set());

      const projectedDraft = () => {
        const documentState = useCadDocumentStore.getState();
        const presentation = projectCanvasLayerPresentation({
          compiledDocument: documentState.doc,
          moduleMaterialization: documentState.doc.moduleMaterialization,
          elements: documentState.elements,
          evaluation: { computedGeometry: new Map(), errors: [], warnings: [] },
          sourceVisibility: true
        });
        const layer = presentation.layers.find((candidate) => candidate.name === "seam");
        const drawable = documentState.elements.find((element) => element.name === "P");
        if (!layer || !drawable) throw new Error("Expected projected seam layer and P drawable");
        return {
          layerId: layer.id,
          sourceIdentity: documentState.doc.document.sourceLayerDeclarations?.find((declaration) => declaration.name === "seam")?.identity,
          visibleElementIds: canvasLayerVisibleElementIds(new Set([drawable.id]), presentation)
        };
      };
      const initialProjection = projectedDraft();
      expect(initialProjection.visibleElementIds).toEqual(new Set([useCadDocumentStore.getState().elements.find((element) => element.name === "P")!.id]));
      const state = useCadDocumentStore.getState();
      const viewChange = { rowId: initialProjection.layerId, sourceVisible: true, visible: false };
      drawingCanvasProps.postLayerViewUpdate?.(new Map([[viewChange.rowId, viewChange]]), state.doc.spans.sourceMap.sourceRevision);
      expect(api.postMessage.mock.calls.some(([message]) => message.type === "canvasLayerViewUpdate")).toBe(false);
      expect(projectedDraft().visibleElementIds.size).toBe(1);

      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "commitText", sourceText: editedSource, documentVersion: 2, reason: "edit" }
        }));
      });
      expect(useCadUiStore.getState().hiddenCanvasLayerIds).toEqual(new Set());
      expect(projectedDraft().layerId).toBe(initialProjection.layerId);
      expect(projectedDraft().visibleElementIds.size).toBe(1);

      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "commitText", sourceText: source, documentVersion: 3, reason: "undo" }
        }));
      });
      const undoProjection = projectedDraft();
      expect(useCadDocumentStore.getState().sourceText).toBe(source);
      expect(useCadUiStore.getState().hiddenCanvasLayerIds).toEqual(new Set());
      expect(undoProjection.sourceIdentity).toBe(initialProjection.sourceIdentity);
      expect(undoProjection.layerId).toBe(initialProjection.layerId);
      expect(undoProjection.visibleElementIds.size).toBe(1);

      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "commitText", sourceText: editedSource, documentVersion: 4, reason: "redo" }
        }));
      });
      const redoProjection = projectedDraft();
      expect(useCadDocumentStore.getState().sourceText).toBe(editedSource);
      expect(useCadUiStore.getState().hiddenCanvasLayerIds).toEqual(new Set());
      expect(redoProjection.layerId).toBe(initialProjection.layerId);
      expect(redoProjection.visibleElementIds.size).toBe(1);

      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "replaceTextDocument", sourceText: editedSource, documentVersion: 5 }
        }));
      });
      expect(useCadUiStore.getState().hiddenCanvasLayerIds).toEqual(new Set());
      expect(projectedDraft().visibleElementIds.size).toBe(1);

      await act(async () => {
        useCadUiStore.getState().setCanvasViewport({ panX: 137, panY: -53, zoom: 2 });
        useCadUiStore.setState({ showCanvasPoints: false, showCanvasPointNames: false,
          showCanvasGeometryNames: true, showCanvasDirectionArrows: true });
      });
      const writesBefore = api.setState.mock.calls.length;
      mounted.unmount();
      stop();
      useCadUiStore.setState(initialCadUiState());
      useCadDocumentStore.setState(initialCadDocumentState());
      stop = bindCanvasPanelUiState(api);
      expect(useCadUiStore.getState()).toMatchObject({
        hiddenCanvasLayerIds: new Set(),
        canvasViewport: { panX: 137, panY: -53, zoom: 2 },
        showCanvasPoints: false, showCanvasPointNames: false,
        showCanvasGeometryNames: true, showCanvasDirectionArrows: true,
      });
      mounted = render(<VSCodeAppForTest api={api} />);
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "replaceTextDocument", sourceText: editedSource, documentVersion: 5 }
        }));
      });
      expect(useCadDocumentStore.getState().sourceText).toBe(editedSource);
      expect(projectedDraft().visibleElementIds.size).toBe(1);
      expect(api.setState).toHaveBeenCalledTimes(writesBefore);
    } finally {
      stop();
      mounted.unmount();
    }
  });

  it("routes Canvas Ribbon Grid Snap through the typed Extension Host message", () => {
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    drawingCanvasProps.onToggleCanvasGridSnap?.();

    expect(api.postMessage).toHaveBeenCalledWith({ type: "toggleCanvasGridSnap" });
  });

  it("routes Canvas Grid Ribbon actions through typed Extension Host messages", () => {
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    api.postMessage.mockClear();

    drawingCanvasProps.onToggleCanvasGrid?.();
    drawingCanvasProps.onConfigureCanvasGrid?.();

    expect(api.postMessage).toHaveBeenNthCalledWith(1, { type: "toggleCanvasGrid" });
    expect(api.postMessage).toHaveBeenNthCalledWith(2, { type: "configureCanvasGrid" });
  });

  it.each([
    ["ja", "Canvas上にポインターを置いてから実行してください。"],
    ["en", "Place the pointer on the Canvas before running this command."]
  ] as const)("localizes invalid Canvas pointer errors for the %s host without changing rejection behavior", async (language, expectedError) => {
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "webviewPresentation", presentation: webviewPresentationFor(language) }
      }));
    });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasFreePointAtPointer",
          requestId: 601,
          documentVersion: 7,
          pointer: { x: Number.NaN, y: 2 },
          sourcePosition: { documentVersion:7,line: 0, character: 0 }
        }
      }));
    });

    expect(useCadUiStore.getState().commandErrorMessage).toBe(expectedError);
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasFreePointAtPointerResult",
      requestId: 601,
      status: "rejected",
      documentVersion: 7,
      rejectionReason: expectedError
    });
  });

  it("acknowledges duplicate coordinate-creation starts as ignored with their exact request identity", async () => {
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "replaceTextDocument",
          sourceText: "nui 1\npoint A = coordinate(x: 0, y: 0)",
          documentVersion: 4,
          hostDocumentUri: issue1651RootDocumentUri
        }
      }));
    });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasCoordinatePointCreationStart",
          requestId: 16531,
          documentVersion: 4,
          hostDocumentUri: issue1651RootDocumentUri
        }
      }));
    });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasCoordinatePointCreationStart",
          requestId: 16532,
          documentVersion: 4,
          hostDocumentUri: issue1651RootDocumentUri
        }
      }));
    });

    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasCoordinatePointCreationStartResult",
      requestId: 16531,
      documentVersion: 4,
      status: "started"
    }));
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasCoordinatePointCreationStartResult",
      requestId: 16532,
      documentVersion: 4,
      status: "ignored"
    });
    expect(useCadUiStore.getState().commandErrorMessage).toBeNull();
  });

  it("accepts a graph/runtime source revision that differs from the Webview compiler revision", async () => {
    const source = sourceForSelectionChronology(0);
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7, hostDocumentUri: "file:///workspace/root.nui" }
      }));
    });

    const webviewSourceRevision = useCadDocumentStore.getState().currentSourceRevision;
    expect(webviewSourceRevision).not.toBe(37);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: multiDocumentRuntimePublicationFor(
          source,
          7,
          37,
          37,
          useCadDocumentStore.getState().elements
        )
      }));
    });

    expect(drawingCanvasProps.multiDocumentRuntimePresentation).not.toBeNull();
    expect(drawingCanvasProps.multiDocumentRuntimePresentation?.rootSourceRevision).toBe(37);
  });

  it.each(["A", "D", "E", "F"] as const)("selects the current Host root runtime for imported record case %s", async (testCase) => {
    const source = issue1609RootSourceFor(testCase);
    const actualEvaluationContext = await vi.importActual<typeof import("../geometry/productionEvaluationContext")>(
      "../geometry/productionEvaluationContext"
    );
    let fixture: Awaited<ReturnType<typeof issue1609HostPublicationFor>>;
    buildEvaluationOptionsMock.mockImplementation(actualEvaluationContext.buildEvaluationOptions as never);
    try {
      fixture = await issue1609HostPublicationFor(source);
    } finally {
      buildEvaluationOptionsMock.mockImplementation(() => ({}));
    }
    const recordAnalysis = fixture.compiled.sourceLexicalNamespace?.recordSemanticAnalysis;
    const settings = [...(recordAnalysis?.valuesByStatementId.values() ?? [])]
      .find((value) => value.name === "settings");
    const importedDefinitionIds = new Set(
      [...fixture.compiled.moduleRuntimeContext!.graph.nodes.values()]
        .filter((node) => node.documentId !== fixture.compiled.moduleRuntimeContext!.rootDocumentId)
        .flatMap((node) => [...(node.artifact.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementId.keys() ?? [])])
    );
    expect(settings?.typeReference.typeIdentity).toBeTruthy();
    expect(importedDefinitionIds.has(settings?.typeReference.typeIdentity ?? "")).toBe(true);

    const hostElements = fixture.canvasRuntime.preparedRustEvaluation.input.elements;
    const expectedElementName = testCase === "A" ? "Seam" : "Control";
    const expectedLabel = testCase === "A" ? "seam width = ${seam_width}" : "control = 50";
    expect(fixture.canvasRuntime.preparedRustEvaluation.rustEligible).toBe(true);
    expect(hostElements).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "line", name: expectedElementName }),
      expect.objectContaining({ type: "text", text: expectedLabel })
    ]));

    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "replaceTextDocument",
          sourceText: source,
          documentVersion: fixture.documentVersion,
          hostDocumentUri: fixture.rootDocumentUri
        }
      }));
      window.dispatchEvent(new MessageEvent("message", { data: fixture.publication }));
    });

    expect(evaluationTransportCapture.local).toBeNull();
    expect(evaluationTransportCapture.localActive).toBe(false);
    expect(fixture.canvasRuntime.rootOnly).toBe(true);
    expect(fixture.canvasRuntime.identityOnly).not.toBe(true);
    expect(drawingCanvasProps.multiDocumentRuntimePresentation?.elements).toEqual(hostElements);
    expect(drawingCanvasProps.multiDocumentRuntimePresentation?.sourceEditing?.sourceText).toBe(source);
    expect(drawingCanvasProps.multiDocumentRuntimePresentation?.sourceEditing?.sourceRevision).toBe(fixture.sourceRevision);
    expect(fixture.canvasRuntime.modulePresentation.revealMaterialization).toBeUndefined();
    expect(fixture.canvasRuntime.modulePresentation.origins).toEqual([]);
    expect(fixture.canvasRuntime.modulePresentation.instanceBaseGeometrySnapshots).toEqual([]);

    const selectedHostElement = hostElements.find((element) => element.name === expectedElementName);
    expect(selectedHostElement).toBeDefined();
    if (!selectedHostElement) return;
    const sourceEditing = drawingCanvasProps.multiDocumentRuntimePresentation?.sourceEditing;
    expect(sourceEditing).toBeDefined();
    if (!sourceEditing) return;
    expect(queryDslCanvasSourceDefinition({
      source: {
        normalizedSource: source,
        sourceRevision: fixture.sourceRevision
      },
      compiled: sourceEditing.compiled,
      runtimeElementId: selectedHostElement.id
    })).toEqual({
      from: source.indexOf(`${expectedElementName} =`),
      to: source.indexOf(`${expectedElementName} =`) + expectedElementName.length
    });
    useCadUiStore.setState({
      selectedElementId: selectedHostElement.id,
      selectedElementIds: [selectedHostElement.id],
      selectionAnchorElementId: selectedHostElement.id,
      selectionSubject: { kind: "elements" },
      canvasSelectionEligibleElementIds: new Set([selectedHostElement.id])
    });
    await act(async () => {});
    const request = observedOrdinaryDefinitionRequest(api, 16090 + (testCase === "F" ? 1 : 0));
    api.postMessage.mockClear();
    await act(async () => { window.dispatchEvent(new MessageEvent("message", { data: request })); });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasSourceDefinitionResult",
      requestId: 16090 + (testCase === "F" ? 1 : 0),
      documentVersion: fixture.documentVersion,
      runtimeElementId: selectedHostElement.id,
      range: {
        from: source.indexOf(`${expectedElementName} =`),
        to: source.indexOf(`${expectedElementName} =`) + expectedElementName.length
      }
    });
  });

  it("keeps an unused import on local Canvas evaluation", async () => {
    const source = issue1609RootSourceFor("B");
    const actualEvaluationContext = await vi.importActual<typeof import("../geometry/productionEvaluationContext")>(
      "../geometry/productionEvaluationContext"
    );
    let fixture: Awaited<ReturnType<typeof issue1609HostPublicationFor>>;
    buildEvaluationOptionsMock.mockImplementation(actualEvaluationContext.buildEvaluationOptions as never);
    try {
      fixture = await issue1609HostPublicationFor(source);
    } finally {
      buildEvaluationOptionsMock.mockImplementation(() => ({}));
    }
    expect(fixture.canvasRuntime.identityOnly).toBe(true);
    expect(fixture.canvasRuntime.rootOnly).not.toBe(true);
    const importedDefinitionIds = new Set(
      [...fixture.compiled.moduleRuntimeContext!.graph.nodes.values()]
        .filter((node) => node.documentId !== fixture.compiled.moduleRuntimeContext!.rootDocumentId)
        .flatMap((node) => [...(node.artifact.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementId.keys() ?? [])])
    );
    expect([...fixture.compiled.sourceLexicalNamespace!.recordSemanticAnalysis!.valuesByStatementId.values()]
      .some((value) => value.typeReference.typeIdentity !== null && importedDefinitionIds.has(value.typeReference.typeIdentity)))
      .toBe(false);

    render(<VSCodeAppForTest api={{ postMessage: vi.fn() }} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "replaceTextDocument",
          sourceText: source,
          documentVersion: fixture.documentVersion,
          hostDocumentUri: fixture.rootDocumentUri
        }
      }));
      window.dispatchEvent(new MessageEvent("message", { data: fixture.publication }));
    });
    expect(drawingCanvasProps.multiDocumentRuntimePresentation).toBeNull();
    expect(evaluationTransportCapture.local).toBeTypeOf("function");
    expect(evaluationTransportCapture.localActive).toBe(true);
  });

  it("keeps a same-file nominal record on ordinary local evaluation", async () => {
    const source = issue1609RootSourceFor("C");
    const compiled = compileFreshCanonicalText(source).doc;
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document.elements).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "line", name: "Seam" })
    ]));

    render(<VSCodeAppForTest api={{ postMessage: vi.fn() }} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 18 }
      }));
    });
    expect(drawingCanvasProps.multiDocumentRuntimePresentation).toBeNull();
    expect(evaluationTransportCapture.local).toBeTypeOf("function");
  });

  it("drops a root-only runtime across source switch and reopen until a fresh graph matches", async () => {
    const source = issue1609RootSourceFor("A");
    const actualEvaluationContext = await vi.importActual<typeof import("../geometry/productionEvaluationContext")>(
      "../geometry/productionEvaluationContext"
    );
    let initial: Awaited<ReturnType<typeof issue1609HostPublicationFor>>;
    buildEvaluationOptionsMock.mockImplementation(actualEvaluationContext.buildEvaluationOptions as never);
    try {
      initial = await issue1609HostPublicationFor(source);
    } finally {
      buildEvaluationOptionsMock.mockImplementation(() => ({}));
    }
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    const send = async (data: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data })));
    };

    await send({
      type: "replaceTextDocument",
      sourceText: source,
      documentVersion: initial.documentVersion,
      hostDocumentUri: initial.rootDocumentUri
    });
    await send(initial.publication);
    expect(drawingCanvasProps.multiDocumentRuntimePresentation?.rootOnly).toBe(true);

    const selectedHostElement = initial.canvasRuntime.preparedRustEvaluation.input.elements
      .find((element) => element.name === "Seam");
    expect(selectedHostElement).toBeDefined();
    if (!selectedHostElement) return;
    act(() => {
      useCadUiStore.setState({
        selectedElementId: selectedHostElement.id,
        selectedElementIds: [selectedHostElement.id],
        selectionAnchorElementId: selectedHostElement.id
      });
      useCadDocumentStore.getState().commitText(`${source}\n// newer local Source`, "test");
    });
    api.postMessage.mockClear();
    await send({ type: "canvasSourceDefinitionRequest", requestId: 16092 });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasSourceDefinitionResult",
      requestId: 16092,
      documentVersion: null,
      runtimeElementId: null,
      range: null
    });

    await send({
      type: "replaceTextDocument",
      sourceText: "nui 1\nline Local = segment(start: (0, 0), end: (10, 0))",
      documentVersion: 18,
      hostDocumentUri: "file:///workspace/other-root.nui"
    });
    expect(drawingCanvasProps.multiDocumentRuntimePresentation).toBeNull();

    await send({
      type: "replaceTextDocument",
      sourceText: source,
      documentVersion: 19,
      hostDocumentUri: initial.rootDocumentUri
    });
    expect(drawingCanvasProps.multiDocumentRuntimePresentation).toBeNull();

    let reopened: Awaited<ReturnType<typeof issue1609HostPublicationFor>>;
    buildEvaluationOptionsMock.mockImplementation(actualEvaluationContext.buildEvaluationOptions as never);
    try {
      reopened = await issue1609HostPublicationFor(source, {
        documentVersion: 19,
        graphRevision: 43,
        sourceRevision: 2
      });
    } finally {
      buildEvaluationOptionsMock.mockImplementation(() => ({}));
    }
    await send(reopened.publication);
    expect(drawingCanvasProps.multiDocumentRuntimePresentation?.rootOnly).toBe(true);
    expect(drawingCanvasProps.multiDocumentRuntimePresentation?.graphRevision).toBe(43);
    expect(drawingCanvasProps.multiDocumentRuntimePresentation?.rootSourceRevision).toBe(2);
    expect(drawingCanvasProps.multiDocumentRuntimePresentation?.sourceEditing?.compiled.spans.sourceMap.sourceRevision)
      .toBe(2);
    expect(evaluationTransportCapture.local).toBeNull();
  });

  it("#1837 publishes current imported-graph selection and withdraws it on dependency invalidation", async () => {
    const { source, publication, runtimePresentation } = await buildIssue1651ImportedModuleCanvasEditFixture(true);
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    const send = (data: unknown) => act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data }));
    });
    await send({
      type: "replaceTextDocument", sourceText: source,
      documentVersion: issue1651DocumentVersion, hostDocumentUri: issue1651RootDocumentUri
    });
    await send(publication);
    expect(useCadDocumentStore.getState().currentCompiled.document).toBeNull();
    expect(publication.graph.valid).toBe(true);
    expect(drawingCanvasProps.multiDocumentRuntimePresentation).toMatchObject({
      rootDocumentId: issue1651RootDocumentUri,
      graphRevision: publication.graph.revision
    });
    const { elements } = runtimePresentation;
    const a = elements.find(element => element.name === "A")!;
    const imported = elements.find(element => element.name === "Imported")!;
    const eligible = new Set([a.id, imported.id]);
    const choose = (id: string | null) => act(() => {
      useCadUiStore.getState().setCanvasSelectionEligibility(elements, eligible);
      if (id) replaceCanvasSelection([id], id, false, "requested", eligible, elements);
      else useCadUiStore.getState().applySelection(elements, {
        selectedElementId: null, selectedElementIds: [], selectionAnchorElementId: null
      }, eligible);
    });
    const latestObservation = () => api.postMessage.mock.calls.map(([message]) => message)
      .filter(message => message.type === "canvasObservationPublication").at(-1);

    api.postMessage.mockClear();
    choose(a.id);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([a.id]);
    expect(latestObservation()?.snapshot).toMatchObject({
      documentVersion: issue1651DocumentVersion,
      compiledDocumentRevision: publication.graph.revision,
      selectedElementIds: [a.id],
      selectionSubject: { kind: "elements" },
      selectedElementSources: [],
      coordinatePointConversionTargetIds: [],
      canvasCanSelectInstance: false
    });
    await send(observedOrdinaryDefinitionRequest(api, 18370));
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasSourceDefinitionResult",
      requestId: 18370,
      documentVersion: issue1651DocumentVersion,
      runtimeElementId: a.id,
      // Full graph definitions are resolved by the extension host, not a root-local range.
      range: null
    }));
    choose(imported.id);
    expect(latestObservation()?.snapshot).toMatchObject({
      selectedElementIds: [imported.id], selectedElementSources: [], canvasCanSelectInstance: true
    });
    choose(null);
    expect(latestObservation()?.snapshot).toMatchObject({
      selectedElementIds: [], canvasCanSelectInstance: false
    });
    const withdrawal = {
      type: "canvasObservationPublication", snapshot: null, documentVersion: issue1651DocumentVersion
    };
    const withRevision = (graphPublication: typeof publication, revision: number) => ({
      ...graphPublication,
      graph: { ...graphPublication.graph, revision },
      canvasRuntime: { ...graphPublication.canvasRuntime!, graphRevision: revision }
    });
    const revision = publication.graph.revision;
    const wrongSourceRevision = withRevision(publication, revision + 1);
    choose(a.id);
    expect(latestObservation()?.snapshot?.selectedElementIds).toEqual([a.id]);
    await send({
      ...wrongSourceRevision,
      canvasRuntime: {
        ...wrongSourceRevision.canvasRuntime,
        rootSourceRevision: wrongSourceRevision.canvasRuntime.rootSourceRevision + 1
      }
    });
    expect(latestObservation()).toEqual(withdrawal);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([a.id]);

    // A still exists in the new valid graph. It is current again without
    // changing the UI selection just to satisfy the observation checks.
    await send(withRevision(publication, revision + 2));
    expect(latestObservation()?.snapshot).toMatchObject({
      selectedElementIds: [a.id], compiledDocumentRevision: revision + 2,
      selectedElementSources: [], coordinatePointConversionTargetIds: []
    });

    choose(imported.id);
    expect(latestObservation()?.snapshot?.selectedElementIds).toEqual([imported.id]);
    await send({
      type: "multiDocumentGraphPublication", status: "invalidated", graph: null,
      hostDocumentUri: issue1651RootDocumentUri, documentVersion: issue1651DocumentVersion
    });
    expect(latestObservation()).toEqual(withdrawal);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([imported.id]);
    await send({
      ...withRevision(publication, revision + 3),
      graph: { ...publication.graph, revision: revision + 3, valid: false },
      canvasRuntime: null
    });
    expect(latestObservation()).toEqual(withdrawal);
    await send({ type: "canvasSourceDefinitionRequest", requestId: 18379 });
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasSourceDefinitionResult", requestId: 18379, range: null
    }));

    // Keep the old selection and eligibility in the UI while the Host
    // publishes a real new dependency graph without that imported point.
    const recovered = await buildIssue1651ImportedModuleCanvasEditFixture(false);
    expect(recovered.source).toBe(source);
    expect(recovered.publication.documentVersion).toBe(issue1651DocumentVersion);
    expect(recovered.publication.graph.valid).toBe(true);
    expect(recovered.runtimePresentation.elements.some(element => element.id === imported.id)).toBe(false);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([imported.id]);
    expect(useCadUiStore.getState().canvasSelectionEligibleElementIds?.has(imported.id)).toBe(true);
    api.postMessage.mockClear();
    await send(withRevision(recovered.publication, revision + 4));
    const recoveredSnapshots = api.postMessage.mock.calls.map(([message]) => message)
      .filter(message => message.type === "canvasObservationPublication")
      .map(message => message.snapshot);
    expect(recoveredSnapshots.length).toBeGreaterThan(0);
    for (const snapshot of recoveredSnapshots) {
      expect(snapshot).toMatchObject({
        documentVersion: issue1651DocumentVersion, compiledDocumentRevision: revision + 4,
        selectedElementIds: [], selectedElementSources: [], coordinatePointConversionTargetIds: [],
        canvasCanSelectInstance: false
      });
    }
    // A subsequent normal user choice from the recovered graph publishes
    // its current root element and never revives the removed imported ID.
    const recoveredElements = recovered.runtimePresentation.elements;
    const recoveredA = recoveredElements.find(element => element.name === "A")!;
    act(() => {
      const recoveredEligibility = new Set([recoveredA.id]);
      useCadUiStore.getState().setCanvasSelectionEligibility(recoveredElements, recoveredEligibility);
      replaceCanvasSelection([recoveredA.id], recoveredA.id, false, "requested", recoveredEligibility, recoveredElements);
    });
    expect(latestObservation()?.snapshot).toMatchObject({
      selectedElementIds: [recoveredA.id], selectedElementSources: [], compiledDocumentRevision: revision + 4
    });

    const localSource = issue1651RootSourceFor("A");
    await send({
      type: "replaceTextDocument", sourceText: localSource,
      documentVersion: issue1651DocumentVersion + 1, hostDocumentUri: "file:///workspace/ordinary.nui"
    });
    expect(latestObservation()?.snapshot).toMatchObject({
      selectedElementIds: [], documentVersion: issue1651DocumentVersion + 1
    });
    const localElements = useCadDocumentStore.getState().elements;
    const localA = localElements.find(element => element.name === "A")!;
    act(() => {
      const localEligibility = new Set([localA.id]);
      useCadUiStore.getState().setCanvasSelectionEligibility(localElements, localEligibility);
      replaceCanvasSelection([localA.id], localA.id, false, "requested", localEligibility, localElements);
    });
    expect(latestObservation()?.snapshot).toMatchObject({
      selectedElementIds: [localA.id],
      selectedElementSources: [expect.objectContaining({ runtimeElementId: localA.id })]
    });
  });

  it("#1837 publishes each selected overlapping graph point with its own definition identity", async () => {
    const source = [
      importedRevealRootSource,
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 0, y: 0)"
    ].join("\n");
    const { root, publication, runtimePresentation, compiled } = await buildImportedRevealFreshnessFixture(source);
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    const send = (data: unknown) => act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data }));
    });
    await send({
      type: "replaceTextDocument", sourceText: source,
      documentVersion: publication.documentVersion, hostDocumentUri: root.documentId
    });
    await send({ ...publication, hostDocumentUri: root.documentId });
    const { elements } = runtimePresentation;
    const points = ["A", "B"].map(name => elements.find(element => element.name === name)!);
    const eligible = new Set(points.map(point => point.id));
    expect(eligible.size).toBe(2);
    for (const [index, point] of points.entries()) {
      api.postMessage.mockClear();
      act(() => {
        useCadUiStore.getState().setCanvasSelectionEligibility(elements, eligible);
        replaceCanvasSelection([point.id], point.id, false, "requested", eligible, elements);
      });
      await send(observedOrdinaryDefinitionRequest(api, 18371 + index));
      expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "canvasObservationPublication",
        snapshot: expect.objectContaining({ selectedElementIds: [point.id] })
      }));
      expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "canvasSourceDefinitionResult", requestId: 18371 + index, runtimeElementId: point.id
      }));
      const from = source.indexOf(index === 0 ? "A =" : "B =");
      expect(queryDslCanvasSourceDefinition({
        source: { normalizedSource: source, sourceRevision: root.sourceRevision },
        compiled,
        runtimeElementId: point.id
      })).toEqual({ from, to: from + 1 });
    }
  });

  it.each([
    ["A", true],
    ["B", true],
    ["C", true],
    ["D", true]
  ] as const)("#1651 exact-Base reproduction case %s coordinate creation start", async (testCase, starts) => {
    const api = { postMessage: vi.fn() };
    const source = issue1651RootSourceFor(testCase);
    const importedFixture = testCase === "D"
      ? await buildIssue1651ImportedModuleCanvasEditFixture(false)
      : null;
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "replaceTextDocument",
          sourceText: source,
          documentVersion: issue1651DocumentVersion,
          hostDocumentUri: issue1651RootDocumentUri
        }
      }));
      if (importedFixture) {
        window.dispatchEvent(new MessageEvent("message", {
          data: importedFixture.publication
        }));
      }
    });

    const localState = useCadDocumentStore.getState();
    expect(localState.sourceText).toBe(source);
    expect(localState.currentCompiled.spans.sourceMap.source).toBe(source);
    expect(localState.currentCompiled.spans.sourceMap.sourceRevision).toBe(localState.currentSourceRevision);
    if (testCase === "D") {
      expect(evaluationTransportCapture.multiDocument).toBeTypeOf("function");
      expect(evaluationTransportCapture.local).toBeNull();
      expect(drawingCanvasProps.multiDocumentRuntimePresentation?.rootDocumentId).toBe(issue1651RootDocumentUri);
      const graphPoint = importedFixture!.runtimePresentation.elements.find(element => element.name === "A");
      expect(graphPoint).toBeDefined();
      if (!graphPoint) return;
      const graphOwner = sourceOwnerForRuntimeElementId(importedFixture!.compiled, graphPoint.id);
      expect(graphOwner?.kind).toBe("ordinary");
      expect(graphOwner).not.toHaveProperty("sourceDocumentId");
      expect(graphOwner?.sourceStatementIndex).toBe(importedFixture!.compiled.statements.findIndex(statement =>
        statement.kind === "element" && statement.name === "A"
      ));
      const localPoint = localState.currentCompiled.sourceElementsByStatementIndex.get(graphOwner!.sourceStatementIndex);
      expect(localPoint?.id).not.toBe(graphPoint.id);
      expect(localState.docText).not.toBe(source);
      expect(effectiveCompiledDocument(localState).spans.sourceMap.source).toBe(localState.docText);
      expect(effectiveCompiledDocument(localState).spans.sourceMap.source).not.toBe(source);
    }

    api.postMessage.mockClear();
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCoordinatePointCreationStart", requestId: 16510, documentVersion: issue1651DocumentVersion, hostDocumentUri: issue1651RootDocumentUri }
      }));
    });

    const creationStates = api.postMessage.mock.calls
      .map(([message]) => message)
      .filter(message => message?.type === "canvasCoordinatePointCreationState");
    expect(creationStates.some(message => message.active === true)).toBe(starts);
    if (!starts) {
      expect(creationStates).toEqual([]);
      expect(localState.docText).not.toBe(source);
      expect(drawingCanvasProps.multiDocumentRuntimePresentation?.elements.map(element => element.id))
        .toContain(importedFixture!.runtimePresentation.elements.find(element => element.name === "A")?.id);
    }
  });

  it("uses the Host start version when the latest document version is unavailable for mode OFF", () => {
    expect(coordinatePointCreationOffDocumentVersionFor(null, 27)).toBe(27);
    expect(coordinatePointCreationOffDocumentVersionFor(28, 27)).toBe(28);
  });

  it("sends ON and Finish/Esc OFF for the accepted Host mode run and accepts a fresh run afterward", async () => {
    const api = { postMessage: vi.fn() };
    const source = "nui 1\n";
    const hostDocumentUri = "file:///workspace/coordinate-point-run.nui";
    render(<VSCodeAppForTest api={api} />);
    const send = async (data: unknown) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data }));
      });
    };

    await send({ type: "replaceTextDocument", sourceText: source, documentVersion: 23, hostDocumentUri });
    await send({
      type: "canvasCoordinatePointCreationStart",
      requestId: 16670,
      documentVersion: 23,
      hostDocumentUri
    });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasCoordinatePointCreationState",
      active: true,
      modeRunId: 16670,
      documentVersion: 23
    });
    expect(drawingCanvasProps.onFinishCoordinatePointCreation).not.toBeNull();

    await send({
      type: "commitText",
      sourceText: `${source}// newer Host Source\n`,
      documentVersion: 24,
      hostDocumentUri,
      reason: "edit"
    });
    api.postMessage.mockClear();
    await act(async () => drawingCanvasProps.onFinishCoordinatePointCreation?.());
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasCoordinatePointCreationState",
      active: false,
      modeRunId: 16670,
      documentVersion: 24
    });

    await send({
      type: "canvasCoordinatePointCreationStart",
      requestId: 16671,
      documentVersion: 24,
      hostDocumentUri
    });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasCoordinatePointCreationState",
      active: true,
      modeRunId: 16671,
      documentVersion: 24
    });
  });

  it("inserts at the current imported-document Source anchor through an exact text insertion", async () => {
    const api = { postMessage: vi.fn() };
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(false);
    render(<VSCodeAppForTest api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "replaceTextDocument",
          sourceText: fixture.source,
          documentVersion: issue1651DocumentVersion,
          hostDocumentUri: issue1651RootDocumentUri
        }
      }));
      window.dispatchEvent(new MessageEvent("message", { data: fixture.publication }));
    });

    const before = useCadDocumentStore.getState();
    expect(before.currentCompiled.document).toBeNull();
    expect(drawingCanvasProps.multiDocumentRuntimePresentation?.sourceEditing?.sourceText).toBe(fixture.source);
    api.postMessage.mockClear();
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasFreePointAtPointer",
          requestId: 1651,
          documentVersion: issue1651DocumentVersion,
          pointer: { x: 12.5, y: -8 },
          sourcePosition: {documentVersion:issue1651DocumentVersion,line:fixture.source.split("\n").length-1,character:fixture.source.split("\n").at(-1)!.length }
        }
      }));
    });

    const after = useCadDocumentStore.getState();
    expect(after.sourceText).toContain("point A = coordinate(x: 0, y: 0)");
    expect(after.sourceText).toContain([
      "point = coordinate(",
      "  x: 12.5,",
      "  y: -8,",
      ")"
    ].join("\n"));
    expect(after.sourceText.slice(0, fixture.source.length)).toBe(fixture.source);
    expect(after.sourceUpdate.kind).toBe("text-insertion");
    if (after.sourceUpdate.kind !== "text-insertion") throw new Error("missing text-insertion Source update");
    expect(after.currentCompiled.spans.sourceMap.source).toBe(after.sourceText);
    expect(after.currentCompiled.document).toBeNull();
    expect(after.docText).not.toBe(after.sourceText);
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasCommit",
      operationId: 1651,
      expectedDocumentVersion: issue1651DocumentVersion,
      graphAuthority: {
        rootDocumentId: fixture.publication.graph.rootDocumentId,
        graphRevision: fixture.publication.graph.revision
      },
      mutationKind: "text-insertion",
      sourceText: after.sourceText,
      textInsertion: {
        originalSourceText: after.sourceUpdate.originalSourceText,
        offset: after.sourceUpdate.offset,
        insertedText: after.sourceUpdate.insertedText
      }
    }));
    act(() => useCadDocumentStore.getState().undo());
    expect(useCadDocumentStore.getState().sourceText).toBe(fixture.source);
    act(() => useCadDocumentStore.getState().redo());
    expect(useCadDocumentStore.getState().sourceText).toBe(after.sourceText);
  });

  it.each(["A", "C"] as const)("inserts one #1664 Case %s coordinate point at its explicit Source anchor", async (caseName) => {
    const fixture = issue1664CoordinatePointCreationCases[caseName];
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    const send = async (data: unknown) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data }));
      });
    };
    const messagesOfType = (type: string) => api.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message?.type === type);
    const requestId = caseName === "A" ? 16641 : 16643;

    await send({
      type: "replaceTextDocument",
      sourceText: fixture.source,
      documentVersion: fixture.documentVersion,
      hostDocumentUri: fixture.rootUri
    });
    await send({
      type: "canvasCoordinatePointCreationStart",
      requestId,
      documentVersion: fixture.documentVersion,
      hostDocumentUri: fixture.rootUri
    });
    expect(messagesOfType("canvasCoordinatePointCreationStartResult")).toContainEqual(expect.objectContaining({
      type: "canvasCoordinatePointCreationStartResult",
      requestId,
      status: "started"
    }));

    await act(async () => {
      drawingCanvasProps.postCoordinatePointCreationClick?.({ x: -124.3125, y: -207.3125 });
    });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasCoordinatePointCreationClick",
      modeRunId: requestId,
      documentVersion: fixture.documentVersion,
      pointer: { x: -124.3125, y: -207.3125 }
    });

    await send({
      type: "canvasFreePointAtPointer",
      requestId: requestId + 1,
      documentVersion: fixture.documentVersion,
      pointer: { x: -124.3125, y: -207.3125 },
      sourcePosition: { documentVersion: fixture.documentVersion, ...fixture.sourceAnchor }
    });

    const committedSource = useCadDocumentStore.getState().sourceText;
    expect(committedSource).not.toBe(fixture.source);
    expect(committedSource).toContain("point A = coordinate(x: 0, y: 0)");
    expect(committedSource.match(/point = coordinate\(/g)).toHaveLength(1);
    expect(committedSource.indexOf("point = coordinate(")).toBeGreaterThan(
      committedSource.indexOf("point A = coordinate(x: 0, y: 0)")
    );
    expect(committedSource.indexOf("point = coordinate(")).toBeLessThan(
      committedSource.indexOf("point B = coordinate(x: 1, y: 1)")
    );
    const commit = messagesOfType("canvasCommit").find((message) => message?.operationId === requestId + 1);
    expect(commit).toMatchObject({
      type: "canvasCommit",
      expectedDocumentVersion: fixture.documentVersion,
      hostDocumentUri: fixture.rootUri,
      sourceText: committedSource
    });
    expect(commit).not.toHaveProperty("graphAuthority");

    await send({
      type: "commitText",
      sourceText: committedSource,
      documentVersion: fixture.documentVersion + 1,
      hostDocumentUri: fixture.rootUri,
      reason: "edit"
    });
    await send({
      type: "canvasCommitResult",
      operationId: requestId + 1,
      status: "accepted",
      documentVersion: fixture.documentVersion + 1
    });
    expect(messagesOfType("canvasFreePointAtPointerResult")).toContainEqual(expect.objectContaining({
      type: "canvasFreePointAtPointerResult",
      requestId: requestId + 1,
      status: "applied",
      documentVersion: fixture.documentVersion + 1
    }));
  });

  it("inserts a #1664 coordinate point at the explicit physical Source line boundary", async () => {
    const api = { postMessage: vi.fn() };
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint B = coordinate(x: 1, y: 1)";
    const documentVersion = 17;
    const hostDocumentUri = "file:///workspace/explicit-caret.nui";
    render(<VSCodeAppForTest api={api} />);
    const send = async (data: unknown) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data }));
      });
    };

    await send({ type: "replaceTextDocument", sourceText: source, documentVersion, hostDocumentUri });
    await send({
      type: "canvasCoordinatePointCreationStart",
      requestId: 16655,
      documentVersion,
      hostDocumentUri
    });
    await send({
      type: "canvasFreePointAtPointer",
      requestId: 16656,
      documentVersion,
      pointer: { x: 4, y: 7 },
      sourcePosition: { documentVersion, line: 1, character: 0 }
    });

    expect(useCadDocumentStore.getState().sourceText).toBe([
      "nui 1",
      "point = coordinate(",
      "  x: 4,",
      "  y: 7,",
      ")",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 1, y: 1)"
    ].join("\n"));
  });

  it("preserves an exact UTF-16 mid-line caret insertion in #1664 Source", async () => {
    const api = { postMessage: vi.fn() };
    const declarationLine = "point A = coordinate(x: 0, y: 0) // 🧵tail";
    const source = `nui 1\n${declarationLine}\npoint B = coordinate(x: 1, y: 1)`;
    const documentVersion = 19;
    const hostDocumentUri = "file:///workspace/mid-line-caret.nui";
    const character = declarationLine.indexOf("tail");
    const offset = "nui 1\n".length + character;
    const declaration = [
      "point = coordinate(",
      "  x: 6,",
      "  y: -3,",
      ")"
    ].join("\n");
    const expectedSource = `${source.slice(0, offset)}\n${declaration}\n${source.slice(offset)}`;
    render(<VSCodeAppForTest api={api} />);
    const send = async (data: unknown) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data }));
      });
    };

    await send({ type: "replaceTextDocument", sourceText: source, documentVersion, hostDocumentUri });
    await send({
      type: "canvasCoordinatePointCreationStart",
      requestId: 16659,
      documentVersion,
      hostDocumentUri
    });
    await send({
      type: "canvasFreePointAtPointer",
      requestId: 16660,
      documentVersion,
      pointer: { x: 6, y: -3 },
      sourcePosition: { documentVersion, line: 1, character }
    });

    expect(useCadDocumentStore.getState().sourceText).toBe(expectedSource);
    const insertedText = `\n${declaration}\n`;
    expect(expectedSource.slice(0, offset) + expectedSource.slice(offset + insertedText.length)).toBe(source);
    expect(useCadDocumentStore.getState().docText).not.toBe(expectedSource);
  });

  it("inserts at an explicit #1664 caret at the physical line end", async () => {
    const api = { postMessage: vi.fn() };
    const line = "point A = coordinate(x: 0, y: 0)";
    const source = `nui 1\n${line}\npoint B = coordinate(x: 1, y: 1)`;
    const documentVersion = 20;
    const hostDocumentUri = "file:///workspace/line-end-caret.nui";
    const offset = "nui 1\n".length + line.length;
    const declaration = "point = coordinate(\n  x: 2,\n  y: 3,\n)";
    render(<VSCodeAppForTest api={api} />);
    const send = async (data: unknown) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data }));
      });
    };

    await send({ type: "replaceTextDocument", sourceText: source, documentVersion, hostDocumentUri });
    await send({
      type: "canvasFreePointAtPointer",
      requestId: 16661,
      documentVersion,
      pointer: { x: 2, y: 3 },
      sourcePosition: { documentVersion, line: 1, character: line.length }
    });

    expect(useCadDocumentStore.getState().sourceText).toBe(`${source.slice(0, offset)}\n${declaration}${source.slice(offset)}`);
  });

  it.each([
    ["without trailing newline", "nui 1\npoint A = coordinate(x: 0, y: 0)"],
    ["with trailing newline", "nui 1\npoint A = coordinate(x: 0, y: 0)\n"]
  ])("appends a #1664 coordinate point to root EOF %s", async (_label, source) => {
    const api = { postMessage: vi.fn() };
    const documentVersion = 21;
    const hostDocumentUri = "file:///workspace/eof-caret.nui";
    const declaration = "point = coordinate(\n  x: -5,\n  y: 11,\n)";
    render(<VSCodeAppForTest api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion, hostDocumentUri }
      }));
    });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasFreePointAtPointer",
          requestId: 16662,
          documentVersion,
          pointer: { x: -5, y: 11 },
          sourcePosition: {
            documentVersion,
            line: source.split("\n").length - 1,
            character: source.split("\n").at(-1)!.length
          }
        }
      }));
    });

    const committedSource = useCadDocumentStore.getState().sourceText;
    expect(committedSource.startsWith(source)).toBe(true);
    expect(committedSource.slice(source.length)).toContain(declaration);
  });

  it("preserves mixed LF and CRLF characters around an explicit #1664 caret", async () => {
    const api = { postMessage: vi.fn() };
    const line = "point A = coordinate(x: 0, y: 0)";
    const source = `nui 1\r\n${line}\npoint B = coordinate(x: 1, y: 1)\r\n`;
    const documentVersion = 22;
    const hostDocumentUri = "file:///workspace/mixed-lines.nui";
    const character = line.indexOf("y: 0");
    const offset = source.indexOf(line) + character;
    const declaration = "point = coordinate(\n  x: 8,\n  y: 13,\n)";
    const expectedSource = `${source.slice(0, offset)}\n${declaration}\n${source.slice(offset)}`;
    render(<VSCodeAppForTest api={api} />);
    const send = async (data: unknown) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data }));
      });
    };

    await send({ type: "replaceTextDocument", sourceText: source, documentVersion, hostDocumentUri });
    await send({
      type: "canvasFreePointAtPointer",
      requestId: 16663,
      documentVersion,
      pointer: { x: 8, y: 13 },
      sourcePosition: { documentVersion, line: 1, character }
    });

    expect(useCadDocumentStore.getState().sourceText).toBe(expectedSource);
  });

  it("rejects a stale #1664 Source caret instead of silently changing to EOF", async () => {
    const api = { postMessage: vi.fn() };
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint B = coordinate(x: 1, y: 1)";
    const documentVersion = 18;
    const hostDocumentUri = "file:///workspace/stale-caret.nui";
    render(<VSCodeAppForTest api={api} />);
    const send = async (data: unknown) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data }));
      });
    };

    await send({ type: "replaceTextDocument", sourceText: source, documentVersion, hostDocumentUri });
    await send({
      type: "canvasCoordinatePointCreationStart",
      requestId: 16657,
      documentVersion,
      hostDocumentUri
    });
    await send({
      type: "canvasFreePointAtPointer",
      requestId: 16658,
      documentVersion,
      pointer: { x: 9, y: -2 },
      sourcePosition: { documentVersion: documentVersion - 1, line: 1, character: 0 }
    });

    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(api.postMessage.mock.calls.some(([message])=>message.type==="canvasCommit")).toBe(false);
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({type:"canvasFreePointAtPointerResult",requestId:16658,status:"rejected"}));

  });

  it("appends a coordinate point to exact current root text while Source is mid-syntax-edit", async () => {
    const api = { postMessage: vi.fn() };
    const hostDocumentUri = "file:///workspace/in-progress.nui";
    const source = "nui 1\npoint Broken = coordinate(x: )";
    const documentVersion = 5;
    render(<VSCodeAppForTest api={api} />);
    const send = async (data: unknown) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data }));
      });
    };

    await send({ type: "replaceTextDocument", sourceText: source, documentVersion, hostDocumentUri });
    await send({
      type: "canvasCoordinatePointCreationStart",
      requestId: 16645,
      documentVersion,
      hostDocumentUri
    });
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasCoordinatePointCreationStartResult",
      requestId: 16645,
      status: "started"
    }));

    await send({
      type: "canvasFreePointAtPointer",
      requestId: 16646,
      documentVersion,
      pointer: { x: 12.5, y: -8 },
      sourcePosition: { documentVersion, line: 1, character: source.split("\n")[1]!.length }
    });

    const committedSource = useCadDocumentStore.getState().sourceText;
    expect(committedSource.startsWith(source)).toBe(true);
    expect(committedSource.slice(source.length)).toContain("point = coordinate(");
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasCommit",
      operationId: 16646,
      expectedDocumentVersion: documentVersion,
      hostDocumentUri,
      sourceText: committedSource
    }));
    await send({
      type: "commitText",
      sourceText: committedSource,
      documentVersion: documentVersion + 1,
      hostDocumentUri,
      reason: "edit"
    });
    await send({
      type: "canvasCommitResult",
      operationId: 16646,
      status: "accepted",
      documentVersion: documentVersion + 1
    });
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasFreePointAtPointerResult",
      requestId: 16646,
      status: "applied"
    }));
    expect(useCadUiStore.getState().commandErrorMessage).toBeNull();
  });

  it.each(["B", "D"] as const)("keeps #1664 imported Module Case %s edits on the Host root Source", async (caseName) => {
    const api = { postMessage: vi.fn() };
    const importedFixture = caseName === "D"
      ? await buildIssue1651ImportedModuleCanvasEditFixture(false)
      : null;
    const source = importedFixture?.source ?? issue1651RootSourceFor("B");
    const sourcePosition = caseName === "D"
      ? { line: 5, character: 0 }
      : { line: 3, character: 0 };
    render(<VSCodeAppForTest api={api} />);
    const send = async (data: unknown) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data }));
      });
    };
    await send({
      type: "replaceTextDocument",
      sourceText: source,
      documentVersion: issue1651DocumentVersion,
      hostDocumentUri: issue1651RootDocumentUri
    });
    if (importedFixture) await send(importedFixture.publication);
    await send({
      type: "canvasCoordinatePointCreationStart",
      requestId: caseName === "B" ? 16647 : 16649,
      documentVersion: issue1651DocumentVersion,
      hostDocumentUri: issue1651RootDocumentUri
    });
    await send({
      type: "canvasFreePointAtPointer",
      requestId: caseName === "B" ? 16648 : 16650,
      documentVersion: issue1651DocumentVersion,
      pointer: { x: 25, y: -12 },
      sourcePosition: { documentVersion: issue1651DocumentVersion, ...sourcePosition }
    });

    const committedSource = useCadDocumentStore.getState().sourceText;
    expect(committedSource).toContain("point = coordinate(");
    expect(committedSource).toContain("point A = coordinate(x: 0, y: 0)");
    expect(committedSource).toContain("import \"./module_test_lib.nui\" as lib");
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasCommit",
      expectedDocumentVersion: issue1651DocumentVersion,
      hostDocumentUri: issue1651RootDocumentUri,
      sourceText: committedSource
    }));
    if (caseName === "D") {
      expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "canvasCommit",
        graphAuthority: {
          rootDocumentId: importedFixture!.publication.graph.rootDocumentId,
          graphRevision: importedFixture!.publication.graph.revision
        }
      }));
      expect(committedSource).not.toContain(importedFixture!.librarySource);
    } else {
      expect(api.postMessage.mock.calls.map(([message]) => message)
        .filter((message) => message?.type === "canvasCommit")
        .every((message) => !Object.hasOwn(message, "graphAuthority"))).toBe(true);
    }
  });

  it.each(["foreign Host URI", "foreign graph root", "document version conflict"] as const)(
    "rejects #1664 %s conflicts with visible feedback and unchanged root Source",
    async (failure) => {
      const api = { postMessage: vi.fn() };
      const importedFixture = failure === "foreign graph root"
        ? await buildIssue1651ImportedModuleCanvasEditFixture(false)
        : null;
      const source = importedFixture?.source ?? "nui 1\npoint A = coordinate(x: 0, y: 0)\n";
      const hostDocumentUri = importedFixture ? issue1651RootDocumentUri : "file:///workspace/root.nui";
      const documentVersion = importedFixture ? issue1651DocumentVersion : 1;
      render(<VSCodeAppForTest api={api} />);
      const send = async (data: unknown) => {
        await act(async () => {
          window.dispatchEvent(new MessageEvent("message", { data }));
        });
      };
      await send({ type: "replaceTextDocument", sourceText: source, documentVersion, hostDocumentUri });
      if (importedFixture) {
        const foreignPublication = structuredClone(importedFixture.publication);
        const foreignRootUri = "file:///workspace/other-root.nui";
        foreignPublication.hostDocumentUri = foreignRootUri;
        foreignPublication.graph.rootDocumentId = foreignRootUri;
        foreignPublication.graph.rootSource.documentId = foreignRootUri;
        await send(foreignPublication);
      }

      if (failure === "document version conflict") {
        await send({
          type: "canvasFreePointAtPointer",
          requestId: 16652,
          documentVersion: documentVersion + 1,
          pointer: { x: 5, y: -3 },
          sourcePosition: { documentVersion: documentVersion + 1, line: 1, character: 0 }
        });
        expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
          type: "canvasFreePointAtPointerResult",
          requestId: 16652,
          status: "rejected"
        }));
        const rejectionResult = api.postMessage.mock.calls.map(([message]) => message)
          .find((message) => message?.type === "canvasFreePointAtPointerResult");
        expect(rejectionResult).toMatchObject({
          requestId: 16652,
          status: "rejected",
          rejectionReason: useCadUiStore.getState().commandErrorMessage
        });
      } else {
        await send({
          type: "canvasCoordinatePointCreationStart",
          requestId: 16653,
          documentVersion,
          hostDocumentUri: failure === "foreign Host URI" ? "file:///workspace/other.nui" : hostDocumentUri
        });
        expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
          type: "canvasCoordinatePointCreationStartResult",
          requestId: 16653,
          status: "rejected"
        }));
      }

      expect(useCadDocumentStore.getState().sourceText).toBe(source);
      expect(api.postMessage.mock.calls.map(([message]) => message).filter((message) => message?.type === "canvasCommit"))
        .toEqual([]);
      expect(useCadUiStore.getState().commandErrorMessage).not.toBeNull();
    }
  );

  it("rejects stale document versions and patches from exact Host Source when the graph Source projection drifts", async () => {
    const api = { postMessage: vi.fn() };
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(false);
    const stalePublication = structuredClone(fixture.publication);
    const sourceEditing = stalePublication.canvasRuntime?.modulePresentation.sourceEditing;
    if (!sourceEditing) throw new Error("missing Issue 1651 source-editing projection");
    sourceEditing.sourceText = `${fixture.source}\n// stale graph Source`;
    render(<VSCodeAppForTest api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "replaceTextDocument",
          sourceText: fixture.source,
          documentVersion: issue1651DocumentVersion,
          hostDocumentUri: issue1651RootDocumentUri
        }
      }));
      window.dispatchEvent(new MessageEvent("message", { data: stalePublication }));
    });
    api.postMessage.mockClear();
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCoordinatePointCreationStart", requestId: 16511, documentVersion: issue1651DocumentVersion, hostDocumentUri: issue1651RootDocumentUri }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCoordinatePointCreationStart", requestId: 16512, documentVersion: issue1651DocumentVersion + 1, hostDocumentUri: issue1651RootDocumentUri }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasFreePointAtPointer",
          requestId: 1652,
          documentVersion: issue1651DocumentVersion + 1,
          pointer: { x: 1, y: 2 },
          sourcePosition: {documentVersion:issue1651DocumentVersion,line:fixture.source.split("\n").length-1,character:fixture.source.split("\n").at(-1)!.length }
        }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasFreePointAtPointer",
          requestId: 1653,
          documentVersion: issue1651DocumentVersion,
          pointer: { x: 1, y: 2 },
          sourcePosition: {documentVersion:issue1651DocumentVersion,line:fixture.source.split("\n").length-1,character:fixture.source.split("\n").at(-1)!.length }
        }
      }));
    });

    const committedSource = useCadDocumentStore.getState().sourceText;
    expect(committedSource).not.toBe(fixture.source);
    expect(committedSource.startsWith(fixture.source)).toBe(true);
    const commits = api.postMessage.mock.calls.map(([message]) => message).filter(message => message?.type === "canvasCommit");
    expect(commits).toHaveLength(1);
    expect(commits[0]).toMatchObject({
      hostDocumentUri: issue1651RootDocumentUri,
      expectedDocumentVersion: issue1651DocumentVersion,
      sourceText: committedSource
    });
    expect(commits[0]).not.toHaveProperty("graphAuthority");
    expect(api.postMessage.mock.calls.map(([message]) => message).filter(message => message?.type === "canvasFreePointAtPointerResult"))
      .toEqual([expect.objectContaining({ requestId: 1652, status: "rejected", documentVersion: issue1651DocumentVersion })]);
  });

  it.each(["different URI", "stale documentVersion"] as const)(
    "#1651 rejects coordinate creation for %s with visible feedback and unchanged Source",
    async (failure) => {
      const api = { postMessage: vi.fn() };
      const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(false);
      const hostSource = fixture.source;
      let requestedVersion = issue1651DocumentVersion;
      let publication: VscodeMultiDocumentGraphPublication = fixture.publication;
      if (failure === "different URI") {
        const otherDocumentGraph = await buildIssue1651ImportedModuleCanvasEditFixture(false, "file:///workspace/other-root.nui");
        publication = otherDocumentGraph.publication;
      } else if (failure === "stale documentVersion") {
        requestedVersion += 1;
      }

      render(<VSCodeAppForTest api={api} />);
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: {
            type: "replaceTextDocument",
            sourceText: hostSource,
            documentVersion: issue1651DocumentVersion,
            hostDocumentUri: issue1651RootDocumentUri
          }
        }));
        window.dispatchEvent(new MessageEvent("message", { data: publication }));
      });
      api.postMessage.mockClear();
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: {
            type: "canvasCoordinatePointCreationStart",
            requestId: 16520,
            documentVersion: requestedVersion,
            hostDocumentUri: issue1651RootDocumentUri
          }
        }));
        window.dispatchEvent(new MessageEvent("message", {
          data: {
            type: "canvasFreePointAtPointer",
            requestId: 16521,
            documentVersion: requestedVersion,
            pointer: { x: 4, y: 5 },
            sourcePosition: {documentVersion:requestedVersion,line:6,character:0}
          }
        }));
      });

      expect(useCadDocumentStore.getState().sourceText).toBe(hostSource);
      expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "canvasCoordinatePointCreationStartResult",
        requestId: 16520,
        status: "rejected",
        errorMessage: expect.any(String)
      }));
      expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "canvasFreePointAtPointerResult",
        requestId: 16521,
        status: "rejected"
      }));
      expect(useCadUiStore.getState().commandErrorMessage).toEqual(expect.any(String));
      if (failure !== "stale documentVersion") {
        expect(drawingCanvasProps.multiDocumentRuntimePresentation).toBeNull();
      }
    }
  );

  it.each(["stale graph", "missing dependency", "invalid Source"] as const)(
    "inserts an independent point from current root Source with a %s",
    async (failure) => {
      const api = { postMessage: vi.fn() };
      const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(false);
      const hostSource = failure === "invalid Source" ? `${fixture.source}\npoint Broken =` : fixture.source;
      let publication: VscodeMultiDocumentGraphPublication = fixture.publication;
      if (failure === "stale graph") {
        publication = {
          type: "multiDocumentGraphPublication",
          documentVersion: issue1651DocumentVersion,
          status: "invalidated",
          hostDocumentUri: issue1651RootDocumentUri,
          graph: null
        };
      } else if (failure === "missing dependency") {
        const invalid = structuredClone(fixture.publication);
        invalid.graph.valid = false;
        invalid.canvasRuntime = null;
        invalid.graph.diagnostics = [{
          code: "import-missing",
          message: "Missing imported Module dependency",
          location: { source: { kind: "root-current", documentId: issue1651RootDocumentUri, sourceRevision: 37 }, range: { from: 0, to: 1 } },
          relatedLocations: []
        }];
        publication = invalid;
      }

      render(<VSCodeAppForTest api={api} />);
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: {
            type: "replaceTextDocument",
            sourceText: hostSource,
            documentVersion: issue1651DocumentVersion,
            hostDocumentUri: issue1651RootDocumentUri
          }
        }));
        window.dispatchEvent(new MessageEvent("message", { data: publication }));
      });
      api.postMessage.mockClear();
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: {
            type: "canvasFreePointAtPointer",
            requestId: 16522,
            documentVersion: issue1651DocumentVersion,
            pointer: { x: 4, y: 5 },
            sourcePosition: { documentVersion: issue1651DocumentVersion, line: hostSource.split("\n").length-1,character:hostSource.split("\n").at(-1)!.length }
          }
        }));
      });

      const committedSource = useCadDocumentStore.getState().sourceText;
      expect(committedSource).not.toBe(hostSource);
      expect(committedSource.startsWith(hostSource)).toBe(true);
      expect(committedSource.slice(hostSource.length)).toContain("point = coordinate(");
      const commits = api.postMessage.mock.calls.map(([message]) => message)
        .filter((message) => message?.type === "canvasCommit");
      expect(commits).toHaveLength(1);
      expect(commits[0]).toMatchObject({
        hostDocumentUri: issue1651RootDocumentUri,
        expectedDocumentVersion: issue1651DocumentVersion,
        sourceText: committedSource
      });
      expect(commits[0]).not.toHaveProperty("graphAuthority");
      expect(useCadUiStore.getState().commandErrorMessage).toBeNull();
    }
  );

  it("#1651 reports a rejected graph-backed Canvas commit without changing current Source", async () => {
    const api = { postMessage: vi.fn() };
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(false);
    render(<VSCodeAppForTest api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "replaceTextDocument",
          sourceText: fixture.source,
          documentVersion: issue1651DocumentVersion,
          hostDocumentUri: issue1651RootDocumentUri
        }
      }));
      window.dispatchEvent(new MessageEvent("message", { data: fixture.publication }));
    });
    api.postMessage.mockClear();

    act(() => drawingCanvasProps.postCanvasCommit?.(-16519));
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasCommitResult",
          operationId: -16519,
          status: "rejected",
          documentVersion: issue1651DocumentVersion
        }
      }));
    });

    expect(useCadDocumentStore.getState().sourceText).toBe(fixture.source);
    expect(useCadUiStore.getState().commandErrorMessage).toEqual(expect.any(String));
  });

  it("transfers the selected root runtime identity with its current Source range", async () => {
    const source = "nui 1\npoint Root = coordinate(x: 20, y: 10)";
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
      }));
    });

    publishAllCurrentElementsAsPresented();
    const root = useCadDocumentStore.getState().elements.find((element) => element.name === "Root");
    expect(root).toBeDefined();
    if (!root) return;
    await act(async () => { useCadUiStore.getState().setSelectedElementId(root.id); });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: observedOrdinaryDefinitionRequest(api, 9043)
      }));
    });

    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasSourceDefinitionResult",
      requestId: 9043,
      documentVersion: 7,
      runtimeElementId: root.id,
      range: {
        from: source.indexOf("Root"),
        to: source.indexOf("Root") + "Root".length
      }
    });
  });

  it("sends graph-projected Canvas IDs for imported roots even when local compile IDs differ", async () => {
    const source = [
      "nui 1",
      'import "./scalar-knot-probe.nui" as probe',
      "namespace test {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 20, y: 0)",
      "  point M = coordinate(x: 10, y: 5)",
      "  const bulge: number = 4(step: 0.1)",
      "  curve C = bezier(",
      "    start: A,",
      "    end: B,",
      "    startAngle: 30,",
      "    startLength: bulge,",
      "    endAngle: 150,",
      "    endLength: bulge,",
      "    intermediates: [",
      "      knot(point: M, angle: 0, incoming: bulge, outgoing: bulge),",
      "    ],",
      "  )",
      "}"
    ].join("\n");
    const graphCompiled = compileFreshCanonicalText(source).doc;
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
      }));
    });

    const localElements = useCadDocumentStore.getState().elements;
    const graphElements = graphCompiled.document.elements;
    const localPoint = localElements.find((element) => element.name === "A");
    const localCurve = localElements.find((element) => element.name === "C");
    const graphPoint = graphElements.find((element) => element.name === "A");
    const graphCurve = graphElements.find((element) => element.name === "C");
    expect(localPoint).toBeDefined();
    expect(localCurve).toBeDefined();
    expect(graphPoint).toBeDefined();
    expect(graphCurve).toBeDefined();
    if (!localPoint || !localCurve || !graphPoint || !graphCurve) return;
    expect(localPoint.id).not.toBe(graphPoint.id);
    expect(localCurve.id).not.toBe(graphCurve.id);

    const identityPublication = multiDocumentRuntimePublicationFor(
      source,
      7,
      37,
      37,
      graphElements
    );
    if (identityPublication.status !== "current" || !identityPublication.canvasRuntime) {
      throw new Error("missing graph identity publication fixture");
    }
    identityPublication.canvasRuntime.identityOnly = true;
    identityPublication.canvasRuntime.sourceElementRuntimeIdsByStatementIndex = [
      ...(graphCompiled.statementMap?.elementIdByStatementIndex ?? [])
    ];

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: identityPublication
      }));
    });

    expect(drawingCanvasProps.multiDocumentRuntimePresentation).toBeNull();
    for (const [requestId, localElement, graphElement] of [
      [9044, localPoint, graphPoint],
      [9045, localCurve, graphCurve]
    ] as const) {
      useCadUiStore.setState({
        selectedElementId: localElement.id,
        selectedElementIds: [localElement.id],
        selectionAnchorElementId: localElement.id,
        selectionSubject: { kind: "elements" },
        canvasSelectionEligibleElementIds: new Set([localElement.id])
      });
      await act(async () => {});
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: observedOrdinaryDefinitionRequest(api, requestId)
        }));
      });
      expect(api.postMessage).toHaveBeenCalledWith({
        type: "canvasSourceDefinitionResult",
        requestId,
        documentVersion: 7,
        runtimeElementId: graphElement.id,
        range: {
          from: source.indexOf(`${localElement.name} =`),
          to: source.indexOf(`${localElement.name} =`) + localElement.name.length
        }
      });
    }

    useCadUiStore.setState({
      selectedElementId: "wrong-local-runtime-id",
      selectedElementIds: ["wrong-local-runtime-id"],
      selectionAnchorElementId: "wrong-local-runtime-id",
      selectionSubject: { kind: "elements" },
      canvasSelectionEligibleElementIds: new Set(["wrong-local-runtime-id"])
    });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasSourceDefinitionRequest", requestId: 9046 }
      }));
    });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasSourceDefinitionResult",
      requestId: 9046,
      documentVersion: null,
      runtimeElementId: null,
      range: null
    });

    identityPublication.canvasRuntime.rootSourceRevision = 38;
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: identityPublication }));
    });
    useCadUiStore.setState({
      selectedElementId: localPoint.id,
      selectedElementIds: [localPoint.id],
      selectionAnchorElementId: localPoint.id,
      selectionSubject: { kind: "elements" },
      canvasSelectionEligibleElementIds: new Set([localPoint.id])
    });
    await act(async () => {});
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: observedOrdinaryDefinitionRequest(api, 9047)
      }));
    });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasSourceDefinitionResult",
      requestId: 9047,
      documentVersion: 7,
      runtimeElementId: null,
      range: {
        from: source.indexOf("A ="),
        to: source.indexOf("A =") + 1
      }
    });
  });

  it("reveals a genuine imported caller from graph runtime authority without local compiled-document currentness", async () => {
    const fixture = await buildImportedRevealFreshnessFixture();
    const publication = { ...fixture.publication, hostDocumentUri: fixture.publication.graph.rootDocumentId };
    const api = { postMessage: vi.fn() };
    const runtimeElements = fixture.runtimePresentation.elements;
    const runtimeGeometry = new Map(
      runtimeElements
        .filter((element) => element.type === "freePoint")
        .map((element, index) => [element.id, {
          kind: "point" as const,
          elementId: element.id,
          name: element.name,
          x: index,
          y: 0
        }])
    );
    drawingCanvasProps.evaluation = {
      computedGeometry: runtimeGeometry,
      preMutationGeometry: new Map(),
      instanceBaseGeometry: new Map(),
      errors: [],
      warnings: [],
      evaluatedElementIds: new Set(runtimeElements.map((element) => element.id)),
      effectiveEnabledElementIds: new Set(runtimeElements.map((element) => element.id)),
      effectiveVisibleElementIds: new Set(runtimeElements.map((element) => element.id))
    };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "replaceTextDocument",
          sourceText: importedRevealRootSource,
          documentVersion: importedRevealDocumentVersion,
          hostDocumentUri: publication.hostDocumentUri
        }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: publication
      }));
    });

    const webviewCompilerRevision = useCadDocumentStore.getState().currentSourceRevision;
    expect(webviewCompilerRevision).not.toBe(importedRevealGraphRootSourceRevision);
    const diagnosticState = useCadDocumentStore.getState();
    expect(diagnosticState.sourceText).toBe(importedRevealRootSource);
    expect(diagnosticState.doc.spans.sourceMap.source).not.toBe(importedRevealRootSource);
    expect(diagnosticState.currentSourceRevision).not.toBe(importedRevealGraphRootSourceRevision);
    const statementOwnerTarget = fixture.target;
    if (statementOwnerTarget.kind !== "statement-owner") throw new Error("expected imported statement-owner target");
    const rootDirect = fixture.compiled.moduleMaterialization!.executionStatements.find((entry) =>
      entry.type === "moduleInstance" &&
      entry.sourceStatementIndex === statementOwnerTarget.sourceStatementIndex &&
      String(entry.origin?.sourceDocumentId) === fixture.publication.graph.rootDocumentId
    );
    expect(rootDirect).toBeDefined();
    const runtimeProjection = projectDslRevealRuntimeStatementOwner(
      fixture.compiled,
      statementOwnerTarget.sourceStatementIndex,
      fixture.publication.graph.rootDocumentId
    );
    expect(runtimeProjection).toEqual({ candidates: [rootDirect!.runtimeElementId] });
    const expectedRuntimeElementId = rootDirect!.runtimeElementId;
    expect(canvasNavigationFreshnessFor({
      authoritativeDocumentAvailable: true,
      graphBackedRequest: true,
      documentVersion: importedRevealDocumentVersion,
      normalizedSource: importedRevealRootSource,
      sourceRevision: importedRevealGraphRootSourceRevision,
      graphRevision: importedRevealGraphRevision,
      publication,
      runtimePresentation: fixture.runtimePresentation
    })).toEqual({ status: "ready" });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasNavigationRequest",
          requestId: 9041,
          documentVersion: importedRevealDocumentVersion,
          normalizedSourceOffset: importedRevealRootSource.indexOf("Direct"),
          sourceTarget: fixture.target,
          sourceRevision: importedRevealGraphRootSourceRevision,
          graphRevision: importedRevealGraphRevision,
          runtimeProjection
        }
      }));
    });

    expect(useCadUiStore.getState().selectedElementId).toBe(expectedRuntimeElementId);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([expectedRuntimeElementId]);
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 9041,
      status: "resolved",
      degradations: []
    });
  });

  it("selects, fits, and focuses the ordinary current-root line in a real graph publication (#1799)", async () => {
    const source = importedRevealRootSource + "\nline L = segment(start: (0, 40), end: (20, 40))";
    const fixture = await buildImportedRevealFreshnessFixture(source, "L = segment");
    const publication = { ...fixture.publication, hostDocumentUri: fixture.publication.graph.rootDocumentId };
    if (fixture.target.kind !== "statement-owner") throw new Error("expected ordinary statement owner");
    const { compiled } = fixture;
    if (!compiled.document || !compiled.statementMap || !compiled.majorVersion) throw new Error("missing compiled root");
    const id = compiled.statementMap.elementIdByStatementIndex.get(fixture.target.sourceStatementIndex)!;
    const elements = fixture.runtimePresentation.elements;
    expect(elements.find((element) => element.id === id)?.name).toBe("L");
    const evaluationEngine = await vi.importActual<typeof import("../geometry/evaluationEngine")>("../geometry/evaluationEngine");
    const productionContext = await vi.importActual<typeof import("../geometry/productionEvaluationContext")>("../geometry/productionEvaluationContext");
    drawingCanvasProps.evaluation = evaluationEngine.evaluateElementsReference(elements, productionContext.buildEvaluationOptions({
      compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
      evaluationLimitIndex: undefined
    }));
    expect(drawingCanvasProps.evaluation.computedGeometry.get(id)).toMatchObject({
      kind: "line", start: { x: 0, y: 40 }, end: { x: 20, y: 40 }
    });
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    const canvas = screen.getByTestId("canvas");
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });
    const requestId = 1799;
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: {
        type: "replaceTextDocument",
        sourceText: source,
        documentVersion: importedRevealDocumentVersion,
        hostDocumentUri: publication.hostDocumentUri
      } }));
      window.dispatchEvent(new MessageEvent("message", { data: publication }));
    });
    useCadUiStore.getState().setCanvasViewport({ panX: 0, panY: 0, zoom: 1 });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: {
        type: "canvasNavigationRequest",
        requestId,
        documentVersion: importedRevealDocumentVersion,
        normalizedSourceOffset: source.indexOf("L = segment"),
        sourceTarget: fixture.target,
        sourceRevision: importedRevealGraphRootSourceRevision,
        graphRevision: importedRevealGraphRevision,
        runtimeProjection: { candidates: [id] }
      } }));
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([id]);
    expect(useCadUiStore.getState().canvasViewport).toEqual({ panX: -18, panY: 72, zoom: 1.8 });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult", requestId, status: "resolved", degradations: []
    });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: "focusCanvas", requestId } }));
    });
    expect(document.activeElement).toBe(canvas);
    expect(api.postMessage).toHaveBeenCalledWith({ type: "canvasNavigationResult", requestId, status: "focused" });
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
  });

  it.each([false, true])("#1799 selects the graph semantic reference, with existing hidden-target fallback (hidden=%s)", async hidden => {
    const source = importedRevealRootSource +
      `\n${hidden ? "layer HiddenLayer\n" : ""}point A${hidden ? " in HiddenLayer" : ""} = coordinate(x: 13, y: 25)\npoint B = offset(from: A, dx: 20, dy: 0)`;
    const referenceText = "A, dx";
    const fixture = await buildImportedRevealFreshnessFixture(source, referenceText);
    const publication = { ...fixture.publication, hostDocumentUri: fixture.publication.graph.rootDocumentId };
    expect(fixture.target).toMatchObject({ kind: "semantic", semantic: { referenceText: "A" } });
    const { compiled } = fixture;
    if (!compiled.document || !compiled.statementMap || !compiled.majorVersion) throw new Error("missing compiled root");
    const elements = fixture.runtimePresentation.elements;
    const a = elements.find(element => element.name === "A")!;
    const b = elements.find(element => element.name === "B")!;
    const evaluationEngine = await vi.importActual<typeof import("../geometry/evaluationEngine")>("../geometry/evaluationEngine");
    const productionContext = await vi.importActual<typeof import("../geometry/productionEvaluationContext")>("../geometry/productionEvaluationContext");
    drawingCanvasProps.evaluation = evaluationEngine.evaluateElementsReference(elements, productionContext.buildEvaluationOptions({
      compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
      evaluationLimitIndex: undefined
    }));
    expect(drawingCanvasProps.evaluation.computedGeometry.get(a.id)).toMatchObject({ kind: "point", x: 13, y: 25 });
    expect(drawingCanvasProps.evaluation.computedGeometry.get(b.id)).toMatchObject({ kind: "point", x: 33, y: 25 });
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: {
        type: "replaceTextDocument", sourceText: source, documentVersion: importedRevealDocumentVersion,
        hostDocumentUri: publication.hostDocumentUri
      } }));
      window.dispatchEvent(new MessageEvent("message", { data: publication }));
    });
    expect(useCadDocumentStore.getState().doc.spans.sourceMap.source).not.toBe(source);
    if (hidden) {
      const layerPresentation = projectCanvasLayerPresentation({
        compiledDocument: compiled, elements, sourceDocuments: fixture.runtimePresentation.layerSourceDocuments,
        moduleMaterialization: fixture.runtimePresentation.revealMaterialization,
        evaluation: drawingCanvasProps.evaluation, sourceVisibility: true
      });
      const row = layerPresentation.layers.find(layer=>layer.name==="HiddenLayer")!;
      expect(row).toBeDefined();
      // The renderer in this test is mocked; model its acknowledged view choice.
      act(()=>useCadUiStore.setState({canvasLayerViewOverrides:new Map([[row.id,{rowId:row.id,sourceVisible:true,visible:false}]])}));
    }
    const request = {
      type: "canvasNavigationRequest",
      documentVersion: importedRevealDocumentVersion,
      normalizedSourceOffset: source.indexOf(referenceText),
      sourceTarget: fixture.target,
      sourceRevision: importedRevealGraphRootSourceRevision,
      graphRevision: importedRevealGraphRevision,
      runtimeProjection: { candidates: [a.id], ownerCandidates: [b.id], unresolvedCause: "unresolved" }
    };
    const send = async (data: object) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data })));
    };
    await send({ ...request, requestId: 17991, sourceRevision: request.sourceRevision - 1 });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult", requestId: 17991, status: "failed", reason: "source-mismatch"
    });
    expect(useCadUiStore.getState().selectedElementId).toBeNull();
    await send({ ...request, requestId: 17992, runtimeProjection: { candidates: [a.id] } });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult", requestId: 17992, status: "failed", reason: "source-mismatch"
    });
    await send({ ...request, requestId: 17993 });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([hidden ? b.id : a.id]);
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult", requestId: 17993, status: "resolved",
      degradations: hidden ? [{ kind: "owner-fallback", cause: "hidden", referenceText: "A" }] : []
    });
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
  });

  it("fails closed for an imported statement-owner request without its graph runtime projection", async () => {
    const fixture = await buildImportedRevealFreshnessFixture();
    const publication = { ...fixture.publication, hostDocumentUri: fixture.publication.graph.rootDocumentId };
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "replaceTextDocument",
          sourceText: importedRevealRootSource,
          documentVersion: importedRevealDocumentVersion,
          hostDocumentUri: publication.hostDocumentUri
        }
      }));
      window.dispatchEvent(new MessageEvent("message", { data: publication }));
    });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasNavigationRequest",
          requestId: 9042,
          documentVersion: importedRevealDocumentVersion,
          normalizedSourceOffset: importedRevealRootSource.indexOf("Direct"),
          sourceTarget: fixture.target,
          sourceRevision: importedRevealGraphRootSourceRevision,
          graphRevision: importedRevealGraphRevision
        }
      }));
    });

    expect(useCadUiStore.getState().selectedElementId).toBeNull();
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 9042,
      status: "failed",
      reason: "source-mismatch"
    });
  });

  it("fails closed when the host runtime source revision disagrees with the graph root", async () => {
    const source = sourceForSelectionChronology(0);
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7, hostDocumentUri: "file:///workspace/root.nui" }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "webviewAuthoritativeDocumentReady", documentVersion: 7 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: multiDocumentRuntimePublicationFor(
          source,
          7,
          37,
          38,
          useCadDocumentStore.getState().elements
        )
      }));
    });

    expect(drawingCanvasProps.multiDocumentRuntimePresentation).toBeNull();
  });

  it("keeps the Rust transport alive across benchmark configuration and disposes it on unmount", async () => {
    const dispose = vi.spyOn(VscodeRustTransport.prototype, "dispose");
    const api = { postMessage: vi.fn() };
    const view = render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "benchmarkConfig", config: {} }
      }));
    });

    expect(dispose).not.toHaveBeenCalled();
    view.unmount();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("signals Webview readiness once without recompiling the authoritative document for benchmark configuration", async () => {
    const source = sourceForSelectionChronology(0);
    let readyCount = 0;
    const api = {
      postMessage: vi.fn((message: { type?: string }) => {
        if (message.type !== "webviewReady") return;
        readyCount += 1;
        if (readyCount > 2) return;
        queueMicrotask(() => {
          window.dispatchEvent(new MessageEvent("message", {
            data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
          }));
          window.dispatchEvent(new MessageEvent("message", {
            data: { type: "benchmarkConfig", config: { runId: `run-${readyCount}` } }
          }));
        });
      })
    };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const documentAfterInitialSync = useCadDocumentStore.getState();
    const readinessMessages = api.postMessage.mock.calls.filter(([message]) => message.type === "webviewReady");
    expect(readinessMessages).toHaveLength(1);
    expect(readyCount).toBe(1);
    const incarnationId = (readinessMessages[0]![0] as { incarnationId?: string }).incarnationId;
    expect(incarnationId).toEqual(expect.any(String));

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "surfaceFeedbackIncarnationChallenge", challengeId: "canvas-challenge" }
      }));
    });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "surfaceFeedbackIncarnationAcknowledgement",
      challengeId: "canvas-challenge",
      incarnationId
    });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "benchmarkConfig", config: { runId: "repeated-1" } }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "benchmarkConfig", config: { runId: "repeated-2" } }
      }));
    });

    expect(api.postMessage.mock.calls.filter(([message]) => message.type === "webviewReady")).toHaveLength(1);
    expect(useCadDocumentStore.getState().sourceRevision).toBe(documentAfterInitialSync.sourceRevision);
    expect(useCadDocumentStore.getState().compiledDocumentRevision).toBe(documentAfterInitialSync.compiledDocumentRevision);
  });

  it("passes the VSCodeApp-owned Reference Pick authority through the Canvas boundary", async () => {
    const source = sourceForSelectionChronology(0);
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
      }));
    });

    const currentReferencePickAuthorityFor = drawingCanvasProps.currentReferencePickAuthorityFor;
    expect(currentReferencePickAuthorityFor).not.toBeNull();
    expect(currentReferencePickAuthorityFor!(7)).toEqual({
      documentVersion: 7,
      normalizedSource: source
    });
    expect(currentReferencePickAuthorityFor!(6)).toBeNull();
  });

  it("passes coalesced Source transport to both automatic hooks and keeps Reference Pick immediate", async () => {
    const source = "nui 1\npoint P = coordinate(x: 0, y: 0)";
    const api = { postMessage: vi.fn() };
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    const automaticSourceEvaluate = vi.spyOn(VscodeRustTransport.prototype, "evaluateSource");
    const immediateEvaluate = vi.spyOn(VscodeRustTransport.prototype, "evaluate");
    const referencePickEvaluation = vi.spyOn(evaluationEngineRouting, "evaluateElementsWithEngine");
    const view = render(<VSCodeAppForTest api={api} />);
    try {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
        }));
      });

      expect(evaluationTransportCapture.local).toBeTypeOf("function");
      expect(evaluationTransportCapture.multiDocument).toBeTypeOf("function");
      expect(evaluationTransportCapture.multiDocument).not.toBe(evaluationTransportCapture.local);
      const automaticTransport = evaluationTransportCapture.local as (input: { elements: [] }) => Promise<unknown>;
      const automaticPromise = automaticTransport({ elements: [] });
      void automaticPromise.catch(() => undefined);
      expect(automaticSourceEvaluate).toHaveBeenCalledTimes(1);
      expect(immediateEvaluate).not.toHaveBeenCalled();
      expect(api.postMessage.mock.calls.filter(([message]) => message.type === "rustEvaluationRequest")).toEqual([
        [expect.objectContaining({ type: "rustEvaluationRequest", id: 1 })]
      ]);

      const compiled = effectiveCompiledDocument(useCadDocumentStore.getState());
      expect(compiled).not.toBeNull();
      const pickPromise = drawingCanvasProps.evaluateReferencePickCandidate!(compiled!);
      void pickPromise.catch(() => undefined);
      expect(referencePickEvaluation).toHaveBeenCalledTimes(1);
      expect(automaticSourceEvaluate).toHaveBeenCalledTimes(1);
      const immediateTransport = referencePickEvaluation.mock.calls[0][2];
      expect(immediateTransport).toBeTypeOf("function");
      expect(immediateTransport).not.toBe(automaticTransport);
      const directPromise = immediateTransport!({ elements: [] });
      void directPromise.catch(() => undefined);
      expect(immediateEvaluate).toHaveBeenCalledTimes(1);

      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "rustEvaluationResponse", id: 1, payload: { source: "resolved" } }
        }));
      });
      const requests = api.postMessage.mock.calls
        .map(([message]) => message)
        .filter(message => message.type === "rustEvaluationRequest");
      expect(requests).toHaveLength(2);
      expect(requests[0]).toMatchObject({ type: "rustEvaluationRequest", id: 1 });
      expect(requests[1]).toMatchObject({ type: "rustEvaluationRequest", id: expect.any(Number) });
      await expect(automaticPromise).resolves.toEqual({ source: "resolved" });
      view.unmount();
      await expect(directPromise).rejects.toThrow("disposed");
    } finally {
      view.unmount();
      vi.unstubAllEnvs();
    }
  });

  it("keeps Reference Pick authority on exact current Source text while the compiled document is last-good", async () => {
    const valid = sourceForSelectionChronology(0);
    const fatal = `${valid}\nconst X: number = `;
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: valid, documentVersion: 7 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: fatal, documentVersion: 8, reason: "edit" }
      }));
    });

    expect(useCadDocumentStore.getState().docText).toBe(valid);
    expect(drawingCanvasProps.currentReferencePickAuthorityFor!(8)).toEqual({
      documentVersion: 8,
      normalizedSource: fatal
    });
  });

  it("applies native conversion success to exactly the reported Canvas targets", async () => {
    const source = sourceForSelectionChronology(0);
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
      }));
    });

    const elements = useCadDocumentStore.getState().elements;
    const first = elements.find((element) => element.name === "A")!;
    const second = elements.find((element) => element.name === "B")!;
    const sourceOwners = sourceOwnerByRuntimeElementId(useCadDocumentStore.getState().doc);
    const secondSourceStatementIndex = sourceOwners.get(second.id)!.sourceStatementIndex;
    useCadUiStore.getState().setCanvasSelectionEligibility(elements, new Set(elements.map((element) => element.id)));

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "coordinatePointConversionSelection",
          requestId: 3,
          documentVersion: 7,
          successfulTargetSourceStatementIndexes: [secondSourceStatementIndex]
        }
      }));
    });

    expect(useCadUiStore.getState().selectedElementIds).toEqual([second.id]);
    expect(useCadUiStore.getState().selectedElementId).toBe(second.id);
    expect(useCadUiStore.getState().selectedElementIds).not.toContain(first.id);
  });

  it("defers native conversion selection until the matching authoritative Source version", async () => {
    const source = sourceForSelectionChronology(0);
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
      }));
    });

    const elements = useCadDocumentStore.getState().elements;
    const first = elements.find((element) => element.name === "A")!;
    const second = elements.find((element) => element.name === "B")!;
    const sourceOwners = sourceOwnerByRuntimeElementId(useCadDocumentStore.getState().doc);
    const secondSourceStatementIndex = sourceOwners.get(second.id)!.sourceStatementIndex;
    const firstSourceStatementIndex = sourceOwners.get(first.id)!.sourceStatementIndex;
    useCadUiStore.getState().setCanvasSelectionEligibility(elements, new Set(elements.map((element) => element.id)));

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "coordinatePointConversionSelection",
          requestId: 4,
          documentVersion: 8,
          successfulTargetSourceStatementIndexes: [secondSourceStatementIndex]
        }
      }));
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([]);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: source, documentVersion: 8, reason: "edit" }
      }));
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([second.id]);
    expect(useCadUiStore.getState().selectedElementId).toBe(second.id);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "coordinatePointConversionSelection",
          requestId: 5,
          documentVersion: 7,
          successfulTargetSourceStatementIndexes: [firstSourceStatementIndex]
        }
      }));
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([second.id]);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "coordinatePointConversionSelection",
          requestId: 6,
          documentVersion: 9,
          successfulTargetSourceStatementIndexes: [firstSourceStatementIndex]
        }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: source, documentVersion: 10, reason: "edit" }
      }));
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([second.id]);
  });

  it("repairs Canvas selection to the post-edit runtime ID after coordinate conversion", async () => {
    const preEditSource = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const postEditSource = preEditSource.replace(
      "point Target = coordinate(x: 10, y: 5)",
      "point Target = offset(from: Base, dx: 10, dy: 5)"
    );
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: preEditSource, documentVersion: 1 }
      }));
    });
    const preEditState = useCadDocumentStore.getState();
    const preEditTarget = preEditState.elements.find((element) => element.name === "Target")!;
    const preEditOwner = sourceOwnerByRuntimeElementId(preEditState.doc).get(preEditTarget.id)!;
    useCadUiStore.getState().setCanvasSelectionEligibility(
      preEditState.elements,
      new Set(preEditState.elements.map((element) => element.id))
    );

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "coordinatePointConversionSelection",
          requestId: 701,
          documentVersion: 2,
          successfulTargetSourceStatementIndexes: [preEditOwner.sourceStatementIndex]
        }
      }));
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([]);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: postEditSource, documentVersion: 2, reason: "edit" }
      }));
    });

    const postEditState = useCadDocumentStore.getState();
    const postEditTarget = postEditState.elements.find((element) => element.name === "Target")!;
    expect(postEditTarget.type).toBe("offsetPoint");
    expect(postEditTarget.id).toBe(preEditTarget.id);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([postEditTarget.id]);
    expect(useCadUiStore.getState().selectedElementId).toBe(postEditTarget.id);
    expect(useCadUiStore.getState().selectedElementIds).toContain(preEditTarget.id);
  });

  it("preserves successful Canvas target order while excluding skipped members", async () => {
    const preEditSource = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point First = coordinate(x: 10, y: 5)",
      "point Skipped = coordinate(x: 20, y: 5)",
      "point Last = coordinate(x: 30, y: 5)"
    ].join("\n");
    const postEditSource = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point First = offset(from: Base, dx: 10, dy: 5)",
      "point Skipped = coordinate(x: 20, y: 5)",
      "point Last = polar(from: Base, angle: 45, distance: 30)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: preEditSource, documentVersion: 1 }
      }));
    });
    const preEditState = useCadDocumentStore.getState();
    const preEditOwners = sourceOwnerByRuntimeElementId(preEditState.doc);
    const firstSourceStatementIndex = preEditOwners.get(
      preEditState.elements.find((element) => element.name === "First")!.id
    )!.sourceStatementIndex;
    const lastSourceStatementIndex = preEditOwners.get(
      preEditState.elements.find((element) => element.name === "Last")!.id
    )!.sourceStatementIndex;

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "coordinatePointConversionSelection",
          requestId: 702,
          documentVersion: 2,
          successfulTargetSourceStatementIndexes: [lastSourceStatementIndex, firstSourceStatementIndex]
        }
      }));
    });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: postEditSource, documentVersion: 2, reason: "edit" }
      }));
    });

    const postEditElements = useCadDocumentStore.getState().elements;
    const postEditFirst = postEditElements.find((element) => element.name === "First")!;
    const postEditSkipped = postEditElements.find((element) => element.name === "Skipped")!;
    const postEditLast = postEditElements.find((element) => element.name === "Last")!;
    expect(useCadUiStore.getState().selectedElementIds).toEqual([postEditLast.id, postEditFirst.id]);
    expect(useCadUiStore.getState().selectedElementId).toBe(postEditFirst.id);
    expect(useCadUiStore.getState().selectedElementIds).not.toContain(postEditSkipped.id);
  });

  it("fails closed without partial Canvas selection when a Source owner is missing", async () => {
    const preEditSource = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const postEditSource = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: preEditSource, documentVersion: 1 }
      }));
    });
    const preEditState = useCadDocumentStore.getState();
    const base = preEditState.elements.find((element) => element.name === "Base")!;
    const target = preEditState.elements.find((element) => element.name === "Target")!;
    const targetSourceStatementIndex = sourceOwnerByRuntimeElementId(preEditState.doc).get(target.id)!.sourceStatementIndex;
    useCadUiStore.getState().setCanvasSelectionEligibility(
      preEditState.elements,
      new Set(preEditState.elements.map((element) => element.id))
    );
    selectElement(base.id);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "coordinatePointConversionSelection",
          requestId: 703,
          documentVersion: 2,
          successfulTargetSourceStatementIndexes: [targetSourceStatementIndex, 99]
        }
      }));
    });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: postEditSource, documentVersion: 2, reason: "edit" }
      }));
    });

    expect(useCadUiStore.getState().selectedElementIds).toEqual([base.id]);
    expect(useCadUiStore.getState().selectedElementId).toBe(base.id);
  });

  it("dispatches Select Instance Canvas messages through the shared command registry", async () => {
    const dispatchCommand = vi.spyOn(commandRegistry, "dispatchCommand").mockReturnValue(false);
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "selectInstance" }
      }));
    });

    expect(dispatchCommand).toHaveBeenCalledWith("selectInstance", expect.objectContaining({
      recordSelectionHistory: true
    }));
  });

  it("routes host Fit Drawing messages through the Canvas-owned Fit operation", async () => {
    const dispatchCommand = vi.spyOn(commandRegistry, "dispatchCommand").mockReturnValue(false);
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "fitDrawing" }
      }));
    });

    expect(dispatchCommand).not.toHaveBeenCalledWith("fitDrawing", expect.anything());
    expect(drawingCanvasProps.fitDrawingOperation).toHaveBeenCalledTimes(1);
  });

  it("selects the owning imported Module instance through the normal Canvas relay", async () => {
    const source = "nui 1\npoint Root = coordinate(x: 0, y: 0)";
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7, hostDocumentUri: "file:///workspace/root.nui" }
      }));
    });

    const rootState = useCadDocumentStore.getState();
    const rootElement = rootState.elements.find((element) => element.type === "freePoint");
    expect(rootElement).toBeDefined();
    if (!rootElement) return;

    const importedInstancePath = ["module-document:file:///workspace/library.nui:live:Panel"];
    const importedInstanceId = materializedRuntimeElementId("moduleInstance", importedInstancePath);
    const importedChildId = materializedRuntimeElementId("moduleBody", [
      ...importedInstancePath,
      "module-document:file:///workspace/library.nui:live:P"
    ]);
    const runtimeElements: CadElement[] = [
      {
        id: importedInstanceId,
        name: "ImportedPanel",
        type: "moduleInstance",
        activity: "visible"
      },
      {
        ...rootElement,
        id: importedChildId,
        name: "ImportedP",
        parentGroupId: importedInstanceId,
        x: 40,
        y: 0
      }
    ];
    const publication = multiDocumentRuntimePublicationFor(
      source,
      7,
      rootState.currentSourceRevision,
      rootState.currentSourceRevision,
      runtimeElements
    );
    if (publication.status !== "current" || !publication.canvasRuntime) return;
    publication.canvasRuntime.modulePresentation = {
      instanceBaseGeometrySnapshots: [{
        instanceId: importedInstanceId,
        endRuntimeIndex: runtimeElements.length,
        descendantIds: [importedChildId]
      }],
      origins: [{
        runtimeElementId: importedChildId,
        kind: "moduleBody",
        instancePath: importedInstancePath,
        runtimeInstancePath: importedInstancePath
      }],
      layerSourceDocuments: []
    };

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: publication }));
    });

    expect(drawingCanvasProps.multiDocumentRuntimePresentation?.elements).toEqual(runtimeElements);
    expect(rootState.elements.some((element) => element.id === importedChildId)).toBe(false);
    useCadUiStore.setState({
      selectedElementId: importedChildId,
      selectedElementIds: [importedChildId],
      selectionAnchorElementId: importedChildId,
      selectionSubject: { kind: "elements" },
      canvasSelectionEligibleElementIds: new Set(runtimeElements.map((element) => element.id))
    });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "selectInstance" }
      }));
    });

    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: importedInstanceId,
      selectedElementIds: [importedInstanceId],
      selectionAnchorElementId: importedInstanceId
    });
  });

  it("rolls back a rejected Canvas free-point commit to the exact Source and selection snapshot", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0, id: a)",
      "point B = coordinate(x: 20, y: 0, id: b)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
      }));
      publishAllCurrentElementsAsPresented();
    });
    const beforeElements = useCadDocumentStore.getState().elements;
    const beforeElementIds = beforeElements.map((element) => element.id);
    const beforeSelection = {
      selectedElementId: useCadUiStore.getState().selectedElementId,
      selectedElementIds: [...useCadUiStore.getState().selectedElementIds],
      selectionAnchorElementId: useCadUiStore.getState().selectionAnchorElementId
    };

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasFreePointAtPointer",
          requestId: 42,
          documentVersion: 7,
          pointer: { x: 12.5, y: -8 },
          sourcePosition: {documentVersion:7,line:source.split("\n").length-1,character:source.split("\n").at(-1)!.length}
        }
      }));
    });

    const locallyInsertedState = useCadDocumentStore.getState();
    const locallyInsertedIds = locallyInsertedState.elements
      .map((element) => element.id)
      .filter((id) => !beforeElementIds.includes(id));
    const locallyInsertedName = locallyInsertedState.elements.find((element) => locallyInsertedIds.includes(element.id))?.name;
    expect(locallyInsertedState.sourceText).not.toBe(source);
    expect(locallyInsertedState.elements).toHaveLength(beforeElements.length + 1);
    expect(locallyInsertedIds).toHaveLength(1);
    expect(locallyInsertedName).toBeTypeOf("string");
    expect(locallyInsertedState.elements.find((element) => element.id === locallyInsertedIds[0])?.type).toBe("freePoint");
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasCommit",
      operationId: 42,
      expectedDocumentVersion: 7,
      sourceText: locallyInsertedState.sourceText
    }));

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasCommitResult",
          operationId: 42,
          status: "rejected",
          documentVersion: 7
        }
      }));
    });

    const rolledBackState = useCadDocumentStore.getState();
    expect(rolledBackState.sourceText).toBe(source);
    expect(rolledBackState.elements.some((element) => element.name === locallyInsertedName)).toBe(false);
    expect({
      selectedElementId: useCadUiStore.getState().selectedElementId,
      selectedElementIds: useCadUiStore.getState().selectedElementIds,
      selectionAnchorElementId: useCadUiStore.getState().selectionAnchorElementId
    }).toEqual(beforeSelection);

    const freePointResults = api.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message?.type === "canvasFreePointAtPointerResult");
    expect(freePointResults).toEqual([{
      type: "canvasFreePointAtPointerResult",
      requestId: 42,
      status: "rejected",
      documentVersion: 7,
      rejectionReason: useCadUiStore.getState().commandErrorMessage
    }]);
    expect(freePointResults.some((message) => message.status === "applied")).toBe(false);
    expect(freePointResults[0]).not.toHaveProperty("nextSourcePosition");
    publishAllCurrentElementsAsPresented();
    expect(useCadUiStore.getState().selectedElementId).toBeNull();
  });

  it("materializes an unnamed freePoint and defers selection until Canvas presents it", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
      }));
      publishAllCurrentElementsAsPresented();
    });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasFreePointAtPointer",
          requestId: 43,
          documentVersion: 7,
          pointer: { x: 12.5, y: -8 },
          sourcePosition: {documentVersion:7,line:source.split("\n").length-1,character:source.split("\n").at(-1)!.length}
        }
      }));
    });

    const originalElementIds = new Set([...
      useCadDocumentStore.getState().elements
        .filter((element) => element.name === "A" || element.name === "B")
        .map((element) => element.id)
    ]);
    const locallyInserted = useCadDocumentStore.getState().elements.find(
      (element) => !originalElementIds.has(element.id) && element.type === "freePoint"
    )!;
    expect(locallyInserted.name).toBe("");
    expect(useCadDocumentStore.getState().sourceText).toContain("point = coordinate(");
    expect(useCadUiStore.getState().selectedElementId).toBeNull();

    const createdSource = useCadDocumentStore.getState().sourceText;
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "commitText",
          sourceText: createdSource,
          documentVersion: 8,
          reason: "edit"
        }
      }));
    });
    expect(useCadUiStore.getState().selectedElementId).toBeNull();
    expect(api.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message?.type === "canvasFreePointAtPointerResult")).toHaveLength(0);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasCommitResult",
          operationId: 43,
          status: "accepted",
          documentVersion: 8
        }
      }));
    });
    expect(useCadUiStore.getState().selectedElementId).toBeNull();

    await act(async () => {
      publishAllCurrentElementsAsPresented();
    });
    expect(useCadUiStore.getState().selectedElementId).toBe(locallyInserted.id);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([locallyInserted.id]);
  });

  it.each([
    ["commitText -> commitResult", "commitText-first"],
    ["commitResult -> commitText", "commitResult-first"]
  ] as const)("creates two consecutive unnamed free points through the real H3 source path (%s)", async (_label, ordering) => {
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    const requestedPointers: Array<{ x: number; y: number }> = [];
    const send = async (data: unknown) => {
      if (typeof data === "object" && data !== null && (data as { type?: string }).type === "canvasFreePointAtPointer") {
        requestedPointers.push((data as { pointer: { x: number; y: number } }).pointer);
      }
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data }));
      });
    };
    const messagesOfType = (type: string) => api.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message?.type === type);
    const presentCanvasElements = async () => {
      await act(async () => {
        publishAllCurrentElementsAsPresented();
      });
    };
    const canvasCommitFor = (requestId: number) => messagesOfType("canvasCommit")
      .find((message) => message.operationId === requestId) as {
        sourceText: string;
        expectedDocumentVersion: number;
      } | undefined;
    const completeCommit = async (commit: {
      sourceText: string;
      expectedDocumentVersion: number;
    }, requestId: number, documentVersion: number) => {
      const commitText = {
        type: "commitText" as const,
        sourceText: commit.sourceText,
        documentVersion,
        reason: "edit" as const
      };
      const commitResult = {
        type: "canvasCommitResult" as const,
        operationId: requestId,
        status: "accepted" as const,
        documentVersion
      };
      if (ordering === "commitText-first") {
        await send(commitText);
        await send(commitResult);
      } else {
        await send(commitResult);
        await send(commitText);
      }
    };

    await send({ type: "replaceTextDocument", sourceText: h3Source, documentVersion: 1 });
    await presentCanvasElements();

    await send({
      type: "canvasFreePointAtPointer",
      requestId: 221,
      documentVersion: 1,
      pointer: { x: 12.5, y: -8 },
      sourcePosition: {documentVersion: 1,line:h3Source.split("\n").length-1,character:h3Source.split("\n").at(-1)!.length}
    });
    const firstCommit = canvasCommitFor(221);
    expect(firstCommit).toBeDefined();
    expect(firstCommit).not.toHaveProperty("graphAuthority");
    expect(firstCommit).not.toHaveProperty("dragOrigin");
    expect(firstCommit?.sourceText).toContain("line Guide = segment(start: Left, end: Right)");
    expect(firstCommit?.sourceText).toContain("point = coordinate(\n  x: 12.5,\n  y: -8,\n)");
    expect(firstCommit?.sourceText.indexOf("point = coordinate(\n  x: 12.5,\n  y: -8,\n)")).toBeGreaterThan(
      firstCommit?.sourceText.indexOf("line Guide = segment(start: Left, end: Right)") ?? -1
    );

    await completeCommit(firstCommit!, 221, 2);
    const firstResult = messagesOfType("canvasFreePointAtPointerResult")
      .find((message) => message.requestId === 221) as {
        status: string;
        documentVersion: number;
        nextSourcePosition?: { line: number; character: number };
      } | undefined;
    expect(firstResult).toMatchObject({ status: "applied", documentVersion: 2 });
    expect(firstResult?.nextSourcePosition).toBeDefined();

    await send({
      type: "canvasFreePointAtPointer",
      requestId: 222,
      documentVersion: 2,
      pointer: { x: 91, y: -37 },
      sourcePosition: {documentVersion:2,...firstResult!.nextSourcePosition!}
    });
    const secondCommit = canvasCommitFor(222);
    expect(secondCommit).toBeDefined();
    expect(secondCommit?.sourceText).toContain("point = coordinate(\n  x: 91,\n  y: -37,\n)");
    expect(secondCommit?.sourceText.indexOf("point = coordinate(\n  x: 91,\n  y: -37,\n)")).toBeGreaterThan(
      secondCommit?.sourceText.indexOf("point = coordinate(\n  x: 12.5,\n  y: -8,\n)") ?? -1
    );

    await completeCommit(secondCommit!, 222, 3);
    await presentCanvasElements();

    const finalSource = useCadDocumentStore.getState().sourceText;
    const pointDeclarations = finalSource.match(/^point(?: [A-Za-z_][A-Za-z0-9_]*)? = coordinate\(/gm) ?? [];
    expect(pointDeclarations).toHaveLength(4);
    expect(finalSource.indexOf("line Guide = segment(start: Left, end: Right)")).toBeLessThan(
      finalSource.indexOf("point = coordinate(\n  x: 12.5,\n  y: -8,\n)")
    );
    expect(finalSource.indexOf("point = coordinate(\n  x: 12.5,\n  y: -8,\n)")).toBeLessThan(
      finalSource.indexOf("point = coordinate(\n  x: 91,\n  y: -37,\n)")
    );
    expect(requestedPointers).toEqual([
      { x: 12.5, y: -8 },
      { x: 91, y: -37 }
    ]);
    expect(messagesOfType("canvasCommit").map((message) => message.sourceText)).toEqual([
      firstCommit!.sourceText,
      secondCommit!.sourceText
    ]);
    expect(useCadUiStore.getState().selectedElementId).toBe(
      useCadDocumentStore.getState().elements.find((element) =>
        element.type === "freePoint" && element.name === "" && element.x === 91 && element.y === -37
      )?.id
    );
    expect(messagesOfType("canvasFreePointAtPointerResult")).toEqual([
      expect.objectContaining({ requestId: 221, status: "applied" }),
      expect.objectContaining({ requestId: 222, status: "applied" })
    ]);
  });

  it.each([false, true])("#2307 restores free-point creation selection only with provable native history (gap=%s)", async gap => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
      }));
      publishAllCurrentElementsAsPresented();
    });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasFreePointAtPointer",
          requestId: 44,
          documentVersion: 7,
          pointer: { x: 12.5, y: -8 },
          sourcePosition: {documentVersion:7,line:source.split("\n").length-1,character:source.split("\n").at(-1)!.length}
        }
      }));
    });
    const createdSource = useCadDocumentStore.getState().sourceText;
    const createdPoint = useCadDocumentStore.getState().elements.find((element) => element.name === "")!;

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommitResult", operationId: 44, status: "accepted", documentVersion: 8 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: createdSource, documentVersion: 8, reason: "edit" }
      }));
      publishAllCurrentElementsAsPresented();
    });
    expect(useCadUiStore.getState().selectedElementId).toBe(createdPoint.id);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: source, documentVersion: gap ? 10 : 9, reason: "undo" }
      }));
      publishAllCurrentElementsAsPresented();
    });
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadDocumentStore.getState().elements.some((element) => element.id === createdPoint.id)).toBe(false);
    expect(useCadUiStore.getState().selectedElementId).toBeNull();

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: createdSource, documentVersion: gap ? 11 : 10, reason: "redo" }
      }));
      publishAllCurrentElementsAsPresented();
    });
    expect(useCadDocumentStore.getState().sourceText).toBe(createdSource);
    expect(useCadUiStore.getState().selectedElementId).toBe(gap ? null : createdPoint.id);
  });

  it("#2307 ignores stale, cross-direction and duplicate handoff results without advancing Source", async () => {
    const source = "nui 1\npoint A = coordinate(x: 12, y: 0)";
    const api = { postMessage: vi.fn() };
    render(<><VSCodeAppForTest api={api} /><input data-testid="manual-source-focus" /></>);
    const sink = screen.getByTestId("manual-source-focus");
    sink.focus();
    const send = (data: unknown) => act(async () => { window.dispatchEvent(new MessageEvent("message", { data })); });
    const requests = () => api.postMessage.mock.calls.filter(([message]) => message?.type === "canvasHistoryRequest");
    await send({ type: "replaceTextDocument", sourceText: source, documentVersion: 1, hostDocumentUri: "file:///tmp/A.nui" });
    await send({ type: "canvasCommand", commandId: "undo" });
    const first = canvasHistoryReplyFor(api);
    for (const result of [{ ...first, incarnationId: "retired" }, { ...first, expectedDocumentVersion: 2 },
      { ...first, requestId: first.requestId + 1 }, { ...first, direction: "redo" }]) {
      await send(result);
      await send({ type: "canvasCommand", commandId: "redo" });
    }
    expect(requests()).toHaveLength(1);
    await send(first);
    expect(requests()).toHaveLength(1);
    expect(screen.getByTestId("manual-source-focus")).toBe(document.activeElement);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadDocumentStore.getState().sourceRevision).toBeGreaterThan(0);
    expect(useCadDocumentStore.getState().past).toHaveLength(0);
    await send({ type: "canvasCommand", commandId: "redo" });
    const second = canvasHistoryReplyFor(api, "failed");
    expect(second.requestId).toBeGreaterThan(first.requestId);
    await send(first);
    await send({ type: "canvasCommand", commandId: "undo" });
    expect(requests()).toHaveLength(2);
    await send(second);
    await send({ type: "canvasCommand", commandId: "undo" });
    expect(requests()).toHaveLength(3);
  });

  it.each(["before", "after", "unrequested", "ambiguous", "other URI"] as const)(
    "#2307 reconciles only provable real Source Undo (%s handoff result)", async timing => {
      const original = "nui 1\npoint A = coordinate(x: 0, y: 0)";
      const moved = "nui 1\npoint A = coordinate(x: 12, y: 0)";
      const intervening = "nui 1\npoint A = coordinate(x: 30, y: 0)";
      const hostDocumentUri = "file:///tmp/A.nui";
      const api = { postMessage: vi.fn() };
      render(<VSCodeAppForTest api={api} />);
      const send = (data: unknown) => act(async () => { window.dispatchEvent(new MessageEvent("message", { data })); });
      await send({ type: "replaceTextDocument", sourceText: original, documentVersion: 1, hostDocumentUri });
      const edit = async (sourceText: string, version: number, operationId: number) => {
        await act(async () => {
          useCadDocumentStore.getState().commitText(sourceText, "command");
          drawingCanvasProps.postCanvasCommit!(operationId);
        });
        await send({ type: "canvasCommitResult", operationId, status: "accepted", documentVersion: version });
        await send({ type: "commitText", reason: "edit", sourceText, documentVersion: version, hostDocumentUri });
      };
      let version = 1;
      if (timing === "ambiguous") {
        await edit(intervening, ++version, 910);
        await edit(original, ++version, 911);
      }
      await edit(moved, ++version, 912);
      if (timing !== "unrequested") {
        await send({ type: "canvasCommand", commandId: "undo" });
        const handoff = canvasHistoryReplyFor(api);
        if (timing === "before") await send(handoff);
      }
      expect(useCadDocumentStore.getState().sourceText).toBe(moved);
      const requestCount = api.postMessage.mock.calls.filter(([msg]) => msg?.type === "canvasHistoryRequest").length;
      await send({ type: "commitText", reason: "undo", sourceText: original, documentVersion: version + 1,
        hostDocumentUri: timing === "other URI" ? "file:///other/A.nui" : hostDocumentUri });
      if (timing === "after") await send(canvasHistoryReplyFor(api));
      const state = useCadDocumentStore.getState();
      expect(state.sourceText).toBe(original);
      expect(state.future.map(({ text }) => text)).toEqual(
        timing === "ambiguous" || timing === "other URI" ? [] : [moved]);
      expect(api.postMessage.mock.calls.filter(([msg]) => msg?.type === "canvasHistoryRequest")).toHaveLength(requestCount);
    });

  it("#2307 drops repeated Undo while busy and never restores Canvas focus", async () => {
    const oldSource = sourceForSelectionChronology(0);
    const newSource = sourceForSelectionChronology(40);
    useCadDocumentStore.getState().replaceTextDocument(oldSource, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    publishAllCurrentElementsAsPresented();
    const [a, b] = useCadDocumentStore.getState().elements.map((element) => element.id);
    useCadUiStore.getState().setSelectedElementId(a!);
    selectElement(b!, "replace", true);
    useCadDocumentStore.getState().commitText(newSource, "editor");
    const api = { postMessage: vi.fn() };

    render(
      <>
        <VSCodeAppForTest api={api} />
        <input data-testid="focus-sink" />
      </>
    );
    const focusSink = screen.getByTestId("focus-sink");
    focusSink.focus();
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: newSource, documentVersion: 1, reason: "edit" }
      }));
    });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "undo" }
      }));
    });

    const canvasHistoryRequests = () => api.postMessage.mock.calls.filter(
      ([message]) => message?.type === "canvasHistoryRequest"
    );
    expect(canvasHistoryRequests()).toHaveLength(1);
    expect(canvasHistoryRequests()[0]?.[0]).toEqual(expect.objectContaining({
      type: "canvasHistoryRequest",
      direction: "undo",
      expectedDocumentVersion: 1
    }));

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: oldSource, documentVersion: 2, reason: "undo" }
      }));
      publishAllCurrentElementsAsPresented();
    });

    expect(useCadDocumentStore.getState().sourceText).toBe(oldSource);
    expect(useCadUiStore.getState().selectedElementId).toBe(b);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);
    expect(canvasHistoryRequests()).toHaveLength(1);
    expect(document.activeElement).toBe(focusSink);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "undo" }
      }));
    });

    expect(useCadUiStore.getState().selectedElementId).toBe(b);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);
    expect(canvasHistoryRequests()).toHaveLength(1);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: canvasHistoryReplyFor(api)
      }));
      await Promise.resolve();
    });

    expect(document.activeElement).toBe(focusSink);
    expect(useCadUiStore.getState().selectedElementId).toBe(b);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "undo" }
      }));
    });
    expect(useCadUiStore.getState().selectedElementId).toBe(a);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(0);
    expect(canvasHistoryRequests()).toHaveLength(1);
  });

  it("#2307 restores an identity-changing Coordinate-to-Between Source history selection after fresh Canvas presentation", async () => {
    const oldSource = identityChangingPointSourceForSelectionChronology("coordinate");
    const newSource = identityChangingPointSourceForSelectionChronology("between");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: oldSource, documentVersion: 1 }
      }));
      publishAllCurrentElementsAsPresented();
    });
    const preConversionState = useCadDocumentStore.getState();
    const preConversionB = preConversionState.elements.find((element) => element.name === "B")!;
    selectElement(preConversionB.id, "replace", true);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);

    useCadDocumentStore.getState().commitText(newSource, "command");
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(0);
    publishAllCurrentElementsAsPresented();
    const postConversionState = useCadDocumentStore.getState();
    const postConversionB = postConversionState.elements.find((element) => element.name === "B")!;
    expect(postConversionB.type).toBe("divisionPoint");
    expect(postConversionB.id).not.toBe(preConversionB.id);
    replaceCanvasSelection([postConversionB.id], postConversionB.id, false);
    expect(useCadDocumentStore.getState().past.at(-1)?.selection).toMatchObject({
      selectedElementId: preConversionB.id,
      selectedElementIds: [preConversionB.id],
      selectionAnchorElementId: preConversionB.id
    });
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: postConversionB.id,
      selectedElementIds: [postConversionB.id],
      selectionAnchorElementId: postConversionB.id
    });
    drawingCanvasProps.postCanvasCommit!(315);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommitResult", operationId: 315, status: "accepted", documentVersion: 2 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: newSource, documentVersion: 2, reason: "edit" }
      }));
    });

    expect(useCadDocumentStore.getState().past.at(-1)?.selection).toMatchObject({
      selectedElementId: preConversionB.id,
      selectedElementIds: [preConversionB.id],
      selectionAnchorElementId: preConversionB.id
    });
    expect(useCadUiStore.getState().selectedElementId).toBe(postConversionB.id);

    const canvasHistoryRequests = () => api.postMessage.mock.calls.filter(
      ([message]) => message?.type === "canvasHistoryRequest"
    );
    const requestCanvasCommand = async (commandId: "undo" | "redo") => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "canvasCommand", commandId }
        }));
      });
    };

    await requestCanvasCommand("undo");
    expect(canvasHistoryRequests()).toHaveLength(1);
    expect(canvasHistoryRequests()[0]?.[0]).toEqual(expect.objectContaining({
      type: "canvasHistoryRequest",
      direction: "undo",
      expectedDocumentVersion: 2
    }));
    expect(useCadDocumentStore.getState().sourceText).toBe(newSource);
    expect(useCadUiStore.getState().selectedElementId).toBe(postConversionB.id);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: oldSource, documentVersion: 3, reason: "undo" }
      }));
      expect(useCadUiStore.getState().canvasSelectionEligibleElementIds).toBeNull();
      expect(useCadUiStore.getState().selectedElementId).toBeNull();
    });
    const undoB = useCadDocumentStore.getState().elements.find((element) => element.name === "B")!;
    expect(undoB.type).toBe("freePoint");
    expect(undoB.id).toBe(preConversionB.id);
    await act(async () => {
      publishAllCurrentElementsAsPresented();
      await Promise.resolve();
    });
    expect(useCadDocumentStore.getState().sourceText).toBe(oldSource);
    expect(useCadUiStore.getState().selectedElementId).toBe(undoB.id);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);
    expect(canvasHistoryRequests()).toHaveLength(1);

    await requestCanvasCommand("undo");
    expect(useCadUiStore.getState().selectedElementId).toBe(undoB.id);
    expect(canvasHistoryRequests()).toHaveLength(1);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: canvasHistoryReplyFor(api)
      }));
      await Promise.resolve();
    });
    expect(useCadUiStore.getState().selectedElementId).toBe(undoB.id);
    await requestCanvasCommand("undo");
    expect(useCadUiStore.getState().selectedElementId).toBeNull();
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(0);
    expect(canvasHistoryRequests()).toHaveLength(1);

    await requestCanvasCommand("redo");
    expect(useCadUiStore.getState().selectedElementId).toBe(undoB.id);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);
    expect(canvasHistoryRequests()).toHaveLength(1);

    await requestCanvasCommand("redo");
    expect(canvasHistoryRequests()).toHaveLength(2);
    expect(canvasHistoryRequests()[1]?.[0]).toMatchObject({
      type: "canvasHistoryRequest",
      direction: "redo",
      expectedDocumentVersion: 3
    });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: newSource, documentVersion: 4, reason: "redo" }
      }));
      expect(useCadUiStore.getState().canvasSelectionEligibleElementIds).toBeNull();
      expect(useCadUiStore.getState().selectedElementId).toBeNull();
    });
    const redoB = useCadDocumentStore.getState().elements.find((element) => element.name === "B")!;
    expect(redoB.type).toBe("divisionPoint");
    expect(redoB.id).toBe(postConversionB.id);
    await act(async () => {
      publishAllCurrentElementsAsPresented();
      window.dispatchEvent(new MessageEvent("message", {
        data: canvasHistoryReplyFor(api)
      }));
      await Promise.resolve();
    });
    expect(useCadDocumentStore.getState().sourceText).toBe(newSource);
    expect(useCadUiStore.getState().selectedElementId).toBe(redoB.id);
  });

  it.each(["edit", "undo"] as const)(
    "#2307 resumes free-point creation after the exact handoff result and real Source update (%s)",
    async (invalidationReason) => {
      const source = h3Source;
      const canvasSource = `${source}\n// Canvas Source mutation`;
      const sourceEdit = `${canvasSource}\n// ordinary Source edit`;
      const api = { postMessage: vi.fn() };
      render(<VSCodeAppForTest api={api} />);

      const messagesOfType = (type: string) => api.postMessage.mock.calls
        .map(([message]) => message)
        .filter((message) => message?.type === type);
      const send = async (data: unknown) => {
        await act(async () => {
          window.dispatchEvent(new MessageEvent("message", { data }));
        });
      };

      await send({ type: "replaceTextDocument", sourceText: source, documentVersion: 1 });
      useCadDocumentStore.getState().commitText(canvasSource, "command");
      drawingCanvasProps.postCanvasCommit!(315);
      await send({ type: "canvasCommitResult", operationId: 315, status: "accepted", documentVersion: 2 });
      await send({ type: "commitText", sourceText: canvasSource, documentVersion: 2, reason: "edit" });

      await send({ type: "canvasCommand", commandId: "undo" });
      expect(messagesOfType("canvasHistoryRequest")).toEqual([expect.objectContaining({
        direction: "undo",
        expectedDocumentVersion: 2
      })]);
      await send({ type: "commitText", sourceText: sourceEdit, documentVersion: 3, reason: invalidationReason });
      publishAllCurrentElementsAsPresented();
      const guide = useCadDocumentStore.getState().elements.find((element) => element.name === "Guide")!;
      selectElement(guide.id, "replace", true);
      await send(canvasHistoryReplyFor(api));

      await send(observedOrdinaryDefinitionRequest(api, 316));

      expect(messagesOfType("canvasSourceDefinitionResult")).toEqual([expect.objectContaining({
        requestId: 316,
        documentVersion: 3,
        runtimeElementId: guide.id,
        range: expect.anything()
      })]);

      await send({
        type: "canvasFreePointAtPointer",
        requestId: 317,
        documentVersion: 3,
        pointer: { x: 24, y: -13 },
        sourcePosition: {documentVersion: 3,line:useCadDocumentStore.getState().sourceText.split("\n").length-1,character:useCadDocumentStore.getState().sourceText.split("\n").at(-1)!.length}
      });
      expect(messagesOfType("canvasCommit")).toEqual([expect.objectContaining({
        operationId: 315,
        expectedDocumentVersion: 1
      }), expect.objectContaining({
        operationId: 317,
        expectedDocumentVersion: 3,
        sourceText: expect.stringContaining("point = coordinate(")
      })]);
      const freePointCommit = messagesOfType("canvasCommit").find((message) => message.operationId === 317)!;
      expect(freePointCommit.sourceText.indexOf("point = coordinate(")).toBeGreaterThan(
        freePointCommit.sourceText.indexOf("line Guide = segment(start: Left, end: Right)")
      );
    }
  );

  it.each(["source drift", "document replacement"] as const)(
    "invalidates a pending history selection restore after %s",
    async (invalidatingChange) => {
      const api = { postMessage: vi.fn() };
      const { oldSource } = await establishPendingCoordinateOffsetHistoryRestore(api);

      if (invalidatingChange === "source drift") {
        const driftSource = oldSource.replace("x: 10", "x: 11");
        await act(async () => {
          useCadDocumentStore.getState().commitText(driftSource, "test");
          publishAllCurrentElementsAsPresented();
          await Promise.resolve();
        });
      } else {
        await act(async () => {
          window.dispatchEvent(new MessageEvent("message", {
            data: { type: "replaceTextDocument", sourceText: oldSource, documentVersion: 4 }
          }));
          publishAllCurrentElementsAsPresented();
          await Promise.resolve();
        });
      }

      expect(useCadUiStore.getState().selectedElementId).toBeNull();
      expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
    }
  );

  it("normalizes a pending history restore away when fresh Canvas presentation excludes its target", async () => {
    const api = { postMessage: vi.fn() };
    const { oldSource, oldB } = await establishPendingCoordinateOffsetHistoryRestore(api);
    expect(useCadDocumentStore.getState().sourceText).toBe(oldSource);

    await act(async () => {
      const elements = useCadDocumentStore.getState().elements;
      useCadUiStore.getState().setCanvasSelectionEligibility(
        elements,
        new Set(elements.filter((element) => element.id !== oldB.id).map((element) => element.id))
      );
      await Promise.resolve();
    });

    expect(useCadUiStore.getState().selectedElementId).toBeNull();
    expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
  });

  it("does not create a phantom Source entry when a Canvas commit is rejected", async () => {
    const oldSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0, id: a)",
      "point B = coordinate(x: 20, y: 0, id: b)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: oldSource, documentVersion: 1 }
      }));
      publishAllCurrentElementsAsPresented();
    });
    const [a, b] = useCadDocumentStore.getState().elements.map((element) => element.id);
    useCadUiStore.getState().setSelectedElementId(a!);
    selectElement(b!, "replace", true);
    publishAllCurrentElementsAsPresented();
    drawingCanvasProps.postCanvasCommit!(316);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommitResult", operationId: 316, status: "rejected", documentVersion: 1 }
      }));
    });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "undo" }
      }));
    });
    expect(useCadUiStore.getState().selectedElementId).toBe(a);
    expect(api.postMessage.mock.calls.filter(
      ([message]) => message?.type === "canvasHistoryRequest"
    )).toHaveLength(0);
  });

  it.each(["refused", "failed"] as const)("#2307 discards busy Undo after a %s result", async (status) => {
    const oldSource = sourceForSelectionChronology(0);
    const newSource = sourceForSelectionChronology(40);
    useCadDocumentStore.getState().replaceTextDocument(oldSource, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    publishAllCurrentElementsAsPresented();
    const [a, b] = useCadDocumentStore.getState().elements.map((element) => element.id);
    useCadUiStore.getState().setSelectedElementId(a!);
    selectElement(b!, "replace", true);
    useCadDocumentStore.getState().commitText(newSource, "editor");
    const api = { postMessage: vi.fn() };

    render(<VSCodeAppForTest api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: newSource, documentVersion: 1, reason: "edit" }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "undo" }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: oldSource, documentVersion: 2, reason: "undo" }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "undo" }
      }));
    });

    const canvasHistoryRequests = () => api.postMessage.mock.calls.filter(
      ([message]) => message?.type === "canvasHistoryRequest"
    );
    expect(canvasHistoryRequests()).toHaveLength(1);
    expect(useCadUiStore.getState().selectedElementId).toBe(b);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: canvasHistoryReplyFor(api, status)
      }));
      await Promise.resolve();
    });

    expect(useCadUiStore.getState().selectedElementId).toBe(b);
    expect(canvasHistoryRequests()).toHaveLength(1);
    expect(a).not.toBe(useCadUiStore.getState().selectedElementId);
  });

  it("#2307 uses the second Undo for local selection history after authoritative Source Undo", async () => {
    const oldSource = sourceForSelectionChronology(0);
    const newSource = sourceForSelectionChronology(40);
    useCadDocumentStore.getState().replaceTextDocument(oldSource, {
      currentFilePath: null,
      dirtySinceSave: false
    });
    publishAllCurrentElementsAsPresented();
    const [a, b] = useCadDocumentStore.getState().elements.map((element) => element.id);
    useCadUiStore.getState().setSelectedElementId(a!);
    selectElement(b!, "replace", true);
    useCadDocumentStore.getState().commitText(newSource, "editor");
    const api = { postMessage: vi.fn() };

    render(<VSCodeAppForTest api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: newSource, documentVersion: 1, reason: "edit" }
      }));
    });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: oldSource, documentVersion: 2, reason: "undo" }
      }));
      publishAllCurrentElementsAsPresented();
    });

    expect(useCadUiStore.getState().selectedElementId).toBe(b);
    const historyRequestsBeforeLocalUndo = api.postMessage.mock.calls.filter(
      ([message]) => message?.type === "canvasHistoryRequest"
    ).length;

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "undo" }
      }));
    });

    expect(useCadUiStore.getState().selectedElementId).toBe(a);
    expect(api.postMessage.mock.calls.filter(
      ([message]) => message?.type === "canvasHistoryRequest"
    )).toHaveLength(historyRequestsBeforeLocalUndo);
  });

  it("revalidates an Editor target, replaces selection through history, and focuses the viewport", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
      }));
    });
    const editorTarget = useCadDocumentStore.getState().elements.find((element) => element.name === "B")!;
    drawingCanvasProps.evaluation.computedGeometry.set(editorTarget.id, {
      kind: "point",
      elementId: editorTarget.id,
      name: editorTarget.name,
      x: 20,
      y: 0
    });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 12, documentVersion: 7, normalizedSourceOffset: source.indexOf("B") }
      }));
    });

    expect(useCadUiStore.getState().selectedElementId).toBe(
      useCadDocumentStore.getState().elements.find((element) => element.name === "B")?.id
    );
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 12,
      status: "resolved",
      degradations: []
    });

    const canvas = screen.getByTestId("canvas");
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "focusCanvas", requestId: 12 }
      }));
    });
    expect(document.activeElement).toBe(canvas);
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 12,
      status: "focused"
    });
    expect(api.postMessage.mock.calls.filter(([message]) => message?.type === "canvasNavigationResult" && message.status === "focused")).toHaveLength(1);
  });

  it("selects a graph-resolved imported Module instance from the published runtime universe", async () => {
    const source = "nui 1\npoint Root = coordinate(x: 0, y: 0)";
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7, hostDocumentUri: "file:///workspace/root.nui" }
      }));
    });
    const rootState = useCadDocumentStore.getState();
    const importedInstanceId = "module-runtime:imported-instance";
    const importedChildId = "module-runtime:imported-child";
    const runtimeElements: CadElement[] = [
      { id: importedInstanceId, name: "Direct", type: "moduleInstance", activity: "visible" },
      {
        ...rootState.elements.find((element) => element.type === "freePoint")!,
        id: importedChildId,
        name: "ImportedP",
        parentGroupId: importedInstanceId,
        x: 40,
        y: 0
      }
    ];
    drawingCanvasProps.evaluation = {
      computedGeometry: new Map([[
        importedChildId,
        { kind: "point", elementId: importedChildId, name: "ImportedP", x: 40, y: 0 }
      ]]),
      preMutationGeometry: new Map(),
      instanceBaseGeometry: new Map(),
      errors: [],
      warnings: [],
      evaluatedElementIds: new Set([importedInstanceId, importedChildId]),
      effectiveEnabledElementIds: new Set([importedInstanceId, importedChildId]),
      effectiveVisibleElementIds: new Set([importedInstanceId, importedChildId])
    };
    const publication = multiDocumentRuntimePublicationFor(
      source,
      7,
      rootState.currentSourceRevision,
      rootState.currentSourceRevision,
      runtimeElements
    );
    if (publication.status !== "current" || !publication.canvasRuntime) return;
    publication.canvasRuntime.modulePresentation = {
      instanceBaseGeometrySnapshots: [{
        instanceId: importedInstanceId,
        endRuntimeIndex: runtimeElements.length,
        descendantIds: [importedChildId]
      }],
      origins: [],
      layerSourceDocuments: [],
      revealMaterialization: {
        ...revealMaterializationFor(importedInstanceId, 1),
        instanceBaseGeometrySnapshots: [{
          instanceId: importedInstanceId,
          endRuntimeIndex: runtimeElements.length,
          descendantIds: [importedChildId]
        }]
      }
    };

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: publication }));
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasNavigationRequest",
          requestId: 501,
          documentVersion: 7,
          normalizedSourceOffset: source.indexOf("Root"),
          sourceTarget: { kind: "statement-owner", sourceStatementIndex: 1 },
          sourceRevision: rootState.currentSourceRevision,
          graphRevision: 12,
          runtimeProjection: { candidates: [importedInstanceId] }
        }
      }));
    });

    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: importedInstanceId,
      selectedElementIds: [importedInstanceId]
    });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 501,
      status: "resolved",
      degradations: []
    });
  });

  it("fails closed when a graph-aware navigation request is superseded", async () => {
    const source = "nui 1\npoint Root = coordinate(x: 0, y: 0)";
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7, hostDocumentUri: "file:///workspace/root.nui" }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: multiDocumentRuntimePublicationFor(
          source,
          7,
          useCadDocumentStore.getState().currentSourceRevision,
          useCadDocumentStore.getState().currentSourceRevision,
          useCadDocumentStore.getState().elements
        )
      }));
    });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasNavigationRequest",
          requestId: 502,
          documentVersion: 7,
          normalizedSourceOffset: source.indexOf("Root"),
          sourceTarget: { kind: "statement-owner", sourceStatementIndex: 1 },
          sourceRevision: useCadDocumentStore.getState().currentSourceRevision,
          graphRevision: 11
        }
      }));
    });

    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 502,
      status: "failed",
      reason: "source-mismatch"
    });
    expect(useCadUiStore.getState().selectedElementId).toBeNull();
  });

  it("does not acknowledge Canvas focus while the Webview document is unfocused", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 1 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 21, documentVersion: 1, normalizedSourceOffset: source.indexOf("A") }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "focusCanvas", requestId: 21 }
      }));
    });

    expect(api.postMessage.mock.calls.filter(([message]) => message?.type === "canvasNavigationResult" && message.status === "focused")).toHaveLength(0);
  });

  it("acknowledges pending Canvas focus on the Webview window focus event", async () => {
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 1 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 22, documentVersion: 1, normalizedSourceOffset: source.indexOf("A") }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "focusCanvas", requestId: 22 }
      }));
    });

    hasFocus.mockReturnValue(true);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(document.activeElement).toBe(screen.getByTestId("canvas"));
    expect(api.postMessage.mock.calls.filter(([message]) => message?.type === "canvasNavigationResult" && message.status === "focused")).toHaveLength(1);
  });

  it("does not duplicate the Canvas focus acknowledgement on repeated window focus events", async () => {
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 1 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 23, documentVersion: 1, normalizedSourceOffset: source.indexOf("A") }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "focusCanvas", requestId: 23 }
      }));
    });

    hasFocus.mockReturnValue(true);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("focus"));
    });

    expect(api.postMessage.mock.calls.filter(([message]) => message?.type === "canvasNavigationResult" && message.status === "focused")).toHaveLength(1);
  });

  it("does not duplicate the Canvas focus acknowledgement when focus re-enters synchronously", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 1 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 231, documentVersion: 1, normalizedSourceOffset: source.indexOf("A") }
      }));
    });

    const canvas = screen.getByTestId("canvas");
    const originalFocus = canvas.focus.bind(canvas);
    let focusEventDispatched = false;
    vi.spyOn(canvas, "focus").mockImplementation(() => {
      originalFocus();
      if (focusEventDispatched) return;
      focusEventDispatched = true;
      window.dispatchEvent(new Event("focus"));
    });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "focusCanvas", requestId: 231 }
      }));
    });

    expect(api.postMessage.mock.calls.filter(
      ([message]) => message?.type === "canvasNavigationResult" && message.status === "focused"
    )).toHaveLength(1);
  });

  it("does not complete pending focus after a newer Canvas navigation request", async () => {
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 1 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 24, documentVersion: 1, normalizedSourceOffset: source.indexOf("A") }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "focusCanvas", requestId: 24 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 25, documentVersion: 1, normalizedSourceOffset: source.indexOf("A") }
      }));
    });

    hasFocus.mockReturnValue(true);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(api.postMessage.mock.calls.filter(([message]) => message?.type === "canvasNavigationResult" && message.status === "focused")).toHaveLength(0);
  });

  it("does not complete pending focus after an authoritative document change", async () => {
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const changedSource = `${source}\n// authoritative change`;
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 1 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 26, documentVersion: 1, normalizedSourceOffset: source.indexOf("A") }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "focusCanvas", requestId: 26 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: changedSource, documentVersion: 2 }
      }));
    });

    hasFocus.mockReturnValue(true);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(api.postMessage.mock.calls.filter(([message]) => message?.type === "canvasNavigationResult" && message.status === "focused")).toHaveLength(0);
  });

  it("#2307 does not complete pending focus after Canvas history handoff starts", async () => {
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 1 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 27, documentVersion: 1, normalizedSourceOffset: source.indexOf("A") }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "focusCanvas", requestId: 27 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "undo" }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "undo" }
      }));
    });

    expect(api.postMessage.mock.calls.filter(([message]) => message?.type === "canvasHistoryRequest")).toHaveLength(1);
    hasFocus.mockReturnValue(true);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(api.postMessage.mock.calls.filter(([message]) => message?.type === "canvasNavigationResult" && message.status === "focused")).toHaveLength(0);
  });

  it("fails closed for stale host navigation without changing selection", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const newerSource = `${source}\n// newer authoritative text`;
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: newerSource, documentVersion: 6 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 13, documentVersion: 6, normalizedSourceOffset: source.indexOf("A") }
      }));
    });

    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadUiStore.getState().selectedElementId).toBeNull();
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 13,
      status: "failed",
      reason: "source-mismatch"
    });
  });

  it("rejects a Canvas-local source ahead of the host until its acknowledgement arrives", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const localSource = `${source}\n// Canvas-local edit`;
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 7 }
      }));
    });
    expect(drawingCanvasProps.postCanonicalSourceText).not.toBeNull();

    await act(async () => {
      useCadDocumentStore.getState().commitText(localSource, "test");
      drawingCanvasProps.postCanonicalSourceText!(localSource);
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 14, documentVersion: 7, normalizedSourceOffset: source.indexOf("A") }
      }));
    });

    expect(useCadUiStore.getState().selectedElementId).toBeNull();
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 14,
      status: "failed",
      reason: "source-mismatch"
    });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: localSource, documentVersion: 8, reason: "edit" }
      }));
    });
    const localTarget = useCadDocumentStore.getState().elements.find((element) => element.name === "A")!;
    drawingCanvasProps.evaluation.computedGeometry.set(localTarget.id, {
      kind: "point",
      elementId: localTarget.id,
      name: localTarget.name,
      x: 0,
      y: 0
    });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 15, documentVersion: 8, normalizedSourceOffset: source.indexOf("A") }
      }));
    });

    expect(useCadUiStore.getState().selectedElementId).toBe(
      useCadDocumentStore.getState().elements.find((element) => element.name === "A")?.id
    );
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 15,
      status: "resolved",
      degradations: []
    });
  });

  it("#2307 blocks navigation while Canvas history is in flight", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 1 }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "undo" }
      }));
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 16, documentVersion: 1, normalizedSourceOffset: source.indexOf("A") }
      }));
    });

    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasHistoryRequest",
      direction: "undo",
      expectedDocumentVersion: 1
    }));
    expect(useCadUiStore.getState().selectedElementId).toBeNull();
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 16,
      status: "failed",
      reason: "source-mismatch"
    });
  });

  it("reveals every runtime materialization of one module-body statement once", async () => {
    const source = [
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 10, y: 20)",
      "}",
      "instance A = M()",
      "instance B = M()"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 1 }
      }));
    });
    const state = useCadDocumentStore.getState();
    const statementIndex = state.doc.statements.findIndex((statement) => statement.name === "P");
    const owners = sourceOwnerByRuntimeElementId(state.doc);
    const runtimeIds = state.elements
      .filter((element) => owners.get(element.id)?.sourceStatementIndex === statementIndex)
      .map((element) => element.id);
    expect(runtimeIds.length).toBeGreaterThan(1);
    for (const runtimeId of runtimeIds) {
      drawingCanvasProps.evaluation.computedGeometry.set(runtimeId, {
        kind: "point",
        elementId: runtimeId,
        name: runtimeId,
        x: 10,
        y: 20
      });
    }

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 17, documentVersion: 1, normalizedSourceOffset: source.indexOf("P") }
      }));
    });

    expect(useCadUiStore.getState().selectedElementIds).toEqual(runtimeIds);
    expect(useCadUiStore.getState().selectedElementId).toBe(runtimeIds[0]);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 18, documentVersion: 1, normalizedSourceOffset: source.indexOf("P") }
      }));
    });

    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);
    expect(useCadUiStore.getState().selectedElementIds).toEqual(runtimeIds);
  });

  it.each([
    ["hidden", "nui 1\npoint A = coordinate(x: 0, y: 0, visible: false)", "A", false],
    ["disabled", "nui 1\npoint A = coordinate(x: 0, y: 0, enabled: false)", "A", false],
    ["non-renderable", "nui 1\nmodule M() {\n  point P = coordinate(x: 0, y: 0)\n}\ninstance A = M()", "A", false]
  ] as const)("handles a %s primary without changing activity or viewport", async (_label, source, token, shouldSelect) => {
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 1 }
      }));
    });
    useCadUiStore.getState().setCanvasViewport({ panX: 17, panY: -9, zoom: 2 });
    const beforeViewport = useCadUiStore.getState().canvasViewport;
    const beforeElements = useCadDocumentStore.getState().elements.map((element) => ({
      id: element.id,
      activity: element.activity
    }));
    const beforeModifiers = useCadDocumentStore.getState().modifiers;

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasNavigationRequest", requestId: 19, documentVersion: 1, normalizedSourceOffset: source.indexOf(token) }
      }));
    });

    const targetId = useCadDocumentStore.getState().elements.find((element) => element.name === "A")?.id;
    if (shouldSelect) {
      expect(useCadUiStore.getState().selectedElementId).toBe(targetId);
    } else {
      expect(useCadUiStore.getState()).toMatchObject({
        selectedElementId: null,
        selectedElementIds: [],
        selectionAnchorElementId: null
      });
    }
    expect(useCadDocumentStore.getState().elements.map((element) => ({ id: element.id, activity: element.activity }))).toEqual(beforeElements);
    expect(useCadDocumentStore.getState().modifiers).toEqual(beforeModifiers);
    expect(useCadUiStore.getState().canvasViewport).toEqual(beforeViewport);
  });

  it("refuses read-only selection then synchronizes ordinary Duplicate as Snapshot through current Host authority", async () => {
    const source = "nui 1\nline AB = segment(start: (2, 4), end: (12, 4))";
    const api = { postMessage: vi.fn() };
    const view = render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 41, hostDocumentUri: "file:///tmp/snapshot-selection.nui" }
      }));
    });
    const state = useCadDocumentStore.getState();
    const line = state.elements.find((element) => element.name === "AB")!;
    useCadUiStore.getState().setCanvasSelectionEligibility(state.elements, new Set(state.elements.map(({ id }) => id)));
    selectElement(line.id, "replace", true);
    drawingCanvasProps.evaluation = {
      computedGeometry: new Map([[line.id, {
        kind: "line",
        elementId: line.id,
        name: line.name,
        startPointId: null,
        endPointId: null,
        start: { kind: "point", elementId: `${line.id}:start`, name: "AB.start", x: 2, y: 4 },
        end: { kind: "point", elementId: `${line.id}:end`, name: "AB.end", x: 12, y: 4 },
        length: 10,
        startAngleDeg: 0,
        endAngleDeg: 180,
        startTangentAngleDeg: 0,
        endTangentAngleDeg: 180
      }]]),
      errors: [],
      warnings: [],
      evaluatedElementIds: new Set(state.elements.map(({ id }) => id)),
      effectiveEnabledElementIds: new Set(state.elements.map(({ id }) => id)),
      effectiveVisibleElementIds: new Set(state.elements.map(({ id }) => id))
    } as EvaluationResult;
    await act(async () => { view.rerender(<VSCodeAppForTest api={api} />); });

    const heldOrdinary = observedSnapshotSelection(api);
    const duplicate = (snapshotSelection = observedSnapshotSelection(api)) => act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri: "file:///tmp/snapshot-selection.nui",
          snapshotSelection,
          snapshotSaveRequestId: 1 }
      }));
    });

    const projectedReadOnly = { ...line, id: "imported-read-only-runtime" };
    const presentation = [...state.elements, projectedReadOnly];
    await act(async () => {
      const ui = useCadUiStore.getState();
      ui.setCanvasSelectionEligibility(presentation, new Set(presentation.map(element => element.id)), new Set([projectedReadOnly.id]));
      ui.applySelection(presentation, {
        selectedElementId: line.id, selectedElementIds: [line.id, projectedReadOnly.id], selectionAnchorElementId: line.id
      });
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([line.id, projectedReadOnly.id]);
    const before = useCadDocumentStore.getState();
    const heldMixed = observedSnapshotSelection(api);
    expect(heldMixed.generation).not.toBe(heldOrdinary.generation);
    await duplicate(heldMixed);
    expect(api.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasSnapshotSavePlan" }));
    expect(useCadUiStore.getState().commandErrorMessage).toContain("編集できません");
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadDocumentStore.getState().sourceRevision).toBe(before.sourceRevision);
    expect(useCadDocumentStore.getState().selectionPast).toBe(before.selectionPast);

    await act(async () => {
      useCadUiStore.getState().setCanvasSelectionEligibility(state.elements, new Set(state.elements.map(element => element.id)));
      selectElement(line.id, "replace");
    });
    const afterReplacement = useCadDocumentStore.getState();
    expect(observedSnapshotSelection(api).generation).not.toBe(heldMixed.generation);
    // The authored member and Source version are unchanged; neither invocation is fresh.
    await duplicate(heldMixed);
    await duplicate(heldOrdinary);
    expect(api.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasSnapshotSavePlan" }));
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadDocumentStore.getState().sourceRevision).toBe(afterReplacement.sourceRevision);
    expect(useCadDocumentStore.getState().selectionPast).toBe(afterReplacement.selectionPast);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([line.id]);
    await duplicate();

    const plans=api.postMessage.mock.calls.map(([message])=>message).filter(message=>message?.type==="canvasSnapshotSavePlan");
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({documentVersion:41,requestId:1,
      sourceText:expect.stringContaining("segment(start: (2, 4), end: (12, 4))")});
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadDocumentStore.getState().past).toBe(afterReplacement.past);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([line.id]);
  });

  it("shows the target-specific rejection for a mixed supported and unsupported selection without mutation", async () => {
    const source = [
      "nui 1",
      "point P = coordinate(x: 1, y: 2)",
      'text T = label(text: "REJECT", anchor: (4, 5), size: 3)'
    ].join("\n");
    const api = { postMessage: vi.fn() };
    const view = render(<VSCodeAppForTest api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 51, hostDocumentUri: "file:///tmp/snapshot-reject.nui" }
      }));
    });

    const state = useCadDocumentStore.getState();
    const point = state.elements.find((element) => element.name === "P")!;
    const text = state.elements.find((element) => element.name === "T")!;
    const selectedIds = [point.id, text.id];
    const completeIds = new Set(state.elements.map(({ id }) => id));
    act(() => {
      useCadUiStore.getState().setCanvasSelectionEligibility(state.elements, completeIds);
      useCadUiStore.setState({
        selectedElementId: point.id,
        selectedElementIds: selectedIds,
        selectionAnchorElementId: point.id,
        selectionSubject: { kind: "elements" }
      });
    });
    drawingCanvasProps.evaluation = {
      computedGeometry: new Map<string, ComputedGeometry>([
        [point.id, { kind: "point", elementId: point.id, name: "P", x: 1, y: 2 }],
        [text.id, {
          kind: "text",
          elementId: text.id,
          name: "T",
          text: "REJECT",
          anchor: { kind: "point", elementId: `${text.id}:anchor`, name: "T.anchor", x: 4, y: 5 },
          fontSize: 3
        }]
      ]),
      errors: [],
      warnings: [],
      evaluatedElementIds: completeIds,
      effectiveEnabledElementIds: completeIds,
      effectiveVisibleElementIds: completeIds
    };
    await act(async () => { view.rerender(<VSCodeAppForTest api={api} />); });

    const sourceBefore = useCadDocumentStore.getState().sourceText;
    const pastBefore = useCadDocumentStore.getState().past;
    const futureBefore = useCadDocumentStore.getState().future;
    const selectionPastBefore = useCadDocumentStore.getState().selectionPast;
    const selectionFutureBefore = useCadDocumentStore.getState().selectionFuture;
    const selectionBefore = {
      selectedElementId: useCadUiStore.getState().selectedElementId,
      selectedElementIds: useCadUiStore.getState().selectedElementIds,
      selectionAnchorElementId: useCadUiStore.getState().selectionAnchorElementId,
      selectionSubject: useCadUiStore.getState().selectionSubject
    };
    const snapshotSelection = observedSnapshotSelection(api);
    api.postMessage.mockClear();

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri: "file:///tmp/snapshot-reject.nui",
          snapshotSelection,
          snapshotSaveRequestId: 1 }
      }));
    });

    const reason = `選択要素 ${text.id} はスナップショットに対応しないジオメトリです (unsupported-geometry-kind)。`;
    expect(screen.queryByRole("alert")).toBeNull();
    const operationFailures = () => api.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message?.type === "surfaceOperationFailure");
    const snapshotRefusals = () => api.postMessage.mock.calls
      .map(([message])=>message).filter(message=>message?.type==="canvasSnapshotSaveRejected");
    expect(snapshotRefusals()).toEqual([
      expect.objectContaining({type:"canvasSnapshotSaveRejected",requestId:1,
        incarnationId:snapshotSelection.incarnationId,explanation:reason})
    ]);
    expect(operationFailures()).toHaveLength(0);
    expect(useCadUiStore.getState().commandErrorMessage).toBe(reason);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceBefore);
    expect(useCadDocumentStore.getState().past).toEqual(pastBefore);
    expect(useCadDocumentStore.getState().future).toEqual(futureBefore);
    expect(useCadDocumentStore.getState().selectionPast).toEqual(selectionPastBefore);
    expect(useCadDocumentStore.getState().selectionFuture).toEqual(selectionFutureBefore);
    expect({
      selectedElementId: useCadUiStore.getState().selectedElementId,
      selectedElementIds: useCadUiStore.getState().selectedElementIds,
      selectionAnchorElementId: useCadUiStore.getState().selectionAnchorElementId,
      selectionSubject: useCadUiStore.getState().selectionSubject
    }).toEqual(selectionBefore);
    expect(api.postMessage.mock.calls.map(([message]) => message)
      .filter((message) => message?.type === "canvasSnapshotSavePlan")).toHaveLength(0);

    await act(async () => { view.rerender(<VSCodeAppForTest api={api} />); });
    expect(snapshotRefusals()).toHaveLength(1);
    expect(operationFailures()).toHaveLength(0);
    act(() => useCadUiStore.getState().setCommandErrorMessage(reason));
    expect(snapshotRefusals()).toHaveLength(1);
    expect(operationFailures()).toHaveLength(1);
    expect(operationFailures()[0]).toMatchObject({ message: reason });
  });

  it.each(["LF at EOF", "CRLF at root boundary", "CRLF mid-declaration"] as const)(
    "#3221 prepares imported Canvas runtime geometry with its exact graph authority (%s)", async (mode) => {
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(true);
    const api = { postMessage: vi.fn() };
    const crlf = mode.startsWith("CRLF");
    const rawSource = crlf ? fixture.source.replace(/\n/g, "\r\n") : fixture.source;
    const view = render(<VSCodeAppForTest api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "replaceTextDocument",
          sourceText: rawSource,
          documentVersion: issue1651DocumentVersion,
          hostDocumentUri: issue1651RootDocumentUri
        }
      }));
    });
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: fixture.publication }));
    });
    const runtime = drawingCanvasProps.multiDocumentRuntimePresentation!;
    const imported = runtime.elements.find((element) => element.name === "Imported")!;
    const rootPoint = runtime.elements.find((element) => element.name === "A")!;
    expect(imported).toBeDefined();
    expect(rootPoint).toBeDefined();
    expect(imported.parentGroupId).not.toBe(rootPoint.parentGroupId);
    expect(sourceOwnerForRuntimeElementId(fixture.compiled, imported.id)).toMatchObject({
      kind: "moduleBody",
      sourceDocumentId: "file:///workspace/module_test_lib.nui"
    });

    const localState = useCadDocumentStore.getState();
    expect(localState.elements.some((element) => element.id === imported.id)).toBe(false);
    expect(runtime.graphRevision).not.toBe(localState.compiledDocumentRevision);
    const runtimePointIds = runtime.elements.filter((element) => element.type === "freePoint").map((element) => element.id);
    const sourceBefore = useCadDocumentStore.getState().sourceText;
    const historyBefore = useCadDocumentStore.getState().past;
    drawingCanvasProps.evaluation = completeGraphSnapshotEvaluationFor(runtime.elements);
    act(() => {
      useCadUiStore.getState().setCanvasSelectionEligibility(runtime.elements, new Set(runtime.elements.map(({ id }) => id)));
      useCadUiStore.setState({
        selectedElementId: imported.id,
        selectedElementIds: [imported.id, rootPoint.id],
        selectionAnchorElementId: imported.id,
        selectionSubject: { kind: "elements" }
      });
    });
    await act(async () => { view.rerender(<VSCodeAppForTest api={api} />); });
    for (const id of [imported.id, rootPoint.id]) {
      expect(drawingCanvasProps.evaluation.evaluatedElementIds).toContain(id);
      expect(drawingCanvasProps.evaluation.effectiveEnabledElementIds).toContain(id);
      expect(drawingCanvasProps.evaluation.effectiveVisibleElementIds).toContain(id);
    }
    expect(drawingCanvasProps.evaluation.computedGeometry.get(imported.id)).toMatchObject({ x: 50, y: 0 });
    expect(drawingCanvasProps.evaluation.computedGeometry.get(rootPoint.id)).toMatchObject({ x: 0, y: 0 });

    act(() => useCadUiStore.getState().setCommandErrorMessage("stale snapshot rejection"));
    expect(screen.queryByRole("alert")).toBeNull();
    const snapshotSelection = observedSnapshotSelection(api);
    api.postMessage.mockClear();
    evaluationRevisionCapture.revisions = [];
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri: issue1651RootDocumentUri,
          snapshotSelection,
          snapshotSaveRequestId: 1 }
      }));
    });

    expect(useCadUiStore.getState().commandErrorMessage).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    const plans=api.postMessage.mock.calls.map(([message])=>message).filter(message=>message?.type==="canvasSnapshotSavePlan");
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({requestId:1,documentVersion:issue1651DocumentVersion,
      graphAuthority:{rootDocumentId:fixture.publication.graph.rootDocumentId,graphRevision:fixture.publication.graph.revision}});
    expect(plans[0].sourceText).toContain("nui 1");
    expect(plans[0].sourceText).toContain("coordinate(x: 50, y: 0)");
    expect(plans[0].sourceText).toContain("coordinate(x: 0, y: 0)");
    expect(api.postMessage.mock.calls.some(([message])=>message.type==="canvasCommit")).toBe(false);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceBefore);
    expect(useCadDocumentStore.getState().past).toEqual(historyBefore);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([imported.id,rootPoint.id]);
    expect(runtimePointIds).toContain(imported.id);

  });

  it.each([
    "missing ownership",
    "corrupted ownership",
    "stale graph",
    "changed imported dependency",
    "stale evaluation",
    "stale host document version",
    "stale host Source"
  ] as const)("rejects graph snapshot with %s without mutation", async (failure) => {
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(true);
    let publication = structuredClone(fixture.publication);

    const api = { postMessage: vi.fn() };
    const view = render(<VSCodeAppForTest api={api} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "replaceTextDocument",
          sourceText: fixture.source,
          documentVersion: issue1651DocumentVersion,
          hostDocumentUri: issue1651RootDocumentUri
        }
      }));
      window.dispatchEvent(new MessageEvent("message", { data: publication }));
    });
    let runtime = drawingCanvasProps.multiDocumentRuntimePresentation!;
    const runtimeElements = runtime.elements;
    const imported = runtimeElements.find((element) => element.name === "Imported")!;
    const rootPoint = runtimeElements.find((element) => element.name === "A")!;
    drawingCanvasProps.evaluation = completeGraphSnapshotEvaluationFor(runtimeElements);
    act(() => {
      useCadUiStore.getState().setCanvasSelectionEligibility(runtimeElements, new Set(runtimeElements.map(({ id }) => id)));
      useCadUiStore.setState({
        selectedElementId: imported.id,
        selectedElementIds: [imported.id, rootPoint.id],
        selectionAnchorElementId: imported.id,
        selectionSubject: { kind: "elements" }
      });
    });
    await act(async () => { view.rerender(<VSCodeAppForTest api={api} />); });

    // Establish that every case starts from the same complete, current graph evaluation
    // and valid two-element Canvas selection as the successful positive control.
    expect(runtime.graphRevision).toBe(fixture.publication.graph.revision);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([imported.id, rootPoint.id]);
    expect(useCadUiStore.getState().selectionSubject).toEqual({ kind: "elements" });
    for (const id of [imported.id, rootPoint.id]) {
      expect(drawingCanvasProps.evaluation.evaluatedElementIds).toContain(id);
      expect(drawingCanvasProps.evaluation.effectiveEnabledElementIds).toContain(id);
      expect(drawingCanvasProps.evaluation.effectiveVisibleElementIds).toContain(id);
      expect(drawingCanvasProps.evaluation.computedGeometry.has(id)).toBe(true);
    }
    expect(drawingCanvasProps.evaluation.computedGeometry.get(imported.id)).toMatchObject({ x: 50, y: 0 });
    expect(drawingCanvasProps.evaluation.computedGeometry.get(rootPoint.id)).toMatchObject({ x: 0, y: 0 });
    expect(evaluationStateControl.isCurrent).toBe(true);

    if (failure === "missing ownership") {
      const owners = publication.canvasRuntime!.modulePresentation.sourceOwnership!.owners;
      publication.canvasRuntime!.modulePresentation.sourceOwnership!.owners = owners
        .filter((owner) => owner.runtimeElementId !== imported.id);
    } else if (failure === "corrupted ownership") {
      const importedOwner = publication.canvasRuntime!.modulePresentation.sourceOwnership!.owners
        .find((owner) => owner.runtimeElementId === imported.id)!;
      importedOwner.statement.range.startLine += 1;
    } else if (failure === "stale graph") {
      publication.graph.revision += 1;
      expect(publication.graph.revision).not.toBe(runtime.graphRevision);
    } else if (failure === "changed imported dependency") {
      const changedPublication = structuredClone(publication);
      changedPublication.graph.revision += 1;
      changedPublication.canvasRuntime!.graphRevision += 1;
      changedPublication.canvasRuntime!.modulePresentation.sourceOwnership!.graphRevision += 1;
      const dependency = changedPublication.graph.dependencyFingerprints[0]!;
      dependency.savedSourceFingerprint += ":changed";
      publication = changedPublication;
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data: publication }));
      });
      runtime = drawingCanvasProps.multiDocumentRuntimePresentation!;
      expect(runtime.graphRevision).toBe(publication.graph.revision);
      expect(publication.canvasRuntime!.modulePresentation.sourceOwnership!.graphRevision)
        .toBe(publication.graph.revision);
      expect(publication.canvasRuntime!.modulePresentation.sourceOwnership!.dependencySourceIdentities)
        .not.toEqual(publication.graph.dependencyFingerprints);
    } else if (failure === "stale evaluation") {
      evaluationStateControl.isCurrent = false;
    } else if (failure === "stale host document version") {
      const changedPublication = structuredClone(publication);
      changedPublication.documentVersion += 1;
      changedPublication.graph.revision += 1;
      changedPublication.canvasRuntime!.graphRevision += 1;
      changedPublication.canvasRuntime!.modulePresentation.sourceOwnership!.graphRevision += 1;
      publication = changedPublication;
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data: publication }));
      });
      expect(publication.documentVersion).not.toBe(issue1651DocumentVersion);
      expect(publication.canvasRuntime!.graphRevision).toBe(publication.graph.revision);
    } else if (failure === "stale host Source") {
      act(() => {
        useCadDocumentStore.getState().replaceTextDocument(`${fixture.source}\n`, {
          currentFilePath: null,
          dirtySinceSave: true
        });
      });
      expect(useCadDocumentStore.getState().sourceText).not.toBe(publication.graph.rootSource.normalizedSource);
    }

    const sourceBefore = useCadDocumentStore.getState().sourceText;
    const pastBefore = useCadDocumentStore.getState().past;
    const futureBefore = useCadDocumentStore.getState().future;
    const selectionPastBefore = useCadDocumentStore.getState().selectionPast;
    const selectionFutureBefore = useCadDocumentStore.getState().selectionFuture;
    const selectionBefore = useCadUiStore.getState().selectedElementIds;
    const snapshotSelection = observedSnapshotSelection(api);
    api.postMessage.mockClear();
    evaluationRevisionCapture.revisions = [];

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri: issue1651RootDocumentUri,
          snapshotSelection,
          snapshotSaveRequestId: 1 }
      }));
    });

    if (failure === "missing ownership" || failure === "corrupted ownership") {
      expect(useCadUiStore.getState().commandErrorMessage)
        .toBe(`要素 ${imported.id} のSource位置を現在の文書で特定できません。`);
      expect(evaluationRevisionCapture.revisions).toContain(runtime.graphRevision);
    } else {
      expect(useCadUiStore.getState().commandErrorMessage)
        .toBe("現在のSource、Canvas選択、評価結果を確認できないため、スナップショットを中止しました。");
      if (failure === "stale graph") {
        expect(publication.graph.revision).not.toBe(runtime.graphRevision);
      } else if (failure === "changed imported dependency") {
        expect(publication.canvasRuntime!.graphRevision).toBe(publication.graph.revision);
        expect(publication.canvasRuntime!.modulePresentation.sourceOwnership!.dependencySourceIdentities)
          .not.toEqual(publication.graph.dependencyFingerprints);
      } else if (failure === "stale evaluation") {
        expect(evaluationStateControl.isCurrent).toBe(false);
        expect(evaluationRevisionCapture.revisions).toContain(runtime.graphRevision);
      } else if (failure === "stale host document version") {
        expect(publication.documentVersion).not.toBe(issue1651DocumentVersion);
      } else {
        expect(useCadDocumentStore.getState().sourceText).not.toBe(publication.graph.rootSource.normalizedSource);
      }
    }
    expect(api.postMessage.mock.calls.map(([message]) => message)
      .filter((message) => message?.type === "canvasSnapshotSavePlan")).toHaveLength(0);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceBefore);
    expect(useCadDocumentStore.getState().past).toEqual(pastBefore);
    expect(useCadDocumentStore.getState().future).toEqual(futureBefore);
    expect(useCadDocumentStore.getState().selectionPast).toEqual(selectionPastBefore);
    expect(useCadDocumentStore.getState().selectionFuture).toEqual(selectionFutureBefore);
    expect(useCadUiStore.getState().selectedElementIds).toEqual(selectionBefore);
  });

  it("selects a concrete Module instance when a descendant is presented", async () => {
    const source = [
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 80, y: 0)",
      "}",
      "instance A = M()"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 31 }
      }));
    });
    const state = useCadDocumentStore.getState();
    const instance = state.elements.find((element) => element.type === "moduleInstance" && element.name === "A")!;
    const child = state.elements.find((element) => element.parentGroupId === instance.id && element.name === "P")!;
    drawingCanvasProps.evaluation.computedGeometry.set(child.id, {
      kind: "point",
      elementId: child.id,
      name: child.name,
      x: 80,
      y: 0
    });
    const canvas = screen.getByTestId("canvas");
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 100,
      bottom: 100,
      width: 100,
      height: 100,
      toJSON: () => ({})
    } as DOMRect);
    useCadUiStore.getState().setCanvasViewport({ panX: 0, panY: 0, zoom: 1 });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasNavigationRequest",
          requestId: 311,
          documentVersion: 31,
          normalizedSourceOffset: source.indexOf("A = M")
        }
      }));
    });

    expect(useCadUiStore.getState().selectedElementIds).toEqual([instance.id]);
    expect(useCadUiStore.getState().selectedElementId).toBe(instance.id);
    expect(useCadUiStore.getState().selectedElementIds).not.toContain(child.id);
    expect(useCadUiStore.getState().canvasViewport).toEqual({ panX: -80, panY: 0, zoom: 1 });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 311,
      status: "resolved",
      degradations: []
    });
  });

  it("keeps the existing selection and viewport when a Module instance has no own presentation", async () => {
    const source = [
      "nui 1",
      "point Existing = coordinate(x: 0, y: 0)",
      "module M() {",
      "  if (false) {", "    point P = coordinate(x: 80, y: 0)", "  }",
      "}",
      "instance A = M()"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 32 }
      }));
    });
    const state = useCadDocumentStore.getState();
    const existing = state.elements.find((element) => element.name === "Existing")!;
    useCadUiStore.getState().setCanvasSelectionEligibility(state.elements, new Set([existing.id]));
    selectElement(existing.id, "replace", true);
    useCadUiStore.getState().setCanvasViewport({ panX: 17, panY: -9, zoom: 2 });
    const viewportBefore = { ...useCadUiStore.getState().canvasViewport };

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "canvasNavigationRequest",
          requestId: 321,
          documentVersion: 32,
          normalizedSourceOffset: source.indexOf("A = M")
        }
      }));
    });

    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: existing.id,
      selectedElementIds: [existing.id],
      selectionAnchorElementId: existing.id
    });
    expect(useCadUiStore.getState().canvasViewport).toEqual(viewportBefore);
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationResult",
      requestId: 321,
      status: "failed",
      reason: "no-revealable-runtime-target"
    });
  });

  it("reselects current materializations for a generated group inside a reusable Module body", async () => {
    const source = [
      "nui 1",
      "module Leaf() {",
      "  point P = coordinate(x: 80, y: 0)",
      "}",
      "module Outer() {",
      "  instance FirstChild = Leaf()",
      "  instance SecondChild = Leaf()",
      "}",
      "instance First = Outer()",
      "instance Second = Outer()"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    render(<VSCodeAppForTest api={api} />);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "replaceTextDocument", sourceText: source, documentVersion: 61 }
      }));
    });
    const before = useCadDocumentStore.getState();
    const childIndexes = before.doc.statements.flatMap((statement, index) =>
      statement.kind === "moduleInstance" && (statement.name === "FirstChild" || statement.name === "SecondChild")
        ? [index]
        : []
    );
    const childTargets = childIndexes.map((childIndex) => ({
      childIndex,
      statementId: before.doc.statementMap?.statementIdByStatementIndex?.get(childIndex)
    }));
    expect(childTargets).toHaveLength(2);
    expect(childTargets.every((target) => target.statementId)).toBe(true);
    if (childTargets.some((target) => !target.statementId)) return;
    const oldChildRuntimeIds = new Set(
      before.doc.moduleMaterialization?.executionStatements
        .filter((entry) => childIndexes.includes(entry.sourceStatementIndex))
        .map((entry) => entry.runtimeElementId) ?? []
    );

    const planned = planInlineModule({
      source: {
        normalizedSource: source,
        sourceRevision: before.currentSourceRevision
      },
      compiled: before.doc,
      targets: childTargets.map((target) => ({ documentKey: null, statementId: target.statementId! })),
      policy: {
        includeHiddenInstances: false,
        includeDisabledInstances: false
      }
    });
    expect(planned.status).toBe("planned");
    if (planned.status !== "planned") return;
    expect(planned.targets.filter((target) => target.status === "inlined")).toHaveLength(2);
    const nextSource = applyLineSplices(source, planned.splices);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: nextSource, documentVersion: 62, reason: "edit" }
      }));
    });
    const after = useCadDocumentStore.getState();
    const generatedGroupIndexes = after.doc.statements.flatMap((statement, index) =>
      statement.kind === "namespace" && (statement.name === "FirstChild" || statement.name === "SecondChild")
        ? [index]
        : []
    );
    expect(generatedGroupIndexes).toHaveLength(2);
    const generatedGroups = generatedGroupIndexes.map((index) => after.doc.statements[index]);
    expect(generatedGroups.every((statement) => statement?.kind === "namespace")).toBe(true);
    if (generatedGroups.some((statement) => statement?.kind !== "namespace")) return;

    expect(after.elements.some(element=>["FirstChild","SecondChild"].includes(element.name)&&element.type==="group")).toBe(false);
    const generatedGeometryMaterializations = generatedGroupIndexes.flatMap(groupIndex =>
      after.doc.moduleMaterialization!.executionStatements.filter(entry =>
        after.doc.statements[entry.sourceStatementIndex]?.enclosing?.statementIndex===groupIndex &&
        entry.statement.name==="P"
      ).map(entry=>entry.runtimeElementId));
    expect(generatedGeometryMaterializations.length).toBeGreaterThanOrEqual(4);
    for (const element of after.elements.filter((element) => element.name === "P")) {
      drawingCanvasProps.evaluation.computedGeometry.set(element.id, {
        kind: "point",
        elementId: element.id,
        name: element.name,
        x: 80,
        y: 0
      });
    }
    await act(async () => {
      publishAllCurrentElementsAsPresented();
    });

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: {
          type: "inlineModuleSelectionRequest",
          requestId: 621,
          documentVersion: 62,
          normalizedSource: nextSource,
          generatedGroups: generatedGroupIndexes.map((generatedGroupIndex, index) => {
            const generatedGroup = generatedGroups[index]!;
            return {
              sourceStatementIndex: generatedGroupIndex,
              sourceRange: {
                from: generatedGroup.documentRange.from,
                to: generatedGroup.documentRange.to
              },
              generatedGroupName: generatedGroup.name
            };
          })
        }
      }));
    });

    expect(useCadUiStore.getState().selectedElementIds).toEqual(generatedGeometryMaterializations);
    expect(useCadUiStore.getState().selectedElementIds.some((id) => oldChildRuntimeIds.has(id))).toBe(false);
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "inlineModuleSelectionResult",
      requestId: 621,
      documentVersion: 62,
      status: "selected",
      selectedRuntimeElementIds: generatedGeometryMaterializations
    });
  });

  it("#2307 keeps Canvas-origin Inline reselection out of selection history across Undo and Redo", async () => {
    const source = [
      "nui 1",
      "module Stamp() {",
      "  point Anchor = coordinate(x: 10, y: 20)",
      "}",
      "instance One = Stamp()"
    ].join("\n");
    const api = { postMessage: vi.fn() };
    const send = async (data: unknown) => {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data }));
      });
    };
    const canvasHistoryRequests = () => api.postMessage.mock.calls.filter(
      ([message]) => message?.type === "canvasHistoryRequest"
    );

    render(<VSCodeAppForTest api={api} />);
    await send({ type: "replaceTextDocument", sourceText: source, documentVersion: 1 });
    publishAllCurrentElementsAsPresented();

    const before = useCadDocumentStore.getState();
    const one = before.elements.find((element) =>
      element.type === "moduleInstance" && element.name === "One"
    );
    expect(one).toBeDefined();
    if (!one) return;
    const oldRuntimeElementIds = new Set(before.elements.map((element) => element.id));
    selectElement(one.id, "replace", true);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);

    const oneStatementIndex = before.doc.statements.findIndex((statement) =>
      statement.kind === "moduleInstance" && statement.name === "One"
    );
    const oneStatementId = before.doc.statementMap?.statementIdByStatementIndex?.get(oneStatementIndex);
    expect(oneStatementId).toBeDefined();
    if (!oneStatementId) return;
    const planned = planInlineModule({
      source: {
        normalizedSource: source,
        sourceRevision: before.currentSourceRevision
      },
      compiled: before.doc,
      targets: [{ documentKey: null, statementId: oneStatementId }],
      policy: {
        includeHiddenInstances: false,
        includeDisabledInstances: false
      }
    });
    expect(planned.status).toBe("planned");
    if (planned.status !== "planned") return;
    const nextSource = applyLineSplices(source, planned.splices);
    expect(nextSource).toContain("namespace One {");

    // Model the successful Canvas-origin Source mutation through the same
    // pending commit/authoritative publication boundary used in production.
    useCadDocumentStore.getState().commitText(nextSource, "command");
    drawingCanvasProps.postCanvasCommit!(323);
    await send({
      type: "canvasCommitResult",
      operationId: 323,
      status: "accepted",
      documentVersion: 2
    });
    await send({
      type: "commitText",
      sourceText: nextSource,
      documentVersion: 2,
      reason: "edit"
    });

    const after = useCadDocumentStore.getState();
    const generatedGroupIndex = after.doc.statements.findIndex((statement) =>
      statement.kind === "namespace" && statement.name === "One"
    );
    expect(generatedGroupIndex).toBeGreaterThanOrEqual(0);
    if (generatedGroupIndex < 0) return;
    const generatedGroup = after.doc.statements[generatedGroupIndex];
    expect(generatedGroup?.kind).toBe("namespace");
    if (!generatedGroup || generatedGroup.kind !== "namespace") return;
    const anchorIndex = after.doc.statements.findIndex(statement=>statement.name==="Anchor" && statement.enclosing?.statementIndex===generatedGroupIndex);
    expect(anchorIndex).toBeGreaterThanOrEqual(0);
    const generatedGeometryIds = [after.doc.statementMap.elementIdByStatementIndex.get(anchorIndex)!];
    expect(generatedGeometryIds).not.toHaveLength(0);
    if (generatedGeometryIds.length === 0) return;
    for (const element of after.elements.filter((element) => element.name === "Anchor")) {
      drawingCanvasProps.evaluation.computedGeometry.set(element.id, {
        kind: "point",
        elementId: element.id,
        name: element.name,
        x: 10,
        y: 20
      });
    }
    publishAllCurrentElementsAsPresented();

    await send({
      type: "inlineModuleSelectionRequest",
      requestId: 632,
      documentVersion: 2,
      normalizedSource: nextSource,
      generatedGroups: [{
        sourceStatementIndex: generatedGroupIndex,
        sourceRange: {
          from: generatedGroup.documentRange.from,
          to: generatedGroup.documentRange.to
        },
        generatedGroupName: generatedGroup.name
      }]
    });

    expect(useCadDocumentStore.getState().sourceText).toBe(nextSource);
    expect(useCadUiStore.getState().selectedElementIds).toEqual(generatedGeometryIds);
    expect(useCadUiStore.getState().selectedElementIds.some((id) => oldRuntimeElementIds.has(id))).toBe(false);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(0);
    expect(useCadDocumentStore.getState().past.at(-1)?.selection).toMatchObject({
      selectedElementId: one.id,
      selectedElementIds: [one.id],
      selectionAnchorElementId: one.id
    });
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "inlineModuleSelectionResult",
      requestId: 632,
      documentVersion: 2,
      status: "selected",
      selectedRuntimeElementIds: generatedGeometryIds
    });

    await send({ type: "canvasCommand", commandId: "undo" });
    expect(canvasHistoryRequests()).toHaveLength(1);
    expect(canvasHistoryRequests()[0]?.[0]).toEqual(expect.objectContaining({
      type: "canvasHistoryRequest",
      direction: "undo",
      expectedDocumentVersion: 2
    }));
    expect(useCadUiStore.getState().selectedElementIds).toEqual(generatedGeometryIds);

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: source, documentVersion: 3, reason: "undo" }
      }));
    });
    const undoOne = useCadDocumentStore.getState().elements.find((element) =>
      element.type === "moduleInstance" && element.name === "One"
    );
    expect(undoOne).toBeDefined();
    if (!undoOne) return;
    expect(undoOne.id).not.toBe(one.id);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    await act(async () => {
      publishAllCurrentElementsAsPresented();
      await Promise.resolve();
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);
    expect(canvasHistoryRequests()).toHaveLength(1);

    await send(canvasHistoryReplyFor(api));
    await send({ type: "canvasCommand", commandId: "undo" });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(0);
    expect(canvasHistoryRequests()).toHaveLength(1);

    await send({ type: "canvasCommand", commandId: "redo" });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);
    expect(canvasHistoryRequests()).toHaveLength(1);

    await send({ type: "canvasCommand", commandId: "redo" });
    expect(canvasHistoryRequests()).toHaveLength(2);
    expect(canvasHistoryRequests()[1]?.[0]).toEqual(expect.objectContaining({
      type: "canvasHistoryRequest",
      direction: "redo",
      expectedDocumentVersion: 3
    }));

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "commitText", sourceText: nextSource, documentVersion: 4, reason: "redo" }
      }));
      publishAllCurrentElementsAsPresented();
      await Promise.resolve();
    });
    const redoState = useCadDocumentStore.getState();
    const redoAnchorIndex = redoState.doc.statements.findIndex(statement=>statement.name==="Anchor" && statement.enclosing?.statementIndex===generatedGroupIndex);
    expect(redoAnchorIndex).toBeGreaterThanOrEqual(0);
    const redoGeneratedGeometryIds = [redoState.doc.statementMap.elementIdByStatementIndex.get(redoAnchorIndex)!];
    expect(redoGeneratedGeometryIds).not.toHaveLength(0);
    await send(canvasHistoryReplyFor(api));
    for (const element of redoState.elements.filter((element) => element.name === "Anchor")) {
      drawingCanvasProps.evaluation.computedGeometry.set(element.id, {
        kind: "point",
        elementId: element.id,
        name: element.name,
        x: 10,
        y: 20
      });
    }
    await act(async () => {
      publishAllCurrentElementsAsPresented();
      await Promise.resolve();
    });
    const redoGroupStatement = redoState.doc.statements[generatedGroupIndex];
    expect(redoGroupStatement?.kind).toBe("namespace");
    if (!redoGroupStatement || redoGroupStatement.kind !== "namespace") return;
    await send({
      type: "inlineModuleSelectionRequest",
      requestId: 633,
      documentVersion: 4,
      normalizedSource: nextSource,
      generatedGroups: [{
        sourceStatementIndex: generatedGroupIndex,
        sourceRange: {
          from: redoGroupStatement.documentRange.from,
          to: redoGroupStatement.documentRange.to
        },
        generatedGroupName: redoGroupStatement.name
      }]
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual(redoGeneratedGeometryIds);
    expect(useCadUiStore.getState().selectedElementIds.some((id) => oldRuntimeElementIds.has(id))).toBe(false);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(0);
    expect(api.postMessage).toHaveBeenCalledWith({
      type: "inlineModuleSelectionResult",
      requestId: 633,
      documentVersion: 4,
      status: "selected",
      selectedRuntimeElementIds: redoGeneratedGeometryIds
    });
    expect(useCadDocumentStore.getState().sourceText).toBe(nextSource);
  });

});

it("supplies the open Host root across a graph gap and rejects a superseded publication", async () => {
  const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(true);
  const root = issue1651RootDocumentUri;
  const version = issue1651DocumentVersion;
  const send = (data: unknown) => act(() => {
    window.dispatchEvent(new MessageEvent("message", { data }));
  });
  const view = render(<VSCodeAppForTest api={{ postMessage: vi.fn() }} />);
  expect(drawingCanvasProps.hostRootDocumentId).toBeNull();

  send({ type: "replaceTextDocument", documentVersion: version, sourceText: fixture.source, hostDocumentUri: root });
  const epoch = drawingCanvasProps.hostDocumentEpoch;
  expect(drawingCanvasProps.hostRootDocumentId).toBe(root);
  send(fixture.publication);
  expect(drawingCanvasProps.multiDocumentRuntimePresentation?.rootDocumentId).toBe(root);
  expect(drawingCanvasProps.awaitingHostGraph).toBe(false);

  send({
    type: "multiDocumentGraphPublication",
    documentVersion: version,
    status: "invalidated",
    hostDocumentUri: root,
    graph: null
  });
  send(fixture.publication);
  expect(drawingCanvasProps.multiDocumentRuntimePresentation).toBeNull();
  expect(drawingCanvasProps.awaitingHostGraph).toBe(true);
  expect(drawingCanvasProps.hostRootDocumentId).toBe(root);

  send({
    type: "commitText",
    documentVersion: version + 1,
    sourceText: fixture.source.replace("x: 0", "x: 15"),
    hostDocumentUri: root,
    reason: "edit"
  });
  send(fixture.publication);
  expect(drawingCanvasProps.multiDocumentRuntimePresentation).toBeNull();
  expect(drawingCanvasProps.hostRootDocumentId).toBe(root);
  expect(drawingCanvasProps.hostDocumentEpoch).toBe(epoch);

  send({
    type: "replaceTextDocument",
    documentVersion: version + 2,
    sourceText: fixture.source,
    hostDocumentUri: "file:///workspace/another.nui"
  });
  expect(drawingCanvasProps.hostRootDocumentId).toBe("file:///workspace/another.nui");
  expect(drawingCanvasProps.hostDocumentEpoch).toBe(epoch + 1);
  send({
    type: "multiDocumentGraphPublication",
    documentVersion: null,
    status: "unavailable",
    hostDocumentUri: "file:///workspace/another.nui",
    graph: null
  });
  expect(drawingCanvasProps.hostRootDocumentId).toBeNull();
  view.unmount();
});

it.each(["ack-first", "source-first", "reject", "unrelated-source", "wrong-ack-version"] as const)(
  "#2227 keeps native source, exact operation ack and rejection independent (%s)", async (order) => {
    const source = "nui 1\npoint P = coordinate(x: 0, y: 0)";
    const updated = source.replace("x: 0", "x: 22");
    const api = { postMessage: vi.fn() };
    const send = async (data: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data })));
    };
    render(<VSCodeAppForTest api={api} />);
    await send({ type: "replaceTextDocument", sourceText: source, documentVersion: 10 });
    act(() => {
      useCadDocumentStore.getState().commitText(updated, "command");
      expect(drawingCanvasProps.postTrackedGeometryRelease!(updated, -21, undefined, { elementId: useCadDocumentStore.getState().elements[0]!.id })).toBe(true);
    });
    expect(api.postMessage.mock.calls.filter(([m]) => m?.type === "canvasCommit")).toEqual([[expect.objectContaining({
      operationId: -21, expectedDocumentVersion: 10, sourceText: updated
    })]]);
    const status = () => drawingCanvasProps.canvasDragReleaseHostStatus;
    expect(status()).toMatchObject({ operationId: -21, authoritativeDocumentVersion: null, acknowledgedDocumentVersion: null });
    const ack = { type: "canvasCommitResult", operationId: -21, status: "accepted", documentVersion: 11 };
    const sourceObserved = { type: "commitText", sourceText: updated, reason: "edit", documentVersion: 11 };
    await send({ ...ack, operationId: -20, status: "rejected" });
    expect(status()?.operationId).toBe(-21);
    if (order === "reject") {
      await send({ ...ack, status: "rejected", documentVersion: 10 });
      expect(status()).toBeNull();
      await send(ack);
      expect(status()).toBeNull();
      return;
    }
    if (order === "unrelated-source") {
      const replacement = source.replace("x: 0", "x: 9");
      await send({ type: "replaceTextDocument", sourceText: replacement, documentVersion: 11 });
      expect(status()).toBeNull();
      await send(ack);
      expect(status()).toBeNull();
      return;
    }
    if (order === "wrong-ack-version") {
      await send({ ...ack, documentVersion: 12 });
      await send(sourceObserved);
      expect(status()).toBeNull();
      return;
    }
    if (order === "ack-first") {
      await send(ack);
      expect(status()).toMatchObject({ operationId: -21, authoritativeDocumentVersion: null, acknowledgedDocumentVersion: 11 });
      await send(sourceObserved);
    } else {
      await send(sourceObserved);
      expect(status()).toMatchObject({ operationId: -21, authoritativeDocumentVersion: 11, acknowledgedDocumentVersion: null });
      await send(ack);
    }
    expect(status()).toMatchObject({ operationId: -21, authoritativeDocumentVersion: 11, acknowledgedDocumentVersion: 11 });
  }
);

describe("#2227 release through native Host messages and DrawingCanvas", () => {
  let releaseRust: ReturnType<typeof createRustStdioParityClient> | undefined;
  afterEach(() => {
    releaseRust?.dispose();
    releaseRust = undefined;
    cleanup();
    vi.useRealTimers();
    dragReleaseIntegration.useRealCanvas = false;
    dragReleaseIntegration.holdPointerEvaluation = false;
    dragReleaseIntegration.pointerEvaluationGeneration = 0;
    dragReleaseIntegration.draw.mockClear();
    localEvaluationStateControl.enabled = false;
    localEvaluationStateControl.holdResults = false;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    act(() => {
      useCadUiStore.setState(initialCadUiState());
      useCadDocumentStore.setState(initialCadDocumentState());
    });
  });

  it.each(["off", "off-repeat", "delayed-release", "deferred-stale", "wheel", "deferred-wheel", "toggle-fills", "on", "on-mixed", "on-mixed-short", "on-mixed-line", "single", "unselected", "fixed", "writable-derived", "ordinary-fixed-menu", "short", "later-selection", "dependency", "document"] as const)(
    "#2648 carries only an explicit writable overlap choice into the next drag (%s)", async (mode) => {
      act(() => {
        useCadUiStore.setState(initialCadUiState());
        useCadDocumentStore.setState(initialCadDocumentState());
      });
      dragReleaseIntegration.useRealCanvas = true;
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const { buildEvaluationOptions } = await vi.importActual<typeof import("../geometry/productionEvaluationContext")>(
        "../geometry/productionEvaluationContext"
      );
      buildEvaluationOptionsMock.mockImplementation(buildEvaluationOptions as never);
      const rootUri = "file:///workspace/ear.nui";
      const dependencyUri = documentIdFromHost("file:///workspace/library.nui");
      const uri = documentIdFromHost(rootUri);
      const mixed = mode === "on-mixed" || mode === "on-mixed-short" || mode === "on-mixed-line";
      const showDraggable = mode === "on" || mixed;
      const short = mode === "short" || mode === "on-mixed-short";
      const source = `nui 1
import "./library.nui" as lib
export module Ear(base: point) {
  instance import_anchor = lib::Anchor(base: base)
  namespace moved {
    ${mode === "single" ? "layer MovedHidden" : ""}
    point moved_notch${mode === "single" ? " in MovedHidden" : ""} = from(source: base)
  }
  export {
    notch: moved::moved_notch,
  }
}
example {
  ${mode === "ordinary-fixed-menu" ? "layer EarHidden" : ""}
  point ear_base${mode === "ordinary-fixed-menu" ? " in EarHidden" : ""} = coordinate(x: 0, y: 0)
  ${mode === "ordinary-fixed-menu" ? "point fixed_ref = from(source: ear_base)" : ""}
  ${mode === "writable-derived" ? "point writable_offset = offset(from: ear_base, dx: 0, dy: 0)" : ""}
  instance ear = Ear(base: ear_base)
  ${mixed ? "line crossing = segment(start: (-50, 0), end: (50, 0))" : ""}
  point later = coordinate(x: 100, y: 0)
}
`;
      let rootIdentities: ReadonlyMap<number, string> | undefined;
      const publicationFor = async (text: string, documentVersion: number, revision: number, changed = false) => {
        const graph = await buildMultiDocumentImportGraph({
          root: { kind: "root-current", documentId: uri, normalizedSource: text, sourceRevision: revision },
          rootStatementIdByStatementIndex: rootIdentities,
          declarationContributors: [moduleDeclarationContributor],
          loader: { loadSavedDependency: async () => ({
            status: "loaded",
            snapshot: {
              kind: "dependency-saved",
              documentId: dependencyUri,
              savedSourceFingerprint: savedSourceFingerprintFromHost(changed ? "sha256:changed" : "sha256:original"),
              normalizedSource: `nui 1
export module Anchor(base: point) {
  point imported_point = offset(from: base, dx: ${changed ? 110 : 100}, dy: 15)
  export {
    output: imported_point,
  }
}
`
            }
          }) }
        });
        expect(graph.valid).toBe(true);
        const root = graph.nodes.get(uri)!;
        rootIdentities ??= root.artifact.statementIdByStatementIndex;
        const compiled = compileDslDocument(text, {
          preparsed: root.artifact.parsed, assignedStatementIds: root.artifact.statementIdByStatementIndex,
          sourceRevision: revision, moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
        });
        expect(compiled.diagnostics).toEqual([]);
        const runtime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision: revision });
        if (!runtime || !runtime.preparedRustEvaluation.rustEligible) throw new Error("Expected current Rust-capable Ear graph");
        return {
          type: "multiDocumentGraphPublication", status: "current", hostDocumentUri: rootUri, documentVersion,
          graph: vscodeMultiDocumentGraphSnapshot(graph, revision), canvasRuntime: runtime
        } as const;
      };
      const canvas = {
        arc: vi.fn(), bezierCurveTo: vi.fn(), clearRect: vi.fn(), beginPath: vi.fn(), closePath: vi.fn(),
        fill: vi.fn(), fillRect: vi.fn(), lineTo: vi.fn(), moveTo: vi.fn(), setLineDash: vi.fn(), setTransform: vi.fn(), stroke: vi.fn()
      };
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 500, 400));
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(canvas as unknown as CanvasRenderingContext2D);
      vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
      const api = { postMessage: vi.fn() };
      const send = async (data: unknown) => {
        await act(async () => window.dispatchEvent(new MessageEvent("message", { data })));
      };
      const messages = (type: string) => api.postMessage.mock.calls.map(([msg]) => msg).filter(msg => msg.type === type);
      const rust = createRustStdioParityClient(process.cwd(), {
        prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
      });
      releaseRust = rust;
      const settle = async (publication: Awaited<ReturnType<typeof publicationFor>>, x: number) => {
        await send(publication);
        await act(async () => vi.advanceTimersByTimeAsync(200));
        const request = messages("rustEvaluationRequest").find(message =>
          message.canvasGraphIdentity?.graphRevision === publication.graph.revision);
        expect(request).toBeDefined();
        const payload = await rust.evaluateInput(request.input);
        expect(payload.errors).toEqual([]);
        canvas.arc.mockClear();
        await send({ type: "rustEvaluationResponse", id: request.id, payload });
        const points = publication.canvasRuntime.preparedRustEvaluation.input.elements;
        for (const name of ["ear_base", "moved_notch"]) {
          const point = points.find(item => item.name === name)!;
          expect(payload.computedGeometry.find(geometry => geometry.elementId === point.id)).toMatchObject({ kind: "point", x, y: 0 });
        }
        expect(canvas.arc.mock.calls.filter(([px, py]) => px === 250 + x && py === 200).length).toBeGreaterThanOrEqual(mode === "single" ? 1 : 2);
        return points;
      };
      try {
        const initialVersion = 7;
        const view = render(<VSCodeAppForTest api={api} />);
        await send({ type: "replaceTextDocument", sourceText: source, documentVersion: initialVersion, hostDocumentUri: rootUri });
        const initialPublication = await publicationFor(source, initialVersion, 41);
        const points = await settle(initialPublication, 0);
        if (mode === "single" || mode === "ordinary-fixed-menu") {
          const name = mode === "single" ? "MovedHidden" : "EarHidden";
          const input = view.container.querySelector<HTMLInputElement>(
            `input[aria-label="Show all layers named ${name}"], input[aria-label="Show layer ${name}"]`);
          expect(input).not.toBeNull();
          expect(input?.checked).toBe(true);
          const runtime = canvasRuntimePresentationFor(initialPublication.canvasRuntime);
          const projection = projectCanvasLayerPresentation({
            compiledDocument: runtime.sourceEditing?.compiled, elements: runtime.elements,
            sourceDocuments: runtime.layerSourceDocuments, moduleMaterialization:runtime.revealMaterialization,
            evaluation: {computedGeometry:new Map(),errors:[],warnings:[]}, sourceVisibility:true
          });
          const row = projection.layers.find(layer=>layer.name===name)!;
          expect(row).toBeDefined();
          // Reuse the acknowledged overlay state. The separate #2766
          // protocol test verifies the actual Host handshake.
          await act(async ()=>useCadUiStore.setState({canvasLayerViewOverrides:new Map([[row.id,{rowId:row.id,sourceVisible:true,visible:false}]])}));
          expect(input?.checked).toBe(false);
        }
        const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
        viewport.setPointerCapture = vi.fn();
        viewport.releasePointerCapture = vi.fn();
        viewport.hasPointerCapture = vi.fn(() => true);
        act(() => useCadUiStore.getState().setShowCanvasDraggableTargets(showDraggable));
        const writable = points.find(item => item.name === "ear_base")!;
        const derived = points.find(item => item.name === "moved_notch")!;
        const crossing = points.find(item => item.name === "crossing");
        const down = (x: number, pointerId: number) => fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: x, clientY: 200, pointerId });
        const move = (x: number, pointerId: number) => fireEvent.pointerMove(viewport, { buttons: 1, clientX: x, clientY: 200, pointerId });
        const up = (x: number, pointerId: number) => fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: x, clientY: 200, pointerId });
        const selected = () => useCadUiStore.getState().selectedElementId;
        const option = (id: string) => viewport.querySelector(`[id="canvas-overlap-candidate-${id}"]`);
        const choose = async (id: string) => {
          const candidate = option(id);
          if (!candidate) throw new Error(`Missing overlap candidate ${id}`);
          await act(async () => fireEvent.click(candidate));
          expect(selected()).toBe(id);
        };
        if (mode !== "unselected") {
          await act(async () => { down(250, 8); up(250, 8); });
          if (mode === "ordinary-fixed-menu") {
            const fixed = points.find(item => item.name === "fixed_ref")!;
            expect(option(fixed.id)).not.toBeNull();
            expect(option(writable.id)).toBeNull();
            dragReleaseIntegration.pointerEvaluationGeneration += 1;
            await act(async () => view.rerender(<VSCodeAppForTest api={api} />));
            await choose(fixed.id);
            expect(messages("canvasCommit")).toHaveLength(0);
            return;
          }
          if (mixed) {
            expect(crossing).toBeDefined();
            expect(option(crossing!.id)).not.toBeNull();
            expect(option(writable.id)).not.toBeNull();
            expect(option(derived.id)).not.toBeNull();
          }
          if (mode === "on-mixed-line") await choose(crossing!.id);
          else if (mode !== "single") await choose(mode === "fixed" ? derived.id : mode === "writable-derived"
            ? points.find(item => item.name === "writable_offset")!.id : writable.id);
        }
        if (mode === "later-selection") {
          await act(async () => { down(350, 9); up(350, 9); });
          expect(selected()).toBe(points.find(item => item.name === "later")?.id);
        }
        if (mode === "document") {
          await send({ type: "replaceTextDocument", sourceText: source, documentVersion: initialVersion,
            hostDocumentUri: "file:///workspace/different.nui" });
        }
        // Defer intent resolution without changing the graph, its evaluation
        // object, or the source authority of the existing explicit choice.
        const zoomAtOverlap = async () => {
          const before = useCadUiStore.getState().canvasViewport.zoom;
          await act(async () => fireEvent.wheel(viewport, { clientX: 250, clientY: 200, deltaY: -100 }));
          expect(useCadUiStore.getState().canvasViewport.zoom).toBeGreaterThan(before);
          expect(selected()).toBe(writable.id);
        };
        if (mode === "wheel") await zoomAtOverlap();
        if (mode === "toggle-fills") {
          const before = useCadUiStore.getState().showCanvasFills;
          const button = view.container.querySelector('[data-command-id="toggleCanvasFills"]');
          if (!button) throw new Error("Missing Canvas Fills ribbon command");
          await act(async () => fireEvent.click(button));
          expect(useCadUiStore.getState().showCanvasFills).toBe(!before);
          expect(selected()).toBe(writable.id);
        }
        const deferred = mode === "delayed-release" || mode === "deferred-stale" || mode === "deferred-wheel";
        if (deferred) dragReleaseIntegration.holdPointerEvaluation = true;
        await act(async () => down(250, 1));
        const movesWritable = mode === "off" || mode === "off-repeat" || mode === "delayed-release" || mode === "on" || mode === "on-mixed" || mode === "single" || mode === "dependency";
        if (movesWritable) expect(selected(), "pointerdown must keep the exact writable target").toBe(writable.id);
        if (!short) await act(async () => move(265, 1));
        if (mode === "dependency") await settle(await publicationFor(source, initialVersion, 42, true), 0);
        if (deferred) expect(viewport).not.toHaveClass("is-point-dragging");
        await act(async () => up(short ? 250 : 265, 1));
        if (deferred) {
          expect(messages("canvasCommit")).toHaveLength(0);
          dragReleaseIntegration.holdPointerEvaluation = false;
          if (mode === "deferred-stale") {
            await settle(await publicationFor(source, initialVersion, 42, true), 0);
          } else {
            if (mode === "deferred-wheel") await zoomAtOverlap();
            dragReleaseIntegration.pointerEvaluationGeneration += 1;
            await act(async () => view.rerender(<VSCodeAppForTest api={api} />));
          }
        }
        if (!movesWritable || mode === "dependency") {
          expect(messages("canvasCommit")).toHaveLength(0);
          expect(useCadDocumentStore.getState().sourceText).toBe(source);
          if (short) expect(option(writable.id)).not.toBeNull();
          if (mode === "on-mixed-short") {
            expect(option(crossing!.id)).not.toBeNull();
            expect(option(derived.id)).not.toBeNull();
          }
          if (mode === "writable-derived" || mode === "wheel" || mode === "toggle-fills") expect(selected()).toBe(derived.id);
          if (mode === "deferred-wheel") expect(selected()).toBe(writable.id);
          return;
        }
        const updated = source.replace("x: 0,", "x: 15,");
        const [commit] = messages("canvasCommit");
        expect(messages("canvasCommit")).toHaveLength(1);
        expect(commit).toMatchObject({
          sourceText: updated, expectedDocumentVersion: initialVersion,
          graphAuthority: { rootDocumentId: rootUri, graphRevision: 41 }
        });
        const ack = { type: "canvasCommitResult", operationId: commit.operationId, status: "accepted", documentVersion: 8 };
        const hostSource = { type: "commitText", sourceText: updated, documentVersion: 8, hostDocumentUri: rootUri, reason: "edit" };
        await send(showDraggable ? ack : hostSource);
        await send(showDraggable ? hostSource : ack);
        await settle(await publicationFor(updated, 8, 42), 15);
        expect(useCadUiStore.getState().commandErrorMessage).toBeNull();
        expect(selected()).toBe(writable.id);
        if (mode === "on" || mode === "on-mixed") {
          await act(async () => { down(265, 2); move(275, 2); });
          expect(selected()).toBe(writable.id);
          expect(viewport).toHaveClass("is-point-dragging");
          await act(async () => fireEvent.pointerCancel(viewport, { pointerId: 2 }));
          expect(messages("canvasCommit")).toHaveLength(1);
        }
        // #3227: the successful explicit hidden grip refreshes exactly one
        // subsequent operation, including when the marker display remains off.
        if (mode === "off-repeat") {
          await act(async () => { down(265, 2); move(280, 2); });
          expect(selected()).toBe(writable.id);
          expect(viewport).toHaveClass("is-point-dragging");
          await act(async () => up(280, 2));
          const twiceUpdated = source.replace("x: 0,", "x: 30,");
          expect(messages("canvasCommit")).toHaveLength(2);
          expect(messages("canvasCommit")[1]).toMatchObject({
            sourceText: twiceUpdated, expectedDocumentVersion: 8,
            graphAuthority: { rootDocumentId: rootUri, graphRevision: 42 }
          });
          return;
        }
        await send({ type: "canvasCommand", commandId: "undo" });
        expect(messages("canvasHistoryRequest")).toEqual([expect.objectContaining({ direction: "undo", expectedDocumentVersion: 8 })]);
        await send(canvasHistoryReplyFor(api));
        await send({ ...hostSource, reason: "undo", sourceText: source, documentVersion: 9 });
        await settle(await publicationFor(source, 9, 43), 0);
        expect(useCadDocumentStore.getState().sourceText).toBe(source);
      } finally {
        buildEvaluationOptionsMock.mockImplementation(() => ({}));
      }
    }
  );

  it.each([
    ["root point", "source-first"], ["overlap root point", "#2517 normal pointerup"],
    ["overlap root point", "#2517 deferred pointerup"], ["overlap root point", "#2517 later explicit selection"],
    ["overlap root point", "#2517 display off during receipt"], ["overlap root point", "#2517 short overlap click"], ["root point", "predecessor before ACK and Source"],
    ["root point", "predecessor after ACK before Source"], ["point", "ack-first"], ["point", "source-first"],
    ["handle", "ack-first"], ["handle", "source-first"], ["point", "source-first quiet"],
    ["offset", "ack-first quiet"], ["handle", "ack-first quiet"], ["point", "native benchmark"],
    ["offset", "native benchmark"], ["handle", "native benchmark"],
    ["point", "changed dependency at commit"], ["point", "changed dependency during quiet"], ["point", "superseding dependency"],
    ["point", "superseding Source"], ["handle", "reopen"]
  ] as const)("preserves each rendered %s frame until %s", async (kind, order) => {
    dragReleaseIntegration.useRealCanvas = true;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    // Advance the native source quiet window explicitly; do not sleep.
    const flushSourceQuietWindow = async () => { await act(async () => vi.advanceTimersByTimeAsync(200)); };
    const overlapPoint = kind === "overlap root point";
    const deferredGrip = order === "#2517 deferred pointerup";
    const laterSelection = order === "#2517 later explicit selection";
    const shortOverlapClick = order === "#2517 short overlap click";
    const toggleDraggableTargets = order === "#2517 display off during receipt";
    const rootOnly = kind === "root point" || overlapPoint;
    const exactReleaseDuringQuiet = order === "source-first quiet" || order === "ack-first quiet";
    const changedDependencyDuringQuiet = order === "changed dependency during quiet";
    localEvaluationStateControl.enabled = rootOnly;
    const baseFixture = await buildIssue1651ImportedModuleCanvasEditFixture(true);
    const uri = issue1651RootDocumentUri;
    const initialVersion = issue1651DocumentVersion;
    const rootSource = overlapPoint ? "nui 1\npoint A = coordinate(\n  x: 0,\n  y: 0,\n)"
      : rootOnly ? "nui 1\npoint A = coordinate(x: 0, y: 0)" : baseFixture.source;
    const source = (kind === "offset"
      ? rootSource.replace("point A = coordinate(x: 0, y: 0)", [
        "point Seed = coordinate(x: -60, y: 0)",
        "point A = offset(from: Seed, dx: 60, dy: 0)"
      ].join("\n"))
      : rootSource) +
      (overlapPoint ? (deferredGrip
        ? "\npoint Zero = between(start: (22, 0), end: (22, 0), ratio: 0.5)"
        : "\npoint Zero = between(start: A, end: A, ratio: 0.5)") : "") +
      "\npoint B = coordinate(x: 100, y: 0)" +
      (overlapPoint
        ? "\ncurve Bend = bezier(start: (35, 25), end: (85, 30), startAngle: 0, startLength: 16, endAngle: 180, endLength: 12)"
        : "\ncurve Bend = bezier(start: A, startAngle: 0, startLength: 25, end: B, endAngle: 0, endLength: 20)");
    let rootIdentities: ReadonlyMap<number, string> | undefined;
    const publicationFor = async (text: string, documentVersion: number, revision: number, changedDependency = false) => {
      const rootId = documentIdFromHost(uri);
      const graph = await buildMultiDocumentImportGraph({
        root: { kind: "root-current", documentId: rootId, normalizedSource: text, sourceRevision: revision },
        rootStatementIdByStatementIndex: rootIdentities,
        declarationContributors: [moduleDeclarationContributor],
        loader: { loadSavedDependency: async () => ({
          status: "loaded",
          snapshot: {
            kind: "dependency-saved", documentId: documentIdFromHost("file:///workspace/module_test_lib.nui"),
            normalizedSource: changedDependency ? baseFixture.librarySource.replace("x: 50", "x: 60") : baseFixture.librarySource,
            savedSourceFingerprint: savedSourceFingerprintFromHost(changedDependency ? "sha256:changed" : "sha256:original")
          }
        }) }
      });
      const root = graph.nodes.get(rootId)!;
      rootIdentities ??= root.artifact.statementIdByStatementIndex;
      const compiled = compileDslDocument(text, {
        preparsed: root.artifact.parsed, assignedStatementIds: root.artifact.statementIdByStatementIndex,
        sourceRevision: revision,
        moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
      });
      expect(graph.valid).toBe(true);
      const runtime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision: revision });
      if (!rootOnly && !runtime) throw new Error("Expected an actual imported runtime");
      return {
        type: "multiDocumentGraphPublication", status: "current", hostDocumentUri: uri, documentVersion,
        graph: vscodeMultiDocumentGraphSnapshot(graph, revision), canvasRuntime: rootOnly ? undefined : runtime
      } as const;
    };
    const canvas = {
      arc: vi.fn(), bezierCurveTo: vi.fn(), clearRect: vi.fn(),
      beginPath: vi.fn(), closePath: vi.fn(), fill: vi.fn(), fillRect: vi.fn(),
      lineTo: vi.fn(), moveTo: vi.fn(), setLineDash: vi.fn(), setTransform: vi.fn(), stroke: vi.fn()
    };
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 500, 400));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(canvas as unknown as CanvasRenderingContext2D);
    let redraw!: () => void;
    vi.stubGlobal("ResizeObserver", class {
      constructor(private readonly update: () => void) {}
      observe(element: Element) {
        if (element.classList.contains("canvas-viewport")) redraw = this.update;
      }
      disconnect() {}
    });
    const api = { postMessage: vi.fn() };
    const send = async (data: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data })));
    };
    const initial = await publicationFor(source, initialVersion, 41);
    const rustRequest = (revision: number) => {
      const message = api.postMessage.mock.calls.map(([value]) => value).find(value =>
        value.type === "rustEvaluationRequest" && value.canvasGraphIdentity?.graphRevision === revision);
      if (!message) throw new Error(`No real Canvas Rust request for graph ${revision}: ${JSON.stringify(
        api.postMessage.mock.calls.map(([m]) => m).filter(m => m.type === "rustEvaluationRequest")
          .map(m => [m.id, m.canvasGraphIdentity]))}`);
      return message;
    };
    const releaseRustBinary = process.env.NUINUICAD_RUST_EVALUATION_BINARY;
    if (order === "native benchmark" && releaseRustBinary) {
      releaseRust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: releaseRustBinary });
    }
    const complete = async (publication: typeof initial) => {
      const request = rustRequest(publication.graph.revision);
      if (releaseRust) {
        const payload = await releaseRust.evaluateInput(request.input);
        expect(payload.errors).toEqual([]);
        await send({ type: "rustEvaluationResponse", id: request.id, payload });
        return;
      }
      const evaluation = evaluateElements(publication.canvasRuntime!.preparedRustEvaluation.input.elements);
      expect(evaluation.errors).toEqual([]);
      await send({ type: "rustEvaluationResponse", id: request.id, payload: evaluationResultToPayload(evaluation) });
    };
    const view = render(<VSCodeAppForTest api={api} />);
    await send({ type: "replaceTextDocument", sourceText: source, documentVersion: initialVersion, hostDocumentUri: uri });
    if (rootOnly) {
      // Preserve the authored statement identities across the local edit and
      // host publication, as the native compiler does for an edited literal.
      rootIdentities = useCadDocumentStore.getState().currentCompiled.statementMap?.statementIdByStatementIndex;
      expect(rootIdentities?.size).toBeGreaterThan(0);
    } else {
      await send(initial);
      if (!exactReleaseDuringQuiet && !changedDependencyDuringQuiet) await flushSourceQuietWindow();
      await complete(initial);
    }
    const viewport = view.container.querySelector<HTMLDivElement>(".canvas-viewport")!;
    const nativeRunId = "synthetic-run";
    if (order === "native benchmark") {
      await send({ type: "benchmarkConfig", config: {
        runId: nativeRunId,
        fixtureSource: source,
        nativeRelease: { fixturePath: "/tmp/root.nui", smoke: true, fileSha256: {}, rustBinarySha256: "test" }
      } });
    }
    const nativeCapture = order === "native benchmark" ? nativeBenchmarkPort.get?.(nativeRunId) : null;
    if (order === "native benchmark") expect(nativeCapture).toBeDefined();
    if (kind === "handle") {
      const elements = initial.canvasRuntime!.preparedRustEvaluation.input.elements;
      const bend = elements.find(element => element.name === "Bend")!;
      await act(async () => { expect(selectCanvasElement(bend.id, "replace", false, elements)).toBe(true); });
      expect(viewport.querySelector(".overlay-bezier-handle-point")).toHaveAttribute("cx", "275");
    }
    viewport.setPointerCapture = vi.fn();
    viewport.releasePointerCapture = vi.fn();
    viewport.hasPointerCapture = vi.fn(() => true);
    const currentSelectionName = () => {
      const { selectedElementId } = useCadUiStore.getState();
      return useCadDocumentStore.getState().elements.find(element => element.id === selectedElementId)?.name;
    };
    if (overlapPoint) {
      act(() => useCadUiStore.getState().setShowCanvasDraggableTargets(true));
      const a = useCadDocumentStore.getState().elements.find(element => element.name === "A")!;
      if (deferredGrip) {
        await act(async () => { expect(selectCanvasElement(a.id, "replace", false)).toBe(true); });
        localEvaluationStateControl.holdResults = true;
        view.rerender(<VSCodeAppForTest api={api} />);
      } else {
        await act(async () => {
          fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 250, clientY: 200, pointerId: 8 });
          fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 250, clientY: 200, pointerId: 8 });
        });
        const option = viewport.querySelector(`[id="canvas-overlap-candidate-${a.id}"]`);
        if (!option) throw new Error("Missing movable A overlap candidate");
        await act(async () => fireEvent.click(option));
      }
      expect(currentSelectionName(), "after choosing the exact movable A").toBe("A");
    }
    const startX = kind === "handle" ? 275 : 250;
    const renderer = kind === "handle" ? canvas.bezierCurveTo : canvas.arc;
    const surroundingX = rootOnly ? 350 : 300;
    expect(renderer.mock.calls.some(([x, y]) => x === startX && y === 200)).toBe(true);
    await act(async () => {
      fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: startX, clientY: 200, pointerId: 1 });
      if (overlapPoint) expect(currentSelectionName(), "immediately after pointerdown").toBe("A");
      fireEvent.pointerMove(viewport, { buttons: 1, clientX: startX + 15, clientY: 200, pointerId: 1 });
      if (overlapPoint) expect(currentSelectionName(), "immediately after pointermove").toBe("A");
    });
    if (deferredGrip) expect(viewport).not.toHaveClass("is-point-dragging");
    else expect(viewport).toHaveClass(kind === "handle" ? "is-bezier-handle-dragging" : "is-point-dragging");
    if (!overlapPoint) expect(renderer.mock.calls.some(([x, y]) => x === startX + 15 && y === 200)).toBe(true);
    const clear = () => {
      canvas.arc.mockClear();
      canvas.bezierCurveTo.mockClear();
      canvas.clearRect.mockClear();
      dragReleaseIntegration.draw.mockClear();
    };
    const assertFrames = (target: number, surrounding: number, authority: "projected" | "formal" | "retained", required = true) => {
      if (overlapPoint) return;
      const frames = canvas.clearRect.mock.invocationCallOrder;
      if (required) expect(frames.length).toBeGreaterThan(0);
      frames.forEach((frame, index) => {
        const within = (call: number) => call > frame && call < (frames[index + 1] ?? Infinity);
        const coordinates = renderer.mock.calls.filter((_, i) => within(renderer.mock.invocationCallOrder[i]!));
        const matches = (x: number) => coordinates.some(([px, y]) => px === x && y === 200);
        expect(matches(target)).toBe(true);
        if (!overlapPoint) expect(matches(target === startX ? startX + 22 : startX)).toBe(false);
        expect(canvas.arc.mock.calls.some(([x, y], i) => x === surrounding && y === 200 &&
          within(canvas.arc.mock.invocationCallOrder[i]!))).toBe(true);
        const draws = dragReleaseIntegration.draw.mock.calls.filter((_, i) =>
          within(dragReleaseIntegration.draw.mock.invocationCallOrder[i]!));
        expect(draws).toEqual([[expect.objectContaining({
          isProjectedDraw: authority === "projected", isCurrentDraw: authority === "formal"
        })]]);
      });
    };
    const redrawFrame = async () => { await act(async () => redraw()); };
    clear();
    const nativeElement = initial.canvasRuntime?.preparedRustEvaluation.input.elements.find(element =>
      element.name === (kind === "handle" ? "Bend" : "A"));
    const nativeTrace = nativeCapture?.arm({
      document: { rootUri: uri, documentVersion: initialVersion }, originalSource: source,
      elementId: nativeElement!.id, expectedSource: text => text === (
        kind === "handle" ? source.replace("startLength: 25", "startLength: 47")
          : kind === "offset" ? source.replace("dx: 60", "dx: 82")
          : source.replace("x: 0, y: 0", "x: 22, y: 0")),
      expectedGeometry: result => {
        const value = result.computedGeometry.get(nativeElement!.id);
        if (kind === "handle") return value?.kind === "bezierCurve" &&
          value.segments[0]?.control1.x === 47 && value.segments[0].control1.y === 0;
        return value?.kind === "point" && value.x === 22 && value.y === 0;
      }
    });
    let syncSpans: readonly NativeReleaseSyncSpan[] = [];
    await act(async () => {
      const fire = () => { fireEvent.pointerUp(viewport, { buttons: 0, clientX: startX + 22, clientY: 200, pointerId: 1 }); };
      if (nativeCapture) syncSpans = recordNativeReleasePointerUp(fire);
      else fire();
    });
    if (deferredGrip) {
      expect(api.postMessage.mock.calls.filter(([msg]) => msg.type === "canvasCommit")).toHaveLength(0);
      localEvaluationStateControl.holdResults = false;
      await act(async () => view.rerender(<VSCodeAppForTest api={api} />));
    }
    if (overlapPoint) expect(currentSelectionName(), "immediately after pointerup").toBe("A");
    assertFrames(startX + 22, surroundingX, "projected");
    const commits = api.postMessage.mock.calls.map(([msg]) => msg).filter(msg => msg.type === "canvasCommit");
    expect(commits).toHaveLength(1);
    const commit = commits[0]!;
    expect(commit).toMatchObject({ expectedDocumentVersion: initialVersion, hostDocumentUri: uri });
    if (nativeCapture) {
      expect(commit.nativeReleaseCapture).toEqual({ runId: nativeCapture.runId, purpose: "release" });
      expect(commit.dragOrigin).toBeUndefined();
      expect(nativeTrace?.complete()).toBeNull();
    } else {
      expect(commit.nativeReleaseCapture).toBeUndefined();
      const ready = api.postMessage.mock.calls.map(([msg]) => msg).find(msg => msg.type === "webviewReady");
      expect(ready?.incarnationId).toEqual(expect.any(String));
      expect(commit).toMatchObject({ mutationKind: "model-patch", dragOrigin: { incarnationId: ready!.incarnationId } });
    }
    expect(commit.graphAuthority).toEqual(rootOnly ? undefined : { rootDocumentId: uri, graphRevision: 41 });
    const updated = useCadDocumentStore.getState().sourceText;
    expect(commit.sourceText).toBe(updated);
    if (overlapPoint) expect(updated).toBe(source.replace("x: 0,", "x: 22,"));
    const nextVersion = initialVersion + 1;
    const sourceMessage = { type: "commitText", sourceText: updated, documentVersion: nextVersion, hostDocumentUri: uri, reason: "edit" };
    const ack = { type: "canvasCommitResult", operationId: commit.operationId, status: "accepted", documentVersion: nextVersion };
    const predecessorAfterAck = order === "predecessor after ACK before Source";
    const stages: unknown[] = [];
    if (predecessorAfterAck) stages.push(ack);
    const building = (version: number) => ({
      type: "multiDocumentGraphPublication", documentVersion: version,
      hostDocumentUri: uri, status: "building", graph: null
    });
    if (order === "predecessor before ACK and Source" || predecessorAfterAck) {
      // The first graph for V travels independently of the write/ACK for V+1.
      stages.push(building(initialVersion), await publicationFor(source, initialVersion, 41));
    }
    // The actual Host publishes this advisory before its Source callback.
    stages.push(building(nextVersion));
    stages.push(...(predecessorAfterAck ? [sourceMessage] :
      order === "source-first quiet" ? [sourceMessage] :
      order === "ack-first" || order === "ack-first quiet" ? [ack, sourceMessage] : [sourceMessage, ack]));
    for (const message of stages) {
      clear();
      await send(message);
      if (overlapPoint) expect(currentSelectionName(), "after native " + (message as { type: string }).type).toBe("A");
      await redrawFrame();
      assertFrames(startX + 22, surroundingX, "projected");
    }

    if (rootOnly) {
      // Local evaluation has finished, but no Host graph has ever been sent.
      // Its pixels match the release, so the draw's authority is the oracle.
      clear();
      await redrawFrame();
      assertFrames(startX + 22, surroundingX, "projected");
      const committedStatements = useCadDocumentStore.getState().currentCompiled.statementMap!;
      const point = useCadDocumentStore.getState().elements.find(element => element.name === "A")!;
      const statement = committedStatements.byElementId.get(point.id)!;
      expect(committedStatements.statementIdByStatementIndex?.get(statement.statementIndex))
        .toBe(rootIdentities?.get(statement.statementIndex));
      if (toggleDraggableTargets) {
        act(() => useCadUiStore.getState().setShowCanvasDraggableTargets(false));
      }
      clear();
      await send(await publicationFor(updated, nextVersion, 42));
      await redrawFrame();
      if (overlapPoint) {
        expect(currentSelectionName(), "after current formal frame").toBe("A");
        if (laterSelection) {
          await act(async () => {
            fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 350, clientY: 200, pointerId: 10 });
            fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 350, clientY: 200, pointerId: 10 });
          });
          expect(currentSelectionName(), "explicit selection after the receipt").toBe("B");
          await act(async () => {
            fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: startX + 22, clientY: 200, pointerId: 9 });
            expect(currentSelectionName(), "ordinary frontmost selection after leaving A").toBe("Zero");
            fireEvent.pointerCancel(viewport, { pointerId: 9 });
          });
          return;
        }
        if (shortOverlapClick) {
          await act(async () => {
            fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: startX + 22, clientY: 200, pointerId: 9 });
            fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: startX + 22, clientY: 200, pointerId: 9 });
          });
          const names = useCadDocumentStore.getState().elements
            .filter(element => element.name === "A" || element.name === "Zero");
          const menu = viewport.querySelector('[role="listbox"]');
          expect(menu).not.toBeNull();
          expect(Array.from(menu!.querySelectorAll('[role="option"]')).map(option => option.id).sort())
            .toEqual(names.map(element => `canvas-overlap-candidate-${element.id}`).sort());
          const zero = names.find(element => element.name === "Zero")!;
          await act(async () => fireEvent.click(menu!.querySelector(`[id="canvas-overlap-candidate-${zero.id}"]`)!));
          expect(currentSelectionName()).toBe("Zero");
          expect(api.postMessage.mock.calls.filter(([msg]) => msg.type === "canvasCommit")).toHaveLength(1);
          return;
        }
        if (toggleDraggableTargets) act(() => useCadUiStore.getState().setShowCanvasDraggableTargets(true));
        await act(async () => {
          fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: startX + 22, clientY: 200, pointerId: 9 });
          expect(currentSelectionName(), "on the next grab of the just-dragged A").toBe(toggleDraggableTargets ? "Zero" : "A");
          fireEvent.pointerCancel(viewport, { pointerId: 9 });
        });
      }
      assertFrames(startX + 22, surroundingX, "formal");
      return;
    }

    const changedBeforeEvaluation = order === "changed dependency at commit" || changedDependencyDuringQuiet;
    const formal = await publicationFor(updated, nextVersion, 42, changedBeforeEvaluation);
    clear();
    await send(formal);
    if (nativeCapture) await send({ type: "canvasUpdateProgress", generation: 2, documentVersion: nextVersion });
    const releaseRequests = () => api.postMessage.mock.calls.map(([message]) => message).filter(message =>
      message.type === "rustEvaluationRequest" && message.canvasGraphIdentity?.graphRevision === 42);
    if (exactReleaseDuringQuiet) {
      expect(releaseRequests(), "#2231 the exact imported release must send once before the Source quiet deadline").toHaveLength(1);
      if (order === "source-first quiet") {
        await send(ack);
        await send(formal); // Neither an ACK nor a repeated graph can enqueue again.
        expect(releaseRequests()).toHaveLength(1);
      }
    } else {
      if (changedDependencyDuringQuiet) expect(releaseRequests()).toHaveLength(0);
      await flushSourceQuietWindow();
    }
    const oldRequest = rustRequest(42); // Keep the commit's evaluation in flight.
    await redrawFrame();
    if (!changedBeforeEvaluation) assertFrames(startX + 22, surroundingX, "projected");

    if (changedBeforeEvaluation) {
      // The changed dependency makes a projected release invalid, even when
      // this is the first graph that matches the accepted root revision.
      assertFrames(startX, surroundingX, "retained");
      clear();
      await complete(formal);
      assertFrames(startX + 22, 310, "formal");
      return;
    }

    if (order === "superseding dependency" || order === "superseding Source" || order === "reopen") {
      const changeDependency = order === "superseding dependency";
      const replacementText = changeDependency ? updated : source;
      const replacementVersion = changeDependency ? nextVersion : nextVersion + 1;
      if (order === "reopen") {
        await send({ type: "replaceTextDocument", sourceText: source, documentVersion: replacementVersion, hostDocumentUri: uri });
      } else if (order === "superseding Source") {
        await send({ ...sourceMessage, sourceText: source, documentVersion: replacementVersion });
      }
      const replacement = await publicationFor(replacementText, replacementVersion, 43, changeDependency);
      await send(replacement);
      await flushSourceQuietWindow();
      clear();
      // This is a real late completion of the superseded request (not a late
      // ACK). Transport admits the response while the runtime hook discards
      // the obsolete evaluation and advances the queued request.
      await complete(formal);
      expect(rustRequest(43).id).not.toBe(oldRequest.id);
      await redrawFrame();
      expect(dragReleaseIntegration.draw.mock.calls.every(([draw]) => !draw.isProjectedDraw && !draw.isCurrentDraw)).toBe(true);
      if (order !== "reopen") assertFrames(startX, surroundingX, "retained");
      clear();
      await complete(replacement);
      const replacementX = changeDependency ? startX + 22 : startX;
      const replacementOtherX = changeDependency ? 310 : surroundingX;
      assertFrames(replacementX, replacementOtherX, "formal");
      clear();
      await complete(formal);
      await send(ack);
      await redrawFrame();
      assertFrames(replacementX, replacementOtherX, "formal");
      return;
    }

    clear();
    await complete(formal);
    assertFrames(startX + 22, surroundingX, "formal");
    expect(api.postMessage.mock.calls.filter(([msg]) => msg.type === "canvasCommit")).toHaveLength(1);
    if (nativeCapture && nativeTrace) {
      await act(async () => { await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); });
      const measurement = nativeTrace.complete();
      expect(measurement).toMatchObject({
        documentVersion: nextVersion, graphRevision: 42, counts: { postedCommits: 1, observedRustEvaluations: 1 }
      });
      expect(syncSpans.map(span => span.phase)).toEqual(["module-patch", "canonical-compile", "dispatch-mutation", "pointerup"]);
      if (releaseRust && process.env.NUINUICAD_NATIVE_RELEASE_SMOKE_EVIDENCE === "1") {
        console.info("NATIVE_RELEASE_SMOKE", JSON.stringify({
          execution: "gui-free-harness", scenario: kind === "handle" ? "bezier" : kind === "offset" ? "offset" : "coordinate", simulatedHost: true,
          measurement: { ...measurement, synchronousWebview: syncSpans }
        }));
      }
      nativeCapture.close(nativeTrace);
      expect(nativeBenchmarkPort.reset?.(10_000, initialVersion)).toBe(false);
      expect(nativeBenchmarkPort.reset?.(10_000, nextVersion)).toBe(true);
      expect(api.postMessage.mock.calls.at(-1)?.[0]).toMatchObject({
        type: "canvasCommit", nativeReleaseCapture: { runId: nativeCapture.runId, purpose: "reset" },
        sourceText: source, expectedDocumentVersion: nextVersion
      });
      nativeBenchmarkPort.close?.(nativeRunId);
      return;
    }
    if (kind === "point") {
      // The next interaction is admitted by the current formal frame.
      await act(async () => {
        fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: startX + 22, clientY: 200, pointerId: 2 });
      });
      expect(viewport).toHaveClass("is-point-dragging");
      await act(async () => fireEvent.pointerCancel(viewport, { pointerId: 2 }));
      expect(api.postMessage.mock.calls.filter(([msg]) => msg.type === "canvasCommit")).toHaveLength(1);
    }
  });
});
