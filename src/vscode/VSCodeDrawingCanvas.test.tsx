import { issue1705AuthoredHandleOracle } from "../../test/fixtures/evaluation/issue1705HandleOracle";
import { createRef, useState, type ComponentProps, type ReactElement } from "react";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, inject, it, vi } from "vitest";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import {
  compileDslDocument,
  createModuleRuntimeContext,
  parseDsl,
  sourceOwnerForRuntimeElementId,
  type CanvasModuleOrigin,
  type CanvasModuleMaterialization,
  type ModuleMaterialization
} from "@nuinuicad/nui-language";
import type { CadElement, ElementId } from "../types/geometry";
import type { CommandContext } from "../commands/commandTypes";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { EvaluationEngineState } from "../geometry/useEvaluationEngine";
import type { CanvasHostAdapter } from "../components/canvasHostAdapter";
import { pickModeSessionForTarget } from "../model/pickModeSession";
import { sampleDocumentData } from "../test/fixtures/sampleData";
import { effectiveCompiledDocument, effectiveElements, initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { DEFAULT_CANVAS_VIEWPORT, initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { VSCodeDrawingCanvas, type VSCodeDrawingCanvasHandle } from "./VSCodeDrawingCanvas";
import type { VscodeCanvasGraphCommitAuthority } from "./protocol";
import { moveBezierHandleByDelta, movePointElementByDelta } from "../commands/geometryEditCommands";
import type { VscodeCanvasRibbonPositions } from "./vscodeCanvasRibbonConfig";
import { canvasLayerSourceDocumentFor, canvasLayerVisibleElementIds } from "../model/canvasLayerPresentation";
import {
  canvasRuntimePresentationFor,
  projectVscodeMultiDocumentCanvasRuntime,
  type VscodeMultiDocumentCanvasRuntimePresentation
} from "./multiDocumentRuntimeTransport";
import {
  buildIssue1651ImportedModuleCanvasEditFixture,
  issue1651RootSourceFor
} from "./testSupport/issue1651ImportedModuleCanvasEditFixture";
import { useCanvasOverlayData } from "../components/useCanvasOverlayData";
import { DEFAULT_CANVAS_GRID_SETTINGS } from "../components/canvasGrid";
import { viewModeCommandDefinitions } from "../commands/viewModeCommandDefinitions";
import { buildIssue1673FitImportFixture, issue1673FitRootSource } from "./testSupport/issue1673FitImportFixture";

const mocks = vi.hoisted(() => ({
  dispatchCommand: vi.fn(),
  commitCanvasRectangleSelection: vi.fn(),
  hostAdapter: null as CanvasHostAdapter | null,
  evaluation: null as ReturnType<typeof emptyEvaluationResult> | null,
  retainedErrorGeometry: undefined as readonly import("../model/canvasOccurrencePresentation").CanvasErrorShape[] | undefined,
  postCanonicalSourceText: null as ((sourceText: string, operationId?: number, graphAuthority?: VscodeCanvasGraphCommitAuthority) => void) | null,
  canvasFocusRef: null as { current: HTMLDivElement | null } | null,
  nativePointerBoundaryFallback: false,
  renderRealCanvas: false,
  retainedImageSourceUrl: undefined as CanvasHostAdapter["resolveImageSourceUrl"] | undefined,
  suppressEvaluationCountOverlay: false,
  onProductionDrawCompleted: null as ((draw: { drawablePrimitiveCount: number; isCurrentDraw: boolean; isProjectedDraw: boolean }) => void) | null,
  onCanvasFrameDrawn: null as (() => void) | null
}));

type CanvasFrameTestMessage = {
  type?: string;
  surface?: string;
  documentVersion?: number;
  updateGeneration?: number;
  sourceRevision?: number;
  graphIdentity?: { hostDocumentUri: string; graphRevision: number; sourceRevision: number };
  evaluationRevision?: number;
  evaluationRequestRevision?: number;
  canvasUpdate?: { generation?: number; frameIdentity?: Record<string, unknown> | null };
};

vi.mock("../commands/commands", () => ({
  dispatchCommand: mocks.dispatchCommand
}));

vi.mock("../commands/canvasRectangleSelectionCommands", () => ({
  commitCanvasRectangleSelection: mocks.commitCanvasRectangleSelection
}));

vi.mock("../components/DrawingCanvas", async (importOriginal) => {
  const React = await import("react");
  const actual = await importOriginal<typeof import("../components/DrawingCanvas")>();
  return {
    DrawingCanvas: React.forwardRef((_props: {
      hostAdapter: CanvasHostAdapter;
      evaluation: ReturnType<typeof emptyEvaluationResult>;
      retainedErrorGeometry?: readonly import("../model/canvasOccurrencePresentation").CanvasErrorShape[];
      postCanonicalSourceText: (sourceText: string, operationId?: number, graphAuthority?: VscodeCanvasGraphCommitAuthority) => void;
      canvasFocusRef: { current: HTMLDivElement | null };
      nativePointerBoundaryFallback?: boolean;
      retainedImageSourceUrl?: CanvasHostAdapter["resolveImageSourceUrl"];
      suppressEvaluationCountOverlay?: boolean;
      onProductionDrawCompleted?: (draw: { drawablePrimitiveCount: number; isCurrentDraw: boolean; isProjectedDraw: boolean }) => void;
      onCanvasFrameDrawn?: () => void;
    }, ref) => {
      void ref;
      const props = _props;
      mocks.hostAdapter = props.hostAdapter;
      mocks.evaluation = props.evaluation;
      mocks.retainedErrorGeometry = props.retainedErrorGeometry;
      mocks.postCanonicalSourceText = props.postCanonicalSourceText;
      mocks.canvasFocusRef = props.canvasFocusRef;
      mocks.nativePointerBoundaryFallback = props.nativePointerBoundaryFallback ?? false;
      mocks.retainedImageSourceUrl = props.retainedImageSourceUrl;
      mocks.suppressEvaluationCountOverlay = props.suppressEvaluationCountOverlay ?? false;
      mocks.onProductionDrawCompleted = props.onProductionDrawCompleted ?? null;
      mocks.onCanvasFrameDrawn = props.onCanvasFrameDrawn ?? null;
      if (mocks.renderRealCanvas) {
        return React.createElement(actual.DrawingCanvas, { ...props, ref } as unknown as ComponentProps<typeof actual.DrawingCanvas>);
      }
      return React.createElement("div", {
        "data-testid": "drawing-canvas",
        ref: props.canvasFocusRef,
        "data-vscode-context": props.hostAdapter.canvasContextMenuData
      });
    })
  };
});

afterEach(() => {
  mocks.dispatchCommand.mockReset();
  mocks.commitCanvasRectangleSelection.mockReset();
  mocks.hostAdapter = null;
  mocks.evaluation = null;
  mocks.retainedErrorGeometry = undefined;
  mocks.postCanonicalSourceText = null;
  mocks.canvasFocusRef = null;
  mocks.nativePointerBoundaryFallback = false;
  mocks.renderRealCanvas = false;
  mocks.retainedImageSourceUrl = undefined;
  mocks.suppressEvaluationCountOverlay = false;
  mocks.onProductionDrawCompleted = null;
  mocks.onCanvasFrameDrawn = null;
  act(() => {
    useCadUiStore.setState(initialCadUiState());
    useCadDocumentStore.setState(initialCadDocumentState());
  });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const makeEvaluationState = (
  evaluation: ReturnType<typeof emptyEvaluationResult>,
  evaluationRequestRevision: number,
  overrides: Partial<EvaluationEngineState> = {}
): EvaluationEngineState => ({
  evaluation,
  evaluationRevision: evaluationRequestRevision,
  evaluationRequestRevision,
  mode: "rust" as EvaluationEngineState["mode"],
  source: "rust",
  status: "evaluating",
  rustEligible: true,
  isStale: false,
  error: null,
  ...overrides
});

const compileMaterializedModuleDocument = (source: string) => {
  const parsed = parseDsl(source);
  return compileDslDocument(source, {
    preparsed: parsed,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `live:${index}`] as const))
  });
};

const issue1609CanvasRootOnlyFixture = async () => {
  const rootDocumentUri = "file:///workspace/issue-1609-canvas-root.nui";
  const dependencyDocumentUri = "file:///workspace/record-settings-lib.nui";
  const source = [
    "nui 1",
    'import "./record-settings-lib.nui" as lib',
    "const settings: lib::SeamSettings = lib::SeamSettings(width: 5, cornerAngle: 45)",
    "const seam_width: number = settings.width",
    "line Seam = segment(start: (0, 0), end: (seam_width, 0))",
    'text = label(text: "seam width = ${seam_width}", anchor: (0, 20), size: 6)'
  ].join("\n");
  const librarySource = [
    "nui 1",
    "export record SeamSettings(width: number, cornerAngle: number)"
  ].join("\n");
  const rootDocumentId = documentIdFromHost(rootDocumentUri);
  const dependencyDocumentId = documentIdFromHost(dependencyDocumentUri);
  const sourceRevision = 13;
  const graphRevision = 29;
  const root = {
    kind: "root-current" as const,
    documentId: rootDocumentId,
    normalizedSource: source,
    sourceRevision
  };
  const dependency = {
    kind: "dependency-saved" as const,
    documentId: dependencyDocumentId,
    savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:issue-1609-canvas-library"),
    normalizedSource: librarySource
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
    throw new Error("Issue 1609 Canvas graph could not be built from its saved dependency");
  }
  const compiled = compileDslDocument(source, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext
  });
  const runtime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision });
  if (!runtime?.rootOnly || runtime.identityOnly) throw new Error("Issue 1609 root-only Canvas runtime was not projected");
  return {
    compiled,
    graphRevision,
    rootDocumentId: String(rootDocumentId),
    runtime,
    source,
    sourceRevision,
    presentation: canvasRuntimePresentationFor(JSON.parse(JSON.stringify(runtime)))
  };
};

const domRect = (left: number, top: number, width: number, height: number): DOMRect => ({
  x: left,
  y: top,
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
  toJSON: () => ({})
});

const graphForGroupImageFixture = () => {
  const sourcePath = "./reference.png";
  const rootDocumentId = documentIdFromHost("file:///patterns/front.nui");
  const importedDocumentId = documentIdFromHost("file:///patterns/modules/probe.nui");
  const imageElement = (id: string, name: string, parentGroupId?: string): CadElement => ({
    id,
    name,
    type: "image",
    activity: "visible",
    ...(parentGroupId ? { parentGroupId } : {}),
    sourcePath,
    originPoint: { mode: "coordinate", x: 0, y: 0 },
    naturalWidthPx: 600,
    naturalHeightPx: 400,
    sourceDpi: 150,
    targetPixelsPerMm: 5.905511811,
    scale: 1,
    angleDeg: 0,
    mirrorX: false
  });
  const forGroup = (id: string, name: string, parentGroupId?: string): CadElement => ({
    id,
    name,
    type: "forGroup",
    activity: "visible",
    ...(parentGroupId ? { parentGroupId } : {}),
    variableName: name === "Outer" ? "i" : "j",
    min: 0,
    max: 0,
    step: 1
  });
  const importedOrigin = (sourceDocumentId: string): CanvasModuleOrigin => ({
    kind: "moduleBody",
    instancePath: ["external-module-instance"],
    sourceDocumentId
  });

  const moduleInstance: CadElement = {
    id: "external-module-instance",
    name: "Probe instance",
    type: "moduleInstance",
    activity: "visible"
  };
  const rootImage = imageElement("root-image", "Root image");
  const rootModuleImage = imageElement("root-module-image", "Root-owned Module image");
  const rootOuter = forGroup("root-outer", "Outer");
  const rootInner = forGroup("root-inner", "Inner", rootOuter.id);
  const rootTemplateImage = imageElement("root-loop-image", "Root loop image", rootInner.id);
  const importedBody = {
    id: "imported-body",
    name: "Probe body",
    type: "group",
    activity: "visible"
  } satisfies CadElement;
  const importedOuter = forGroup("imported-outer", "Outer", importedBody.id);
  const importedInner = forGroup("imported-inner", "Inner", importedOuter.id);
  const importedTemplateImage = imageElement("imported-loop-image", "Imported loop image", importedInner.id);
  const elements = [
    moduleInstance,
    rootImage,
    rootModuleImage,
    rootOuter,
    rootInner,
    rootTemplateImage,
    importedBody,
    importedOuter,
    importedInner,
    importedTemplateImage
  ];
  const graphPresentation = {
    graphRevision: 42,
    rootDocumentId,
    rootSourceRevision: 7,
    elements,
    evaluationLimitIndex: undefined,


    moduleMaterialization: {
      instanceBaseGeometrySnapshots: [],
      originByRuntimeElementId: new Map<ElementId, CanvasModuleOrigin>([
        [rootModuleImage.id, importedOrigin(rootDocumentId)],
        [importedBody.id, importedOrigin(importedDocumentId)],
        [importedOuter.id, importedOrigin(importedDocumentId)],
        [importedInner.id, importedOrigin(importedDocumentId)],
        [importedTemplateImage.id, importedOrigin(importedDocumentId)]
      ])
    },
    layerSourceDocuments: []
  } satisfies VscodeMultiDocumentCanvasRuntimePresentation;
  const evaluation = evaluateElements(elements);
  const generatedRowFor = (templateElementId: string) =>
    evaluation.forGroupGeneratedRows?.find((row) => row.templateElementId === templateElementId);

  return {
    sourcePath,
    rootUrl: "https://resource/patterns/reference.png",
    elements,
    rootImage,
    rootModuleImage,
    rootTemplateImage,
    importedTemplateImage,
    graphPresentation,
    evaluation,
    generatedRowFor
  };
};

const renderCanvas = (
  evaluation: ReturnType<typeof emptyEvaluationResult>,
  evaluationState: EvaluationEngineState | undefined,
  postCanonicalSourceText = vi.fn(),
  postCanvasPointerPosition = vi.fn(),
  canvasGridSettings?: { enabled: boolean; spacingMm: number; majorEvery: number; snapEnabled: boolean },
  onToggleCanvasGridSnap = vi.fn(),
  onToggleCanvasGrid = vi.fn(),
  onConfigureCanvasGrid = vi.fn(),
  canvasRibbonPositions: VscodeCanvasRibbonPositions = {}
) => {
  const view = render(
    <VSCodeDrawingCanvas
      evaluation={evaluation}
      evaluationState={evaluationState}
      canvasFocusRef={createRef()}
      postCanonicalSourceText={postCanonicalSourceText}
      postCanvasPointerPosition={postCanvasPointerPosition}
      currentReferencePickAuthorityFor={() => null}
      canvasRibbonPositions={canvasRibbonPositions}
      onToggleCanvasGrid={onToggleCanvasGrid}
      onConfigureCanvasGrid={onConfigureCanvasGrid}
      onToggleCanvasGridSnap={onToggleCanvasGridSnap}
      canvasGridSettings={canvasGridSettings}
    />
  );
  const adapter = mocks.hostAdapter;
  if (!adapter) throw new Error("Canvas host adapter was not captured");
  return { view, adapter, postCanonicalSourceText };
};

