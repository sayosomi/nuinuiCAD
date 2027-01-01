import { registerReleasingTestCleanup } from "./registeredTestCleanup";
import { dispatchFixtureEvent, subscribeFixtureEvent } from "./registeredFixtureEvents";
export { registerReleasingTestCleanup } from "./registeredTestCleanup";
// Shared registered Extension Host fixtures. Each test file owns an isolated
// Vitest worker lifetime; fixture state, native mocks and teardown stay here.
import { resetDslLintCallsForTest } from "../../packages/nui-language/test-support/mockDslLintExecution";
import "../../packages/nui-language/test-support/mockMultiDocumentSemanticOccurrenceIndex";
// Install compiler and parser probes before the Host imports their bindings.
import "../../packages/nui-language/test-support/mockDslCompilerEntry";
import "../../packages/nui-language/test-support/observeSourceHoverWork";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { evaluationResultToPayload } from "../../src/geometry/evaluationPayload";
import { act, render, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import * as vscode from "vscode";
import { readFile } from "node:fs/promises";
import { afterEach, aroundEach, expect, vi, type Mock } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, buildMultiDocumentSemanticOccurrenceIndex, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost, type DependencySavedSourceSnapshot, type RootCurrentSourceSnapshot } from "@nuinuicad/nui-language/workspace";
import { createOpenDocumentAnalysisRegistry } from "./openDocumentAnalysisRegistry";
import { NuiRuntimeEvaluationService } from "./runtimeEvaluationService";
import { LEGACY_CANVAS_THEME } from "../../src/components/canvasTheme";
import { CANVAS_GRID_ENABLED_SETTING, CANVAS_GRID_MAJOR_EVERY_SETTING, CANVAS_GRID_SNAP_ENABLED_SETTING, CANVAS_GRID_SPACING_SETTING } from "../../src/components/canvasGrid";
import type { ExtensionToVscodeMessage, VscodeCanvasObservationSnapshot, VscodeToExtensionMessage, VscodeWebviewApi } from "../../src/vscode/protocol";
import { OutputPreviewApp } from "../../src/vscode/OutputPreviewApp";
import type { EvaluateDocumentInput } from "../../src/geometry/rustEvaluationInput";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { initialCadDocumentState, useCadDocumentStore } from "../../src/state/cadDocumentStore";
import { VscodeMultiDocumentHost, type VscodeMultiDocumentDiagnosticsState } from "./multiDocumentHost";
import { createVscodeModuleMultiDocumentHost } from "./moduleMultiDocumentHost";
import type { WebviewEditableFocusContext } from "./webviewEditableFocusContext";
import { activate } from "./extension";

type MockPosition = { line: number; character: number };
type MockSelection = {
  anchor: MockPosition;
  active: MockPosition;
  start: MockPosition;
  end: MockPosition;
};

type TestDocument = {
  fileName: string;
  languageId?: string;
  version: number;
  readonly lineCount: number;
  uri: vscode.Uri;
  isDirty?: boolean;
  getText: () => string;
  offsetAt: (position: { line: number; character: number }) => number;
  positionAt: (offset: number) => { line: number; character: number };
  lineAt: (line: number) => {
    text: string;
    range: {
      start: { line: number; character: number };
      end: { line: number; character: number };
    };
  };
  setSourceText: (text: string) => void;
  onGetText?: () => void;
};

type TestDocumentChangeEvent = {
  document: TestDocument;
  reason?: number;
  contentChanges: readonly unknown[];
};

type TestEditor = {
  document: TestDocument;
  viewColumn?: number;
  selection: MockSelection;
  selections: MockSelection[];
  edit: ReturnType<typeof vi.fn>;
  editBuilder: { replace: Mock<(range: vscode.Range, value: string) => void>; insert: ReturnType<typeof vi.fn> };
  revealRange: Mock<vscode.TextEditor["revealRange"]>;
};

type TestPanel = {
  title: string;
  viewType?: string;
  documentUri?: TestDocument["uri"];
  viewColumn?: number;
  active: boolean;
  visible: boolean;
  incarnationId?: string;
  canvasSelection?: string;
  webview: {
    cspSource: string;
    html: string;
    options: { enableScripts?: boolean; localResourceRoots?: unknown[] };
    asWebviewUri: (uri: unknown) => unknown;
    postMessage: ReturnType<typeof vi.fn>;
    onDidReceiveMessage: ReturnType<typeof vi.fn>;
  };
  reveal: ReturnType<typeof vi.fn>;
  dispose: Mock<() => void>;
  onDidDispose: ReturnType<typeof vi.fn>;
  onDidChangeViewState: ReturnType<typeof vi.fn>;
};

type TestRustProcess = {
  request: ReturnType<typeof vi.fn>;
  exportOutput: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
};

type TestDiagnosticCollection = {
  name: string;
  entries: Map<string, readonly unknown[]>;
  set: ReturnType<typeof vi.fn>;
  delete: Mock<(uri: vscode.Uri) => unknown>;
  clear: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
};

type TestStatusBarItem = {
  text: string;
  tooltip: string | undefined;
  visible: boolean;
  show: ReturnType<typeof vi.fn>;
  hide: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
};

// Vitest retains every created mock for the file lifetime. Record this
// fixture's mock instances at their construction sites so cleanup does not
// repeatedly traverse mocks from all earlier tests. Module/hoisted mocks are
// reused, so they stay in the fixed set captured before the first test.
const { trackMock, beginMockScope, resetMockScope } = vi.hoisted(() => {
  type ResettableMock = { mockReset(): unknown };
  const created = new Set<ResettableMock>();
  let persistent: Set<ResettableMock> | undefined;
  return {
    trackMock<T extends ResettableMock>(mock: T): T {
      created.add(mock);
      return mock;
    },
    beginMockScope() {
      if (!persistent) {
        persistent = new Set(created);
        created.clear();
      }
    },
    resetMockScope() {
      for (const mock of persistent ?? []) mock.mockReset();
      for (const mock of created) mock.mockReset();
      created.clear();
    }
  };
});

const testUri = vi.hoisted(() => (value: string, fsPath: string, scheme: string): vscode.Uri => ({
  scheme,
  authority: "",
  path: fsPath,
  fsPath,
  query: "",
  fragment: "",
  with: () => { throw new Error("Unexpected mutation of a URI in the extension fixture."); },
  toString: () => value,
  toJSON: () => ({ scheme, authority: "", path: fsPath, query: "", fragment: "" })
}));

