import { runAndObserveRegisteredPickStart } from "./registeredPickStartTestAdapter";
import { verifyOccupiedConstructionPickCompletion } from "../../src/vscode/referencePickStructuredReceipt";
import type { PreparedRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import type { EvaluationResult } from "../../src/types/geometry";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { prepareRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import { projectIncompleteReferencePickCandidate } from "../../src/vscode/referencePickCandidateProjection";
import { startVscodeReferencePickCanvasSession } from "../../src/vscode/referencePickCanvasSession";
import type { VscodeReferencePickStartRequest } from "../../src/vscode/referencePickProtocol";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { savedReferencePickGraphRebuilder } from "./referencePickTerminalGraph";
import { beforeEach, describe, expect, inject, it, vi } from "vitest";
import type * as vscode from "vscode";
import type { VscodeReferencePickAppliedHandoff } from "./referencePickSourceBridge";
import { sourceEditorTestFixture, sourceTestPanel, sourceTestPosition, sourceTestSelection } from "./sourceEditorTestFixture";
import { sourcePositionTestDocument } from "./sourcePositionTestDocument";
import * as nuiLanguage from "@nuinuicad/nui-language";
import { compileDslDocument, createModuleRuntimeContext, queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost,
  type DependencySavedSourceSnapshot,
  type MultiDocumentImportGraph,
  type RootCurrentSourceSnapshot
} from "@nuinuicad/nui-language/workspace";
import { createLanguageAnalysisSession, currentCompiledSemanticSnapshotFor } from "./languageAnalysisSession";
import { projectVscodeMultiDocumentCanvasRuntime } from "../../src/vscode/multiDocumentRuntimeTransport";
import { vscodeMultiDocumentGraphSnapshot } from "../../src/vscode/multiDocumentGraphTransport";
import { publishVscodeMultiDocumentGraphPublication } from "../../src/vscode/vscodeWebviewSession";
import { referencePickSeedReferences, referencePickTargetProofFor, type VscodeReferencePickStartedResult } from "../../src/vscode/referencePickProtocol";
import { referencePickSourceIdentityAtTarget } from "../../src/model/referencePickCandidates";
import generatedModuleMembers from "../../test/fixtures/issue-2542/module-generated-members.nui?raw";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { evaluationResultToPayload } from "../../src/geometry/evaluationPayload";
import generatedInputFixture from "../../test/fixtures/issue-1760/generated-input.nui?raw";

const createProvisionedReferencePickRustClient = () => {
  const binaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binaryPath !== "string" || binaryPath.length === 0) {
    throw new Error("Reference Pick tests require the Vitest Rust stdio snapshot");
  }
  return createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binaryPath });
};

const mocks = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  executeCommand: vi.fn(),
  showTextDocument: vi.fn(),
  showErrorMessage: vi.fn(),
  showQuickPick: vi.fn(),
  activeTextEditor: undefined as TestEditor | undefined,
  activeEditorListeners: [] as Array<(editor: TestEditor | undefined) => void>,
  selectionListeners: [] as Array<(event: { textEditor: TestEditor }) => void>,
  documentChangeListeners: [] as Array<(event: { document: TestDocument; contentChanges: readonly unknown[]; reason?: number }) => void>,
  documentCloseListeners: [] as Array<(document: TestDocument) => void>,
  multiDocumentHost: null as {
    languageSemanticSnapshotFor: (document: TestDocument) => Promise<unknown>;
    unassignedReferencePickSemanticSnapshotFor?: (document:TestDocument,offset:number)=>Promise<unknown>;
    verifyUnassignedReferencePickCompletion?: (document:TestDocument,edit:{range:{from:number;to:number};replacement:string},evaluate?:unknown)=>Promise<boolean>;
    privateRecoveryReferencePickGraphFor?: (document: TestDocument, offset: number) => Promise<unknown>;
    verifyCompletedModuleExportPickCompletion?: (document: TestDocument, edit: {range:{from:number;to:number};replacement:string}, process:unknown)=>Promise<boolean>;
    verifyOccupiedConstructionReferencePickCompletion?: (document: TestDocument, edit: {range:{from:number;to:number};replacement:string}, evaluate:unknown)=>Promise<boolean>;
    diagnosticsStateFor?: () => unknown;
    onDiagnosticsChanged?: (listener: (uri: string) => void) => { dispose: () => void };
  } | null,
  bridgeFactory: vi.fn()
}));

type TestDocument = vscode.TextDocument & { version: number };
type TestEditor = ReturnType<typeof editorForDocument>;

const selectionAt = (text: string, offset: number) => {
  const prefix = text.slice(0, offset);
  const position = sourceTestPosition({ offset, line: prefix.split("\n").length - 1, character: prefix.length - (prefix.lastIndexOf("\n") + 1) });
  return sourceTestSelection(position, position, position);
};

const editorForDocument = (document: TestDocument, offset: number) =>
  sourceEditorTestFixture(document, selectionAt(document.getText(), offset), 1);

const pickDocumentFor = (readSource: () => string): TestDocument => ({
  ...sourcePositionTestDocument(7, readSource(), "/tmp/pick.nui"),
  getText: readSource,
  offsetAt(position) {
    if (!("offset" in position) || typeof position.offset !== "number") throw new Error("Expected fixture source offset");
    return position.offset;
  }
});

const disposableFor = (dispose: () => void = () => undefined) => ({ dispose });
const removeListener = <T,>(listeners: T[], listener: T) => {
  const index = listeners.indexOf(listener);
  if (index >= 0) listeners.splice(index, 1);
};

vi.mock("vscode", () => ({
  ViewColumn: { Beside: 2 },
  EndOfLine: { LF: 1, CRLF: 2 },
  Range: class Range { constructor(public readonly start: vscode.Position, public readonly end: vscode.Position) {} },
  TextDocumentChangeReason: { Undo: 1, Redo: 2 },
  Disposable: {
    from: (...items: Array<{ dispose: () => void }>) => disposableFor(() => {
      for (const item of items) item.dispose();
    })
  },
  commands: {
    registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
      mocks.commands.set(id, handler);
      return disposableFor(() => mocks.commands.delete(id));
    },
    executeCommand: mocks.executeCommand
  },
  window: {
    get activeTextEditor() {
      return mocks.activeTextEditor;
    },
    showTextDocument: mocks.showTextDocument,
    showErrorMessage: mocks.showErrorMessage,
    showQuickPick: mocks.showQuickPick,
    onDidChangeActiveTextEditor: (listener: (editor: TestEditor | undefined) => void) => {
      mocks.activeEditorListeners.push(listener);
      return disposableFor(() => removeListener(mocks.activeEditorListeners, listener));
    },
    onDidChangeTextEditorSelection: (listener: (event: { textEditor: TestEditor }) => void) => {
      mocks.selectionListeners.push(listener);
      return disposableFor(() => removeListener(mocks.selectionListeners, listener));
    }
  },
  workspace: {
    get textDocuments() { return mocks.activeTextEditor ? [mocks.activeTextEditor.document] : []; },
    onDidChangeTextDocument: (listener: (event: { document: TestDocument; contentChanges: readonly unknown[]; reason?: number }) => void) => {
      mocks.documentChangeListeners.push(listener);
      return disposableFor(() => removeListener(mocks.documentChangeListeners, listener));
    },
    onDidCloseTextDocument: (listener: (document: TestDocument) => void) => {
      mocks.documentCloseListeners.push(listener);
      return disposableFor(() => removeListener(mocks.documentCloseListeners, listener));
    }
  }
}));

vi.mock("./referencePickSourceBridge", () => ({
  createVscodeReferencePickSourceBridge: mocks.bridgeFactory
}));

vi.mock("./multiDocumentHost", () => ({
  activeVscodeMultiDocumentHost: () => mocks.multiDocumentHost,
  canonicalVscodeDocumentId: (uri: { toString: () => string }) => uri.toString()
}));

import {
  registerVscodeReferencePickFeature,
  revealInCanvasSourceTargetForEditor,
  localRevealSourceTargetForEditor,
  sourceTargetAvailabilityForEditor,
  sourceTargetAvailabilityForEditorAsync,
  VSCODE_REFERENCE_PICK_COMMAND_ID,
  VSCODE_REFERENCE_PICK_CONTEXT_KEY,
  VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY
} from "./referencePickCommandFeature";

const source = [
  "nui 1",
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 10, y: 0)",
  "point P = offset(from: A, dx: 0, dy: 0)"
].join("\n");

const createEditorForSource = (documentSource: string, offset: number): TestEditor =>
  editorForDocument(pickDocumentFor(() => documentSource), offset);

const createEditor = (): TestEditor => createEditorForSource(
  source,
  source.indexOf("A", source.indexOf("offset"))
);

const createMutableEditor = (initialSource = source) => {
  let currentSource = initialSource;
  const document = pickDocumentFor(() => currentSource);
  const editor = editorForDocument(document, initialSource.lastIndexOf("from: A") + "from: ".length);
  return {
    editor,
    setDocument: (nextSource: string, nextVersion: number) => {
      currentSource = nextSource;
      document.version = nextVersion;
    }
  };
};

const createPanel = () => {
  const webviewListeners: Array<(message: unknown) => void> = [];
  const disposeListeners: Array<() => void> = [];
  const panel = sourceTestPanel(
    vi.fn<vscode.Webview["postMessage"]>(),
    vi.fn<vscode.WebviewPanel["reveal"]>(),
    (listener) => {
      webviewListeners.push(listener);
      return disposableFor(() => removeListener(webviewListeners, listener));
    },
    (listener) => {
      disposeListeners.push(listener);
      return disposableFor(() => removeListener(disposeListeners, listener));
    }
  );
  return { panel, webviewListeners, disposeListeners };
};

const runAndWaitForCommandPickStart = (panel:ReturnType<typeof createPanel>["panel"], run = ()=>mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)!()) =>
  runAndObserveRegisteredPickStart({
    postMessage:panel.webview.postMessage,showErrorMessage:mocks.showErrorMessage,
    activeDocument:()=>mocks.activeTextEditor?.document,
    run
  });

const createBridge = () => ({
  start: vi.fn(() => ({ type: "referencePickStartRequest" })),
  handleResult: vi.fn(async () => "started"),
  cancel: vi.fn(),
  dispose: vi.fn(),
  activeRequest: vi.fn(),
  isApplying: vi.fn(() => false),
  appliedHandoff: vi.fn<() => VscodeReferencePickAppliedHandoff | null>(() => null)
});

const resultEnvelopeForLastMockBridge = () => {
  const args = mocks.bridgeFactory.mock.lastCall?.[0];
  if (!args) throw new Error("Expected a registered Pick bridge");
  return { type: "referencePickResult" as const, requestId: args.requestId,
    documentUri: args.editor.document.uri.toString(), documentVersion: args.editor.document.version };
};

const importedCallerLibrarySource = [
  "nui 1",
  "export module Panel(value: number) {",
  "  point P = coordinate(x: value, y: 0)",
  "}"
].join("\n");

const graphSemanticSnapshotFor = async (
  editor: TestEditor,
  session: ReturnType<typeof createLanguageAnalysisSession>,
  graphRevision = 9,
  identity?: { sourceDocumentUri: string; rootDocumentId: string },
  librarySource = importedCallerLibrarySource,
  materializationRequired = true,
  stagedAuthoredGeometry?: true
): Promise<{
  documentVersion: number;
  sourceDocumentUri: string;
  rootDocumentId: string;
  graphRevision: number;
  sourceRevision: number;
  sourceText: string;
  compiled: ReturnType<typeof compileDslDocument>;
  graph: Awaited<ReturnType<typeof buildMultiDocumentImportGraph>>;
}> => {
  const sourceDocumentUri = identity?.sourceDocumentUri ?? editor.document.uri.toString();
  const root: RootCurrentSourceSnapshot = {
    kind: "root-current",
    documentId: documentIdFromHost(identity?.rootDocumentId ?? sourceDocumentUri),
    normalizedSource: editor.document.getText(),
    sourceRevision: session.getSourceRevision()
  };
  const library: DependencySavedSourceSnapshot = {
    kind: "dependency-saved",
    documentId: documentIdFromHost("file:///tmp/library.nui"),
    savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:reference-pick-library"),
    normalizedSource: librarySource
  };
  const graph = await buildMultiDocumentImportGraph({
    root,
    loader: {
      loadSavedDependency: async (importerDocumentId, importPath) =>
        importerDocumentId === root.documentId && importPath === "./library.nui"
          ? { status: "loaded", snapshot: library }
          : { status: "failed", reason: "missing" }
    },
    declarationContributors: [moduleDeclarationContributor],
    stagedAuthoredEndpoint: stagedAuthoredGeometry
  });
  const analysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: stagedAuthoredGeometry });
  const moduleRuntimeContext = createModuleRuntimeContext(graph, analysis);
  const rootNode = graph.nodes.get(root.documentId);
  if (!rootNode) throw new Error("missing imported graph root");
  const compiled = compileDslDocument(root.normalizedSource, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision: root.sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles: stagedAuthoredGeometry,
    moduleRuntimeContext
  });
  if (!graph.valid || !analysis.valid || !moduleRuntimeContext.valid || (materializationRequired && !compiled.moduleMaterialization)) {
    throw new Error("missing genuine imported Module graph materialization");
  }
  return {
    documentVersion: editor.document.version,
    sourceDocumentUri,
    rootDocumentId: String(root.documentId),
    graphRevision,
    sourceRevision: root.sourceRevision,
    sourceText: root.normalizedSource,
    compiled,
    graph
  };
};

/** These command-lifecycle tests mock the bridge, not the real graph
 * authority. A migrated construction must not fall back to a bridge when the
 * Host graph is absent. Real registered Host/Rust tests prove prewrite. */
const createStaticGraphCommandFixture=async(editor:TestEditor,session:ReturnType<typeof createLanguageAnalysisSession>)=>{
  const snapshots=new Map<number,Awaited<ReturnType<typeof graphSemanticSnapshotFor>>>();
  const snapshotFor=async()=>{
    let snapshot=snapshots.get(editor.document.version);
    if(!snapshot){
      snapshot=await graphSemanticSnapshotFor(editor,session,editor.document.version+10,undefined,undefined,false);
      snapshots.set(editor.document.version,snapshot);
    }
    return snapshot;
  };
  await snapshotFor();
  mocks.multiDocumentHost={languageSemanticSnapshotFor:snapshotFor};
  return {
    verifyPreparedGraph:async()=>{
      const text=editor.document.getText(),version=editor.document.version;
      return ()=>editor.document.version===version&&editor.document.getText()===text;
    },
    rustTransport:async()=>{throw Error("The mocked Source bridge must not evaluate Rust");}
  };
};

const graphRequiredLocalSessionFor = async (
  editor: TestEditor,
  source: string
): Promise<ReturnType<typeof createLanguageAnalysisSession>> => {
  const session = createLanguageAnalysisSession(source);
  const graphSnapshot = await graphSemanticSnapshotFor(editor, session);
  const sessionDocument = (session as unknown as {
    document: { getState: () => { doc: unknown; currentCompiled: unknown } };
  }).document;
  const state = sessionDocument.getState() as {
    doc: typeof graphSnapshot.compiled;
    currentCompiled: typeof graphSnapshot.compiled;
  };
  state.doc = graphSnapshot.compiled;
  state.currentCompiled = graphSnapshot.compiled;
  return session;
};

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

const deferredFor = <T,>() => {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
};

beforeEach(() => {
  mocks.commands.clear();
  mocks.executeCommand.mockReset();
  mocks.executeCommand.mockResolvedValue(undefined);
  mocks.showTextDocument.mockReset();
  mocks.showErrorMessage.mockReset();
  mocks.showQuickPick.mockReset();
  mocks.showQuickPick.mockResolvedValue(undefined);
  mocks.showErrorMessage.mockResolvedValue(undefined);
  mocks.activeTextEditor = undefined;
  mocks.activeEditorListeners = [];
  mocks.selectionListeners = [];
  mocks.documentChangeListeners = [];
  mocks.documentCloseListeners = [];
  mocks.multiDocumentHost = null;
  mocks.bridgeFactory.mockReset();
});

