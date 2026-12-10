import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SurfaceFeedbackDiagnostics } from "./surfaceFeedbackDiagnostics";

const mocks = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  showErrorMessage: vi.fn(),
  createWebviewPanel: vi.fn(),
  activeEditor: undefined as TestEditor | undefined,
  statusItems: [] as Array<{ text: string; tooltip: unknown; show: ReturnType<typeof vi.fn>; hide: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }>,
  diagnosticCollections: [] as Array<{ set: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }>,
  contentProviders: new Map<string, { provideTextDocumentContent: (uri: { toString: () => string }) => string }>(),
  nextIncarnationId: 1,
  documentChangeListeners: [] as Array<(event: { document: TestDocument; contentChanges: readonly unknown[]; reason?: number }) => void>
}));

type TestDocument = {
  version: number;
  fileName: string;
  uri: { scheme: string; toString: () => string };
  getText: () => string;
};
type TestEditor = { document: TestDocument };

const disposableFor = (dispose: () => void = () => undefined) => ({ dispose });
const removeListener = <T,>(listeners: T[], listener: T) => {
  const index = listeners.indexOf(listener);
  if (index >= 0) listeners.splice(index, 1);
};

vi.mock("vscode", () => ({
  ViewColumn: { Beside: 2 },
  StatusBarAlignment: { Left: 1, Right: 2 },
  Disposable: {
    from: (...items: Array<{ dispose: () => void }>) => disposableFor(() => {
      for (const item of items) item.dispose();
    })
  },
  Uri: {
    joinPath: (base: unknown, ...parts: string[]) => ({ base, parts }),
    file: (path: string) => ({ scheme: "file", fsPath: path }),
    parse: (value: string) => ({ scheme: value.split(":", 1)[0] ?? "", toString: () => value })
  },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 },
  EventEmitter: class {
    private readonly listeners: Array<(value: unknown) => void> = [];
    readonly event = (listener: (value: unknown) => void) => {
      this.listeners.push(listener);
      return disposableFor(() => removeListener(this.listeners, listener));
    };
    readonly fire = (value: unknown) => this.listeners.forEach((listener) => listener(value));
    readonly dispose = vi.fn(() => { this.listeners.length = 0; });
  },
  Range: class {
    readonly start: { line: number; character: number };
    readonly end: { line: number; character: number };
    constructor(start: { line: number; character: number } | number, second: { line: number; character: number } | number, endLine?: number, endCharacter?: number) {
      if (typeof start === "number") {
        this.start = { line: start, character: Number(second) };
        this.end = { line: endLine ?? start, character: endCharacter ?? Number(second) };
      } else {
        this.start = start;
        this.end = second as { line: number; character: number };
      }
    }
  },
  Diagnostic: class {
    source?: string;
    code?: string | number;
    constructor(public readonly range: unknown, public readonly message: string, public readonly severity: number) {}
  },
  commands: {
    registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
      mocks.commands.set(id, handler);
      return disposableFor(() => mocks.commands.delete(id));
    },
    executeCommand: vi.fn()
  },
  window: {
    get activeTextEditor() {
      return mocks.activeEditor;
    },
    createWebviewPanel: mocks.createWebviewPanel,
    createStatusBarItem: vi.fn(() => {
      const item = { text: "", tooltip: undefined, show: vi.fn(), hide: vi.fn(), dispose: vi.fn() };
      mocks.statusItems.push(item);
      return item;
    }),
    showErrorMessage: mocks.showErrorMessage
  },
  workspace: {
    registerTextDocumentContentProvider: vi.fn((scheme: string, provider: { provideTextDocumentContent: (uri: { toString: () => string }) => string }) => {
      mocks.contentProviders.set(scheme, provider);
      return disposableFor(() => mocks.contentProviders.delete(scheme));
    }),
    onDidSaveTextDocument: () => disposableFor(() => undefined),
    onDidChangeTextDocument: (listener: (event: { document: TestDocument; contentChanges: readonly unknown[]; reason?: number }) => void) => {
      mocks.documentChangeListeners.push(listener);
      return disposableFor(() => removeListener(mocks.documentChangeListeners, listener));
    }
  },
  languages: {
    createDiagnosticCollection: vi.fn(() => {
      const collection = { set: vi.fn(), delete: vi.fn(), clear: vi.fn(), dispose: vi.fn() };
      mocks.diagnosticCollections.push(collection);
      return collection;
    })
  }
}));

import type { VscodeOutputPreviewRevealResult } from "../../src/vscode/outputPreviewProtocol";
import * as graphTransport from "../../src/vscode/multiDocumentGraphTransport";
import { registerOutputPreviewFeature, type OutputPreviewSession } from "./outputPreviewFeature";

