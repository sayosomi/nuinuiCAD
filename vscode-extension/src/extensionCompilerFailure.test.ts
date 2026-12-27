import { afterEach, describe, expect, it, vi } from "vitest";

type TestDocument = {
  fileName: string;
  languageId: string;
  version: number;
  lineCount: number;
  uri: { scheme: string; fsPath: string; toString: () => string };
  isDirty: boolean;
  getText: () => string;
  positionAt: (offset: number) => { line: number; character: number };
  offsetAt: (position: { line: number; character: number }) => number;
  lineAt: (line: number) => { text: string; range: { start: { line: number; character: number }; end: { line: number; character: number } } };
};

const activation = vi.hoisted(() => ({
  documents: [] as TestDocument[],
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  diagnostics: new Map<string, readonly unknown[]>(),
  replaceExceptionSources: [] as string[],
  openListeners: [] as Array<(document: TestDocument) => void>,
  changeListeners: [] as Array<(event: { document: TestDocument; contentChanges: readonly unknown[] }) => void>,
  closeListeners: [] as Array<(document: TestDocument) => void>
}));

vi.mock("vscode", () => {
  class Position {
    constructor(public readonly line: number, public readonly character: number) {}
  }
  class Range {
    constructor(public readonly start: Position, public readonly end: Position) {}
  }
  class Diagnostic {
    code?: string | number;
    source?: string;
    relatedInformation?: unknown[];
    constructor(
      public readonly range: Range,
      public readonly message: string,
      public readonly severity: number
    ) {}
  }
  class EventEmitter {
    event = vi.fn();
    fire = vi.fn();
    dispose = vi.fn();
  }
  class TabInputText {
    constructor(public readonly uri: unknown) {}
  }
  class TabInputCustom {
    constructor(public readonly uri: unknown, public readonly viewType: string) {}
  }
  class TabInputWebview {
    constructor(public readonly viewType: string) {}
  }
  const disposable = () => ({ dispose: vi.fn() });
  const event = <T>(listeners: Array<(value: T) => void>) => (listener: (value: T) => void) => {
    listeners.push(listener);
    return disposable();
  };
  const noop = vi.fn(() => disposable());
  const commands = {
    registerCommand: vi.fn((name: string, handler: (...args: unknown[]) => unknown) => {
      activation.commands.set(name, handler);
      return disposable();
    }),
    executeCommand: vi.fn(async () => undefined)
  };
  const workspace = new Proxy({
    get textDocuments() { return activation.documents; },
    workspaceFolders: [],
    onDidOpenTextDocument: event(activation.openListeners),
    onDidChangeTextDocument: event(activation.changeListeners),
    onDidCloseTextDocument: event(activation.closeListeners),
    onDidSaveTextDocument: noop,
    onDidChangeConfiguration: noop,
    registerTextDocumentContentProvider: noop,
    createFileSystemWatcher: vi.fn(() => ({
      onDidChange: noop,
      onDidCreate: noop,
      onDidDelete: noop,
      dispose: vi.fn()
    })),
    getConfiguration: vi.fn(() => ({
      get: (_key: string, fallback: unknown) => fallback,
      inspect: () => undefined,
      update: vi.fn(async () => undefined)
    }))
  }, { get: (target, key, receiver) => Reflect.has(target, key) ? Reflect.get(target, key, receiver) : noop });
  const window = new Proxy({
    activeTextEditor: undefined,
    visibleTextEditors: [],
    tabGroups: {
      get activeTabGroup() { return { activeTab: undefined }; },
      onDidChangeTabs: noop,
      onDidChangeTabGroups: noop
    },
    onDidChangeActiveTextEditor: noop,
    onDidChangeTextEditorSelection: noop,
    onDidChangeActiveColorTheme: noop,
    createOutputChannel: vi.fn(() => ({ appendLine: noop, clear: noop, show: noop, dispose: vi.fn() })),
    showErrorMessage: noop,
    showWarningMessage: noop,
    showInformationMessage: noop,
    createStatusBarItem: vi.fn(() => ({
      text: "",
      tooltip: undefined,
      show: vi.fn(),
      hide: vi.fn(),
      dispose: vi.fn()
    }))
  }, { get: (target, key, receiver) => Reflect.has(target, key) ? Reflect.get(target, key, receiver) : noop });
  const languages = new Proxy({
    createDiagnosticCollection: vi.fn(() => ({
      set: (uri: { toString: () => string }, values: readonly unknown[]) => activation.diagnostics.set(uri.toString(), values),
      delete: (uri: { toString: () => string }) => activation.diagnostics.delete(uri.toString()),
      clear: () => activation.diagnostics.clear(),
      dispose: vi.fn()
    }))
  }, { get: (target, key, receiver) => Reflect.has(target, key) ? Reflect.get(target, key, receiver) : noop });
  const uri = (value: string) => ({
    scheme: value.startsWith("file:") ? "file" : value.split(":", 1)[0] ?? "",
    fsPath: value.replace(/^file:\/\//, ""),
    toString: () => value
  });
  return {
    workspace,
    window,
    languages,
    commands,
    env: { language: "en" },
    Uri: { parse: uri, file: (path: string) => uri(`file://${path}`), joinPath: (...parts: string[]) => uri(parts.join("/")) },
    Position,
    Range,
    Diagnostic,
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 },
    EventEmitter,
    TabInputText,
    TabInputCustom,
    TabInputWebview,
    Disposable: { from: (...items: Array<{ dispose: () => void }>) => ({ dispose: () => items.forEach((item) => item.dispose()) }) },
    TextDocumentChangeReason: { Undo: 1, Redo: 2 },
    TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2 },
    TextEditorRevealType: { InCenterIfOutsideViewport: 1 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    CompletionItemKind: { Property: 1, Function: 2, Value: 3 },
    CodeActionKind: { QuickFix: "quickfix", Refactor: "refactor" },
    FoldingRangeKind: { Comment: "comment" },
    SymbolKind: { Module: 1, Function: 2, Variable: 3 },
    FileSystemError: class extends Error {}
  };
});