describe("registerVscodeReferencePickFeature", () => {
  it("#1538 A: transports the authored valid prefix from the real Source command", async () => {
    const text = "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nline B = segment(start: (0, 10), end: (10, 10))\nmove [A, ](from: (0, 0), to: (1, 0))";
    const editor = createEditorForSource(text, text.indexOf(", ]") + 2);
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(text);
    const authority=await createStaticGraphCommandFixture(editor,languageSession);
    const { panel } = createPanel();
    const bridge = createBridge();
    mocks.bridgeFactory.mockReturnValue(bridge);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession, rustTransport:authority.rustTransport,
      ensureCanvas: () => ({ document: editor.document, panel, isAuthoritativeReady: () => true,verifyPreparedGraph:authority.verifyPreparedGraph })
    });
    await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)?.();
    await vi.waitFor(()=>expect(bridge.start).toHaveBeenCalledTimes(1));
    expect(mocks.bridgeFactory).toHaveBeenCalledWith(expect.objectContaining({
      initialDraftReferences: [{ base: "A" }],
      expectedTargetProof: expect.objectContaining({ oldText: "[A, ]" })
    }));
    feature.dispose();
  });

  it("#1714 keeps the qualified Source spelling in the Host seed until Canvas confirmation", async () => {
    const text = `nui 1
namespace Outer {
  point Anchor = coordinate(x: 0, y: 0)
  point Other = coordinate(x: 10, y: 0)
  namespace Inner {
    line L = segment(start: Outer::Anchor, end: Outer::Other)
  }
}
`;
    const editor = createEditorForSource(text, text.indexOf("end: Outer::Other") + "end: ".length + 1);
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(text);
    const authority=await createStaticGraphCommandFixture(editor,languageSession);
    const { panel } = createPanel();
    const bridge = createBridge();
    mocks.bridgeFactory.mockReturnValue(bridge);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession, rustTransport:authority.rustTransport,
      ensureCanvas: () => ({ document: editor.document, panel, isAuthoritativeReady: () => true,verifyPreparedGraph:authority.verifyPreparedGraph })
    });

    await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)?.();
    await vi.waitFor(()=>expect(bridge.start).toHaveBeenCalledTimes(1));

    expect(mocks.bridgeFactory).toHaveBeenCalledWith(expect.objectContaining({
      initialDraftReferences: [{ base: "Outer::Other" }],
      expectedTargetProof: expect.objectContaining({ oldText: "Outer::Other" })
    }));
    feature.dispose();
  });

  it.each(["edge", "extend", "move", "mirrorMove", "reverse"])("starts the shared host Pick for completed and unfinished %s targets", async (operation) => {
    const args = operation === "extend" ? "to: (20, 0)" : operation === "move" ? "from: (0, 0), to: (1, 0)" :
      operation === "mirrorMove" ? "axis1: (0, 0), axis2: (0, 1)" : operation === "edge" ? "index: 0" : "";
    const completed = operation === "edge" ? "[A.end, B.start]" : operation === "extend" ? "A.end" : "A";
    const prefixReference = operation === "edge" || operation === "extend" ? "A.end" : "A";
    for (const header of [completed, "", " ", `[${prefixReference}, ]`, `[${prefixReference}, `]) {
      mocks.bridgeFactory.mockClear();
      const prefix = "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nline B = segment(start: (10, -10), end: (10, 10))\n";
      const text = `${prefix}${operation} ${header}(${args})`;
      const offset = prefix.length + operation.length + 1 + header.length;
      const editor = createEditorForSource(text, offset);
      mocks.activeTextEditor = editor;
      mocks.showTextDocument.mockResolvedValue(editor);
      const languageSession = createLanguageAnalysisSession(text);
      mocks.multiDocumentHost=null;
      const authority=header===completed||header.endsWith(", ]")?await createStaticGraphCommandFixture(editor,languageSession):undefined;
      const { panel } = createPanel();
      const bridge = createBridge();
      mocks.bridgeFactory.mockReturnValue(bridge);
      const feature = registerVscodeReferencePickFeature({
        languageAnalysisSessionFor: () => languageSession,...(authority?{rustTransport:authority.rustTransport}:{}),
        ensureCanvas: () => ({ document: editor.document, panel, isAuthoritativeReady: () => true,...(authority?{verifyPreparedGraph:authority.verifyPreparedGraph}:{}) })
      });
      await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)?.();
      await vi.waitFor(()=>expect(bridge.start, `${operation} ${header}`).toHaveBeenCalledTimes(1));
      expect(mocks.bridgeFactory).toHaveBeenCalledWith(expect.objectContaining({
        expectedTargetProof: expect.objectContaining({ syntax: "transformationTarget", oldText: header.trimEnd() })
      }));
      feature.dispose();
    }
  });
  it("projects Reveal availability at a completed statement's physical EOL", () => {
    const eolSource = [
      "nui 1",
      "point P = coordinate(x: 10, y: 20)   "
    ].join("\n");
    const editor = createEditorForSource(eolSource, eolSource.length);
    const languageSession = createLanguageAnalysisSession(eolSource);

    expect(sourceTargetAvailabilityForEditor(editor, languageSession)).toMatchObject({
      revealInCanvas: true
    });
  });

  const ordinaryImportCaseFor = (mode: "C" | "A2" | "A3a") => {
    if (mode === "C") return {
      sourceText: "nui 1\n\nimport \"./library.nui\" as lib\n\ninstance I = lib::Helper(x: 10)\n\nline L = segment(start: (0, 40), end: (20, 40))",
      library: "nui 1\nexport module Helper(x: number) {\n  line Edge = segment(start: (x, 0), end: (x, 20))\n  export { Edge: Edge }\n}",
      geometry: "L", start: { x: 0, y: 40 }, end: { x: 20, y: 40 }
    };
    return {
      sourceText: [
        "nui 1", 'import "./library.nui" as lib', "namespace G {", "  instance Inserted = lib::Panel()",
        "  line L = segment(start: (0, 0), end: (10, 0))",
        "  line M = segment(start: (0, 20), end: (10, 20))", "}",
        ...(mode === "A3a" ? ["namespace Extra {", "  point Other = coordinate(x: 3, y: 4)", "", "}"] : []),
        "group GPrint=G::*","layout Printed {", "  place GPrint(at: (0, 0))", "}",
        "print P(layout: Printed, layers: [default], paper: a4, orientation: portrait, overlap: 0)"
      ].join("\n"),
      library: "nui 1\nexport module Panel() {\n  line Edge = segment(start: (0, 10), end: (10, 10))\n}",
      geometry: mode === "A2" ? "L" : "M",
      start: { x: 0, y: mode === "A2" ? 0 : 20 }, end: { x: 10, y: mode === "A2" ? 0 : 20 }
    };
  };

  it.each(["A", "B", "D"] as const)("#1799 keeps local ordinary Reveal for control %s", async mode => {
    const { sourceText: caseC, library } = ordinaryImportCaseFor("C");
    const line = "line L = segment(start: (0, 40), end: (20, 40))";
    const sourceText = {
      A: `nui 1\n\n${line}`,
      B: caseC.replace("instance I = lib::Helper(x: 10)\n\n", ""),
      D: `${library.replace("export module", "module")}\n\ninstance I = Helper(x: 10)\n\n${line}`
    }[mode];
    const editor = createEditorForSource(sourceText, sourceText.indexOf(line) + 5);
    const textEditor = editor as unknown as import("vscode").TextEditor;
    mocks.activeTextEditor = editor;
    const session = createLanguageAnalysisSession(sourceText);
    const graph = mode === "B" ? await graphSemanticSnapshotFor(editor, session, 19, undefined, library, false) : null;
    if (graph) expect(graph.graph.valid).toBe(true);
    const readGraph = vi.fn(async () => graph);
    mocks.multiDocumentHost = { languageSemanticSnapshotFor: readGraph };
    const compiled = session.runtimeEvaluationSnapshot()?.compiled;
    const element = compiled?.document?.elements.find(entry => entry.name === "L");
    const index = [...(compiled?.statementMap?.elementIdByStatementIndex ?? [])].find(([, id]) => id === element?.id)?.[0];
    expect(index).toBeDefined();
    expect((await sourceTargetAvailabilityForEditorAsync(textEditor, session))?.revealInCanvas).toBe(true);
    expect(readGraph).not.toHaveBeenCalled();
    const result = await revealInCanvasSourceTargetForEditor(textEditor, session);
    expect(result).toMatchObject({ status: "resolved", value: {
      target: { kind: "statement-owner", sourceStatementIndex: index }
    } });
    if (result.status !== "resolved") throw new Error("expected local Reveal");
    expect(result.value.graphRevision).toBeNull();
  });

  it.each(["C", "A2", "A3a"] as const)("#1799 ordinary imported-root Reveal %s", async mode => {
    const { sourceText, library, geometry, start, end } = ordinaryImportCaseFor(mode);
    const editor = createEditorForSource(sourceText, sourceText.indexOf(`line ${geometry}`) + 5);
    const textEditor = editor as unknown as import("vscode").TextEditor;
    mocks.activeTextEditor = editor;
    const session = createLanguageAnalysisSession(sourceText);
    const snapshot = await graphSemanticSnapshotFor(editor, session, 9, undefined, library);
    const { compiled } = snapshot;
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const named = compiled.document?.elements.find(element => element.name === geometry);
    if (!named || !compiled.document || !compiled.statementMap || !compiled.majorVersion) throw new Error("missing ordinary root geometry");
    const runtime = session.runtimeEvaluationSnapshot();
    expect(runtime, "ordinary local session cannot evaluate imported root").toBeNull();
    expect(localRevealSourceTargetForEditor(textEditor, session)).toEqual({ status: "failed", reason: "analysis-unavailable" });
    const index = [...compiled.statementMap.elementIdByStatementIndex.entries()].find(([, id]) => id === named.id)?.[0];
    if (index === undefined) throw new Error("missing compiler statement identity");
    const mapProof = compiled.moduleMaterialization?.executionStatements.find(entry => entry.runtimeElementId === named.id);
    expect(mapProof).toMatchObject({ sourceStatementIndex: index, instancePath: [] });
    expect(mapProof?.origin).toBeUndefined();
    const lastGood = { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion };
    const evaluated = evaluateElementsReference(lastGood.document.elements, buildEvaluationOptions({
      compiledDocument: lastGood, evaluationLimitIndex: undefined
    }));
    expect(evaluated.computedGeometry.get(named.id)).toMatchObject({ kind: "line", start, end });
    expect(nuiLanguage.queryDslCanvasRevealSourceTarget({
      source: { normalizedSource: sourceText, sourceRevision: snapshot.sourceRevision },
      compiled, position: editor.document.offsetAt(editor.selection.active)
    })).toMatchObject({ status: "resolved", target: { kind: "statement-owner", sourceStatementIndex: index } });
    const graph = vi.fn(async () => snapshot);
    const canvasRuntime = projectVscodeMultiDocumentCanvasRuntime({ graph: snapshot.graph, compiled, graphRevision: 9 });
    expect(canvasRuntime).toMatchObject({ rootDocumentId: snapshot.rootDocumentId, graphRevision: 9 });
    const publication = {
      type: "multiDocumentGraphPublication" as const, status: "current" as const,
      hostDocumentUri: snapshot.rootDocumentId, documentVersion: editor.document.version,
      graph: vscodeMultiDocumentGraphSnapshot(snapshot.graph, 9), canvasRuntime
    };
    let onGraphChange: ((uri: string) => void) | undefined;
    const diagnosticState = {
      status: "current", owner: "multi-document", documentVersion: editor.document.version, rootGeneration: 1,
      snapshot: { documentVersion: editor.document.version, rootGeneration: 1, graphRevision: 9, graph: snapshot.graph, compiled, diagnostics: [] }
    };
    mocks.multiDocumentHost = {
      languageSemanticSnapshotFor: graph,
      diagnosticsStateFor: () => diagnosticState,
      onDiagnosticsChanged: listener => { onGraphChange = listener; return disposableFor(() => { onGraphChange = undefined; }); }
    };
    const revealQuery = vi.spyOn(nuiLanguage, "queryDslCanvasRevealSourceTarget");
    const graphQueries = () => revealQuery.mock.calls.filter(([args]) => args.compiled === compiled);
    const context = () => mocks.executeCommand.mock.calls.filter(
      ([command, key]) => command === "setContext" && key === VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY
    ).at(-1)?.[2];
    const feature = registerVscodeReferencePickFeature({ languageAnalysisSessionFor: () => session, ensureCanvas: () => null });
    try {
      publishVscodeMultiDocumentGraphPublication(snapshot.sourceDocumentUri, publication);
      onGraphChange?.(snapshot.sourceDocumentUri);
      const availability = await sourceTargetAvailabilityForEditorAsync(textEditor, session);
      const availabilityReads = graph.mock.calls.length;
      expect(availabilityReads, "availability only uses the settled publication").toBe(0);
      await vi.waitFor(() => expect(context(), `${mode} native menu context`).toBe(true));
      if (mode === "C") {
        const originalSelection = editor.selection;
        editor.selection = selectionAt(editor.document.getText(), sourceText.indexOf("\n\n") + 1);
        for (const listener of [...mocks.selectionListeners]) listener({ textEditor: editor });
        await vi.waitFor(() => expect(context()).toBe(false));
        editor.selection = originalSelection;
        for (const listener of [...mocks.selectionListeners]) listener({ textEditor: editor });
        await vi.waitFor(() => expect(context()).toBe(true));
      }
      expect.soft(graphQueries(), "passive context/selection refresh does not resolve graph targets").toHaveLength(0);
      const priorGraphQueries = graphQueries().length;
      const result = await revealInCanvasSourceTargetForEditor(textEditor, session);
      expect(graphQueries().length - priorGraphQueries, "explicit invocation resolves the exact graph target").toBe(1);
      expect.soft(availability?.revealInCanvas, `${mode} availability, graph reads=${availabilityReads}`).toBe(true);
      expect.soft(result, `${mode} exact explicit Reveal`).toMatchObject({
        status: "resolved", value: {
          graphRevision: snapshot.graphRevision, sourceRevision: snapshot.sourceRevision,
          target: { kind: "statement-owner", sourceStatementIndex: index },
          runtimeProjection: { candidates: [named.id] }
        }
      });
      await vi.waitFor(() => expect(context(), `${mode} native menu context`).toBe(true), { timeout: 300 });
      if (mode === "C") {
        // Replacing the publication with a foreign root cannot use a same-index candidate.
        publishVscodeMultiDocumentGraphPublication(snapshot.sourceDocumentUri, {
          ...publication, hostDocumentUri: "file:///tmp/foreign.nui"
        });
        onGraphChange?.(snapshot.sourceDocumentUri);
        await vi.waitFor(() => expect(context()).toBe(false));
        await expect(revealInCanvasSourceTargetForEditor(textEditor, session)).resolves.toMatchObject({ status: "failed" });
      }
    } finally {
      publishVscodeMultiDocumentGraphPublication(snapshot.sourceDocumentUri, {
        type: "multiDocumentGraphPublication", status: "unavailable", documentVersion: null, graph: null
      });
      feature.dispose();
      revealQuery.mockRestore();
    }
  });

  it.each([
    { variant: "imported one", imports: true, values: [30] },
    { variant: "imported two", imports: true, values: [30, 70] },
    { variant: "imported two with a same-index collision", imports: true, values: [30, 70], collision: true },
    { variant: "local two", imports: false, values: [30, 70] },
    { variant: "foreign same-index only", imports: true, values: [], collision: true },
    { variant: "local uninstantiated", imports: false, values: [] }
  ])("#2048 uses only the exact authored Module body: $variant", async ({ imports, values, collision }) => {
    const sourceText = [
      "nui 1",
      ...(imports ? ['import "./library.nui" as parts', "instance A = parts::Panel(x: 10)", "instance B = parts::Panel(x: 50)"] : []),
      "point Root = coordinate(x: 0, y: 40)",
      "module Local(x: number) {",
      "  point LocalPoint = coordinate(x: x, y: 40) // owner fallback",
      "}",
      ...values.map((value, index) => `instance LocalUse${index} = Local(x: ${value})`)
    ].join("\n");
    const library = [
      "nui 1", "export module Panel(x: number) {",
      ...Array.from({ length: collision ? 4 : 0 }, (_, index) => `  point Foreign${index} = coordinate(x: x, y: ${index + 1})`),
      "  point P = coordinate(x: x, y: 10)", "}"
    ].join("\n");
    const editor = createEditorForSource(sourceText, sourceText.indexOf("LocalPoint") + 1);
    const textEditor = editor as unknown as import("vscode").TextEditor;
    const session = createLanguageAnalysisSession(sourceText);
    mocks.activeTextEditor = editor;
    const snapshot = imports ? await graphSemanticSnapshotFor(editor, session, 9, undefined, library) : null;
    const requestGraph = vi.fn(async () => snapshot);
    const compiled = snapshot?.compiled ?? session.runtimeEvaluationSnapshot()?.compiled;
    if (!compiled?.document || !compiled.statementMap || !compiled.majorVersion) throw new Error("missing current compiler output");
    const bodyIndex = imports ? 6 : 3;
    const expectedIds = values.map((_, index) => {
      const instanceId = compiled.statementMap!.statementIdByStatementIndex!.get(bodyIndex + 2 + index);
      const ownerId = compiled.statementMap!.statementIdByStatementIndex!.get(bodyIndex);
      const materialization = compiled.moduleMaterialization!.executionStatements.find(entry =>
        entry.origin?.kind === "moduleBody" && entry.origin.sourceStatementId === ownerId &&
        entry.instancePath.length === 1 && entry.instancePath[0] === instanceId &&
        (!snapshot || String(entry.origin.sourceDocumentId) === snapshot.rootDocumentId)
      );
      if (!materialization) throw new Error("missing independently identified LocalUse body");
      return materialization.runtimeElementId;
    });
    const evaluated = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
      evaluationLimitIndex: undefined
    }));
    expect(expectedIds.map(id => evaluated.computedGeometry.get(id))).toMatchObject(
      values.map(x => ({ kind: "point", x, y: 40 }))
    );
    if (snapshot) {
      const { graph, documentVersion, rootDocumentId, graphRevision } = snapshot;
      expect(compiled.moduleMaterialization?.executionStatements.filter(entry =>
        entry.sourceStatementIndex === bodyIndex && entry.origin?.sourceDocumentId === "file:///tmp/library.nui"
      )).toHaveLength(collision ? 2 : 0);
      const runtime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision });
      expect(runtime).toBeTruthy();
      const diagnostic = {
        status: "current", owner: "multi-document", documentVersion, rootGeneration: 1,
        snapshot: { documentVersion, rootGeneration: 1, graphRevision, graph, compiled, diagnostics: [] }
      };
      mocks.multiDocumentHost = { languageSemanticSnapshotFor: requestGraph, diagnosticsStateFor: () => diagnostic };
      publishVscodeMultiDocumentGraphPublication(rootDocumentId, {
        type: "multiDocumentGraphPublication", status: "current", documentVersion,
        hostDocumentUri: rootDocumentId, graph: vscodeMultiDocumentGraphSnapshot(graph, graphRevision), canvasRuntime: runtime
      });
    }
    const query = vi.spyOn(nuiLanguage, "queryDslCanvasRevealSourceTarget");
    const resolveOwner = vi.spyOn(nuiLanguage, "sourceOwnerForRuntimeElementId");
    const feature = registerVscodeReferencePickFeature({ languageAnalysisSessionFor: () => session, ensureCanvas: () => null });
    try {
      const context = () => mocks.executeCommand.mock.calls.filter(
        ([command, key]) => command === "setContext" && key === VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY
      ).at(-1)?.[2];
      if (snapshot) expect.soft(resolveOwner).not.toHaveBeenCalled();
      const positions = [
        sourceText.indexOf("LocalPoint") + 1,
        sourceText.indexOf("y: 40) //") + 3,
        sourceText.indexOf(", y: 40) //"),
        sourceText.indexOf(" y: 40) //"),
        sourceText.indexOf("owner fallback") + 2
      ];
      for (const offset of positions) {
        query.mockClear();
        resolveOwner.mockClear();
        requestGraph.mockClear();
        editor.selection = selectionAt(editor.document.getText(), offset);
        for (const listener of mocks.selectionListeners) listener({ textEditor: editor });
        const availability = await sourceTargetAvailabilityForEditorAsync(textEditor, session);
        await vi.waitFor(() => expect(context()).not.toBeUndefined());
        if (snapshot) {
          expect.soft(requestGraph).not.toHaveBeenCalled();
          expect.soft(query.mock.calls.filter(([args]) => args.compiled === compiled)).toHaveLength(0);
          // Availability must not resolve runtime owners or populate a new
          // index. Exact ordered runtime projection belongs to invocation.
          expect.soft(resolveOwner).not.toHaveBeenCalled();
        }
        expect.soft(context(), `context at offset ${offset}`).toBe(values.length > 0);
        expect.soft(availability.revealInCanvas, `availability at offset ${offset}`).toBe(values.length > 0);
        const result = await revealInCanvasSourceTargetForEditor(textEditor, session);
        if (values.length > 0) {
          expect.soft(result, `owner at offset ${offset}`).toMatchObject({
            status: "resolved", value: {
              target: { kind: "statement-owner", sourceStatementIndex: bodyIndex },
              graphRevision: snapshot?.graphRevision ?? null,
              ...(snapshot ? { runtimeProjection: { candidates: expectedIds } } : {})
            }
          });
        } else {
          expect.soft(result).toMatchObject({ status: "failed" });
        }
      }
      if (snapshot && values.length === 2) {
        publishVscodeMultiDocumentGraphPublication(snapshot.rootDocumentId, {
          type: "multiDocumentGraphPublication", status: "current", documentVersion: editor.document.version + 1,
          hostDocumentUri: snapshot.rootDocumentId, graph: vscodeMultiDocumentGraphSnapshot(snapshot.graph, 9),
          canvasRuntime: projectVscodeMultiDocumentCanvasRuntime({ graph: snapshot.graph, compiled, graphRevision: 9 })
        });
        expect((await sourceTargetAvailabilityForEditorAsync(textEditor, session)).revealInCanvas).toBe(false);
        expect(await revealInCanvasSourceTargetForEditor(textEditor, session)).toMatchObject({ status: "failed" });
      }
    } finally {
      feature.dispose();
      resolveOwner.mockRestore();
      query.mockRestore();
      if (snapshot) publishVscodeMultiDocumentGraphPublication(snapshot.rootDocumentId, {
        type: "multiDocumentGraphPublication", status: "unavailable", documentVersion: null, graph: null
      });
    }
  });

  it.each(["instantiated", "unused current", "unused stale"] as const)("#2048 preserves semantic-reference authority in a same-document Module body (%s)", async variant => {
    const instantiated = variant === "instantiated";
    const sourceText = [
      "nui 1", 'import "./library.nui" as lib', "instance Foreign = lib::Panel(value: 90)",
      "module Local(x: number) {",
      "  point Anchor = coordinate(x: x, y: 40)",
      "  point LocalPoint = offset(from: Anchor, dx: 0, dy: 10)",
      "}", ...(instantiated ? ["instance A = Local(x: 30)", "instance B = Local(x: 70)"] : [])
    ].join("\n");
    const editor = createEditorForSource(sourceText, sourceText.lastIndexOf("Anchor") + 1);
    const textEditor = editor as unknown as import("vscode").TextEditor;
    const session = createLanguageAnalysisSession(sourceText);
    mocks.activeTextEditor = editor;
    const library = [
      "nui 1", "export module Panel(value: number) {",
      ...Array.from({ length: 3 }, (_, index) => `  point Foreign${index} = coordinate(x: value, y: ${index})`),
      "  point Collision = coordinate(x: value, y: 10)", "}"
    ].join("\n");
    const snapshot = await graphSemanticSnapshotFor(editor, session, 9, undefined, library);
    const { graph, compiled, rootDocumentId, graphRevision } = snapshot;
    const diagnostic = {
      status: "current", owner: "multi-document", documentVersion: editor.document.version, rootGeneration: 1,
      snapshot: { documentVersion: editor.document.version, rootGeneration: 1, graphRevision, graph, compiled, diagnostics: [] }
    };
    mocks.multiDocumentHost = { languageSemanticSnapshotFor: async () => snapshot, diagnosticsStateFor: () => diagnostic };
    publishVscodeMultiDocumentGraphPublication(rootDocumentId, {
      type: "multiDocumentGraphPublication", status: "current", hostDocumentUri: rootDocumentId,
      documentVersion: editor.document.version + (variant === "unused stale" ? -1 : 0),
      graph: vscodeMultiDocumentGraphSnapshot(graph, graphRevision),
      canvasRuntime: projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision })
    });
    try {
      expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      expect(compiled.moduleMaterialization?.executionStatements.filter(entry =>
        entry.sourceStatementIndex === 5 && entry.origin?.sourceDocumentId === "file:///tmp/library.nui"
      )).toHaveLength(1);
      if (!instantiated) {
        expect(nuiLanguage.queryDslCanvasRevealSourceTarget({
          source: { normalizedSource: sourceText, sourceRevision: snapshot.sourceRevision },
          compiled, position: editor.selection.active.offset
        })).toMatchObject({
          status: "resolved", target: {
            kind: "semantic", ownerSourceStatementIndex: null,
            semantic: { sourceStatementIndex: 5, referenceText: "Anchor" }
          }
        });
        expect((await sourceTargetAvailabilityForEditorAsync(textEditor, session)).revealInCanvas).toBe(false);
        expect(await revealInCanvasSourceTargetForEditor(textEditor, session)).toMatchObject({ status: "failed" });
        return;
      }
      const declaredIds = ["A", "B"].map(name => {
        const index = compiled.statements.findIndex(statement => statement.kind === "moduleInstance" && statement.name === name);
        return compiled.statementMap?.statementIdByStatementIndex?.get(index);
      });
      expect(declaredIds.every(Boolean)).toBe(true);
      const authoredBodyIds = (index: number) => declaredIds.map(instanceId => {
        const id = compiled.moduleMaterialization?.executionStatements.find(entry =>
          entry.origin?.kind === "moduleBody" && String(entry.origin.sourceDocumentId) === rootDocumentId &&
          entry.sourceStatementIndex === index && entry.instancePath.length === 1 && entry.instancePath[0] === instanceId
        )?.runtimeElementId;
        if (!id) throw new Error("missing independently identified authored owner");
        return id;
      });
      expect((await sourceTargetAvailabilityForEditorAsync(textEditor, session)).revealInCanvas).toBe(true);
      expect(await revealInCanvasSourceTargetForEditor(textEditor, session)).toMatchObject({
        status: "resolved", value: {
          graphRevision, target: { kind: "semantic", semantic: { referenceText: "Anchor" }, ownerSourceStatementIndex: 5 },
          runtimeProjection: { candidates: authoredBodyIds(4), ownerCandidates: authoredBodyIds(5) }
        }
      });
    } finally {
      publishVscodeMultiDocumentGraphPublication(rootDocumentId, {
        type: "multiDocumentGraphPublication", status: "unavailable", documentVersion: null, graph: null
      });
    }
  });

  it("#1799 resolves an ordinary root reference caret to the referenced drawable without passive graph queries", async () => {
    const { sourceText: prefix, library } = ordinaryImportCaseFor("C");
    const sourceText = prefix + "\npoint A = coordinate(x: 0, y: 0)\npoint B = offset(from: A, dx: 1, dy: 0)";
    const offset = sourceText.indexOf("from: A") + "from: ".length;
    const editor = createEditorForSource(sourceText, offset);
    const textEditor = editor as unknown as import("vscode").TextEditor;
    mocks.activeTextEditor = editor;
    const session = createLanguageAnalysisSession(sourceText);
    const snapshot = await graphSemanticSnapshotFor(editor, session, 9, undefined, library);
    const { compiled } = snapshot;
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(session.runtimeEvaluationSnapshot()).toBeNull();
    const a = compiled.document?.elements.find(element => element.name === "A");
    const b = compiled.document?.elements.find(element => element.name === "B");
    if (!a || !b) throw new Error("missing reference fixture drawables");
    expect(a.id).not.toBe(b.id);
    expect(nuiLanguage.queryDslCanvasRevealSourceTarget({
      source: { normalizedSource: sourceText, sourceRevision: snapshot.sourceRevision },
      compiled, position: offset
    })).toMatchObject({
      status: "resolved",
      target: { kind: "semantic", semantic: { kind: "geometry-reference", referenceText: "A" } }
    });

    const canvasRuntime = projectVscodeMultiDocumentCanvasRuntime({ graph: snapshot.graph, compiled, graphRevision: 9 });
    expect(canvasRuntime).toBeTruthy();
    const diagnostics = {
      status: "current", owner: "multi-document", documentVersion: editor.document.version, rootGeneration: 1,
      snapshot: { documentVersion: editor.document.version, rootGeneration: 1, graphRevision: 9, graph: snapshot.graph, compiled, diagnostics: [] }
    };
    mocks.multiDocumentHost = { languageSemanticSnapshotFor: async () => snapshot, diagnosticsStateFor: () => diagnostics };
    const revealQuery = vi.spyOn(nuiLanguage, "queryDslCanvasRevealSourceTarget");
    try {
      publishVscodeMultiDocumentGraphPublication(snapshot.sourceDocumentUri, {
        type: "multiDocumentGraphPublication", status: "current",
        hostDocumentUri: snapshot.rootDocumentId, documentVersion: editor.document.version,
        graph: vscodeMultiDocumentGraphSnapshot(snapshot.graph, 9), canvasRuntime
      });
      const feature = registerVscodeReferencePickFeature({ languageAnalysisSessionFor: () => session, ensureCanvas: () => null });
      try {
        const context = () => mocks.executeCommand.mock.calls.filter(
          ([command, key]) => command === "setContext" && key === VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY
        ).at(-1)?.[2];
        await vi.waitFor(() => expect(context()).toBe(true));
        expect((await sourceTargetAvailabilityForEditorAsync(textEditor, session)).revealInCanvas).toBe(true);
        expect(revealQuery.mock.calls.filter(([args]) => args.compiled === compiled)).toHaveLength(0);
        await expect(revealInCanvasSourceTargetForEditor(textEditor, session)).resolves.toMatchObject({
          status: "resolved", value: {
            graphRevision: 9, sourceRevision: snapshot.sourceRevision,
            target: { kind: "semantic", semantic: { referenceText: "A" } },
            runtimeProjection: { candidates: [a.id], ownerCandidates: [b.id] }
          }
        });
        expect(revealQuery.mock.calls.filter(([args]) => args.compiled === compiled)).toHaveLength(1);
      } finally {
        feature.dispose();
      }
    } finally {
      revealQuery.mockRestore();
      publishVscodeMultiDocumentGraphPublication(snapshot.sourceDocumentUri, {
        type: "multiDocumentGraphPublication", status: "unavailable", documentVersion: null, graph: null
      });
    }
  });

  it.each(["reference","declaration"] as const)("#2947 refuses a missing current graph roster row for %s without substituting an owner",async mode=>{
    const {sourceText:prefix,library}=ordinaryImportCaseFor("C");
    const sourceText=prefix+"\npoint A = coordinate(x: 0, y: 0)\npoint B = offset(from: A, dx: 1, dy: 0)";
    const offset=mode==="reference"?sourceText.indexOf("from: A")+"from: ".length:sourceText.indexOf("point A")+1;
    const editor=createEditorForSource(sourceText,offset);
    const textEditor=editor as unknown as import("vscode").TextEditor;
    mocks.activeTextEditor=editor;
    const session=createLanguageAnalysisSession(sourceText);
    const snapshot=await graphSemanticSnapshotFor(editor,session,9,undefined,library);
    const {compiled}=snapshot;
    const a=compiled.document?.elements.find(element=>element.name==="A");
    const b=compiled.document?.elements.find(element=>element.name==="B");
    const materialization=compiled.moduleMaterialization;
    if(!a||!b||!materialization)throw Error("Missing exact ordinary owners");
    const canvasRuntime=projectVscodeMultiDocumentCanvasRuntime({graph:snapshot.graph,compiled,graphRevision:9});
    const diagnostics={status:"current",owner:"multi-document",documentVersion:editor.document.version,rootGeneration:1,
      snapshot:{documentVersion:editor.document.version,rootGeneration:1,graphRevision:9,graph:snapshot.graph,compiled,diagnostics:[]}};
    mocks.multiDocumentHost={languageSemanticSnapshotFor:async()=>snapshot,diagnosticsStateFor:()=>diagnostics};
    publishVscodeMultiDocumentGraphPublication(snapshot.sourceDocumentUri,{type:"multiDocumentGraphPublication",status:"current",
      hostDocumentUri:snapshot.rootDocumentId,documentVersion:editor.document.version,graph:vscodeMultiDocumentGraphSnapshot(snapshot.graph,9),canvasRuntime});
    try{
      const healthy=await revealInCanvasSourceTargetForEditor(textEditor,session);
      expect(healthy).toMatchObject({status:"resolved",value:{runtimeProjection:{candidates:[a.id],...(mode==="reference"?{ownerCandidates:[b.id]}:{})}}});
      compiled.moduleMaterialization={...materialization,executionStatements:materialization.executionStatements.filter(row=>row.runtimeElementId!==a.id)};
      // Both the authored statement map and healthy reader survive. Neither
      // can substitute for the missing referenced execution occurrence.
      const corrupt=await revealInCanvasSourceTargetForEditor(textEditor,session);
      if(mode==="reference")expect(corrupt).toMatchObject({status:"resolved",value:{runtimeProjection:{candidates:[null],ownerCandidates:[]}}});
      else expect(corrupt).toEqual({status:"failed",reason:"no-target"});
    }finally{
      compiled.moduleMaterialization=materialization;
      publishVscodeMultiDocumentGraphPublication(snapshot.sourceDocumentUri,{type:"multiDocumentGraphPublication",status:"unavailable",documentVersion:null,graph:null});
    }
  });

  it("#3302 local Source container declaration uses local authority without requesting graph availability", async () => {
    const sourceText = [
      "nui 1", "namespace Outer {", "  line L=segment(start:(0,0),end:(10,0))",
      "}", "group Set=Outer::*", "", "group Empty=[]", ""
    ].join("\n");
    const editor = createEditorForSource(sourceText, sourceText.indexOf("namespace Outer")+10);
    const textEditor = editor as unknown as vscode.TextEditor;
    mocks.activeTextEditor = editor;
    const languageSession = createLanguageAnalysisSession(sourceText);
    const graph = vi.fn(async()=>null);
    mocks.multiDocumentHost={languageSemanticSnapshotFor:graph};
    const feature=registerVscodeReferencePickFeature({languageAnalysisSessionFor:()=>languageSession,ensureCanvas:()=>null});
    const context=()=>mocks.executeCommand.mock.calls.filter(([command,key])=>
      command==="setContext"&&key===VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY).at(-1)?.[2];
    try {
      for(const [fragment,offset,kind,name] of [["namespace Outer",10,"namespace","Outer"],["group Set",6,"geometrySet","Set"],
        ["group Empty",6,"geometrySet","Empty"]] as const){
        editor.selection=selectionAt(sourceText,sourceText.indexOf(fragment)+offset);
        for(const listener of mocks.selectionListeners)listener({textEditor:editor});
        await vi.waitFor(()=>expect(context()).toBe(true));
        graph.mockClear();
        expect((await sourceTargetAvailabilityForEditorAsync(textEditor,languageSession)).revealInCanvas).toBe(true);
        expect(graph).not.toHaveBeenCalled();
        const local=await revealInCanvasSourceTargetForEditor(textEditor,languageSession);
        expect(local).toMatchObject({status:"resolved",value:{graphRevision:null,target:{kind:"container-declaration",containerKind:kind,name}}});
        if(local.status!=="resolved")throw Error("No local read-only authority");
        expect(local.value.runtimeProjection).toBeUndefined();
        expect(local.value.containerProjection).toBeUndefined();
      }
      editor.selection=selectionAt(sourceText,sourceText.indexOf("\n\ngroup Empty")+1);
      for(const listener of mocks.selectionListeners)listener({textEditor:editor});
      await vi.waitFor(()=>expect(context()).toBe(false));
      expect(await revealInCanvasSourceTargetForEditor(textEditor,languageSession)).toMatchObject({status:"failed",reason:"no-target"});
    } finally {
      feature.dispose();
    }
  });

  it("#2056 receiving Module declaration context uses only the current root-qualified roster", async () => {
    const sourceText = [
      "nui 1", 'import "./library.nui" as lib', "module Local(value: number) {",
      "  line Edge = segment(start: (value, 0), end: (value, 20))", "}",
      "instance Left = Local(value: 10)", "instance External = lib::Panel(value: 90)", "",
      "point Ordinary = coordinate(x: 0, y: 0)"
    ].join("\n");
    const editor = createEditorForSource(sourceText, sourceText.indexOf("instance Left") + 9);
    const textEditor = editor as unknown as vscode.TextEditor;
    mocks.activeTextEditor = editor;
    const session = createLanguageAnalysisSession(sourceText);
    const library = ["nui 1","export module Panel(value: number) {","  point A = coordinate(x: value, y: 1)",
      "  point B = coordinate(x: value, y: 2)","  point C = coordinate(x: value, y: 3)",
      "  point D = coordinate(x: value, y: 4)","  point E = coordinate(x: value, y: 5)","}"].join("\n");
    const snapshot = await graphSemanticSnapshotFor(editor, session, 9, undefined, library);
    const { compiled, graph, rootDocumentId, graphRevision } = snapshot;
    const diag = { status:"current", owner:"multi-document", documentVersion:editor.document.version, rootGeneration:1,
      snapshot:{documentVersion:editor.document.version,rootGeneration:1,graphRevision,graph,compiled,diagnostics:[]} };
    const readGraph = vi.fn(async () => snapshot);
    mocks.multiDocumentHost = { languageSemanticSnapshotFor: readGraph, diagnosticsStateFor: () => diag };
    const publication = { type:"multiDocumentGraphPublication" as const, status:"current" as const,
      documentVersion:editor.document.version, hostDocumentUri:rootDocumentId,
      graph:vscodeMultiDocumentGraphSnapshot(graph,graphRevision),
      canvasRuntime:projectVscodeMultiDocumentCanvasRuntime({graph,compiled,graphRevision}) };
    const select = (fragment: string, offset: number) => {
      editor.selection = selectionAt(sourceText, sourceText.indexOf(fragment) + offset);
    };
    const availability = () => sourceTargetAvailabilityForEditorAsync(textEditor,session);
    const feature = registerVscodeReferencePickFeature({ languageAnalysisSessionFor:()=>session,ensureCanvas:()=>null });
    try {
      publishVscodeMultiDocumentGraphPublication(snapshot.sourceDocumentUri, publication);
      for (const name of ["Left", "External"]) {
        select("instance " + name,9);
        const index = compiled.statements.findIndex(statement => statement.kind==="moduleInstance" && statement.name===name);
        const row = compiled.moduleMaterialization?.executionStatements.find(entry =>
          entry.sourceStatementIndex===index && entry.origin?.kind==="moduleInstance" && entry.origin.sourceDocumentId===rootDocumentId);
        expect(row).toBeDefined();
        expect(compiled.statementMap?.elementIdByStatementIndex.get(index)).toBeUndefined();
        expect((await availability()).revealInCanvas).toBe(true);
        expect(await revealInCanvasSourceTargetForEditor(textEditor,session)).toMatchObject({
          status:"resolved",value:{runtimeProjection:{candidates:[row!.runtimeElementId]}}
        });
      }
      select("point Ordinary",6);
      expect((await availability()).revealInCanvas).toBe(true);
      select("\n\npoint Ordinary",1);
      expect((await availability()).revealInCanvas).toBe(false);
      // With a local receiving instance, an unverified foreign/stale publication
      // must not grant its same-index instance through the imported document.
      select("instance Left",9);
      publishVscodeMultiDocumentGraphPublication(snapshot.sourceDocumentUri, {...publication,hostDocumentUri:"file:///tmp/foreign.nui"});
      expect((await availability()).revealInCanvas).toBe(false);
      publishVscodeMultiDocumentGraphPublication(snapshot.sourceDocumentUri, {...publication,documentVersion:editor.document.version+1});
      expect((await availability()).revealInCanvas).toBe(false);
      publishVscodeMultiDocumentGraphPublication(snapshot.sourceDocumentUri, publication);
      expect((await availability()).revealInCanvas).toBe(true);
    } finally {
      feature.dispose();
      publishVscodeMultiDocumentGraphPublication(snapshot.sourceDocumentUri,{
        type:"multiDocumentGraphPublication",status:"unavailable",documentVersion:null,graph:null
      });
    }
  });

  it("publishes Reveal availability from the exact graph semantic snapshot for an imported caller", async () => {
    const moduleSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance Direct = lib::Panel(value: 20)"
    ].join("\n");
    const editor = createEditorForSource(moduleSource, moduleSource.indexOf("Direct"));
    mocks.activeTextEditor = editor;
    const languageSession = createLanguageAnalysisSession(moduleSource);
    const semanticSnapshot = await graphSemanticSnapshotFor(editor, languageSession);
    mocks.multiDocumentHost = {
      languageSemanticSnapshotFor: vi.fn(async () => semanticSnapshot)
    };

    const materialized = semanticSnapshot.compiled.moduleMaterialization!.executionStatements;
    const rootDirect = materialized.find((entry) =>
      entry.type === "moduleInstance" &&
      entry.sourceStatementIndex === 2 &&
      String(entry.origin?.sourceDocumentId) === semanticSnapshot.rootDocumentId
    );
    const dependencyCollision = materialized.find((entry) =>
      entry.sourceStatementIndex === 2 &&
      String(entry.origin?.sourceDocumentId) === "file:///tmp/library.nui"
    );
    expect(rootDirect).toBeDefined();
    expect(dependencyCollision).toBeDefined();
    expect(rootDirect!.runtimeElementId).not.toBe(dependencyCollision!.runtimeElementId);

    const resolved = await revealInCanvasSourceTargetForEditor(editor, languageSession);
    expect(resolved.status).toBe("resolved");
    if (resolved.status !== "resolved") return;
    expect(resolved.value.target).toEqual({
      kind: "statement-owner",
      sourceStatementIndex: 2
    });
    expect(resolved.value.runtimeProjection).toEqual({
      candidates: [rootDirect!.runtimeElementId]
    });
    expect(resolved.value.runtimeProjection!.candidates).toHaveLength(1);
    expect(resolved.value.runtimeProjection!.candidates).toContain(rootDirect!.runtimeElementId);
    expect(resolved.value.runtimeProjection!.candidates).not.toContain(dependencyCollision!.runtimeElementId);
    expect(resolved.value.graphRevision).not.toBeNull();
    await expect(sourceTargetAvailabilityForEditorAsync(editor, languageSession)).resolves.toMatchObject({
      revealInCanvas: true
    });

    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas: () => null
    });

    await vi.waitFor(() => {
      expect(mocks.executeCommand).toHaveBeenCalledWith(
        "setContext",
        "nuinuiCAD.revealInCanvasSourceTarget",
        true
      );
    });
    feature.dispose();
  });

  it("keeps a graph-required Reveal target unavailable when the graph semantic snapshot is unusable", async () => {
    const moduleSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance Direct = lib::Panel(value: 20)"
    ].join("\n");
    const editor = createEditorForSource(moduleSource, moduleSource.indexOf("Direct"));
    mocks.activeTextEditor = editor;
    const languageSession = await graphRequiredLocalSessionFor(editor, moduleSource);
    mocks.multiDocumentHost = {
      languageSemanticSnapshotFor: vi.fn(async () => null)
    };
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas: () => null
    });

    await flush();
    const revealContextValues = mocks.executeCommand.mock.calls
      .filter(([command, key]) => command === "setContext" && key === "nuinuiCAD.revealInCanvasSourceTarget")
      .map(([, , value]) => value);
    expect(revealContextValues.at(-1)).toBe(false);
    feature.dispose();
  });

  it("does not let a stale graph availability result overwrite a newer Source context", async () => {
    const moduleSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance Direct = lib::Panel(value: 20)"
    ].join("\n");
    const editor = createEditorForSource(moduleSource, moduleSource.indexOf("Direct"));
    mocks.activeTextEditor = editor;
    const languageSession = createLanguageAnalysisSession(moduleSource);
    const resolvers: Array<(snapshot: unknown) => void> = [];
    mocks.multiDocumentHost = {
      languageSemanticSnapshotFor: vi.fn(() => new Promise((resolve) => resolvers.push(resolve)))
    };
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas: () => null
    });

    editor.selection = selectionAt(editor.document.getText(), 0);
    for (const listener of [...mocks.selectionListeners]) listener({ textEditor: editor });
    await flush();
    const staleSnapshot = await graphSemanticSnapshotFor(editor, languageSession);
    resolvers[0]?.(staleSnapshot);
    await flush();

    expect(mocks.executeCommand).toHaveBeenCalledWith(
      "setContext",
      "nuinuiCAD.revealInCanvasSourceTarget",
      false
    );
    feature.dispose();
  });

  it("does not enumerate Pick targets or recompute local availability for an identical editor revision and selection", async () => {
    const editor = createEditor();
    mocks.activeTextEditor = editor;
    const languageSession = createLanguageAnalysisSession(source);
    const pickResolution = vi.spyOn(nuiLanguage, "queryDslReferencePickTargetResolution");
    const revealQuery = vi.spyOn(nuiLanguage, "queryDslCanvasRevealSourceTarget");
    const outputRevealQuery = vi.spyOn(nuiLanguage, "queryDslOutputPreviewRevealSourceTarget");
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas: () => null
    });

    await flush();
    expect(pickResolution).not.toHaveBeenCalled();
    expect(revealQuery).toHaveBeenCalledTimes(1);
    expect(outputRevealQuery).toHaveBeenCalledTimes(1);
    expect(mocks.executeCommand.mock.calls.filter(([command]) => command === "setContext")).toHaveLength(3);

    for (const listener of [...mocks.selectionListeners]) listener({ textEditor: editor });
    await flush();

    expect(pickResolution).not.toHaveBeenCalled();
    expect(revealQuery).toHaveBeenCalledTimes(1);
    expect(outputRevealQuery).toHaveBeenCalledTimes(1);
    expect(mocks.executeCommand.mock.calls.filter(([command]) => command === "setContext")).toHaveLength(3);

    feature.dispose();
    pickResolution.mockRestore();
    revealQuery.mockRestore();
    outputRevealQuery.mockRestore();
  });

  it("discards graph availability after a Source revision changes while the graph request is pending", async () => {
    const moduleSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance Direct = lib::Panel(value: 20)"
    ].join("\n");
    const { editor, setDocument } = createMutableEditor(moduleSource);
    editor.selection = selectionAt(editor.document.getText(), moduleSource.indexOf("Direct"));
    mocks.activeTextEditor = editor;
    const languageSession = createLanguageAnalysisSession(moduleSource);
    const resolvers: Array<(snapshot: unknown) => void> = [];
    mocks.multiDocumentHost = {
      languageSemanticSnapshotFor: vi.fn(() => new Promise((resolve) => resolvers.push(resolve)))
    };
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas: () => null
    });

    await flush();
    expect(resolvers).toHaveLength(1);
    const staleSnapshot = await graphSemanticSnapshotFor(editor, languageSession);

    const editedSource = `${moduleSource}\n// newer source revision`;
    setDocument(editedSource, editor.document.version + 1);
    for (const listener of [...mocks.documentChangeListeners]) {
      listener({ document: editor.document, contentChanges: [{}] });
    }
    await flush();
    expect(resolvers).toHaveLength(2);
    const currentSnapshot = await graphSemanticSnapshotFor(editor, languageSession);
    resolvers[1]?.(currentSnapshot);
    await flush();
    resolvers[0]?.(staleSnapshot);
    await flush();

    const revealValues = mocks.executeCommand.mock.calls
      .filter(([command, key]) => command === "setContext" && key === "nuinuiCAD.revealInCanvasSourceTarget")
      .map(([, , value]) => value);
    expect(revealValues.at(-1)).toBe(true);
    expect(revealValues.filter((value) => value === true)).toHaveLength(1);

    feature.dispose();
  });

  it("discards graph availability after the active Source editor changes", async () => {
    const importedSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance Direct = lib::Panel(value: 20)"
    ].join("\n");
    const importedEditor = createEditorForSource(importedSource, importedSource.indexOf("Direct"));
    const inactiveSource = "nui 1\n// no reveal target";
    const inactiveEditor = createEditorForSource(inactiveSource, 0);
    const importedSession = createLanguageAnalysisSession(importedSource);
    const inactiveSession = createLanguageAnalysisSession(inactiveSource);
    mocks.activeTextEditor = importedEditor;
    const resolvers: Array<(snapshot: unknown) => void> = [];
    mocks.multiDocumentHost = {
      languageSemanticSnapshotFor: vi.fn(() => new Promise((resolve) => resolvers.push(resolve)))
    };
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: (document) =>
        document === importedEditor.document ? importedSession : inactiveSession,
      ensureCanvas: () => null
    });

    await flush();
    expect(resolvers).toHaveLength(1);
    const staleSnapshot = await graphSemanticSnapshotFor(importedEditor, importedSession);
    mocks.activeTextEditor = inactiveEditor;
    for (const listener of [...mocks.activeEditorListeners]) listener(inactiveEditor);
    await flush();
    resolvers[0]?.(staleSnapshot);
    await flush();

    const revealValues = mocks.executeCommand.mock.calls
      .filter(([command, key]) => command === "setContext" && key === "nuinuiCAD.revealInCanvasSourceTarget")
      .map(([, , value]) => value);
    expect(revealValues.at(-1)).toBe(false);
    expect(revealValues).not.toContain(true);

    feature.dispose();
  });

  it.each(["Source invalidation", "active editor switching"])(
    "reapplies the latest false context after an obsolete true write completes (%s)",
    async (invalidation) => {
      const importedSource = [
        "nui 1",
        "import \"./library.nui\" as lib",
        "instance Direct = lib::Panel(value: 20)"
      ].join("\n");
      const inactiveSource = "nui 1\n// no reveal target";
      const mutable = invalidation === "Source invalidation"
        ? createMutableEditor(importedSource)
        : null;
      const importedEditor = mutable?.editor ?? createEditorForSource(importedSource, importedSource.indexOf("Direct"));
      importedEditor.selection = selectionAt(importedEditor.document.getText(), importedSource.indexOf("Direct"));
      const inactiveEditor = createEditorForSource(inactiveSource, 0);
      const importedSession = createLanguageAnalysisSession(importedSource);
      const inactiveSession = createLanguageAnalysisSession(inactiveSource);
      mocks.activeTextEditor = importedEditor;
      const graphResolvers: Array<(snapshot: unknown) => void> = [];
      mocks.multiDocumentHost = {
        languageSemanticSnapshotFor: vi.fn(() => new Promise((resolve) => graphResolvers.push(resolve)))
      };
      const revealWrite = deferredFor<void>();
      const revealWriteOrder: string[] = [];
      mocks.executeCommand.mockImplementation((command, contextKey, value) => {
        if (command === "setContext" && contextKey === VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY) {
          if (value === true) {
            revealWriteOrder.push("start:true");
            return revealWrite.promise.then(() => {
              revealWriteOrder.push("complete:true");
            });
          }
          if (value === false) revealWriteOrder.push("write:false");
        }
        return Promise.resolve(undefined);
      });
      const feature = registerVscodeReferencePickFeature({
        languageAnalysisSessionFor: (document) =>
          document === importedEditor.document ? importedSession : inactiveSession,
        ensureCanvas: () => null
      });

      try {
        await flush();
        expect(graphResolvers).toHaveLength(1);
        expect(mocks.executeCommand.mock.calls.filter(([command]) => command === "setContext")).toHaveLength(3);
        revealWriteOrder.length = 0;

        const graphSnapshot = await graphSemanticSnapshotFor(importedEditor, importedSession);
        graphResolvers[0]?.(graphSnapshot);
        await vi.waitFor(() => expect(revealWriteOrder).toEqual(["start:true"]));
        expect(mocks.executeCommand.mock.calls
          .filter(([command, key]) => command === "setContext" && key === VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY)
          .map(([, , value]) => value)).toEqual([false, true]);
        for (const listener of [...mocks.selectionListeners]) listener({ textEditor: importedEditor });
        await flush();
        expect(revealWriteOrder).toEqual(["start:true"]);

        if (mutable) {
          mutable.setDocument(inactiveSource, importedEditor.document.version + 1);
          importedEditor.selection = selectionAt(importedEditor.document.getText(), 0);
          for (const listener of [...mocks.documentChangeListeners]) {
            listener({ document: importedEditor.document, contentChanges: [{}] });
          }
        } else {
          mocks.activeTextEditor = inactiveEditor;
          for (const listener of [...mocks.activeEditorListeners]) listener(inactiveEditor);
        }
        await flush();
        expect(revealWriteOrder).toEqual(["start:true"]);

        revealWrite.resolve(undefined);
        await vi.waitFor(() => expect(revealWriteOrder).toEqual([
          "start:true",
          "complete:true",
          "write:false"
        ]));
        await vi.waitFor(() => expect(mocks.executeCommand.mock.calls
          .filter(([command]) => command === "setContext")).toHaveLength(9));
        const revealValues = mocks.executeCommand.mock.calls
          .filter(([command, key]) => command === "setContext" && key === VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY)
          .map(([, , value]) => value);
        expect(revealValues).toEqual([false, true, false]);
      } finally {
        revealWrite.resolve(undefined);
        feature.dispose();
      }
    }
  );

  it("recomputes context availability when incomplete Source becomes valid", async () => {
    const incompleteSource = "nui 1\npoint P = coordinate(x: 10, y: ";
    const validSource = "nui 1\npoint P = coordinate(x: 10, y: 20)   ";
    const { editor, setDocument } = createMutableEditor(incompleteSource);
    editor.selection = selectionAt(editor.document.getText(), incompleteSource.length);
    mocks.activeTextEditor = editor;
    const languageSession = createLanguageAnalysisSession(incompleteSource);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas: () => null
    });

    await flush();
    const initialRevealValues = mocks.executeCommand.mock.calls
      .filter(([command, key]) => command === "setContext" && key === "nuinuiCAD.revealInCanvasSourceTarget")
      .map(([, , value]) => value);
    expect(initialRevealValues.at(-1)).toBe(false);

    setDocument(validSource, editor.document.version + 1);
    editor.selection = selectionAt(editor.document.getText(), validSource.length);
    for (const listener of [...mocks.documentChangeListeners]) {
      listener({ document: editor.document, contentChanges: [{}] });
    }
    await flush();
    expect(languageSession.getSource()).toBe(validSource);
    expect(sourceTargetAvailabilityForEditor(editor, languageSession)).toMatchObject({
      revealInCanvas: true
    });
    await vi.waitFor(() => expect(mocks.executeCommand).toHaveBeenCalledWith(
      "setContext",
      "nuinuiCAD.revealInCanvasSourceTarget",
      true
    ));
    const currentPickValues = mocks.executeCommand.mock.calls
      .filter(([command, key]) => command === "setContext" && key === VSCODE_REFERENCE_PICK_CONTEXT_KEY)
      .map(([, , value]) => value);
    expect(currentPickValues.at(-1)).toBe(true);
    feature.dispose();
  });

  it("projects the Reference Pick context for supported Source with an unfinished multiline Module argument", async () => {
    const moduleSource = [
      "nui 1",
      "module M(broad: path) {",
      "}",
      "instance X = M(",
      "broad: ,",
      ")"
    ].join("\n");
    const position = moduleSource.lastIndexOf("broad: ") + "broad: ".length;
    const editor = createEditorForSource(moduleSource, position);
    mocks.activeTextEditor = editor;
    const languageSession = createLanguageAnalysisSession(moduleSource);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas: () => null
    });

    await flush();
    expect(mocks.executeCommand).toHaveBeenCalledWith(
      "setContext",
      VSCODE_REFERENCE_PICK_CONTEXT_KEY,
      true
    );

    feature.dispose();
  });

  it("derives the Source context key from the supported file-backed Source surface", async () => {
    const editor = createEditor();
    mocks.activeTextEditor = editor;
    const languageSession = createLanguageAnalysisSession(source);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas: () => null
    });

    await flush();
    expect(mocks.executeCommand).toHaveBeenCalledWith(
      "setContext",
      VSCODE_REFERENCE_PICK_CONTEXT_KEY,
      true
    );

    editor.selection = selectionAt(editor.document.getText(), 0);
    for (const listener of [...mocks.selectionListeners]) listener({ textEditor: editor });
    await flush();
    expect(mocks.executeCommand).toHaveBeenLastCalledWith(
      "setContext",
      VSCODE_REFERENCE_PICK_CONTEXT_KEY,
      true
    );

    feature.dispose();
  });

  it("#1897 refuses Pick from a Source caret without a target", async () => {
    const editor = createEditor();
    editor.selection = selectionAt(editor.document.getText(), 0);
    mocks.activeTextEditor = editor;
    const languageSession = createLanguageAnalysisSession(source);
    const { panel } = createPanel();
    const bridge = createBridge();
    mocks.bridgeFactory.mockReturnValue(bridge);
    mocks.showTextDocument.mockResolvedValue(editor);
    const ensureCanvas = vi.fn(() => ({ document: editor.document, panel, isAuthoritativeReady: () => true }));
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas
    });

    const command = mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID);
    if (!command) throw new Error("reference pick command was not registered");
    await command();

    expect(ensureCanvas).not.toHaveBeenCalled();
    expect(mocks.bridgeFactory).not.toHaveBeenCalled();
    expect(bridge.start).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();

    feature.dispose();
  });

  it("starts target-bound Pick for the exported generated-input fixture with exact Source proof", async () => {
    const source = generatedInputFixture;
    const targetStart = source.indexOf("[input]");
    const inputStart = targetStart + 1;
    const caret = inputStart + 2;
    const editor = createEditorForSource(source, caret);
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(source);
    const sourceSnapshot = { normalizedSource: source, sourceRevision: languageSession.getSourceRevision() };
    const semantic = currentCompiledSemanticSnapshotFor(languageSession, sourceSnapshot);
    if (!semantic) throw new Error("genuine language analysis snapshot was unavailable");
    const target = queryDslReferencePickTarget({
      source: sourceSnapshot,
      position: caret,
      semantic: { sourceRevision: semantic.sourceRevision, sourceText: source, compiled: semantic.compiled }
    });
    if (!target) throw new Error("exported construction target did not resolve from the session analysis");
    const expectedProof = referencePickTargetProofFor(source, target);
    const { panel } = createPanel();
    const bridge = createBridge();
    mocks.bridgeFactory.mockReturnValue(bridge);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas: () => ({ document: editor.document, panel, isAuthoritativeReady: () => true })
    });

    const command = mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID);
    if (!command) throw new Error("reference pick command was not registered");
    await command();

    const options = mocks.bridgeFactory.mock.calls[0]?.[0];
    expect(options).toMatchObject({
      editor,
      languageAnalysisSession: languageSession,
      normalizedSourceOffset: targetStart,
      expectedTargetProof: expectedProof
    });
    expect(options?.browse).toBeUndefined();
    expect(expectedProof).toMatchObject({
      expectedGeometryInterface: "path",
      role: "geometry",
      multiplicity: "multiple",
      range: { from: targetStart, to: targetStart + "[input]".length },
      oldText: "[input]"
    });
    expect(source.slice(expectedProof?.sourceAnchor.statementRange.from, expectedProof?.sourceAnchor.statementRange.to).trimStart())
      .toContain("line Use = offset(");
    const slot = semantic.compiled.moduleSemanticAnalysis?.definitions.find(definition => definition.name === "Draft")
      ?.sourceExportEntries?.find(entry => entry.name === "Use");
    const statementIndex = semantic.compiled.statements.findIndex(statement =>
      statement.kind === "element" && statement.name === "Use");
    expect(slot).toMatchObject({ targetStatementIndex: statementIndex });
    expect(statementIndex).toBeGreaterThan(0);
    expect(editor.selection.active.offset).toBe(caret);
    expect(bridge.start).toHaveBeenCalledTimes(1);

    feature.dispose();
  });

  it("resolves ambiguous same-line Source targets with native Quick Pick before Canvas", async () => {
    const ambiguousSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "point P = offset(from: A, dx: 0, dy: 0)"
    ].join("\n");
    const editor = createEditorForSource(ambiguousSource, ambiguousSource.lastIndexOf("point P"));
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(ambiguousSource);
    const authority=await createStaticGraphCommandFixture(editor,languageSession);
    const { panel } = createPanel();
    const bridge = createBridge();
    mocks.bridgeFactory.mockReturnValue(bridge);
    mocks.showQuickPick.mockImplementation(async (items: readonly { target: unknown }[]) => items[1]);
    const ensureCanvas = vi.fn(() => ({
      document: editor.document,
      panel,
      isAuthoritativeReady: () => true,verifyPreparedGraph:authority.verifyPreparedGraph
    }));
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      rustTransport:authority.rustTransport,
      ensureCanvas
    });

    await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)?.();
    await vi.waitFor(()=>expect(mocks.bridgeFactory).toHaveBeenCalled());

    expect(mocks.showQuickPick).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ label: "A" })]),
      expect.objectContaining({
        placeHolder: "Choose a Source target to pick from Canvas",
        matchOnDescription: true,
        matchOnDetail: true,
        ignoreFocusOut: true
      })
    );
    expect(ensureCanvas).toHaveBeenCalledTimes(1);
    expect(mocks.bridgeFactory).toHaveBeenCalledWith(expect.objectContaining({
      normalizedSourceOffset: ambiguousSource.indexOf("0", ambiguousSource.indexOf("dx:")),
      expectedTargetProof: expect.objectContaining({ oldText: "0" })
    }));
    expect(bridge.start).toHaveBeenCalledTimes(1);

    feature.dispose();
  });

  it.each([false, true])("#2545 registered Pick writes one native edit and undoes it (imported=%s)", async (imported) => {
    const text = [
      "nui 1", ...(imported ? ['import "./parts.nui" as parts', "instance P = parts::Panel(value: 20)"] : []),
      "line L = segment(start: (0, 0), end: (15, 0))", "path Path = from(source: L)",
      "point B = coordinate(x: 4, y: 0)", "point Out = tangentOffset(line: , base: B, distance: 3)"
    ].join("\n");
    const offset = text.indexOf("line: ,") + "line: ".length;
    let value = text;
    const document = pickDocumentFor(() => value);
    document.positionAt = position => selectionAt(value, position).active;
    const editor = editorForDocument(document, offset);
    const uri = document.uri.toString();
    const history: string[] = [];
    const edit = vi.fn<vscode.TextEditor["edit"]>(async (apply, options) => {
      expect(options).toEqual({ undoStopBefore: true, undoStopAfter: true });
      const replace = vi.fn((range: vscode.Range, replacement: string) => {
        history.push(value);
        value = value.slice(0, document.offsetAt(range.start)) + replacement + value.slice(document.offsetAt(range.end));
        document.version += 1;
      });
      apply({ replace } as unknown as vscode.TextEditorEdit);
      expect(replace).toHaveBeenCalledTimes(1);
      return true;
    });
    editor.edit = edit;
    const undo = () => {
      const oldValue = history.pop();
      if (oldValue === undefined) return false;
      value = oldValue;
      document.version += 1;
      return true;
    };
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const language = createLanguageAnalysisSession(text);
    const { panel, webviewListeners } = createPanel();
    let dependenciesUnchanged = true;
    const graphFor = (normalizedSource: string, sourceRevision: number) => buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: documentIdFromHost(uri), sourceRevision, normalizedSource },
      loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: documentIdFromHost("file:///tmp/parts.nui"),
        normalizedSource: importedCallerLibrarySource, savedSourceFingerprint: savedSourceFingerprintFromHost("parts")
      } }) },
      declarationContributors: [moduleDeclarationContributor]
    });
    const compileGraph = (graph: MultiDocumentImportGraph<unknown>) => {
      const artifact = graph.nodes.get(graph.rootDocumentId)!.artifact;
      return compileDslDocument(graph.rootSource.normalizedSource, {
        preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
        sourceRevision: graph.rootSource.sourceRevision,
        moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
      });
    };
    const preparedFor = (compiled: nuiLanguage.CompiledDslDocument) => {
      if (!isLastGoodDslDocument(compiled)) throw new Error("Expected valid Source");
      return prepareRustEvaluation(compiled.document.elements,
        buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex }));
    };
    const rust = createProvisionedReferencePickRustClient();
    let cached:Awaited<ReturnType<typeof draftSemantic>>|undefined;
    async function draftSemantic(){
      const sourceRevision=language.getSourceRevision();
      const graph=await graphFor(text,sourceRevision);
      const compiled=compileGraph(graph);
      expect(graph.valid).toBe(true);expect(compiled.unassignedReferenceDraft).toBeTruthy();
      return {sourceDocumentUri:uri,rootDocumentId:uri,documentVersion:document.version,
        sourceText:text,sourceRevision,graphRevision:9,compiled};
    }
    const recover=vi.fn(async()=>dependenciesUnchanged?(cached??=await draftSemantic()):null);
    const verifyPreparedGraph=async()=>dependenciesUnchanged?()=>dependenciesUnchanged:null;
    const verifyUnassignedReferencePickCompletion=async(_document:unknown,plan:{range:{from:number;to:number};replacement:string})=>{
      if(!dependenciesUnchanged)return false;
      const completed=text.slice(0,plan.range.from)+plan.replacement+text.slice(plan.range.to);
      const candidate=compileGraph(await graphFor(completed,language.getSourceRevision()+1));
      const prepared=preparedFor(candidate);
      return prepared.rustEligible&&(await rust.evaluateInput(prepared.input)).errors.length===0;
    };
    mocks.multiDocumentHost=imported?{languageSemanticSnapshotFor:async()=>null,unassignedReferencePickSemanticSnapshotFor:recover,
      verifyUnassignedReferencePickCompletion,privateRecoveryReferencePickGraphFor:async()=>null}:null;
    const bridgeFactory = (await vi.importActual<typeof import("./referencePickSourceBridge")>("./referencePickSourceBridge")).createVscodeReferencePickSourceBridge;
    mocks.bridgeFactory.mockImplementation(bridgeFactory);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => language, rustTransport: input => rust.evaluateInput(input),
      ensureCanvas: () => ({ document, panel, isAuthoritativeReady: () => true,...(imported?{verifyPreparedGraph}:{}) })
    });
    const emit = async (message: unknown) => {
      for (const listener of [...webviewListeners]) listener(message);
      await flush();
    };
    const start = async () => {
      panel.webview.postMessage.mockClear();
      panel.reveal.mockClear();
      panel.webview.postMessage.mockResolvedValue(true);
      const request = await runAndWaitForCommandPickStart(panel);
      expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "referencePickStartRequest" }));
      expect(panel.webview.postMessage.mock.calls.find(([item]) => item.type === "referencePickStartRequest")?.[0]).toBe(request);
      let result = request.graphSnapshot?.result;
      if (!result) {
        const source = { normalizedSource: text, sourceRevision: language.getSourceRevision() };
        const compiled = currentCompiledSemanticSnapshotFor(language, source)!.compiled;
        const projected = projectIncompleteReferencePickCandidate({ source, compiled, request })!;
        expect(projected).toBeTruthy();
        const input = preparedFor(projected);
        const evaluation = evaluationPayloadToResult(await rust.evaluateInput(input.input));
        const local = startVscodeReferencePickCanvasSession({
          request, source, compiled, evaluation, authoritativeDocumentUri: uri, authoritativeDocumentVersion: document.version,
          evaluationIsCurrent: false, candidateSnapshot: {
            source: { normalizedSource: projected.spans.sourceMap.source, sourceRevision: projected.spans.sourceMap.sourceRevision },
            compiled: projected, evaluation
          }
        }).result;
        if (local.status !== "started") throw new Error("Registered local Pick did not start");
        result = local;
      }
      expect(result.candidateReferences.map(reference => reference.base).sort()).toEqual(["L", "Path"]);
      await emit(result);
      await vi.waitFor(() => expect(panel.reveal).toHaveBeenCalledWith(undefined, false));
      return result;
    };
    try {
      const canceled = await start();
      await emit({ ...canceled, status: "canceled" });
      expect(document.getText()).toBe(text);
      expect(edit).not.toHaveBeenCalled();
      if (imported) {
        const stale = await start();
        dependenciesUnchanged = false;
        await emit({ ...stale, status: "confirmed", resultKind: "geometry", references: [{ base: "L" }] });
        await vi.waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "referencePickCancelRequest" })));
        expect(document.getText()).toBe(text);
        expect(edit).not.toHaveBeenCalled();
        dependenciesUnchanged = true;
      }
      const started = await start();
      const candidateName = imported ? "Path" : "L";
      await emit({ ...started, status: "confirmed", resultKind: "geometry", references: [{ base: candidateName }] });
      const completed = text.replace("line: ,", `line: ${candidateName},`);
      await vi.waitFor(() => expect(document.getText()).toBe(completed));
      expect(edit).toHaveBeenCalledTimes(1);
      const compiled = imported ? compileGraph(await graphFor(completed, language.getSourceRevision() + 1)) : compileDslDocument(completed);
      const input = preparedFor(compiled);
      expect(input.rustEligible).toBe(true);
      const evaluated = evaluationPayloadToResult(await rust.evaluateInput(input.input));
      expect(evaluated.errors).toEqual([]);
      // The path intentionally wraps L, so computed geometry alone cannot
      // distinguish the intended declaration from an incorrectly rebound L.
      const selectedDeclarations = compiled.document?.elements.filter(element => element.name === candidateName) ?? [];
      expect(selectedDeclarations).toHaveLength(1);
      const out = compiled.document?.elements.find(element => element.name === "Out");
      expect(out).toMatchObject({ type: "lineTangentOffsetPoint", baseLineId: selectedDeclarations[0]!.id });
      expect(out && evaluated.computedGeometry.has(out.id)).toBe(true);
      expect(undo()).toBe(true);
      expect(document.getText()).toBe(text);
      expect(undo()).toBe(false);
      if (imported) expect(recover).toHaveBeenCalledWith(document, offset);
    } finally {
      dependenciesUnchanged = false;
      feature.dispose();
      rust.dispose();
    }
  });

  it("disambiguates duplicate numeric Quick Pick rows in source order and hands off the second range", async () => {
    const duplicateSource = [
      "nui 1",
      "const sum: number = 10 + 10"
    ].join("\n");
    const lineFrom = duplicateSource.indexOf("const sum");
    const first = duplicateSource.indexOf("10");
    const second = duplicateSource.indexOf("10", first + 1);
    const editor = createEditorForSource(duplicateSource, lineFrom);
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(duplicateSource);
    const authority=await createStaticGraphCommandFixture(editor,languageSession);
    const { panel } = createPanel();
    const bridge = createBridge();
    mocks.bridgeFactory.mockReturnValue(bridge);
    let quickPickItems: ReadonlyArray<{
      label: string;
      description?: string;
      detail?: string;
      target: { range: { from: number; to: number } };
    }> = [];
    mocks.showQuickPick.mockImplementation(async (items: typeof quickPickItems) => {
      quickPickItems = items;
      return items[1];
    });
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      rustTransport:authority.rustTransport,
      ensureCanvas: vi.fn(() => ({
        document: editor.document,
        panel,
        isAuthoritativeReady: () => true,verifyPreparedGraph:authority.verifyPreparedGraph
      }))
    });

    await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)?.();
    await vi.waitFor(()=>expect(mocks.bridgeFactory).toHaveBeenCalled());

    expect(quickPickItems).toHaveLength(2);
    expect(quickPickItems.map((item) => item.label)).toEqual(["10", "10"]);
    expect(quickPickItems.map((item) => item.description)).toEqual([
      expect.stringContaining("1/2"),
      expect.stringContaining("2/2")
    ]);
    expect(quickPickItems.map((item) => item.detail)).toEqual(["10", "10"]);
    expect(quickPickItems[0]?.target.range).toEqual({ from: first, to: first + 2 });
    expect(quickPickItems[1]?.target.range).toEqual({ from: second, to: second + 2 });
    expect(mocks.bridgeFactory).toHaveBeenCalledWith(expect.objectContaining({
      normalizedSourceOffset: second,
      expectedTargetProof: expect.objectContaining({
        range: { from: second, to: second + 2 },
        oldText: "10"
      })
    }));
    expect(bridge.start).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it("#1897 leaves Canvas untouched when target choice is dismissed", async () => {
    const ambiguousSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point P = offset(from: A, dx: 0, dy: 0)"
    ].join("\n");
    const editor = createEditorForSource(ambiguousSource, ambiguousSource.lastIndexOf("point P"));
    mocks.activeTextEditor = editor;
    const languageSession = createLanguageAnalysisSession(ambiguousSource);
    const { panel } = createPanel();
    const bridge = createBridge();
    mocks.bridgeFactory.mockReturnValue(bridge);
    mocks.showTextDocument.mockResolvedValue(editor);
    const ensureCanvas = vi.fn(() => ({ document: editor.document, panel, isAuthoritativeReady: () => true }));
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas
    });

    await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)?.();

    expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
    expect(ensureCanvas).not.toHaveBeenCalled();
    expect(mocks.bridgeFactory).not.toHaveBeenCalled();
    expect(bridge.start).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    feature.dispose();
  });

  it("hands an existing numeric property draft to Canvas for the exact Source operand", async () => {
    const numericSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point P = offset(from: A, dx: Base#length, dy: 0)"
    ].join("\n");
    const propertyOffset = numericSource.indexOf("Base#length");
    const editor = createEditorForSource(numericSource, propertyOffset + 1);
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(numericSource, { stagedRootScalarReferenceRoles: true });
    const authority=await createStaticGraphCommandFixture(editor,languageSession);
    const { panel } = createPanel();
    const bridge = createBridge();
    mocks.bridgeFactory.mockReturnValue(bridge);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      rustTransport:authority.rustTransport,
      ensureCanvas: vi.fn(() => ({
        document: editor.document,
        panel,
        isAuthoritativeReady: () => true,verifyPreparedGraph:authority.verifyPreparedGraph
      }))
    });

    await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)?.();
    await vi.waitFor(()=>expect(mocks.bridgeFactory).toHaveBeenCalled());

    expect(mocks.bridgeFactory).toHaveBeenCalledWith(expect.objectContaining({
      normalizedSourceOffset: propertyOffset,
      initialNumericPropertyDraft: { reference: { base: "Base" }, property: "length" },
      expectedTargetProof: expect.objectContaining({ oldText: "Base#length" })
    }));
    expect(bridge.start).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it("starts Canvas Pick from an own-line geometry target activated by indentation", async () => {
    const multilineSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "module M(anchor: point, distance: number) {",
      "}",
      "instance X = M(",
      "  anchor: A,",
      "  distance: 20,",
      ")"
    ].join("\n");
    const anchorLine = multilineSource.lastIndexOf("  anchor");
    const editor = createEditorForSource(multilineSource, anchorLine);
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(multilineSource);
    const { panel } = createPanel();
    const bridge = createBridge();
    mocks.bridgeFactory.mockReturnValue(bridge);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas: vi.fn(() => ({
        document: editor.document,
        panel,
        isAuthoritativeReady: () => true
      }))
    });

    await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)?.();

    expect(bridge.start).toHaveBeenCalledTimes(1);
    expect(mocks.bridgeFactory).toHaveBeenCalledWith(expect.objectContaining({
      normalizedSourceOffset: multilineSource.indexOf("A", anchorLine),
      expectedTargetProof: expect.objectContaining({
        oldText: "A",
        activationRange: { from: anchorLine, to: multilineSource.indexOf("\n", anchorLine) }
      })
    }));
    feature.dispose();
  });

  it("starts Canvas Pick from broad numeric own-line targets, including a trailing empty operand", async () => {
    const cases = [
      { value: "20,", expectedText: "20", insertion: false },
      { value: "10 +", expectedText: "", insertion: true }
    ] as const;
    for (const entry of cases) {
      const multilineSource = [
        "nui 1",
        "point A = coordinate(x: 0, y: 0)",
        "module M(anchor: point, distance: number) {",
        "}",
        "instance X = M(",
        "  anchor: A,",
        `  distance: ${entry.value}`,
        ")"
      ].join("\n");
      const distanceLine = multilineSource.lastIndexOf("  distance");
      const editor = createEditorForSource(multilineSource, distanceLine);
      mocks.activeTextEditor = editor;
      mocks.showTextDocument.mockResolvedValue(editor);
      const languageSession = createLanguageAnalysisSession(multilineSource);
      const { panel } = createPanel();
      const bridge = createBridge();
      mocks.bridgeFactory.mockReset();
      mocks.bridgeFactory.mockReturnValue(bridge);
      const feature = registerVscodeReferencePickFeature({
        languageAnalysisSessionFor: () => languageSession,
        ensureCanvas: vi.fn(() => ({
          document: editor.document,
          panel,
          isAuthoritativeReady: () => true
        }))
      });

      await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)?.();

      const valueFrom = entry.insertion
        ? multilineSource.indexOf("+", distanceLine) + 1
        : multilineSource.indexOf(entry.expectedText, distanceLine);
      expect(bridge.start).toHaveBeenCalledTimes(1);
      expect(mocks.bridgeFactory).toHaveBeenCalledWith(expect.objectContaining({
        normalizedSourceOffset: valueFrom,
        expectedTargetProof: expect.objectContaining({
          oldText: entry.expectedText,
          activationRange: { from: distanceLine, to: multilineSource.indexOf("\n", distanceLine) }
        })
      }));
      feature.dispose();
      mocks.commands.clear();
    }
  });

  it.each([
    { name: "blank line", caret: source.length + 1 },
    { name: "comment", caret: source.length + 6 }
  ])("does nothing without a semantic target ($name)", async ({ caret }) => {
    const text = source + "\n\n// no target";
    const editor = createEditorForSource(text, caret);
    mocks.activeTextEditor = editor;
    const languageSession = createLanguageAnalysisSession(text);
    const ensureCanvas = vi.fn();
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas,
      displayLanguageFor: () => "ja-JP"
    });

    await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)?.();

    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    expect(ensureCanvas).not.toHaveBeenCalled();
    expect(editor.document.getText()).toBe(text);
    feature.dispose();
  });

  it.each(["base: Old","base"] as const)("#1897 reports an unproved authored field without opening Canvas (%s)", async field => {
    const text=["nui 1",'import "./unavailable.nui" as lib',"point Old=coordinate(x:0,y:0)",
      "instance Demo=lib::Shape(",`  ${field}, // comment`,")"].join("\n");
    const offset=text.indexOf("  "+field)+2+field.length;
    const editor=createEditorForSource(text,offset);
    mocks.activeTextEditor=editor;
    const session=createLanguageAnalysisSession(text);
    const ensureCanvas=vi.fn();
    const feature=registerVscodeReferencePickFeature({
      languageAnalysisSessionFor:()=>session,ensureCanvas,displayLanguageFor:()=>"ja-JP"
    });
    try {
      await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)?.();
      expect(mocks.showErrorMessage).toHaveBeenCalledExactlyOnceWith(
        "nuinuiCAD: 現在の入力欄では、安全な参照確定を確認できません。Sourceは変更していません。"
      );
      expect(ensureCanvas).not.toHaveBeenCalled();
      expect(mocks.bridgeFactory).not.toHaveBeenCalled();
      expect(editor.document.getText()).toBe(text);
    } finally { feature.dispose(); }
  });

  it("does not start the migrated ordinary construction bridge without Host graph authority",async()=>{
    const editor=createEditor();mocks.activeTextEditor=editor;mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession=createLanguageAnalysisSession(source);
    const {panel,webviewListeners}=createPanel();
    const feature=registerVscodeReferencePickFeature({languageAnalysisSessionFor:()=>languageSession,
      ensureCanvas:()=>({document:editor.document,panel,isAuthoritativeReady:()=>true})});
    try{await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)!();
      expect(mocks.bridgeFactory).not.toHaveBeenCalled();expect(webviewListeners).toHaveLength(0);
    }finally{feature.dispose();}
  });

  it("reuses the matching Canvas, waits for authoritative readiness, then focuses Canvas on started", async () => {
    const editor = createEditor();
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(source);
    const authority=await createStaticGraphCommandFixture(editor,languageSession);
    const { panel, webviewListeners } = createPanel();
    let ready = false;
    const ensureCanvas = vi.fn(async () => ({
      document: editor.document,
      panel,
      isAuthoritativeReady: () => ready,verifyPreparedGraph:authority.verifyPreparedGraph
    }));
    const bridge = createBridge();
    mocks.bridgeFactory.mockReturnValue(bridge);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession, rustTransport:authority.rustTransport,
      ensureCanvas: ensureCanvas as never
    });

    const command = mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID);
    if (!command) throw new Error("reference pick command was not registered");
    await command();

    expect(ensureCanvas).toHaveBeenCalledWith(editor.document);
    expect(mocks.showTextDocument).toHaveBeenCalledWith(editor.document, expect.objectContaining({
      viewColumn: editor.viewColumn,
      preserveFocus: false,
      preview: false,
      selection: editor.selection
    }));
    expect(panel.reveal).toHaveBeenCalledWith(undefined, true);
    expect(mocks.bridgeFactory).not.toHaveBeenCalled();

    ready = true;
    for (const listener of [...webviewListeners]) {
      listener({ type: "webviewAuthoritativeDocumentReady", documentVersion: editor.document.version });
    }
    await vi.waitFor(()=>expect(mocks.bridgeFactory).toHaveBeenCalledTimes(1));
    expect(mocks.bridgeFactory).toHaveBeenCalledWith(expect.objectContaining({
      initialDraftReferences: [{ base: "A" }]
    }));
    expect(bridge.start).toHaveBeenCalledTimes(1);

    for (const listener of [...webviewListeners]) {
      listener({ ...resultEnvelopeForLastMockBridge(), status: "started" });
    }
    await flush();
    expect(bridge.handleResult).toHaveBeenCalledTimes(1);
    expect(panel.reveal).toHaveBeenLastCalledWith(undefined, false);

    feature.dispose();
  });

  it("restores the captured Source selection after explicit Canvas cancellation", async () => {
    const editor = createEditor();
    const originalSelection = editor.selection;
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(source);
    const authority=await createStaticGraphCommandFixture(editor,languageSession);
    const { panel, webviewListeners } = createPanel();
    const bridge = createBridge();
    bridge.handleResult.mockResolvedValue("canceled");
    mocks.bridgeFactory.mockReturnValue(bridge);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession, rustTransport:authority.rustTransport,
      ensureCanvas: vi.fn(() => ({
        document: editor.document,
        panel,
        isAuthoritativeReady: () => true,verifyPreparedGraph:authority.verifyPreparedGraph
      }))
    });

    const command = mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID);
    if (!command) throw new Error("reference pick command was not registered");
    const idleBeforePick = feature.captureDraftDefinitionIdle();
    expect(idleBeforePick?.()).toBe(true);
    await command();
    await vi.waitFor(()=>expect(bridge.start).toHaveBeenCalledTimes(1));
    expect(feature.captureDraftDefinitionIdle()).toBeNull();
    expect(idleBeforePick?.()).toBe(false);

    expect(mocks.showTextDocument).toHaveBeenCalledTimes(1);
    expect(mocks.showTextDocument.mock.calls[0]?.[1]).toMatchObject({
      viewColumn: editor.viewColumn,
      preserveFocus: false,
      preview: false,
      selection: originalSelection
    });
    expect(bridge.start).toHaveBeenCalledTimes(1);
    const resultListener = webviewListeners[0];
    if (!resultListener) throw new Error("reference pick webview listener was not installed");

    editor.selection = selectionAt(editor.document.getText(), 0);
    resultListener({ ...resultEnvelopeForLastMockBridge(), status: "canceled" });
    await flush();

    expect(webviewListeners).toHaveLength(0);
    expect(idleBeforePick?.()).toBe(false);
    expect(feature.captureDraftDefinitionIdle()?.()).toBe(true);
    expect(mocks.showTextDocument).toHaveBeenCalledTimes(2);
    expect(mocks.showTextDocument.mock.calls[1]).toEqual([
      editor.document,
      {
        viewColumn: editor.viewColumn,
        preserveFocus: false,
        preview: false,
        selection: originalSelection
      }
    ]);
    expect(mocks.bridgeFactory).toHaveBeenCalledTimes(1);
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();

    for (const listener of [...mocks.documentChangeListeners]) {
      listener({ document: editor.document, contentChanges: [{}] });
    }
    expect(mocks.bridgeFactory).toHaveBeenCalledTimes(1);

    feature.dispose();
  });

  it.each([
    ["en", "nuinuiCAD: Canvas references are unavailable. Complete or evaluate independent geometry, open Canvas, then start Pick again."],
    ["ja-JP", "nuinuiCAD: Canvas参照を利用できません。独立した図形を完成・評価し、Canvasを開いてPickを再実行してください。"]
  ])("reports a matching rejected Canvas Pick as unavailable instead of silently clearing it (%s)", async (locale, message) => {
    const editor = createEditor();
    const initialSource = editor.document.getText();
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(initialSource);
    const authority=await createStaticGraphCommandFixture(editor,languageSession);
    const { panel, webviewListeners } = createPanel();
    const bridge = createBridge();
    bridge.handleResult.mockResolvedValue("rejected");
    mocks.bridgeFactory.mockReturnValue(bridge);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession, rustTransport:authority.rustTransport,
      displayLanguageFor: () => locale,
      ensureCanvas: () => ({ document: editor.document, panel, isAuthoritativeReady: () => true,verifyPreparedGraph:authority.verifyPreparedGraph }) as never
    });

    const command = mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID);
    if (!command) throw new Error("reference pick command was not registered");
    await command();
    await vi.waitFor(()=>expect(bridge.start).toHaveBeenCalledTimes(1));
    const listener = webviewListeners[0];
    if (!listener) throw new Error("reference pick listener was not installed");
    listener({ ...resultEnvelopeForLastMockBridge(), status: "rejected" });
    await flush();

    expect(bridge.handleResult).toHaveBeenCalledTimes(1);
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(message);
    expect(editor.document.getText()).toBe(initialSource);
    expect(webviewListeners).toHaveLength(0);
    feature.dispose();
  });

  it("abandons a pending Pick when Source changes before Canvas becomes ready", async () => {
    const editor = createEditor();
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(source);
    const { panel, webviewListeners } = createPanel();
    let ready = false;
    const bridge = createBridge();
    mocks.bridgeFactory.mockReturnValue(bridge);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession,
      ensureCanvas: async () => ({
        document: editor.document,
        panel,
        isAuthoritativeReady: () => ready
      }) as never
    });

    const command = mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID);
    if (!command) throw new Error("reference pick command was not registered");
    await command();
    expect(webviewListeners).toHaveLength(1);

    for (const listener of [...mocks.documentChangeListeners]) {
      listener({ document: editor.document, contentChanges: [{}] });
    }
    expect(webviewListeners).toHaveLength(0);

    ready = true;
    expect(mocks.bridgeFactory).not.toHaveBeenCalled();
    expect(bridge.start).not.toHaveBeenCalled();

    feature.dispose();
  });

  it("cancels an active Canvas Pick when Source changes after the bridge starts", async () => {
    const editor = createEditor();
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(source);
    const authority=await createStaticGraphCommandFixture(editor,languageSession);
    const { panel, webviewListeners } = createPanel();
    const bridge = createBridge();
    mocks.bridgeFactory.mockReturnValue(bridge);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession, rustTransport:authority.rustTransport,
      ensureCanvas: async () => ({
        document: editor.document,
        panel,
        isAuthoritativeReady: () => true,verifyPreparedGraph:authority.verifyPreparedGraph
      }) as never
    });

    const command = mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID);
    if (!command) throw new Error("reference pick command was not registered");
    await command();
    await vi.waitFor(()=>expect(bridge.start).toHaveBeenCalledTimes(1));
    expect(bridge.start).toHaveBeenCalledTimes(1);
    expect(webviewListeners).toHaveLength(1);

    for (const listener of [...mocks.documentChangeListeners]) {
      listener({ document: editor.document, contentChanges: [{}] });
    }

    expect(bridge.cancel).toHaveBeenCalledTimes(1);
    expect(webviewListeners).toHaveLength(0);

    feature.dispose();
  });

  it.each(["nui 1\nimport \"./library.nui\" as lib\npoint A = coordinate(x: 0, y: 0)\npoint C = coordinate(x: 10, y: 0)\npoint P = offset(from: A, dx: 0, dy: 0)\ninstance Use = lib::Panel(value: 20)", source, "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nline C = segment(start: (0, 1), end: (10, 1))\nreverse A()", "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nline C = segment(start: (0, 1), end: (10, 1))\nmove [A, ](from: (0, 0), to: (1, 0))", `nui 1
namespace Outer {
  point Anchor = coordinate(x: 0, y: 0)
  point Other = coordinate(x: 10, y: 0)
  namespace Inner {
    line L = segment(start: Outer::Anchor, end: Outer::Other)
  }
}
`])("keeps native Undo and Redo in Source without reopening Pick: %s", async (source) => {
    const { editor, setDocument } = createMutableEditor(source);
    const targetPrefix = ["move [", "reverse ", "from: ", "end: Outer::Other"].find(prefix => source.includes(prefix))!;
    editor.selection = selectionAt(source, source.includes("end: Outer::Other")
      ? source.indexOf(targetPrefix) + "end: ".length + 1
      : source.indexOf(targetPrefix) + targetPrefix.length);
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const languageSession = createLanguageAnalysisSession(source);
    const { panel, webviewListeners } = createPanel();
    const bridge = createBridge();
    const nextBridge = createBridge();
    bridge.handleResult
      .mockResolvedValueOnce("started")
      .mockResolvedValueOnce("applied");
    const targetSource = { normalizedSource: source, sourceRevision: languageSession.getSourceRevision() };
    const imported = source.includes('import "./library.nui"');
    const staticGraph=!imported&&(source.includes("offset(")||source.includes("end: Outer::Other")||source.includes("reverse A")||source.includes("move [A, ]"));
    const authority=staticGraph||imported?await createStaticGraphCommandFixture(editor,languageSession):undefined;
    const graphSnapshots = new Map<number, Awaited<ReturnType<typeof graphSemanticSnapshotFor>>>();
    if (imported) {
      graphSnapshots.set(editor.document.version, await graphSemanticSnapshotFor(editor, languageSession));
      mocks.multiDocumentHost = { languageSemanticSnapshotFor: async () => {
        const version = editor.document.version;
        let snapshot = graphSnapshots.get(version);
        if (!snapshot) {
          snapshot = await graphSemanticSnapshotFor(editor, languageSession, version + 10);
          graphSnapshots.set(version, snapshot);
        }
        return snapshot;
      } };
    }
    const compiled = imported ? graphSnapshots.get(7)!.compiled : compileDslDocument(source, { sourceRevision: targetSource.sourceRevision });
    const target = queryDslReferencePickTarget({ source: targetSource, position: editor.selection.active.offset,
      semantic: { sourceRevision: targetSource.sourceRevision, sourceText: source, compiled } })!;
    const targetProof = referencePickTargetProofFor(source, target)!;
    const references = source.includes("[A, ]") ? [{ base: "A" }, { base: "C" }] :
      source.includes("end: Outer::Other") ? [{ base: "Other" }] : [{ base: "C" }];
    const postSource = source.includes("[A, ]") ? source.replace("[A, ]", "[A, C]") :
      source.includes("reverse A") ? source.replace("reverse A", "reverse C") :
        source.includes("end: Outer::Other") ? source.replace("end: Outer::Other", "end: Other") : source.replace("from: A", "from: C");
    bridge.appliedHandoff.mockReturnValue({
      documentUri: editor.document.uri.toString(),
      documentVersion: 8,
      preConfirmSource: source,
      postConfirmSource: postSource,
      normalizedSourceOffset: editor.selection.active.offset,
      targetProof,
      references
    });
    mocks.bridgeFactory
      .mockReturnValueOnce(bridge)
      .mockReturnValueOnce(nextBridge);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => languageSession, ...(authority?{rustTransport:authority.rustTransport}:{}),
      ensureCanvas: async () => ({
        document: editor.document,
        panel,
        isAuthoritativeReady: () => true,...(authority?{verifyPreparedGraph:authority.verifyPreparedGraph}:{})
      }) as never
    });

    const command = mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID);
    if (!command) throw new Error("reference pick command was not registered");
    await command();
    const initialListener = webviewListeners[0];
    if (!initialListener) throw new Error("initial webview listener was not installed");
    const resultEnvelope = await vi.waitFor(resultEnvelopeForLastMockBridge);
    initialListener({ ...resultEnvelope, status: "started" });
    await flush();

    bridge.isApplying.mockReturnValue(true);
    for (const listener of [...mocks.documentChangeListeners]) {
      listener({ document: editor.document, contentChanges: [{}] });
    }
    expect(bridge.cancel).not.toHaveBeenCalled();
    bridge.isApplying.mockReturnValue(false);

    if (imported||staticGraph) bridge.handleResult.mockReset().mockImplementationOnce(async () => { setDocument(postSource, 8); return "applied"; });
    else setDocument(postSource, 8);
    initialListener({ ...resultEnvelope, status: "confirmed" });
    await flush();
    expect(editor.document.getText()).toBe(postSource);
    expect(editor.document.version).toBe(8);
    expect(webviewListeners).toHaveLength(0);
    const revealCount = panel.reveal.mock.calls.length;
    const showCount = mocks.showTextDocument.mock.calls.length;
    const fireNativeHistory = async (text: string, version: number, reason: 1 | 2) => {
      setDocument(text, version);
      for (const listener of [...mocks.documentChangeListeners]) {
        listener({ document: editor.document, contentChanges: [{}], reason });
      }
      await flush();
      expect(editor.document.getText()).toBe(text);
      expect(editor.document.version).toBe(version);
      expect(webviewListeners).toHaveLength(0);
      expect(mocks.bridgeFactory).toHaveBeenCalledTimes(1);
      expect(bridge.start).toHaveBeenCalledTimes(1);
      expect(nextBridge.start).not.toHaveBeenCalled();
      expect(panel.reveal).toHaveBeenCalledTimes(revealCount);
      expect(mocks.showTextDocument).toHaveBeenCalledTimes(showCount);
      expect(mocks.activeTextEditor).toBe(editor);
    };

    await fireNativeHistory(source, 9, 1);
    await fireNativeHistory(postSource, 10, 2);
    await fireNativeHistory(source, 11, 1);

    await command();
    await vi.waitFor(() => expect(nextBridge.start).toHaveBeenCalledTimes(1));
    expect(webviewListeners).toHaveLength(1);
    nextBridge.handleResult.mockResolvedValueOnce("canceled");
    webviewListeners[0]?.({ ...resultEnvelopeForLastMockBridge(), status: "canceled" });
    await flush();
    expect(webviewListeners).toHaveLength(0);
    expect(editor.document.getText()).toBe(source);
    expect(editor.document.version).toBe(11);

    feature.dispose();
  });
});

