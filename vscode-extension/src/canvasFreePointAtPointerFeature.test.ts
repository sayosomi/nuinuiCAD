import { beforeEach, describe, expect, it, vi } from "vitest";
import { sourcePositionTestDocument } from "./sourcePositionTestDocument";

const mocks = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  selectionListeners: [] as Array<(event: { textEditor: TestEditor; kind?: number }) => void>,
  documentChangeListeners: [] as Array<(event: { document: TestDocument; contentChanges: unknown[]; reason?: number }) => void>,
  closeListeners: [] as Array<(document: TestDocument) => void>,
  showErrorMessage: vi.fn(),
  visibleEditors: [] as TestEditor[]
}));

type TestDocument = ReturnType<typeof sourcePositionTestDocument>;

type TestEditor = {
  document: TestDocument;
  selection: { active: { line: number; character: number } };
};

const disposable = (dispose: () => void = () => undefined) => ({ dispose });

vi.mock("vscode", () => ({
  commands: {
    registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
      mocks.commands.set(id, handler);
      return disposable(() => mocks.commands.delete(id));
    }
  },
  window: {
    onDidChangeTextEditorSelection: (listener: (event: { textEditor: TestEditor; kind?: number }) => void) => {
      mocks.selectionListeners.push(listener);
      return disposable();
    },
    activeTextEditor: null,
    get visibleTextEditors(){return mocks.visibleEditors;},
    showErrorMessage: mocks.showErrorMessage
  },
  workspace: {
    onDidChangeTextDocument: (listener: (event: { document: TestDocument; contentChanges: unknown[]; reason?: number }) => void) => {
      mocks.documentChangeListeners.push(listener);
      return disposable();
    },
    onDidCloseTextDocument: (listener: (document: TestDocument) => void) => {
      mocks.closeListeners.push(listener);
      return disposable();
    }
  },
  TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2 },
  TextDocumentChangeReason: { Undo: 1, Redo: 2 },
  Disposable: {
    from: (...items: Array<{ dispose: () => void }>) => disposable(() => {
      for (const item of items) item.dispose();
    })
  }
}));

import {
  registerVscodeCanvasFreePointAtPointerFeature,
  VSCODE_CANVAS_FREE_POINT_AT_POINTER_COMMAND_ID
} from "./canvasFreePointAtPointerFeature";
import { registerVscodeSourceAuthoringPositionFeature } from "./sourceAuthoringPositionFeature";

const documentFor = (version = 1, sourceText = [
  "nui 1",
  ...Array.from({ length: 15 }, (_, index) => `// source line ${index + 1} ......`)
].join("\n"), path?: string): TestDocument => sourcePositionTestDocument(version, sourceText, path);

const editorFor = (document: TestDocument, line = 2, character = 1): TestEditor => ({
  document,
  selection: { active: { line, character } }
});

const observeCommandOwnedEdit = (
  feature: { markCanvasEdit: (requestId: number) => void },
  document: TestDocument,
  requestId: number,
  nextVersion: number
): void => {
  feature.markCanvasEdit(requestId);
  document.version = nextVersion;
  mocks.documentChangeListeners[0]?.({ document, contentChanges: [{}] });
};

const clickAt = (
  feature: { handleCoordinatePointCreationClick: (endpoint: null, documentVersion: number, pointer: { x: number; y: number }, modeRunId: number) => void },
  document: TestDocument,
  pointer: { x: number; y: number },
  modeRunId = 1
): void => {
  feature.handleCoordinatePointCreationClick(null, document.version, pointer, modeRunId);
};

beforeEach(() => {
  mocks.commands.clear();
  mocks.selectionListeners.length = 0;
  mocks.documentChangeListeners.length = 0;
  mocks.closeListeners.length = 0;
  mocks.showErrorMessage.mockReset();
  mocks.visibleEditors=[];
});