describe("VSCodeDrawingCanvas adapter", () => {
  it("passes passive production draw evidence through to the shared DrawingCanvas", () => {
    const onProductionDrawCompleted = vi.fn();
    render(<VSCodeDrawingCanvas
      evaluation={emptyEvaluationResult([])}
      canvasFocusRef={createRef<HTMLDivElement>()}
      postCanonicalSourceText={vi.fn()}
      currentReferencePickAuthorityFor={() => null}
      onProductionDrawCompleted={onProductionDrawCompleted}
    />);

    expect(mocks.onProductionDrawCompleted).toBe(onProductionDrawCompleted);
  });

  it("publishes stale geometry as a surface problem, clears it while evaluation is pending, and suppresses Canvas overlays", async () => {
    const api = { postMessage: vi.fn() };
    vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
    const evaluation = {
      ...emptyEvaluationResult([]),
      warnings: [{ elementId: "P", elementName: "P", message: "current evaluation warning" }]
    };
    const compiledRevision = useCadDocumentStore.getState().compiledDocumentRevision;
    const graphIdentity = { hostDocumentUri: "file:///pattern.nui", graphRevision: 5, sourceRevision: 8 };
    const props = {
      evaluation,
      evaluationState: makeEvaluationState(evaluation, compiledRevision, { status: "ready" }),
      documentVersion: 12,
      feedbackGraphIdentity: graphIdentity,
      staleCanvasPresentation: {
        status: "ready" as const,
        currentGraphRevision: 5,
        currentSourceRevision: 8,
        lastGoodGraphRevision: 4,
        lastGoodSourceRevision: 7
      },
      canvasFocusRef: createRef<HTMLDivElement>(),
      postCanonicalSourceText: vi.fn(),
      currentReferencePickAuthorityFor: () => null
    };
    const view = render(<VSCodeDrawingCanvas {...props} />);
    const publications = () => api.postMessage.mock.calls.map(([message]) => message)
      .filter((message) => message.type === "surfaceDiagnosticsPublication");
    expect(publications().at(-1)).toMatchObject({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: 12,
      graphIdentity,
      diagnostics: [expect.objectContaining({ severity: "warning", id: "canvas-stale-geometry" })]
    });
    expect(screen.queryByTestId("stale-canvas-status")).toBeNull();
    expect(mocks.suppressEvaluationCountOverlay).toBe(true);

    view.rerender(<VSCodeDrawingCanvas {...props} staleCanvasPresentation={null} evaluationState={makeEvaluationState(
      evaluation,
      compiledRevision,
      { status: "evaluating" }
    )} />);
    expect(publications().at(-1)).toMatchObject({ diagnostics: [] });
    expect(publications().at(-1)).not.toMatchObject({ diagnostics: [expect.objectContaining({ severity: "error" })] });

    view.rerender(<VSCodeDrawingCanvas {...props} staleCanvasPresentation={null} />);
    expect(publications().at(-1)).toMatchObject({
      diagnostics: [expect.objectContaining({ message: "current evaluation warning", severity: "warning" })]
    });
  });

  it.each([
    ["ready evaluation", { status: "ready" as const, source: "rust" as const, rustEligible: true }],
    ["synchronous reference evaluation", { status: "idle" as const, source: "reference" as const, rustEligible: false }]
  ])("publishes current %s errors as terminal without claiming draw completion", async (_name, state) => {
    const elements = useCadDocumentStore.getState().elements;
    const evaluation = {
      ...emptyEvaluationResult(elements),
      errors: [{
        elementId: "failed-element",
        elementName: "Failed",
        missingDependencyId: "missing-element",
        message: "Missing geometry reference"
      }],
      warnings: [{ elementId: "warning-element", elementName: "Warning", message: "Independent warning" }]
    };
    const revision = useCadDocumentStore.getState().compiledDocumentRevision;
    const api = { postMessage: vi.fn() };
    vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
    render(<VSCodeDrawingCanvas
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, revision, { ...state, error: null, isStale: false })}
      canvasFocusRef={createRef<HTMLDivElement>()}
      postCanonicalSourceText={vi.fn()}
      currentReferencePickAuthorityFor={() => null}
      documentVersion={12}
      canvasUpdateProgress={{ documentVersion: 12, generation: 6 }}
      feedbackGraphIdentity={{ hostDocumentUri: "file:///pattern.nui", graphRevision: 5, sourceRevision: 8 }}
    />);

    const messages = api.postMessage.mock.calls.map(([message]) => message as CanvasFrameTestMessage & {
      diagnostics?: Array<{ id: string; severity: string; message: string }>;
      canvasUpdate?: { generation: number; outcome?: string; frameIdentity?: unknown };
    });
    const publication = messages.find(message => message.type === "surfaceDiagnosticsPublication");
    expect(publication).toMatchObject({
      type: "surfaceDiagnosticsPublication",
      documentVersion: 12,
      graphIdentity: { hostDocumentUri: "file:///pattern.nui", graphRevision: 5, sourceRevision: 8 },
      canvasUpdate: { generation: 6, outcome: "terminal" },
      diagnostics: [
        expect.objectContaining({ id: "canvas-evaluation-error:failed-element:missing-element:0", severity: "error" }),
        expect.objectContaining({ id: "canvas-evaluation-warning:warning-element:0", severity: "warning" })
      ]
    });
    expect(publication?.canvasUpdate).not.toHaveProperty("frameIdentity");
    expect(messages.some(message => message.type === "canvasFrameDrawn")).toBe(false);
    expect(mocks.onCanvasFrameDrawn).toBeNull();
  });

  it.each([false, true])("does not complete an empty idle reference result (verified graph: %s)", async verified => {
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const state = useCadDocumentStore.getState();
    const revision = state.compiledDocumentRevision;
    const graphIdentity = { hostDocumentUri: "file:///pattern.nui", graphRevision: 14, sourceRevision: state.sourceRevision };
    const api = { postMessage: vi.fn() };
    vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
    render(<VSCodeDrawingCanvas
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, revision, {
        status: "idle", source: "reference", rustEligible: false, isStale: false
      })}
      canvasFocusRef={createRef<HTMLDivElement>()}
      postCanonicalSourceText={vi.fn()}
      currentReferencePickAuthorityFor={() => null}
      documentVersion={12}
      feedbackGraphIdentity={verified ? graphIdentity : null}
      verifiedLocalFrameGraphAssociation={verified ? { normalizedSource: state.docText, graphIdentity } : null}
      canvasUpdateProgress={{ documentVersion: 12, generation: 6 }}
    />);

    const publication = api.postMessage.mock.calls.map(([message]) => message as CanvasFrameTestMessage & {
      canvasUpdate?: { generation: number; outcome?: string; frameIdentity?: unknown };
    }).find(message => message.type === "surfaceDiagnosticsPublication");
    expect(publication?.canvasUpdate).toMatchObject({ generation: 6 });
    expect(publication?.canvasUpdate).not.toHaveProperty("outcome", "terminal");
    expect(publication?.canvasUpdate).not.toHaveProperty("frameIdentity");
    expect(mocks.onCanvasFrameDrawn).toBeNull();
  });

  it.each([
    ["stale and pinned", { status: "idle" as const, source: "reference" as const, rustEligible: false, isStale: true }],
    ["noncurrent and pinned", { status: "idle" as const, source: "reference" as const, rustEligible: false, isStale: false, revisionOffset: -1 }]
  ])("rejects %s reference errors as current diagnostics", async (_name, state) => {
    const elements = useCadDocumentStore.getState().elements;
    const evaluation = {
      ...emptyEvaluationResult(elements),
      errors: [{
        elementId: "failed-element",
        elementName: "Failed",
        missingDependencyId: "missing-element",
        message: "Retained missing geometry reference"
      }]
    };
    const revision = useCadDocumentStore.getState().compiledDocumentRevision;
    const api = { postMessage: vi.fn() };
    vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
    const revisionOffset = "revisionOffset" in state ? state.revisionOffset : 0;
    const overrides = {
      status: state.status,
      source: state.source,
      rustEligible: state.rustEligible,
      isStale: state.isStale
    };
    render(<VSCodeDrawingCanvas
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, revision + revisionOffset, {
        ...overrides, error: null
      })}
      canvasFocusRef={createRef<HTMLDivElement>()}
      postCanonicalSourceText={vi.fn()}
      currentReferencePickAuthorityFor={() => null}
      documentVersion={12}
      canvasUpdateProgress={{ documentVersion: 12, generation: 6 }}
    />);

    const publication = api.postMessage.mock.calls.map(([message]) => message as CanvasFrameTestMessage & {
      diagnostics?: Array<{ id: string }>;
      canvasUpdate?: { generation: number; outcome?: string };
    }).find(message => message.type === "surfaceDiagnosticsPublication");
    expect(publication?.diagnostics).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: expect.stringMatching(/^canvas-evaluation-error:/) })
    ]));
    expect(publication?.canvasUpdate).toMatchObject({ generation: 6 });
    expect(publication?.canvasUpdate).not.toHaveProperty("outcome", "terminal");
    expect(mocks.onCanvasFrameDrawn).toBeNull();
  });

  it("ends update progress on invalid current Source while retaining an explicit stale-frame diagnostic", async () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const initial = useCadDocumentStore.getState();
    const evaluation = emptyEvaluationResult(initial.elements);
    const api = { postMessage: vi.fn() };
    vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
    const props = {
      evaluation,
      evaluationState: makeEvaluationState(evaluation, initial.compiledDocumentRevision, { status: "ready" }),
      canvasFocusRef: createRef<HTMLDivElement>(),
      postCanonicalSourceText: vi.fn(),
      currentReferencePickAuthorityFor: () => null,
      documentVersion: 12,
      canvasUpdateProgress: { documentVersion: 12, generation: 6 }
    };
    const view = render(<VSCodeDrawingCanvas {...props} />);
    act(() => useCadDocumentStore.getState().commitText("nui 1\npoint A = ", "editor"));
    expect(useCadDocumentStore.getState().diagnostics.some(item => item.severity === "error")).toBe(true);

    const publication = api.postMessage.mock.calls
      .map(([message]) => message as Record<string, unknown>)
      .filter(message => message.type === "surfaceDiagnosticsPublication")
      .at(-1);
    expect(publication).toMatchObject({
      documentVersion: 12,
      canvasUpdate: { generation: 6, outcome: "terminal" },
      diagnostics: [expect.objectContaining({ id: "canvas-update-stale", severity: "warning" })]
    });
    expect(mocks.onCanvasFrameDrawn).toBeNull();
    view.unmount();
  });

  it("ends update progress on terminal evaluation failure or graph unavailability without drawing it", async () => {
    const api = { postMessage: vi.fn() };
    vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const revision = useCadDocumentStore.getState().compiledDocumentRevision;
    const commonProps = {
      evaluation,
      canvasFocusRef: createRef<HTMLDivElement>(),
      postCanonicalSourceText: vi.fn(),
      currentReferencePickAuthorityFor: () => null,
      documentVersion: 12,
      canvasUpdateProgress: { documentVersion: 12, generation: 6 }
    };
    const view = render(<VSCodeDrawingCanvas
      {...commonProps}
      evaluationState={makeEvaluationState(evaluation, revision, {
        status: "failed",
        error: new Error("Rust evaluation unavailable")
      })}
    />);
    const publications = () => api.postMessage.mock.calls.map(([message]) => message as Record<string, unknown>)
      .filter(message => message.type === "surfaceDiagnosticsPublication");
    expect(publications().at(-1)).toMatchObject({
      canvasUpdate: { generation: 6, outcome: "terminal" },
      diagnostics: [expect.objectContaining({ id: "canvas-evaluation-failed", severity: "error" })]
    });
    expect(mocks.onCanvasFrameDrawn).toBeNull();

    api.postMessage.mockClear();
    view.rerender(<VSCodeDrawingCanvas
      {...commonProps}
      evaluationState={makeEvaluationState(evaluation, revision, { status: "ready" })}
      canvasUpdateTerminal="unavailable"
    />);
    expect(publications().at(-1)).toMatchObject({
      canvasUpdate: { generation: 6, outcome: "terminal" },
      diagnostics: [expect.objectContaining({ id: "canvas-update-unavailable", severity: "error" })]
    });
    expect(mocks.onCanvasFrameDrawn).toBeNull();

    api.postMessage.mockClear();
    view.rerender(<VSCodeDrawingCanvas
      {...commonProps}
      evaluationState={makeEvaluationState(evaluation, revision, { status: "evaluating" })}
      canvasUpdateTerminal="unavailable"
      staleCanvasPresentation={{
        status: "ready",
        currentGraphRevision: 9,
        currentSourceRevision: 12,
        lastGoodGraphRevision: 8,
        lastGoodSourceRevision: 11
      }}
    />);
    expect(publications().at(-1)).toMatchObject({
      canvasUpdate: { generation: 6, outcome: "terminal" },
      diagnostics: [expect.objectContaining({ id: "canvas-stale-geometry", severity: "warning" })]
    });
    expect(publications().at(-1)).not.toMatchObject({
      diagnostics: [expect.objectContaining({ id: "canvas-update-unavailable" })]
    });
    expect(mocks.onCanvasFrameDrawn).toBeNull();
  });

  it("hides sample geometry and blocks edits for a cold compiler failure", async () => {
    act(() => useCadDocumentStore.getState().replaceDocument(sampleDocumentData(), null));
    const initial = useCadDocumentStore.getState();
    expect(initial.elements.length).toBeGreaterThan(0);
    const sourceText = initial.sourceText;
    const api = { postMessage: vi.fn() };
    vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
    const evaluation = emptyEvaluationResult(initial.elements);
    const postCanonicalSourceText = vi.fn();
    render(<VSCodeDrawingCanvas
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, initial.compiledDocumentRevision, { status: "ready" })}
      documentVersion={1}
      canvasUpdateProgress={{ documentVersion: 1, generation: 7 }}
      canvasUpdateTerminal="unavailable"
      compilerFailureMessage="Unexpected internal compiler failure: injected cold-open exception"
      suppressUnverifiedGeometry
      canvasFocusRef={createRef<HTMLDivElement>()}
      postCanonicalSourceText={postCanonicalSourceText}
      currentReferencePickAuthorityFor={() => null}
    />);

    expect(mocks.hostAdapter?.elements).toEqual([]);
    expect(mocks.hostAdapter?.canonicalElements).toEqual([]);
    expect(mocks.hostAdapter?.compiledDocument).toBeUndefined();
    expect(mocks.hostAdapter?.createCoordinatePointAtPointer).toBeUndefined();
    expect(mocks.hostAdapter?.movePointElementByDelta?.({
      elementId: "point-a",
      dx: 10,
      dy: 0,
      angleLocked: false,
      distanceLocked: false,
      commitMode: "commit",
      baseElements: initial.elements,
      baseEvaluation: evaluation
    })).toBe(false);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceText);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
    const publication = api.postMessage.mock.calls
      .map(([message]) => message as Record<string, unknown>)
      .filter(message => message.type === "surfaceDiagnosticsPublication")
      .at(-1);
    expect(publication).toMatchObject({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: 1,
      canvasUpdate: { generation: 7, outcome: "terminal" },
      diagnostics: [expect.objectContaining({
        id: "canvas-update-unavailable",
        severity: "error",
        message: expect.stringContaining("injected cold-open exception")
      })]
    });
    expect(mocks.onCanvasFrameDrawn).toBeNull();
  });

  it.each([false, true])("#1673/#2597 fits the graph-backed Canvas through its own Fit operation, mirror: %s", async (mirror) => {
    const source = issue1673FitRootSource + (mirror ? [
      "line Original = segment(start: (30, 10), end: (75, 10))",
      "line Reflection = mirrorCopy(axis1: (400, 0), axis2: (400, 20), baseLines: [Original])",
      ""
    ].join("\n") : "");
    const fixture = await buildIssue1673FitImportFixture(source);
    const importedLine = fixture.runtimePresentation.elements.find((element) => element.name === "L");
    expect(fixture.graph.valid).toBe(true);
    expect(importedLine).toBeDefined();
    if (!importedLine) throw new Error("the imported Module line was not projected into Canvas");
    expect(fixture.evaluation.computedGeometry.get(importedLine.id)).toMatchObject({
      kind: "line",
      start: { x: 0, y: 0 },
      end: { x: 400, y: 200 }
    });

    act(() => useCadDocumentStore.getState().replaceTextDocument(source, {
      currentFilePath: null,
      dirtySinceSave: false
    }));
    expect(effectiveElements(useCadDocumentStore.getState()).some((element) => element.id === importedLine.id)).toBe(false);

    const initialViewport = { panX: 11, panY: -7, zoom: 2 };
    act(() => useCadUiStore.getState().setCanvasViewport(initialViewport));
    let fitContext: CommandContext | undefined;
    mocks.dispatchCommand.mockImplementation((commandId, context) => {
      if (commandId === "fitDrawing") fitContext = context;
      if (commandId === "fitDrawing") viewModeCommandDefinitions.fitDrawing.run(context);
    });
    const canvasFocusRef = createRef<HTMLDivElement>();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
      return this.dataset.testid === "drawing-canvas"
        ? domRect(0, 0, 400, 300)
        : domRect(0, 0, 0, 0);
    });
    const initialProps = {
      evaluation: fixture.evaluation,
      evaluationState: makeEvaluationState(fixture.evaluation, fixture.runtimePresentation.graphRevision, { status: "ready" }),
      canvasFocusRef,
      postCanonicalSourceText: vi.fn(),
      currentReferencePickAuthorityFor: () => null,
      multiDocumentRuntimePresentation: fixture.runtimePresentation
    };
    const canvasHandle = createRef<VSCodeDrawingCanvasHandle>();
    const canvasView = render(
      <VSCodeDrawingCanvas
        ref={canvasHandle}
        {...initialProps}
      />
    );
    if (mirror) {
      expect(fixture.evaluation.mirrorCopyPreviews?.size).toBe(1);
      act(() => canvasHandle.current?.fitDrawing());
      expect(fitContext?.getCanvasFitDrawingPresentation?.()?.includeMirrorPreviews).toBe(true);
      const fitted = useCadUiStore.getState().canvasViewport;
      expect(fitted.zoom).toBeCloseTo(336 / 770);
      expect(fitted.panX).toBeCloseTo(-385 * fitted.zoom);
    }
    const unrelatedEvaluation = {
      ...fixture.evaluation,
      computedGeometry: new Map([...fixture.evaluation.computedGeometry].map(([elementId, geometry]) =>
        elementId === importedLine.id && geometry.kind === "line"
          ? [elementId, {
              ...geometry,
              start: { ...geometry.start, x: 1000 },
              end: { ...geometry.end, x: 1400 }
            }] as const
          : [elementId, geometry] as const
      ))
    };
    canvasView.rerender(
      <VSCodeDrawingCanvas
        ref={canvasHandle}
        {...initialProps}
        evaluation={unrelatedEvaluation}
        evaluationState={makeEvaluationState(unrelatedEvaluation, fixture.runtimePresentation.graphRevision + 1, { status: "evaluating" })}
      />
    );
    expect(canvasHandle.current?.fitDrawing).toBeTypeOf("function");
    act(() => canvasHandle.current?.fitDrawing());

    expect(mocks.dispatchCommand).toHaveBeenCalledWith("fitDrawing", expect.anything());
    expect(fitContext?.evaluation).toBe(fixture.evaluation);
    expect(fitContext?.evaluation).not.toBe(unrelatedEvaluation);
    if (mirror) {
      expect(fitContext?.evaluation?.mirrorCopyPreviews?.size).toBe(1);
      expect(fitContext?.getCanvasFitDrawingPresentation?.()?.includeMirrorPreviews).toBe(false);
    }
    expect(fitContext?.getCanvasFitDrawingPresentation?.()?.elements).toBe(fixture.runtimePresentation.elements);
    expect(fitContext?.getCanvasFitDrawingPresentation?.()?.canvasLayerPresentation).toBeDefined();
    expect(useCadUiStore.getState().canvasViewport).toEqual({
      zoom: 0.84,
      panX: -168,
      panY: 84
    });
    canvasView.unmount();
  });

  it("keeps current local Canvas geometry beside the retained shape of an isolated named member", () => {
    const initial = [
      "nui 1",
      "line L = segment(start: (0, 0), end: (100, 0))",
      "extract E(source: L, parts: [whole: start..end])",
      "transformCopy C(startPoint: (0, 0), parts: [good: E.whole, bad: E.whole])",
      "line Independent = segment(start: (0, 0), end: (0, 20))"
    ].join("\n");
    const currentEvaluation = () => {
      const { doc, compiledDocumentRevision } = useCadDocumentStore.getState();
      const evaluation = evaluateElements(doc.document.elements, buildEvaluationOptions({
        compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex
      }));
      return { evaluation, evaluationState: makeEvaluationState(evaluation, compiledDocumentRevision, { status: "ready" }) };
    };
    act(() => useCadDocumentStore.getState().replaceTextDocument(initial, { currentFilePath: null, dirtySinceSave: false, stagedRootScalarReferenceRoles: true }));
    const props = {
      hostRootDocumentId: "file:///local-1742.nui", canvasFocusRef: createRef<HTMLDivElement>(),
      postCanonicalSourceText: vi.fn(), currentReferencePickAuthorityFor: () => null
    };
    const view = render(<VSCodeDrawingCanvas {...props} {...currentEvaluation()} />);
    expect(mocks.retainedErrorGeometry).toEqual([]);

    const invalid = initial.replace("bad: E.whole", "bad: E.Missing").replace("(0, 20)", "(0, 40)");
    act(() => useCadDocumentStore.getState().commitText(invalid, "editor", { cursorLineAtBurstStart: null }));
    const current = currentEvaluation();
    expect(current.evaluation.errors).toHaveLength(1);
    expect(useCadDocumentStore.getState().diagnostics).toContainEqual(expect.objectContaining({
      severity: "error", isolatedExtractPart: expect.objectContaining({ boundary: "source" })
    }));
    view.rerender(<VSCodeDrawingCanvas {...props} {...current} />);
    expect([...mocks.evaluation!.computedGeometry.values()].find(shape => shape.name === "Independent")).toMatchObject({ length: 40 });
    expect([...mocks.evaluation!.computedGeometry.values()].some(shape => shape.name === "bad")).toBe(false);
    expect(mocks.retainedErrorGeometry).toEqual([expect.objectContaining({ name: "bad", length: 100 })]);
  });

  it("#3295 never lends generated Reveal tokens across a store update before matching Canvas publication",()=>{
    const source=["nui 1","layer Guide","for i in range(min:0,max:1,step:1) {",
      "point P in Guide=coordinate(x:10+i*20,y:30)","}"].join("\n");
    act(()=>useCadDocumentStore.getState().replaceTextDocument(source,{currentFilePath:null,dirtySinceSave:false}));
    const state=useCadDocumentStore.getState();
    const evaluation=evaluateElements(state.elements,buildEvaluationOptions({
      compiledDocument:effectiveCompiledDocument(state),evaluationLimitIndex:undefined
    }));
    expect(evaluation.errors).toEqual([]);
    const handle=createRef<VSCodeDrawingCanvasHandle>();
    render(<VSCodeDrawingCanvas ref={handle} evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation,state.compiledDocumentRevision,{status:"ready"})}
      canvasFocusRef={createRef<HTMLDivElement>()} postCanonicalSourceText={vi.fn()} currentReferencePickAuthorityFor={()=>null}/>);
    const frame=()=>handle.current?.generatedRevealPresentationFor?.(evaluation);
    expect(frame()?.index.size).toBe(2);
    expect(frame()?.eligibility.size).toBe(2);
    act(()=>{
      useCadUiStore.setState({showCanvasPoints:false});
      expect(frame()).toBeNull();
    });
    expect(frame()?.index.size).toBe(2);
    expect(frame()?.eligibility.size).toBe(0);
    act(()=>useCadUiStore.setState({showCanvasPoints:true}));
    expect(frame()?.eligibility.size).toBe(2);
    const layer=mocks.hostAdapter?.canvasLayerPresentation?.layers.find(row=>row.name==="Guide");
    expect(layer).toBeDefined();
    act(()=>{
      useCadUiStore.setState({hiddenCanvasLayerIds:new Set([layer!.id])});
      expect(frame()).toBeNull();
    });
    expect(frame()?.index.size).toBe(2);
    expect(frame()?.eligibility.size).toBe(0);
    act(()=>{
      useCadUiStore.setState({canvasLayerViewOverrides:new Map([[layer!.id,{rowId:layer!.id,sourceVisible:true,visible:false}]])});
      expect(frame()).toBeNull();
    });
    expect(frame()?.index.size).toBe(2);
  });

  it("pins image URL authority with last-good geometry during source errors", () => {
    const source = 'nui 1\nimage Ref = image(source: "a.png", origin: (0, 0))';
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const revision = useCadDocumentStore.getState().compiledDocumentRevision;
    const props = {
      evaluation, evaluationState: makeEvaluationState(evaluation, revision, { status: "ready" }),
      canvasFocusRef: createRef<HTMLDivElement>(), postCanonicalSourceText: vi.fn(), currentReferencePickAuthorityFor: () => null
    };
    const view = render(<VSCodeDrawingCanvas {...props} imageResources={{ "a.png": "https://resource/last-good.png" }} />);
    expect(mocks.hostAdapter?.resolveImageSourceUrl("a.png")).toBe("https://resource/last-good.png");
    act(() => useCadDocumentStore.getState().commitText(source + "\nimage Broken = image(", "editor", { cursorLineAtBurstStart: null }));
    view.rerender(<VSCodeDrawingCanvas {...props} imageResources={{ "a.png": "https://resource/new.png" }} />);
    expect(mocks.hostAdapter?.resolveImageSourceUrl("a.png")).toBe("https://resource/last-good.png");
  });

  it("uses host image URLs and fails closed for unmapped paths", () => {
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const props = { evaluation, canvasFocusRef: createRef<HTMLDivElement>(), postCanonicalSourceText: vi.fn(), currentReferencePickAuthorityFor: () => null };
    const view = render(<VSCodeDrawingCanvas {...props} imageResources={{ "a.png": "https://resource/a.png" }} />);
    expect(mocks.hostAdapter?.resolveImageSourceUrl("a.png")).toBe("https://resource/a.png");
    expect(mocks.hostAdapter?.resolveImageSourceUrl("../unapproved.png")).toBe("data:,");
    view.rerender(<VSCodeDrawingCanvas {...props} imageResources={{ "a.png": "https://other/a.png" }} />);
    expect(mocks.hostAdapter?.resolveImageSourceUrl("a.png")).toBe("https://other/a.png");
  });

  it("resolves colliding Graph image paths only for root-owned IDs in the real overlay", () => {
    const sourcePath = "./reference.png";
    const rootDocumentId = documentIdFromHost("file:///patterns/front.nui");
    const importedDocumentId = documentIdFromHost("file:///patterns/modules/probe.nui");
    const imageElement = (id: string, name: string): CadElement => ({
      id,
      name,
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
    });
    const rootImage = imageElement("graph-root-image", "Root image");
    const rootModuleImage = imageElement("graph-root-module-image", "Root module image");
    const importedImage = imageElement("graph-imported-image", "Imported image");
    const unknownOwnerImage = imageElement("graph-unknown-owner-image", "Unknown owner image");
    const elements = [rootImage, rootModuleImage, importedImage, unknownOwnerImage];
    const moduleOrigin = (sourceDocumentId?: string): CanvasModuleOrigin => ({
      kind: "moduleBody",
      instancePath: ["fixture-instance"],
      ...(sourceDocumentId ? { sourceDocumentId } : {})
    });
    const graphPresentation = {
      graphRevision: 42,
      rootDocumentId,
      rootSourceRevision: 7,
      elements,
      evaluationLimitIndex: undefined,


      moduleMaterialization: {
        instanceBaseGeometrySnapshots: [],
        originByRuntimeElementId: new Map<ElementId, CanvasModuleOrigin>([
          [rootModuleImage.id, moduleOrigin(rootDocumentId)],
          [importedImage.id, moduleOrigin(importedDocumentId)],
          [unknownOwnerImage.id, moduleOrigin()]
        ])
      },
      layerSourceDocuments: []
    } satisfies VscodeMultiDocumentCanvasRuntimePresentation;
    const evaluation = evaluateElements(elements);
    const rootUrl = "https://resource/patterns/reference.png";
    render(
      <VSCodeDrawingCanvas
        evaluation={evaluation}
        evaluationState={makeEvaluationState(evaluation, graphPresentation.graphRevision, { status: "ready" })}
        canvasFocusRef={createRef<HTMLDivElement>()}
        postCanonicalSourceText={vi.fn()}
        currentReferencePickAuthorityFor={() => null}
        imageResources={{ [sourcePath]: rootUrl }}
        multiDocumentRuntimePresentation={graphPresentation}
      />
    );
    const adapter = mocks.hostAdapter;
    if (!adapter) throw new Error("Canvas host adapter was not captured");

    const { result } = renderHook(() => useCanvasOverlayData({
      evaluation,
      elements,
      selectedElementId: null,
      pointPickCandidates: [],
      viewportSize: { width: 640, height: 480 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      resolveImageSourceUrl: adapter.resolveImageSourceUrl
    }));

    expect(Object.fromEntries(result.current.overlayImages.map(({ image, sourceUrl }) => [image.elementId, sourceUrl]))).toEqual({
      [rootImage.id]: rootUrl,
      [rootModuleImage.id]: rootUrl,
      [importedImage.id]: "data:,",
      [unknownOwnerImage.id]: "data:,"
    });
    expect(adapter.resolveImageSourceUrl(sourcePath)).toBe("data:,");
    expect(adapter.resolveImageSourceUrl(sourcePath, "unknown-graph-image")).toBe("data:,");
    expect(adapter.resolveImageSourceUrl("data:image/png;base64,AAAA", importedImage.id)).toBe("data:image/png;base64,AAAA");
  });

  it("resolves nested forGroup image rows to their root-owned Graph template in the real overlay", () => {
    const fixture = graphForGroupImageFixture();
    const rootRow = fixture.generatedRowFor(fixture.rootTemplateImage.id);
    const importedRow = fixture.generatedRowFor(fixture.importedTemplateImage.id);
    const graphInputIds = new Set(fixture.graphPresentation.elements.map((element) => element.id));
    const imageResources = { [fixture.sourcePath]: fixture.rootUrl };

    expect(fixture.evaluation.errors).toEqual([]);
    expect(rootRow?.elementType).toBe("image");
    expect(rootRow?.occurrencePath).toHaveLength(2);
    expect(importedRow?.elementType).toBe("image");
    expect(importedRow?.occurrencePath).toHaveLength(2);
    expect(graphInputIds.has(rootRow?.generatedElementId ?? "")).toBe(false);
    expect(graphInputIds.has(importedRow?.generatedElementId ?? "")).toBe(false);
    expect(Object.keys(imageResources)).toEqual([fixture.sourcePath]);

    render(
      <VSCodeDrawingCanvas
        evaluation={fixture.evaluation}
        evaluationState={makeEvaluationState(fixture.evaluation, fixture.graphPresentation.graphRevision, { status: "ready" })}
        canvasFocusRef={createRef<HTMLDivElement>()}
        postCanonicalSourceText={vi.fn()}
        currentReferencePickAuthorityFor={() => null}
        imageResources={imageResources}
        multiDocumentRuntimePresentation={fixture.graphPresentation}
      />
    );
    const adapter = mocks.hostAdapter;
    if (!adapter) throw new Error("Canvas host adapter was not captured");
    const { result } = renderHook(() => useCanvasOverlayData({
      evaluation: fixture.evaluation,
      elements: fixture.elements,
      selectedElementId: null,
      pointPickCandidates: [],
      viewportSize: { width: 640, height: 480 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      resolveImageSourceUrl: adapter.resolveImageSourceUrl
    }));
    const overlayUrls = Object.fromEntries(
      result.current.overlayImages.map(({ image, sourceUrl }) => [image.elementId, sourceUrl])
    );

    expect(overlayUrls[fixture.rootImage.id]).toBe(fixture.rootUrl);
    expect(overlayUrls[fixture.rootModuleImage.id]).toBe(fixture.rootUrl);
    expect(overlayUrls[rootRow!.generatedElementId]).toBe(fixture.rootUrl);
    expect(overlayUrls[importedRow!.generatedElementId]).toBe("data:,");
    expect(adapter.resolveImageSourceUrl(fixture.sourcePath)).toBe("data:,");
    expect(adapter.resolveImageSourceUrl(fixture.sourcePath, "unknown-graph-image")).toBe("data:,");
    expect(adapter.resolveImageSourceUrl("data:image/png;base64,AAAA", importedRow!.generatedElementId)).toBe("data:image/png;base64,AAAA");
  });

  it("fails closed for invalid, ambiguous, cyclic, unknown, or stale forGroup image ancestry", () => {
    const fixture = graphForGroupImageFixture();
    const rootRow = fixture.generatedRowFor(fixture.rootTemplateImage.id);
    if (!rootRow) throw new Error("Root generated image row was not evaluated");
    const generatedImageId = rootRow.generatedElementId;
    const renderProps = (evaluation: typeof fixture.evaluation, evaluationRevision = fixture.graphPresentation.graphRevision) => ({
      evaluation,
      evaluationState: makeEvaluationState(evaluation, evaluationRevision, { status: "ready" }),
      canvasFocusRef: createRef<HTMLDivElement>(),
      postCanonicalSourceText: vi.fn(),
      currentReferencePickAuthorityFor: () => null,
      imageResources: { [fixture.sourcePath]: fixture.rootUrl },
      multiDocumentRuntimePresentation: fixture.graphPresentation
    });
    const firstProps = renderProps(fixture.evaluation);
    const view = render(<VSCodeDrawingCanvas {...firstProps} />);
    const resolve = () => mocks.hostAdapter?.resolveImageSourceUrl(fixture.sourcePath, generatedImageId);

    expect(resolve()).toBe(fixture.rootUrl);

    const originalRows = fixture.evaluation.forGroupGeneratedRows ?? [];
    const rootRows = originalRows.filter((row) => row.generatedElementId !== generatedImageId);
    const variants: Array<{ name: string; rows: NonNullable<typeof fixture.evaluation.forGroupGeneratedRows> }> = [
      { name: "missing", rows: rootRows },
      { name: "ambiguous", rows: [...originalRows, rootRow] },
      {
        name: "cyclic",
        rows: originalRows.map((row) => row.generatedElementId === generatedImageId
          ? { ...row, templateElementId: generatedImageId }
          : row)
      },
      {
        name: "unknown terminal",
        rows: originalRows.map((row) => row.generatedElementId === generatedImageId
          ? { ...row, templateElementId: "unknown-graph-template-image" }
          : row)
      },
      {
        name: "invalid image row type",
        rows: originalRows.map((row) => row.generatedElementId === generatedImageId
          ? { ...row, elementType: "line" as const }
          : row)
      }
    ];

    for (const variant of variants) {
      const evaluation = { ...fixture.evaluation, forGroupGeneratedRows: variant.rows };
      view.rerender(<VSCodeDrawingCanvas {...renderProps(evaluation)} />);
      expect(resolve(), variant.name).toBe("data:,");
      expect(mocks.hostAdapter?.resolveImageSourceUrl(fixture.sourcePath, fixture.rootImage.id)).toBe(fixture.rootUrl);
    }

    const intermediateGeneratedId = "intermediate-generated-image";
    const chainedRows = [
      ...rootRows,
      { ...rootRow, templateElementId: intermediateGeneratedId },
      { ...rootRow, generatedElementId: intermediateGeneratedId, templateElementId: fixture.rootTemplateImage.id }
    ];
    const chainedEvaluation = { ...fixture.evaluation, forGroupGeneratedRows: chainedRows };
    view.rerender(<VSCodeDrawingCanvas {...renderProps(chainedEvaluation)} />);
    expect(resolve()).toBe(fixture.rootUrl);

    view.rerender(<VSCodeDrawingCanvas {...renderProps(fixture.evaluation, fixture.graphPresentation.graphRevision - 1)} />);
    expect(resolve()).toBe("data:,");
    view.rerender(
      <VSCodeDrawingCanvas
        {...firstProps}
        evaluationState={undefined}
      />
    );
    expect(resolve()).toBe("data:,");
    view.rerender(
      <VSCodeDrawingCanvas
        {...firstProps}
        evaluationState={makeEvaluationState({ ...fixture.evaluation }, fixture.graphPresentation.graphRevision, { status: "ready" })}
      />
    );
    expect(resolve()).toBe("data:,");
  });

  it("keeps underlay URLs paired with the retained graph frame without giving current commands its grants", () => {
    const fixture = graphForGroupImageFixture();
    const root = fixture.graphPresentation.rootDocumentId;
    const props = {
      canvasFocusRef: createRef<HTMLDivElement>(),
      postCanonicalSourceText: vi.fn(),
      currentReferencePickAuthorityFor: () => null,
      hostRootDocumentId: root
    };
    const view = render(<VSCodeDrawingCanvas
      {...props}
      evaluation={fixture.evaluation}
      evaluationState={makeEvaluationState(fixture.evaluation, fixture.graphPresentation.graphRevision, { status: "ready" })}
      multiDocumentRuntimePresentation={fixture.graphPresentation}
      imageResources={{ [fixture.sourcePath]: fixture.rootUrl }}
    />);
    const pending = emptyEvaluationResult([]);
    const gap = <VSCodeDrawingCanvas
      {...props}
      evaluation={pending}
      evaluationState={makeEvaluationState(pending, useCadDocumentStore.getState().compiledDocumentRevision)}
      imageResources={{ [fixture.sourcePath]: "https://resource/new.png" }}
      awaitingHostGraph
    />;
    view.rerender(gap);
    expect(mocks.retainedImageSourceUrl?.(fixture.sourcePath, fixture.rootTemplateImage.id)).toBe(fixture.rootUrl);
    expect(mocks.retainedImageSourceUrl?.(fixture.sourcePath, fixture.importedTemplateImage.id)).toBe("data:,");
    expect(mocks.hostAdapter?.resolveImageSourceUrl(fixture.sourcePath, fixture.rootTemplateImage.id)).toBe("data:,");

    view.rerender(<VSCodeDrawingCanvas {...gap.props} hostRootDocumentId="file:///patterns/back.nui" />);
    expect(mocks.retainedImageSourceUrl).toBeUndefined();
  });

  it("#2310 retired DSL visibility bindings cannot become Canvas actions", async () => {
    const { compileFreshCanonicalText } = await import("@nuinuicad/nui-language/document");
    const source = "nui 1\nconst Show: boolean = true\nlayer Guide(visible: Show)\nline Optional = segment(start: (0,8),end:(10,8),enabled:Show)";
    const compiled=compileFreshCanonicalText(source);
    expect(compiled.status).toBe("fatal");
    expect(compiled.currentCompiled.diagnostics.some(item=>item.severity==="error")).toBe(true);
  });

  it("#2636 dispatches the named or exact local detail from the actual Canvas ribbon", () => {
    const source = "nui 1\nlayer Seam\npoint Mark in Seam = coordinate(x: 0, y: 0)\n";
    act(() => useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false }));
    const state = useCadDocumentStore.getState();
    const revision = state.doc.spans.sourceMap.sourceRevision;
    const postLayerViewUpdate = vi.fn(), postLayerDeclarationDefinition = vi.fn();
    const props = {
      evaluation: emptyEvaluationResult(state.doc.document.elements),
      canvasFocusRef: createRef<HTMLDivElement>(), postCanonicalSourceText: vi.fn(),
      currentReferencePickAuthorityFor: () => null, postLayerViewUpdate, postLayerDeclarationDefinition
    };
    const canvas = render(<VSCodeDrawingCanvas {...props} />);
    const overlay = () => mocks.hostAdapter?.renderHostOverlay?.({ width: 400, height: 300 }, { canvasModeChromeHeight: 0 });
    const panel = render(<div className="canvas-viewport">{overlay()}</div>);
    const action = { name: "Go to Layer Definition" };
    const group = screen.getByRole("checkbox", { name: "Show all layers named Seam" });
    fireEvent.contextMenu(group);
    fireEvent.click(screen.getByRole("menuitem", action));
    expect(postLayerDeclarationDefinition).toHaveBeenCalledExactlyOnceWith({ kind: "group", name: "Seam" }, revision, undefined);
    fireEvent.click(screen.getByRole("button", { name: "Individual layers for Seam" }));
    fireEvent.contextMenu(screen.getByRole("checkbox", { name: "Show layer Seam" }));
    const from = source.indexOf("Seam");
    fireEvent.click(screen.getByRole("menuitem", action));
    expect(postLayerDeclarationDefinition).toHaveBeenLastCalledWith({ kind: "row", name: "Seam", from, to: from + 4 }, revision, undefined);
    canvas.rerender(<VSCodeDrawingCanvas {...props} compilerFailureMessage="stale" />);
    panel.rerender(<div className="canvas-viewport">{overlay()}</div>);
    fireEvent.contextMenu(group);
    expect(screen.queryByRole("menuitem", action)).toBeNull();
    expect(postLayerDeclarationDefinition).toHaveBeenCalledTimes(2);
    expect(postLayerViewUpdate).not.toHaveBeenCalled();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
  });

  it("#2766 toggles the known rows of a mixed group without writing Source and refuses stale updates", () => {
    const source = [
      "nui 1", "layer Seam", "point A in Seam = coordinate(x: 0, y: 0)",
      "namespace Front {", "  layer Seam", "  point B in Seam = coordinate(x: 1, y: 0)", "}"
    ].join("\n") + "\n";
    act(() => useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false }));
    const state = useCadDocumentStore.getState();
    expect(state.doc.diagnostics).toEqual([]);
    const postLayerViewUpdate = vi.fn();
    const props = {
      evaluation: evaluateElements(state.doc.document.elements, buildEvaluationOptions({
        compiledDocument: state.doc, evaluationLimitIndex: undefined
      })),
      canvasFocusRef: createRef<HTMLDivElement>(), postCanonicalSourceText: vi.fn(),
      currentReferencePickAuthorityFor: () => null, postLayerViewUpdate
    };
    const canvas = render(<VSCodeDrawingCanvas {...props} />);
    const overlay = () => <div className="canvas-viewport">
      {mocks.hostAdapter?.renderHostOverlay?.({ width: 400, height: 300 }, { canvasModeChromeHeight: 0 })}
    </div>;
    const panel = render(overlay());
    const row=mocks.hostAdapter?.canvasLayerPresentation?.layers.find(row=>row.name==="Seam"&&row.label.includes("Front"));
    if(!row)throw Error("missing exact Front layer");
    act(()=>useCadUiStore.setState({canvasLayerViewOverrides:new Map([[row.id,{rowId:row.id,sourceVisible:true,visible:false}]])}));
    canvas.rerender(<VSCodeDrawingCanvas {...props} />);
    panel.rerender(overlay());
    const control = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "Show all layers named Seam" });
    expect(control().indeterminate).toBe(true);
    fireEvent.click(control());
    expect(postLayerViewUpdate.mock.calls).toEqual([[
      expect.any(Map), state.doc.spans.sourceMap.sourceRevision, undefined
    ]]);
    expect([...postLayerViewUpdate.mock.calls[0]![0].values()]).toEqual([]);
    expect(control().indeterminate).toBe(true);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(props.postCanonicalSourceText).not.toHaveBeenCalled();
    canvas.rerender(<VSCodeDrawingCanvas {...props} compilerFailureMessage="stale" />);
    panel.rerender(overlay());
    expect(control().disabled).toBe(true);
    fireEvent.click(control());
    expect(postLayerViewUpdate).toHaveBeenCalledTimes(1);
  });

  it("#2310 toggles the default Layer from an exact current imported graph without local LastGood", async () => {
    const { source, runtimePresentation: runtime, compiled } = await buildIssue1651ImportedModuleCanvasEditFixture(true);
    act(() => useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false }));
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadDocumentStore.getState().docText).not.toBe(source);
    const evaluation = evaluateElements(runtime.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: runtime.evaluationLimitIndex
    }));
    const postLayerViewUpdate = vi.fn();
    const props = {
      evaluation,
      evaluationState: makeEvaluationState(evaluation, runtime.graphRevision, { status: "ready" }),
      multiDocumentRuntimePresentation: runtime,
      hostRootDocumentId: runtime.rootDocumentId,
      canvasFocusRef: createRef<HTMLDivElement>(),
      postCanonicalSourceText: vi.fn(),
      currentReferencePickAuthorityFor: () => null,
      postLayerViewUpdate
    };
    const canvas = render(<VSCodeDrawingCanvas {...props} />);
    const surface = () => <div className="canvas-viewport">
      {mocks.hostAdapter?.renderHostOverlay?.({ width: 400, height: 300 }, { canvasModeChromeHeight: 0 })}
    </div>;
    const panel = render(surface());
    const checkbox = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "Show layer default" });
    expect(checkbox().disabled).toBe(false);
    fireEvent.click(checkbox());
    const row = { rowId: "source-layer:builtin:default", sourceVisible: true, visible: false };
    expect(postLayerViewUpdate.mock.calls).toEqual([[new Map([[row.rowId, row]]),
      runtime.rootSourceRevision, runtime.graphRevision]]);
    for (const rejected of [
      { ...props, compilerFailureMessage: "stale" },
      { ...props, hostRootDocumentId: "file:///wrong-root.nui" },
      { ...props, multiDocumentRuntimePresentation: { ...runtime, evaluationOnly: true as const } },
      { ...props, multiDocumentRuntimePresentation: { ...runtime, sourceEditing: undefined } }
    ]) {
      canvas.rerender(<VSCodeDrawingCanvas {...rejected} />);
      panel.rerender(surface());
      expect(checkbox().disabled).toBe(true);
      fireEvent.click(checkbox());
      expect(postLayerViewUpdate).toHaveBeenCalledTimes(1);
    }
  });

  it("passes the measured Canvas mode chrome inset to initial Layers placement", () => {
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined);
    const getBoundingClientRect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
      if (this.classList.contains("canvas-viewport")) return domRect(0, 0, 400, 300);
      if (this.classList.contains("canvas-layer-panel")) {
        return domRect(
          Number.parseFloat(this.style.left) || 0,
          Number.parseFloat(this.style.top) || 0,
          160,
          120
        );
      }
      return domRect(0, 0, 0, 0);
    });
    const overlay = adapter.renderHostOverlay?.({ width: 400, height: 300 }, { canvasModeChromeHeight: 52 });
    if (!overlay) throw new Error("Canvas UI overlay was not rendered");
    const view = render(<div className="canvas-viewport">{overlay}</div>);

    expect(view.container.querySelector<HTMLElement>(".canvas-layer-panel")?.style.top).toBe("56px");
    getBoundingClientRect.mockRestore();
  });

  it("mounts Fixture A with the graph root Layer despite a fatal standalone compile and stale last-good doc", () => {
    const rootDocumentId = "file:///workspace/patterns/f12-mini.nui";
    const importedDocumentId = documentIdFromHost("file:///workspace/modules/layer_probe.nui");
    const rootGraphDocument = compileMaterializedModuleDocument("nui 1\n\nlayer seam_layer\n");
    const importedGraphDocument = compileMaterializedModuleDocument(`nui 1

export module Probe(x: number) {
  point marker = coordinate(x: x, y: 0)
}
`);
    const rootLayerSource = canvasLayerSourceDocumentFor({
      documentId: rootDocumentId,
      sourceLexicalNamespace: rootGraphDocument.sourceLexicalNamespace!,
      statements: rootGraphDocument.statements,
      document: rootGraphDocument.document
    });
    const importedMarkerIndex = importedGraphDocument.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "marker"
    );
    const importedMarkerStatementId = `live:${importedMarkerIndex}`;
    const importedLayerSource = canvasLayerSourceDocumentFor({
      documentId: importedDocumentId,
      sourceLexicalNamespace: importedGraphDocument.sourceLexicalNamespace!,
      statements: importedGraphDocument.statements
    });
    const importedMarker = {
      id: "runtime-imported-marker",
      name: "marker",
      type: "freePoint" as const,
      activity: "visible" as const,
      x: 10,
      y: 0
    };
    const moduleDefinitionIndex = importedGraphDocument.statements.findIndex((statement) => statement.kind === "moduleDefinition");
    const moduleOrigin = {
      kind: "moduleBody" as const,
      instancePath: ["fixture-instance"],
      sourceDocumentId: importedDocumentId,
      sourceStatementId: importedMarkerStatementId,
      sourceStatementIndex: importedMarkerIndex,
      moduleDefinitionStatementId: `live:${moduleDefinitionIndex}`,
      callerModuleDefinitionStatementId: null
    };
    const moduleMaterialization: CanvasModuleMaterialization = {
      instanceBaseGeometrySnapshots: [],
      originByRuntimeElementId: new Map([[importedMarker.id, moduleOrigin]])
    };
    const revealMaterialization = {
      executionStatements: [],
      sourceExecutionUnits: [],
      elementIdBySourceStatementIndex: new Map(),
      sourceExecutionPositionByRuntimeElementId: new Map(),
      originByRuntimeElementId: new Map([[importedMarker.id, moduleOrigin]]),
      runtimeIdentityByElementId: new Map(),
      instanceBaseGeometrySnapshots: [],
      evaluationLimitIndex: undefined
    } satisfies ModuleMaterialization;
    const graphPresentation = {
      graphRevision: 42,
      rootDocumentId,
      rootSourceRevision: 7,
      elements: [importedMarker],
      evaluationLimitIndex: undefined,


      moduleMaterialization,
      revealMaterialization,
      layerSourceDocuments: [rootLayerSource, importedLayerSource]
    } satisfies VscodeMultiDocumentCanvasRuntimePresentation;

    const previousLastGoodSource = "nui 1\nlayer previous_last_good\npoint Old = coordinate(x: 0, y: 0)";
    const activeFixtureRoot = `nui 1

import "../modules/layer_probe.nui" as probe

layer seam_layer

instance N = probe::Probe(x: 10)
`;
    const previousLastGood = compileMaterializedModuleDocument(previousLastGoodSource);
    const standaloneFatal = compileMaterializedModuleDocument(activeFixtureRoot);
    expect(previousLastGood.document).not.toBeNull();
    expect(standaloneFatal.document).toBeNull();
    const staleDocument = previousLastGood as LastGoodDslDocument;
    act(() => useCadDocumentStore.setState((state) => ({
      ...state,
      sourceText: activeFixtureRoot,
      currentCompiled: standaloneFatal,
      currentSourceRevision: standaloneFatal.spans.sourceMap.sourceRevision,
      sourceRevision: state.sourceRevision + 1,
      compiledDocumentRevision: state.compiledDocumentRevision + 1,
      doc: staleDocument,
      docText: previousLastGoodSource,
      diagnostics: standaloneFatal.diagnostics,
      bindingIssueDiagnostics: standaloneFatal.bindingIssueDiagnostics ?? [],
      typedDependencyGraph: standaloneFatal.typedDependencyGraph,
      elements: staleDocument.document.elements,
      transformationRecipes: staleDocument.document.transformationRecipes ?? [],
      modifiers: staleDocument.document.modifiers ?? [],



      layouts: staleDocument.document.layouts ?? [],
      printOutputs: staleDocument.document.printOutputs ?? [],
      svgOutputs: staleDocument.document.svgOutputs ?? [],
      evaluationLimitIndex: staleDocument.document.evaluationLimitIndex
    })));
    const documentState = useCadDocumentStore.getState();
    expect(documentState.currentCompiled.document).toBeNull();
    expect(documentState.docText).toBe(previousLastGoodSource);
    expect(documentState.doc.document.sourceLayerDeclarations?.map((declaration) => declaration.name))
      .toContain("previous_last_good");

    const evaluation = emptyEvaluationResult(graphPresentation.elements);
    const props = {
      evaluation,
      evaluationState: makeEvaluationState(evaluation, graphPresentation.graphRevision, { status: "ready" }),
      canvasFocusRef: createRef<HTMLDivElement>(),
      postCanonicalSourceText: vi.fn(),
      currentReferencePickAuthorityFor: () => null,
      multiDocumentRuntimePresentation: graphPresentation
    };
    for (let mount = 0; mount < 2; mount++) {
      const canvasView = render(<VSCodeDrawingCanvas {...props} />);
      const adapter = mocks.hostAdapter;
      if (!adapter) throw new Error("Canvas host adapter was not captured");
      expect(adapter.elements).toContainEqual(importedMarker);
      expect(adapter.canvasLayerPresentation?.layers.map((layer) => layer.name)).toEqual(["default", "seam_layer"]);
      expect(canvasLayerVisibleElementIds(new Set([importedMarker.id]), adapter.canvasLayerPresentation)).toEqual(
        new Set([importedMarker.id])
      );
      const defaultLayer = adapter.canvasLayerPresentation!.layers.find((layer) => layer.name === "default")!;
      expect(canvasLayerVisibleElementIds(new Set([importedMarker.id]), {
        ...adapter.canvasLayerPresentation!,
        hiddenLayerIds: new Set([defaultLayer.id])
      })).toEqual(new Set());

      const overlay = adapter.renderHostOverlay?.({ width: 640, height: 480 });
      if (!overlay) throw new Error("Canvas Layers overlay was not rendered");
      const overlayView = render(<div className="canvas-viewport">{overlay}</div>);
      const layerList = overlayView.container.querySelector(".canvas-layer-list");
      expect([...layerList!.querySelectorAll(".canvas-layer-row span")].map((row) => row.textContent)).toEqual([
        "default",
        "seam_layer"
      ]);
      expect(screen.getAllByRole("checkbox", { name: "Show layer seam_layer" })).toHaveLength(1);
      overlayView.unmount();
      canvasView.unmount();
    }
  });

  it("uses the exact Host compiled root and elements for root-only imported-record Canvas", async () => {
    const fixture = await issue1609CanvasRootOnlyFixture();
    const sourceEditing = fixture.presentation.sourceEditing;
    expect(sourceEditing).toBeDefined();
    if (!sourceEditing) return;

    act(() => useCadDocumentStore.getState().replaceTextDocument(fixture.source, {
      currentFilePath: fixture.rootDocumentId,
      dirtySinceSave: false
    }));
    const localState = useCadDocumentStore.getState();
    expect(localState.sourceText).toBe(fixture.source);
    expect(localState.currentCompiled.document).toBeNull();
    const localCompiled = effectiveCompiledDocument(localState);
    expect(localCompiled.spans.sourceMap.source).not.toBe(fixture.source);

    const evaluation = emptyEvaluationResult(fixture.runtime.preparedRustEvaluation.input.elements);
    const postCanonicalSourceText = vi.fn();
    const props = {
      evaluation,
      evaluationState: makeEvaluationState(evaluation, fixture.graphRevision, { status: "ready" }),
      canvasFocusRef: createRef<HTMLDivElement>(),
      postCanonicalSourceText,
      currentReferencePickAuthorityFor: () => null,
      multiDocumentRuntimePresentation: fixture.presentation,
      hostRootDocumentId: fixture.rootDocumentId
    };
    const canvasView = render(<VSCodeDrawingCanvas {...props} />);
    const adapter = mocks.hostAdapter;
    if (!adapter) throw new Error("Canvas host adapter was not captured");

    expect(adapter.elements).toEqual(fixture.runtime.preparedRustEvaluation.input.elements);
    expect(adapter.compiledDocument).toBe(sourceEditing.compiled);
    expect(adapter.compiledDocument?.spans.sourceMap.source).toBe(fixture.source);
    expect(adapter.compiledDocument?.spans.sourceMap.sourceRevision).toBe(fixture.sourceRevision);
    expect(adapter.compiledDocument?.statementMap?.sourceRevision).toBe(fixture.sourceRevision);
    expect(adapter.canvasLayerPresentation?.layers.map((layer) => layer.name)).toContain("default");

    act(() => useCadDocumentStore.getState().replaceTextDocument(`${fixture.source}\n// newer Source`, {
      currentFilePath: fixture.rootDocumentId,
      dirtySinceSave: false
    }));
    canvasView.rerender(<VSCodeDrawingCanvas {...props} />);
    const staleAdapter = mocks.hostAdapter;
    if (!staleAdapter) throw new Error("Canvas host adapter was not captured after Source changed");
    expect(staleAdapter.elements).toEqual([]);
    expect(staleAdapter.compiledDocument).toBeUndefined();
    mocks.postCanonicalSourceText?.("nui 1\n");
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
    canvasView.unmount();
  });

  it("passes Canvas grid configuration through the shared DrawingCanvas boundary", () => {
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined, vi.fn(), vi.fn(), {
      enabled: false,
      spacingMm: 2.5,
      majorEvery: 1,
      snapEnabled: false
    });

    expect(adapter.canvasGridSettings).toEqual({ enabled: false, spacingMm: 2.5, majorEvery: 1, snapEnabled: false });
  });

  it("renders the fixed Grid Ribbon and routes its existing Extension Host actions", () => {
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const onToggleCanvasGrid = vi.fn();
    const onConfigureCanvasGrid = vi.fn();
    const onToggleCanvasGridSnap = vi.fn();
    const { adapter } = renderCanvas(
      evaluation,
      undefined,
      vi.fn(),
      vi.fn(),
      { enabled: false, spacingMm: 10, majorEvery: 5, snapEnabled: true },
      onToggleCanvasGridSnap,
      onToggleCanvasGrid,
      onConfigureCanvasGrid
    );
    const overlay = adapter.renderHostOverlay?.({ width: 400, height: 300 });
    if (!overlay) throw new Error("Canvas Ribbon overlay was not rendered");
    const view = render(overlay);

    const buttons = [...view.container.querySelectorAll<HTMLButtonElement>(
      "[data-ribbon-id='grid'] button[data-command-id]"
    )];
    expect(buttons.map((button) => button.dataset.commandId)).toEqual([
      "toggleCanvasGrid",
      "configureCanvasGrid",
      "toggleCanvasGridSnap"
    ]);
    expect(screen.getByRole("button", { name: "Grid" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Grid Settings: 10 mm · ×5" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Grid" }));
    fireEvent.click(screen.getByRole("button", { name: "Grid Settings: 10 mm · ×5" }));
    fireEvent.click(screen.getByRole("button", { name: "Grid Snap" }));

    expect(onToggleCanvasGrid).toHaveBeenCalledTimes(1);
    expect(onConfigureCanvasGrid).toHaveBeenCalledTimes(1);
    expect(onToggleCanvasGridSnap).toHaveBeenCalledTimes(1);
    expect(mocks.dispatchCommand).not.toHaveBeenCalled();
  });

  it("enables Space-primary pan only in the production Canvas adapter", () => {
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined);

    expect(adapter.spacePrimaryPanEnabled).toBe(true);
    expect(mocks.nativePointerBoundaryFallback).toBe(true);
  });

  it("includes viewport controls and Canvas Status in the fixed Viewport Ribbon", () => {
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined);
    const overlay = adapter.renderHostOverlay?.({ width: 400, height: 300 }, { canvasModeChromeHeight: 52 });
    if (!overlay) throw new Error("Canvas UI overlay was not rendered");
    const view = render(overlay);
    const ribbons = [...view.container.querySelectorAll<HTMLElement>(".command-ribbon")];

    expect(ribbons.map((ribbon) => ribbon.dataset.ribbonId)).toEqual(["viewport", "display", "grid"]);
    expect(ribbons[0]?.querySelectorAll(".command-ribbon-button")).toHaveLength(4);
    expect(ribbons[0]?.querySelector("[data-command-id='zoomOutCanvas']")).toBeInTheDocument();
    expect(ribbons[0]?.querySelector("[data-command-id='zoomInCanvas']")).toBeInTheDocument();
    expect(ribbons[0]?.querySelector("[data-command-id='resetCanvasView']")).toBeInTheDocument();
    expect(ribbons[0]?.querySelector("[data-command-id='fitDrawing']")).toBeInTheDocument();
    const status = ribbons[0]?.querySelector("[role='status']");
    expect(status).toHaveAccessibleName("Canvas status: 100%, X: —, Y: —");
    expect([...status!.querySelectorAll("output")].map(output => output.textContent)).toEqual(["100%", "—", "—"]);
    expect(status).not.toHaveTextContent("ZOOM");
    expect(view.container.querySelector("[data-canvas-viewport-controls]")).toBeNull();
    expect(ribbons[0]?.parentElement).toHaveStyle({ top: "60px", left: "8px" });
    fireEvent.click(ribbons[0]?.querySelector("[data-command-id='zoomOutCanvas']") as HTMLElement);
    fireEvent.click(ribbons[0]?.querySelector("[data-command-id='zoomInCanvas']") as HTMLElement);
    fireEvent.click(ribbons[0]?.querySelector("[data-command-id='resetCanvasView']") as HTMLElement);
    fireEvent.click(ribbons[0]?.querySelector("[data-command-id='fitDrawing']") as HTMLElement);
    expect(mocks.dispatchCommand).toHaveBeenCalledWith("zoomOutCanvas", expect.anything());
    expect(mocks.dispatchCommand).toHaveBeenCalledWith("zoomInCanvas", expect.anything());
    expect(mocks.dispatchCommand).toHaveBeenCalledWith("resetCanvasView", expect.anything());
    expect(mocks.dispatchCommand).toHaveBeenCalledWith("fitDrawing", expect.anything());
  });

  it("blocks ordinary Canvas selection, rectangle selection, and drag mutation during Pick", () => {
    const target = { elementId: "target", parameterKey: "point" };
    useCadUiStore.setState({
      activePointPickTarget: target,
      activePickModeSession: pickModeSessionForTarget("point", target)
    });
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined);
    const baseElements = useCadDocumentStore.getState().elements;
    const pointDrag = {
      elementId: baseElements[0]?.id ?? "point",
      dx: 1,
      dy: 2,
      angleLocked: false,
      distanceLocked: false,
      commitMode: "preview" as const,
      baseElements
    };
    const bezierDrag = {
      ...pointDrag,
      bezierHandleRole: "start" as const
    };

    expect(adapter.selectElement("element", "replace")).toBe(false);
    expect(adapter.previewCanvasSelection({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    }, "element", "replace")).toBe(false);
    expect(adapter.finalizeCanvasSelectionSession({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    })).toBe(false);
    expect(adapter.commitCanvasRectangleSelection(["element"], "replace")).toBe(false);
    expect(adapter.clearCanvasSelection()).toBe(false);
    expect(adapter.movePointElementByDelta(pointDrag)).toBe(false);
    expect(adapter.moveBezierHandleByDelta(bezierDrag)).toBe(false);
    expect(mocks.dispatchCommand).not.toHaveBeenCalled();
    expect(mocks.commitCanvasRectangleSelection).not.toHaveBeenCalled();
  });

  it("projects ordinary Pick Mode status into the shared chrome slot", () => {
    const target = { elementId: "target", parameterKey: "point" };
    useCadUiStore.setState({
      activePointPickTarget: target,
      activePickModeSession: pickModeSessionForTarget("point", target)
    });
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined);
    const chrome = adapter.renderCanvasModeChrome?.();
    if (!chrome) throw new Error("Pick Mode chrome was not rendered");
    render(chrome);

    expect(screen.getByText("PICK MODE")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "選択を完了" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "その他の参照操作" })).toBeNull();
    expect(document.querySelector(".canvas-mode-status.is-reference-pick-compact")).toBeNull();
    const uiOverlay = adapter.renderHostOverlay?.({ width: 400, height: 300 }, { canvasModeChromeHeight: 52 });
    if (!uiOverlay) throw new Error("Canvas UI overlay was not rendered");
    const uiView = render(uiOverlay);
    expect(uiView.container.querySelector(".canvas-mode-status")).toBeNull();
  });

  it("keeps fixed view and presentation Ribbon operations available during Pick", () => {
    const target = { elementId: "target", parameterKey: "point" };
    useCadUiStore.setState({
      activePointPickTarget: target,
      activePickModeSession: pickModeSessionForTarget("point", target),
      selectedElementIds: ["selected"]
    });
    mocks.dispatchCommand.mockReturnValue({ status: "applied" });
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined);
    const overlay = adapter.renderHostOverlay?.({ width: 400, height: 300 }, { canvasModeChromeHeight: 60 });
    if (!overlay) throw new Error("Ribbon overlay was not rendered");
    render(overlay);
    fireEvent.click(document.querySelector("[data-command-id='resetCanvasView']")!);
    fireEvent.click(document.querySelector("[data-command-id='fitDrawing']")!);
    fireEvent.click(document.querySelector("[data-command-id='toggleCanvasPointNames']")!);
    fireEvent.click(document.querySelector("[data-command-id='toggleCanvasDirectionArrows']")!);

    expect(mocks.dispatchCommand).toHaveBeenCalledWith("resetCanvasView", expect.anything());
    expect(mocks.dispatchCommand).toHaveBeenCalledWith("fitDrawing", expect.anything());
    expect(mocks.dispatchCommand).toHaveBeenCalledWith("toggleCanvasPointNames", expect.anything());
    expect(mocks.dispatchCommand).toHaveBeenCalledWith("toggleCanvasDirectionArrows", expect.anything());
    mocks.dispatchCommand.mockClear();
    fireEvent.click(document.querySelector("[data-command-id='toggleCanvasFills']")!);
    expect(mocks.dispatchCommand.mock.calls).toEqual([["toggleCanvasFills"]]);
    expect(useCadUiStore.getState().activePickModeSession?.kind).toBe("point");
    expect(useCadUiStore.getState().selectedElementIds).toEqual(["selected"]);
    expect(mocks.dispatchCommand).not.toHaveBeenCalledWith("clearCanvasSelection", expect.anything());
  });

  it("commits rectangle selection through the shared command owner with history enabled", () => {
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined);

    adapter.commitCanvasRectangleSelection(["selected"], "toggle");

    expect(mocks.commitCanvasRectangleSelection).toHaveBeenCalledWith(["selected"], "toggle", true);
  });

  it.each([
    ["blank", false],
    ["blank", true],
    ["element", false],
    ["element", true]
  ] as const)("projects %s Canvas context with selection=%s", (kind, hasSelection) => {
    useCadUiStore.setState({ selectedElementIds: hasSelection ? ["selected"] : [] });
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined);
    const viewport = screen.getByTestId("drawing-canvas");

    adapter.publishCanvasContextMenu?.({ kind });

    expect(JSON.parse(viewport.getAttribute("data-vscode-context")!)).toEqual({
      webviewSection: kind,
      "nuinuiCAD.canvasHasSelection": hasSelection,
      "nuinuiCAD.canvasCanSelectInstance": false,
      "nuinuiCAD.canvasCanSelectBelongingRange": false,
      "nuinuiCAD.canvasHasRangeSelection": false,
      "nuinuiCAD.showCanvasPointNames": true,
      "nuinuiCAD.showCanvasGeometryNames": false,
      "nuinuiCAD.showCanvasPoints": true,
      "nuinuiCAD.showCanvasDirectionArrows": false,
      "nuinuiCAD.showCanvasFills": true,
      "nuinuiCAD.showCanvasDraggableTargets": false,
      "nuinuiCAD.canvasGridEnabled": true,
      "nuinuiCAD.canvasGridSnapEnabled": false,
      preventDefaultContextMenuItems: true
    });
  });

  it("projects current Canvas display state into initial and refreshed context data", () => {
    useCadUiStore.setState({
      showCanvasPointNames: false,
      showCanvasGeometryNames: true,
      showCanvasPoints: false,
      showCanvasDirectionArrows: true
    });
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined, vi.fn(), vi.fn(), {
      enabled: false,
      spacingMm: 10,
      majorEvery: 5,
      snapEnabled: true
    });
    const viewport = screen.getByTestId("drawing-canvas");
    const context = () => JSON.parse(viewport.getAttribute("data-vscode-context")!);

    expect(JSON.parse(adapter.canvasContextMenuData!)).toMatchObject({
      "nuinuiCAD.showCanvasPointNames": false,
      "nuinuiCAD.showCanvasGeometryNames": true,
      "nuinuiCAD.showCanvasPoints": false,
      "nuinuiCAD.showCanvasDirectionArrows": true,
      "nuinuiCAD.showCanvasFills": true,
      "nuinuiCAD.canvasGridEnabled": false,
      "nuinuiCAD.canvasGridSnapEnabled": true
    });

    useCadUiStore.setState({
      showCanvasPointNames: true,
      showCanvasGeometryNames: false,
      showCanvasPoints: true,
      showCanvasDirectionArrows: false
    });
    adapter.publishCanvasContextMenu?.({ kind: "blank" });
    expect(context()).toMatchObject({
      "nuinuiCAD.showCanvasPointNames": true,
      "nuinuiCAD.showCanvasGeometryNames": false,
      "nuinuiCAD.showCanvasPoints": true,
      "nuinuiCAD.showCanvasDirectionArrows": false,
      "nuinuiCAD.showCanvasFills": true,
      "nuinuiCAD.canvasGridEnabled": false,
      "nuinuiCAD.canvasGridSnapEnabled": true
    });
  });

  it("refreshes Canvas context from current selection across blank and element transitions", () => {
    useCadUiStore.setState({ selectedElementIds: [] });
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined);
    const viewport = screen.getByTestId("drawing-canvas");
    const context = () => JSON.parse(viewport.getAttribute("data-vscode-context")!);

    adapter.publishCanvasContextMenu?.({ kind: "blank" });
    expect(context()).toMatchObject({ webviewSection: "blank", "nuinuiCAD.canvasHasSelection": false });

    useCadUiStore.setState({ selectedElementIds: ["selected"] });
    adapter.publishCanvasContextMenu?.({ kind: "element" });
    expect(context()).toMatchObject({ webviewSection: "element", "nuinuiCAD.canvasHasSelection": true });

    useCadUiStore.setState({ selectedElementIds: [] });
    adapter.publishCanvasContextMenu?.({ kind: "blank" });
    expect(context()).toMatchObject({ webviewSection: "blank", "nuinuiCAD.canvasHasSelection": false });
  });

  it("publishes Select Instance only for the current primary materialized Module body", () => {
    const previousDocument = useCadDocumentStore.getState();
    const previousUi = useCadUiStore.getState();
    try {
      const compiled = compileMaterializedModuleDocument([
        "nui 1",
        "module M() {",
        "  point P = coordinate(x: 1, y: 2)",
        "}",
        "instance First = M()",
        "point Outside = coordinate(x: 3, y: 4)"
      ].join("\n"));
      expect(compiled.document).not.toBeNull();
      const owner = compiled.document!.elements.find((element) => element.name === "First")!;
      const body = compiled.document!.elements.find((element) =>
        element.name === "P" && element.parentGroupId === owner.id
      )!;
      const ordinary = compiled.document!.elements.find((element) => element.name === "Outside")!;
      useCadDocumentStore.setState({
        elements: compiled.document!.elements,
        doc: {
          ...previousDocument.doc,
          moduleMaterialization: compiled.moduleMaterialization
        }
      });
      useCadUiStore.setState({
        selectedElementId: body.id,
        selectedElementIds: [body.id, ordinary.id]
      });
      const { adapter } = renderCanvas(emptyEvaluationResult(compiled.document!.elements), undefined);
      const viewport = screen.getByTestId("drawing-canvas");

      adapter.publishCanvasContextMenu?.({ kind: "element" });
      expect(JSON.parse(viewport.getAttribute("data-vscode-context")!)).toMatchObject({
        webviewSection: "element",
        "nuinuiCAD.canvasCanSelectInstance": true
      });

      useCadUiStore.setState({ selectedElementId: ordinary.id });
      adapter.publishCanvasContextMenu?.({ kind: "element" });
      expect(JSON.parse(viewport.getAttribute("data-vscode-context")!)).toMatchObject({
        webviewSection: "element",
        "nuinuiCAD.canvasCanSelectInstance": false
      });

      adapter.publishCanvasContextMenu?.({ kind: "blank" });
      expect(JSON.parse(viewport.getAttribute("data-vscode-context")!)).toMatchObject({
        webviewSection: "blank",
        "nuinuiCAD.canvasCanSelectInstance": false
      });
    } finally {
      useCadDocumentStore.setState(previousDocument);
      useCadUiStore.setState(previousUi);
    }
  });

  it("projects only the exact blank-context pointer into VS Code context data", () => {
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined);
    const viewport = screen.getByTestId("drawing-canvas");

    adapter.publishCanvasContextMenu?.({ kind: "blank", pointer: { x: 12.5, y: -8 } });
    expect(JSON.parse(viewport.getAttribute("data-vscode-context")!)).toMatchObject({
      webviewSection: "blank",
      "nuinuiCAD.canvasPointerWorldX": 12.5,
      "nuinuiCAD.canvasPointerWorldY": -8
    });

    adapter.publishCanvasContextMenu?.({ kind: "element", pointer: { x: 1, y: 2 } });
    expect(JSON.parse(viewport.getAttribute("data-vscode-context")!)).not.toHaveProperty("nuinuiCAD.canvasPointerWorldX");
  });

  it("forwards the latest finite world pointer through the Canvas host boundary", () => {
    const postCanvasPointerPosition = vi.fn();
    const evaluation = emptyEvaluationResult(useCadDocumentStore.getState().elements);
    const { adapter } = renderCanvas(evaluation, undefined, vi.fn(), postCanvasPointerPosition);

    adapter.publishCanvasPointerPosition?.({ x: 25, y: -4 });
    expect(postCanvasPointerPosition).toHaveBeenCalledWith({ x: 25, y: -4 });
  });

  it("keeps preview mutations in the Webview and sends one canonical source after each commit", () => {
    act(() => useCadDocumentStore.getState().replaceDocument(sampleDocumentData(), null));
    mocks.dispatchCommand.mockReturnValue({ status: "applied" });
    const postCanonicalSourceText = vi.fn();
    const baseElements = useCadDocumentStore.getState().elements;
    const evaluation = emptyEvaluationResult(baseElements);
    const { adapter } = renderCanvas(evaluation, undefined, postCanonicalSourceText);
    const basePointAction = {
      elementId: baseElements[0]!.id,
      dx: 1,
      dy: 2,
      angleLocked: false,
      distanceLocked: false,
      commitMode: "preview" as const,
      baseElements
    };
    adapter.movePointElementByDelta(basePointAction);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
    expect(mocks.dispatchCommand).toHaveBeenCalledWith("movePointElementByDelta", basePointAction);
    expect(mocks.dispatchCommand.mock.calls[0]![1].baseElements).toBe(baseElements);

    const pointCommit = { ...basePointAction, commitMode: "commit" as const };
    adapter.movePointElementByDelta(pointCommit);
    expect(postCanonicalSourceText).toHaveBeenCalledTimes(1);
    expect(postCanonicalSourceText).toHaveBeenCalledWith(useCadDocumentStore.getState().sourceText);

    const bezierCommit = {
      elementId: baseElements[0]!.id,
      bezierHandleRole: "start" as const,
      dx: 1,
      dy: 2,
      angleLocked: true,
      distanceLocked: false,
      commitMode: "commit" as const,
      baseElements
    };
    adapter.moveBezierHandleByDelta(bezierCommit);
    expect(postCanonicalSourceText).toHaveBeenCalledTimes(2);
    expect(mocks.dispatchCommand).toHaveBeenCalledWith("moveBezierHandleByDelta", bezierCommit);
    expect(mocks.dispatchCommand.mock.calls[2]![1].baseElements).toBe(baseElements);
  });

  it.each(["A", "B", "C"] as const)("#1651 exact-Base drag control %s dispatches the root point", (testCase) => {
    const source = issue1651RootSourceFor(testCase);
    act(() => useCadDocumentStore.getState().replaceTextDocument(source, {
      currentFilePath: null,
      dirtySinceSave: false
    }));
    const state = useCadDocumentStore.getState();
    const rootPoint = state.elements.find(element => element.name === "A");
    expect(rootPoint).toBeDefined();
    if (!rootPoint) return;
    mocks.dispatchCommand.mockReturnValue({ status: "applied" });
    const postCanonicalSourceText = vi.fn();
    const evaluation = emptyEvaluationResult(state.elements);
    const { adapter } = renderCanvas(
      evaluation,
      makeEvaluationState(evaluation, state.compiledDocumentRevision, { status: "ready" }),
      postCanonicalSourceText
    );
    const baseElements = state.elements;
    const action = {
      elementId: rootPoint.id,
      dx: 4,
      dy: -3,
      angleLocked: false,
      distanceLocked: false,
      baseElements
    };

    let previewResult: unknown;
    let commitResult: unknown;
    act(() => {
      previewResult = adapter.movePointElementByDelta({ ...action, commitMode: "preview" });
      commitResult = adapter.movePointElementByDelta({ ...action, commitMode: "commit" });
    });
    expect(previewResult).toMatchObject({ status: "applied" });
    expect(mocks.dispatchCommand).toHaveBeenCalledWith("movePointElementByDelta", {
      ...action,
      commitMode: "preview"
    });
    expect(commitResult).toMatchObject({ status: "applied" });
    expect(mocks.dispatchCommand).toHaveBeenLastCalledWith("movePointElementByDelta", {
      ...action,
      commitMode: "commit"
    });
    expect(postCanonicalSourceText).toHaveBeenCalledWith(state.sourceText);
  });

  it.each([false, true])("#1651 exact-Base imported graph keeps root and imported edit ownership (geometry=%s)", async (withGeometry) => {
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(withGeometry);
    mocks.dispatchCommand.mockImplementation((commandId, commandContext) =>
      commandId === "movePointElementByDelta"
        ? movePointElementByDelta(commandContext)
        : undefined
    );
    act(() => useCadDocumentStore.getState().replaceTextDocument(fixture.source, {
      currentFilePath: null,
      dirtySinceSave: false
    }));
    const state = useCadDocumentStore.getState();
    const graphRootPoint = fixture.runtimePresentation.elements.find(element => element.name === "A");
    expect(graphRootPoint).toBeDefined();
    if (!graphRootPoint) return;
    const rootOwner = sourceOwnerForRuntimeElementId(fixture.compiled, graphRootPoint.id);
    expect(rootOwner?.kind).toBe("ordinary");
    expect(rootOwner?.sourceStatementIndex).toBe(fixture.compiled.statements.findIndex(statement =>
      statement.kind === "element" && statement.name === "A"
    ));
    const localRootPoint = state.currentCompiled.sourceElementsByStatementIndex.get(rootOwner!.sourceStatementIndex);
    expect(localRootPoint?.name).toBe("A");
    expect(localRootPoint?.id).not.toBe(graphRootPoint.id);

    const importedPoint = fixture.runtimePresentation.elements.find(element => element.name === "Imported");
    if (withGeometry) {
      expect(importedPoint).toBeDefined();
      if (!importedPoint) return;
      expect(sourceOwnerForRuntimeElementId(fixture.compiled, importedPoint.id)).toMatchObject({
        kind: "moduleBody",
        sourceDocumentId: expect.anything()
      });
    } else {
      expect(importedPoint).toBeUndefined();
    }

    const evaluation = emptyEvaluationResult(fixture.runtimePresentation.elements);
    const postCanonicalSourceText = vi.fn();
    render(
      <VSCodeDrawingCanvas
        evaluation={evaluation}
        evaluationState={makeEvaluationState(evaluation, fixture.runtimePresentation.graphRevision, { status: "ready" })}
        canvasFocusRef={createRef()}
        postCanonicalSourceText={postCanonicalSourceText}
        currentReferencePickAuthorityFor={() => ({ documentVersion: 7, normalizedSource: fixture.source })}
        multiDocumentRuntimePresentation={fixture.runtimePresentation}
      />
    );
    const adapter = mocks.hostAdapter;
    if (!adapter) throw new Error("Canvas host adapter was not captured");
    expect(adapter.runtimeElementIds).not.toContain(graphRootPoint.id);
    const baseElements = fixture.runtimePresentation.elements;
    const rootAction = {
      elementId: graphRootPoint.id,
      dx: 4,
      dy: -3,
      angleLocked: false,
      distanceLocked: false,
      baseElements,
      baseEvaluation: evaluation
    };

    let rootPreviewResult: unknown;
    let rootCommitResult: unknown;
    let importedCommitResult: unknown;
    act(() => {
      rootPreviewResult = adapter.movePointElementByDelta({ ...rootAction, commitMode: "preview" });
      rootCommitResult = adapter.movePointElementByDelta({ ...rootAction, commitMode: "commit" });
      if (importedPoint) {
        expect(adapter.runtimeElementIds).toContain(importedPoint.id);
        importedCommitResult = adapter.movePointElementByDelta({
          ...rootAction,
          elementId: importedPoint.id,
          commitMode: "commit"
        });
      }
    });
    expect(rootPreviewResult).toMatchObject({ status: "applied" });
    expect(rootCommitResult).toMatchObject({ status: "applied" });
    if (importedPoint) expect(importedCommitResult).toBe(false);
    expect(mocks.dispatchCommand).toHaveBeenCalledTimes(2);
    expect(mocks.dispatchCommand).toHaveBeenNthCalledWith(1, "movePointElementByDelta", expect.objectContaining({
      ...rootAction,
      commitMode: "preview",
      commitCanvasSourceElements: expect.any(Function)
    }));
    expect(mocks.dispatchCommand).toHaveBeenNthCalledWith(2, "movePointElementByDelta", expect.objectContaining({
      ...rootAction,
      commitMode: "commit",
      commitCanvasSourceElements: expect.any(Function)
    }));
    const after = useCadDocumentStore.getState();
    expect(after.sourceText).toBe(fixture.source.replace(
      "point A = coordinate(x: 0, y: 0)",
      "point A = coordinate(x: 4, y: -3)"
    ));
    expect(after.sourceUpdate.kind).toBe("model-patch");
    expect(after.currentCompiled.document).toBeNull();
    expect(postCanonicalSourceText).toHaveBeenCalledWith(after.sourceText, expect.any(Number), {
      rootDocumentId: fixture.runtimePresentation.rootDocumentId,
      graphRevision: fixture.runtimePresentation.graphRevision
    });
  });

  it("#1651 keeps last-good geometry read-only when the current imported graph is unavailable", () => {
    const source = [
      "nui 1",
      "import \"./module_test_lib.nui\" as lib",
      "instance S = lib::Sample()"
    ].join("\n");
    act(() => {
      useCadDocumentStore.getState().replaceTextDocument("nui 1\npoint Existing = coordinate(x: 0, y: 0)", {
        currentFilePath: null,
        dirtySinceSave: false
      });
      useCadDocumentStore.getState().commitText(source, "editor");
    });
    const state = useCadDocumentStore.getState();
    expect(state.currentCompiled.document).toBeNull();
    expect(state.docText).not.toBe(source);
    const evaluation = emptyEvaluationResult(state.elements);
    const { adapter } = renderCanvas(evaluation, undefined);
    const target = state.elements[0];
    if (!target) throw new Error("missing last-good geometry fixture");
    expect(adapter.runtimeElementIds).toContain(target.id);

    const result = adapter.movePointElementByDelta({
      elementId: target.id,
      dx: 1,
      dy: 2,
      angleLocked: false,
      distanceLocked: false,
      commitMode: "commit",
      baseElements: state.elements,
      baseEvaluation: evaluation
    });
    expect(result).toBe(false);
    expect(mocks.dispatchCommand).not.toHaveBeenCalled();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
  });

  it("#1651 rejects an authoritative Source patch after the store revision changes", () => {
    const source = [
      "nui 1",
      "import \"./module_test_lib.nui\" as lib",
      "instance S = lib::Sample()",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    act(() => useCadDocumentStore.getState().replaceTextDocument(source, {
      currentFilePath: null,
      dirtySinceSave: false
    }));
    const before = useCadDocumentStore.getState();
    const expected = { sourceText: before.sourceText, sourceRevision: before.sourceRevision };
    const newerSource = `${source}\n// newer Source revision`;
    act(() => useCadDocumentStore.getState().commitText(newerSource, "editor"));

    const result = useCadDocumentStore.getState().commitAuthoritativeSourceSplices(expected, [{
      startLine: 4,
      endLine: 4,
      replacementLines: ["point A = coordinate(x: 5, y: 0)"]
    }]);
    expect(result).toEqual({ status: "rejected", reason: "invalid-change" });
    expect(useCadDocumentStore.getState().sourceText).toBe(newerSource);
  });

  it("#1651 reports the source-owner reason for an unsafe Module instance edit", async () => {
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(false);
    act(() => useCadDocumentStore.getState().replaceTextDocument(fixture.source, {
      currentFilePath: null,
      dirtySinceSave: false
    }));
    const rootPoint = fixture.runtimePresentation.elements.find((element) => element.name === "A");
    const instance = fixture.runtimePresentation.elements.find((element) => element.name === "S");
    if (rootPoint?.type !== "freePoint" || instance?.type !== "moduleInstance") {
      throw new Error("Expected graph root point A and Module instance S");
    }
    mocks.dispatchCommand.mockImplementation((commandId, commandContext) => {
      if (commandId !== "movePointElementByDelta") return undefined;
      const changedElements = commandContext.baseElements.map((element: CadElement) =>
        element.id === instance.id
          ? { ...element, visible: false, activity: "hidden" as const }
          : element
      );
      return commandContext.commitCanvasSourceElements?.(changedElements);
    });
    const evaluation = emptyEvaluationResult(fixture.runtimePresentation.elements);
    render(
      <VSCodeDrawingCanvas
        evaluation={evaluation}
        evaluationState={makeEvaluationState(evaluation, fixture.runtimePresentation.graphRevision, { status: "ready" })}
        canvasFocusRef={createRef<HTMLDivElement>()}
        postCanonicalSourceText={vi.fn()}
        currentReferencePickAuthorityFor={() => null}
        multiDocumentRuntimePresentation={fixture.runtimePresentation}
      />
    );
    const adapter = mocks.hostAdapter;
    if (!adapter) throw new Error("Canvas host adapter was not captured");

    let result: unknown;
    act(() => {
      result = adapter.movePointElementByDelta({
        elementId: rootPoint.id,
        dx: 4,
        dy: 0,
        angleLocked: false,
        distanceLocked: false,
        commitMode: "commit",
        baseElements: fixture.runtimePresentation.elements,
        baseEvaluation: evaluation
      });
    });

    expect(result).toMatchObject({
      status: "rejected",
      reason: "invalid-change",
      feedbackMessage: "要素 S のsource ownerを解決できません。"
    });
    expect(useCadUiStore.getState().commandErrorMessage).toBe("要素 S のsource ownerを解決できません。");
    expect(useCadDocumentStore.getState().sourceText).toBe(fixture.source);
  });

  it("coalesces preview actions until the current evaluation settles", async () => {
    act(() => useCadDocumentStore.getState().replaceDocument(sampleDocumentData(), null));
    mocks.dispatchCommand.mockReturnValue({ status: "applied" });
    const baseElements = useCadDocumentStore.getState().elements;
    const evaluation = emptyEvaluationResult(baseElements);
    const evaluating = makeEvaluationState(evaluation, 1);
    const { view, adapter } = renderCanvas(evaluation, evaluating);
    const first = {
      elementId: baseElements[0]!.id,
      dx: 1,
      dy: 0,
      angleLocked: false,
      distanceLocked: false,
      commitMode: "preview" as const,
      baseElements
    };
    const intermediate = { ...first, dx: 2 };
    const latest = { ...first, dx: 3 };

    adapter.movePointElementByDelta(first);
    adapter.movePointElementByDelta(intermediate);
    adapter.movePointElementByDelta(latest);
    expect(mocks.dispatchCommand).toHaveBeenCalledTimes(1);

    await act(async () => {
      view.rerender(
        <VSCodeDrawingCanvas
          evaluation={evaluation}
          evaluationState={makeEvaluationState(evaluation, 2, { status: "ready" })}
          canvasFocusRef={createRef()}
          postCanonicalSourceText={vi.fn()}
          currentReferencePickAuthorityFor={() => null}
        />
      );
      await Promise.resolve();
    });

    expect(mocks.dispatchCommand).toHaveBeenCalledTimes(2);
    expect(mocks.dispatchCommand).toHaveBeenLastCalledWith("movePointElementByDelta", latest);
    expect(mocks.dispatchCommand).not.toHaveBeenCalledWith("movePointElementByDelta", intermediate);
  });

  it("does not flush for stale evaluation and flushes the latest action after current settlement", async () => {
    act(() => useCadDocumentStore.getState().replaceDocument(sampleDocumentData(), null));
    mocks.dispatchCommand.mockReturnValue({ status: "applied" });
    const baseElements = useCadDocumentStore.getState().elements;
    const evaluation = emptyEvaluationResult(baseElements);
    const { view, adapter } = renderCanvas(evaluation, makeEvaluationState(evaluation, 1));
    const first = {
      elementId: baseElements[0]!.id,
      dx: 1,
      dy: 0,
      angleLocked: false,
      distanceLocked: false,
      commitMode: "preview" as const,
      baseElements
    };
    const latest = { ...first, dx: 4 };
    adapter.movePointElementByDelta(first);
    adapter.movePointElementByDelta(latest);

    await act(async () => {
      view.rerender(
        <VSCodeDrawingCanvas
          evaluation={evaluation}
          evaluationState={makeEvaluationState(evaluation, 2, { status: "ready", isStale: true })}
          canvasFocusRef={createRef()}
          postCanonicalSourceText={vi.fn()}
          currentReferencePickAuthorityFor={() => null}
        />
      );
      await Promise.resolve();
    });
    expect(mocks.dispatchCommand).toHaveBeenCalledTimes(1);

    await act(async () => {
      view.rerender(
        <VSCodeDrawingCanvas
          evaluation={evaluation}
          evaluationState={makeEvaluationState(evaluation, 3, { status: "failed" })}
          canvasFocusRef={createRef()}
          postCanonicalSourceText={vi.fn()}
          currentReferencePickAuthorityFor={() => null}
        />
      );
      await Promise.resolve();
    });
    expect(mocks.dispatchCommand).toHaveBeenCalledTimes(2);
    expect(mocks.dispatchCommand).toHaveBeenLastCalledWith("movePointElementByDelta", latest);
  });

  it("bypasses the scheduler for canonical commits and drops pending preview", async () => {
    act(() => useCadDocumentStore.getState().replaceDocument(sampleDocumentData(), null));
    mocks.dispatchCommand.mockReturnValue({ status: "applied" });
    const baseElements = useCadDocumentStore.getState().elements;
    const evaluation = emptyEvaluationResult(baseElements);
    const postCanonicalSourceText = vi.fn();
    const { view, adapter } = renderCanvas(
      evaluation,
      makeEvaluationState(evaluation, 1),
      postCanonicalSourceText
    );
    const first = {
      elementId: baseElements[0]!.id,
      dx: 1,
      dy: 0,
      angleLocked: false,
      distanceLocked: false,
      commitMode: "preview" as const,
      baseElements
    };
    const pending = { ...first, dx: 2 };
    const commit = { ...first, dx: 3, commitMode: "commit" as const };
    adapter.movePointElementByDelta(first);
    adapter.movePointElementByDelta(pending);
    adapter.movePointElementByDelta(commit);
    expect(mocks.dispatchCommand).toHaveBeenCalledTimes(2);
    expect(mocks.dispatchCommand).toHaveBeenLastCalledWith("movePointElementByDelta", commit);
    expect(postCanonicalSourceText).toHaveBeenCalledTimes(1);

    await act(async () => {
      view.rerender(
        <VSCodeDrawingCanvas
          evaluation={evaluation}
          evaluationState={makeEvaluationState(evaluation, 2, { status: "ready" })}
          canvasFocusRef={createRef()}
          postCanonicalSourceText={postCanonicalSourceText}
          currentReferencePickAuthorityFor={() => null}
        />
      );
      await Promise.resolve();
    });
    expect(mocks.dispatchCommand).toHaveBeenCalledTimes(2);
    expect(mocks.dispatchCommand).not.toHaveBeenCalledWith("movePointElementByDelta", pending);
  });

  it("does not hand off source text for a rejected canonical commit", () => {
    act(() => useCadDocumentStore.getState().replaceDocument(sampleDocumentData(), null));
    mocks.dispatchCommand
      .mockReturnValueOnce({ status: "applied" })
      .mockReturnValueOnce({ status: "rejected" });
    const baseElements = useCadDocumentStore.getState().elements;
    const evaluation = emptyEvaluationResult(baseElements);
    const postCanonicalSourceText = vi.fn();
    const { adapter } = renderCanvas(evaluation, undefined, postCanonicalSourceText);
    const preview = {
      elementId: baseElements[0]!.id,
      dx: 1,
      dy: 0,
      angleLocked: false,
      distanceLocked: false,
      commitMode: "preview" as const,
      baseElements
    };
    adapter.movePointElementByDelta(preview);
    adapter.movePointElementByDelta({ ...preview, commitMode: "commit" });
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
  });
});