it("#1849 keeps a record-only Pick on the ordinary route even when reuse is unavailable", async () => {
  const source = [
    "nui 1",
    'import "./library.nui" as lib',
    "const Settings: lib::SeamSettings = lib::SeamSettings(width: 5, cornerAngle: 45)",
    "const Width: number = Settings.width",
    "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: Width, y: 0)",
    "line Seam = segment(start: A, end: B)",
    ""
  ].join("\n");
  const offset = source.indexOf("start: A") + "start: ".length;
  const editor = createEditorForSource(source, offset);
  const session = createLanguageAnalysisSession(source);
  const semantic = await graphSemanticSnapshotFor(editor, session, 9, undefined,
    "nui 1\nexport record SeamSettings(width: number, cornerAngle: number)", false);
  const runtime = projectVscodeMultiDocumentCanvasRuntime(semantic);
  expect(runtime).toMatchObject({ rootOnly: true, preparedRustEvaluation: { rustEligible: true } });
  expect(semantic.graph.dependencyFingerprints.size).toBe(1);
  mocks.activeTextEditor = editor;
  mocks.showTextDocument.mockResolvedValue(editor);
  mocks.multiDocumentHost = { languageSemanticSnapshotFor: vi.fn(async () => semantic) };

  const { panel } = createPanel();
  const bridge = createBridge();
  mocks.bridgeFactory.mockImplementation(options => {
    bridge.start.mockImplementation(() => {
      const request = {
        type: "referencePickStartRequest" as const,
        requestId: 1849,
        documentUri: semantic.sourceDocumentUri,
        documentVersion: semantic.documentVersion,
        normalizedSourceOffset: offset,
        mode: "target-bound" as const,
        targetProof: referencePickTargetProofFor(source, queryDslReferencePickTarget({ source: { normalizedSource: source, sourceRevision: semantic.sourceRevision }, position: offset, semantic: { sourceRevision: semantic.sourceRevision, sourceText: source, compiled: semantic.compiled } })!)
      };
      options.postMessage(request);
      return request;
    });
    return bridge;
  });
  const evaluation = evaluateElementsReference(semantic.compiled.document!.elements, buildEvaluationOptions({
    compiledDocument: semantic.compiled as never, evaluationLimitIndex: undefined
  }));
  const rustTransport = vi.fn(async () => evaluationResultToPayload(evaluation));
  const verifyPreparedGraph = vi.fn(async () => () => true); // Exact graph proof is required for a target-bound write.
  const evaluatePreparedGraph = vi.fn(async () => evaluation);
  const feature = registerVscodeReferencePickFeature({
    languageAnalysisSessionFor: () => session,
    ensureCanvas: async () => ({
      document: editor.document, panel, isAuthoritativeReady: () => true, verifyPreparedGraph, evaluatePreparedGraph
    }) as never,
    rustTransport
  });
  try {
    panel.webview.postMessage.mockResolvedValue(true);
    const request=await runAndWaitForCommandPickStart(panel);
    expect(request).toEqual(expect.objectContaining({
      type: "referencePickStartRequest",
      graphSnapshot: expect.objectContaining({
        result: expect.objectContaining({ status: "started", candidateReferences: expect.arrayContaining([{ base: "A" }, { base: "B" }]) })
      })
    }));
    expect(panel.webview.postMessage).toHaveBeenCalledWith(request);
    expect(rustTransport).toHaveBeenCalledExactlyOnceWith(runtime!.preparedRustEvaluation.input);
    expect(verifyPreparedGraph).toHaveBeenCalled();
    expect(evaluatePreparedGraph).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
  } finally {
    feature.dispose();
  }
});