const source = "nui 1\nline A = segment(start: (0, 0), end: (10, 0))";

const createPanel = () => {
  const messageListeners: Array<(message: unknown) => void> = [];
  const disposeListeners: Array<() => void> = [];
  const viewStateListeners: Array<() => void> = [];
  const panel = {
    active: false,
    visible: true,
    reveal: vi.fn(),
    webview: {
      html: "",
      postMessage: vi.fn(),
      onDidReceiveMessage: (listener: (message: unknown) => void) => {
        messageListeners.push(listener);
        return disposableFor(() => removeListener(messageListeners, listener));
      }
    },
    onDidChangeViewState: (listener: () => void) => {
      viewStateListeners.push(listener);
      return disposableFor(() => removeListener(viewStateListeners, listener));
    },
    onDidDispose: (listener: () => void) => {
      disposeListeners.push(listener);
      return disposableFor(() => removeListener(disposeListeners, listener));
    }
  };
  return { panel, messageListeners, disposeListeners, viewStateListeners };
};

const flush = async () => {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
};

const resolvedTarget = {
  status: "resolved" as const,
  normalizedSourceOffset: 7,
  target: { kind: "output" as const, outputKind: "svg" as const, outputId: "S", sourceStatementIndex: 2 }
};

const register = (displayLanguage = "en") => {
  let currentSource = source;
  const document: TestDocument = {
    version: 4,
    fileName: "/tmp/reveal.nui",
    uri: { scheme: "file", toString: () => "file:///tmp/reveal.nui" },
    getText: () => currentSource
  };
  const editor: TestEditor = { document };
  mocks.activeEditor = editor;
  const { panel, messageListeners, disposeListeners, viewStateListeners } = createPanel();
  mocks.createWebviewPanel.mockReturnValue(panel);
  const sessions = new Map<string, OutputPreviewSession>();
  const feedback = new SurfaceFeedbackDiagnostics();
  const feature = registerOutputPreviewFeature({
    registry: {
      get: (key) => sessions.get(key),
      set: (session) => sessions.set(session.documentUri, session),
      delete: (key) => sessions.delete(key),
      values: () => [...sessions.values()],
      replayGraph: vi.fn()
    },
    extensionUri: {},
    webviewHtml: () => "<html />",
    postAuthoritativeDocument: (targetPanel, targetDocument) => {
      void targetPanel.webview.postMessage({
        type: "replaceTextDocument",
        sourceText: targetDocument.getText(),
        documentVersion: targetDocument.version
      });
    },
    postDocumentText: (targetPanel, sourceText, documentVersion) => {
      void targetPanel.webview.postMessage({ type: "commitText", sourceText, documentVersion, reason: "edit" });
    },
    documentChangeReasonFor: () => "edit",
    documentKey: (targetDocument) => targetDocument.uri.toString(),
    canonicalDocumentUri: (targetDocument) => targetDocument.uri.toString(),
    graphSnapshotFor: () => null,
    revalidateGraphAuthority: vi.fn(async () => false),
    sameDocument: (left, right) => left.uri.toString() === right.uri.toString(),
    isOpenDocument: () => true,
    visibleEditorFor: () => editor,
    isNormalizedRangeSafe: () => true,
    requestRustEvaluation: vi.fn(),
    exportValidity: { statusFor: () => "unavailable", revalidate: async () => false, forget: () => undefined },
    exportOutput: async () => undefined,
    activeNuiTextEditorForCommand: () => editor,
    outputPreviewRevealSourceTargetForEditor: () => resolvedTarget,
    activeCanvasDocumentForOpenCommand: () => null,
    isOutputPreviewTabActive: () => false,
    displayLanguageFor: () => displayLanguage,
    surfaceFeedbackDiagnostics: feedback
  });
  return {
    document,
    editor,
    panel,
    messageListeners,
    disposeListeners,
    viewStateListeners,
    sessions,
    feature,
    feedback,
    incarnationId: null as string | null,
    setSource: (nextSource: string, nextVersion: number) => {
      currentSource = nextSource;
      document.version = nextVersion;
    }
  };
};

const commandFor = (id: string) => {
  const command = mocks.commands.get(id);
  if (!command) throw new Error(`missing command ${id}`);
  return command;
};