const importedCanvasCases = (["A", "B", "C", "D", "E", "F"] as const).flatMap(relation =>
  (relation === "B" || relation === "E" ? [false, true] : [false]).map(empty => ({ relation, empty })));
it.each(importedCanvasCases)("#1623 $relation empty=$empty starts target and refuses legacy Browse after a fresh Canvas mount", async ({ relation, empty }) => {
  const { importedPickFixture } = await import("./importedReferencePickFixture");
  const { projectVscodeMultiDocumentCanvasRuntime, canvasRuntimePresentationFor } = await import("./multiDocumentRuntimeTransport");
  const { projectReferencePickGraphSnapshot } = await import("./referencePickGraphSnapshot");
  const { evaluateElements } = await import("../geometry/evaluate");
  const { buildEvaluationOptions } = await import("../geometry/productionEvaluationContext");
  const f = await importedPickFixture(relation, empty);
  const runtime = projectVscodeMultiDocumentCanvasRuntime({ ...f, graphRevision: 41 });
  const presentation = runtime ? canvasRuntimePresentationFor(JSON.parse(JSON.stringify(runtime))) : null;
  act(() => useCadDocumentStore.getState().replaceTextDocument(f.source.normalizedSource, { currentFilePath: null, dirtySinceSave: false }));
  const state = useCadDocumentStore.getState();
  expect(state.currentCompiled.document === null).toBe(relation === "C" || relation === "F");
  const evaluation = runtime ? f.evaluation : evaluateElements(state.doc.document.elements,
    buildEvaluationOptions({ compiledDocument: state.doc, evaluationLimitIndex: undefined }));
  const api = { postMessage: vi.fn() };
  vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
  const props = {
    evaluation, evaluationState: makeEvaluationState(evaluation, runtime ? 41 : state.compiledDocumentRevision, { status: "ready" }),
    multiDocumentRuntimePresentation: presentation, canvasFocusRef: createRef<HTMLDivElement>(), postCanonicalSourceText: vi.fn(),
    currentReferencePickAuthorityFor: () => ({ documentVersion: 7, normalizedSource: f.source.normalizedSource })
  };
  for (let mount = 0; mount < 2; mount++) {
    const view = render(<VSCodeDrawingCanvas {...props} />);
    for (const [index, mode] of ["target-bound", "browse"].entries()) {
      const request = { ...f.request, requestId: index + 1, mode: mode as "target-bound" | "browse",
        ...(mode === "browse" ? { targetProof: null, normalizedSourceOffset: f.source.normalizedSource.length } : {}) };
      const graphSnapshot = runtime ? projectReferencePickGraphSnapshot({ request, evaluation: f.evaluation,
        semantic: { sourceDocumentUri: request.documentUri, rootDocumentId: request.documentUri, documentVersion: 7, graphRevision: 41,
          sourceRevision: 12, sourceText: f.source.normalizedSource, compiled: f.compiled } })! : undefined;
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: JSON.parse(JSON.stringify({ ...request, graphSnapshot })) })));
      const result = api.postMessage.mock.calls.map(([m]) => m).filter(m => m.type === "referencePickResult").at(-1);
      if (mode === "browse") { expect(result).toMatchObject({ status: "rejected" }); continue; }
      expect(result).toMatchObject({ status: "started", sessionMode: mode });
      expect(result?.status === "started" ? result.candidateReferences : []).toContainEqual({ base: "A" });
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: {
        type: "referencePickCancelRequest", requestId: request.requestId, documentUri: request.documentUri, documentVersion: request.documentVersion
      } })));
    }
    expect((presentation?.elements ?? state.doc.document.elements).map(e => e.name)).toEqual(expect.arrayContaining(["A", "B"]));
    view.unmount();
  }
});