it.each((["C", "F"] as const).flatMap(relation => [false, true].map(reuse => ({ relation, reuse }))))(
  "#1623 $relation sends a request-bound graph projection with graph reuse=$reuse", async ({ relation, reuse }) => {
  const { importedPickFixture } = await import("../../src/vscode/importedReferencePickFixture");
  const { evaluationResultToPayload } = await import("../../src/geometry/evaluationPayload");
  const f = await importedPickFixture(relation);
  const editor = createEditorForSource(f.source.normalizedSource, f.request.normalizedSourceOffset);
  editor.document.uri.toString = () => f.request.documentUri;
  mocks.activeTextEditor = editor;
  mocks.showTextDocument.mockResolvedValue(editor);
  const session = createLanguageAnalysisSession(f.source.normalizedSource);
  const semantic = { sourceDocumentUri: f.request.documentUri, rootDocumentId: f.request.documentUri, documentVersion: 7, graphRevision: 41,
    sourceRevision: 12, sourceText: f.source.normalizedSource, compiled: f.compiled };
  mocks.multiDocumentHost = { languageSemanticSnapshotFor: vi.fn(async () => semantic) };
  const { panel, webviewListeners } = createPanel();
  const bridge = createBridge();
  mocks.bridgeFactory.mockImplementation(options => {
    bridge.start.mockImplementation(() => {
      options.postMessage(f.request);
      return f.request;
    });
    return bridge;
  });
  const transport = vi.fn(async () => evaluationResultToPayload(f.evaluation));
  const evaluatePreparedGraph = vi.fn(() => reuse ? Promise.resolve(f.evaluation) : undefined);
  const verifyPreparedGraph=vi.fn(async()=>()=>editor.document.getText()===semantic.sourceText&&editor.document.version===semantic.documentVersion);
  const feature = registerVscodeReferencePickFeature({ languageAnalysisSessionFor: () => session,
    ensureCanvas: async () => ({ document: editor.document, panel, isAuthoritativeReady: () => true, verifyPreparedGraph,evaluatePreparedGraph }) as never,
    rustTransport: transport });
  panel.webview.postMessage.mockResolvedValue(true);
  const publication=await runAndWaitForCommandPickStart(panel);
  expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ graphSnapshot: expect.any(Object) }));
  expect(verifyPreparedGraph).toHaveBeenCalledWith(semantic);
  // The real cache admits only raw native payloads with an exact key census.
  expect(evaluatePreparedGraph).toHaveBeenCalledTimes(1);
  expect(transport).toHaveBeenCalledTimes(reuse ? 0 : 1);
  expect(mocks.bridgeFactory).toHaveBeenCalledWith(expect.objectContaining({ semanticSnapshot: semantic }));
  const message = panel.webview.postMessage.mock.calls.map(([m]) => m).find(m => m.graphSnapshot);
  expect(message).toBe(publication);
  const roundTrip = JSON.parse(JSON.stringify(message));
  expect(roundTrip.graphSnapshot.result.status).toBe("started");
  expect(roundTrip.graphSnapshot.result.candidateReferences).toContainEqual({ base: "A" });
  for (const listener of [...webviewListeners]) listener(roundTrip.graphSnapshot.result);
  await vi.waitFor(() => expect(bridge.handleResult).toHaveBeenCalledTimes(1));
  mocks.multiDocumentHost.languageSemanticSnapshotFor = async () => ({ ...semantic, graphRevision: 42 });
  for (const listener of [...webviewListeners]) listener({ ...roundTrip.graphSnapshot.result, status: "confirmed" });
  await vi.waitFor(() => expect(bridge.cancel).toHaveBeenCalled());
  expect(bridge.handleResult).toHaveBeenCalledTimes(1);
  feature.dispose();
});