vi.mock("./languageAnalysisSession", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./languageAnalysisSession")>();
  return {
    ...actual,
    createLanguageAnalysisSession: (sourceText: string) => {
      if (sourceText.includes("INJECTED_COMPILER_EXCEPTION")) {
        throw new Error("injected canonical compiler exception");
      }
      const session = actual.createLanguageAnalysisSession(sourceText);
      const replaceSource = session.replaceSource.bind(session);
      session.replaceSource = (nextSource) => {
        if (nextSource.includes("INJECTED_REPLACE_EXCEPTION")) {
          activation.replaceExceptionSources.push(nextSource);
          throw new Error("injected incremental compiler exception");
        }
        replaceSource(nextSource);
      };
      return session;
    }
  };
});

import { Uri } from "vscode";
import { activate } from "./extension";

const documentFor = (fileName: string, source: string): TestDocument => {
  let currentSource = source;
  const document = {
    fileName,
    languageId: "nui",
    version: 1,
    get lineCount() { return currentSource.split("\n").length; },
    uri: Uri.file(fileName),
    isDirty: false,
    getText: () => currentSource,
    setText: (next: string) => { currentSource = next; },
    positionAt: (offset: number) => {
      const prefix = currentSource.slice(0, offset);
      const lines = prefix.split("\n");
      return { line: lines.length - 1, character: lines.at(-1)?.length ?? 0 };
    },
    offsetAt: (position: { line: number; character: number }) => {
      const lines = currentSource.split("\n");
      return lines.slice(0, position.line).reduce((offset, line) => offset + line.length + 1, 0) + position.character;
    },
    lineAt: (line: number) => {
      const text = currentSource.split("\n")[line] ?? "";
      return { text, range: { start: { line, character: 0 }, end: { line, character: text.length } } };
    }
  };
  return document as TestDocument;
};

afterEach(() => {
  activation.documents = [];
  activation.commands.clear();
  activation.diagnostics.clear();
  activation.replaceExceptionSources.length = 0;
  activation.openListeners.length = 0;
  activation.changeListeners.length = 0;
  activation.closeListeners.length = 0;
});