it("#1621 keeps graph Pick visuals aligned with live Layer toggles", async () => {
  const { importedPickFixture } = await import("./importedReferencePickFixture");
  const { projectVscodeMultiDocumentCanvasRuntime, canvasRuntimePresentationFor } = await import("./multiDocumentRuntimeTransport");
  const { projectReferencePickGraphSnapshot } = await import("./referencePickGraphSnapshot");
  const { DEFAULT_SOURCE_LAYER_ID } = await import("@nuinuicad/nui-language");
  const fixture = await importedPickFixture("C");
  const runtime = projectVscodeMultiDocumentCanvasRuntime({ ...fixture, graphRevision: 41 });
  if (!runtime) throw new Error("graph runtime was not projected");
  const presentation = canvasRuntimePresentationFor(JSON.parse(JSON.stringify(runtime)));
  act(() => useCadDocumentStore.getState().replaceTextDocument(fixture.source.normalizedSource, { currentFilePath: null, dirtySinceSave: false }));
  act(() => useCadUiStore.setState({ hiddenCanvasLayerIds: new Set([DEFAULT_SOURCE_LAYER_ID]) }));
  const evaluation = fixture.evaluation;
  const api = { postMessage: vi.fn() };
  vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
  const props = {
    evaluation,
    evaluationState: makeEvaluationState(evaluation, 41, { status: "ready" }),
    multiDocumentRuntimePresentation: presentation,
    canvasFocusRef: createRef<HTMLDivElement>(),
    postCanonicalSourceText: vi.fn(),
    currentReferencePickAuthorityFor: () => ({ documentVersion: 7, normalizedSource: fixture.source.normalizedSource })
  };
  const view = render(<VSCodeDrawingCanvas {...props} />);
  const request = { ...fixture.request, requestId: 61 };
  const graphSnapshot = projectReferencePickGraphSnapshot({ request, evaluation: fixture.evaluation,
    semantic: { sourceDocumentUri: request.documentUri, rootDocumentId: request.documentUri, documentVersion: 7,
      graphRevision: 41, sourceRevision: fixture.source.sourceRevision, sourceText: fixture.source.normalizedSource,
      compiled: fixture.compiled } })!;
  await act(async () => window.dispatchEvent(new MessageEvent("message", {
    data: JSON.parse(JSON.stringify({ ...request, graphSnapshot }))
  })));
  expect(api.postMessage.mock.calls.map(([message]) => message).filter(message => message.type === "referencePickResult").at(-1))
    .toMatchObject({ status: "started" });

  const hiddenOverlay = mocks.hostAdapter?.renderHostDrawingOverlay?.(
    { width: 640, height: 480 },
    { canvasModeChromeHeight: 56 }
  );
  if (!hiddenOverlay) throw new Error("Pick overlay was not rendered");
  expect((hiddenOverlay as ReactElement<{ visibleTopInset?: number }>).props.visibleTopInset).toBe(56);
  const hiddenView = render(<div>{hiddenOverlay}</div>);
  expect(hiddenView.container.querySelectorAll("[data-reference-pick-visuals] circle")).toHaveLength(0);
  hiddenView.unmount();

  act(() => useCadUiStore.getState().toggleCanvasLayerVisibility(DEFAULT_SOURCE_LAYER_ID));
  const visibleOverlay = mocks.hostAdapter?.renderHostDrawingOverlay?.(
    { width: 640, height: 480 },
    { canvasModeChromeHeight: 56 }
  );
  if (!visibleOverlay) throw new Error("Pick overlay was not rendered after showing the Layer");
  const visibleView = render(<div>{visibleOverlay}</div>);
  expect(visibleView.container.querySelectorAll("[data-reference-pick-visuals] circle").length).toBeGreaterThan(0);
  visibleView.unmount();
  view.unmount();
});