it.each((["target-bound", "browse"] as const).flatMap(mode => [true, false].map(warm => ({ mode, warm }))))(
  "#1631 carries NFC Source and NFD graph identities through $mode with warm=$warm Canvas",
  async ({ mode, warm }) => {
    const source = [
      "nui 1",
      'import "./library.nui" as lib',
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 10, dy: 0)",
      "instance Direct = lib::Panel(value: 20)"
    ].join("\n");
    const nfcPath = "/synthetic/型紙-ず/pick_ascii.nui";
    const sourceDocumentUri = `file://${nfcPath}`;
    const rootDocumentId = `file://${nfcPath.normalize("NFD")}`;
    const offset = mode === "target-bound" ? source.indexOf("from: A") + "from: ".length : source.length;
    const editor = createEditorForSource(source, offset);
    editor.document.uri.toString = () => sourceDocumentUri;
    mocks.activeTextEditor = editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    const session = createLanguageAnalysisSession(source);
    const semantic = await graphSemanticSnapshotFor(editor, session, 41, { sourceDocumentUri, rootDocumentId });
    const sourceSnapshot = { normalizedSource: source, sourceRevision: semantic.sourceRevision };
    const target = mode === "target-bound" ? queryDslReferencePickTarget({ source: sourceSnapshot, position: offset,
      semantic: { sourceRevision: semantic.sourceRevision, sourceText: source, compiled: semantic.compiled } }) : null;
    const request = {
      type: "referencePickStartRequest" as const,
      requestId: 1631,
      documentUri: sourceDocumentUri,
      documentVersion: editor.document.version,
      normalizedSourceOffset: offset,
      mode,
      targetProof: target ? referencePickTargetProofFor(source, target) : null
    };
    const evaluation = evaluateElementsReference(semantic.compiled.document!.elements, buildEvaluationOptions({
      compiledDocument: semantic.compiled as never,
      evaluationLimitIndex: undefined
    }));
    const { panel, webviewListeners } = createPanel();
    const bridge = createBridge();
    let ready = warm;
    const verifyPreparedGraph=vi.fn(async()=>()=>editor.document.getText()===source&&editor.document.version===semantic.documentVersion);
    const ensureCanvas = vi.fn(async () => ({ document: editor.document, panel, isAuthoritativeReady: () => ready,verifyPreparedGraph }));
    mocks.multiDocumentHost = { languageSemanticSnapshotFor: vi.fn(async () => semantic) };
    mocks.bridgeFactory.mockImplementation(options => {
      bridge.start.mockImplementation(() => {
        options.postMessage(request);
        return request;
      });
      return bridge;
    });
    const transport = vi.fn(async () => evaluationResultToPayload(evaluation));
    const feature = registerVscodeReferencePickFeature({ languageAnalysisSessionFor: () => session,
      ensureCanvas: ensureCanvas as never, rustTransport: transport });

    if (mode === "browse") {
      await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)!();
      expect(ensureCanvas).not.toHaveBeenCalled();
      expect(mocks.bridgeFactory).not.toHaveBeenCalled();
      expect(transport).not.toHaveBeenCalled();
      expect(panel.webview.postMessage).not.toHaveBeenCalled();
      feature.dispose();
      mocks.commands.clear();
      return;
    }
    panel.webview.postMessage.mockResolvedValue(true);
    const publication=await runAndWaitForCommandPickStart(panel,async()=>{
      const completed=await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)!();
      expect(ensureCanvas).toHaveBeenCalledWith(editor.document);
      if (!warm) {
        expect(mocks.bridgeFactory).not.toHaveBeenCalled();
        ready = true;
        for (const listener of [...webviewListeners]) listener({ type: "webviewAuthoritativeDocumentReady" });
      }
      return completed;
    });
    expect(panel.webview.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ graphSnapshot: expect.any(Object) })
    );

    expect(mocks.bridgeFactory).toHaveBeenCalledWith(expect.objectContaining({
      semanticSnapshot: expect.objectContaining({ sourceDocumentUri, rootDocumentId })
    }));
    expect(transport).toHaveBeenCalledTimes(1);
    const message = panel.webview.postMessage.mock.calls.map(([value]) => value).find(value => value.graphSnapshot);
    expect(message).toBe(publication);
    const wire = JSON.parse(JSON.stringify(message));
    expect(wire.graphSnapshot).toMatchObject({ documentUri: sourceDocumentUri, rootDocumentId });
    expect(wire.graphSnapshot.result.status).toBe("started");
    const references = wire.graphSnapshot.result.candidateReferences;
    expect(references).toContainEqual({ base: "A" });

    feature.dispose();
    mocks.commands.clear();
  }
);