const mocks = vi.hoisted(() => ({
  writeReferenceClipboard: trackMock(vi.fn<(text: string) => Promise<void>>(async () => undefined)),
  activeTextEditor: null as TestEditor | null,
  displayLanguage: "en",
  windowFocused: true,
  historyFilesystemWritable: true as boolean | undefined,
  nativeCanvasPhysicalWritable: true,
  nativeCanvasStatPermissions: undefined as number | undefined,
  nativeCanvasReadonlyInclude: {} as Record<string,boolean>,
  nativeCanvasReadonlyExclude: {} as Record<string,boolean>,
  nativeCanvasWorkspaceRoot: "/tmp",
  historyActiveGroupOverride: undefined as unknown,
  windowStateListeners: new Set<(state: vscode.WindowState) => void>(),
  visibleTextEditors: [] as TestEditor[],
  textDocuments: [] as TestDocument[],
  commandHandlers: new Map<string, (...args: unknown[]) => unknown>(),
  activeEditorListeners: [] as Array<(editor?: TestEditor) => void>,
  tabListeners: [] as Array<() => void>,
  tabGroupListeners: [] as Array<(event?: vscode.TabGroupChangeEvent) => void>,
  selectionChangeListeners: [] as Array<(event: { textEditor: TestEditor; kind?: number; selections?: TestEditor["selections"] }) => void>,
  activeColorThemeListeners: [] as Array<() => void>,
  documentOpenListeners: [] as Array<(document: TestDocument) => void>,
  documentSaveListeners: [] as Array<(document: TestDocument) => void>,
  documentChangeListeners: [] as Array<(event: TestDocumentChangeEvent) => void>,
  documentCloseListeners: [] as Array<(document: TestDocument) => void>,
  panels: [] as TestPanel[],
  rustProcesses: [] as TestRustProcess[],
  actualNativeRustProcess: undefined as import("../../src/node/rustEvaluationProcess").RustEvaluationProcess|undefined,
  evaluateRust: undefined as ((input: EvaluateDocumentInput) => Promise<EvaluationPayload>) | undefined,
  diagnosticCollections: [] as TestDiagnosticCollection[],
  useRealCanonicalUris: false,
  statusBarItems: [] as TestStatusBarItem[],
  textDocumentContentProviders: [] as Array<{ scheme: string; provider: { provideTextDocumentContent: (uri: { scheme: string; fsPath: string; toString: () => string }) => string | undefined } }>,
  multiDocumentHost: null as {
    diagnosticsStateFor: ReturnType<typeof vi.fn>;
    onDiagnosticsChanged: ReturnType<typeof vi.fn>;
    isCanvasGraphCommitAuthorityCurrent?: ReturnType<typeof vi.fn>;
    isCanvasEvaluationOnlyFor?: ReturnType<typeof vi.fn>;
    recordCanvasEvaluationShapes?: ReturnType<typeof vi.fn>;
    canvasOpenMeasurementAuthorityFor?: ReturnType<typeof vi.fn>;
    isSavedGraphSnapshotCurrent?: ReturnType<typeof vi.fn>;
    staleCanvasReferenceContinuityFor?: ReturnType<typeof vi.fn>;
    verifySavedPickGraph?: ReturnType<typeof vi.fn>;
    languageSemanticSnapshotFor?: ReturnType<typeof vi.fn>;
    canvasSourceDefinitionFor?: ReturnType<typeof vi.fn>;
  } | null,
  multiDocumentDiagnosticsListeners: [] as Array<(documentUri: string) => void>,
  contexts: [] as Array<{ subscriptions: Array<{ dispose: () => void }> }>,
  completionRegistrations: [] as Array<{ selector: unknown; provider: unknown; triggerCharacters: string[]; disposable: { dispose: () => void } }>,
  signatureHelpRegistrations: [] as Array<{ selector: unknown; provider: unknown; triggerCharacters: string[]; disposable: { dispose: () => void } }>,
  definitionRegistrations: [] as Array<{ selector: unknown; provider: unknown; disposable: { dispose: () => void } }>,
  renameRegistrations: [] as Array<{ selector: unknown; provider: unknown; disposable: { dispose: () => void } }>,
  referenceRegistrations: [] as Array<{ selector: unknown; provider: unknown; disposable: { dispose: () => void } }>,
  codeActionRegistrations: [] as Array<{ selector: unknown; provider: unknown; providedCodeActionKinds: unknown[]; disposable: { dispose: () => void } }>,
  foldingRegistrations: [] as Array<{ selector: unknown; provider: unknown; disposable: { dispose: () => void } }>,
  documentSymbolRegistrations: [] as Array<{ selector: unknown; provider: unknown; disposable: { dispose: () => void } }>,
  colorRegistrations: [] as Array<{ selector: unknown; provider: unknown; disposable: { dispose: () => void } }>,
  globalStateValues: {} as Record<string, unknown>,
  globalStateUpdates: [] as Array<{ key: string; value: unknown }>,
  canvasGridSettings: {} as Record<string, unknown>,
  canvasGridConfigurationInspection: {} as Record<string, unknown>,
  configurationUpdates: [] as Array<{ section: string; value: unknown; target: unknown }>,
  configurationScopes: [] as Array<{ section?: string; scope?: unknown }>,
  configurationChangeListeners: [] as Array<(event: { affectsConfiguration: (section: string) => boolean }) => void>,
  showErrorMessage: trackMock(vi.fn()),
  showWarningMessage: trackMock(vi.fn()),
  showInformationMessage: trackMock(vi.fn()),
  showQuickPick: trackMock(vi.fn()),
  showInputBox: trackMock(vi.fn()),
  showSaveDialog: trackMock(vi.fn()),
  createOutputChannel: trackMock(vi.fn()),
  showTextDocument: trackMock(vi.fn()),
  openTextDocument: trackMock(vi.fn()),
  applyEdit: trackMock(vi.fn()),
  workspaceEdits: [] as Array<{ replacements: Array<{ uri: unknown; range: unknown; replacement: string }> }>,
  executeCommand: trackMock(vi.fn()),
  createWebviewPanel: trackMock(vi.fn()),
  createCustomEditorPanel: trackMock(vi.fn()),
  registerCustomEditorProvider: trackMock(vi.fn()),
  activeCustomEditorProviders: new Map<string,{resolveCustomTextEditor:(...args:unknown[])=>unknown}>(),
  createEvaluationResultPicker: undefined as (() => vscode.QuickPick<vscode.QuickPickItem>) | undefined,
  createStatusBarItem: trackMock(vi.fn()),
  createDiagnosticCollection: trackMock(vi.fn()),
  registerTextDocumentContentProvider: trackMock(vi.fn()),
  registerCompletionItemProvider: trackMock(vi.fn()),
  registerSignatureHelpProvider: trackMock(vi.fn()),
  registerDefinitionProvider: trackMock(vi.fn()),
  registerRenameProvider: trackMock(vi.fn()),
  registerReferenceProvider: trackMock(vi.fn()),
  registerCodeActionsProvider: trackMock(vi.fn()),
  registerHoverProvider: undefined as ((selector: unknown, provider: vscode.HoverProvider) =>
    { dispose: () => void }) | undefined,
  registerFoldingRangeProvider: trackMock(vi.fn()),
  registerDocumentSymbolProvider: trackMock(vi.fn()),
  registerColorProvider: trackMock(vi.fn()),
  outlineAnalysisSessionHost: trackMock(vi.fn()),
  registerTreeDataProvider: trackMock(vi.fn()),
  registerCommand: trackMock(vi.fn()),
  onDidChangeActiveTextEditor: trackMock(vi.fn()),
  sourceActivityTest: undefined as {
    observeRuntime: (runtime: NuiRuntimeEvaluationService, creationSite: string) => void;
    createDecoration: (options: vscode.DecorationRenderOptions) => { dispose: () => void };
    onVisibleEditors: (listener: () => void) => { dispose: () => void };
  } | undefined,
  onDidChangeTextEditorSelection: trackMock(vi.fn()),
  onDidChangeActiveColorTheme: trackMock(vi.fn()),
  onDidOpenTextDocument: trackMock(vi.fn()),
  onDidChangeTextDocument: trackMock(vi.fn()),
  onDidCloseTextDocument: trackMock(vi.fn()),
  savedFileWatchers: [] as Array<{
    change?: (uri: TestDocument["uri"]) => void;
    create?: (uri: TestDocument["uri"]) => void;
    delete?: (uri: TestDocument["uri"]) => void;
  }>,
  activeTabInput: null as unknown,
  activeTabColumn: 1,
  tabGroupsForDefinition: [] as Array<{ viewColumn: number; tabs: Array<{ input: unknown }> }>,
  TabInputText: class {
    constructor(public readonly uri: unknown) {}
  },
  TabInputCustom: class {
    constructor(public readonly uri: unknown, public readonly viewType: string) {}
  },
  TabInputWebview: class {
    constructor(public readonly viewType: string) {}
  },
  getConfiguration: trackMock(vi.fn()),
  onDidChangeConfiguration: trackMock(vi.fn()),
  asRelativePath: trackMock(vi.fn())
}));

const copyCompilerTrace = vi.hoisted(() => ({ host: 0, webview: 0 }));
const copyTestReferenceRoles = vi.hoisted(() => ({ staged: false }));

const observationInstrumentation = vi.hoisted(() => ({
  diagnosticCallSites: [] as string[],
  languageSessions: [] as unknown[],
  spellingQuery: undefined as undefined | ((source: string, caret: number) => void),
  evaluationInspection: undefined as undefined | ((operation: "target query" | "result read") => void),
  beforeGraphCompile: undefined as undefined | ((source: string) => void)
}));

vi.mock("@nuinuicad/nui-language", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nuinuicad/nui-language")>();
  return {
    ...actual,
    compileDslDocument: (...args: Parameters<typeof actual.compileDslDocument>) => {
      copyCompilerTrace.host += 1;
      const hook = observationInstrumentation.beforeGraphCompile;
      if (hook && /exactModuleRootCompile/.test(new Error().stack ?? "")) hook(args[0]);
      return actual.compileDslDocument(...args);
    },
    queryDslReferenceSpellingEdits: (...args: Parameters<typeof actual.queryDslReferenceSpellingEdits>) => {
      observationInstrumentation.spellingQuery?.(args[0].normalizedSource, args[2]);
      return actual.queryDslReferenceSpellingEdits(...args);
    },
    queryDslEvaluationResult: (...args: Parameters<typeof actual.queryDslEvaluationResult>) => {
      observationInstrumentation.evaluationInspection?.("target query");
      return actual.queryDslEvaluationResult(...args);
    },
    readDslEvaluationResult: (...args: Parameters<typeof actual.readDslEvaluationResult>) => {
      observationInstrumentation.evaluationInspection?.("result read");
      return actual.readDslEvaluationResult(...args);
    }
  };
});

vi.mock("@nuinuicad/nui-language/document", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nuinuicad/nui-language/document")>();
  return {
    ...actual,
    compileFreshCanonicalText: (...args: Parameters<typeof actual.compileFreshCanonicalText>) => {
      copyCompilerTrace.webview += 1;
      return copyTestReferenceRoles.staged
        ? actual.compileFreshCanonicalText(args[0], true, args[2])
        : actual.compileFreshCanonicalText(...args);
    }
  };
});

vi.mock("./languageAnalysisSession", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./languageAnalysisSession")>();
  return {
    ...actual,
    createLanguageAnalysisSession: (...args: Parameters<typeof actual.createLanguageAnalysisSession>) => {
      const session = actual.createLanguageAnalysisSession(...args);
      observationInstrumentation.languageSessions.push(session);
      const getDiagnostics = session.getDiagnostics.bind(session);
      session.getDiagnostics = () => {
        observationInstrumentation.diagnosticCallSites.push(new Error().stack ?? "");
        return getDiagnostics();
      };
      return session;
    }
  };
});

const extractModuleHosts = vi.hoisted(() => ({
  hosts: [] as Array<Pick<Parameters<
    typeof import("./extractModuleCommandFeature").registerVscodeExtractModuleCommandFeature
  >[0], "activeCanvasEndpoint" | "navigateCanvasToSourceOffset">>
}));

const mockTabGroup = vi.hoisted(() => {
  const groups = new Map<number, { viewColumn: number; readonly activeTab: { input: unknown } | undefined }>();
  return (viewColumn: number, recreate = false) => {
    const existing = groups.get(viewColumn);
    if (existing && !recreate) return existing;
    const tabs = new WeakMap<object, { input: unknown }>();
    const group = {
      viewColumn,
      tabs: undefined as Array<{ input: unknown }> | undefined,
      get activeTab() {
        const input = mocks.activeTabInput;
        if (!input || typeof input !== "object") return undefined;
        const tab = group.tabs?.find(candidate => candidate.input === input) ?? tabs.get(input) ?? { input };
        tabs.set(input, tab);
        return tab;
      }
    };
    groups.set(viewColumn, group);
    return group;
  };
});

vi.mock("./canvasNativeFileAccess", () => ({isNativeCanvasFileWritable: () => mocks.nativeCanvasPhysicalWritable}));