it("#1601 renders temporary Pick candidates using their own membership and the live Canvas toggles", async () => {
  const { queryDslReferencePickTarget } = await import("@nuinuicad/nui-language");
  const { worldToScreen } = await import("../geometry/viewport");
  const { referencePickTargetProofFor } = await import("./referencePickProtocol");
  const prior = [
    "nui 1", "layer draft", "layer finish",
    "point Finish in finish = coordinate(x: 600, y: 0)",
    "line Base = segment(start: (0, 0), end: (100, 0))"
  ].join("\n");
  const incomplete = prior + "\npoint Draft in draft = coordinate(x: 2400, y: 0)\nextract E(source: Base, parts: [part: start..])";
  const uri = "file:///temporary-layer-pick.nui";
  const api = { postMessage: vi.fn() };
  vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
  act(() => useCadDocumentStore.getState().replaceTextDocument(prior, { currentFilePath: null, dirtySinceSave: false }));
  const good = useCadDocumentStore.getState();
  const evaluation = evaluateElements(good.doc.document.elements, buildEvaluationOptions({
    compiledDocument: good.doc, evaluationLimitIndex: undefined
  }));
  const evaluateReferencePickCandidate = vi.fn(async (compiled: LastGoodDslDocument) => evaluateElements(
    compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
  ));
  const postCanonicalSourceText = vi.fn();
  const handle = createRef<VSCodeDrawingCanvasHandle>();
  const size = { width: 640, height: 480 };
  mocks.dispatchCommand.mockImplementation((command, context) => {
    if (command === "fitDrawing") viewModeCommandDefinitions.fitDrawing.run(context);
  });
  const initialViewport = { zoom: 1, panX: 0, panY: 0 };
  act(() => useCadUiStore.setState({ showCanvasPoints: false }));
  const fit = () => {
    act(() => {
      useCadUiStore.getState().setCanvasViewport(initialViewport);
      handle.current?.fitDrawing();
    });
    const viewport = useCadUiStore.getState().canvasViewport;
    expect(viewport).not.toEqual(initialViewport);
    expect(useCadUiStore.getState().showCanvasPoints).toBe(false);
    return (x: number) => worldToScreen({ x, y: 0 }, size, viewport).x;
  };
  const props = {
    evaluation, canvasFocusRef: createRef<HTMLDivElement>(), postCanonicalSourceText, evaluateReferencePickCandidate,
    currentReferencePickAuthorityFor: (version: number) => version === 2 ? { documentVersion: 2, normalizedSource: incomplete } : null
  };
  const view = render(<VSCodeDrawingCanvas ref={handle} {...props} documentVersion={1}
    evaluationState={makeEvaluationState(evaluation, good.compiledDocumentRevision, { status: "ready" })} />);
  if (!props.canvasFocusRef.current) throw new Error("missing Canvas focus viewport");
  vi.spyOn(props.canvasFocusRef.current, "getBoundingClientRect").mockReturnValue(domRect(0, 0, size.width, size.height));
  const normalFitX = fit();
  expect(normalFitX(100)).toBeLessThan(size.width);
  expect(normalFitX(600)).toBeGreaterThan(size.width); // normal Fit still excludes points
  const draftLayer = (await import("../model/canvasLayerPresentation")).canvasLayerVisibilityKeyForName("draft");
  act(() => useCadDocumentStore.getState().commitText(incomplete, "editor", { cursorLineAtBurstStart: null }));
  const current = useCadDocumentStore.getState();
  expect(current.diagnostics).toContainEqual(expect.objectContaining({ severity: "error" }));
  view.rerender(<VSCodeDrawingCanvas ref={handle} {...props} documentVersion={2}
    evaluationState={makeEvaluationState(evaluation, current.compiledDocumentRevision)} />);
  const compiled = current.currentCompiled;
  const source = { normalizedSource: incomplete, sourceRevision: compiled.spans.sourceMap.sourceRevision };
  const offset = incomplete.indexOf("start..]") + "start..".length;
  const target = queryDslReferencePickTarget({ source, position: offset,
    semantic: { sourceText: incomplete, sourceRevision: source.sourceRevision, compiled } });
  if (!target) throw new Error("missing extract Pick target");
  await act(async () => window.dispatchEvent(new MessageEvent("message", { data: {
    type: "referencePickStartRequest", requestId: 1601, documentVersion: 2, documentUri: uri, normalizedSourceOffset: offset,
    targetProof: referencePickTargetProofFor(incomplete, target)
  } })));
  expect(evaluateReferencePickCandidate).toHaveBeenCalledTimes(1);
  expect(api.postMessage.mock.calls.map(([m]) => m).find(m => m.type === "referencePickResult")).toMatchObject({
    status: "started", snapshot: { origin: "temporary-extract" }
  });
  const overlay = () => {
    const rendered = mocks.hostAdapter?.renderHostDrawingOverlay?.({ width: 640, height: 480 });
    if (!rendered) throw new Error("missing temporary Pick overlay");
    return rendered as ReactElement<ComponentProps<typeof import("./VSCodeReferencePickOverlay").VSCodeReferencePickOverlay>>;
  };
  const names = () => {
    const { elements, canvasLayerPresentation: presentation } = overlay().props;
    expect(presentation).toBeDefined();
    const visible = canvasLayerVisibleElementIds(new Set(elements.map(e => e.id)), presentation);
    return elements.filter(e => visible.has(e.id)).map(e => e.name);
  };
  expect(names()).toEqual(expect.arrayContaining(["Draft", "Finish"]));
  const surface = render(<div>{overlay()}</div>);
  const pointCount = surface.container.querySelectorAll("[data-reference-pick-visuals] circle").length;
  expect(pointCount).toBeGreaterThanOrEqual(2);

  act(() => useCadUiStore.getState().toggleCanvasLayerVisibility(draftLayer));
  const hiddenFitX = fit();
  expect(hiddenFitX(600)).toBeLessThan(size.width);
  expect(hiddenFitX(600)).toBeGreaterThan(0);
  expect(hiddenFitX(2400)).toBeGreaterThan(size.width); // hidden draft cannot stretch Fit
  expect(names()).not.toContain("Draft");
  expect(names()).toContain("Finish");
  surface.rerender(<div>{overlay()}</div>);
  expect(surface.container.querySelectorAll("[data-reference-pick-visuals] circle")).toHaveLength(pointCount - 1);

  act(() => useCadUiStore.getState().toggleCanvasLayerVisibility(draftLayer));
  const shownFitX = fit();
  expect(shownFitX(2400)).toBeLessThan(size.width);
  expect(shownFitX(2400)).toBeGreaterThan(0);
  expect(shownFitX(600)).toBeGreaterThan(0);
  expect(shownFitX(600)).toBeLessThan(size.width);
  expect(names()).toContain("Draft");
  surface.rerender(<div>{overlay()}</div>);
  expect(surface.container.querySelectorAll("[data-reference-pick-visuals] circle")).toHaveLength(pointCount);
  expect(evaluateReferencePickCandidate).toHaveBeenCalledTimes(1);
  expect(postCanonicalSourceText).not.toHaveBeenCalled();
  expect(useCadDocumentStore.getState().sourceText).toBe(incomplete);
  surface.unmount();
  view.unmount();
});

