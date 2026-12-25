import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { pathToFileURL } from "node:url";
import { useVSCodeCoordinatePointConversionSession } from "../../src/vscode/useVSCodeCoordinatePointConversionSession";
import { initialCadDocumentState, useCadDocumentStore } from "../../src/state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../../src/state/cadUiStore";
import type { ExtensionToVscodeMessage, VscodeWebviewApi } from "../../src/vscode/protocol";
import { commitLineSplicePatch, compileFreshCanonicalText, type LineSplice } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import type { NuiRuntimeEvaluationRequest } from "./runtimeEvaluationService";
import type { CoordinatePointConversionOutputTarget } from "./coordinatePointConversionPresentation";

const mocks = vi.hoisted(() => ({
  activeTextEditor: undefined as TestEditor | undefined,
  textDocuments: [] as TestDocument[],
  evaluateCurrent: vi.fn(),
  prove:vi.fn().mockResolvedValue("proven"),
  showErrorMessage: vi.fn(),
  showInformationMessage: vi.fn(),
  showQuickPick: vi.fn(),
  showTextDocument: vi.fn(),
  ensureCanvas: vi.fn(),
  applySplices: vi.fn(),
  commands: new Map<string, () => Promise<void> | void>(),
  writable: true,
  acquireSession: vi.fn(),
  invalidateDocument: vi.fn(),
  closeDocument: vi.fn(),
  disposeRuntime: vi.fn(),
  executeCommand: vi.fn(),
  activeEditorListeners: [] as Array<(editor?: TestEditor) => void>,
  selectionListeners: [] as Array<(event: { textEditor: TestEditor }) => void>,
}));

vi.mock("vscode", () => ({
  env: { language: "en" },
  ViewColumn: { Beside: -2 },
  Uri: { file: (name: string) => pathToFileURL(name) },
  window: {
    get activeTextEditor() {
      return mocks.activeTextEditor;
    },
    get visibleTextEditors() {
      return mocks.activeTextEditor ? [mocks.activeTextEditor] : [];
    },
    showErrorMessage: mocks.showErrorMessage,
    showInformationMessage: mocks.showInformationMessage,
    showTextDocument: mocks.showTextDocument,
    onDidChangeActiveTextEditor: (listener: (editor?: TestEditor) => void) => {
      mocks.activeEditorListeners.push(listener);
      return { dispose: vi.fn() };
    },
    onDidChangeTextEditorSelection: (listener: (event: { textEditor: TestEditor }) => void) => {
      mocks.selectionListeners.push(listener);
      return { dispose: vi.fn() };
    }
  },
  workspace: {
    fs: { isWritableFileSystem: () => mocks.writable },
    get textDocuments() {
      return mocks.textDocuments;
    }
  },
  commands: {
    registerCommand: (id: string, run: () => Promise<void> | void) => {
      mocks.commands.set(id, run);
      return { dispose: () => { mocks.commands.delete(id); } };
    },
    executeCommand: mocks.executeCommand
  },
  Disposable: {
    from: (...items: Array<{ dispose: () => void }>) => ({
      dispose: () => items.forEach((item) => item.dispose())
    })
  }
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}), { virtual: true });

// These tests own Host admission, interactions, cancellation, and edit
// cardinality. The actual proof is separately exercised in the registered
// real-Rust integration suite and this replacement never enters production.
vi.mock("../../src/geometry/coordinateOffsetConversionProof",()=>({proveCoordinateOffsetConversion:mocks.prove}));
vi.mock("./nativeQuickInput", () => ({
  nativeShowQuickPick: mocks.showQuickPick
}));

vi.mock("./runtimeEvaluationService", () => ({
  createNuiRuntimeEvaluationService: vi.fn(() => ({
    evaluateCurrent: mocks.evaluateCurrent,
    invalidateDocument: mocks.invalidateDocument,
    closeDocument: mocks.closeDocument,
    dispose: mocks.disposeRuntime
  }))
}));

import {
  VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID,
  VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID,
  registerVscodeCoordinatePointConversionFeature,
  type CoordinatePointConversionCanvasEndpoint
} from "./coordinatePointConversionCommandFeature";

type TestDocument = {
  fileName: string;
  languageId: string;
  version: number;
  uri: { scheme: string; fsPath: string; toString: () => string };
  getText: () => string;
  offsetAt: (position: { line: number; character: number }) => number;
};

type TestEditor = {
  document: TestDocument;
  selection: { active:Cursor;anchor:Cursor;start?:Cursor;end?:Cursor };
  readonly selections:readonly TestEditor["selection"][];
};

type Cursor = { line: number; character: number };
const testEditorFor=(document:TestDocument,caret:Cursor):TestEditor=>({
  document,selection:{active:caret,anchor:caret,start:caret,end:caret},
  get selections(){return [this.selection];}
});


const documentFor = (source = "nui 1\n"): TestDocument => ({
  fileName: "/tmp/coordinate.nui",
  languageId: "nui",
  version: 1,
  uri: { scheme: "file", fsPath: "/tmp/coordinate.nui", toString: () => "file:///tmp/coordinate.nui" },
  getText: () => source,
  offsetAt: ({ line, character }) => source.split("\n").slice(0, line).reduce((length, text) => length + text.length + 1, character)
});

const featureFor = (
  output?: CoordinatePointConversionOutputTarget,
  activeCanvasEndpoint: () => CoordinatePointConversionCanvasEndpoint | null = () => null,
  displayLanguageFor?: () => string
) => registerVscodeCoordinatePointConversionFeature({
  output: output ? () => output : undefined,
  languageAnalysisSessionFor: () => {
    mocks.acquireSession();
    return {
      getSource: () => "nui 1\n",
      replaceSource: vi.fn(),
      getSourceRevision: () => 1
    } as never;
  },
  rustProcessOwner: { get: vi.fn() },
  ensureCanvas: mocks.ensureCanvas,
  activeCanvasEndpoint,
  displayLanguageFor,
  applySourceLineSplices: mocks.applySplices,
});

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

