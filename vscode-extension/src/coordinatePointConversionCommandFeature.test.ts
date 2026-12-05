import { afterEach, describe, expect, it, vi } from "vitest";
import { commitLineSplicePatch, compileFreshCanonicalText, type LineSplice } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import type { NuiRuntimeEvaluationRequest } from "./runtimeEvaluationService";

const mocks = vi.hoisted(() => ({
  activeTextEditor: undefined as TestEditor | undefined,
  textDocuments: [] as TestDocument[],
  evaluateCurrent: vi.fn(),
  showErrorMessage: vi.fn(),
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
  window: {
    get activeTextEditor() {
      return mocks.activeTextEditor;
    },
    get visibleTextEditors() {
      return mocks.activeTextEditor ? [mocks.activeTextEditor] : [];
    },
    showErrorMessage: mocks.showErrorMessage,
    showInformationMessage: async () => undefined,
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
  registerVscodeCoordinatePointConversionFeature
} from "./coordinatePointConversionCommandFeature";

type TestDocument = {
  fileName: string;
  languageId: string;
  version: number;
  uri: { scheme: string; toString: () => string };
  getText: () => string;
  offsetAt: (position: { line: number; character: number }) => number;
};

type TestEditor = {
  document: TestDocument;
  selection: { active: Cursor; start?: Cursor; end?: Cursor };
};

type Cursor = { line: number; character: number };

const documentFor = (source = "nui 1\n"): TestDocument => ({
  fileName: "/tmp/coordinate.nui",
  languageId: "nui",
  version: 1,
  uri: { scheme: "file", toString: () => "file:///tmp/coordinate.nui" },
  getText: () => source,
  offsetAt: ({ line, character }) => source.split("\n").slice(0, line).reduce((length, text) => length + text.length + 1, character)
});

const featureFor = () => registerVscodeCoordinatePointConversionFeature({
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
  activeCanvasEndpoint: () => null,
  applySourceLineSplices: mocks.applySplices,
});

const settle = async (): Promise<void> => {
  for (let index = 0; index < 6; index += 1) await Promise.resolve();
};

afterEach(() => {
  mocks.activeTextEditor = undefined;
  mocks.writable = true;
  mocks.commands.clear();
  mocks.showErrorMessage.mockReset();
  mocks.showQuickPick.mockReset();
  mocks.showTextDocument.mockReset();
  mocks.ensureCanvas.mockReset();
  mocks.applySplices.mockReset();
  mocks.textDocuments.length = 0;
  mocks.evaluateCurrent.mockReset();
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
    mocks.activeTextEditor = { document, selection: { active: { line: 1, character: 0 } } };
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

  const fixtureFor = () => {
    const document = documentFor(coordinateFixture);
    const caret = { line: 2, character: 7 };
    const editor: TestEditor = { document, selection: { active: caret, start: caret, end: caret } };
    mocks.activeTextEditor = editor;
    mocks.textDocuments.push(document);
    const compiled = compileFreshCanonicalText(coordinateFixture);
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
    editor.selection = { active: moved, start: moved, end: moved };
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
    const editor = { document, selection: { active: { line: 1, character: 0 } } };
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
    const editor = { document, selection: { active: { line: 1, character: 0 } } };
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