describe("compiler failure during extension activation", () => {
  it("contains a cold-open exception by document and still registers production commands", () => {
    const failed = documentFor("/workspace/cold-failure.nui", "nui 1\n// INJECTED_COMPILER_EXCEPTION");
    const unaffected = documentFor("/workspace/neighbor.nui", "nui 1\nline Broken = unknownShape()");
    activation.documents = [failed, unaffected];
    const context = {
      subscriptions: [] as Array<{ dispose: () => void }>,
      extensionUri: Uri.file("/extension"),
      globalState: { get: () => undefined, update: async () => undefined },
      workspaceState: { get: () => undefined, update: async () => undefined }
    };

    expect(() => activate(context as never)).not.toThrow();
    expect(activation.commands.has("nuinuiCAD.openCanvas")).toBe(true);
    expect(activation.commands.has("nuinuiCAD.openOutputPreview")).toBe(true);

    const failedDiagnostics = activation.diagnostics.get(failed.uri.toString()) ?? [];
    expect(failedDiagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "nui-internal-compiler-failure", severity: 0 })
    ]));
    const neighborDiagnostics = activation.diagnostics.get(unaffected.uri.toString()) ?? [];
    expect(neighborDiagnostics.some((diagnostic) => (diagnostic as { code?: unknown }).code === "nui-internal-compiler-failure")).toBe(false);
    expect(neighborDiagnostics.length).toBeGreaterThan(0);

    const failedMutable = failed as TestDocument & { setText: (next: string) => void };
    failedMutable.setText("nui 1\npoint Recovered = coordinate(x: 1, y: 0)");
    failed.version = 2;
    for (const listener of activation.changeListeners) listener({ document: failed, contentChanges: [{}] });
    expect((activation.diagnostics.get(failed.uri.toString()) ?? []).some(
      (diagnostic) => (diagnostic as { code?: unknown }).code === "nui-internal-compiler-failure"
    )).toBe(false);

    for (const listener of activation.closeListeners) listener(failed);
    const reopened = documentFor("/workspace/cold-failure.nui", "nui 1\n// INJECTED_COMPILER_EXCEPTION");
    activation.documents = [reopened, unaffected];
    for (const listener of activation.openListeners) listener(reopened);
    expect(activation.diagnostics.get(reopened.uri.toString())).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "nui-internal-compiler-failure", severity: 0 })
    ]));
    expect((activation.diagnostics.get(unaffected.uri.toString()) ?? []).length).toBeGreaterThan(0);
  });

  it("contains incremental replacement exceptions by document and recovers without losing DSL diagnostics", () => {
    const edited = documentFor("/workspace/incremental-failure.nui", "nui 1\npoint A = coordinate(x: 0, y: 0)");
    const unaffected = documentFor("/workspace/incremental-neighbor.nui", "nui 1\nline Broken = unknownShape()");
    activation.documents = [edited, unaffected];
    const context = {
      subscriptions: [] as Array<{ dispose: () => void }>,
      extensionUri: Uri.file("/extension"),
      globalState: { get: () => undefined, update: async () => undefined },
      workspaceState: { get: () => undefined, update: async () => undefined }
    };

    expect(() => activate(context as never)).not.toThrow();
    const neighborDiagnostics = activation.diagnostics.get(unaffected.uri.toString()) ?? [];
    expect(neighborDiagnostics.some((diagnostic) => (diagnostic as { code?: unknown }).code === "nui-internal-compiler-failure")).toBe(false);
    expect(neighborDiagnostics.length).toBeGreaterThan(0);

    const mutable = edited as TestDocument & { setText: (next: string) => void };
    mutable.setText("nui 1\npoint A = coordinate(x: 0, y: 0)\n// INJECTED_REPLACE_EXCEPTION");
    edited.version = 2;
    expect(() => activation.changeListeners.forEach((listener) => listener({ document: edited, contentChanges: [{}] }))).not.toThrow();
    expect(activation.replaceExceptionSources).toContain(edited.getText());
    expect(activation.diagnostics.get(edited.uri.toString())).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "nui-internal-compiler-failure", severity: 0 })
    ]));
    expect(activation.diagnostics.get(unaffected.uri.toString())).toEqual(neighborDiagnostics);

    mutable.setText("nui 1\npoint Recovered = coordinate(x: 4, y: 0)");
    edited.version = 3;
    expect(() => activation.changeListeners.forEach((listener) => listener({ document: edited, contentChanges: [{}] }))).not.toThrow();
    expect((activation.diagnostics.get(edited.uri.toString()) ?? []).some(
      (diagnostic) => (diagnostic as { code?: unknown }).code === "nui-internal-compiler-failure"
    )).toBe(false);
    expect(activation.diagnostics.get(unaffected.uri.toString())).toEqual(neighborDiagnostics);
    expect(activation.commands.has("nuinuiCAD.openCanvas")).toBe(true);
    expect(activation.commands.has("nuinuiCAD.openOutputPreview")).toBe(true);
  });
});