const settle = async (): Promise<void> => {
  for (let index = 0; index < 6; index += 1) await Promise.resolve();
};

afterEach(() => {
  mocks.activeTextEditor = undefined;
  mocks.writable = true;
  mocks.commands.clear();
  mocks.showErrorMessage.mockReset();
  mocks.showInformationMessage.mockReset();
  mocks.showQuickPick.mockReset();
  mocks.showTextDocument.mockReset();
  mocks.ensureCanvas.mockReset();
  mocks.applySplices.mockReset();
  mocks.textDocuments.length = 0;
  mocks.evaluateCurrent.mockReset();
  mocks.prove.mockReset().mockResolvedValue("proven");
  mocks.acquireSession.mockReset();
  mocks.invalidateDocument.mockReset();
  mocks.closeDocument.mockReset();
  mocks.disposeRuntime.mockReset();
  mocks.executeCommand.mockReset();
  mocks.activeEditorListeners.length = 0;
  mocks.selectionListeners.length = 0;
});

describe("explicit coordinate Source conversion", () => {
  it.each([
    VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID,
    VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID
  ])("requests evaluation only when %s is invoked", async (id) => {
    const document = documentFor();
    mocks.activeTextEditor = testEditorFor(document,{line:1,character:0});
    mocks.textDocuments.push(document);
    mocks.evaluateCurrent.mockResolvedValue(undefined);
    const feature = featureFor();

    expect(mocks.evaluateCurrent).not.toHaveBeenCalled();
    await mocks.commands.get(id)!();
    expect(mocks.evaluateCurrent).toHaveBeenCalledOnce();
    expect(mocks.acquireSession).toHaveBeenCalledOnce();
    expect(mocks.showErrorMessage).toHaveBeenCalledOnce();
    expect(mocks.executeCommand).not.toHaveBeenCalled();
    feature.dispose();
  });

  const coordinateFixture = [
    "nui 1",
    "point Base = coordinate(x: 10, y: 20)",
    "point Target = coordinate(x: 13, y: 24)",
    "point Other = coordinate(x: 16, y: 28)",
    "line Use = segment(start: Target, end: Base)"
  ].join("\n");

  const fixtureFor = (source = coordinateFixture) => {
    const document = documentFor(source);
    const caret = { line: 2, character: 7 };
    const editor: TestEditor = testEditorFor(document,caret);
    mocks.activeTextEditor = editor;
    mocks.textDocuments.push(document);
    const compiled = compileFreshCanonicalText(source);
    if (compiled.status === "fatal") throw new Error("fixture must compile");
    const evaluate = (doc: typeof compiled.doc) => evaluateElementsReference(
      doc.document.elements,
      buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: undefined })
    );
    const evaluation = evaluate(compiled.doc);
    const snapshotFor = (request: NuiRuntimeEvaluationRequest) => ({
      proof: {
        documentKey: request.documentKey,
        documentVersion: request.documentVersion,
        normalizedSource: request.source.normalizedSource,
        sourceRevision: request.source.sourceRevision
      },
      compiled: compiled.doc,
      evaluation
    });
    return { document, editor, compiled, evaluate, snapshotFor };
  };
  it("#2918 rejects crossing selections and multiple selections before any Source write",async()=>{
    const {editor,snapshotFor}=fixtureFor();
    const feature=featureFor();
    mocks.evaluateCurrent.mockImplementation(async(request:NuiRuntimeEvaluationRequest)=>snapshotFor(request));
    const caret=editor.selection.active;
    editor.selection={active:caret,anchor:{line:1,character:7}};
    await mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID)!();
    expect(mocks.showQuickPick).not.toHaveBeenCalled();expect(mocks.applySplices).not.toHaveBeenCalled();
    mocks.evaluateCurrent.mockClear();
    Object.defineProperty(editor,"selections",{value:[editor.selection,editor.selection],configurable:true});
    await mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID)!();
    expect(mocks.evaluateCurrent).not.toHaveBeenCalled();expect(mocks.applySplices).not.toHaveBeenCalled();
    feature.dispose();
  });


  it.each([VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID, VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID])(
    "#2161 refuses a proofless Canvas endpoint before starting evaluation: %s", async id => {
      const { document } = fixtureFor();
      const feature = featureFor(undefined, () => ({
        document: document as never, panel: { webview: { postMessage: vi.fn() } } as never,
        isAuthoritativeReady: () => true,
        targetSources: () => [{ runtimeElementId: "point-target", sourceStatementIndex: 2 }]
      }));
      try {
        await mocks.commands.get(id)!();
        await settle();
        expect(mocks.evaluateCurrent).not.toHaveBeenCalled();
        expect(mocks.showQuickPick).not.toHaveBeenCalled();
        expect(mocks.applySplices).not.toHaveBeenCalled();
      } finally {
        feature.dispose();
      }
    }
  );

  it.each([VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID, VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID])(
    "#2161 retires Canvas conversion during evaluation and before apply: %s", async id => {
      const { document, compiled, snapshotFor } = fixtureFor();
      const target = compiled.doc.document.elements.find(element => element.name === "Target")!;
      const sourceStatementIndex = [...compiled.doc.statementMap.elementIdByStatementIndex]
        .find(([, elementId]) => elementId === target.id)?.[0];
      expect(sourceStatementIndex).toBeTypeOf("number");
      const panel = { reveal: vi.fn(), webview: { postMessage: vi.fn() } };
      const targets = [{ runtimeElementId: target.id, sourceStatementIndex: sourceStatementIndex! }];
      let generation = 1;
      let containsGenerated = false;
      const selectGenerated = () => { containsGenerated = true; generation++; };
      const keepOrdinaryOnly = () => { containsGenerated = false; generation++; };
      const feature = featureFor(undefined, () => {
        const captured = generation;
        return {
          document: document as never, panel: panel as never, isAuthoritativeReady: () => true,
          selectionGeneration: captured, targetSources: () => containsGenerated ? [] : targets,
          canvasSelectionIsCurrent: () => captured === generation && !containsGenerated
        };
      });
      const invoke = () => mocks.commands.get(id)!();
      const pickBase = (items: Array<{ label: string }>) => items.find(item => item.label === "Base");
      try {
        selectGenerated();
        await invoke();
        expect(mocks.evaluateCurrent).not.toHaveBeenCalled();
        keepOrdinaryOnly();

        const lateStart = deferred<void>();
        mocks.evaluateCurrent.mockImplementationOnce(async (request: NuiRuntimeEvaluationRequest) => {
          await lateStart.promise;
          return snapshotFor(request);
        });
        await invoke();
        await vi.waitFor(() => expect(mocks.evaluateCurrent).toHaveBeenCalledTimes(1));
        selectGenerated();
        keepOrdinaryOnly();
        lateStart.resolve();
        await settle();
        expect(mocks.showQuickPick).not.toHaveBeenCalled();

        const lateApply = deferred<void>();
        mocks.evaluateCurrent.mockImplementation(async (request: NuiRuntimeEvaluationRequest) => snapshotFor(request));
        mocks.showQuickPick.mockImplementationOnce(async items => {
          await lateApply.promise;
          return pickBase(items);
        });
        await invoke();
        await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
        selectGenerated();
        keepOrdinaryOnly();
        lateApply.resolve();
        await vi.waitFor(() => expect(mocks.showErrorMessage).toHaveBeenCalled());
        expect(mocks.applySplices).not.toHaveBeenCalled();
        expect(panel.webview.postMessage).not.toHaveBeenCalled();
        expect(document.getText()).toBe(coordinateFixture);

        mocks.showQuickPick.mockImplementation(async items => pickBase(items));
        mocks.applySplices.mockResolvedValue(true);
        await invoke();
        await vi.waitFor(() => expect(mocks.applySplices).toHaveBeenCalledTimes(1));
      } finally {
        feature.dispose();
      }
    }
  );

  it.each([
    [VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID, /dx: 3,\s+dy: 4/, "fresh"],
    [VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID, /angle: 53\.13010235415\d+,\s+distance: 5/, "edit-undo"]
  ] as const)("#1914 hands real Source Pick into independent Canvas: %s (%s, %s)", async (id, expected, history) => {
    const { document, editor, compiled, evaluate, snapshotFor } = fixtureFor();
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const canvasStore = useCadDocumentStore.getState();
    canvasStore.replaceTextDocument(coordinateFixture, { currentFilePath: null, dirtySinceSave: false });
    if (history === "edit-undo") {
      canvasStore.commitText(coordinateFixture.replace("x: 13", "x: 30"), "test");
      useCadDocumentStore.getState().undo();
    }
    const local = useCadDocumentStore.getState();
    expect(local.sourceText).toBe(coordinateFixture);
    const hostTarget = compiled.doc.document.elements.find(e => e.name === "Target")!.id;
    const canvasTarget = local.doc.document.elements.find(e => e.name === "Target")!.id;
    const baseId = local.doc.document.elements.find(e => e.name === "Base")!.id;
    const otherId = local.doc.document.elements.find(e => e.name === "Other")!.id;
    const owner = (doc: typeof local.doc, runtimeId: string) => [...doc.statementMap.elementIdByStatementIndex]
      .find(([, value]) => value === runtimeId)?.[0];
    const hostIndex = owner(compiled.doc, hostTarget);
    expect(hostIndex).toBeDefined();
    expect(owner(local.doc, canvasTarget)).toBe(hostIndex);
    expect(hostTarget).not.toBe(canvasTarget);
    useCadUiStore.getState().setCanvasSelectionEligibility(local.elements, new Set(local.elements.map(e => e.id)));
    useCadUiStore.getState().setSelectedElementIds([otherId], otherId);
    expect(useCadUiStore.getState().selectedElementId).toBe(otherId);
    const panel = {
      reveal: vi.fn(), onDidDispose: vi.fn(() => ({ dispose: vi.fn() })),
      webview: { onDidReceiveMessage: vi.fn(() => ({ dispose: vi.fn() })), postMessage: vi.fn() }
    };
    const postToHost = { postMessage: vi.fn() } satisfies VscodeWebviewApi;
    const postCanvasCommit = vi.fn();
    const [version,uri] = [document.version,document.uri.toString()];
    const currentAuthorityFor = () => ({documentVersion:version,normalizedSource:coordinateFixture,hostDocumentUri:uri});
    const evaluation = evaluate(local.doc);
    let evaluationIsCurrent = history === "fresh";
    let canvasReady = history === "fresh";
    const currentContextFor = () => ({
      document: {
        sourceText: local.sourceText, doc: local.doc, docText: local.docText,
        diagnostics: local.diagnostics, bindingIssueDiagnostics: local.bindingIssueDiagnostics,
        typedDependencyGraph: local.typedDependencyGraph
      },
      source: { normalizedSource: local.sourceText, sourceRevision: local.doc.statementMap.sourceRevision },
      evaluation, evaluationIsCurrent
    });
    const hook = renderHook(() => useVSCodeCoordinatePointConversionSession({
      api:postToHost,currentAuthorityFor,currentContextFor,postCanvasCommit
    }));
    mocks.ensureCanvas.mockResolvedValue({document,panel,isAuthoritativeReady:()=>canvasReady});
    mocks.evaluateCurrent.mockImplementation(async (request: NuiRuntimeEvaluationRequest) => snapshotFor(request));
    mocks.showQuickPick.mockImplementation(async (items: Array<{ kind: string }>) => items.find(item => item.kind === "canvas"));
    mocks.showTextDocument.mockResolvedValue(editor);
    const feature = featureFor();
    try {
      await mocks.commands.get(id)!();
      expect(mocks.showQuickPick).toHaveBeenCalledOnce();
      if (!canvasReady) {
        expect(panel.webview.postMessage).not.toHaveBeenCalled();
        canvasReady = true;
        const notifyReady = (panel.webview.onDidReceiveMessage.mock.calls as unknown[][])[0]![0] as (message:unknown)=>void;
        notifyReady({type:"webviewAuthoritativeDocumentReady",documentVersion:version});
      }
      expect(panel.webview.postMessage).toHaveBeenCalledOnce();
      const message = JSON.parse(JSON.stringify(panel.webview.postMessage.mock.calls[0]![0])) as ExtensionToVscodeMessage;
      expect(message).toMatchObject({type:"coordinatePointConversionStart",origin:"source",canvasBasePick:true,documentUri:uri,documentVersion:version});
      act(() => {window.dispatchEvent(new MessageEvent("message",{data:message}));});
      if (!evaluationIsCurrent) {
        expect(hook.result.current.session).toBeNull();
        expect(postCanvasCommit).not.toHaveBeenCalled();
        evaluationIsCurrent = true;
        hook.rerender();
      }
      if (!hook.result.current.session) {
        const rejected = postToHost.postMessage.mock.calls[0]?.[0];
        expect(rejected).toMatchObject({status:"rejected",classification:"all-skipped",skippedTargets:[{targetId:hostTarget,reason:{code:"target-not-found"}}]});
        expect(postCanvasCommit).not.toHaveBeenCalled();
        expect(mocks.applySplices).not.toHaveBeenCalled();
        process.stdout.write("#1914 RED " + JSON.stringify({history,hostTarget,canvasTarget,hostIndex,actual:message,result:rejected})+"\n");
      }
      const session = hook.result.current.session;
      expect(session).not.toBeNull(); // Exact-base failure: the Host's runtime ID is not a Canvas target.
      expect(message).toMatchObject({ sourceTarget: { sourceStatementIndex: hostIndex, hostDocumentUri: uri, normalizedSource: coordinateFixture } });
      expect(session!.targetIds).toEqual([canvasTarget]);
      expect(mocks.applySplices).not.toHaveBeenCalled();
      expect(postCanvasCommit).not.toHaveBeenCalled();
      const base = session!.baseCandidates.find(candidate=>candidate.sourceElementId===baseId)!;
      expect(base).toBeDefined();
      act(() => hook.result.current.selectBase(base.key));
      act(() => hook.result.current.confirm());
      expect(postCanvasCommit).toHaveBeenCalledOnce();
      const converted = useCadDocumentStore.getState();
      expect(converted.sourceText).toContain("from: Base");
      expect(converted.sourceText).toMatch(expected);
      expect(converted.sourceText).toContain("point Other = coordinate(x: 16, y: 28)");
      expect(converted.sourceText).toContain("line Use = segment(start: Target, end: Base)");
      const newId = converted.doc.document.elements.find(e=>e.name==="Target")!.id;
      expect(evaluate(converted.doc).computedGeometry.get(newId)).toMatchObject({kind:"point",x:expect.closeTo(13,8),y:expect.closeTo(24,8)});
      act(() => useCadDocumentStore.getState().undo());
      expect(useCadDocumentStore.getState().sourceText).toBe(coordinateFixture);
    } finally {
      feature.dispose(); hook.unmount();
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
    }
  });

  it.each([
    [VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID, /dx: 3,\s+dy: 4/],
    [VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID, /angle: 53\.13010235415\d+,\s+distance: 5/]
  ])("converts through the registered command %s and preserves the evaluated point", async (id, expected) => {
    const { editor, compiled, evaluate, snapshotFor } = fixtureFor();
    mocks.evaluateCurrent.mockImplementation(async (request: NuiRuntimeEvaluationRequest) => snapshotFor(request));
    mocks.showQuickPick.mockImplementation(async (items: Array<{ label: string }>) => items.find(item => item.label === "Base"));
    mocks.applySplices.mockResolvedValue(true);
    const feature = featureFor();
    await mocks.commands.get(id)!();

    expect(mocks.evaluateCurrent).toHaveBeenCalledTimes(2);
    expect(mocks.applySplices).toHaveBeenCalledOnce();
    const [recipient, version, rawSource, splices] = mocks.applySplices.mock.calls[0] as [TestEditor, number, string, LineSplice[]];
    expect(recipient).toBe(editor);
    expect(version).toBe(1);
    expect(rawSource).toBe(coordinateFixture);
    const result = commitLineSplicePatch(compiled, splices);
    if (result.status !== "committed") throw new Error("expected guarded splices to commit");
    expect(result.value.sourceText).toContain("from: Base");
    expect(result.value.sourceText).toMatch(expected);
    expect(result.value.sourceText).toContain("line Use = segment(start: Target, end: Base)");
    const idAfter = result.value.doc.document.elements.find(element => element.name === "Target")!.id;
    const pointAfter = evaluate(result.value.doc).computedGeometry.get(idAfter);
    expect(pointAfter?.kind).toBe("point");
    if (pointAfter?.kind !== "point") throw new Error("expected an evaluated point");
    expect(pointAfter.x).toBeCloseTo(13, 9);
    expect(pointAfter.y).toBeCloseTo(24, 9);
    feature.dispose();
  });

  it.each([
    [VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID, /dx: 3,\s+dy: 4/],
    [VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID, /angle: 53\.13010235415\d+,\s+distance: 5/]
  ])("#2074 completes %s independently of an undismissed success notice", async (id, expected) => {
    const { document, editor, compiled, evaluate, snapshotFor } = fixtureFor();
    const evaluation = deferred<void>();
    const picker = deferred<void>();
    const commit = deferred<void>();
    const notice = deferred<undefined>();
    const evaluationStarted = deferred<void>();
    const pickerStarted = deferred<void>();
    const commitStarted = deferred<void>();
    const noticeShown = deferred<void>();
    let committed: ReturnType<typeof commitLineSplicePatch> | undefined;
    let complete = false;
    let beforeDismissal: { commandComplete: boolean; sourceRestorations: number } | undefined;
    mocks.evaluateCurrent.mockImplementation(async (request: NuiRuntimeEvaluationRequest) => {
      evaluationStarted.resolve();
      await evaluation.promise;
      return snapshotFor(request);
    });
    mocks.showQuickPick.mockImplementation(async (items: Array<{ label: string }>) => {
      pickerStarted.resolve();
      await picker.promise;
      return items.find(item => item.label === "Base");
    });
    mocks.applySplices.mockImplementation(async (recipient: TestEditor, version: number, rawSource: string, splices: LineSplice[]) => {
      expect(recipient).toBe(editor);
      expect(version).toBe(1);
      expect(rawSource).toBe(coordinateFixture);
      commitStarted.resolve();
      await commit.promise;
      const result = commitLineSplicePatch(compiled, splices);
      if (result.status !== "committed") throw new Error("expected conversion transaction to commit");
      committed = result;
      document.getText = () => result.value.sourceText;
      document.version += 1;
      return true;
    });
    mocks.showInformationMessage.mockImplementation(() => {
      noticeShown.resolve();
      return notice.promise;
    });
    mocks.showTextDocument.mockResolvedValue(editor);
    const feature = featureFor();
    const running = Promise.resolve(mocks.commands.get(id)!()).then(() => { complete = true; });
    const pendingBeforeCommit = (): void => {
      expect(complete).toBe(false);
      expect(document.getText()).toBe(coordinateFixture);
      expect(mocks.showInformationMessage).not.toHaveBeenCalled();
      expect(mocks.showTextDocument).not.toHaveBeenCalled();
    };
    try {
      await evaluationStarted.promise;
      pendingBeforeCommit();
      evaluation.resolve();
      await pickerStarted.promise;
      pendingBeforeCommit();
      picker.resolve();
      await commitStarted.promise;
      pendingBeforeCommit();
      commit.resolve();
      await noticeShown.promise;
      await new Promise<void>(resolve => setImmediate(resolve));

      expect(mocks.applySplices).toHaveBeenCalledOnce();
      expect(document.version).toBe(2);
      expect(document.getText()).toContain("from: Base");
      expect(document.getText()).toMatch(expected);
      expect(document.getText()).toContain("point Other = coordinate(x: 16, y: 28)");
      expect(document.getText()).toContain("line Use = segment(start: Target, end: Base)");
      if (committed?.status !== "committed") throw new Error("expected committed Source before notification");
      const candidate = committed.value.doc;
      const target = candidate.document.elements.find(element => element.name === "Target")!;
      expect(evaluate(candidate).computedGeometry.get(target.id)).toMatchObject({
        kind: "point", x: expect.closeTo(13, 8), y: expect.closeTo(24, 8)
      });
      expect(mocks.showInformationMessage).toHaveBeenCalledExactlyOnceWith("nuinuiCAD: Converted 1 coordinate point(s).");
      beforeDismissal = {
        commandComplete: complete,
        sourceRestorations: mocks.showTextDocument.mock.calls.length
      };
    } finally {
      evaluation.resolve();
      picker.resolve();
      commit.resolve();
      notice.resolve(undefined);
      try {
        await running;
      } finally {
        feature.dispose();
      }
    }
    expect(complete).toBe(true);
    expect(mocks.showTextDocument).toHaveBeenCalledExactlyOnceWith(document, {
      preserveFocus: false, preview: false, selection: editor.selection
    });
    expect(mocks.applySplices).toHaveBeenCalledOnce();
    expect(beforeDismissal, "committed conversion must not wait for notice dismissal").toEqual({
      commandComplete: true,
      sourceRestorations: 1
    });
  });

  it("#2074 retires a refused edit without waiting and ignores late notification failures", async () => {
    const { document, editor, snapshotFor } = fixtureFor();
    const output = { clear: vi.fn(), appendLine: vi.fn(), show: vi.fn() };
    const old = deferred<string | undefined>();
    const latest = deferred<string | undefined>();
    const report = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = new Error("notification response failed");
    mocks.evaluateCurrent.mockImplementation(async (request: NuiRuntimeEvaluationRequest) => snapshotFor(request));
    mocks.showQuickPick.mockImplementation(async (items: Array<{ label: string }>) => items.find(item => item.label === "Base"));
    mocks.applySplices.mockResolvedValue(false);
    mocks.showErrorMessage.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
    const feature = featureFor(output);
    const runs: Promise<unknown>[] = [];
    try {
      for (const id of [VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID, VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID]) {
        let complete = false;
        runs.push(Promise.resolve(mocks.commands.get(id)!()).then(() => { complete = true; }));
        await new Promise<void>(resolve => setImmediate(resolve));
        expect(complete).toBe(true);
      }
      expect(mocks.showErrorMessage.mock.calls).toEqual(Array.from({ length: 2 }, () => [
        "nuinuiCAD: Could not apply coordinate-point conversion.", "Show Details"
      ]));
      expect(mocks.applySplices).toHaveBeenCalledTimes(2);
      expect(mocks.showInformationMessage).not.toHaveBeenCalled();
      expect(document.getText()).toBe(coordinateFixture);
      expect(document.version).toBe(1);
      expect(output.appendLine).toHaveBeenCalledTimes(2);
      expect(output.appendLine).toHaveBeenLastCalledWith(expect.stringContaining("Mode: angle-distance"));
      expect(output.show).not.toHaveBeenCalled();

      const nextEditor = { ...editor, document: documentFor() };
      mocks.activeTextEditor = nextEditor;
      for (const listener of mocks.activeEditorListeners) listener(nextEditor);
      feature.dispose();
      latest.resolve("Show Details");
      old.reject(error);
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(output.show).toHaveBeenCalledExactlyOnceWith(true);
      expect(output.clear).toHaveBeenCalledTimes(2);
      expect(output.appendLine).toHaveBeenCalledTimes(2);
      expect(output.appendLine).toHaveBeenLastCalledWith(expect.stringContaining("Mode: angle-distance"));
      expect(mocks.showTextDocument).not.toHaveBeenCalled();
      expect(mocks.activeTextEditor).toBe(nextEditor);
      expect(mocks.applySplices).toHaveBeenCalledTimes(2);
      expect(document.getText()).toBe(coordinateFixture);
      expect(report).toHaveBeenCalledExactlyOnceWith("nuinuiCAD: Coordinate-point conversion presentation failed.", error);
    } finally {
      old.resolve(undefined);
      latest.resolve(undefined);
      feature.dispose();
      report.mockRestore();
      await Promise.allSettled(runs);
    }
  });

  it.each(["throws", "rejects"] as const)("#2074 contains an unavailable-evaluation notice that %s", async (failure) => {
    const document = documentFor();
    mocks.activeTextEditor = testEditorFor(document,{line:0,character:0});
    mocks.textDocuments.push(document);
    mocks.evaluateCurrent.mockResolvedValue(undefined);
    const error = new Error("notification unavailable");
    const report = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.showErrorMessage.mockImplementation(() => {
      if (failure === "throws") throw error;
      return Promise.reject(error);
    });
    const feature = featureFor();
    try {
      await mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID)!();
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(mocks.showErrorMessage).toHaveBeenCalledExactlyOnceWith(
        "The current document or evaluation result could not be obtained. Try the command again."
      );
      expect(report).toHaveBeenCalledExactlyOnceWith("nuinuiCAD: Coordinate-point conversion presentation failed.", error);
      expect(mocks.showInformationMessage).not.toHaveBeenCalled();
      expect(mocks.showTextDocument).not.toHaveBeenCalled();
      expect(mocks.applySplices).not.toHaveBeenCalled();
    } finally {
      feature.dispose();
      report.mockRestore();
    }
  });

  it.each([
    { reason: "no-point", language: "en", message: "Cannot identify a point at the cursor" },
    { reason: "wrong", language: "ja", message: "この作り方の点はこの変換の対象外" },
    { reason: "stale", language: "en", message: "The current document or evaluation result is stale" }
  ])("#2641 distinguishes palette failure $reason without a picker", async ({ reason, language, message }) => {
    const source = reason === "wrong" ? coordinateFixture.replace(
      "point Target = coordinate(x: 13, y: 24)", "point Target = offset(from: Base, dx: 3, dy: 4)") : coordinateFixture;
    const { document, editor, snapshotFor } = fixtureFor(source);
    if (reason === "no-point") editor.selection.active = { line: 0, character: 1 };
    mocks.evaluateCurrent.mockImplementation(async (request: NuiRuntimeEvaluationRequest) => {
      const snapshot = snapshotFor(request);
      return reason === "stale" ? { ...snapshot, proof: { ...snapshot.proof, sourceRevision: -1 } } : snapshot;
    });
    const feature = featureFor(undefined, undefined, () => language);
    try {
      await mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID)!();
      expect(mocks.showErrorMessage).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(message));
      expect(mocks.showQuickPick).not.toHaveBeenCalled();
      expect(mocks.applySplices).not.toHaveBeenCalled();
      expect(document.getText()).toBe(source);
    } finally { feature.dispose(); }
  });

  it("#2641 identifies an offset whose direct conversion could not be resolved without calling it unsupported", async () => {
    const source = coordinateFixture.replace(
      "point Target = coordinate(x: 13, y: 24)", "point Target = offset(from: Base, dx: 3, dy: 4)");
    const { document, compiled, snapshotFor } = fixtureFor(source);
    mocks.evaluateCurrent.mockImplementation(async (request: NuiRuntimeEvaluationRequest) => snapshotFor(request));
    const direct = vi.fn();
    const feature = registerVscodeCoordinatePointConversionFeature({
      sourceToPolar: direct,
      readModuleSourceAuthority: () => ({
        compiled: compiled.doc, sourceRevision: -1, isCurrent: () => false,
        savedDependenciesAreCurrent: async () => false
      }),
      languageAnalysisSessionFor: () => ({ getSource: () => source, getSourceRevision: () => 1 }) as never,
      rustProcessOwner: { get: vi.fn() }, ensureCanvas: mocks.ensureCanvas, activeCanvasEndpoint: () => null,
      applySourceLineSplices: mocks.applySplices, displayLanguageFor: () => "en"
    });
    try {
      await mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID)!();
      expect(mocks.showErrorMessage).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(
        "Cannot verify this point in the current scope"));
      expect(direct).not.toHaveBeenCalled();
      expect(mocks.showQuickPick).not.toHaveBeenCalled();
      expect(mocks.applySplices).not.toHaveBeenCalled();
      expect(document.getText()).toBe(source);
    } finally { feature.dispose(); }
  });

  it.each(["caret", "edit", "editor", "close"] as const)("does not expose stale evaluation when %s changes in flight", async (change) => {
    const { document, editor, snapshotFor } = fixtureFor();
    let finish!: () => void;
    mocks.evaluateCurrent.mockImplementation((request: NuiRuntimeEvaluationRequest) => new Promise(resolve => {
      finish = () => resolve(snapshotFor(request));
    }));
    const feature = featureFor();
    const running = mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID)!();
    switch (change) {
      case "caret":
        editor.selection.active = { line: 3, character: 8 };
        for (const listener of mocks.selectionListeners) listener({ textEditor: editor });
        break;
      case "editor":
        mocks.activeTextEditor = { ...editor, document: documentFor() };
        for (const listener of mocks.activeEditorListeners) listener(mocks.activeTextEditor);
        break;
      case "edit":
        document.version += 1;
        feature.handleDocumentChange(document as never);
        break;
      case "close":
        mocks.textDocuments.splice(0, 1, documentFor());
        feature.handleDocumentClose(document as never);
        break;
    }
    finish();
    await running;
    expect(mocks.showQuickPick).not.toHaveBeenCalled();
    expect(mocks.applySplices).not.toHaveBeenCalled();
    expect(mocks.evaluateCurrent).toHaveBeenCalledOnce();
    feature.dispose();
  });

  it("does not write if the caret moves during the post-picker evaluation", async () => {
    const { editor, snapshotFor } = fixtureFor();
    let completeRevalidation!: () => void;
    mocks.evaluateCurrent
      .mockImplementationOnce(async (request: NuiRuntimeEvaluationRequest) => snapshotFor(request))
      .mockImplementationOnce((request: NuiRuntimeEvaluationRequest) => new Promise(resolve => {
        completeRevalidation = () => resolve(snapshotFor(request));
      }));
    mocks.showQuickPick.mockImplementation(async (items: Array<{ label: string }>) => items.find(item => item.label === "Base"));
    const feature = featureFor();
    const running = mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID)!();
    await vi.waitFor(() => expect(completeRevalidation).toBeDefined());
    const moved = { line: 3, character: 8 };
    editor.selection = { active:moved,anchor:moved,start:moved,end:moved };
    for (const listener of mocks.selectionListeners) listener({ textEditor: editor });
    completeRevalidation();
    await running;
    expect(mocks.showQuickPick).toHaveBeenCalledOnce();
    expect(mocks.applySplices).not.toHaveBeenCalled();
    feature.dispose();
  });

  it("rejects a native choice after switching to a second editor of the same document and back", async () => {
    const { editor, snapshotFor } = fixtureFor();
    mocks.evaluateCurrent.mockImplementation(async (request: NuiRuntimeEvaluationRequest) => snapshotFor(request));
    let choose!: () => void;
    mocks.showQuickPick.mockImplementation((items: Array<{ label: string }>) => new Promise(resolve => {
      choose = () => resolve(items.find(item => item.label === "Base"));
    }));
    const feature = featureFor();
    const running = mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID)!();
    await vi.waitFor(() => expect(choose).toBeDefined());
    mocks.activeTextEditor = { ...editor };
    for (const listener of mocks.activeEditorListeners) listener(mocks.activeTextEditor);
    mocks.activeTextEditor = editor;
    for (const listener of mocks.activeEditorListeners) listener(editor);
    choose();
    await running;
    expect(mocks.applySplices).not.toHaveBeenCalled();
    expect(mocks.evaluateCurrent).toHaveBeenCalledOnce();
    feature.dispose();
  });

  it.each(["caret", "editor", "close", "edit"] as const)(
    "#1914 cannot resend a retired Source Pick when Canvas finally signals Ready: %s", async (change) => {
      const { document, editor, snapshotFor } = fixtureFor();
      let ready = false;
      const panel = {
        reveal: vi.fn(),
        onDidDispose: vi.fn(() => ({ dispose: vi.fn() })),
        webview: { onDidReceiveMessage: vi.fn(() => ({ dispose: vi.fn() })), postMessage: vi.fn() }
      };
      mocks.ensureCanvas.mockResolvedValue({ document, panel, isAuthoritativeReady: () => ready });
      mocks.evaluateCurrent.mockImplementation(async (request: NuiRuntimeEvaluationRequest) => snapshotFor(request));
      mocks.showQuickPick.mockImplementation(async (items: Array<{ kind: string }>) => items.find(item=>item.kind==="canvas"));
      mocks.showTextDocument.mockResolvedValue(editor);
      const feature = featureFor();
      try {
        await mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID)!();
        expect(panel.webview.postMessage).not.toHaveBeenCalled();
        const receive = (panel.webview.onDidReceiveMessage.mock.calls as unknown[][])[0]![0] as (m:unknown)=>void;
        const originalSelection = editor.selection;
        if (change === "caret") {
          const moved = {line:3,character:9};
          editor.selection = {active:moved,anchor:moved,start:moved,end:moved};
          for (const listener of mocks.selectionListeners) listener({textEditor:editor});
          editor.selection = originalSelection; // Returning to the same caret does not revive the old request.
        } else if (change === "editor") {
          mocks.activeTextEditor = {...editor};
          for (const listener of mocks.activeEditorListeners) listener(mocks.activeTextEditor);
          mocks.activeTextEditor = editor;
        } else if (change === "close") {
          mocks.textDocuments.splice(0,1,documentFor(coordinateFixture));
          feature.handleDocumentClose(document as never);
        } else {
          document.version++;
          feature.handleDocumentChange(document as never);
        }
        ready = true;
        receive({type:"webviewAuthoritativeDocumentReady",documentVersion:1});
        expect(panel.webview.postMessage).not.toHaveBeenCalled();
        expect(mocks.applySplices).not.toHaveBeenCalled();
      } finally { feature.dispose(); }
    }
  );

  it.each(["switch", "supersede", "close", "edit", "intentional focus"] as const)(
    "validates Canvas handoff after showTextDocument: %s", async (event) => {
      const { document, editor, snapshotFor } = fixtureFor();
      const panel = {
        reveal: vi.fn(),
        onDidDispose: vi.fn(() => ({ dispose: vi.fn() })),
        webview: { onDidReceiveMessage: vi.fn(() => ({ dispose: vi.fn() })), postMessage: vi.fn() }
      };
      mocks.ensureCanvas.mockResolvedValue({ document, panel, isAuthoritativeReady: () => true });
      mocks.evaluateCurrent.mockImplementation(async (request: NuiRuntimeEvaluationRequest) => snapshotFor(request));
      mocks.showQuickPick.mockImplementationOnce(async (items: Array<{ kind: string }>) => items.find(item => item.kind === "canvas"));
      let finishShow!: () => void;
      mocks.showTextDocument.mockImplementationOnce(() => new Promise(resolve => {
        finishShow = () => resolve(editor);
      }));
      const feature = featureFor();
      const running = mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID)!();
      await vi.waitFor(() => expect(finishShow).toBeDefined());
      if (event === "supersede") {
        mocks.showQuickPick.mockResolvedValueOnce(undefined);
        await mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID)!();
      } else if (event === "edit") {
        document.version += 1;
        feature.handleDocumentChange(document as never);
      } else if (event === "close") {
        mocks.textDocuments.splice(0, 1, documentFor(coordinateFixture));
        feature.handleDocumentClose(document as never);
      } else if (event === "switch") {
        mocks.activeTextEditor = { ...editor };
        for (const listener of mocks.activeEditorListeners) listener(mocks.activeTextEditor);
        mocks.activeTextEditor = editor;
        for (const listener of mocks.activeEditorListeners) listener(editor);
      } else {
        mocks.activeTextEditor = undefined;
        for (const listener of mocks.activeEditorListeners) listener(undefined);
        mocks.activeTextEditor = editor;
        for (const listener of mocks.activeEditorListeners) listener(editor);
      }
      finishShow();
      await running;
      if (event === "intentional focus") {
        expect(panel.reveal).toHaveBeenCalledOnce();
        expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
          type: "coordinatePointConversionStart", canvasBasePick: true, origin: "source"
        }));
      } else {
        expect(panel.reveal).not.toHaveBeenCalled();
        expect(panel.webview.onDidReceiveMessage).not.toHaveBeenCalled();
      }
      feature.dispose();
    }
  );

  it("does not restore Source focus if the document closes while Canvas is being created", async () => {
    const { document, snapshotFor } = fixtureFor();
    mocks.evaluateCurrent.mockImplementation(async (request: NuiRuntimeEvaluationRequest) => snapshotFor(request));
    mocks.showQuickPick.mockImplementationOnce(async (items: Array<{ kind: string }>) => items.find(item => item.kind === "canvas"));
    let finishOpening!: (value: unknown) => void;
    mocks.ensureCanvas.mockImplementationOnce(() => new Promise(resolve => { finishOpening = resolve; }));
    const feature = featureFor();
    const running = mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID)!();
    await vi.waitFor(() => expect(finishOpening).toBeDefined());
    mocks.textDocuments.splice(0, 1, documentFor(coordinateFixture));
    feature.handleDocumentClose(document as never);
    const panel = { reveal: vi.fn() };
    finishOpening({ document, panel, isAuthoritativeReady: () => true });
    await running;
    expect(mocks.showTextDocument).not.toHaveBeenCalled();
    expect(panel.reveal).not.toHaveBeenCalled();
    feature.dispose();
  });

  it("keeps Source unchanged when the native picker is cancelled", async () => {
    const { snapshotFor } = fixtureFor();
    mocks.evaluateCurrent.mockImplementation(async (request: NuiRuntimeEvaluationRequest) => snapshotFor(request));
    mocks.showQuickPick.mockResolvedValue(undefined);
    const feature = featureFor();
    await mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_ANGLE_DISTANCE_COMMAND_ID)!();
    expect(mocks.showQuickPick).toHaveBeenCalledOnce();
    expect(mocks.applySplices).not.toHaveBeenCalled();
    feature.dispose();
  });

  it("#1914 does no session acquisition or runtime evaluation during ordinary Source interactions", async () => {
    const document = documentFor();
    const editor = testEditorFor(document,{line:1,character:0});
    mocks.activeTextEditor = editor;
    mocks.textDocuments.push(document);
    mocks.evaluateCurrent.mockResolvedValue(undefined);
    const feature = featureFor();
    await settle();
    mocks.executeCommand.mockReset();
    mocks.evaluateCurrent.mockClear();

    for (const onActiveEditor of mocks.activeEditorListeners) onActiveEditor(editor);
    for (const onSelection of mocks.selectionListeners) onSelection({ textEditor: editor });
    feature.handleDocumentChange(document as never);
    await settle();

    expect(mocks.evaluateCurrent.mock.calls.length, "background runtime requests").toBe(0);
    expect(mocks.acquireSession).not.toHaveBeenCalled();
    expect(mocks.invalidateDocument).toHaveBeenCalledWith(document.uri.toString());
    feature.handleDocumentClose(document as never);
    expect(mocks.closeDocument).toHaveBeenCalledWith(document.uri.toString());
    feature.dispose();
    expect(mocks.disposeRuntime).toHaveBeenCalledOnce();
  });

  it("fails closed before runtime evaluation for read-only, non-current, or unsupported Source", async () => {
    const document = documentFor();
    const editor = testEditorFor(document,{line:1,character:0});
    const feature = featureFor();
    const run = mocks.commands.get(VSCODE_COORDINATE_POINT_CONVERSION_XY_COMMAND_ID)!;
    await run();
    mocks.activeTextEditor = editor;
    mocks.textDocuments.push(documentFor());
    await run();
    mocks.textDocuments.push(document);
    mocks.writable = false;
    await run();
    mocks.writable = true;
    document.languageId = "plaintext";
    await run();
    expect(mocks.evaluateCurrent).not.toHaveBeenCalled();
    expect(mocks.acquireSession).not.toHaveBeenCalled();
    feature.dispose();
  });
});