vi.mock("vscode", () => {
  class Position {
    constructor(public readonly line: number, public readonly character: number) {}
  }
  class Range {
    constructor(public readonly start: unknown, public readonly end: unknown) {}
  }
  class WorkspaceEdit {
    readonly replacements: Array<{ uri: unknown; range: unknown; replacement: string }> = [];

    constructor() {
      mocks.workspaceEdits.push(this);
    }

    replace(uri: unknown, range: unknown, replacement: string): void {
      this.replacements.push({ uri, range, replacement });
    }
  }
  class Selection {
    readonly start: MockPosition;
    readonly end: MockPosition;

    constructor(public readonly anchor: MockPosition, public readonly active: MockPosition) {
      const anchorBeforeActive = anchor.line < active.line ||
        (anchor.line === active.line && anchor.character <= active.character);
      this.start = anchorBeforeActive ? anchor : active;
      this.end = anchorBeforeActive ? active : anchor;
    }
  }
  class Diagnostic {
    code?: string | number;
    source?: string;
    relatedInformation?: unknown[];

    constructor(
      public readonly range: unknown,
      public readonly message: string,
      public readonly severity: number
    ) {}
  }
  class Location {
    constructor(public readonly uri: unknown, public readonly range: unknown) {}
  }
  class DiagnosticRelatedInformation {
    constructor(public readonly location: unknown, public readonly message: string) {}
  }
  class CompletionList {
    constructor(public items:CompletionItem[],public isIncomplete=false){}
  }

  class CompletionItem {
    detail?: string;
    range?: unknown;
    insertText?: unknown;

    constructor(public readonly label: string, public readonly kind: number) {}
  }
  class ColorPresentation {
    textEdit?: unknown;

    constructor(public readonly label: string) {}
  }
  class ParameterInformation {
    constructor(public readonly label: string | [number, number], public readonly documentation?: string) {}
  }
  class SignatureInformation {
    parameters: ParameterInformation[] = [];
    constructor(public readonly label: string, public readonly documentation?: string) {}
  }
  class SignatureHelp {
    signatures: SignatureInformation[] = [];
    activeSignature = 0;
    activeParameter = 0;
  }
  class TextEdit {
    constructor(public readonly range: unknown, public readonly newText: string) {}

    static replace(range: unknown, newText: string) {
      return new TextEdit(range, newText);
    }
  }
  class SnippetString {
    constructor(public value = "") {}
    appendText(text: string) { this.value += text; return this; }
    appendTabstop(index: number) { this.value += "$" + index; return this; }
    appendChoice(values: readonly string[], index: number) {
      this.value += "${" + index + "|" + values.join(",") + "|}";
      return this;
    }
  }
  class FoldingRange {
    constructor(
      public readonly start: number,
      public readonly end: number,
      public readonly kind?: unknown
    ) {}
  }
  class EventEmitter {
    event = trackMock(vi.fn());
    fire = trackMock(vi.fn(() => undefined));
    dispose = trackMock(vi.fn());
  }
  return {
    QuickPickItemKind: { Separator: -1, Default: 0 },
    env: {
      clipboard: { writeText: mocks.writeReferenceClipboard },
      get language() {
        return mocks.displayLanguage;
      }
    },
    window: {
      registerTreeDataProvider: mocks.registerTreeDataProvider,
      get activeTextEditor() {
        return mocks.activeTextEditor;
      },
      get state() {
        return { focused: mocks.windowFocused };
      },
      onDidChangeWindowState: (listener: (state: vscode.WindowState) => void) => {
        return fixtureEventRegistration(mocks.windowStateListeners, listener);
      },
      get visibleTextEditors() {
        return mocks.visibleTextEditors;
      },
      createWebviewPanel: mocks.createWebviewPanel,
      registerCustomEditorProvider: mocks.registerCustomEditorProvider,
      get createQuickPick() { return mocks.createEvaluationResultPicker; },
      createStatusBarItem: mocks.createStatusBarItem,
      onDidChangeActiveTextEditor: mocks.onDidChangeActiveTextEditor,
      get createTextEditorDecorationType() { return mocks.sourceActivityTest?.createDecoration; },
      get onDidChangeVisibleTextEditors() { return mocks.sourceActivityTest?.onVisibleEditors; },
      onDidChangeTextEditorSelection: mocks.onDidChangeTextEditorSelection,
      onDidChangeActiveColorTheme: mocks.onDidChangeActiveColorTheme,
      showErrorMessage: mocks.showErrorMessage,
      showWarningMessage: mocks.showWarningMessage,
      showInformationMessage: mocks.showInformationMessage,
      withProgress: async (_options: unknown, run: (progress: unknown, token: { isCancellationRequested: boolean }) => Promise<unknown>) =>
        run(undefined, { isCancellationRequested: false }),
      showQuickPick: mocks.showQuickPick,
      showInputBox: mocks.showInputBox,
      showSaveDialog: mocks.showSaveDialog,
      createOutputChannel: mocks.createOutputChannel,
      showTextDocument: mocks.showTextDocument,
      tabGroups: {
        get all() { return mocks.tabGroupsForDefinition; },
        get activeTabGroup() {
          return mocks.historyActiveGroupOverride ?? mockTabGroup(mocks.activeTabColumn);
        },
        onDidChangeTabs: (listener: () => void) => {
          return fixtureEventRegistration(mocks.tabListeners, listener);
        },
        onDidChangeTabGroups: (listener: (event?: vscode.TabGroupChangeEvent) => void) => {
          return fixtureEventRegistration(mocks.tabGroupListeners, listener);
        }
      }
    },
    FilePermission: { Readonly: 1 },
    workspace: {
      get textDocuments() {
        return mocks.textDocuments;
      },
      getWorkspaceFolder: () => ({uri: {fsPath:mocks.nativeCanvasWorkspaceRoot}}),
      fs: {
        stat: async () => ({permissions:mocks.nativeCanvasStatPermissions}),
        isWritableFileSystem: () => mocks.historyFilesystemWritable,
        readFile: (uri: TestDocument["uri"]) => readFile(uri.fsPath)
      },
      onDidOpenTextDocument: mocks.onDidOpenTextDocument,
      onDidChangeTextDocument: mocks.onDidChangeTextDocument,
      onDidCloseTextDocument: mocks.onDidCloseTextDocument,
      onDidSaveTextDocument: (listener: (document: TestDocument) => void) => {
        return fixtureEventRegistration(mocks.documentSaveListeners, listener);
      },
      registerTextDocumentContentProvider: mocks.registerTextDocumentContentProvider,
      createFileSystemWatcher: () => {
        const watcher: (typeof mocks.savedFileWatchers)[number] = {};
        type Callback = NonNullable<typeof watcher.change>;
        const channels: Record<keyof typeof watcher, Callback[]> = { change: [], create: [], delete: [] };
        const owned: Array<{ dispose: () => void }> = [];
        let disposed = false;
        mocks.savedFileWatchers.push(watcher);
        const register = (kind: keyof typeof watcher, callback: Callback) => {
          if (disposed) return disposable();
          const subscription = fixtureEventRegistration(channels[kind], callback);
          owned.push(subscription);
          watcher[kind] ??= uri => dispatchFixtureEvent(channels[kind], uri);
          return subscription;
        };
        return {
          onDidChange: (callback: Callback) => register("change", callback),
          onDidCreate: (callback: Callback) => register("create", callback),
          onDidDelete: (callback: Callback) => register("delete", callback),
          dispose: () => {
            if (disposed) return;
            disposed = true;
            for (const subscription of owned.splice(0)) subscription.dispose();
            const index = mocks.savedFileWatchers.indexOf(watcher);
            if (index !== -1) mocks.savedFileWatchers.splice(index, 1);
          }
        };
      },
      openTextDocument: mocks.openTextDocument,
      applyEdit: mocks.applyEdit,
      getConfiguration: mocks.getConfiguration,
      onDidChangeConfiguration: mocks.onDidChangeConfiguration,
      asRelativePath: mocks.asRelativePath
    },
    commands: { registerCommand: mocks.registerCommand, executeCommand: (command: string,...args: unknown[]) => {
      const recorded = mocks.executeCommand(command,...args);
      if (command === "vscode.openWith" && args[1] === "nuinuiCAD.canvas") {
        const document=mocks.textDocuments.find(candidate=>candidate.uri.toString()===String(args[0]));
        const provider=mocks.activeCustomEditorProviders.get(String(args[1]));
        if (!document || !provider) throw Error("Missing custom editor document/provider");
        const panel=mocks.createCustomEditorPanel(document);
        provider.resolveCustomTextEditor(document,panel,{isCancellationRequested:false});
      }
      return recorded;
    } },
    Disposable: {
      from: (...items: Array<{ dispose: () => void }>) => ({
        dispose: () => {
          for (const item of items) item.dispose();
        }
      })
    },
    EventEmitter,
    languages: {
      createDiagnosticCollection: mocks.createDiagnosticCollection,
      registerCompletionItemProvider: mocks.registerCompletionItemProvider,
      registerSignatureHelpProvider: mocks.registerSignatureHelpProvider,
      registerDefinitionProvider: mocks.registerDefinitionProvider,
      registerRenameProvider: mocks.registerRenameProvider,
      registerReferenceProvider: mocks.registerReferenceProvider,
      registerCodeActionsProvider: mocks.registerCodeActionsProvider,
      get registerHoverProvider() { return mocks.registerHoverProvider; },
      registerFoldingRangeProvider: mocks.registerFoldingRangeProvider,
      registerDocumentSymbolProvider: mocks.registerDocumentSymbolProvider,
      registerColorProvider: mocks.registerColorProvider
    },
    Uri: {
      joinPath: trackMock(vi.fn((...parts: unknown[]) => parts.join("/"))),
      file: trackMock(vi.fn((fsPath: string) => testUri(`file://${fsPath}`, fsPath, "file"))),
      parse: trackMock(vi.fn((value: string) => testUri(
        value, value.replace(/^file:\/\//, ""), value.split(":", 1)[0] ?? ""
      )))
    },
    ViewColumn: { Beside: 2 },
    ExtensionMode: { Production: 1, Development: 2, Test: 3 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    FileSystemError: class extends Error {},
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 },
    DocumentSymbol: class {
      children: unknown[] = [];
      constructor(
        readonly name: string, readonly detail: string, readonly kind: number,
        readonly range: unknown, readonly selectionRange: unknown
      ) {}
    },
    SymbolKind: {
      Module: 1,
      Object: 2,
      Namespace: 3,
      Constant: 4,
      Variable: 5,
      Enum: 6,
      Struct: 7,
      Property: 8,
      Field: 9,
      String: 10,
      File: 11
    },
    CompletionItemKind: {
      Keyword: 1,
      Function: 2,
      Property: 3,
      Variable: 4,
      Reference: 5,
      Module: 6,
      Value: 7,
      Operator: 8
    },
    CodeAction: class {
      constructor(readonly title: string, readonly kind: string) {}
    },
    ProgressLocation: { Notification: 15 },
    EndOfLine: { LF: 1, CRLF: 2 },
    CodeActionTriggerKind: { Invoke: 1, Automatic: 2 },
    CodeActionKind: {
      QuickFix: "quickfix",
      RefactorExtract: "refactor.extract",
      RefactorInline: "refactor.inline",
      RefactorMove: "refactor.move",
      RefactorRewrite: "refactor.rewrite"
    },
    FoldingRangeKind: { Comment: "comment" },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    TextDocumentChangeReason: { Undo: 1, Redo: 2 },
    TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2 },
    TabInputText: mocks.TabInputText,
    TabInputWebview: mocks.TabInputWebview,
    TabInputCustom: mocks.TabInputCustom,
    Position,
    Range,
    MarkdownString: class {
      constructor(public readonly value: string) {}
    },
    Hover: class {
      constructor(public readonly contents: unknown, public readonly range: unknown) {}
    },
    WorkspaceEdit,
    Selection,
    TextEditorRevealType: { InCenterIfOutsideViewport: 1 },
    Diagnostic,
    Location,
    DiagnosticRelatedInformation,
    CompletionItem,
    CompletionList,
    ParameterInformation, SignatureInformation, SignatureHelp,
    ColorPresentation,
    TextEdit,
    SnippetString,
    FoldingRange
  };
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}, { virtual: true });