describe("Canvas drag frame continuity", () => {
  const dragSource = [
    "nui 1",
    "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 100, y: 0)",
    "line Walk = segment(start: A, end: B)",
    "curve Bend = bezier(start: A, startAngle: 0, startLength: 25, end: B, endAngle: 0, endLength: 20)"
  ].join("\n");

  const preparePointerCapture = (viewport: HTMLDivElement) => {
    viewport.setPointerCapture = vi.fn();
    viewport.hasPointerCapture = vi.fn(() => true);
    viewport.releasePointerCapture = vi.fn();
    return viewport;
  };

  const useRealCanvas = (observeResize?: (resize: () => void) => void) => {
    mocks.renderRealCanvas = true;
    mocks.dispatchCommand.mockImplementation((command, context) => {
      if (command === "movePointElementByDelta") return movePointElementByDelta(context);
      if (command === "moveBezierHandleByDelta") return moveBezierHandleByDelta(context);
    });
    const fillText = vi.fn<(text: string, x: number, y: number) => void>();
    const drawingContext = {
      arc: vi.fn(),
      bezierCurveTo: vi.fn(),
      beginPath: vi.fn(),
      clearRect: vi.fn(() => fillText.mockClear()),
      fillText,
      fill: vi.fn(),
      fillRect: vi.fn(),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      setLineDash: vi.fn(),
      setTransform: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      strokeText: vi.fn(),
      stroke: vi.fn()
    };
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(domRect(0, 0, 500, 400));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      drawingContext as unknown as CanvasRenderingContext2D
    );
    vi.stubGlobal("ResizeObserver", class {
      constructor(private readonly update: () => void) {}
      observe(element: Element) {
        if (element.classList.contains("canvas-viewport")) observeResize?.(this.update);
      }
      disconnect() {}
    });
    return drawingContext;
  };

  // Keep the drag oracle independent of the marker. A point must still be hit
  // when a missing proof hides its ring, including for currently fixed types.
  const pointDragCases = [
    ["coordinate(x: 40, y: 30)", true],
    ["offset(from: A, dx: 40, dy: 30)", true],
    ["polar(from: A, angle: 0, distance: 40)", true],
    ["polar(from: A, angle: K, distance: 40)", true],
    ["polar(from: A, angle: 0, distance: K)", true],
    ["polar(from: A, angle: K, distance: K)", false],
    // Relative stations require a native receipt; this isolated component has
    // no native host. Registered #2771 cases prove both real commits separately.
    ["between(start: A, end: B, ratio: 0.4)", false],
    ["between(start: A, end: B, distance: 40)", false],
    ["tangentOffset(line: L, base: A, angle: 90, distance: 40)", true],
    ["from(source: chosen)", false],
    ["onLine(from: L#start, distance: 40)", false],
    ["onLine(from: L#end, ratio: 0.4)", false],
    ["intersection(line1: L, line2: V, index: 0, extensions: false)", false],
    ["bezierExtremePoint(source: C, direction: 90)", false],
    ["bezierBulgePoint(source: C)", false]
  ] as const;

  it("covers every registered point construction with a Canvas drag case", async () => {
    const { constructionCandidatesFor } = await import("@nuinuicad/nui-language");
    expect(new Set(pointDragCases.map(([call]) => call.split("(")[0]))).toEqual(
      new Set(constructionCandidatesFor("point").map(spec => spec.construction))
    );
  });

  it.each(pointDragCases)("matches the draggable ring to ordinary Source edits for %s", async (call, movable) => {
    useRealCanvas();
    const { worldToScreen } = await import("../components/canvasViewport");
    const source = [
      "nui 1", "const K: number = 30",
      "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 100, y: 0)",
      ...(call.startsWith("from(") ? ["const chosen: point = A + (40, 30)"] : []),
      "line L = segment(start: A, end: B)", "line V = segment(start: (40, -30), end: (40, 30))",
      "curve C = bezier(start: A, end: B, startAngle: 90, startLength: 40, endAngle: -90, endLength: 40)",
      "point P = " + call
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const canvasViewport = { zoom: 2, panX: 0, panY: 0 };
    useCadUiStore.setState({ showCanvasPoints: true, showCanvasDraggableTargets: true, canvasViewport });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements, buildEvaluationOptions({
      compiledDocument: state.doc, evaluationLimitIndex: undefined
    }));
    const target = state.elements.find(element => element.name === "P")!;
    const point = evaluation.computedGeometry.get(target.id);
    if (point?.kind !== "point") throw new Error("Missing evaluated point P");
    const canvasFocusRef = createRef<HTMLDivElement>();
    const post = vi.fn();
    render(<VSCodeDrawingCanvas evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, state.compiledDocumentRevision, { status: "ready" })}
      canvasFocusRef={canvasFocusRef} postCanonicalSourceText={post} currentReferencePickAuthorityFor={() => null} />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    const { x, y } = worldToScreen(point, { width: 500, height: 400 }, canvasViewport);
    const ring = viewport.querySelector(`circle.overlay-draggable-target-ring[data-draggable-point="${target.id}"]`);
    if (ring) {
      expect(Number(ring.getAttribute("cx"))).toBeCloseTo(x);
      expect(Number(ring.getAttribute("cy"))).toBeCloseTo(y);
      expect(Number(ring.getAttribute("r"))).toBeGreaterThan(0);
    }
    act(() => useCadUiStore.getState().setShowCanvasDraggableTargets(false));
    const start = { button: 0, buttons: 1, clientX: x, clientY: y, pointerId: 2 };
    const end = { ...start, clientX: x + 10, clientY: y - 10 };
    fireEvent.pointerDown(viewport, start);
    fireEvent.pointerMove(viewport, end);
    fireEvent.pointerUp(viewport, { ...end, buttons: 0 });
    const after = useCadDocumentStore.getState().sourceText;
    expect(Boolean(ring)).toBe(after !== source);
    expect(post).toHaveBeenCalledTimes(movable ? 1 : 0);
    if (movable) {
      expect(after).not.toBe(source);
      expect(after.startsWith(source.slice(0, source.indexOf("point P = ")) + "point P = ")).toBe(true);
    } else expect(after).toBe(source);
  });

  it.each(["root", "Example Group", "Fill off", "hidden", "transparent", "stroke", "old draw", "overlap", "overlap Fill off", "selected Fill off", "selected old draw", "stroke Fill off", "redraw unchanged", "mixed Fill off", "mixed zoom", "surviving active stroke"] as const)(
    "#2763 offers only the painted current figure for whole-reference Pick (%s)", async scenario => {
      const drawing = useRealCanvas();
      const { queryDslReferencePickTarget } = await import("@nuinuicad/nui-language");
      const { referencePickTargetProofFor } = await import("./referencePickProtocol");
      const { worldToScreen } = await import("../components/canvasViewport");
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        return this.classList.contains("canvas-viewport") ? domRect(33, 21, 500, 400) : domRect(0, 0, 0, 0);
      });
      class TestPath {
        points: Array<[number, number]> = [];
        moveTo(x: number, y: number) { this.points.push([x, y]); }
        lineTo(x: number, y: number) { this.points.push([x, y]); }
      }
      const interior = vi.fn((path: TestPath, x: number, y: number, rule: string) => {
        expect(rule).toBe("nonzero");
        const xs = path.points.map(point => point[0]), ys = path.points.map(point => point[1]);
        return x > Math.min(...xs) && x < Math.max(...xs) && y > Math.min(...ys) && y < Math.max(...ys);
      });
      Object.assign(drawing, { isPointInPath: interior, globalAlpha: 1 });
      vi.stubGlobal("Path2D", TestPath);
      const group = scenario === "Example Group";
      const mixed = scenario === "mixed Fill off" || scenario === "mixed zoom" || scenario === "surviving active stroke";
      const source = [
        "nui 1", "style Paint {", "  fill: #123456,",
        ...(scenario === "transparent" ? ["  fillOpacity: 0,"] : []), "}",
        ...(group ? ["example {", "  namespace Sample {"] : []),
        "line Box [Paint] = polyline(points: [(0, 0), (40, 0), (40, 40), (0, 40)], closed: true)",
        ...(scenario === "overlap" || scenario === "overlap Fill off" ? [
          "line Front [Paint] = polyline(points: [(5, 5), (35, 5), (35, 35), (5, 35)], closed: true)"
        ] : []),
        ...(mixed ? ["line Outline = segment(start: (10, 20), end: (30, 20))"] : []),
        "line Other = segment(start: (70, 0), end: (80, 0))",
        "path Use = from(source: Other)",
        ...(group ? ["  }", "}"] : [])
      ].join("\n");
      const viewportConfig = { zoom: 2, panX: 0, panY: 0 };
      act(() => {
        useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
        useCadUiStore.setState({ showCanvasFills: scenario !== "Fill off", canvasViewport: viewportConfig });
      });
      const state = useCadDocumentStore.getState();
      const compiled = state.currentCompiled;
      const evaluation = evaluateElements(state.doc.document.elements, buildEvaluationOptions({
        compiledDocument: state.doc, evaluationLimitIndex: undefined
      }));
      const api = { postMessage: vi.fn() };
      vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
      const canvasFocusRef = createRef<HTMLDivElement>();
      const viewWithFrame = (isStale = false) => <VSCodeDrawingCanvas
        evaluation={evaluation} evaluationState={makeEvaluationState(evaluation, state.compiledDocumentRevision, { status: "ready", isStale })}
        documentVersion={7} canvasFocusRef={canvasFocusRef} postCanonicalSourceText={vi.fn()}
        currentReferencePickAuthorityFor={() => ({ documentVersion: 7, normalizedSource: source })}
      />;
      const view = render(viewWithFrame());
      if (scenario === "hidden") {
        const box = state.doc.document.elements.find(item => item.name === "Box")!;
        const layer = mocks.hostAdapter?.canvasLayerPresentation?.layerIdByElementId.get(box.id);
        expect(layer).toBeDefined();
        act(() => useCadUiStore.getState().toggleCanvasLayerVisibility(layer!));
      }
      const offset = source.lastIndexOf("Other") + 2;
      const semantic = { compiled, sourceText: source, sourceRevision: compiled.spans.sourceMap.sourceRevision };
      const target = queryDslReferencePickTarget({
        source: { normalizedSource: source, sourceRevision: semantic.sourceRevision }, position: offset, semantic
      })!;
      expect(target.expectedGeometryInterface).toBe("path");
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: {
        type: "referencePickStartRequest", requestId: 2763, documentUri: "file:///filled-pick.nui",
        documentVersion: 7, normalizedSourceOffset: offset, targetProof: referencePickTargetProofFor(source, target)
      } })));
      const confirmed = () => api.postMessage.mock.calls.map(([message]) => message).filter(
        message => message.type === "referencePickResult" && message.status === "confirmed"
      );
      expect(api.postMessage.mock.calls.map(([message]) => message)).toContainEqual(expect.objectContaining({
        type: "referencePickResult", status: "started"
      }));
      if (scenario === "old draw") view.rerender(viewWithFrame(true));
      const point = worldToScreen({ x: 20, y: scenario === "stroke" || scenario === "stroke Fill off" ? 0 : 20 }, { width: 500, height: 400 }, viewportConfig);
      if (scenario === "stroke") {
        // #2901: this is the production DrawingCanvas composition, not a
        // detached Status fixture. Pointer hover must reach its actual header.
        fireEvent.pointerMove(canvasFocusRef.current!, { clientX: point.x + 33, clientY: point.y + 21 });
        expect(screen.getByLabelText("現在の候補")).toHaveTextContent("候補: Box");
        expect(screen.queryByLabelText("選択した参照")).toBeNull();
        expect(confirmed()).toHaveLength(0);
        fireEvent.pointerLeave(canvasFocusRef.current!);
        expect(screen.queryByLabelText("現在の候補")).toBeNull();
        expect(screen.queryByLabelText("選択した参照")).toBeNull();
      }
      fireEvent.pointerDown(canvasFocusRef.current!, {
        button: 0, buttons: 1, clientX: point.x + 33, clientY: point.y + 21, pointerId: 23
      });
      expect(confirmed()).toHaveLength(0);
      if (mixed) {
        expect(screen.getAllByRole("option").map(row => row.querySelector("strong")?.textContent))
          .toEqual(["Outline", "Box"]);
        if (scenario !== "surviving active stroke") {
          fireEvent.keyDown(window, { key: "ArrowDown" });
          expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
        }
        if (scenario === "mixed zoom") {
          fireEvent.wheel(canvasFocusRef.current!, { clientX: 280, clientY: 210, deltaY: -80, deltaMode: 0 });
          expect(useCadUiStore.getState().canvasViewport.zoom).not.toBe(viewportConfig.zoom);
        } else act(() => useCadUiStore.setState({ showCanvasFills: false }));
        if (scenario !== "surviving active stroke") {
          fireEvent.keyDown(window, { key: "Enter" });
          fireEvent.keyDown(window, { key: "Enter" });
          expect(confirmed()).toHaveLength(0);
          expect(screen.getByRole("option")).toHaveAttribute("aria-selected", "false");
          fireEvent.keyDown(window, { key: "ArrowDown" });
        }
        fireEvent.keyDown(window, { key: "Enter" });
        expect(confirmed()).toHaveLength(0);
        fireEvent.keyDown(window, { key: "Enter" });
        expect(confirmed()).toEqual([expect.objectContaining({ references: [{ base: "Outline" }] })]);
        return;
      }
      if (scenario === "overlap" || scenario === "overlap Fill off") {
        const rows = screen.getAllByRole("option");
        expect(rows.map(row => row.querySelector("strong")?.textContent)).toEqual(["Front", "Box"]);
        if (scenario === "overlap Fill off") {
          act(() => useCadUiStore.setState({ showCanvasFills: false }));
          expect(screen.queryAllByRole("option")).toHaveLength(0);
          fireEvent.keyDown(window, { key: "Enter" });
          fireEvent.keyDown(window, { key: "Enter" });
          expect(confirmed()).toHaveLength(0);
          return;
        }
        fireEvent.keyDown(window, { key: "Enter" });
        expect(confirmed()).toHaveLength(0);
      }
      if (scenario === "selected Fill off" || scenario === "stroke Fill off") {
        act(() => useCadUiStore.setState({ showCanvasFills: false }));
      } else if (scenario === "selected old draw") {
        view.rerender(viewWithFrame(true));
      } else if (scenario === "redraw unchanged") {
        const drawsBefore = drawing.fill.mock.calls.length;
        act(() => useCadUiStore.setState({ showCanvasDirectionArrows: true, canvasViewport: { ...viewportConfig } }));
        expect(drawing.fill.mock.calls.length).toBeGreaterThan(drawsBefore);
      }
      if (scenario === "selected Fill off" || scenario === "selected old draw") {
        expect(interior).toHaveBeenCalledWith(expect.any(TestPath), point.x, point.y, "nonzero");
        fireEvent.keyDown(window, { key: "Enter" });
        expect(confirmed()).toHaveLength(0);
        return;
      }
      fireEvent.keyDown(window, { key: "Enter" });
      if (scenario === "Fill off" || scenario === "hidden" || scenario === "transparent" || scenario === "old draw") {
        expect(confirmed()).toHaveLength(0);
        expect(interior).not.toHaveBeenCalled();
      } else {
        expect(confirmed()).toEqual([expect.objectContaining({ references: [{ base: scenario === "overlap" ? "Front" : "Box" }] })]);
        if (scenario !== "stroke" && scenario !== "stroke Fill off") {
          expect(drawing.fill).toHaveBeenCalledWith("nonzero");
          expect(interior).toHaveBeenCalledWith(expect.any(TestPath), point.x, point.y, "nonzero");
        }
      }
    }
  );

  it("records an actual production pointerdown rejection without admitting a drag", () => {
    useRealCanvas();
    const source = "nui 1";
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const { compiledDocumentRevision } = useCadDocumentStore.getState();
    const evaluation = emptyEvaluationResult([]);
    const observations: Array<{ stage: string; condition?: string; pointerId: number }> = [];
    const canvasFocusRef = createRef<HTMLDivElement>();
    render(<VSCodeDrawingCanvas
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, compiledDocumentRevision, { status: "ready" })}
      canvasFocusRef={canvasFocusRef}
      postCanonicalSourceText={vi.fn()}
      currentReferencePickAuthorityFor={() => null}
      onNativeReleasePointerObservation={observation => observations.push(observation)}
    />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    fireEvent.pointerDown(viewport, { button: 2, buttons: 0, clientX: 40, clientY: 30, pointerId: 31 });
    expect(observations).toContainEqual(expect.objectContaining({
      stage: "handler-reached", pointerId: 31
    }));
    expect(observations).toContainEqual(expect.objectContaining({
      stage: "rejected", condition: "unsupported-pointer-button", pointerId: 31
    }));
    expect(observations.some(observation => observation.stage === "admitted" && observation.pointerId === 31)).toBe(false);
  });

  it.each(["point", "handle"] as const)("draws successive %s positions before evaluation settles", async (dragType) => {
    const drawing = useRealCanvas();
    const source = dragSource;
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const { elements, compiledDocumentRevision } = useCadDocumentStore.getState();
    const curve = elements.find((element) => element.name === "Bend");
    if (!curve) throw new Error("Missing curve");
    const evaluation = evaluateElements(elements);
    expect(evaluation.errors).toEqual([]);
    const drawEvents: Array<"current" | "projected" | "frame"> = [];
    const api = { postMessage: vi.fn((message: { type?: string }) => {
      if (message.type === "canvasFrameDrawn") drawEvents.push("frame");
    }) };
    vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
    const postCanonicalSourceText = vi.fn();
    const pointerObservations: Array<{
      stage: string; pointerId: number; dragKind?: string; targetElementId?: string; movementPx?: number
    }> = [];
    const canvasFocusRef = createRef<HTMLDivElement>();
    render(<VSCodeDrawingCanvas
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, compiledDocumentRevision, { status: "ready" })}
      canvasFocusRef={canvasFocusRef}
      postCanonicalSourceText={postCanonicalSourceText}
      currentReferencePickAuthorityFor={() => null}
      documentVersion={9}
      canvasUpdateProgress={{ documentVersion: 9, generation: 4 }}
      onNativeReleasePointerObservation={observation => pointerObservations.push(observation)}
      onProductionDrawCompleted={({ isProjectedDraw }) => drawEvents.push(isProjectedDraw ? "projected" : "current")}
    />);
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasFrameDrawn",
      documentVersion: 9,
      updateGeneration: 4
    }));
    api.postMessage.mockClear();
    drawEvents.length = 0;
    const expectAcksToFollowCurrentDraws = () => {
      let previousDraw: "current" | "projected" | null = null;
      for (const event of drawEvents) {
        if (event === "frame") expect(previousDraw).toBe("current");
        else previousDraw = event;
      }
    };
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    if (dragType === "handle") {
      act(() => useCadUiStore.getState().setSelectedElementId(curve.id));
      expect(viewport.querySelector(".overlay-bezier-handle-point")).toHaveAttribute("cx", "275");
    }
    const startX = dragType === "point" ? 250 : 275;
    if (dragType === "point") {
      expect(drawing.arc.mock.calls.some(([x, y]) => x === 250 && y === 200)).toBe(true);
    } else {
      expect(drawing.bezierCurveTo.mock.calls.some(([x, y]) => x === 275 && y === 200)).toBe(true);
    }
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: startX, clientY: 200, pointerId: 1 });
    expect(viewport).toHaveClass(dragType === "point" ? "is-point-dragging" : "is-bezier-handle-dragging");
    const draggedElementId = dragType === "point"
      ? elements.find((element) => element.name === "A")!.id
      : curve.id;
    expect(pointerObservations).toContainEqual(expect.objectContaining({
      stage: "handler-reached", pointerId: 1
    }));
    expect(pointerObservations).toContainEqual(expect.objectContaining({
      stage: "admitted", pointerId: 1, dragKind: dragType === "point" ? "point" : "bezier-handle",
      targetElementId: draggedElementId
    }));
    const positions = [10, 20].map((dx) => {
      drawing.arc.mockClear();
      drawing.moveTo.mockClear();
      drawing.lineTo.mockClear();
      drawing.bezierCurveTo.mockClear();
      fireEvent.pointerMove(viewport, { buttons: 1, clientX: startX + dx, clientY: 190, pointerId: 1 });
      expect(pointerObservations).toContainEqual(expect.objectContaining({
        stage: "matching-pointermove", pointerId: 1, dragKind: dragType === "point" ? "point" : "bezier-handle",
        targetElementId: draggedElementId
      }));
      if (dragType === "point") {
        expect(pointerObservations.some(observation => observation.stage === "threshold-reached" && observation.pointerId === 1 &&
          observation.movementPx !== undefined && observation.movementPx >= 4)).toBe(true);
      }
      return {
        target: (dragType === "point" ? drawing.arc : drawing.bezierCurveTo).mock.calls
          .some(([x, y]) => Math.abs(x - startX - dx) < 0.001 && Math.abs(y - 190) < 0.001),
        handle: dragType === "point" || Array.from(viewport.querySelectorAll(".overlay-bezier-handle-point"))
          .some((handle) => Math.abs(Number(handle.getAttribute("cx")) - startX - dx) < 0.001 &&
            Math.abs(Number(handle.getAttribute("cy")) - 190) < 0.001),
        edge: dragType === "handle" || drawing.moveTo.mock.calls.some(([x, y]) => x === startX + dx && y === 190),
        unaffected: drawing.arc.mock.calls.some(([x, y]) => x === 350 && y === 200)
      };
    });
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadDocumentStore.getState().previewElements).toBeNull();
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
    expect(positions).toEqual(Array.from({ length: 2 }, () => ({ target: true, handle: true, edge: true, unaffected: true })));
    expectAcksToFollowCurrentDraws();

    drawing.arc.mockClear();
    drawing.bezierCurveTo.mockClear();
    fireEvent.keyDown(viewport, { key: "Shift", shiftKey: true });
    expect((dragType === "point" ? drawing.arc : drawing.bezierCurveTo).mock.calls
      .some(([x, y]) => x === startX + 20 && y === 200)).toBe(true);
    expectAcksToFollowCurrentDraws();
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: startX + 20, clientY: 190, pointerId: 1, shiftKey: true });
    expect(pointerObservations).toContainEqual(expect.objectContaining({
      stage: "matching-pointerup", pointerId: 1, dragKind: dragType === "point" ? "point" : "bezier-handle",
      targetElementId: draggedElementId
    }));
    expect(pointerObservations).toContainEqual(expect.objectContaining({
      stage: "release-mutation-attempted", eventType: "pointerup", pointerId: 1,
      dragKind: dragType === "point" ? "point" : "bezier-handle", targetElementId: draggedElementId
    }));
    expect(postCanonicalSourceText).toHaveBeenCalledTimes(1);
    const committed = evaluateElements(useCadDocumentStore.getState().elements);
    const target = committed.computedGeometry.get(dragType === "point"
      ? elements.find((element) => element.name === "A")!.id
      : curve.id);
    if (dragType === "point") {
      expect(target).toMatchObject({ kind: "point", x: 20, y: 0 });
    } else {
      expect(target).toMatchObject({ kind: "bezierCurve", segments: [{ control1: { x: 45, y: 0 } }] });
    }
  });

  it("#1705 previews the compiled direct and aliased Bezier length before source commit", async () => {
    let resize!: () => void;
    const drawing = useRealCanvas(update => { resize = update; });
    const { DEFAULT_SOURCE_LAYER_ID } = await import("@nuinuicad/nui-language");
    const previewModule = await import("../geometry/bezierDragLabelPreview");
    const acquire = vi.spyOn(previewModule, "prepareBezierDragLabels");
    const project = vi.spyOn(previewModule, "renderBezierDragLabels");
    const source = dragSource + '\nconst Current: number = Bend#length\nconst Target: number = 120\n' +
      'text Readout = label(text: "direct=${Bend#length} current=${Current} target=${Target}", anchor: (0, -20), size: 3)' +
      Array.from({ length: 24 }, (_, n) => `\ntext Fixed${n} = label(text: "fixed-${n}", anchor: (0, -${100 + n}), size: 3)`).join("");
    const formal = () => {
      const state = useCadDocumentStore.getState();
      expect(state.currentCompiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
      const evaluation = evaluateElements(state.doc.document.elements, buildEvaluationOptions({
        compiledDocument: state.doc, evaluationLimitIndex: undefined
      }));
      expect(evaluation.errors).toEqual([]);
      const labelId = state.elements.find(element => element.name === "Readout")!.id;
      const label = evaluation.computedGeometry.get(labelId);
      if (label?.kind !== "text") throw new Error("Missing formal label");
      return { evaluation, label: label.text };
    };
    const loadSource = (text: string) =>
      useCadDocumentStore.getState().replaceTextDocument(text, { currentFilePath: null, dirtySinceSave: false, stagedRootScalarReferenceRoles: true });
    const deltas = [[10, 10], [20, 20], [30, 30]] as const;
    const expected = deltas.map(([dx, dy]) => {
      // Equivalent source, evaluated through the normal compiler and evaluator.
      const x = 25 + dx;
      loadSource(source.replace("startAngle: 0, startLength: 25",
        `startAngle: ${Math.atan2(dy, x) * 180 / Math.PI}, startLength: ${Math.hypot(x, dy)}`));
      return formal().label;
    });
    expect(new Set(expected).size).toBe(3);
    const { negative, zero } = issue1705AuthoredHandleOracle;
    expect(source.startsWith(negative.source.replace("startLength: -30", "startLength: 25"))).toBe(true);
    expect(source.startsWith(zero.source.replace("startLength: 0", "startLength: 25"))).toBe(true);
    loadSource(source);
    const initial = formal();
    expect(initial.label).toBe("direct=100 current=100 target=120");
    const state = useCadDocumentStore.getState();
    const curve = state.elements.find(element => element.name === "Bend")!;
    const postCanonicalSourceText = vi.fn();
    const canvasFocusRef = createRef<HTMLDivElement>();
    let props = {
      evaluation: initial.evaluation,
      evaluationState: makeEvaluationState(initial.evaluation, state.compiledDocumentRevision, { status: "ready" }),
      canvasFocusRef, postCanonicalSourceText, currentReferencePickAuthorityFor: () => null,
      documentVersion: 9
    };
    const view = render(<VSCodeDrawingCanvas {...props} />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    const label = () => drawing.fillText.mock.calls.find(([text]) => text.startsWith("direct="))?.[0];
    expect(label()).toBe(initial.label);
    expect(acquire).not.toHaveBeenCalled();
    const editSourceNormally = (text: string) => {
      act(() => useCadDocumentStore.getState().commitText(text, "editor", { cursorLineAtBurstStart: null }));
      expect(useCadDocumentStore.getState().sourceText).toBe(text);
      const { evaluation } = formal();
      props = {
        ...props,
        evaluation,
        evaluationState: makeEvaluationState(evaluation, useCadDocumentStore.getState().compiledDocumentRevision, { status: "ready" })
      };
      view.rerender(<VSCodeDrawingCanvas {...props} />);
    };
    editSourceNormally(source.replace("Target: number = 120", "Target: number = 121"));
    expect(label()).toBe("direct=100 current=100 target=121");
    editSourceNormally(source);
    expect(label()).toBe(initial.label);
    expect(acquire).not.toHaveBeenCalled();
    expect(project).not.toHaveBeenCalled();
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
    // Point drag uses the same host and many-label source without entering
    // the dedicated Bezier dependency acquisition or per-frame label lane.
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 250, clientY: 200, pointerId: 9 });
    expect(viewport).toHaveClass("is-point-dragging");
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 255, clientY: 180, pointerId: 9 });
    expect(acquire).not.toHaveBeenCalled();
    expect(project).not.toHaveBeenCalled();
    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(postCanonicalSourceText).not.toHaveBeenCalled();

    const graph = useCadDocumentStore.getState().doc.typedDependencyGraph!;
    const reverseLookup = vi.spyOn(graph.reverseByEndpointId, "get");
    const listGraphEdges = vi.spyOn(graph.reverseByEndpointId, "entries");
    act(() => useCadUiStore.getState().setSelectedElementId(curve.id));
    expect(viewport.querySelector(".overlay-bezier-handle-point")).toHaveAttribute("cx", "275");
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 275, clientY: 200, pointerId: 1 });
    expect(viewport).toHaveClass("is-bezier-handle-dragging");
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(acquire.mock.calls[0]?.[3].size).toBe(25);
    const acquired = reverseLookup.mock.calls.length;
    expect(acquired).toBeGreaterThan(0);
    const actual = deltas.map(([dx, dy]) => {
      drawing.bezierCurveTo.mockClear();
      fireEvent.pointerMove(viewport, { buttons: 1, clientX: 275 + dx, clientY: 200 - dy, pointerId: 1 });
      expect(drawing.bezierCurveTo.mock.calls.some(([x, y]) =>
        Math.abs(x - 275 - dx) < 0.001 && Math.abs(y - 200 + dy) < 0.001)).toBe(true);
      expect(postCanonicalSourceText).not.toHaveBeenCalled();
      expect(useCadDocumentStore.getState().sourceText).toBe(source);
      return label();
    });
    expect(actual).toEqual(expected);
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(reverseLookup).toHaveBeenCalledTimes(acquired);
    expect(listGraphEdges).not.toHaveBeenCalled();
    expect(project.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(project.mock.calls.every(([plan]) => plan.size === 1)).toBe(true);
    expect(drawing.fillText.mock.calls.map(([text]) => text)).toContain("fixed-23");
    fireEvent.keyDown(viewport, { key: "Shift", shiftKey: true });
    expect(label()).toBe(initial.label);
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 250, clientY: 200, pointerId: 1, shiftKey: true });
    expect(label()).toBe(zero.expected);
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 220, clientY: 200, pointerId: 1, shiftKey: true });
    expect(label()).toBe(negative.expected);
    expect(negative.expected).not.toBe(zero.expected);
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 305, clientY: 170, pointerId: 1, shiftKey: true });
    fireEvent.keyUp(viewport, { key: "Shift" });
    expect(label()).toBe(expected[2]);
    view.rerender(<VSCodeDrawingCanvas {...props} evaluationState={{ ...props.evaluationState, isStale: true }} />);
    expect(label()).not.toBe(expected[2]); // Never paint the projected old label.
    view.rerender(<VSCodeDrawingCanvas {...props} />);
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 305, clientY: 170, pointerId: 1 });
    expect(label()).toBe(initial.label); // The invalidated plan cannot revive.
    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(label()).toBe(initial.label);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();

    // Hiding and then showing a layer may change only presentation, not
    // the compiler or evaluation identities. Even so, don't revive a plan.
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 275, clientY: 200, pointerId: 7 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 305, clientY: 170, pointerId: 7 });
    expect(label()).toBe(expected[2]);
    act(() => useCadUiStore.getState().toggleCanvasLayerVisibility(DEFAULT_SOURCE_LAYER_ID));
    expect(label()).toBeUndefined();
    act(() => useCadUiStore.getState().toggleCanvasLayerVisibility(DEFAULT_SOURCE_LAYER_ID));
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 300, clientY: 170, pointerId: 7 });
    expect(label()).toBe(initial.label);
    fireEvent.pointerCancel(viewport, { pointerId: 7 });

    // A rejected release never posts a Source mutation or leaves preview text.
    act(() => useCadUiStore.getState().setSelectedElementId(curve.id));
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 275, clientY: 200, pointerId: 8 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 305, clientY: 170, pointerId: 8 });
    expect(label()).toBe(expected[2]);
    const rejected = vi.fn(() => ({ status: "rejected", reason: "invalid-change" }));
    mocks.dispatchCommand.mockImplementationOnce(rejected);
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 305, clientY: 170, pointerId: 8 });
    expect(rejected).toHaveBeenCalledWith("moveBezierHandleByDelta", expect.anything());
    expect(label()).toBe(initial.label);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 275, clientY: 200, pointerId: 2 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 295, clientY: 180, pointerId: 2 });
    expect(label()).toBe(expected[1]);
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 305, clientY: 170, pointerId: 2 });
    expect(postCanonicalSourceText).toHaveBeenCalledTimes(1);
    expect(label()).toBe(expected[2]);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(520);
    act(() => resize());
    expect(label()).toBe(expected[2]);
    expect(drawing.bezierCurveTo.mock.calls.some(([x, y]) => Math.abs(x - 315) < 0.001 && Math.abs(y - 170) < 0.001)).toBe(true);
    const committed = formal();
    expect(committed.label).toBe(expected[2]);
    view.rerender(<VSCodeDrawingCanvas {...props} evaluation={committed.evaluation}
      evaluationState={makeEvaluationState(committed.evaluation, useCadDocumentStore.getState().compiledDocumentRevision, { status: "ready" })} />);
    expect(label()).toBe(expected[2]);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
    act(() => resize());
    expect(useCadDocumentStore.getState().sourceText).not.toBe(source);
    act(() => useCadDocumentStore.getState().undo());
    expect(formal().label).toBe(initial.label);
    act(() => useCadDocumentStore.getState().redo());
    expect(formal().label).toBe(expected[2]);
    expect(postCanonicalSourceText).toHaveBeenCalledTimes(1);

    act(() => loadSource(source));
    const fresh = formal();
    const show = (frame: ReturnType<typeof formal>, documentVersion: number) =>
      view.rerender(<VSCodeDrawingCanvas {...props} evaluation={frame.evaluation}
        evaluationState={makeEvaluationState(frame.evaluation, useCadDocumentStore.getState().compiledDocumentRevision, { status: "ready" })}
        documentVersion={documentVersion} />);
    show(fresh, 10);
    act(() => useCadUiStore.getState().setSelectedElementId(
      useCadDocumentStore.getState().elements.find(element => element.name === "Bend")!.id
    ));
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 275, clientY: 200, pointerId: 10 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 305, clientY: 170, pointerId: 10 });
    expect(label()).toBe(expected[2]);
    const other = source.replace("target=${Target}", "other=${Target}");
    act(() => loadSource(other));
    show(formal(), 11);
    expect(label()).toBe("direct=100 current=100 other=120");
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 305, clientY: 170, pointerId: 10 });
    expect(postCanonicalSourceText).toHaveBeenCalledTimes(1);
    expect(useCadDocumentStore.getState().sourceText).toBe(other);
  });

  it("#2795 native receipt preserves #1705 live direct and alias label width, stale and cancel", async () => {
    const drawing = useRealCanvas();
    const { RustEvaluationProcess } = await import("../node/rustEvaluationProcess");
    const { evaluateElementsWithRust } = await import("../geometry/evaluationEngine");
    const { compileFreshCanonicalText } = await import("@nuinuicad/nui-language/document");
    const { labelReceiptForNumericProjection } = await import("../geometry/labelFontPresentation");
    const native = new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string, { localLabelPresentation: true });
    const source = dragSource + '\nconst Current: number = Bend#length\nconst Target: number = 120\n' +
      'text Readout = label(text: "direct=${Bend#length} current=${Current} target=${Target}", anchor: (0, -20), size: 3, anchorPosition: @bottomRight)' +
      '\ntext Mixed = label(text: "長さ=${Bend#length} Cafe\u0301", anchor: (0, -30), size: 3)';
    const fontsDescriptor = Object.getOwnPropertyDescriptor(document, "fonts");
    class LoadedFontFace { async load() { return this; } }
    vi.stubGlobal("FontFace", LoadedFontFace);
    Object.defineProperty(document, "fonts", { configurable: true, value: { add() { return this; } } });
    let view: ReturnType<typeof render> | undefined;
    try {
      useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false, stagedRootScalarReferenceRoles: true });
      const state = useCadDocumentStore.getState();
      const evaluation = await evaluateElementsWithRust(state.doc.document.elements, buildEvaluationOptions({
        compiledDocument: state.doc, evaluationLimitIndex: undefined
      }), async input => await native.request(input) as never);
      expect(evaluation.errors).toEqual([]);
      const presentation = evaluation.labelPresentation!;
      expect(presentation).toBeDefined();
      if (!presentation.face) {
        expect(presentation.error).toMatch(/font/i);
        if (process.env.NUINUICAD_REQUIRE_LOCAL_LABEL_FONT === "1") throw new Error("Expected installed local label font");
        return;
      }
      const original = "direct=100 current=100 target=120";
      expect(presentation.texts.some(text => text.text === original)).toBe(true);
      const expectedSource = source.replace("startAngle: 0, startLength: 25", `startAngle: ${Math.atan2(30, 55) * 180 / Math.PI}, startLength: ${Math.hypot(55, 30)}`);
      const compiled = compileFreshCanonicalText(expectedSource);
      if (compiled.status === "fatal") throw new Error("Missing equivalent authored handle fixture");
      const expectedNative = await evaluateElementsWithRust(compiled.doc.document.elements, buildEvaluationOptions({compiledDocument:compiled.doc,evaluationLimitIndex:undefined}), async input => await native.request(input) as never);
      const expectedReceipt = expectedNative.labelPresentation!;
      const projected = "direct=104.383 current=104.383 target=120";
      const mixedOriginal = "長さ=100 Cafe\u0301", mixedProjected="長さ=104.383 Cafe\u0301";
      expect(expectedReceipt.texts.find(r=>r.text===projected)).toBeDefined();
      expect(labelReceiptForNumericProjection(presentation,original,projected)).toEqual(expectedReceipt.texts.find(r=>r.text===projected));
      expect(labelReceiptForNumericProjection(presentation,mixedOriginal,mixedProjected)).toEqual(expectedReceipt.texts.find(r=>r.text===mixedProjected));
      const curve = state.elements.find(element => element.name === "Bend")!;
      const canvasFocusRef = createRef<HTMLDivElement>();
      const postCanonicalSourceText = vi.fn();
      const props = { evaluation, evaluationState: makeEvaluationState(evaluation, state.compiledDocumentRevision, { status: "ready" }),
        canvasFocusRef, postCanonicalSourceText, currentReferencePickAuthorityFor: () => null, documentVersion: 9 };
      view = render(<VSCodeDrawingCanvas {...props} />);
      const viewport = preparePointerCapture(canvasFocusRef.current!);
      const rendered = () => drawing.fillText.mock.calls.find(([text]) => text.startsWith("direct="));
      await waitFor(() => expect(rendered()?.[0]).toBe(original));
      const anchorOffset = () => [...drawing.translate.mock.calls].reverse().find(([x]) => x < 0)?.[0];
      const originalX = anchorOffset()!;
      expect(originalX).toBeLessThan(0);
      act(() => useCadUiStore.getState().setSelectedElementId(curve.id));
      const drag = (id: number) => {
        fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 275, clientY: 200, pointerId: id });
        fireEvent.pointerMove(viewport, { buttons: 1, clientX: 305, clientY: 170, pointerId: id });
      };
      drag(1);
      expect(rendered()?.[0]).toBe(projected);
      expect(drawing.fillText.mock.calls.some(([text])=>text===mixedProjected)).toBe(true);
      // Right anchor moves by exactly eight half-width cells, at size 3.
      expect(anchorOffset()).toBeCloseTo(originalX - 12, 8);
      expect(presentation.texts.some(text => text.text === projected)).toBe(false);
      expect(postCanonicalSourceText).not.toHaveBeenCalled();
      expect(useCadDocumentStore.getState().sourceText).toBe(source);
      view.rerender(<VSCodeDrawingCanvas {...props} evaluationState={{ ...props.evaluationState, isStale: true }} />);
      expect(rendered()?.[0]).toBe(original);
      view.rerender(<VSCodeDrawingCanvas {...props} />);
      fireEvent.pointerMove(viewport, { buttons: 1, clientX: 300, clientY: 170, pointerId: 1 });
      expect(rendered()?.[0]).toBe(original);
      fireEvent.keyDown(viewport, { key: "Escape" });
      drag(2);
      expect(rendered()?.[0]).toBe(projected);
      fireEvent.pointerCancel(viewport, { pointerId: 2 });
      expect(rendered()?.[0]).toBe(original);
      expect(postCanonicalSourceText).not.toHaveBeenCalled();
      expect(useCadDocumentStore.getState().sourceText).toBe(source);
      // Same actual formal geometry/face, but without the native proof for
      // new numeric cells: never synthesize a new string via silent fallback.
      const unproved = {...evaluation,labelPresentation:{...presentation,numericProjectionSafe:false}};
      view.rerender(<VSCodeDrawingCanvas {...props} evaluation={unproved}
        evaluationState={makeEvaluationState(unproved,state.compiledDocumentRevision,{status:"ready"})}/>);
      expect(rendered()?.[0]).toBe(original);
      drag(3);
      expect(rendered()).toBeUndefined();
      expect(screen.getByRole("alert")).toHaveTextContent(/font unavailable or unsupported/i);
      fireEvent.pointerCancel(viewport,{pointerId:3});
      expect(rendered()?.[0]).toBe(original);
      expect(postCanonicalSourceText).not.toHaveBeenCalled();
    } finally {
      view?.unmount(); native.dispose();
      if (fontsDescriptor) Object.defineProperty(document, "fonts", fontsDescriptor);
      else Reflect.deleteProperty(document, "fonts");
    }
  });

  it("#1705 previews the actually drawn intermediate Bezier handle only", () => {
    const drawing = useRealCanvas();
    const { middleBefore, middleAfter } = issue1705AuthoredHandleOracle;
    const source = middleBefore.source;
    const formal = (text: string) => {
      useCadDocumentStore.getState().replaceTextDocument(text, { currentFilePath: null, dirtySinceSave: false, stagedRootScalarReferenceRoles: true });
      const state = useCadDocumentStore.getState();
      expect(state.currentCompiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const evaluation = evaluateElements(state.doc.document.elements, buildEvaluationOptions({
        compiledDocument: state.doc, evaluationLimitIndex: undefined
      }));
      expect(evaluation.errors).toEqual([]);
      const geometry = evaluation.computedGeometry.get(state.elements.find(el => el.name === "Readout")!.id);
      if (geometry?.kind !== "text") throw new Error("Missing formal label");
      return { state, evaluation, label: geometry.text };
    };
    expect(middleAfter.source).toBe(source.replace("outgoing: 10", "outgoing: 26"));
    const expected = middleAfter.expected;
    const initial = formal(source);
    expect(initial.label).toBe(middleBefore.expected);
    expect(expected).not.toBe(initial.label);
    const ref = createRef<HTMLDivElement>();
    const postCanonicalSourceText = vi.fn();
    render(<VSCodeDrawingCanvas
      evaluation={initial.evaluation}
      evaluationState={makeEvaluationState(initial.evaluation, initial.state.compiledDocumentRevision, { status: "ready" })}
      canvasFocusRef={ref}
      postCanonicalSourceText={postCanonicalSourceText}
      currentReferencePickAuthorityFor={() => null}
      documentVersion={9}
    />);
    const viewport = preparePointerCapture(ref.current!);
    const label = () => drawing.fillText.mock.calls.at(-1)?.[0];
    expect(label()).toBe(initial.label);
    act(() => useCadUiStore.getState().setSelectedElementId(initial.state.elements.find(el => el.name === "Bend")!.id));
    const handle = [...viewport.querySelectorAll(".overlay-bezier-handle-point")].find(point =>
      point.getAttribute("cx") === "310" && point.getAttribute("cy") === "185");
    expect(handle).toBeDefined();
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 310, clientY: 185, pointerId: 1 });
    expect(viewport).toHaveClass("is-bezier-handle-dragging");
    drawing.bezierCurveTo.mockClear();
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 326, clientY: 185, pointerId: 1 });
    expect(drawing.bezierCurveTo.mock.calls.some(([x, y]) =>
      Math.abs(x - 326) < 0.001 && Math.abs(y - 185) < 0.001)).toBe(true);
    expect(label()).toBe(expected);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
    fireEvent.pointerCancel(viewport, { pointerId: 1 });
    expect(label()).toBe(initial.label);
  });

  it("acknowledges a current Canvas frame only after the real renderer draws it", async () => {
    useRealCanvas();
    const source = "nui 1\npoint A = coordinate(x: 12, y: 8)";
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    expect(evaluation.errors).toEqual([]);
    const api = { postMessage: vi.fn() };
    vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
    render(<VSCodeDrawingCanvas
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, state.compiledDocumentRevision, { status: "ready" })}
      canvasFocusRef={createRef<HTMLDivElement>()}
      postCanonicalSourceText={vi.fn()}
      currentReferencePickAuthorityFor={() => null}
      documentVersion={9}
      canvasUpdateProgress={{ documentVersion: 9, generation: 4 }}
    />);

    const messages = api.postMessage.mock.calls.map(([message]) => message as Record<string, unknown>);
    const frameDrawn = messages.find(message => message.type === "canvasFrameDrawn");
    expect(frameDrawn).toMatchObject({
      type: "canvasFrameDrawn",
      documentVersion: 9,
      updateGeneration: 4,
      sourceRevision: state.sourceRevision,
      evaluationRevision: state.compiledDocumentRevision,
      evaluationRequestRevision: state.compiledDocumentRevision
    });
    const publication = messages.find(message => message.type === "surfaceDiagnosticsPublication");
    expect(publication).toMatchObject({
      documentVersion: 9,
      canvasUpdate: {
        generation: 4,
        frameIdentity: {
          documentVersion: 9,
          updateGeneration: 4,
          sourceRevision: state.sourceRevision,
          evaluationRevision: state.compiledDocumentRevision,
          evaluationRequestRevision: state.compiledDocumentRevision
        }
      }
    });
    expect(mocks.onCanvasFrameDrawn).not.toBeNull();
    expect(mocks.onProductionDrawCompleted).toBeNull();
  });

  it.each(["root-only", "imported-runtime"] as const)(
    "keeps graph-owned %s frame evidence strict after the real renderer draws it",
    async kind => {
      useRealCanvas();
      let source: string;
      let runtimePresentation: VscodeMultiDocumentCanvasRuntimePresentation;
      let rootDocumentId: string;
      let graphRevision: number;
      let sourceRevision: number;
      if (kind === "root-only") {
        const fixture = await issue1609CanvasRootOnlyFixture();
        source = fixture.source;
        runtimePresentation = fixture.presentation;
        rootDocumentId = fixture.rootDocumentId;
        graphRevision = fixture.graphRevision;
        sourceRevision = fixture.sourceRevision;
      } else {
        const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(true);
        source = fixture.source;
        runtimePresentation = fixture.runtimePresentation;
        rootDocumentId = runtimePresentation.rootDocumentId;
        graphRevision = runtimePresentation.graphRevision;
        sourceRevision = runtimePresentation.rootSourceRevision;
      }
      useCadDocumentStore.getState().replaceTextDocument(source, {
        currentFilePath: rootDocumentId,
        dirtySinceSave: false
      });
      const evaluation = emptyEvaluationResult(runtimePresentation.elements);
      const api = { postMessage: vi.fn() };
      vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
      render(<VSCodeDrawingCanvas
        evaluation={evaluation}
        evaluationState={makeEvaluationState(evaluation, graphRevision, { status: "ready" })}
        canvasFocusRef={createRef<HTMLDivElement>()}
        postCanonicalSourceText={vi.fn()}
        currentReferencePickAuthorityFor={() => null}
        documentVersion={9}
        canvasUpdateProgress={{ documentVersion: 9, generation: 10 }}
        feedbackGraphIdentity={{
          hostDocumentUri: rootDocumentId,
          graphRevision,
          sourceRevision
        }}
        hostRootDocumentId={rootDocumentId}
        multiDocumentRuntimePresentation={runtimePresentation}
      />);

      const messages = api.postMessage.mock.calls.map(([message]) => message as CanvasFrameTestMessage);
      const completion = messages.find(message => message.type === "canvasFrameDrawn");
      const readyPublication = messages.find(message => message.type === "surfaceDiagnosticsPublication");
      expect(completion).toMatchObject({
        type: "canvasFrameDrawn",
        documentVersion: 9,
        updateGeneration: 10,
        sourceRevision,
        graphIdentity: { hostDocumentUri: rootDocumentId, graphRevision, sourceRevision }
      });
      expect(readyPublication?.canvasUpdate?.frameIdentity).toEqual({
        documentVersion: 9,
        updateGeneration: 10,
        sourceRevision,
        graphIdentity: { hostDocumentUri: rootDocumentId, graphRevision, sourceRevision },
        evaluationRevision: graphRevision,
        evaluationRequestRevision: graphRevision
      });
      expect(mocks.onProductionDrawCompleted).toBeNull();
    }
  );

  it.each(["ready", "reference"] as const)("does not associate a local %s frame when equal source revisions have different normalized Source", async route => {
    const source = "nui 1\npoint A = coordinate(x: 12, y: 8)";
    const mismatchedSource = "nui 1\npoint A = coordinate(x: 13, y: 8)";
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    expect(evaluation.errors).toEqual([]);
    const graphIdentity = {
      hostDocumentUri: "file:///pattern.nui",
      graphRevision: 14,
      sourceRevision: state.sourceRevision
    };
    const api = { postMessage: vi.fn() };
    vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
    render(<VSCodeDrawingCanvas
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, state.compiledDocumentRevision, route === "ready" ? { status: "ready" } : { status: "idle", source: "reference", rustEligible: false })}
      canvasFocusRef={createRef<HTMLDivElement>()}
      postCanonicalSourceText={vi.fn()}
      currentReferencePickAuthorityFor={() => null}
      documentVersion={9}
      canvasUpdateProgress={{ documentVersion: 9, generation: 5 }}
      feedbackGraphIdentity={graphIdentity}
      verifiedLocalFrameGraphAssociation={{ normalizedSource: mismatchedSource, graphIdentity }}
    />);

    const messages = api.postMessage.mock.calls.map(([message]) => message as CanvasFrameTestMessage);
    const publication = messages.find(message => message.type === "surfaceDiagnosticsPublication");
    expect(graphIdentity.sourceRevision).toBe(state.sourceRevision);
    if (route === "reference") {
      expect(publication?.canvasUpdate).toMatchObject({ generation: 5 });
      expect(publication?.canvasUpdate).not.toHaveProperty("frameIdentity");
      expect(mocks.onCanvasFrameDrawn).toBeNull();
      return;
    }
    expect(publication).toMatchObject({
      canvasUpdate: {
        generation: 5,
        frameIdentity: {
          documentVersion: 9,
          updateGeneration: 5,
          sourceRevision: state.sourceRevision,
          evaluationRevision: state.compiledDocumentRevision,
          evaluationRequestRevision: state.compiledDocumentRevision
        }
      }
    });
    expect(publication?.canvasUpdate?.frameIdentity).not.toHaveProperty("graphIdentity");
  });

  it.each(["ready", "reference"] as const)("keeps a %s update pending when the real Canvas has no drawable viewport", async route => {
    useRealCanvas();
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(0);
    const source = "nui 1\npoint A = coordinate(x: 12, y: 8)";
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    const graphIdentity = { hostDocumentUri: "file:///pattern.nui", graphRevision: 14, sourceRevision: state.sourceRevision };
    const api = { postMessage: vi.fn() };
    vi.spyOn(await import("./vscodeWebviewApiContext"), "vscodeWebviewApi").mockReturnValue(api);
    render(<VSCodeDrawingCanvas
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, state.compiledDocumentRevision, route === "ready" ? { status: "ready" } : { status: "idle", source: "reference", rustEligible: false })}
      canvasFocusRef={createRef<HTMLDivElement>()}
      postCanonicalSourceText={vi.fn()}
      currentReferencePickAuthorityFor={() => null}
      documentVersion={9}
      feedbackGraphIdentity={route === "reference" ? graphIdentity : null}
      verifiedLocalFrameGraphAssociation={route === "reference" ? { normalizedSource: source, graphIdentity } : null}
      canvasUpdateProgress={{ documentVersion: 9, generation: 4 }}
    />);

    const messages = api.postMessage.mock.calls.map(([message]) => message as Record<string, unknown>);
    expect(messages.find(message => message.type === "surfaceDiagnosticsPublication")).toMatchObject({
      canvasUpdate: {
        generation: 4,
        frameIdentity: {
          documentVersion: 9,
          updateGeneration: 4,
          sourceRevision: state.sourceRevision,
          evaluationRevision: state.compiledDocumentRevision
        }
      }
    });
    expect(messages.some(message => message.type === "canvasFrameDrawn")).toBe(false);
  });

  it("#3069 rings only editable handles and restores selected markers when switched off", async () => {
    useRealCanvas();
    const { DEFAULT_SOURCE_LAYER_ID } = await import("@nuinuicad/nui-language");
    const source = dragSource + "\npoint Nearby = coordinate(x: 28, y: 0)";
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const { elements, compiledDocumentRevision } = useCadDocumentStore.getState();
    const curve = elements.find(element => element.name === "Bend")!;
    const evaluation = evaluateElements(elements);
    const canvasFocusRef = createRef<HTMLDivElement>();
    const props = {
      evaluation, canvasFocusRef, postCanonicalSourceText: vi.fn(), currentReferencePickAuthorityFor: () => null,
      evaluationState: makeEvaluationState(evaluation, compiledDocumentRevision, { status: "ready" })
    };
    const view = render(<VSCodeDrawingCanvas {...props} />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    const points = () => viewport.querySelectorAll(".overlay-bezier-handle-point");
    const rings = () => viewport.querySelectorAll(".overlay-bezier-handle circle.overlay-draggable-target-ring");
    act(() => useCadUiStore.getState().setShowCanvasDraggableTargets(true));
    expect(points()).toHaveLength(2);
    expect(rings()).toHaveLength(2);
    expect(rings()[0]).toHaveAttribute("cx", "275");
    expect(rings()[0]).toHaveAttribute("cy", "200");
    expect(rings()[0]).toHaveAttribute("r", "10.5");
    const { readFileSync } = await import("node:fs");
    const style = document.createElement("style");
    style.textContent = readFileSync("src/styles.css", "utf8");
    view.container.append(style);
    const ringStyle = getComputedStyle(rings()[0]);
    expect(["none", "rgba(0, 0, 0, 0)"]).toContain(ringStyle.fill);
    expect(ringStyle.stroke).toBe("var(--canvas-accent)");
    expect(ringStyle.strokeWidth).toBe("2.25");
    expect(ringStyle.pointerEvents).toBe("none");
    act(() => useCadUiStore.getState().setSelectedElementId(curve.id));
    expect(points()).toHaveLength(2);
    expect(rings()).toHaveLength(2);
    expect(rings()[0].parentElement).toBe(points()[0].parentElement);
    expect(points()[0]).toHaveAttribute("cx", "275");
    expect(points()[1]).toHaveAttribute("r", "5");
    act(() => useCadUiStore.getState().setShowCanvasDraggableTargets(false));
    expect(rings()).toHaveLength(0);
    expect(points()).toHaveLength(2);
    act(() => useCadUiStore.getState().setShowCanvasDraggableTargets(true));
    expect(rings()).toHaveLength(2);
    view.rerender(<VSCodeDrawingCanvas {...props} evaluationState={{ ...props.evaluationState, isStale: true }} />);
    expect(rings()).toHaveLength(0);
    view.rerender(<VSCodeDrawingCanvas {...props} />);
    expect(rings()).toHaveLength(2);
    act(() => useCadUiStore.setState({ canvasReadOnlyElementIds: new Set([curve.id]) }));
    expect(rings()).toHaveLength(0);
    act(() => useCadUiStore.setState({ canvasReadOnlyElementIds: new Set() }));
    expect(rings()).toHaveLength(2);
    act(() => useCadUiStore.getState().toggleCanvasLayerVisibility(DEFAULT_SOURCE_LAYER_ID));
    expect(rings()).toHaveLength(0);
    expect(points()).toHaveLength(0);
    expect(props.postCanonicalSourceText).not.toHaveBeenCalled();
  });

  it("#2401 discovers current root targets without semantic work and edits only the confirmed handle, with Undo", async () => {
    useRealCanvas();
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 100, y: 0)",
      "point Coincident = coordinate(x: 25, y: 0)",
      "curve Bend = bezier(",
      "  start: A,",
      "  end: B,",
      "  startAngle: 0,",
      "  startLength: 25,",
      "  endAngle: 0,",
      "  endLength: 20,",
      ")",
      "point Other = coordinate(x: 80, y: 20)"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const { elements, compiledDocumentRevision } = useCadDocumentStore.getState();
    const curve = elements.find(element => element.name === "Bend")!;
    const readOnly = elements.find(element => element.name === "Other")!;
    useCadUiStore.getState().setSelectedElementId(readOnly.id);
    const evaluation = evaluateElements(elements);
    const postCanonicalSourceText = vi.fn();
    const evaluateOwner = vi.spyOn(await import("../geometry/evaluate"), "evaluateElements");
    const canonicalOwner = await import("@nuinuicad/nui-language/document");
    const compileOwner = vi.spyOn(canonicalOwner, "compileCanonicalText");
    const commitOwner = vi.spyOn(canonicalOwner, "commitModelBridge");
    const proofOwner = vi.spyOn(canonicalOwner, "geometryDragSourceProofFor");
    const canvasFocusRef = createRef<HTMLDivElement>();
    const props = {
      evaluation,
      evaluationState: makeEvaluationState(evaluation, compiledDocumentRevision, { status: "ready" }),
      canvasFocusRef, postCanonicalSourceText, currentReferencePickAuthorityFor: () => null
    };
    const view = render(<VSCodeDrawingCanvas {...props} />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    const handle = () => viewport.querySelector(`[data-draggable-handle="${curve.id}:start"] circle`);
    act(() => useCadUiStore.setState({ canvasReadOnlyElementIds: new Set([readOnly.id]), showCanvasPoints: false }));
    expect(handle()).toBeNull();
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
    fireEvent.pointerMove(viewport, { clientX: 275, clientY: 200, pointerId: 9 });
    expect(proofOwner).not.toHaveBeenCalled();
    expect(evaluateOwner).not.toHaveBeenCalled();
    expect(compileOwner).not.toHaveBeenCalled();
    expect(commitOwner).not.toHaveBeenCalled();
    act(() => useCadUiStore.getState().setShowCanvasDraggableTargets(true));
    expect(handle()).toHaveAttribute("cx", "275");
    const proofCount = proofOwner.mock.calls.length;
    expect(proofCount).toBeGreaterThan(0);
    fireEvent.pointerMove(viewport, { clientX: 265, clientY: 200, pointerId: 9 });
    fireEvent.pointerMove(viewport, { clientX: 268, clientY: 199, pointerId: 9 });
    expect(proofOwner).toHaveBeenCalledTimes(proofCount);
    expect(evaluateOwner).not.toHaveBeenCalled();
    expect(compileOwner).not.toHaveBeenCalled();
    expect(commitOwner).not.toHaveBeenCalled();
    view.rerender(<VSCodeDrawingCanvas {...props} suppressUnverifiedGeometry />);
    expect(handle()).toBeNull();
    view.rerender(<VSCodeDrawingCanvas {...props} />);
    expect(handle()).toHaveAttribute("cx", "275");
    act(() => useCadUiStore.setState({
      selectedElementIds: [readOnly.id], selectedElementId: readOnly.id, canvasReadOnlyElementIds: new Set([readOnly.id])
    }));
    expect(handle()).toHaveAttribute("cx", "275");

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 275, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 275, clientY: 200, pointerId: 1 });
    const handleChoice = Array.from(viewport.querySelectorAll('[role="option"]'))
      .find(option => option.id.endsWith(`${curve.id}:start`));
    expect(handleChoice).toBeDefined();
    fireEvent.click(handleChoice!);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
    expect(handle()?.parentElement).toHaveAttribute("data-drag-target-highlighted", "true");
    expect(handle()).toHaveAttribute("r", "7");
    expect(handle()?.parentElement?.querySelector(".overlay-draggable-target-ring")).toHaveAttribute("r", "13");
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 275, clientY: 200, pointerId: 2 });
    expect(viewport).toHaveClass("is-bezier-handle-dragging");
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 290, clientY: 200, pointerId: 2 });
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 290, clientY: 200, pointerId: 2 });
    const expected = source.replace("startLength: 25", "startLength: 40");
    expect(useCadDocumentStore.getState().sourceText).toBe(expected);
    expect(postCanonicalSourceText).toHaveBeenCalledTimes(1);
    expect(postCanonicalSourceText.mock.calls[0]?.[0]).toBe(expected);
    act(() => useCadDocumentStore.getState().undo());
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
  });

  it.each([true, false])("#2401 chooses a precise coincident handle across curves and roles (fills=%s)", (showCanvasFills) => {
    useRealCanvas();
    const source = [
      "nui 1", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 100, y: 0)",
      "curve Pair = bezier(", "  start: A,", "  end: B,", "  startAngle: 0,", "  startLength: 50,",
      "  endAngle: 0,", "  endLength: 50,", ")",
      "curve Other = bezier(start: A, end: B, startAngle: 0, startLength: 50, endAngle: 0, endLength: 20)"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    useCadUiStore.setState({ showCanvasFills, showCanvasDraggableTargets: true });
    const { elements, compiledDocumentRevision } = useCadDocumentStore.getState();
    const pair = elements.find(element => element.name === "Pair")!;
    const other = elements.find(element => element.name === "Other")!;
    const evaluation = evaluateElements(elements);
    const canvasFocusRef = createRef<HTMLDivElement>();
    const post = vi.fn();
    render(<VSCodeDrawingCanvas evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, compiledDocumentRevision, { status: "ready" })}
      canvasFocusRef={canvasFocusRef} postCanonicalSourceText={post} currentReferencePickAuthorityFor={() => null} />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    const handle = (key: string) => viewport.querySelector(`[data-draggable-handle="${key}"]`);
    const keys = [`${pair.id}:start`, `${pair.id}:end`, `${other.id}:start`];
    for (const key of keys) expect(handle(key)?.querySelector("circle")).toHaveAttribute("cx", "300");
    const shortClick = (pointerId: number) => {
      fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 300, clientY: 200, pointerId });
      fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 300, clientY: 200, pointerId });
    };
    const options = () => Array.from(viewport.querySelectorAll('[role="option"]'));
    const highlighted = () => viewport.querySelector('[data-drag-target-highlighted="true"]')?.getAttribute("data-draggable-handle");
    shortClick(1);
    expect(options().map(node => node.id.replace("canvas-overlap-candidate-", "")).sort()).toEqual([...keys].sort());
    const visited = new Set([highlighted()]);
    for (let i = 0; i < 2; i++) {
      fireEvent.keyDown(viewport, { key: "ArrowDown" });
      visited.add(highlighted());
    }
    expect([...visited].sort()).toEqual([...keys].sort());
    fireEvent.keyDown(viewport, { key: "Escape" });
    expect(options()).toHaveLength(0);
    expect(highlighted()).toBeUndefined();
    expect(useCadUiStore.getState().selectedElementId).toBeNull();
    expect(post).not.toHaveBeenCalled();
    expect(useCadDocumentStore.getState().sourceText).toBe(source);

    shortClick(2);
    for (let i = 0; i < 3 && highlighted() !== `${pair.id}:end`; i++) fireEvent.keyDown(viewport, { key: "ArrowDown" });
    expect(highlighted()).toBe(`${pair.id}:end`);
    fireEvent.keyDown(viewport, { key: "Enter" });
    expect(highlighted()).toBe(`${pair.id}:end`);
    expect(options()).toHaveLength(0);
    expect(post).not.toHaveBeenCalled();
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 300, clientY: 200, pointerId: 3 });
    expect(viewport).toHaveClass("is-bezier-handle-dragging");
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 290, clientY: 200, pointerId: 3 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 290, clientY: 200, pointerId: 3 });
    expect(post).toHaveBeenCalledTimes(1);
    expect(useCadDocumentStore.getState().sourceText).toBe(source.replace("endLength: 50", "endLength: 60"));
  });

  it.each([false, true])("#2401/#2838 commits only a live graph-root drag (public placement origin=%s)", async (publicOrigin) => {
    useRealCanvas();
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(true, undefined, publicOrigin ? {
      source: [
        "nui 1", 'import "./module_test_lib.nui" as lib', "point A = coordinate(x: 0, y: 0)",
        "namespace Whole {", "  instance S = lib::Sample()", "}",
        "group WholePrint = Whole::*", "layout L {", "  place WholePrint(origin: Whole::S.anchor, at: (70,70)) // keep exact spelling", "}"
      ].join("\n"),
      librarySource: [
        "nui 1", "export module Sample() {", "  point Imported = coordinate(x: 50, y: 0)",
        "  export { anchor: Imported }", "}"
      ].join("\n")
    } : undefined);
    expect(fixture.compiled.diagnostics).toEqual([]);
    if (publicOrigin) {
      expect(fixture.compiled.document.layouts[0]?.placements[0]?.origin.kind).toBe("point");
    }
    const graph = fixture.runtimePresentation;
    useCadDocumentStore.getState().replaceTextDocument(fixture.source, { currentFilePath: null, dirtySinceSave: false });
    const evaluation = evaluateElements(graph.elements);
    const root = graph.elements.find(element => element.name === "A")!;
    const imported = graph.elements.find(element => element.name === "Imported")!;
    const canvasFocusRef = createRef<HTMLDivElement>();
    const post = vi.fn();
    const patch = vi.spyOn(await import("@nuinuicad/nui-language/document"), "buildModuleModelPatch");
    const acquire = vi.spyOn(await import("./multiDocumentGraphTransport"), "vscodeMultiDocumentGraphSnapshot");
    const props = { evaluation, evaluationState: makeEvaluationState(evaluation, graph.graphRevision, { status: "ready" }),
      canvasFocusRef, postCanonicalSourceText: post, currentReferencePickAuthorityFor: () => null,
      hostRootDocumentId: graph.rootDocumentId, multiDocumentRuntimePresentation: graph };
    const view = render(<VSCodeDrawingCanvas {...props} />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    const marker = (id: string) => viewport.querySelector(`[data-draggable-point="${id}"]`);
    expect(marker(root.id)).toBeNull();
    fireEvent.pointerMove(viewport, { clientX: 250, clientY: 200 });
    expect(acquire).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    act(() => useCadUiStore.getState().setShowCanvasDraggableTargets(true));
    expect(marker(root.id)).toBeInTheDocument();
    expect(marker(imported.id)).toBeNull();
    fireEvent.pointerMove(viewport, { clientX: 250, clientY: 200 });
    fireEvent.pointerMove(viewport, { clientX: 260, clientY: 200 });
    expect(acquire).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    view.rerender(<VSCodeDrawingCanvas {...props} evaluationState={{ ...props.evaluationState, isStale: true }} />);
    expect(marker(root.id)).toBeNull();
    expect(marker(imported.id)).toBeNull();
    expect(post).not.toHaveBeenCalled();
    view.rerender(<VSCodeDrawingCanvas {...props} />);
    expect(marker(root.id)).toBeInTheDocument();
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 250, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 250, clientY: 190, pointerId: 1 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: 250, clientY: 190, pointerId: 1 });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]?.[0]).toBe(fixture.source.replace("y: 0", "y: 10"));
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it.each([false,true].flatMap(markers=>["short","long","pending-long","pending-short","pending-release-short","pending-release-alt","pending-release-shift","pending-buttons","pending-leave","pending-viewport-return","pending-binding-return","cancel","blur","viewport","viewport-return","stale-return","selection-return","binding","binding-return","escape","lost","readonly"].map(action=>({markers,action}))))(
    "#2912 real saved Module coincident point click $markers $action",async({markers,action})=>{
      useRealCanvas();
      const source=["nui 1",'import "./module_test_lib.nui" as lib',"point Base = coordinate(x: 10, y: 20)","const Flag:number=7",
        "instance S = lib::Sample(base: Base)"].join("\n");
      const librarySource=["nui 1","export module Sample(base:point) {","point PrintOrigin = from(source:base)",
        "export {origin:PrintOrigin}","}"].join("\n");
      const fixture=await buildIssue1651ImportedModuleCanvasEditFixture(true,undefined,{source,librarySource});
      const {RustEvaluationProcess}=await import("../node/rustEvaluationProcess");
      const {evaluateElementsWithRust}=await import("../geometry/evaluationEngine");
      const native=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
      const evaluate=async(f:typeof fixture)=>evaluateElementsWithRust(f.compiled.document.elements,buildEvaluationOptions({
        compiledDocument:f.compiled,evaluationLimitIndex:undefined
      }),async input=>await native.request(input) as never);
      try{
        const evaluation=await evaluate(fixture),graph=fixture.runtimePresentation;
        const root=graph.elements.find(element=>element.name==="Base")!,imported=graph.elements.find(element=>element.name==="PrintOrigin")!;
        expect(evaluation.errors).toEqual([]);
        for(const id of [root.id,imported.id])expect(evaluation.computedGeometry.get(id)).toMatchObject({kind:"point",x:10,y:20});
        useCadDocumentStore.getState().replaceTextDocument(source,{currentFilePath:null,dirtySinceSave:false});
        useCadUiStore.setState({showCanvasDraggableTargets:markers,canvasViewport:DEFAULT_CANVAS_VIEWPORT});
        const canvasFocusRef=createRef<HTMLDivElement>(),post=vi.fn();
        const props={evaluation,evaluationState:makeEvaluationState(evaluation,graph.graphRevision,{status:"ready"}),
          canvasFocusRef,postCanonicalSourceText:post,currentReferencePickAuthorityFor:()=>null,
          hostRootDocumentId:graph.rootDocumentId,multiDocumentRuntimePresentation:graph};
        const view=render(<VSCodeDrawingCanvas {...props} evaluationState={action.startsWith("pending-")?{...props.evaluationState,isStale:true}:props.evaluationState}/>);
        const viewport=preparePointerCapture(canvasFocusRef.current!);
        const rows=()=>[...viewport.querySelectorAll<HTMLButtonElement>('.canvas-overlap-candidate-menu [role="option"]')];
        const down=(id:number)=>fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:260,clientY:180,pointerId:id});
        const up=(id:number,x=260,y=180)=>fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:x,clientY:y,pointerId:id});
        down(1);
        // A read-only front point is a click-only gesture; no menu, selection or Source write yet.
        expect(rows()).toHaveLength(0);
        expect(useCadUiStore.getState().selectedElementId).toBeNull();
        expect(post).not.toHaveBeenCalled();
        if(action==="long"||action==="pending-long"){
          fireEvent.pointerMove(viewport,{buttons:1,clientX:280,clientY:180,pointerId:1});
          fireEvent.pointerMove(viewport,{buttons:1,clientX:260,clientY:180,pointerId:1});
          if(action==="pending-long")view.rerender(<VSCodeDrawingCanvas {...props}/>);
          up(1);
        }else if(action==="pending-release-alt"||action==="pending-release-shift"){
          fireEvent.pointerUp(viewport,{button:0,buttons:0,clientX:260,clientY:180,pointerId:1,
            altKey:action==="pending-release-alt",shiftKey:action==="pending-release-shift"});
          view.rerender(<VSCodeDrawingCanvas {...props}/>);
        }else if(action==="pending-buttons"||action==="pending-leave"){
          if(action==="pending-buttons")fireEvent.pointerMove(viewport,{buttons:0,clientX:260,clientY:180,pointerId:1});
          else fireEvent.pointerLeave(viewport,{pointerId:1});
          view.rerender(<VSCodeDrawingCanvas {...props}/>);up(1);
        }else if(action==="cancel"){fireEvent.pointerCancel(viewport,{pointerId:1});up(1);}
        else if(action==="blur"){fireEvent.blur(window);up(1);}
        else if(action==="viewport"||action==="viewport-return"||action==="pending-viewport-return"){
          act(()=>useCadUiStore.setState({canvasViewport:{...DEFAULT_CANVAS_VIEWPORT,panX:5}}));
          if(action.endsWith("viewport-return"))act(()=>useCadUiStore.setState({canvasViewport:DEFAULT_CANVAS_VIEWPORT}));
          if(action==="pending-viewport-return")view.rerender(<VSCodeDrawingCanvas {...props}/>);
          up(1);
        }else if(action==="stale-return"){
          view.rerender(<VSCodeDrawingCanvas {...props} evaluationState={{...props.evaluationState,isStale:true}}/>);
          view.rerender(<VSCodeDrawingCanvas {...props}/>);up(1);
        }else if(action==="selection-return"){
          const {selectCanvasElement,clearCanvasSelection}=await import("../commands/selectionCommands");
          act(()=>{expect(selectCanvasElement(root.id,"replace",false,graph.elements)).toBe(true);});
          expect(useCadUiStore.getState().selectedElementId).toBe(root.id);
          act(()=>clearCanvasSelection(false));up(1);
        }else if(action==="binding"||action==="binding-return"||action==="pending-binding-return"){
          act(()=>useCadUiStore.getState().setSelectedBindingId("binding:Flag"));
          expect(useCadUiStore.getState().selectionSubject).toEqual({kind:"binding",bindingId:"binding:Flag"});
          if(action.endsWith("binding-return"))act(()=>useCadUiStore.getState().setSelectedElementId(null));
          if(action==="pending-binding-return")view.rerender(<VSCodeDrawingCanvas {...props}/>);
          up(1);
        }else if(action==="escape"){fireEvent.keyDown(viewport,{key:"Escape"});up(1);}
        else if(action==="lost"){fireEvent.lostPointerCapture(viewport,{pointerId:1});up(1);}
        else{
          if(action==="pending-release-short"){up(1);view.rerender(<VSCodeDrawingCanvas {...props}/>);}
          else {if(action==="pending-short")view.rerender(<VSCodeDrawingCanvas {...props}/>);up(1);}
          expect(rows().map(row=>row.id)).toEqual(["canvas-overlap-candidate-"+imported.id,"canvas-overlap-candidate-"+root.id]);
          fireEvent.click(rows()[action==="readonly"?0:1]!);
          expect(rows()).toHaveLength(0);
          expect(post).not.toHaveBeenCalled();
          if(action==="short"||action==="pending-short"||action==="pending-release-short"){
            down(2);
            fireEvent.pointerMove(viewport,{buttons:1,clientX:270,clientY:184,pointerId:2});up(2,270,184);
            const changed=source.replace("x: 10, y: 20","x: 20, y: 16");
            expect(post).toHaveBeenCalledTimes(1);
            expect(post.mock.calls[0]?.[0]).toBe(changed);
            const next=await buildIssue1651ImportedModuleCanvasEditFixture(true,undefined,{source:changed,librarySource});
            const updated=await evaluate(next);
            expect(updated.errors).toEqual([]);
            for(const name of ["Base","PrintOrigin"]){
              const id=next.runtimePresentation.elements.find(element=>element.name===name)!.id;
              expect(updated.computedGeometry.get(id)).toMatchObject({kind:"point",x:20,y:16});
            }
            act(()=>useCadDocumentStore.getState().undo());
            expect(useCadDocumentStore.getState().sourceText).toBe(source);
            return;
          }
          down(2);fireEvent.pointerMove(viewport,{buttons:1,clientX:270,clientY:184,pointerId:2});up(2,270,184);
        }
        expect(rows()).toHaveLength(0);expect(post).not.toHaveBeenCalled();
        expect(useCadDocumentStore.getState().sourceText).toBe(source);
      }finally{native.dispose();}
    },60000);

  it("#2401 displays only existing slot witnesses in a current partial Bezier frame", () => {
    useRealCanvas();
    const source = dragSource + [
      "", "point Knot = coordinate(x: 50, y: 10)",
      "curve Partial = bezier(start: A, end: B, startAngle: 0, startLength: 11, endAngle: 0, endLength: 18, intermediates: [knot(point: Knot, angle: 0, incoming: 9, outgoing: 14)])"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    useCadUiStore.setState({ showCanvasDraggableTargets: true });
    const { elements, compiledDocumentRevision } = useCadDocumentStore.getState();
    const curve = elements.find(element => element.name === "Partial");
    if (curve?.type !== "bezierCurve") throw new Error("Missing partial-frame control");
    const complete = evaluateElements(elements);
    const geometry = complete.preMutationGeometry?.get(curve.id);
    if (geometry?.kind !== "bezierCurve") throw new Error("Missing evaluated Bezier");
    const preMutationGeometry = new Map(complete.preMutationGeometry);
    // A current result can carry the curve while lacking an intermediate
    // handle's exact evaluated slot witness. Do not infer it from model shape.
    preMutationGeometry.set(curve.id, { ...geometry, intermediateHandleParameters: [] } as typeof geometry);
    const partial = { ...complete, preMutationGeometry };
    const canvasFocusRef = createRef<HTMLDivElement>();
    const post = vi.fn();
    const props = { canvasFocusRef, postCanonicalSourceText: post, currentReferencePickAuthorityFor: () => null };
    const view = render(<VSCodeDrawingCanvas {...props} evaluation={partial}
      evaluationState={makeEvaluationState(partial, compiledDocumentRevision, { status: "ready" })} />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    const ids = () => Array.from(viewport.querySelectorAll(`[data-draggable-handle^="${curve.id}:"]`))
      .map(element => element.getAttribute("data-draggable-handle"));
    expect(ids()).toEqual([`${curve.id}:start`, `${curve.id}:end`]);
    view.rerender(<VSCodeDrawingCanvas {...props} evaluation={complete}
      evaluationState={makeEvaluationState(complete, compiledDocumentRevision, { status: "ready" })} />);
    expect(ids()).toHaveLength(4);
    view.rerender(<VSCodeDrawingCanvas {...props} evaluation={complete}
      evaluationState={makeEvaluationState(complete, compiledDocumentRevision, { status: "ready", isStale: true })} />);
    expect(ids()).toHaveLength(0);
    expect(post).not.toHaveBeenCalled();
  });

  it("#2401 hidden ordinary points admit only the eligible root drag and preserve its Layer and Undo", () => {
    useRealCanvas();
    const source = [
      "nui 1", "layer Guide", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 20, y: 0)",
      "line AB = segment(start: A, end: B)", "point Locked = onLine(from: AB#start, distance: 1)",
      "point P in Guide = coordinate( // retain", "  x: 10,", "  y: 20,", ")"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    useCadUiStore.setState({ showCanvasPoints: false, canvasViewport: { ...DEFAULT_CANVAS_VIEWPORT, zoom: 2 } });
    const { elements, compiledDocumentRevision } = useCadDocumentStore.getState();
    const id = (name: string) => elements.find(element => element.name === name)!.id;
    const evaluation = evaluateElements(elements);
    const canvasFocusRef = createRef<HTMLDivElement>();
    const postCanonicalSourceText = vi.fn();
    render(<VSCodeDrawingCanvas evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, compiledDocumentRevision, { status: "ready" })}
      canvasFocusRef={canvasFocusRef} postCanonicalSourceText={postCanonicalSourceText}
      currentReferencePickAuthorityFor={() => null} />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    const marker = (name: string) => viewport.querySelector(`[data-draggable-point="${id(name)}"]`);
    expect(marker("P")).toBeNull();
    act(() => useCadUiStore.getState().setShowCanvasDraggableTargets(true));
    expect(marker("P")).toBeInTheDocument();
    expect(marker("Locked")).toBeNull();
    const x = Number(marker("P")!.getAttribute("cx")), y = Number(marker("P")!.getAttribute("cy"));
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: x, clientY: y, pointerId: 2 });
    expect(viewport).toHaveClass("is-point-dragging");
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: x + 10, clientY: y, pointerId: 2 });
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: x + 10, clientY: y, pointerId: 2 });
    expect(useCadDocumentStore.getState().sourceText).toBe(source.replace("x: 10", "x: 15"));
    expect(postCanonicalSourceText).toHaveBeenCalledTimes(1);
    act(() => useCadDocumentStore.getState().undo());
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
  });

  it.each([
    ["start", "startLength", 12], ["end", "endLength", 18],
    ["incoming", "incoming", 9], ["outgoing", "outgoing", 14]
  ] as const)("#2401 routes an unselected %s role to its exact authored parameter", (role, parameter, originalLength) => {
    useRealCanvas();
    const source = [
      "nui 1", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 100, y: 0)",
      "point Knot = coordinate(x: 45, y: 0)", "point X = coordinate(x: 0, y: 40)",
      "point Y = coordinate(x: 100, y: 40)",
      "curve Main = bezier(start: A, end: B, startAngle: 0, startLength: 12, endAngle: 0, endLength: 18, intermediates: [knot(point: Knot, angle: 0, incoming: 9, outgoing: 14)])",
      "curve Other = bezier(start: X, end: Y, startAngle: 0, startLength: 20, endAngle: 0, endLength: 20)"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const { elements, compiledDocumentRevision } = useCadDocumentStore.getState();
    const curve = elements.find(element => element.name === "Main")!;
    const other = elements.find(element => element.name === "Other")!;
    const evaluation = evaluateElements(elements);
    const canvasFocusRef = createRef<HTMLDivElement>();
    const postCanonicalSourceText = vi.fn();
    render(<VSCodeDrawingCanvas evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, compiledDocumentRevision, { status: "ready" })}
      canvasFocusRef={canvasFocusRef} postCanonicalSourceText={postCanonicalSourceText}
      currentReferencePickAuthorityFor={() => null} />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    act(() => useCadUiStore.getState().setShowCanvasDraggableTargets(true));
    expect(viewport.querySelectorAll(`[data-draggable-handle^="${other.id}:"]`)).toHaveLength(2);
    const handles = Array.from(viewport.querySelectorAll(`[data-draggable-handle^="${curve.id}:"]`));
    expect(handles).toHaveLength(4);
    const target = handles.find(element => element.getAttribute("data-draggable-handle")!.split(":").includes(role));
    expect(target).toBeDefined();
    const line = target!.querySelector("line")!;
    const x = Number(line.getAttribute("x2")), y = Number(line.getAttribute("y2"));
    const direction = Math.sign(x - Number(line.getAttribute("x1")));
    expect(Math.abs(x - Number(line.getAttribute("x1")))).toBe(originalLength);
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: x, clientY: y, pointerId: 6 });
    expect(viewport).toHaveClass("is-bezier-handle-dragging");
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: x + 5 * direction, clientY: y, pointerId: 6 });
    fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: x + 5 * direction, clientY: y, pointerId: 6 });
    expect(postCanonicalSourceText).toHaveBeenCalledTimes(1);
    const committed = useCadDocumentStore.getState().sourceText;
    for (const [key, value] of [["startLength", 12], ["endLength", 18], ["incoming", 9], ["outgoing", 14]] as const) {
      const main = committed.slice(committed.indexOf("curve Main"), committed.indexOf("curve Other"));
      expect(main).toContain(`${key}: ${key === parameter ? value + 5 : value}`);
    }
    expect(committed.split("\n").at(-1)).toBe(source.split("\n").at(-1));
    act(() => useCadDocumentStore.getState().undo());
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
  });

  it.each([
    { dragType: "point", end: "pointercancel" },
    { dragType: "handle", end: "lostpointercapture" },
    { dragType: "point", end: "Escape" },
    { dragType: "handle", end: "Source edit" }
  ])("discards $dragType projection and a late release after $end", ({ dragType, end }) => {
    const drawing = useRealCanvas();
    useCadDocumentStore.getState().replaceTextDocument(dragSource, { currentFilePath: null, dirtySinceSave: false });
    const { elements, compiledDocumentRevision } = useCadDocumentStore.getState();
    const evaluation = evaluateElements(elements);
    const postCanonicalSourceText = vi.fn();
    const canvasFocusRef = createRef<HTMLDivElement>();
    render(<VSCodeDrawingCanvas
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, compiledDocumentRevision, { status: "ready" })}
      canvasFocusRef={canvasFocusRef}
      postCanonicalSourceText={postCanonicalSourceText}
      currentReferencePickAuthorityFor={() => null}
      canvasGridSettings={{ ...DEFAULT_CANVAS_GRID_SETTINGS, snapEnabled: true, spacingMm: 10 }}
    />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    if (dragType === "handle") {
      const curve = elements.find((element) => element.name === "Bend")!;
      act(() => useCadUiStore.getState().setSelectedElementId(curve.id));
    }
    const startX = dragType === "point" ? 250 : 275;
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: startX, clientY: 200, pointerId: 1 });
    const moved = { clientX: startX + 13, clientY: 205, pointerId: 1 };
    drawing.arc.mockClear();
    fireEvent.pointerMove(viewport, { ...moved, buttons: 1 });
    if (dragType === "point") {
      expect(drawing.arc.mock.calls.some(([x, y]) => x === 260 && y === 210)).toBe(true);
    }
    const expectedSource = end === "Source edit" ? dragSource.replace("endLength: 20", "endLength: 30") : dragSource;
    if (end === "Source edit") {
      act(() => useCadDocumentStore.getState().commitText(expectedSource, "editor", { cursorLineAtBurstStart: null }));
    } else if (end === "Escape") {
      fireEvent.keyDown(viewport, { key: "Escape" });
    } else if (end === "pointercancel") {
      fireEvent.pointerCancel(viewport, moved);
    } else {
      fireEvent.lostPointerCapture(viewport, moved);
    }
    expect(viewport).not.toHaveClass("is-point-dragging");
    expect(viewport).not.toHaveClass("is-bezier-handle-dragging");
    fireEvent.pointerUp(viewport, { ...moved, buttons: 0 });
    expect(postCanonicalSourceText).not.toHaveBeenCalled();
    expect(useCadDocumentStore.getState().sourceText).toBe(expectedSource);
    expect(useCadDocumentStore.getState().previewElements).toBeNull();
  });

  it.each(["coordinate", "offset", "handle", "end handle", "snapped Shift point"] as const)("#2227 keeps the released %s in every draw until its formal frame", (kind) => {
    const drawing = useRealCanvas();
    const handleDrag = kind === "handle" || kind === "end handle";
    const snappedShift = kind === "snapped Shift point";
    const source = kind === "offset" ? dragSource.replace(
      "point A = coordinate(x: 0, y: 0)",
      "point Base = coordinate(x: -30, y: 0)\npoint A = offset(from: Base, dx: 30, dy: 0)"
    ) : dragSource;
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const original = useCadDocumentStore.getState();
    const evaluated = evaluateElements(original.elements);
    expect(evaluated.errors).toEqual([]);
    const canvasFocusRef = createRef<HTMLDivElement>();
    const postCanonicalSourceText = vi.fn();
    const props = { canvasFocusRef, postCanonicalSourceText, currentReferencePickAuthorityFor: () => null,
      ...(snappedShift ? { canvasGridSettings: { ...DEFAULT_CANVAS_GRID_SETTINGS, snapEnabled: true, spacingMm: 10 } } : {})
    };
    const view = render(<VSCodeDrawingCanvas {...props} evaluation={evaluated}
      evaluationState={makeEvaluationState(evaluated, original.compiledDocumentRevision, { status: "ready" })} />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    if (handleDrag) {
      const bend = original.elements.find(element => element.name === "Bend")!;
      act(() => useCadUiStore.getState().setSelectedElementId(bend.id));
    }
    const calls = handleDrag ? drawing.bezierCurveTo : drawing.arc;
    const x0 = kind === "handle" ? 275 : kind === "end handle" ? 330 : 250;
    const controlIndex = kind === "end handle" ? 2 : 0;
    const coords = (call: number[]) => [
      Number(call[controlIndex].toFixed(3)), Number(call[controlIndex + 1].toFixed(3))
    ];
    const pos = () => calls.mock.calls.map(coords);
    const assertReleaseFrames = () => {
      const frames = drawing.clearRect.mock.invocationCallOrder;
      expect(frames.length).toBeGreaterThan(0);
      const inFrame = (order: number, frame: number, i: number) => order > frame && order < (frames[i + 1] ?? Infinity);
      frames.forEach((frame, i) => {
        const target = pos().filter((_, j) => inFrame(calls.mock.invocationCallOrder[j]!, frame, i));
        const surroundingPoints = drawing.arc.mock.calls.filter((_, j) => inFrame(drawing.arc.mock.invocationCallOrder[j]!, frame, i));
        expect(target).toContainEqual([x0 + releaseDelta, 200]);
        expect(target).not.toContainEqual([x0, 200]);
        expect(surroundingPoints.some(([x, y]) => x === 350 && y === 200)).toBe(true);
      });
    };
    const clearFrames = () => {
      drawing.clearRect.mockClear();
      drawing.arc.mockClear();
      drawing.bezierCurveTo.mockClear();
    };
    const releaseDelta = snappedShift ? 20 : 22;
    expect(pos()).toContainEqual([x0, 200]);
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: x0, clientY: 200, pointerId: 1 });
    calls.mockClear();
    if (snappedShift) fireEvent.keyDown(viewport, { key: "Shift", shiftKey: true });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: x0 + 15, clientY: 200, pointerId: 1, shiftKey: snappedShift });
    expect(pos()).toContainEqual([x0 + (snappedShift ? 20 : 15), 200]);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();

    clearFrames();
    fireEvent.pointerUp(viewport, {
      buttons: 0, clientX: x0 + 22, clientY: snappedShift ? 190 : 200, pointerId: 1, shiftKey: snappedShift
    });
    assertReleaseFrames();
    const committed = useCadDocumentStore.getState();
    expect(postCanonicalSourceText).toHaveBeenCalledExactlyOnceWith(committed.sourceText);
    if (kind === "offset") {
      expect(committed.sourceText).toMatch(/point A = offset\(\s*from: Base,\s*dx: 52,\s*dy: 0,?\s*\)/);
    }
    const pending = emptyEvaluationResult([]);
    clearFrames();
    view.rerender(<VSCodeDrawingCanvas {...props} evaluation={pending}
      evaluationState={makeEvaluationState(pending, committed.compiledDocumentRevision)} />);
    assertReleaseFrames();

    const completed = evaluateElements(committed.elements);
    calls.mockClear();
    view.rerender(<VSCodeDrawingCanvas {...props} evaluation={completed}
      evaluationState={makeEvaluationState(completed, committed.compiledDocumentRevision, { status: "ready" })} />);
    const formal = pos();
    expect(formal).toContainEqual([x0 + releaseDelta, 200]);

  });

  it.each(["accepted", "rejected"] as const)("#2227 keeps the provisional target render-only until an exact Host outcome (%s)", (outcome) => {
    const drawing = useRealCanvas();
    const source = dragSource;
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const original = useCadDocumentStore.getState();
    const baseEvaluation = evaluateElements(original.elements);
    const canvasFocusRef = createRef<HTMLDivElement>();
    const observedDraw = vi.fn();
    const post = vi.fn();
    type HostStatus = NonNullable<ComponentProps<typeof VSCodeDrawingCanvas>["canvasDragReleaseHostStatus"]>;
    let publish!: (status: HostStatus | null) => void;
    let receipt!: HostStatus;
    const Harness = ({ evaluation, revision, version }: { evaluation: typeof baseEvaluation; revision: number; version: number }) => {
      const [status, setStatus] = useState<HostStatus | null>(null);
      publish = setStatus;
      const graphIdentity = version === 11 ? { hostDocumentUri: "file:///test.nui", graphRevision: 42, sourceRevision: revision } : null;
      return <VSCodeDrawingCanvas
        hostRootDocumentId="file:///test.nui"
        feedbackGraphIdentity={graphIdentity}
        verifiedLocalFrameGraphAssociation={graphIdentity && { graphIdentity, normalizedSource: useCadDocumentStore.getState().sourceText }}
        canvasFocusRef={canvasFocusRef}
        currentReferencePickAuthorityFor={() => null}
        evaluation={evaluation}
        evaluationState={makeEvaluationState(evaluation, revision, { status: "ready" })}
        documentVersion={version}
        suppressUnverifiedGeometry={status !== null && status.authoritativeDocumentVersion === null}
        postCanonicalSourceText={post}
        onProductionDrawCompleted={observedDraw}
        canvasDragReleaseHostStatus={status}
        postTrackedGeometryRelease={(sourceText, operationId) => {
          const doc = useCadDocumentStore.getState();
          receipt = {
            operationId, expectedDocumentVersion: version, authoritativeDocumentVersion: null,
            acknowledgedDocumentVersion: null, sourceText, sourceRevision: doc.currentSourceRevision,
            documentEpoch: 0,
            rootDocumentId: "file:///test.nui",
            baseEvaluationRevision: original.compiledDocumentRevision,
            baseEvaluationRequestRevision: original.compiledDocumentRevision,
            target: { elementId: original.elements.find(element => element.name === "A")!.id }
          };
          setStatus(receipt);
          return true;
        }}
      />;
    };
    const view = render(<Harness evaluation={baseEvaluation} revision={original.compiledDocumentRevision} version={10} />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 250, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 265, clientY: 200, pointerId: 1 });
    observedDraw.mockClear();
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 272, clientY: 200, pointerId: 1 });
    const committed = useCadDocumentStore.getState();
    expect(post).not.toHaveBeenCalled();
    expect(receipt.sourceText).toBe(committed.sourceText);
    expect(observedDraw).toHaveBeenLastCalledWith(expect.objectContaining({ isProjectedDraw: true, isCurrentDraw: false }));
    const formal = evaluateElements(committed.elements);
    observedDraw.mockClear();
    view.rerender(<Harness evaluation={formal} revision={committed.compiledDocumentRevision} version={10} />);
    expect(observedDraw).toHaveBeenLastCalledWith(expect.objectContaining({ isProjectedDraw: true, isCurrentDraw: false }));

    drawing.arc.mockClear();
    if (outcome === "rejected") {
      act(() => {
        publish(null);
        useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
      });
      const restored = useCadDocumentStore.getState();
      view.rerender(<Harness evaluation={evaluateElements(restored.elements)} revision={restored.compiledDocumentRevision} version={10} />);
      expect(drawing.arc.mock.calls.some(([x, y]) => x === 250 && y === 200)).toBe(true);
      expect(observedDraw).toHaveBeenLastCalledWith(expect.objectContaining({ isProjectedDraw: false }));
    } else {
      act(() => publish({ ...receipt, acknowledgedDocumentVersion: 11 }));
      expect(observedDraw).toHaveBeenLastCalledWith(expect.objectContaining({ isProjectedDraw: true }));
      act(() => publish({ ...receipt, acknowledgedDocumentVersion: 11, authoritativeDocumentVersion: 11, committedGraphRevision: 42 }));
      view.rerender(<Harness evaluation={formal} revision={committed.compiledDocumentRevision} version={11} />);
      expect(drawing.arc.mock.calls.some(([x, y]) => x === 272 && y === 200)).toBe(true);
      expect(drawing.arc.mock.calls.some(([x, y]) => x === 250 && y === 200)).toBe(false);
      expect(observedDraw).toHaveBeenLastCalledWith(expect.objectContaining({ isProjectedDraw: false, isCurrentDraw: true }));
    }
  });

  it("retains the previous root-only drawing after a committed point drag", () => {
    const drawing = useRealCanvas();
    const source = [
      "nui 1",
      "",
      "// A and B",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 0,",
      ")",
      "point B = coordinate(x: 100, y: 0)"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const state = useCadDocumentStore.getState();
    const evaluation = evaluateElements(state.elements);
    expect(evaluation.errors).toEqual([]);
    const canvasFocusRef = createRef<HTMLDivElement>();
    const postCanonicalSourceText = vi.fn();
    const props = { canvasFocusRef, postCanonicalSourceText, currentReferencePickAuthorityFor: () => null };
    const view = render(<VSCodeDrawingCanvas
      {...props}
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, state.compiledDocumentRevision, { status: "ready" })}
    />);
    expect(drawing.arc.mock.calls.some(([x, y]) => x === 350 && y === 200)).toBe(true);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 250, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 265, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 265, clientY: 200, pointerId: 1 });
    const committed = useCadDocumentStore.getState();
    expect(committed.sourceText).toBe(source.replace("x: 0", "x: 15"));
    expect(postCanonicalSourceText).toHaveBeenCalledExactlyOnceWith(committed.sourceText);

    const pending = emptyEvaluationResult([]);
    drawing.arc.mockClear();
    view.rerender(<VSCodeDrawingCanvas
      {...props}
      evaluation={pending}
      evaluationState={makeEvaluationState(pending, committed.compiledDocumentRevision)}
    />);
    expect(drawing.arc.mock.calls.some(([x, y]) => x === 350 && y === 200)).toBe(true);

    const completed = evaluateElements(committed.elements);
    drawing.arc.mockClear();
    view.rerender(<VSCodeDrawingCanvas
      {...props}
      evaluation={completed}
      evaluationState={makeEvaluationState(completed, committed.compiledDocumentRevision, { status: "ready" })}
    />);
    expect(drawing.arc.mock.calls.some(([x, y]) => x === 265 && y === 200)).toBe(true);
  });

  it("#2227 keeps a released Bezier control while an actual imported Module graph is replaced", async () => {
    const drawing = useRealCanvas();
    const dependency = await buildIssue1651ImportedModuleCanvasEditFixture(true);
    const source = dependency.source + "\n" + dragSource.split("\n").slice(2).join("\n");
    const rootId = documentIdFromHost(dependency.runtimePresentation.rootDocumentId);
    const libraryId = documentIdFromHost("file:///workspace/module_test_lib.nui");
    const createGraph = async (normalizedSource: string, revision: number) => {
      const graph = await buildMultiDocumentImportGraph({
        root: { kind: "root-current", documentId: rootId, normalizedSource, sourceRevision: revision },
        declarationContributors: [moduleDeclarationContributor],
        loader: { loadSavedDependency: async () => ({
          status: "loaded",
          snapshot: {
            kind: "dependency-saved", documentId: libraryId, normalizedSource: dependency.librarySource,
            savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:fixture-2227")
          }
        }) }
      });
      expect(graph.valid).toBe(true);
      const moduleRuntimeContext = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
      const root = graph.nodes.get(rootId)!;
      const compiled = compileDslDocument(normalizedSource, {
        preparsed: root.artifact.parsed, assignedStatementIds: root.artifact.statementIdByStatementIndex,
        sourceRevision: revision, moduleRuntimeContext
      });
      expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const projected = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision: revision });
      if (!projected) throw new Error("Expected valid imported runtime");
      return canvasRuntimePresentationFor(projected);
    };
    const graph = await createGraph(source, 41);
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const evaluation = evaluateElements(graph.elements);
    expect(evaluation.errors).toEqual([]);
    const canvasFocusRef = createRef<HTMLDivElement>();
    const postCanonicalSourceText = vi.fn();
    const props = { canvasFocusRef, postCanonicalSourceText, currentReferencePickAuthorityFor: () => null,
      hostRootDocumentId: graph.rootDocumentId };
    const view = render(<VSCodeDrawingCanvas {...props} evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, graph.graphRevision, { status: "ready" })}
      multiDocumentRuntimePresentation={graph} />);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    const bend = graph.elements.find(e => e.name === "Bend")!;
    act(() => { expect(mocks.hostAdapter!.selectElement(bend.id, "replace")).toBe(true); });
    expect(viewport.querySelector(".overlay-bezier-handle-point")).toHaveAttribute("cx", "275");
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 275, clientY: 200, pointerId: 1 });
    expect(viewport).toHaveClass("is-bezier-handle-dragging");
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 290, clientY: 200, pointerId: 1 });
    drawing.bezierCurveTo.mockClear();
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 297, clientY: 200, pointerId: 1 });
    expect(postCanonicalSourceText, JSON.stringify({ error: useCadUiStore.getState().commandErrorMessage, source: useCadDocumentStore.getState().sourceText })).toHaveBeenCalledTimes(1);
    expect(drawing.bezierCurveTo.mock.calls.some(([x, y]) => x === 297 && y === 200)).toBe(true);
    expect(drawing.bezierCurveTo.mock.calls.some(([x, y]) => x === 275 && y === 200)).toBe(false);

    const pending = emptyEvaluationResult([]);
    drawing.bezierCurveTo.mockClear();
    view.rerender(<VSCodeDrawingCanvas {...props} evaluation={pending} awaitingHostGraph
      evaluationState={makeEvaluationState(pending, useCadDocumentStore.getState().compiledDocumentRevision)} />);
    expect(drawing.bezierCurveTo.mock.calls.some(([x, y]) => x === 275 && y === 200)).toBe(false);

    const completed = await createGraph(useCadDocumentStore.getState().sourceText, 42);
    const formal = evaluateElements(completed.elements);
    expect(formal.errors).toEqual([]);
    drawing.bezierCurveTo.mockClear();
    view.rerender(<VSCodeDrawingCanvas {...props} evaluation={formal}
      evaluationState={makeEvaluationState(formal, completed.graphRevision, { status: "ready" })}
      multiDocumentRuntimePresentation={completed} />);
    expect(drawing.bezierCurveTo.mock.calls.some(([x, y]) => x === 297 && y === 200)).toBe(true);
  });

  it("draws the previous imported-Module frame while the next graph evaluation is pending after release", async () => {
    const drawing = useRealCanvas();
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(true);
    useCadDocumentStore.getState().replaceTextDocument(fixture.source, { currentFilePath: null, dirtySinceSave: false });
    const graph = fixture.runtimePresentation;
    const evaluation = evaluateElements(graph.elements);
    expect(evaluation.errors).toEqual([]);
    const canvasFocusRef = createRef<HTMLDivElement>();
    const postCanonicalSourceText = vi.fn();
    const props = {
      canvasFocusRef,
      postCanonicalSourceText,
      currentReferencePickAuthorityFor: () => null,
      hostRootDocumentId: graph.rootDocumentId
    };
    const view = render(<VSCodeDrawingCanvas
      {...props}
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, graph.graphRevision, { status: "ready" })}
      multiDocumentRuntimePresentation={graph}
    />);
    expect(drawing.arc.mock.calls.some(([x, y]) => x === 300 && y === 200)).toBe(true);
    const viewport = preparePointerCapture(canvasFocusRef.current!);
    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 250, clientY: 200, pointerId: 2 });
    fireEvent.pointerMove(viewport, { buttons: 1, clientX: 265, clientY: 200, pointerId: 2 });
    expect(useCadDocumentStore.getState().previewElements).not.toBeNull();
    fireEvent.pointerCancel(viewport, { clientX: 265, clientY: 200, pointerId: 2 });
    expect(useCadDocumentStore.getState().previewElements).toBeNull();
    expect(useCadDocumentStore.getState().sourceText).toBe(fixture.source);
    expect(postCanonicalSourceText).not.toHaveBeenCalled();

    fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: 250, clientY: 200, pointerId: 1 });
    for (const x of [260, 265]) {
      drawing.arc.mockClear();
      fireEvent.pointerMove(viewport, { buttons: 1, clientX: x, clientY: 200, pointerId: 1 });
      expect(drawing.arc.mock.calls.some(([px, y]) => px === x && y === 200)).toBe(true);
      expect(drawing.arc.mock.calls.some(([px, y]) => px === 300 && y === 200)).toBe(true);
    }
    fireEvent.pointerUp(viewport, { buttons: 0, clientX: 265, clientY: 200, pointerId: 1 });
    expect(postCanonicalSourceText).toHaveBeenCalledTimes(1);

    const pending = emptyEvaluationResult([]);
    drawing.arc.mockClear();
    view.rerender(<VSCodeDrawingCanvas
      {...props}
      evaluation={pending}
      evaluationState={makeEvaluationState(pending, useCadDocumentStore.getState().compiledDocumentRevision, { status: "ready" })}
      awaitingHostGraph
    />);
    expect(drawing.arc.mock.calls.some(([x, y]) => x === 300 && y === 200)).toBe(true);
    expect(drawing.arc.mock.calls.some(([x, y]) => x === 265 && y === 200)).toBe(true);
    expect(drawing.arc.mock.calls.some(([x, y]) => x === 250 && y === 200)).toBe(false);
    const imported = graph.elements.find((element) => element.name === "Imported");
    expect(imported).toBeDefined();
    expect(mocks.hostAdapter?.selectElement(imported!.id, "replace")).toBe(false);

    const next = { ...graph, graphRevision: graph.graphRevision + 1 };
    drawing.arc.mockClear();
    view.rerender(<VSCodeDrawingCanvas
      {...props}
      evaluation={pending}
      evaluationState={makeEvaluationState(pending, next.graphRevision)}
      multiDocumentRuntimePresentation={next}
    />);
    expect(drawing.arc.mock.calls.some(([x, y]) => x === 300 && y === 200)).toBe(true);

    drawing.arc.mockClear();
    view.rerender(<VSCodeDrawingCanvas
      {...props}
      hostRootDocumentId="file:///workspace/another.nui"
      evaluation={evaluation}
      evaluationState={makeEvaluationState(evaluation, graph.graphRevision, { status: "ready" })}
      multiDocumentRuntimePresentation={graph}
    />);
    expect(drawing.arc).not.toHaveBeenCalled();
  });