const confirmRegisteredGraphPick = async (original: string, position: number, bases: string[], expected: string, excluded: string[] = [], expectStructuredVerification = false) => {
  let sourceText = original;
  const document = pickDocumentFor(() => sourceText);
  document.positionAt = offset => selectionAt(sourceText, offset).active;
  document.getText = range => range ? sourceText.slice(document.offsetAt(range.start), document.offsetAt(range.end)) : sourceText;
  const editor = editorForDocument(document, position);
  editor.edit = vi.fn(async (builder: (editBuilder: vscode.TextEditorEdit) => void) => {
    builder({
      replace: (range, replacement) => {
        if (!("start" in range)) throw new Error("expected a replacement range");
        sourceText = sourceText.slice(0, document.offsetAt(range.start)) + replacement + sourceText.slice(document.offsetAt(range.end));
      },
      insert: () => { throw new Error("expected a single replacement"); },
      delete: () => { throw new Error("expected a single replacement"); },
      setEndOfLine: () => { throw new Error("unexpected end-of-line change"); }
    });
    document.version += 1;
    return true;
  });
  mocks.executeCommand.mockImplementation(async (command, args) => {
    if (command !== "editor.action.insertSnippet") return;
    const [range] = args.ranges as vscode.Range[];
    sourceText = sourceText.slice(0, document.offsetAt(range.start)) + args.snippet + sourceText.slice(document.offsetAt(range.end));
    document.version += 1;
    return true;
  });
  mocks.activeTextEditor = editor;
  mocks.showTextDocument.mockResolvedValue(editor);
  const session = createLanguageAnalysisSession(sourceText, { stagedRootScalarReferenceRoles: true });
  const semantic = await graphSemanticSnapshotFor(editor, session, 9, undefined, undefined, true, true);
  if (semantic.compiled.diagnostics.some(diagnostic => diagnostic.severity === "error")) throw new Error("invalid Pick fixture");
  // This command-feature fixture checks dispatch to the real Source bridge.
  // The registered real Host/Rust #2542 case separately proves the native
  // verifier (including generated receiver and resulting mirror preview).
  const verifyOccupied=vi.fn(async (verifiedDocument:TestDocument,edit:{range:{from:number;to:number};replacement:string},evaluate:unknown)=>{
    expect(verifiedDocument).toBe(document);
    expect(evaluate).toEqual(expect.any(Function));
    expect(editor.edit).not.toHaveBeenCalled();
    expect(original.slice(0,edit.range.from)+edit.replacement+original.slice(edit.range.to)).toBe(expected);
    return true;
  });
  const verifyExport=vi.fn(async (verifiedDocument:TestDocument,edit:{range:{from:number;to:number};replacement:string})=>{
    expect(verifiedDocument).toBe(document);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(original.slice(0,edit.range.from)+edit.replacement+original.slice(edit.range.to)).toBe(expected);
    return true;
  });
  mocks.multiDocumentHost = { languageSemanticSnapshotFor: async () => semantic,
    verifyOccupiedConstructionReferencePickCompletion:verifyOccupied,verifyCompletedModuleExportPickCompletion:verifyExport };
  const actual = await vi.importActual<typeof import("./referencePickSourceBridge")>("./referencePickSourceBridge");
  mocks.bridgeFactory.mockImplementation(actual.createVscodeReferencePickSourceBridge);
  const { panel, webviewListeners } = createPanel();
  const evaluation = evaluateElementsReference(semantic.compiled.document!.elements, buildEvaluationOptions({
    compiledDocument: semantic.compiled as never, evaluationLimitIndex: undefined
  }));
  const feature = registerVscodeReferencePickFeature({
    languageAnalysisSessionFor: () => session,
    ensureCanvas: async () => ({ document, panel, isAuthoritativeReady: () => true, verifyPreparedGraph:async ()=>()=>sourceText===original, evaluatePreparedGraph: async () => evaluation }),
    rustTransport: async () => evaluationResultToPayload(evaluation)
  });
  try {
    panel.webview.postMessage.mockResolvedValue(true);
    const message=await runAndWaitForCommandPickStart(panel);
    expect(message).toEqual(expect.objectContaining({
      type: "referencePickStartRequest", mode: "target-bound", graphSnapshot: expect.any(Object)
    }));
    expect(panel.webview.postMessage.mock.calls.map(([value]) => value).find(value => value.graphSnapshot)).toBe(message);
    const started = JSON.parse(JSON.stringify(message.graphSnapshot!.result)) as VscodeReferencePickStartedResult;
    expect(started.status).toBe("started");
    for (const base of excluded) expect(started.candidateReferences).not.toContainEqual(expect.objectContaining({ base }));
    const picks = bases.map(base => {
      const found = started.candidateReferences.find(reference => reference.base === base && !reference.pointKey);
      if (!found) throw new Error(`missing Pick candidate ${base}`);
      return found;
    });
    for (const listener of [...webviewListeners]) listener(started);
    await vi.waitFor(() => expect(panel.reveal).toHaveBeenLastCalledWith(undefined, false));
    for (const listener of [...webviewListeners]) listener({
      ...started, status: "confirmed", resultKind: "geometry", references: picks
    });
    await vi.waitFor(() => {
      expect(mocks.showErrorMessage).not.toHaveBeenCalled();
      expect(sourceText).toBe(expected);
    });
    expect(verifyOccupied).toHaveBeenCalledTimes(expectStructuredVerification?1:0);
    const target=queryDslReferencePickTarget({source:{normalizedSource:original,sourceRevision:semantic.sourceRevision},position,
      semantic:{compiled:semantic.compiled,sourceRevision:semantic.sourceRevision}});
    expect(verifyExport).toHaveBeenCalledTimes(target&&semantic.compiled.statements[target.sourceAnchor.statementIndex]?.kind==="moduleExportBlock"?1:0);
    session.replaceSource(sourceText);
    const after = await graphSemanticSnapshotFor(editor, session, 10, undefined, undefined, true, true);
    expect(after.compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    return { sourceText, semantic, after, editor };
  } finally {
    feature.dispose();
  }
};

it("#2542 picks generated Module members through the registered command and writes the exact Source", async () => {
  const original = generatedModuleMembers.replace("nui 1\n", 'nui 1\nimport "./library.nui" as lib\ninstance Imported = lib::Panel(value: 100)\n');
  const { sourceText, semantic, after, editor } = await confirmRegisteredGraphPick(
    original, original.indexOf("Base,", original.indexOf("baseLines:")),
    ["Extract::top_line", "face::head_dart_upper::upper", "Extract::side_lower_line", "face::Other"],
    original.replace("      Base,\n",
      "      Extract.top_line,\n      face::head_dart_upper.upper,\n      Extract.side_lower_line,\n      face::Other,\n"), [], true
  );
  expect(editor.edit).toHaveBeenCalledTimes(1);
  expect(editor.edit).toHaveBeenCalledWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
  const snapshot = { normalizedSource: sourceText, sourceRevision: after.sourceRevision };
  const target = queryDslReferencePickTarget({ source: snapshot,
    position: sourceText.indexOf("Extract.top_line", sourceText.indexOf("baseLines:")),
    semantic: { sourceRevision: snapshot.sourceRevision, compiled: after.compiled } });
  const afterProof = target && referencePickTargetProofFor(sourceText, target);
  if (!afterProof || !target) throw new Error("missing Pick target after edit");
  const inserted = referencePickSeedReferences(afterProof, true);
  expect(inserted?.map(reference => referencePickSourceIdentityAtTarget(after.compiled, target, reference)?.declarationStatementId))
    .toEqual(["top_line", "upper", "side_lower_line", "Other"].map(name => {
      const original = semantic.compiled.sourceLexicalNamespace?.allDeclarations.find(item => item.kind === "geometry" && item.name === name);
      if (!original) throw new Error(`missing authored declaration ${name}`);
      // This independently built graph assigns new statement IDs. Match the
      // unchanged authored declaration by its exact original statement slot.
      const declaration = after.compiled.sourceLexicalNamespace?.allDeclarations.find(item =>
        item.kind === "geometry" && item.statementIndex === original.statementIndex && item.name === name);
      if (!declaration) throw new Error(`original declaration did not survive the edit: ${name}`);
      return declaration.statementId;
    }));
});

it("#2651 replaces only the export operand through a graph-backed Module pick", async () => {
  const original = [
    "nui 1", 'import "./library.nui" as lib', "module Ear(x: number) {", "  namespace ear {",
    "    curve outline = bezier(start: (0, 0), end: (8, 0), startAngle: 0, startLength: 2, endAngle: 0, endLength: 2)",
    "    transformCopy moved(startPoint: (0, 0), endPoint: (x, 5), parts: [base_line: outline, other: outline, used: outline])",
    "  }", "  export {", "    base: ear::moved.base_line,", "    untouched: ear::outline,", "    extra: ear::moved.used,", "  }", "}",
    "example {", "  instance first = Ear(x: 10)", "  instance Imported = lib::Panel(value: 100)", "}"
  ].join("\n");
  const { after } = await confirmRegisteredGraphPick(original, original.indexOf("moved.base_line"),
    ["ear::moved::other"], original.replace("base: ear::moved.base_line,", "base: ear::moved.other,"),
    ["ear::outline", "ear::moved::used"]);
  const ear = after.compiled.moduleSemanticAnalysis?.definitions.find(item => item.name === "Ear");
  expect(ear?.exports.find(item => item.name === "base")?.sourceSlot?.referenceOperand).toBe("ear::moved.other");
});

it("#1631 reports an explicit rejected start without diagnosing a Source edit", async () => {
  const source = 'nui 1\nimport "./library.nui" as lib\npoint A = coordinate(x: 0, y: 0)\npoint B = offset(from: A, dx: 10, dy: 0)\ninstance Direct = lib::Panel(value: 20)';
  const editor = createEditorForSource(source, source.indexOf("from: A") + "from: ".length);
  mocks.activeTextEditor = editor;
  const session = createLanguageAnalysisSession(source);
  const semantic = await graphSemanticSnapshotFor(editor, session, 41);
  mocks.multiDocumentHost = { languageSemanticSnapshotFor: vi.fn(async () => semantic) };
  const { panel } = createPanel();
  const bridge = createBridge();
  bridge.start.mockImplementation(() => null as never);
  mocks.bridgeFactory.mockReturnValue(bridge);
  const feature = registerVscodeReferencePickFeature({
    languageAnalysisSessionFor: () => session,
    ensureCanvas: () => ({ document: editor.document, panel, isAuthoritativeReady: () => true, verifyPreparedGraph: async () => () => true }) as never,
    rustTransport: vi.fn()
  });

  await mocks.commands.get(VSCODE_REFERENCE_PICK_COMMAND_ID)!();

  await vi.waitFor(() => expect(mocks.showErrorMessage).toHaveBeenCalledWith(
    "nuinuiCAD: Pick could not start because the current Source and Canvas reference could not be verified."
  ));
  expect(mocks.showErrorMessage.mock.calls.flat().join(" ")).not.toContain("Source changed");
  feature.dispose();
  mocks.commands.clear();
});

it.each([["::Rail", "none"], ["Rail", "none"], ["::Rail", "after-start"], ["Rail", "after-start"], ["::Rail", "after-focus"]] as const)(
  "issue-2733-audit confirms %s with changed saved bytes=%s",
  async (base, changeSaved) => {
    const fs = await import("node:fs/promises");
    const {join}=await import("node:path");
    const {tmpdir}=await import("node:os");
    const source='nui 1\nimport "./library.nui" as lib\nmodule M() {\n  line Rail = segment(start: (0,0), end: (10,0))\n  line Cross = segment(start: (5,-3), end: (5,12))\n  line Alt = segment(start: (0,3), end: (10,3))\n  point NotAPath = coordinate(x: 6, y: 1)\n  namespace Work {\n    line Rail = segment(start: (0,8), end: (10,8))\n    point Meet = intersection(line1: Cross, line2: Alt)\n    line Dependent = segment(start: Meet, end: (8,9))\n  }\n  export { Meet: Work::Meet }\n}\nexample {\n  instance Demo = M()\n  instance Guide = lib::Guide()\n}\n';
    const library='nui 1\nexport module Guide() {\n  line Mark = segment(start: (1,20), end: (2,20))\n  export { Mark }\n}\n';
    const offset=source.indexOf("line2: Alt")+"line2: ".length;
    let raw=source; const document=pickDocumentFor(()=>raw);
    document.positionAt=(position)=>selectionAt(raw,position).start;
    document.getText=(range)=>range===undefined?raw:raw.slice(document.offsetAt(range.start),document.offsetAt(range.end));
    const editor=editorForDocument(document,offset);
    const session=createLanguageAnalysisSession(source);
    const semantic=await graphSemanticSnapshotFor(editor,session,9,undefined,library,true,true);
    expect(semantic.graph.dependencyFingerprints.size).toBe(1);
    mocks.activeTextEditor=editor;
    mocks.showTextDocument.mockResolvedValue(editor);
    mocks.multiDocumentHost={languageSemanticSnapshotFor:vi.fn(async()=>semantic)};
    const {panel,webviewListeners}=createPanel();
    const actual=await vi.importActual<typeof import("./referencePickSourceBridge")>("./referencePickSourceBridge");
    mocks.bridgeFactory.mockImplementation(actual.createVscodeReferencePickSourceBridge);
    const transport = createProvisionedReferencePickRustClient();
    const scratch=await fs.mkdtemp(join(tmpdir(),"nui-2733-"));
    const saved=join(scratch,"verify-lib.nui");
    await fs.writeFile(saved,library);
    const verifyPreparedGraph=vi.fn(async()=>await fs.readFile(saved,"utf8")===library ? ()=>true : null);
    const verifyOccupied=vi.fn(async(verifiedDocument:TestDocument,edit:{range:{from:number;to:number};replacement:string},evaluate:unknown)=>{
      expect(verifiedDocument).toBe(document);expect(edit).toMatchObject({range:{from:offset,to:offset+3},replacement:base});
      expect(evaluate).toEqual(expect.any(Function));
      return raw===source&&await fs.readFile(saved,"utf8")===library;
    });
    mocks.multiDocumentHost.verifyOccupiedConstructionReferencePickCompletion=verifyOccupied;
    const edits = vi.fn(async (callback, options) => {
      expect(options).toEqual({ undoStopBefore: true, undoStopAfter: true });
      callback({ replace: (range: vscode.Range, replacement: string) => {
        raw = raw.slice(0, document.offsetAt(range.start)) + replacement + raw.slice(document.offsetAt(range.end));
      } });
      document.version++;
      return true;
    });
    Object.assign(editor, { edit: edits });
    const feature=registerVscodeReferencePickFeature({
      languageAnalysisSessionFor:()=>session,
      ensureCanvas:()=>({document,panel,isAuthoritativeReady:()=>true,verifyPreparedGraph}),
      rustTransport:transport.evaluateInput
    });
    try {
      panel.webview.postMessage.mockResolvedValue(true);
      const publication=await runAndWaitForCommandPickStart(panel);
      const frame=vi.mocked(panel.webview.postMessage).mock.calls.map(x=>x[0]).find(x=>x?.graphSnapshot);
      expect(frame).toBe(publication);
      if(!publication.graphSnapshot) throw Error("No exact Host frame");
      const result=publication.graphSnapshot.result;
      expect(result.targetProof?.oldText).toBe("Alt");
      expect(result.candidateReferences).toEqual(expect.arrayContaining([{base:"Rail"},{base:"::Rail"}]));
      expect(result.candidateReferences).not.toContainEqual({base:"Dependent"});
      expect(result.candidateReferences).not.toContainEqual({base:"NotAPath"});
      expect(result.candidateReferences.some((candidate:{base:string})=>candidate.base.includes("Guide"))).toBe(false);
      for(const l of webviewListeners)l(result);
      await vi.waitFor(()=>expect(panel.reveal).toHaveBeenCalled());
      const beforeReads=verifyPreparedGraph.mock.calls.length;
      if(changeSaved==="after-start") await fs.appendFile(saved,"\n// changed after graph publication\n");
      if(changeSaved==="after-focus") mocks.showTextDocument.mockImplementationOnce(async()=>{
        await fs.appendFile(saved,"\n// changed after first revalidation while returning to editor\n");
        return editor;
      });
      for(const l of webviewListeners)l({...result,status:"confirmed",resultKind:"geometry",references:[{base}]});
      await vi.waitFor(()=>expect(feature.isActiveFor(document)).toBe(false));
      expect(verifyPreparedGraph.mock.calls.length).toBeGreaterThan(beforeReads);
      if(changeSaved!=="none"){
        expect(raw).toBe(source);
        expect(edits).not.toHaveBeenCalled();
      }else{
        expect(raw).toBe(source.slice(0,offset)+base+source.slice(offset+3));
        expect(edits).toHaveBeenCalledTimes(1);
        expect(verifyOccupied).toHaveBeenCalledTimes(1);
      }
    } finally {
      feature.dispose();
      await transport.dispose();
      await fs.rm(scratch,{recursive:true,force:true});
    }
  });

it.each([
  { scope: "root", operand: "0", onKey: true },
  { scope: "Module with saved import", operand: "Rail#startAngleDeg", onKey: false }
])("#2849 registered Pick edits only tangentOffset.angle in $scope", async ({ scope, operand, onKey }) => {
  const imported = scope !== "root";
  const library = [
    "nui 1",
    "export module Guide() {",
    "  line Mark = segment(start: (1, 20), end: (2, 20))",
    "  export { Mark }",
    "}"
  ].join("\n");
  const body = [
    "line Rail = segment(start: (0, 0), end: (10, 0))",
    "line Alt = segment(start: (5, 0), end: (5, 15))",
    "point At = coordinate(x: 4, y: 0)",
    "point Out = tangentOffset(",
    "  line: Rail,",
    "  base: At,",
    `  angle: ${operand}, // keep this comment`,
    "  distance: 10,",
    ")"
  ];
  const original = [
    "nui 1",
    ...(imported ? [
      'import "./library.nui" as lib', "module M() {",
      ...body.map(line => "  " + line),
      "  export { Out }", "}", "example {", "  instance Demo = M()", "  instance Guide = lib::Guide()", "}"
    ] : body)
  ].join("\n");
  const key = original.indexOf("angle:");
  const from = key + "angle: ".length;
  const to = from + operand.length;
  let source = original;
  const document = pickDocumentFor(() => source);
  document.positionAt = offset => selectionAt(source, offset).active;
  document.getText = range => range ? source.slice(document.offsetAt(range.start), document.offsetAt(range.end)) : source;
  const editor = editorForDocument(document, onKey ? key + 1 : from + 1);
  const analyze = (revision: number) => graphSemanticSnapshotFor(editor,
    createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: true }), revision, undefined, library, imported, true);
  const semantic = await analyze(9);
  expect(semantic.compiled.diagnostics).toEqual([]);
  expect(semantic.graph.dependencyFingerprints.size).toBe(imported ? 1 : 0);
  const currentGraph = vi.fn(async () => semantic);
  mocks.activeTextEditor = editor;
  mocks.showTextDocument.mockResolvedValue(editor);
  mocks.multiDocumentHost = {languageSemanticSnapshotFor:currentGraph,
    verifyOccupiedConstructionReferencePickCompletion:async(_document,edit,evaluate)=>{
      const before=await currentGraph();
      const exact=()=>source===before.sourceText&&document.version===before.documentVersion;
      if(!exact()||!isLastGoodDslDocument(before.compiled))return false;
      const target=queryDslReferencePickTarget({source:before.graph.rootSource,position:edit.range.from,semantic:{compiled:before.compiled,sourceRevision:before.graph.rootSource.sourceRevision}});
      const root=before.graph.nodes.get(before.graph.rootDocumentId)?.artifact;
      const next=await savedReferencePickGraphRebuilder(before.graph,[moduleDeclarationContributor],true)?.(source.slice(0,edit.range.from)+edit.replacement+source.slice(edit.range.to),root!.statementIdByStatementIndex);
      if(!target||!next||!exact())return false;
      const artifact=next.nodes.get(next.rootDocumentId)?.artifact;if(!artifact)return false;
      const completed=compileDslDocument(next.rootSource.normalizedSource,{preparsed:artifact.parsed,sourceRevision:next.rootSource.sourceRevision,
        assignedStatementIds:artifact.statementIdByStatementIndex,stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(next,analyzeMultiDocumentModuleSemantics(next))});
      if(!isLastGoodDslDocument(completed))return false;
      const nextTarget=queryDslReferencePickTarget({source:next.rootSource,position:edit.range.from,semantic:{compiled:completed,sourceRevision:next.rootSource.sourceRevision}});
      return !!nextTarget&&await verifyOccupiedConstructionPickCompletion(before.compiled,completed,target,nextTarget,evaluate as (prepared:PreparedRustEvaluation)=>Promise<EvaluationResult>,exact)&&exact();
    }};
  const language = createLanguageAnalysisSession(original, { stagedRootScalarReferenceRoles: true });
  const { panel, webviewListeners } = createPanel();
  const actual = await vi.importActual<typeof import("./referencePickSourceBridge")>("./referencePickSourceBridge");
  mocks.bridgeFactory.mockImplementation(actual.createVscodeReferencePickSourceBridge);

  const history: { before: string; after: string }[] = [];
  const nativeEdit = vi.fn(async (builder:(editBuilder:vscode.TextEditorEdit)=>void) => {
    let count=0;
    builder({replace:(range,replacement)=>{
      if(!("start" in range))throw Error("Expected exact replacement range");
      count++;
      const startOffset=document.offsetAt(range.start),endOffset=document.offsetAt(range.end);
      expect([startOffset,endOffset]).toEqual([from,to]);
      expect(replacement).toBe("Alt#startAngleDeg");
      const before=source;source=source.slice(0,startOffset)+replacement+source.slice(endOffset);
      history.push({before,after:source});
    },insert:()=>{throw Error("unexpected insert");},delete:()=>{throw Error("unexpected delete");},setEndOfLine:()=>{throw Error("unexpected EOL edit");}});
    expect(count).toBe(1);document.version++;return true;
  });
  editor.edit = nativeEdit;
  mocks.executeCommand.mockImplementation(async command=>{
    if(command==="editor.action.insertSnippet")throw Error("Graph proof must not use an active snippet transaction");
  });
  const rust = createProvisionedReferencePickRustClient();
  const transport = vi.fn(rust.evaluateInput);
  const feature = registerVscodeReferencePickFeature({
    languageAnalysisSessionFor: () => language,
    ensureCanvas: () => ({ document,panel,isAuthoritativeReady:()=>true,verifyPreparedGraph:async snapshot=>{const now=await currentGraph();return now===snapshot?()=>source===snapshot.sourceText&&document.version===snapshot.documentVersion:null;} }),
    rustTransport: transport
  });
  const prepareLocal = (compiled: nuiLanguage.CompiledDslDocument | undefined) => {
    if (!compiled || !isLastGoodDslDocument(compiled)) throw new Error("Missing current root Source");
    return prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
  };
  const emit = (message: unknown) => { for (const listener of [...webviewListeners]) listener(message); };
  const start = async () => {
    panel.webview.postMessage.mockClear();
    panel.reveal.mockClear();
    panel.webview.postMessage.mockResolvedValue(true);
    const request = await runAndWaitForCommandPickStart(panel);
    const frame = panel.webview.postMessage.mock.calls.map(([item]) => item)
      .find(item => item.type === "referencePickStartRequest") as VscodeReferencePickStartRequest | undefined;
    if (!frame) throw new Error("Missing the registered Source Pick request");
    expect(frame).toBe(request);
    expect(request.mode).toBe("target-bound");
    const started=request.graphSnapshot?.result;
    if (!started) throw new Error("Missing Rust-backed graph Pick receipt");
    expect(started.targetProof).toMatchObject({ role: "numericPropertyBase", oldText: operand, range: { from, to } });
    expect(started.numericCandidates).toContainEqual({
      reference: { base: "Alt" },
      properties: expect.arrayContaining(["startAngleDeg"])
    });
    emit(started);
    await vi.waitFor(() => expect(panel.reveal).toHaveBeenCalledWith(undefined, false));
    return started;
  };
  const confirm = (started: VscodeReferencePickStartedResult, base = "Alt") => emit({
    ...started, status: "confirmed", resultKind: "numericProperty", reference: { base }, property: "startAngleDeg"
  });
  const waitForEnd = () => vi.waitFor(() => expect(feature.isActiveFor(document)).toBe(false));
  try {
    let started = await start();
    expect(transport).toHaveBeenCalled();
    if (imported) {
      emit({ ...started, status: "canceled" });
      await waitForEnd();
      started = await start();
      currentGraph.mockResolvedValue({ ...semantic, graphRevision: 10 });
      confirm(started);
      await waitForEnd();
      currentGraph.mockResolvedValue(semantic);
      started = await start();
      document.version++;
      confirm(started);
      await waitForEnd();
      // Publish the same text at the newer Source version for the next Pick.
      currentGraph.mockResolvedValue({ ...semantic, documentVersion: document.version });
      started = await start();
      confirm(started, "Out");
      await waitForEnd();
      expect(source).toBe(original);
      expect(history).toEqual([]);
      started = await start();
    }
    confirm(started);
    await waitForEnd();
    const expected = original.slice(0, from) + "Alt#startAngleDeg" + original.slice(to);
    expect(source).toBe(expected);
    expect(history).toEqual([{ before: original, after: expected }]);
    expect(nativeEdit).toHaveBeenCalledExactlyOnceWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});

    const after = await analyze(11);
    expect(after.compiled.diagnostics).toEqual([]);
    for (const [snapshot, point] of [[semantic, { x: 14, y: 0 }], [after, { x: 4, y: 10 }]] as const) {
      const prepared = imported ? projectVscodeMultiDocumentCanvasRuntime(snapshot)?.preparedRustEvaluation :
        prepareLocal(compileDslDocument(snapshot.sourceText, { stagedRootScalarReferenceRoles: true }));
      if (!prepared?.rustEligible) throw new Error("Missing tangentOffset Rust input");
      const evaluated = evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
      expect(evaluated.errors).toEqual([]);
      const out = prepared.input.elements.find(element => element.name === "Out");
      if (!out) throw new Error("Missing evaluated Out element");
      const moved = evaluated.computedGeometry.get(out.id);
      expect(moved).toMatchObject({ kind: "point", x: expect.closeTo(point.x, 10), y: expect.closeTo(point.y, 10) });
    }

    // The mocked native operation owns one history entry; neither direction
    // replays the Pick session or submits a second Source edit.
    const edit = history.pop()!;
    const revealCount = panel.reveal.mock.calls.length;
    for (const [reason, text] of [[1, edit.before], [2, edit.after]] as const) {
      source = text;
      document.version++;
      for (const listener of [...mocks.documentChangeListeners]) {
        listener({ document, contentChanges: [{}], reason });
      }
      await flush();
      expect(document.getText()).toBe(reason === 1 ? original : expected);
      expect(feature.isActiveFor(document)).toBe(false);
      expect(webviewListeners).toHaveLength(0);
      expect(panel.reveal).toHaveBeenCalledTimes(revealCount);
    }
    expect(mocks.executeCommand.mock.calls.filter(([command]) => command === "editor.action.insertSnippet")).toHaveLength(0);
  } finally {
    feature.dispose();
    await rust.dispose();
  }
});
