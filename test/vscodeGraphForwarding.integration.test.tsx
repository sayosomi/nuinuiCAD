import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from "vitest";
import {
  analyzeDslLintDiagnostics, compileDslDocument, createModuleRuntimeContext,
  geometryValueOccurrenceKey, sourceOwnerForRuntimeElementId
} from "@nuinuicad/nui-language";
import { compileFreshCanonicalText, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph,
  documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { worldToScreen } from "../src/geometry/viewport";
import {
  canvasPresentationEligibleElementIds, effectiveCanvasVisibleElementIds, visibleCanvasDrawingBounds
} from "../src/geometry/canvasDrawingBounds";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import * as evaluationEngine from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { buildRustEvaluationInput, type EvaluateDocumentInput } from "../src/geometry/rustEvaluationInput";
import { useEvaluationEngine } from "../src/geometry/useEvaluationEngine";
import type { EvaluationResult } from "../src/types/geometry";
import { initialCadDocumentState, useCadDocumentStore } from "../src/state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../src/state/cadUiStore";
import { VSCodeApp } from "../src/vscode/VSCodeApp";
import * as vscode from "vscode";
import { createVscodeModuleMultiDocumentHost } from "../vscode-extension/src/moduleMultiDocumentHost";
import { observeVscodeMultiDocumentGraphPhases, type VscodeMultiDocumentDiagnosticSnapshot } from "../vscode-extension/src/multiDocumentHost";
import { VscodeWebviewSessionRegistry } from "../src/vscode/vscodeWebviewSession";
import { setVscodeWebviewApi } from "../src/vscode/vscodeWebviewApiContext";
import type { CanvasHostAdapter } from "../src/components/canvasHostAdapter";
import { SurfaceFeedbackDiagnostics } from "../vscode-extension/src/surfaceFeedbackDiagnostics";
import {
  vscodeMultiDocumentGraphSnapshot,
  type VscodeMultiDocumentGraphPublication
} from "../src/vscode/multiDocumentGraphTransport";
import {
  projectVscodeMultiDocumentCanvasIdentity,
  projectVscodeMultiDocumentCanvasRuntime
} from "../src/vscode/multiDocumentRuntimeTransport";
import { VscodeRustTransport } from "../src/vscode/vscodeRustTransport";
import {
  buildIssue1651ImportedModuleCanvasEditFixture,
  issue1651DocumentVersion,
  issue1651RootDocumentUri
} from "../src/vscode/testSupport/issue1651ImportedModuleCanvasEditFixture";
import type { VscodeToExtensionMessage } from "../src/vscode/protocol";
import { createRustStdioParityClient, normalizeParityPayload } from "./evaluationParitySupport";
import type { ComponentType } from "react";

const authoredCanvas = vi.hoisted(() => ({ enabled: false }));
vi.mock("@nuinuicad/nui-language/document", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nuinuicad/nui-language/document")>();
  return { ...actual, compileFreshCanonicalText: (...args: Parameters<typeof actual.compileFreshCanonicalText>) =>
    authoredCanvas.enabled ? actual.compileFreshCanonicalText(args[0], true) : actual.compileFreshCanonicalText(...args)
  };
});

const canvas = vi.hoisted(() => ({
  evaluation: null as EvaluationResult | null,
  evaluateReferencePickCandidate: null as ((compiled: LastGoodDslDocument) => Promise<EvaluationResult>) | null,
  props: null as Record<string, unknown> | null,
  renderProductionCanvas: false,
  productionCanvas: null as ComponentType<Record<string, unknown>> | null,
  hitTestKinds: [] as string[],
  currentDrawingPresentation: null as {
    elementNames: string[];
    geometry: Array<{
      name: string;
      kind: string;
      x?: number;
      y?: number;
      start?: { x: number; y: number };
      end?: { x: number; y: number };
      length?: number;
    }>;
    evaluationStatus?: string;
    evaluationIsStale?: boolean;
  } | null,
  readProductionFrameText: null as (() => string[]) | null,
  productionFrames: [] as Array<{
    paintedText?: string[];
    drawablePrimitiveCount: number;
    isCurrentDraw: boolean;
    isProjectedDraw: boolean;
    elementNames: string[];
    geometry: Array<{
      name: string;
      kind: string;
      x?: number;
      y?: number;
      start?: { x: number; y: number };
      end?: { x: number; y: number };
      length?: number;
    }>;
    evaluationStatus?: string;
    evaluationIsStale?: boolean;
    hostRootDocumentId?: string | null;
    hostDocumentEpoch?: number;
    documentVersion?: number | null;
  }>
}));
type HostTestUri = { scheme: string; fsPath: string; toString: () => string };
type HostTestDocument = {
  uri: HostTestUri;
  fileName: string;
  version: number;
  isDirty: boolean;
  getText: () => string;
  offsetAt: (position: { line: number; character: number }) => number;
  positionAt: (offset: number) => { line: number; character: number };
};
const vscodeHost = vi.hoisted(() => ({
  fileAutoSave: "off" as "off" | "afterDelay",
  fileAutoSaveDelay: 1000,
  documents: [] as HostTestDocument[],
  files: new Map<string, Uint8Array>(),
  surfaceDiagnosticCollections: [] as Array<{
    name: string;
    entries: Map<string, readonly unknown[]>;
    set: (uri: HostTestUri, diagnostics: readonly unknown[]) => void;
    delete: (uri: HostTestUri) => void;
    clear: () => void;
    dispose: () => void;
  }>,
  statusBarItems: [] as Array<{
    text: string;
    tooltip: string | undefined;
    visible: boolean;
    show: ReturnType<typeof vi.fn>;
    hide: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }>,
  textDocumentContentProviders: new Map<string, { provideTextDocumentContent: (uri: { toString: () => string }) => string }>(),
  openListeners: [] as Array<(document: HostTestDocument) => void>,
  changeListeners: [] as Array<(event: { document: HostTestDocument; contentChanges?: readonly unknown[] }) => void>,
  saveListeners: [] as Array<(document: HostTestDocument) => void>,
  closeListeners: [] as Array<(document: HostTestDocument) => void>,
  watcherChangeListeners: [] as Array<(uri: HostTestUri) => void>,
  watcherCreateListeners: [] as Array<(uri: HostTestUri) => void>,
  watcherDeleteListeners: [] as Array<(uri: HostTestUri) => void>
}));
const drawingSurface = vi.hoisted(() => ({ props: null as {
  hostAdapter: CanvasHostAdapter;
  evaluation: EvaluationResult;
  evaluationState?: { evaluationRevision?: number; isStale?: boolean; status?: string };
} | null,
productionRenderer: null as ComponentType<Record<string, unknown>> | null }));

vi.mock("vscode", () => {
  const fileUri = (filePath: string): HostTestUri => {
    const normalized = filePath.startsWith("/") ? filePath : `/${filePath}`;
    return { scheme: "file", fsPath: normalized, toString: () => `file://${normalized}` };
  };
  class Position { constructor(public readonly line: number, public readonly character: number) {} }
  class Range {
    readonly start: Position;
    readonly end: Position;
    constructor(start: Position | number, second: Position | number, endLine?: number, endCharacter?: number) {
      if (typeof start === "number") {
        this.start = new Position(start, Number(second));
        this.end = new Position(endLine ?? start, endCharacter ?? Number(second));
      } else {
        this.start = start;
        this.end = second as Position;
      }
    }
  }
  class Diagnostic {
    source?: string;
    code?: string | number;
    constructor(public readonly range: Range, public readonly message: string, public readonly severity: number) {}
  }
  class EventEmitter {
    event = () => disposable();
    fire = vi.fn();
    dispose = vi.fn();
  }
  class CompletionItem { constructor(public readonly label: string, public readonly kind: number) {} }
  class Location { constructor(public readonly uri: HostTestUri, public readonly range: Range) {} }
  class WorkspaceEdit { replace(): void {} }
  class FileSystemError extends Error { constructor(message: string, public readonly code?: string) { super(message); } }
  const disposable = () => ({ dispose: () => undefined });
  const createDiagnosticCollection = (name: string) => {
    const collection = {
      name,
      entries: new Map<string, readonly unknown[]>(),
      set: vi.fn((uri: HostTestUri, diagnostics: readonly unknown[]) => collection.entries.set(uri.toString(), diagnostics)),
      delete: vi.fn((uri: HostTestUri) => collection.entries.delete(uri.toString())),
      clear: vi.fn(() => collection.entries.clear()),
      dispose: vi.fn()
    };
    vscodeHost.surfaceDiagnosticCollections.push(collection);
    return collection;
  };
  const createStatusBarItem = () => {
    const item = {
      text: "",
      tooltip: undefined as string | undefined,
      visible: false,
      show: vi.fn(() => { item.visible = true; }),
      hide: vi.fn(() => { item.visible = false; }),
      dispose: vi.fn()
    };
    vscodeHost.statusBarItems.push(item);
    return item;
  };
  return {
    window: { createStatusBarItem },
    workspace: {
      getConfiguration: (section: string) => ({
        get: (key: string, defaultValue?: unknown) =>
          section === "files" && key === "autoSave"
            ? vscodeHost.fileAutoSave
            : section === "files" && key === "autoSaveDelay"
              ? vscodeHost.fileAutoSaveDelay
              : defaultValue
      }),
      get textDocuments() { return vscodeHost.documents; },
      fs: { readFile: async (uri: HostTestUri) => {
        const bytes = vscodeHost.files.get(uri.fsPath);
        if (!bytes) throw new FileSystemError(`missing ${uri.fsPath}`, "FileNotFound");
        return bytes;
      } },
      findFiles: async () => [],
      registerTextDocumentContentProvider: (scheme: string, provider: { provideTextDocumentContent: (uri: { toString: () => string }) => string }) => {
        vscodeHost.textDocumentContentProviders.set(scheme, provider);
        return disposable();
      },
      onDidOpenTextDocument: (listener: (document: HostTestDocument) => void) => { vscodeHost.openListeners.push(listener); return disposable(); },
      onDidChangeTextDocument: (listener: (event: { document: HostTestDocument; contentChanges?: readonly unknown[] }) => void) => { vscodeHost.changeListeners.push(listener); return disposable(); },
      onDidSaveTextDocument: (listener: (document: HostTestDocument) => void) => { vscodeHost.saveListeners.push(listener); return disposable(); },
      onDidCloseTextDocument: (listener: (document: HostTestDocument) => void) => { vscodeHost.closeListeners.push(listener); return disposable(); },
      createFileSystemWatcher: () => ({
        dispose: () => undefined,
        onDidChange: (listener: (uri: HostTestUri) => void) => { vscodeHost.watcherChangeListeners.push(listener); return disposable(); },
        onDidCreate: (listener: (uri: HostTestUri) => void) => { vscodeHost.watcherCreateListeners.push(listener); return disposable(); },
        onDidDelete: (listener: (uri: HostTestUri) => void) => { vscodeHost.watcherDeleteListeners.push(listener); return disposable(); }
      })
    },
    Uri: {
      file: fileUri,
      parse: (value: string) => value.startsWith("file://")
        ? fileUri(value.slice("file://".length))
        : { scheme: value.split(":", 1)[0] ?? "", fsPath: "", toString: () => value }
    },
    Position,
    Range,
    Diagnostic,
    EventEmitter,
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 },
    languages: { createDiagnosticCollection },
    CompletionItem,
    CompletionItemKind: { Property: 1, Function: 2, Value: 3 },
    env: { language: "en" },
    StatusBarAlignment: { Left: 1, Right: 2 },
    Location,
    WorkspaceEdit,
    FileSystemError
  };
}, { virtual: true });

vi.mock("../src/vscode/VSCodeDrawingCanvas", async () => {
  const React = await import("react");
  return {
    VSCodeDrawingCanvas: (props: {
      evaluationState: { evaluation: EvaluationResult };
      evaluateReferencePickCandidate: (compiled: LastGoodDslDocument) => Promise<EvaluationResult>;
      onProductionDrawCompleted?: (draw: {
        drawablePrimitiveCount: number;
        isCurrentDraw: boolean;
        isProjectedDraw: boolean;
      }) => void;
      hostRootDocumentId?: string | null;
      hostDocumentEpoch?: number;
      documentVersion?: number | null;
    }) => {
      canvas.evaluation = props.evaluationState.evaluation;
      canvas.evaluateReferencePickCandidate = props.evaluateReferencePickCandidate;
      canvas.props = props as unknown as Record<string, unknown>;
      if (canvas.renderProductionCanvas && canvas.productionCanvas) {
        return React.createElement(canvas.productionCanvas, {
          ...props,
          onProductionDrawCompleted: draw => {
            canvas.productionFrames.push({
              ...draw,
              ...(canvas.currentDrawingPresentation ?? {
                elementNames: [], geometry: [], evaluationStatus: undefined, evaluationIsStale: undefined
              }),
              hostRootDocumentId: typeof props.hostRootDocumentId === "string" ? props.hostRootDocumentId : null,
              hostDocumentEpoch: props.hostDocumentEpoch,
              documentVersion: props.documentVersion ?? null,
              paintedText: canvas.readProductionFrameText?.()
            });
            props.onProductionDrawCompleted?.(draw);
          }
        } as unknown as Record<string, unknown>);
      }
      return <div data-testid="canvas" />;
    }
  };
});
vi.mock("../src/vscode/VSCodeBenchmarkCaptureRunner", () => ({ VSCodeBenchmarkCaptureRunner: () => null }));
vi.mock("../src/components/DrawingCanvas", async () => {
  const React = await import("react");
  return {
    DrawingCanvas: (props: {
      hostAdapter: CanvasHostAdapter;
      evaluation: EvaluationResult;
      evaluationState?: { evaluationRevision?: number; isStale?: boolean; status?: string };
      onProductionDrawCompleted?: (draw: {
        drawablePrimitiveCount: number;
        isCurrentDraw: boolean;
        isProjectedDraw: boolean;
      }) => void;
    }) => {
      drawingSurface.props = props;
      if (!canvas.renderProductionCanvas || !drawingSurface.productionRenderer) {
        return <div data-testid="drawing-surface" />;
      }
      const onProductionDrawCompleted = (draw: {
        drawablePrimitiveCount: number;
        isCurrentDraw: boolean;
        isProjectedDraw: boolean;
      }) => {
        canvas.currentDrawingPresentation = {
          elementNames: props.hostAdapter.elements.map(element => element.name),
          geometry: [...props.evaluation.computedGeometry.values()].map(value => ({
            name: value.name,
            kind: value.kind,
            ...(value.kind === "point" ? { x: value.x, y: value.y } : {}),
            ...(value.kind === "line" ? {
              start: { x: value.start.x, y: value.start.y },
              end: { x: value.end.x, y: value.end.y },
              length: value.length
            } : {})
          })),
          evaluationStatus: props.evaluationState?.status,
          evaluationIsStale: props.evaluationState?.isStale
        };
        props.onProductionDrawCompleted?.(draw);
      };
      return React.createElement(drawingSurface.productionRenderer, {
        ...props,
        hostAdapter: {
          ...props.hostAdapter,
          publishCanvasContextMenu: context => {
            canvas.hitTestKinds.push(context.kind);
            props.hostAdapter.publishCanvasContextMenu?.(context);
          }
        },
        onProductionDrawCompleted
      } as unknown as Record<string, unknown>);
    }
  };
});

const source = `nui 1

record Measurements(bust: number)
const M: Measurements = Measurements(bust: 830)

point E = coordinate(x: 10, y: 20)
const dart_width: number = M.bust / 32 - 8

const P: point = polar(
  from: E,
  angle: 0,
  distance: dart_width
)

line ProbeLine = segment(
  start: E,
  end: P
)

point Probe = coordinate(
  x: P.x,
  y: P.y + 10
)`;

const publishInitialHostSource = async (documentVersion = 1) => {
  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", {
      data: {
        type: "replaceTextDocument",
        sourceText: "nui 1\npoint Startup = coordinate(x: -13, y: 4)",
        documentVersion
      }
    }));
  });
};

const installActualCanvasPipeline = async (recordDraw?: (key: PropertyKey, args: unknown[]) => void): Promise<() => void> => {
  const vscodeCanvas = await vi.importActual<typeof import("../src/vscode/VSCodeDrawingCanvas")>(
    "../src/vscode/VSCodeDrawingCanvas"
  );
  const drawingCanvas = await vi.importActual<typeof import("../src/components/DrawingCanvas")>(
    "../src/components/DrawingCanvas"
  );
  canvas.productionCanvas = vscodeCanvas.VSCodeDrawingCanvas as unknown as ComponentType<Record<string, unknown>>;
  drawingSurface.productionRenderer = drawingCanvas.DrawingCanvas as unknown as ComponentType<Record<string, unknown>>;
  canvas.renderProductionCanvas = true;
  const calls = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
  const drawingContext = new Proxy({}, {
    get: (_target, key) => {
      let call = calls.get(key);
      if (!call) {
        call = key === "measureText"
          ? vi.fn((value: string) => ({ width: value.length * 6 }))
          : vi.fn((...args: unknown[]) => recordDraw?.(key, args));
        calls.set(key, call);
      }
      return call;
    },
    set: () => true
  }) as CanvasRenderingContext2D;
  const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
  const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
  } as DOMRect);
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(drawingContext);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  return () => {
    width.mockRestore();
    height.mockRestore();
    bounds.mockRestore();
    getContext.mockRestore();
    vi.unstubAllGlobals();
    canvas.renderProductionCanvas = false;
    canvas.productionCanvas = null;
    drawingSurface.productionRenderer = null;
  };
};

const contextMenuAtWorldPoint = (view: ReturnType<typeof render>, world: { x: number; y: number }): void => {
  const surface = drawingSurface.props;
  if (!surface) throw new Error("Production VSCodeDrawingCanvas did not provide DrawingCanvas props");
  const viewport = view.container.querySelector<HTMLElement>("[data-canvas-viewport='true']");
  if (!viewport) throw new Error("Production DrawingCanvas did not render its viewport");
  const screen = worldToScreen(world, { width: 500, height: 400 }, surface.hostAdapter.canvasViewport);
  fireEvent.contextMenu(viewport, { button: 2, clientX: screen.x, clientY: screen.y });
};

// Preserve the recorded Human source. Only its geometry receiver delimiters
// change for the authored-mode hook replay; the Record field and oracles do not.
const authoredHookSource = (text: string) => text.replace("x: P.x,", "x: P#x,").replace("y: P.y + 10", "y: P#y + 10");

// The same graph-backed compiler products used by the VS Code root, even
// without imports. This deliberately does not substitute a model-only fixture.
const compileRoot = async (original: string): Promise<LastGoodDslDocument> => {
  const text = authoredHookSource(original);
  const root = {
    kind: "root-current" as const, documentId: documentIdFromHost("file:///tmp/issue1541.nui"),
    normalizedSource: text, sourceRevision: 1
  };
  const graph = await buildMultiDocumentImportGraph({
    root, stagedAuthoredEndpoint: true, declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async () => ({ status: "failed", reason: "missing" }) }
  });
  const analysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
  const context = createModuleRuntimeContext(graph, analysis);
  expect(graph.valid && analysis.valid && context.valid).toBe(true);
  const artifact = graph.nodes.get(root.documentId)!.artifact;
  const compiled = compileDslDocument(text, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision: 1, stagedRootScalarReferenceRoles: true, moduleRuntimeContext: context
  });
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.document).not.toBeNull();
  expect(projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision: 1 })).toBeNull();
  return compiled as LastGoodDslDocument;
};

const expectGeometry = (evaluation: EvaluationResult, x = 27.9375) => {
  expect(evaluation.errors).toEqual([]);
  expect(evaluation.geometryValueErrors ?? []).toEqual([]);
  const byName = (name: string) => [...evaluation.computedGeometry.values()].find(g => g.name === name);
  expect(byName("E")).toMatchObject({ kind: "point", x: 10, y: 20 });
  expect(byName("ProbeLine")).toMatchObject({
    kind: "line", start: { x: 10, y: 20 }, end: { x, y: 20 }, length: x - 10
  });
  expect(byName("Probe")).toMatchObject({ kind: "point", x, y: 30 });
};

const issue1751LibrarySource = [
  "nui 1",
  "export module Panel() {",
  "  line Waist = segment(start: (3, 9), end: (23, 9))",
  "  export { Waist: Waist }",
  "}"
].join("\n");

const issue1751RootSourceFor = (endX: number, imported: boolean) => [
  "nui 1",
  ...(imported ? ['import "./library.nui" as lib'] : []),
  `line RootControl = segment(start: (0, 0), end: (${endX}, 0))`,
  ...(imported ? ["instance Bodice = lib::Panel()"] : [])
].join("\n");

const issue1751GraphPublicationFor = async ({
  rootUri,
  sourceText,
  librarySource = issue1751LibrarySource,
  documentVersion,
  sourceRevision,
  graphRevision,
  onCompiled
}: {
  rootUri: string;
  sourceText: string;
  librarySource?: string;
  documentVersion: number;
  sourceRevision: number;
  graphRevision: number;
  onCompiled?: (graph: Parameters<typeof vscodeMultiDocumentGraphSnapshot>[0], compiled: ReturnType<typeof compileDslDocument>) => void;
}): Promise<VscodeMultiDocumentGraphPublication> => {
  const rootDocumentId = documentIdFromHost(rootUri);
  const libraryDocumentId = documentIdFromHost(rootUri.replace(/root\.nui$/, "library.nui"));
  const root = {
    kind: "root-current" as const,
    documentId: rootDocumentId,
    normalizedSource: sourceText,
    sourceRevision
  };
  const graph = await buildMultiDocumentImportGraph({
    root,
    declarationContributors: [moduleDeclarationContributor],
    loader: {
      async loadSavedDependency(importerDocumentId, relativePath) {
        return importerDocumentId === rootDocumentId && relativePath === "./library.nui"
          ? {
              status: "loaded" as const,
              snapshot: {
                kind: "dependency-saved" as const,
                documentId: libraryDocumentId,
                savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:issue-1751-library"),
                normalizedSource: librarySource
              }
            }
          : { status: "failed" as const, reason: "missing" as const };
      }
    }
  });
  const semanticAnalysis = analyzeMultiDocumentModuleSemantics(graph);
  const moduleRuntimeContext = createModuleRuntimeContext(graph, semanticAnalysis);
  const rootNode = graph.nodes.get(rootDocumentId);
  if (!graph.valid || !semanticAnalysis.valid || !moduleRuntimeContext.valid || !rootNode) {
    throw new Error("Host graph compilation failed: " + JSON.stringify([graph.diagnostics, semanticAnalysis.diagnostics, moduleRuntimeContext.diagnostics]));
  }
  const compiled = compileDslDocument(sourceText, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext
  });
  const canvasRuntime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision }) ??
    projectVscodeMultiDocumentCanvasIdentity({ graph, compiled, graphRevision });
  onCompiled?.(graph, compiled);
  if (sourceText.includes('instance Bodice = lib::Panel()') && !canvasRuntime) {
    throw new Error("Issue 1751 imported Host graph has no Canvas runtime projection");
  }
  return {
    type: "multiDocumentGraphPublication",
    documentVersion,
    status: "current",
    hostDocumentUri: String(rootDocumentId),
    graph: vscodeMultiDocumentGraphSnapshot(graph, graphRevision),
    canvasRuntime
  };
};