vi.mock("./runtimeEvaluationService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./runtimeEvaluationService")>();
  return {
    ...actual,
    createNuiRuntimeEvaluationService: (...args: Parameters<typeof actual.createNuiRuntimeEvaluationService>) => {
      const runtime = actual.createNuiRuntimeEvaluationService(...args);
      if (mocks.sourceActivityTest) mocks.sourceActivityTest.observeRuntime(runtime, new Error().stack ?? "");
      return runtime;
    }
  };
});

vi.mock("./rustEvaluationProcess", () => ({
  RustEvaluationProcess: function() {
    if(mocks.actualNativeRustProcess)return mocks.actualNativeRustProcess;
    return new class {
    readonly request = trackMock(vi.fn(async (input: EvaluateDocumentInput) => mocks.evaluateRust?.(input) ?? { input }));
    readonly exportOutput = trackMock(vi.fn(async () => ({ exported: true })));
    readonly dispose = trackMock(vi.fn());

    constructor() {
      mocks.rustProcesses.push(this);
    }
    }();
  }
}));

vi.mock("./multiDocumentHost", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./multiDocumentHost")>();
  return {
    ...actual,
    activeVscodeMultiDocumentHost: () => mocks.multiDocumentHost ?? actual.activeVscodeMultiDocumentHost(),
    canonicalVscodeDocumentId: (uri: vscode.Uri) => mocks.useRealCanonicalUris
      ? actual.canonicalVscodeDocumentId(uri)
      : uri.toString()
  };
});

vi.mock("./documentSymbolProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./documentSymbolProvider")>();
  return {
    ...actual,
    createNuiDocumentSymbolProvider: (
      languageAnalysisSessionFor: Parameters<typeof actual.createNuiDocumentSymbolProvider>[0]
    ) => {
      mocks.outlineAnalysisSessionHost({ languageAnalysisSessionFor });
      return actual.createNuiDocumentSymbolProvider(languageAnalysisSessionFor);
    }
  };
});

vi.mock("./extractModuleCommandFeature", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./extractModuleCommandFeature")>();
  return {
    ...actual,
    registerVscodeExtractModuleCommandFeature: (
      host: Parameters<typeof actual.registerVscodeExtractModuleCommandFeature>[0]
    ) => {
      extractModuleHosts.hosts.push({
        activeCanvasEndpoint: host.activeCanvasEndpoint,
        navigateCanvasToSourceOffset: host.navigateCanvasToSourceOffset
      });
      return actual.registerVscodeExtractModuleCommandFeature(host);
    }
  };
});





// Unlike vi.fn(initialImplementation), reset drops this fixture's implementation
// rather than restoring a closure over a retired editor or diagnostics map.
const fixtureMock = <Args extends unknown[], Result>(implementation: (...args: Args) => Result) =>
  trackMock(vi.fn<(...args: Args) => Result>().mockImplementation(implementation));

const disposable = () => ({ dispose: trackMock(vi.fn()) });
const fixtureEventRegistration = <Args extends unknown[]>(
  listeners: Array<(...args: Args) => void> | Set<(...args: Args) => void>, listener: (...args: Args) => void
) => {
  const registration = subscribeFixtureEvent(listeners, listener);
  return { dispose: trackMock(vi.fn(() => registration.dispose())) };
};

const documentFor = (
  fileName = "/tmp/pattern.nui",
  uri = `file://${fileName}`,
  initialSource = "nui 1\n"
): TestDocument => {
  let sourceText = initialSource;
  const lineStartsFor = (): number[] => {
    const starts = [0];
    for (let index = 0; index < sourceText.length; index += 1) {
      if (sourceText[index] === "\n") starts.push(index + 1);
    }
    return starts;
  };
  const lineBoundsFor = (line: number): { line: number; start: number; end: number } => {
    const starts = lineStartsFor();
    const boundedLine = Math.min(Math.max(line, 0), starts.length - 1);
    const start = starts[boundedLine]!;
    let end = boundedLine + 1 < starts.length ? starts[boundedLine + 1]! : sourceText.length;
    if (end > start && sourceText[end - 1] === "\n") end -= 1;
    if (end > start && sourceText[end - 1] === "\r") end -= 1;
    return { line: boundedLine, start, end };
  };
  const document: TestDocument = {
    fileName,
    version: 1,
    get lineCount() { return lineStartsFor().length; },
    uri: testUri(uri, fileName, uri.startsWith("file:") ? "file" : "untitled"),
    isDirty: false,
    getText: () => {
      document.onGetText?.();
      return sourceText;
    },
    offsetAt: (position) => {
      const bounds = lineBoundsFor(position.line);
      const character = Math.min(Math.max(position.character, 0), bounds.end - bounds.start);
      return bounds.start + character;
    },
    positionAt: (offset) => {
      const starts = lineStartsFor();
      const clampedOffset = Math.min(Math.max(offset, 0), sourceText.length);
      let line = 0;
      while (line + 1 < starts.length && starts[line + 1]! <= clampedOffset) line += 1;
      return { line, character: clampedOffset - starts[line]! };
    },
    lineAt: (line) => {
      const bounds = lineBoundsFor(line);
      return {
        text: sourceText.slice(bounds.start, bounds.end),
        range: {
          start: { line: bounds.line, character: 0 },
          end: { line: bounds.line, character: bounds.end - bounds.start }
        }
      };
    },
    setSourceText: (nextText) => { sourceText = nextText; }
  };
  return document;
};

const issue1654ImageDefinition = [
  "image Ref = image(",
  '  source: "./reference.png",',
  "  origin: (0, 0),",
  "  naturalWidthPx: 600,",
  "  naturalHeightPx: 400,",
  "  sourceDpi: 150,",
  "  targetPixelsPerMm: 5.905511811,",
  "  scale: 1,",
  ")"
].join("\n");
const issue1654ProbeSource = [
  "nui 1",
  "export module Probe(x: number) {",
  "  point marker = coordinate(x: x, y: 0)",
  "}"
].join("\n");
const issue1654CaseCSource = [
  "nui 1",
  'import "./probe.nui" as probe',
  issue1654ImageDefinition,
  "instance N = probe::Probe(x: 20)"
].join("\n");
const issue1654CaseC2Source = issue1654CaseCSource.replace(
  "instance N = probe::Probe(x: 20)",
  "// instance N = probe::Probe(x: 20)"
);

const issue1654GraphSnapshotFor = async (
  document: TestDocument,
  sourceText = document.getText(),
  documentVersion = document.version,
  graphRevision = 41,
  dependencySource = issue1654ProbeSource,
  authored?: true
) => {
  const root: RootCurrentSourceSnapshot = {
    kind: "root-current",
    documentId: documentIdFromHost(document.uri.toString()),
    normalizedSource: sourceText,
    sourceRevision: documentVersion
  };
  const dependency: DependencySavedSourceSnapshot = {
    kind: "dependency-saved",
    documentId: documentIdFromHost("file:///tmp/probe.nui"),
    savedSourceFingerprint: savedSourceFingerprintFromHost(`saved:${dependencySource}`),
    normalizedSource: dependencySource
  };
  const graph = await buildMultiDocumentImportGraph({
    root,
    loader: {
      loadSavedDependency: async (importerDocumentId, importPath) =>
        importerDocumentId === root.documentId && importPath === "./probe.nui"
          ? { status: "loaded", snapshot: dependency }
          : { status: "failed", reason: "missing" }
    },
    declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: authored
  });
  const analysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: authored });
  const moduleRuntimeContext = createModuleRuntimeContext(graph, analysis);
  const rootNode = graph.nodes.get(root.documentId);
  if (!rootNode) throw new Error("missing #1654 imported graph root");
  const compiled = compileDslDocument(sourceText, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision: root.sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext,
    stagedRootScalarReferenceRoles: authored
  });
  if (!graph.valid || !analysis.valid || !moduleRuntimeContext.valid || compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw new Error(`invalid #1654 imported Module graph snapshot: ${JSON.stringify({ graph: graph.diagnostics, analysis: analysis.diagnostics, compiled: compiled.diagnostics })}`);
  }
  return {
    documentVersion,
    sourceDocumentUri: document.uri.toString(),
    rootDocumentId: String(root.documentId),
    graphRevision,
    sourceRevision: root.sourceRevision,
    sourceText,
    compiled
  };
};

const imageGraphDiagnosticsFor = (snapshot: Awaited<ReturnType<typeof issue1654GraphSnapshotFor>>) => ({
  status: "current" as const,
  owner: "multi-document" as const,
  documentVersion: snapshot.documentVersion,
  rootGeneration: snapshot.documentVersion,
  snapshot: {
    documentVersion: snapshot.documentVersion,
    rootGeneration: snapshot.documentVersion,
    graphRevision: snapshot.graphRevision,
    graph: snapshot.compiled.moduleRuntimeContext!.graph,
    compiled: snapshot.compiled,
    diagnostics: []
  }
});

const h3Source = [
  "nui 1",
  "point Left = coordinate(x: -50, y: 0)",
  "point Right = coordinate(x: 50, y: 0)",
  "line Guide = segment(start: Left, end: Right)"
].join("\n");