it("#2949 uses the exact compiler input stage for a registered Canvas tangent-point drag",()=>{
 useRealCanvas();
 const source=["nui 1","point A = coordinate(x: 0, y: 0)","point B = coordinate(x: 100, y: 0)",
 "line Rail = segment(start: A, end: B)","point Target = tangentOffset(line: Rail, base: A, angle: 90, distance: 20)",
 "move Rail(from: (0, 0), to: (0, 0), angleDeg: 180)"].join("\n");
 useCadDocumentStore.getState().replaceTextDocument(source,{currentFilePath:null,dirtySinceSave:false,stagedRootScalarReferenceRoles:true});
 const state=useCadDocumentStore.getState();
 const evaluate=(current:typeof state)=>evaluateElements(current.doc.document.elements,buildEvaluationOptions({compiledDocument:current.doc,evaluationLimitIndex:undefined}));
 const evaluation=evaluate(state);
 expect(evaluation.errors).toEqual([]);
 const target=state.elements.find(element=>element.name==="Target")!;
 expect(evaluation.computedGeometry.get(target.id)).toMatchObject({kind:"point",y:20});
 const canvasFocusRef=createRef<HTMLDivElement>(),postCanonicalSourceText=vi.fn();
 render(<VSCodeDrawingCanvas evaluation={evaluation}
   evaluationState={makeEvaluationState(evaluation,state.compiledDocumentRevision,{status:"ready"})}
   canvasFocusRef={canvasFocusRef} postCanonicalSourceText={postCanonicalSourceText}
   currentReferencePickAuthorityFor={()=>null}/>);
 const viewport=preparePointerCapture(canvasFocusRef.current!);
 fireEvent.pointerDown(viewport,{button:0,buttons:1,clientX:250,clientY:180,pointerId:2949});
 fireEvent.pointerMove(viewport,{buttons:1,clientX:265,clientY:180,pointerId:2949});
 expect(postCanonicalSourceText).not.toHaveBeenCalled();
 fireEvent.pointerUp(viewport,{buttons:0,clientX:265,clientY:180,pointerId:2949});
 const committed=useCadDocumentStore.getState();
 expect(postCanonicalSourceText).toHaveBeenCalledExactlyOnceWith(committed.sourceText);
 const point=evaluate(committed).computedGeometry.get(target.id);
 if(point?.kind!=="point")throw Error("missing committed point");
 expect(point.x).toBeCloseTo(15,8);expect(point.y).toBeCloseTo(20,8);
 act(()=>useCadDocumentStore.getState().undo());
 expect(useCadDocumentStore.getState().sourceText).toBe(source);
});

});