describe("Issue #1541 VS Code dependency forwarding into production Rust", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const startedAt = performance.now();
    try {
      const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
      if (typeof prebuiltBinaryPath !== "string" || !prebuiltBinaryPath) {
        throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
      }
      rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
    } finally {
      console.info(`[nuinuicad] vscodeGraphForwarding beforeAll: ${(performance.now() - startedAt).toFixed(1)} ms`);
    }
  }, 30000);
  afterAll(() => { rust?.dispose(); });
  afterEach(() => {
    authoredCanvas.enabled = false;
    cleanup();
    setVscodeWebviewApi({ postMessage: () => undefined });
    vi.unstubAllEnvs();
    vscodeHost.documents = [];
    vscodeHost.fileAutoSave = "off";
    vscodeHost.files.clear();
    vscodeHost.surfaceDiagnosticCollections = [];
    vscodeHost.textDocumentContentProviders.clear();
    vscodeHost.statusBarItems = [];
    vscodeHost.openListeners = [];
    vscodeHost.changeListeners = [];
    vscodeHost.saveListeners = [];
    vscodeHost.closeListeners = [];
    vscodeHost.watcherChangeListeners = [];
    vscodeHost.watcherCreateListeners = [];
    vscodeHost.watcherDeleteListeners = [];
    drawingSurface.props = null;
    canvas.props = null;
    canvas.renderProductionCanvas = false;
    canvas.productionCanvas = null;
    canvas.hitTestKinds = [];
    canvas.currentDrawingPresentation = null;
    canvas.productionFrames = [];
    drawingSurface.productionRenderer = null;
  });

  it.each([
    ["root-only fresh session", false, false],
    ["identity-only fresh session", true, false],
    ["root-only retained session", false, true],
    ["identity-only retained session", true, true]
  ] as const)("clears Host Canvas progress after reopening with %s local evaluation", async (caseName, identityOnly, retainedSession) => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;

    const rootPath = `/tmp/issue-1700-${caseName}/root.nui`;
    const libraryPath = `/tmp/issue-1700-${caseName}/empty_lib.nui`;
    const rootUri = vscode.Uri.file(rootPath) as unknown as HostTestUri;
    const sourceFor = (x: number) => [
      "nui 1",
      ...(identityOnly ? ['import "./empty_lib.nui" as unused'] : []),
      `point Probe = coordinate(x: ${x}, y: 8)`
    ].join("\n");
    let sourceText = sourceFor(12);
    const document: HostTestDocument = {
      uri: rootUri,
      fileName: rootPath,
      version: 1,
      isDirty: false,
      getText: () => sourceText,
      offsetAt: ({ line, character }) => sourceText.split("\n").slice(0, line)
        .reduce((total, value) => total + value.length + 1, 0) + character,
      positionAt: offset => {
        const prefix = sourceText.slice(0, offset).split("\n");
        return { line: prefix.length - 1, character: prefix.at(-1)!.length };
      }
    };
    vscodeHost.documents = [document];
    if (identityOnly) {
      vscodeHost.files.set(libraryPath, new TextEncoder().encode(
        readFileSync(join(process.cwd(), "test/fixtures/issue-1710/empty_lib.nui"), "utf8")
      ));
    }

    const registry = new VscodeWebviewSessionRegistry();
    const publications: VscodeMultiDocumentGraphPublication[] = [];
    let app: ReturnType<typeof render> | null = null;
    let receiveGraphPublication = true;
    let feedbackSession: ReturnType<SurfaceFeedbackDiagnostics["createSession"]> | null = null;
    const feedback = new SurfaceFeedbackDiagnostics();
    const completions: Array<{ message: Record<string, unknown>; accepted: boolean }> = [];
    const acceptedPublications: boolean[] = [];
    const webviewIncarnations: string[] = [];
    const renderedViews: Array<ReturnType<typeof render>> = [];
    const restoreCanvasMocks: Array<() => void> = [];
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "webviewReady" && "incarnationId" in message && typeof message.incarnationId === "string") {
        const incarnationId = message.incarnationId;
        webviewIncarnations.push(incarnationId);
        if (feedbackSession) {
          const challengeId = feedback.beginIncarnationChallenge(feedbackSession);
          if (challengeId) queueMicrotask(() => act(() => window.dispatchEvent(new MessageEvent("message", {
            data: { type: "surfaceFeedbackIncarnationChallenge", challengeId }
          }))));
        }
      } else if (message.type === "surfaceFeedbackIncarnationAcknowledgement" && feedbackSession) {
        feedback.confirmIncarnation(feedbackSession, message);
      } else if (message.type === "rustEvaluationRequest") {
        void rust.evaluateInput(message.input).then(
          payload => act(() => window.dispatchEvent(new MessageEvent("message", {
            data: { type: "rustEvaluationResponse", id: message.id, payload }
          }))),
          error => act(() => window.dispatchEvent(new MessageEvent("message", {
            data: { type: "rustEvaluationError", id: message.id, error: String(error) }
          })))
        );
      } else if (message.type === "surfaceDiagnosticsPublication" && feedbackSession) {
        acceptedPublications.push(feedback.accept(feedbackSession, message));
      } else if (message.type === "canvasFrameDrawn") {
        completions.push({
          message: message as unknown as Record<string, unknown>,
          accepted: feedbackSession ? feedback.completeCanvasUpdate(feedbackSession, message) : false
        });
      }
    }) };
    setVscodeWebviewApi(api);
    const host = createVscodeModuleMultiDocumentHost();
    const canvasSession = () => ({
      documentUri: rootUri.toString(),
      surfaceKind: "canvas" as const,
      receiveMultiDocumentGraphPublication: (publication: VscodeMultiDocumentGraphPublication) => {
        publications.push(publication);
        if (receiveGraphPublication) {
          act(() => window.dispatchEvent(new MessageEvent("message", { data: publication })));
        }
      }
    });
    const sendReplacement = async (version: number) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: {
        type: "replaceTextDocument", sourceText, documentVersion: version, hostDocumentUri: rootUri.toString()
      } })));
    };

    try {
      registry.set(canvasSession());
      app = render(<VSCodeApp api={api} />);
      await sendReplacement(1);
      host.start();
      await waitFor(() => expect(publications.at(-1)).toMatchObject({
        status: "current", documentVersion: 1, graph: { rootSource: { normalizedSource: sourceText } }
      }));
      await waitFor(() => {
        expect(canvas.evaluation?.errors).toEqual([]);
        expect([...canvas.evaluation!.computedGeometry.values()].find(value => value.name === "Probe"))
          .toMatchObject({ kind: "point", x: 12, y: 8 });
      });
      const initialPublication = publications.at(-1);
      if (initialPublication?.status !== "current") throw new Error("Initial Host graph was not current");
      expect(initialPublication.graph.valid).toBe(true);
      expect(initialPublication.graph.dependencyFingerprints).toHaveLength(identityOnly ? 1 : 0);
      expect(initialPublication.canvasRuntime?.identityOnly ?? false).toBe(identityOnly);

      if (retainedSession) {
        feedbackSession = feedback.createSession("canvas", rootUri.toString());
        const incarnationId = webviewIncarnations[0]!;
        const challengeId = feedback.beginIncarnationChallenge(feedbackSession)!;
        expect(feedback.confirmIncarnation(feedbackSession, { challengeId, incarnationId })).toBe("new");
        expect(feedback.accept(feedbackSession, {
          type: "surfaceDiagnosticsPublication",
          incarnationId,
          surface: "canvas",
          documentVersion: 1,
          presentationId: 11,
          diagnostics: []
        })).toBe(true);
      }

      // Close Canvas before the edit. The Host keeps its document compiler alive;
      // a reopened Webview starts from replaceTextDocument's fresh compiler lineage.
      app.unmount();
      app = null;
      registry.delete(rootUri.toString(), "canvas");
      receiveGraphPublication = false;
      sourceText = sourceFor(24);
      document.version = 2;
      await act(async () => {
        for (const listener of vscodeHost.changeListeners) {
          listener({ document, contentChanges: [{ text: sourceText }] });
        }
      });
      await waitFor(() => {
        const state = host.diagnosticsStateFor(document as unknown as vscode.TextDocument);
        expect(state.status).toBe("current");
        if (state.status === "current" && state.owner === "multi-document") {
          expect(state.snapshot.documentVersion).toBe(2);
          expect(state.snapshot.compiled?.spans.sourceMap.source).toBe(sourceText);
          expect(state.snapshot.compiled?.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
        }
      });

      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
      canvas.props = null;
      canvas.evaluation = null;
      receiveGraphPublication = true;
      app = render(<VSCodeApp api={api} />);
      await sendReplacement(2);
      registry.set(canvasSession());
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({ status: "ready", source: "rust" }));
      await waitFor(() => {
        expect(canvas.evaluation?.errors).toEqual([]);
        expect([...canvas.evaluation!.computedGeometry.values()].find(value => value.name === "Probe"))
          .toMatchObject({ kind: "point", x: 24, y: 8 });
      });
      const currentPublication = publications.at(-1);
      if (currentPublication?.status !== "current") throw new Error("Reopened Host graph was not current");
      const hostGraphIdentity = {
        hostDocumentUri: currentPublication.hostDocumentUri,
        graphRevision: currentPublication.graph.revision,
        sourceRevision: currentPublication.graph.rootSource.sourceRevision
      };
      expect(currentPublication.graph.rootSource.normalizedSource).toBe(sourceText);
      expect(currentPublication.graph.valid).toBe(true);

      if (!feedbackSession) {
        feedbackSession = feedback.createSession("canvas", rootUri.toString());
        const incarnationId = webviewIncarnations.at(-1)!;
        const challengeId = feedback.beginIncarnationChallenge(feedbackSession)!;
        expect(feedback.confirmIncarnation(feedbackSession, { challengeId, incarnationId })).toBe("new");
      }
      const update = feedback.beginCanvasUpdate(feedbackSession, {
        documentVersion: 2,
        message: "Updating Canvas…",
        graphIdentity: hostGraphIdentity
      });
      if (!update) throw new Error("Host did not begin Canvas update progress");
      const canvasStatusItem = vscodeHost.statusBarItems.find(item => item.text.includes("$(sync~spin)"));
      if (!canvasStatusItem) throw new Error("Native Canvas update spinner was not created");
      expect(canvasStatusItem.text).toContain("$(sync~spin)");
      expect(canvasStatusItem.text).toContain("Updating Canvas…");
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: {
        type: "canvasUpdateProgress", documentVersion: update.documentVersion, generation: update.generation
      } })));

      const realCanvasModule = await vi.importActual<typeof import("../src/vscode/VSCodeDrawingCanvas")>(
        "../src/vscode/VSCodeDrawingCanvas"
      );
      const reopenedCanvas = render(<realCanvasModule.VSCodeDrawingCanvas {...canvas.props as never} />);
      renderedViews.push(reopenedCanvas);
      const realDrawingCanvas = await vi.importActual<typeof import("../src/components/DrawingCanvas")>(
        "../src/components/DrawingCanvas"
      );
      const drawProps = drawingSurface.props;
      if (!drawProps) throw new Error("VSCodeDrawingCanvas did not provide the production DrawingCanvas props");
      const calls = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
      const drawingContext = new Proxy({}, {
        get: (_target, key) => {
          let call = calls.get(key);
          if (!call) {
            call = key === "measureText"
              ? vi.fn((value: string) => ({ width: value.length * 6 }))
              : vi.fn();
            calls.set(key, call);
          }
          return call;
        },
        set: () => true
      }) as CanvasRenderingContext2D;
      const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
      const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
      const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
        x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
      } as DOMRect);
      const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(drawingContext);
      restoreCanvasMocks.push(
        () => width.mockRestore(),
        () => height.mockRestore(),
        () => bounds.mockRestore(),
        () => getContext.mockRestore()
      );
      vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
      const drawingView = render(<realDrawingCanvas.DrawingCanvas {...drawProps as never} />);
      renderedViews.push(drawingView);
      await waitFor(() => expect(completions).toHaveLength(1));
      const completion = completions[0]!;
      const completionMessage = completion.message;
      const readyPublication = api.postMessage.mock.calls.map(([message]) => message)
        .filter(message => message.type === "surfaceDiagnosticsPublication" &&
          message.surface === "canvas" && message.documentVersion === 2 &&
          message.canvasUpdate?.generation === update.generation)
        .at(-1);
      const expectedFrameIdentity = {
        documentVersion: update.documentVersion,
        updateGeneration: update.generation,
        sourceRevision: useCadDocumentStore.getState().sourceRevision,
        graphIdentity: hostGraphIdentity,
        evaluationRevision: completionMessage.evaluationRevision,
        evaluationRequestRevision: completionMessage.evaluationRequestRevision
      };
      const observed = {
        hostSourceRevision: hostGraphIdentity.sourceRevision,
        localSourceRevision: completionMessage.sourceRevision,
        sourceAndGeometryValid: currentPublication.graph.rootSource.normalizedSource === sourceText &&
          currentPublication.graph.valid && canvas.evaluation?.errors.length === 0 &&
          [...canvas.evaluation.computedGeometry.values()].some(value => value.name === "Probe" &&
            value.kind === "point" && value.x === 24 && value.y === 8),
        identityOnlyPublication: currentPublication.canvasRuntime?.identityOnly ?? false,
        completionGraphIdentity: completionMessage.graphIdentity ?? null,
        readyFrameIdentity: readyPublication?.canvasUpdate?.frameIdentity ?? null,
        completionAcceptedByHost: completion.accepted,
        updatingDiagnosticRemains: canvasStatusItem.visible && canvasStatusItem.text.includes("$(sync~spin)"),
        actualCanvasDraw: (calls.get("clearRect")?.mock.calls.length ?? 0) > 0
      };
      process.stdout.write(`[HIGH-01 reopen ${caseName}] ${JSON.stringify(observed)}\n`);

      expect(completionMessage.sourceRevision).toBe(useCadDocumentStore.getState().sourceRevision);
      expect(completionMessage.sourceRevision).not.toBe(hostGraphIdentity.sourceRevision);
      expect(observed.sourceAndGeometryValid).toBe(true);
      expect(observed.identityOnlyPublication).toBe(identityOnly);
      expect(completionMessage).toMatchObject(expectedFrameIdentity);
      expect(readyPublication?.canvasUpdate?.frameIdentity).toEqual(expectedFrameIdentity);
      expect(completion.accepted).toBe(true);
      await waitFor(() => expect(canvasStatusItem.visible).toBe(false));
      expect(acceptedPublications).toContain(true);
      expect(observed.actualCanvasDraw).toBe(true);
    } finally {
      for (const view of renderedViews.reverse()) view.unmount();
      for (const restore of restoreCanvasMocks.reverse()) restore();
      vi.unstubAllGlobals();
      host.dispose();
      registry.clear();
      app?.unmount();
      feedback.dispose();
    }
  }, 30000);

  it("#1815 terminates a visible Canvas update for an invalid Root reference and redraws after an inline edit", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const path = "/tmp/issue-1815/root.nui";
    const uri = vscode.Uri.file(path) as unknown as HostTestUri;
    const sourceFor = (paths: string) => `nui 1
line A = segment(start: (0, 0), end: (50, 0))
line B = segment(start: (50, 0), end: (50, 30))
const WrongType: number = 5
line Joined = join(paths: ${paths}, closed: false)`;
    let source = sourceFor("[A]");
    const document: HostTestDocument = {
      uri, fileName: path, version: 1, isDirty: false, getText: () => source,
      offsetAt: ({ line, character }) => source.split("\n").slice(0, line)
        .reduce((total, value) => total + value.length + 1, 0) + character,
      positionAt: offset => {
        const lines = source.slice(0, offset).split("\n");
        return { line: lines.length - 1, character: lines.at(-1)!.length };
      }
    };
    vscodeHost.documents = [document];
    const host = createVscodeModuleMultiDocumentHost();
    const registry = new VscodeWebviewSessionRegistry();
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("canvas", uri.toString());
    const statusItem = vscodeHost.statusBarItems.at(-1)!;
    const publications: VscodeMultiDocumentGraphPublication[] = [];
    const completed: unknown[] = [];
    const send = (data: unknown) => window.dispatchEvent(new MessageEvent("message", { data }));
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "webviewReady" && "incarnationId" in message && typeof message.incarnationId === "string") {
        const challengeId = feedback.beginIncarnationChallenge(session);
        if (challengeId) queueMicrotask(() => act(() => send({ type: "surfaceFeedbackIncarnationChallenge", challengeId })));
      } else if (message.type === "surfaceFeedbackIncarnationAcknowledgement") {
        feedback.confirmIncarnation(session, message);
      } else if (message.type === "rustEvaluationRequest") {
        void rust.evaluateInput(message.input).then(
          payload => act(() => send({ type: "rustEvaluationResponse", id: message.id, payload })),
          error => act(() => send({ type: "rustEvaluationError", id: message.id, error: String(error) }))
        );
      } else if (message.type === "surfaceDiagnosticsPublication") {
        feedback.accept(session, message);
      } else if (message.type === "canvasFrameDrawn" && feedback.completeCanvasUpdate(session, message)) {
        completed.push(message);
      }
    }) };
    setVscodeWebviewApi(api);
    const app = render(<VSCodeApp api={api} />);
    const realWebview = await vi.importActual<typeof import("../src/vscode/VSCodeDrawingCanvas")>("../src/vscode/VSCodeDrawingCanvas");
    const realRenderer = await vi.importActual<typeof import("../src/components/DrawingCanvas")>("../src/components/DrawingCanvas");
    const drawCalls = { stroke: vi.fn(), lineTo: vi.fn() };
    const drawContext = new Proxy({ ...drawCalls, measureText: (value: string) => ({ width: value.length * 6 }) }, {
      get: (target, key) => Reflect.get(target, key) ?? (() => undefined), set: () => true
    }) as unknown as CanvasRenderingContext2D;
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(drawContext);
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const edit = async (version: number, paths: string) => {
      source = sourceFor(paths);
      document.version = version;
      const update = feedback.beginCanvasUpdate(session, { documentVersion: version, message: "Updating Canvas…" })!;
      expect(statusItem.text).toContain("$(sync~spin)");
      await act(async () => {
        send({ type: "canvasUpdateProgress", documentVersion: version, generation: update.generation });
        for (const listener of vscodeHost.changeListeners) listener({ document, contentChanges: [{ text: source }] });
        send({ type: "commitText", sourceText: source, documentVersion: version, reason: "edit", hostDocumentUri: uri.toString() });
      });
      await waitFor(() => expect(publications.at(-1)).toMatchObject({
        status: "current", documentVersion: version, graph: { rootSource: { normalizedSource: source } }
      }));
      const publication = publications.at(-1)!;
      if (publication.status !== "current") throw new Error("expected current Host graph");
      const identity = {
        hostDocumentUri: publication.hostDocumentUri,
        graphRevision: publication.graph.revision,
        sourceRevision: publication.graph.rootSource.sourceRevision
      };
      if (feedback.currentCanvasUpdate(session)) feedback.setCanvasUpdateGraphIdentity(session, update, identity);
      return { update, identity };
    };
    const joined = () => [...canvas.evaluation?.computedGeometry.values() ?? []].find(value => value.name === "Joined");
    let webview: ReturnType<typeof render> | undefined;
    let draw: ReturnType<typeof render> | undefined;

    try {
      registry.set({ documentUri: uri.toString(), surfaceKind: "canvas", receiveMultiDocumentGraphPublication: publication => {
        publications.push(publication);
        act(() => send(publication));
      } });
      await act(async () => send({ type: "replaceTextDocument", sourceText: source, documentVersion: 1, hostDocumentUri: uri.toString() }));
      host.start();
      await waitFor(() => expect(joined()).toMatchObject({ kind: "joinedPath", length: 50 }));
      const initial = publications.at(-1);
      if (initial?.status !== "current") throw new Error("expected initial Host graph");

      webview = render(<realWebview.VSCodeDrawingCanvas {...canvas.props as never} />);
      const invalid = await edit(2, "WrongType");
      expect(invalid.identity.graphRevision).toBeGreaterThan(initial.graph.revision);
      expect(invalid.identity.sourceRevision).toBeGreaterThan(initial.graph.rootSource.sourceRevision);
      expect(useCadDocumentStore.getState().diagnostics).toContainEqual(expect.objectContaining({ code: "invalid-source-reference" }));
      webview.rerender(<realWebview.VSCodeDrawingCanvas {...canvas.props as never} />);
      await waitFor(() => {
        const provider = vscodeHost.textDocumentContentProviders.get("nuinui-surface-feedback");
        const text = provider?.provideTextDocumentContent({
          toString: () => `nuinui-surface-feedback:/canvas/document/${encodeURIComponent(uri.toString())}`
        }) ?? "";
        expect(text).toMatch(/last valid frame|geometry is unavailable/i);
      });
      expect(feedback.currentCanvasUpdate(session)).toBeNull();
      expect(completed).toEqual([]);
      expect(api.postMessage.mock.calls.map(([message]) => message)).toContainEqual(expect.objectContaining({
        type: "surfaceDiagnosticsPublication", documentVersion: 2,
        canvasUpdate: { generation: invalid.update.generation, outcome: "terminal" }
      }));

      const recovery = await edit(3, "[A, B]");
      expect(recovery.identity.graphRevision).toBeGreaterThan(invalid.identity.graphRevision);
      expect(recovery.identity.sourceRevision).toBeGreaterThan(invalid.identity.sourceRevision);
      await waitFor(() => expect(joined()).toMatchObject({ kind: "joinedPath", length: 80, end: { x: 50, y: 30 } }));
      expect(useCadDocumentStore.getState().diagnostics.filter(d => d.severity === "error")).toEqual([]);
      webview.rerender(<realWebview.VSCodeDrawingCanvas {...canvas.props as never} />);
      if (!drawingSurface.props) throw new Error("expected production DrawingCanvas props");
      draw = render(<realRenderer.DrawingCanvas {...drawingSurface.props as never} />);
      await waitFor(() => expect(completed).toEqual([expect.objectContaining({
        type: "canvasFrameDrawn", documentVersion: 3, updateGeneration: recovery.update.generation,
        graphIdentity: recovery.identity
      })]));
      expect(drawCalls.stroke).toHaveBeenCalled();
      expect(drawCalls.lineTo).toHaveBeenCalled();
      expect(statusItem.visible).toBe(false);
    } finally {
      draw?.unmount();
      webview?.unmount();
      app.unmount();
      registry.clear();
      host.dispose();
      feedback.dispose();
      getContext.mockRestore();
      width.mockRestore();
      height.mockRestore();
      vi.unstubAllGlobals();
    }
  }, 30000);

  it("#1700 publishes a settled current reference error as terminal Canvas progress", async () => {
    authoredCanvas.enabled = true;
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;

    const fixture = readFileSync(join(process.cwd(), "test/fixtures/issue-1760/output.nui"), "utf8");
    const validSource = fixture;
    const invalidSource = fixture.replace(
      "line Far = segment(start: (600, 0), end: (700, 0))",
      "line Far = segment(start: Missing#start, end: (700, 0))"
    );
    expect(invalidSource).not.toBe(validSource);
    const path = "/tmp/issue-1700-reference-terminal/output.nui";
    const uri = vscode.Uri.file(path) as unknown as HostTestUri;
    let sourceText = validSource;
    const document: HostTestDocument = {
      uri, fileName: path, version: 1, isDirty: false, getText: () => sourceText,
      offsetAt: ({ line, character }) => sourceText.split("\n").slice(0, line)
        .reduce((total, value) => total + value.length + 1, 0) + character,
      positionAt: offset => {
        const prefix = sourceText.slice(0, offset).split("\n");
        return { line: prefix.length - 1, character: prefix.at(-1)!.length };
      }
    };
    vscodeHost.documents = [document];

    const registry = new VscodeWebviewSessionRegistry();
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("canvas", uri.toString());
    const statusItem = vscodeHost.statusBarItems.at(-1)!;
    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    const publications: VscodeMultiDocumentGraphPublication[] = [];
    const acceptedPublications: boolean[] = [];
    const completions: Array<{ message: Record<string, unknown>; accepted: boolean }> = [];
    const heldRustResponses: Array<() => void> = [];
    let holdRustResponses = false;
    const send = (data: unknown) => window.dispatchEvent(new MessageEvent("message", { data }));
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "webviewReady" && "incarnationId" in message && typeof message.incarnationId === "string") {
        const challengeId = feedback.beginIncarnationChallenge(session);
        if (challengeId) queueMicrotask(() => act(() => send({ type: "surfaceFeedbackIncarnationChallenge", challengeId })));
      } else if (message.type === "surfaceFeedbackIncarnationAcknowledgement") {
        feedback.confirmIncarnation(session, message);
      } else if (message.type === "rustEvaluationRequest") {
        void rust.evaluateInput(message.input).then(
          payload => {
            const deliver = () => act(() => send({ type: "rustEvaluationResponse", id: message.id, payload }));
            if (holdRustResponses) heldRustResponses.push(deliver);
            else deliver();
          },
          error => act(() => send({ type: "rustEvaluationError", id: message.id, error: String(error) }))
        );
      } else if (message.type === "surfaceDiagnosticsPublication") {
        acceptedPublications.push(feedback.accept(session, message));
      } else if (message.type === "canvasFrameDrawn") {
        completions.push({
          message: message as unknown as Record<string, unknown>,
          accepted: feedback.completeCanvasUpdate(session, message)
        });
      }
    }) };
    setVscodeWebviewApi(api);
    const app = render(<VSCodeApp api={api} />);
    const realWebview = await vi.importActual<typeof import("../src/vscode/VSCodeDrawingCanvas")>(
      "../src/vscode/VSCodeDrawingCanvas"
    );
    const realRenderer = await vi.importActual<typeof import("../src/components/DrawingCanvas")>(
      "../src/components/DrawingCanvas"
    );
    const drawCalls = { clearRect: vi.fn(), stroke: vi.fn(), lineTo: vi.fn() };
    const drawContext = new Proxy({
      ...drawCalls,
      measureText: (value: string) => ({ width: value.length * 6 })
    }, {
      get: (target, key) => Reflect.get(target, key) ?? (() => undefined),
      set: () => true
    }) as unknown as CanvasRenderingContext2D;
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(drawContext);
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    let webview: ReturnType<typeof render> | undefined;
    let drawing: ReturnType<typeof render> | undefined;

    const updateFor = (documentVersion: number) => {
      const update = feedback.beginCanvasUpdate(session, { documentVersion, message: "Updating Canvas…" });
      if (!update) throw new Error(`Expected Canvas update generation for document ${documentVersion}`);
      act(() => send({ type: "canvasUpdateProgress", documentVersion, generation: update.generation }));
      return update;
    };
    const currentGraphFor = async (
      documentVersion: number,
      nextSource: string,
      update: { generation: number; documentVersion: number },
      reason: "edit" | "undo" = "edit"
    ) => {
      sourceText = nextSource;
      document.version = documentVersion;
      await act(async () => {
        for (const listener of vscodeHost.changeListeners) listener({ document, contentChanges: [{ text: sourceText }] });
        send({ type: "commitText", sourceText, documentVersion, reason, hostDocumentUri: uri.toString() });
      });
      await waitFor(() => expect(publications.at(-1)).toMatchObject({
        status: "current", documentVersion, graph: { rootSource: { normalizedSource: sourceText } }
      }));
      const publication = publications.at(-1);
      if (publication?.status !== "current") throw new Error("Expected current Host graph");
      const graphIdentity = {
        hostDocumentUri: publication.hostDocumentUri,
        graphRevision: publication.graph.revision,
        sourceRevision: publication.graph.rootSource.sourceRevision
      };
      expect(feedback.setCanvasUpdateGraphIdentity(session, update, graphIdentity)).toBe(true);
      return { publication, graphIdentity };
    };
    const renderCurrentSurface = () => {
      if (!canvas.props) throw new Error("VSCodeApp did not provide current production Canvas props");
      if (!webview) webview = render(<realWebview.VSCodeDrawingCanvas {...canvas.props as never} />);
      else webview.rerender(<realWebview.VSCodeDrawingCanvas {...canvas.props as never} />);
      if (!drawingSurface.props) throw new Error("VSCodeDrawingCanvas did not provide production DrawingCanvas props");
      if (!drawing) drawing = render(<realRenderer.DrawingCanvas {...drawingSurface.props as never} />);
      else drawing.rerender(<realRenderer.DrawingCanvas {...drawingSurface.props as never} />);
    };
    const progressDiagnosticExists = () => {
      const target = `nuinui-surface-feedback:/canvas/document/${encodeURIComponent(uri.toString())}`;
      const collection = vscodeHost.surfaceDiagnosticCollections.find(item => item.name === "nuinuiCAD surface feedback");
      return [...(collection?.entries.get(target) ?? [])].some((item) =>
        typeof item === "object" && item !== null && "code" in item && item.code === "canvas-update-progress"
      );
    };
    const evaluationDiagnosticExists = () => {
      const target = `nuinui-surface-feedback:/canvas/document/${encodeURIComponent(uri.toString())}`;
      const collection = vscodeHost.surfaceDiagnosticCollections.find(item => item.name === "nuinuiCAD surface feedback");
      return [...(collection?.entries.get(target) ?? [])].some((item) =>
        typeof item === "object" && item !== null && "code" in item &&
        typeof item.code === "string" && item.code.startsWith("canvas-evaluation-error:")
      );
    };

    try {
      registry.set({ documentUri: uri.toString(), surfaceKind: "canvas", receiveMultiDocumentGraphPublication: publication => {
        publications.push(publication);
        act(() => send(publication));
      } });
      await act(async () => send({
        type: "replaceTextDocument", sourceText, documentVersion: 1, hostDocumentUri: uri.toString()
      }));
      host.start();
      await waitFor(() => expect(publications.at(-1)).toMatchObject({
        status: "current", documentVersion: 1, graph: { rootSource: { normalizedSource: validSource } }
      }));
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({
        status: "ready", source: "rust", rustEligible: true, isStale: false
      }));
      await waitFor(() => expect(canvas.evaluation?.errors).toEqual([]));
      webview = render(<realWebview.VSCodeDrawingCanvas {...canvas.props as never} />);
      await waitFor(() => expect(feedback.confirmedIncarnationId(session)).toBeTruthy());

      const initialUpdate = updateFor(1);
      const initialGraph = publications.at(-1);
      if (initialGraph?.status !== "current") throw new Error("Expected initial current Host graph");
      const initialIdentity = {
        hostDocumentUri: initialGraph.hostDocumentUri,
        graphRevision: initialGraph.graph.revision,
        sourceRevision: initialGraph.graph.rootSource.sourceRevision
      };
      expect(feedback.setCanvasUpdateGraphIdentity(session, initialUpdate, initialIdentity)).toBe(true);
      renderCurrentSurface();
      await waitFor(() => expect(completions).toHaveLength(1));
      expect(completions[0]).toMatchObject({
        accepted: true,
        message: {
          documentVersion: 1, updateGeneration: initialUpdate.generation, graphIdentity: initialIdentity
        }
      });
      expect(drawCalls.clearRect).toHaveBeenCalled();
      expect(feedback.currentCanvasUpdate(session)).toBeNull();
      expect(statusItem.visible).toBe(false);
      expect(progressDiagnosticExists()).toBe(false);

      const invalidUpdate = updateFor(2);
      const invalidGraph = await currentGraphFor(2, invalidSource, invalidUpdate);
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({
        status: "idle", source: "reference", rustEligible: false, isStale: false
      }));
      await waitFor(() => expect(canvas.evaluation?.errors).toHaveLength(1));
      expect(canvas.evaluation?.computedGeometry.size).toBeGreaterThan(0);
      const computedByName = (name: string) => [...canvas.evaluation!.computedGeometry.values()].find(value => value.name === name);
      expect(computedByName("Base")).toBeDefined();
      expect(computedByName("Far")).toBeUndefined();
      expect(useCadDocumentStore.getState().diagnostics).toContainEqual(expect.objectContaining({
        code: "undefined-geometry-reference", severity: "warning"
      }));
      renderCurrentSurface();
      await waitFor(() => expect(api.postMessage.mock.calls.map(([message]) => message).at(-1)).toBeTruthy());
      const invalidPublication = api.postMessage.mock.calls.map(([message]) => message)
        .filter(message => message.type === "surfaceDiagnosticsPublication" && message.documentVersion === 2 &&
          message.canvasUpdate?.generation === invalidUpdate.generation)
        .at(-1);
      expect(invalidPublication?.graphIdentity).toEqual(invalidGraph.graphIdentity);

      // These are the four intentional independent Base RED assertions. Keep
      // executing the pending and recovery controls after them.
      expect.soft(invalidPublication).toMatchObject({
        graphIdentity: invalidGraph.graphIdentity,
        canvasUpdate: { generation: invalidUpdate.generation, outcome: "terminal" },
        diagnostics: expect.arrayContaining([expect.objectContaining({
          id: expect.stringMatching(/^canvas-evaluation-error:/), severity: "error"
        })])
      });
      expect.soft(feedback.currentCanvasUpdate(session)).toBeNull();
      expect.soft(statusItem.visible).toBe(false);
      expect.soft(progressDiagnosticExists()).toBe(false);

      const recoveryUpdate = updateFor(3);
      holdRustResponses = true;
      const recoveryGraph = await currentGraphFor(3, validSource, recoveryUpdate);
      await waitFor(() => expect(heldRustResponses).toHaveLength(1));
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({
        status: "evaluating", source: "rust", rustEligible: true, isStale: true
      }));
      renderCurrentSurface();
      const pendingPublication = api.postMessage.mock.calls.map(([message]) => message)
        .filter(message => message.type === "surfaceDiagnosticsPublication" && message.documentVersion === 3 &&
          message.canvasUpdate?.generation === recoveryUpdate.generation)
        .at(-1);
      expect(pendingPublication).toBeTruthy();
      expect(pendingPublication?.canvasUpdate).not.toMatchObject({ outcome: "terminal" });
      expect(feedback.currentCanvasUpdate(session)).toMatchObject({
        generation: recoveryUpdate.generation, documentVersion: 3
      });
      expect(statusItem.visible).toBe(true);
      expect(progressDiagnosticExists()).toBe(true);

      if (!invalidPublication || !pendingPublication || !webview || !canvas.props) {
        throw new Error("Expected current and prior Canvas publications before testing old-generation rejection");
      }
      const delayedOldTerminal = {
        ...invalidPublication,
        presentationId: pendingPublication.presentationId + 1,
        canvasUpdate: { generation: invalidUpdate.generation, outcome: "terminal" as const }
      };
      expect(feedback.accept(session, delayedOldTerminal)).toBe(true);
      expect(feedback.currentCanvasUpdate(session)).toMatchObject({
        generation: recoveryUpdate.generation, documentVersion: 3
      });
      expect(statusItem.visible).toBe(true);
      expect(progressDiagnosticExists()).toBe(true);

      const latestProps = canvas.props;
      const latestProgress = latestProps.canvasUpdateProgress as { documentVersion: number; generation: number };
      webview.rerender(<realWebview.VSCodeDrawingCanvas
        {...latestProps as never}
        canvasUpdateProgress={{ ...latestProgress }}
      />);
      webview.rerender(<realWebview.VSCodeDrawingCanvas
        {...latestProps as never}
        canvasUpdateProgress={{ ...latestProgress }}
      />);
      await waitFor(() => {
        const current = api.postMessage.mock.calls.map(([message]) => message)
          .filter(message => message.type === "surfaceDiagnosticsPublication" && message.documentVersion === 3 &&
            message.canvasUpdate?.generation === recoveryUpdate.generation)
          .at(-1);
        expect(current?.presentationId).toBeGreaterThan(delayedOldTerminal.presentationId);
      });
      expect(feedback.currentCanvasUpdate(session)).toMatchObject({
        generation: recoveryUpdate.generation, documentVersion: 3
      });
      expect(statusItem.visible).toBe(true);
      expect(progressDiagnosticExists()).toBe(true);

      holdRustResponses = false;
      heldRustResponses.shift()!();
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({
        status: "ready", source: "rust", rustEligible: true, isStale: false
      }));
      await waitFor(() => expect(canvas.evaluation?.errors).toEqual([]));
      expect(recoveryGraph.graphIdentity).toEqual(expect.objectContaining({
        hostDocumentUri: uri.toString(), graphRevision: expect.any(Number), sourceRevision: expect.any(Number)
      }));
      expect(useCadDocumentStore.getState().diagnostics.filter(item => item.code === "undefined-geometry-reference")).toEqual([]);
      renderCurrentSurface();
      await waitFor(() => expect(completions).toHaveLength(2));
      expect(completions[1]).toMatchObject({
        accepted: true,
        message: {
          documentVersion: 3, updateGeneration: recoveryUpdate.generation, graphIdentity: recoveryGraph.graphIdentity
        }
      });
      expect(drawCalls.clearRect.mock.calls.length).toBeGreaterThan(1);
      await waitFor(() => expect(feedback.currentCanvasUpdate(session)).toBeNull());
      expect(statusItem.visible).toBe(false);
      expect(progressDiagnosticExists()).toBe(false);
      expect(evaluationDiagnosticExists()).toBe(false);
      expect(acceptedPublications).toContain(true);

      const nonExampleSource = `${validSource}\nline Outside = segment(start: Missing#start, end: (800, 0))`;
      const nonExampleUpdate = updateFor(4);
      const nonExampleGraph = await currentGraphFor(4, nonExampleSource, nonExampleUpdate);
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({
        status: "idle", source: "reference", rustEligible: false, isStale: false
      }));
      await waitFor(() => expect(canvas.evaluation?.errors.some(error => error.elementName === "Outside")).toBe(true));
      expect(useCadDocumentStore.getState().diagnostics).toContainEqual(expect.objectContaining({
        code: "undefined-geometry-reference", severity: "warning"
      }));
      renderCurrentSurface();
      const nonExamplePublication = api.postMessage.mock.calls.map(([message]) => message)
        .filter(message => message.type === "surfaceDiagnosticsPublication" && message.documentVersion === 4 &&
          message.canvasUpdate?.generation === nonExampleUpdate.generation)
        .at(-1);
      expect(nonExamplePublication).toMatchObject({
        graphIdentity: nonExampleGraph.graphIdentity,
        canvasUpdate: { generation: nonExampleUpdate.generation, outcome: "terminal" },
        diagnostics: expect.arrayContaining([expect.objectContaining({
          id: expect.stringMatching(/^canvas-evaluation-error:/), severity: "error"
        })])
      });
      expect(evaluationDiagnosticExists()).toBe(true);

      const formalBaseErrorSource = validSource.replace(
        "line Base = segment(start: (0, 0), end: (100, 0))",
        "line Base = segment(start: Missing#start, end: (100, 0))"
      );
      expect(formalBaseErrorSource).not.toBe(validSource);
      const formalBaseUpdate = updateFor(5);
      const formalBaseGraph = await currentGraphFor(5, formalBaseErrorSource, formalBaseUpdate);
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({
        status: "idle", source: "reference", rustEligible: false, isStale: false
      }));
      await waitFor(() => expect(canvas.evaluation?.errors.some(error => error.elementName === "Base")).toBe(true));
      expect(useCadDocumentStore.getState().diagnostics).toContainEqual(expect.objectContaining({
        code: "undefined-geometry-reference", severity: "warning"
      }));
      renderCurrentSurface();
      const formalBasePublication = api.postMessage.mock.calls.map(([message]) => message)
        .filter(message => message.type === "surfaceDiagnosticsPublication" && message.documentVersion === 5 &&
          message.canvasUpdate?.generation === formalBaseUpdate.generation)
        .at(-1);
      expect(formalBasePublication).toMatchObject({
        graphIdentity: formalBaseGraph.graphIdentity,
        canvasUpdate: { generation: formalBaseUpdate.generation, outcome: "terminal" },
        diagnostics: expect.arrayContaining([expect.objectContaining({
          id: expect.stringMatching(/^canvas-evaluation-error:/), severity: "error"
        })])
      });

      const undoUpdate = updateFor(6);
      const undoGraph = await currentGraphFor(6, validSource, undoUpdate, "undo");
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({
        status: "ready", source: "rust", rustEligible: true, isStale: false
      }));
      await waitFor(() => expect(canvas.evaluation?.errors).toEqual([]));
      expect(useCadDocumentStore.getState().sourceText).toBe(validSource);
      expect(useCadDocumentStore.getState().diagnostics.filter(item => item.code === "undefined-geometry-reference")).toEqual([]);
      renderCurrentSurface();
      await waitFor(() => expect(completions).toHaveLength(3));
      expect(completions[2]).toMatchObject({
        accepted: true,
        message: {
          documentVersion: 6, updateGeneration: undoUpdate.generation, graphIdentity: undoGraph.graphIdentity
        }
      });
      await waitFor(() => expect(feedback.currentCanvasUpdate(session)).toBeNull());
      expect(statusItem.visible).toBe(false);
      expect(progressDiagnosticExists()).toBe(false);
      expect(evaluationDiagnosticExists()).toBe(false);
      expect(drawCalls.clearRect.mock.calls.length).toBeGreaterThan(2);
    } finally {
      drawing?.unmount();
      webview?.unmount();
      app.unmount();
      registry.clear();
      host.dispose();
      feedback.dispose();
      getContext.mockRestore();
      width.mockRestore();
      height.mockRestore();
      vi.unstubAllGlobals();
    }
  }, 30000);

  it.each([
    { variant: "H3", header: "const OtherSpare: number = 42\nexport module Showing(extra: number) {\n}\nmodule Private() {\n}\n" },
    { variant: "reduced", header: "" }
  ])("#2032 settles an undefined binding after a current draw ($variant)", async ({ variant, header }) => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;

    const validSource = `nui 1\n${header}const used: number = 5\npoint P = coordinate(x: used, y: 0)`;
    const invalidSource = `${validSource}\nconst broken: number = 8 + missing`;
    const recoveredSource = validSource.replace("used: number = 5", "used: number = 8");
    const path = `/tmp/issue-2032-${variant}/local.nui`;
    const uri = vscode.Uri.file(path) as unknown as HostTestUri;
    let sourceText = validSource;
    const document: HostTestDocument = {
      uri, fileName: path, version: 1, isDirty: false, getText: () => sourceText,
      offsetAt: ({ line, character }) => sourceText.split("\n").slice(0, line)
        .reduce((total, value) => total + value.length + 1, 0) + character,
      positionAt: offset => {
        const prefix = sourceText.slice(0, offset).split("\n");
        return { line: prefix.length - 1, character: prefix.at(-1)!.length };
      }
    };
    vscodeHost.documents = [document];

    const registry = new VscodeWebviewSessionRegistry();
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("canvas", uri.toString());
    const statusItem = vscodeHost.statusBarItems.at(-1)!;
    const host = createVscodeModuleMultiDocumentHost();
    const publications: VscodeMultiDocumentGraphPublication[] = [];
    const acceptedByPresentationId = new Map<number, boolean>();
    const completions: Array<{ message: Record<string, unknown>; accepted: boolean }> = [];
    const heldRustDeliveries: Array<() => void> = [];
    let holdRust = false;
    const send = (data: unknown) => window.dispatchEvent(new MessageEvent("message", { data }));
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "webviewReady" && "incarnationId" in message && typeof message.incarnationId === "string") {
        const challengeId = feedback.beginIncarnationChallenge(session);
        if (challengeId) queueMicrotask(() => act(() => send({ type: "surfaceFeedbackIncarnationChallenge", challengeId })));
      } else if (message.type === "surfaceFeedbackIncarnationAcknowledgement") {
        feedback.confirmIncarnation(session, message);
      } else if (message.type === "rustEvaluationRequest") {
        void rust.evaluateInput(message.input).then(
          payload => {
            const deliver = () => act(() => send({ type: "rustEvaluationResponse", id: message.id, payload }));
            if (holdRust) heldRustDeliveries.push(deliver);
            else deliver();
          },
          error => act(() => send({ type: "rustEvaluationError", id: message.id, error: String(error) }))
        );
      } else if (message.type === "surfaceDiagnosticsPublication") {
        acceptedByPresentationId.set(message.presentationId, feedback.accept(session, message));
      } else if (message.type === "canvasFrameDrawn") {
        completions.push({
          message: message as unknown as Record<string, unknown>,
          accepted: feedback.completeCanvasUpdate(session, message)
        });
      }
    }) };
    setVscodeWebviewApi(api);
    const app = render(<VSCodeApp api={api} />);
    const realWebview = await vi.importActual<typeof import("../src/vscode/VSCodeDrawingCanvas")>(
      "../src/vscode/VSCodeDrawingCanvas"
    );
    const realRenderer = await vi.importActual<typeof import("../src/components/DrawingCanvas")>(
      "../src/components/DrawingCanvas"
    );
    const drawCalls = { clearRect: vi.fn(), stroke: vi.fn(), lineTo: vi.fn() };
    const drawContext = new Proxy({
      ...drawCalls,
      measureText: (value: string) => ({ width: value.length * 6 })
    }, {
      get: (target, key) => Reflect.get(target, key) ?? (() => undefined),
      set: () => true
    }) as unknown as CanvasRenderingContext2D;
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(drawContext);
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    let webview: ReturnType<typeof render> | undefined;
    let drawing: ReturnType<typeof render> | undefined;

    const updateFor = (documentVersion: number) => {
      const update = feedback.beginCanvasUpdate(session, { documentVersion, message: "Updating Canvas…" });
      if (!update) throw new Error(`Expected Canvas update generation for document ${documentVersion}`);
      act(() => send({ type: "canvasUpdateProgress", documentVersion, generation: update.generation }));
      return update;
    };
    const currentGraphFor = async (
      documentVersion: number,
      nextSource: string,
      update: { generation: number; documentVersion: number },
      reason: "edit" | "undo" = "edit"
    ) => {
      sourceText = nextSource;
      document.version = documentVersion;
      await act(async () => {
        for (const listener of vscodeHost.changeListeners) listener({ document, contentChanges: [{ text: sourceText }] });
        send({ type: "commitText", sourceText, documentVersion, reason, hostDocumentUri: uri.toString() });
      });
      await waitFor(() => expect(publications.at(-1)).toMatchObject({
        status: "current", documentVersion, graph: { rootSource: { normalizedSource: sourceText } }
      }));
      const publication = publications.at(-1);
      if (publication?.status !== "current") throw new Error("Expected current Host graph");
      const graphIdentity = {
        hostDocumentUri: publication.hostDocumentUri,
        graphRevision: publication.graph.revision,
        sourceRevision: publication.graph.rootSource.sourceRevision
      };
      expect(feedback.setCanvasUpdateGraphIdentity(session, update, graphIdentity)).toBe(true);
      return { publication, graphIdentity };
    };
    const renderCurrentSurface = () => {
      if (!canvas.props) throw new Error("VSCodeApp did not provide current production Canvas props");
      if (!webview) webview = render(<realWebview.VSCodeDrawingCanvas {...canvas.props as never} />);
      else webview.rerender(<realWebview.VSCodeDrawingCanvas {...canvas.props as never} />);
      if (!drawingSurface.props) throw new Error("VSCodeDrawingCanvas did not provide production DrawingCanvas props");
      if (!drawing) drawing = render(<realRenderer.DrawingCanvas {...drawingSurface.props as never} />);
      else drawing.rerender(<realRenderer.DrawingCanvas {...drawingSurface.props as never} />);
    };
    const progressDiagnosticExists = () => {
      const target = `nuinui-surface-feedback:/canvas/document/${encodeURIComponent(uri.toString())}`;
      const collection = vscodeHost.surfaceDiagnosticCollections.find(item => item.name === "nuinuiCAD surface feedback");
      return [...(collection?.entries.get(target) ?? [])].some((item) =>
        typeof item === "object" && item !== null && "code" in item && item.code === "canvas-update-progress"
      );
    };
    try {
      registry.set({ documentUri: uri.toString(), surfaceKind: "canvas", receiveMultiDocumentGraphPublication: publication => {
        publications.push(publication);
        act(() => send(publication));
      } });
      await act(async () => send({
        type: "replaceTextDocument", sourceText, documentVersion: 1, hostDocumentUri: uri.toString()
      }));
      host.start();
      await waitFor(() => expect(publications.at(-1)).toMatchObject({
        status: "current", documentVersion: 1, graph: { rootSource: { normalizedSource: validSource } }
      }));
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({
        status: "ready", source: "rust", rustEligible: true, isStale: false
      }));
      await waitFor(() => expect(canvas.evaluation?.errors).toEqual([]));
      webview = render(<realWebview.VSCodeDrawingCanvas {...canvas.props as never} />);
      await waitFor(() => expect(feedback.confirmedIncarnationId(session)).toBeTruthy());

      const initialUpdate = updateFor(1);
      const initialGraph = publications.at(-1);
      if (initialGraph?.status !== "current") throw new Error("Expected initial current Host graph");
      const initialIdentity = {
        hostDocumentUri: initialGraph.hostDocumentUri,
        graphRevision: initialGraph.graph.revision,
        sourceRevision: initialGraph.graph.rootSource.sourceRevision
      };
      expect(feedback.setCanvasUpdateGraphIdentity(session, initialUpdate, initialIdentity)).toBe(true);
      renderCurrentSurface();
      await waitFor(() => expect(completions).toHaveLength(1));
      expect(completions[0]).toMatchObject({
        accepted: true,
        message: {
          documentVersion: 1, updateGeneration: initialUpdate.generation, graphIdentity: initialIdentity
        }
      });
      expect(drawCalls.clearRect).toHaveBeenCalled();
      const presentedPoint = () => [...(canvas.evaluation?.computedGeometry.values() ?? [])].find(x => x.name === "P");
      expect(presentedPoint()).toMatchObject({ kind: "point", x: 5, y: 0 });
      expect(feedback.currentCanvasUpdate(session)).toBeNull();
      expect(statusItem.visible).toBe(false);
      expect(progressDiagnosticExists()).toBe(false);

      holdRust = true;
      const invalidUpdate = updateFor(2);
      const invalidGraph = await currentGraphFor(2, invalidSource, invalidUpdate);
      await waitFor(() => expect(useCadDocumentStore.getState().bindingIssueDiagnostics)
        .toContainEqual(expect.objectContaining({ code: "undefined-binding", severity: "error" })));
      await waitFor(() => expect(heldRustDeliveries.length).toBeGreaterThan(0));
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({ status: "evaluating" }));
      renderCurrentSurface();
      expect(feedback.currentCanvasUpdate(session)).toMatchObject({
        documentVersion: 2, generation: invalidUpdate.generation
      });
      expect(statusItem.visible).toBe(true);
      expect(progressDiagnosticExists()).toBe(true);
      holdRust = false;
      for (const deliver of heldRustDeliveries.splice(0)) deliver();
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({
        status: "ready", source: "rust", rustEligible: true, isStale: false,
        evaluationRevision: useCadDocumentStore.getState().compiledDocumentRevision
      }));
      expect(useCadDocumentStore.getState().sourceText).toBe(invalidSource);
      expect(presentedPoint()).toMatchObject({ kind: "point", x: 5, y: 0 });
      renderCurrentSurface();
      const state = useCadDocumentStore.getState();
      const publicationsForError = api.postMessage.mock.calls.flatMap(([message]) =>
        message.type === "surfaceDiagnosticsPublication" && message.documentVersion === 2
          ? [message] : []);
      const errorPublication = publicationsForError.findLast(message =>
        message.canvasUpdate?.generation === invalidUpdate.generation
      );
      expect(errorPublication).toMatchObject({
        graphIdentity: invalidGraph.graphIdentity,
        canvasUpdate: { generation: invalidUpdate.generation }
      });
      expect(errorPublication && acceptedByPresentationId.get(errorPublication.presentationId)).toBe(true);
      process.stdout.write(`[#2032 ${variant}] ${JSON.stringify({
        update: invalidUpdate,
        graph: invalidGraph.graphIdentity,
        graphValid: invalidGraph.publication.graph.valid,
        runtime: invalidGraph.publication.canvasRuntime ? (invalidGraph.publication.canvasRuntime.identityOnly ? "identity-only" : "full") : "absent",
        sourceRevision: state.sourceRevision,
        compiledDocumentRevision: state.compiledDocumentRevision,
        docTextMatches: state.docText === state.sourceText,
        evaluation: Object.fromEntries(Object.entries(canvas.props?.evaluationState ?? {}).filter(([key]) => key !== "evaluation" && key !== "graph")),
        point: presentedPoint(),
        classification: {
          terminalProp: canvas.props?.canvasUpdateTerminal,
          suppressUnverifiedGeometry: canvas.props?.suppressUnverifiedGeometry,
          drawState: drawingSurface.props?.evaluationState && Object.fromEntries(
            Object.entries(drawingSurface.props.evaluationState).filter(([key]) => key !== "evaluation")
          ),
          currentFrameCompletions: completions.filter(completion => completion.message.documentVersion === 2)
        },
        publications: publicationsForError.map(message => ({
          graphIdentity: message.graphIdentity,
          update: message.canvasUpdate,
          presentationId: message.presentationId,
          incarnationId: message.incarnationId
        })),
        publicationAcceptance: publicationsForError.map(message => acceptedByPresentationId.get(message.presentationId)),
        pending: feedback.currentCanvasUpdate(session),
        statusVisible: statusItem.visible,
        progressDiagnostic: progressDiagnosticExists()
      })}\n`);
      expect.soft(errorPublication).toMatchObject({
        canvasUpdate: { outcome: "terminal" },
        diagnostics: expect.arrayContaining([expect.objectContaining({ id: "canvas-update-stale" })])
      });
      expect(errorPublication?.canvasUpdate?.frameIdentity).toBeUndefined();
      expect(completions.some(item => item.message.documentVersion === 2)).toBe(false);
      expect.soft(feedback.currentCanvasUpdate(session)).toBeNull();
      expect.soft(statusItem.visible).toBe(false);
      expect.soft(progressDiagnosticExists()).toBe(false);

      holdRust = true;
      const recoveryUpdate = updateFor(3);
      const recoveryGraph = await currentGraphFor(3, recoveredSource, recoveryUpdate);
      await waitFor(() => expect(heldRustDeliveries.length).toBeGreaterThan(0));
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({ status: "evaluating" }));
      renderCurrentSurface();
      expect(completions.some(item => item.message.documentVersion === 3)).toBe(false);

      // Deliver the actual old messages, rather than attaching stale metadata to a
      // fabricated completion. The previous revision must not settle this generation.
      if (!errorPublication) throw new Error("Expected v2 Canvas evidence");
      const delayedErrorAccepted = feedback.accept(session, errorPublication);
      const priorFrame = api.postMessage.mock.calls.map(([message]) => message)
        .find(message => message.type === "canvasFrameDrawn" && message.documentVersion === 1);
      if (!priorFrame || priorFrame.type !== "canvasFrameDrawn") throw new Error("Expected v1 frame");
      const delayedFrameAccepted = feedback.completeCanvasUpdate(session, priorFrame);
      expect(delayedErrorAccepted).toBe(false);
      expect(delayedFrameAccepted).toBe(false);
      expect(feedback.currentCanvasUpdate(session)).toMatchObject({
        documentVersion: 3, generation: recoveryUpdate.generation
      });
      expect(statusItem.visible).toBe(true);
      expect(progressDiagnosticExists()).toBe(true);
      process.stdout.write(`[#2032 ${variant} recovery] held Rust and stale v2 publication/v1 completion rejected; v3 pending\n`);

      holdRust = false;
      for (const deliver of heldRustDeliveries.splice(0)) deliver();
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({
        status: "ready", source: "rust", rustEligible: true, isStale: false
      }));
      await waitFor(() => expect(presentedPoint()).toMatchObject({ kind: "point", x: 8, y: 0 }));
      expect(useCadDocumentStore.getState().bindingIssueDiagnostics).toEqual([]);
      expect(feedback.currentCanvasUpdate(session)).toMatchObject({
        documentVersion: 3, generation: recoveryUpdate.generation
      });
      expect(statusItem.visible).toBe(true);
      expect(progressDiagnosticExists()).toBe(true);
      expect(completions.some(item => item.message.documentVersion === 3)).toBe(false);
      renderCurrentSurface();
      await waitFor(() => expect(completions).toContainEqual(expect.objectContaining({
        accepted: true,
        message: expect.objectContaining({ documentVersion: 3, graphIdentity: recoveryGraph.graphIdentity })
      })));
      expect(feedback.currentCanvasUpdate(session)).toBeNull();
      expect(statusItem.visible).toBe(false);
      expect(progressDiagnosticExists()).toBe(false);
    } finally {
      drawing?.unmount();
      webview?.unmount();
      app.unmount();
      registry.clear();
      host.dispose();
      feedback.dispose();
      getContext.mockRestore();
      width.mockRestore();
      height.mockRestore();
      vi.unstubAllGlobals();
    }
  }, 30000);

  it("#1700 keeps synchronous reference errors pending until the Host graph is authoritative", async () => {
    authoredCanvas.enabled = true;
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;

    const fixture = readFileSync(join(process.cwd(), "test/fixtures/issue-1760/output.nui"), "utf8");
    const sourceText = fixture.replace(
      "line Far = segment(start: (600, 0), end: (700, 0))",
      "line Far = segment(start: Missing#start, end: (700, 0))"
    );
    expect(sourceText).not.toBe(fixture);
    const path = "/tmp/issue-1700-awaiting-host-graph/output.nui";
    const uri = vscode.Uri.file(path) as unknown as HostTestUri;
    const document: HostTestDocument = {
      uri, fileName: path, version: 1, isDirty: false, getText: () => sourceText,
      offsetAt: ({ line, character }) => sourceText.split("\n").slice(0, line)
        .reduce((total, value) => total + value.length + 1, 0) + character,
      positionAt: offset => {
        const prefix = sourceText.slice(0, offset).split("\n");
        return { line: prefix.length - 1, character: prefix.at(-1)!.length };
      }
    };
    vscodeHost.documents = [document];

    const registry = new VscodeWebviewSessionRegistry();
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("canvas", uri.toString());
    const statusItem = vscodeHost.statusBarItems.at(-1)!;
    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    const graphPublications: VscodeMultiDocumentGraphPublication[] = [];
    const surfacePublications: Array<Record<string, unknown>> = [];
    const acceptedPublications: boolean[] = [];
    let deliverGraphToCanvas = false;
    const send = (data: unknown) => window.dispatchEvent(new MessageEvent("message", { data }));
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "webviewReady" && "incarnationId" in message && typeof message.incarnationId === "string") {
        const challengeId = feedback.beginIncarnationChallenge(session);
        if (challengeId) queueMicrotask(() => act(() => send({ type: "surfaceFeedbackIncarnationChallenge", challengeId })));
      } else if (message.type === "surfaceFeedbackIncarnationAcknowledgement") {
        feedback.confirmIncarnation(session, message);
      } else if (message.type === "rustEvaluationRequest") {
        void rust.evaluateInput(message.input).then(
          payload => act(() => send({ type: "rustEvaluationResponse", id: message.id, payload })),
          error => act(() => send({ type: "rustEvaluationError", id: message.id, error: String(error) }))
        );
      } else if (message.type === "surfaceDiagnosticsPublication") {
        surfacePublications.push(message as unknown as Record<string, unknown>);
        acceptedPublications.push(feedback.accept(session, message));
      }
    }) };
    setVscodeWebviewApi(api);
    const app = render(<VSCodeApp api={api} />);
    const realWebview = await vi.importActual<typeof import("../src/vscode/VSCodeDrawingCanvas")>(
      "../src/vscode/VSCodeDrawingCanvas"
    );
    const realRenderer = await vi.importActual<typeof import("../src/components/DrawingCanvas")>(
      "../src/components/DrawingCanvas"
    );
    const drawContext = new Proxy({ measureText: (value: string) => ({ width: value.length * 6 }) }, {
      get: (target, key) => Reflect.get(target, key) ?? (() => undefined),
      set: () => true
    }) as unknown as CanvasRenderingContext2D;
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(drawContext);
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    let webview: ReturnType<typeof render> | undefined;
    let drawing: ReturnType<typeof render> | undefined;
    const progressDiagnosticExists = () => {
      const target = `nuinui-surface-feedback:/canvas/document/${encodeURIComponent(uri.toString())}`;
      const collection = vscodeHost.surfaceDiagnosticCollections.find(item => item.name === "nuinuiCAD surface feedback");
      return [...(collection?.entries.get(target) ?? [])].some((item) =>
        typeof item === "object" && item !== null && "code" in item && item.code === "canvas-update-progress"
      );
    };
    const renderCurrentSurface = () => {
      if (!canvas.props) throw new Error("VSCodeApp did not provide production Canvas props");
      if (!webview) webview = render(<realWebview.VSCodeDrawingCanvas {...canvas.props as never} />);
      else webview.rerender(<realWebview.VSCodeDrawingCanvas {...canvas.props as never} />);
      if (!drawingSurface.props) throw new Error("VSCodeDrawingCanvas did not provide production DrawingCanvas props");
      if (!drawing) drawing = render(<realRenderer.DrawingCanvas {...drawingSurface.props as never} />);
      else drawing.rerender(<realRenderer.DrawingCanvas {...drawingSurface.props as never} />);
    };

    try {
      registry.set({
        documentUri: uri.toString(),
        surfaceKind: "canvas",
        receiveMultiDocumentGraphPublication: publication => {
          graphPublications.push(publication);
          if (deliverGraphToCanvas) act(() => send(publication));
        }
      });
      await act(async () => send({
        type: "replaceTextDocument", sourceText, documentVersion: 1, hostDocumentUri: uri.toString()
      }));
      await waitFor(() => expect(canvas.props?.awaitingHostGraph).toBe(true));
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({
        status: "idle", source: "reference", rustEligible: false, isStale: false
      }));
      await waitFor(() => expect(canvas.evaluation?.errors).toHaveLength(1));

      const update = feedback.beginCanvasUpdate(session, { documentVersion: 1, message: "Updating Canvas…" });
      if (!update) throw new Error("Expected Host Canvas update generation");
      await act(async () => send({ type: "canvasUpdateProgress", documentVersion: 1, generation: update.generation }));
      renderCurrentSurface();
      await waitFor(() => expect(feedback.confirmedIncarnationId(session)).toBeTruthy());
      await waitFor(() => expect(surfacePublications.some(publication =>
        publication.documentVersion === 1 &&
        (publication.canvasUpdate as { generation?: number } | undefined)?.generation === update.generation
      )).toBe(true));

      const awaitingGraphPublication = surfacePublications.filter(publication =>
        publication.documentVersion === 1 &&
        (publication.canvasUpdate as { generation?: number } | undefined)?.generation === update.generation
      ).at(-1);
      expect.soft(awaitingGraphPublication?.canvasUpdate).not.toMatchObject({ outcome: "terminal" });
      expect.soft(feedback.currentCanvasUpdate(session)).toMatchObject({
        generation: update.generation, documentVersion: 1
      });
      expect.soft(statusItem.visible).toBe(true);
      expect.soft(progressDiagnosticExists()).toBe(true);

      host.start();
      await waitFor(() => expect(graphPublications.at(-1)).toMatchObject({
        status: "current", documentVersion: 1, graph: { rootSource: { normalizedSource: sourceText } }
      }));
      const authoritativeGraph = graphPublications.at(-1);
      if (authoritativeGraph?.status !== "current") throw new Error("Expected the authoritative current Host graph");
      deliverGraphToCanvas = true;
      act(() => send(authoritativeGraph));
      await waitFor(() => expect(canvas.props?.awaitingHostGraph).toBe(false));
      await waitFor(() => expect(canvas.props?.feedbackGraphIdentity).toEqual({
        hostDocumentUri: authoritativeGraph.hostDocumentUri,
        graphRevision: authoritativeGraph.graph.revision,
        sourceRevision: authoritativeGraph.graph.rootSource.sourceRevision
      }));
      renderCurrentSurface();

      await waitFor(() => {
        const terminal = surfacePublications.filter(publication =>
          publication.documentVersion === 1 &&
          (publication.canvasUpdate as { generation?: number; outcome?: string } | undefined)?.generation === update.generation &&
          (publication.canvasUpdate as { outcome?: string } | undefined)?.outcome === "terminal"
        ).at(-1);
        expect(terminal?.graphIdentity).toEqual({
          hostDocumentUri: authoritativeGraph.hostDocumentUri,
          graphRevision: authoritativeGraph.graph.revision,
          sourceRevision: authoritativeGraph.graph.rootSource.sourceRevision
        });
        expect(terminal?.diagnostics).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: expect.stringMatching(/^canvas-evaluation-error:/), severity: "error" })
        ]));
      });
      expect(feedback.currentCanvasUpdate(session)).toBeNull();
      expect(statusItem.visible).toBe(false);
      expect(progressDiagnosticExists()).toBe(false);
      expect(acceptedPublications).toContain(true);
    } finally {
      drawing?.unmount();
      webview?.unmount();
      app.unmount();
      registry.clear();
      host.dispose();
      feedback.dispose();
      getContext.mockRestore();
      width.mockRestore();
      height.mockRestore();
      vi.unstubAllGlobals();
    }
  }, 30000);

  const withIssue1742Canvas = async (
    sourceText: string,
    verify: (context: {
      publication: Extract<VscodeMultiDocumentGraphPublication, { status: "current" }>;
      snapshot: VscodeMultiDocumentDiagnosticSnapshot;
      api: { postMessage: ReturnType<typeof vi.fn<(message: VscodeToExtensionMessage) => void>> };
      host: ReturnType<typeof createVscodeModuleMultiDocumentHost>;
      document: vscode.TextDocument;
    }) => Promise<void>,
    fixture?: { rootPath: string; library: string }
  ) => {
    authoredCanvas.enabled = true;
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;
    const rootPath = fixture?.rootPath ?? "/tmp/issue-1742/root.nui";
    const uri = vscode.Uri.file(rootPath) as unknown as HostTestUri;
    const document: HostTestDocument = {
      uri, fileName: rootPath, version: 1, isDirty: false, getText: () => sourceText,
      offsetAt: ({ line, character }) => sourceText.split("\n").slice(0, line)
        .reduce((length, text) => length + text.length + 1, character),
      positionAt: (offset) => {
        const lines = sourceText.slice(0, offset).split("\n");
        return { line: lines.length - 1, character: lines.at(-1)!.length };
      }
    };
    vscodeHost.documents = [document];
    const libraryPath = rootPath.replace(/[^/]+$/, "mini_lib.nui");
    vscodeHost.files.set(libraryPath, fixture ? Buffer.from(fixture.library)
      : readFileSync(join(process.cwd(), "test/fixtures/issue-1710/mini_lib.nui")));
    const registry = new VscodeWebviewSessionRegistry();
    const publications: VscodeMultiDocumentGraphPublication[] = [];
    registry.set({
      documentUri: uri.toString(),
      surfaceKind: "canvas",
      receiveMultiDocumentGraphPublication: publication => {
        publications.push(publication);
        act(() => window.dispatchEvent(new MessageEvent("message", { data: publication })));
      }
    });
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type !== "rustEvaluationRequest") return;
      void rust.evaluateInput(message.input).then(
        payload => act(() => window.dispatchEvent(new MessageEvent("message", {
          data: { type: "rustEvaluationResponse", id: message.id, payload }
        }))),
        error => act(() => window.dispatchEvent(new MessageEvent("message", {
          data: { type: "rustEvaluationError", id: message.id, error: String(error) }
        })))
      );
    }) };
    setVscodeWebviewApi(api);
    const app = render(<VSCodeApp api={api} />);
    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    try {
      act(() => window.dispatchEvent(new MessageEvent("message", { data: {
        type: "replaceTextDocument", sourceText, documentVersion: 1, hostDocumentUri: uri.toString()
      } })));
      host.start();
      await waitFor(() => expect(publications.at(-1)?.status).toBe("current"));
      const publication = publications.at(-1);
      const diagnostics = host.diagnosticsStateFor(document as unknown as vscode.TextDocument);
      if (publication?.status !== "current" || diagnostics.status !== "current" || diagnostics.owner !== "multi-document") {
        throw new Error("Expected the production Host graph and compiler snapshot");
      }
      await verify({ publication, snapshot: diagnostics.snapshot, api, host, document: document as unknown as vscode.TextDocument });
    } finally {
      host.dispose();
      registry.clear();
      app.unmount();
    }
  };

  it.each([
    ["bare", "Missing"],
    ["partial", "Missing#start"],
    ["valid", "Visible#start"]
  ] as const)("#2038 distinguishes cold bare Missing from partial and valid imported frames (%s)", async (variant, anchor) => {
    const source = "nui 1\n\n" +
      'import "./mini_lib.nui" as lib\n\n' +
      "point Base = coordinate(x: 0, y: 0)\n" +
      "instance N = lib::Marker(origin: Base)\n" +
      "line Visible = segment(start: Base, end: (80, 0))\n" +
      `line Probe = segment(start: ${anchor}, end: (120, 0))`;
    const library = "nui 1\n\nexport module Marker(origin: point) {\n" +
      "  point Tip = offset(from: origin, dx: 10, dy: 20)\n  export { Tip: Tip }\n}";
    await withIssue1742Canvas(source, async ({ publication, snapshot, api }) => {
      const compiled = snapshot.compiled;
      if (!compiled) throw new Error("Expected current production compiler snapshot");
      const { graph } = snapshot;
      expect(graph.valid).toBe(true);
      expect(publication.graph.rootSource.normalizedSource).toBe(source);
      expect(compiled.spans.sourceMap.source).toBe(source);
      const from = source.lastIndexOf(anchor);
      const warning = compiled.diagnostics.find(diagnostic => diagnostic.code === "undefined-geometry-reference");
      if (variant !== "valid") expect(warning).toMatchObject({
        severity: "warning", exactSpanOnly: true,
        physicalSpan: { sourceRevision: publication.graph.rootSource.sourceRevision, segments: [{ from, to: from + 7 }] }
      });
      else expect(warning).toBeUndefined();

      const probe = compiled.document?.elements.find(element => element.name === "Probe");
      const local = useCadDocumentStore.getState();
      const state = canvas.props?.evaluationState as
        Pick<NonNullable<Parameters<typeof import("../src/vscode/VSCodeDrawingCanvas").VSCodeDrawingCanvas>[0]["evaluationState"]>,
          "status" | "evaluationRevision" | "evaluationRequestRevision" | "isStale" | "error"> | undefined;
      process.stdout.write(`[#2038 ${variant} producer] ${JSON.stringify({
        graph: publication.graph.revision, source: publication.graph.rootSource.sourceRevision,
        runtime: publication.canvasRuntime ? { identity: publication.canvasRuntime.identityOnly,
          rustEligible: publication.canvasRuntime.preparedRustEvaluation?.rustEligible } : null,
        compiler: { document: Boolean(compiled.document), contextValid: compiled.moduleRuntimeContext?.valid,
          diagnostics: compiled.diagnostics.map(d => [d.code, d.severity]),
          anchor: probe?.type === "line" ? probe.startPoint : null },
        local: { document: Boolean(local.currentCompiled.document), lastGoodMatches: local.docText === source,
          sourceMatches: local.sourceText === source, compileSourceMatches: local.currentCompiled.spans.sourceMap.source === source,
          revision: local.currentCompiled.spans.sourceMap.sourceRevision, errors: local.currentCompiled.diagnostics.map(d => d.code) },
        view: { awaiting: canvas.props?.awaitingHostGraph, terminal: canvas.props?.canvasUpdateTerminal,
          stale: Boolean(canvas.props?.staleCanvasPresentation), state: state && {
            status: state.status, revision: state.evaluationRevision, request: state.evaluationRequestRevision,
            isStale: state.isStale, error: state.error },
          rust: api.postMessage.mock.calls.filter(([m]) => m.type === "rustEvaluationRequest").length }
      })}\n`);
      if (variant === "bare") {
        expect(publication.canvasRuntime).toBeNull();
        expect(probe).toMatchObject({ type: "line", startPoint: { mode: "reference", pointId: "Missing" } });
        expect(state).toMatchObject({ status: "idle", isStale: true });
        expect(canvas.props?.awaitingHostGraph).toBe(false);
        expect(api.postMessage.mock.calls.some(([message]) => message.type === "rustEvaluationRequest")).toBe(false);
        return;
      }
      expect(publication.canvasRuntime).toMatchObject({
        graphRevision: publication.graph.revision, rootSourceRevision: publication.graph.rootSource.sourceRevision,
        preparedRustEvaluation: { rustEligible: true }
      });
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({ status: "ready", isStale: false }));
      const geometry = [...(canvas.evaluation?.computedGeometry.values() ?? [])];
      expect(geometry).toContainEqual(expect.objectContaining({ kind: "line",
        end: expect.objectContaining({ x: 80, y: 0 })
      }));
      expect(geometry).toContainEqual(expect.objectContaining({ kind: "point", x: 10, y: 20 }));
      expect(geometry.some(shape => shape.kind === "line" && shape.end.x === 120)).toBe(variant === "valid");
    }, { rootPath: `/tmp/issue-2038-${variant}/stage8.nui`, library });
  });

  it.each(["start", "end"] as const)("publishes current Stage 8 partial geometry for a missing %s endpoint", async endpoint => {
    const fixtureDirectory = join(process.cwd(), "test/fixtures/issue-1710");
    const missing = `Missing#${endpoint}`;
    const sourceText = [
      readFileSync(join(fixtureDirectory, "stage8.nui"), "utf8").replace("Visible.start", "Visible#start")
        .replace("(80, 0)", "(100, 0)")
        .replace("start: Visible#start, end: (120, 0)", endpoint === "start"
          ? `start: ${missing}, end: (120, 0)`
          : `start: Visible#start, end: ${missing}`).trimEnd(),
      "line Dependent = segment(start: Probe#end, end: (120, 30))",
      "line Independent = segment(start: Base, end: (0, 90))"
    ].join("\n");
    await withIssue1742Canvas(sourceText, async ({ publication, snapshot, api }) => {
      const { compiled, graph } = snapshot;
      if (!compiled?.document || !compiled.statementMap || compiled.majorVersion !== 1) {
        throw new Error("Expected a compiled Stage 8 root");
      }
      const exact = { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion };
      const options = buildEvaluationOptions({ compiledDocument: exact, evaluationLimitIndex: exact.document.evaluationLimitIndex });
      const elements = exact.document.elements;
      const probe = elements.find(element => element.name === "Probe");
      const dependent = elements.find(element => element.name === "Dependent");
      if (probe?.type !== "line" || !dependent) throw new Error("Expected authored Probe and Dependent");
      const parameter = endpoint === "start" ? "startPoint" : "endPoint";
      expect(graph.valid).toBe(true);
      expect(compiled.moduleRuntimeContext?.graph).toBe(graph);
      expect(compiled.spans.sourceMap.source).toBe(sourceText);
      expect(sourceOwnerForRuntimeElementId(exact, probe.id)).toMatchObject({
        kind: "ordinary", sourceStatementId: probe.id, sourceStatementIndex: 5,
        statement: { sourceRevision: publication.graph.rootSource.sourceRevision }
      });
      expect(probe[parameter]).toMatchObject({ mode: "derived", elementId: "Missing", pointKey: endpoint });
      expect(options.geometryInputTargetsByElementId?.get(probe.id)?.has(parameter) ?? false).toBe(false);
      expect(compiled.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
        kind: "geometry", from: expect.objectContaining({ kind: "element", id: dependent.id }),
        to: expect.objectContaining({ ownerId: probe.id, stagePath: ["final"] })
      }));
      const from = sourceText.indexOf(missing);
      expect(compiled.diagnostics).toContainEqual(expect.objectContaining({
        code: "undefined-geometry-reference", severity: "warning", exactSpanOnly: true,
        physicalSpan: { sourceRevision: publication.graph.rootSource.sourceRevision, segments: [{ from, to: from + 7 }] }
      }));
      expect(prepareRustEvaluation(elements, options).rustEligible).toBe(false);
      const contradictingTargets = new Map(exact.geometryInputTargetsByElementId);
      const probeTargets = new Map(contradictingTargets.get(probe.id));
      probeTargets.set(parameter, { kind: "coordinate", anchor: { mode: "coordinate", x: 0, y: 0 } });
      contradictingTargets.set(probe.id, probeTargets);
      for (const contradictory of [
        { ...exact, diagnostics: exact.diagnostics.filter(diagnostic => diagnostic.code !== "undefined-geometry-reference") },
        { ...exact, diagnostics: exact.diagnostics.map(diagnostic => diagnostic.physicalSpan
          ? { ...diagnostic, physicalSpan: { ...diagnostic.physicalSpan, sourceRevision: 0 } }
          : diagnostic) },
        { ...exact, geometryInputTargetsByElementId: contradictingTargets }
      ]) {
        expect(projectVscodeMultiDocumentCanvasRuntime({
          graph, compiled: contradictory, graphRevision: publication.graph.revision
        })).toBeNull();
      }
      const runtime = publication.canvasRuntime;
      expect(runtime).toMatchObject({
        graphRevision: publication.graph.revision, rootSourceRevision: publication.graph.rootSource.sourceRevision,
        preparedRustEvaluation: { rustEligible: true }
      });
      expect(runtime?.staleForCurrent).toBeUndefined();
      if (!runtime) throw new Error("Expected current partial Canvas runtime");
      const preparedInput = runtime.preparedRustEvaluation.input;
      expect(normalizeParityPayload(await rust.evaluateInput(preparedInput)))
        .toEqual(normalizeParityPayload(evaluateElementsReferencePayload(elements, options)));
      await waitFor(() => expect(canvas.evaluation?.errors).toEqual([
        expect.objectContaining({ elementId: probe.id, missingDependencyId: "Missing" }),
        expect.objectContaining({ elementId: dependent.id, missingDependencyId: probe.id })
      ]));
      expect(api.postMessage.mock.calls.map(([message]) => message)).toContainEqual(expect.objectContaining({
        type: "rustEvaluationRequest", input: preparedInput
      }));
      expect(canvas.props?.staleCanvasPresentation).toBeNull();
      const geometry = [...canvas.evaluation!.computedGeometry.values()];
      expect(geometry).toHaveLength(4);
      expect(geometry).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: "Base", x: 0, y: 0 }),
        expect.objectContaining({ name: "Tip", x: 10, y: 0 }),
        expect.objectContaining({ name: "Visible", length: 100, start: expect.objectContaining({ x: 0, y: 0 }), end: expect.objectContaining({ x: 100, y: 0 }) }),
        expect.objectContaining({ name: "Independent", length: 90, start: expect.objectContaining({ x: 0, y: 0 }), end: expect.objectContaining({ x: 0, y: 90 }) })
      ]));
      expect(canvas.evaluation!.preMutationGeometry.has(probe.id)).toBe(false);
      expect(canvas.evaluation!.preMutationGeometry.has(dependent.id)).toBe(false);
    });
  }, 30000);

  it.each([
    ["legacy dot", "Missing.start", "(120, 0)"],
    ["qualified name", "::Missing#start", "(120, 0)"],
    ["unknown member", "N.Missing#start", "(120, 0)"],
    ["two missing endpoints", "Missing#start", "Other#end"]
  ])("does not grant current partial segment authority for %s", async (_label, start, end) => {
    const source = [
      "nui 1", 'import "./mini_lib.nui" as lib',
      "point Base = coordinate(x: 0, y: 0)",
      "instance N = lib::Marker(origin: Base)",
      `line Probe = segment(start: ${start}, end: ${end})`
    ].join("\n");
    await withIssue1742Canvas(source, async ({ publication, snapshot }) => {
      expect(publication.canvasRuntime?.partialEvaluation).toBeUndefined();
      expect(snapshot.diagnostics.some(diagnostic => diagnostic.severity === "warning" || diagnostic.severity === "error")).toBe(true);
    });
  });

  const namedCopySource = [
      "nui 1",
      'import "./mini_lib.nui" as lib',
      "point Base = coordinate(x: 0, y: 0)",
      "instance N = lib::Marker(origin: Base)",
      "line L = segment(start: Base, end: (100, 0))",
      "point Cut = coordinate(x: 40, y: 0)",
      "extract E(source: L, parts: [lower: start..Cut, upper: Cut..end])",
      "transformCopy C(startPoint: (0, 0), endPoint: (10, 5), parts: [lower: E.lower, upper: E.Missing])",
      "line Dependent = segment(start: C.upper#end, end: (0, 80))",
      "line Independent = segment(start: Base, end: (0, 90))"
    ].join("\n");
  it("publishes current imported Canvas geometry for one isolated named copy member failure", async () => {
    const source = namedCopySource;
    await withIssue1742Canvas(source, async ({ publication, snapshot, host, document, api }) => {
      const { compiled, graph } = snapshot;
      const analysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
      const from = source.indexOf("E.Missing");
      const to = from + "E.Missing".length;
      const diagnostic = analysis.root?.diagnostics.find(item => item.isolatedExtractPart);
      const proof = diagnostic?.isolatedExtractPart;
      if (!proof) throw new Error("Expected the raw module diagnostic with isolated member ownership");
      expect(graph.valid).toBe(true);
      expect(analysis.valid).toBe(false);
      expect(diagnostic).toMatchObject({
        code: "module-undefined-geometry-reference", severity: "error",
        physicalSpan: { segments: [{ from, to }] },
        isolatedExtractPart: { boundary: "source", sourceDocumentId: graph.rootDocumentId }
      });
      const root = graph.nodes.get(graph.rootDocumentId)!;
      expect(root.artifact.statementIdByStatementIndex.get(proof.statementIndex)).toBe(proof.sourceStatementId);
      expect(root.artifact.parsed.statements[proof.statementIndex]).toMatchObject({
        kind: "element", name: "upper", extractPart: { declaration: "transformCopy", partIndex: 1 }
      });
      expect(analysis.diagnostics).toContainEqual(expect.objectContaining({
        code: "module-undefined-geometry-reference", isolatedExtractPart: proof,
        location: { source: { kind: "root-current", documentId: graph.rootDocumentId, sourceRevision: graph.rootSource.sourceRevision }, range: { from, to } }
      }));
      if (!compiled?.document || !compiled.statementMap || compiled.majorVersion !== 1) {
        throw new Error("Expected an evaluation-only result from the production Host compiler");
      }
      expect(compiled.moduleRuntimeContext?.valid).toBe(false);
      expect(compiled.moduleRuntimeContext?.graph).toBe(graph);
      expect(compiled.diagnostics).toContainEqual(expect.objectContaining({ isolatedExtractPart: proof }));
      const runtime = publication.canvasRuntime;
      expect(runtime).toMatchObject({
        graphRevision: publication.graph.revision,
        evaluationOnly: true,
        partialEvaluation: true,
        preparedRustEvaluation: { rustEligible: true }
      });
      if (!runtime) throw new Error("Expected current partial Canvas runtime");
      const exact = { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion };
      const options = buildEvaluationOptions({ compiledDocument: exact, evaluationLimitIndex: exact.document.evaluationLimitIndex });
      const elements = exact.document.elements;
      const bad = elements.find(element => sourceOwnerForRuntimeElementId(exact, element.id)?.sourceStatementId === proof.sourceStatementId);
      const dependent = elements.find(element => element.name === "Dependent");
      if (!bad || !dependent) throw new Error("Expected the authored failed member and dependent");
      const input = runtime.preparedRustEvaluation.input;
      expect(normalizeParityPayload(await rust.evaluateInput(input)))
        .toEqual(normalizeParityPayload(evaluateElementsReferencePayload(elements, options)));
      await waitFor(() => expect(canvas.evaluation?.errors).toContainEqual(expect.objectContaining({
        elementId: dependent.id, missingDependencyId: bad.id
      })));
      const evaluation = canvas.evaluation!;
      expect(evaluation.computedGeometry.has(bad.id)).toBe(false);
      expect(evaluation.computedGeometry.has(dependent.id)).toBe(false);
      expect(evaluation.preMutationGeometry.has(bad.id)).toBe(false);
      expect(evaluation.preMutationGeometry.has(dependent.id)).toBe(false);
      expect(evaluation.errors.map(error => error.elementId)).toEqual([bad.id, dependent.id]);
      const member = exact.statements[proof.statementIndex];
      if (member.kind !== "element" || !member.extractPart) throw new Error("Expected the failing source member");
      const siblingIndex = exact.statements.findIndex(statement => statement.kind === "element" &&
        statement.extractPart?.declarationIndex === member.extractPart?.declarationIndex && statement.extractPart?.partIndex === 0);
      const copied = elements.find(element => sourceOwnerForRuntimeElementId(exact, element.id)?.sourceStatementIndex === siblingIndex);
      if (!copied) throw new Error("Expected the healthy sibling from the same transformCopy declaration");
      expect(evaluation.computedGeometry.get(copied.id)).toMatchObject({
        start: { x: 10, y: 5 }, end: { x: 50, y: 5 }, length: 40
      });
      expect([...evaluation.computedGeometry.values()]).toContainEqual(expect.objectContaining({ name: "Tip", x: 10, y: 0 }));
      expect([...evaluation.computedGeometry.values()].find(geometry => geometry.name === "Independent")).toMatchObject({ length: 90 });
      expect(await host.isCanvasEvaluationOnlyFor(document)).toBe(true);
      for (const authority of [
        { rootDocumentId: runtime.rootDocumentId, graphRevision: runtime.graphRevision },
        { rootDocumentId: runtime.rootDocumentId, graphRevision: runtime.graphRevision - 1 },
        { rootDocumentId: "file:///another.nui", graphRevision: runtime.graphRevision }
      ]) {
        expect(await host.isCanvasGraphCommitAuthorityCurrent(document, authority)).toBe(false);
      }
      const postSourceText = canvas.props?.postCanonicalSourceText as
        (sourceText: string, operationId: number, proof?: { rootDocumentId: string; graphRevision: number }) => void;
      expect(postSourceText).toBeTypeOf("function");
      const forgedSource = source.replace("(0, 90)", "(0, 91)");
      postSourceText(forgedSource, -70);
      postSourceText(forgedSource, -71, { rootDocumentId: runtime.rootDocumentId, graphRevision: runtime.graphRevision });
      expect(api.postMessage.mock.calls.map(([message]) => message)).not.toContainEqual(expect.objectContaining({ type: "canvasCommit" }));
      expect(api.postMessage.mock.calls.map(([message]) => message)).toContainEqual(expect.objectContaining({
        type: "rustEvaluationRequest", input
      }));
    });
  }, 30000);

  it.each([
    ["bare missing source", namedCopySource.replace("E.Missing", "Missing")],
    ["multiple missing members", namedCopySource.replace("E.lower", "E.AlsoMissing")],
    ["an additional shared argument failure", namedCopySource.replace("startPoint: (0, 0)", "startPoint: Missing")]
  ])("keeps imported named copy evaluation unavailable for %s", async (_name, source) => {
    await withIssue1742Canvas(source, async ({ publication, snapshot }) => {
      const analysis = analyzeMultiDocumentModuleSemantics(snapshot.graph, { stagedRootScalarReferenceRoles: true });
      expect(analysis.valid).toBe(false);
      expect(analysis.isolatedRootTransformCopyDiagnostic).toBeUndefined();
      expect(snapshot.compiled).toBeNull();
      expect(publication.canvasRuntime).toBeNull();
    });
  }, 30000);

  it("publishes the current imported graph's runtime failures for native Problems", async () => {
    await withIssue1742Canvas(namedCopySource, async ({ publication, api }) => {
      await waitFor(() => expect(canvas.evaluation?.errors).toHaveLength(2));
      expect(api.postMessage.mock.calls.map(([message]) => message)).toContainEqual(expect.objectContaining({
        type: "runtimeDiagnosticsPublication",
        documentVersion: publication.documentVersion,
        graphIdentity: {
          hostDocumentUri: publication.hostDocumentUri,
          sourceRevision: publication.graph.rootSource.sourceRevision,
          graphRevision: publication.graph.revision
        },
        runtimeGeometry: expect.objectContaining({ errors: canvas.evaluation!.errors }),
        evaluationRequestRevision: expect.any(Number)
      }));
    });
  }, 30000);

  it("reopens Stage 8 with current Source diagnostics and a coherent graph-backed Canvas frame", async () => {
    authoredCanvas.enabled = true;
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;

    const fixtureDirectory = join(process.cwd(), "test/fixtures/issue-1710");
    const miniLibrary = readFileSync(join(fixtureDirectory, "mini_lib.nui"), "utf8");
    const validSource = readFileSync(join(fixtureDirectory, "stage8.nui"), "utf8").replace("Visible.start", "Visible#start");
    const emptyLibrary = readFileSync(join(fixtureDirectory, "empty_lib.nui"), "utf8");
    const stage9Source = readFileSync(join(fixtureDirectory, "stage9.nui"), "utf8").replace("Visible.start", "Visible#start");
    const invalidSource = validSource.replace(
      "line Probe = segment(start: Visible#start, end: (120, 0))",
      "line Probe = segment(start: Missing, end: (120, 0))"
    );
    expect(invalidSource).not.toBe(validSource);
    const rootPath = "/tmp/issue-1710/stage8.nui";
    const libraryPath = "/tmp/issue-1710/mini_lib.nui";
    const emptyLibraryPath = "/tmp/issue-1710/empty_lib.nui";
    let sourceText = validSource;
    const uri = vscode.Uri.file(rootPath) as unknown as HostTestUri;
    const document: HostTestDocument = {
      uri,
      fileName: rootPath,
      version: 1,
      isDirty: false,
      getText: () => sourceText,
      offsetAt: ({ line, character }) => {
        const lines = sourceText.split("\n");
        return lines.slice(0, line).reduce((total, value) => total + value.length + 1, 0) + character;
      },
      positionAt: (offset) => {
        const prefix = sourceText.slice(0, offset).split("\n");
        return { line: prefix.length - 1, character: prefix.at(-1)!.length };
      }
    };
    vscodeHost.documents = [document];
    vscodeHost.files.set(libraryPath, new TextEncoder().encode(miniLibrary));

    const registry = new VscodeWebviewSessionRegistry();
    const publications: VscodeMultiDocumentGraphPublication[] = [];
    registry.set({
      documentUri: uri.toString(),
      surfaceKind: "canvas",
      receiveMultiDocumentGraphPublication: publication => {
        publications.push(publication);
        act(() => window.dispatchEvent(new MessageEvent("message", { data: publication })));
      }
    });

    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
    const completions = new Set<number>();
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type !== "rustEvaluationRequest") return;
      requests.push({ id: message.id, input: message.input });
      void rust.evaluateInput(message.input).then(
        payload => {
          completions.add(message.id);
          const graphIdentity = message.canvasGraphIdentity;
          const retainedErrorGeometry = graphIdentity ? host.recordCanvasEvaluationShapes(
            document as unknown as vscode.TextDocument, graphIdentity.graphRevision, payload
          ) : undefined;
          act(() => window.dispatchEvent(new MessageEvent("message", {
            data: { type: "rustEvaluationResponse", id: message.id, payload, retainedErrorGeometry, staleIncarnationId: message.canvasStaleGraphIdentity?.incarnationId }
          })));
        },
        error => act(() => window.dispatchEvent(new MessageEvent("message", {
          data: { type: "rustEvaluationError", id: message.id, error: String(error), staleIncarnationId: message.canvasStaleGraphIdentity?.incarnationId }
        })))
      );
    }) };
    setVscodeWebviewApi(api);
    const canvasDiagnosticPublications = () => api.postMessage.mock.calls
      .map(([message]) => message)
      .filter(message => message.type === "surfaceDiagnosticsPublication" && message.surface === "canvas");
    const app = render(<VSCodeApp api={api} />);
    try {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "replaceTextDocument", sourceText: validSource, documentVersion: 1, hostDocumentUri: uri.toString()
        } }));
      });
      host.start();
      await waitFor(() => expect(publications.at(-1)?.status).toBe("current"));
      await waitFor(() => {
        expect(canvas.evaluation?.errors).toEqual([]);
        expect([...canvas.evaluation!.computedGeometry.values()].filter(g => g.name === "Visible" || g.name === "Probe")).toHaveLength(2);
      });
      const initialPublication = publications.at(-1);
      expect(initialPublication).toMatchObject({ status: "current", documentVersion: 1, graph: { rootSource: { normalizedSource: validSource } } });
      if (initialPublication?.status !== "current") throw new Error("Stage 8 Host did not publish its initial graph");
      expect(initialPublication.canvasRuntime?.graphRevision).toBe(initialPublication.graph.revision);
      expect(requests.at(-1)?.input.elements.map(element => element.name)).toEqual(
        initialPublication.canvasRuntime?.preparedRustEvaluation.input.elements.map(element => element.name)
      );
      expect(requests.some(request => completions.has(request.id))).toBe(true);
      const initialCanvasProps = canvas.props;
      expect(initialCanvasProps).not.toBeNull();
      const realCanvasModule = await vi.importActual<typeof import("../src/vscode/VSCodeDrawingCanvas")>("../src/vscode/VSCodeDrawingCanvas");
      const canvasView = render(<realCanvasModule.VSCodeDrawingCanvas {...initialCanvasProps as never} />);
      const initialSurface = drawingSurface.props;
      expect(initialSurface?.hostAdapter.elements.map(element => element.name)).toContain("Visible");
      expect(initialSurface?.hostAdapter.elements.map(element => element.name)).toContain("Probe");
      expect(initialSurface?.evaluation.errors).toEqual([]);
      const initialGeometry = new Map([...initialSurface!.evaluation.computedGeometry.values()].map(element => [element.name, element]));
      expect(initialGeometry.get("Visible")).toMatchObject({
        kind: "line", start: { x: 0, y: 0 }, end: { x: 80, y: 0 }
      });
      expect(initialGeometry.get("Probe")).toMatchObject({
        kind: "line", start: { x: 0, y: 0 }, end: { x: 120, y: 0 }
      });
      canvasView.unmount();

      const partialSource = validSource.replace("Visible#start", "Missing#start");
      sourceText = partialSource;
      document.version = 2;
      await act(async () => {
        for (const listener of vscodeHost.changeListeners) listener({ document, contentChanges: [{ text: partialSource }] });
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "commitText", sourceText: partialSource, documentVersion: 2, reason: "edit", hostDocumentUri: uri.toString()
        } }));
      });
      await waitFor(() => expect(publications.at(-1)).toMatchObject({
        status: "current", documentVersion: 2, canvasRuntime: { partialEvaluation: true }
      }));
      await waitFor(() => expect(canvas.evaluation?.errors).toHaveLength(1));
      expect(canvas.props?.staleCanvasPresentation).toBeNull();
      const livePartial = render(<realCanvasModule.VSCodeDrawingCanvas {...canvas.props as never} />);
      const renderedPartial = drawingSurface.props;
      expect(renderedPartial?.retainedErrorGeometry).toEqual([expect.objectContaining({
        name: "Probe", length: 120
      })]);
      expect([...renderedPartial!.evaluation.computedGeometry.values()].some(shape => shape.name === "Probe")).toBe(false);
      const failedProbe = renderedPartial?.hostAdapter.elements.find(element => element.name === "Probe");
      if (!failedProbe) throw new Error("Expected the current authored failed Probe");
      expect(renderedPartial?.hostAdapter.selectElement(failedProbe.id, "replace", false)).toBe(false);
      livePartial.unmount();

      sourceText = invalidSource;
      document.version = 3;
      await act(async () => {
        for (const listener of vscodeHost.changeListeners) listener({ document, contentChanges: [{ text: invalidSource }] });
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "commitText", sourceText: invalidSource, documentVersion: 3, reason: "edit", hostDocumentUri: uri.toString()
        } }));
      });
      await waitFor(() => expect(publications.at(-1)).toMatchObject({ status: "current", documentVersion: 3 }));
      const invalidPublication = publications.at(-1);
      if (invalidPublication?.status !== "current") throw new Error("Stage 8 Host did not publish the invalid current graph");
      const sourceDiagnostics = host.diagnosticsStateFor(document as unknown as vscode.TextDocument);
      expect(sourceDiagnostics.status).toBe("current");
      const graphDiagnostics = sourceDiagnostics.status === "current" && sourceDiagnostics.owner === "multi-document"
        ? sourceDiagnostics.snapshot.diagnostics
        : [];
      if (sourceDiagnostics.status === "current" && sourceDiagnostics.owner === "multi-document") {
        expect(sourceDiagnostics.snapshot.documentVersion).toBe(invalidPublication.documentVersion);
        expect(sourceDiagnostics.snapshot.graphRevision).toBe(invalidPublication.graph.revision);
        expect(sourceDiagnostics.snapshot.graph.rootSource).toMatchObject(invalidPublication.graph.rootSource);
        expect(sourceDiagnostics.snapshot.compiled?.spans.sourceMap.source).toBe(invalidSource);
        expect(sourceDiagnostics.snapshot.compiled?.spans.sourceMap.sourceRevision)
          .toBe(invalidPublication.graph.rootSource.sourceRevision);
        expect(sourceDiagnostics.snapshot.compiled?.diagnostics).toEqual(expect.arrayContaining([
          expect.objectContaining({
            severity: "warning",
            code: "undefined-geometry-reference",
            message: expect.stringContaining("Missing"),
            exactSpanOnly: true,
            line: 8,
            column: 1
          })
        ]));
      }
      expect(graphDiagnostics, JSON.stringify({
        publication: {
          documentVersion: invalidPublication.documentVersion,
          graphRevision: invalidPublication.graph.revision,
          sourceRevision: invalidPublication.graph.rootSource.sourceRevision,
          graphValid: invalidPublication.graph.valid,
          runtimeGraphRevision: invalidPublication.canvasRuntime?.graphRevision ?? null
        },
        compiledRootDiagnostics: sourceDiagnostics.status === "current" && sourceDiagnostics.owner === "multi-document"
          ? sourceDiagnostics.snapshot.compiled?.diagnostics
          : [],
        projectedDiagnostics: graphDiagnostics
      })).toEqual(expect.arrayContaining([
        expect.objectContaining({ message: expect.stringContaining("Missing") })
      ]));
      const referenceDiagnostic = graphDiagnostics.find(diagnostic => diagnostic.message.includes("Missing"))!;
      const expectedRange = { from: invalidSource.indexOf("Missing"), to: invalidSource.indexOf("Missing") + "Missing".length };
      expect(referenceDiagnostic.location.range).toEqual(expectedRange);
      expect(invalidPublication.graph.rootSource.normalizedSource).toBe(invalidSource);

      await waitFor(() => expect(canvas.props?.staleCanvasPresentation).toMatchObject({
        status: "ready",
        currentGraphRevision: invalidPublication.graph.revision,
        currentSourceRevision: invalidPublication.graph.rootSource.sourceRevision
      }));
      expect(invalidPublication.canvasRuntime?.staleForCurrent).toEqual({
        status: "stale",
        graphRevision: invalidPublication.graph.revision,
        sourceRevision: invalidPublication.graph.rootSource.sourceRevision
      });
      expect(invalidPublication.canvasRuntime?.graphRevision).toBeLessThan(invalidPublication.graph.revision);
      expect(invalidPublication.canvasRuntime?.rootSourceRevision)
        .toBeLessThan(invalidPublication.graph.rootSource.sourceRevision);
      // The existing last-good evaluation is a separate wire authority, not
      // a current graph/diagnostic request, even though Canvas still displays it.
      const staleWireRequest = api.postMessage.mock.calls.map(([message]) => message).find(message =>
        message?.type === "rustEvaluationRequest" && message.canvasStaleGraphIdentity?.currentGraphRevision === invalidPublication.graph.revision
      );
      expect(staleWireRequest).toMatchObject({
        type: "rustEvaluationRequest",
        input: invalidPublication.canvasRuntime?.preparedRustEvaluation.input,
        canvasStaleGraphIdentity: {
          incarnationId: canvas.props?.surfaceFeedbackIncarnationId,
          hostDocumentUri: invalidPublication.hostDocumentUri,
          documentVersion: invalidPublication.documentVersion,
          currentGraphRevision: invalidPublication.graph.revision,
          currentSourceRevision: invalidPublication.graph.rootSource.sourceRevision,
          oldGraphRevision: initialPublication.graph.revision,
          oldSourceRevision: initialPublication.graph.rootSource.sourceRevision
        }
      });
      expect(staleWireRequest?.canvasGraphIdentity).toBeUndefined();
      const reopenedCanvas = render(<realCanvasModule.VSCodeDrawingCanvas {...canvas.props as never} />);
      const reopenedSurface = drawingSurface.props;
      const presentedNames = reopenedSurface?.hostAdapter.elements.map(element => element.name) ?? [];
      expect({
        graphRevision: invalidPublication.graph.revision,
        sourceRevision: invalidPublication.graph.rootSource.sourceRevision,
        runtimeGraphRevision: invalidPublication.canvasRuntime?.graphRevision ?? null,
        presentedNames,
        evaluationRevision: reopenedSurface?.evaluationState?.evaluationRevision,
        evaluationIsStale: reopenedSurface?.evaluationState?.isStale
      }).toMatchObject({
        graphRevision: invalidPublication.graph.revision,
        sourceRevision: invalidPublication.graph.rootSource.sourceRevision,
        runtimeGraphRevision: initialPublication.graph.revision,
        presentedNames: expect.arrayContaining(["Visible", "Probe"]),
        evaluationRevision: initialPublication.graph.revision,
        evaluationIsStale: true
      });
      expect(reopenedSurface?.hostAdapter.elements.some(element => element.name === "Visible")).toBe(true);
      expect(reopenedCanvas.queryByTestId("stale-canvas-status")).toBeNull();
      expect(canvasDiagnosticPublications().at(-1)).toMatchObject({
        surface: "canvas",
        documentVersion: 3,
        diagnostics: [expect.objectContaining({ id: "canvas-stale-geometry", severity: "warning" })]
      });
      const staleVisible = reopenedSurface?.hostAdapter.elements.find(element => element.name === "Visible");
      expect(staleVisible).toBeDefined();
      if (staleVisible) {
        expect(reopenedSurface?.hostAdapter.selectElement(staleVisible.id, "replace", false)).toBe(false);
        expect(reopenedSurface?.hostAdapter.movePointElementByDelta({
          elementId: staleVisible.id,
          dx: 1,
          dy: 0,
          angleLocked: false,
          distanceLocked: false,
          commitMode: "commit",
          baseElements: reopenedSurface.hostAdapter.elements
        })).toBe(false);
      }
      reopenedCanvas.unmount();

      // Closing/reopening the Host root must publish a new exact graph revision and
      // leave the Source error observable instead of relying on session-local state.
      for (const listener of vscodeHost.closeListeners) listener(document);
      const reopenedDocument = { ...document, getText: () => sourceText, version: 3 };
      vscodeHost.documents = [reopenedDocument];
      for (const listener of vscodeHost.openListeners) listener(reopenedDocument);
      await waitFor(() => expect(publications.at(-1)).toMatchObject({ status: "current", documentVersion: 3 }));
      const freshPublication = publications.at(-1);
      if (freshPublication?.status !== "current") throw new Error("Stage 8 Host did not republish after reopen");
      expect(freshPublication.graph.revision).toBeGreaterThan(invalidPublication.graph.revision);
      expect(freshPublication.graph.rootSource.normalizedSource).toBe(invalidSource);
      const reopenedSourceDiagnostics = host.diagnosticsStateFor(reopenedDocument as unknown as vscode.TextDocument);
      expect(reopenedSourceDiagnostics.status).toBe("current");
      if (reopenedSourceDiagnostics.status === "current" && reopenedSourceDiagnostics.owner === "multi-document") {
        expect(reopenedSourceDiagnostics.snapshot.graphRevision).toBe(freshPublication.graph.revision);
        expect(reopenedSourceDiagnostics.snapshot.compiled?.spans.sourceMap.sourceRevision)
          .toBe(freshPublication.graph.rootSource.sourceRevision);
        expect(reopenedSourceDiagnostics.snapshot.diagnostics.find(diagnostic => diagnostic.message.includes("Missing"))?.location.range)
          .toEqual(expectedRange);
      }

      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "replaceTextDocument", sourceText: invalidSource, documentVersion: 3, hostDocumentUri: uri.toString()
        } }));
        window.dispatchEvent(new MessageEvent("message", { data: freshPublication }));
      });
      await waitFor(() => expect(canvas.props?.staleCanvasPresentation).toMatchObject({
        status: "ready",
        currentGraphRevision: freshPublication.graph.revision,
        currentSourceRevision: freshPublication.graph.rootSource.sourceRevision
      }));
      const freshlyReopenedCanvas = render(<realCanvasModule.VSCodeDrawingCanvas {...canvas.props as never} />);
      const freshSurface = drawingSurface.props;
      expect(freshSurface?.hostAdapter.elements.map(element => element.name)).toEqual(expect.arrayContaining(["Visible", "Probe"]));
      expect(freshSurface?.evaluationState?.isStale).toBe(true);
      expect(freshlyReopenedCanvas.queryByTestId("stale-canvas-status")).toBeNull();
      expect(canvasDiagnosticPublications().at(-1)).toMatchObject({
        surface: "canvas",
        documentVersion: 3,
        diagnostics: [expect.objectContaining({ id: "canvas-stale-geometry", severity: "warning" })]
      });
      freshlyReopenedCanvas.unmount();

      sourceText = validSource;
      reopenedDocument.version = 4;
      await act(async () => {
        for (const listener of vscodeHost.changeListeners) listener({ document: reopenedDocument, contentChanges: [{ text: validSource }] });
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "commitText", sourceText: validSource, documentVersion: 4, reason: "edit", hostDocumentUri: uri.toString()
        } }));
      });
      await waitFor(() => expect(publications.at(-1)).toMatchObject({ status: "current", documentVersion: 4 }));
      await waitFor(() => {
        expect(canvas.evaluation?.errors).toEqual([]);
        expect([...canvas.evaluation?.computedGeometry.values() ?? []].filter(g => g.name === "Visible" || g.name === "Probe"))
          .toHaveLength(2);
      });
      const recoveredPublication = publications.at(-1);
      expect(recoveredPublication?.status).toBe("current");
      if (recoveredPublication?.status !== "current") throw new Error("Stage 8 Host did not recover");
      expect(recoveredPublication.canvasRuntime?.graphRevision).toBe(recoveredPublication.graph.revision);
      expect(recoveredPublication.canvasRuntime?.staleForCurrent).toBeUndefined();
      expect([...canvas.evaluation!.computedGeometry.values()].filter(g => g.name === "Visible" || g.name === "Probe")).toHaveLength(2);
      await waitFor(() => expect(canvas.props?.multiDocumentRuntimePresentation).toMatchObject({
        graphRevision: recoveredPublication.graph.revision,
        rootSourceRevision: recoveredPublication.graph.rootSource.sourceRevision
      }));
      const recoveredCanvas = render(<realCanvasModule.VSCodeDrawingCanvas {...canvas.props as never} />);
      expect(drawingSurface.props?.hostAdapter.elements.map(element => element.name)).toEqual(expect.arrayContaining(["Visible", "Probe"]));
      expect(drawingSurface.props?.evaluationState?.isStale).not.toBe(true);
      expect(recoveredCanvas.queryByTestId("stale-canvas-status")).toBeNull();
      expect(canvasDiagnosticPublications().at(-1)).toMatchObject({ surface: "canvas", diagnostics: [] });
      recoveredCanvas.unmount();
      const reopenedRecoveredCanvas = render(<realCanvasModule.VSCodeDrawingCanvas {...canvas.props as never} />);
      expect(drawingSurface.props?.hostAdapter.elements.map(element => element.name)).toEqual(expect.arrayContaining(["Visible", "Probe"]));
      expect(drawingSurface.props?.evaluationState?.isStale).not.toBe(true);
      reopenedRecoveredCanvas.unmount();

      // Stage 9's empty imported Module remains a normal current graph, while
      // a no-import/no-instance control must not inherit the Issue 1710 stale path.
      vscodeHost.files.set(emptyLibraryPath, new TextEncoder().encode(emptyLibrary));
      sourceText = stage9Source;
      reopenedDocument.version = 5;
      await act(async () => {
        for (const listener of vscodeHost.changeListeners) listener({ document: reopenedDocument, contentChanges: [{ text: stage9Source }] });
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "commitText", sourceText: stage9Source, documentVersion: 5, reason: "edit", hostDocumentUri: uri.toString()
        } }));
      });
      await waitFor(() => expect(publications.at(-1)).toMatchObject({ status: "current", documentVersion: 5 }));
      const stage9Publication = publications.at(-1);
      if (stage9Publication?.status !== "current") throw new Error("Stage 9 Host did not publish its graph");
      await waitFor(() => {
        expect(canvas.evaluation?.errors).toEqual([]);
        expect([...canvas.evaluation?.computedGeometry.values() ?? []].filter(g => g.name === "Visible" || g.name === "Probe"))
          .toHaveLength(2);
      });
      expect(stage9Publication.graph.valid).toBe(true);
      expect(stage9Publication.canvasRuntime?.graphRevision).toBe(stage9Publication.graph.revision);
      expect(stage9Publication.canvasRuntime?.staleForCurrent).toBeUndefined();
      expect([...canvas.evaluation!.computedGeometry.values()].filter(g => g.name === "Visible" || g.name === "Probe"))
        .toHaveLength(2);
      expect(canvas.props?.staleCanvasPresentation).toBeNull();
      await waitFor(() => expect(canvas.props?.multiDocumentRuntimePresentation).toMatchObject({
        graphRevision: stage9Publication.graph.revision,
        rootSourceRevision: stage9Publication.graph.rootSource.sourceRevision
      }));
      const stage9Canvas = render(<realCanvasModule.VSCodeDrawingCanvas {...canvas.props as never} />);
      expect(drawingSurface.props?.hostAdapter.elements.map(element => element.name)).toEqual(expect.arrayContaining(["Visible", "Probe"]));
      expect(stage9Canvas.queryByTestId("stale-canvas-status")).toBeNull();
      expect(canvasDiagnosticPublications().at(-1)).toMatchObject({ surface: "canvas", diagnostics: [] });
      stage9Canvas.unmount();

      const noImportSource = [
        "nui 1",
        "",
        "point Base = coordinate(x: 0, y: 0)",
        "line Visible = segment(start: Base, end: (80, 0))",
        "line Probe = segment(start: Visible#start, end: (120, 0))"
      ].join("\n");
      sourceText = noImportSource;
      reopenedDocument.version = 6;
      await act(async () => {
        for (const listener of vscodeHost.changeListeners) listener({ document: reopenedDocument, contentChanges: [{ text: noImportSource }] });
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "commitText", sourceText: noImportSource, documentVersion: 6, reason: "edit", hostDocumentUri: uri.toString()
        } }));
      });
      await waitFor(() => expect(publications.at(-1)).toMatchObject({ status: "current", documentVersion: 6 }));
      const noImportPublication = publications.at(-1);
      if (noImportPublication?.status !== "current") throw new Error("No-import Host did not publish its graph");
      await waitFor(() => {
        expect(canvas.evaluation?.errors).toEqual([]);
        expect([...canvas.evaluation?.computedGeometry.values() ?? []].filter(g => g.name === "Visible" || g.name === "Probe"))
          .toHaveLength(2);
      });
      expect(noImportPublication.graph.nodes.flatMap(node => node.publicEntries)).toEqual([]);
      expect(noImportPublication.canvasRuntime?.staleForCurrent).toBeUndefined();
      expect(canvas.props?.staleCanvasPresentation).toBeNull();

      const invalidNoImportSource = noImportSource.replace(
        "line Probe = segment(start: Visible#start, end: (120, 0))",
        "line Probe = segment(start: Missing#start, end: (120, 0))"
      );
      sourceText = invalidNoImportSource;
      reopenedDocument.version = 7;
      await act(async () => {
        for (const listener of vscodeHost.changeListeners) listener({ document: reopenedDocument, contentChanges: [{ text: invalidNoImportSource }] });
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "commitText", sourceText: invalidNoImportSource, documentVersion: 7, reason: "edit", hostDocumentUri: uri.toString()
        } }));
      });
      await waitFor(() => expect(publications.at(-1)).toMatchObject({ status: "current", documentVersion: 7 }));
      const invalidNoImportPublication = publications.at(-1);
      if (invalidNoImportPublication?.status !== "current") throw new Error("No-import invalid Host did not publish its graph");
      expect(invalidNoImportPublication.canvasRuntime?.staleForCurrent).toBeUndefined();
      expect(canvas.props?.staleCanvasPresentation).toBeNull();
      const invalidNoImportDiagnostics = host.diagnosticsStateFor(reopenedDocument as unknown as vscode.TextDocument);
      expect(invalidNoImportDiagnostics.status).toBe("current");
      if (invalidNoImportDiagnostics.status === "current" && invalidNoImportDiagnostics.owner === "multi-document") {
        const missingRange = {
          from: invalidNoImportSource.indexOf("Missing"),
          to: invalidNoImportSource.indexOf("Missing") + "Missing".length
        };
        expect(invalidNoImportDiagnostics.snapshot.diagnostics.find(diagnostic => diagnostic.message.includes("Missing"))?.location.range)
          .toEqual(missingRange);
      }

      sourceText = noImportSource;
      reopenedDocument.version = 8;
      await act(async () => {
        for (const listener of vscodeHost.changeListeners) listener({ document: reopenedDocument, contentChanges: [{ text: noImportSource }] });
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "commitText", sourceText: noImportSource, documentVersion: 8, reason: "edit", hostDocumentUri: uri.toString()
        } }));
      });
      await waitFor(() => expect(publications.at(-1)).toMatchObject({ status: "current", documentVersion: 8 }));
      const noImportRecovered = publications.at(-1);
      if (noImportRecovered?.status !== "current") throw new Error("No-import Host did not recover");
      await waitFor(() => {
        expect(canvas.evaluation?.errors).toEqual([]);
        expect([...canvas.evaluation?.computedGeometry.values() ?? []].filter(g => g.name === "Visible" || g.name === "Probe"))
          .toHaveLength(2);
      });
      expect(noImportRecovered.canvasRuntime?.staleForCurrent).toBeUndefined();
      expect(canvas.props?.staleCanvasPresentation).toBeNull();
    } finally {
      host.dispose();
      registry.clear();
      app.unmount();
    }
  }, 30000);

  it("replays the Human geometry fixture in authored mode through the actual hook projection", async () => {
    const compiled = await compileRoot(source);
    const elements = compiled.document.elements;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
    expect(analyzeDslLintDiagnostics(compiled)).toEqual([]);
    const producer = compiled.geometryValueProgram!.find(e => e.construction.kind === "polarPoint")!;
    expect(producer).toBeDefined();
    const key = geometryValueOccurrenceKey(producer.occurrence);
    expect(elements.map(e => e.name)).toEqual(["E", "ProbeLine", "Probe"]);
    const line = elements.find(e => e.name === "ProbeLine")!;
    expect(options.geometryInputTargetsByElementId?.get(line.id)?.get("endPoint")).toMatchObject({
      kind: "geometryValue", occurrence: producer.occurrence
    });
    expect(options.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
      from: expect.objectContaining({ kind: "element", id: line.id }),
      to: expect.objectContaining({ kind: "geometry-value", id: key })
    }));
    const dart = compiled.bindingAnalysis!.catalog.bindings.find(b => b.name === "dart_width")!;
    expect(options.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
      from: expect.objectContaining({ kind: "geometry-value", id: key }),
      to: expect.objectContaining({ kind: "binding", id: dart.id })
    }));
    const fullInput = buildRustEvaluationInput(elements, options);
    const direct = await rust.evaluateInput(fullInput);
    const reference = evaluateElementsReferencePayload(elements, options);
    expect(normalizeParityPayload(direct)).toEqual(normalizeParityPayload(reference));
    expectGeometry(evaluationPayloadToResult(direct));
    const requests: EvaluateDocumentInput[] = [];
    const transport = async (input: EvaluateDocumentInput) => {
      requests.push(input);
      return rust.evaluateInput(input);
    };
    const { result } = renderHook(() => useEvaluationEngine(elements, options, 1, transport));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.source).toBe("rust");
    const projected = requests.at(-1)!;
    if (result.current.evaluation.errors.length) console.info("#1541 boundary evidence", JSON.stringify({
      fullEdges: fullInput.scalarExpressionPayload?.conditionalDependencyGraph?.edges.length,
      projectedEdges: projected.scalarExpressionPayload?.conditionalDependencyGraph?.edges ?? null,
      fullOrder: fullInput.evaluationOrder, projectedOrder: projected.evaluationOrder ?? null,
      errors: result.current.evaluation.errors
    }));
    expectGeometry(result.current.evaluation);
    expect(projected.scalarExpressionPayload?.conditionalDependencyGraph?.edges)
      .toBe(options.typedDependencyGraph!.edges);
    expect(projected.evaluationOrder).toBe(options.evaluationOrder);
    expect(normalizeParityPayload(await rust.evaluateInput(projected))).toEqual(normalizeParityPayload(direct));
    const value = result.current.evaluation.computedGeometryValues?.get(key)?.value;
    expect(value).toMatchObject({ kind: "point", x: 27.9375, y: 20 });
    expect(value).not.toHaveProperty("elementId");
  }, 30000);

  it("coalesces a continuous imported-Module burst to the first and trailing current graph", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    vi.useFakeTimers();
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;

    const rootUri = "file:///tmp/issue-1751-burst/root.nui";
    const requests: Array<{ id: number; input: EvaluateDocumentInput; sentAtVirtualMs: number }> = [];
    const enqueues: Array<{
      id: number | null;
      input: EvaluateDocumentInput;
      sourceAutomatic: boolean;
      enqueuedAtVirtualMs: number;
    }> = [];
    const queue = VscodeRustTransport.prototype as unknown as {
      enqueue: (input: EvaluateDocumentInput, sourceAutomatic: boolean) => Promise<unknown>;
    };
    const originalEnqueue = queue.enqueue;
    const enqueueSpy = vi.spyOn(queue, "enqueue").mockImplementation(function (input, sourceAutomatic) {
      const enqueuedAtVirtualMs = Date.now();
      const result = originalEnqueue.call(this, input, sourceAutomatic);
      const id = (this as unknown as VscodeRustTransport).requestIdForInput(input);
      enqueues.push({ id, input, sourceAutomatic, enqueuedAtVirtualMs });
      return result;
    });
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "rustEvaluationRequest") {
        requests.push({ id: message.id, input: message.input, sentAtVirtualMs: Date.now() });
      }
    }) };
    const app = render(<VSCodeApp api={api} />);
    const send = async (message: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: message })));
    };
    const advance = async (milliseconds: number) => {
      await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
    };
    const respond = async (request: (typeof requests)[number]) => {
      const payload = await rust.evaluateInput(request.input);
      await send({ type: "rustEvaluationResponse", id: request.id, payload });
      return payload;
    };
    const graphFor = async (sourceText: string, documentVersion: number, graphRevision: number) =>
      issue1751GraphPublicationFor({
        rootUri,
        sourceText,
        documentVersion,
        sourceRevision: useCadDocumentStore.getState().sourceRevision,
        graphRevision
      });

    try {
      await act(async () => { await Promise.resolve(); });
      for (const request of [...requests]) await respond(request);
      requests.length = 0;
      enqueues.length = 0;
      await advance(200);

      const settledSource = issue1751RootSourceFor(5, true);
      await send({ type: "multiDocumentGraphPublication", status: "building", documentVersion: 1, hostDocumentUri: rootUri, graph: null });
      await send({ type: "replaceTextDocument", sourceText: settledSource, documentVersion: 1, hostDocumentUri: rootUri });
      await send(await graphFor(settledSource, 1, 1));
      let initialGraphRequest = requests.find(request => request.input.elements.some(element => element.name.includes("Waist")));
      if (!initialGraphRequest) {
        for (const request of [...requests]) {
          if (!request.input.elements.some(element => element.name.includes("Waist"))) await respond(request);
        }
        await advance(200);
        initialGraphRequest = requests.find(request => request.input.elements.some(element => element.name.includes("Waist")));
      }
      if (!initialGraphRequest) throw new Error("Settled imported root did not produce its current graph request");
      await respond(initialGraphRequest);
      await advance(200);
      requests.length = 0;
      enqueues.length = 0;

      const referenceSpy = vi.spyOn(evaluationEngine, "evaluateElementsReference");
      const referenceCountBeforeBurst = referenceSpy.mock.calls.length;
      const values = [6, 7, 8];
      let firstGraphArrivalVirtualMs: number | null = null;
      let latestSourceText = settledSource;
      for (let index = 0; index < values.length; index += 1) {
        const endX = values[index]!;
        const version = index + 2;
        latestSourceText = issue1751RootSourceFor(endX, true);
        if (index > 0) await advance(40);
        await send({
          type: "multiDocumentGraphPublication", status: "building", documentVersion: version,
          hostDocumentUri: rootUri, graph: null
        });
        await send({
          type: "commitText", sourceText: latestSourceText, documentVersion: version,
          reason: "edit", hostDocumentUri: rootUri
        });
        const publication = await graphFor(latestSourceText, version, version);
        const graphArrivalVirtualMs = Date.now();
        if (index === 0) firstGraphArrivalVirtualMs = graphArrivalVirtualMs;
        await send(publication);
        if (index === 0) {
          expect(requests).toHaveLength(1);
          expect(requests[0]!.id).toBe(enqueues.at(-1)?.id);
          expect(requests[0]!.sentAtVirtualMs - graphArrivalVirtualMs).toBe(0);
        } else {
          expect(requests).toHaveLength(1);
        }
      }

      expect(firstGraphArrivalVirtualMs).not.toBeNull();
      expect(enqueues).toHaveLength(values.length);
      expect(enqueues.every(enqueue => enqueue.sourceAutomatic &&
        enqueue.input.elements.length === 3 && enqueue.input.elements.some(element => element.name.includes("Waist"))))
        .toBe(true);
      await advance(199);
      expect(requests).toHaveLength(1);
      await advance(1);
      expect(requests).toHaveLength(1);
      const obsoleteFirstRequest = requests[0]!;
      const obsoleteFirstPayload = await respond(obsoleteFirstRequest);
      expect(requests).toHaveLength(2);
      const trailingRequest = requests[1]!;
      expect(trailingRequest.id).toBe(enqueues.at(-1)?.id);
      expect(trailingRequest.input.elements).toHaveLength(3);
      await respond(trailingRequest);

      const geometry = (name: string) => [...(canvas.evaluation?.computedGeometry.values() ?? [])]
        .find(item => item.name === name);
      expect(geometry("RootControl")).toMatchObject({
        kind: "line", start: { x: 0, y: 0 }, end: { x: 8, y: 0 }, length: 8
      });
      expect(geometry("Waist")).toMatchObject({
        kind: "line", start: { x: 3, y: 9 }, end: { x: 23, y: 9 }, length: 20
      });
      expect(referenceSpy).toHaveBeenCalledTimes(referenceCountBeforeBurst);

      await send({ type: "rustEvaluationResponse", id: obsoleteFirstRequest.id, payload: obsoleteFirstPayload });
      expect(geometry("RootControl")).toMatchObject({ kind: "line", end: { x: 8, y: 0 }, length: 8 });
      expect(geometry("Waist")).toMatchObject({ kind: "line", end: { x: 23, y: 9 }, length: 20 });
      expect(requests).toHaveLength(2);
      process.stdout.write(
        `[nuinuicad] Issue #1751 M4 imported burst: revisions=${values.length}, ` +
        `localAutomaticEnqueues=${enqueues.filter(enqueue => !enqueue.input.elements.some(element => element.name.includes("Waist"))).length}, ` +
        `eligibleAutomaticEnqueues=${enqueues.length}, sends=${requests.map(request => request.id).join(",")}, ` +
        `firstGraphArrivalToSend=${requests[0]!.sentAtVirtualMs - firstGraphArrivalVirtualMs!}ms virtual, ` +
        `trailingUsesLatest=${trailingRequest.input.elements.some(element => element.name === "RootControl")}\n`
      );
    } finally {
      app.unmount();
      enqueueSpy.mockRestore();
      vi.useRealTimers();
    }
  }, 30000);

  it.each([
    { fixtureLabel: "small", fillerLines: 0 },
    { fixtureLabel: "1500-line-library", fillerLines: 1496 }
  ].flatMap(fixture => [
    { ...fixture, scenario: "single-edit" as const },
    { ...fixture, scenario: "controlled-burst" as const }
  ]))("records Base/fix M5 imported Module metrics for $fixtureLabel $scenario", async ({
    fixtureLabel, fillerLines, scenario
  }) => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;

    const baselineMeasurement = process.env.ISSUE_1751_M5_BASELINE === "1";
    const sourceIdentity = baselineMeasurement ? "Base-exact-sources-installed" : "candidate-sources-installed";
    const rootUri = `file:///tmp/issue-1751-m5-${fixtureLabel}-${scenario}/root.nui`;
    const librarySource = fillerLines === 0
      ? issue1751LibrarySource
      : [
          "nui 1",
          "export module Panel() {",
          ...Array.from({ length: fillerLines }, (_, index) => `  const filler${index}: number = ${index}`),
          "  line Waist = segment(start: (3, 9), end: (23, 9))",
          "  export { Waist: Waist }",
          "}"
        ].join("\n");
    const fixtureLines = issue1751RootSourceFor(5, true).split("\n").length + librarySource.split("\n").length;
    const requests: Array<{ id: number; input: EvaluateDocumentInput; atVirtualMs: number; atWallMs: number }> = [];
    const enqueues: Array<{
      id: number | null;
      input: EvaluateDocumentInput;
      sourceAutomatic: boolean;
      atVirtualMs: number;
      atWallMs: number;
    }> = [];
    const graphArrivalByRequestId = new Map<number, { atVirtualMs: number; atWallMs: number }>();
    const queue = VscodeRustTransport.prototype as unknown as {
      enqueue: (input: EvaluateDocumentInput, sourceAutomatic: boolean) => Promise<unknown>;
    };
    const originalEnqueue = queue.enqueue;
    const enqueueSpy = vi.spyOn(queue, "enqueue").mockImplementation(function (input, sourceAutomatic) {
      const atVirtualMs = Date.now();
      const atWallMs = Number(process.hrtime.bigint()) / 1_000_000;
      const result = originalEnqueue.call(this, input, sourceAutomatic);
      const id = (this as unknown as VscodeRustTransport).requestIdForInput(input);
      enqueues.push({ id, input, sourceAutomatic, atVirtualMs, atWallMs });
      return result;
    });
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "rustEvaluationRequest") {
        requests.push({
          id: message.id,
          input: message.input,
          atVirtualMs: Date.now(),
          atWallMs: Number(process.hrtime.bigint()) / 1_000_000
        });
      }
    }) };
    const app = render(<VSCodeApp api={api} />);
    const send = async (message: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: message })));
    };
    const advance = async (milliseconds: number) => {
      await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
    };
    const respond = async (request: (typeof requests)[number]) => {
      const payload = await rust.evaluateInput(request.input);
      await send({ type: "rustEvaluationResponse", id: request.id, payload });
      return payload;
    };
    const graphFor = async (sourceText: string, documentVersion: number, graphRevision: number) =>
      issue1751GraphPublicationFor({
        rootUri,
        sourceText,
        librarySource,
        documentVersion,
        sourceRevision: useCadDocumentStore.getState().sourceRevision,
        graphRevision
      });
    const deliverImportedRevision = async (
      sourceText: string,
      documentVersion: number,
      graphRevision: number,
      initial = false
    ) => {
      await send({
        type: "multiDocumentGraphPublication", status: "building", documentVersion,
        hostDocumentUri: rootUri, graph: null
      });
      const enqueueStart = enqueues.length;
      const sourceEditAtVirtualMs = Date.now();
      const sourceEditAtWallMs = Number(process.hrtime.bigint()) / 1_000_000;
      await send(initial
        ? { type: "replaceTextDocument", sourceText, documentVersion, hostDocumentUri: rootUri }
        : { type: "commitText", sourceText, documentVersion, reason: "edit", hostDocumentUri: rootUri });
      const publication = await graphFor(sourceText, documentVersion, graphRevision);
      const graphArrivalAtVirtualMs = Date.now();
      const graphArrivalAtWallMs = Number(process.hrtime.bigint()) / 1_000_000;
      const graphEnqueueStart = enqueues.length;
      await send(publication);
      for (const enqueue of enqueues.slice(graphEnqueueStart)) {
        if (enqueue.id !== null && enqueue.input.elements.some(element => element.name.includes("Waist"))) {
          graphArrivalByRequestId.set(enqueue.id, { atVirtualMs: graphArrivalAtVirtualMs, atWallMs: graphArrivalAtWallMs });
        }
      }
      return {
        enqueueStart,
        sourceEditAtVirtualMs,
        sourceEditAtWallMs,
        graphArrivalAtVirtualMs,
        graphArrivalAtWallMs
      };
    };

    try {
      await act(async () => { await Promise.resolve(); });
      for (const request of [...requests]) await respond(request);
      await advance(200);
      const localSource = issue1751RootSourceFor(5, false);
      await send({ type: "replaceTextDocument", sourceText: localSource, documentVersion: 1, hostDocumentUri: rootUri });
      await advance(200);
      const initialLocal = requests.at(-1);
      if (initialLocal) await respond(initialLocal);
      await advance(200);
      const settledSource = issue1751RootSourceFor(5, true);
      await deliverImportedRevision(settledSource, 2, 2);
      const settledGraphRequest = requests.find(request => request.input.elements.some(element => element.name.includes("Waist")));
      if (settledGraphRequest) await respond(settledGraphRequest);
      else {
        for (const request of [...requests]) await respond(request);
        await advance(200);
        const graphRequest = requests.find(request => request.input.elements.some(element => element.name.includes("Waist")));
        if (!graphRequest) throw new Error("M5 setup did not settle an imported graph request");
        await respond(graphRequest);
      }
      await advance(200);
      requests.length = 0;
      enqueues.length = 0;
      graphArrivalByRequestId.clear();

      const referenceSpy = vi.spyOn(evaluationEngine, "evaluateElementsReference");
      const referenceCountBeforeScenario = referenceSpy.mock.calls.length;
      const measurementStartVirtualMs = Date.now();
      const measurementStartWallMs = Number(process.hrtime.bigint()) / 1_000_000;
      const revisions = scenario === "single-edit" ? [6] : [6, 7, 8];
      const sourceTimes: Array<{ virtualMs: number; wallMs: number }> = [];
      const graphTimes: Array<{ virtualMs: number; wallMs: number }> = [];
      for (let index = 0; index < revisions.length; index += 1) {
        const endX = revisions[index]!;
        if (index > 0) await advance(40);
        const measurement = await deliverImportedRevision(
          issue1751RootSourceFor(endX, true),
          index + 3,
          index + 3
        );
        sourceTimes.push({ virtualMs: measurement.sourceEditAtVirtualMs, wallMs: measurement.sourceEditAtWallMs });
        graphTimes.push({ virtualMs: measurement.graphArrivalAtVirtualMs, wallMs: measurement.graphArrivalAtWallMs });
      }
      const inputStopVirtualMs = sourceTimes.at(-1)!.virtualMs;
      const inputStopWallMs = sourceTimes.at(-1)!.wallMs;
      if (scenario === "single-edit") {
        const local = requests.find(request => !request.input.elements.some(element => element.name.includes("Waist")));
        if (local) await respond(local);
        let currentGraphRequest = requests.find(request => request.input.elements.some(element => element.name.includes("Waist")));
        if (!currentGraphRequest) {
          await advance(200);
          currentGraphRequest = requests.find(request => request.input.elements.some(element => element.name.includes("Waist")));
        }
        if (!currentGraphRequest) throw new Error("M5 single edit did not send its current imported graph");
        await respond(currentGraphRequest);
      } else {
        await advance(200);
        const firstSentRequest = requests[0];
        if (!firstSentRequest) throw new Error("M5 burst did not send a first request");
        await respond(firstSentRequest);
        const sentIds = new Set(requests.map(request => request.id));
        let trailingCurrentGraph = requests.find(request =>
          request.input.elements.some(element => element.name.includes("Waist")) && !sentIds.has(request.id)
        );
        if (!trailingCurrentGraph) {
          trailingCurrentGraph = requests.find(request =>
            request.input.elements.some(element => element.name.includes("Waist")) && request.id !== firstSentRequest.id
          );
        }
        if (!trailingCurrentGraph) throw new Error("M5 burst did not send its trailing current graph");
        await respond(trailingCurrentGraph);
      }

      const finalX = revisions.at(-1)!;
      const rootControl = [...(canvas.evaluation?.computedGeometry.values() ?? [])]
        .find(item => item.name === "RootControl");
      const waist = [...(canvas.evaluation?.computedGeometry.values() ?? [])]
        .find(item => item.name === "Waist");
      expect(rootControl).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: finalX, y: 0 }, length: finalX });
      expect(waist).toMatchObject({ kind: "line", start: { x: 3, y: 9 }, end: { x: 23, y: 9 }, length: 20 });
      if (!baselineMeasurement) {
        expect(referenceSpy).toHaveBeenCalledTimes(referenceCountBeforeScenario);
      }

      const currentCanvasWallMs = Number(process.hrtime.bigint()) / 1_000_000;
      const currentCanvasVirtualMs = Date.now();
      const enqueuesForScenario = [...enqueues];
      const sendsForScenario = [...requests];
      const localEnqueues = enqueuesForScenario.filter(enqueue =>
        !enqueue.input.elements.some(element => element.name.includes("Waist"))
      );
      const graphEnqueues = enqueuesForScenario.filter(enqueue =>
        enqueue.input.elements.some(element => element.name.includes("Waist"))
      );
      const matchingIntervals = sendsForScenario.map(request => {
        const enqueue = enqueuesForScenario.find(candidate => candidate.id === request.id);
        const graphArrival = graphArrivalByRequestId.get(request.id);
        return {
          id: request.id,
          enqueueToSendVirtualMs: enqueue ? request.atVirtualMs - enqueue.atVirtualMs : null,
          enqueueToSendWallMs: enqueue ? request.atWallMs - enqueue.atWallMs : null,
          graphArrivalToSendVirtualMs: graphArrival ? request.atVirtualMs - graphArrival.atVirtualMs : null,
          graphArrivalToSendWallMs: graphArrival ? request.atWallMs - graphArrival.atWallMs : null
        };
      });
      process.stdout.write(
        `[nuinuicad] Issue #1751 M5 ${baselineMeasurement ? "Base" : "fix"}: source=${sourceIdentity}, ` +
        `fixture=${fixtureLabel}, sourceLines=${fixtureLines}, scenario=${scenario}, edits=${revisions.length}, ` +
        `localEnqueues=${localEnqueues.length}, graphEnqueues=${graphEnqueues.length}, ` +
        `requests=${sendsForScenario.length}, requestIds=${sendsForScenario.map(request => request.id).join(",")}, ` +
        `matchingEnqueueAndGraphIntervals=${JSON.stringify(matchingIntervals)}, ` +
        `inputStopToCanvas=${currentCanvasVirtualMs - inputStopVirtualMs}ms virtual/` +
        `${(currentCanvasWallMs - inputStopWallMs).toFixed(3)}ms observed-wall, ` +
        `scenarioStartToCanvas=${currentCanvasVirtualMs - measurementStartVirtualMs}ms virtual/` +
        `${(currentCanvasWallMs - measurementStartWallMs).toFixed(3)}ms observed-wall, ` +
        `Canvas-frame-time=not-measured\n`
      );
      if (!baselineMeasurement) {
        expect(localEnqueues).toHaveLength(0);
        if (scenario === "single-edit") expect(sendsForScenario).toHaveLength(1);
        else expect(sendsForScenario.length).toBeLessThanOrEqual(2);
        expect(graphEnqueues.every(enqueue => enqueue.sourceAutomatic)).toBe(true);
      }
    } finally {
      app.unmount();
      enqueueSpy.mockRestore();
      vi.useRealTimers();
    }
  }, 30000);

  it.each([
    {
      caseName: "empty external Module",
      librarySource: ["nui 1", "export module Empty() {", "}"].join("\n"),
      rootSource: [
        "nui 1", 'import "./library.nui" as lib',
        "line RootControl = segment(start: (0, 0), end: (8, 0))",
        "instance Bodice = lib::Empty()"
      ].join("\n"),
      expectedEndX: 8
    },
    {
      caseName: "external nominal Record",
      librarySource: ["nui 1", "export record SeamSettings(width: number)"].join("\n"),
      rootSource: [
        "nui 1",
        'import "./library.nui" as lib',
        "const settings: lib::SeamSettings = lib::SeamSettings(width: 5)",
        "line RootControl = segment(start: (0, 0), end: (settings.width, 0))"
      ].join("\n"),
      expectedEndX: 5
    }
  ])("suspends local evaluation for an $caseName until its Host graph arrives", async ({
    caseName, librarySource, rootSource, expectedEndX
  }) => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    vi.useFakeTimers();
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;
    const rootUri = `file:///tmp/issue-1751-${caseName.replaceAll(" ", "-")}/root.nui`;
    const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
    const queue = VscodeRustTransport.prototype as unknown as {
      enqueue: (input: EvaluateDocumentInput, sourceAutomatic: boolean) => Promise<unknown>;
    };
    const originalEnqueue = queue.enqueue;
    const enqueues: Array<{ input: EvaluateDocumentInput; at: number }> = [];
    const enqueueSpy = vi.spyOn(queue, "enqueue").mockImplementation(function (input, sourceAutomatic) {
      enqueues.push({ input, at: Date.now() });
      return originalEnqueue.call(this, input, sourceAutomatic);
    });
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "rustEvaluationRequest") requests.push({ id: message.id, input: message.input });
    }) };
    const app = render(<VSCodeApp api={api} />);
    const send = async (message: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: message })));
    };
    const respond = async (request: (typeof requests)[number]) => {
      const payload = await rust.evaluateInput(request.input);
      await send({ type: "rustEvaluationResponse", id: request.id, payload });
    };
    const advance = async (milliseconds: number) => {
      await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
    };

    try {
      await act(async () => { await Promise.resolve(); });
      for (const request of [...requests]) await respond(request);
      requests.length = 0;
      enqueues.length = 0;
      const localSource = issue1751RootSourceFor(5, false);
      await send({ type: "replaceTextDocument", sourceText: localSource, documentVersion: 1, hostDocumentUri: rootUri });
      await respond(requests.at(-1)!);
      await advance(200);
      const beforeImportRequestCount = requests.length;
      const beforeImportEnqueueCount = enqueues.length;

      await send({ type: "multiDocumentGraphPublication", status: "building", documentVersion: 2, hostDocumentUri: rootUri, graph: null });
      await send({ type: "commitText", sourceText: rootSource, documentVersion: 2, reason: "edit", hostDocumentUri: rootUri });
      expect(enqueues).toHaveLength(beforeImportEnqueueCount);
      expect(requests).toHaveLength(beforeImportRequestCount);

      const publication = await issue1751GraphPublicationFor({
        rootUri,
        sourceText: rootSource,
        librarySource,
        documentVersion: 2,
        sourceRevision: useCadDocumentStore.getState().sourceRevision,
        graphRevision: 2
      });
      expect(publication.canvasRuntime).toBeTruthy();
      await send(publication);
      expect(requests).toHaveLength(beforeImportRequestCount + 1);
      const graphRequest = requests.at(-1)!;
      expect(graphRequest.input.elements.map(element => element.name)).toContain("RootControl");
      await respond(graphRequest);
      expect([...canvas.evaluation!.computedGeometry.values()].find(item => item.name === "RootControl"))
        .toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: expectedEndX, y: 0 }, length: expectedEndX });
    } finally {
      app.unmount();
      enqueueSpy.mockRestore();
      vi.useRealTimers();
    }
  }, 30000);

  it.each([
    ["drawable P", source.replace("const P: point", "point P")],
    ["fixed-distance pure point", source.replace("distance: dart_width", "distance: 17.9375")]
  ])("keeps the %s control successful through the hook", async (_, text) => {
    const compiled = await compileRoot(text);
    const elements = compiled.document.elements;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
    const reference = evaluateElementsReferencePayload(elements, options);
    const requests: EvaluateDocumentInput[] = [];
    const transport = async (input: EvaluateDocumentInput) => {
      requests.push(input);
      return rust.evaluateInput(input);
    };
    const { result } = renderHook(() => useEvaluationEngine(elements, options, 1, transport));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expectGeometry(result.current.evaluation);
    expect(normalizeParityPayload(await rust.evaluateInput(requests.at(-1)!))).toEqual(normalizeParityPayload(reference));
    const dartWarnings = analyzeDslLintDiagnostics(compiled).filter(d => d.presentation?.parameters?.name === "dart_width");
    expect(dartWarnings).toHaveLength(text.includes("distance: dart_width") ? 0 : 1);
  });

  it("publishes current Canvas geometry and recovers from invalid Source evaluation", async () => {
    authoredCanvas.enabled = true;
    useCadDocumentStore.setState(initialCadDocumentState());
    // Only P is geometry; the Record's M.bust remains a dotted field.
    const authoredSource = source.replace("x: P.x,", "x: P#x,").replace("y: P.y + 10", "y: P#y + 10");
    expect(authoredSource).toContain("x: P#x,");
    expect(authoredSource).toContain("y: P#y + 10");
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;
    const requests: EvaluateDocumentInput[] = [];
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type !== "rustEvaluationRequest") return;
      requests.push(message.input);
      void rust.evaluateInput(message.input).then(
        payload => window.dispatchEvent(new MessageEvent("message", {
          data: { type: "rustEvaluationResponse", id: message.id, payload }
        })),
        error => window.dispatchEvent(new MessageEvent("message", {
          data: { type: "rustEvaluationError", id: message.id, error: String(error) }
        }))
      );
    }) };
    render(<VSCodeApp api={api} />);
    let occurrences: string[] | undefined;
    const edits = [
      { bust: 830 },
      { sourceText: authoredSource.replace("M.bust / 32 - 8", "M.bust / 0"), invalid: true },
      { bust: 990 },
      { bust: 830 }
    ];
    for (const [index, edit] of edits.entries()) {
      const documentVersion = index + 1;
      const bust = edit.bust;
      const text = edit.sourceText ?? authoredSource.replace("bust: 830", `bust: ${bust}`);
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: index === 0
            ? { type: "replaceTextDocument", sourceText: text, documentVersion }
            : { type: "commitText", sourceText: text, documentVersion, reason: "edit" }
        }));
      });
      await waitFor(() => {
        const publication = api.postMessage.mock.calls.map(([m]) => m).filter(m =>
          m.type === "runtimeDiagnosticsPublication" && m.documentVersion === documentVersion).at(-1);
        expect(publication).toMatchObject({ type: "runtimeDiagnosticsPublication", documentVersion });
        if (edit.invalid) expect(publication?.diagnostics.length).toBeGreaterThan(0);
        else expect(publication).toEqual({ type: "runtimeDiagnosticsPublication", documentVersion, diagnostics: [] });
        expect(canvas.evaluation).not.toBeNull();
        if (edit.invalid) expect(canvas.evaluation!.errors.length).toBeGreaterThan(0);
        else expectGeometry(canvas.evaluation!, bust === 990 ? 32.9375 : 27.9375);
      });
      const compiled = useCadDocumentStore.getState().doc;
      expect(analyzeDslLintDiagnostics(compiled)).toEqual([]);
      expect(compiled.document.elements.some(e => e.name === "P")).toBe(false);
      const currentOccurrences = compiled.geometryValueProgram!.map(e => geometryValueOccurrenceKey(e.occurrence));
      if (occurrences) expect(currentOccurrences).toEqual(occurrences);
      occurrences = currentOccurrences;
      const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
      const input = requests.at(-1)!;
      expect(input.scalarExpressionPayload?.conditionalDependencyGraph?.edges).toEqual(options.typedDependencyGraph!.edges);
      expect(input.evaluationOrder).toEqual(options.evaluationOrder);
      if (!edit.invalid) {
        const expected = evaluateElementsReferencePayload(compiled.document.elements, options);
        expect(normalizeParityPayload(await rust.evaluateInput(input))).toEqual(normalizeParityPayload(expected));
        const dart = compiled.bindingAnalysis!.catalog.bindings.find(b => b.name === "dart_width")!;
        expect(canvas.evaluation!.computedScalarBindings?.get(dart.id)).toMatchObject({
          status: "ok", value: { kind: "number", value: bust === 990 ? 22.9375 : 17.9375 }
        });
      }
    }
  }, 30000);

  it("evaluates the current imported Module graph through automatic Source transport", async () => {
    const fixture = await buildIssue1651ImportedModuleCanvasEditFixture(true);
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;
    const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
    const completedRequests: number[] = [];
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type !== "rustEvaluationRequest") return;
      requests.push({ id: message.id, input: message.input });
      void rust.evaluateInput(message.input).then(
        payload => {
          completedRequests.push(message.id);
          window.dispatchEvent(new MessageEvent("message", {
            data: { type: "rustEvaluationResponse", id: message.id, payload }
          }));
        },
        error => window.dispatchEvent(new MessageEvent("message", {
          data: { type: "rustEvaluationError", id: message.id, error: String(error) }
        }))
      );
    }) };
    const view = render(<VSCodeApp api={api} />);
    try {
      await publishInitialHostSource();
      await waitFor(() => expect(requests).toHaveLength(1));
      await waitFor(() => expect(completedRequests).toContain(requests[0].id));
      await new Promise(resolve => setTimeout(resolve, 210));
      requests.length = 0;
      completedRequests.length = 0;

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

      await waitFor(() => expect(completedRequests).toContain(requests[0]?.id), { timeout: 5000 });
      const imported = [...(canvas.evaluation?.computedGeometry.values() ?? [])]
        .find(geometry => geometry.name === "Imported");
      expect(imported).toMatchObject({ kind: "point", x: 50, y: 0 });
      expect(canvas.evaluation?.errors).toEqual([]);
      expect(requests).toHaveLength(1);
      expect(requests[0].input.elements.map(element => element.name)).toEqual(
        fixture.runtimePresentation.elements.map(element => element.name)
      );
      expect(api.postMessage.mock.calls.map(([message]) => message).filter(message =>
        message.type === "webviewAuthoritativeDocumentReady"
      )).toContainEqual(expect.objectContaining({
        type: "webviewAuthoritativeDocumentReady",
        documentVersion: issue1651DocumentVersion,
        incarnationId: expect.any(String)
      }));
      await new Promise(resolve => setTimeout(resolve, 210));
      expect(requests).toHaveLength(1);
    } finally {
      view.unmount();
    }
  }, 30000);

  it.each([
    { autoSaveLabel: "OFF", fileAutoSave: "off" as const },
    { autoSaveLabel: "ON afterDelay", fileAutoSave: "afterDelay" as const }
  ])("admits only the settled current imported graph after a single Source edit with Auto Save $autoSaveLabel", async ({ fileAutoSave }) => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    vscodeHost.fileAutoSave = fileAutoSave;
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;

    const rootUri = "file:///tmp/issue-1751-admission/root.nui";
    const requests: Array<{
      id: number;
      input: EvaluateDocumentInput;
      sentAtVirtualMs: number;
      sentAtWallMs: number;
    }> = [];
    const enqueued: Array<{
      id: number | null;
      input: EvaluateDocumentInput;
      sourceAutomatic: boolean;
      atVirtualMs: number;
      atWallMs: number;
    }> = [];
    const transportQueue = VscodeRustTransport.prototype as unknown as {
      enqueue: (input: EvaluateDocumentInput, sourceAutomatic: boolean) => Promise<unknown>;
    };
    const originalEnqueue = transportQueue.enqueue;
    const enqueueSpy = vi.spyOn(transportQueue, "enqueue").mockImplementation(function (input, sourceAutomatic) {
      const atVirtualMs = Date.now();
      const atWallMs = performance.now();
      const promise = originalEnqueue.call(this, input, sourceAutomatic);
      const id = (this as unknown as VscodeRustTransport).requestIdForInput(input);
      enqueued.push({ id, input, sourceAutomatic, atVirtualMs, atWallMs });
      return promise;
    });
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "rustEvaluationRequest") {
        requests.push({
          id: message.id,
          input: message.input,
          sentAtVirtualMs: Date.now(),
          sentAtWallMs: performance.now()
        });
      }
    }) };
    const app = render(<VSCodeApp api={api} />);
    let host: ReturnType<typeof createVscodeModuleMultiDocumentHost> | null = null;
    let phaseObservation: ReturnType<typeof observeVscodeMultiDocumentGraphPhases> | null = null;
    const advance = async (milliseconds: number) => {
      await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
    };
    const send = async (message: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: message })));
    };
    const respond = async (request: (typeof requests)[number]) => {
      const payload = await rust.evaluateInput(request.input);
      await send({ type: "rustEvaluationResponse", id: request.id, payload });
    };
    const requestWith = (predicate: (input: EvaluateDocumentInput) => boolean, from = 0) =>
      requests.slice(from).find(request => predicate(request.input));
    const graphFor = async (sourceText: string, documentVersion: number, graphRevision: number) =>
      issue1751GraphPublicationFor({
        rootUri,
        sourceText,
        documentVersion,
        sourceRevision: useCadDocumentStore.getState().sourceRevision,
        graphRevision
      });
    const setImportedSourceAndGraph = async (sourceText: string, version: number, graphRevision: number) => {
      await send({
        type: "multiDocumentGraphPublication", status: "building", documentVersion: version,
        hostDocumentUri: rootUri, graph: null
      });
      await send({
        type: "commitText", sourceText, documentVersion: version, reason: "edit", hostDocumentUri: rootUri
      });
      const sourceRequestStart = requests.length;
      const sourceEnqueueStart = enqueued.length;
      await advance(200);
      const obsoleteLocalRequest = requestWith(input => !input.elements.some(element => element.name.includes("Waist")), sourceRequestStart);
      const publication = await graphFor(sourceText, version, graphRevision);
      await send(publication);
      if (obsoleteLocalRequest) await respond(obsoleteLocalRequest);
      if (!requestWith(input => input.elements.some(element => element.name.includes("Waist")), sourceRequestStart)) {
        await advance(200);
      }
      const graphRequest = requestWith(input => input.elements.some(element => element.name.includes("Waist")), sourceRequestStart);
      if (!graphRequest) throw new Error("Current imported Host graph did not reach rustEvaluationRequest");
      await respond(graphRequest);
      await advance(200);
      await act(async () => { await Promise.resolve(); });
      return {
        publication,
        obsoleteLocalRequest,
        graphRequest,
        sourceEnqueues: enqueued.slice(sourceEnqueueStart)
      };
    };

    try {
      await act(async () => { await Promise.resolve(); });
      for (const startupRequest of [...requests]) await respond(startupRequest);
      requests.length = 0;
      enqueued.length = 0;
      const localSource = issue1751RootSourceFor(5, false);
      await send({
        type: "replaceTextDocument", sourceText: localSource, documentVersion: 1, hostDocumentUri: rootUri
      });
      await advance(200);
      const initialLocalRequest = requests[0];
      expect(initialLocalRequest?.input.elements.map(element => element.name)).toContain("RootControl");
      await respond(initialLocalRequest!);

      const importedV2 = issue1751RootSourceFor(5, true);
      const settled = await setImportedSourceAndGraph(importedV2, 2, 2);
      expect(settled.graphRequest.input.elements.map(element => element.name)).toContain("RootControl");
      expect(settled.graphRequest.input.elements.some(element => element.name.includes("Waist"))).toBe(true);
      const currentGraphRequestCount = requests.length;
      await send(settled.publication);
      expect(requests).toHaveLength(currentGraphRequestCount);

      const importedV3 = issue1751RootSourceFor(6, true);
      const sourceEditAt = Date.now();
      const sourceEditWallAt = performance.now();
      const editRequestStart = requests.length;
      const editEnqueueStart = enqueued.length;
      const referenceSpy = vi.spyOn(evaluationEngine, "evaluateElementsReference");
      const referenceCountBeforeEdit = referenceSpy.mock.calls.length;
      await send({
        type: "multiDocumentGraphPublication", status: "building", documentVersion: 3,
        hostDocumentUri: rootUri, graph: null
      });
      await send({
        type: "commitText", sourceText: importedV3, documentVersion: 3, reason: "edit", hostDocumentUri: rootUri
      });
      const currentPublication = await graphFor(importedV3, 3, 3);
      const graphArrivalVirtualAt = Date.now();
      const graphArrivalWallAt = performance.now();
      await send(currentPublication);
      if (!requestWith(input => input.elements.some(element => element.name.includes("Waist")), editRequestStart)) {
        await advance(199);
        expect(requests.slice(editRequestStart).some(request => request.input.elements.some(element => element.name.includes("Waist"))))
          .toBe(false);
        await advance(1);
      }
      const currentGraphRequest = requestWith(
        input => input.elements.some(element => element.name.includes("Waist")), editRequestStart
      );
      if (!currentGraphRequest) throw new Error("Latest current graph request was not sent");
      const editLocalEnqueues = enqueued.slice(editEnqueueStart).filter(enqueue =>
        !enqueue.input.elements.some(element => element.name.includes("Waist"))
      );
      const editEnqueues = enqueued.slice(editEnqueueStart);
      const sourceToSendVirtualMs = currentGraphRequest.sentAtVirtualMs - sourceEditAt;
      const graphToSendVirtualMs = currentGraphRequest.sentAtVirtualMs - graphArrivalVirtualAt;
      const sourceToSendWallMs = currentGraphRequest.sentAtWallMs - sourceEditWallAt;
      const graphToSendWallMs = currentGraphRequest.sentAtWallMs - graphArrivalWallAt;
      expect(currentGraphRequest.input.elements.map(element => element.name)).toContain("RootControl");
      expect(currentGraphRequest.input.elements.some(element => element.name.includes("Waist"))).toBe(true);
      expect(currentGraphRequest.input.elements).toHaveLength(3);
      expect(enqueued.slice(editEnqueueStart)).toEqual([expect.objectContaining({
        input: currentGraphRequest.input,
        sourceAutomatic: true
      })]);
      expect(enqueued[editEnqueueStart]?.id).toBe(currentGraphRequest.id);
      expect(requests.slice(editRequestStart)).toEqual([expect.objectContaining({
        id: currentGraphRequest.id,
        input: currentGraphRequest.input
      })]);
      expect(referenceSpy).toHaveBeenCalledTimes(referenceCountBeforeEdit);
      expect(new Set(requests.map(request => request.id)).size).toBe(requests.length);
      await respond(currentGraphRequest);
      const geometry = (name: string) => [...(canvas.evaluation?.computedGeometry.values() ?? [])]
        .find(item => item.name === name);
      expect(geometry("RootControl")).toMatchObject({
        kind: "line", start: { x: 0, y: 0 }, end: { x: 6, y: 0 }, length: 6
      });
      expect(geometry("Waist")).toMatchObject({
        kind: "line", start: { x: 3, y: 9 }, end: { x: 23, y: 9 }, length: 20
      });
      const settledRequestCount = requests.length;
      const settledEnqueueCount = enqueued.length;
      await send(currentPublication);
      expect(requests).toHaveLength(settledRequestCount);
      expect(enqueued).toHaveLength(settledEnqueueCount);

      // Exercise the real extension Host's save subscription. VS Code's
      // `files.autoSave` setting determines whether this edit produces an
      // automatic save event; OFF is followed by an explicit manual save.
      const rootPath = "/tmp/issue-1751-admission/root.nui";
      const libraryPath = "/tmp/issue-1751-admission/library.nui";
      const hostSource = importedV3;
      const hostUri = vscode.Uri.file(rootPath) as unknown as HostTestUri;
      const hostDocument: HostTestDocument = {
        uri: hostUri,
        fileName: rootPath,
        version: 3,
        isDirty: true,
        getText: () => hostSource,
        offsetAt: ({ line, character }) => hostSource.split("\n").slice(0, line)
          .reduce((total, value) => total + value.length + 1, 0) + character,
        positionAt: offset => {
          const prefix = hostSource.slice(0, offset).split("\n");
          return { line: prefix.length - 1, character: prefix.at(-1)!.length };
        }
      };
      vscodeHost.documents = [hostDocument];
      vscodeHost.files.set(rootPath, new TextEncoder().encode(hostSource));
      vscodeHost.files.set(libraryPath, new TextEncoder().encode(issue1751LibrarySource));
      const hostPhases: Array<{ name: string; documentUri: string }> = [];
      phaseObservation = observeVscodeMultiDocumentGraphPhases(event => hostPhases.push(event));
      host = createVscodeModuleMultiDocumentHost();
      const savedFileChanged = vi.spyOn(
        host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
        "savedFileChanged"
      );
      const activateRoot = vi.spyOn(
        host as unknown as { activateRoot: (document: vscode.TextDocument) => Promise<void> },
        "activateRoot"
      );
      host.start();
      await act(async () => { await Promise.all(activateRoot.mock.results.map(result => result.value)); });
      expect((host as unknown as { diagnosticsStateFor: (document: vscode.TextDocument) => { status: string } })
        .diagnosticsStateFor(hostDocument as unknown as vscode.TextDocument).status).toBe("current");
      const hostBuildCount = () => hostPhases.filter(event =>
        event.name === "graphBuildStarted" && event.documentUri === rootUri
      ).length;
      const buildsBeforeSave = hostBuildCount();
      const hostRequestCountBeforeSave = requests.length;
      const hostEnqueueCountBeforeSave = enqueued.length;
      const configuredAutoSave = vscode.workspace.getConfiguration("files").get<string>("autoSave");
      const emitHostSave = async () => {
        hostDocument.isDirty = false;
        vscodeHost.files.set(rootPath, new TextEncoder().encode(hostSource));
        const saveCount = savedFileChanged.mock.calls.length;
        vscodeHost.saveListeners.forEach(listener => listener(hostDocument));
        expect(savedFileChanged).toHaveBeenCalledTimes(saveCount + 1);
        await savedFileChanged.mock.results.at(-1)?.value;
      };
      if (configuredAutoSave === "afterDelay") {
        const configuredDelay = vscode.workspace.getConfiguration("files").get<number>("autoSaveDelay");
        expect(configuredDelay).toBe(vscodeHost.fileAutoSaveDelay);
        let autoSaveFinished: Promise<void> | undefined;
        setTimeout(() => { autoSaveFinished = emitHostSave(); }, configuredDelay);
        await advance(configuredDelay!);
        await autoSaveFinished;
      } else {
        expect(configuredAutoSave).toBe("off");
        expect(savedFileChanged).not.toHaveBeenCalled();
        await emitHostSave();
      }
      const watcherCount = savedFileChanged.mock.calls.length;
      vscodeHost.watcherChangeListeners.forEach(listener => listener(hostUri));
      expect(savedFileChanged).toHaveBeenCalledTimes(watcherCount + 1);
      await savedFileChanged.mock.results.at(-1)?.value;
      expect(hostBuildCount()).toBe(buildsBeforeSave);
      expect(requests).toHaveLength(hostRequestCountBeforeSave);
      expect(enqueued).toHaveLength(hostEnqueueCountBeforeSave);
      expect(referenceSpy).toHaveBeenCalledTimes(referenceCountBeforeEdit);
      process.stdout.write(
        `[nuinuicad] Issue #1751 M0 Base/fix observation: obsoleteLocalEnqueues=${editLocalEnqueues.length}, ` +
        `currentGraphRequestId=${currentGraphRequest.id}, source-to-send=${sourceToSendVirtualMs}ms virtual/${sourceToSendWallMs.toFixed(3)}ms wall, ` +
        `graph-to-send=${graphToSendVirtualMs}ms virtual/${graphToSendWallMs.toFixed(3)}ms wall, ` +
        `editEnqueues=${editEnqueues.length}, editRequests=${requests.slice(editRequestStart).length}, Canvas-frame-time=not-measured\n`
      );
      expect(editLocalEnqueues).toHaveLength(0);
      expect(graphToSendVirtualMs).toBe(0);
      expect(editEnqueues.every(enqueue => enqueue.input.elements.some(element => element.name.includes("Waist"))))
        .toBe(true);

      await advance(200);
      const localAfterImportRemoval = issue1751RootSourceFor(7, false);
      await send({ type: "multiDocumentGraphPublication", status: "building", documentVersion: 4, hostDocumentUri: rootUri, graph: null });
      await send({ type: "commitText", sourceText: localAfterImportRemoval, documentVersion: 4, reason: "edit", hostDocumentUri: rootUri });
      const localAfterRemovalRequest = requests.at(-1)!;
      expect(localAfterRemovalRequest.input.elements.map(element => element.name)).toContain("RootControl");
      expect(localAfterRemovalRequest.input.elements.some(element => element.name.includes("Waist"))).toBe(false);
      await respond(localAfterRemovalRequest);
      expect([...canvas.evaluation!.computedGeometry.values()].find(item => item.name === "RootControl"))
        .toMatchObject({ kind: "line", end: { x: 7, y: 0 }, length: 7 });

      await advance(200);
      const importedAgain = issue1751RootSourceFor(7, true);
      const beforeReimportEnqueues = enqueued.length;
      await send({ type: "multiDocumentGraphPublication", status: "building", documentVersion: 5, hostDocumentUri: rootUri, graph: null });
      await send({ type: "commitText", sourceText: importedAgain, documentVersion: 5, reason: "edit", hostDocumentUri: rootUri });
      expect(enqueued).toHaveLength(beforeReimportEnqueues);
      const reimportPublication = await graphFor(importedAgain, 5, 5);
      await send(reimportPublication);
      const reimportRequest = requests.at(-1)!;
      expect(reimportRequest.input.elements.some(element => element.name.includes("Waist"))).toBe(true);
      await respond(reimportRequest);
    } finally {
      phaseObservation?.dispose();
      host?.dispose();
      app.unmount();
      enqueueSpy.mockRestore();
      vi.useRealTimers();
    }
  }, 30000);

  it.each([
    {
      label: "no import",
      sourceText: issue1751RootSourceFor(8, false),
      identityOnlyGraph: false
    },
    {
      label: "unused import",
      sourceText: [
        "nui 1", 'import "./library.nui" as lib',
        "line RootControl = segment(start: (0, 0), end: (8, 0))"
      ].join("\n"),
      identityOnlyGraph: true
    },
    {
      label: "same-file Module instance",
      sourceText: [
        "nui 1",
        "module Panel() {",
        "  line Waist = segment(start: (3, 9), end: (23, 9))",
        "  export { Waist: Waist }",
        "}",
        "instance Bodice = Panel()",
        "line RootControl = segment(start: (0, 0), end: (8, 0))"
      ].join("\n"),
      identityOnlyGraph: false
    }
  ])("keeps %s Source evaluation local", async ({ sourceText, identityOnlyGraph }) => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", identityOnlyGraph ? "parity" : "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;
    const rootUri = "file:///tmp/issue-1751-local-control/root.nui";
    const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "rustEvaluationRequest") requests.push({ id: message.id, input: message.input });
    }) };
    const referenceSpy = identityOnlyGraph
      ? vi.spyOn(evaluationEngine, "evaluateElementsReference")
      : null;
    const app = render(<VSCodeApp api={api} />);
    const send = async (message: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: message })));
    };
    const respond = async (request: (typeof requests)[number]) => {
      const payload = await rust.evaluateInput(request.input);
      await send({ type: "rustEvaluationResponse", id: request.id, payload });
    };
    try {
      await act(async () => { await Promise.resolve(); });
      for (const request of [...requests]) await respond(request);
      requests.length = 0;
      await send({
        type: "replaceTextDocument", sourceText, documentVersion: 2, hostDocumentUri: rootUri
      });
      expect(requests).toHaveLength(1);
      expect(requests[0]?.input.elements.map(element => element.name)).toContain("RootControl");
      const localRequestCount = requests.length;
      await respond(requests[0]!);

      if (identityOnlyGraph) {
        const publication = await issue1751GraphPublicationFor({
          rootUri,
          sourceText,
          documentVersion: 2,
          sourceRevision: useCadDocumentStore.getState().sourceRevision,
          graphRevision: 20
        });
        expect(publication.canvasRuntime?.identityOnly).toBe(true);
        const referenceCount = referenceSpy?.mock.calls.length ?? 0;
        await send(publication);
        expect(requests).toHaveLength(localRequestCount);
        expect(referenceSpy?.mock.calls.length ?? 0).toBe(referenceCount);
      }

      const rootControl = [...(canvas.evaluation?.computedGeometry.values() ?? [])]
        .find(item => item.name === "RootControl");
      expect(rootControl).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 8, y: 0 }, length: 8 });
      expect(canvas.props?.evaluationState).toMatchObject({ isStale: false });
    } finally {
      app.unmount();
    }
  }, 30000);

  it("does not retain local geometry as current for a legitimately empty Source", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    vi.useFakeTimers();
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;
    const rootUri = "file:///tmp/issue-1751-empty/root.nui";
    const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "rustEvaluationRequest") requests.push({ id: message.id, input: message.input });
    }) };
    const app = render(<VSCodeApp api={api} />);
    try {
      await act(async () => { await Promise.resolve(); });
      for (const request of [...requests]) {
        const payload = await rust.evaluateInput(request.input);
        await act(async () => window.dispatchEvent(new MessageEvent("message", {
          data: { type: "rustEvaluationResponse", id: request.id, payload }
        })));
      }
      const localSource = issue1751RootSourceFor(8, false);
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: {
        type: "replaceTextDocument", sourceText: localSource, documentVersion: 1, hostDocumentUri: rootUri
      } })));
      const localRequest = requests.at(-1);
      if (localRequest) {
        const payload = await rust.evaluateInput(localRequest.input);
        await act(async () => window.dispatchEvent(new MessageEvent("message", {
          data: { type: "rustEvaluationResponse", id: localRequest.id, payload }
        })));
      }
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      const requestCountBeforeEmptySource = requests.length;
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: {
        type: "commitText", sourceText: "nui 1\n", documentVersion: 2, reason: "edit", hostDocumentUri: rootUri
      } })));

      expect(canvas.evaluation?.computedGeometry.size).toBe(0);
      expect(canvas.evaluation?.errors).toEqual([]);
      expect(canvas.props?.evaluationState).toMatchObject({ isStale: true });
      const emptyRequests = requests.slice(requestCountBeforeEmptySource);
      expect(emptyRequests).toHaveLength(1);
      expect(emptyRequests[0]?.input.elements).toEqual([]);
      const emptyPayload = await rust.evaluateInput(emptyRequests[0]!.input);
      await act(async () => window.dispatchEvent(new MessageEvent("message", {
        data: { type: "rustEvaluationResponse", id: emptyRequests[0]!.id, payload: emptyPayload }
      })));
      expect(canvas.evaluation?.computedGeometry.size).toBe(0);
      expect(canvas.evaluation?.errors).toEqual([]);
      expect(canvas.props?.evaluationState).toMatchObject({
        evaluationRevision: expect.any(Number), source: "rust", status: "ready", isStale: false
      });
    } finally {
      app.unmount();
      vi.useRealTimers();
    }
  });

  it("keeps invalid Source last-good geometry stale and resumes local evaluation when Source recovers", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    vi.useFakeTimers();
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;
    const rootUri = "file:///tmp/issue-1751-invalid/root.nui";
    const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
    const queue = VscodeRustTransport.prototype as unknown as {
      enqueue: (input: EvaluateDocumentInput, sourceAutomatic: boolean) => Promise<unknown>;
    };
    const originalEnqueue = queue.enqueue;
    const enqueues: EvaluateDocumentInput[] = [];
    const enqueueSpy = vi.spyOn(queue, "enqueue").mockImplementation(function (input, sourceAutomatic) {
      enqueues.push(input);
      return originalEnqueue.call(this, input, sourceAutomatic);
    });
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "rustEvaluationRequest") requests.push({ id: message.id, input: message.input });
    }) };
    const app = render(<VSCodeApp api={api} />);
    const send = async (message: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: message })));
    };
    const respond = async (request: (typeof requests)[number]) => {
      const payload = await rust.evaluateInput(request.input);
      await send({ type: "rustEvaluationResponse", id: request.id, payload });
    };
    const advance = async (milliseconds: number) => {
      await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
    };

    try {
      await act(async () => { await Promise.resolve(); });
      for (const request of [...requests]) await respond(request);
      requests.length = 0;
      enqueues.length = 0;
      const initialSource = issue1751RootSourceFor(5, false);
      await send({ type: "replaceTextDocument", sourceText: initialSource, documentVersion: 1, hostDocumentUri: rootUri });
      expect(requests).toHaveLength(1);
      await respond(requests[0]!);
      await advance(200);
      const initialDocumentText = useCadDocumentStore.getState().docText;
      const requestCountBeforeInvalid = requests.length;
      const enqueueCountBeforeInvalid = enqueues.length;

      const invalidSource = "nui 1\nline RootControl = segment(start: (0, 0), end: (";
      await send({ type: "multiDocumentGraphPublication", status: "building", documentVersion: 2, hostDocumentUri: rootUri, graph: null });
      await send({ type: "commitText", sourceText: invalidSource, documentVersion: 2, reason: "edit", hostDocumentUri: rootUri });
      expect(useCadDocumentStore.getState().sourceText).toBe(invalidSource);
      expect(useCadDocumentStore.getState().docText).toBe(initialDocumentText);
      expect(requests).toHaveLength(requestCountBeforeInvalid);
      expect(enqueues).toHaveLength(enqueueCountBeforeInvalid);
      expect([...canvas.evaluation!.computedGeometry.values()].find(item => item.name === "RootControl"))
        .toMatchObject({ kind: "line", end: { x: 5, y: 0 }, length: 5 });
      expect(canvas.props?.evaluationState).toMatchObject({ isStale: true });
      expect(useCadDocumentStore.getState().diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);

      const recoveredSource = issue1751RootSourceFor(9, false);
      await send({ type: "commitText", sourceText: recoveredSource, documentVersion: 3, reason: "edit", hostDocumentUri: rootUri });
      expect(requests).toHaveLength(requestCountBeforeInvalid + 1);
      await respond(requests.at(-1)!);
      expect([...canvas.evaluation!.computedGeometry.values()].find(item => item.name === "RootControl"))
        .toMatchObject({ kind: "line", end: { x: 9, y: 0 }, length: 9 });
      expect(canvas.props?.evaluationState).toMatchObject({ isStale: false });
    } finally {
      app.unmount();
      enqueueSpy.mockRestore();
      vi.useRealTimers();
    }
  }, 30000);

  it("keeps no-op save and watcher events from rebuilding or re-evaluating a current imported graph", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;

    const rootPath = "/tmp/issue-1745/root.nui";
    const libraryPath = "/tmp/issue-1745/library.nui";
    let rootSource = [
      "nui 1",
      'import "./library.nui" as lib',
      "line RootControl = segment(start: (0, 0), end: (5, 0))",
      "instance Bodice = lib::Panel()"
    ].join("\n");
    const librarySource = (endX: number) => [
      "nui 1",
      "export module Panel() {",
      `  line Waist = segment(start: (0, 0), end: (${endX}, 0))`,
      "  export { Waist: Waist }",
      "}"
    ].join("\n");
    const uri = vscode.Uri.file(rootPath) as unknown as HostTestUri;
    const document: HostTestDocument = {
      uri,
      fileName: rootPath,
      version: 1,
      isDirty: false,
      getText: () => rootSource,
      offsetAt: ({ line, character }) => {
        const lines = rootSource.split("\n");
        return lines.slice(0, line).reduce((total, value) => total + value.length + 1, 0) + character;
      },
      positionAt: offset => {
        const prefix = rootSource.slice(0, offset).split("\n");
        return { line: prefix.length - 1, character: prefix.at(-1)!.length };
      }
    };
    vscodeHost.documents = [document];
    vscodeHost.files.set(rootPath, new TextEncoder().encode(rootSource));
    vscodeHost.files.set(libraryPath, new TextEncoder().encode(librarySource(10)));

    const registry = new VscodeWebviewSessionRegistry();
    const publications: VscodeMultiDocumentGraphPublication[] = [];
    registry.set({
      documentUri: uri.toString(),
      surfaceKind: "canvas",
      receiveMultiDocumentGraphPublication: publication => {
        publications.push(publication);
        act(() => window.dispatchEvent(new MessageEvent("message", { data: publication })));
      }
    });
    const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
    const completedRequests = new Set<number>();
    const evaluationErrors: string[] = [];
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type !== "rustEvaluationRequest") return;
      requests.push({ id: message.id, input: message.input });
      void rust.evaluateInput(message.input).then(
        payload => {
          completedRequests.add(message.id);
          act(() => window.dispatchEvent(new MessageEvent("message", {
            data: { type: "rustEvaluationResponse", id: message.id, payload }
          })));
        },
        error => {
          evaluationErrors.push(String(error));
          act(() => window.dispatchEvent(new MessageEvent("message", {
            data: { type: "rustEvaluationError", id: message.id, error: String(error) }
          })));
        }
      );
    }) };
    const app = render(<VSCodeApp api={api} />);
    const host = createVscodeModuleMultiDocumentHost();
    const eventProcessor = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
      "savedFileChanged"
    );
    const activateRoot = vi.spyOn(
      host as unknown as { activateRoot: (document: vscode.TextDocument) => Promise<void> },
      "activateRoot"
    );
    const phases: Array<{ name: string; documentUri: string }> = [];
    const phaseObservation = observeVscodeMultiDocumentGraphPhases(event => phases.push(event));
    const settleEvent = async (dispatch: () => void): Promise<number> => {
      const requestStart = requests.length;
      await act(async () => {
        dispatch();
        await eventProcessor.mock.results.at(-1)?.value;
      });
      const newRequestIds = requests.slice(requestStart).map(request => request.id);
      if (newRequestIds.length > 0) {
        await waitFor(() => expect(newRequestIds.every(id => completedRequests.has(id))).toBe(true));
      }
      expect(evaluationErrors).toEqual([]);
      return requests.length - requestStart;
    };

    try {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "replaceTextDocument", sourceText: rootSource, documentVersion: 1, hostDocumentUri: uri.toString()
        } }));
      });
      host.start();
      const rootUri = uri.toString();
      await waitFor(() => expect(publications.at(-1)?.status).toBe("current"));
      await waitFor(() => {
        const waist = [...(canvas.evaluation?.computedGeometry.values() ?? [])].find(item => item.name === "Waist");
        expect(waist).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, length: 10 });
      });
      await waitFor(() => expect(requests.length).toBeGreaterThan(0));
      await waitFor(() => expect(completedRequests.has(requests.at(-1)!.id)).toBe(true));
      expect(evaluationErrors).toEqual([]);
      expect(publications.at(-1)).toMatchObject({
        status: "current",
        graph: { rootDocumentId: rootUri, rootSource: { kind: "root-current", normalizedSource: rootSource } }
      });

      const noOpDeltas: Array<{ graphBuilds: number; currentRevisions: number; rustRequests: number }> = [];
      for (const eventKind of ["save", "watcher"] as const) {
        const buildStart = phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri).length;
        const currentRevisionCount = publications.filter(publication => publication.status === "current").length;
        const requestCount = requests.length;
        const rustDelta = await settleEvent(() => {
          if (eventKind === "save") vscodeHost.saveListeners[0]?.(document);
          else vscodeHost.watcherChangeListeners[0]?.(uri);
        });
        noOpDeltas.push({
          graphBuilds: phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri).length - buildStart,
          currentRevisions: publications.filter(publication => publication.status === "current").length - currentRevisionCount,
          rustRequests: rustDelta
        });
        expect(requests.length - requestCount).toBe(rustDelta);
      }

      expect(noOpDeltas).toEqual([
        { graphBuilds: 0, currentRevisions: 0, rustRequests: 0 },
        { graphBuilds: 0, currentRevisions: 0, rustRequests: 0 }
      ]);

      const editedRootSource = rootSource.replace("end: (5, 0)", "end: (7, 0)");
      const rootEditBuildCount = phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri).length;
      const rootEditRequestCount = requests.length;
      rootSource = editedRootSource;
      document.version = 2;
      document.isDirty = true;
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "replaceTextDocument", sourceText: editedRootSource, documentVersion: 2, hostDocumentUri: rootUri
        } }));
        vscodeHost.changeListeners[0]?.({ document });
        await activateRoot.mock.results.at(-1)?.value;
      });
      await waitFor(() => {
        expect(publications.at(-1)).toMatchObject({
          status: "current",
          documentVersion: 2,
          graph: { rootSource: { kind: "root-current", normalizedSource: editedRootSource } }
        });
        expect(requests.length).toBeGreaterThan(rootEditRequestCount);
      });
      await waitFor(() => expect(completedRequests.has(requests.at(-1)!.id)).toBe(true));
      await waitFor(() => {
        const rootControl = [...(canvas.evaluation?.computedGeometry.values() ?? [])].find(item => item.name === "RootControl");
        expect(rootControl).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 7, y: 0 }, length: 7 });
      });
      expect(phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri))
        .toHaveLength(rootEditBuildCount + 1);

      vscodeHost.files.set(rootPath, new TextEncoder().encode(editedRootSource));
      document.isDirty = false;
      const rootEchoDeltas: Array<{ graphBuilds: number; currentRevisions: number; rustRequests: number }> = [];
      for (const eventKind of ["save", "watcher", "watcher", "save"] as const) {
        const buildStart = phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri).length;
        const currentRevisionCount = publications.filter(publication => publication.status === "current").length;
        const rustDelta = await settleEvent(() => {
          if (eventKind === "save") vscodeHost.saveListeners[0]?.(document);
          else vscodeHost.watcherChangeListeners[0]?.(uri);
        });
        rootEchoDeltas.push({
          graphBuilds: phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri).length - buildStart,
          currentRevisions: publications.filter(publication => publication.status === "current").length - currentRevisionCount,
          rustRequests: rustDelta
        });
      }
      expect(rootEchoDeltas).toEqual([
        { graphBuilds: 0, currentRevisions: 0, rustRequests: 0 },
        { graphBuilds: 0, currentRevisions: 0, rustRequests: 0 },
        { graphBuilds: 0, currentRevisions: 0, rustRequests: 0 },
        { graphBuilds: 0, currentRevisions: 0, rustRequests: 0 }
      ]);

      const beforeDependencyChange = publications.filter(publication => publication.status === "current").at(-1);
      const dependencyRequestCount = requests.length;
      vscodeHost.files.set(libraryPath, new TextEncoder().encode(librarySource(20)));
      const dependencyUri = vscode.Uri.file(libraryPath) as unknown as HostTestUri;
      await settleEvent(() => vscodeHost.watcherChangeListeners[0]?.(dependencyUri));
      await waitFor(() => {
        const waist = [...(canvas.evaluation?.computedGeometry.values() ?? [])].find(item => item.name === "Waist");
        expect(waist).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 20, y: 0 }, length: 20 });
        expect(publications.filter(publication => publication.status === "current").at(-1)?.graph.revision)
          .not.toBe(beforeDependencyChange?.graph.revision);
      });
      expect(requests.length - dependencyRequestCount).toBeGreaterThan(0);
      expect(evaluationErrors).toEqual([]);
    } finally {
      phaseObservation.dispose();
      host.dispose();
      app.unmount();
    }
  }, 30000);

  it("keeps an obsolete Rust response from replacing current saved-dependency geometry", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;

    const rootPath = "/tmp/issue-1745-obsolete/root.nui";
    const libraryPath = "/tmp/issue-1745-obsolete/library.nui";
    let rootSource = [
      "nui 1",
      'import "./library.nui" as lib',
      "line RootControl = segment(start: (0, 0), end: (5, 0))",
      "const Marker: number = 1",
      "instance Bodice = lib::Panel()"
    ].join("\n");
    const librarySource = (endX: number) => [
      "nui 1",
      "export module Panel() {",
      `  line Waist = segment(start: (0, 0), end: (${endX}, 0))`,
      "  export { Waist: Waist }",
      "}"
    ].join("\n");
    const uri = vscode.Uri.file(rootPath) as unknown as HostTestUri;
    const document: HostTestDocument = {
      uri,
      fileName: rootPath,
      version: 1,
      isDirty: false,
      getText: () => rootSource,
      offsetAt: ({ line, character }) => {
        const lines = rootSource.split("\n");
        return lines.slice(0, line).reduce((total, value) => total + value.length + 1, 0) + character;
      },
      positionAt: offset => {
        const prefix = rootSource.slice(0, offset).split("\n");
        return { line: prefix.length - 1, character: prefix.at(-1)!.length };
      }
    };
    vscodeHost.documents = [document];
    vscodeHost.files.set(rootPath, new TextEncoder().encode(rootSource));
    vscodeHost.files.set(libraryPath, new TextEncoder().encode(librarySource(10)));

    const registry = new VscodeWebviewSessionRegistry();
    const publications: VscodeMultiDocumentGraphPublication[] = [];
    registry.set({
      documentUri: uri.toString(),
      surfaceKind: "canvas",
      receiveMultiDocumentGraphPublication: publication => {
        publications.push(publication);
        act(() => window.dispatchEvent(new MessageEvent("message", { data: publication })));
      }
    });
    const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
    const completed = new Set<number>();
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "rustEvaluationRequest") requests.push({ id: message.id, input: message.input });
    }) };
    const app = render(<VSCodeApp api={api} />);
    const host = createVscodeModuleMultiDocumentHost();
    const activateRoot = vi.spyOn(
      host as unknown as { activateRoot: (document: vscode.TextDocument) => Promise<void> },
      "activateRoot"
    );
    const savedFileChanged = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
      "savedFileChanged"
    );
    const phases: Array<{ name: string; documentUri: string }> = [];
    const phaseObservation = observeVscodeMultiDocumentGraphPhases(event => phases.push(event));
    const respond = async (request: { id: number; input: EvaluateDocumentInput }, payload?: Awaited<ReturnType<typeof rust.evaluateInput>>) => {
      const responsePayload = payload ?? await rust.evaluateInput(request.input);
      completed.add(request.id);
      await act(async () => window.dispatchEvent(new MessageEvent("message", {
        data: { type: "rustEvaluationResponse", id: request.id, payload: responsePayload }
      })));
    };
    const respondUntilMatching = async (
      expected: EvaluateDocumentInput,
      startIndex: number
    ): Promise<{ request: { id: number; input: EvaluateDocumentInput }; index: number }> => {
      for (let index = startIndex; index < startIndex + 8; index += 1) {
        await waitFor(() => expect(requests.length).toBeGreaterThan(index), { timeout: 5000 });
        const request = requests[index]!;
        if (JSON.stringify(request.input) === JSON.stringify(expected)) return { request, index };
        await respond(request);
      }
      throw new Error("Current graph Rust request was not sent after draining superseded requests");
    };
    const waist = () => [...(canvas.evaluation?.computedGeometry.values() ?? [])].find(item => item.name === "Waist");
    const rootControl = () => [...(canvas.evaluation?.computedGeometry.values() ?? [])].find(item => item.name === "RootControl");
    const geometryFor = (evaluation: EvaluationResult, name: string) =>
      [...evaluation.computedGeometry.values()].find(item => item.name === name);

    try {
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "replaceTextDocument", sourceText: rootSource, documentVersion: 1, hostDocumentUri: uri.toString()
        } }));
      });
      host.start();
      await waitFor(() => expect(publications.at(-1)?.status).toBe("current"));
      await waitFor(() => expect(publications.filter(publication => publication.status === "current").at(-1)?.canvasRuntime)
        .toBeTruthy());
      const initialRuntime = publications.filter(publication => publication.status === "current").at(-1)!.canvasRuntime!;
      const { request: initialRequest } = await respondUntilMatching(
        initialRuntime.preparedRustEvaluation.input,
        0
      );
      await respond(initialRequest);
      await waitFor(() => {
        expect(waist()).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, length: 10 });
        expect(rootControl()).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 5, y: 0 }, length: 5 });
      });

      const oldRootSource = rootSource;
      rootSource = oldRootSource.replace("end: (5, 0)", "end: (7, 0)").replace("Marker: number = 1", "Marker: number = 2");
      document.version = 2;
      document.isDirty = true;
      const oldSourceResponseRequestCount = requests.length;
      const previousGraphRevision = publications.filter(publication => publication.status === "current").at(-1)?.graph.revision;
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", { data: {
          type: "replaceTextDocument", sourceText: rootSource, documentVersion: 2, hostDocumentUri: uri.toString()
        } }));
        vscodeHost.changeListeners[0]?.({ document });
        await activateRoot.mock.results.at(-1)?.value;
      });
      await waitFor(() => {
        const current = publications.filter(publication => publication.status === "current").at(-1);
        expect(current?.graph.revision).not.toBe(previousGraphRevision);
        expect(current?.graph.rootSource.normalizedSource).toBe(rootSource);
      });
      const oldRuntime = publications.filter(publication => publication.status === "current").at(-1)!.canvasRuntime!;
      const { request: obsoleteRequest, index: obsoleteRequestIndex } = await respondUntilMatching(
        oldRuntime.preparedRustEvaluation.input,
        oldSourceResponseRequestCount
      );
      const obsoletePayload = await rust.evaluateInput(obsoleteRequest.input);
      const obsoleteEvaluation = evaluationPayloadToResult(obsoletePayload);
      expect(geometryFor(obsoleteEvaluation, "RootControl")).toMatchObject({ kind: "line", end: { x: 7, y: 0 } });
      expect(geometryFor(obsoleteEvaluation, "Waist")).toMatchObject({ kind: "line", end: { x: 10, y: 0 } });

      vscodeHost.files.set(rootPath, new TextEncoder().encode(rootSource));
      document.isDirty = false;
      vscodeHost.files.set(libraryPath, new TextEncoder().encode(librarySource(20)));
      await act(async () => {
        vscodeHost.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath) as unknown as HostTestUri);
        await savedFileChanged.mock.results.at(-1)?.value;
      });
      await waitFor(() => {
        const current = publications.filter(publication => publication.status === "current").at(-1);
        expect(current?.graph.revision).not.toBe(previousGraphRevision);
        expect(current?.graph.nodes.find(node => node.documentId === `file://${libraryPath}`)?.source)
          .toMatchObject({ kind: "dependency-saved", normalizedSource: librarySource(20) });
      });
      expect(requests).toHaveLength(obsoleteRequestIndex + 1);
      const newRuntime = publications.filter(publication => publication.status === "current").at(-1)!.canvasRuntime!;
      expect(newRuntime.graphRevision).toBe(publications.filter(publication => publication.status === "current").at(-1)!.graph.revision);
      await respond(obsoleteRequest, obsoletePayload);
      expect(rootControl()).not.toMatchObject({ end: { x: 7, y: 0 } });
      const { request: currentRequest } = await respondUntilMatching(
        newRuntime.preparedRustEvaluation.input,
        obsoleteRequestIndex + 1
      );
      await respond(currentRequest);
      await waitFor(() => {
        expect(rootControl()).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 7, y: 0 }, length: 7 });
        expect(waist()).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 20, y: 0 }, length: 20 });
      });
      await respond(obsoleteRequest, obsoletePayload);
      expect(rootControl()).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 7, y: 0 }, length: 7 });
      expect(waist()).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 20, y: 0 }, length: 20 });

      expect(completed).toContain(obsoleteRequest.id);
      expect(completed).toContain(currentRequest.id);
      const stableBuildCount = phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === uri.toString()).length;
      const stableRevisionCount = publications.filter(publication => publication.status === "current").length;
      const stableRequestCount = requests.length;
      for (const eventKind of ["save", "watcher"] as const) {
        await act(async () => {
          if (eventKind === "save") vscodeHost.saveListeners[0]?.(document);
          else vscodeHost.watcherChangeListeners[0]?.(uri);
          await savedFileChanged.mock.results.at(-1)?.value;
        });
      }
      expect(phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === uri.toString()))
        .toHaveLength(stableBuildCount);
      expect(publications.filter(publication => publication.status === "current")).toHaveLength(stableRevisionCount);
      expect(requests).toHaveLength(stableRequestCount);
    } finally {
      phaseObservation.dispose();
      host.dispose();
      app.unmount();
    }
  }, 30000);

  it.each(["single-document", "imported-Module"] as const)(
    "publishes latest %s Source evaluation after an immediate Reference Pick candidate",
    async route => {
      vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
      canvas.evaluation = null;
      const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
      const completedRequests = new Set<number>();
      const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
        if (message.type === "rustEvaluationRequest") requests.push({ id: message.id, input: message.input });
      }) };
      const respondWithRust = async (request: { id: number; input: EvaluateDocumentInput }) => {
        const payload = await rust.evaluateInput(request.input);
        completedRequests.add(request.id);
        await act(async () => {
          window.dispatchEvent(new MessageEvent("message", {
            data: { type: "rustEvaluationResponse", id: request.id, payload }
          }));
        });
      };
      const view = render(<VSCodeApp api={api} />);
      try {
        await publishInitialHostSource();
        await waitFor(() => expect(requests).toHaveLength(1));
        await respondWithRust(requests[0]);
        await waitFor(() => expect(completedRequests.has(requests[0].id)).toBe(true));
        await new Promise(resolve => setTimeout(resolve, 210));
        requests.length = 0;

        let sourceA: string;
        let sourceB: string;
        let candidateCompiledDocument: LastGoodDslDocument;
        let importedPublicationA: Extract<VscodeMultiDocumentGraphPublication, { status: "current" }> | undefined;
        let importedPublicationB: typeof importedPublicationA;
        let importedElementNamesB: string[] | undefined;
        if (route === "single-document") {
          sourceA = "nui 1\npoint Probe = coordinate(x: 1, y: 0)";
          sourceB = "nui 1\npoint Probe = coordinate(x: 2, y: 0)";
          const compiledA = compileFreshCanonicalText(sourceA);
          expect(compiledA.status).toBe("valid");
          candidateCompiledDocument = compiledA.doc;
        } else {
          const fixtureA = await buildIssue1651ImportedModuleCanvasEditFixture(false);
          const fixtureB = await buildIssue1651ImportedModuleCanvasEditFixture(true);
          sourceA = fixtureA.source;
          sourceB = fixtureB.source;
          candidateCompiledDocument = fixtureA.compiled;
          importedPublicationA = fixtureA.publication;
          importedPublicationB = structuredClone(fixtureB.publication);
          importedPublicationB.documentVersion = issue1651DocumentVersion + 1;
          importedElementNamesB = fixtureB.runtimePresentation.elements.map(element => element.name);
        }

        await act(async () => {
          window.dispatchEvent(new MessageEvent("message", {
            data: {
              type: "replaceTextDocument",
              sourceText: sourceA,
              documentVersion: issue1651DocumentVersion,
              ...(route === "imported-Module" ? { hostDocumentUri: issue1651RootDocumentUri } : {})
            }
          }));
          if (importedPublicationA) {
            window.dispatchEvent(new MessageEvent("message", { data: importedPublicationA }));
          }
        });
        await waitFor(() => expect(requests).toHaveLength(1));

        await act(async () => {
          window.dispatchEvent(new MessageEvent("message", {
            data: route === "single-document"
              ? { type: "commitText", sourceText: sourceB, documentVersion: issue1651DocumentVersion + 1, reason: "edit" }
              : {
                type: "replaceTextDocument",
                sourceText: sourceB,
                documentVersion: issue1651DocumentVersion + 1,
                hostDocumentUri: issue1651RootDocumentUri
              }
          }));
          if (importedPublicationB) {
            window.dispatchEvent(new MessageEvent("message", { data: importedPublicationB }));
          }
        });
        expect(requests).toHaveLength(1);
        expect(canvas.evaluateReferencePickCandidate).toBeTypeOf("function");
        const candidatePromise = canvas.evaluateReferencePickCandidate!(candidateCompiledDocument);
        void candidatePromise.catch(() => undefined);
        expect(requests).toHaveLength(1);

        await respondWithRust(requests[0]);
        await waitFor(() => expect(requests).toHaveLength(2));
        const directCandidateRequest = requests[1];
        expect(route === "single-document"
          ? directCandidateRequest.input.elements.find(element => element.name === "Probe")
          : directCandidateRequest.input.elements.some(element => element.name === "Imported")
        ).toEqual(route === "single-document"
          ? expect.objectContaining({ x: 1 })
          : false);
        await respondWithRust(directCandidateRequest);
        await expect(candidatePromise).resolves.toBeDefined();

        if (route === "single-document") {
          const probeBeforeLatest = [...(canvas.evaluation?.computedGeometry.values() ?? [])]
            .find(geometry => geometry.name === "Probe");
          expect(probeBeforeLatest).not.toMatchObject({ kind: "point", x: 1, y: 0 });
        } else {
          expect([...(canvas.evaluation?.computedGeometry.values() ?? [])]
            .some(geometry => geometry.name === "Imported")).toBe(false);
        }

        await new Promise(resolve => setTimeout(resolve, 210));
        await waitFor(() => expect(requests).toHaveLength(3), { timeout: 5000 });
        if (route === "imported-Module") {
          expect(requests[2].input.elements.map(element => element.name))
            .toEqual(importedElementNamesB);
        }
        await respondWithRust(requests[2]);
        await waitFor(() => {
          if (route === "single-document") {
            const probe = [...(canvas.evaluation?.computedGeometry.values() ?? [])]
              .find(geometry => geometry.name === "Probe");
            expect(probe).toMatchObject({ kind: "point", x: 2, y: 0 });
            expect(api.postMessage.mock.calls.map(([message]) => message).filter(message =>
              message.type === "runtimeDiagnosticsPublication" &&
              message.documentVersion === issue1651DocumentVersion + 1
            ).at(-1)).toEqual({
              type: "runtimeDiagnosticsPublication",
              documentVersion: issue1651DocumentVersion + 1,
              diagnostics: []
            });
          } else {
            const imported = [...(canvas.evaluation?.computedGeometry.values() ?? [])]
              .find(geometry => geometry.name === "Imported");
            expect(imported).toMatchObject({ kind: "point", x: 50, y: 0 });
          }
        });
      } finally {
        view.unmount();
      }
    },
    30000
  );

  it("measures single-edit current Canvas publication for small and 1500-line legal Source", async () => {
    const fixtures = [
      {
        label: "small",
        lineCount: 2,
        sourceText: "nui 1\npoint Probe = coordinate(x: 27, y: 0)",
        expectedX: 27
      },
      {
        label: "1500-line",
        lineCount: 1500,
        sourceText: [
          "nui 1",
          ...Array.from({ length: 1498 }, (_, index) => `const v${index}: number = ${index}`),
          "point Probe = coordinate(x: 27, y: 0)"
        ].join("\n"),
        expectedX: 27
      }
    ];

    for (const [index, fixture] of fixtures.entries()) {
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
      canvas.evaluation = null;
      const requests: Array<{ id: number; sentAt: number }> = [];
      const completedRequests: number[] = [];
      const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
        if (message.type !== "rustEvaluationRequest") return;
        requests.push({ id: message.id, sentAt: performance.now() });
        void rust.evaluateInput(message.input).then(
          payload => {
            completedRequests.push(message.id);
            window.dispatchEvent(new MessageEvent("message", {
              data: { type: "rustEvaluationResponse", id: message.id, payload }
            }));
          },
          error => window.dispatchEvent(new MessageEvent("message", {
            data: { type: "rustEvaluationError", id: message.id, error: String(error) }
          }))
        );
      }) };
      const view = render(<VSCodeApp api={api} />);
      await publishInitialHostSource();
      await waitFor(() => expect(requests).toHaveLength(1));
      await waitFor(() => expect(completedRequests).toContain(requests[0].id));
      await new Promise(resolve => setTimeout(resolve, 210));
      requests.length = 0;
      const startedAt = performance.now();
      await act(async () => {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "replaceTextDocument", sourceText: fixture.sourceText, documentVersion: index + 2 }
        }));
      });
      expect(requests).toHaveLength(1);
      await waitFor(() => {
        const probe = [...(canvas.evaluation?.computedGeometry.values() ?? [])]
          .find(geometry => geometry.name === "Probe");
        expect(probe).toMatchObject({ kind: "point", x: fixture.expectedX, y: 0 });
      });
      const canvasPublicationMs = performance.now() - startedAt;
      expect(requests).toHaveLength(1);
      process.stdout.write(
        `[nuinuicad] Issue #1687 fixed single-edit ${fixture.label}: lines=${fixture.lineCount}, rustEvaluationRequest=${requests.length}, first-send=${(requests[0].sentAt - startedAt).toFixed(3)}ms, current-Canvas-publication=${canvasPublicationMs.toFixed(3)}ms\n`
      );
      view.unmount();
    }
  }, 30000);

  it("publishes the latest Canvas result after a ten-update burst and an early first response", async () => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;
    const requests: Array<{ id: number; input: EvaluateDocumentInput; sentAt: number }> = [];
    const completedRequests: number[] = [];
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type !== "rustEvaluationRequest") return;
      requests.push({ id: message.id, input: message.input, sentAt: performance.now() });
      void rust.evaluateInput(message.input).then(
        payload => {
          completedRequests.push(message.id);
          window.dispatchEvent(new MessageEvent("message", {
            data: { type: "rustEvaluationResponse", id: message.id, payload }
          }));
        },
        error => window.dispatchEvent(new MessageEvent("message", {
          data: { type: "rustEvaluationError", id: message.id, error: String(error) }
        }))
      );
    }) };
    const view = render(<VSCodeApp api={api} />);
    try {
      await publishInitialHostSource();
      await waitFor(() => expect(requests).toHaveLength(1));
      await waitFor(() => expect(completedRequests).toContain(requests[0].id));
      await new Promise(resolve => setTimeout(resolve, 210));
      requests.length = 0;
      completedRequests.length = 0;

      for (let revision = 0; revision < 10; revision += 1) {
        const sourceText = `nui 1\npoint Probe = coordinate(x: ${revision}, y: 0)`;
        const documentVersion = revision + 2;
        await act(async () => {
          window.dispatchEvent(new MessageEvent("message", {
            data: revision === 0
              ? { type: "replaceTextDocument", sourceText, documentVersion }
              : { type: "commitText", sourceText, documentVersion, reason: "edit" }
          }));
        });
        if (revision === 1) {
          await waitFor(() => expect(completedRequests).toContain(requests[0].id), { interval: 5, timeout: 150 });
          expect(requests).toHaveLength(1);
        }
      }

      const stoppedAt = performance.now();
      expect(requests).toHaveLength(1);
      await waitFor(() => {
        const probe = [...(canvas.evaluation?.computedGeometry.values() ?? [])]
          .find(geometry => geometry.name === "Probe");
        expect(probe).toMatchObject({ kind: "point", x: 9, y: 0 });
        expect(api.postMessage.mock.calls.map(([message]) => message).filter(message =>
          message.type === "runtimeDiagnosticsPublication" && message.documentVersion === 11
        ).at(-1)).toEqual({ type: "runtimeDiagnosticsPublication", documentVersion: 11, diagnostics: [] });
      }, { interval: 5, timeout: 5000 });
      const inputStopToCanvasPublicationMs = performance.now() - stoppedAt;
      expect(requests).toHaveLength(2);
      expect(requests[1].input).toEqual(expect.objectContaining({ elements: expect.arrayContaining([
        expect.objectContaining({ name: "Probe" })
      ]) }));
      process.stdout.write(
        `[nuinuicad] Issue #1687 fixed burst small: updates=10, rustEvaluationRequest=${requests.length}, first-response=early, input-stop-to-current-Canvas-publication=${inputStopToCanvasPublicationMs.toFixed(3)}ms\n`
      );
    } finally {
      view.unmount();
    }
  }, 30000);

  it("keeps failed scalar prerequisites as real dependency errors through the hook", async () => {
    const compiled = await compileRoot(source.replace("M.bust / 32 - 8", "M.bust / 0"));
    const elements = compiled.document.elements;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
    const transport = (input: EvaluateDocumentInput) => rust.evaluateInput(input);
    const { result } = renderHook(() => useEvaluationEngine(elements, options, 1, transport));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.evaluation.errors.length).toBeGreaterThan(0);
    expect([...result.current.evaluation.computedGeometry.values()].map(g => g.name)).toEqual(["E"]);
    expect(result.current.evaluation.computedGeometryValues?.size ?? 0).toBe(0);
    const input = buildRustEvaluationInput(elements, options);
    expect(normalizeParityPayload(await rust.evaluateInput(input)))
      .toEqual(normalizeParityPayload(evaluateElementsReferencePayload(elements, options)));
  });

  it.each(["rust", "reference"] as const)(
    "#1829 A0 leaves a fresh production Canvas empty before Host Source in %s mode",
    async mode => {
      vi.stubEnv("VITE_EVALUATION_ENGINE", mode);
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
      canvas.evaluation = null;
      canvas.productionFrames = [];
      canvas.hitTestKinds = [];
      const restoreCanvas = await installActualCanvasPipeline();
      const initialDocumentElements = useCadDocumentStore.getState().elements;
      const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
      const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
        if (message.type === "rustEvaluationRequest") requests.push({ id: message.id, input: message.input });
      }) };
      const referenceSpy = vi.spyOn(evaluationEngine, "evaluateElementsReference");
      setVscodeWebviewApi(api);
      let view: ReturnType<typeof render> | null = null;
      const respond = async (request: (typeof requests)[number]) => {
        const payload = await rust.evaluateInput(request.input);
        await act(async () => window.dispatchEvent(new MessageEvent("message", {
          data: { type: "rustEvaluationResponse", id: request.id, payload }
        })));
      };

      try {
        view = render(<VSCodeApp api={api} />);
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)); });
        const preSourceRequests = [...requests];
        for (const request of preSourceRequests) await respond(request);
        await waitFor(() => expect(canvas.productionFrames.length).toBeGreaterThan(0));
        contextMenuAtWorldPoint(view, { x: 100, y: -50 });
        const frames = [...canvas.productionFrames];
        const hitTestKinds = [...canvas.hitTestKinds];
        const referenceCallCount = referenceSpy.mock.calls.length;
        const currentDocumentReferenceCallCount = referenceSpy.mock.calls.filter(
          ([elements]) => elements === initialDocumentElements
        ).length;
        process.stdout.write(
          `[nuinuicad] Issue #1829 A0 ${mode}: pre-Source Rust requests=${preSourceRequests.length}, ` +
          `reference calls=${referenceCallCount}, current-document reference calls=${currentDocumentReferenceCallCount}, ` +
          `initial elements=${initialDocumentElements.map(element => element.name).join(",") || "none"}, ` +
          `drawable frames=${frames.length}, ` +
          `nonempty frames=${frames.filter(frame => frame.drawablePrimitiveCount > 0).length}, ` +
          `hit-test=${hitTestKinds.join(",") || "none"}\n`
        );

        expect(preSourceRequests).toHaveLength(0);
        expect(currentDocumentReferenceCallCount).toBe(0);
        expect(frames.every(frame => frame.drawablePrimitiveCount === 0 && frame.elementNames.length === 0 &&
          frame.geometry.length === 0)).toBe(true);
        expect(drawingSurface.props?.hostAdapter.elements).toEqual([]);
        expect(hitTestKinds).toEqual(["blank"]);
      } finally {
        view?.unmount();
        referenceSpy.mockRestore();
        restoreCanvas();
      }
    }
  );

  it.each(["Source edit", "Reveal", "native focus", "F12", "Snapshot"] as const)(
    "#2057 does not leak a provisional overlap selection into %s", async (operation) => {
      vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
      const restore = await installActualCanvasPipeline();
      const source = [
        "nui 1",
        "point A = coordinate(x: 0, y: 0)",
        "point B = coordinate(x: 0, y: 0)",
        "point D = coordinate(x: 50, y: 0)",
        "point E = coordinate(x: 70, y: 0)"
      ].join("\n");
      const rootUri = "file:///tmp/issue-2057/root.nui";
      const api = { postMessage: vi.fn<(message: VscodeToExtensionMessage) => void>() };
      setVscodeWebviewApi(api);
      const send = (data: unknown) => act(async () => window.dispatchEvent(new MessageEvent("message", { data })));
      const messages = () => api.postMessage.mock.calls.map(([call]) => call);
      const view = render(<VSCodeApp api={api} />);
      try {
        await send({ type: "replaceTextDocument", sourceText: source, documentVersion: 1, hostDocumentUri: rootUri });
        const request = await waitFor(() => {
          const found = messages().findLast(message => message.type === "rustEvaluationRequest" &&
            (message.input as EvaluateDocumentInput).elements.some(element => element.name === "D"));
          if (found?.type !== "rustEvaluationRequest") throw Error("missing overlap fixture Rust request");
          return found;
        });
        await send({ type: "rustEvaluationResponse", id: request.id, payload: await rust.evaluateInput(request.input as EvaluateDocumentInput) });
        const elements = useCadDocumentStore.getState().elements;
        const d = elements.find(element => element.name === "D")!.id;
        const e = elements.find(element => element.name === "E")!.id;
        await waitFor(() => expect(useCadUiStore.getState().canvasSelectionEligibleElementIds?.has(d)).toBe(true));
        const viewport = view.container.querySelector<HTMLDivElement>("[data-canvas-viewport='true']")!;
        Object.assign(viewport, { setPointerCapture: vi.fn(), hasPointerCapture: () => false, releasePointerCapture: vi.fn() });
        const baseline = { selectedElementId: d, selectedElementIds: [d], selectionAnchorElementId: d };
        await act(async () => {
          useCadUiStore.getState().setCanvasViewport({ panX: 0, panY: 0, zoom: 1 });
          useCadUiStore.getState().applySelection(elements, baseline);
        });
        await act(async () => {
          fireEvent.pointerDown(viewport, { pointerId: 4, button: 0, buttons: 1, clientX: 250, clientY: 200 });
          fireEvent.pointerUp(viewport, { pointerId: 4, button: 0, buttons: 0, clientX: 250, clientY: 200 });
        });
        const menu = () => view.container.querySelector(".canvas-overlap-candidate-menu--ordinary");
        expect(menu()).toBeInTheDocument();
        expect(useCadUiStore.getState().selectedElementId).not.toBe(d);
        expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
        const navigation = {
          type: "canvasNavigationRequest", requestId: 82, documentVersion: 1,
          normalizedSourceOffset: source.indexOf("point E") + "point ".length
        };
        if (operation === "F12") {
          await send({ type: "canvasSourceDefinitionRequest", requestId: 81 });
          expect(messages()).toContainEqual(expect.objectContaining({
            type: "canvasSourceDefinitionResult", requestId: 81, runtimeElementId: null, range: null
          }));
          expect(menu()).toBeInTheDocument();
          expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
          return;
        }
        if (operation === "Reveal") {
          await send(navigation);
          expect(messages()).toContainEqual(expect.objectContaining({
            type: "canvasNavigationResult", requestId: 82, status: "resolved"
          }));
          expect(useCadUiStore.getState().selectedElementId).toBe(e);
          expect(useCadDocumentStore.getState().selectionPast).toEqual([baseline]);
        } else if (operation === "Source edit") {
          const edit = source.replace("x: 50", "x: 55");
          await send({ type: "commitText", sourceText: edit, documentVersion: 2, reason: "edit", hostDocumentUri: rootUri });
          expect(useCadDocumentStore.getState().sourceText).toBe(edit);
          expect(useCadDocumentStore.getState().past.at(-1)?.selection).toMatchObject(baseline);
          expect(useCadUiStore.getState().selectedElementId).toBe(d);
          expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
        } else if (operation === "native focus") {
          const activeWatch = () => messages().findLast(
            (item): item is Extract<VscodeToExtensionMessage, { type: "canvasOverlapFocusWatch" }> =>
              item.type === "canvasOverlapFocusWatch" && item.active
          );
          const firstWatch = activeWatch()!;
          expect(firstWatch).toMatchObject({ documentVersion: 1, menuToken: expect.any(Number) });
          await send({ ...firstWatch, type: "canvasOverlapFocusLost", documentVersion: 0 });
          expect(menu()).toBeInTheDocument();
          await act(async () => fireEvent.keyDown(viewport, { key: "Escape" }));
          expect(menu()).toBeNull();
          await act(async () => {
            fireEvent.pointerDown(viewport, { pointerId: 5, button: 0, buttons: 1, clientX: 250, clientY: 200 });
            fireEvent.pointerUp(viewport, { pointerId: 5, button: 0, buttons: 0, clientX: 250, clientY: 200 });
          });
          expect(menu()).toBeInTheDocument();
          await send({ ...firstWatch, type: "canvasOverlapFocusLost" });
          expect(menu()).toBeInTheDocument();
          const secondWatch = activeWatch()!;
          expect(secondWatch.menuToken).toBeGreaterThan(firstWatch.menuToken);
          await send({ ...secondWatch, type: "canvasOverlapFocusLost", incarnationId: "retired-webview" });
          expect(menu()).toBeInTheDocument();
          await send({ ...secondWatch, type: "canvasOverlapFocusLost" });
          expect(useCadUiStore.getState()).toMatchObject(baseline);
          expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
        } else {
          const baselineSourceHistory=useCadDocumentStore.getState().past;
          const observation = messages().findLast(message => message.type === "canvasObservationPublication")?.snapshot;
          const watch = messages().findLast(message => message.type === "canvasOverlapFocusWatch");
          if (!observation?.nativeSelection || watch?.active !== true) throw Error("missing provisional Snapshot authority");
          const message = {
            type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri: rootUri,
            snapshotSaveRequestId: 1,
            snapshotSelection: {
              incarnationId: watch.incarnationId,
              generation: observation.nativeSelection.generation,
              compiledDocumentRevision: observation.compiledDocumentRevision,
              evaluationRequestRevision: observation.evaluationRequestRevision,
              overlapMenuToken: watch.menuToken
            }
          };
          // Neither a delayed menu command nor the still-provisional current
          // candidate may produce a standalone save plan. Keep the existing
          // selection and history until the user settles the overlap.
          await send({ ...message, snapshotSelection: { ...message.snapshotSelection, overlapMenuToken: watch.menuToken + 1 } });
          expect(menu()).toBeInTheDocument();
          await send({...message,snapshotSaveRequestId:2});
          expect(menu()).toBeInTheDocument();
          expect(messages().filter(m=>m.type==="canvasSnapshotSaveRejected")).toEqual([
            expect.objectContaining({requestId:1,incarnationId:watch.incarnationId}),
            expect.objectContaining({requestId:2,incarnationId:watch.incarnationId})
          ]);
          expect(messages().filter(m=>m.type==="canvasCommit"||m.type==="canvasSnapshotSavePlan")).toHaveLength(0);
          expect(useCadDocumentStore.getState().sourceText).toBe(source);
          expect(useCadDocumentStore.getState().past).toEqual(baselineSourceHistory);
          await act(async () => fireEvent.keyDown(viewport,{key:"Escape"}));
          expect(useCadUiStore.getState()).toMatchObject(baseline);
        }
        expect(menu()).toBeNull();
      } finally {
        view.unmount();
        restore();
      }
    }
  );

  it("#1797 selects a physical generated line without making it an authored edit target", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const restore = await installActualCanvasPipeline();
    const source = [
      "nui 1", "for i in range(min: 10, max: 30, step: 10) {",
      "  line Mark = segment(start: (i, 0), end: (i, 10))",
      "  point P = coordinate(x: i, y: 20)",
      "  curve C = bezier(start: (i, 30), end: (i, 40), startAngle: 90, startLength: 3, endAngle: 270, endLength: 3)",
      "  line Coincident = segment(start: (0, 50), end: (0, 60))", "}"
    ].join("\n");
    const rootUri = "file:///tmp/issue-1797/root.nui";
    const api = { postMessage: vi.fn<(message: VscodeToExtensionMessage) => void>() };
    setVscodeWebviewApi(api);
    const send = async (data: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data })));
    };
    const view = render(<VSCodeApp api={api} />);
    try {
      await send({ type: "replaceTextDocument", sourceText: source, documentVersion: 1, hostDocumentUri: rootUri });
      const request = await waitFor(() => {
        const message = api.postMessage.mock.calls.map(([call]) => call).findLast(call =>
          call.type === "rustEvaluationRequest" && (call.input as EvaluateDocumentInput).elements.some(e => e.name === "Mark"));
        if (message?.type !== "rustEvaluationRequest") throw Error("missing exact generated Rust input");
        return message;
      });
      const payload = await rust.evaluateInput(request.input as EvaluateDocumentInput);
      expect(payload.errors).toEqual([]);
      const authoredGeometry = payload.computedGeometry.filter((geometry): geometry is Extract<typeof geometry, { kind: "line" }> =>
        geometry.kind === "line" && geometry.start.y === 0 && geometry.end.y === 10 && geometry.start.x === geometry.end.x);
      expect(authoredGeometry.map(row => row.start.x).sort((a,b) => a - b)).toEqual([10, 20, 30]);
      const hit = authoredGeometry.find(row => row.start.x === 20)!;
      expect(payload.forGroupGeneratedRows?.some(row => row.generatedElementId === hit.elementId)).toBe(true);
      await send({ type: "rustEvaluationResponse", id: request.id, payload });
      await waitFor(() => expect(canvas.productionFrames.some(frame => frame.hostRootDocumentId === rootUri &&
        frame.documentVersion === 1 && frame.isCurrentDraw && frame.drawablePrimitiveCount === 12)).toBe(true));
      await act(async () => useCadUiStore.getState().setCanvasViewport({ zoom: 3, panX: 0, panY: 0 }));
      const viewport = view.container.querySelector<HTMLDivElement>("[data-canvas-viewport='true']")!;
      expect(viewport).not.toBeNull();
      Object.assign(viewport, { setPointerCapture: vi.fn(), hasPointerCapture: () => false, releasePointerCapture: vi.fn() });
      // Known view transform: center (250, 200), zoom 3, world (20,5).
      await act(async () => {
        fireEvent.pointerDown(viewport, { pointerId: 1, button: 0, buttons: 1, clientX: 310, clientY: 185 });
        fireEvent.pointerUp(viewport, { pointerId: 1, button: 0, buttons: 0, clientX: 310, clientY: 185 });
      });
      expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
      expect(useCadUiStore.getState().selectionSubject).toMatchObject({
        kind: "generated", generatedElementId: hit.elementId, ordinal: 1
      });
      const highlightedLines = viewport.querySelectorAll("line.overlay-selected-line");
      expect(highlightedLines).toHaveLength(1);
      expect(highlightedLines[0]?.getAttribute("x1")).toBe("310");
      expect(highlightedLines[0]?.getAttribute("x2")).toBe("310");
      // Crossing the drag threshold and returning to the start is not a click.
      await act(async () => {
        fireEvent.pointerDown(viewport, { pointerId: 2, button: 0, buttons: 1, clientX: 340, clientY: 185 });
        fireEvent.pointerMove(viewport, { pointerId: 2, buttons: 1, clientX: 371, clientY: 185 });
        fireEvent.pointerUp(viewport, { pointerId: 2, button: 0, buttons: 0, clientX: 340, clientY: 185 });
      });
      expect(useCadUiStore.getState().selectionSubject).toMatchObject({ kind: "generated", generatedElementId: hit.elementId });
      const last = authoredGeometry.find(row => row.start.x === 30)!;
      await act(async () => {
        fireEvent.pointerDown(viewport, { pointerId: 3, button: 0, buttons: 1, clientX: 340, clientY: 185 });
        fireEvent.pointerUp(viewport, { pointerId: 3, button: 0, buttons: 0, clientX: 340, clientY: 185 });
      });
      expect(useCadUiStore.getState().selectionSubject).toMatchObject({
        kind: "generated", generatedElementId: last.elementId, ordinal: 2
      });
      // #3147: native document history does not undo selection-only actions.
      const selectionHistory = useCadDocumentStore.getState().selectionPast;
      await send({ type: "canvasCommand", commandId: "undo" });
      expect(useCadUiStore.getState().selectionSubject).toMatchObject({ kind: "generated", generatedElementId: last.elementId });
      await send({ type: "canvasCommand", commandId: "redo" });
      expect(useCadUiStore.getState().selectionSubject).toMatchObject({ kind: "generated", generatedElementId: last.elementId });
      expect(useCadDocumentStore.getState().selectionPast).toBe(selectionHistory);
      expect(api.postMessage.mock.calls.some(([call]) => call.type === "canvasHistoryRequest")).toBe(false);
      const click = (pointerId: number, clientX: number, clientY: number) => act(async () => {
        fireEvent.pointerDown(viewport, { pointerId, button: 0, buttons: 1, clientX, clientY });
        fireEvent.pointerUp(viewport, { pointerId, button: 0, buttons: 0, clientX, clientY });
      });
      const point = payload.computedGeometry.find(row => row.kind === "point" && row.x === 20 && row.y === 20)!;
      const curve = payload.computedGeometry.find(row => row.kind === "bezierCurve" && row.segments[0]?.start.x === 20)!;
      expect(point).toBeDefined();
      expect(curve).toBeDefined();
      await click(4, 310, 140);
      expect(useCadUiStore.getState().selectionSubject).toMatchObject({ kind: "generated", generatedElementId: point.elementId });
      await act(async () => {
        fireEvent.pointerDown(viewport, { pointerId: 5, button: 0, buttons: 1, clientX: 310, clientY: 140 });
        fireEvent.pointerMove(viewport, { pointerId: 5, buttons: 1, clientX: 350, clientY: 149 });
        fireEvent.pointerUp(viewport, { pointerId: 5, button: 0, buttons: 0, clientX: 350, clientY: 149 });
      });
      expect(useCadUiStore.getState().selectionSubject).toMatchObject({ kind: "generated", generatedElementId: point.elementId });
      await click(6, 310, 95);
      expect(useCadUiStore.getState().selectionSubject).toMatchObject({ kind: "generated", generatedElementId: curve.elementId });
      const overlapping = payload.computedGeometry.filter(row =>
        row.kind === "line" && row.start.x === 0 && row.start.y === 50 && row.end.y === 60);
      expect(overlapping).toHaveLength(3);
      await click(71, 310, 140);
      expect(useCadUiStore.getState().selectionSubject).toMatchObject({
        kind: "generated", generatedElementId: point.elementId
      });
      await click(72, 250, 35);
      expect(view.container.querySelector(".canvas-overlap-candidate-menu--ordinary")).toBeInTheDocument();
      const beforeInvalidation = useCadDocumentStore.getState();
      await act(async () => useCadUiStore.getState().setShowCanvasPoints(false));
      expect(view.container.querySelector(".canvas-overlap-candidate-menu--ordinary")).toBeNull();
      expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
      expect(useCadDocumentStore.getState().selectionPast).toBe(beforeInvalidation.selectionPast);
      expect(useCadDocumentStore.getState().selectionFuture).toBe(beforeInvalidation.selectionFuture);
      await act(async () => useCadUiStore.getState().setShowCanvasPoints(true));
      await click(73, 310, 95);
      const baseline = useCadUiStore.getState().selectionSubject;
      expect(baseline).toMatchObject({ kind: "generated", generatedElementId: curve.elementId });
      const history = useCadDocumentStore.getState();
      const historyBeforeOverlap = history.selectionPast.length;
      await click(70, 250, 35);
      await act(async () => fireEvent.keyDown(viewport, { key: "ArrowDown" }));
      expect(useCadUiStore.getState().selectionSubject).not.toEqual(baseline);
      await act(async () => fireEvent.keyDown(viewport, { key: "Escape" }));
      expect(view.container.querySelector(".canvas-overlap-candidate-menu--ordinary")).toBeNull();
      const restored = useCadUiStore.getState().selectionSubject;
      expect(restored).toEqual(baseline);
      if (restored.kind !== "generated" || baseline.kind !== "generated") throw Error("Missing generated baseline");
      expect(restored.frame).toBe(baseline.frame);
      expect(restored.visibilityToken).toBe(baseline.visibilityToken);
      expect(useCadDocumentStore.getState().selectionPast).toBe(history.selectionPast);
      expect(useCadDocumentStore.getState().selectionFuture).toBe(history.selectionFuture);
      await click(7, 250, 35);
      expect(useCadDocumentStore.getState().selectionPast).toHaveLength(historyBeforeOverlap);
      const overlap = view.container.querySelector(".canvas-overlap-candidate-menu--ordinary");
      expect(overlap?.querySelectorAll('[role="option"]')).toHaveLength(3);
      const beforeCycle = useCadUiStore.getState().selectionSubject;
      await act(async () => fireEvent.keyDown(viewport, { key: "ArrowDown" }));
      const nextChoice = useCadUiStore.getState().selectionSubject;
      expect(nextChoice).not.toEqual(beforeCycle);
      expect(overlapping.some(row => nextChoice.kind === "generated" && nextChoice.generatedElementId === row.elementId)).toBe(true);
      await act(async () => fireEvent.keyDown(viewport, { key: "Enter" }));
      expect(useCadDocumentStore.getState().selectionPast).toHaveLength(historyBeforeOverlap + 1);
      expect(view.container.querySelector(".canvas-overlap-candidate-menu--ordinary")).toBeNull();
      const selectionCount = useCadDocumentStore.getState().selectionPast.length;
      // Historical IDs are unregistered; this injects unsupported messages, not native commands.
      await send({ type: "canvasCommand", commandId: "deleteSelectedElement" });
      await send({ type: "canvasCommand", commandId: "duplicateSelectedElement" });
      expect(useCadDocumentStore.getState().selectionPast).toHaveLength(selectionCount);
      expect(useCadDocumentStore.getState().sourceText).toBe(source);
      expect(api.postMessage.mock.calls.some(([call]) => call.type === "canvasCommit")).toBe(false);

      await send({ type: "canvasCommand", commandId: "clearCanvasSelection" });
      expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
      // #2161: a modified click can select a generated occurrence, without an authored edit target.
      await act(async () => {
        fireEvent.pointerDown(viewport, { pointerId: 8, button: 0, buttons: 1, shiftKey: true, clientX: 310, clientY: 185 });
        fireEvent.pointerUp(viewport, { pointerId: 8, button: 0, buttons: 0, shiftKey: true, clientX: 310, clientY: 185 });
      });
      expect(useCadUiStore.getState().selectionSubject).toMatchObject({
        kind: "generated", generatedElementId: hit.elementId, ordinal: 1
      });
      expect(useCadUiStore.getState().selectedElementIds).toEqual([]);

      // Start in blank Canvas space; the window contains only the three Mark lines.
      await act(async () => {
        fireEvent.pointerDown(viewport, { pointerId: 9, button: 0, buttons: 1, clientX: 265, clientY: 155 });
        fireEvent.pointerMove(viewport, { pointerId: 9, buttons: 1, clientX: 355, clientY: 220 });
        fireEvent.pointerUp(viewport, { pointerId: 9, button: 0, buttons: 0, clientX: 355, clientY: 220 });
      });
      const rectangle = useCadUiStore.getState().selectionSubject;
      expect(rectangle.kind).toBe("canvas");
      if (rectangle.kind !== "canvas") throw Error("Missing rectangle selection");
      expect(rectangle.canvasMembers.map(member => member.kind === "generated"
        ? [member.generatedElementId, member.ordinal] : [member.elementId, null])).toEqual([
          [authoredGeometry.find(row => row.start.x === 10)!.elementId, 0],
          [hit.elementId, 1],
          [last.elementId, 2]
        ]);
      expect(useCadUiStore.getState().selectedElementIds).toEqual([]);

      await send({ type: "canvasCommand", commandId: "selectAllElements" });
      const all = useCadUiStore.getState().selectionSubject;
      expect(all.kind).toBe("canvas");
      if (all.kind !== "canvas") throw Error("Missing full Canvas selection");
      const generatedIds = new Set(payload.forGroupGeneratedRows?.map(row => row.generatedElementId));
      expect(generatedIds.size).toBe(12);
      const allGeneratedMembers = all.canvasMembers.flatMap(member => member.kind === "generated" ? [member.generatedElementId] : []);
      expect(allGeneratedMembers).toHaveLength(12);
      expect(new Set(allGeneratedMembers)).toEqual(generatedIds);
      expect(useCadUiStore.getState().selectedElementIds.some(id => generatedIds.has(id))).toBe(false);
      const historyBeforeUnregisteredCommand = useCadDocumentStore.getState().selectionPast;
      await send({ type: "canvasCommand", commandId: "deleteSelectedElement" });
      expect(useCadDocumentStore.getState().selectionPast).toBe(historyBeforeUnregisteredCommand);
      expect(useCadDocumentStore.getState().sourceText).toBe(source);
      expect(api.postMessage.mock.calls.some(([call]) => call.type === "canvasCommit")).toBe(false);
      await click(10, 340, 185);
      expect(useCadUiStore.getState().selectionSubject).toMatchObject({ kind: "generated", generatedElementId: last.elementId });
      expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
      await act(async () => fireEvent.keyDown(viewport, { key: "Escape" }));
      expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
      await click(11, 340, 185);
      expect(useCadUiStore.getState().selectionSubject.kind).toBe("generated");

      const movedSource = source.replace("(i, 0)", "(i + 3, 0)").replace("(i, 10)", "(i + 3, 10)");
      await send({ type: "commitText", sourceText: movedSource, documentVersion: 2, reason: "edit", hostDocumentUri: rootUri });
      expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
      await send({ type: "rustEvaluationResponse", id: request.id, payload });
      expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
      const freshRequest = await waitFor(() => {
        const message = api.postMessage.mock.calls.map(([call]) => call).findLast(call =>
          call.type === "rustEvaluationRequest" && call.id !== request.id &&
          (call.input as EvaluateDocumentInput).elements.some(e => e.name === "Mark"));
        if (message?.type !== "rustEvaluationRequest") throw Error("missing moved Rust fixture request");
        return message;
      });
      const freshPayload = await rust.evaluateInput(freshRequest.input as EvaluateDocumentInput);
      const movedLast = freshPayload.computedGeometry.find(row =>
        row.kind === "line" && row.start.x === 33 && row.start.y === 0 && row.end.y === 10);
      expect(movedLast).toBeDefined();
      await send({ type: "rustEvaluationResponse", id: freshRequest.id, payload: freshPayload });
      await waitFor(() => expect(useCadUiStore.getState().generatedCanvasSelectionEligibility?.get(movedLast!.elementId)?.ordinal).toBe(2));
      expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
      // Retired local history commands cannot restore a stale occurrence.
      await send({ type: "canvasCommand", commandId: "undo" });
      expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
      expect(useCadDocumentStore.getState().sourceText).toBe(movedSource);
    } finally {
      view.unmount();
      restore();
    }
  });

  it.each(["nested", "imported"] as const)("#1797 selects real %s occurrences by physical position", async (fixture) => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const restore = await installActualCanvasPipeline();
    const nested = fixture === "nested";
    const source = (nested ? [
      "nui 1", "for i in range(min: 0, max: 1, step: 1) {",
      "  for j in range(min: 0, max: 1, step: 1) {",
      "    point P = coordinate(x: i * 10 + j, y: 5)", "  }", "}",
      "line First = segment(start: P[0], end: (0, 0))",
      "line Last = segment(start: P[3], end: (0, 0))"
    ] : [
      "nui 1", 'import "./library.nui" as lib', "instance A = lib::Panel(y: 40)", "instance B = lib::Panel(y: 70)",
      "for i in range(min: 10, max: 30, step: 10) {",
      "  line Mark = segment(start: (i, 0), end: (i, 10))", "}"
    ]).join("\n");
    const librarySource = [
      "nui 1", "export module Panel(y: number) {",
      // The Module graph rejects its scalar range binder in segment
      // coordinates. Use legal carry to place the same three occurrences.
      "  for i in range(min: 0, max: 2, step: 1) carry xpos: number = 10 {",
      "    line PrivateMark = segment(start: (xpos, y), end: (xpos, y + 10))",
      "    next xpos = xpos + 10", "  }", "}"
    ].join("\n");
    const rootUri = "file:///tmp/issue-1797-" + fixture + "/root.nui";
    const api = { postMessage: vi.fn<(message: VscodeToExtensionMessage) => void>() };
    setVscodeWebviewApi(api);
    const send = async (data: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data })));
    };
    const view = render(<VSCodeApp api={api} />);
    const expectedOwnerByY = new Map<number, {
      kind: "ordinary" | "moduleBody";
      id: string;
      statementIndex: number;
      documentId: string;
      callerId?: string;
    }>();
    let proveOwner: ((templateId: string) => ReturnType<typeof sourceOwnerForRuntimeElementId>) | undefined;
    try {
      await send({ type: "replaceTextDocument", sourceText: source, documentVersion: 1, hostDocumentUri: rootUri });
      if (!nested) {
        const publication = await issue1751GraphPublicationFor({
          rootUri, sourceText: source, librarySource, documentVersion: 1,
          sourceRevision: useCadDocumentStore.getState().sourceRevision, graphRevision: 1,
          onCompiled: (graph, compiled) => {
            const { statementMap } = compiled;
            if (!statementMap) throw Error("missing exact Host statement map");
            const exact = { ...compiled, statementMap };
            proveOwner = templateId => sourceOwnerForRuntimeElementId(exact, templateId);
            const definedIn = (uri: string, name: string, sourceSpelling: string) => {
              const node = graph.nodes.get(documentIdFromHost(uri));
              if (!node) throw Error("missing authored node " + uri);
              const { parsed, statementIdByStatementIndex } = node.artifact;
              const matches = parsed.statements.flatMap((statement, statementIndex) =>
                statement.name === name && node.artifact.source.normalizedSource.slice(
                  statement.documentRange.from, statement.documentRange.to
                ).trimStart().startsWith(sourceSpelling) ? [statementIndex] : []);
              expect(matches).toHaveLength(1);
              const statementIndex = matches[0]!;
              const id = statementIdByStatementIndex.get(statementIndex);
              if (!id) throw Error("missing authored identity " + name);
              return { id, statementIndex, documentId: uri };
            };
            const libraryUri = rootUri.replace(/root\.nui$/, "library.nui");
            const privateMark = definedIn(libraryUri, "PrivateMark", "line PrivateMark");
            expectedOwnerByY.set(5, { ...definedIn(rootUri, "Mark", "line Mark"), kind: "ordinary" });
            expectedOwnerByY.set(45, {
              ...privateMark, kind: "moduleBody",
              callerId: definedIn(rootUri, "A", "instance A").id
            });
            expectedOwnerByY.set(75, {
              ...privateMark, kind: "moduleBody",
              callerId: definedIn(rootUri, "B", "instance B").id
            });
            expect(expectedOwnerByY.get(45)?.callerId).not.toBe(expectedOwnerByY.get(75)?.callerId);
          }
        });
        expect(publication.canvasRuntime?.graphRevision).toBe(1);
        await send(publication);
      }
      const request = await waitFor(() => {
        const message = api.postMessage.mock.calls.map(([call]) => call).findLast(call =>
          call.type === "rustEvaluationRequest" && (call.input as EvaluateDocumentInput).elements.some(e =>
            nested ? e.name === "P" : e.name.includes("PrivateMark")));
        if (message?.type !== "rustEvaluationRequest") throw Error("missing exact generated Rust input");
        return message;
      });
      const payload = await rust.evaluateInput(request.input as EvaluateDocumentInput);
      expect(payload.errors).toEqual([]);
      expect(payload.forGroupGeneratedRows).toHaveLength(nested ? 4 : 9);
      await send({ type: "rustEvaluationResponse", id: request.id, payload });
      await waitFor(() => expect(canvas.productionFrames.some(frame => frame.hostRootDocumentId === rootUri &&
        frame.documentVersion === 1 && frame.isCurrentDraw && (nested || frame.elementNames.some(name => name.includes("PrivateMark"))))).toBe(true));
      const viewport = view.container.querySelector<HTMLDivElement>("[data-canvas-viewport='true']")!;
      Object.assign(viewport, { setPointerCapture: vi.fn(), hasPointerCapture: () => false, releasePointerCapture: vi.fn() });
      const transform = { zoom: nested ? 20 : 2, panX: 0, panY: 0 };
      await act(async () => useCadUiStore.getState().setCanvasViewport(transform));
      const clicks = nested
        ? [0, 1, 10, 11].map((x, ordinal) => ({ x, y: 5, ordinal, path: [Math.floor(ordinal / 2), ordinal % 2] }))
        : [5, 45, 75].flatMap(y => [10, 20, 30].map((x, ordinal) => ({ x, y, ordinal, path: [ordinal] })));
      const selectedTemplateIds = new Set<string>();
      for (const [index, { x, y, ordinal, path }] of clicks.entries()) {
        const geometry = payload.computedGeometry.filter(row => nested
          ? row.kind === "point" && row.x === x && row.y === y
          : row.kind === "line" && row.start.x === x && row.end.x === x &&
            row.start.y === y - 5 && row.end.y === y + 5);
        expect(geometry).toHaveLength(1);
        const id = geometry[0]!.elementId;
        const row = payload.forGroupGeneratedRows!.find(row => row.generatedElementId === id)!;
        const screen = worldToScreen({ x, y }, { width: 500, height: 400 }, transform);
        await act(async () => {
          fireEvent.pointerDown(viewport, { pointerId: index + 2, button: 0, buttons: 1, clientX: screen.x, clientY: screen.y });
          fireEvent.pointerUp(viewport, { pointerId: index + 2, button: 0, buttons: 0, clientX: screen.x, clientY: screen.y });
        });
        const state = useCadUiStore.getState();
        expect(state.selectedElementIds).toEqual([]);
        expect(state.selectionSubject).toMatchObject({
          kind: "generated", generatedElementId: id, templateElementId: row.templateElementId, ordinal,
          occurrencePath: path.map(iterationIndex => expect.objectContaining({ iterationIndex }))
        });
        const selected = state.selectionSubject;
        if (selected.kind !== "generated") throw Error("generated subject not selected");
        if (!nested) {
          const expected = expectedOwnerByY.get(y);
          if (!expected || !proveOwner) throw Error("missing independent authored oracle");
          const owner = proveOwner(selected.templateElementId);
          expect(owner).toMatchObject({
            kind: expected.kind, sourceStatementId: expected.id, sourceStatementIndex: expected.statementIndex
          });
          if (expected.kind === "ordinary") {
            expect(expected.documentId).toBe(rootUri);
            expect(owner?.origin).toBeUndefined();
          } else {
            expect(owner).toMatchObject({
              sourceDocumentId: expected.documentId,
              sourceIdentity: { documentId: expected.documentId, localIdentity: expected.id },
              origin: { instancePath: [expected.callerId], sourceDocumentId: expected.documentId }
            });
          }
        }
        selectedTemplateIds.add(selected.templateElementId);
        if (view.container.querySelector(".canvas-overlap-candidate-menu")) {
          await act(async () => fireEvent.keyDown(viewport, { key: "Enter" }));
        }
      }
      expect(selectedTemplateIds.size).toBe(nested ? 1 : 3);
      const kept = useCadUiStore.getState().selectionSubject;
      await act(async () => useCadUiStore.getState().setCanvasViewport({ ...transform, panX: 10 }));
      expect(useCadUiStore.getState().selectionSubject).toBe(kept);
      if (nested) {
        await act(async () => useCadUiStore.getState().setShowCanvasPoints(false));
        expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
        const historyBeforeShow = useCadDocumentStore.getState().selectionPast.length;
        await act(async () => useCadUiStore.getState().setShowCanvasPoints(true));
        expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
        await send({ type: "canvasCommand", commandId: "undo" });
        expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
        expect(useCadDocumentStore.getState().selectionPast).toHaveLength(historyBeforeShow);
        await send({ type: "canvasCommand", commandId: "redo" });
        expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
        expect(useCadDocumentStore.getState().selectionPast).toHaveLength(historyBeforeShow);
        expect(api.postMessage.mock.calls.some(([call]) => call.type === "canvasHistoryRequest")).toBe(false);
      } else {
        await send({ type: "multiDocumentGraphPublication", status: "building", documentVersion: 1, hostDocumentUri: rootUri, graph: null });
        expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
        await send({ type: "rustEvaluationResponse", id: request.id, payload });
        expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
      }
      expect(useCadDocumentStore.getState().sourceText).toBe(source);
      expect(api.postMessage.mock.calls.some(([call]) => call.type === "canvasCommit")).toBe(false);
    } finally {
      view.unmount();
      restore();
    }
  });

  it("#2109 publishes only the current standalone Rust for-frame diagnostics", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const restore = await installActualCanvasPipeline(() => {});
    const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "rustEvaluationRequest") requests.push({ id: message.id, input: message.input });
    }) };
    setVscodeWebviewApi(api);
    const send = async (data: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data })));
    };
    const rootUri = "file:///tmp/issue-2109/root.nui";
    const point = "point P = coordinate(x: v, y: 0)";
    const cases = [
      { expression: "i + 12", xs: [12, 13], failed: [] },
      { expression: "1 / i", xs: [1], failed: [0] },
      { expression: "1 / (i - i)", xs: [], failed: [0, 1] },
      { expression: "i + 20", xs: [20, 21], failed: [] }
    ];
    const view = render(<VSCodeApp api={api} />);
    try {
      for (const [index, cell] of cases.entries()) {
        const documentVersion = index + 1;
        const sourceText = ["nui 1",
          "for i in range(min: 0, max: 1, step: 1) {",
          "  const v: number = " + cell.expression, "  " + point, "}"].join("\n");
        const requestStart = requests.length;
        await send({ type: index === 0 ? "replaceTextDocument" : "commitText", sourceText,
          reason: "edit", documentVersion, hostDocumentUri: rootUri });
        await waitFor(() => expect(requests.slice(requestStart).some(request =>
          request.input.scalarProgram?.statements.some(statement => statement.scopeId.startsWith("for:"))
        )).toBe(true));
        const request = requests.slice(requestStart).find(request => request.input.scalarProgram?.statements.some(
          statement => statement.scopeId.startsWith("for:")))!;
        expect(request.input.bindingVersions).toBeUndefined();
        const payload = await rust.evaluateInput(request.input);
        const rows = payload.forGroupGeneratedRows ?? [];
        expect(rows.map(row => row.occurrencePath.map(step => step.iterationIndex))).toEqual([[0], [1]]);
        const failedRows = cell.failed.map(iteration => rows[iteration]!);
        expect(payload.errors?.map(error => error.elementId) ?? []).toEqual(failedRows.map(row => row.generatedElementId));
        await send({ type: "rustEvaluationResponse", id: request.id, payload });
        const from = sourceText.indexOf(point);
        await waitFor(() => {
          const evaluation = drawingSurface.props?.evaluation;
          expect(evaluation).toBeDefined();
          const visiblePoints = [...evaluation!.computedGeometry.values()].filter(
            geometry => geometry.kind === "point" && evaluation!.effectiveVisibleElementIds?.has(geometry.elementId));
          expect(visiblePoints.map(geometry => geometry.kind === "point" ? [geometry.x, geometry.y] : null))
            .toEqual(cell.xs.map(x => [x, 0]));
          const publication = api.postMessage.mock.calls.map(([message]) => message).findLast(message =>
            message.type === "runtimeDiagnosticsPublication" && message.documentVersion === documentVersion);
          if (publication?.type !== "runtimeDiagnosticsPublication" || !publication.diagnostics) {
            throw new Error("Expected current standalone diagnostics");
          }
          expect(publication.diagnostics).toEqual(failedRows.map(row => expect.objectContaining({
            origin: "runtime", elementId: row.generatedElementId, statementIndex: 3, exactSpanOnly: true,
            message: expect.stringContaining("0での除算"),
            navigationTarget: { kind: "element", elementId: row.templateElementId },
            physicalSpan: expect.objectContaining({ segments: [{ from, to: from + point.length }] })
          })));
          for (const diagnostic of publication.diagnostics) {
            expect(diagnostic.sourceRevision).toBe(diagnostic.physicalSpan?.sourceRevision);
          }
        });
      }
    } finally {
      view.unmount();
      restore();
    }
  });

  it("#1952 fits normal Rust-generated geometry without changing ordinary selection", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const drawnSegments: Array<[number, number, number, number]> = [];
    let pathStart: [number, number] | undefined;
    const restore = await installActualCanvasPipeline((key, args) => {
      if (key === "clearRect") drawnSegments.length = 0;
      if (key === "beginPath") pathStart = undefined;
      if (key === "moveTo") pathStart = [Number(args[0]), Number(args[1])];
      if (key === "lineTo" && pathStart) {
        const end: [number, number] = [Number(args[0]), Number(args[1])];
        drawnSegments.push([...pathStart, ...end]);
        pathStart = end;
      }
    });
    const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "rustEvaluationRequest") requests.push({ id: message.id, input: message.input });
    }) };
    setVscodeWebviewApi(api);
    const send = async (data: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data })));
    };
    const f1 = [
      "nui 1", "for i in range(min: 10, max: 30, step: 10) {",
      "  line Mark = segment(start: (i, 0), end: (i, 10))", "}"
    ].join("\n");
    const rootOnly = ["nui 1", ...[10, 20, 30].map(x => `line Root${x} = segment(start: (${x}, 0), end: (${x}, 10))`)].join("\n");
    const f2 = [
      "nui 1", "layer draft", "layer finished", "namespace G {",
      "  for outer in range(min: 0, max: 1, step: 1) {",
      "    line Base in draft = segment(start: (10,10), end: (110,10))",
      "    point Cut = coordinate(x: 50, y: 10)",
      "    for inner in range(min: 0, max: 1, step: 1) {",
      "      point Bound = coordinate(x: 70, y: 10 + 10*inner)",
      "      extract E in finished(source: Base, parts: [lower: start..Cut, upper in draft: Bound..end])",
      "      move E::lower(from: (0,0), to: (0,50*outer + 20*inner))",
      "    }", "  }", "}", "group GPrint = G::*", "layout Layout {", "  place GPrint(at: (0,0))", "}",
      "svg FinishedSVG(layout: Layout, layers: [finished])",
      "svg DraftSVG(layout: Layout, layers: [draft])"
    ].join("\n");
    const single = [
      "nui 1", "layer draft", "layer finished", "namespace G {",
      "  line Base in draft = segment(start: (10,10), end: (110,10))",
      "  point Cut = coordinate(x: 50, y: 10)",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    point Bound = coordinate(x: 70, y: 10 + 10*i)",
      "    extract E in finished(source: Base, parts: [lower: start..Cut, upper in draft: Bound..end])",
      "    move E::lower(from: (0,0), to: (0,20*i))",
      "  }", "}", "group GPrint = G::*", "layout Layout {", "  place GPrint(at: (0,0))", "}",
      "svg FinishedSVG(layout: Layout, layers: [finished])",
      "svg DraftSVG(layout: Layout, layers: [draft])"
    ].join("\n");
    const displaced = { zoom: 1, panX: 100, panY: -50 };
    // At zoom 1, screen center (250, 200) plus pan (100, -50) maps world
    // (x, y) to (350 + x, 150 - y). The draw oracle does not use the renderer's transform.
    const verticalStrokes = [360, 370, 380].map(x => [x, 150, x, 140]);
    const lowerStrokes = [140, 120, 90, 70].map(y => [360, y, 400, y]);
    const baseStroke = [360, 140, 460, 140];
    const upperStroke = [420, 140, 460, 140];
    const ordered = (strokes: number[][]) => [...strokes].sort((a, b) =>
      a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]! || a[3]! - b[3]!);
    const expectViewport = (viewport: typeof displaced, expected: typeof displaced, label: string) => {
      expect.soft(viewport.zoom, label).toBeCloseTo(expected.zoom, 8);
      expect.soft(viewport.panX, label).toBeCloseTo(expected.panX, 8);
      expect.soft(viewport.panY, label).toBeCloseTo(expected.panY, 8);
    };
    const singleFit = { zoom: 4.36, panX: -261.6, panY: 87.2 };
    const cases = [
      { name: "F1", source: f1, probe: "Mark", count: 3, expected: { zoom: 21.8, panX: -436, panY: 109 } },
      { name: "root only", source: rootOnly, probe: "Root10", count: 3, expected: { zoom: 21.8, panX: -436, panY: 109 } },
      { name: "mixed", source: f1 + "\nline Control = segment(start: (200,0), end: (200,10))", probe: "Control", count: 4, expected: { zoom: 436 / 190, panX: -105 * 436 / 190, panY: 5 * 436 / 190 } },
      { name: "generated hidden", source: f1.replace("nui 1","nui 1\nlayer HiddenLayer").replace("line Mark =", "line Mark in HiddenLayer ="), probe: "Mark", count: 0, expected: displaced },
      { name: "F2 error", source: f2, probe: "Base", count: 4, expected: { zoom: 4.8, panX: -144, panY: 216 }, finished: true, errors: 2 },
      { name: "F2 repaired", source: f2.replace("10 + 10*inner", "10"), probe: "Base", count: 4, expected: { zoom: 4.8, panX: -144, panY: 216 }, finished: true, errors: 0, edit: true },
      { name: "F2 reintroduced error", source: f2, probe: "Base", count: 4, expected: { zoom: 4.8, panX: -144, panY: 216 }, finished: true, errors: 2, edit: true },
      { name: "F2 recovered again", source: f2.replace("10 + 10*inner", "10"), probe: "Base", count: 4, expected: { zoom: 4.8, panX: -144, panY: 216 }, finished: true, errors: 0, edit: true },
      { name: "D1 single-for error", source: single, probe: "Base", count: 2, expected: singleFit, errors: 1, single: true },
      { name: "D3 single-for repaired", source: single.replace("10 + 10*i", "10"), probe: "Base", count: 2, expected: singleFit, errors: 0, single: true, edit: true }
    ];
    const rootUri = "file:///tmp/issue-1952/root.nui";
    const view = render(<VSCodeApp api={api} />);
    try {
      let nextVersion = 0;
      for (const fixture of cases) {
        const version = ++nextVersion;
        act(()=>useCadUiStore.setState({canvasLayerViewOverrides:new Map()}));
        const requestStart = requests.length;
        const frameStart = canvas.productionFrames.length;
        await send({
          type: fixture.edit ? "commitText" : "replaceTextDocument",
          sourceText: fixture.source, reason: "edit", documentVersion: version, hostDocumentUri: rootUri
        });
        const matching = () => requests.slice(requestStart).find(request =>
          request.input.elements.some(element => element.name === fixture.probe));
        await waitFor(() => expect(matching(), fixture.name).toBeDefined());
        const request = matching()!;
        const payload = await rust.evaluateInput(request.input);
        await send({ type: "rustEvaluationResponse", id: request.id, payload });
        await waitFor(() => expect(canvas.productionFrames.slice(frameStart).some(frame =>
          frame.documentVersion === version && frame.hostRootDocumentId === rootUri && frame.isCurrentDraw && !frame.isProjectedDraw
        ), fixture.name).toBe(true));
        if (fixture.name==="generated hidden") {
          const hidden=drawingSurface.props!.hostAdapter.canvasLayerPresentation!.layers.find(row=>row.name==="HiddenLayer")!;
          act(()=>useCadUiStore.setState({canvasLayerViewOverrides:new Map([[hidden.id,{rowId:hidden.id,sourceVisible:true,visible:false}]])}));
          await waitFor(()=>expect(drawingSurface.props!.hostAdapter.canvasLayerPresentation!.hiddenLayerIds.has(hidden.id)).toBe(true));
        }
        if (fixture.finished || fixture.single) {
          const layers = drawingSurface.props!.hostAdapter.canvasLayerPresentation!.layers;
          const draft = layers.find(layer => layer.name === "draft");
          if (!draft) throw new Error("F2 missing draft layer");
          act(() => {
            useCadUiStore.getState().setShowCanvasPoints(false);
            useCadUiStore.getState().setCanvasViewport(displaced);
          });
          const fullDrawn = drawnSegments.filter(([x,y,xx,yy]) =>
            y === yy && Math.abs(x - xx) <= 100 && x >= 360 && xx <= 460);
          const fullEvaluation = drawingSurface.props!.evaluation;
          const expectedOwnerPaths = fixture.single ? [[0], [1]] : [[0, 0], [0, 1], [1, 0], [1, 1]];
          const failed = fixture.errors ?? 0;
          const upper = (fullEvaluation.forGroupGeneratedRows ?? []).filter(row => row.elementName.endsWith(" upper"));
          const failedIds = new Set(fullEvaluation.errors.map(error => error.elementId));
          const upperEvidence = upper.map(row => ({
            id: row.generatedElementId,
            template: row.templateElementId,
            path: row.occurrencePath.map(step => step.iterationIndex),
            computed: fullEvaluation.computedGeometry.has(row.generatedElementId),
            failed: failedIds.has(row.generatedElementId)
          })).sort((left, right) => left.path.join(".").localeCompare(right.path.join(".")));
          expect(upperEvidence.map(({ path, computed, failed: isFailed }) => [path, computed, isFailed]), fixture.name)
            .toEqual(expectedOwnerPaths.map(path => {
              const offSource = failed > 0 && path.at(-1) === 1;
              return [path, !offSource, offSource];
            }));
          expect(failedIds.size, fixture.name).toBe(failed);
          const runtimePublication = () => api.postMessage.mock.calls.map(([message]) => message).findLast(message =>
            message.type === "runtimeDiagnosticsPublication" && message.documentVersion === version);
          const boundFrom = fixture.source.indexOf("Bound..end");
          expect(boundFrom).toBeGreaterThan(0);
          const boundSegment = { from: boundFrom, to: boundFrom + "Bound".length };
          await waitFor(() => {
            const publication = runtimePublication();
            expect(publication?.type, fixture.name).toBe("runtimeDiagnosticsPublication");
            if (publication?.type !== "runtimeDiagnosticsPublication" || !publication.diagnostics) {
              throw new Error("Expected a current standalone Source publication");
            }
            expect(publication.diagnostics, fixture.name).toEqual(Array.from({ length: failed }, () =>
              expect.objectContaining({
                severity: "error",
                origin: "runtime",
                message: "Extract interval failed: off-source.",
                physicalSpan: expect.objectContaining({ segments: [boundSegment] })
              })));
          });
          const expectedBase = fixture.single ? [baseStroke] : [baseStroke, baseStroke];
          const expectedLower = fixture.single ? lowerStrokes.slice(0, 2) : lowerStrokes;
          const expectedFullStrokes = [...expectedBase, ...expectedLower,
            ...Array.from({ length: expectedOwnerPaths.length - failed }, () => upperStroke)];
          // Failed upper occurrences share a stroke with valid ones when repaired.
          // Compare the full stroke multiset, not a set or only the outer bounds:
          // counting a retained upper as current would add a duplicate stroke.
          expect(ordered(fullDrawn), fixture.name).toEqual(ordered(expectedFullStrokes));
          if (fixture.finished) {
            const before = useCadUiStore.getState().canvasViewport;
            await send({ type: "canvasCommand", commandId: "fitDrawing" });
            const after = useCadUiStore.getState().canvasViewport;
            const expected = { zoom: 4.36, panX: -261.6, panY: 196.2 };
            expectViewport(after, expected, fixture.name + " all layers");
            console.info("#1952 all layers", fixture.name, JSON.stringify({
              before, after, expected, upperEvidence, strokes: fullDrawn, diagnostics: runtimePublication()
            }));
          } else {
            console.info("#1952 all layers", fixture.name, JSON.stringify({
              upperEvidence, strokes: fullDrawn, diagnostics: runtimePublication()
            }));
          }
          if (fixture.finished) {
            act(()=>useCadUiStore.setState({canvasLayerViewOverrides:new Map([[draft.id,{rowId:draft.id,sourceVisible:true,visible:false}]])}));
            await waitFor(()=>expect(drawingSurface.props!.hostAdapter.canvasLayerPresentation!.hiddenLayerIds.has(draft.id)).toBe(true));

          }
        }
        const requestsBeforeFit = requests.length;
        const selectionBeforeFit = useCadUiStore.getState().selectedElementIds;
        act(() => useCadUiStore.getState().setCanvasViewport(displaced));
        const { hostAdapter, evaluation } = drawingSurface.props!;
        const input = {
          elements: hostAdapter.elements, evaluation,

          canvasLayerPresentation: hostAdapter.canvasLayerPresentation
        };
        const visible = effectiveCanvasVisibleElementIds(input);
        const selection = canvasPresentationEligibleElementIds({ ...input, showCanvasPoints: useCadUiStore.getState().showCanvasPoints });
        const generatedVisible = (evaluation.forGroupGeneratedRows ?? []).filter(row => visible.has(row.generatedElementId));
        const before = useCadUiStore.getState().canvasViewport;
        const drawn = [...drawnSegments];
        await send({ type: "canvasCommand", commandId: "fitDrawing" });
        const after = useCadUiStore.getState().canvasViewport;
        expect(requests).toHaveLength(requestsBeforeFit);
        expect(useCadUiStore.getState().selectedElementIds).toEqual(selectionBeforeFit);
        console.info("#1952", fixture.name, JSON.stringify({
          version, request: request.id, rect: { width: 500, height: 400 }, before, after, expected: fixture.expected,
          revision: [canvas.productionFrames.at(-1)?.hostRootDocumentId, canvas.productionFrames.at(-1)?.hostDocumentEpoch,
            canvas.productionFrames.at(-1)?.documentVersion, canvas.productionFrames.at(-1)?.isCurrentDraw,
            canvas.productionFrames.at(-1)?.isProjectedDraw, useCadDocumentStore.getState().compiledDocumentRevision],
          visible: [...visible],
          enabled: [...(evaluation.effectiveEnabledElementIds ?? [])],
          evaluated: [...(evaluation.evaluatedElementIds ?? [])],
          generated: generatedVisible.map(row => [
            row.generatedElementId, row.templateElementId, row.occurrencePath.map(step => step.iterationIndex), row.elementType, row.elementName,
            hostAdapter.elements.find(element => element.id === row.templateElementId)?.type,
            evaluation.evaluatedElementIds?.has(row.generatedElementId),
            evaluation.effectiveEnabledElementIds?.has(row.generatedElementId),
            evaluation.conditionInactiveElementIds?.has(row.generatedElementId),
            evaluation.computedGeometry.get(row.generatedElementId)?.kind
          ]),
          selection: [...selection], bounds: visibleCanvasDrawingBounds(input),
          narrowedBounds: visibleCanvasDrawingBounds({ ...input, evaluation: { ...evaluation, effectiveVisibleElementIds: selection } }),
          primitives: canvas.productionFrames.at(-1)?.drawablePrimitiveCount,
          errors: evaluation.errors.map(error => [error.elementName, error.message]),
          lines: drawn.filter(([x, y, xx, yy]) => (x === xx ? Math.abs(y - yy) < 50 : y === yy && Math.abs(x - xx) < 120))
        }));
        expect(generatedVisible.every(row => !selection.has(row.generatedElementId))).toBe(true);
        const expectedStrokes = fixture.single ? drawn : fixture.finished ? lowerStrokes : fixture.name === "mixed"
          ? [...verticalStrokes, [550, 150, 550, 140]]
          : fixture.count ? verticalStrokes : [];
        if (!fixture.single) expect(drawn.filter(([x, y, xx, yy]) => (x === xx ? Math.abs(y - yy) < 50 : y === yy && Math.abs(x - xx) < 120))
          .sort((a, b) => a[0] - b[0] || a[1] - b[1]), fixture.name)
          .toEqual([...expectedStrokes].sort((a, b) => a[0] - b[0] || a[1] - b[1]));
        expect(evaluation.errors, fixture.name).toHaveLength(fixture.errors ?? 0);
        if (fixture.finished) {
          expect(generatedVisible.filter(row => row.elementType === "materializedPath"), fixture.name).toHaveLength(4);
          expect(evaluation.errors.every(error => error.elementName.endsWith(" upper")), fixture.name).toBe(true);
        } else if (!fixture.single) {
          expect(canvas.productionFrames.at(-1)?.drawablePrimitiveCount, fixture.name).toBe(fixture.count);
        }
        expectViewport(after, fixture.expected, fixture.name);
      }
    } finally {
      view.unmount();
      restore();
    }
  }, 30000);

  it("#1829 A1 draws only the held Rust evaluation of the newly delivered Host Source", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;
    canvas.productionFrames = [];
    canvas.hitTestKinds = [];
    const restoreCanvas = await installActualCanvasPipeline();
    const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
    const source = [
      "nui 1",
      "line Authored = segment(start: (37.25, -19.5), end: (67.25, -19.5))"
    ].join("\n");
    const rootUri = "file:///tmp/issue-1829-a1/root.nui";
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "rustEvaluationRequest") requests.push({ id: message.id, input: message.input });
    }) };
    setVscodeWebviewApi(api);
    let view: ReturnType<typeof render> | null = null;
    const send = async (message: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: message })));
    };
    const respond = async (request: (typeof requests)[number]) => {
      const payload = await rust.evaluateInput(request.input);
      await send({ type: "rustEvaluationResponse", id: request.id, payload });
    };

    try {
      view = render(<VSCodeApp api={api} />);
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)); });
      for (const request of [...requests]) await respond(request);
      requests.length = 0;
      const preSourceFrameCount = canvas.productionFrames.length;
      await send({
        type: "replaceTextDocument", sourceText: source, documentVersion: 1, hostDocumentUri: rootUri
      });
      await waitFor(() => expect(requests.some(request => request.input.elements.map(element => element.name)
        .includes("Authored"))).toBe(true));
      const currentRequest = requests.find(request => request.input.elements.map(element => element.name)
        .includes("Authored"));
      if (!currentRequest) throw new Error("Authored Host Source did not reach the actual Rust transport");
      await waitFor(() => expect(canvas.productionFrames.length).toBeGreaterThan(preSourceFrameCount));
      const framesBeforeRelease = [...canvas.productionFrames.slice(preSourceFrameCount)];
      contextMenuAtWorldPoint(view, { x: 52.25, y: -19.5 });
      const preReleaseHitTest = canvas.hitTestKinds.at(-1);

      await respond(currentRequest);
      await waitFor(() => expect(canvas.productionFrames.slice(preSourceFrameCount).some(frame =>
        frame.drawablePrimitiveCount > 0)).toBe(true));
      contextMenuAtWorldPoint(view, { x: 52.25, y: -19.5 });
      const sourceFrames = canvas.productionFrames.slice(preSourceFrameCount);
      const drawableFrames = sourceFrames.filter(frame => frame.drawablePrimitiveCount > 0);
      const expectedGeometry = [{
        name: "Authored",
        kind: "line",
        start: { x: 37.25, y: -19.5 },
        end: { x: 67.25, y: -19.5 },
        length: 30
      }];
      process.stdout.write(
        `[nuinuicad] Issue #1829 A1: pre-Source Rust requests=0, held request names=` +
        `${currentRequest.input.elements.map(element => element.name).join(",")}, ` +
        `pre-release drawable frames=${framesBeforeRelease.filter(frame => frame.drawablePrimitiveCount > 0).length}, ` +
        `first nonempty=${JSON.stringify(drawableFrames[0] ?? null)}, ` +
        `hit-test=${canvas.hitTestKinds.join(",")}\n`
      );

      expect(framesBeforeRelease.length).toBeGreaterThan(0);
      expect(framesBeforeRelease.every(frame => frame.drawablePrimitiveCount === 0 && frame.elementNames.length === 0 &&
        frame.geometry.length === 0)).toBe(true);
      expect(preReleaseHitTest).toBe("blank");
      expect(currentRequest.input.elements.map(element => element.name)).toEqual(["Authored"]);
      expect(drawableFrames[0]).toMatchObject({
        drawablePrimitiveCount: 1,
        isCurrentDraw: true,
        isProjectedDraw: false,
        elementNames: ["Authored"],
        geometry: expectedGeometry,
        documentVersion: 1,
        hostRootDocumentId: rootUri
      });
      expect(drawableFrames.every(frame => frame.elementNames.length === 1 && frame.elementNames[0] === "Authored" &&
        JSON.stringify(frame.geometry) === JSON.stringify(expectedGeometry))).toBe(true);
      expect(canvas.hitTestKinds.at(-1)).toBe("element");
      const authored = drawingSurface.props?.hostAdapter.elements.find(element => element.name === "Authored");
      expect(authored).toBeDefined();
      act(() => { drawingSurface.props?.hostAdapter.selectElement(authored!.id, "replace", false); });
      expect(useCadUiStore.getState().selectedElementIds).toContain(authored!.id);
    } finally {
      view?.unmount();
      restoreCanvas();
    }
  }, 30000);

  it("#1829 A3 rejects obsolete geometry across document replacement and reopening, and clears on empty replacement", async () => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.evaluation = null;
    canvas.productionFrames = [];
    canvas.hitTestKinds = [];
    const restoreCanvas = await installActualCanvasPipeline();
    const requests: Array<{ id: number; input: EvaluateDocumentInput }> = [];
    const uriA = "file:///tmp/issue-1829-document-a/root.nui";
    const uriB = "file:///tmp/issue-1829-document-b/root.nui";
    const sourceFor = (name: string, x: number, y: number) => [
      "nui 1",
      `line ${name} = segment(start: (${x}, ${y}), end: (${x + 24}, ${y}))`
    ].join("\n");
    const sourceA = sourceFor("DocumentA", 101, -31);
    const sourceB = sourceFor("DocumentB", 211, -41);
    const sourceReopened = sourceFor("Reopened", 321, -51);
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "rustEvaluationRequest") requests.push({ id: message.id, input: message.input });
    }) };
    setVscodeWebviewApi(api);
    let view: ReturnType<typeof render> | null = null;
    const send = async (message: unknown) => {
      await act(async () => window.dispatchEvent(new MessageEvent("message", { data: message })));
    };
    const requestFor = async (name: string, fromIndex = 0) => {
      await waitFor(() => expect(requests.slice(fromIndex).some(request =>
        request.input.elements.some(element => element.name === name))).toBe(true));
      return requests.slice(fromIndex).find(request => request.input.elements.some(element => element.name === name))!;
    };
    const respond = async (request: (typeof requests)[number]) => {
      const payload = await rust.evaluateInput(request.input);
      await send({ type: "rustEvaluationResponse", id: request.id, payload });
    };
    const waitForCanvasVersion = async (documentVersion: number) => {
      await waitFor(() => expect(canvas.productionFrames.some(frame => frame.documentVersion === documentVersion))
        .toBe(true));
    };

    try {
      view = render(<VSCodeApp api={api} />);
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)); });
      for (const request of [...requests]) await respond(request);
      requests.length = 0;
      canvas.productionFrames = [];

      await send({ type: "replaceTextDocument", sourceText: sourceA, documentVersion: 1, hostDocumentUri: uriA });
      const requestA = await requestFor("DocumentA");
      const replacementFrameStart = canvas.productionFrames.length;
      await send({ type: "replaceTextDocument", sourceText: sourceB, documentVersion: 2, hostDocumentUri: uriB });
      await waitForCanvasVersion(2);
      await respond(requestA);
      const requestB = await requestFor("DocumentB");
      const afterReplacementFrames = [...canvas.productionFrames.slice(replacementFrameStart)];
      contextMenuAtWorldPoint(view, { x: 113, y: -31 });
      contextMenuAtWorldPoint(view, { x: 223, y: -41 });
      const replacementHitTests = canvas.hitTestKinds.slice(-2);

      const reopeningFrameStart = canvas.productionFrames.length;
      await send({
        type: "replaceTextDocument", sourceText: sourceReopened, documentVersion: 3, hostDocumentUri: uriB
      });
      await waitForCanvasVersion(3);
      await respond(requestB);
      const requestReopened = await requestFor("Reopened");
      const afterReopeningFrames = [...canvas.productionFrames.slice(reopeningFrameStart)];
      contextMenuAtWorldPoint(view, { x: 223, y: -41 });
      const obsoleteReopenedHitTest = canvas.hitTestKinds.at(-1);
      await respond(requestReopened);
      await waitFor(() => expect(canvas.productionFrames.some(frame => frame.documentVersion === 3 &&
        frame.drawablePrimitiveCount > 0)).toBe(true));
      const reopenedDrawableFrames = canvas.productionFrames.filter(frame => frame.documentVersion === 3 &&
        frame.drawablePrimitiveCount > 0);
      const expectedReopenedGeometry = [{
        name: "Reopened", kind: "line",
        start: { x: 321, y: -51 }, end: { x: 345, y: -51 }, length: 24
      }];

      const emptyRequestStart = requests.length;
      await send({
        type: "replaceTextDocument", sourceText: "nui 1\n", documentVersion: 4,
        hostDocumentUri: "file:///tmp/issue-1829-empty/root.nui"
      });
      await waitFor(() => expect(requests.slice(emptyRequestStart).some(request => request.input.elements.length === 0))
        .toBe(true));
      const emptyRequest = requests.slice(emptyRequestStart).find(request => request.input.elements.length === 0)!;
      await waitForCanvasVersion(4);
      const emptyFramesBeforeRelease = canvas.productionFrames.filter(frame => frame.documentVersion === 4);
      contextMenuAtWorldPoint(view, { x: 333, y: -51 });
      const emptySourceHitTest = canvas.hitTestKinds.at(-1);
      await respond(emptyRequest);
      await waitFor(() => expect(canvas.props?.evaluationState).toMatchObject({ status: "ready", source: "rust" }));
      await waitFor(() => expect(canvas.productionFrames.some(frame => frame.documentVersion === 4 &&
        frame.isCurrentDraw)).toBe(true));
      const settledEmptyFrames = canvas.productionFrames.filter(frame => frame.documentVersion === 4);

      process.stdout.write(
        `[nuinuicad] Issue #1829 A3: obsolete responses after replacement/reopen=${requestA.id},${requestB.id}; ` +
        `frames after replacement=${JSON.stringify(afterReplacementFrames.map(frame => ({
          version: frame.documentVersion, names: frame.elementNames, drawable: frame.drawablePrimitiveCount
        })))}, after reopening=${JSON.stringify(afterReopeningFrames.map(frame => ({
          version: frame.documentVersion, names: frame.elementNames, drawable: frame.drawablePrimitiveCount
        })))}, reopened=${JSON.stringify(reopenedDrawableFrames[0] ?? null)}, ` +
        `hit-tests=${replacementHitTests.join(",")},${obsoleteReopenedHitTest},${emptySourceHitTest}; ` +
        `empty-before-response=${JSON.stringify(emptyFramesBeforeRelease.map(frame => ({
          names: frame.elementNames, geometry: frame.geometry, drawable: frame.drawablePrimitiveCount,
          current: frame.isCurrentDraw, status: frame.evaluationStatus, stale: frame.evaluationIsStale,
          epoch: frame.hostDocumentEpoch, version: frame.documentVersion
        })))}\n`
      );

      expect(afterReplacementFrames.some(frame => frame.geometry.some(geometry => geometry.name === "DocumentA")))
        .toBe(false);
      expect(afterReplacementFrames.filter(frame => frame.drawablePrimitiveCount > 0).every(frame =>
        frame.elementNames.every(name => name === "DocumentB"))).toBe(true);
      expect(replacementHitTests).toEqual(["blank", "blank"]);
      expect(afterReopeningFrames.some(frame => frame.geometry.some(geometry =>
        geometry.name === "DocumentA" || geometry.name === "DocumentB"))).toBe(false);
      expect(afterReopeningFrames.filter(frame => frame.drawablePrimitiveCount > 0)).toEqual([]);
      expect(obsoleteReopenedHitTest).toBe("blank");
      expect(reopenedDrawableFrames[0]).toMatchObject({
        drawablePrimitiveCount: 1,
        isCurrentDraw: true,
        isProjectedDraw: false,
        elementNames: ["Reopened"],
        geometry: expectedReopenedGeometry,
        documentVersion: 3,
        hostRootDocumentId: uriB
      });
      expect(reopenedDrawableFrames.every(frame => frame.elementNames.length === 1 &&
        frame.elementNames[0] === "Reopened" && JSON.stringify(frame.geometry) === JSON.stringify(expectedReopenedGeometry)))
        .toBe(true);
      expect(emptyRequest.input.elements).toEqual([]);
      expect(emptyFramesBeforeRelease.length).toBeGreaterThan(0);
      expect(emptyFramesBeforeRelease.every(frame => frame.drawablePrimitiveCount === 0 && frame.elementNames.length === 0 &&
        frame.geometry.length === 0)).toBe(true);
      expect(emptySourceHitTest).toBe("blank");
      expect(settledEmptyFrames.at(-1)).toMatchObject({
        drawablePrimitiveCount: 0, elementNames: [], geometry: [], documentVersion: 4
      });
    } finally {
      view?.unmount();
      restoreCanvas();
    }
  }, 30000);


  it.each(["original", "original-unavailable", "original-load-failure", "reduced", "ordinary"] as const)("#2061 settles update feedback only after a real current Canvas draw (%s)", async kind => {
    vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    canvas.productionFrames = [];
    const drawCalls: string[] = [];
    const textPaint: string[] = [];
    const restore = await installActualCanvasPipeline((key, args) => {
      drawCalls.push(String(key));
      // The production renderer clears the geometry canvas before each paint.
      if (key === "clearRect") textPaint.length = 0;
      if (key === "fillText" && typeof args[0] === "string") textPaint.push(args[0]);
    });
    canvas.readProductionFrameText = () => [...textPaint];
    const original = "nui 1\nexport module NaturalLabel() {\n  line Baseline = segment(start: (4, 10), end: (18, 10))\n  text Caption = label(text: \"iiii llll 1111 mmmm wwww\\n日本語の型紙 ABC123\\n縫い代 10mm\\nWWWWWWWWWW\\n\\n  A  B & < \\r\\né が\\r  end  \", anchor: (20, 52), size: 5)\n  text Second = label(text: \" l1 \", anchor: (8, 20), size: 5)\n}\nexample {\n  instance Trial = NaturalLabel()\n}\n";
    const line = "line Baseline = segment(start: (4, 10), end: (18, 10))";
    const hasOriginalLabels = kind === "original" || kind === "original-unavailable" || kind === "original-load-failure";
    const admittedFace = kind === "original" || kind === "original-load-failure";
    const initial = hasOriginalLabels ? original : kind === "reduced"
      ? ["nui 1", "export module NaturalLabel() {", "  " + line, "}", "example {", "  instance Trial = NaturalLabel()", "}", ""].join("\n")
      : ["nui 1", "namespace G {", "  " + line, "}", ""].join("\n");
    let sourceText = initial;
    const path = "/tmp/issue-2061-" + kind + "/sample.nui";
    const uri = vscode.Uri.file(path) as unknown as HostTestUri;
    const document: HostTestDocument = {
      uri, fileName: path, version: 1, isDirty: false, getText: () => sourceText,
      offsetAt: ({ line, character }) => sourceText.split("\n").slice(0, line)
        .reduce((total, value) => total + value.length + 1, 0) + character,
      positionAt: offset => {
        const prefix = sourceText.slice(0, offset).split("\n");
        return { line: prefix.length - 1, character: prefix.at(-1)!.length };
      }
    };
    vscodeHost.documents = [document];
    const registry = new VscodeWebviewSessionRegistry();
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("canvas", uri.toString());
    const statusItem = vscodeHost.statusBarItems.at(-1)!;
    const host = createVscodeModuleMultiDocumentHost();
    const send = (data: unknown) => window.dispatchEvent(new MessageEvent("message", { data }));
    const publications: VscodeMultiDocumentGraphPublication[] = [];
    const accepted: Array<{ message: VscodeToExtensionMessage; accepted: boolean }> = [];
    const rustRequests: number[] = [];
    const heldResponses: Array<() => void> = [];
    let holdRust = false;
    // This graph-feedback harness normally consumes parity-only native
    // geometry (no presentation receipt). Supply a deterministic *test-only*
    // qualified presentation for the positive label draw case; CI need not
    // own a licensed installed font. Actual face/shape/output is independently
    // covered by #2795 native integration. Keep a real unavailable control.
    let fontLoadStarted = false;
    let fontAdded = false;
    let releaseFont!: () => void;
    let rejectFont!: () => void;
    const fontLoaded = new Promise<void>((resolve,reject) => { releaseFont = resolve; rejectFont = () => reject(new Error("Fixture local face unavailable")); });
    const fingerprint = (kind === "original-load-failure" ? "3" : "2").repeat(64);
    const fontsDescriptor = Object.getOwnPropertyDescriptor(globalThis.document, "fonts");
    if (admittedFace) {
      vi.stubGlobal("FontFace", class {
        constructor(_family: string, source: string) { expect(source).toBe('local("Fixture-Regular")'); }
        async load() { fontLoadStarted = true; await fontLoaded; return this; }
      });
      Object.defineProperty(globalThis.document, "fonts", { configurable:true, value:{add() { fontAdded = true; return this; }} });
    }
    const api = { postMessage: vi.fn((message: VscodeToExtensionMessage) => {
      if (message.type === "webviewReady" && "incarnationId" in message && typeof message.incarnationId === "string") {
        const challengeId = feedback.beginIncarnationChallenge(session);
        if (challengeId) queueMicrotask(() => act(() => send({ type: "surfaceFeedbackIncarnationChallenge", challengeId })));
      } else if (message.type === "surfaceFeedbackIncarnationAcknowledgement") {
        feedback.confirmIncarnation(session, message);
      } else if (message.type === "surfaceDiagnosticsPublication") {
        accepted.push({ message, accepted: feedback.accept(session, message) });
      } else if (message.type === "canvasFrameDrawn") {
        accepted.push({ message, accepted: feedback.completeCanvasUpdate(session, message) });
      } else if (message.type === "rustEvaluationRequest") {
        rustRequests.push(message.id);
        void rust.evaluateInput(message.input).then(
          payload => {
            const texts = payload.computedGeometry.filter(geometry => geometry.kind === "text").map(geometry => geometry.text);
            const labelPresentation = admittedFace ? {
              face:{family:"Fixture Family", postScriptName:"Fixture-Regular",fingerprint}, error:null, unsupported:[],
              texts:texts.map(text => ({text, lines:text.replace(/\r\n?/g,"\n").split("\n").map(line =>
                (line.match(/e\u0301|か\u3099|./gu) ?? []).map(cluster => ({ text:cluster,
                  advancesEm:[...cluster].map((char,index) => index > 0 ? 0 : char.charCodeAt(0) > 127 ? 1 : 0.5) })))}))
            } : kind === "original-unavailable" ? {face:null, error:"No installed licensed font", unsupported:texts,texts:[]} : undefined;
            const deliver = () => act(() => send({ type: "rustEvaluationResponse", id: message.id, payload:{...payload,labelPresentation} }));
            if (holdRust) heldResponses.push(deliver);
            else deliver();
          },
          error => act(() => send({ type: "rustEvaluationError", id: message.id, error: String(error) }))
        );
      }
    }) };
    setVscodeWebviewApi(api);
    const app = render(<VSCodeApp api={api} />);
    let update: NonNullable<ReturnType<SurfaceFeedbackDiagnostics["beginCanvasUpdate"]>> | undefined;
    const progressExists = () => {
      const key = "nuinui-surface-feedback:/canvas/document/" + encodeURIComponent(uri.toString());
      const items = vscodeHost.surfaceDiagnosticCollections.find(item => item.name === "nuinuiCAD surface feedback")?.entries.get(key) ?? [];
      return items.some(item => typeof item === "object" && item !== null && "code" in item &&
        item.code === "canvas-update-progress");
    };
    try {
      registry.set({ documentUri: uri.toString(), surfaceKind: "canvas", receiveMultiDocumentGraphPublication: publication => {
        publications.push(publication);
        if (publication.status === "current" && update && publication.documentVersion === update.documentVersion) {
          feedback.setCanvasUpdateGraphIdentity(session, update, {
            hostDocumentUri: publication.hostDocumentUri, graphRevision: publication.graph.revision,
            sourceRevision: publication.graph.rootSource.sourceRevision
          });
        }
        act(() => send(publication));
      } });
      await waitFor(() => expect(feedback.confirmedIncarnationId(session)).toBeTruthy());
      for (const version of [1, 2]) {
        const startDrawCount = drawCalls.length;
        const startFrame = canvas.productionFrames.length;
        const endX = version === 1 ? 18 : 24;
        sourceText = initial.replace("end: (18, 10)", "end: (" + endX + ", 10)");
        document.version = version;
        const next = feedback.beginCanvasUpdate(session, { documentVersion: version, message: "Updating Canvas…" });
        if (!next) throw new Error("Missing Canvas generation");
        update = next;
        holdRust = (hasOriginalLabels || kind === "ordinary") && version === 2;
        if (holdRust) {
          const prior = accepted.find(entry => entry.accepted && entry.message.type === "canvasFrameDrawn")?.message;
          if (prior?.type !== "canvasFrameDrawn") throw new Error("Missing actual prior draw");
          expect(feedback.completeCanvasUpdate(session, prior)).toBe(false);
        }
        expect(statusItem.visible).toBe(true);
        expect(progressExists()).toBe(true);
        await act(async () => {
          send({ type: "canvasUpdateProgress", documentVersion: version, generation: next.generation });
          if (version === 1) {
            send({ type: "replaceTextDocument", sourceText, documentVersion: version, hostDocumentUri: uri.toString() });
            host.start();
          } else {
            for (const listener of vscodeHost.changeListeners) listener({ document, contentChanges: [{ text: sourceText }] });
            send({ type: "commitText", sourceText, documentVersion: version, reason: "edit", hostDocumentUri: uri.toString() });
          }
        });
        await waitFor(() => expect(publications.at(-1)).toMatchObject({
          status: "current", documentVersion: version, graph: { valid: true, rootSource: { normalizedSource: sourceText } }
        }));
        if (holdRust) {
          await waitFor(() => expect(heldResponses).toHaveLength(1));
          expect(canvas.props?.evaluationState).toMatchObject({ status: "evaluating" });
          expect(feedback.currentCanvasUpdate(session)).toMatchObject(next);
          expect(statusItem.visible).toBe(true);
          expect(progressExists()).toBe(true);
          holdRust = false;
          heldResponses.shift()!();
        }
        if (admittedFace && version === 1) {
          await waitFor(() => expect(fontLoadStarted).toBe(true));
          await waitFor(() => expect(canvas.productionFrames.slice(startFrame).some(frame =>
            frame.documentVersion === version && !frame.evaluationIsStale && !frame.isCurrentDraw &&
            frame.geometry.some(primitive => primitive.name === "Baseline" && primitive.end?.x === endX))).toBe(true));
          expect(fontAdded).toBe(false);
          expect(accepted.some(item => item.message.type === "canvasFrameDrawn" && item.message.documentVersion === version && item.accepted)).toBe(false);
          expect(feedback.currentCanvasUpdate(session)).toMatchObject(next);
          expect(statusItem.visible).toBe(true);
          expect(progressExists()).toBe(true);
          await act(async () => kind === "original-load-failure" ? rejectFont() : releaseFont());
        }
        const settledFrame = await waitFor(() => {
          const frame = canvas.productionFrames.slice(startFrame).filter(frame =>
            frame.documentVersion === version && frame.hostRootDocumentId === uri.toString() &&
            frame.isCurrentDraw && !frame.isProjectedDraw && !frame.evaluationIsStale &&
            frame.geometry.some(primitive => primitive.name === "Baseline" && primitive.kind === "line" &&
              primitive.start?.x === 4 && primitive.start.y === 10 && primitive.end?.x === endX && primitive.end.y === 10)
          ).at(-1);
          expect(frame).toEqual(expect.objectContaining({ drawablePrimitiveCount: expect.any(Number) }));
          expect(accepted.some(item => item.message.type === "canvasFrameDrawn" &&
            item.message.documentVersion === version && item.accepted)).toBe(true);
          return frame;
        });
        expect(drawCalls.slice(startDrawCount)).toContain("stroke");
        expect(canvas.evaluation?.errors).toEqual([]);
        const activeState = canvas.props?.evaluationState as Record<string, unknown> | undefined;
        if (hasOriginalLabels) {
          expect(activeState).toMatchObject({ status: "ready", source: "rust", rustEligible: true, isStale: false });
          expect(canvas.evaluation?.computedGeometry.size).toBe(3);
          expect([...canvas.evaluation!.computedGeometry.values()]).toEqual(expect.arrayContaining([
            expect.objectContaining({ name: "Caption", kind: "text", anchor: expect.objectContaining({ x: 20, y: 52 }), fontSize: 5 }),
            expect.objectContaining({ name: "Second", kind: "text", anchor: expect.objectContaining({ x: 8, y: 20 }), fontSize: 5 })
          ]));
          // Read only the glyph draws latched by this completed production
          // frame, not calls pooled from stale or projected draws.
          if (kind === "original") {
            expect(fontAdded).toBe(true);
            expect(settledFrame?.paintedText).toEqual(expect.arrayContaining([
              "日本語の型紙 ABC123", "  A  B & < ", "é が", "  end  ", " l1 "
            ]));
          } else {
            expect(fontAdded).toBe(false);
            expect(settledFrame?.paintedText).toEqual([]);
            expect(app.getByText(/local label font unavailable or unsupported/i)).toBeVisible();
          }
        } else if (kind === "ordinary") {
          expect(activeState).toMatchObject({ status: "ready", source: "rust", rustEligible: true, isStale: false });
        }
        const publication = publications.at(-1);
        const messages = accepted.filter(item => "documentVersion" in item.message && item.message.documentVersion === version);
        process.stdout.write("[#2061 " + kind + " v" + version + "] " + JSON.stringify({
          runtime: publication?.status === "current" ? publication.canvasRuntime?.identityOnly ?? "none" : "pending",
          sourceMatches: useCadDocumentStore.getState().sourceText.trimEnd() === sourceText.trimEnd(),
          evaluation: activeState && Object.fromEntries(Object.entries(activeState).filter(([key]) => key !== "evaluation" && key !== "graph")),
          terminal: canvas.props?.canvasUpdateTerminal, association: Boolean(canvas.props?.verifiedLocalFrameGraphAssociation),
          frame: canvas.productionFrames.filter(frame => frame.documentVersion === version).at(-1),
          stroke: drawCalls.slice(startDrawCount).includes("stroke"),
          messages: messages.map(({ message, accepted }) => ({
            type: message.type, accepted,
            ...("canvasUpdate" in message ? { update: message.canvasUpdate } : {}),
            ...("graphIdentity" in message ? { graph: message.graphIdentity } : {})
          })), rustRequests: rustRequests.length,
          pending: feedback.currentCanvasUpdate(session), statusVisible: statusItem.visible, diagnostic: progressExists()
        }) + "\n");
        expect.soft(messages.some(item => item.message.type === "canvasFrameDrawn" && item.accepted)).toBe(true);
        expect.soft(feedback.currentCanvasUpdate(session)).toBeNull();
        expect.soft(statusItem.visible).toBe(false);
        expect.soft(progressExists()).toBe(false);
      }
    } finally {
      app.unmount();
      host.dispose();
      registry.clear();
      feedback.dispose();
      canvas.readProductionFrameText = null;
      releaseFont();
      if (fontsDescriptor) Object.defineProperty(globalThis.document, "fonts", fontsDescriptor);
      else Reflect.deleteProperty(globalThis.document, "fonts");
      restore();
    }
  }, 30000);


  it("preserves example instance dependency facts through the Canvas evaluation hook", async () => {
    const text = `${source}\nmodule Marker(width: number = 12) {\n  point PreviewPoint = coordinate(x: width, y: 0)\n}\nexample {\n  instance Trial = Marker()\n}`;
    const compiled = await compileRoot(text);
    const elements = compiled.document.elements;
    const options = buildEvaluationOptions({ compiledDocument: compiled });
    const requests: EvaluateDocumentInput[] = [];
    const transport = async (input: EvaluateDocumentInput) => {
      requests.push(input);
      return rust.evaluateInput(input);
    };
    const { result } = renderHook(() => useEvaluationEngine(elements, options, 1, transport));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expectGeometry(result.current.evaluation);
    const point = elements.find(e => e.name === "PreviewPoint")!;
    expect(result.current.evaluation.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 12, y: 0 });
    expect(requests.at(-1)!.scalarExpressionPayload?.conditionalDependencyGraph?.edges).toBe(options.typedDependencyGraph!.edges);
    expect(normalizeParityPayload(await rust.evaluateInput(requests.at(-1)!)))
      .toEqual(normalizeParityPayload(evaluateElementsReferencePayload(elements, options)));
  });
});