const sendToHost = async (state: ReturnType<typeof register>, message: unknown) => {
  const record = typeof message === "object" && message !== null ? message as Record<string, unknown> : {};
  if (record.type === "webviewReady") {
    const incarnationId = typeof record.incarnationId === "string"
      ? record.incarnationId
      : state.incarnationId ?? `output-preview-test-${mocks.nextIncarnationId++}`;
    state.incarnationId = incarnationId;
    for (const listener of [...state.messageListeners]) await listener({ ...record, incarnationId });
    const challenge = vi.mocked(state.panel.webview.postMessage).mock.calls
      .map(([posted]) => posted as { type?: string; challengeId?: string })
      .reverse()
      .find((posted) => posted.type === "surfaceFeedbackIncarnationChallenge");
    if (challenge?.challengeId) {
      for (const listener of [...state.messageListeners]) await listener({
        type: "surfaceFeedbackIncarnationAcknowledgement",
        challengeId: challenge.challengeId,
        incarnationId
      });
    }
  } else {
    const requiresIncarnation = new Set([
      "surfaceDiagnosticsPublication", "surfaceOperationFailure", "surfaceCompilerFailure",
      "canvasFrameDrawn", "webviewAuthoritativeDocumentReady", "outputPreviewExportAvailability"
    ]);
    const identified = requiresIncarnation.has(String(record.type)) && typeof record.incarnationId !== "string"
      ? { ...record, incarnationId: state.incarnationId ?? `output-preview-test-${mocks.nextIncarnationId++}` }
      : message;
    for (const listener of [...state.messageListeners]) await listener(identified);
  }
  await flush();
};

const revealMessagesFor = (panel: ReturnType<typeof createPanel>["panel"]) =>
  vi.mocked(panel.webview.postMessage).mock.calls
    .map(([message]) => message)
    .filter((message): message is { type: "outputPreviewReveal"; requestId: number } =>
      typeof message === "object" && message !== null && (message as { type?: string }).type === "outputPreviewReveal"
    );