describe("Canvas free point at pointer feature", () => {
  it("starts mode with a current Source caret and preserves queued clicks", () => {
    const document = documentFor();
    const token = {};
    let authoritativeReady = true;
    const postFreePointAtPointer = vi.fn();
    const postCoordinatePointCreationStart = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => authoritativeReady,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postCoordinatePointCreationStart,
        postFreePointAtPointer
      })
    });
    feature.setExplicitSourceAuthoringPosition(document, {
      documentVersion: 1,
      line: 2,
      character: 3
    });

    void mocks.commands.get(VSCODE_CANVAS_FREE_POINT_AT_POINTER_COMMAND_ID)?.();
    expect(postFreePointAtPointer).not.toHaveBeenCalled();
    expect(postCoordinatePointCreationStart).toHaveBeenCalledWith(1);
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();

    document.version = 2;
    authoritativeReady = false;
    feature.setExplicitSourceAuthoringPosition(document, {
      documentVersion: 2,
      line: 6,
      character: 7
    });
    mocks.showErrorMessage.mockClear();
    mocks.visibleEditors=[editorFor(document,6,7)];

    clickAt(feature, document, { x: 91, y: -37 });

    expect(postFreePointAtPointer).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    authoritativeReady = true;
    feature.handleAuthoritativeDocumentReady(token, document, 2);

    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    expect(postFreePointAtPointer).toHaveBeenCalledWith(expect.objectContaining({
      documentVersion: 2,
      pointer: { x: 91, y: -37 },
      sourcePosition: { documentVersion: 2, line: 6, character: 7 }
    }));
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    feature.dispose();
  });

  it("#3223 rejects a non-owned old click explicitly and does not restart its ended run",()=>{
    const document=documentFor(3);
    const token={};const postFreePointAtPointer=vi.fn(),postCoordinatePointCreationAbort=vi.fn();
    const endpoint={sessionToken:token,document,isCurrent:()=>true,isAuthoritativeReady:()=>true,lastCanvasPointer:()=>null,
      postFreePointAtPointer,postCoordinatePointCreationAbort};
    const feature=registerVscodeCanvasFreePointAtPointerFeature({activeCanvasEndpoint:()=>endpoint});
    feature.handleCoordinatePointCreationClick(null,2,{x:1,y:2},7);
    expect(postCoordinatePointCreationAbort).toHaveBeenCalledExactlyOnceWith(7);
    expect(mocks.showErrorMessage).toHaveBeenCalledTimes(1);
    feature.handleCoordinatePointCreationClick(null,3,{x:1,y:2},7);
    expect(postFreePointAtPointer).not.toHaveBeenCalled();
    feature.handleCoordinatePointCreationClick(null,3,{x:1,y:2},8);
    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it("starts without a Source caret and appends the click position to root EOF", () => {
    const document = documentFor();
    const postCoordinatePointCreationStart = vi.fn();
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: {},
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => null,
        postCoordinatePointCreationStart,
        postFreePointAtPointer
      })
    });

    void mocks.commands.get(VSCODE_CANVAS_FREE_POINT_AT_POINTER_COMMAND_ID)?.();

    expect(postCoordinatePointCreationStart).toHaveBeenCalledWith(document.version);
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    clickAt(feature, document, { x: 14, y: -6 });
    const endLine = document.lineCount - 1;
    expect(postFreePointAtPointer).toHaveBeenCalledWith(expect.objectContaining({
      documentVersion: document.version,
      pointer: { x: 14, y: -6 },
      sourcePosition: {
        documentVersion: document.version,
        line: endLine,
        character: document.lineAt(endLine).text.length
      }
    }));
    feature.dispose();
  });

  it("falls back to current root EOF for a stale retained Source caret", () => {
    const document = documentFor(1, "nui 1\n// old\n");
    const postCoordinatePointCreationStart = vi.fn();
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: {},
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => null,
        postCoordinatePointCreationStart,
        postFreePointAtPointer
      })
    });
    feature.setExplicitSourceAuthoringPosition(document, {
      documentVersion: 1,
      line: 2,
      character: 2
    });
    document.version = 2;
    document.sourceText = "nui 1\n// current root text\n// appended comment\n";

    void mocks.commands.get(VSCODE_CANVAS_FREE_POINT_AT_POINTER_COMMAND_ID)?.();

    expect(postCoordinatePointCreationStart).toHaveBeenCalledWith(document.version);
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    clickAt(feature, document, { x: 3, y: 9 });
    const endLine = document.lineCount - 1;
    expect(postFreePointAtPointer).toHaveBeenCalledWith(expect.objectContaining({
      sourcePosition: {
        documentVersion: 2,
        line: endLine,
        character: document.lineAt(endLine).text.length
      }
    }));
    feature.dispose();
  });

  it("falls back to EOF when a retained caret is outside the current root text", () => {
    const document = documentFor(1, "nui 1\npoint A = coordinate(x: 0, y: 0)\n");
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: {},
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => null,
        postFreePointAtPointer
      })
    });
    feature.setExplicitSourceAuthoringPosition(document, {
      documentVersion: 1,
      line: 1,
      character: 99
    });

    clickAt(feature, document, { x: 2, y: 4 });

    const endLine = document.lineCount - 1;
    expect(postFreePointAtPointer).toHaveBeenCalledWith(expect.objectContaining({
      sourcePosition: {
        documentVersion: 1,
        line: endLine,
        character: document.lineAt(endLine).text.length
      }
    }));
    feature.dispose();
  });

  it("does not enter creation mode when the current Canvas authority is unusable", () => {
    const document = documentFor();
    const postCoordinatePointCreationStart = vi.fn();
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: {},
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => false,
        lastCanvasPointer: () => null,
        postCoordinatePointCreationStart,
        postFreePointAtPointer
      })
    });
    feature.setExplicitSourceAuthoringPosition(document, {
      documentVersion: 1,
      line: 2,
      character: 3
    });

    void mocks.commands.get(VSCODE_CANVAS_FREE_POINT_AT_POINTER_COMMAND_ID)?.();

    expect(postCoordinatePointCreationStart).not.toHaveBeenCalled();
    expect(postFreePointAtPointer).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("Source insertion position is stale"));
    feature.dispose();
  });

  it("does not enter creation mode for a non-current Canvas endpoint", () => {
    const document = documentFor();
    const postCoordinatePointCreationStart = vi.fn();
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: {},
        document,
        isCurrent: () => false,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => null,
        postCoordinatePointCreationStart,
        postFreePointAtPointer
      })
    });
    feature.setExplicitSourceAuthoringPosition(document, {
      documentVersion: 1,
      line: 2,
      character: 3
    });

    void mocks.commands.get(VSCODE_CANVAS_FREE_POINT_AT_POINTER_COMMAND_ID)?.();

    expect(postCoordinatePointCreationStart).not.toHaveBeenCalled();
    expect(postFreePointAtPointer).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    feature.dispose();
  });

  it("uses the live visible Source caret even after a programmatic selection", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });

    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    editor.selection.active = { line: 8, character: 9 };
    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 3 });
    mocks.visibleEditors=[editor];
    clickAt(feature, document, { x: 12, y: -8 });
    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    expect(postFreePointAtPointer).toHaveBeenCalledWith(expect.objectContaining({
      documentVersion: 1,
      pointer: { x: 12, y: -8 },
      sourcePosition: { documentVersion: 1, line: 8, character: 9 }
    }));
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    feature.dispose();
  });

  it("ignores a reopened same-URI editor instead of using its remembered caret", async () => {
    const document = documentFor();
    const currentDocument = documentFor(2);
    const editor = editorFor(currentDocument, 10, 11);
    const token = {};
    const postFreePointAtPointer = vi.fn();
    const sourceAuthoringPosition = registerVscodeSourceAuthoringPositionFeature();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      sourceAuthoringPosition,
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });

    mocks.selectionListeners[0]?.({ textEditor: editorFor(document, 3, 4), kind: 1 });

    const activeTextEditor = (await import("vscode")).window as unknown as { activeTextEditor: TestEditor | null };
    activeTextEditor.activeTextEditor = editor;
    mocks.documentChangeListeners[0]?.({ document: currentDocument, contentChanges: [{}] });
    await Promise.resolve();
    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 2 });
    document.version = 2;

    expect(sourceAuthoringPosition.sourceAuthoringPositionFor(document)).toEqual({
      documentVersion: 2,
      line: 10,
      character: 11
    });

    mocks.visibleEditors=[editor];
    clickAt(feature, document, { x: 91, y: -37 });

    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    expect(postFreePointAtPointer).toHaveBeenCalledWith(expect.objectContaining({
      documentVersion: 2,
      pointer: { x: 91, y: -37 },
      sourcePosition: { documentVersion: 2, line: document.lineCount-1, character: document.lineAt(document.lineCount-1).text.length }
    }));
    feature.dispose();
    sourceAuthoringPosition.dispose();
  });

  it("does not retarget a delayed click when the visible Source editor changes", () => {
    const document = documentFor();
    const initialEditor = editorFor(document, 3, 4);
    const latestEditor = editorFor(document, 8, 6);
    const token = {};
    let authoritativeReady = false;
    let latestPointer = { x: 12, y: -8 };
    const postFreePointAtPointer = vi.fn();
    const endpoint = {
      sessionToken: token,
      document,
      isCurrent: () => true,
      isAuthoritativeReady: () => authoritativeReady,
      lastCanvasPointer: () => latestPointer,
      postFreePointAtPointer
    };
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => endpoint
    });

    mocks.selectionListeners[0]?.({ textEditor: initialEditor, kind: 1 });
    mocks.visibleEditors=[initialEditor];
    clickAt(feature, document, { x: 91, y: -37 });
    expect(postFreePointAtPointer).not.toHaveBeenCalled();

    latestPointer = { x: 100, y: 100 };
    mocks.selectionListeners[0]?.({ textEditor: latestEditor, kind: 1 });
    mocks.visibleEditors=[latestEditor];
    authoritativeReady = true;
    feature.handleAuthoritativeDocumentReady(token, document, document.version);
    feature.handleAuthoritativeDocumentReady(token, document, document.version);

    expect(postFreePointAtPointer).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it("fails closed when a deferred invocation becomes stale or its session is invalidated", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    let current = true;
    let authoritativeReady = false;
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => current,
        isAuthoritativeReady: () => authoritativeReady,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });

    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    clickAt(feature, document, { x: 12, y: -8 });
    authoritativeReady = true;
    document.version = 2;
    feature.handleAuthoritativeDocumentReady(token, document, document.version);
    expect(postFreePointAtPointer).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("Source insertion position is stale"));

    mocks.showErrorMessage.mockClear();
    authoritativeReady = false;
    document.version = 3;
    feature.setExplicitSourceAuthoringPosition(document, {
      documentVersion: 3,
      line: 3,
      character: 4
    });
    clickAt(feature, document, { x: 12, y: -8 },2);
    current = false;
    authoritativeReady = true;
    feature.handleAuthoritativeDocumentReady(token, document, document.version);
    expect(postFreePointAtPointer).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("Source insertion position is stale"));
    feature.dispose();
  });

  it("queues a successor behind an in-flight request and dispatches it with its pointer and advanced anchor", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    const authoritativeReady = true;
    const postFreePointAtPointer = vi.fn();
    const endpoint = {
      sessionToken: token,
      document,
      isCurrent: () => true,
      isAuthoritativeReady: () => authoritativeReady,
      lastCanvasPointer: () => ({ x: 12, y: -8 }),
      postFreePointAtPointer
    };
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => endpoint
    });

    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    clickAt(feature, document, { x: 11, y: -7 });
    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    const firstRequestId = postFreePointAtPointer.mock.calls[0]![0].requestId as number;
    observeCommandOwnedEdit(feature, document, firstRequestId, 2);

    clickAt(feature, document, { x: 91, y: -37 });

    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    feature.handleResult(token, document, {
      type: "canvasFreePointAtPointerResult",
      requestId: firstRequestId,
      status: "applied",
      documentVersion: 2,
      nextSourcePosition: { line: 3, character: 19 }
    });
    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);

    feature.handleAuthoritativeDocumentReady(token, document, 2);

    expect(postFreePointAtPointer).toHaveBeenCalledTimes(2);
    expect(postFreePointAtPointer).toHaveBeenLastCalledWith(expect.objectContaining({
      documentVersion: 2,
      pointer: { x: 91, y: -37 },
      sourcePosition: { documentVersion: 2, line: 3, character: 19 }
    }));
    feature.dispose();
  });

  it("reports a rejected single free point with its full reason and ignores duplicate or unmatched results", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });
    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    clickAt(feature, document, { x: 12, y: -8 });
    const requestId = postFreePointAtPointer.mock.calls[0]![0].requestId as number;
    const result = {
      type: "canvasFreePointAtPointerResult" as const,
      requestId,
      status: "rejected" as const,
      documentVersion: document.version,
      rejectionReason: "The current Host Source changed after free point validation."
    };

    feature.handleResult(token, document, result);
    expect(mocks.showErrorMessage.mock.calls).toEqual([[result.rejectionReason]]);
    feature.handleResult(token, document, result);
    feature.handleResult(token, document, { ...result, requestId: requestId + 100 });
    expect(mocks.showErrorMessage.mock.calls).toEqual([[result.rejectionReason]]);
    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it("uses the localized stale Source fallback when a rejected result has no valid reason", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });
    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    clickAt(feature, document, { x: 12, y: -8 });
    const requestId = postFreePointAtPointer.mock.calls[0]![0].requestId as number;

    feature.handleResult(token, document, {
      type: "canvasFreePointAtPointerResult",
      requestId,
      status: "rejected",
      documentVersion: document.version,
      rejectionReason: "  "
    });

    expect(mocks.showErrorMessage).toHaveBeenCalledTimes(1);
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("Source insertion position is stale"));
    feature.dispose();
  });

  it("does not notify for a rejected result delivered after its session was disposed", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });
    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    clickAt(feature, document, { x: 12, y: -8 });
    const requestId = postFreePointAtPointer.mock.calls[0]![0].requestId as number;

    feature.disposeSession(token, document);
    feature.handleResult(token, document, {
      type: "canvasFreePointAtPointerResult",
      requestId,
      status: "rejected",
      documentVersion: document.version,
      rejectionReason: "Late rejection after disposal."
    });

    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it("clears queued and in-flight clicks after a rejected Source patch", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });
    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });

    clickAt(feature, document, { x: 11, y: -7 });
    const requestId = postFreePointAtPointer.mock.calls[0]![0].requestId as number;
    observeCommandOwnedEdit(feature, document, requestId, 2);
    clickAt(feature, document, { x: 91, y: -37 });

    const rejectionReason = "The full Source rejection reason with actionable detail.";
    const rejectedResult = {
      type: "canvasFreePointAtPointerResult",
      requestId,
      status: "rejected",
      documentVersion: 2,
      rejectionReason
    } as const;
    feature.handleResult(token, document, rejectedResult);
    feature.handleResult(token, document, rejectedResult);
    feature.handleAuthoritativeDocumentReady(token, document, 2);

    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    expect(mocks.showErrorMessage.mock.calls).toEqual([[rejectionReason]]);
    feature.dispose();
  });

  it("preserves FIFO order while authoritative readiness is pending", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    let authoritativeReady = false;
    const postFreePointAtPointer = vi.fn();
    const endpoint = {
      sessionToken: token,
      document,
      isCurrent: () => true,
      isAuthoritativeReady: () => authoritativeReady,
      lastCanvasPointer: () => ({ x: 12, y: -8 }),
      postFreePointAtPointer
    };
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => endpoint
    });

    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    clickAt(feature, document, { x: 11, y: -7 });
    clickAt(feature, document, { x: 91, y: -37 });
    expect(postFreePointAtPointer).not.toHaveBeenCalled();

    authoritativeReady = true;
    feature.handleAuthoritativeDocumentReady(token, document, 1);
    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    expect(postFreePointAtPointer).toHaveBeenLastCalledWith(expect.objectContaining({
      pointer: { x: 11, y: -7 }
    }));

    const firstRequestId = postFreePointAtPointer.mock.calls[0]![0].requestId as number;
    observeCommandOwnedEdit(feature, document, firstRequestId, 2);
    feature.handleResult(token, document, {
      type: "canvasFreePointAtPointerResult",
      requestId: firstRequestId,
      status: "applied",
      documentVersion: 2,
      nextSourcePosition: { line: 3, character: 19 }
    });
    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);

    feature.handleAuthoritativeDocumentReady(token, document, 2);
    expect(postFreePointAtPointer).toHaveBeenCalledTimes(2);
    expect(postFreePointAtPointer).toHaveBeenLastCalledWith(expect.objectContaining({
      pointer: { x: 91, y: -37 },
      documentVersion: 2,
      sourcePosition: { documentVersion: 2, line: 3, character: 19 }
    }));
    feature.dispose();
  });

  it("isolates queued work by exact session and document during readiness and disposal", () => {
    const documentA = documentFor();
    const documentB = documentFor(undefined, undefined, "/other-pattern.nui");
    const editorA = editorFor(documentA, 3, 4);
    const editorB = editorFor(documentB, 5, 6);
    const tokenA = {};
    const tokenB = {};
    const postA = vi.fn();
    const postB = vi.fn();
    const endpointA = {
      sessionToken: tokenA,
      document: documentA,
      isCurrent: () => true,
      isAuthoritativeReady: () => false,
      lastCanvasPointer: () => ({ x: 1, y: 2 }),
      postFreePointAtPointer: postA
    };
    const endpointB = {
      sessionToken: tokenB,
      document: documentB,
      isCurrent: () => true,
      isAuthoritativeReady: () => false,
      lastCanvasPointer: () => ({ x: 3, y: 4 }),
      postFreePointAtPointer: postB
    };
    let activeEndpoint = endpointA;
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => activeEndpoint
    });

    mocks.selectionListeners[0]?.({ textEditor: editorA, kind: 1 });
    mocks.selectionListeners[0]?.({ textEditor: editorB, kind: 1 });
    clickAt(feature, documentA, { x: 10, y: 20 });
    activeEndpoint = endpointB;
    clickAt(feature, documentB, { x: 30, y: 40 });

    feature.disposeSession(tokenA, documentA);
    feature.handleAuthoritativeDocumentReady(tokenA, documentA, 1);
    expect(postA).not.toHaveBeenCalled();

    feature.handleAuthoritativeDocumentReady(tokenB, documentB, 1);
    expect(postB).toHaveBeenCalledTimes(1);
    expect(postB).toHaveBeenCalledWith(expect.objectContaining({ pointer: { x: 30, y: 40 } }));
    feature.dispose();
  });

  it("fails closed with an explicit error when queued work crosses unrelated Source drift", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    let authoritativeReady = false;
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => authoritativeReady,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });

    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    clickAt(feature, document, { x: 91, y: -37 });
    document.version = 2;
    mocks.documentChangeListeners[0]?.({ document, contentChanges: [{}] });
    authoritativeReady = true;
    feature.handleAuthoritativeDocumentReady(token, document, 2);

    expect(postFreePointAtPointer).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("Source insertion position is stale"));
    feature.dispose();
  });

  it("fails closed when an in-flight command advances beyond its provisional version", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });

    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    clickAt(feature, document, { x: 11, y: -7 });
    const firstRequestId = postFreePointAtPointer.mock.calls[0]![0].requestId as number;
    observeCommandOwnedEdit(feature, document, firstRequestId, 2);

    clickAt(feature, document, { x: 91, y: -37 });
    document.version = 3;
    mocks.documentChangeListeners[0]?.({ document, contentChanges: [{}] });
    feature.handleAuthoritativeDocumentReady(token, document, 3);

    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("Source insertion position is stale"));
    feature.dispose();
  });

  it("uses the visible Source and advances from its acknowledged insertion after acceptance", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    const postFreePointAtPointer = vi.fn();
    const endpoint = {
      sessionToken: token,
      document,
      isCurrent: () => true,
      isAuthoritativeReady: () => true,
      lastCanvasPointer: () => ({ x: 12, y: -8 }),
      postFreePointAtPointer
    };
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => endpoint
    });

    mocks.visibleEditors=[editor];
    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    clickAt(feature, document, { x: 12, y: -8 });
    expect(postFreePointAtPointer).toHaveBeenCalledWith(expect.objectContaining({
      documentVersion: 1,
      pointer: { x: 12, y: -8 },
      sourcePosition: { documentVersion: 1, line: 3, character: 4 }
    }));

    const requestId = postFreePointAtPointer.mock.calls[0]![0].requestId as number;
    observeCommandOwnedEdit(feature, document, requestId, 2);
    feature.handleResult(token, document, {
      type: "canvasFreePointAtPointerResult",
      requestId,
      status: "applied",
      documentVersion: 2,
      nextSourcePosition: { line: 3, character: 19 }
    });
    clickAt(feature, document, { x: 12, y: -8 });
    expect(postFreePointAtPointer).toHaveBeenLastCalledWith(expect.objectContaining({
      documentVersion: 2,
      sourcePosition: { documentVersion: 2, line: 3, character: 19 }
    }));
    feature.dispose();
  });

  it("restores the pre-command anchor on Undo so the next creation can proceed", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });

    mocks.visibleEditors=[editor];
    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    clickAt(feature, document, { x: 12, y: -8 });
    const firstRequestId = postFreePointAtPointer.mock.calls[0]![0].requestId as number;
    observeCommandOwnedEdit(feature, document, firstRequestId, 2);
    feature.handleResult(token, document, {
      type: "canvasFreePointAtPointerResult",
      requestId: firstRequestId,
      status: "applied",
      documentVersion: 2,
      nextSourcePosition: { line: 3, character: 19 }
    });

    document.version = 3;
    mocks.documentChangeListeners[0]?.({
      document,
      contentChanges: [{}],
      reason: 1
    });
    clickAt(feature, document, { x: 12, y: -8 });
    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    clickAt(feature, document, { x: 12, y: -8 },2);
    expect(postFreePointAtPointer).toHaveBeenLastCalledWith(expect.objectContaining({
      documentVersion: 3,
      sourcePosition: { documentVersion: 3, line: 3, character: 4 }
    }));
    feature.dispose();
  });

  it("restores the post-insertion anchor on Redo", () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });

    mocks.visibleEditors=[editor];
    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    clickAt(feature, document, { x: 12, y: -8 });
    const requestId = postFreePointAtPointer.mock.calls[0]![0].requestId as number;
    observeCommandOwnedEdit(feature, document, requestId, 2);
    feature.handleResult(token, document, {
      type: "canvasFreePointAtPointerResult",
      requestId,
      status: "applied",
      documentVersion: 2,
      nextSourcePosition: { line: 3, character: 19 }
    });
    document.version = 3;
    mocks.documentChangeListeners[0]?.({ document, contentChanges: [{}], reason: 1 });
    document.version = 4;
    mocks.documentChangeListeners[0]?.({ document, contentChanges: [{}], reason: 2 });
    clickAt(feature, document, { x: 12, y: -8 });
    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    editor.selection.active={line:3,character:19};
    clickAt(feature, document, { x: 12, y: -8 },2);

    expect(postFreePointAtPointer).toHaveBeenLastCalledWith(expect.objectContaining({
      documentVersion: 4,
      sourcePosition: { documentVersion: 4, line: 3, character: 19 }
    }));
    feature.dispose();
  });

  it("reports and clears an in-flight request when its Source document is invalidated", () => {
    const document = documentFor();
    const token = {};
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });
    feature.setExplicitSourceAuthoringPosition(document, {
      documentVersion: 1,
      line: 3,
      character: 4
    });
    clickAt(feature, document, { x: 12, y: -8 });
    const requestId = postFreePointAtPointer.mock.calls[0]![0].requestId as number;

    feature.handleSourceDocumentInvalidated(document);
    feature.handleAuthoritativeDocumentReady(token, document, 1);
    feature.handleResult(token, document, {
      type: "canvasFreePointAtPointerResult",
      requestId,
      status: "applied",
      documentVersion: 2,
      nextSourcePosition: { line: 3, character: 19 }
    });

    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("Source insertion position is stale"));
    feature.dispose();
  });

  it("clears command history after unrelated Source drift and uses the current root EOF", async () => {
    const document = documentFor();
    const editor = editorFor(document, 3, 4);
    const token = {};
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 12, y: -8 }),
        postFreePointAtPointer
      })
    });
    const activeTextEditor = (await import("vscode")).window as unknown as { activeTextEditor: TestEditor | null };

    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    clickAt(feature, document, { x: 12, y: -8 });
    const requestId = postFreePointAtPointer.mock.calls[0]![0].requestId as number;
    observeCommandOwnedEdit(feature, document, requestId, 2);
    feature.handleResult(token, document, {
      type: "canvasFreePointAtPointerResult",
      requestId,
      status: "applied",
      documentVersion: 2,
      nextSourcePosition: { line: 3, character: 19 }
    });

    editor.selection.active = { line: 6, character: 2 };
    activeTextEditor.activeTextEditor = editor;
    document.version = 3;
    mocks.documentChangeListeners[0]?.({ document, contentChanges: [{}] });
    await Promise.resolve();
    document.version = 4;
    mocks.documentChangeListeners[0]?.({ document, contentChanges: [{}], reason: 1 });
    clickAt(feature, document, { x: 12, y: -8 });
    expect(postFreePointAtPointer).toHaveBeenCalledTimes(1);
    clickAt(feature, document, { x: 12, y: -8 },2);

    expect(postFreePointAtPointer).toHaveBeenCalledTimes(2);
    const endLine = document.lineCount - 1;
    expect(postFreePointAtPointer).toHaveBeenLastCalledWith(expect.objectContaining({
      documentVersion: 4,
      sourcePosition: { documentVersion: 4, line: endLine, character: document.lineAt(endLine).text.length }
    }));
    expect(mocks.showErrorMessage).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it("enters creation mode without consuming an invocation context", () => {
    const document = documentFor();
    const editor = editorFor(document);
    const postFreePointAtPointer = vi.fn();
    const postCoordinatePointCreationStart = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: {},
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 1, y: 2 }),
        postCoordinatePointCreationStart,
        postFreePointAtPointer
      })
    });
    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 2 });

    void mocks.commands.get(VSCODE_CANVAS_FREE_POINT_AT_POINTER_COMMAND_ID)?.({ webviewSection: "element" });
    void mocks.commands.get(VSCODE_CANVAS_FREE_POINT_AT_POINTER_COMMAND_ID)?.({ webviewSection: "blank" });
    expect(postFreePointAtPointer).not.toHaveBeenCalled();
    expect(postCoordinatePointCreationStart).toHaveBeenCalledTimes(2);
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    feature.dispose();
  });

  it("uses the current visible caret after a direct edit, then advances from the acknowledged insertion", async () => {
    const document = documentFor();
    const editor = editorFor(document, 1, 0);
    const token={};
    const postFreePointAtPointer = vi.fn();
    const feature = registerVscodeCanvasFreePointAtPointerFeature({
      activeCanvasEndpoint: () => ({
        sessionToken: token,
        document,
        isCurrent: () => true,
        isAuthoritativeReady: () => true,
        lastCanvasPointer: () => ({ x: 1, y: 2 }),
        postFreePointAtPointer
      })
    });
    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 3 });
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();

    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });
    document.version = 2;
    editor.selection.active = { line: 5, character: 2 };
    const activeTextEditor = (await import("vscode")).window as unknown as { activeTextEditor: TestEditor | null };
    activeTextEditor.activeTextEditor = editor;
    mocks.documentChangeListeners[0]?.({ document, contentChanges: [{}] });
    await Promise.resolve();
    mocks.visibleEditors=[editor];
    clickAt(feature, document, { x: 12, y: -8 });
    expect(postFreePointAtPointer).toHaveBeenCalledWith(expect.objectContaining({
      sourcePosition: { documentVersion: 2, line: 5, character: 2 }
    }));

    const requestId=postFreePointAtPointer.mock.calls[0]![0].requestId;
    observeCommandOwnedEdit(feature,document,requestId,3);
    feature.handleResult(token,document,{type:"canvasFreePointAtPointerResult",requestId,status:"applied",documentVersion:3,nextSourcePosition:{line:5,character:19}});
    editor.selection.active={line:9,character:9};
    clickAt(feature,document,{x:12,y:-8});
    expect(postFreePointAtPointer).toHaveBeenLastCalledWith(expect.objectContaining({
      sourcePosition:{documentVersion:3,line:5,character:19}
    }));
    feature.dispose();
  });
});