const editorFor = (document = documentFor()): TestEditor => {
  const editBuilder = { replace: trackMock(vi.fn<(range: vscode.Range, value: string) => void>()), insert: trackMock(vi.fn()) };
  let explicitSelections: MockSelection[] | undefined;
  const editor = {
    document,
    selection: {
      anchor: { line: 1, character: 0 },
      active: { line: 1, character: 0 },
      start: { line: 1, character: 0 },
      end: { line: 1, character: 0 }
    },
    get selections(): MockSelection[] { return explicitSelections ?? [this.selection]; },
    set selections(value:MockSelection[]) { explicitSelections=value; },
    editBuilder,
    revealRange: trackMock(vi.fn()),
    edit: fixtureMock(async (callback: (builder: typeof editBuilder) => void) => {
      callback(editBuilder);
      return true;
    })
  } as TestEditor;
  return editor;
};

const contextFor = () => ({
  extensionUri: "extension",
  extensionPath: "/tmp/extension",
  subscriptions: [] as Array<{ dispose: () => void }>,
  globalState: {
    get: (key: string) => mocks.globalStateValues[key],
    update: async (key: string, value: unknown) => {
      mocks.globalStateUpdates.push({ key, value });
      mocks.globalStateValues[key] = value;
    }
  }
});

const panelFor = (): TestPanel => {
  const panel = {
    title: "",
    active: true,
    visible: true,
    webview: {
      cspSource: "csp",
      html: "",
      options: { enableScripts: true },
      asWebviewUri: (uri: unknown) => uri,
      postMessage: trackMock(vi.fn()),
      onDidReceiveMessage: trackMock(vi.fn())
    },
    reveal: trackMock(vi.fn()),
    dispose: trackMock(vi.fn()),
    onDidDispose: trackMock(vi.fn()),
    onDidChangeViewState: trackMock(vi.fn())
  } as TestPanel;
  panel.webview.onDidReceiveMessage.mockImplementation((handler: (message: unknown) => Promise<void>) => {
    (panel as TestPanel & { messageHandler: (message: unknown) => Promise<void> }).messageHandler = handler;
    return disposable();
  });
  panel.onDidDispose.mockImplementation((handler: () => void) => {
    (panel as TestPanel & { disposeHandler: () => void }).disposeHandler = handler;
    panel.dispose.mockImplementation(() => (panel as TestPanel & { disposeHandler: () => void }).disposeHandler?.());
    return disposable();
  });
  const viewStateListeners = new Set<() => void>();
  panel.onDidChangeViewState.mockImplementation((handler: () => void) => {
    viewStateListeners.add(handler);
    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler =
      () => { for (const listener of [...viewStateListeners]) listener(); };
    return { dispose: () => viewStateListeners.delete(handler) };
  });
  mocks.panels.push(panel);
  return panel;
};

// VS Code marks its presentation disposed before invoking onDidDispose.
const enforceNativePanelLifetime = (panel: TestPanel) => {
  let disposed = false;
  const accessedAfterDisposal = trackMock(vi.fn());
  const access = (member: string) => {
    if (!disposed) return;
    accessedAfterDisposal(member);
    throw new Error(`Webview is disposed: ${member}`);
  };
  for (const member of ["active", "visible", "title", "webview", "reveal"] as const) {
    let value = panel[member];
    Object.defineProperty(panel, member, {
      configurable: true,
      get: () => { access(member); return value; },
      set: (next: typeof value) => { access(member); value = next; }
    });
  }
  panel.webview.postMessage.mockImplementation(() => { access("postMessage"); return Promise.resolve(true); });
  const lateDispose = panel.onDidDispose.mock.calls[0]?.[0] as (() => void) | undefined;
  if (!lateDispose) throw new Error("Canvas did not register onDidDispose");
  panel.dispose.mockImplementation(() => {
    if (disposed) return;
    disposed = true;
    lateDispose();
  });
  return { access: accessedAfterDisposal, lateDispose };
};

// Copy now presents canonical identity as a static group heading. Resolve the
// exact visible row within that group; clipboard assertions stay canonical.
const findCopyReferenceLeaf = async (popup: HTMLElement, identity: string, label: "start" | "Body") => {
  const group = await within(popup).findByRole("group", { name: identity });
  const leaf = await within(group).findByRole("treeitem", { name: label });
  expect(leaf).not.toHaveAttribute("aria-expanded");
  return leaf;
};

const rawMessageHandlerFor = (panel: TestPanel) =>
  (panel as TestPanel & { messageHandler: (message: unknown) => Promise<void> }).messageHandler;

const syntheticExportProposalIds = new WeakMap<TestPanel, number>();

const messageHandlerFor = (panel: TestPanel) => async (message: unknown): Promise<void> => {
  const raw = rawMessageHandlerFor(panel);
  const record = typeof message === "object" && message !== null ? message as Record<string, unknown> : {};
  if (record.type === "webviewReady") {
    const incarnationId = typeof record.incarnationId === "string"
      ? record.incarnationId
      : panel.incarnationId ?? `test-webview-${mocks.panels.indexOf(panel) + 1}`;
    panel.incarnationId = incarnationId;
    await raw({ ...record, incarnationId });
    const challenge = [...panel.webview.postMessage.mock.calls]
      .map(([posted]) => posted as { type?: string; challengeId?: string })
      .reverse()
      .find((posted) => posted.type === "surfaceFeedbackIncarnationChallenge");
    if (challenge?.challengeId) {
      await raw({ type: "surfaceFeedbackIncarnationAcknowledgement", challengeId: challenge.challengeId, incarnationId });
    }
    return;
  }
  if (record.type === "surfaceFeedbackIncarnationAcknowledgement" && typeof record.incarnationId === "string") {
    panel.incarnationId = record.incarnationId;
  }
  const requiresIncarnation = new Set([
    "surfaceDiagnosticsPublication", "surfaceOperationFailure", "surfaceCompilerFailure", "canvasFrameDrawn",
    "webviewAuthoritativeDocumentReady", "outputPreviewExportAvailability"
  ]);
  const identified = requiresIncarnation.has(String(record.type)) && typeof record.incarnationId !== "string"
    ? { ...record, incarnationId: panel.incarnationId ?? `test-webview-${mocks.panels.indexOf(panel) + 1}` }
    : message;
  // The mock Output Preview renderer uses a test-chosen local revision. Keep
  // it independent of Host compiler revisions so this helper cannot mask a
  // source-revision-domain mismatch.
  const identifiedRecord = identified as Record<string, unknown>;
  const withOutputPreviewRevision = panel.viewType === "nuinuiCAD.outputPreview" &&
      record.type === "webviewAuthoritativeDocumentReady" &&
      !Number.isSafeInteger(identifiedRecord.sourceRevision)
    ? { ...identifiedRecord, sourceRevision: 1 }
    : identified;
  // Synthetic Host-only cases don't mount a renderer. Real bridge messages
  // already carry their native identities and are passed through unchanged.
  const syntheticProposal = record.type === "outputPreviewExportAvailability" && record.proposalId === undefined;
  const syntheticRequest = record.type === "outputPreviewExportRequest" && record.incarnationId === undefined;
  if (syntheticProposal) {
    const proposalId = (syntheticExportProposalIds.get(panel) ?? 0) + 1;
    syntheticExportProposalIds.set(panel, proposalId);
    // Host-only protocol fixtures use deterministic reference evaluation;
    // mounted Webviews pass their real Rust evaluation through unchanged.
    mocks.evaluateRust ??= async input => evaluationResultToPayload(evaluateElementsReference(input.elements));
    await raw({ ...(withOutputPreviewRevision as object), proposalId });
    await waitFor(() => {
      const state = panel.webview.postMessage.mock.calls.map(([posted]) => posted as ExtensionToVscodeMessage)
        .filter(posted => posted.type === "outputPreviewExportState").at(-1);
      expect(state?.sourceValidity).not.toBe("pending");
    });
  } else if (syntheticRequest) {
    const state = panel.webview.postMessage.mock.calls.map(([posted]) => posted as ExtensionToVscodeMessage)
      .filter(posted => posted.type === "outputPreviewExportState").at(-1);
    await raw({ ...record, incarnationId: panel.incarnationId, exportStateSequence: state?.sequence });
  } else {
    await raw(withOutputPreviewRevision);
  }
};

const confirmRawCanvasIncarnation = async (
  panel: TestPanel,
  handler: (message: unknown) => Promise<void>
): Promise<string> => {
  const incarnationId = panel.incarnationId ?? `raw-webview-${mocks.panels.indexOf(panel) + 1}`;
  panel.incarnationId = incarnationId;
  await handler({ type: "webviewReady", incarnationId });
  const challenge = [...panel.webview.postMessage.mock.calls]
    .map(([posted]) => posted as { type?: string; challengeId?: string })
    .reverse()
    .find((posted) => posted.type === "surfaceFeedbackIncarnationChallenge");
  if (!challenge?.challengeId) throw new Error("Expected Host incarnation challenge");
  await handler({ type: "surfaceFeedbackIncarnationAcknowledgement", challengeId: challenge.challengeId, incarnationId });
  return incarnationId;
};