describe("VS Code Output Preview Reveal lifecycle", () => {
  beforeEach(() => {
    mocks.commands.clear();
    mocks.showErrorMessage.mockReset();
    mocks.createWebviewPanel.mockReset();
    mocks.statusItems.length = 0;
    mocks.diagnosticCollections.length = 0;
    mocks.contentProviders.clear();
    mocks.nextIncarnationId = 1;
    mocks.activeEditor = undefined;
    mocks.documentChangeListeners = [];
  });

  afterEach(() => {
    for (const item of mocks.statusItems) item.dispose();
  });

  it("waits for cold authoritative hydration and focuses only after a resolved result", async () => {
    const state = register();
    await commandFor("nuinuiCAD.revealInOutputPreview")();

    expect(mocks.createWebviewPanel).toHaveBeenCalledWith(
      "nuinuiCAD.outputPreview",
      "reveal.nui — Output Preview",
      { viewColumn: 2, preserveFocus: true },
      expect.any(Object)
    );
    expect(revealMessagesFor(state.panel)).toHaveLength(0);

    await sendToHost(state, { type: "webviewReady" });
    expect(revealMessagesFor(state.panel)).toHaveLength(0);
    expect(state.panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "webviewPresentation",
      presentation: expect.objectContaining({ locale: "en" })
    }));
    await sendToHost(state, { type: "webviewAuthoritativeDocumentReady", documentVersion: 4 });
    expect(revealMessagesFor(state.panel)).toEqual([{
      type: "outputPreviewReveal",
      requestId: 1,
      documentVersion: 4,
      normalizedSourceOffset: 7
    }]);
    expect(state.panel.reveal).toHaveBeenCalledTimes(0);

    const result: VscodeOutputPreviewRevealResult = {
      type: "outputPreviewRevealResult",
      requestId: 1,
      documentVersion: 4,
      status: "resolved",
      outputKey: "svg:S"
    };
    await sendToHost(state, result);
    expect(state.panel.reveal).toHaveBeenLastCalledWith(2, false);
    expect(state.panel.reveal).toHaveBeenCalledTimes(1);
    state.feature.dispose();
  });

  it.each([
    { delivery: "late", incarnation: "current" },
    { delivery: "synchronous", incarnation: "prior" },
    { delivery: "coalesced", incarnation: "current" }
  ])("waits for the current acknowledgement when Reveal brings a hidden Preview forward ($delivery, $incarnation)", async ({ delivery, incarnation }) => {
    const state = register();
    const reveal = commandFor("nuinuiCAD.revealInOutputPreview");
    await reveal();
    await sendToHost(state, { type: "webviewReady", incarnationId: "prior" });
    await sendToHost(state, { type: "webviewAuthoritativeDocumentReady", documentVersion: 4 });
    expect(revealMessagesFor(state.panel).map(({ requestId }) => requestId)).toEqual([1]);

    state.panel.visible = false;
    if (delivery !== "coalesced") state.viewStateListeners.forEach((listener) => listener());
    state.panel.reveal.mockImplementation(() => {
      state.panel.visible = true;
      if (delivery === "synchronous") state.viewStateListeners.forEach((listener) => listener());
    });
    await reveal();
    expect(state.panel.visible).toBe(true);
    // The real view-state event arrives later than panel.reveal's visibility update.
    expect(revealMessagesFor(state.panel).map(({ requestId }) => requestId)).toEqual([1]);

    if (delivery === "late") state.viewStateListeners.forEach((listener) => listener());
    await sendToHost(state, { type: "outputPreviewRevealResult", requestId: 1, documentVersion: 4, status: "resolved", outputKey: "svg:S" });
    expect(state.panel.reveal).toHaveBeenCalledTimes(1);
    await sendToHost(state, { type: "webviewAuthoritativeDocumentReady", documentVersion: 4, incarnationId: "prior" });
    expect(revealMessagesFor(state.panel).map(({ requestId }) => requestId)).toEqual([1]);
    await sendToHost(state, { type: "webviewReady", incarnationId: incarnation });
    expect(revealMessagesFor(state.panel).map(({ requestId }) => requestId)).toEqual([1]);
    await sendToHost(state, { type: "webviewAuthoritativeDocumentReady", documentVersion: 4 });
    expect(revealMessagesFor(state.panel)).toHaveLength(2);
    expect(revealMessagesFor(state.panel)[1]).toMatchObject({ requestId: 2, documentVersion: 4, normalizedSourceOffset: 7 });
    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(1);
    await sendToHost(state, { type: "outputPreviewRevealResult", requestId: 2, documentVersion: 4, status: "resolved", outputKey: "svg:S" });
    expect(state.panel.reveal).toHaveBeenLastCalledWith(2, false);
    state.feature.dispose();
  });

  it("replaces older warm requests and ignores their late results", async () => {
    const state = register();
    await commandFor("nuinuiCAD.revealInOutputPreview")();
    await sendToHost(state, { type: "webviewReady" });
    await sendToHost(state, { type: "webviewAuthoritativeDocumentReady", documentVersion: 4 });
    await commandFor("nuinuiCAD.revealInOutputPreview")();
    await commandFor("nuinuiCAD.revealInOutputPreview")();

    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(1);
    expect(revealMessagesFor(state.panel).map(({ requestId }) => requestId)).toEqual([1, 2, 3]);
    await sendToHost(state, {
      type: "outputPreviewRevealResult",
      requestId: 2,
      documentVersion: 4,
      status: "resolved",
      outputKey: "svg:S"
    });
    expect(state.panel.reveal).toHaveBeenCalledTimes(2);
    await sendToHost(state, {
      type: "outputPreviewRevealResult",
      requestId: 3,
      documentVersion: 4,
      status: "failed",
      reason: "no-containing-output"
    });
    expect(state.panel.reveal).toHaveBeenCalledTimes(2);
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: No current Output Preview output contains the Source target."
    );
    state.feature.dispose();
  });

  it("localizes a structured reveal failure from the current display language", async () => {
    const state = register("ja-JP");
    await commandFor("nuinuiCAD.revealInOutputPreview")();
    await sendToHost(state, { type: "webviewReady" });
    await sendToHost(state, { type: "webviewAuthoritativeDocumentReady", documentVersion: 4 });
    await sendToHost(state, {
      type: "outputPreviewRevealResult",
      requestId: 1,
      documentVersion: 4,
      status: "failed",
      reason: "no-containing-output"
    });

    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: 現在の Output Preview に Source 対象を含む出力がありません。"
    );
    state.feature.dispose();
  });

  it("invalidates pending and in-flight requests when the session is disposed", async () => {
    const state = register();
    await commandFor("nuinuiCAD.revealInOutputPreview")();
    const session = [...state.sessions.values()][0];
    if (!session) throw new Error("missing Output Preview session");
    expect(session.pendingReveal).toEqual({
      requestId: 1,
      documentVersion: 4,
      normalizedSourceOffset: 7
    });

    await sendToHost(state, { type: "webviewReady" });
    await sendToHost(state, { type: "webviewAuthoritativeDocumentReady", documentVersion: 4 });
    expect(session.pendingReveal).toBeNull();
    expect(session.inFlightRevealRequestId).toBe(1);
    const lateResultListener = state.messageListeners[0];
    if (!lateResultListener) throw new Error("missing message listener");

    state.disposeListeners[0]?.();
    expect(session.pendingReveal).toBeNull();
    expect(session.inFlightRevealRequestId).toBeNull();
    expect(session.latestRevealRequestId).toBeNull();
    await lateResultListener({
      type: "outputPreviewRevealResult",
      requestId: 1,
      documentVersion: 4,
      status: "resolved",
      outputKey: "svg:S"
    });
    expect(state.panel.reveal).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    state.feature.dispose();
  });

  it("invalidates pending and in-flight requests when the document changes", async () => {
    const state = register();
    await commandFor("nuinuiCAD.revealInOutputPreview")();
    await sendToHost(state, { type: "webviewReady" });
    await sendToHost(state, { type: "webviewAuthoritativeDocumentReady", documentVersion: 4 });
    state.setSource("nui 1\n// changed", 5);
    for (const listener of [...mocks.documentChangeListeners]) {
      listener({ document: state.document, contentChanges: [{}] });
    }
    await sendToHost(state, {
      type: "outputPreviewRevealResult",
      requestId: 1,
      documentVersion: 4,
      status: "resolved",
      outputKey: "svg:S"
    });
    expect(state.panel.reveal).toHaveBeenCalledTimes(0);
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    state.feature.dispose();
  });

  it("contains graph parsing exceptions on cold open and on later edits, then recovers in the same panel", async () => {
    const state = register();
    const failParsing = vi.spyOn(graphTransport, "outputPreviewRequiresGraph")
      .mockImplementation(() => { throw new Error("injected graph compiler exception"); });
    expect(() => state.feature.openForDocument(state.document, null)).not.toThrow();
    failParsing.mockRestore();

    const session = [...state.sessions.values()][0];
    if (!session) throw new Error("missing Output Preview session");
    expect(session).toMatchObject({
      authoritativeDocumentVersion: null,
      compilerFailureDocumentVersion: 4,
      compilerFailureMessage: "Unexpected internal compiler failure: injected graph compiler exception",
      exportAvailability: null,
      graphContext: null
    });
    expect(revealMessagesFor(state.panel)).toEqual([]);

    await sendToHost(state, { type: "webviewReady" });
    const failureIndex = vi.mocked(state.panel.webview.postMessage).mock.calls.findIndex(([message]) =>
      (message as { type?: string }).type === "surfaceCompilerFailure"
    );
    const sourceIndex = vi.mocked(state.panel.webview.postMessage).mock.calls.findIndex(([message]) =>
      (message as { type?: string }).type === "replaceTextDocument"
    );
    expect(failureIndex).toBeGreaterThanOrEqual(0);
    expect(sourceIndex).toBeGreaterThan(failureIndex);
    await sendToHost(state, { type: "webviewAuthoritativeDocumentReady", documentVersion: 4 });
    expect(session.authoritativeDocumentVersion).toBeNull();

    state.setSource("nui 1\nline A = segment(start: (0, 0), end: (10, 0))", 5);
    expect(() => mocks.documentChangeListeners[0]?.({ document: state.document, contentChanges: [{}] })).not.toThrow();
    expect(session.compilerFailureDocumentVersion).toBeUndefined();
    await sendToHost(state, { type: "webviewAuthoritativeDocumentReady", documentVersion: 5 });
    expect(session.authoritativeDocumentVersion).toBe(5);

    const failNextParse = vi.spyOn(graphTransport, "outputPreviewRequiresGraph")
      .mockImplementation(() => { throw new Error("injected incremental parser exception"); });
    state.setSource("nui 1\nline A = segment(start: (0, 0), end: (20, 0))", 6);
    expect(() => mocks.documentChangeListeners[0]?.({ document: state.document, contentChanges: [{}] })).not.toThrow();
    failNextParse.mockRestore();
    expect(session).toMatchObject({
      authoritativeDocumentVersion: null,
      compilerFailureDocumentVersion: 6,
      exportAvailability: null,
      graphContext: null,
      pendingReveal: null,
      inFlightRevealRequestId: null
    });
    expect(state.panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "surfaceCompilerFailure",
      surface: "outputPreview",
      documentUri: "file:///tmp/reveal.nui",
      documentVersion: 6,
      message: "Unexpected internal compiler failure: injected incremental parser exception"
    }));

    state.setSource("nui 1\nline A = segment(start: (0, 0), end: (30, 0))", 7);
    expect(() => mocks.documentChangeListeners[0]?.({ document: state.document, contentChanges: [{}] })).not.toThrow();
    await sendToHost(state, { type: "webviewAuthoritativeDocumentReady", documentVersion: 7 });
    expect(session).toMatchObject({ authoritativeDocumentVersion: 7, compilerFailureDocumentVersion: undefined });
    state.feature.dispose();
  });
});