const emitPanelViewState = (panel: TestPanel): void =>
  (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();

const commandHandlerFor = (command: string): ((...args: unknown[]) => unknown) | undefined => {
  const handler = mocks.commandHandlers.get(command);
  return handler;
};

type CoordinatePointCreationStartMessage = { requestId: number; documentVersion: number };

const coordinatePointCreationStartFor = async (panel: TestPanel): Promise<CoordinatePointCreationStartMessage> => {
  await commandHandlerFor("nuinuiCAD.createFreePointAtPointer")?.();
  const start = panel.webview.postMessage.mock.calls
    .map(([message]) => message)
    .filter((message) => message?.type === "canvasCoordinatePointCreationStart")
    .at(-1) as CoordinatePointCreationStartMessage | undefined;
  if (!start) throw new Error("missing Host coordinate-point creation start request");
  return start;
};

const acceptCoordinatePointCreationStart = async (
  panel: TestPanel,
  start: CoordinatePointCreationStartMessage
): Promise<void> => {
  const handler = messageHandlerFor(panel);
  await handler({
    type: "canvasCoordinatePointCreationState",
    active: true,
    modeRunId: start.requestId,
    documentVersion: start.documentVersion
  });
  await handler({
    type: "canvasCoordinatePointCreationStartResult",
    requestId: start.requestId,
    documentVersion: start.documentVersion,
    status: "started"
  });
};

const finishCoordinatePointCreationRun = async (
  panel: TestPanel,
  modeRunId: number,
  documentVersion: number
): Promise<void> => messageHandlerFor(panel)({
  type: "canvasCoordinatePointCreationState",
  active: false,
  modeRunId,
  documentVersion
});

const coordinatePointCreationClick = async (
  panel: TestPanel,
  documentVersion: number,
  pointer: { x: number; y: number }
): Promise<number> => {
  const handler = messageHandlerFor(panel);
  const start = await coordinatePointCreationStartFor(panel);
  await acceptCoordinatePointCreationStart(panel, start);
  await handler({ type: "canvasCoordinatePointCreationClick", modeRunId: start.requestId, documentVersion, pointer });
  return start.requestId;
};

const coordinatePointCreationClickOnly = async (
  panel: TestPanel,
  documentVersion: number,
  pointer: { x: number; y: number },
  modeRunId: number
): Promise<void> => {
  await messageHandlerFor(panel)({ type: "canvasCoordinatePointCreationClick", modeRunId, documentVersion, pointer });
};

const extractModuleHostFor = () => {
  const host = extractModuleHosts.hosts.at(-1);
  if (!host) throw new Error("missing Extract Module host");
  return host;
};

/** Wait for the registered Host's actual exact-version diagnostics
 * publication, not a timer around an asynchronous graph query. */
const waitForRegisteredSourceDiagnostics=(
  host:VscodeMultiDocumentHost,doc:TestDocument,expected=doc.getText()
)=>{
  const native=doc as unknown as vscode.TextDocument,version=doc.version,uri=native.uri.toString();
  return new Promise<Extract<VscodeMultiDocumentDiagnosticsState,{status:"current"}>>((resolve,reject)=>{
    let settled=false;
    const finish=()=>{settled=true;releaseFinish();subscription.dispose();};
    const fail=(message:string)=>{if(!settled){finish();reject(Error(message));}};
    const observe=()=>{
      if(settled)return;
      if(doc.version!==version||doc.getText()!==expected||native.uri.toString()!==uri){
        fail("Source changed before exact graph publication");return;
      }
      const current=host.diagnosticsStateFor(native);
      if(current.documentVersion!==version)return;
      if(current.status==="unavailable"){fail("Exact Source graph unavailable");return;}
      if(current.status!=="current")return;
      if(current.owner==="multi-document"&&current.snapshot.graph.rootSource.normalizedSource!==expected.replace(/\r\n/g,"\n")){
        fail("Current graph did not own exact Source");return;
      }
      finish();resolve(current);
    };
    const subscription=host.onDiagnosticsChanged(changed=>{if(changed===uri)observe();});
    const releaseFinish=registerReleasingTestCleanup(()=>fail("Test ended before exact Source graph publication"));
    observe();
  });
};

// A fixture may reactivate the extension more than once within one test.
// Retire only the old activation, not other live fixtures or global arrays.
const retireFixtureContext = (context: { subscriptions: Array<{ dispose: () => void }> }): void => {
  const index = mocks.contexts.indexOf(context);
  if (index !== -1) mocks.contexts.splice(index, 1);
  const errors: unknown[] = [];
  for (const subscription of context.subscriptions.splice(0)) {
    try { subscription.dispose(); } catch (error) { errors.push(error); }
  }
  if (errors.length) throw new AggregateError(errors, "Registered fixture context retirement failed");
};

const setup = (
  benchmark = false,
  activeEditor: TestEditor | null = editorFor(),
  openDocuments?: TestDocument[],
  webviewEditableFocusContext?: WebviewEditableFocusContext,
  startHost?: () => void,
  activateEntry = activate
) => {
  if (benchmark) process.env.NUINUICAD_VSCODE_BENCHMARK_CONFIG = JSON.stringify({ runId: "run-1", resultPath: "/tmp/result.json" });
  else delete process.env.NUINUICAD_VSCODE_BENCHMARK_CONFIG;
  mocks.activeTextEditor = activeEditor;
  mocks.visibleTextEditors = activeEditor ? [activeEditor] : [];
  mocks.textDocuments = openDocuments ?? (activeEditor ? [activeEditor.document] : []);
  mocks.activeTabInput = activeEditor ? new mocks.TabInputText(activeEditor.document.uri) : null;
  // Existing PDF export cases explicitly choose the unchanged standard
  // path in the new required native choice. Other commands retain their
  // existing undefined default or their per-test picker implementation.
  if(!mocks.showQuickPick.getMockImplementation())mocks.showQuickPick.mockImplementation(async (items,options) =>
    options?.title==="PDF print calibration" || options?.title==="PDF印刷補正"
      ? (await items).find((item:{calibrationAction?:string})=>item.calibrationAction==="standard") : undefined);
  const context = contextFor();
  mocks.contexts.push(context);
  mocks.registerCommand.mockImplementation((name: string, handler: (...args: unknown[]) => unknown) => {
    mocks.commandHandlers.set(name, handler);
    return disposable();
  });
  mocks.registerCustomEditorProvider.mockImplementation((viewType,provider)=>{
    mocks.activeCustomEditorProviders.set(viewType,provider);
    return {dispose:trackMock(vi.fn(()=>{
      if(mocks.activeCustomEditorProviders.get(viewType)===provider)mocks.activeCustomEditorProviders.delete(viewType);
    }))};
  });
  mocks.createCustomEditorPanel.mockImplementation((document:TestDocument)=>{
    const panel=panelFor();panel.viewType="nuinuiCAD.canvas";panel.documentUri=document.uri;panel.viewColumn=2;return panel;
  });
  mocks.createWebviewPanel.mockImplementation((viewType: string) => {
    const panel = panelFor();
    panel.viewType = viewType;
    return panel;
  });
  mocks.createOutputChannel.mockImplementation(() => ({
    clear: trackMock(vi.fn()),
    appendLine: trackMock(vi.fn()),
    show: trackMock(vi.fn()),
    dispose: trackMock(vi.fn())
  }));
  mocks.onDidChangeActiveTextEditor.mockImplementation((listener: (editor?: TestEditor) => void) => {
    return fixtureEventRegistration(mocks.activeEditorListeners, listener);
  });
  mocks.onDidChangeTextEditorSelection.mockImplementation(
    (listener: (event: { textEditor: TestEditor; kind?: number; selections?: TestEditor["selections"] }) => void) => {
      return fixtureEventRegistration(mocks.selectionChangeListeners, listener);
    }
  );
  mocks.onDidChangeActiveColorTheme.mockImplementation((listener: () => void) => {
    return fixtureEventRegistration(mocks.activeColorThemeListeners, listener);
  });
  mocks.createDiagnosticCollection.mockImplementation((name: string) => {
    const entries = new Map<string, readonly unknown[]>();
    const collection: TestDiagnosticCollection = {
      name,
      entries,
      set: fixtureMock((uri: { toString: () => string }, diagnostics: readonly unknown[]) => entries.set(uri.toString(), diagnostics)),
      delete: fixtureMock((uri: { toString: () => string }) => entries.delete(uri.toString())),
      clear: fixtureMock(() => entries.clear()),
      dispose: trackMock(vi.fn())
    };
    mocks.diagnosticCollections.push(collection);
    return collection;
  });
  mocks.createStatusBarItem.mockImplementation(() => {
    const item: TestStatusBarItem = {
      text: "",
      tooltip: undefined,
      visible: false,
      show: fixtureMock(() => { item.visible = true; }),
      hide: fixtureMock(() => { item.visible = false; }),
      dispose: trackMock(vi.fn())
    };
    mocks.statusBarItems.push(item);
    return item;
  });
  mocks.registerTextDocumentContentProvider.mockImplementation((scheme: string, provider: { provideTextDocumentContent: (uri: { scheme: string; fsPath: string; toString: () => string }) => string | undefined }) => {
    mocks.textDocumentContentProviders.push({ scheme, provider });
    return disposable();
  });
  mocks.registerCompletionItemProvider.mockImplementation((selector: unknown, provider: unknown, ...triggerCharacters: string[]) => {
    const registration = disposable();
    mocks.completionRegistrations.push({ selector, provider, triggerCharacters, disposable: registration });
    return registration;
  });
  mocks.registerSignatureHelpProvider.mockImplementation((selector: unknown, provider: unknown, ...triggerCharacters: string[]) => {
    const registration = disposable();
    mocks.signatureHelpRegistrations.push({ selector, provider, triggerCharacters, disposable: registration });
    return registration;
  });
  mocks.registerDefinitionProvider.mockImplementation((selector: unknown, provider: unknown) => {
    const registration = disposable();
    mocks.definitionRegistrations.push({ selector, provider, disposable: registration });
    return registration;
  });
  mocks.registerRenameProvider.mockImplementation((selector: unknown, provider: unknown) => {
    const registration = disposable();
    mocks.renameRegistrations.push({ selector, provider, disposable: registration });
    return registration;
  });
  mocks.registerReferenceProvider.mockImplementation((selector: unknown, provider: unknown) => {
    const registration = disposable();
    mocks.referenceRegistrations.push({ selector, provider, disposable: registration });
    return registration;
  });
  mocks.registerCodeActionsProvider.mockImplementation((
    selector: unknown,
    provider: unknown,
    options: { providedCodeActionKinds: unknown[] }
  ) => {
    const registration = disposable();
    mocks.codeActionRegistrations.push({
      selector,
      provider,
      providedCodeActionKinds: options.providedCodeActionKinds,
      disposable: registration
    });
    return registration;
  });
  mocks.registerFoldingRangeProvider.mockImplementation((selector: unknown, provider: unknown) => {
    const registration = disposable();
    mocks.foldingRegistrations.push({ selector, provider, disposable: registration });
    return registration;
  });
  mocks.registerDocumentSymbolProvider.mockImplementation((selector: unknown, provider: unknown) => {
    const registration = disposable();
    mocks.documentSymbolRegistrations.push({ selector, provider, disposable: registration });
    return registration;
  });
  mocks.registerColorProvider.mockImplementation((selector: unknown, provider: unknown) => {
    const registration = disposable();
    mocks.colorRegistrations.push({ selector, provider, disposable: registration });
    return registration;
  });
  mocks.onDidOpenTextDocument.mockImplementation((listener: (document: TestDocument) => void) => {
    return fixtureEventRegistration(mocks.documentOpenListeners, listener);
  });
  mocks.onDidChangeTextDocument.mockImplementation((listener: (event: TestDocumentChangeEvent) => void) => {
    return fixtureEventRegistration(mocks.documentChangeListeners, listener);
  });
  mocks.onDidCloseTextDocument.mockImplementation((listener: (document: TestDocument) => void) => {
    return fixtureEventRegistration(mocks.documentCloseListeners, listener);
  });
  if (mocks.multiDocumentHost) {
    mocks.multiDocumentHost.onDiagnosticsChanged.mockImplementation((listener: (documentUri: string) => void) => {
      return fixtureEventRegistration(mocks.multiDocumentDiagnosticsListeners, listener);
    });
  }
  mocks.getConfiguration.mockImplementation((section?: string, scope?: unknown) => {
    mocks.configurationScopes.push({ section, scope });
    return {
      get: <T>(key: string, defaultValue?: T) => {
        const fullKey = section ? `${section}.${key}` : key;
        if (fullKey === "files.readonlyInclude") return mocks.nativeCanvasReadonlyInclude as T;
        if (fullKey === "files.readonlyExclude") return mocks.nativeCanvasReadonlyExclude as T;
        if (fullKey === CANVAS_GRID_ENABLED_SETTING) return mocks.canvasGridSettings.enabled as T;
        if (fullKey === CANVAS_GRID_SPACING_SETTING) return mocks.canvasGridSettings.spacingMm as T;
        if (fullKey === CANVAS_GRID_MAJOR_EVERY_SETTING) return mocks.canvasGridSettings.majorEvery as T;
        if (fullKey === CANVAS_GRID_SNAP_ENABLED_SETTING) return mocks.canvasGridSettings.snapEnabled as T;
        return defaultValue as T;
      },
      inspect: (key: string) => [
        CANVAS_GRID_ENABLED_SETTING,
        CANVAS_GRID_SPACING_SETTING,
        CANVAS_GRID_MAJOR_EVERY_SETTING,
        CANVAS_GRID_SNAP_ENABLED_SETTING
      ].includes(key as typeof CANVAS_GRID_ENABLED_SETTING)
        ? { ...mocks.canvasGridConfigurationInspection }
        : undefined,
      update: (key: string, value: unknown, target: unknown) => {
        mocks.configurationUpdates.push({ section: key, value, target });
        if (key === CANVAS_GRID_ENABLED_SETTING) mocks.canvasGridSettings.enabled = value;
        if (key === CANVAS_GRID_SPACING_SETTING) mocks.canvasGridSettings.spacingMm = value;
        if (key === CANVAS_GRID_MAJOR_EVERY_SETTING) mocks.canvasGridSettings.majorEvery = value;
        if (key === CANVAS_GRID_SNAP_ENABLED_SETTING) mocks.canvasGridSettings.snapEnabled = value;
        if ([
          CANVAS_GRID_ENABLED_SETTING,
          CANVAS_GRID_SPACING_SETTING,
          CANVAS_GRID_MAJOR_EVERY_SETTING,
          CANVAS_GRID_SNAP_ENABLED_SETTING
        ].includes(key as typeof CANVAS_GRID_ENABLED_SETTING)) {
          if (target === 1) mocks.canvasGridConfigurationInspection.globalValue = value;
          if (target === 2) mocks.canvasGridConfigurationInspection.workspaceValue = value;
        }
        return Promise.resolve();
      }
    };
  });
  mocks.onDidChangeConfiguration.mockImplementation((listener: (event: { affectsConfiguration: (section: string) => boolean }) => void) => {
    return fixtureEventRegistration(mocks.configurationChangeListeners, listener);
  });
  try {
    startHost?.();
    activateEntry(context as unknown as Parameters<typeof activate>[0], webviewEditableFocusContext);
    return context;
  } catch (error) {
    try { retireFixtureContext(context); }
    catch (cleanupError) { throw new AggregateError([error, cleanupError], "Registered fixture setup and retirement failed", { cause: cleanupError }); }
    throw error;
  }
};

const emitDocumentChange = (
  document: TestDocument,
  reason?: number,
  contentChanges: readonly unknown[] = [{}]
): void => {
  dispatchFixtureEvent(mocks.documentChangeListeners, { document, reason, contentChanges });
};

const emitDocumentOpen = (document: TestDocument): void => {
  dispatchFixtureEvent(mocks.documentOpenListeners, document);
};

const emitDocumentClose = (document: TestDocument): void => {
  dispatchFixtureEvent(mocks.documentCloseListeners, document);
};

const emitActiveEditorChange = (editor?: TestEditor): void => {
  dispatchFixtureEvent(mocks.activeEditorListeners, editor);
};

const emitTabsChange = (): void => {
  dispatchFixtureEvent(mocks.tabListeners);
};

const emitTabGroupsChange = (event?: vscode.TabGroupChangeEvent): void => {
  dispatchFixtureEvent(mocks.tabGroupListeners, event);
};

const canvasTabInputFor = (document?: TestDocument) => new mocks.TabInputCustom(
  document?.uri ?? mocks.panels.findLast(panel=>panel.viewType==="nuinuiCAD.canvas")?.documentUri ?? mocks.activeTextEditor?.document.uri,
  "nuinuiCAD.canvas"
);

const openPanelFor = (editor = mocks.activeTextEditor!): TestPanel => {
  mocks.activeTextEditor = editor;
  mocks.visibleTextEditors = [editor];
  if (!mocks.textDocuments.includes(editor.document)) mocks.textDocuments = [...mocks.textDocuments, editor.document];
  mocks.activeTabInput = new mocks.TabInputText(editor.document.uri);
  commandHandlerFor("nuinuiCAD.openCanvas")?.();
  mocks.activeTabInput = canvasTabInputFor(editor.document);
  return mocks.panels.at(-1)!;
};

const openOutputPreviewPanelFor = (editor = mocks.activeTextEditor!): TestPanel => {
  mocks.activeTextEditor = editor;
  mocks.visibleTextEditors = [editor];
  if (!mocks.textDocuments.includes(editor.document)) mocks.textDocuments = [...mocks.textDocuments, editor.document];
  mocks.activeTabInput = new mocks.TabInputText(editor.document.uri);
  commandHandlerFor("nuinuiCAD.openOutputPreview")?.();
  mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.outputPreview");
  return mocks.panels.at(-1)!;
};

const runtimeDiagnosticFor = (
  code = "runtime-test",
  options: { exactSpan?: boolean } = {}
) => ({
  severity: "error" as const,
  line: 2,
  column: 7,
  code,
  message: `runtime ${code}`,
  exactSpanOnly: true as const,
  ...(options.exactSpan === false ? {} : {
    physicalSpan: {
      segments: [{ from: 12, to: 13 }],
      sourceRevision: 1
    }
  }),
  origin: "runtime" as const,
  bindingId: `binding:${code}`,
  navigationTarget: { kind: "binding" as const, bindingId: `binding:${code}` }
});

const canvasObservationSnapshotFor = (
  documentVersion: number
): VscodeCanvasObservationSnapshot => ({
  documentVersion,
  selectedElementIds: ["point-a"],
  canvasCanSelectInstance: false,
  selectionSubject: { kind: "elements" },
  compiledDocumentRevision: 8,
  previewActive: false,
  evaluationRevision: 8,
  evaluationRequestRevision: 13,
  evaluationStatus: "ready",
  evaluationSource: "rust",
  rustEligible: true,
  isStale: false,
  isCurrent: true,
  errorCount: 0,
  warningCount: 0,
  errorSummaries: [],
  warningSummaries: []
});

const publishCanvasObservation = (
  panel: TestPanel,
  snapshot: VscodeCanvasObservationSnapshot
): Promise<void> => messageHandlerFor(panel)({
  type: "canvasObservationPublication",
  snapshot
});

const publishSingleNativeDefinitionSelection = async (
  panel: TestPanel, document: TestDocument, runtimeElementId: string, generation = 1
): Promise<void> => {
  const handle = messageHandlerFor(panel);
  if (!panel.incarnationId) await handle({ type: "webviewReady" });
  await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
  await publishCanvasObservation(panel, {
    ...canvasObservationSnapshotFor(document.version), selectedElementIds: [runtimeElementId],
    nativeSelection: { generation, count: 1, containsGenerated: false }
  });
};

const publishCanvasTheme = (
  panel: TestPanel,
  documentVersion: number,
  themeOrBackground: typeof LEGACY_CANVAS_THEME | string = LEGACY_CANVAS_THEME,
  generation = 0
): Promise<void> => messageHandlerFor(panel)({
  type: "canvasThemePublication",
  documentVersion,
  generation,
  theme: typeof themeOrBackground === "string"
    ? { ...LEGACY_CANVAS_THEME, background: themeOrBackground }
    : themeOrBackground
});

const latestContextValueFor = (key: string): boolean | undefined => {
  const calls = mocks.executeCommand.mock.calls.filter(([command, candidate]) =>
    command === "setContext" && candidate === key
  );
  return calls.at(-1)?.[2] as boolean | undefined;
};

const canvasUpdateStatusItemFor = (): TestStatusBarItem =>
  mocks.statusBarItems[0]!;

const surfaceFeedbackVirtualUriFor = (
  documentUri: string,
  surface: "canvas" | "outputPreview" = "canvas"
): string => `nuinui-surface-feedback:/${surface === "canvas" ? "canvas" : "output-preview"}/document/${encodeURIComponent(documentUri)}`;

const surfaceFeedbackTextFor = (documentUri: string, surface?: "canvas" | "outputPreview"): string => {
  const provider = mocks.textDocumentContentProviders.find(({ scheme }) => scheme === "nuinui-surface-feedback")?.provider;
  if (!provider) throw new Error("surface feedback virtual document provider was not registered");
  const surfaces = surface ? [surface] : ["canvas", "outputPreview"] as const;
  const texts = surfaces.map((currentSurface) => provider.provideTextDocumentContent({
      scheme: "nuinui-surface-feedback",
      fsPath: "",
      toString: () => surfaceFeedbackVirtualUriFor(documentUri, currentSurface)
    }) ?? "")
    .filter((content) => content !== "No current surface diagnostics.");
  return texts.join("\n") || "No current surface diagnostics.";
};

const surfaceFeedbackCollectionFor = (): TestDiagnosticCollection =>
  mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD surface feedback")!;

const mountOutputPreviewProducerFor = (
  panel: TestPanel,
  deliver: (message: VscodeToExtensionMessage) => Promise<void> = messageHandlerFor(panel)
) => {
  const rendererMessages: VscodeToExtensionMessage[] = [];
  const bridgeErrors: unknown[] = [];
  const pending = new Set<Promise<void>>();
  const events: Array<{
    direction: "host" | "webview";
    message: ExtensionToVscodeMessage | VscodeToExtensionMessage;
  }> = [];
  panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
    events.push({ direction: "host", message });
    const data = JSON.parse(JSON.stringify(message));
    queueMicrotask(() => act(() => { window.dispatchEvent(new MessageEvent("message", { data })); }));
    return Promise.resolve(true);
  });
  const api: VscodeWebviewApi = {
    postMessage: (message) => {
      rendererMessages.push(message);
      events.push({ direction: "webview", message });
      const request = deliver(message).catch((error) => { bridgeErrors.push(error); });
      pending.add(request);
      void request.then(() => pending.delete(request));
    }
  };
  useCadDocumentStore.setState(initialCadDocumentState());
  const mounted = render(createElement(OutputPreviewApp, { api }));
  return { mounted, rendererMessages, bridgeErrors, pending, events };
};

const elementIdFor = (document: TestDocument, name: string): string => {
  const registrationHost = mocks.outlineAnalysisSessionHost.mock.calls[0]?.[0] as {
    languageAnalysisSessionFor?: (document: TestDocument) => {
      getSource: () => string;
      getSourceRevision: () => number;
      runtimeEvaluationSnapshot: () =>
        { compiled: { document: { elements: Array<{ name?: string; id: string }> } } } | undefined;
    };
  } | undefined;
  const session = registrationHost?.languageAnalysisSessionFor?.(document);
  if (!session) throw new Error("missing language analysis session");
  const semantic = session.runtimeEvaluationSnapshot();
  const element = semantic?.compiled.document.elements.find((candidate) => candidate.name === name);
  if (!element) throw new Error(`missing compiled element ${name}`);
  return element.id;
};

afterEach(() => {
  resetDslLintCallsForTest(false);
  delete process.env.NUINUICAD_VSCODE_BENCHMARK_CONFIG;
  delete process.env.NUINUICAD_VSCODE_CANVAS_OPEN_CAPTURE_CONFIG;
  mocks.activeTextEditor = null;
  mocks.displayLanguage = "en";
  mocks.activeTabInput = null;
  mocks.activeTabColumn = 1;
  mocks.historyActiveGroupOverride = undefined;
  mocks.historyFilesystemWritable = true;
  mocks.nativeCanvasPhysicalWritable = true;
  mocks.nativeCanvasStatPermissions = undefined;
  mocks.nativeCanvasReadonlyInclude = {};
  mocks.nativeCanvasReadonlyExclude = {};
  mocks.nativeCanvasWorkspaceRoot = "/tmp";
  mocks.windowFocused = true;
  mocks.windowStateListeners.clear();
  mocks.tabGroupsForDefinition = [];
  mocks.visibleTextEditors.length = 0;
  mocks.textDocuments.length = 0;
  mocks.commandHandlers.clear();
  mocks.activeEditorListeners.length = 0;
  mocks.tabListeners.length = 0;
  mocks.tabGroupListeners.length = 0;
  mocks.selectionChangeListeners.length = 0;
  mocks.activeColorThemeListeners.length = 0;
  mocks.documentOpenListeners.length = 0;
  mocks.documentChangeListeners.length = 0;
  mocks.documentSaveListeners.length = 0;
  mocks.documentCloseListeners.length = 0;
  mocks.savedFileWatchers.length = 0;
  mocks.globalStateValues = {};
  mocks.globalStateUpdates.length = 0;
  mocks.canvasGridSettings = {};
  mocks.canvasGridConfigurationInspection = {};
  mocks.configurationUpdates.length = 0;
  mocks.configurationScopes.length = 0;
  mocks.configurationChangeListeners.length = 0;
  mocks.panels.length = 0;
  mocks.rustProcesses.length = 0;
  mocks.actualNativeRustProcess = undefined;
  mocks.evaluateRust = undefined;
  mocks.createEvaluationResultPicker = undefined;
  mocks.diagnosticCollections.length = 0;
  mocks.useRealCanonicalUris = false;
  mocks.statusBarItems.length = 0;
  mocks.textDocumentContentProviders.length = 0;
  mocks.multiDocumentHost = null;
  mocks.multiDocumentDiagnosticsListeners.length = 0;
  mocks.contexts.length = 0;
  mocks.completionRegistrations.length = 0;
  mocks.signatureHelpRegistrations.length = 0;
  mocks.definitionRegistrations.length = 0;
  mocks.renameRegistrations.length = 0;
  mocks.referenceRegistrations.length = 0;
  mocks.codeActionRegistrations.length = 0;
  mocks.foldingRegistrations.length = 0;
  mocks.documentSymbolRegistrations.length = 0;
  mocks.colorRegistrations.length = 0;
  mocks.showErrorMessage.mockReset();
  mocks.showWarningMessage.mockReset();
  mocks.showInformationMessage.mockReset();
  mocks.showQuickPick.mockReset();
  mocks.showInputBox.mockReset();
  mocks.showSaveDialog.mockReset();
  mocks.createOutputChannel.mockReset();
  mocks.showTextDocument.mockReset();
  mocks.openTextDocument.mockReset();
  mocks.applyEdit.mockReset();
  mocks.workspaceEdits.length = 0;
  mocks.executeCommand.mockReset();
  mocks.createWebviewPanel.mockReset();
  mocks.createCustomEditorPanel.mockReset();
  mocks.activeCustomEditorProviders.clear();
  mocks.registerCustomEditorProvider.mockReset();
  mocks.createStatusBarItem.mockReset();
  mocks.createDiagnosticCollection.mockReset();
  mocks.registerTextDocumentContentProvider.mockReset();
  mocks.registerCompletionItemProvider.mockReset();
  mocks.registerSignatureHelpProvider.mockReset();
  mocks.registerDefinitionProvider.mockReset();
  mocks.registerRenameProvider.mockReset();
  mocks.registerReferenceProvider.mockReset();
  mocks.registerCodeActionsProvider.mockReset();
  mocks.registerHoverProvider = undefined;
  mocks.registerFoldingRangeProvider.mockReset();
  mocks.registerDocumentSymbolProvider.mockReset();
  mocks.registerColorProvider.mockReset();
  mocks.outlineAnalysisSessionHost.mockReset();
  mocks.registerTreeDataProvider.mockReset();
  mocks.registerCommand.mockReset();
  mocks.onDidChangeActiveTextEditor.mockReset();
  mocks.sourceActivityTest = undefined;
  mocks.onDidChangeTextEditorSelection.mockReset();
  mocks.onDidChangeActiveColorTheme.mockReset();
  mocks.onDidOpenTextDocument.mockReset();
  mocks.onDidChangeTextDocument.mockReset();
  mocks.onDidCloseTextDocument.mockReset();
  mocks.getConfiguration.mockReset();
  mocks.onDidChangeConfiguration.mockReset();
  mocks.asRelativePath.mockReset();
  extractModuleHosts.hosts.length = 0;
  observationInstrumentation.diagnosticCallSites.length = 0;
  observationInstrumentation.languageSessions.length = 0;
});

// The Language Core test-support module creates this one shared mock outside
// this file. Treat it as a persistent fixture mock as well.
trackMock(vi.mocked(buildMultiDocumentSemanticOccurrenceIndex));

// Release transport histories and per-fixture implementations after the
// assertions and onTestFinished/onTestFailed callbacks read their evidence.
aroundEach(async (run) => {
  beginMockScope();
  try {
    await run();
  } finally {
    vi.restoreAllMocks();
    resetMockScope();
  }
});

const setupAuthoredNativeGraph = (editor: TestEditor, document: TestDocument) => {
  const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
  const graphHost = createVscodeModuleMultiDocumentHost(registry, true);
  return setup(false, editor, [document], undefined,
    () => { registry.start(); graphHost.start(); },
    (context, focus) => {
      context.subscriptions.push(registry, graphHost);
      activate(context, focus, registry);
    });
};

// Registered native providers are dispatched by their document selector, not
// by the order they happened to be registered. Retain exact legacy ownership.
export const isNuiRefactorRegistration=(registration:typeof mocks.codeActionRegistrations[number]):boolean=>{
  const selector=registration.selector as {language?:string;scheme?:string}|null
  return !!selector&&!Array.isArray(selector)&&selector.language==='nui'&&selector.scheme==='file'&&
    registration.providedCodeActionKinds.includes('refactor.rewrite')
}

export {
  acceptCoordinatePointCreationStart,
  canvasTabInputFor,
  canvasObservationSnapshotFor,
  canvasUpdateStatusItemFor,
  commandHandlerFor,
  confirmRawCanvasIncarnation,
  contextFor,
  retireFixtureContext,
  coordinatePointCreationClick,
  coordinatePointCreationClickOnly,
  coordinatePointCreationStartFor,
  copyCompilerTrace,
  copyTestReferenceRoles,
  disposable,
  documentFor,
  editorFor,
  elementIdFor,
  emitActiveEditorChange,
  emitDocumentChange,
  emitDocumentClose,
  emitDocumentOpen,
  emitPanelViewState,
  emitTabGroupsChange,
  emitTabsChange,
  enforceNativePanelLifetime,
  extractModuleHostFor,
  findCopyReferenceLeaf,
  finishCoordinatePointCreationRun,
  h3Source,
  imageGraphDiagnosticsFor,
  issue1654CaseC2Source,
  issue1654CaseCSource,
  issue1654GraphSnapshotFor,
  issue1654ProbeSource,
  latestContextValueFor,
  messageHandlerFor,
  mockTabGroup,
  mocks,
  mountOutputPreviewProducerFor,
  observationInstrumentation,
  openOutputPreviewPanelFor,
  openPanelFor,
  publishCanvasObservation,
  publishCanvasTheme,
  publishSingleNativeDefinitionSelection,
  rawMessageHandlerFor,
  runtimeDiagnosticFor,
  setup,
  setupAuthoredNativeGraph,
  surfaceFeedbackCollectionFor,
  surfaceFeedbackTextFor,
  surfaceFeedbackVirtualUriFor,
  testUri,
  trackMock,
  type MockPosition,
  type TestDiagnosticCollection,
  type TestDocument,
  type TestEditor,
  type TestPanel,
  waitForRegisteredSourceDiagnostics
};
