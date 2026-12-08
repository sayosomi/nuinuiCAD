import issue1743Stage8 from "../../test/fixtures/issue-1710/stage8.nui?raw";
import issue1743MiniLib from "../../test/fixtures/issue-1710/mini_lib.nui?raw";
import { dslLintCallsForTest, resetDslLintCallsForTest } from "../../packages/nui-language/test-support/mockDslLintExecution";
import "../../packages/nui-language/test-support/mockMultiDocumentSemanticOccurrenceIndex";
import { setDslCompilerEntryObserverForTest } from "../../packages/nui-language/test-support/mockDslCompilerEntry";
import { referencePickReferenceKey } from "../../src/vscode/referencePickProtocol";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { referencePickIdentityForSelectedElement } from "../../src/model/referencePickCandidates";
import { evaluationResultToPayload } from "../../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import { worldToScreen } from "../../src/components/canvasViewport";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { realpathSync } from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { Session as InspectorSession } from "node:inspector/promises";
import { runInNewContext } from "node:vm";
import * as vscode from "vscode";
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, inject, it, vi } from "vitest";
import { AutomationDocument } from "@nuinuicad/nui-language/document";
import {
  compileDslDocument,
  createModuleRuntimeContext,
  DEFAULT_SOURCE_LAYER_ID,
  isDslOutputPreviewRevealSourceTargetStructurallyAvailable,
  queryDslOutputPreviewRevealSourceTarget,
  queryDslEvaluationResult,
  readDslEvaluationResult,
  sourceOwnerForRuntimeElementId,
  type CompiledDslDocument
} from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  buildMultiDocumentSemanticOccurrenceIndex,
  currentCompiledSemanticSnapshotFor,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost,
  type DependencySavedSourceSnapshot,
  type RootCurrentSourceSnapshot
} from "@nuinuicad/nui-language/workspace";
import { createLanguageAnalysisSession } from "./languageAnalysisSession";
import type { NuiRuntimeEvaluationService } from "./runtimeEvaluationService";
import { LEGACY_CANVAS_THEME } from "../../src/components/canvasTheme";
import {
  CANVAS_GRID_ENABLED_SETTING,
  CANVAS_GRID_MAJOR_EVERY_SETTING,
  CANVAS_GRID_SNAP_ENABLED_SETTING,
  CANVAS_GRID_SPACING_SETTING
} from "../../src/components/canvasGrid";
import type { ExtensionToVscodeMessage, VscodeCanvasObservationSnapshot, VscodeToExtensionMessage, VscodeWebviewApi } from "../../src/vscode/protocol";
import { useVSCodeCoordinatePointConversionSession } from "../../src/vscode/useVSCodeCoordinatePointConversionSession";
import { setVscodeWebviewApi, vscodeWebviewApi } from "../../src/vscode/vscodeWebviewApiContext";
import * as referencePickCandidatesModule from "../../src/model/referencePickCandidates";
import * as canvasFreePointFeature from "./canvasFreePointAtPointerFeature";
import { OutputPreviewApp } from "../../src/vscode/OutputPreviewApp";
import {
  outputPreviewLayoutSourceRangeFor,
  outputPreviewSourceDiagnosticIdentityFor,
  outputPreviewSourceDiagnosticIdentityMatchesFor
} from "../../src/vscode/outputPreviewDiagnostics";
import { outputPreviewCandidatesFor } from "../../src/vscode/outputPreviewSelection";
import { projectVscodeMultiDocumentCanvasRuntime } from "../../src/vscode/multiDocumentRuntimeTransport";
import { vscodeMultiDocumentGraphSnapshot, type VscodeMultiDocumentGraphPublication } from "../../src/vscode/multiDocumentGraphTransport";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import type { EvaluateDocumentInput } from "../../src/geometry/rustEvaluationInput";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { canvasImageSourceUrl } from "../../src/vscode/canvasImageResources";
import { selectElement } from "../../src/commands/selectionCommands";
import { initialCadDocumentState, useCadDocumentStore } from "../../src/state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../../src/state/cadUiStore";
import { publishTestCanvasSelectionEligibility } from "../../src/test/canvasSelectionTestUtils";
import { inlineModuleCanvasTargetProofsFor } from "../../src/vscode/inlineModuleCanvas";
import { selectedElementSourcesForCanvasObservation } from "../../src/vscode/canvasObservation";
import { vscodeObservationState } from "./vscodeObservationState";
import {
  canvasVisualPickSourceStatementIndexesFor,
  coordinatePointConversionCanvasTargetsFor
} from "./coordinatePointConversionCommandFeature";
import {
  canonicalVscodeDocumentId,
  VscodeMultiDocumentHost,
  observeVscodeMultiDocumentGraphPhases,
  type VscodeMultiDocumentDiagnosticsState,
  type VscodeMultiDocumentGraphPhaseEvent
} from "./multiDocumentHost";
import { createVscodeModuleMultiDocumentHost } from "./moduleMultiDocumentHost";
import { publishVscodeMultiDocumentGraphPublication } from "../../src/vscode/vscodeWebviewSession";
import type { WebviewEditableFocusContext } from "./webviewEditableFocusContext";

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
  uri: { scheme: string; fsPath: string; toString: () => string };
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
  editBuilder: { replace: ReturnType<typeof vi.fn>; insert: ReturnType<typeof vi.fn> };
  revealRange?: ReturnType<typeof vi.fn>;
};

type TestPanel = {
  title: string;
  viewType?: string;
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
  dispose: ReturnType<typeof vi.fn>;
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
  delete: ReturnType<typeof vi.fn>;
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

const mocks = vi.hoisted(() => ({
  writeReferenceClipboard: vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined),
  activeTextEditor: null as TestEditor | null,
  displayLanguage: "en",
  windowFocused: true,
  windowStateListeners: new Set<(state: vscode.WindowState) => void>(),
  visibleTextEditors: [] as TestEditor[],
  textDocuments: [] as TestDocument[],
  commandHandlers: new Map<string, (...args: unknown[]) => unknown>(),
  activeEditorListeners: [] as Array<(editor?: TestEditor) => void>,
  tabListeners: [] as Array<() => void>,
  tabGroupListeners: [] as Array<(event?: vscode.TabGroupChangeEvent) => void>,
  selectionChangeListeners: [] as Array<(event: { textEditor: TestEditor; kind?: number }) => void>,
  activeColorThemeListeners: [] as Array<() => void>,
  documentOpenListeners: [] as Array<(document: TestDocument) => void>,
  documentSaveListeners: [] as Array<(document: TestDocument) => void>,
  documentChangeListeners: [] as Array<(event: TestDocumentChangeEvent) => void>,
  documentCloseListeners: [] as Array<(document: TestDocument) => void>,
  panels: [] as TestPanel[],
  rustProcesses: [] as TestRustProcess[],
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
  showErrorMessage: vi.fn(),
  showWarningMessage: vi.fn(),
  showInformationMessage: vi.fn(),
  showQuickPick: vi.fn(),
  showInputBox: vi.fn(),
  showSaveDialog: vi.fn(),
  createOutputChannel: vi.fn(),
  showTextDocument: vi.fn(),
  openTextDocument: vi.fn(),
  applyEdit: vi.fn(),
  workspaceEdits: [] as Array<{ replacements: Array<{ uri: unknown; range: unknown; replacement: string }> }>,
  executeCommand: vi.fn(),
  createWebviewPanel: vi.fn(),
  createEvaluationResultPicker: undefined as (() => vscode.QuickPick<vscode.QuickPickItem>) | undefined,
  createStatusBarItem: vi.fn(),
  createDiagnosticCollection: vi.fn(),
  registerTextDocumentContentProvider: vi.fn(),
  registerCompletionItemProvider: vi.fn(),
  registerSignatureHelpProvider: vi.fn(),
  registerDefinitionProvider: vi.fn(),
  registerRenameProvider: vi.fn(),
  registerReferenceProvider: vi.fn(),
  registerCodeActionsProvider: vi.fn(),
  registerHoverProvider: undefined as ((selector: unknown, provider: vscode.HoverProvider) =>
    { dispose: () => void }) | undefined,
  registerFoldingRangeProvider: vi.fn(),
  registerDocumentSymbolProvider: vi.fn(),
  registerColorProvider: vi.fn(),
  outlineAnalysisSessionHost: vi.fn(),
  registerTreeDataProvider: vi.fn(),
  registerCommand: vi.fn(),
  onDidChangeActiveTextEditor: vi.fn(),
  sourceActivityTest: undefined as {
    observeRuntime: (runtime: NuiRuntimeEvaluationService, creationSite: string) => void;
    createDecoration: (options: vscode.DecorationRenderOptions) => { dispose: () => void };
    onVisibleEditors: (listener: () => void) => { dispose: () => void };
  } | undefined,
  onDidChangeTextEditorSelection: vi.fn(),
  onDidChangeActiveColorTheme: vi.fn(),
  onDidOpenTextDocument: vi.fn(),
  onDidChangeTextDocument: vi.fn(),
  onDidCloseTextDocument: vi.fn(),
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
  TabInputWebview: class {
    constructor(public readonly viewType: string) {}
  },
  getConfiguration: vi.fn(),
  onDidChangeConfiguration: vi.fn(),
  asRelativePath: vi.fn()
}));

const copyCompilerTrace = vi.hoisted(() => ({ host: 0, webview: 0 }));

const observationInstrumentation = vi.hoisted(() => ({
  diagnosticCallSites: [] as string[],
  languageSessions: [] as unknown[],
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
      return actual.compileFreshCanonicalText(...args);
    }
  };
});

vi.mock("./languageAnalysisSession", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./languageAnalysisSession")>();
  return {
    ...actual,
    createLanguageAnalysisSession: (sourceText: string) => {
      const session = actual.createLanguageAnalysisSession(sourceText);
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
  hosts: [] as Array<{
    activeCanvasEndpoint: () => unknown;
    navigateCanvasToSourceOffset: (endpoint: unknown, normalizedSourceOffset: number) => unknown;
  }>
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
    event = vi.fn();
    fire = vi.fn(() => undefined);
    dispose = vi.fn();
  }
  return {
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
        mocks.windowStateListeners.add(listener);
        return { dispose: () => mocks.windowStateListeners.delete(listener) };
      },
      get visibleTextEditors() {
        return mocks.visibleTextEditors;
      },
      createWebviewPanel: mocks.createWebviewPanel,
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
      showQuickPick: mocks.showQuickPick,
      showInputBox: mocks.showInputBox,
      showSaveDialog: mocks.showSaveDialog,
      createOutputChannel: mocks.createOutputChannel,
      showTextDocument: mocks.showTextDocument,
      tabGroups: {
        get all() { return mocks.tabGroupsForDefinition; },
        get activeTabGroup() {
          return mockTabGroup(mocks.activeTabColumn);
        },
        onDidChangeTabs: (listener: () => void) => {
          mocks.tabListeners.push(listener);
          return disposable();
        },
        onDidChangeTabGroups: (listener: (event?: vscode.TabGroupChangeEvent) => void) => {
          mocks.tabGroupListeners.push(listener);
          return disposable();
        }
      }
    },
    workspace: {
      get textDocuments() {
        return mocks.textDocuments;
      },
      fs: {
        isWritableFileSystem: () => true,
        readFile: (uri: TestDocument["uri"]) => readFile(uri.fsPath)
      },
      onDidOpenTextDocument: mocks.onDidOpenTextDocument,
      onDidChangeTextDocument: mocks.onDidChangeTextDocument,
      onDidCloseTextDocument: mocks.onDidCloseTextDocument,
      onDidSaveTextDocument: (listener: (document: TestDocument) => void) => {
        mocks.documentSaveListeners.push(listener);
        return disposable();
      },
      registerTextDocumentContentProvider: mocks.registerTextDocumentContentProvider,
      createFileSystemWatcher: () => {
        const listeners: (typeof mocks.savedFileWatchers)[number] = {};
        mocks.savedFileWatchers.push(listeners);
        return {
          onDidChange: (callback: NonNullable<typeof listeners.change>) => { listeners.change = callback; return disposable(); },
          onDidCreate: (callback: NonNullable<typeof listeners.create>) => { listeners.create = callback; return disposable(); },
          onDidDelete: (callback: NonNullable<typeof listeners.delete>) => { listeners.delete = callback; return disposable(); },
          dispose: () => undefined
        };
      },
      openTextDocument: mocks.openTextDocument,
      applyEdit: mocks.applyEdit,
      getConfiguration: mocks.getConfiguration,
      onDidChangeConfiguration: mocks.onDidChangeConfiguration,
      asRelativePath: mocks.asRelativePath
    },
    commands: { registerCommand: mocks.registerCommand, executeCommand: mocks.executeCommand },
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
      joinPath: vi.fn((...parts: unknown[]) => parts.join("/")),
      file: vi.fn((fsPath: string) => ({ scheme: "file", fsPath, toString: () => `file://${fsPath}` })),
      parse: vi.fn((value: string) => ({
        scheme: value.split(":", 1)[0] ?? "",
        fsPath: value.replace(/^file:\/\//, ""),
        toString: () => value
      }))
    },
    ViewColumn: { Beside: 2 },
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
    CodeActionKind: {
      QuickFix: "quickfix",
      RefactorExtract: "refactor.extract",
      RefactorInline: "refactor.inline",
      RefactorRewrite: "refactor.rewrite"
    },
    FoldingRangeKind: { Comment: "comment" },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    TextDocumentChangeReason: { Undo: 1, Redo: 2 },
    TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2 },
    TabInputText: mocks.TabInputText,
    TabInputWebview: mocks.TabInputWebview,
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
  RustEvaluationProcess: class {
    readonly request = vi.fn(async (input: EvaluateDocumentInput) => mocks.evaluateRust?.(input) ?? { input });
    readonly exportOutput = vi.fn(async () => ({ exported: true }));
    readonly dispose = vi.fn();

    constructor() {
      mocks.rustProcesses.push(this);
    }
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

import { activate } from "./extension";
import { activate as activateProductionEntry } from "./extensionEntry";
import exampleLibrary from "../../test/fixtures/issue-1760/library.nui?raw";

const disposable = () => ({ dispose: vi.fn() });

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
    if (sourceText[end - 1] === "\n") end -= 1;
    if (sourceText[end - 1] === "\r") end -= 1;
    return { line: boundedLine, start, end };
  };
  const document: TestDocument = {
    fileName,
    version: 1,
    get lineCount() { return lineStartsFor().length; },
    uri: { scheme: uri.startsWith("file:") ? "file" : "untitled", fsPath: fileName, toString: () => uri },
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
  dependencySource = issue1654ProbeSource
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
    declarationContributors: [moduleDeclarationContributor]
  });
  const analysis = analyzeMultiDocumentModuleSemantics(graph);
  const moduleRuntimeContext = createModuleRuntimeContext(graph, analysis);
  const rootNode = graph.nodes.get(root.documentId);
  if (!rootNode) throw new Error("missing #1654 imported graph root");
  const compiled = compileDslDocument(sourceText, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision: root.sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext
  });
  if (!graph.valid || !analysis.valid || !moduleRuntimeContext.valid || compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw new Error("invalid #1654 imported Module graph snapshot");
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
  const editBuilder = { replace: vi.fn(), insert: vi.fn() };
  const editor = {
    document,
    selection: {
      anchor: { line: 1, character: 0 },
      active: { line: 1, character: 0 },
      start: { line: 1, character: 0 },
      end: { line: 1, character: 0 }
    },
    selections: [],
    editBuilder,
    revealRange: vi.fn(),
    edit: vi.fn(async (callback: (builder: typeof editBuilder) => void) => {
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
      postMessage: vi.fn(),
      onDidReceiveMessage: vi.fn()
    },
    reveal: vi.fn(),
    dispose: vi.fn(),
    onDidDispose: vi.fn(),
    onDidChangeViewState: vi.fn()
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
  panel.onDidChangeViewState.mockImplementation((handler: () => void) => {
    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler = handler;
    return disposable();
  });
  mocks.panels.push(panel);
  return panel;
};

// VS Code marks its presentation disposed before invoking onDidDispose.
const enforceNativePanelLifetime = (panel: TestPanel) => {
  let disposed = false;
  const accessedAfterDisposal = vi.fn();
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
  const group = await within(popup).findByRole("group", { name: identity, exact: true });
  const leaf = await within(group).findByRole("treeitem", { name: label, exact: true });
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
  const context = contextFor();
  mocks.contexts.push(context);
  mocks.registerCommand.mockImplementation((name: string, handler: (...args: unknown[]) => unknown) => {
    mocks.commandHandlers.set(name, handler);
    return disposable();
  });
  mocks.createWebviewPanel.mockImplementation((viewType: string) => {
    const panel = panelFor();
    panel.viewType = viewType;
    return panel;
  });
  mocks.createOutputChannel.mockImplementation(() => ({
    clear: vi.fn(),
    appendLine: vi.fn(),
    show: vi.fn(),
    dispose: vi.fn()
  }));
  mocks.onDidChangeActiveTextEditor.mockImplementation((listener: (editor?: TestEditor) => void) => {
    mocks.activeEditorListeners.push(listener);
    return disposable();
  });
  mocks.onDidChangeTextEditorSelection.mockImplementation(
    (listener: (event: { textEditor: TestEditor; kind?: number }) => void) => {
      mocks.selectionChangeListeners.push(listener);
      return disposable();
    }
  );
  mocks.onDidChangeActiveColorTheme.mockImplementation((listener: () => void) => {
    mocks.activeColorThemeListeners.push(listener);
    return disposable();
  });
  mocks.createDiagnosticCollection.mockImplementation((name: string) => {
    const entries = new Map<string, readonly unknown[]>();
    const collection: TestDiagnosticCollection = {
      name,
      entries,
      set: vi.fn((uri: { toString: () => string }, diagnostics: readonly unknown[]) => entries.set(uri.toString(), diagnostics)),
      delete: vi.fn((uri: { toString: () => string }) => entries.delete(uri.toString())),
      clear: vi.fn(() => entries.clear()),
      dispose: vi.fn()
    };
    mocks.diagnosticCollections.push(collection);
    return collection;
  });
  mocks.createStatusBarItem.mockImplementation(() => {
    const item: TestStatusBarItem = {
      text: "",
      tooltip: undefined,
      visible: false,
      show: vi.fn(() => { item.visible = true; }),
      hide: vi.fn(() => { item.visible = false; }),
      dispose: vi.fn()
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
    mocks.documentOpenListeners.push(listener);
    return disposable();
  });
  mocks.onDidChangeTextDocument.mockImplementation((listener: (event: TestDocumentChangeEvent) => void) => {
    mocks.documentChangeListeners.push(listener);
    return disposable();
  });
  mocks.onDidCloseTextDocument.mockImplementation((listener: (document: TestDocument) => void) => {
    mocks.documentCloseListeners.push(listener);
    return disposable();
  });
  if (mocks.multiDocumentHost) {
    mocks.multiDocumentHost.onDiagnosticsChanged.mockImplementation((listener: (documentUri: string) => void) => {
      mocks.multiDocumentDiagnosticsListeners.push(listener);
      return disposable();
    });
  }
  mocks.getConfiguration.mockImplementation((section?: string, scope?: unknown) => {
    mocks.configurationScopes.push({ section, scope });
    return {
      get: <T>(key: string, defaultValue?: T) => {
        const fullKey = section ? `${section}.${key}` : key;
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
    mocks.configurationChangeListeners.push(listener);
    return disposable();
  });
  startHost?.();
  activateEntry(context as unknown as Parameters<typeof activate>[0], webviewEditableFocusContext);
  return context;
};

const emitDocumentChange = (
  document: TestDocument,
  reason?: number,
  contentChanges: readonly unknown[] = [{}]
): void => {
  for (const listener of mocks.documentChangeListeners) listener({ document, reason, contentChanges });
};

const emitDocumentOpen = (document: TestDocument): void => {
  for (const listener of mocks.documentOpenListeners) listener(document);
};

const emitDocumentClose = (document: TestDocument): void => {
  for (const listener of mocks.documentCloseListeners) listener(document);
};

const emitActiveEditorChange = (editor?: TestEditor): void => {
  for (const listener of mocks.activeEditorListeners) listener(editor);
};

const emitTabsChange = (): void => {
  for (const listener of mocks.tabListeners) listener();
};

const emitTabGroupsChange = (event?: vscode.TabGroupChangeEvent): void => {
  for (const listener of mocks.tabGroupListeners) listener(event);
};

const openPanelFor = (editor = mocks.activeTextEditor!): TestPanel => {
  mocks.activeTextEditor = editor;
  mocks.visibleTextEditors = [editor];
  mocks.textDocuments = [editor.document];
  mocks.activeTabInput = new mocks.TabInputText(editor.document.uri);
  commandHandlerFor("nuinuiCAD.openCanvas")?.();
  mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.canvas");
  return mocks.panels.at(-1)!;
};

const openOutputPreviewPanelFor = (editor = mocks.activeTextEditor!): TestPanel => {
  mocks.activeTextEditor = editor;
  mocks.visibleTextEditors = [editor];
  mocks.textDocuments = [editor.document];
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

describe("VS Code production document lifecycle", () => {
  it("publishes Host update Information before Source synchronization and Webview acknowledgement", () => {
    const document = documentFor("/tmp/canvas-progress.nui", "file:///tmp/canvas-progress.nui", "nui 1\npoint A = coordinate(x: 0, y: 0)");
    setup(false, editorFor(document));
    const panel = openPanelFor();
    const statusItem = canvasUpdateStatusItemFor();

    const firstStart = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasUpdateProgress") as { generation: number } | undefined;
    const canvasProgressInfo = () => {
      const diagnostics = surfaceFeedbackCollectionFor().entries.get(
        surfaceFeedbackVirtualUriFor(document.uri.toString(), "canvas")
      ) as Array<{ source?: string; message: string; severity: number }> | undefined;
      return (diagnostics ?? []).filter(({ severity }) => severity === 2);
    };
    expect(firstStart).toBeDefined();
    expect(statusItem.visible).toBe(true);
    expect(statusItem.text).toContain("$(sync~spin)");
    expect(statusItem.text).toContain("Updating Canvas…");
    expect.soft(canvasProgressInfo()).toEqual([expect.objectContaining({
      source: "Canvas", message: expect.stringContaining("Updating Canvas"), severity: 2
    })]);
    expect.soft(surfaceFeedbackCollectionFor().entries.has(document.uri.toString())).toBe(false);

    document.version = 2;
    document.setSourceText("nui 1\npoint A = coordinate(x: 20, y: 0)");
    emitDocumentChange(document);

    const messages = panel.webview.postMessage.mock.calls.map(([message]) => message as { type?: string; documentVersion?: number; generation?: number });
    const progressIndex = messages.findIndex(message => message.type === "canvasUpdateProgress" && message.documentVersion === 2);
    const syncIndex = messages.findIndex(message => message.type === "commitText" && message.documentVersion === 2);
    expect(progressIndex).toBeGreaterThanOrEqual(0);
    expect(syncIndex).toBeGreaterThan(progressIndex);
    expect(messages[progressIndex]!.generation).toBeGreaterThan(firstStart!.generation);
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "rustEvaluationRequest" }));
    expect(statusItem.visible).toBe(true);
    expect(statusItem.text).toContain("$(sync~spin)");
    expect.soft(canvasProgressInfo()).toEqual([expect.objectContaining({
      source: "Canvas", message: expect.stringContaining("Updating Canvas"), severity: 2
    })]);
  });

  it("#2057 signals in-app Canvas focus loss, not temporary OS window blur", async () => {
    const document = documentFor("/tmp/overlap.nui", "file:///tmp/overlap.nui", "nui 1\npoint A = coordinate(x: 0, y: 0)");
    setup(false, editorFor(document));
    const panel = openPanelFor();
    const handle = messageHandlerFor(panel);
    await handle({ type: "webviewReady" });
    const incarnationId = panel.incarnationId!;
    const watchFor = (menuToken: number, active = true) => handle({
      type: "canvasOverlapFocusWatch", documentVersion: document.version, incarnationId, menuToken, active
    });
    const cancellations = () => panel.webview.postMessage.mock.calls.filter(([message]) =>
      message.type === "canvasOverlapFocusLost"
    );
    const originalWindowFocus = mocks.windowFocused;
    try {
      await watchFor(1);
      await watchFor(2);
      await watchFor(1, false);
      await watchFor(1);
      mocks.windowFocused = false;
      panel.active = false;
      emitPanelViewState(panel);
      expect(cancellations()).toHaveLength(0);
      mocks.windowFocused = true;
      panel.active = true;
      emitPanelViewState(panel);
      expect(cancellations()).toHaveLength(0);
      panel.active = false;
      emitPanelViewState(panel);
      expect(cancellations()).toEqual([[{
        type: "canvasOverlapFocusLost", documentVersion: document.version, incarnationId, menuToken: 2
      }]]);
      await watchFor(2);
      expect(cancellations()).toHaveLength(1);
      await watchFor(3);
      expect(cancellations()).toHaveLength(2);
      expect(cancellations()[1]).toMatchObject([{
        documentVersion: document.version, incarnationId, menuToken: 3
      }]);
    } finally {
      mocks.windowFocused = originalWindowFocus;
    }
  });

  it("suppresses only hidden Canvas progress and revalidates a recreated Webview after a visible inactive reveal", async () => {
    const document = documentFor("/tmp/canvas-hidden-reveal.nui", "file:///tmp/canvas-hidden-reveal.nui", "nui 1\npoint A = coordinate(x: 0, y: 0)");
    setup(false, editorFor(document));
    const panel = openPanelFor();
    const handler = messageHandlerFor(panel);
    const statusItem = canvasUpdateStatusItemFor();
    const canvasProgressInfo = () => {
      const diagnostics = surfaceFeedbackCollectionFor().entries.get(
        surfaceFeedbackVirtualUriFor(document.uri.toString(), "canvas")
      ) as Array<{ source?: string; message: string; severity: number }> | undefined;
      return (diagnostics ?? []).filter(({ severity }) => severity === 2);
    };
    await handler({ type: "webviewReady" });
    const initialIncarnation = panel.incarnationId!;
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await handler({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: document.version,
      presentationId: 1,
      diagnostics: [{ id: "retained-warning", severity: "warning", message: "Real Canvas warning survives reload" }]
    });
    expect(surfaceFeedbackTextFor(document.uri.toString())).toContain("Real Canvas warning survives reload");
    expect.soft(canvasProgressInfo()).toEqual([expect.objectContaining({ source: "Canvas", severity: 2 })]);

    panel.visible = false;
    panel.active = false;
    emitPanelViewState(panel);
    expect(statusItem.visible).toBe(false);
    expect(statusItem.text).not.toContain("$(sync~spin)");
    expect.soft(canvasProgressInfo().filter(({ severity }) => severity === 2)).toHaveLength(0);
    expect(surfaceFeedbackTextFor(document.uri.toString())).toContain("Real Canvas warning survives reload");

    document.version += 1;
    document.setSourceText("nui 1\npoint A = coordinate(x: 20, y: 0)");
    emitDocumentChange(document);
    const hiddenGeneration = panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string; generation?: number; documentVersion?: number })
      .filter(message => message.type === "canvasUpdateProgress" && message.documentVersion === document.version)
      .at(-1)!.generation!;
    expect(statusItem.text).not.toContain("$(sync~spin)");
    expect.soft(canvasProgressInfo().filter(({ severity }) => severity === 2)).toHaveLength(0);

    panel.visible = true;
    panel.active = false;
    emitPanelViewState(panel);
    const challenge = panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string; challengeId?: string })
      .reverse()
      .find(message => message.type === "surfaceFeedbackIncarnationChallenge");
    expect(challenge?.challengeId).toBeDefined();
    const nextIncarnation = "canvas-recreated-incarnation";
    await handler({
      type: "surfaceFeedbackIncarnationAcknowledgement",
      challengeId: challenge!.challengeId!,
      incarnationId: nextIncarnation
    });
    await handler({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: document.version,
      incarnationId: nextIncarnation
    });
    expect(panel.active).toBe(false);
    expect(panel.webview.postMessage.mock.calls.map(([message]) => message)).toContainEqual(expect.objectContaining({
      type: "canvasUpdateProgress",
      documentVersion: document.version,
      generation: hiddenGeneration
    }));
    expect(statusItem.text).toContain("$(sync~spin)");
    expect.soft(canvasProgressInfo()).toEqual([expect.objectContaining({ source: "Canvas", severity: 2 })]);
    expect(surfaceFeedbackTextFor(document.uri.toString())).toContain("Real Canvas warning survives reload");

    await handler({
      type: "surfaceDiagnosticsPublication",
      incarnationId: initialIncarnation,
      surface: "canvas",
      documentVersion: document.version,
      presentationId: 99,
      diagnostics: []
    });
    expect(surfaceFeedbackTextFor(document.uri.toString())).toContain("Real Canvas warning survives reload");

    const frameIdentity = {
      documentVersion: document.version,
      updateGeneration: hiddenGeneration,
      sourceRevision: 2,
      evaluationRevision: 2,
      evaluationRequestRevision: 22
    };
    await handler({
      type: "surfaceDiagnosticsPublication",
      incarnationId: nextIncarnation,
      surface: "canvas",
      documentVersion: document.version,
      presentationId: 1,
      canvasUpdate: { generation: hiddenGeneration, frameIdentity },
      diagnostics: []
    });
    await handler({ type: "canvasFrameDrawn", incarnationId: nextIncarnation, ...frameIdentity });
    expect(statusItem.visible).toBe(false);
    expect.soft(canvasProgressInfo().filter(({ severity }) => severity === 2)).toHaveLength(0);
    expect.soft(surfaceFeedbackCollectionFor().entries.has(document.uri.toString())).toBe(false);
    expect.soft(mocks.showTextDocument).not.toHaveBeenCalled();
  });

  it("keeps Source C updating when delayed Source B frame evidence arrives", async () => {
    const document = documentFor("/tmp/canvas-progress-rapid.nui", "file:///tmp/canvas-progress-rapid.nui", "nui 1\npoint A = coordinate(x: 0, y: 0)");
    setup(false, editorFor(document));
    const panel = openPanelFor();
    const handler = messageHandlerFor(panel);
    const statusItem = canvasUpdateStatusItemFor();
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });

    document.version = 2;
    document.setSourceText("nui 1\npoint A = coordinate(x: 20, y: 0)");
    emitDocumentChange(document);
    const generationB = panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string; documentVersion?: number; generation?: number })
      .filter(message => message.type === "canvasUpdateProgress" && message.documentVersion === 2).at(-1)!.generation!;

    document.version = 3;
    document.setSourceText("nui 1\npoint A = coordinate(x: 30, y: 0)");
    emitDocumentChange(document);
    const generationC = panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string; documentVersion?: number; generation?: number })
      .filter(message => message.type === "canvasUpdateProgress" && message.documentVersion === 3).at(-1)!.generation!;
    expect(generationC).toBeGreaterThan(generationB);
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 3 });

    const staleBFrame = {
      documentVersion: 2,
      updateGeneration: generationB,
      sourceRevision: 2,
      evaluationRevision: 2,
      evaluationRequestRevision: 20
    };
    await handler({ type: "canvasFrameDrawn", ...staleBFrame });
    const staleGenerationFrame = {
      documentVersion: 3,
      updateGeneration: generationB,
      sourceRevision: 3,
      evaluationRevision: 3,
      evaluationRequestRevision: 30
    };
    await handler({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: 3,
      presentationId: 1,
      canvasUpdate: { generation: generationB, frameIdentity: staleGenerationFrame },
      diagnostics: []
    });
    await handler({ type: "canvasFrameDrawn", ...staleGenerationFrame });
    expect(statusItem.text).toContain("$(sync~spin)");

    const currentFrame = {
      documentVersion: 3,
      updateGeneration: generationC,
      sourceRevision: 3,
      evaluationRevision: 3,
      evaluationRequestRevision: 31
    };
    await handler({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: 3,
      presentationId: 2,
      canvasUpdate: { generation: generationC, frameIdentity: currentFrame },
      diagnostics: []
    });
    await handler({ type: "canvasFrameDrawn", ...currentFrame });
    expect(statusItem.text).not.toContain("$(sync~spin)");
  });

  it("rejects superseded Canvas challenges and retired-incarnation frame evidence", async () => {
    const document = documentFor("/tmp/canvas-rapid-incarnation.nui", "file:///tmp/canvas-rapid-incarnation.nui", "nui 1\npoint A = coordinate(x: 0, y: 0)");
    setup(false, editorFor(document));
    const panel = openPanelFor();
    const raw = rawMessageHandlerFor(panel);
    const statusItem = canvasUpdateStatusItemFor();
    const initialIncarnation = "canvas-incarnation-before-hide";
    panel.incarnationId = initialIncarnation;
    await confirmRawCanvasIncarnation(panel, raw);
    await raw({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: document.version,
      incarnationId: initialIncarnation
    });

    panel.visible = false;
    emitPanelViewState(panel);
    panel.visible = true;
    emitPanelViewState(panel);
    const firstRevealChallenge = panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string; challengeId?: string })
      .filter(message => message.type === "surfaceFeedbackIncarnationChallenge").at(-1);
    expect(firstRevealChallenge?.challengeId).toBeDefined();

    panel.visible = false;
    emitPanelViewState(panel);
    panel.visible = true;
    emitPanelViewState(panel);
    const currentRevealChallenge = panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string; challengeId?: string })
      .filter(message => message.type === "surfaceFeedbackIncarnationChallenge").at(-1);
    expect(currentRevealChallenge?.challengeId).toBeDefined();
    expect(currentRevealChallenge?.challengeId).not.toBe(firstRevealChallenge?.challengeId);

    panel.webview.postMessage.mockClear();
    await raw({
      type: "surfaceFeedbackIncarnationAcknowledgement",
      challengeId: firstRevealChallenge!.challengeId!,
      incarnationId: "canvas-incarnation-from-superseded-challenge"
    });
    expect(panel.webview.postMessage).not.toHaveBeenCalled();

    const currentIncarnation = "canvas-incarnation-after-rapid-reveal";
    await raw({
      type: "surfaceFeedbackIncarnationAcknowledgement",
      challengeId: currentRevealChallenge!.challengeId!,
      incarnationId: currentIncarnation
    });
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "replaceTextDocument",
      documentVersion: document.version
    }));
    await raw({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: document.version,
      incarnationId: currentIncarnation
    });

    const replayCountBeforeRetiredMessages = panel.webview.postMessage.mock.calls.length;
    const challengeCountBeforeRetiredMessages = panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string })
      .filter(message => message.type === "surfaceFeedbackIncarnationChallenge").length;
    await raw({ type: "webviewReady", incarnationId: initialIncarnation });
    await raw({
      type: "surfaceFeedbackIncarnationAcknowledgement",
      challengeId: firstRevealChallenge!.challengeId!,
      incarnationId: currentIncarnation
    });
    expect(panel.webview.postMessage.mock.calls).toHaveLength(replayCountBeforeRetiredMessages);
    expect(panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string })
      .filter(message => message.type === "surfaceFeedbackIncarnationChallenge")).toHaveLength(challengeCountBeforeRetiredMessages);

    document.version = 2;
    document.setSourceText("nui 1\npoint A = coordinate(x: 20, y: 0)");
    emitDocumentChange(document);
    const currentGeneration = panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string; documentVersion?: number; generation?: number })
      .filter(message => message.type === "canvasUpdateProgress" && message.documentVersion === document.version)
      .at(-1)!.generation!;
    await raw({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: document.version,
      incarnationId: currentIncarnation
    });
    const frameIdentity = {
      documentVersion: document.version,
      updateGeneration: currentGeneration,
      sourceRevision: 2,
      evaluationRevision: 2,
      evaluationRequestRevision: 222
    };
    await raw({
      type: "surfaceDiagnosticsPublication",
      incarnationId: currentIncarnation,
      surface: "canvas",
      documentVersion: document.version,
      presentationId: 1,
      canvasUpdate: { generation: currentGeneration, frameIdentity },
      diagnostics: []
    });
    expect(statusItem.text).toContain("$(sync~spin)");

    await raw({ type: "canvasFrameDrawn", incarnationId: initialIncarnation, ...frameIdentity });
    expect(statusItem.text).toContain("$(sync~spin)");
    expect(statusItem.visible).toBe(true);

    await raw({ type: "canvasFrameDrawn", incarnationId: currentIncarnation, ...frameIdentity });
    expect(statusItem.visible).toBe(false);
    expect(statusItem.text).not.toContain("$(sync~spin)");
  });

  it("starts one update generation for a replayed same-version graph invalidation", async () => {
    const document = documentFor("/tmp/canvas-graph-replay.nui", "file:///tmp/canvas-graph-replay.nui", "nui 1\npoint A = coordinate(x: 0, y: 0)");
    const hostDocumentUri = String(canonicalVscodeDocumentId(document.uri));
    setup(false, editorFor(document));
    const panel = openPanelFor();
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });

    const initialMessages = panel.webview.postMessage.mock.calls.map(([message]) => message as { type?: string; documentVersion?: number; generation?: number });
    const initialGeneration = initialMessages.find(message => message.type === "canvasUpdateProgress")?.generation;
    expect(initialGeneration).toBeDefined();
    const initialFrame = {
      documentVersion: document.version,
      updateGeneration: initialGeneration!,
      sourceRevision: 0,
      evaluationRevision: 0,
      evaluationRequestRevision: 1
    };
    await handler({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: document.version,
      presentationId: 1,
      canvasUpdate: { generation: initialGeneration!, frameIdentity: initialFrame },
      diagnostics: []
    });
    await handler({ type: "canvasFrameDrawn", ...initialFrame });
    const beforeInvalidation = initialMessages.filter(message => message.type === "canvasUpdateProgress" && message.documentVersion === document.version);

    publishVscodeMultiDocumentGraphPublication(document.uri.toString(), {
      type: "multiDocumentGraphPublication",
      status: "invalidated",
      documentVersion: document.version,
      hostDocumentUri,
      graph: null
    });
    const afterInvalidation = panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string; generation?: number; documentVersion?: number })
      .filter(message => message.type === "canvasUpdateProgress" && message.documentVersion === document.version);
    expect(afterInvalidation).toHaveLength(beforeInvalidation.length + 1);
    expect(afterInvalidation.at(-1)!.generation).toBeGreaterThan(initialGeneration!);

    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    const afterReplay = panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string; generation?: number; documentVersion?: number })
      .filter(message => message.type === "canvasUpdateProgress" && message.documentVersion === document.version);
    expect(afterReplay).toHaveLength(afterInvalidation.length + 1);
    expect(afterReplay.at(-1)).toEqual(afterInvalidation.at(-1));
    expect(canvasUpdateStatusItemFor().text).toContain("$(sync~spin)");
  });

  it("rejects the preceding same-version graph frame across invalidation and completes only the new graph", async () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const document = documentFor("/tmp/canvas-graph-generation.nui", "file:///tmp/canvas-graph-generation.nui", source);
    const hostDocumentUri = String(canonicalVscodeDocumentId(document.uri));
    let authority = {
      documentVersion: document.version,
      rootDocumentId: hostDocumentUri,
      sourceRevision: 7,
      graphRevision: 11
    };
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => null),
      onDiagnosticsChanged: vi.fn(),
      canvasOpenMeasurementAuthorityFor: vi.fn(() => authority)
    };
    setup(false, editorFor(document));
    const panel = openPanelFor();
    const handler = messageHandlerFor(panel);
    const statusItem = canvasUpdateStatusItemFor();
    const generationMessages = () => panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string; documentVersion?: number; generation?: number })
      .filter(message => message.type === "canvasUpdateProgress" && message.documentVersion === document.version);
    const graphFor = (graphRevision: number, sourceRevision: number) => ({
      revision: graphRevision,
      rootDocumentId: hostDocumentUri,
      rootSource: { kind: "root-current" as const, documentId: hostDocumentUri, normalizedSource: source, sourceRevision },
      valid: true,
      nodes: [],
      edges: [],
      dependencyFingerprints: [],
      diagnostics: []
    });
    const frameFor = (generation: number, graphRevision: number, sourceRevision: number) => ({
      documentVersion: document.version,
      updateGeneration: generation,
      sourceRevision,
      graphIdentity: { hostDocumentUri, graphRevision, sourceRevision },
      evaluationRevision: graphRevision,
      evaluationRequestRevision: graphRevision + 100
    });
    const publishFrame = async (presentationId: number, generation: number, graphRevision: number, sourceRevision: number) => {
      const frameIdentity = frameFor(generation, graphRevision, sourceRevision);
      await handler({
        type: "surfaceDiagnosticsPublication",
        surface: "canvas",
        documentVersion: document.version,
        presentationId,
        graphIdentity: frameIdentity.graphIdentity,
        canvasUpdate: { generation, frameIdentity },
        diagnostics: []
      });
      return frameIdentity;
    };

    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    const initialGeneration = generationMessages()[0]!.generation!;
    const rootFrame = {
      documentVersion: document.version,
      updateGeneration: initialGeneration,
      sourceRevision: 0,
      evaluationRevision: 0,
      evaluationRequestRevision: 1
    };
    await handler({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: document.version,
      presentationId: 1,
      canvasUpdate: { generation: initialGeneration, frameIdentity: rootFrame },
      diagnostics: []
    });
    await handler({ type: "canvasFrameDrawn", ...rootFrame });

    publishVscodeMultiDocumentGraphPublication(document.uri.toString(), {
      type: "multiDocumentGraphPublication",
      status: "current",
      documentVersion: document.version,
      hostDocumentUri,
      graph: graphFor(authority.graphRevision, authority.sourceRevision)
    });
    const graphOneGeneration = generationMessages().at(-1)!.generation!;
    const previousFrame = await publishFrame(2, graphOneGeneration, authority.graphRevision, authority.sourceRevision);

    publishVscodeMultiDocumentGraphPublication(document.uri.toString(), {
      type: "multiDocumentGraphPublication",
      status: "invalidated",
      documentVersion: document.version,
      hostDocumentUri,
      graph: null
    });
    const afterInvalidation = generationMessages();
    const invalidatedGeneration = afterInvalidation.at(-1)!.generation!;
    expect(invalidatedGeneration).toBeGreaterThan(graphOneGeneration);
    expect(statusItem.text).toContain("$(sync~spin)");

    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    expect(generationMessages().at(-1)!.generation).toBe(invalidatedGeneration);
    await handler({ type: "canvasFrameDrawn", ...previousFrame });
    expect(statusItem.text).toContain("$(sync~spin)");

    authority = { ...authority, sourceRevision: 8, graphRevision: 12 };
    publishVscodeMultiDocumentGraphPublication(document.uri.toString(), {
      type: "multiDocumentGraphPublication",
      status: "current",
      documentVersion: document.version,
      hostDocumentUri,
      graph: graphFor(authority.graphRevision, authority.sourceRevision)
    });
    const newFrame = await publishFrame(3, invalidatedGeneration, authority.graphRevision, authority.sourceRevision);
    await handler({ type: "canvasFrameDrawn", ...frameFor(invalidatedGeneration, 11, 7) });
    expect(statusItem.text).toContain("$(sync~spin)");
    await handler({ type: "canvasFrameDrawn", ...newFrame });
    expect(statusItem.text).not.toContain("$(sync~spin)");
    const completedProgressCount = generationMessages().length;
    publishVscodeMultiDocumentGraphPublication(document.uri.toString(), {
      type: "multiDocumentGraphPublication",
      status: "current",
      documentVersion: document.version,
      hostDocumentUri,
      graph: graphFor(authority.graphRevision, authority.sourceRevision)
    });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    expect(generationMessages()).toHaveLength(completedProgressCount);
    expect(statusItem.text).not.toContain("$(sync~spin)");
  });

  it("restarts a recovered graph after terminal unavailability and clears its Problems state on draw", async () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const document = documentFor("/tmp/canvas-graph-recovery.nui", "file:///tmp/canvas-graph-recovery.nui", source);
    const hostDocumentUri = String(canonicalVscodeDocumentId(document.uri));
    const authority = {
      documentVersion: document.version,
      rootDocumentId: hostDocumentUri,
      sourceRevision: 8,
      graphRevision: 16
    };
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => null),
      onDiagnosticsChanged: vi.fn(),
      canvasOpenMeasurementAuthorityFor: vi.fn(() => authority)
    };
    setup(false, editorFor(document));
    const panel = openPanelFor();
    const handler = messageHandlerFor(panel);
    const statusItem = canvasUpdateStatusItemFor();
    const currentTooltip = () => surfaceFeedbackTextFor(document.uri.toString());
    const progress = () => panel.webview.postMessage.mock.calls
      .map(([message]) => message as { type?: string; documentVersion?: number; generation?: number })
      .filter(message => message.type === "canvasUpdateProgress" && message.documentVersion === document.version);
    const graph = {
      revision: authority.graphRevision,
      rootDocumentId: hostDocumentUri,
      rootSource: { kind: "root-current" as const, documentId: hostDocumentUri, normalizedSource: source, sourceRevision: authority.sourceRevision },
      valid: true,
      nodes: [],
      edges: [],
      dependencyFingerprints: [],
      diagnostics: []
    };
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    const initialGeneration = progress()[0]!.generation!;

    publishVscodeMultiDocumentGraphPublication(document.uri.toString(), {
      type: "multiDocumentGraphPublication",
      status: "unavailable",
      documentVersion: document.version,
      hostDocumentUri,
      graph: null
    });
    expect(currentTooltip()).toContain("Current Canvas geometry is unavailable.");
    expect(statusItem.text).not.toContain("$(sync~spin)");

    publishVscodeMultiDocumentGraphPublication(document.uri.toString(), {
      type: "multiDocumentGraphPublication",
      status: "current",
      documentVersion: document.version,
      hostDocumentUri,
      graph
    });
    const recoveredGeneration = progress().at(-1)!.generation!;
    expect(recoveredGeneration).toBeGreaterThan(initialGeneration!);
    expect(currentTooltip()).not.toContain("Current Canvas geometry is unavailable.");
    expect(statusItem.text).toContain("$(sync~spin)");

    const frameIdentity = {
      documentVersion: document.version,
      updateGeneration: recoveredGeneration,
      sourceRevision: authority.sourceRevision,
      graphIdentity: { hostDocumentUri, graphRevision: authority.graphRevision, sourceRevision: authority.sourceRevision },
      evaluationRevision: authority.graphRevision,
      evaluationRequestRevision: 24
    };
    await handler({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: document.version,
      presentationId: 1,
      graphIdentity: frameIdentity.graphIdentity,
      canvasUpdate: { generation: recoveredGeneration, frameIdentity },
      diagnostics: []
    });
    await handler({ type: "canvasFrameDrawn", ...frameIdentity });
    expect(statusItem.visible).toBe(false);

    publishVscodeMultiDocumentGraphPublication(document.uri.toString(), {
      type: "multiDocumentGraphPublication",
      status: "unavailable",
      documentVersion: document.version,
      hostDocumentUri,
      graph: null
    });
    expect(currentTooltip()).toContain("Current Canvas geometry is unavailable.");
    const terminalGeneration = progress().at(-1)!.generation!;
    expect(terminalGeneration).toBeGreaterThan(recoveredGeneration);

    publishVscodeMultiDocumentGraphPublication(document.uri.toString(), {
      type: "multiDocumentGraphPublication",
      status: "current",
      documentVersion: document.version,
      hostDocumentUri,
      graph
    });
    const retriedGeneration = progress().at(-1)!.generation!;
    expect(retriedGeneration).toBeGreaterThan(terminalGeneration);
    expect(statusItem.text).toContain("$(sync~spin)");
    const retriedFrame = { ...frameIdentity, updateGeneration: retriedGeneration };
    await handler({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: document.version,
      presentationId: 2,
      graphIdentity: retriedFrame.graphIdentity,
      canvasUpdate: { generation: retriedGeneration, frameIdentity: retriedFrame },
      diagnostics: []
    });
    await handler({ type: "canvasFrameDrawn", ...retriedFrame });
    expect(statusItem.visible).toBe(false);
  });

  it("sends Canvas-open config before the source snapshot and ignores foreign frame acknowledgements", async () => {
    const directory = await mkdtemp(join(tmpdir(), "nuinui-canvas-open-extension-test-"));
    const document = documentFor("/tmp/canvas-open.nui", "file:///tmp/canvas-open.nui", "nui 1\npoint A = coordinate(x: 0, y: 0)");
    const config = {
      schemaVersion: 2,
      runId: "run-1",
      resultPath: join(directory, "result.json"),
      statusPath: join(directory, "status.json"),
      mode: "cold",
      warmupCount: 0,
      measuredSampleCount: 1,
      panelTimeoutMs: 60_000,
      hostTimeoutMs: 120_000,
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
    process.env.NUINUICAD_VSCODE_CANVAS_OPEN_CAPTURE_CONFIG = JSON.stringify(config);
    let panel: TestPanel | undefined;
    try {
      setup(false, editorFor(document), [document]);
      panel = mocks.panels[0];
      expect(panel).toBeDefined();
      if (!panel) throw new Error("Canvas-open panel did not start");
      await messageHandlerFor(panel)({ type: "webviewReady" });
      const postedMessages = panel.webview.postMessage.mock.calls.map(([message]) => message as { type?: string });
      const configIndex = postedMessages.findIndex((message) => message.type === "canvasOpenCaptureConfig");
      const sourceIndex = postedMessages.findIndex((message) => message.type === "replaceTextDocument");
      expect(configIndex).toBeGreaterThanOrEqual(0);
      expect(sourceIndex).toBeGreaterThan(configIndex);

      await messageHandlerFor(panel)({
        type: "canvasOpenFrameAcknowledgement",
        acknowledgement: {
          runId: "foreign-run",
          openId: "foreign-open",
          documentToken: "foreign-document",
          mode: "cold",
          phase: "measured",
          sampleIndex: 0,
          documentVersion: 1,
          sourceRevision: 1,
          graphRevision: 1,
          rustEvaluationRequestId: 1,
          evaluationRequestRevision: 1,
          runtimeElementCount: 1,
          computedGeometryCount: 1,
          drawablePrimitiveCount: 1,
          webviewElapsedMs: 1,
          webviewUserAgent: "test",
          renderSurface: { cssWidthPx: 1, cssHeightPx: 1, backingWidthPx: 1, backingHeightPx: 1, devicePixelRatio: 1 },
          phaseEvidence: { clockOrigin: "webview", events: [] }
        }
      });
      expect(mocks.executeCommand.mock.calls.some(([command]) => command === "workbench.action.quit")).toBe(false);
    } finally {
      panel?.dispose();
      delete process.env.NUINUICAD_VSCODE_CANVAS_OPEN_CAPTURE_CONFIG;
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("registers the native Outline without a custom Elements tree (#1708)", () => {
    const context = setup();

    expect(mocks.documentSymbolRegistrations).toHaveLength(1);
    expect(context.subscriptions).toContain(mocks.documentSymbolRegistrations[0]!.disposable);
    expect(mocks.registerTreeDataProvider).not.toHaveBeenCalled();
  });

  it("registers the standard file-backed nui Signature Help provider", () => {
    setup();

    expect(mocks.signatureHelpRegistrations).toHaveLength(1);
    expect(mocks.signatureHelpRegistrations[0]).toMatchObject({
      selector: { language: "nui", scheme: "file" },
      triggerCharacters: ["(", ",", ":"]
    });
  });

  it("publishes Module diagnostic related information through the current document URI", () => {
    const source = [
      "nui 1",
      "module M(required: number) {",
      "}",
      "instance Use = M()"
    ].join("\n");
    const document = documentFor("/tmp/related.nui", "file:///tmp/related.nui", source);
    setup(false, editorFor(document), [document]);

    const published = mocks.diagnosticCollections[0]!.set.mock.calls.at(-1)?.[1] as Array<{
      code?: string | number;
      relatedInformation?: Array<{
        message: string;
        location: { uri: unknown; range: { start: MockPosition; end: MockPosition } };
      }>;
    }>;
    const missing = published.find((item) => item.code === "module-missing-argument");

    expect(missing).toBeDefined();
    expect(missing?.relatedInformation).toHaveLength(1);
    expect(missing?.relatedInformation?.[0]).toMatchObject({
      location: {
        uri: document.uri,
        range: {
          start: { line: 1, character: 9 },
          end: { line: 1, character: 17 }
        }
      }
    });
    expect(missing?.relatedInformation?.[0]?.message).toEqual(expect.any(String));
  });

  it.each(["instance before building", "instance during building", "local line", "publication reentry"])(
    "#1841 settles a Canvas edit with %s",
    async (focus) => {
      const directory = await mkdtemp(join(realpathSync(tmpdir()), "nuinui-1841-canvas-"));
      const rootPath = join(directory, "root.nui");
      const source = [
        "nui 1", 'import "./library.nui" as lib', 'import "./other.nui" as other',
        "instance Bodice = lib::Panel()", "line Local = segment(start: (0, 40), end: (150, 40))"
      ].join("\n");
      const panelSource = (x: number, y: number) =>
        `nui 1\nexport module Panel() {\n  export line Waist = segment(start: (0, ${y}), end: (${x}, ${y}))\n}`;
      const document = documentFor(rootPath, `file://${rootPath}`, source);
      const uri = document.uri.toString();
      const editor = editorFor(document);
      const host = createVscodeModuleMultiDocumentHost();
      const documentRef = document as unknown as vscode.TextDocument;
      const phases: VscodeMultiDocumentGraphPhaseEvent[] = [];
      const observer = observeVscodeMultiDocumentGraphPhases(event => {
        if (event.documentUri !== uri) return;
        phases.push(event);
        // Bound the feedback if the old implementation repeatedly enters the Source consumer.
        if (phases.filter(phase => phase.name === "graphBuildStarted" && phase.documentVersion === 2).length >= 6) {
          mocks.activeTextEditor = null;
        }
      });
      let panel: TestPanel | undefined;
      const reentrantRequests: Array<ReturnType<typeof host.languageSemanticSnapshotFor>> = [];
      try {
        await Promise.all([
          writeFile(join(directory, "library.nui"), panelSource(10, 0)),
          writeFile(join(directory, "other.nui"), panelSource(60, -40))
        ]);
        setup(false, editor, [document], undefined, () => host.start());
        panel = openPanelFor(editor);
        const canvas = panel;
        const handle = messageHandlerFor(canvas);
        await handle({ type: "webviewReady" });
        await vi.waitFor(() => expect(host.canvasOpenMeasurementAuthorityFor(documentRef)?.graphValid).toBe(true));
        const first = await host.languageSemanticSnapshotFor(documentRef);
        expect(first).toMatchObject({ documentVersion: 1, sourceText: source });

        canvas.webview.postMessage.mockClear();
        if (focus === "publication reentry") {
          const statuses = new Set<string>();
          canvas.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
            if (message.type === "multiDocumentGraphPublication" && message.documentVersion === 2 &&
                !statuses.has(message.status)) {
              statuses.add(message.status);
              reentrantRequests.push(host.languageSemanticSnapshotFor(documentRef));
            }
            return Promise.resolve(true);
          });
        }
        document.version = 2;
        document.isDirty = true;
        const edited = source + "\ninstance Extra = other::Panel()";
        document.setSourceText(edited);
        const focusAt = (name: string) => {
          const position = document.positionAt(edited.indexOf(name));
          editor.selection = { anchor: position, active: position, start: position, end: position };
        };
        focusAt(focus === "instance before building" ? "other::Panel" : "Local");
        emitDocumentChange(document);
        if (focus === "instance during building") focusAt("other::Panel");
        await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: 2 });

        const messages = () => canvas.webview.postMessage.mock.calls.map(([message]) => message as ExtensionToVscodeMessage);
        const editedPhases = () => phases.filter(phase => phase.documentVersion === 2);
        await vi.waitFor(() => {
          expect(editedPhases().filter(phase => phase.name === "graphBuildStarted")).toHaveLength(1);
          expect(messages()).toContainEqual(expect.objectContaining({
            type: "multiDocumentGraphPublication", status: "current", documentVersion: 2,
            graph: expect.objectContaining({ valid: true })
          }));
        });
        const current = host.canvasOpenMeasurementAuthorityFor(documentRef);
        expect(current).toMatchObject({ documentVersion: 2, graphValid: true });
        expect(editedPhases().map(phase => phase.name)).toEqual(["graphBuildStarted", "currentGraphPrepared"]);
        const publications = messages().filter(message => message.type === "multiDocumentGraphPublication");
        expect(publications.map(message => message.status)).toEqual(["building", "building", "current"]);
        const publication = publications.at(-1);
        if (publication?.status !== "current" || !publication.canvasRuntime || !current) throw new Error("missing Canvas graph");
        expect(publication.graph.rootSource.normalizedSource).toBe(edited);
        expect(publication.graph.diagnostics).toEqual([]);
        expect(publication.canvasRuntime.preparedRustEvaluation.rustEligible).toBe(true);
        const { input } = publication.canvasRuntime.preparedRustEvaluation;
        const evaluation = evaluateElementsReference(input.elements);
        expect([...evaluation.computedGeometry.values()]).toContainEqual(expect.objectContaining({
          kind: "line", length: 60, start: expect.objectContaining({ x: 0, y: -40 }),
          end: expect.objectContaining({ x: 60, y: -40 })
        }));
        const progress = messages().filter(message => message.type === "canvasUpdateProgress").at(-1);
        expect(progress).toMatchObject({ documentVersion: 2 });
        expect(canvasUpdateStatusItemFor().text).toContain("$(sync~spin)");
        const frame = {
          documentVersion: 2, updateGeneration: progress!.generation, sourceRevision: current.sourceRevision,
          graphIdentity: { hostDocumentUri: current.rootDocumentId, graphRevision: current.graphRevision, sourceRevision: current.sourceRevision },
          evaluationRevision: 1, evaluationRequestRevision: 1
        };
        await handle({
          type: "surfaceDiagnosticsPublication", surface: "canvas", documentVersion: 2,
          presentationId: 1, graphIdentity: frame.graphIdentity,
          canvasUpdate: { generation: frame.updateGeneration, frameIdentity: frame }, diagnostics: []
        });
        await handle({ type: "canvasFrameDrawn", ...frame });
        expect(canvasUpdateStatusItemFor().text).not.toContain("$(sync~spin)");
        const stable = await Promise.all([host.languageSemanticSnapshotFor(documentRef), host.languageSemanticSnapshotFor(documentRef)]);
        expect(stable).toEqual([expect.objectContaining({ graphRevision: current.graphRevision }),
          expect.objectContaining({ graphRevision: current.graphRevision })]);
        if (focus === "publication reentry") {
          expect(await Promise.all(reentrantRequests)).toEqual([
            expect.objectContaining({ graphRevision: current.graphRevision }),
            expect.objectContaining({ graphRevision: current.graphRevision })
          ]);
        }
        expect(editedPhases().map(phase => phase.name)).toEqual(["graphBuildStarted", "currentGraphPrepared"]);
      } finally {
        observer.dispose();
        panel?.dispose();
        host.dispose();
        await Promise.allSettled(reentrantRequests);
        await rm(directory, { recursive: true, force: true });
      }
    }
  );

  it("#1841 opens an imported Canvas without automatically constructing a search index", async () => {
    const directory = await mkdtemp(join(realpathSync(tmpdir()), "nuinui-1841-canvas-index-"));
    const rootPath = join(directory, "root.nui");
    const source = issue1654CaseCSource;
    const document = documentFor(rootPath, `file://${rootPath}`, source);
    const editor = editorFor(document);
    const host = createVscodeModuleMultiDocumentHost();
    const builds = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
    builds.mockClear();
    let panel: TestPanel | undefined;
    try {
      await writeFile(join(directory, "probe.nui"), issue1654ProbeSource);
      setup(false, editor, [document], undefined, () => host.start());
      panel = openPanelFor(editor);
      const canvas = panel;
      canvas.webview.asWebviewUri = uri => `https://file.vscode-resource.test${new URL(String(uri)).pathname}`;
      await messageHandlerFor(canvas)({ type: "webviewReady" });
      await vi.waitFor(() => expect(canvas.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "replaceTextDocument", documentVersion: document.version,
        imageResources: { "./reference.png": expect.stringContaining("/reference.png") }
      })));
      expect(builds).toHaveBeenCalledTimes(0);

      const selection = document.positionAt(source.indexOf("probe::Probe") + "probe::".length);
      const explicit = await host.provideDefinition(document as unknown as vscode.TextDocument, selection);
      expect(explicit).toMatchObject({ handled: true, value: [{ targetUri: { fsPath: join(directory, "probe.nui") } }] });
      expect(builds).toHaveBeenCalledTimes(1);
    } finally {
      builds.mockClear();
      panel?.dispose();
      host.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it.each([
    { gesture: "button overlap", useEnter: false, overlap: true },
    { gesture: "button chooses Use.end instead of coincident Base", useEnter: false, overlap: true, derived: true },
    { gesture: "Enter overlap", useEnter: true, overlap: true },
    { gesture: "Enter single control", useEnter: true, overlap: false },
    { gesture: "Enter new Canvas", useEnter: true, overlap: true, newlyOpened: true },
    { gesture: "Enter after focused Base row click",
      useEnter: true, overlap: true, newlyOpened: true, followRealFocus: true },
    { gesture: "Enter after same-document caret move", useEnter: true, overlap: true, caretMove: true },
    { gesture: "polar button overlap", useEnter: false, overlap: true, polar: true },
    { gesture: "polar Enter after same-document split focus", useEnter: true, overlap: true, polar: true, caretMove: true, split: true },
    { gesture: "polar Enter after native Canvas return", useEnter: true, overlap: true, polar: true, caretMove: true, nativeReturn: true },
    { gesture: "native Canvas return after document invalidation", useEnter: true, overlap: true, nativeReturn: true, invalidate: "document" },
    { gesture: "cancel before delayed started acknowledgement", useEnter: true, overlap: true, holdStart: true },
    { gesture: "panel closes before delayed started acknowledgement", useEnter: true, overlap: true, holdStart: true, closeStart: "panel" },
    { gesture: "same URI reopens before delayed started acknowledgement", useEnter: true, overlap: true, holdStart: true, closeStart: "reopen" },
    { gesture: "local authority loss before old started announcement", useEnter: true, overlap: true, holdStart: true, rendererLost: true },
    { gesture: "invalidation observed before checked ACK", useEnter: true, overlap: true, holdStart: true, rendererLost: true, holdChecked: true },
    { gesture: "checked ACK precedes later invalidation in FIFO order", useEnter: true, overlap: true, holdStart: true, rendererLost: true, holdChecked: true, checkedFirst: true },
    { gesture: "Esc retires Pick and restores Source", useEnter: true, overlap: true, cancel: true },
    { gesture: "source edit retires started Pick", useEnter: true, overlap: true, invalidate: "edit" },
    { gesture: "other text document retires started Pick", useEnter: true, overlap: true, invalidate: "document" }
  ])("#1914 actual Host and Canvas confirmation: $gesture", async ({ useEnter, overlap, gesture, newlyOpened, caretMove, polar, split, holdStart, cancel, invalidate, derived, rendererLost, holdChecked, closeStart, checkedFirst, followRealFocus, nativeReturn }) => {
    const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-1914-overlap-"));
    const path = join(folder, "convert.nui");
    const source = [
      "nui 1", "point Base = coordinate(x: 10, y: 20)", "point Target = coordinate(x: 13, y: 24)",
      overlap ? "point Other = coordinate(x: 16, y: 28)" : "point Other = coordinate(x: 80, y: 80)", ...(overlap ? ["line Use = segment(start: Target, end: Base)"] : []), ""
    ].join("\n");
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    const targetName = derived ? "Other" : "Target";
    const caret = doc.positionAt(source.indexOf(targetName));
    editor.selection = { active: caret, anchor: caret, start: caret, end: caret };
    editor.edit.mockImplementation(async (apply) => {
      const replacements: { from: number; to: number; text: string }[] = [];
      apply({
        replace: (range: vscode.Range, replacement: string) => {
          replacements.push({ from: doc.offsetAt(range.start), to: doc.offsetAt(range.end), text: replacement });
        },
        insert: () => { throw new Error("unexpected native insertion"); }
      });
      if (!replacements.length) throw new Error("native edit emitted no edits");
      let updated = doc.getText();
      for (const edit of replacements.sort((a,b) => b.from - a.from)) {
        updated = updated.slice(0, edit.from) + edit.text + updated.slice(edit.to);
      }
      doc.setSourceText(updated);
      doc.version += 1;
      doc.isDirty = true;
      emitDocumentChange(doc, undefined, replacements);
      return true;
    });
    const host = createVscodeModuleMultiDocumentHost();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    const previousApi = vscodeWebviewApi();
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, width: 500, height: 400, right: 500, bottom: 400, toJSON: () => ({})
    } as DOMRect);
    const ctx = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, {
      get: (_target, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
      set: () => true
    }) as CanvasRenderingContext2D);
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const incoming: VscodeToExtensionMessage[] = [];
    const outgoing: ExtensionToVscodeMessage[] = [];
    const jobs = new Set<Promise<unknown>>();
    const errors: unknown[] = [];
    let panel: TestPanel | undefined;
    let mounted: ReturnType<typeof render> | undefined;
    const documentFocus = nativeReturn ? vi.spyOn(window.document, "hasFocus").mockReturnValue(false) : undefined;
    try {
      await writeFile(path, source);
      mocks.evaluateRust = rust.evaluateInput;
      setup(false, editor, [doc], undefined, () => host.start());
      const command = commandHandlerFor(polar
        ? "nuinuiCAD.convertPointToAngleDistanceOffset" : "nuinuiCAD.convertPointToXYOffset")!;
      mocks.showQuickPick.mockImplementation(async (items: readonly { kind?: string }[]) => items.find(item => item.kind === "canvas"));
      let opening: Promise<unknown> | undefined;
      if (newlyOpened) {
        opening = Promise.resolve(command());
        await vi.waitFor(() => expect(mocks.panels.at(-1)).toBeDefined());
        panel = mocks.panels.at(-1);
      } else panel = openPanelFor(editor);
      if (!panel) throw Error("native command did not open a Canvas");
      const canvasPanel = panel;
      canvasPanel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
        outgoing.push(message);
        const data = JSON.parse(JSON.stringify(message));
        queueMicrotask(() => act(() => window.dispatchEvent(new MessageEvent("message", { data }))));
        return Promise.resolve(true);
      });
      let delayedStart: VscodeToExtensionMessage | undefined;
      let lostAuthority: VscodeToExtensionMessage | undefined;
      const sendToHost = (message: VscodeToExtensionMessage) => {
        for (const [handler] of canvasPanel.webview.onDidReceiveMessage.mock.calls) {
          const task = Promise.resolve().then(() => handler(JSON.parse(JSON.stringify(message))))
            .catch(error => { errors.push(error); });
          jobs.add(task);
          void task.then(() => jobs.delete(task));
        }
      };
      const api: VscodeWebviewApi = { postMessage: message => {
        incoming.push(message);
        if (holdStart && message.type === "coordinatePointConversionStarted" &&
            (holdChecked ? message.checked === true : !message.checked)) delayedStart = message;
        else if (rendererLost && message.type === "coordinatePointConversionInvalidated") lostAuthority = message;
        else sendToHost(message);
      } };
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
      setVscodeWebviewApi(api);
      const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
        "../../src/vscode/VSCodeApp.tsx?issue1914-exact-overlap"
      );
      mounted = render(createElement(VSCodeApp, { api }));
      const viewport = mounted.container.querySelector<HTMLDivElement>("[data-canvas-viewport='true']")!;
      expect(viewport).toBeTruthy();
      Object.assign(viewport, { setPointerCapture: vi.fn(), hasPointerCapture: () => false, releasePointerCapture: vi.fn() });
      await vi.waitFor(() => expect(incoming).toContainEqual(expect.objectContaining({ type: "canvasFrameDrawn", documentVersion: 1 })));
      // VS Code has the original Source editor/caret at the command boundary.
      mocks.activeTabInput = new mocks.TabInputText(doc.uri);
      await act(async () => { await (opening ?? command()); });
      await vi.waitFor(() => expect(useCadUiStore.getState().activePickModeSession).not.toBeNull());
      if (documentFocus) {
        await act(async () => {
          documentFocus.mockReturnValue(true);
          window.dispatchEvent(new FocusEvent("focus"));
          await Promise.all([...jobs]);
        });
        expect(window.document.activeElement).toBe(viewport);
      }
      expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
      const start = outgoing.find(m => m.type === "coordinatePointConversionStart");
      expect(start).toMatchObject({ origin: "source", canvasBasePick: true, documentVersion: 1 });
      const started = () => incoming.find(m => m.type === "coordinatePointConversionStarted");
      const focusReveals = () => canvasPanel.reveal.mock.calls.filter(([, preserveFocus]) => preserveFocus === false);
      if (holdStart) {
        await vi.waitFor(() => expect(delayedStart).toMatchObject({
          type: "coordinatePointConversionStarted", requestId: start?.requestId,
          ...(holdChecked ? { checked: true } : {})
        }));
        expect(focusReveals()).toHaveLength(0);
        const otherCaret = doc.positionAt(source.indexOf("Other"));
        await act(async () => {
          if (closeStart === "panel") {
            for (const [onDispose] of canvasPanel.onDidDispose.mock.calls) onDispose();
          } else if (closeStart === "reopen") {
            mocks.textDocuments = [];
            emitDocumentClose(doc);
            const reopened = documentFor(path, doc.uri.toString(), source);
            mocks.textDocuments = [reopened];
            emitDocumentOpen(reopened);
          } else if (rendererLost) {
            // Loss of exact renderer authority without any Source/Host document change.
            const state = useCadDocumentStore.getState();
            useCadDocumentStore.setState({ previewElements: [...state.elements] });
          } else {
            editor.selection = { active: otherCaret, anchor: otherCaret, start: otherCaret, end: otherCaret };
            for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor });
          }
        });
        if (rendererLost) {
          await vi.waitFor(() => expect(lostAuthority).toMatchObject({
            type: "coordinatePointConversionInvalidated", requestId: start?.requestId, documentVersion: 1
          }));
          if (holdChecked && !checkedFirst) {
            await act(async () => { sendToHost(lostAuthority!); await Promise.all([...jobs]); });
          }
        }
        await act(async () => {
          sendToHost(delayedStart!);
          await Promise.all([...jobs]);
        });
        if (rendererLost && !holdChecked) {
          // Challenge delivered after the renderer has retired it cannot yield a positive reply.
          await vi.waitFor(() => expect(outgoing).toContainEqual(expect.objectContaining({
            type: "coordinatePointConversionCheckStarted", requestId: start?.requestId
          })));
          expect(incoming.some(m => m.type === "coordinatePointConversionStarted" && m.checked)).toBe(false);
          await act(async () => { sendToHost(lostAuthority!); await Promise.all([...jobs]); });
        }
        if (checkedFirst) {
          // The approved boundary permits the one reveal from the last
          // confirmed observation until the Host receives the retirement.
          expect(focusReveals()).toHaveLength(1);
          expect(useCadUiStore.getState().activePickModeSession).toBeNull();
          await act(async () => {
            sendToHost(lostAuthority!);
            await Promise.all([...jobs]);
            sendToHost(delayedStart!);
            viewport.focus();
            fireEvent.keyDown(viewport, { key: "Enter" });
            await Promise.all([...jobs]);
          });
          expect(focusReveals()).toHaveLength(1);
          expect(incoming.some(m => m.type === "canvasCommit")).toBe(false);
        } else expect(focusReveals()).toHaveLength(0);
        if (closeStart !== "panel") expect(useCadUiStore.getState().activePickModeSession).toBeNull();
        expect(editor.edit).not.toHaveBeenCalled();
        expect(doc.getText()).toBe(source);
        return;
      }
      await vi.waitFor(() => expect(focusReveals()).toHaveLength(1));
      expect(started()).toMatchObject({ requestId: start?.requestId, documentVersion: 1, sourceStatementIndex: derived ? 3 : 2 });
      await act(async () => {
        sendToHost(started()!);
        await Promise.all([...jobs]);
      });
      expect(focusReveals()).toHaveLength(1);
      const base = worldToScreen({ x: 10, y: 20 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
      await act(async () => {
        fireEvent.pointerDown(viewport, { button: 0, buttons: 1, clientX: base.x, clientY: base.y, pointerId: 1914 });
        fireEvent.pointerUp(viewport, { button: 0, buttons: 0, clientX: base.x, clientY: base.y, pointerId: 1914 });
      });
      if (overlap) {
        const rows = Array.from(mounted.container.querySelectorAll(".measurement-candidate-menu [role='menuitem']"));
        expect(rows.map(row => row.textContent)).toEqual(expect.arrayContaining(["Base", expect.stringMatching(/^Use\./)]));
        const row = rows.find(row => derived ? /^Use\./.test(row.textContent ?? "") : row.textContent === "Base") as HTMLButtonElement;
        await act(async () => {
          if (followRealFocus) {
            // jsdom does not run the native mouse-down default focus action.
            row.focus();
            expect(window.document.activeElement).toBe(row);
          }
          fireEvent.click(row);
        });
      }
      const draft = useCadUiStore.getState().activePickModeSession?.draft;
      expect(draft).toHaveLength(1);
      const baseId = useCadDocumentStore.getState().elements.find(e => e.name === (derived ? "Use" : "Base"))!.id;
      expect(draft?.[0]).toMatchObject({ kind: "point", anchor: derived
        ? { mode: "derived", elementId: baseId, pointKey: "end" }
        : { mode: "reference", pointId: baseId } });
      if (draft?.[0]?.kind === "point" && draft[0].sourceReference) {
        expect(draft[0].sourceReference).toMatchObject(derived ? { base: "Use", pointKey: "end" } : { base: "Base" });
      }
      expect(incoming.filter(m => m.type === "canvasCommit")).toHaveLength(0);
      expect(doc.getText()).toBe(source);
      if (gesture === "Enter overlap" || nativeReturn) {
        const ready = incoming.find(m => m.type === "webviewAuthoritativeDocumentReady" && m.documentVersion === 1);
        expect(ready).toBeDefined();
        const count = outgoing.filter(m => m.type === "coordinatePointConversionStart").length;
        await act(async () => {
          sendToHost(ready!);
          window.dispatchEvent(new MessageEvent("message", { data: start }));
          await Promise.all([...jobs]);
        });
        expect(useCadUiStore.getState().activePickModeSession?.draft).toEqual(draft);
        expect(outgoing.filter(m => m.type === "coordinatePointConversionStart")).toHaveLength(count);
        expect(focusReveals()).toHaveLength(1);
      }
      if (invalidate) {
        const oldShows = mocks.showTextDocument.mock.calls.length;
        const edited = source + "// separate user change\n";
        await act(async () => {
          if (invalidate === "edit") {
            doc.setSourceText(edited);
            doc.version += 1;
            doc.isDirty = true;
            emitDocumentChange(doc);
          } else {
            const different = documentFor(join(folder,"other.nui"));
            const differentEditor = editorFor(different);
            mocks.textDocuments.push(different);
            mocks.activeTextEditor = differentEditor;
            mocks.activeTabInput = new mocks.TabInputText(different.uri);
            emitActiveEditorChange(differentEditor);
          }
          await Promise.all([...jobs]);
        });
        await act(async () => {
          sendToHost(started()!);
          await Promise.all([...jobs]);
        });
        expect(useCadUiStore.getState().activePickModeSession).toBeNull();
        if (documentFocus) {
          await act(async () => {
            documentFocus.mockReturnValue(false);
            viewport.blur();
            window.dispatchEvent(new FocusEvent("blur"));
            documentFocus.mockReturnValue(true);
            window.dispatchEvent(new FocusEvent("focus"));
            await Promise.all([...jobs]);
          });
          expect(window.document.activeElement).toBe(window.document.body);
          fireEvent.keyDown(window.document.body, { key: "Enter" });
          expect(incoming.filter(message => message.type === "canvasCommit")).toHaveLength(0);
        }
        expect(focusReveals()).toHaveLength(1);
        expect(mocks.showTextDocument).toHaveBeenCalledTimes(oldShows);
        expect(editor.edit).not.toHaveBeenCalled();
        expect(doc.getText()).toBe(invalidate === "edit" ? edited : source);
        return;
      }
      if (cancel) {
        const oldShows = mocks.showTextDocument.mock.calls.length;
        await act(async () => {
          viewport.focus();
          fireEvent.keyDown(viewport, { key: "Escape" });
          await Promise.all([...jobs]);
        });
        expect(useCadUiStore.getState().activePickModeSession).toBeNull();
        expect(mocks.showTextDocument).toHaveBeenCalledTimes(oldShows + 1);
        expect(mocks.showTextDocument).toHaveBeenLastCalledWith(doc, expect.objectContaining({
          selection: { active: caret, anchor: caret, start: caret, end: caret }, preserveFocus: false
        }));
        expect(editor.edit).not.toHaveBeenCalled();
        expect(doc.getText()).toBe(source);
        return;
      }
      if (useEnter) {
        if (caretMove) {
          const other = doc.positionAt(source.indexOf("Other"));
          await act(async () => {
            if (documentFocus) {
              documentFocus.mockReturnValue(false);
              viewport.blur();
              window.dispatchEvent(new FocusEvent("blur"));
            }
            const sameDocumentEditor = split ? editorFor(doc) : editor;
            if (split) {
              mocks.activeTextEditor = sameDocumentEditor;
              mocks.visibleTextEditors = [editor, sameDocumentEditor];
              emitActiveEditorChange(sameDocumentEditor);
            }
            sameDocumentEditor.selection = { active: other, anchor: other, start: other, end: other };
            for (const listener of mocks.selectionChangeListeners) listener({ textEditor: sameDocumentEditor });
            await Promise.all([...jobs]);
            mocks.activeTextEditor = editor; // Native edit bridge reuses the originating visible editor.
            if (split) emitActiveEditorChange(editor);
          });
          expect(useCadUiStore.getState().activePickModeSession?.draft).toEqual(draft);
        }
        mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.canvas");
        if (documentFocus) {
          expect(window.document.activeElement).toBe(window.document.body);
          const explicitInput = window.document.createElement("input");
          mounted.container.append(explicitInput);
          try {
            await act(async () => {
              explicitInput.focus();
              documentFocus.mockReturnValue(true);
              window.dispatchEvent(new FocusEvent("focus"));
              await Promise.all([...jobs]);
            });
            expect(window.document.activeElement).toBe(explicitInput);
            expect(incoming.filter(message => message.type === "canvasCommit")).toHaveLength(0);
            await act(async () => {
              documentFocus.mockReturnValue(false);
              explicitInput.blur();
              window.dispatchEvent(new FocusEvent("blur"));
              await Promise.all([...jobs]);
            });
          } finally {
            explicitInput.remove();
          }
          expect(window.document.activeElement).toBe(window.document.body);
          await act(async () => {
            documentFocus.mockReturnValue(true);
            window.dispatchEvent(new FocusEvent("focus"));
            await Promise.all([...jobs]);
          });
          expect.soft(window.document.activeElement, "native Canvas return should restore viewport focus").toBe(viewport);
        } else if (!followRealFocus) await act(async () => { viewport.focus(); });
        const keyboardTarget = window.document.activeElement;
        expect(keyboardTarget).not.toBeNull();
        if (followRealFocus) {
          expect.soft(keyboardTarget, "focus after the clicked row is removed").toBe(viewport);
        } else if (!documentFocus) expect(keyboardTarget).toBe(viewport);
        await act(async () => {
          fireEvent.keyDown(keyboardTarget!, { key: "Enter" });
          await Promise.all([...jobs]);
        });
      } else {
        const finish = Array.from(mounted.container.querySelectorAll("button")).find(el =>
          /Finish|選択を完了/.test(el.getAttribute("aria-label") ?? el.textContent ?? ""));
        expect(finish).toBeDefined();
        await act(async () => {
          fireEvent.click(finish!);
          if (gesture === "button overlap") fireEvent.click(finish!);
          await Promise.all([...jobs]);
        });
      }
      const writes = incoming.filter(m => m.type === "canvasCommit");
      const replies = outgoing.filter(m => m.type === "canvasCommitResult" || m.type === "coordinatePointConversionCancel");
      const confirmation = JSON.stringify({ gesture, draft, replies, active: window.document.activeElement?.className,
        pickAfter: useCadUiStore.getState().activePickModeSession?.draft, nativeEdits: editor.edit.mock.calls.length });
      expect(errors).toEqual([]);
      expect(writes, confirmation).toHaveLength(1);
      expect(writes[0]).toMatchObject({ expectedDocumentVersion: 1, coordinatePointConversionRequestId: start?.requestId });
      if (derived) {
        expect(writes[0]!.sourceText).toMatch(/point Other = offset\(\s*from: Use\.end,\s*dx: 6,\s*dy: 8/);
      } else if (polar) {
        expect(writes[0]!.sourceText).toMatch(/point Target = polar\(\s*from: Base,\s*angle: 53\.130102[0-9]*,\s*distance: 5/);
      } else {
        expect(writes[0]!.sourceText).toMatch(/point Target = offset\(\s*from: Base,\s*dx: 3,\s*dy: 4/);
      }
      await vi.waitFor(() => expect(editor.edit).toHaveBeenCalledTimes(1));
      expect(doc.getText()).toBe(writes[0]!.sourceText);
      const compiled = compileDslDocument(doc.getText());
      expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const target = compiled.document.elements.find(element => element.name === targetName)!;
      const geometry = evaluateElementsReference(compiled.document.elements,
        buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })).computedGeometry.get(target.id);
      expect(geometry).toMatchObject({ kind: "point" });
      if (geometry?.kind !== "point") throw Error("target did not evaluate as a point");
      expect(geometry.x).toBeCloseTo(derived ? 16 : 13, 9);
      expect(geometry.y).toBeCloseTo(derived ? 28 : 24, 9);
      expect(editor.edit.mock.calls[0]?.[1]).toEqual({ undoStopBefore: true, undoStopAfter: true });
      expect(doc.getText()).toContain(derived ? "point Target = coordinate(x: 13, y: 24)" :
        overlap ? "point Other = coordinate(x: 16, y: 28)" : "point Other = coordinate(x: 80, y: 80)");
      if (overlap) expect(doc.getText()).toContain("line Use = segment(start: Target, end: Base)");
      if (gesture === "Enter overlap" || nativeReturn) {
        const translated = doc.getText();
        for (const [bytes, reason] of [[source, 1], [translated, 2]] as const) {
          await act(async () => {
            doc.setSourceText(bytes);
            doc.version += 1;
            emitDocumentChange(doc, reason);
            await Promise.all([...jobs]);
          });
          await vi.waitFor(() => expect(useCadDocumentStore.getState().sourceText).toBe(bytes));
          expect(useCadUiStore.getState().activePickModeSession).toBeNull();
        }
        expect(editor.edit).toHaveBeenCalledTimes(1);
      }
    } finally {
      mounted?.unmount();
      await Promise.allSettled([...jobs]);
      panel?.dispose();
      host.dispose();
      await rust.dispose();
      if (previousApi) setVscodeWebviewApi(previousApi);
      documentFocus?.mockRestore();
      width.mockRestore(); height.mockRestore(); rect.mockRestore(); ctx.mockRestore();
      vi.unstubAllGlobals();
      await rm(folder, { recursive: true, force: true });
    }
  });

  it.each([
    { name: "#1761 imported", imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: ["Root::Out", "G1::I::Out", "G2::I::Out"] },
    { name: "#2035 imported ordinary Edge dirty dependency", imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, dirtyProbe: true, expected: ["Root::Edge", "G1::I::Edge", "G2::I::Edge"] },
    { name: "#2035 stale-graph ordinary F12", imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, dirtyProbe: true, graphReplacementProbe: true, expected: ["Root::Edge", "G1::I::Edge", "G2::I::Edge"] },
    { name: "#2035 imported ordinary notice retired on panel disposal", imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, dirtyProbe: true, disposeProbe: true, expected: ["Root::Edge", "G1::I::Edge", "G2::I::Edge"] },
    { name: "#2035 imported generated dirty dependency", imported: true, generated: true, identityOnly: false, localModule: false, rootOnly: false, dirtyProbe: true, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
    { name: "#2053 ordinary local Module", imported: false, generated: false, identityOnly: false, localModule: true, rootOnly: false, expected: ["Root::Out"] },
    { name: "#2053 ordinary overlap", imported: false, generated: false, identityOnly: false, localModule: false, rootOnly: false, overlapProbe: true, expected: ["Straight"] },
    { name: "#2053 generated overlap", imported: false, generated: true, identityOnly: false, localModule: false, rootOnly: false, overlapProbe: true, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
    { name: "#2086 no-selection shortcut", imported: false, generated: false, identityOnly: false, localModule: false, rootOnly: false, emptyCopyProbe: true, expected: ["Straight"] },
    { name: "#1761 standalone", imported: false, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: ["Straight"] },
    { name: "#1797 generated local", imported: false, generated: true, identityOnly: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
    { name: "#1797 generated identity-only (graph before Rust)", imported: false, generated: true, identityOnly: true, rustBeforeGraph: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
    { name: "#1797 generated identity-only (Rust before graph)", imported: false, generated: true, identityOnly: true, rustBeforeGraph: true, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
    { name: "#1797 generated local Module", imported: false, generated: true, identityOnly: false, localModule: true, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
    { name: "#1797 generated root-only graph", imported: false, generated: true, identityOnly: false, localModule: false, rootOnly: true, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
    { name: "#2091 ordinary graph caller in edited root", reuseInactiveDefinitionTab: true, imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: ["Root::Out", "G1::I::Out", "G2::I::Out"] },
    { name: "#2091 generated re-export F12", reuseInactiveDefinitionTab: true, imported: true, generated: true, identityOnly: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
    { name: "#1797 generated with saved dependency", imported: true, generated: true, identityOnly: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
    { name: "#1843 generated exact alias F12", aliasRoot: true, imported: true, generated: true, identityOnly: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
    { name: "#1843 ordinary exact alias F12", aliasRoot: true, imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: ["Root::Out", "G1::I::Out", "G2::I::Out"] }
  ])("real Canvas and registered Host copy: $name", async ({ imported, generated, identityOnly, rustBeforeGraph, localModule, rootOnly, overlapProbe, dirtyProbe, disposeProbe, graphReplacementProbe, aliasRoot, emptyCopyProbe, reuseInactiveDefinitionTab, expected }) => {
    const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-1761-host-webview-")));
    const canonicalRootPath = join(folder, "root.nui");
    const aliasDirectory = join(folder, "opened-alias");
    const rootPath = aliasRoot ? join(aliasDirectory, "root.nui") : canonicalRootPath;
    const libraryPath = join(folder, "library.nui");
    const facadePath = join(folder, "facade.nui");
    const library = rootOnly ? "nui 1\nexport record SeamSettings(width: number)\n" : generated ? [
      "nui 1", "export module M(y: number) {",
      "  for i in range(min: 0, max: 2, step: 1, showGenerated: true) carry xpos: number = 10 {",
      "    line PrivateMark = segment(start: (xpos, y), end: (xpos, y + 10))",
      "    next xpos = xpos + 10", "  }", "}", ""
    ].join("\n") : [
      "nui 1", "export module M(y: number) {",
      `  export line ${dirtyProbe ? "Edge" : "Out"} = segment(start: (0, y), end: (10, y))`,
      "  line Hidden = segment(start: (0, y + 7), end: (10, y + 7))", "}", ""
    ].join("\n");
    const ordinaryProbeLines = overlapProbe ? [
      "line OA = segment(start: (0, -20), end: (10, -20))", "line OB = segment(start: (0, -20), end: (10, -20))"
    ] : [];
    const generatedProbeLines = overlapProbe ? [
      "for j in range(min: 0, max: 1, step: 1, showGenerated: true) {",
      "  line Over = segment(start: (55, -20), end: (55, -10))", "}"
    ] : [];
    const source = generated ? [
      "nui 1", ...(imported || identityOnly || rootOnly ? ['import "./library.nui" as lib'] : []),
      ...(imported ? ['import "./facade.nui" as facade', "instance Private = lib::M(y: 40)", "instance Other = facade::M(y: 70)"] : []),
      ...(localModule ? [library.split("\n").slice(1).join("\n").replace("export module", "module"), "instance Local = M(y: 40)"] : []),
      ...(rootOnly ? ["const settings: lib::SeamSettings = lib::SeamSettings(width: 10)"] : []),
      "for i in range(min: 10, max: 30, step: 10, showGenerated: true) {",
      rootOnly ? "  line Mark = segment(start: (i, 0), end: (i, settings.width))" :
        "  line Mark = segment(start: (i, 0), end: (i, 10))", "}", ...generatedProbeLines, ""
    ].join("\n") : imported ? [
      "nui 1", 'import "./library.nui" as lib',
      ...(graphReplacementProbe ? ['import "./facade.nui" as ext'] : []),
      "instance Root = lib::M(y: 0)",
      "group G1 {", "  instance I = lib::M(y: 20)", "}",
      "group G2 {", "  instance I = lib::M(y: 40)", "}", ""
    ].join("\n") : localModule ? [
      "nui 1", library.split("\n").slice(1).join("\n").replace("export module", "module"),
      "instance Root = M(y: 0)", ""
    ].join("\n") : ["nui 1", "line Straight = segment(start: (0, 0), end: (10, 0))", ...ordinaryProbeLines, ""].join("\n");
    const graphHost = createVscodeModuleMultiDocumentHost();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    const evaluate = vi.fn(rust.evaluateInput);
    const graphTrace: VscodeMultiDocumentGraphPhaseEvent[] = [];
    const graphObserver = observeVscodeMultiDocumentGraphPhases(event => { graphTrace.push(event); });
    // Use the same sequence for real store transitions and wire/query observations.
    // Keep identities fixture-local and never put arbitrary source data in the trace.
    const observations: { order: number; kind: string; detail: object }[] = [];
    let eventOrder = 0;
    const observe = (kind: string, detail: object) => {
      if (observations.length === 64) observations.shift();
      observations.push({ order: ++eventOrder, kind, detail });
    };
    const objects = new WeakMap<object, number>();
    let objectId = 0;
    const idFor = (value: object | undefined): number | "unavailable" => {
      if (!value) return "unavailable";
      const known = objects.get(value);
      if (known !== undefined) return known;
      objects.set(value, ++objectId);
      return objectId;
    };
    type UiState = ReturnType<typeof useCadUiStore.getState>;
    const authority = (ui: UiState) => {
      const subject = ui.selectionSubject;
      const hiddenIds = ui.hiddenCanvasLayerIds;
      return {
        visibility: { object: idFor(hiddenIds), size: hiddenIds.size, sample: [...hiddenIds].slice(0, 12) },
        selection: {
          element: ui.selectedElementId, count: ui.selectedElementIds.length, sample: ui.selectedElementIds.slice(0, 12),
          subject: subject.kind === "generated" ? {
            kind: subject.kind, id: subject.generatedElementId, template: subject.templateElementId,
            ordinal: subject.ordinal, frame: idFor(subject.frame), visibilityToken: idFor(subject.visibilityToken)
          } : subject.kind === "binding" ? { kind: subject.kind, id: subject.bindingId } : { kind: subject.kind }
        }
      };
    };
    const observeSelected = <T extends { selectedElementId: string }, R>(query: (input: T) => R) =>
      (input: T): R => {
        const site = new Error().stack?.split("\n").find(line =>
          /[\\/](extension\.ts|VSCodeDrawingCanvas\.tsx):/.test(line));
        observe("query", { id: input.selectedElementId, site: site?.trim() ?? "unavailable", ...authority(useCadUiStore.getState()) });
        return query(input);
      };
    const originalGenerated = referencePickCandidatesModule.referencePickCandidateForSelectedGeneratedOccurrence;
    const originalOrdinary = referencePickCandidatesModule.referencePickCandidateForSelectedElement;
    const selectedQuery = generated
      ? vi.spyOn(referencePickCandidatesModule, "referencePickCandidateForSelectedGeneratedOccurrence")
        .mockImplementation(observeSelected(originalGenerated))
      : vi.spyOn(referencePickCandidatesModule, "referencePickCandidateForSelectedElement")
        .mockImplementation(observeSelected(originalOrdinary));
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
    } as DOMRect);
    const canvasContext = new Proxy({}, {
      get: (_target, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
      set: () => true
    }) as CanvasRenderingContext2D;
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(canvasContext);
    const previousResizeObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
    Object.defineProperty(globalThis, "ResizeObserver", {
      configurable: true, writable: true, value: class { observe() {} disconnect() {} }
    });
    let mounted: ReturnType<typeof render> | undefined;
    let panel: TestPanel | undefined;
    const previousApi = vscodeWebviewApi();
    const errors: unknown[] = [];
    const pending = new Set<Promise<void>>();
    let stopUiObservation: (() => void) | undefined;
    try {
      if (aliasRoot) {
        await symlink(folder, aliasDirectory, "dir");
        mocks.useRealCanonicalUris = true;
      }
      const dirtyF12Root = reuseInactiveDefinitionTab && !generated;
      await writeFile(rootPath, dirtyF12Root ? source.replace("lib::M(y: 0)", "lib::M(y: -10)") : source);
      if (aliasRoot) {
        expect(realpathSync(rootPath)).toBe(canonicalRootPath);
        expect(vscode.Uri.file(rootPath).toString()).not.toBe(vscode.Uri.file(canonicalRootPath).toString());
        expect(String(canonicalVscodeDocumentId(vscode.Uri.file(rootPath)))).toBe(vscode.Uri.file(canonicalRootPath).toString());
      }
      if (imported || identityOnly || rootOnly) await writeFile(libraryPath, library);
      if (generated && imported) await writeFile(facadePath, 'nui 1\nimport "./library.nui" as target\nexport target::M\n');
      const refreshDependency = "nui 1\nexport record Spare(width: number)\n";
      if (graphReplacementProbe) await writeFile(facadePath, refreshDependency);
      const document = documentFor(rootPath, `file://${rootPath}`, source);
      if (dirtyF12Root) document.isDirty = true;
      document.languageId = "nui";
      const editor = editorFor(document);
      mocks.evaluateRust = evaluate;
      mocks.writeReferenceClipboard.mockClear();
      setup(false, editor, [document], undefined, () => graphHost.start());
      panel = openPanelFor(editor);
      const handle = messageHandlerFor(panel);
      const toHost: VscodeToExtensionMessage[] = [];
      const toView: ExtensionToVscodeMessage[] = [];
      let orderIdentityOnlyStartup = identityOnly;
      const heldStartup: ExtensionToVscodeMessage[] = [];
      const isIdentityOnlyGraph = (m: ExtensionToVscodeMessage) =>
        m.type === "multiDocumentGraphPublication" && m.status === "current" && m.canvasRuntime?.identityOnly === true;
      type Confirm = Extract<ExtensionToVscodeMessage, { type: "canvasReferenceCopyConfirm" }>;
      const heldConfirm: Confirm[] = [];
      let holdConfirm = false;
      let holdDefinitionConfirm = false;
      let heldDefinitionConfirm: Extract<ExtensionToVscodeMessage, { type: "canvasGeneratedDefinitionConfirm" }> | undefined;
      type ProofResult = Extract<ExtensionToVscodeMessage, { type: "canvasReferenceCopyProofResult" }>;
      let heldProofResults: ProofResult[] | undefined;
      const deliveredProofGenerations: number[] = [];
      let holdDefinitionRequest = false;
      let heldOverlapFocusLost: ExtensionToVscodeMessage | undefined;
      let holdOverlapFocusLost = false;
      const heldDefinitionRequests: ExtensionToVscodeMessage[] = [];
      let heldGraphReplacementMessages: ExtensionToVscodeMessage[] | undefined;
      let holdOrdinaryDefinitionResponse = false;
      let heldOrdinaryDefinitionResponse: Extract<VscodeToExtensionMessage, { type: "canvasSourceDefinitionResult" }> | undefined;
      const postToView = (message: ExtensionToVscodeMessage) => {
        const data = JSON.parse(JSON.stringify(message));
        queueMicrotask(() => act(() => {
          window.dispatchEvent(new MessageEvent("message", { data }));
          if (message.type === "canvasReferenceCopyProofResult") deliveredProofGenerations.push(message.generation);
        }));
      };
      panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
        toView.push(message);
        if (heldGraphReplacementMessages) {
          heldGraphReplacementMessages.push(message);
          return Promise.resolve(true);
        }
        if (message.type === "canvasReferenceCopyProofResult") {
          observe("result", { generation: message.generation, leafCount: message.leaves.length });
        }
        if (heldProofResults && message.type === "canvasReferenceCopyProofResult" && message.leaves.length > 0) {
          heldProofResults.push(message);
          return Promise.resolve(true);
        }
        if (orderIdentityOnlyStartup && (rustBeforeGraph ? message.type === "multiDocumentGraphPublication" : message.type === "rustEvaluationResponse")) {
          heldStartup.push(message);
        } else if (holdConfirm && message.type === "canvasReferenceCopyConfirm") heldConfirm.push(message);
        else if (holdDefinitionConfirm && message.type === "canvasGeneratedDefinitionConfirm") heldDefinitionConfirm = message;
        else if (holdDefinitionRequest && message.type === "canvasSourceDefinitionRequest") heldDefinitionRequests.push(message);
        else if (holdOverlapFocusLost && message.type === "canvasOverlapFocusLost") heldOverlapFocusLost = message;
        else if (holdEmptyCheck && message.type === "canvasOperationRefusalCheck" &&
          message.reason === "no-copy-selection") heldEmptyCheck = message;
        else postToView(message);
        return Promise.resolve(true);
      });
      let holdEmptyCheck = false;
      let heldEmptyCheck: Extract<ExtensionToVscodeMessage, { type: "canvasOperationRefusalCheck" }> | undefined;
      let holdRefusalCheck = false;
      let delayedRefusal: Extract<VscodeToExtensionMessage, { type: "canvasOperationRefusalChecked" }> | undefined;
      let alterLocalProof: ((message: VscodeToExtensionMessage) => VscodeToExtensionMessage) | undefined;
      const api: VscodeWebviewApi = {
        postMessage: message => {
          toHost.push(message);
          if (holdOrdinaryDefinitionResponse && message.type === "canvasSourceDefinitionResult") {
            heldOrdinaryDefinitionResponse = message;
            return;
          }
          if (holdRefusalCheck && message.type === "canvasOperationRefusalChecked") {
            delayedRefusal = message;
            return;
          }
          if (message.type === "canvasReferenceCopyProof") {
            observe("proof", {
              generation: message.generation, retired: message.identity === null,
              id: message.identity?.runtimeElementId ?? "unavailable", ...authority(useCadUiStore.getState())
            });
          }
          const wire = alterLocalProof?.(message) ?? message;
          const request = handle(JSON.parse(JSON.stringify(wire))).catch(error => { errors.push(error); });
          pending.add(request);
          void request.then(() => pending.delete(request));
        }
      };
      setVscodeWebviewApi(api);
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
      stopUiObservation = useCadUiStore.subscribe((next, previous) => {
        const before = previous.hiddenCanvasLayerIds;
        const after = next.hiddenCanvasLayerIds;
        if (before === after && next.selectionSubject === previous.selectionSubject &&
            next.selectedElementId === previous.selectedElementId && next.selectedElementIds === previous.selectedElementIds) return;
        observe("ui", {
          visibilityReplaced: before !== after,
          membershipChanged: before !== after && (before.size !== after.size || [...before].some(id => !after.has(id))),
          previous: authority(previous), next: authority(next)
        });
      });
      const compileBefore = { ...copyCompilerTrace };
      // Keep the real renderer's module identity separate from the later
      // observation-only test, which deliberately mocks the Canvas.
      const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
        "../../src/vscode/VSCodeApp.tsx?issue1761-real-canvas"
      );
      mounted = render(createElement(VSCodeApp, { api }));
      const viewport = mounted.container.querySelector<HTMLElement>("[data-canvas-viewport='true']")!;
      expect(viewport).toBeTruthy();
      if (emptyCopyProbe) {
        expect(window.document.activeElement).toBe(window.document.body);
        // Real VS Code can give focus to the webview before a child owns it.
        vi.spyOn(window.document, "hasFocus").mockReturnValue(true);
      }
      Object.assign(viewport, { setPointerCapture: vi.fn(), hasPointerCapture: () => false, releasePointerCapture: vi.fn() });
      type Response = Extract<ExtensionToVscodeMessage, { type: "rustEvaluationResponse" }>;
      const readReadyResponse = () => vi.waitFor(() => {
        const state = useCadUiStore.getState();
        const eligible = generated ? state.generatedCanvasSelectionEligibility : state.canvasSelectionEligibleElementIds;
        // Initial local and graph-associated Rust replies can have the same
        // shape count and different IDs. Wait for the physically identified
        // shapes in the currently published selection boundary.
        const response = toView.findLast((m): m is Response => {
          if (m.type !== "rustEvaluationResponse") return false;
          const lines = (m.payload as EvaluationPayload).computedGeometry.filter(g => g.kind === "line");
          return lines.length === expected.length + (overlapProbe ? 2 : 0) +
            (imported ? (generated ? 6 : 3) : localModule ? (generated ? 3 : 1) : 0) &&
            expected.every((_, index) => lines.some(g => (generated
              ? g.start.x === 10 * (index + 1) && g.end.x === g.start.x && g.start.y === 0 && g.end.y === 10
              : g.start.x === 0 && g.end.x === 10 && g.start.y === 20 * index && g.end.y === g.start.y) &&
              eligible?.has(g.elementId)));
        });
        if (!response) throw new Error("Missing current selectable Canvas Rust result");
        return response;
      }, { timeout: 3_000 });
      let localFrameBeforeGraph: { id: string; frame: object; requestCount: number } | undefined;
      if (identityOnly) {
        await vi.waitFor(() => {
          expect(toView.some(isIdentityOnlyGraph)).toBe(true);
          expect(heldStartup.length).toBeGreaterThan(0);
        }, { timeout: 3_000 });
        if (rustBeforeGraph) {
          await vi.waitFor(() => {
            expect(toView.some(m => m.type === "rustEvaluationResponse" &&
              (m.payload as EvaluationPayload).computedGeometry.some(shape => shape.kind === "line"))).toBe(true);
          }, { timeout: 3_000 });
          // Flush the already-delivered real Rust reply before publishing any
          // Host graph messages, not merely before the next polling callback.
          await act(async () => { await Promise.resolve(); });
          await readReadyResponse();
          const first = useCadUiStore.getState().generatedCanvasSelectionEligibility?.values().next().value;
          expect(first).toBeDefined();
          localFrameBeforeGraph = {
            id: first!.generatedElementId, frame: first!.frame,
            requestCount: toHost.filter(m => m.type === "rustEvaluationRequest").length
          };
        }
        await act(async () => {
          orderIdentityOnlyStartup = false;
          for (const message of heldStartup.splice(0)) postToView(message);
          await Promise.resolve();
        });
      }
      const normalResponse = await readReadyResponse();
      if (localFrameBeforeGraph) {
        const current = useCadUiStore.getState().generatedCanvasSelectionEligibility?.get(localFrameBeforeGraph.id);
        expect(current).toBeDefined();
        expect(current!.frame).not.toBe(localFrameBeforeGraph.frame);
        expect(toHost.filter(m => m.type === "rustEvaluationRequest")).toHaveLength(localFrameBeforeGraph.requestCount);
      }
      const geometry = (normalResponse.payload as EvaluationPayload).computedGeometry.filter(g => g.kind === "line");
      const subjects = expected.map((literal, index) => {
        const x = generated ? 10 * (index + 1) : 5;
        const y = generated ? 5 : 20 * index;
        const line = geometry.find(g => g.kind === "line" && (generated
          ? g.start.x === x && g.end.x === x && g.start.y === 0 && g.end.y === 10
          : g.start.x === 0 && g.end.x === 10 && g.start.y === y && g.end.y === y));
        if (!line) throw new Error(`Missing actual Rust segment at (${x},${y})`);
        return { id: line.elementId, literal, x, y };
      });
      await vi.waitFor(() => {
        expect(subjects.every(subject => {
          const state = useCadUiStore.getState();
          return (generated ? state.generatedCanvasSelectionEligibility : state.canvasSelectionEligibleElementIds)?.has(subject.id);
        })).toBe(true);
      });
      await act(async () => { await Promise.all([...pending]); });
      const counts = () => ({
        ...copyCompilerTrace, graph: graphTrace.length, rust: evaluate.mock.calls.length,
        rustRequests: toHost.filter(m => m.type === "rustEvaluationRequest").length
      });
      const beforeCopy = counts(), beforeQueries = selectedQuery.mock.calls.length;
      expect(beforeCopy.webview).toBeGreaterThan(compileBefore.webview);
      expect(beforeCopy.host).toBeGreaterThan(compileBefore.host);
      expect(beforeCopy.graph).toBeGreaterThan(0);
      expect(beforeCopy.rust).toBeGreaterThan(0);
      const command = commandHandlerFor("nuinuiCAD.copyCanvasReference")!;
      const openAndChoose = async (literal: string, context?: object) => {
        await act(async () => { await (context ? command(context) : command()); });
        const popup = await screen.findByRole("tree", { name: "Copy Reference" });
        const leaf = await findCopyReferenceLeaf(popup, literal, "start");
        await act(async () => { fireEvent.click(leaf); });
      };
      const select = async (id: string) => {
        const subject = subjects.find(candidate => candidate.id === id)!;
        const point = worldToScreen({ x: subject.x, y: subject.y }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
        await act(async () => {
          fireEvent.pointerDown(viewport, { clientX: point.x, clientY: point.y, pointerId: 1, button: 0, buttons: 1 });
          fireEvent.pointerUp(viewport, { clientX: point.x, clientY: point.y, pointerId: 1, button: 0, buttons: 0 });
        });
        await vi.waitFor(() => expect(toHost).toContainEqual(expect.objectContaining({
          type: "canvasReferenceCopyProof", identity: expect.objectContaining({ runtimeElementId: id })
        })));
        await act(async () => { await Promise.all([...pending]); });
      };
      if (reuseInactiveDefinitionTab) {
        const target = geometry.find(g => g.kind === "line" && (generated
          ? g.start.x === 20 && g.start.y === 70 && g.end.y === 80
          : g.start.x === 0 && g.start.y === 0 && g.end.x === 10 && g.end.y === 0));
        if (!target) throw new Error("Missing actual evaluator caller geometry");
        await vi.waitFor(() => expect((generated ? useCadUiStore.getState().generatedCanvasSelectionEligibility
          : useCadUiStore.getState().canvasSelectionEligibleElementIds)?.has(target.elementId)).toBe(true));
        const hit = worldToScreen(generated ? { x: 20, y: 75 } : { x: 5, y: 0 },
          { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
        await act(async () => {
          fireEvent.pointerDown(viewport, { clientX: hit.x, clientY: hit.y, pointerId: 70, button: 0, buttons: 1 });
          fireEvent.pointerUp(viewport, { clientX: hit.x, clientY: hit.y, pointerId: 70, button: 0, buttons: 0 });
        });
        if (generated) expect(useCadUiStore.getState().selectionSubject).toMatchObject({
          kind: "generated", generatedElementId: target.elementId
        });
        else expect(useCadUiStore.getState().selectedElementId).toBe(target.elementId);
        const canvasInput = mocks.activeTabInput;
        const sourceTab = { input: new mocks.TabInputText(document.uri) };
        const other = documentFor(libraryPath, `file://${libraryPath}`, library);
        const otherEditor = editorFor(other);
        otherEditor.viewColumn = 3;
        editor.viewColumn = 3;
        const sourceGroup = Object.assign(mockTabGroup(3, true), {
          tabs: [{ input: new mocks.TabInputText(other.uri) }, sourceTab]
        });
        const canvasGroup = Object.assign(mockTabGroup(1, true), { tabs: [{ input: canvasInput }] });
        mocks.tabGroupsForDefinition = [sourceGroup, canvasGroup];
        const focusCanvas = () => {
          mocks.activeTabInput = canvasInput;
          mocks.activeTabColumn = 1;
          mocks.visibleTextEditors = [otherEditor];
          panel!.active = true;
          emitTabsChange();
          emitTabGroupsChange();
          emitPanelViewState(panel!);
        };
        const focusSource = () => {
          mocks.activeTextEditor = editor;
          mocks.activeTabInput = sourceTab.input;
          mocks.activeTabColumn = 3;
          panel!.active = false;
          emitTabsChange();
          emitTabGroupsChange();
          emitPanelViewState(panel!);
          emitActiveEditorChange(editor);
          return editor;
        };
        mocks.showTextDocument.mockImplementation(async (opened, options) =>
          opened === document && options.viewColumn === 3 ? focusSource() : undefined);
        const f12 = commandHandlerFor("nuinuiCAD.goToSourceDefinition")!;
        const beginNavigation = async () => {
          focusCanvas();
          fireEvent.contextMenu(viewport, { button: 2, clientX: 480, clientY: 380 });
          const context = JSON.parse(viewport.dataset.vscodeContext!);
          if (generated) expect(context).toMatchObject({ "nuinuiCAD.canvasCanDefineGeneratedSelection": true });
          const opens = mocks.showTextDocument.mock.calls.length;
          await act(async () => { await f12(context); });
          await vi.waitFor(() => expect(mocks.showTextDocument).toHaveBeenCalledTimes(opens + 1));
          expect(mocks.showTextDocument).toHaveBeenLastCalledWith(document, {
            viewColumn: 3, preserveFocus: false, preview: false
          });
        };
        const qualified = vi.spyOn(graphHost, "canvasSourceDefinitionFor");
        await beginNavigation();
        const pos = generated ? { line: 4, character: 25 } : { line: 2, character: 21 };
        expect(document.getText().split("\n")[pos.line]?.slice(pos.character, pos.character + 2)).toBe("M(");
        await vi.waitFor(() => expect(editor.selection.active).toMatchObject(pos));
        expect(editor.revealRange).toHaveBeenLastCalledWith(expect.objectContaining({ start: pos }), 1);
        expect(mocks.tabGroupsForDefinition).toEqual([sourceGroup, canvasGroup]);
        expect(sourceGroup.tabs[1]).toBe(sourceTab);
        if (!generated) {
          expect(document.isDirty).toBe(true);
          expect(await readFile(rootPath, "utf8")).toContain("M(y: -10)");
          const result = await qualified.mock.results.at(-1)?.value;
          expect(result).toMatchObject({ handled: true, value: {
            sourceIdentity: { kind: "root-current" },
            range: { from: source.indexOf("M(y: 0)"), to: source.indexOf("M(y: 0)") + 1 }
          } });
          expect(mocks.openTextDocument).not.toHaveBeenCalled();
          expect(errors).toEqual([]);
          return;
        }

        const selection = editor.selection;
        const reveals = editor.revealRange!.mock.calls.length;
        const unfolds = mocks.executeCommand.mock.calls.filter(([id]) => id === "editor.unfold").length;
        holdDefinitionConfirm = true;
        await beginNavigation();
        await vi.waitFor(() => expect(heldDefinitionConfirm).toBeDefined());
        const held = heldDefinitionConfirm!;
        await act(async () => {
          mocks.activeTabColumn = 4; // Same URI but another split, then return.
          emitTabGroupsChange();
          focusSource();
        });
        holdDefinitionConfirm = false;
        await act(async () => { postToView(held); await Promise.all([...pending]); });
        await vi.waitFor(() => expect(toHost).toContainEqual({
          type: "canvasGeneratedDefinitionConfirmation", requestId: held.requestId,
          generation: held.generation, current: true
        }));
        await act(async () => { await Promise.all([...pending]); });
        expect(editor.selection).toBe(selection);
        expect(editor.revealRange).toHaveBeenCalledTimes(reveals);
        expect(mocks.executeCommand.mock.calls.filter(([id]) => id === "editor.unfold")).toHaveLength(unfolds);
        mocks.showTextDocument.mockImplementationOnce(async () => { throw new Error("Native Source open failed"); });
        await beginNavigation();
        await act(async () => { await Promise.all([...pending]); });
        expect(editor.selection).toBe(selection);
        expect(editor.revealRange).toHaveBeenCalledTimes(reveals);
        expect(mocks.executeCommand.mock.calls.filter(([id]) => id === "editor.unfold")).toHaveLength(unfolds);
        // A visually identical replacement must not adopt a pending transfer.
        for (const change of ["tab", "group", "authority"]) {
          let finish!: () => void;
          mocks.showTextDocument.mockImplementationOnce(() => new Promise(resolve => {
            finish = () => resolve(focusSource());
          }));
          const confirms = toView.filter(m => m.type === "canvasGeneratedDefinitionConfirm").length;
          await beginNavigation();
          await vi.waitFor(() => expect(finish).toBeDefined());
          await act(async () => {
            if (change === "tab") sourceGroup.tabs[1] = { input: sourceTab.input };
            if (change === "group") {
              const replacement = Object.assign(mockTabGroup(3, true), { tabs: [...sourceGroup.tabs] });
              mocks.tabGroupsForDefinition = [replacement, canvasGroup];
            }
            if (change === "authority") {
              document.version++;
              document.setSourceText(source + "\n// unsaved change\n");
              emitDocumentChange(document);
            }
            emitTabsChange();
            emitTabGroupsChange();
            finish();
            await Promise.all([...pending]);
          });
          expect(toView.filter(m => m.type === "canvasGeneratedDefinitionConfirm")).toHaveLength(confirms);
          expect(editor.selection).toBe(selection);
          expect(editor.revealRange).toHaveBeenCalledTimes(reveals);
          expect(mocks.executeCommand.mock.calls.filter(([id]) => id === "editor.unfold")).toHaveLength(unfolds);
          sourceGroup.tabs[1] = sourceTab;
          mocks.tabGroupsForDefinition = [Object.assign(mockTabGroup(3, true), { tabs: sourceGroup.tabs }), canvasGroup];
        }
        expect(errors).toEqual([]);
        return;
      }

      if (emptyCopyProbe) {
        const id = "nuinuiCAD.copyCanvasReference";
        const manifest = JSON.parse(await readFile("vscode-extension/package.json", "utf8")).contributes as {
          keybindings: { command: string; key: string; mac: string; when: string; args?: unknown }[];
          commands: { command: string; enablement: string }[];
          menus: { commandPalette: { command: string; when: string }[]; "webview/context": { command: string; when: string }[] };
        };
        const binding = manifest.keybindings.find(item => item.command === id)!;
        const enablement = manifest.commands.find(item => item.command === id)!.enablement;
        const context = (editable = false, surface = "nuinuiCAD.canvas", input = false, terminal = false) => ({
          activeWebviewPanelId: surface, inputFocus: input, terminalFocus: terminal,
          nuinuiCAD: Object.fromEntries(["canvasCanCopyReference", "canvasCanExplainOverlap", "canvasCanExplainPrivateCopy",
            "canvasCanExplainEmptyCopy", "webviewEditableFocus"].map(key => [
            key, key === "webviewEditableFocus" ? editable : latestContextValueFor("nuinuiCAD." + key) === true
          ]))
        });
        const emptyGate = () => latestContextValueFor("nuinuiCAD.canvasCanExplainEmptyCopy") === true;
        const shortcut = () => runInNewContext(binding.when, context(), { timeout: 100 }) === true;
        const settle = async () => act(async () => { await Promise.all([...pending]); });
        const invoke = async (args?: unknown) => act(async () => { await command(args); await Promise.all([...pending]); });
        const effects = () => ({
          writes: mocks.writeReferenceClipboard.mock.calls.length,
          popups: toView.filter(m => m.type === "canvasReferenceCopyOpen").length,
          navigation: toView.filter(m => m.type === "canvasSourceDefinitionRequest").length,
          source: document.getText(), caret: editor.selection,
          history: useCadDocumentStore.getState().selectionPast,
          viewport: useCadUiStore.getState().canvasViewport,
          selection: useCadUiStore.getState().selectedElementIds,
          work: counts()
        });
        const empty = () => {
          expect(useCadUiStore.getState().selectedElementId).toBeNull();
          expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
          expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
        };
        const showEmptyNotice = async (label: string, expected: string) => {
          empty();
          const before = effects();
          const notices = mocks.showErrorMessage.mock.calls.length;
          expect.soft(shortcut(), `${label}: manifest admits only a current empty shortcut`).toBe(true);
          if (shortcut()) await invoke(binding.args);
          expect.soft(mocks.showErrorMessage.mock.calls.slice(notices), label).toEqual([[expected]]);
          expect(effects()).toEqual(before);
        };
        const en = "nuinuiCAD: Select a geometry element to copy its reference.";
        const ja = "nuinuiCAD: コピーする図形を選択してください。";
        expect(binding).toMatchObject({ key: "ctrl+c", mac: "cmd+c" });
        expect(runInNewContext(enablement, context())).toBe(false);
        expect(manifest.menus.commandPalette.find(item => item.command === id)?.when).toBe("activeWebviewPanelId == 'nuinuiCAD.canvas'");
        expect(manifest.menus["webview/context"].filter(item => item.command === id).every(item => !item.when.includes("blank"))).toBe(true);
        const noDirectNotice = mocks.showErrorMessage.mock.calls.length;
        await invoke();
        expect(mocks.showErrorMessage).toHaveBeenCalledTimes(noDirectNotice);
        await showEmptyNotice("initial empty", en);
        await showEmptyNotice("repeat", en);
        expect(runInNewContext(binding.when, context(true))).toBe(false);
        expect(runInNewContext(binding.when, context(false, "nuinuiCAD.canvas", true))).toBe(false);
        expect(runInNewContext(binding.when, context(false, "nuinuiCAD.outputPreview"))).toBe(false);
        expect(runInNewContext(binding.when, context(false, "nuinuiCAD.canvas", false, true))).toBe(false);
        const holdReply = async () => {
          delayedRefusal = undefined;
          holdRefusalCheck = true;
          try { await invoke(binding.args); } finally { holdRefusalCheck = false; }
          expect(delayedRefusal).toMatchObject({ current: true });
          return delayedRefusal!;
        };
        const replayed = toHost.findLast(m => m.type === "canvasOperationRefusalChecked");
        expect(replayed).toBeDefined();
        const noticeCount = mocks.showErrorMessage.mock.calls.length;
        await handle(replayed!);
        expect(mocks.showErrorMessage).toHaveBeenCalledTimes(noticeCount);
        const heldABA = await holdReply();
        await act(async () => {
          useCadUiStore.getState().setSelectedElementId(subjects[0]!.id);
          expect(useCadUiStore.getState().selectedElementId).toBe(subjects[0]!.id);
          useCadUiStore.getState().setSelectedElementId(null);
        });
        await vi.waitFor(() => expect(emptyGate()).toBe(true));
        await handle(heldABA);
        expect(mocks.showErrorMessage).toHaveBeenCalledTimes(noticeCount);
        const heldFocus = await holdReply();
        await act(async () => {
          await handle({ type: "webviewEditableFocus", focused: true });
          expect(emptyGate()).toBe(false);
          await invoke(binding.args);
          await handle({ type: "webviewEditableFocus", focused: false });
        });
        await vi.waitFor(() => expect(emptyGate()).toBe(true));
        await handle({ ...heldFocus, incarnationId: "wrong-Canvas" });
        await handle(heldFocus);
        expect(mocks.showErrorMessage).toHaveBeenCalledTimes(noticeCount);
        // The originating editor tab stays active while focus leaves the embedded webview.
        const documentFocus = vi.spyOn(window.document, "hasFocus");
        try {
          await act(async () => { viewport.focus(); });
          expect(window.document.activeElement).toBe(viewport);
          const pendingAcrossBlur = await holdReply();
          await act(async () => {
            documentFocus.mockReturnValue(false);
            window.dispatchEvent(new FocusEvent("blur"));
            await Promise.all([...pending]);
          });
          expect.soft(emptyGate(), "webview blur without tab change retires shortcut admission").toBe(false);
          await invoke(binding.args);
          expect.soft(mocks.showErrorMessage, "no notice while webview is blurred").toHaveBeenCalledTimes(noticeCount);
          await act(async () => {
            documentFocus.mockReturnValue(true);
            window.dispatchEvent(new FocusEvent("focus"));
            await Promise.all([...pending]);
          });
          await vi.waitFor(() => expect(emptyGate()).toBe(true));
          await handle(pendingAcrossBlur);
          expect.soft(mocks.showErrorMessage, "ACK must not survive a real blur/restore").toHaveBeenCalledTimes(noticeCount);

          holdEmptyCheck = true;
          try { await invoke(binding.args); } finally { holdEmptyCheck = false; }
          expect(heldEmptyCheck).toBeDefined();
          // Even before the blur event is observed, the live check must fail closed.
          documentFocus.mockReturnValue(false);
          await act(async () => { postToView(heldEmptyCheck!); await Promise.resolve(); });
          expect.soft(toHost.findLast(m => m.type === "canvasOperationRefusalChecked"), "delayed check verifies live focus")
            .toMatchObject({ requestId: heldEmptyCheck!.requestId, current: false });
          documentFocus.mockReturnValue(true);

          holdEmptyCheck = true;
          try { await invoke(binding.args); } finally { holdEmptyCheck = false; }
          expect(heldEmptyCheck).toBeDefined();
          await act(async () => {
            documentFocus.mockReturnValue(false);
            window.dispatchEvent(new FocusEvent("blur"));
            documentFocus.mockReturnValue(true);
            window.dispatchEvent(new FocusEvent("focus"));
            await Promise.all([...pending]);
          });
          await vi.waitFor(() => expect(emptyGate()).toBe(true));
          await act(async () => { postToView(heldEmptyCheck!); await Promise.resolve(); });
          expect(toHost.findLast(m => m.type === "canvasOperationRefusalChecked"))
            .toMatchObject({ requestId: heldEmptyCheck!.requestId, current: false });

          const heldViewport = await holdReply();
          const other = window.document.createElement("button");
          window.document.body.append(other);
          try {
            await act(async () => { other.focus(); viewport.focus(); });
            await vi.waitFor(() => expect(emptyGate()).toBe(true));
            await handle(heldViewport);
            expect.soft(mocks.showErrorMessage, "non-editable focus outside Canvas retires the old ACK").toHaveBeenCalledTimes(noticeCount);
          } finally { other.remove(); }

          const heldHostFocus = await holdReply();
          await act(async () => {
            for (const focused of [false, true]) {
              mocks.windowFocused = focused;
              for (const listener of mocks.windowStateListeners) listener({ focused, active: focused });
              expect.soft(emptyGate(), "Host native focus updates the keyboard-only gate").toBe(focused);
            }
          });
          await handle(heldHostFocus);
          expect.soft(mocks.showErrorMessage, "Host window focus ABA retires the old ACK before webview blur arrives")
            .toHaveBeenCalledTimes(noticeCount);
        } finally {
          mocks.windowFocused = true;
          documentFocus.mockRestore();
        }
        const heldBinding = await holdReply();
        await act(async () => { useCadUiStore.getState().setSelectedBindingId("fixture-binding"); });
        expect(emptyGate()).toBe(false);
        await invoke(binding.args);
        await handle(heldBinding);
        expect(mocks.showErrorMessage).toHaveBeenCalledTimes(noticeCount);
        await act(async () => { useCadUiStore.getState().setSelectedElementId(null); });
        await vi.waitFor(() => expect(emptyGate()).toBe(true));
        await act(async () => {
          fireEvent.pointerDown(viewport, { button: 1, buttons: 4, clientX: 120, clientY: 110, pointerId: 2086 });
        });
        expect(shortcut()).toBe(false);
        await invoke(binding.args);
        expect(mocks.showErrorMessage).toHaveBeenCalledTimes(noticeCount);
        await act(async () => {
          fireEvent.pointerUp(viewport, { button: 1, buttons: 0, clientX: 120, clientY: 110, pointerId: 2086 });
        });
        await vi.waitFor(() => expect(emptyGate()).toBe(true));

        heldProofResults = [];
        await select(subjects[0]!.id);
        expect(useCadUiStore.getState().selectedElementId).toBe(subjects[0]!.id);
        expect(emptyGate()).toBe(false);
        await invoke(binding.args);
        expect(mocks.showErrorMessage).toHaveBeenCalledTimes(noticeCount);
        expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
        const results = heldProofResults;
        heldProofResults = undefined;
        await act(async () => { for (const result of results!) postToView(result); });
        await vi.waitFor(() => expect(latestContextValueFor("nuinuiCAD.canvasCanCopyReference")).toBe(true));
        await openAndChoose("Straight", binding.args as object | undefined);
        await vi.waitFor(() => expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith("Straight.start"));
        await act(async () => { await commandHandlerFor("nuinuiCAD.clearCanvasSelection")!(); await Promise.all([...pending]); });
        await showEmptyNotice("explicit clear", en);

        await select(subjects[0]!.id);
        expect(useCadUiStore.getState().selectedElementId).toBe(subjects[0]!.id);
        const beforeLayer = mocks.showErrorMessage.mock.calls.length;
        await act(async () => { useCadUiStore.getState().toggleCanvasLayerVisibility("source-layer:builtin:default"); });
        await vi.waitFor(empty);
        await settle();
        expect(mocks.showErrorMessage).toHaveBeenCalledTimes(beforeLayer);
        mocks.displayLanguage = "ja";
        await showEmptyNotice("layer OFF", ja);
        await act(async () => { useCadUiStore.getState().toggleCanvasLayerVisibility("source-layer:builtin:default"); });
        empty();
        expect(emptyGate()).toBe(true);
        const heldDispose = await holdReply();
        const beforeDispose = mocks.showErrorMessage.mock.calls.length;
        mounted!.unmount();
        mounted = undefined;
        panel!.dispose();
        panel = openPanelFor(editor);
        const reopened = messageHandlerFor(panel);
        await handle(heldDispose);
        await reopened(heldDispose);
        expect(mocks.showErrorMessage).toHaveBeenCalledTimes(beforeDispose);
        expect(emptyGate()).toBe(false);
        expect(errors).toEqual([]);
        return;
      }
      const outgoingProofs = () => toHost.filter(message => message.type === "canvasReferenceCopyProof");
      const outgoingResults = () => toView.filter(message => message.type === "canvasReferenceCopyProofResult");
      const isReplayFixture = (imported && !generated) || rootOnly;
      let firstProof: ReturnType<typeof outgoingProofs>[number] | undefined;
      let visibilityControl: { sameMembership: boolean; sameObject: boolean; before: unknown; after: unknown } | undefined;
      const snapshots = () => ({
        query: selectedQuery.mock.calls.length, proof: outgoingProofs().length, result: outgoingResults().length,
        delivered: deliveredProofGenerations.length, writes: mocks.writeReferenceClipboard.mock.calls.length, work: counts()
      });
      try {
        for (const subject of subjects) {
          await select(subject.id);
          fireEvent.contextMenu(viewport, { button: 2, clientX: 480, clientY: 380 });
          const context = JSON.parse(viewport.dataset.vscodeContext!);
          expect(context).toMatchObject({ webviewSection: "element", "nuinuiCAD.canvasCanCopyReference": true });
          if (generated) expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
          await openAndChoose(subject.literal, context);
          await vi.waitFor(() => expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(`${subject.literal}.start`));
          await vi.waitFor(() => expect(screen.queryByRole("tree", { name: "Copy Reference" })).toBeNull());
          if (subject === subjects[0]) {
            firstProof = outgoingProofs().findLast(m => m.identity?.runtimeElementId === subject.id);
            if (!firstProof) throw new Error("Missing live selected proof");
            if (isReplayFixture) {
              const before = snapshots();
              observe("controlled replay", { generation: firstProof.generation });
              await act(async () => { await handle(structuredClone(firstProof!)); });
              expect.soft(snapshots(), "same-generation replay must not run selected work").toEqual(before);
            }
            const ui = useCadUiStore.getState();
            const original = ui.hiddenCanvasLayerIds;
            const replacement = new Set(original);
            const before = snapshots();
            const transitionStart = eventOrder;
            await act(async () => {
              useCadUiStore.setState({ hiddenCanvasLayerIds: replacement });
              await Promise.all([...pending]);
            });
            await act(async () => { await Promise.all([...pending]); });
            const after = snapshots();
            visibilityControl = {
              sameMembership: original.size === replacement.size && [...original].every(id => replacement.has(id)),
              sameObject: original === useCadUiStore.getState().hiddenCanvasLayerIds,
              before, after
            };
            expect(visibilityControl).toMatchObject({ sameMembership: true, sameObject: false });
            expect(observations.filter(event => event.order > transitionStart)).toContainEqual(expect.objectContaining({
              kind: "ui", detail: expect.objectContaining({
                visibilityReplaced: true, membershipChanged: false,
                previous: expect.objectContaining({ visibility: expect.objectContaining({ object: idFor(original) }) }),
                next: expect.objectContaining({
                  visibility: expect.objectContaining({ object: idFor(replacement) }),
                  selection: expect.objectContaining(generated
                    ? { subject: expect.objectContaining({ kind: "generated", id: subject.id }) }
                    : { element: subject.id, sample: expect.arrayContaining([subject.id]) })
                })
              })
            }));
            expect(after, "equivalent visibility must not retire or recompute selected proof").toEqual(before);
          }
        }
        expect(mocks.writeReferenceClipboard.mock.calls).toEqual(expected.map(literal => [`${literal}.start`]));
        expect(selectedQuery.mock.calls.slice(beforeQueries).map(([input]) => input.selectedElementId))
          .toEqual(subjects.map(subject => subject.id));
        if (isReplayFixture && firstProof && subjects.length > 1) {
          const before = snapshots();
          observe("controlled older replay", { generation: firstProof.generation });
          await act(async () => { await handle(structuredClone(firstProof!)); });
          expect(snapshots(), "superseded generation must not run selected work").toEqual(before);
        }
      } catch (error) {
        process.stderr.write(`[Copy Reference selected work] ${JSON.stringify({
          visibilityControl, observations,
          proofs: outgoingProofs().slice(-12).map(({ generation, identity, incarnationId }) => ({
            generation, retired: !identity, incarnationId, documentVersion: identity?.documentVersion,
            selected: identity?.runtimeElementId, ordinal: identity?.generated?.ordinal,
            authority: identity?.graph ? "graph" : identity?.staleGraph ? "stale" : identity?.localGraph ? "localGraph" : identity ? "local" : null,
            graph: identity?.graph?.graphRevision ?? identity?.localGraph?.graphRevision ?? "unavailable",
            source: identity?.graph?.sourceRevision ?? identity?.localGraph?.sourceRevision ?? "unavailable",
            evaluation: identity?.graph?.evaluationRequestId ?? "unavailable"
          })),
          frames: toHost.filter(m => m.type === "canvasFrameDrawn").slice(-6).map(m => ({
            version: m.documentVersion, graph: m.graphIdentity?.graphRevision ?? "unavailable",
            source: m.sourceRevision, evaluation: m.evaluationRequestRevision, updateGeneration: m.updateGeneration
          })),
          results: outgoingResults().slice(-12).map(m => ({ generation: m.generation, leaves: m.leaves.length })),
          delivered: deliveredProofGenerations.slice(-12),
          eligibility: subjects.map(({ id }) => ({
            id, eligible: Boolean((generated ? useCadUiStore.getState().generatedCanvasSelectionEligibility
              : useCadUiStore.getState().canvasSelectionEligibleElementIds)?.has(id))
          })),
          selection: useCadUiStore.getState().selectedElementIds,
          activeCopyContext: viewport.dataset.vscodeContext?.includes('"nuinuiCAD.canvasCanCopyReference":true') ?? "unavailable",
          snapshot: snapshots()
        })}\n`);
        throw error;
      }
      const stableQueries = selectedQuery.mock.calls.length;
      await act(async () => {
        const ui = useCadUiStore.getState();
        ui.setCanvasViewport({ ...ui.canvasViewport, panX: ui.canvasViewport.panX + 8, zoom: ui.canvasViewport.zoom * 1.1 });
      });
      fireEvent.pointerMove(viewport, { clientX: 210, clientY: 160, pointerId: 4 });
      expect(selectedQuery).toHaveBeenCalledTimes(stableQueries);
      await openAndChoose(subjects.at(-1)!.literal);
      await vi.waitFor(() => expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(expected.length + 1));
      await vi.waitFor(() => expect(screen.queryByRole("tree", { name: "Copy Reference" })).toBeNull());
      expect(counts()).toEqual(beforeCopy);

      // #2053: separate the native binding/enablement context from the
      // result of deliberately invoking the actual registered Host command.
      const pressAt = async (x: number, y: number) => {
        const pos = worldToScreen({ x, y }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
        await act(async () => {
          fireEvent.pointerDown(viewport, { clientX: pos.x, clientY: pos.y, pointerId: 2053, button: 0, buttons: 1 });
          fireEvent.pointerUp(viewport, { clientX: pos.x, clientY: pos.y, pointerId: 2053, button: 0, buttons: 0 });
          await Promise.all([...pending]);
        });
      };
      const contextFor = (name: string) =>
        mocks.executeCommand.mock.calls.findLast(([id, key]) => id === "setContext" && key === name)?.[2];
      const registeredF12 = commandHandlerFor("nuinuiCAD.goToSourceDefinition")!;
      const canvasInputForRefusal = mocks.activeTabInput;
      const sourceInputForRefusal = new mocks.TabInputText(document.uri);
      const invokeF12 = async () => act(async () => {
        await registeredF12();
        await Promise.all([...pending]);
      });
      const navigationEffects = () => ({
        shows: mocks.showTextDocument.mock.calls.length,
        reveals: editor.revealRange.mock.calls.length,
        caret: { ...editor.selection.active },
        history: mocks.executeCommand.mock.calls.filter(([id]) => id === "undo" || id === "redo").length,
        source: document.getText(),
        edit: editor.edit.mock.calls.length,
        workspaceEdits: mocks.applyEdit.mock.calls.length,
        writes: mocks.writeReferenceClipboard.mock.calls.length,
        editor: mocks.activeTextEditor
      });
      const assertExactDefinition = async (needle: string) => {
        const offset = source.indexOf(needle);
        expect(offset).toBeGreaterThan(0);
        const point = document.positionAt(offset);
        const before = navigationEffects();
        const beforeOpen = mocks.openTextDocument.mock.calls.length;
        const notices = mocks.showErrorMessage.mock.calls.length;
        const priorSubject = useCadUiStore.getState().selectionSubject;
        editor.viewColumn = 3;
        mocks.openTextDocument.mockResolvedValue(document);
        mocks.showTextDocument.mockImplementationOnce(async (_document, options) => {
          if (options.selection) {
            editor.selection = new vscode.Selection(options.selection.start, options.selection.end);
          }
          mocks.activeTextEditor = editor;
          mocks.activeTabInput = sourceInputForRefusal;
          mocks.activeTabColumn = 3;
          panel!.active = false;
          emitTabsChange();
          emitTabGroupsChange();
          emitPanelViewState(panel!);
          emitActiveEditorChange(editor);
          return editor;
        });
        await invokeF12();
        await vi.waitFor(() => expect(editor.revealRange.mock.calls.length).toBe(before.reveals + 1));
        if (aliasRoot) expect.soft(mocks.openTextDocument.mock.calls.slice(beforeOpen),
          "No native reopening of the already-owned exact alias").toEqual([]);
        expect(editor.selection.active).toMatchObject(point);
        expect(mocks.showTextDocument).toHaveBeenCalledTimes(before.shows + 1);
        expect(mocks.showTextDocument.mock.lastCall?.[0]).toBe(document);
        expect(mocks.showErrorMessage).toHaveBeenCalledTimes(notices);
        expect(useCadUiStore.getState().selectionSubject).toBe(priorSubject);
        expect(navigationEffects()).toMatchObject({ source: before.source, history: before.history, edit: before.edit, workspaceEdits: before.workspaceEdits, writes: before.writes });
        const atSource = navigationEffects();
        await invokeF12(); // Canvas registration must not intercept F12 in Source.
        expect(navigationEffects()).toEqual(atSource);
        await act(async () => {
          mocks.activeTabInput = canvasInputForRefusal;
          mocks.activeTabColumn = 1;
          panel!.active = true;
          emitTabsChange();
          emitTabGroupsChange();
          emitPanelViewState(panel!);
          await Promise.all([...pending]);
        });
      };
      if (dirtyProbe) {
        const libDocument = documentFor(libraryPath, `file://${libraryPath}`, library);
        libDocument.languageId = "nui";
        const otherPath = join(folder, "unrelated.nui");
        const otherDocument = documentFor(otherPath, `file://${otherPath}`, "nui 1\npoint Other = coordinate(x: 0, y: 0)\n");
        otherDocument.languageId = "nui";
        otherDocument.isDirty = true;
        const caller = generated ? "M(y: 40)" : "M(y: 0)";
        const selectSubject = async () => {
          await act(async () => { await commandHandlerFor("nuinuiCAD.clearCanvasSelection")!(); await Promise.all([...pending]); });
          if (generated) {
            await pressAt(20, 45);
            expect(useCadUiStore.getState().selectionSubject.kind).toBe("generated");
            await vi.waitFor(() => expect(contextFor("nuinuiCAD.canvasCanDefineGeneratedSelection")).toBe(true));
          } else {
            const response = toView.findLast((message): message is Response => message.type === "rustEvaluationResponse");
            const edge = (response?.payload as EvaluationPayload | undefined)?.computedGeometry.find(g =>
              g.kind === "line" && g.start.x === 0 && g.start.y === 0 && g.end.x === 10);
            expect(edge).toBeDefined();
            await pressAt(5, 0);
            expect(useCadUiStore.getState().selectedElementId).toBe(edge!.elementId);
            expect(contextFor("nuinuiCAD.canvasHasSelection")).toBe(true);
          }
        };
        await selectSubject();
        await assertExactDefinition(caller);
        // A dirty unrelated editor cannot block successful navigation.
        mocks.textDocuments = [document, libDocument, otherDocument];
        await act(async () => { emitDocumentOpen(libDocument); emitDocumentOpen(otherDocument); });
        await vi.waitFor(async () => expect(await graphHost.provideDefinition(
          document as unknown as vscode.TextDocument, document.positionAt(source.indexOf(caller)) as vscode.Position
        )).toMatchObject({ handled: true, value: [{ targetUri: { fsPath: libraryPath } }] }));
        await selectSubject();
        await assertExactDefinition(caller);

        const edited = library.replace("export module M", "// Shift the library declaration and change geometry.\nexport module M")
          .replace(generated ? "y + 10" : "end: (10, y)", generated ? "y + 12" : "end: (10, y + 2)");
        libDocument.version++;
        libDocument.isDirty = true;
        libDocument.setSourceText(edited);
        await act(async () => { emitDocumentChange(libDocument); await Promise.all([...pending]); });
        expect(contextFor("nuinuiCAD.canvasCanExplainMissingDefinition")).toBe(false);
        const nativeSource = await graphHost.provideDefinition(
          document as unknown as vscode.TextDocument, document.positionAt(source.indexOf(caller)) as vscode.Position
        );
        expect(nativeSource).toMatchObject({ handled: true, value: [{
          targetUri: { fsPath: libraryPath },
          targetSelectionRange: { start: libDocument.positionAt(edited.indexOf("M(y: number)")) }
        }] });

        if (graphReplacementProbe) {
          const root = document as unknown as vscode.TextDocument;
          const snapshot = () => {
            const state = graphHost.diagnosticsStateFor(root);
            return state.status === "current" && state.owner === "multi-document" ? state.snapshot : null;
          };
          const oldGraph = snapshot();
          const edge = useCadUiStore.getState().selectedElementId;
          expect(oldGraph).toBeTruthy();
          expect(edge).toBeTruthy();
          const observation = () => vscodeObservationState.cachedSnapshot().documents
            .find(d => d.documentUri === document.uri.toString())?.canvas;
          const oldObservation = observation();
          expect(oldObservation).toMatchObject({
            compiledDocumentRevision: oldGraph!.graphRevision, documentVersion: document.version,
            selectedElementIds: [edge]
          });
          holdOrdinaryDefinitionResponse = true;
          await invokeF12();
          expect(heldOrdinaryDefinitionResponse).toMatchObject({ runtimeElementId: edge, documentVersion: document.version });
          holdOrdinaryDefinitionResponse = false;
          heldGraphReplacementMessages = [];
          await writeFile(facadePath, refreshDependency.replace("width:", "height:"));
          const fileChange = graphHost as unknown as { savedFileChanged(uri: vscode.Uri, kind: "change"): Promise<void> };
          await act(async () => { await fileChange.savedFileChanged(vscode.Uri.file(facadePath), "change"); });
          const replacement = snapshot();
          expect(replacement?.documentVersion).toBe(oldGraph?.documentVersion);
          expect(replacement?.graphRevision).not.toBe(oldGraph?.graphRevision);
          expect(replacement?.compiled?.moduleMaterialization?.originByRuntimeElementId.has(edge!)).toBe(true);
          expect(observation()).toBe(oldObservation);
          const notices = mocks.showErrorMessage.mock.calls.length;
          const before = navigationEffects();
          await act(async () => { await handle(heldOrdinaryDefinitionResponse!); });
          expect(navigationEffects()).toEqual(before);
          const lateNotices = mocks.showErrorMessage.mock.calls.length - notices;
          expect.soft(lateNotices, "old request on replacement graph").toBe(0);

          const queued = heldGraphReplacementMessages;
          heldGraphReplacementMessages = undefined;
          libDocument.version++;
          libDocument.setSourceText(library);
          libDocument.isDirty = false;
          await act(async () => { queued.forEach(postToView); emitDocumentChange(libDocument); await Promise.all([...pending]); });
          await vi.waitFor(() => {
            expect(observation()).toMatchObject({ compiledDocumentRevision: replacement?.graphRevision, isCurrent: true, isStale: false });
            expect(useCadUiStore.getState().canvasSelectionEligibleElementIds?.has(edge!)).toBe(true);
          });
          await vi.waitFor(async () => {
            if (useCadUiStore.getState().selectedElementId !== edge) await pressAt(5, 0);
            expect(useCadUiStore.getState().selectedElementId).toBe(edge);
          }, { timeout: 3_000 });
          libDocument.version++;
          libDocument.setSourceText(edited);
          libDocument.isDirty = true;
          await act(async () => { emitDocumentChange(libDocument); await Promise.all([...pending]); });
          await vi.waitFor(async () => expect(await graphHost.provideDefinition(
            root, document.positionAt(source.indexOf(caller)) as vscode.Position
          )).toMatchObject({ handled: true, value: [{ targetUri: { fsPath: libraryPath } }] }));
          await vi.waitFor(() => expect(observation()).toMatchObject({
            compiledDocumentRevision: replacement?.graphRevision, isCurrent: true, isStale: false, selectedElementIds: [edge]
          }));
          const freshBefore = navigationEffects();
          await invokeF12();
          expect(navigationEffects()).toEqual(freshBefore);
          expect(mocks.showErrorMessage.mock.calls.slice(notices + lateNotices)).toEqual([[
            "nuinuiCAD: Cannot go to Source because a dependency Module has unsaved changes. Save the changes and try again."
          ]]);
          return;
        }

        const realHost = graphHost as unknown as {
          openDocumentFor(id: string): vscode.TextDocument | undefined;
          canvasDefinitionDirtyDependencyProof(
            graph: unknown, dependencyId: unknown, dirty: vscode.TextDocument, graphIsCurrent: () => boolean
          ): () => Promise<boolean>;
          sourceStillCurrent(source: { documentId: string; kind: string }, reportDirty?: (document: vscode.TextDocument) => void): Promise<boolean>;
        };
        const phase: string[] = [];
        const originalStillCurrent = realHost.sourceStillCurrent.bind(realHost);
        const originalOpen = realHost.openDocumentFor.bind(realHost);
        const sourceProof = vi.spyOn(realHost, "sourceStillCurrent").mockImplementation(async (value, reportDirty) => {
          const current = await originalStillCurrent(value, reportDirty);
          phase.push(`sourceStillCurrent:${value.kind}:${value.documentId === libDocument.uri.toString() ? "library" : "root"}:${current}`);
          return current;
        });
        const openProof = vi.spyOn(realHost, "openDocumentFor").mockImplementation(id => {
          const result = originalOpen(id);
          if (id === libDocument.uri.toString() && result?.isDirty &&
              new Error().stack?.includes("dependenciesClean")) phase.push("dependenciesClean:library:dirty");
          return result;
        });
        const qualified = vi.spyOn(graphHost, "canvasSourceDefinitionFor");
        const graph = vi.spyOn(graphHost, "isCanvasGraphCommitAuthorityCurrent");
        const before = navigationEffects();
        const selectionBefore = useCadUiStore.getState().selectionSubject;
        const beforeNotices = mocks.showErrorMessage.mock.calls.length;
        const messageStart = toView.length;
        try {
          await invokeF12();
          await vi.waitFor(() => expect(toHost.some(m => m.type === "canvasSourceDefinitionResult" &&
            toView.slice(messageStart).some(v => v.type === "canvasSourceDefinitionRequest" && v.requestId === m.requestId))).toBe(true));
          await act(async () => { await Promise.all([...pending]); });
          expect(navigationEffects()).toEqual(before);
          expect(useCadUiStore.getState().selectionSubject).toBe(selectionBefore);
          if (generated) {
            expect(graph).toHaveBeenCalledOnce();
            await expect(graph.mock.results[0]?.value).resolves.toBe(false);
            expect(qualified).not.toHaveBeenCalled();
            expect(phase).toContain("sourceStillCurrent:dependency-saved:library:false");
          } else {
            expect(graph).not.toHaveBeenCalled();
            expect(qualified).toHaveBeenCalledOnce();
            await expect(qualified.mock.results[0]?.value).resolves.toMatchObject({ handled: true, value: undefined });
            expect(phase).toContain("sourceStillCurrent:root-current:root:true");
            expect(phase).toContain("dependenciesClean:library:dirty");
          }
        } finally {
          sourceProof.mockRestore();
          openProof.mockRestore();
          qualified.mockRestore();
          graph.mockRestore();
        }
        const refusal = mocks.showErrorMessage.mock.calls.slice(beforeNotices);
        expect(useCadUiStore.getState().selectionSubject).toBe(selectionBefore);
        const actual = toHost.findLast(m => m.type === "canvasSourceDefinitionResult");
        if (!actual) throw Error("missing actual response to replay");
        const shown = mocks.showErrorMessage.mock.calls.length;
        await act(async () => { await handle(structuredClone(actual)); });
        expect(mocks.showErrorMessage).toHaveBeenCalledTimes(shown);

        mocks.displayLanguage = "ja-JP";
        await invokeF12();
        expect(mocks.showErrorMessage.mock.calls.slice(shown)).toEqual([[
          "nuinuiCAD: 依存Moduleに未保存の変更があるため、Sourceへ移動できません。保存してから再試行してください。"
        ]]);
        mocks.displayLanguage = "en";
        const proofFor = realHost.canvasDefinitionDirtyDependencyProof.bind(realHost);
        const whileRefusalHeld = async (label: string, change: () => void, newNotices = 0) => {
          const originalNotices = mocks.showErrorMessage.mock.calls.length;
          const before = navigationEffects();
          let release: (() => void) | undefined;
          const held = vi.spyOn(realHost, "canvasDefinitionDirtyDependencyProof").mockImplementationOnce((...args) => {
            const revalidate = proofFor(...args);
            return async () => {
              await new Promise<void>(resolve => { release = resolve; });
              return revalidate();
            };
          });
          try {
            await act(async () => { registeredF12(); });
            await vi.waitFor(() => expect(release, label).toBeDefined());
            await act(async () => { change(); });
            await act(async () => {
              release?.();
              await Promise.all([...pending]);
            });
            if (newNotices) await vi.waitFor(() =>
              expect(mocks.showErrorMessage).toHaveBeenCalledTimes(originalNotices + newNotices));
            else expect(mocks.showErrorMessage).toHaveBeenCalledTimes(originalNotices);
            expect(navigationEffects()).toEqual(before);
          } finally {
            release?.();
            held.mockRestore();
          }
        };
        if (disposeProbe) {
          await whileRefusalHeld("panel disposed", () => { panel!.dispose(); });
          expect(errors).toEqual([]);
          return;
        }
        await whileRefusalHeld("focus lost and restored", () => {
          panel!.active = false;
          emitPanelViewState(panel!);
          panel!.active = true;
          emitPanelViewState(panel!);
        });
        await whileRefusalHeld("superseded by new F12", () => { registeredF12(); }, 1);
        await whileRefusalHeld("dependency edited", () => {
          libDocument.version++;
          libDocument.setSourceText(edited + "// New unsaved edit.\n");
          emitDocumentChange(libDocument);
        });
        await vi.waitFor(async () => expect(await graphHost.provideDefinition(
          document as unknown as vscode.TextDocument, document.positionAt(source.indexOf(caller)) as vscode.Position
        )).toMatchObject({ handled: true, value: [{ targetUri: { fsPath: libraryPath } }] }));
        await selectSubject();
        await whileRefusalHeld("selection cleared", () => {
          commandHandlerFor("nuinuiCAD.clearCanvasSelection")!();
        });
        await selectSubject();
        await whileRefusalHeld("dependency clean before notice", () => { libDocument.isDirty = false; });
        await writeFile(libraryPath, edited);
        libDocument.version++;
        libDocument.setSourceText(edited);
        libDocument.isDirty = false;
        const savedFileChanged = graphHost as unknown as { savedFileChanged(uri: vscode.Uri, kind: "change"): Promise<void> };
        await act(async () => { await savedFileChanged.savedFileChanged(vscode.Uri.file(libraryPath), "change"); });
        await vi.waitFor(() => {
          const current = toView.findLast(m => m.type === "rustEvaluationResponse");
          expect(current?.type === "rustEvaluationResponse" && (current.payload as EvaluationPayload).computedGeometry
            .some(g => g.kind === "line" && (generated ? g.start.x === 20 && g.start.y === 40 && g.end.y === 52
              : g.start.x === 0 && g.start.y === 0 && g.end.x === 10 && g.end.y === 2))).toBe(true);
        });
        await selectSubject();
        await assertExactDefinition(caller);
        expect(errors).toEqual([]);
        // Compare the original exact-Base observation against the same notice oracle.
        expect(refusal).toEqual([["nuinuiCAD: Cannot go to Source because a dependency Module has unsaved changes. Save the changes and try again."]]);
        return;
      }
      const assertRefusal = async (reason: string, sourceDefinition: boolean) => {
        const writes = mocks.writeReferenceClipboard.mock.calls.length;
        const opened = toView.filter(m => m.type === "canvasReferenceCopyOpen").length;
        const jumps = toView.filter(m => m.type === "canvasSourceDefinitionRequest").length;
        const work = counts();
        const effects = navigationEffects();
        const currentSelection = useCadUiStore.getState().selectionSubject;
        const selectionPast = useCadDocumentStore.getState().selectionPast;
        const viewportBefore = useCadUiStore.getState().canvasViewport;
        const before = mocks.showErrorMessage.mock.calls.length;
        await act(async () => { await command({ canvasCopyShortcut: true }); await Promise.all([...pending]); });
        if (sourceDefinition) await act(async () => {
          await commandHandlerFor("nuinuiCAD.goToSourceDefinition")!();
          await Promise.all([...pending]);
        });
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(writes);
        expect(toView.filter(m => m.type === "canvasReferenceCopyOpen")).toHaveLength(opened);
        expect(navigationEffects()).toEqual(effects);
        expect(toView.filter(m => m.type === "canvasSourceDefinitionRequest")).toHaveLength(jumps);
        expect(counts()).toEqual(work);
        expect(useCadUiStore.getState().selectionSubject).toBe(currentSelection);
        expect(useCadDocumentStore.getState().selectionPast).toBe(selectionPast);
        expect(useCadUiStore.getState().canvasViewport).toBe(viewportBefore);
        expect(mocks.showErrorMessage.mock.calls.slice(before)).toEqual(sourceDefinition ? [[reason], [reason]] : [[reason]]);
        const consumed = toHost.findLast(message => message.type === "canvasOperationRefusalChecked");
        if (!consumed) throw new Error("missing live refusal check");
        await act(async () => { await handle(structuredClone(consumed)); });
        expect(mocks.showErrorMessage.mock.calls.slice(before)).toEqual(sourceDefinition ? [[reason], [reason]] : [[reason]]);
      };
      if (overlapProbe) {
        await pressAt(generated ? 55 : 5, generated ? -15 : -20);
        expect(viewport.querySelector(".canvas-overlap-candidate-menu--ordinary")).not.toBeNull();
        expect(contextFor("nuinuiCAD.canvasCanCopyReference")).toBe(false);
        expect(contextFor("nuinuiCAD.canvasCanExplainOverlap")).toBe(true);
        await assertRefusal("nuinuiCAD: Confirm the overlapping selection candidate first.", true);
        expect(viewport.querySelector(".canvas-overlap-candidate-menu--ordinary")).not.toBeNull();

        // Deliver an already-confirmed wire reply only after that exact menu
        // has been cancelled. The Host must not report a superseded refusal.
        const beforeCancel = mocks.showErrorMessage.mock.calls.length;
        holdRefusalCheck = true;
        await act(async () => { await command(); await Promise.all([...pending]); });
        expect(delayedRefusal).toMatchObject({ current: true });
        await act(async () => {
          fireEvent.keyDown(viewport, { key: "Escape" });
          await Promise.all([...pending]);
        });
        expect(viewport.querySelector(".canvas-overlap-candidate-menu--ordinary")).toBeNull();
        expect(contextFor("nuinuiCAD.canvasCanExplainOverlap")).toBe(false);
        if (!delayedRefusal) throw new Error("missing delayed refusal");
        await act(async () => { await handle(delayedRefusal!); });
        expect(mocks.showErrorMessage.mock.calls).toHaveLength(beforeCancel);

        await pressAt(generated ? 55 : 5, generated ? -15 : -20);
        const menu = viewport.querySelector(".canvas-overlap-candidate-menu--ordinary")!;
        expect(menu).not.toBeNull();
        delayedRefusal = undefined;
        await invokeF12();
        expect(delayedRefusal).toMatchObject({ current: true });
        const beforeFocus = navigationEffects();
        // Exercise the real tracked focus message while keeping the menu open,
        // independently of the browser's normal menu blur handling.
        await act(async () => { await handle({ type: "webviewEditableFocus", focused: true }); });
        await act(async () => { await handle(delayedRefusal!); });
        expect(mocks.showErrorMessage.mock.calls).toHaveLength(beforeCancel);
        holdDefinitionRequest = true;
        await invokeF12();
        await act(async () => { await handle({ type: "webviewEditableFocus", focused: false }); });
        // Native Palette can remember a visible panel even when not active.
        holdOverlapFocusLost = true;
        await act(async () => { panel!.active = false; emitPanelViewState(panel!); });
        expect(heldOverlapFocusLost).toBeDefined();
        expect(menu).toBeInTheDocument();
        await invokeF12();
        await act(async () => { panel!.active = true; emitPanelViewState(panel!); });
        holdDefinitionRequest = false;
        const name = generated ? "Over[1]" : "OB";
        const secondOccurrence = generated ? geometry.find(g => g.start.x === 55 &&
          useCadUiStore.getState().generatedCanvasSelectionEligibility?.get(g.elementId)?.ordinal === 1) : undefined;
        const row = [...menu.querySelectorAll<HTMLButtonElement>('[role="option"]')]
          .find(option => generated ? option.id === `canvas-overlap-candidate-${secondOccurrence?.elementId}`
            : option.querySelector("strong")?.textContent === name);
        expect(row, `expected overlap candidate ${name}`).toBeDefined();
        await act(async () => { fireEvent.click(row!); await Promise.all([...pending]); });
        expect(viewport.querySelector(".canvas-overlap-candidate-menu--ordinary")).toBeNull();
        await vi.waitFor(() => expect(contextFor("nuinuiCAD.canvasCanCopyReference")).toBe(true));
        await act(async () => {
          postToView(heldOverlapFocusLost!);
          heldDefinitionRequests.forEach(postToView);
          await Promise.all([...pending]);
        });
        expect(heldDefinitionRequests).toHaveLength(0);
        expect(navigationEffects()).toEqual(beforeFocus);
        expect(mocks.showErrorMessage.mock.calls).toHaveLength(beforeCancel);
        await openAndChoose(name);
        await vi.waitFor(() => expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(`${name}.start`));
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(beforeFocus.writes + 1);
        holdRefusalCheck = false;
        await assertExactDefinition(generated ? "Over =" : "OB =");
        return;
      }
      if (imported || localModule) {
        const hidden = geometry.find(g => generated ? g.start.x === 20 && g.start.y === 40 : g.start.x === 0 && g.start.y === 7);
        if (!hidden) throw new Error("missing real private fixture");
        await pressAt(generated ? 20 : 5, generated ? 45 : 7);
        const state = useCadUiStore.getState();
        if (generated) expect(state.selectionSubject).toMatchObject({ kind: "generated", generatedElementId: hidden.elementId });
        else expect(state.selectedElementId).toBe(hidden.elementId);
        expect(contextFor("nuinuiCAD.canvasCanCopyReference")).toBe(false);
        expect(contextFor("nuinuiCAD.canvasCanExplainPrivateCopy")).toBe(true);
        await assertRefusal("nuinuiCAD: Cannot copy a reference to private Module geometry.", false);
        await assertRefusal("nuinuiCAD: Cannot copy a reference to private Module geometry.", false);
        const beforeInput = mocks.showErrorMessage.mock.calls.length;
        const input = globalThis.document.createElement("input");
        mounted.container.append(input);
        await act(async () => {
          input.focus();
          await command();
          await Promise.all([...pending]);
        });
        expect(input).toHaveFocus();
        expect(mocks.showErrorMessage.mock.calls).toHaveLength(beforeInput);
        input.remove();
        await assertExactDefinition(imported ? (generated ? "M(y: 40)" : "M(y: 0)") : (generated ? "PrivateMark =" : "Hidden ="));
        await select(subjects.at(-1)!.id);
        if (aliasRoot) {
          // The alias cases cover the exact opened target on the same live
          // renderer/Host path. The original cases retain the full replay and
          // dirty-dependency matrices below.
          await assertExactDefinition(generated ? "Mark =" : "M(y: 40)");
          expect(errors).toEqual([]);
          return;
        }
      }

      // Replay even a previously successful confirmation through the real Host.
      const alreadyConsumed = toHost.find(message => message.type === "canvasReferenceCopyConfirmed");
      if (!alreadyConsumed) throw new Error("Missing normal copy confirmation");
      let written = expected.length + 1;
      await act(async () => { await handle(alreadyConsumed); });
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(written);

      if (generated && !imported && !rootOnly && !localModule) {
        const other = toHost.find(m => m.type === "canvasReferenceCopyProof" && m.identity?.generated?.ordinal === 1);
        if (!other || other.type !== "canvasReferenceCopyProof" || !other.identity?.generated ||
            other.identity.graph || !other.localLeaves?.length) throw Error("missing independent local occurrence leaves");
        if (identityOnly) {
          expect(other.identity.localGraph).toBeDefined();
          expect(toView).toContainEqual(expect.objectContaining({
            type: "multiDocumentGraphPublication", status: "current",
            canvasRuntime: expect.objectContaining({ identityOnly: true })
          }));
        }
        const substituteLeaves = other.localLeaves;
        const last = subjects.at(-1)!;
        const clipboardSentinel = mocks.writeReferenceClipboard.mock.lastCall;
        for (const wrongReference of ["ordinal", "same-ordinal-different-base"] as const) {
          await select(subjects[0]!.id);
          const receivedCount = toView.length;
          let replacedGeneration: number | undefined;
          alterLocalProof = message => {
            if (message.type !== "canvasReferenceCopyProof" || message.identity?.runtimeElementId !== last.id ||
                !message.identity.generated || !message.localLeaves || message.identity.graph) return message;
            replacedGeneration = message.generation;
            if (wrongReference === "ordinal") return { ...message, localLeaves: substituteLeaves, identity: {
              ...message.identity, generated: { ...message.identity.generated, ordinal: 1 }
            } };
            const localLeaves = message.localLeaves.map(leaf => {
              const reference = { ...leaf.reference, base: "DifferentMark" };
              const key = JSON.stringify([referencePickReferenceKey(reference), leaf.kind === "numericProperty" ? leaf.property : null]);
              return {
                ...leaf, reference, key, sourceText: leaf.sourceText.replace("Mark", "DifferentMark"),
                presentation: { ...leaf.presentation, reference }
              };
            });
            return { ...message, localLeaves };
          };
          await select(last.id);
          await vi.waitFor(() => {
            expect(replacedGeneration).toBeDefined();
            expect(toView.slice(receivedCount)).toContainEqual(expect.objectContaining({
              type: "canvasReferenceCopyProofResult", generation: replacedGeneration,
              leaves: expect.arrayContaining([expect.objectContaining({
                sourceText: wrongReference === "ordinal" ? "Mark[1].start" : "DifferentMark[2].start"
              })])
            }));
          });
          alterLocalProof = undefined;
          await act(async () => { await command(); });
          const popup = screen.queryByRole("tree", { name: "Copy Reference" });
          if (popup) {
            // A vulnerable Webview exposes the substituted choice and confirms
            // it through the actual registered clipboard command.
            const substituted = wrongReference === "ordinal" ? "Mark[1]" : "DifferentMark[2]";
            const leaf = await findCopyReferenceLeaf(popup, substituted, "start");
            await act(async () => { fireEvent.click(leaf); await Promise.all([...pending]); });
          }
          expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(written);
          expect(mocks.writeReferenceClipboard.mock.lastCall).toEqual(clipboardSentinel);
          expect(useCadUiStore.getState().selectionSubject).toMatchObject({
            kind: "generated", ordinal: 2, generatedElementId: last.id
          });
          expect(screen.queryByRole("tree", { name: "Copy Reference" })).toBeNull();
          expect(toHost).toContainEqual(expect.objectContaining({
            type: "canvasReferenceCopyProof", identity: null, generation: replacedGeneration! + 1
          }));
        }
        await select(subjects[0]!.id);
        await select(last.id);
        await openAndChoose(last.literal);
        await vi.waitFor(() => expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(written + 1));
        expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith("Mark[2].start");
      }
      if (generated && imported) {
        const last = subjects.at(-1)!;
        const issued = toHost.findLast(m => m.type === "canvasReferenceCopyProof" && m.identity?.runtimeElementId === last.id);
        if (!issued || issued.type !== "canvasReferenceCopyProof" || !issued.identity?.generated || !issued.identity.graph) {
          throw Error("missing accepted graph-bound occurrence proof");
        }
        const forgedGeneration = issued.generation + 1;
        const available = toView.findLast(m => m.type === "canvasReferenceCopyProofResult" && m.generation === issued.generation);
        if (available?.type !== "canvasReferenceCopyProofResult") throw Error("missing accepted generated leaves");
        await act(async () => { await handle({
          ...issued, generation: forgedGeneration, localLeaves: available.leaves,
          identity: { ...issued.identity!, generation: forgedGeneration, generated: {
            ...issued.identity!.generated!, ordinal: 1
          } }
        }); });
        expect(toView).toContainEqual({ type: "canvasReferenceCopyProofResult", generation: forgedGeneration, leaves: [] });
        const afterForgery = toView.filter(m => m.type === "canvasReferenceCopyOpen").length;
        await act(async () => { await command(); });
        expect(toView.filter(m => m.type === "canvasReferenceCopyOpen")).toHaveLength(afterForgery);
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(written);
        const privateLine = geometry.find(g => g.kind === "line" && g.start.x === 20 && g.start.y === 40)!;
        expect(privateLine).toBeDefined();
        const point = worldToScreen({ x: 20, y: 45 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
        const beforePrivate = toView.filter(m => m.type === "canvasReferenceCopyOpen").length;
        await act(async () => {
          fireEvent.pointerDown(viewport, { clientX: point.x, clientY: point.y, pointerId: 9, button: 0, buttons: 1 });
          fireEvent.pointerUp(viewport, { clientX: point.x, clientY: point.y, pointerId: 9, button: 0, buttons: 0 });
        });
        expect(useCadUiStore.getState().selectionSubject).toMatchObject({ kind: "generated", generatedElementId: privateLine.elementId });
        await act(async () => { await command(); });
        expect(toView.filter(m => m.type === "canvasReferenceCopyOpen")).toHaveLength(beforePrivate);
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(written);
        await select(subjects.at(-1)!.id);
      }

      if (imported) {
        const current = subjects.at(-1)!;
        const beginConfirmation = async () => {
          holdConfirm = true;
          const previous = heldConfirm.length;
          await openAndChoose(current.literal);
          await vi.waitFor(() => expect(heldConfirm).toHaveLength(previous + 1));
          holdConfirm = false;
          return heldConfirm.at(-1)!;
        };
        const replayLate = async (message: Confirm) => {
          await act(async () => {
            postToView(message);
            // Also test Host rejection of a late response already in transit.
            await handle({ ...message, type: "canvasReferenceCopyConfirmed" });
            await Promise.all([...pending]);
          });
          expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(written);
          await vi.waitFor(() => expect(screen.queryByRole("tree", { name: "Copy Reference" })).toBeNull());
        };

        const cancelled = await beginConfirmation();
        fireEvent.keyDown(screen.getByRole("tree", { name: "Copy Reference" }), { key: "Escape" });
        await vi.waitFor(() => expect(toHost).toContainEqual({
          type: "canvasReferenceCopyCancel", requestId: cancelled.requestId, generation: cancelled.generation
        }));
        await replayLate(cancelled);

        const editable = await beginConfirmation();
        const input = globalThis.document.createElement("input");
        mounted.container.append(input);
        input.focus();
        await act(async () => { postToView(editable); });
        await vi.waitFor(() => expect(toHost).toContainEqual({
          type: "canvasReferenceCopyCancel", requestId: editable.requestId, generation: editable.generation
        }));
        input.remove();
        await replayLate(editable);

        const oldLayer = await beginConfirmation();
        const hideStart = eventOrder;
        await act(async () => useCadUiStore.getState().toggleCanvasLayerVisibility(DEFAULT_SOURCE_LAYER_ID));
        expect(observations.filter(event => event.order > hideStart)).toContainEqual(expect.objectContaining({
          kind: "ui", detail: expect.objectContaining({ visibilityReplaced: true, membershipChanged: true })
        }));
        await replayLate(oldLayer);
        await act(async () => useCadUiStore.getState().toggleCanvasLayerVisibility(DEFAULT_SOURCE_LAYER_ID));
        await select(current.id);

        const oldMode = await beginConfirmation();
        await act(async () => useCadUiStore.getState().setActivePickModeSession({
          kind: "point", targetElementId: null, targetParameterKey: "start", targetDisplayLabel: "Start", selectionCardinality: "single", draft: []
        }));
        await replayLate(oldMode);
        await act(async () => useCadUiStore.getState().setActivePickModeSession(null));

        const oldSelection = await beginConfirmation();
        await select(subjects[0]!.id);
        await select(current.id);
        await replayLate(oldSelection);

        const panelChanged = await beginConfirmation();
        await act(async () => {
          panel!.active = false;
          mocks.activeTabInput = new mocks.TabInputText(document.uri);
          emitPanelViewState(panel!);
        });
        await act(async () => {
          panel!.active = true;
          mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.canvas");
          emitPanelViewState(panel!);
        });
        await replayLate(panelChanged);

        const oldSource = await beginConfirmation();
        const afterEditHostOffset = toHost.length;
        const afterEditViewOffset = toView.length;
        const afterEditDeliveryOffset = deliveredProofGenerations.length;
        let phase = "edit";
        const summarizeCopyMessage = (message: VscodeToExtensionMessage | ExtensionToVscodeMessage) => {
          if (message.type === "canvasReferenceCopyProof") {
            const identity = message.identity;
            return {
              type: message.type, generation: message.generation, incarnation: message.incarnationId,
              version: identity?.documentVersion, graph: identity?.graph?.graphRevision,
              source: identity?.graph?.sourceRevision, evaluation: identity?.graph?.evaluationRequestId,
              runtimeElement: identity?.runtimeElementId, ordinal: identity?.generated?.ordinal
            };
          }
          if (message.type === "canvasReferenceCopyProofResult") {
            return { type: message.type, generation: message.generation, leafCount: message.leaves.length, unverified: message.unverified };
          }
          if (message.type === "canvasFrameDrawn") {
            return { type: message.type, version: message.documentVersion, graph: message.graphIdentity?.graphRevision, evaluation: message.evaluationRequestRevision };
          }
          if (message.type === "multiDocumentGraphPublication") {
            return { type: message.type, status: message.status, version: message.documentVersion,
              graph: message.status === "current" ? message.graph.revision : undefined };
          }
          if (message.type === "canvasReferenceCopyOpen" || message.type === "canvasReferenceCopyFinish" ||
              message.type === "canvasReferenceCopyCancel" || message.type === "canvasReferenceCopyLeaf" ||
              message.type === "canvasReferenceCopyConfirm" || message.type === "canvasReferenceCopyConfirmed") {
            return { type: message.type, generation: message.generation, requestId: message.requestId };
          }
          return null;
        };
        const oldGraph = await (async () => {
          // Only the generated saved-dependency case deliberately delays delivery.
          const held = generated ? [] as ProofResult[] : undefined;
          heldProofResults = held;
          try {
            await act(async () => {
              document.version += 1;
              document.setSourceText(source + "// changed while the leaf was pending\n");
              emitDocumentChange(document);
            });
            await replayLate(oldSource);

            phase = "drawn graph";
            const refreshedGraph = await vi.waitFor(() => {
              const next = toView.slice(afterEditViewOffset).findLast(message => message.type === "multiDocumentGraphPublication" &&
                message.status === "current" && message.documentVersion === document.version);
              if (!next || next.status !== "current") throw new Error("Missing current graph after edit");
              return next;
            });
            await vi.waitFor(() => expect(toHost.slice(afterEditHostOffset)).toContainEqual(expect.objectContaining({
              type: "canvasFrameDrawn", documentVersion: document.version,
              graphIdentity: expect.objectContaining({ graphRevision: refreshedGraph.graph.revision })
            })));
            await select(current.id);

            phase = "matching Host proof";
            const currentProof = () => {
              const proof = toHost.slice(afterEditHostOffset).findLast(message => message.type === "canvasReferenceCopyProof");
              if (!proof || proof.type !== "canvasReferenceCopyProof") throw new Error("Missing copy proof for the refreshed selection");
              expect(proof.identity).toMatchObject({
                documentVersion: document.version, runtimeElementId: current.id,
                graph: { graphRevision: refreshedGraph.graph.revision }
              });
              return proof;
            };
            const proof = await vi.waitFor(() => {
              const found = currentProof();
              expect(toView.slice(afterEditViewOffset)).toContainEqual(expect.objectContaining({
                type: "canvasReferenceCopyProofResult", generation: found.generation,
                leaves: expect.arrayContaining([expect.objectContaining({ sourceText: `${current.literal}.start` })])
              }));
              return found;
            });

            if (held) {
              phase = "not delivered: negative control";
              const result = held.find(message => message.generation === proof.generation);
              expect(result).toBeDefined();
              expect(deliveredProofGenerations.slice(afterEditDeliveryOffset)).not.toContain(proof.generation);
              const viewOffset = toView.length;
              const hostOffset = toHost.length;
              await act(async () => { await command(); });
              const open = toView.slice(viewOffset).find(message => message.type === "canvasReferenceCopyOpen");
              expect(open).toMatchObject({ type: "canvasReferenceCopyOpen", generation: proof.generation });
              if (!open || open.type !== "canvasReferenceCopyOpen") throw new Error("Host did not emit Open");
              await vi.waitFor(() => {
                expect(toHost.slice(hostOffset)).toContainEqual({
                  type: "canvasReferenceCopyCancel", requestId: open.requestId, generation: proof.generation
                });
                expect(toView.slice(viewOffset)).toContainEqual({
                  type: "canvasReferenceCopyFinish", requestId: open.requestId, generation: proof.generation
                });
              });
              expect(screen.queryByRole("tree", { name: "Copy Reference" })).toBeNull();
              expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(written);
              heldProofResults = undefined;
              await act(async () => { postToView(result!); });
            }

            phase = "accepted by Webview";
            await vi.waitFor(() => {
              expect(currentProof().generation).toBe(proof.generation);
              expect(deliveredProofGenerations.slice(afterEditDeliveryOffset)).toContain(proof.generation);
              // Resample the Webview's public context, not the previous menu's dataset.
              fireEvent.contextMenu(viewport, { button: 2, clientX: 480, clientY: 380 });
              expect(JSON.parse(viewport.dataset.vscodeContext!)).toMatchObject({
                "nuinuiCAD.canvasCanCopyReference": true,
                "nuinuiCAD.canvasReferenceCopyGeneration": proof.generation
              });
            });
            phase = "current clipboard write";
            await openAndChoose(current.literal);
            written += 1;
            await vi.waitFor(() => {
              expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(written);
              expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(`${current.literal}.start`);
              expect(screen.queryByRole("tree", { name: "Copy Reference" })).toBeNull();
            });
            phase = "hold confirmation for saved-graph invalidation";
            return await beginConfirmation();
          } catch (error) {
            process.stderr.write(`[Copy Reference after root edit] ${JSON.stringify({
              phase, version: document.version, selectedRuntimeElement: current.id,
              panelActive: panel?.active, host: toHost.slice(afterEditHostOffset).map(summarizeCopyMessage).filter(Boolean).slice(-16),
              webview: toView.slice(afterEditViewOffset).map(summarizeCopyMessage).filter(Boolean).slice(-16),
              held: held?.map(message => message.generation),
              delivered: deliveredProofGenerations.slice(afterEditDeliveryOffset).slice(-10)
            })}\n`);
            throw error;
          } finally {
            heldProofResults = undefined;
          }
        })();
        const versionBefore = document.version;
        const beforeGraphUpdate = toView.length;
        await writeFile(libraryPath, generated
          ? library.replace("y + 10", "y + 12")
          : library.replace("end: (10, y)", "end: (12, y)"));
        const savedFileChanged = graphHost as unknown as { savedFileChanged(uri: vscode.Uri, kind: "change"): Promise<void> };
        await act(async () => { await savedFileChanged.savedFileChanged(vscode.Uri.file(libraryPath), "change"); });
        expect(document.version).toBe(versionBefore);
        expect(toView.slice(beforeGraphUpdate)).toContainEqual(expect.objectContaining({
          type: "multiDocumentGraphPublication", status: "invalidated", documentVersion: versionBefore
        }));
        await replayLate(oldGraph);

      }
      if (generated) {
        const definition = commandHandlerFor("nuinuiCAD.goToSourceDefinition")!;
        const canvasInput = mocks.activeTabInput;
        const sourceInput = new mocks.TabInputText(document.uri);
        editor.viewColumn = 3;
        const focusCanvas = () => {
          mocks.activeTabInput = canvasInput;
          mocks.activeTabColumn = 1;
          panel!.active = true;
          emitTabsChange();
          emitTabGroupsChange();
          emitPanelViewState(panel!);
        };
        const focusTarget = async () => {
          mocks.activeTextEditor = editor;
          mocks.activeTabInput = sourceInput;
          mocks.activeTabColumn = editor.viewColumn!;
          panel!.active = false;
          emitTabsChange();
          emitTabGroupsChange();
          emitPanelViewState(panel!);
          emitActiveEditorChange(editor);
          return editor;
        };
        mocks.openTextDocument.mockResolvedValue(document);
        const menu = () => {
          fireEvent.contextMenu(viewport, { button: 2, clientX: 480, clientY: 380 });
          const context = JSON.parse(viewport.dataset.vscodeContext!);
          expect(context).toMatchObject({
            webviewSection: "element", "nuinuiCAD.canvasHasSelection": false,
            "nuinuiCAD.canvasHasGeneratedSelection": true, "nuinuiCAD.canvasCanDefineGeneratedSelection": true
          });
          expect(context["nuinuiCAD.canvasCanSelectInstance"]).toBe(false);
          return context;
        };
        const navigate = async (offset: number, context?: object, column: number = 3) => {
          const expectedPosition = document.positionAt(offset);
          const previousReveal = editor.revealRange.mock.calls.length;
          const previousShow = mocks.showTextDocument.mock.calls.length;
          await act(async () => { definition(context); });
          await vi.waitFor(() => expect(editor.revealRange).toHaveBeenCalledTimes(previousReveal + 1));
          expect(editor.selection.active).toMatchObject(expectedPosition);
          expect(mocks.showTextDocument).toHaveBeenCalledTimes(previousShow + 1);
          expect(mocks.showTextDocument.mock.lastCall?.[1]).not.toHaveProperty("selection");
          expect(mocks.showTextDocument.mock.lastCall?.[1]).toMatchObject({ viewColumn: column });
          focusCanvas();
        };
        if (!imported) {
          if (rootOnly) {
            expect(toView).toContainEqual(expect.objectContaining({
              type: "multiDocumentGraphPublication", status: "current", canvasRuntime: expect.objectContaining({ rootOnly: true })
            }));
          }
          // A changed selection while VS Code is opening the Source editor
          // must not move either editor's caret or reveal an obsolete range.
          const last = subjects.at(-1)!;
          const oldContext = menu();
          const originalSelection = editor.selection;
          const previousReveal = editor.revealRange.mock.calls.length;
          let finishNativeOpen: (() => void) | undefined;
          mocks.showTextDocument.mockImplementationOnce(() => new Promise(resolve => {
            finishNativeOpen = () => { void focusTarget().then(resolve); };
          }));
          await act(async () => { definition(oldContext); });
          await vi.waitFor(() => expect(finishNativeOpen).toBeDefined());
          const first = subjects[0]!;
          const point = worldToScreen(first, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
          await act(async () => {
            fireEvent.pointerDown(viewport, { clientX: point.x, clientY: point.y, pointerId: 20, button: 0, buttons: 1 });
            fireEvent.pointerUp(viewport, { clientX: point.x, clientY: point.y, pointerId: 20, button: 0, buttons: 0 });
          });
          expect(useCadUiStore.getState().selectionSubject).toMatchObject({ kind: "generated", generatedElementId: first.id });
          await act(async () => { finishNativeOpen!(); await Promise.all([...pending]); });
          expect(editor.selection).toBe(originalSelection);
          expect(editor.revealRange).toHaveBeenCalledTimes(previousReveal);
          focusCanvas();
          const previousShow = mocks.showTextDocument.mock.calls.length;
          await act(async () => { definition(oldContext); await Promise.all([...pending]); });
          expect(mocks.showTextDocument).toHaveBeenCalledTimes(previousShow);
          await select(last.id);
          mocks.showTextDocument.mockImplementation(focusTarget);
          await navigate(source.indexOf("line Mark =") + "line ".length, menu());
          if (!identityOnly && !localModule && !rootOnly) {
            for (const focusChange of ["webview", "webview and back", "same document in another split"]) {
              heldDefinitionConfirm = undefined;
              holdDefinitionConfirm = true;
              const start = document.positionAt(0);
              editor.selection = { start, end: start, anchor: start, active: start };
              const selection = editor.selection;
              const reveals = editor.revealRange!.mock.calls.length;
              const unfolds = mocks.executeCommand.mock.calls.filter(([id]) => id === "editor.unfold").length;
              await act(async () => { definition(menu()); });
              await vi.waitFor(() => expect(heldDefinitionConfirm).toBeDefined());
              const held = heldDefinitionConfirm!;
              await act(async () => {
                // A visible webview in another group can become active while
                // VS Code retains the last TextEditor object for the Source.
                mocks.activeTabInput = focusChange === "same document in another split"
                  ? new mocks.TabInputText(document.uri)
                  : new mocks.TabInputWebview("nuinuiCAD.outputPreview");
                mocks.activeTabColumn = 4;
                emitTabGroupsChange();
                if (focusChange === "webview and back") await focusTarget();
              });
              expect(mocks.activeTextEditor).toBe(editor);
              holdDefinitionConfirm = false;
              await act(async () => {
                postToView(held);
                await Promise.resolve();
                await Promise.all([...pending]);
              });
              await vi.waitFor(() => expect(toHost).toContainEqual({
                type: "canvasGeneratedDefinitionConfirmation", requestId: held.requestId,
                generation: held.generation, current: true
              }));
              expect(editor.selection).toBe(selection);
              expect(editor.revealRange).toHaveBeenCalledTimes(reveals);
              expect(mocks.executeCommand.mock.calls.filter(([id]) => id === "editor.unfold")).toHaveLength(unfolds);
              focusCanvas();
            }
            mocks.visibleTextEditors = [];
            mocks.showTextDocument.mockImplementationOnce(async () => {
              const origin = mockTabGroup(1, true);
              const destination = mockTabGroup(editor.viewColumn!, true);
              emitTabGroupsChange({
                opened: [destination], closed: [], changed: [origin]
              } as unknown as vscode.TabGroupChangeEvent);
              mocks.activeTabInput = null;
              mocks.activeTabColumn = editor.viewColumn!;
              emitTabGroupsChange({
                opened: [], closed: [], changed: [destination]
              } as unknown as vscode.TabGroupChangeEvent);
              return focusTarget();
            });
            await navigate(source.indexOf("line Mark =") + "line ".length, menu(), vscode.ViewColumn.Beside);
            mocks.visibleTextEditors = [editor];
          }
          if (localModule) {
            const localPrivate = geometry.find(g => g.kind === "line" && g.start.x === 20 && g.start.y === 40)!;
            const xy = worldToScreen({ x: 20, y: 45 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
            await act(async () => {
              fireEvent.pointerDown(viewport, { clientX: xy.x, clientY: xy.y, pointerId: 22, button: 0, buttons: 1 });
              fireEvent.pointerUp(viewport, { clientX: xy.x, clientY: xy.y, pointerId: 22, button: 0, buttons: 0 });
            });
            expect(useCadUiStore.getState().selectionSubject).toMatchObject({
              kind: "generated", generatedElementId: localPrivate.elementId
            });
            await navigate(source.indexOf("PrivateMark ="), menu());
          }
        } else {
          await vi.waitFor(() => expect(toView).toContainEqual(expect.objectContaining({
            type: "rustEvaluationResponse", payload: expect.objectContaining({
              computedGeometry: expect.arrayContaining([expect.objectContaining({
                kind: "line", start: expect.objectContaining({ x: 20, y: 40 }),
                end: expect.objectContaining({ x: 20, y: 52 })
              })])
            })
          })));
          mocks.showTextDocument.mockImplementation(focusTarget);
          for (const y of [40, 70]) {
            const current = toView.findLast(m => m.type === "rustEvaluationResponse" &&
              (m.payload as EvaluationPayload).computedGeometry.some(g =>
                g.kind === "line" && g.start.x === 20 && g.start.y === y && g.end.y === y + 12));
            if (current?.type !== "rustEvaluationResponse") throw Error("missing refreshed generated dependency result");
            const shape = (current.payload as EvaluationPayload).computedGeometry.find(g =>
              g.kind === "line" && g.start.x === 20 && g.start.y === y && g.end.y === y + 12)!;
            await vi.waitFor(() => expect(useCadUiStore.getState().generatedCanvasSelectionEligibility?.has(shape.elementId)).toBe(true));
            const point = worldToScreen({ x: 20, y: y + 5 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
            await act(async () => {
              fireEvent.pointerDown(viewport, { clientX: point.x, clientY: point.y, pointerId: y, button: 0, buttons: 1 });
              fireEvent.pointerUp(viewport, { clientX: point.x, clientY: point.y, pointerId: y, button: 0, buttons: 0 });
            });
            expect(useCadUiStore.getState().selectionSubject).toMatchObject({
              kind: "generated", generatedElementId: shape.elementId
            });
            await navigate(source.indexOf(`M(y: ${y})`), menu());
            const normalDefinition = await graphHost.provideDefinition(
              document as unknown as vscode.TextDocument,
              document.positionAt(source.indexOf(`M(y: ${y})`)) as vscode.Position
            );
            expect(normalDefinition).toMatchObject({ handled: true, value: [{ targetUri: { fsPath: libraryPath } }] });
          }
          expect(mocks.showTextDocument.mock.calls.every(([opened]) => opened === document)).toBe(true);

          const resolveGraph = graphHost.canvasSourceDefinitionFor.bind(graphHost);
          let releaseGraph: (() => void) | undefined;
          const blockedGraph = vi.spyOn(graphHost, "canvasSourceDefinitionFor").mockImplementationOnce(async (...args) => {
            await new Promise<void>(resolve => { releaseGraph = resolve; });
            return resolveGraph(...args);
          });
          try {
            const shows = mocks.showTextDocument.mock.calls.length;
            const selection = editor.selection;
            await act(async () => { definition(menu()); });
            await vi.waitFor(() => expect(releaseGraph).toBeDefined());
            await act(async () => {
              // Revisit the same Canvas before graph resolution completes.
              // ActiveTextEditor never changes, so an editor-only fence misses it.
              mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.outputPreview");
              mocks.activeTabColumn = 4;
              emitTabGroupsChange();
              focusCanvas();
              releaseGraph!();
              await Promise.all([...pending]);
            });
            expect(mocks.showTextDocument).toHaveBeenCalledTimes(shows);
            expect(editor.selection).toBe(selection);
          } finally {
            releaseGraph?.();
            blockedGraph.mockRestore();
          }

          // Keep the selected proof and document version unchanged, but make
          // the saved dependency dirty between native show and the final echo.
          const selectionBeforeDirty = editor.selection;
          const revealsBeforeDirty = editor.revealRange.mock.calls.length;
          const opensBeforeDirty = mocks.showTextDocument.mock.calls.length;
          holdDefinitionConfirm = true;
          await act(async () => { definition(menu()); });
          await vi.waitFor(() => expect(heldDefinitionConfirm).toBeDefined());
          expect(mocks.showTextDocument).toHaveBeenCalledTimes(opensBeforeDirty + 1);
          expect(editor.revealRange).toHaveBeenCalledTimes(revealsBeforeDirty);
          const libraryDocument = documentFor(libraryPath, `file://${libraryPath}`, library);
          libraryDocument.isDirty = true;
          mocks.textDocuments = [...mocks.textDocuments, libraryDocument];
          holdDefinitionConfirm = false;
          await act(async () => {
            postToView(heldDefinitionConfirm!);
            await Promise.resolve();
            await Promise.all([...pending]);
          });
          await vi.waitFor(() => expect(toHost).toContainEqual({
            type: "canvasGeneratedDefinitionConfirmation", requestId: heldDefinitionConfirm!.requestId,
            generation: heldDefinitionConfirm!.generation, current: true
          }));
          await act(async () => { await Promise.all([...pending]); });
          expect(editor.selection).toBe(selectionBeforeDirty);
          expect(editor.revealRange).toHaveBeenCalledTimes(revealsBeforeDirty);
        }
        await act(async () => { focusCanvas(); commandHandlerFor("nuinuiCAD.clearCanvasSelection")!(); });
        expect(useCadUiStore.getState().selectionSubject.kind).toBe("elements");
      }
      expect(errors).toEqual([]);
    } finally {
      stopUiObservation?.();
      mounted?.unmount();
      setVscodeWebviewApi(previousApi ?? { postMessage: () => undefined });
      await Promise.all([...pending]);
      panel?.dispose();
      getContext.mockRestore();
      if (previousResizeObserver) Object.defineProperty(globalThis, "ResizeObserver", previousResizeObserver);
      else Reflect.deleteProperty(globalThis, "ResizeObserver");
      bounds.mockRestore();
      width.mockRestore();
      height.mockRestore();
      selectedQuery.mockRestore();
      graphObserver.dispose();
      graphHost.dispose();
      rust.dispose();
      await rm(folder, { recursive: true, force: true });
    }
  }, 20_000);

  it.each([
    {
      id: "D01", dependency: "module_test_lib.nui", point: { x: 0, y: 0 },
      root: [
        "nui 1", 'import "./module_test_lib.nui" as lib',
        "instance S = lib::Sample()", "point A = coordinate(x: 0, y: 0)",
        "line Left = segment(start: (70, -20), end: (90, -20))",
        "line Right = segment(start: (70, -20), end: (90, -20))"
      ],
      library: ["nui 1", "export module Sample() {", "  point Imported = coordinate(x: 50, y: 0)", "}"],
      targetOffset: (source: string) => source.indexOf("point A") + "point ".length
    },
    {
      id: "D02", dependency: "parts.nui", point: { x: 10, y: 10 },
      root: [
        "nui 1", 'import "./parts.nui" as parts',
        "instance A = parts::Panel(x: 10)", "instance B = parts::Panel(x: 50)"
      ],
      library: [
        "nui 1", "export module Panel(x: number) {",
        "  point P = coordinate(x: x, y: 10)",
        "  line Edge = segment(start: (x, 20), end: (x + 10, 20))", "}"
      ],
      targetOffset: (source: string) => source.indexOf("Panel(x: 10)")
    },
    {
      id: "generated control", dependency: "generated.nui", point: { x: 10, y: 15 },
      root: ["nui 1", 'import "./generated.nui" as parts', "instance A = parts::Panel(x: 10)"],
      library: [
        "nui 1", "export module Panel(x: number) {",
        "  for i in range(min: 0, max: 1, step: 1, showGenerated: true) carry cursor: number = x {",
        "    line Mark = segment(start: (cursor, 10), end: (cursor, 20))", "    next cursor = cursor + 25", "  }", "}"
      ],
      targetOffset: (source: string) => source.indexOf("Panel(x: 10)")
    }
  ])("#2044 missing dependency with $id: current refusal gate and actual retained point", async fixture => {
    const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2044-display-"));
    const rootPath = join(folder, "root.nui");
    const libraryPath = join(folder, fixture.dependency);
    const renamedPath = join(folder, `missing-${fixture.dependency}`);
    const source = fixture.root.join("\n");
    const library = fixture.library.join("\n");
    const doc = documentFor(rootPath, `file://${rootPath}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    const native = doc as unknown as vscode.TextDocument;
    const host = createVscodeModuleMultiDocumentHost();
    const resolveDefinition = vi.spyOn(host, "canvasSourceDefinitionFor");
    const graphPreflight = vi.spyOn(host, "isCanvasGraphCommitAuthorityCurrent");
    const captureMissing = vi.spyOn(host, "captureCanvasMissingDefinition");
    const readOwner = host as unknown as { readSavedSnapshot(uri: vscode.Uri): Promise<unknown> };
    const actualRead = readOwner.readSavedSnapshot.bind(readOwner);
    const savedReads = vi.spyOn(readOwner, "readSavedSnapshot");
    const previousApi = vscodeWebviewApi();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, width: 500, height: 400, top: 0, left: 0, right: 500, bottom: 400, toJSON: () => ({})
    } as DOMRect);
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, {
      get: (_target, key) => key === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
      set: () => true
    }) as CanvasRenderingContext2D);
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const pending = new Set<Promise<unknown>>();
    const errors: unknown[] = [];
    const outgoing: ExtensionToVscodeMessage[] = [];
    const incoming: VscodeToExtensionMessage[] = [];
    let onHostMessage: ((message: ExtensionToVscodeMessage) => void) | undefined;
    let holdRendererMessage: ((message: VscodeToExtensionMessage) => boolean) | undefined;
    let panel: TestPanel | undefined;
    let mounted: ReturnType<typeof render> | undefined;
    try {
      await writeFile(rootPath, source);
      await writeFile(libraryPath, library);
      mocks.evaluateRust = rust.evaluateInput;
      setup(false, editor, [doc], undefined, () => host.start());
      panel = openPanelFor(editor);
      const inbound = messageHandlerFor(panel);
      panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
        outgoing.push(message);
        onHostMessage?.(message);
        const data = JSON.parse(JSON.stringify(message));
        queueMicrotask(() => act(() => { window.dispatchEvent(new MessageEvent("message", { data })); }));
        return Promise.resolve(true);
      });
      const api: VscodeWebviewApi = { postMessage: message => {
        incoming.push(message);
        if (holdRendererMessage?.(message)) return;
        const task = Promise.resolve().then(() => inbound(JSON.parse(JSON.stringify(message))))
          .catch(error => { errors.push(error); });
        pending.add(task);
        void task.then(() => pending.delete(task));
      } };
      setVscodeWebviewApi(api);
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
      const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
        "../../src/vscode/VSCodeApp.tsx?issue2044-retained-display"
      );
      mounted = render(createElement(VSCodeApp, { api }));
      const viewport = mounted.container.querySelector<HTMLElement>("[data-canvas-viewport='true']")!;
      expect(viewport).toBeTruthy();
      Object.assign(viewport, { setPointerCapture: vi.fn(), hasPointerCapture: () => false, releasePointerCapture: vi.fn() });
      const command = "nuinuiCAD.goToSourceDefinition";
      const manifest = JSON.parse(await readFile("vscode-extension/package.json", "utf8")) as {
        contributes: {
          keybindings: { command: string; key: string; when: string }[];
          commands: { command: string; enablement?: string }[];
          menus: { commandPalette: { command: string; when: string }[]; "webview/context": { command: string; when: string }[] };
        };
      };
      const f12When = manifest.contributes.keybindings.find(item => item.command === command && item.key === "f12")?.when;
      const commandEnablement = manifest.contributes.commands.find(item => item.command === command)?.enablement;
      const paletteWhen = manifest.contributes.menus.commandPalette.find(item => item.command === command)?.when;
      expect(f12When).toContain("!inputFocus");
      expect(paletteWhen).toBe("activeWebviewPanelId == 'nuinuiCAD.canvas'");
      expect(manifest.contributes.menus["webview/context"].find(item => item.command === command)?.when).toBe(
        "webviewId == 'nuinuiCAD.canvas' && webviewSection == 'element' && (nuinuiCAD.canvasHasSelection || nuinuiCAD.canvasCanDefineGeneratedSelection)"
      );
      const gates = () => {
        const ordinary = latestContextValueFor("nuinuiCAD.canvasHasSelection") === true;
        const generated = latestContextValueFor("nuinuiCAD.canvasCanDefineGeneratedSelection") === true;
        const overlap = latestContextValueFor("nuinuiCAD.canvasCanExplainOverlap") === true;
        const editable = latestContextValueFor("nuinuiCAD.webviewEditableFocus") === true;
        const feedback = latestContextValueFor("nuinuiCAD.canvasCanExplainMissingDefinition") === true;
        const context = {
          activeWebviewPanelId: panel?.active ? "nuinuiCAD.canvas" : undefined,
          inputFocus: false,
          nuinuiCAD: {
            canvasHasSelection: ordinary, canvasCanDefineGeneratedSelection: generated,
            canvasCanExplainOverlap: overlap, webviewEditableFocus: editable,
            canvasCanExplainMissingDefinition: feedback
          }
        };
        const admitted = (expression: string | undefined) =>
          expression !== undefined && runInNewContext(expression, context, { timeout: 100 }) === true;
        return { ordinary, generated, overlap, feedback,
          key: admitted(f12When), palette: admitted(paletteWhen) && admitted(commandEnablement) };
      };
      const targetScreen = () => worldToScreen(fixture.point, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
      const pointNodes = (selector: string) => [...viewport.querySelectorAll<SVGCircleElement>(selector)].map(node => ({
        x: Number(node.getAttribute("cx")), y: Number(node.getAttribute("cy"))
      }));
      const renderedPoint = (selector: string) => {
        const { x, y } = targetScreen();
        return pointNodes(selector).some(point => Math.abs(point.x - x) < 0.1 && Math.abs(point.y - y) < 0.1);
      };
      const drawPoint = "circle.overlay-draggable-point";
      const selectedRing = "circle.overlay-selected-point-glow";
      const graphFor = async (valid: boolean) => vi.waitFor(() => {
        const current = host.diagnosticsStateFor(native);
        if (current.status !== "current" || current.owner !== "multi-document") throw new Error("Awaiting settled graph");
        expect(current.snapshot.graph.valid).toBe(valid);
        return current.snapshot.graph;
      });
      const settleAsync = async () => act(async () => { await Promise.all([...pending]); });
      const chooseTarget = async (point = fixture.point) => {
        await vi.waitFor(() => {
          if (fixture.id !== "generated control") {
            expect(renderedPoint(drawPoint)).toBe(true);
            return;
          }
          const eligible = useCadUiStore.getState().generatedCanvasSelectionEligibility;
          const ready = outgoing.some(message => message.type === "rustEvaluationResponse" &&
            (message.payload as EvaluationPayload).computedGeometry.some(shape => shape.kind === "line" &&
              shape.start.x === 10 && shape.start.y === 10 && shape.end.x === 10 && shape.end.y === 20 &&
              eligible?.has(shape.elementId)));
          expect(ready, "generated target is visibly evaluated and eligible").toBe(true);
        });
        const { x, y } = worldToScreen(point, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
        await act(async () => {
          fireEvent.pointerDown(viewport, { clientX: x, clientY: y, pointerId: 2044, button: 0, buttons: 1 });
          fireEvent.pointerUp(viewport, { clientX: x, clientY: y, pointerId: 2044, button: 0, buttons: 0 });
          await Promise.all([...pending]);
        });
        if (fixture.id === "generated control") {
          await vi.waitFor(() => expect(gates()).toMatchObject({ ordinary: false, generated: true, key: true, palette: true }));
          expect(useCadUiStore.getState().selectionSubject.kind).toBe("generated");
        } else {
          await vi.waitFor(() => expect(gates()).toMatchObject({ ordinary: true, generated: false, key: true, palette: true }));
          expect(pointNodes(selectedRing).some(node => Math.abs(node.x - x) < 0.1 && Math.abs(node.y - y) < 0.1),
            "selected point at the actual target position").toBe(true);
        }
      };
      const dispatch = async (admitted: boolean) => {
        if (!admitted) return;
        await act(async () => { await commandHandlerFor(command)!(); await Promise.all([...pending]); });
      };
      const evidence = () => ({
        requests: outgoing.filter(message => message.type === "canvasSourceDefinitionRequest").length,
        opens: mocks.openTextDocument.mock.calls.length, shows: mocks.showTextDocument.mock.calls.length,
        notices: mocks.showErrorMessage.mock.calls.length, edits: mocks.applyEdit.mock.calls.length + editor.edit.mock.calls.length
      });
      const initial = await graphFor(true);
      await chooseTarget();
      if (fixture.id === "D01") {
        const otherPath = join(folder, "other-root.nui");
        const other = documentFor(otherPath, `file://${otherPath}`, 'nui 1\nimport "./unrelated-missing.nui" as Other');
        other.languageId = "nui";
        mocks.textDocuments = [doc, other];
        await act(async () => { emitDocumentOpen(other); });
        await vi.waitFor(() => {
          const current = host.diagnosticsStateFor(other as unknown as vscode.TextDocument);
          if (current.status !== "current" || current.owner !== "multi-document") throw new Error("other graph not ready");
          expect(current.snapshot.graph.edges.some(edge => edge.failureReason === "missing")).toBe(true);
        });
        expect(gates()).toMatchObject({ feedback: false, ordinary: true });
      }
      expect(incoming.some(message => message.type === "canvasFrameDrawn")).toBe(true);
      expect(outgoing.some(message => message.type === "rustEvaluationResponse")).toBe(true);
      const initialId = useCadUiStore.getState().selectedElementId;
      if (fixture.id !== "generated control") expect(initialId).not.toBeNull();
      mocks.showTextDocument.mockResolvedValue(editor);
      const before = evidence();
      const caret = editor.selection;
      await rename(libraryPath, renamedPath);
      const watcher = mocks.savedFileWatchers[0];
      expect(watcher?.delete).toBeDefined();
      if (fixture.id === "generated control") {
        const beforeWatch = evidence();
        const previousDefinitions = resolveDefinition.mock.calls.length;
        const previousPreflights = graphPreflight.mock.calls.length;
        expect(gates().generated).toBe(true);
        await dispatch(gates().key);
        await vi.waitFor(() => expect(evidence().requests).toBe(beforeWatch.requests + 1));
        await settleAsync();
        expect(evidence()).toEqual({ ...beforeWatch, requests: beforeWatch.requests + 1 });
        expect(resolveDefinition).toHaveBeenCalledTimes(previousDefinitions);
        expect(graphPreflight.mock.calls.length).toBeGreaterThan(previousPreflights);
        await expect(graphPreflight.mock.results.at(-1)?.value).resolves.toBe(false);
        await act(async () => { watcher!.delete!(vscode.Uri.file(libraryPath)); });
        const invalid = await graphFor(false);
        expect(invalid.edges).toEqual([expect.objectContaining({ failureReason: "missing" })]);
        await vi.waitFor(() => expect(gates()).toMatchObject({
          generated: false, ordinary: false, key: false, palette: false, feedback: false
        }));
        expect(doc.getText()).toBe(source);
        expect(errors).toEqual([]);
        return;
      }
      await act(async () => { watcher!.delete!(vscode.Uri.file(libraryPath)); });
      const missing = await graphFor(false);
      expect(missing).not.toBe(initial);
      expect(missing.edges).toEqual([expect.objectContaining({
        importerDocumentId: doc.uri.toString(), importPath: `./${fixture.dependency}`, status: "failed", failureReason: "missing"
      })]);
      await vi.waitFor(() => expect(gates()).toMatchObject({ ordinary: false, generated: false }));
      await settleAsync();
      expect(captureMissing).not.toHaveBeenCalled();
      const beforeExplicitReads = savedReads.mock.calls.length;
      const beforeExplicitRust = outgoing.filter(message => message.type === "rustEvaluationResponse").length;
      expect(gates().overlap).toBe(false);
      expect(latestContextValueFor("nuinuiCAD.canvasCanExplainEmptyCopy")).toBe(false);
      const displayedAfterDeletion = {
        point: renderedPoint(drawPoint), ring: renderedPoint(selectedRing),
        points: pointNodes(drawPoint), rings: pointNodes(selectedRing),
        target: targetScreen(), originalSelection: initialId, currentSelection: useCadUiStore.getState().selectedElementId
      };
      process.stdout.write(`[#2044 ${fixture.id}] settled display ${JSON.stringify(displayedAfterDeletion)}\n`);
      expect.soft(displayedAfterDeletion, "real retained point and selection ring, not just store state")
        .toMatchObject({ point: true, ring: true });
      expect(evidence(), "background invalidation has no notice, navigation, or write").toEqual(before);
      expect.soft(gates().key, "explicit F12 should be admitted for missing-dependency feedback only").toBe(true);
      const f12Admitted = gates().key;
      await dispatch(f12Admitted);
      if (f12Admitted) await vi.waitFor(() => expect(evidence().notices).toBe(before.notices + 1));
      expect.soft(evidence(), "exactly one F12 notice, no navigation request/open/write").toEqual({
        ...before, notices: before.notices + 1
      });
      expect.soft(gates().palette, "explicit Palette should be admitted for missing-dependency feedback only").toBe(true);
      const paletteAdmitted = gates().palette;
      await dispatch(paletteAdmitted);
      if (paletteAdmitted) await vi.waitFor(() => expect(evidence().notices).toBe(before.notices + 2));
      expect.soft(evidence(), "exactly one more Palette notice, no navigation request/open/write").toEqual({
        ...before, notices: before.notices + 2
      });
      if (evidence().notices > before.notices) {
        expect(mocks.showErrorMessage.mock.calls.slice(before.notices)).toEqual([
          ["nuinuiCAD: Cannot go to Source because a dependency file is missing. Restore the missing file and try again."],
          ["nuinuiCAD: Cannot go to Source because a dependency file is missing. Restore the missing file and try again."]
        ]);
      }
      expect(savedReads.mock.calls.slice(beforeExplicitReads).map(([uri]) => uri.fsPath)).toEqual([libraryPath, libraryPath]);
      let settledEvidence = { ...before, notices: before.notices + 2 };
      const lastAnswer = incoming.findLast(message => message.type === "canvasOperationRefusalChecked");
      expect(lastAnswer).toMatchObject({ current: true });
      await inbound(lastAnswer!);
      expect(evidence()).toEqual(settledEvidence);
      const offered = incoming.findLast(message => message.type === "canvasMissingDefinitionDisplay" && message.display !== null);
      if (offered?.type !== "canvasMissingDefinitionDisplay") throw new Error("Missing the real renderer offer");
      // Real pinned drawing: hiding the selected layer withdraws only the refusal
      // gate, and replaying the previous offer cannot bring it back.
      await act(async () => { useCadUiStore.getState().toggleCanvasLayerVisibility('source-layer:builtin:default'); });
      await vi.waitFor(() => expect(gates()).toMatchObject({ feedback: false, key: false, palette: false }));
      expect(renderedPoint(selectedRing)).toBe(false);
      await inbound(offered);
      expect(gates().feedback).toBe(false);
      await act(async () => { useCadUiStore.getState().toggleCanvasLayerVisibility('source-layer:builtin:default'); });
      await vi.waitFor(() => expect(gates().feedback).toBe(true));
      expect(renderedPoint(selectedRing)).toBe(true);
      expect(savedReads).toHaveBeenCalledTimes(beforeExplicitReads + 2);
      expect(outgoing.filter(message => message.type === "rustEvaluationResponse")).toHaveLength(beforeExplicitRust);

      const duringSavedRead = async (change: () => Promise<void>, read = actualRead) => {
        let release!: () => void;
        const blocked = new Promise<void>(resolve => { release = resolve; });
        const prior = savedReads.mock.calls.length;
        savedReads.mockImplementationOnce(async uri => { await blocked; return read(uri); });
        try {
          expect(gates().feedback).toBe(true);
          await act(async () => { void commandHandlerFor(command)!(); });
          await vi.waitFor(() => expect(savedReads).toHaveBeenCalledTimes(prior + 1));
          const answering = incoming.findLast(message => message.type === "canvasOperationRefusalChecked");
          expect(answering).toMatchObject({ current: true });
          await inbound(answering!);
          expect(savedReads).toHaveBeenCalledTimes(prior + 1);
          await change();
        } finally {
          release();
          await settleAsync();
        }
        expect(evidence()).toEqual(settledEvidence);
      };
      // Delayed watcher: restoration during the explicit saved-file read
      // cannot produce a missing notice or fall into normal navigation.
      await duringSavedRead(async () => { await rename(renamedPath, libraryPath); });
      await rename(libraryPath, renamedPath);
      // Unknown I/O is not FileNotFound, even with an older missing publication.
      await duringSavedRead(async () => undefined, async () => { throw Object.assign(new Error("unreadable"), { code: "EACCES" }); });
      // Temporary panel focus loss and return still retire that invocation.
      await duringSavedRead(async () => {
        await act(async () => { panel!.active = false; emitPanelViewState(panel!); });
        expect(gates().feedback).toBe(false);
        await act(async () => { panel!.active = true; emitPanelViewState(panel!); });
        expect(gates().feedback).toBe(true);
      });
      await duringSavedRead(async () => {
        await act(async () => {
          await inbound({ type: "webviewEditableFocus", focused: true });
        });
        expect(gates()).toMatchObject({ feedback: false, key: false, palette: false });
        await act(async () => {
          await inbound({ type: "webviewEditableFocus", focused: false });
        });
        expect(gates().feedback).toBe(true);
      });
      await duringSavedRead(async () => {
        await act(async () => { useCadUiStore.getState().toggleCanvasLayerVisibility('source-layer:builtin:default'); });
        await vi.waitFor(() => expect(gates().feedback).toBe(false));
        await act(async () => { useCadUiStore.getState().toggleCanvasLayerVisibility('source-layer:builtin:default'); });
        await vi.waitFor(() => expect(gates().feedback).toBe(true));
      });

      // The Host still sees the original offer: delay the actual renderer's
      // withdrawal and make the final response inspect the changed selection.
      const selectionBefore = useCadUiStore.getState();
      const releaseSelection = () => useCadUiStore.setState({
        selectedElementId: selectionBefore.selectedElementId,
        selectedElementIds: selectionBefore.selectedElementIds,
        selectionAnchorElementId: selectionBefore.selectionAnchorElementId,
        selectionSubject: selectionBefore.selectionSubject
      });
      const otherPoint = outgoing.flatMap(message => message.type === "rustEvaluationResponse"
        ? (message.payload as EvaluationPayload).computedGeometry : []).find(shape => shape.kind === "point" && shape.x === 50);
      if (!otherPoint) throw new Error("Expected a different rendered point");
      for (const changeSelection of [
        () => useCadUiStore.getState().setSelectedElementId(null),
        () => useCadUiStore.getState().setSelectedBindingId("other-subject"),
        () => useCadUiStore.setState({
          selectedElementId: otherPoint.elementId, selectedElementIds: [otherPoint.elementId],
          selectionAnchorElementId: otherPoint.elementId, selectionSubject: { kind: "elements" }
        })
      ]) {
        const start = incoming.length;
        const held: VscodeToExtensionMessage[] = [];
        holdRendererMessage = message => {
          if (message.type !== "canvasMissingDefinitionDisplay") return false;
          held.push(message);
          return true;
        };
        try {
          await duringSavedRead(async () => {
            await act(async () => { changeSelection(); });
            expect(renderedPoint(selectedRing)).toBe(false);
            expect(gates().feedback).toBe(true);
            expect(held).toContainEqual(expect.objectContaining({
              type: "canvasMissingDefinitionDisplay", gate: expect.any(Number)
            }));
          });
          expect(incoming.slice(start)).toContainEqual(expect.objectContaining({
            type: "canvasOperationRefusalChecked", phase: "final", current: false
          }));
        } finally {
          holdRendererMessage = undefined;
          await act(async () => { for (const message of held) await inbound(message); });
          await act(async () => { releaseSelection(); });
        }
        await vi.waitFor(() => expect(gates().feedback).toBe(true));
      }

      const captureFinalAnswer = async () => {
        let finalAnswer: Extract<VscodeToExtensionMessage, { type: "canvasOperationRefusalChecked" }> | undefined;
        holdRendererMessage = message => {
          if (message.type !== "canvasOperationRefusalChecked" || message.phase !== "final") return false;
          finalAnswer = message;
          return true;
        };
        try {
          await dispatch(gates().key);
          if (!finalAnswer) throw new Error("Expected a held real final reply");
          expect(finalAnswer.current).toBe(true);
          return finalAnswer;
        } finally {
          holdRendererMessage = undefined;
        }
      };
      // A foreign incarnation cannot consume a genuine final-phase reply.
      const finalAnswer = await captureFinalAnswer();
      await inbound({ ...finalAnswer, incarnationId: "foreign" });
      expect(evidence()).toEqual(settledEvidence);
      // Cancel focus ownership and return; neither the outstanding reply nor
      // a replay can be used by the replacement context.
      await act(async () => {
        panel!.active = false; emitPanelViewState(panel!);
        panel!.active = true; emitPanelViewState(panel!);
      });
      await inbound(finalAnswer);
      expect(evidence()).toEqual(settledEvidence);

      // The reply was valid when the renderer emitted it; a real withdrawal
      // reaching the Host before that reply is consumed must still win.
      const withdrawnAnswer = await captureFinalAnswer();
      await act(async () => { useCadUiStore.getState().setSelectedElementId(null); });
      await vi.waitFor(() => expect(gates().feedback).toBe(false));
      await inbound(withdrawnAnswer);
      expect(evidence()).toEqual(settledEvidence);
      await act(async () => { releaseSelection(); });
      await vi.waitFor(() => expect(gates().feedback).toBe(true));
      const restoreAnswer = await captureFinalAnswer();

      expect(doc.version).toBe(1);
      expect(doc.getText()).toBe(source);
      expect(editor.selection).toBe(caret);
      expect(useCadUiStore.getState().selectedElementId).toBe(initialId);

      // Capture the old native admission before invalidation, and delay
      // completion of the actual setContext(false) across the graph restore.
      let clearNativeContext!: () => void;
      const nativeContextBarrier = new Promise<void>(resolve => { clearNativeContext = resolve; });
      const execute = mocks.executeCommand.getMockImplementation();
      const oldAdmission = gates().key;
      mocks.executeCommand.mockImplementation((...args: unknown[]) =>
        args[0] === "setContext" && args[1] === "nuinuiCAD.canvasCanExplainMissingDefinition" && args[2] === false
          ? nativeContextBarrier : execute?.(...args));
      const heldObservations: VscodeToExtensionMessage[] = [];
      holdRendererMessage = message => {
        if (message.type !== "canvasObservationPublication") return false;
        heldObservations.push(message);
        return true;
      };
      try {
        expect(oldAdmission).toBe(true);
        let dispatchedAtTransition = false;
        onHostMessage = message => {
          if (!dispatchedAtTransition && message.type === "multiDocumentGraphPublication" &&
              (message.status === "building" || message.status === "invalidated")) {
            dispatchedAtTransition = true;
            void commandHandlerFor(command)!();
          }
        };
        await duringSavedRead(async () => {
          await rename(renamedPath, libraryPath);
          await act(async () => { watcher!.create!(vscode.Uri.file(libraryPath)); });
          await vi.waitFor(() => expect(gates().feedback).toBe(false)); // write requested, not completed
          expect(dispatchedAtTransition).toBe(true);
          // A prior positive reply cannot be used after the Host learns that
          // the saved file was restored and the old graph authority retired.
          await inbound(restoreAnswer);
          expect(evidence()).toEqual(settledEvidence);
        });
        await graphFor(true);
        await dispatch(oldAdmission);
        expect(evidence()).toEqual(settledEvidence);
        expect(editor.selection).toBe(caret);
        holdRendererMessage = undefined;
        await act(async () => { for (const message of heldObservations) await inbound(message); });
        if (fixture.id === "D01") {
          // The restored renderer can open a real overlap menu while VS Code
          // still has the old feedback-only context (clear is held above).
          await chooseTarget();
          const position = worldToScreen({ x: 80, y: -20 }, { width: 500, height: 400 },
            useCadUiStore.getState().canvasViewport);
          await act(async () => {
            fireEvent.pointerDown(viewport, { clientX: position.x, clientY: position.y, pointerId: 2084, button: 0, buttons: 1 });
            fireEvent.pointerUp(viewport, { clientX: position.x, clientY: position.y, pointerId: 2084, button: 0, buttons: 0 });
          });
          expect(viewport.querySelector(".canvas-overlap-candidate-menu--ordinary")).not.toBeNull();
          await vi.waitFor(() => expect(gates().overlap).toBe(true));
          await dispatch(oldAdmission);
          expect(mocks.showErrorMessage.mock.lastCall).toEqual(["nuinuiCAD: Confirm the overlapping selection candidate first."]);
          settledEvidence = { ...settledEvidence, notices: settledEvidence.notices + 1 };
          expect(evidence()).toEqual(settledEvidence);
          await act(async () => { fireEvent.keyDown(viewport, { key: "Escape" }); });
          await vi.waitFor(() => expect(gates().overlap).toBe(false));
        }
        // A real valid element-menu command uses the current selection even
        // while the now-irrelevant native setContext(false) is still held.
        await chooseTarget();
        const beforeMenu = evidence();
        await act(async () => {
          await commandHandlerFor(command)!({ webviewId: "nuinuiCAD.canvas", webviewSection: "element" });
          await Promise.all([...pending]);
        });
        expect(evidence()).toEqual({ ...beforeMenu, requests: beforeMenu.requests + 1, shows: beforeMenu.shows + 1 });
        expect(editor.selection.active).toEqual(doc.positionAt(fixture.targetOffset(source)));
      } finally {
        holdRendererMessage = undefined;
        onHostMessage = undefined;
        clearNativeContext();
        mocks.executeCommand.mockImplementation((...args: unknown[]) => execute?.(...args));
        await settleAsync();
      }
      await chooseTarget();
      const recovered = evidence();
      await dispatch(gates().key);
      await vi.waitFor(() => expect(editor.selection.active).toEqual(doc.positionAt(fixture.targetOffset(source))));
      expect(evidence().notices).toBe(recovered.notices);
      if (fixture.id === "D02") {
        const target = await host.provideDefinition(native, doc.positionAt(fixture.targetOffset(source)) as vscode.Position);
        expect(target).toMatchObject({ handled: true, value: [{ targetUri: { fsPath: libraryPath } }] });
        await chooseTarget({ x: 50, y: 10 });
        await dispatch(gates().key);
        const callerB = source.indexOf("Panel(x: 50)");
        await vi.waitFor(() => expect(editor.selection.active).toEqual(doc.positionAt(callerB)));
        const targetB = await host.provideDefinition(native, doc.positionAt(callerB) as vscode.Position);
        expect(targetB).toMatchObject({ handled: true, value: [{ targetUri: { fsPath: libraryPath } }] });
        expect(evidence().notices).toBe(recovered.notices);
        await chooseTarget();
      }
      // Isolate the pre-watcher race from the settled-graph feedback gate.
      expect((await graphFor(true)).valid).toBe(true);
      const beforeRace = evidence();
      const previousDefinitions = resolveDefinition.mock.calls.length;
      await rename(libraryPath, renamedPath);
      expect(gates().key).toBe(true);
      await dispatch(gates().key);
      await vi.waitFor(() => expect(evidence().requests).toBe(beforeRace.requests + 1));
      await settleAsync();
      expect(resolveDefinition).toHaveBeenCalledTimes(previousDefinitions + 1);
      const preWatcherResolution = await resolveDefinition.mock.results.at(-1)?.value;
      if (fixture.id === "D01") {
        expect(preWatcherResolution).toMatchObject({
          handled: true, value: { range: { from: fixture.targetOffset(source), to: fixture.targetOffset(source) + 1 } }
        });
        expect(evidence()).toEqual({ ...beforeRace, requests: beforeRace.requests + 1, shows: beforeRace.shows + 1 });
        expect(editor.selection.active).toEqual(doc.positionAt(fixture.targetOffset(source)));
      } else {
        expect(preWatcherResolution).toEqual({ handled: true, value: undefined });
        expect(evidence()).toMatchObject({
          requests: beforeRace.requests + 1, opens: beforeRace.opens, shows: beforeRace.shows,
          edits: beforeRace.edits, notices: beforeRace.notices
        });
      }
      if (fixture.id === "D01") {
        await act(async () => { watcher!.delete!(vscode.Uri.file(libraryPath)); });
        await graphFor(false);
        await vi.waitFor(() => expect(gates().feedback).toBe(true));
        let disposedAnswer: VscodeToExtensionMessage | undefined;
        holdRendererMessage = message => {
          if (message.type !== "canvasOperationRefusalChecked" || message.phase !== "final") return false;
          disposedAnswer = message;
          return true;
        };
        await dispatch(gates().key);
        holdRendererMessage = undefined;
        expect(disposedAnswer).toMatchObject({ current: true, phase: "final" });
        const beforeReopen = evidence();
        mounted!.unmount();
        mounted = undefined;
        panel!.dispose();
        panel = openPanelFor(editor);
        const reopened = messageHandlerFor(panel);
        await inbound(disposedAnswer!);
        await reopened(disposedAnswer!);
        expect(evidence()).toEqual(beforeReopen);
        expect(gates().feedback).toBe(false);
      }
      expect(doc.getText()).toBe(source);
      expect(doc.version).toBe(1);
      expect(errors).toEqual([]);
      if (fixture.id === "D02") {
        await graphFor(false);
        await vi.waitFor(() => expect(gates().feedback).toBe(true));
        // Removing the import is an ordinary authored edit, not a restore.
        // A fresh root-only selection must work after stale feedback is gone.
        const authored = "nui 1\npoint Fresh = coordinate(x: 10, y: 10)";
        const oldNotices = evidence().notices;
        doc.version++;
        doc.setSourceText(authored);
        await act(async () => { emitDocumentChange(doc); });
        await vi.waitFor(() => expect(gates().feedback).toBe(false));
        await vi.waitFor(() => expect(incoming).toContainEqual(expect.objectContaining({
          type: "canvasFrameDrawn", documentVersion: doc.version
        })));
        await chooseTarget();
        const beforeFresh = evidence();
        await dispatch(gates().key);
        await vi.waitFor(() => expect(evidence().requests).toBe(beforeFresh.requests + 1));
        expect(incoming.findLast(message => message.type === "canvasSourceDefinitionResult")).toMatchObject({
          documentVersion: doc.version, range: { from: authored.indexOf("Fresh"), to: authored.indexOf("Fresh") + "Fresh".length }
        });
        expect(evidence().notices).toBe(oldNotices);
        expect(errors).toEqual([]);
      }
    } finally {
      mounted?.unmount();
      await Promise.allSettled([...pending]);
      panel?.dispose();
      setVscodeWebviewApi(previousApi ?? { postMessage: () => undefined });
      canvas.mockRestore();
      bounds.mockRestore();
      width.mockRestore();
      height.mockRestore();
      vi.unstubAllGlobals();
      host.dispose();
      rust.dispose();
      await rm(folder, { recursive: true, force: true });
    }
  }, 20_000);

  it("#1849 shares exact Canvas and Pick Rust work, but not across a saved dependency edit", async () => {
    const directory = realpathSync(await mkdtemp(join(tmpdir(), "nui-1849-eval-")));
    const rootPath = join(directory, "root.nui");
    const libraryPath = join(directory, "library.nui");
    const source = 'nui 1\nimport "./library.nui" as lib\ninstance Root = lib::M()\npoint A = coordinate(x: 0, y: 0)\npoint B = offset(from: A, dx: 10, dy: 0)\n\n';
    const library = "nui 1\nexport module M() {\n  export line Out = segment(start: (0, 0), end: (10, 0))\n}\n";
    const host = createVscodeModuleMultiDocumentHost();
    const rust = createRustStdioParityClient(process.cwd(), {
      prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
    });
    const evaluate = vi.fn(rust.evaluateInput);
    let panel: TestPanel | undefined;
    const { ReferencePickGraphEvaluationReuse } = await import("./referencePickGraphEvaluationReuse");
    const joinGraphRequest = vi.spyOn(ReferencePickGraphEvaluationReuse.prototype, "request");
    try {
      await writeFile(rootPath, source);
      await writeFile(libraryPath, library);
      const document = documentFor(rootPath, `file://${rootPath}`, source);
      document.languageId = "nui";
      const editor = editorFor(document);
      const select = (offset: number) => {
        const lines = source.slice(0, offset).split("\n");
        const position = { line: lines.length - 1, character: lines.at(-1)!.length };
        Object.assign(editor.selection, { anchor: position, active: position, start: position, end: position, isEmpty: true });
      };
      select(source.length);
      mocks.evaluateRust = evaluate;
      setup(false, editor, [document], undefined, () => host.start());
      mocks.showTextDocument.mockResolvedValue(editor);
      const canvas = panel = openPanelFor(editor);
      let acceptsGraph: boolean | Promise<boolean> = true;
      canvas.webview.postMessage.mockImplementation(async (message: ExtensionToVscodeMessage) =>
        message.type !== "multiDocumentGraphPublication" || acceptsGraph);
      const primary = rawMessageHandlerFor(canvas);
      const listeners = new Set<(message: unknown) => unknown>();
      canvas.webview.onDidReceiveMessage.mockImplementation(listener => {
        listeners.add(listener);
        return { dispose: () => listeners.delete(listener) };
      });
      const mainHandle = messageHandlerFor(canvas);
      const messages = () => canvas.webview.postMessage.mock.calls.map(([message]) => message as ExtensionToVscodeMessage);
      const waitForPublication = (differentFrom?: number) => vi.waitFor(() => {
        const current = messages().findLast(m => m.type === "multiDocumentGraphPublication" &&
          m.status === "current" && m.graph.revision !== differentFrom);
        if (!current || current.status !== "current" || !current.canvasRuntime) throw new Error("Missing imported graph");
        return { publication: current, input: current.canvasRuntime.preparedRustEvaluation.input };
      });
      const requestCanvas = async (id: number, { publication, input }: Awaited<ReturnType<typeof waitForPublication>>) => {
        await primary(JSON.parse(JSON.stringify({
          type: "rustEvaluationRequest", id, input,
          canvasGraphIdentity: {
            documentVersion: publication.documentVersion, hostDocumentUri: publication.hostDocumentUri,
            graphRevision: publication.graph.revision, sourceRevision: publication.graph.rootSource.sourceRevision
          }
        })));
        const response = messages().findLast(m => m.type === "rustEvaluationResponse" && m.id === id);
        if (response?.type !== "rustEvaluationResponse") throw new Error("Missing Canvas Rust response");
        return response.payload as EvaluationPayload;
      };
      const startPick = commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas")!;
      const pick = async (expectedRevision: number, mode = "browse", from = messages().length, start = true) => {
        if (start) await startPick();
        const request = await vi.waitFor(() => {
          const start = messages().slice(from).find(m => m.type === "referencePickStartRequest");
          if (!start || !start.graphSnapshot) throw new Error("Missing Host Pick projection");
          return start;
        });
        expect(request.mode).toBe(mode);
        expect(request.graphSnapshot?.graphRevision).toBe(expectedRevision);
        if (mode === "browse") {
          expect(request.graphSnapshot?.result.browseReferences).toContainEqual({ base: "Root::Out" });
        } else {
          expect(request.graphSnapshot?.result.candidateReferences).toContainEqual({ base: "A" });
        }
        for (const listener of listeners) {
          listener({ ...request.graphSnapshot?.result, status: "canceled" });
        }
        return request;
      };
      await mainHandle({ type: "webviewReady" });
      const first = await waitForPublication();
      // A real renderer may request Rust before postMessage reports success.
      acceptsGraph = false;
      await mainHandle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      let issuePublication!: (accepted: boolean) => void;
      acceptsGraph = new Promise<boolean>(resolve => { issuePublication = resolve; });
      await mainHandle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      let initial: EvaluationPayload;
      try {
        initial = await requestCanvas(41, first); // Do not hold Canvas pending the delivery result.
      } finally {
        issuePublication(true);
        acceptsGraph = true;
      }
      expect(initial.computedGeometry).toContainEqual(expect.objectContaining({ kind: "line", end: expect.objectContaining({ x: 10, y: 0 }) }));
      const started = await pick(first.publication.graph.revision);
      const repeated = await pick(first.publication.graph.revision);
      expect(repeated.requestId).not.toBe(started.requestId);
      expect(evaluate).toHaveBeenCalledTimes(1);

      const target = source.indexOf("from: A") + "from: ".length;
      select(target);
      const sharedTarget = await pick(first.publication.graph.revision, "target-bound");
      expect(evaluate).toHaveBeenCalledTimes(1);
      expect(sharedTarget.targetProof).toBeTruthy();

      // Force a real independent Rust evaluation of the same target through the
      // ordinary Host route: this replay has not reached the Canvas.
      acceptsGraph = false;
      await mainHandle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      const separateTarget = await pick(first.publication.graph.revision, "target-bound");
      expect(evaluate).toHaveBeenCalledTimes(2);
      expect(evaluate.mock.calls[1]?.[0]).toEqual(evaluate.mock.calls[0]?.[0]);
      expect(sharedTarget.targetProof).toEqual(separateTarget.targetProof);
      const comparable = (request: typeof sharedTarget) => {
        const { result, ...projection } = request.graphSnapshot!;
        return { ...projection, result: { ...result, requestId: 0 } };
      };
      expect(comparable(sharedTarget)).toEqual(comparable(separateTarget));
      acceptsGraph = true;
      await mainHandle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      await requestCanvas(43, first);
      expect(evaluate).toHaveBeenCalledTimes(3);

      // A save observation is registered before its file read finishes.
      const observedHost = host as unknown as {
        savedFileChanged(uri: vscode.Uri, kind: "change"): Promise<void>;
        readSavedSnapshot(uri: vscode.Uri): Promise<unknown>;
      };
      const readSaved = observedHost.readSavedSnapshot.bind(observedHost);
      let releaseSaved!: () => void;
      const holdSaved = new Promise<void>(resolve => { releaseSaved = resolve; });
      const read = vi.spyOn(observedHost, "readSavedSnapshot")
        .mockImplementationOnce(async uri => { await holdSaved; return readSaved(uri); });
      await writeFile(libraryPath, library.replace("(10, 0)", "(15, 0)"));
      const save = observedHost.savedFileChanged(vscode.Uri.file(libraryPath), "change");
      try {
        await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
        const from = messages().length;
        const errors = mocks.showErrorMessage.mock.calls.length;
        await startPick();
        await vi.waitFor(() => expect(mocks.showErrorMessage.mock.calls.length).toBe(errors + 1));
        expect(messages().slice(from).some(m => m.type === "referencePickStartRequest")).toBe(false);
        expect(evaluate).toHaveBeenCalledTimes(3);
      } finally {
        releaseSaved();
        await save;
        read.mockRestore();
      }

      const changed = await waitForPublication(first.publication.graph.revision);
      expect(changed.publication.documentVersion).toBe(first.publication.documentVersion);
      await mainHandle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      let releaseRust!: () => void;
      const holdRust = new Promise<void>(resolve => { releaseRust = resolve; });
      evaluate.mockImplementationOnce(async input => { await holdRust; return rust.evaluateInput(input); });
      const from = messages().length;
      const joinCount = joinGraphRequest.mock.calls.length;
      let canvasWait: ReturnType<typeof requestCanvas> | undefined;
      try {
        await startPick();
        await vi.waitFor(() => expect(joinGraphRequest.mock.calls.length).toBe(joinCount + 1));
        canvasWait = requestCanvas(42, changed);
        await vi.waitFor(() => expect(joinGraphRequest.mock.calls.length).toBe(joinCount + 2));
        expect(evaluate).toHaveBeenCalledTimes(4);
        expect(joinGraphRequest.mock.results.at(-1)?.value).toBe(joinGraphRequest.mock.results.at(-2)?.value);
        // A second real invocation cancels the in-flight Pick without canceling the shared Canvas work.
        await startPick();
        await vi.waitFor(() => expect(messages().slice(from)).toContainEqual(
          expect.objectContaining({ type: "referencePickCancelRequest" })
        ));
      } finally {
        releaseRust();
      }
      if (!canvasWait) throw new Error("Canvas did not join the held Pick evaluation");
      const latest = await canvasWait;
      const successor = await pick(changed.publication.graph.revision, "target-bound", from, false);
      const canceled = messages().slice(from).find(m => m.type === "referencePickCancelRequest");
      expect(canceled?.requestId).not.toBe(successor.requestId);
      expect(messages().slice(from).filter(m => m.type === "referencePickStartRequest")).toHaveLength(1);
      expect(latest.computedGeometry).toContainEqual(expect.objectContaining({ kind: "line", end: expect.objectContaining({ x: 15, y: 0 }) }));
      expect(evaluate).toHaveBeenCalledTimes(4);

      // A different open TextDocument with the exact URI cannot claim proof.
      mocks.textDocuments = [{ ...document }];
      try {
        await requestCanvas(44, changed);
        expect(evaluate).toHaveBeenCalledTimes(5);
      } finally {
        mocks.textDocuments = [document];
      }

      // Even when the evaluation starts while current, a save queued during
      // Rust work must be checked at the candidate-publication boundary.
      acceptsGraph = false;
      await mainHandle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      let finishEvaluation!: () => void;
      const holdEvaluation = new Promise<void>(resolve => { finishEvaluation = resolve; });
      evaluate.mockImplementationOnce(async input => { await holdEvaluation; return rust.evaluateInput(input); });
      const pendingStart = messages().length;
      await startPick();
      await vi.waitFor(() => expect(evaluate).toHaveBeenCalledTimes(6));
      let finishSecondSave!: () => void;
      const holdSecondSave = new Promise<void>(resolve => { finishSecondSave = resolve; });
      const nextRead = vi.spyOn(observedHost, "readSavedSnapshot")
        .mockImplementationOnce(async uri => { await holdSecondSave; return readSaved(uri); });
      await writeFile(libraryPath, library.replace("(10, 0)", "(20, 0)"));
      const secondSave = observedHost.savedFileChanged(vscode.Uri.file(libraryPath), "change");
      try {
        const errors = mocks.showErrorMessage.mock.calls.length;
        finishEvaluation();
        await vi.waitFor(() => expect(mocks.showErrorMessage.mock.calls.length).toBe(errors + 1));
        expect(messages().slice(pendingStart).some(m => m.type === "referencePickStartRequest")).toBe(false);
      } finally {
        finishEvaluation();
        finishSecondSave();
        await secondSave;
        nextRead.mockRestore();
      }
    } finally {
      joinGraphRequest.mockRestore();
      panel?.dispose();
      host.dispose();
      rust.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  }, 20_000);

  it("#1761 copies the selected imported reference through the registered normal Canvas Rust result", async () => {
    const directory = realpathSync(await mkdtemp(join(tmpdir(), "nuinui-1761-copy-")));
    const rootPath = join(directory, "root.nui");
    const libraryPath = join(directory, "pick_group_lib.nui");
    const library = "nui 1\nexport module M(y: number) {\n  export line Out = segment(start: (0, y), end: (10, y))\n}\n";
    const source = [
      "nui 1", 'import "./pick_group_lib.nui" as lib', "instance Root = lib::M(y: 0)",
      "group G1 {", "  instance I = lib::M(y: 20)", "}",
      "group G2 {", "  instance I = lib::M(y: 40)", "}", ""
    ].join("\n");
    const graphHost = createVscodeModuleMultiDocumentHost();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    const evaluate = vi.fn(rust.evaluateInput);
    mocks.writeReferenceClipboard.mockClear();
    let panel: TestPanel | undefined;
    try {
      await writeFile(rootPath, source);
      await writeFile(libraryPath, library);
      const document = documentFor(rootPath, `file://${rootPath}`, source);
      document.languageId = "nui";
      const editor = editorFor(document);
      mocks.evaluateRust = evaluate;
      mocks.multiDocumentHost = {
        diagnosticsStateFor: vi.fn(candidate => graphHost.diagnosticsStateFor(candidate)),
        onDiagnosticsChanged: vi.fn(),
        isCanvasEvaluationOnlyFor: vi.fn(candidate => graphHost.isCanvasEvaluationOnlyFor(candidate)),
        isCanvasGraphCommitAuthorityCurrent: vi.fn((candidate, authority) =>
          graphHost.isCanvasGraphCommitAuthorityCurrent(candidate, authority))
      };
      setup(false, editor, [document], undefined, () => graphHost.start());
      panel = openPanelFor(editor);
      panel.webview.postMessage.mockResolvedValue(true);
      const canvas = panel;
      const handle = messageHandlerFor(panel);
      const messages = () => canvas.webview.postMessage.mock.calls.map(([message]) => message as ExtensionToVscodeMessage);
      await handle({ type: "webviewReady" });
      await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      const publication = await vi.waitFor(() => {
        const found = messages().reverse().find(message => message.type === "multiDocumentGraphPublication" &&
          message.status === "current" && message.graph.valid && message.canvasRuntime && !message.canvasRuntime.identityOnly);
        if (found?.type !== "multiDocumentGraphPublication" || found.status !== "current" || !found.canvasRuntime) {
          throw new Error("The Canvas has not published a current imported graph");
        }
        return found;
      });
      const version = document.version;
      const hostDocumentUri = String(publication.graph.rootDocumentId);
      const graphRevision = publication.graph.revision;
      const sourceRevision = publication.graph.rootSource.sourceRevision;
      await handle({
        type: "rustEvaluationRequest", id: 42, input: publication.canvasRuntime!.preparedRustEvaluation.input,
        canvasGraphIdentity: { documentVersion: version, graphRevision, sourceRevision, hostDocumentUri }
      });
      const response = messages().reverse().find(message => message.type === "rustEvaluationResponse" && message.id === 42);
      if (response?.type !== "rustEvaluationResponse") throw new Error("Missing Rust response");
      const lines = (response.payload as Awaited<ReturnType<typeof rust.evaluateInput>>).computedGeometry
        .filter(geometry => geometry.kind === "line");
      expect(lines).toHaveLength(3);
      const state = graphHost.diagnosticsStateFor(document as unknown as vscode.TextDocument);
      if (state?.status !== "current" || state.owner !== "multi-document") throw new Error("Missing current graph compiler");
      const origins = state.snapshot.compiled.moduleMaterialization!.originByRuntimeElementId;
      const item = lines.find(geometry => geometry.kind === "line" && geometry.start.y === 40)!;
      const origin = origins.get(item.elementId)!;
      const identity = {
        generation: 1, incarnationId: canvas.incarnationId!, documentVersion: version, hostDocumentUri,
        normalizedSource: source, runtimeElementId: item.elementId,
        graph: {
          rootDocumentId: hostDocumentUri, graphRevision, sourceRevision, evaluationRequestId: 42,
          sourceDocumentId: String(origin.sourceDocumentId), instancePath: origin.instancePath,
          sourceStatementId: origin.sourceStatementId
        }
      };
      await handle({ type: "canvasReferenceCopyProof", generation: 1, incarnationId: canvas.incarnationId, identity });
      const proof = messages().reverse().find(message => message.type === "canvasReferenceCopyProofResult");
      if (proof?.type !== "canvasReferenceCopyProofResult") throw new Error("Missing selected proof");
      expect(proof.leaves.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining([
        "G2::I::Out", "G2::I::Out.start", "G2::I::Out.length", "G2::I::Out.startPoint.x"
      ]));
      expect(proof.leaves.every(leaf => leaf.sourceText.startsWith("G2::I::Out"))).toBe(true);
      const command = commandHandlerFor("nuinuiCAD.copyCanvasReference")!;
      await command({
        webviewSection: "element", "nuinuiCAD.canvasReferenceCopyGeneration": 0,
        "nuinuiCAD.canvasReferenceCopyDocument": hostDocumentUri,
        "nuinuiCAD.canvasReferenceCopyIncarnation": canvas.incarnationId
      });
      expect(messages().some(message => message.type === "canvasReferenceCopyOpen")).toBe(false);
      await command();
      const open = messages().reverse().find(message => message.type === "canvasReferenceCopyOpen");
      if (open?.type !== "canvasReferenceCopyOpen") throw new Error("Missing native copy invocation");
      const leafKey = proof.leaves.find(leaf => leaf.sourceText === "G2::I::Out.startPoint.x")!.key;
      await handle({ ...open, type: "canvasReferenceCopyLeaf", leafKey });
      expect(messages().at(-1)).toMatchObject({ type: "canvasReferenceCopyConfirm", requestId: open.requestId, leafKey });
      await handle({ ...open, type: "canvasReferenceCopyConfirmed", leafKey });
      await handle({ ...open, type: "canvasReferenceCopyConfirmed", leafKey });
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith("G2::I::Out.startPoint.x");
      const rootLine = lines.find(geometry => geometry.kind === "line" && geometry.start.y === 0)!;
      const rootOrigin = origins.get(rootLine.elementId)!;
      const openedCount = messages().filter(message => message.type === "canvasReferenceCopyOpen").length;
      for (const [generation, graph] of [
        [2, { ...identity.graph, instancePath: rootOrigin.instancePath }],
        [3, { ...identity.graph, sourceDocumentId: hostDocumentUri }]
      ] as const) {
        await handle({
          type: "canvasReferenceCopyProof", generation, incarnationId: canvas.incarnationId,
          identity: { ...identity, generation, graph }
        });
        expect(messages()).toContainEqual({ type: "canvasReferenceCopyProofResult", generation, leaves: [] });
        await command();
      }
      expect(messages().filter(message => message.type === "canvasReferenceCopyOpen")).toHaveLength(openedCount);
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(1);
      await handle({
        type: "canvasReferenceCopyProof", generation: 4, incarnationId: canvas.incarnationId,
        identity: { ...identity, generation: 4 }
      });
      // A saved dependency edit has no root document version change. Even if
      // the Webview retains the old popup, the Host must never confirm its leaf.
      await command();
      const secondOpen = messages().reverse().find(message => message.type === "canvasReferenceCopyOpen");
      if (secondOpen?.type !== "canvasReferenceCopyOpen" || secondOpen.requestId === open.requestId) {
        throw new Error("Missing second native invocation");
      }
      await writeFile(libraryPath, library.replace("end: (10, y)", "end: (12, y)"));
      expect(document.version).toBe(version);
      await handle({ ...secondOpen, type: "canvasReferenceCopyLeaf", leafKey });
      await handle({ ...secondOpen, type: "canvasReferenceCopyConfirmed", leafKey });
      expect(messages().some(message => message.type === "canvasReferenceCopyConfirm" &&
        message.requestId === secondOpen.requestId)).toBe(false);
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(1);
      expect(evaluate).toHaveBeenCalledTimes(1);
    } finally {
      panel?.dispose();
      graphHost.dispose();
      rust.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("#1743 selects proven stale geometry by left click and uses the registered native copy", async () => {
    const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-1743-stale-renderer-")));
    const rootPath = join(folder, "stage8.nui");
    const libraryPath = join(folder, "mini_lib.nui");
    const source = issue1743Stage8.replace("(120, 0)", "(120, 40)");
    const broken = source.replace("Visible.start", "Missing");
    const library = issue1743MiniLib.replace("dy: 0", "dy: 20")
      .replace("  export point Tip =", "  layer imported_markers\n  export point Tip in imported_markers =");
    const graphHost = createVscodeModuleMultiDocumentHost();
    const rust = createRustStdioParityClient(process.cwd(), {
      prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
    });
    type TestPoint = { x: number; y: number };
    const strokes: { from: TestPoint; to: TestPoint; width: number }[] = [];
    let from: TestPoint | undefined, to: TestPoint | undefined;
    const restore = [
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500),
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400),
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
        x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
      } as DOMRect),
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({ lineWidth: 0 }, {
        get: (target, key) => {
          switch (key) {
            case "measureText": return (value: string) => ({ width: value.length * 6 });
            case "beginPath": return () => { from = undefined; to = undefined; };
            case "moveTo": return (x: number, y: number) => { from = { x, y }; };
            case "lineTo": return (x: number, y: number) => { to = { x, y }; };
            case "stroke": return () => { if (from && to) strokes.push({ from, to, width: target.lineWidth }); };
            default: return Reflect.get(target, key) ?? (() => undefined);
          }
        }
      }) as unknown as CanvasRenderingContext2D)
    ];
    const resizeObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
    Object.defineProperty(globalThis, "ResizeObserver", {
      configurable: true, writable: true, value: class { observe() {} disconnect() {} }
    });
    const previousApi = vscodeWebviewApi();
    let mounted: ReturnType<typeof render> | undefined;
    let panel: TestPanel | undefined;
    const pending = new Set<Promise<void>>();
    const errors: unknown[] = [];
    try {
      await writeFile(rootPath, source);
      await writeFile(libraryPath, library);
      const doc = documentFor(rootPath, `file://${rootPath}`, source);
      doc.languageId = "nui";
      const editor = editorFor(doc);
      mocks.evaluateRust = rust.evaluateInput;
      mocks.writeReferenceClipboard.mockClear();
      setup(false, editor, [doc], undefined, () => graphHost.start());
      panel = openPanelFor(editor);
      const handle = messageHandlerFor(panel);
      const requests: VscodeToExtensionMessage[] = [];
      const replies: ExtensionToVscodeMessage[] = [];
      type ProofResult = Extract<ExtensionToVscodeMessage, { type: "canvasReferenceCopyProofResult" }>;
      let hold = false;
      let heldProof: ProofResult | undefined;
      const deliver = (message: ExtensionToVscodeMessage) => {
        const data = JSON.parse(JSON.stringify(message));
        queueMicrotask(() => act(() => { window.dispatchEvent(new MessageEvent("message", { data })); }));
      };
      panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
        replies.push(message);
        if (hold && message.type === "canvasReferenceCopyProofResult" && message.leaves.length) heldProof = message;
        else deliver(message);
        return Promise.resolve(true);
      });
      const api: VscodeWebviewApi = { postMessage: message => {
        requests.push(message);
        const operation = handle(JSON.parse(JSON.stringify(message))).catch(error => { errors.push(error); });
        pending.add(operation);
        void operation.then(() => pending.delete(operation));
      } };
      setVscodeWebviewApi(api);
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
      const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
        "../../src/vscode/VSCodeApp.tsx?issue1743-stale-real-canvas"
      );
      mounted = render(createElement(VSCodeApp, { api }));
      const viewport = mounted.container.querySelector<HTMLElement>("[data-canvas-viewport='true']")!;
      Object.assign(viewport, { setPointerCapture: vi.fn(), hasPointerCapture: () => false, releasePointerCapture: vi.fn() });
      const changeSource = async (text: string) => act(async () => {
        doc.version += 1;
        doc.isDirty = true;
        doc.setSourceText(text);
        emitDocumentChange(doc);
      });
      await vi.waitFor(() => expect(requests).toContainEqual(expect.objectContaining({ type: "canvasFrameDrawn", documentVersion: doc.version })));
      await changeSource(broken);
      await vi.waitFor(() => expect(replies).toContainEqual(expect.objectContaining({
        type: "rustEvaluationResponse", staleIncarnationId: expect.any(String)
      })));
      const oldPublication = replies.findLast(message => message.type === "multiDocumentGraphPublication" &&
        message.status === "current" && message.canvasRuntime?.staleForCurrent);
      if (oldPublication?.type !== "multiDocumentGraphPublication" || oldPublication.status !== "current") throw Error("missing stale frame");
      const oldElements = oldPublication.canvasRuntime!.preparedRustEvaluation.input.elements;
      const visible = oldElements.find(element => element.name === "Visible")!.id;
      const tip = oldElements.find(element => element.name === "Tip")!.id;
      const probe = oldElements.find(element => element.name === "Probe")!.id;
      const before = useCadUiStore.getState();
      const requestCount = () => requests.filter(message => message.type === "rustEvaluationRequest").length;
      const screenPoint = (x: number, y: number) =>
        worldToScreen({ x, y }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
      const visibleStroke = () => strokes.findLast(stroke =>
        stroke.from.x === screenPoint(0, 0).x && stroke.from.y === screenPoint(0, 0).y &&
        stroke.to.x === screenPoint(80, 0).x && stroke.to.y === screenPoint(80, 0).y);
      const initialStrokeWidth = await vi.waitFor(() => {
        const stroke = visibleStroke();
        if (!stroke) throw Error("missing visible line paint");
        return stroke.width;
      });
      const rustCount = requestCount();
      const compilerCount = { ...copyCompilerTrace };
      const click = async (x: number, y: number, dragX = 0) => {
        const point = screenPoint(x, y);
        await act(async () => {
          fireEvent.pointerDown(viewport, { clientX: point.x, clientY: point.y, pointerId: 1, button: 0, buttons: 1 });
          if (dragX) fireEvent.pointerMove(viewport, { clientX: point.x + dragX, clientY: point.y, pointerId: 1, button: 0, buttons: 1 });
          fireEvent.pointerUp(viewport, { clientX: point.x + dragX, clientY: point.y, pointerId: 1, button: 0, buttons: 0 });
        });
        return point;
      };
      const cue = () => mounted!.container.querySelector("[data-stale-reference-copy-selection]");
      const assertSelection = async (id: string, phase: string) => {
        await vi.waitFor(() => expect(cue()?.getAttribute("data-stale-reference-copy-selection"), phase).toBe(id));
        expect(cue()?.textContent).toMatch(/Unverified/i);
        expect(useCadUiStore.getState().selectedElementIds).toEqual(before.selectedElementIds);
        expect(latestContextValueFor("nuinuiCAD.canvasCanExplainMissingDefinition")).toBe(false);
      };
      const command = commandHandlerFor("nuinuiCAD.copyCanvasReference")!;
      const open = async (context?: object) => act(async () => { await (context ? command(context) : command()); });
      const chooseReference = async (identity: string, label: "start" | "Body") => {
        const popup = await screen.findByRole("tree", { name: "Copy Reference" });
        const item = await findCopyReferenceLeaf(popup, identity, label);
        await act(async () => { fireEvent.click(item); });
        await vi.waitFor(() => expect(screen.queryByRole("tree", { name: "Copy Reference" })).toBeNull());
      };
      const point = await click(40, 0);
      await vi.waitFor(() => expect(requests.filter(m => m.type === "canvasReferenceCopyProof").at(-1)).toMatchObject({
        identity: { runtimeElementId: visible, staleGraph: expect.any(Object) }
      }));
      await assertSelection(visible, "after the first click");
      expect(latestContextValueFor("nuinuiCAD.canvasCanExplainEmptyCopy")).toBe(false);
      await vi.waitFor(() => expect(visibleStroke()?.width).toBeGreaterThan(initialStrokeWidth));
      fireEvent.contextMenu(viewport, { button: 2, clientX: point.x, clientY: point.y });
      const context = JSON.parse(viewport.dataset.vscodeContext!);
      expect(context).toMatchObject({ webviewSection: "staleReferenceCopy", "nuinuiCAD.canvasCanCopyReference": true,
        "nuinuiCAD.canvasHasSelection": false, "nuinuiCAD.canvasCanSelectInstance": false });
      await open(context);
      await chooseReference("Visible", "start");
      await vi.waitFor(() => expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith("Visible.start"));

      await open();
      await chooseReference("Visible", "start");
      await vi.waitFor(() => expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(2));
      await open();
      fireEvent.keyDown(await screen.findByRole("tree", { name: "Copy Reference" }), { key: "Escape" });
      await vi.waitFor(() => expect(screen.queryByRole("tree", { name: "Copy Reference" })).toBeNull());
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(2);

      viewport.focus();
      await act(async () => { fireEvent.keyDown(viewport, { key: "Escape" }); });
      expect(cue()).toBeNull();
      await click(10, 20);
      await assertSelection(tip, "after selecting the imported point");
      await open();
      await chooseReference("N::Tip", "Body");
      await vi.waitFor(() => expect(mocks.writeReferenceClipboard.mock.calls).toEqual([["Visible.start"], ["Visible.start"], ["N::Tip"]]));

      // This layer is declared and used only by the saved imported Module.
      // Hiding it retires a live native invocation, not the entire stale frame.
      const importedLayer = await screen.findByRole("checkbox", { name: "Show layer imported_markers" }) as HTMLInputElement;
      expect(importedLayer.checked).toBe(true);
      const importedPoint = screenPoint(10, 20);
      fireEvent.contextMenu(viewport, { button: 2, clientX: importedPoint.x, clientY: importedPoint.y });
      const importedContext = JSON.parse(viewport.dataset.vscodeContext!);
      await open(importedContext);
      await screen.findByRole("tree", { name: "Copy Reference" });
      await act(async () => { fireEvent.click(importedLayer); });
      expect(importedLayer.checked).toBe(false);
      await vi.waitFor(() => expect(screen.queryByRole("tree", { name: "Copy Reference" })).toBeNull());
      expect(cue()).toBeNull();
      const tipProofs = () => requests.filter(message =>
        message.type === "canvasReferenceCopyProof" && message.identity?.runtimeElementId === tip).length;
      const beforeHiddenClick = tipProofs();
      await click(10, 20);
      expect(tipProofs()).toBe(beforeHiddenClick);
      fireEvent.contextMenu(viewport, { button: 2, clientX: importedPoint.x, clientY: importedPoint.y });
      expect(JSON.parse(viewport.dataset.vscodeContext!)).not.toHaveProperty("nuinuiCAD.canvasCanCopyReference");
      await open(importedContext);
      await open();
      expect(cue()).toBeNull();
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(3);

      // A root drawable is still provable: this was a dependency-layer filter,
      // not a fallback that disabled all stale interaction.
      await click(40, 0);
      await assertSelection(visible, "while the imported layer is hidden");
      await click(-60, 50);
      expect(cue()).toBeNull();
      await act(async () => { fireEvent.click(importedLayer); });
      expect(importedLayer.checked).toBe(true);
      expect(tipProofs()).toBe(beforeHiddenClick);
      expect(cue()).toBeNull();
      await open();
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(3);
      await click(10, 20);
      await assertSelection(tip, "only after a new imported-point click after layer restoration");
      expect(tipProofs()).toBe(beforeHiddenClick + 1);

      await click(90, 30);
      await vi.waitFor(() => expect(requests).toContainEqual(expect.objectContaining({
        type: "canvasReferenceCopyProof", identity: expect.objectContaining({ runtimeElementId: probe })
      })));
      await vi.waitFor(() => expect(mounted!.container.querySelector("[data-stale-reference-copy-refused]")).not.toBeNull());
      expect(cue()).toBeNull();
      await open();
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(3);

      await click(40, 0, 25);
      expect(cue()).toBeNull();
      hold = true;
      await click(40, 0);
      await vi.waitFor(() => expect(heldProof?.unverified).toBe(true));
      expect(cue()).toBeNull();
      await click(-60, 50);
      hold = false;
      await act(async () => { deliver(heldProof!); });
      expect(cue()).toBeNull();
      await open();
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(3);

      await click(40, 0);
      await assertSelection(visible, "after invalidating the held proof");
      await act(async () => useCadUiStore.getState().toggleCanvasLayerVisibility(DEFAULT_SOURCE_LAYER_ID));
      expect(cue()).toBeNull();
      await open(context);
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(3);
      await act(async () => useCadUiStore.getState().toggleCanvasLayerVisibility(DEFAULT_SOURCE_LAYER_ID));
      expect(cue()).toBeNull();
      await click(40, 0);
      await assertSelection(visible, "after making the layer visible again");
      const visibility = vi.spyOn(globalThis.document, "visibilityState", "get").mockReturnValue("hidden");
      try {
        await act(async () => { globalThis.document.dispatchEvent(new Event("visibilitychange")); });
        expect(cue()).toBeNull();
      } finally {
        visibility.mockRestore();
      }
      await open();
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(3);
      await click(40, 0);
      await assertSelection(visible, "after a new click on return to Canvas");
      expect(requestCount()).toBe(rustCount);
      expect(copyCompilerTrace).toEqual(compilerCount);
      expect(doc.getText()).toBe(broken);
      await changeSource(source);
      await vi.waitFor(() => expect(requests).toContainEqual(expect.objectContaining({ type: "canvasFrameDrawn", documentVersion: doc.version })));
      expect(cue()).toBeNull();
      expect(useCadUiStore.getState().selectedElementIds).toEqual(before.selectedElementIds);
      expect(requests.some(message => message.type === "canvasCommit" || message.type === "canvasHistoryRequest")).toBe(false);
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(3);
      expect(errors).toEqual([]);
    } finally {
      mounted?.unmount();
      setVscodeWebviewApi(previousApi);
      panel?.dispose();
      graphHost.dispose();
      rust.dispose();
      await Promise.allSettled(pending);
      restore.forEach(spy => spy.mockRestore());
      if (resizeObserver) Object.defineProperty(globalThis, "ResizeObserver", resizeObserver);
      else Reflect.deleteProperty(globalThis, "ResizeObserver");
      await rm(folder, { recursive: true, force: true });
    }
  }, 30_000);

  it.each(["saved change before final confirmation", "Source edit during late request", "saved change during late request", "failed late request", "replacement incarnation", "error payload"] as const)(
    "#1743 proves stale text through native copy and rejects %s", async race => {
    const directory = realpathSync(await mkdtemp(join(tmpdir(), "nuinui-1743-copy-")));
    const rootPath = join(directory, "stage8.nui");
    const libraryPath = join(directory, "mini_lib.nui");
    const source = issue1743Stage8 + "\nline Hidden = segment(start: Base, end: (30, 10), visible: false)\n";
    const graphHost = createVscodeModuleMultiDocumentHost();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    const evaluate = vi.fn(rust.evaluateInput);
    let panel: TestPanel | undefined;
    try {
      await writeFile(rootPath, source);
      await writeFile(libraryPath, issue1743MiniLib);
      const document = documentFor(rootPath, `file://${rootPath}`, source);
      document.languageId = "nui";
      const editor = editorFor(document);
      mocks.evaluateRust = evaluate;
      mocks.writeReferenceClipboard.mockClear();
      mocks.multiDocumentHost = {
        diagnosticsStateFor: vi.fn(candidate => graphHost.diagnosticsStateFor(candidate)),
        onDiagnosticsChanged: vi.fn(),
        isCanvasEvaluationOnlyFor: vi.fn(candidate => graphHost.isCanvasEvaluationOnlyFor(candidate)),
        staleCanvasReferenceContinuityFor: vi.fn(candidate => graphHost.staleCanvasReferenceContinuityFor(candidate)),
        verifySavedPickGraph: vi.fn((candidate, snapshot) => graphHost.verifySavedPickGraph(candidate, snapshot))
      };
      setup(false, editor, [document], undefined, () => graphHost.start());
      panel = openPanelFor(editor);
      panel.webview.postMessage.mockResolvedValue(true);
      const canvas = panel;
      const handle = messageHandlerFor(canvas);
      const messages = () => canvas.webview.postMessage.mock.calls.map(([message]) => message as ExtensionToVscodeMessage);
      await handle({ type: "webviewReady" });
      await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      const publicationFor = async (stale: boolean) => vi.waitFor(() => {
        const found = messages().findLast(message => message.type === "multiDocumentGraphPublication" &&
          message.status === "current" && message.documentVersion === document.version && message.canvasRuntime &&
          Boolean(message.canvasRuntime.staleForCurrent) === stale);
        if (!found || found.type !== "multiDocumentGraphPublication" || found.status !== "current" || !found.canvasRuntime) {
          throw Error("missing exact graph publication");
        }
        return found;
      });
      await publicationFor(false);
      const broken = source.replace("Visible.start", "Missing");
      document.setSourceText(broken);
      document.version += 1;
      document.isDirty = true;
      emitDocumentChange(document);
      const publication = await publicationFor(true);
      await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      const runtime = publication.canvasRuntime!;
      const continuity = graphHost.staleCanvasReferenceContinuityFor(document as unknown as vscode.TextDocument);
      expect(continuity).not.toBeNull();
      const hostDocumentUri = String(publication.graph.rootDocumentId);
      const incarnationId = canvas.incarnationId!;
      const envelope = {
        incarnationId, hostDocumentUri, documentVersion: document.version,
        currentGraphRevision: publication.graph.revision,
        currentSourceRevision: publication.graph.rootSource.sourceRevision,
        oldGraphRevision: runtime.graphRevision, oldSourceRevision: runtime.rootSourceRevision
      };
      const compiled = continuity!.oldCompiled;
      const element = compiled.document!.elements.find(e => e.name === "Tip")!;
      const origin = compiled.moduleMaterialization!.originByRuntimeElementId.get(element.id)!;
      const choose = (name: string) => {
        const row = compiled.document!.elements.find(e => e.name === name)!;
        const owner = referencePickIdentityForSelectedElement(compiled, row.id)!.identity;
        return { runtimeElementId: row.id, owner };
      };
      const identity = {
        generation: 1, incarnationId, documentVersion: document.version, hostDocumentUri,
        normalizedSource: broken, runtimeElementId: element.id,
        staleGraph: {
          ...envelope, evaluationRequestId: 42, sourceDocumentId: String(origin.sourceDocumentId),
          sourceStatementId: origin.sourceStatementId, instancePath: origin.instancePath
        }
      };
      const proofFor = async (generation: number, nextIdentity = identity) => {
        await handle({ type: "canvasReferenceCopyProof", generation, incarnationId: nextIdentity.incarnationId, identity: { ...nextIdentity, generation } });
        return messages().findLast(message => message.type === "canvasReferenceCopyProofResult" && message.generation === generation);
      };
      const input = runtime.preparedRustEvaluation.input;
      await handle({
        type: "rustEvaluationRequest", id: 38, canvasStaleGraphIdentity: envelope,
        input: { ...input, evaluationLimitIndex: 0 }
      });
      expect(await proofFor(0, { ...identity, staleGraph: { ...identity.staleGraph, evaluationRequestId: 38 } }))
        .toMatchObject({ leaves: [] });
      await handle({ type: "rustEvaluationRequest", id: 39, input });
      expect(await proofFor(1)).toMatchObject({ leaves: [] });
      await handle({ type: "rustEvaluationRequest", id: 40, input, canvasStaleGraphIdentity: { ...envelope, oldSourceRevision: 999 } });
      expect(await proofFor(2)).toMatchObject({ leaves: [] });
      let releaseOlder!: () => void;
      const olderBarrier = new Promise<void>(resolve => { releaseOlder = resolve; });
      evaluate.mockImplementationOnce(async olderInput => {
        await olderBarrier;
        return rust.evaluateInput(olderInput);
      });
      const older = handle({ type: "rustEvaluationRequest", id: 41, input, canvasStaleGraphIdentity: envelope });
      await vi.waitFor(() => expect(evaluate).toHaveBeenCalledTimes(4));
      await handle({ type: "rustEvaluationRequest", id: 42, input, canvasStaleGraphIdentity: envelope });
      releaseOlder();
      await older;
      await vi.waitFor(() => expect(messages().some(message => message.type === "rustEvaluationResponse" && message.id === 42)).toBe(true));
      await handle({
        type: "canvasReferenceCopyProof", generation: 3, incarnationId: "noncurrent-incarnation",
        identity: { ...identity, generation: 3, incarnationId: "noncurrent-incarnation" }
      });
      expect(messages().some(message => message.type === "canvasReferenceCopyProofResult" && message.generation === 3)).toBe(false);
      expect(await proofFor(3, { ...identity, staleGraph: { ...identity.staleGraph, evaluationRequestId: 41 } })).toMatchObject({ leaves: [] });
      const proof = await proofFor(4);
      expect(proof).toMatchObject({ unverified: true });
      if (proof?.type !== "canvasReferenceCopyProofResult") throw Error("missing stale proof");
      const leaf = proof.leaves.find(item => item.sourceText === "N::Tip");
      expect(leaf).toBeDefined();
      await commandHandlerFor("nuinuiCAD.copyCanvasReference")!();
      const open = messages().findLast(message => message.type === "canvasReferenceCopyOpen");
      if (open?.type !== "canvasReferenceCopyOpen") throw Error("missing native copy invocation");
      await handle({ ...open, type: "canvasReferenceCopyLeaf", leafKey: leaf!.key });
      expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
      await handle({ ...open, type: "canvasReferenceCopyConfirmed", leafKey: leaf!.key });
      await handle({ ...open, type: "canvasReferenceCopyConfirmed", leafKey: leaf!.key });
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith("N::Tip");
      expect(evaluate).toHaveBeenCalledTimes(5);
      const acceptedCount = messages().filter(message => message.type === "canvasReferenceCopyOpen").length;
      // New proof generations cannot smuggle arbitrary Webview leaves or the
      // identity of a different panel/graph into the Host-owned result.
      await handle({ type: "canvasReferenceCopyProof", generation: 5, incarnationId,
        identity: { ...identity, generation: 5 }, localLeaves: [leaf!] });
      expect(messages()).toContainEqual({ type: "canvasReferenceCopyProofResult", generation: 5, leaves: [] });
      expect(await proofFor(6, { ...identity, staleGraph: { ...identity.staleGraph, currentGraphRevision: 999 } }))
        .toMatchObject({ leaves: [] });
      await commandHandlerFor("nuinuiCAD.copyCanvasReference")!();
      expect(messages().filter(message => message.type === "canvasReferenceCopyOpen")).toHaveLength(acceptedCount);

      if (race === "replacement incarnation") {
        const command = commandHandlerFor("nuinuiCAD.copyCanvasReference")!;
        const selection = (name: string) => {
          const row = choose(name);
          return { ...identity, runtimeElementId: row.runtimeElementId, staleGraph: {
            ...identity.staleGraph, sourceDocumentId: String(row.owner.sourceDocumentId),
            sourceStatementId: row.owner.sourceStatementId, instancePath: row.owner.instancePath
          } };
        };
        const sentinel = () => expect(mocks.writeReferenceClipboard.mock.calls).toEqual([["N::Tip"]]);
        for (const [index, refused] of [
          selection("Hidden"),
          { ...identity, runtimeElementId: "not-an-old-evaluation-member" },
          { ...identity, graph: { graphRevision: envelope.currentGraphRevision, sourceRevision: envelope.currentSourceRevision,
            rootDocumentId: hostDocumentUri, evaluationRequestId: 42, sourceDocumentId: hostDocumentUri, instancePath: [] } },
          { ...identity, localGraph: { graphRevision: envelope.currentGraphRevision, sourceRevision: envelope.currentSourceRevision } }
        ].entries()) {
          expect(await proofFor(7 + index, refused)).toMatchObject({ leaves: [] });
          await command();
          expect(messages().filter(message => message.type === "canvasReferenceCopyOpen")).toHaveLength(acceptedCount);
          sentinel();
        }

        let finishOld!: () => void;
        const oldBarrier = new Promise<void>(resolve => { finishOld = resolve; });
        evaluate.mockImplementationOnce(async oldInput => {
          await oldBarrier;
          return rust.evaluateInput(oldInput);
        });
        const old = handle({ type: "rustEvaluationRequest", id: 43, input, canvasStaleGraphIdentity: envelope });
        await vi.waitFor(() => expect(evaluate).toHaveBeenCalledTimes(6));
        const replacement = "replacement-1743-incarnation";
        await handle({ type: "webviewReady", incarnationId: replacement });
        await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
        const next = selection("Visible");
        const replacementIdentity = { ...next, incarnationId: replacement,
          staleGraph: { ...next.staleGraph, incarnationId: replacement, evaluationRequestId: 43 } };
        await handle({ type: "rustEvaluationRequest", id: 43, input, canvasStaleGraphIdentity: envelope });
        expect(evaluate).toHaveBeenCalledTimes(6);
        expect(await proofFor(1, replacementIdentity)).toMatchObject({ leaves: [] });
        await command();
        sentinel();

        const request = { type: "rustEvaluationRequest", id: 43, input,
          canvasStaleGraphIdentity: { ...envelope, incarnationId: replacement } };
        await handle(request);
        // Replayed current ID and late completion from a retired sender must
        // neither publish a colliding response nor replace the accepted proof.
        await handle(request);
        finishOld();
        await old;
        expect(evaluate).toHaveBeenCalledTimes(7);
        expect(messages().filter(message => message.type === "rustEvaluationResponse" && message.id === 43)).toEqual([
          expect.objectContaining({ staleIncarnationId: replacement })
        ]);
        const visibleProof = await proofFor(2, replacementIdentity);
        expect(visibleProof).toMatchObject({ unverified: true });
        if (visibleProof?.type !== "canvasReferenceCopyProofResult") throw Error("missing visible proof");
        const visibleLeaf = visibleProof.leaves.find(item => item.sourceText === "Visible.start");
        expect(visibleLeaf).toBeDefined();
        await command();
        const visibleOpen = messages().findLast(message => message.type === "canvasReferenceCopyOpen");
        if (visibleOpen?.type !== "canvasReferenceCopyOpen") throw Error("missing replacement invocation");
        await handle({ ...visibleOpen, type: "canvasReferenceCopyLeaf", leafKey: visibleLeaf!.key });
        sentinel();
        await handle({ ...visibleOpen, type: "canvasReferenceCopyConfirmed", leafKey: visibleLeaf!.key });
        await handle({ ...visibleOpen, type: "canvasReferenceCopyConfirmed", leafKey: visibleLeaf!.key });
        expect(mocks.writeReferenceClipboard.mock.calls).toEqual([["N::Tip"], ["Visible.start"]]);
        return;
      }

      if (race === "saved change before final confirmation") {
        expect(await proofFor(7)).toMatchObject({ unverified: true });
        await commandHandlerFor("nuinuiCAD.copyCanvasReference")!();
        const second = messages().findLast(message => message.type === "canvasReferenceCopyOpen");
        if (second?.type !== "canvasReferenceCopyOpen" || second.requestId === open.requestId) throw Error("missing new invocation");
        await handle({ ...second, type: "canvasReferenceCopyLeaf", leafKey: leaf!.key });
        expect(messages().at(-1)).toMatchObject({ type: "canvasReferenceCopyConfirm", requestId: second.requestId });
        await writeFile(libraryPath, issue1743MiniLib.replace("dx: 10", "dx: 11"));
        await handle({ ...second, type: "canvasReferenceCopyConfirmed", leafKey: leaf!.key });
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(1);
      } else {
        let finishLate!: () => void;
        const lateBarrier = new Promise<void>(resolve => { finishLate = resolve; });
        evaluate.mockImplementationOnce(async lateInput => {
          await lateBarrier;
          if (race === "failed late request") throw new Error("simulated Rust failure");
          const payload = await rust.evaluateInput(lateInput);
          if (race !== "error payload") return payload;
          // The real old response still contains usable geometry, but a
          // returned Rust evaluation failure must not lend it any authority.
          return { ...payload, errors: [{ elementId: element.id, message: "controlled old evaluation failure" }] };
        });
        const late = handle({ type: "rustEvaluationRequest", id: 43, input, canvasStaleGraphIdentity: envelope });
        await vi.waitFor(() => expect(evaluate).toHaveBeenCalledTimes(6));
        if (race === "Source edit during late request") {
          document.setSourceText(broken + "\n// edit while old Rust is pending");
          document.version += 1;
          emitDocumentChange(document);
        }
        if (race === "saved change during late request") {
          await writeFile(libraryPath, issue1743MiniLib.replace("dx: 10", "dx: 11"));
          const watcher = mocks.savedFileWatchers[0]?.change;
          expect(watcher).toBeDefined();
          watcher?.({ scheme: "file", fsPath: libraryPath, toString: () => `file://${libraryPath}` });
        }
        finishLate();
        await late;
        expect(await proofFor(7, { ...identity, staleGraph: { ...identity.staleGraph, evaluationRequestId: 43 } }))
          .toMatchObject({ leaves: [] });
        await commandHandlerFor("nuinuiCAD.copyCanvasReference")!();
        expect(messages().filter(message => message.type === "canvasReferenceCopyOpen")).toHaveLength(acceptedCount);
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(1);
      }
    } finally {
      panel?.dispose();
      graphHost.dispose();
      rust.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  }, 20_000);

  it.each(["start", "end"] as const)("#1743 target-bound repairs current partial Missing.%s through the registered command", async key => {
    const directory = realpathSync(await mkdtemp(join(tmpdir(), "nui-1743-target-")));
    const rootPath = join(directory, "stage8.nui");
    const libraryPath = join(directory, "mini_lib.nui");
    const repaired = issue1743Stage8.replace("segment(start: Base", "segment(start: (35, 0)");
    const source = repaired.replace("Visible.start", `Missing.${key}`);
    const operandFrom = source.indexOf(`Missing.${key}`);
    const operandTo = operandFrom + `Missing.${key}`.length;
    const host = createVscodeModuleMultiDocumentHost();
    const rust = createRustStdioParityClient(process.cwd(), {
      prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
    });
    const restore = [
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500),
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400),
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
        x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
      } as DOMRect),
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, {
        get: (_target, name) => name === "measureText" ? (value: string) => ({ width: value.length * 6 }) : () => undefined,
        set: () => true
      }) as CanvasRenderingContext2D)
    ];
    const resizeObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
    Object.defineProperty(globalThis, "ResizeObserver", {
      configurable: true, writable: true, value: class { observe() {} disconnect() {} }
    });
    const previousApi = vscodeWebviewApi();
    const pending = new Set<Promise<unknown>>();
    const errors: unknown[] = [];
    let mounted: ReturnType<typeof render> | undefined;
    let panel: TestPanel | undefined;
    try {
      await writeFile(rootPath, repaired);
      await writeFile(libraryPath, issue1743MiniLib);
      const doc = documentFor(rootPath, `file://${rootPath}`, repaired);
      doc.languageId = "nui";
      const editor = editorFor(doc);
      const selectOperand = () => {
        const position = doc.positionAt(operandFrom);
        Object.assign(editor.selection, { anchor: position, active: position, start: position, end: position, isEmpty: true });
      };
      selectOperand();
      mocks.evaluateRust = vi.fn(rust.evaluateInput);
      setup(false, editor, [doc], undefined, () => host.start());
      mocks.showTextDocument.mockResolvedValue(editor);
      const snippets: { from: number; to: number; text: string }[] = [];
      const applySource = (text: string, reason?: number) => {
        doc.setSourceText(text);
        doc.version += 1;
        doc.isDirty = true;
        emitDocumentChange(doc, reason);
      };
      mocks.executeCommand.mockImplementation(async (name, args) => {
        if (name !== "editor.action.insertSnippet") return undefined;
        const range = args.ranges[0];
        const edit = { from: doc.offsetAt(range.start), to: doc.offsetAt(range.end), text: args.snippet as string };
        snippets.push(edit);
        const before = doc.getText();
        applySource(before.slice(0, edit.from) + edit.text + before.slice(edit.to));
        return true;
      });
      panel = openPanelFor(editor);
      const handle = messageHandlerFor(panel);
      const listeners = new Set<(message: unknown) => unknown>();
      panel.webview.onDidReceiveMessage.mockImplementation(listener => {
        listeners.add(listener);
        return { dispose: () => listeners.delete(listener) };
      });
      const requests: VscodeToExtensionMessage[] = [];
      const replies: ExtensionToVscodeMessage[] = [];
      const dispatch = async (message: VscodeToExtensionMessage) => {
        const data = JSON.parse(JSON.stringify(message));
        await handle(data);
        for (const listener of [...listeners]) await listener(data);
      };
      panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
        replies.push(message);
        const data = JSON.parse(JSON.stringify(message));
        queueMicrotask(() => act(() => { window.dispatchEvent(new MessageEvent("message", { data })); }));
        return Promise.resolve(true);
      });
      const api: VscodeWebviewApi = { postMessage: message => {
        requests.push(message);
        const operation = dispatch(message).catch(error => { errors.push(error); });
        pending.add(operation);
        void operation.then(() => pending.delete(operation));
      } };
      setVscodeWebviewApi(api);
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
      const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
        "../../src/vscode/VSCodeApp.tsx?issue1743-partial-pick-real-canvas"
      );
      mounted = render(createElement(VSCodeApp, { api }));
      const viewport = mounted.container.querySelector<HTMLElement>("[data-canvas-viewport='true']")!;
      Object.assign(viewport, { setPointerCapture: vi.fn(), hasPointerCapture: () => false, releasePointerCapture: vi.fn() });
      const publicationFor = (partial: boolean) => vi.waitFor(() => {
        const p = replies.findLast(m => m.type === "multiDocumentGraphPublication" && m.status === "current" &&
          m.documentVersion === doc.version && m.canvasRuntime && Boolean(m.canvasRuntime.partialEvaluation) === partial);
        if (p?.type !== "multiDocumentGraphPublication" || p.status !== "current" || !p.canvasRuntime) throw new Error("no exact frame");
        return p;
      });
      await publicationFor(false);
      await vi.waitFor(() => expect(requests).toContainEqual(expect.objectContaining({
        type: "canvasFrameDrawn", documentVersion: doc.version
      })));
      await act(async () => applySource(source));
      const first = await publicationFor(true);
      await vi.waitFor(() => expect(requests).toContainEqual(expect.objectContaining({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version })));
      const probe = first.canvasRuntime!.preparedRustEvaluation.input.elements.find(e => e.name === "Probe")!;
      // Require actual retained paint geometry from the registered Host, not
      // merely an absent failed candidate in the current partial result.
      const retainedReply = await vi.waitFor(() => {
        const request = requests.findLast(message => message.type === "rustEvaluationRequest" &&
          message.canvasGraphIdentity?.graphRevision === first.graph.revision);
        if (request?.type !== "rustEvaluationRequest") throw Error("missing current partial Rust request");
        const response = replies.findLast(message => message.type === "rustEvaluationResponse" && message.id === request.id);
        if (response?.type !== "rustEvaluationResponse") throw Error("missing partial Rust result");
        expect(response.retainedErrorGeometry).toEqual(expect.arrayContaining([
          expect.objectContaining({ elementId: probe.id })
        ]));
        return response;
      });
      const currentPartial = retainedReply.payload as EvaluationPayload;
      expect(currentPartial.errors).toContainEqual(expect.objectContaining({ elementId: probe.id }));
      expect(currentPartial.computedGeometry.some(element => element.elementId === probe.id)).toBe(false);
      const startPick = commandHandlerFor("nuinuiCAD.pickReferenceFromCanvas")!;
      const start = async (phase: string, expectedGraphRevision = first.graph.revision) => {
        const from = replies.length;
        selectOperand();
        await act(async () => { await startPick(); });
        const request = await vi.waitFor(() => {
          const result = replies.slice(from).find(m => m.type === "referencePickStartRequest");
          if (!result?.graphSnapshot) throw Error(`No current graph Pick start (${phase}): ` + JSON.stringify(mocks.showErrorMessage.mock.calls));
          return result;
        });
        expect(request.mode).toBe("target-bound");
        expect(request.initialDraftReferences).toBeUndefined();
        expect(request.targetProof).toMatchObject({
          role: "geometry", expectedGeometryInterface: "point", multiplicity: "single",
          range: { from: operandFrom, to: operandTo }, oldText: `Missing.${key}`
        });
        expect(request.graphSnapshot!.graphRevision).toBe(expectedGraphRevision);
        expect(request.graphSnapshot!.session.draft.draftReferences).toEqual([]);
        expect(request.graphSnapshot!.result.candidateReferences).toContainEqual({ base: "Visible", pointKey: "start" });
        expect(request.graphSnapshot!.result.candidateReferences.some(reference => reference.base === "Probe")).toBe(false);
        expect(request.graphSnapshot!.session.candidates.some(candidate => candidate.elementId === probe.id)).toBe(false);
        await vi.waitFor(() => expect(requests).toContainEqual(request.graphSnapshot!.result));
        await vi.waitFor(() => expect(mounted!.container.querySelector("[data-reference-pick-ui]")).not.toBeNull());
        return request.graphSnapshot!.result;
      };
      const confirm = async () => {
        const point = worldToScreen({ x: 35, y: 0 }, { width: 500, height: 400 }, useCadUiStore.getState().canvasViewport);
        await act(async () => {
          fireEvent.pointerDown(viewport, { clientX: point.x, clientY: point.y, pointerId: 1, button: 0, buttons: 1 });
          fireEvent.pointerUp(viewport, { clientX: point.x, clientY: point.y, pointerId: 1, button: 0, buttons: 0 });
        });
        await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "確定" })); });
      };
      const cancel = await start("cancel control");
      await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "キャンセル" })); });
      await vi.waitFor(() => expect(requests).toContainEqual(expect.objectContaining({
        type: "referencePickResult", status: "canceled", requestId: cancel.requestId
      })));
      expect(doc.getText()).toBe(source);
      expect(snippets).toEqual([]);

      const forged = await start("forged candidate control");
      await act(async () => dispatch({ ...forged, status: "confirmed", resultKind: "geometry",
        references: [{ base: "Probe", pointKey: "start" }]
      }));
      await vi.waitFor(() => expect(replies).toContainEqual(expect.objectContaining({
        type: "referencePickCancelRequest", requestId: forged.requestId
      })));
      expect(doc.getText()).toBe(source);
      expect(snippets).toEqual([]);

      const obsolete = await start("stale saved dependency control");
      // No watcher notification: actual saved bytes must still be revalidated
      // immediately before the existing native edit can run.
      await writeFile(libraryPath, issue1743MiniLib.replace("dx: 10", "dx: 11"));
      await confirm();
      await vi.waitFor(() => expect(replies).toContainEqual(expect.objectContaining({
        type: "referencePickCancelRequest", requestId: obsolete.requestId
      })));
      expect(doc.getText()).toBe(source);
      expect(snippets).toEqual([]);
      const changed = await publicationFor(true);
      expect(changed.graph.revision).toBeGreaterThan(first.graph.revision);
      await writeFile(libraryPath, issue1743MiniLib);
      const watcher = mocks.savedFileWatchers[0]?.change;
      if (!watcher) throw Error("missing real saved dependency watcher");
      await act(async () => { watcher({ scheme: "file", fsPath: libraryPath, toString: () => `file://${libraryPath}` }); });
      const restored = await vi.waitFor(async () => {
        const graph = await publicationFor(true);
        expect(graph.graph.revision).toBeGreaterThan(changed.graph.revision);
        return graph;
      });
      const accepted = await start("new valid authorization after dependency restoration", restored.graph.revision);
      await confirm();
      await vi.waitFor(() => expect(doc.getText()).toBe(repaired));
      expect(requests).toContainEqual(expect.objectContaining({
        type: "referencePickResult", status: "confirmed", requestId: accepted.requestId,
        references: [{ base: "Visible", pointKey: "start" }]
      }));
      expect(snippets).toEqual([{ from: operandFrom, to: operandTo, text: "Visible.start" }]);
      const recovered = await publicationFor(false);
      const recovery = await rust.evaluateInput(recovered.canvasRuntime!.preparedRustEvaluation.input);
      expect(recovery.errors).toEqual([]);
      expect(recovery.computedGeometry).toContainEqual(expect.objectContaining({
        name: "Probe", kind: "line", start: expect.objectContaining({ x: 35, y: 0 })
      }));
      // Simulate native document history reasons; this is not Human E2E.
      // The same graph can become partial or healthy again, but neither
      // transition is authority to reopen the now-completed Pick.
      const applyHistoryWithoutPick = async (text: string, reason: 1 | 2, partial: boolean) => {
        const before = replies.length;
        const beforeRequests = requests.length;
        const revealCount = panel!.reveal.mock.calls.length;
        const showCount = mocks.showTextDocument.mock.calls.length;
        const expectedVersion = doc.version + 1;
        await act(async () => applySource(text, reason));
        const current = await publicationFor(partial);
        await vi.waitFor(() => expect(requests.slice(beforeRequests)).toContainEqual(expect.objectContaining({
          type: "runtimeDiagnosticsPublication",
          documentVersion: expectedVersion,
          graphIdentity: expect.objectContaining({ graphRevision: current.graph.revision }),
          runtimeGeometry: expect.objectContaining({
            errors: partial ? expect.arrayContaining([expect.objectContaining({ elementName: "Probe" })]) : []
          })
        })));
        await vi.waitFor(() => expect(pending.size).toBe(0));
        expect(doc.version).toBe(expectedVersion);
        expect(doc.getText()).toBe(text);
        expect(replies.slice(before)).not.toContainEqual(expect.objectContaining({ type: "referencePickStartRequest" }));
        expect(mounted!.container.querySelector("[data-reference-pick-ui]")).toBeNull();
        expect(panel!.reveal).toHaveBeenCalledTimes(revealCount);
        expect(mocks.showTextDocument).toHaveBeenCalledTimes(showCount);
        expect(snippets).toHaveLength(1);
      };
      await applyHistoryWithoutPick(source, 1, true);
      await applyHistoryWithoutPick(repaired, 2, false);

      // The same registered Source command must not be able to use the
      // retained last-good bare-Missing frame for a Source transaction.
      await vi.waitFor(() => expect(requests).toContainEqual(expect.objectContaining({
        type: "canvasFrameDrawn", documentVersion: doc.version
      })));
      const bare = repaired.replace("Visible.start", "Missing");
      await act(async () => applySource(bare));
      const stale = await vi.waitFor(() => {
        const row = replies.findLast(message => message.type === "multiDocumentGraphPublication" &&
          message.status === "current" && message.documentVersion === doc.version && message.canvasRuntime?.staleForCurrent);
        if (row?.type !== "multiDocumentGraphPublication" || row.status !== "current") throw Error("missing warm stale publication");
        return row;
      });
      await vi.waitFor(() => {
        const request = requests.findLast(message => message.type === "rustEvaluationRequest" &&
          message.canvasStaleGraphIdentity?.documentVersion === doc.version &&
          message.canvasStaleGraphIdentity.currentGraphRevision === stale.graph.revision);
        if (request?.type !== "rustEvaluationRequest") throw Error("missing matching stale Rust evaluation");
        expect(replies).toContainEqual(expect.objectContaining({
          type: "rustEvaluationResponse", id: request.id, staleIncarnationId: expect.any(String),
          payload: expect.objectContaining({ errors: [] })
        }));
      });
      const beforeStale = replies.length;
      selectOperand();
      await act(async () => { await startPick(); });
      const staleStart = await vi.waitFor(() => {
        const result = replies.slice(beforeStale).find(message => message.type === "referencePickStartRequest");
        if (result?.type !== "referencePickStartRequest") throw Error("no registered stale target command request");
        return result;
      });
      expect(staleStart.mode).toBe("target-bound");
      expect(staleStart.targetProof).toMatchObject({ oldText: "Missing" });
      expect(staleStart.graphSnapshot).toBeUndefined();
      await vi.waitFor(() => expect(requests).toContainEqual(expect.objectContaining({
        type: "referencePickResult", requestId: staleStart.requestId, status: "canceled"
      })));
      expect(mounted.container.querySelector("[data-reference-pick-ui]")).toBeNull();
      await act(async () => dispatch({
        type: "referencePickResult", status: "confirmed", resultKind: "geometry",
        requestId: staleStart.requestId, documentUri: staleStart.documentUri,
        documentVersion: staleStart.documentVersion, targetProof: staleStart.targetProof,
        references: [{ base: "Visible", pointKey: "start" }]
      }));
      expect(doc.getText()).toBe(bare);
      expect(snippets).toHaveLength(1);
      expect(errors).toEqual([]);
    } finally {
      mounted?.unmount();
      setVscodeWebviewApi(previousApi);
      panel?.dispose();
      host.dispose();
      rust.dispose();
      await Promise.allSettled(pending);
      restore.forEach(spy => spy.mockRestore());
      if (resizeObserver) Object.defineProperty(globalThis, "ResizeObserver", resizeObserver);
      else Reflect.deleteProperty(globalThis, "ResizeObserver");
      await rm(directory, { recursive: true, force: true });
    }
  }, 35_000);

  it.each(["start", "end"] as const)("#1743 keeps healthy current-partial Missing.%s references on the ordinary native copy path", async missingKey => {
    const directory = realpathSync(await mkdtemp(join(tmpdir(), "nuinui-1743-partial-")));
    const rootPath = join(directory, "stage8.nui");
    const source = issue1743Stage8.replace("Visible.start", `Missing.${missingKey}`);
    const host = createVscodeModuleMultiDocumentHost();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    let panel: TestPanel | undefined;
    try {
      await writeFile(rootPath, issue1743Stage8);
      await writeFile(join(directory, "mini_lib.nui"), issue1743MiniLib);
      const doc = documentFor(rootPath, `file://${rootPath}`, issue1743Stage8);
      doc.languageId = "nui";
      const editor = editorFor(doc);
      mocks.evaluateRust = rust.evaluateInput;
      mocks.writeReferenceClipboard.mockClear();
      mocks.multiDocumentHost = {
        diagnosticsStateFor: vi.fn(candidate => host.diagnosticsStateFor(candidate)),
        onDiagnosticsChanged: vi.fn(),
        isCanvasEvaluationOnlyFor: vi.fn(candidate => host.isCanvasEvaluationOnlyFor(candidate)),
        recordCanvasEvaluationShapes: vi.fn((candidate, revision, payload) => host.recordCanvasEvaluationShapes(candidate, revision, payload)),
        isCanvasGraphCommitAuthorityCurrent: vi.fn((candidate, authority) => host.isCanvasGraphCommitAuthorityCurrent(candidate, authority))
      };
      setup(false, editor, [doc], undefined, () => host.start());
      panel = openPanelFor(editor);
      panel.webview.postMessage.mockResolvedValue(true);
      const canvas = panel;
      const handle = messageHandlerFor(canvas);
      const messages = () => canvas.webview.postMessage.mock.calls.map(([m]) => m as ExtensionToVscodeMessage);
      await handle({ type: "webviewReady" });
      await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version });
      const graphFor = (partial: boolean) => vi.waitFor(() => {
        const found = messages().findLast(message => message.type === "multiDocumentGraphPublication" &&
          message.status === "current" && message.documentVersion === doc.version && message.canvasRuntime &&
          Boolean(message.canvasRuntime.partialEvaluation) === partial);
        if (found?.type !== "multiDocumentGraphPublication" || found.status !== "current" || !found.canvasRuntime) {
          throw Error("expected matching graph");
        }
        return found;
      });
      const healthy = await graphFor(false);
      const evaluatePublished = async (id: number, publication: typeof healthy) => {
        const input = publication.canvasRuntime!.preparedRustEvaluation.input;
        const hostDocumentUri = String(publication.graph.rootDocumentId);
        const graph = { hostDocumentUri, documentVersion: publication.documentVersion, graphRevision: publication.graph.revision,
          sourceRevision: publication.graph.rootSource.sourceRevision };
        await handle({ type: "rustEvaluationRequest", id, input, canvasGraphIdentity: graph });
        return { input, hostDocumentUri, graph };
      };
      await evaluatePublished(43, healthy);
      doc.setSourceText(source);
      doc.version += 1;
      doc.isDirty = true;
      emitDocumentChange(doc);
      const publication = await graphFor(true);
      await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version });
      const { input, hostDocumentUri, graph } = await evaluatePublished(44, publication);
      const documentVersion = doc.version;
      const incarnationId = canvas.incarnationId!;
      const item = input.elements.find(element => element.name === "Visible")!;
      const identity = {
        generation: 1, incarnationId, documentVersion, hostDocumentUri, normalizedSource: source, runtimeElementId: item.id,
        graph: { graphRevision: graph.graphRevision, sourceRevision: graph.sourceRevision, rootDocumentId: hostDocumentUri,
          evaluationRequestId: 44, sourceDocumentId: hostDocumentUri, instancePath: [] }
      };
      await handle({ type: "canvasReferenceCopyProof", generation: 1, incarnationId, identity });
      const proof = messages().findLast(message => message.type === "canvasReferenceCopyProofResult");
      if (proof?.type !== "canvasReferenceCopyProofResult") throw Error("missing normal partial proof");
      expect(proof.unverified).toBeUndefined();
      expect(proof.leaves.map(leaf => leaf.sourceText)).toContain("Visible.start");
      const command = commandHandlerFor("nuinuiCAD.copyCanvasReference")!;
      await command();
      const open = messages().findLast(message => message.type === "canvasReferenceCopyOpen");
      if (open?.type !== "canvasReferenceCopyOpen") throw Error("missing native invocation");
      const leafKey = proof.leaves.find(leaf => leaf.sourceText === "Visible.start")!.key;
      await handle({ ...open, type: "canvasReferenceCopyLeaf", leafKey });
      await handle({ ...open, type: "canvasReferenceCopyConfirmed", leafKey });
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith("Visible.start");
      const probe = input.elements.find(element => element.name === "Probe")!;
      const partialRustResponse = messages().findLast(message => message.type === "rustEvaluationResponse" && message.id === 44);
      expect(partialRustResponse).toMatchObject({
        retainedErrorGeometry: expect.arrayContaining([expect.objectContaining({ elementId: probe.id })])
      });
      if (partialRustResponse?.type !== "rustEvaluationResponse") throw Error("missing Rust result");
      expect((partialRustResponse.payload as EvaluationPayload).computedGeometry.some(entry => entry.elementId === probe.id)).toBe(false);
      await handle({
        type: "canvasReferenceCopyProof", generation: 2, incarnationId,
        identity: { ...identity, generation: 2, runtimeElementId: probe.id }
      });
      expect(messages()).toContainEqual({ type: "canvasReferenceCopyProofResult", generation: 2, leaves: [] });
      await command();
      expect(messages().filter(message => message.type === "canvasReferenceCopyOpen")).toHaveLength(1);
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith("Visible.start");
      // The retained error shape is real and visible to the renderer, but
      // cannot be retagged with the last-good identity and copied as stale.
      await handle({ type: "canvasReferenceCopyProof", generation: 3, incarnationId, identity: {
        generation: 3, incarnationId, hostDocumentUri, documentVersion, normalizedSource: source, runtimeElementId: probe.id,
        staleGraph: {
          hostDocumentUri, documentVersion, currentGraphRevision: graph.graphRevision, currentSourceRevision: graph.sourceRevision,
          oldGraphRevision: healthy.graph.revision, oldSourceRevision: healthy.graph.rootSource.sourceRevision,
          evaluationRequestId: 44, sourceDocumentId: hostDocumentUri, instancePath: []
        }
      } });
      expect(messages()).toContainEqual({ type: "canvasReferenceCopyProofResult", generation: 3, leaves: [] });
      await command();
      expect(messages().filter(message => message.type === "canvasReferenceCopyOpen")).toHaveLength(1);
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith("Visible.start");
    } finally {
      panel?.dispose();
      host.dispose();
      rust.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  }, 20_000);

  it("publishes native graph errors and rejects obsolete reports after a same-version saved dependency change", async () => {
    const directory = realpathSync(await mkdtemp(join(tmpdir(), "nuinui-1742-problems-")));
    const rootPath = join(directory, "root.nui");
    const dependencyPath = join(directory, "marker.nui");
    const dependencySource = (x: number) => `nui 1\nexport module Marker() {\n  export point Tip = coordinate(x: ${x}, y: 0)\n}\n`;
    const dependentStatement = "line Dependent = segment(start: C::bad.end, end: (0, 80))";
    const source = [
      "nui 1", 'import "./marker.nui" as lib', "instance N = lib::Marker()",
      "line L = segment(start: (0, 0), end: (100, 0))",
      "extract E(source: L, parts: [whole: start..end])",
      "transformCopy C(", "  startPoint: (0, 0),", "  parts: [good: E::whole, bad: E::Missing]", ")",
      dependentStatement, ""
    ].join("\n");
    const validSource = source.replace("E::Missing", "E::whole");
    const graphHost = createVscodeModuleMultiDocumentHost();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    let releasePublicationProof: (() => void) | undefined;
    try {
      await writeFile(rootPath, validSource);
      await writeFile(dependencyPath, dependencySource(10));
      mocks.evaluateRust = rust.evaluateInput;
      mocks.multiDocumentHost = {
        diagnosticsStateFor: vi.fn(candidate => graphHost.diagnosticsStateFor(candidate)),
        onDiagnosticsChanged: vi.fn(),
        isCanvasEvaluationOnlyFor: vi.fn(candidate => graphHost.isCanvasEvaluationOnlyFor(candidate)),
        isCanvasGraphCommitAuthorityCurrent: vi.fn((candidate, authority) =>
          graphHost.isCanvasGraphCommitAuthorityCurrent(candidate, authority)),
        recordCanvasEvaluationShapes: vi.fn((...args: Parameters<typeof graphHost.recordCanvasEvaluationShapes>) =>
          graphHost.recordCanvasEvaluationShapes(...args))
      };
      const document = documentFor(rootPath, `file://${rootPath}`, validSource);
      document.languageId = "nui";
      const editor = editorFor(document);
      setup(false, editor, [document], undefined, () => graphHost.start());
      let panel = openPanelFor(editor);
      let handle = messageHandlerFor(panel);
      let forgedCommitEditedWhileGraphWasPending = false;
      let partialAuthorityAfterGraphSettled: boolean | null = null;
      let forgedCommitStatus: string | null = null;
      const replacementSessionRequestObservations: {
        replacementRevision?: number;
        retiredReportRevision?: number;
      } = {};
      await handle({ type: "webviewReady" });
      await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      const collection = mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD")!;
      const errorTexts = () => {
        type TestPosition = { line: number; character: number };
        const rows = (collection.entries.get(document.uri.toString()) ?? []) as readonly {
          severity: number; range: { start: TestPosition; end: TestPosition };
        }[];
        return rows.filter(diagnostic => diagnostic.severity === 0)
          .map(({ range }) => source.slice(document.offsetAt(range.start), document.offsetAt(range.end)));
      };
      const latest = () => panel.webview.postMessage.mock.calls
        .map(([message]) => message as ExtensionToVscodeMessage)
        .filter((message): message is Extract<ExtensionToVscodeMessage, { type: "multiDocumentGraphPublication"; status: "current" }> =>
          message.type === "multiDocumentGraphPublication" && message.status === "current" && !!message.canvasRuntime)
        .at(-1);
      const responseFor = (id: number) => panel.webview.postMessage.mock.calls
        .map(([message]) => message as ExtensionToVscodeMessage)
        .find((message): message is Extract<ExtensionToVscodeMessage, { type: "rustEvaluationResponse" }> =>
          message.type === "rustEvaluationResponse" && message.id === id);
      const evaluate = async (publication: NonNullable<ReturnType<typeof latest>>, id: number) => {
        const graphIdentity = {
          hostDocumentUri: document.uri.toString(),
          graphRevision: publication.graph.revision,
          sourceRevision: publication.graph.rootSource.sourceRevision
        };
        await handle({
          type: "rustEvaluationRequest", id,
          input: publication.canvasRuntime!.preparedRustEvaluation.input,
          canvasGraphIdentity: { ...graphIdentity, documentVersion: document.version }
        });
        const response = responseFor(id);
        if (response?.type !== "rustEvaluationResponse") throw new Error("Expected the Rust stdio result");
        const payload = response.payload as Awaited<ReturnType<typeof rust.evaluateInput>>;
        return {
          type: "runtimeDiagnosticsPublication" as const, documentVersion: document.version,
          graphIdentity, evaluationRequestRevision: id, rustRequestId: id,
          runtimeGeometry: { errors: payload.errors, geometryValueErrors: payload.geometryValueErrors ?? [] }
        };
      };
      const publicationProofGate = new Promise<void>(resolve => { releasePublicationProof = resolve; });
      let markPublicationProofStarted!: () => void;
      const publicationProofStarted = new Promise<void>(resolve => { markPublicationProofStarted = resolve; });
      const hostInternals = graphHost as unknown as {
        staleDependenciesForBuild: (
          request: { documentUri: string; documentVersion: number },
          isCurrent: () => boolean
        ) => Promise<unknown>;
      };
      const originalProof = hostInternals.staleDependenciesForBuild.bind(graphHost);
      let partialDocumentVersion: number | undefined;
      let partialProofCalls = 0;
      hostInternals.staleDependenciesForBuild = async (request, isCurrent) => {
        if (request.documentUri === document.uri.toString() && request.documentVersion === partialDocumentVersion &&
          ++partialProofCalls === 2) {
          markPublicationProofStarted();
          await publicationProofGate;
        }
        return originalProof(request, isCurrent);
      };
      await vi.waitFor(() => expect(latest()).toBeDefined());
      expect(await graphHost.isCanvasEvaluationOnlyFor(document as unknown as import("vscode").TextDocument)).toBe(false);
      await handle({
        type: "canvasCommit", mutationKind: "reset", expectedDocumentVersion: document.version,
        operationId: -1741, sourceText: `${validSource}\n// valid imported graph commit\n`
      });
      expect(editor.edit).toHaveBeenCalledTimes(1);
      expect(panel.webview.postMessage).toHaveBeenCalledWith({
        type: "canvasCommitResult", operationId: -1741, status: "accepted", documentVersion: document.version
      });
      editor.edit.mockClear();
      const refreshDiagnostics = () => {
        for (const listener of mocks.multiDocumentDiagnosticsListeners) listener(document.uri.toString());
      };
      const valid = latest()!;
      await evaluate(valid, 9);
      expect(responseFor(9)?.retainedErrorGeometry).toBeUndefined();
      const advance = async (nextSource: string) => {
        document.version += 1;
        document.setSourceText(nextSource);
        if (nextSource === source) partialDocumentVersion = document.version;
        emitDocumentChange(document);
        if (nextSource === source) {
          await publicationProofStarted;
          await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
          const pendingAuthority = graphHost.isCanvasEvaluationOnlyFor(document as unknown as import("vscode").TextDocument);
          editor.edit.mockClear();
          const forgedCommit = handle({
            type: "canvasCommit", mutationKind: "reset", expectedDocumentVersion: document.version,
            operationId: -1742, sourceText: `${nextSource}\n// forged while Host graph authority is pending\n`
          });
          await new Promise<void>(resolve => setImmediate(resolve));
          forgedCommitEditedWhileGraphWasPending = editor.edit.mock.calls.length > 0;
          releasePublicationProof?.();
          partialAuthorityAfterGraphSettled = await pendingAuthority;
          await forgedCommit;
          forgedCommitStatus = panel.webview.postMessage.mock.calls
            .map(([message]) => message as ExtensionToVscodeMessage)
            .find(message => message.type === "canvasCommitResult" && message.operationId === -1742)?.status ?? null;
        }
        await vi.waitFor(() => expect(latest()?.documentVersion).toBe(document.version));
        await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
        refreshDiagnostics();
        return latest()!;
      };
      const first = await advance(source);
      refreshDiagnostics();
      expect(errorTexts(), JSON.stringify({
        keys: [...collection.entries.keys()], rows: collection.entries.get(document.uri.toString()),
        state: graphHost.diagnosticsStateFor(document as unknown as import("vscode").TextDocument).status,
        listeners: mocks.multiDocumentDiagnosticsListeners.length
      })).toEqual(["E::Missing"]);
      const report = await evaluate(first, 10);
      const retained = responseFor(10)?.retainedErrorGeometry;
      expect(retained?.map(shape => shape.name).sort()).toEqual(["Dependent", "bad"]);
      expect(retained?.find(shape => shape.name === "bad")).toMatchObject({ length: 100 });
      const failedIds = new Set(report.runtimeGeometry.errors.map(error => error.elementId));
      expect((responseFor(10)?.payload as Awaited<ReturnType<typeof rust.evaluateInput>>).computedGeometry
        .every(shape => !failedIds.has(shape.elementId))).toBe(true);
      await handle(report);
      expect(errorTexts().sort(), JSON.stringify(report.runtimeGeometry)).toEqual(["E::Missing", dependentStatement].sort());

      const firstCanvas = panel;
      const firstCanvasHandler = handle;
      const unchangedGraphRevision = first.graph.revision;
      (firstCanvas as unknown as { dispose(): void }).dispose();
      panel = openPanelFor(editor);
      handle = messageHandlerFor(panel);
      await handle({ type: "webviewReady" });
      await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      await vi.waitFor(() => expect(latest()?.graph.revision).toBe(unchangedGraphRevision));
      const replacementReport = await evaluate(latest()!, 1);
      expect(replacementReport.graphIdentity).toEqual(report.graphIdentity);
      await handle(replacementReport);
      const analysis = observationInstrumentation.languageSessions.at(-1) as ReturnType<typeof createLanguageAnalysisSession>;
      replacementSessionRequestObservations.replacementRevision = analysis.runtimeDiagnosticsSnapshotFor(document.version, replacementReport.graphIdentity)
        ?.evaluationRequestRevision;
      await firstCanvasHandler({ ...report, evaluationRequestRevision: 99 });
      replacementSessionRequestObservations.retiredReportRevision = analysis.runtimeDiagnosticsSnapshotFor(document.version, replacementReport.graphIdentity)
        ?.evaluationRequestRevision;

      await writeFile(dependencyPath, dependencySource(20));
      await (graphHost as unknown as {
        savedFileChanged(uri: ReturnType<typeof vscode.Uri.file>, kind: "change"): Promise<void>;
      }).savedFileChanged(vscode.Uri.file(dependencyPath), "change");
      await vi.waitFor(() => expect(latest()?.graph.revision).toBeGreaterThan(first.graph.revision));
      refreshDiagnostics();
      expect(document.version).toBe(report.documentVersion);
      expect(latest()?.graph.rootSource.sourceRevision).toBe(report.graphIdentity.sourceRevision);
      expect(errorTexts()).toEqual(["E::Missing"]);
      await handle(report);
      expect(errorTexts()).toEqual(["E::Missing"]);

      (panel as unknown as { dispose(): void }).dispose();
      panel = openPanelFor(editor);
      handle = messageHandlerFor(panel);
      await handle({ type: "webviewReady" });
      await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      await vi.waitFor(() => expect(latest()?.graph.revision).toBeGreaterThan(first.graph.revision));
      const current = await evaluate(latest()!, 11);
      expect(responseFor(11)?.retainedErrorGeometry, JSON.stringify({
        records: mocks.multiDocumentHost?.recordCanvasEvaluationShapes?.mock.results.map(result =>
          result.value?.map((item: { elementId: string }) => item.elementId)),
        responseId: responseFor(11)?.id,
        previous: first.canvasRuntime?.preparedRustEvaluation.input.elements.map(({ id, name }) => [id, name]),
        current: latest()?.canvasRuntime?.preparedRustEvaluation.input.elements.map(({ id, name }) => [id, name])
      })).toEqual(retained);
      await handle(current);
      expect(errorTexts().sort()).toEqual(["E::Missing", dependentStatement].sort());
      await handle({ ...report, runtimeGeometry: { errors: [], geometryValueErrors: [] } });
      await handle({ type: "runtimeDiagnosticsPublication", documentVersion: document.version, diagnostics: [] });
      expect(errorTexts().sort()).toEqual(["E::Missing", dependentStatement].sort());

      const invalidAgain = await advance(source.replace("E::Missing", "E::StillMissing"));
      await evaluate(invalidAgain, 12);
      expect(responseFor(12)?.retainedErrorGeometry).toEqual(retained);
      const repaired = await advance(validSource.replace("(100, 0)", "(120, 0)"));
      const repairedReport = await evaluate(repaired, 13);
      expect(repairedReport.runtimeGeometry.errors).toEqual([]);
      expect(responseFor(13)?.retainedErrorGeometry).toBeUndefined();

      expect.soft(forgedCommitEditedWhileGraphWasPending).toBe(false);
      expect.soft(partialAuthorityAfterGraphSettled).toBe(true);
      expect.soft(forgedCommitStatus).toBe("rejected");
      expect.soft(replacementSessionRequestObservations.replacementRevision).toBe(1);
      expect.soft(replacementSessionRequestObservations.retiredReportRevision).toBe(1);
    } finally {
      releasePublicationProof?.();
      rust.dispose();
      graphHost.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  }, 15000);

  it("aggregates exact-current runtime diagnostics after compiler diagnostics", async () => {
    const source = "nui 1\npoint A = offset(from: missing, dx: 1, dy: 2)\n";
    const document = documentFor("/tmp/runtime-diagnostics.nui", "file:///tmp/runtime-diagnostics.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const collection = mocks.diagnosticCollections[0]!;
    const compilerPublished = collection.set.mock.calls.at(-1)?.[1] as Array<{ code?: string | number; message: string }>;
    expect(compilerPublished.length).toBeGreaterThan(0);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    collection.set.mockClear();

    await messageHandlerFor(panel)({
      type: "runtimeDiagnosticsPublication",
      documentVersion: document.version,
      diagnostics: [runtimeDiagnosticFor("runtime-current")]
    });

    const published = collection.set.mock.calls.at(-1)?.[1] as Array<{ code?: string | number; message: string }>;
    expect(published.slice(0, compilerPublished.length).map(({ code, message }) => ({ code, message }))).toEqual(
      compilerPublished.map(({ code, message }) => ({ code, message }))
    );
    expect(published.at(-1)?.code).toBe("runtime-current");
  });

  it("ignores stale and non-current-session runtime diagnostic publications", async () => {
    const source = "nui 1\nconst x: number = 1\n";
    const document = documentFor("/tmp/runtime-stale.nui", "file:///tmp/runtime-stale.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await handler({
      type: "runtimeDiagnosticsPublication",
      documentVersion: document.version,
      diagnostics: [runtimeDiagnosticFor("runtime-current")]
    });
    const collection = mocks.diagnosticCollections[0]!;
    collection.set.mockClear();

    await handler({
      type: "runtimeDiagnosticsPublication",
      documentVersion: document.version - 1,
      diagnostics: [runtimeDiagnosticFor("runtime-stale")]
    });
    expect(collection.set).not.toHaveBeenCalled();

    panel.dispose();
    await handler({
      type: "runtimeDiagnosticsPublication",
      documentVersion: document.version,
      diagnostics: [runtimeDiagnosticFor("runtime-after-dispose")]
    });
    expect(collection.set).not.toHaveBeenCalled();
  });

  it("clears runtime diagnostics synchronously on source change", async () => {
    const source = "nui 1\nconst x: number = 1\n";
    const document = documentFor("/tmp/runtime-change.nui", "file:///tmp/runtime-change.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await messageHandlerFor(panel)({
      type: "runtimeDiagnosticsPublication",
      documentVersion: document.version,
      diagnostics: [runtimeDiagnosticFor("runtime-before-change")]
    });

    document.setSourceText("nui 1\nconst y: number = 2\n");
    document.version += 1;
    emitDocumentChange(document);

    const published = mocks.diagnosticCollections[0]!.set.mock.calls.at(-1)?.[1] as Array<{ code?: string | number }>;
    expect(published.map((item) => item.code)).not.toContain("runtime-before-change");
  });

  it("treats a current empty runtime publication as clearing only the runtime layer", async () => {
    const source = "nui 1\npoint A = offset(from: missing, dx: 1, dy: 2)\n";
    const document = documentFor("/tmp/runtime-empty.nui", "file:///tmp/runtime-empty.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const collection = mocks.diagnosticCollections[0]!;
    const compilerPublished = collection.set.mock.calls.at(-1)?.[1] as Array<{ code?: string | number; message: string }>;
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await messageHandlerFor(panel)({
      type: "runtimeDiagnosticsPublication",
      documentVersion: document.version,
      diagnostics: [runtimeDiagnosticFor("runtime-to-clear")]
    });

    await messageHandlerFor(panel)({
      type: "runtimeDiagnosticsPublication",
      documentVersion: document.version,
      diagnostics: []
    });

    const published = collection.set.mock.calls.at(-1)?.[1] as Array<{ code?: string | number; message: string }>;
    expect(published.map(({ code, message }) => ({ code, message }))).toEqual(
      compilerPublished.map(({ code, message }) => ({ code, message }))
    );
  });

  it("retains runtime diagnostics across Canvas close but clears them on document close", async () => {
    const source = "nui 1\nconst x: number = 1\n";
    const document = documentFor("/tmp/runtime-close.nui", "file:///tmp/runtime-close.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await messageHandlerFor(panel)({
      type: "runtimeDiagnosticsPublication",
      documentVersion: document.version,
      diagnostics: [runtimeDiagnosticFor("runtime-retained")]
    });
    const collection = mocks.diagnosticCollections[0]!;

    panel.dispose();
    collection.set.mockClear();
    emitDocumentChange(document, undefined, []);
    const retained = collection.set.mock.calls.at(-1)?.[1] as Array<{ code?: string | number }>;
    expect(retained.map((item) => item.code)).toContain("runtime-retained");

    emitDocumentClose(document);
    const reopened = documentFor("/tmp/runtime-close.nui", "file:///tmp/runtime-close.nui", source);
    mocks.textDocuments = [reopened];
    emitDocumentOpen(reopened);
    const reopenedPublished = collection.set.mock.calls.at(-1)?.[1] as Array<{ code?: string | number }>;
    expect(reopenedPublished.map((item) => item.code)).not.toContain("runtime-retained");
  });

  it("preserves exactSpanOnly fail-closed projection for runtime diagnostics", async () => {
    const source = "nui 1\nconst x: number = 1\n";
    const document = documentFor("/tmp/runtime-span.nui", "file:///tmp/runtime-span.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });

    await messageHandlerFor(panel)({
      type: "runtimeDiagnosticsPublication",
      documentVersion: document.version,
      diagnostics: [runtimeDiagnosticFor("runtime-no-span", { exactSpan: false })]
    });

    const published = mocks.diagnosticCollections[0]!.set.mock.calls.at(-1)?.[1] as Array<{ code?: string | number }>;
    expect(published.map((item) => item.code)).not.toContain("runtime-no-span");
  });

  it("invalidates the exact-current Canvas runtime through the root source-change path", async () => {
    const document = documentFor("/tmp/observation-change.nui", "file:///tmp/observation-change.nui");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);

    await publishCanvasObservation(panel, canvasObservationSnapshotFor(document.version));
    expect(vscodeObservationState.snapshot().documents[0]?.canvas).not.toBeNull();

    document.version += 1;
    emitDocumentChange(document);

    expect(vscodeObservationState.snapshot().documents[0]?.canvas).toBeNull();
  });

  it("does not revive a selected Canvas point through current-version publications after invalid Source edits", async ({ onTestFinished }) => {
    const validSource = "nui 1\npoint A = coordinate(x: 5, y: 0)\n";
    const invalidSource = "nui 1\npoint A = coordinate(x: , y: 0)\n";
    const document = documentFor(
      "/tmp/observation-stale-selection.nui",
      "file:///tmp/observation-stale-selection.nui",
      validSource
    );
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    // Keep these runtime mocks local to the observation test; later tests mount the real Canvas.
    onTestFinished(() => {
      vi.doUnmock("../../src/vscode/VSCodeDrawingCanvas");
      vi.doUnmock("../../src/geometry/useEvaluationEngine");
    });
    vi.doMock("../../src/vscode/VSCodeDrawingCanvas", () => ({
      VSCodeDrawingCanvas: () => null
    }));
    vi.doMock("../../src/geometry/useEvaluationEngine", async (importOriginal) => {
      const actual = await importOriginal<typeof import("../../src/geometry/useEvaluationEngine")>();
      return {
        ...actual,
        evaluationStateIsCurrentFor: () => true,
        useEvaluationEngine: () => ({
          evaluation: { computedGeometry: new Map(), errors: [], warnings: [] }
        })
      };
    });
    const { VSCodeApp } = await import("../../src/vscode/VSCodeApp");
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    const webviewMessages: Promise<void>[] = [];
    const queuedHostMessages: unknown[] = [];
    let webviewMounted = false;
    const handler = messageHandlerFor(panel);
    const api: VscodeWebviewApi = {
      postMessage: (message) => {
        webviewMessages.push(handler(message));
      }
    };
    panel.webview.postMessage.mockImplementation((message: unknown) => {
      if (webviewMounted) window.dispatchEvent(new MessageEvent("message", { data: message }));
      else queuedHostMessages.push(message);
      return Promise.resolve(true);
    });
    const flushWebviewMessages = async () => {
      while (webviewMessages.length > 0) {
        await Promise.all(webviewMessages.splice(0));
      }
    };
    render(createElement(VSCodeApp, { api }));
    webviewMounted = true;
    await act(async () => {
      while (queuedHostMessages.length > 0) {
        for (const message of queuedHostMessages.splice(0)) {
          window.dispatchEvent(new MessageEvent("message", { data: message }));
        }
        await flushWebviewMessages();
      }
      await Promise.resolve();
    });

    const webviewPointA = useCadDocumentStore.getState().elements.find((element) => element.name === "A");
    expect(webviewPointA).toBeDefined();
    const pointAId = webviewPointA!.id;
    act(() => publishTestCanvasSelectionEligibility());
    act(() => {
      selectElement(pointAId, "replace", true);
    });
    expect(useCadUiStore.getState().selectedElementIds).toEqual([pointAId]);

    document.setSourceText(`${validSource}\n// publish the selected Canvas state`);
    document.isDirty = true;
    document.version += 1;
    await act(async () => {
      emitDocumentChange(document);
      await flushWebviewMessages();
    });
    await vi.waitFor(() => expect(latestContextValueFor("nuinuiCAD.canvasHasSelection")).toBe(true));

    document.setSourceText(invalidSource);
    document.isDirty = true;
    document.version += 1;
    await act(async () => {
      emitDocumentChange(document);
      await flushWebviewMessages();
    });
    await vi.waitFor(() => expect(latestContextValueFor("nuinuiCAD.canvasHasSelection")).toBe(false));

    const invalidDiagnostics = mocks.diagnosticCollections[0]!.set.mock.calls.at(-1)?.[1] as Array<{
      code?: string;
    }>;
    const invalidDiagnosticCodes = invalidDiagnostics.map((diagnostic) => diagnostic.code);
    await vi.waitFor(() => expect(vscodeObservationState.cachedSnapshot().documents[0]?.canvas).not.toBeNull());
    const invalidSourceCanvas = vscodeObservationState.cachedSnapshot().documents[0]?.canvas;
    const invalidSourceHasSelection = latestContextValueFor("nuinuiCAD.canvasHasSelection");

    document.setSourceText(validSource);
    document.isDirty = false;
    document.version += 1;
    await act(async () => {
      emitDocumentChange(document);
      await flushWebviewMessages();
    });
    await vi.waitFor(() => expect(vscodeObservationState.cachedSnapshot().documents[0]?.canvas).not.toBeNull());
    const restoredSourceCanvas = vscodeObservationState.cachedSnapshot().documents[0]?.canvas;
    const restoredSourceHasSelection = latestContextValueFor("nuinuiCAD.canvasHasSelection");

    expect.soft(invalidDiagnosticCodes).toContain("missing-attribute-value");
    expect.soft(invalidSourceCanvas?.selectedElementIds).not.toContain(pointAId);
    expect.soft(invalidSourceHasSelection).toBe(false);
    expect.soft(restoredSourceCanvas?.selectedElementIds).not.toContain(pointAId);
    expect.soft(restoredSourceHasSelection).toBe(false);
  });

  it("removes the closed document through the root close lifecycle", async () => {
    const document = documentFor("/tmp/observation-close.nui", "file:///tmp/observation-close.nui");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await publishCanvasObservation(panel, canvasObservationSnapshotFor(document.version));

    mocks.textDocuments = [];
    emitDocumentClose(document);

    expect(vscodeObservationState.snapshot()).toEqual({ activeDocumentUri: null, documents: [] });
  });

  it("invalidates Canvas observation when the production Canvas session is disposed", async () => {
    const document = documentFor("/tmp/observation-canvas-close.nui", "file:///tmp/observation-canvas-close.nui");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await publishCanvasObservation(panel, canvasObservationSnapshotFor(document.version));

    panel.dispose();

    expect(vscodeObservationState.snapshot().documents[0]?.canvas).toBeNull();
  });

  it("accepts current Canvas publication and rejects stale root-supplied versions", async () => {
    const document = documentFor("/tmp/observation-freshness.nui", "file:///tmp/observation-freshness.nui");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);

    await publishCanvasObservation(panel, canvasObservationSnapshotFor(document.version));
    expect(vscodeObservationState.snapshot().documents[0]?.canvas?.documentVersion).toBe(1);

    await publishCanvasObservation(panel, canvasObservationSnapshotFor(document.version - 1));
    expect(vscodeObservationState.snapshot().documents[0]?.canvas?.documentVersion).toBe(1);

    document.version += 1;
    await publishCanvasObservation(panel, canvasObservationSnapshotFor(document.version - 1));
    expect(vscodeObservationState.snapshot().documents[0]?.canvas).toBeNull();

    panel.dispose();
    await publishCanvasObservation(panel, canvasObservationSnapshotFor(document.version));
    expect(vscodeObservationState.snapshot().documents[0]?.canvas).toBeNull();
  });

  it("isolates Observation context refreshes from full-document scans at the Extension Host boundary", async () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)\n";
    const documentA = documentFor("/tmp/observation-context-a.nui", "file:///tmp/observation-context-a.nui", source);
    const documentB = documentFor("/tmp/observation-context-b.nui", "file:///tmp/observation-context-b.nui", source);
    const editorA = editorFor(documentA);
    const textReadSites = new Map<TestDocument, string[]>([
      [documentA, []],
      [documentB, []]
    ]);
    for (const document of [documentA, documentB]) {
      document.onGetText = () => {
        textReadSites.get(document)?.push(new Error().stack ?? "");
      };
    }

    setup(false, editorA, [documentA, documentB]);
    const isObservationCall = (site: string): boolean =>
      site.includes("observationHostDocuments") || site.includes("observationHostFacts");
    const isExtractCanvasRead = (site: string): boolean =>
      site.includes("exactSourceStateFor") && site.includes("canvasTargetsFor") && site.includes("extractModuleCommandFeature");
    const observationTextReadCount = (): number => [...textReadSites.values()]
      .flat()
      .filter(isObservationCall)
      .length;
    const observationDiagnosticReadCount = (): number => observationInstrumentation.diagnosticCallSites
      .filter(isObservationCall)
      .length;
    const startupDiagnosticReads = observationInstrumentation.diagnosticCallSites
      .filter((site) => site.includes("publishCurrentDiagnostics"));
    const initializationMetrics = {
      observationTextReads: observationTextReadCount(),
      observationDiagnosticReads: observationDiagnosticReadCount(),
      ordinaryStartupDiagnosticReads: startupDiagnosticReads.length
    };

    const analysisHost = mocks.outlineAnalysisSessionHost.mock.calls[0]?.[0] as {
      languageAnalysisSessionFor?: (document: TestDocument) => { getDiagnostics: () => readonly unknown[] };
    } | undefined;
    expect(analysisHost?.languageAnalysisSessionFor?.(documentA)).toBeDefined();
    expect(analysisHost?.languageAnalysisSessionFor?.(documentB)).toBeDefined();

    const panel = openPanelFor(editorA);
    mocks.textDocuments = [documentA, documentB];
    expect(mocks.textDocuments).toEqual([documentA, documentB]);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: documentA.version });

    const events: Array<{ name: string; run: () => void | Promise<void> }> = [
      { name: "Canvas publication", run: () => publishCanvasObservation(panel, canvasObservationSnapshotFor(documentA.version)) },
      { name: "active editor", run: () => {
        mocks.activeTextEditor = null;
        emitActiveEditorChange(undefined);
      } },
      { name: "Tabs", run: emitTabsChange },
      { name: "Tab Groups", run: emitTabGroupsChange }
    ];
    const eventMetrics: Record<string, {
      observationTextReads: number;
      observationDiagnosticReads: number;
      allDiagnosticReads: number;
      extractModuleCanvasReads: number;
      secondDocumentExtractCanvasReads: number;
    }> = {};

    for (const event of events) {
      for (const sites of textReadSites.values()) sites.length = 0;
      observationInstrumentation.diagnosticCallSites.length = 0;
      await event.run();
      await vi.waitFor(() => {
        expect(latestContextValueFor("nuinuiCAD.canvasHasSelection")).toBe(true);
        expect(latestContextValueFor("nuinuiCAD.canvasCanSelectInstance")).toBe(false);
        expect(latestContextValueFor("nuinuiCAD.canvasHasCoordinatePointConversionTarget")).toBe(false);
      });
      if (event.name === "Canvas publication") {
        expect.soft(vscodeObservationState.cachedSnapshot().documents[0]).toMatchObject({
          activeSurface: "canvas",
          canvas: { selectedElementIds: ["point-a"] }
        });
      }
      const documentASites = textReadSites.get(documentA) ?? [];
      const documentBSites = textReadSites.get(documentB) ?? [];
      eventMetrics[event.name] = {
        observationTextReads: observationTextReadCount(),
        observationDiagnosticReads: observationDiagnosticReadCount(),
        allDiagnosticReads: observationInstrumentation.diagnosticCallSites.length,
        extractModuleCanvasReads: documentASites.filter(isExtractCanvasRead).length,
        secondDocumentExtractCanvasReads: documentBSites.filter(isExtractCanvasRead).length
      };
    }

    expect.soft(mocks.textDocuments).toContain(documentA);
    expect.soft(mocks.textDocuments).toContain(documentB);
    expect.soft(initializationMetrics.ordinaryStartupDiagnosticReads).toBe(2);
    expect.soft(initializationMetrics.observationTextReads).toBe(0);
    expect.soft(initializationMetrics.observationDiagnosticReads).toBe(0);
    for (const metrics of Object.values(eventMetrics)) {
      expect.soft(metrics.observationTextReads).toBe(0);
      expect.soft(metrics.observationDiagnosticReads).toBe(0);
      expect.soft(metrics.allDiagnosticReads).toBe(0);
      expect.soft(metrics.extractModuleCanvasReads).toBeGreaterThan(0);
      expect.soft(metrics.secondDocumentExtractCanvasReads).toBe(0);
    }
  });

  it("#1840 does not create Source activity fades or ask their runtime to evaluate", async () => {
    const source = [
      "nui 1",
      "point Visible = coordinate(x: 1, y: 2)",
      "point Hidden = coordinate(x: 2, y: 3, visible: false)",
      "point Disabled = coordinate(x: 3, y: 4, enabled: false)",
      "if (false) {",
      "  point Inactive = coordinate(x: 4, y: 5)",
      "}"
    ].join("\n");
    const a = documentFor("/tmp/activity-a.nui", "file:///tmp/activity-a.nui", source);
    const b = documentFor("/tmp/activity-b.nui", "file:///tmp/activity-b.nui", source);
    a.languageId = b.languageId = "nui";
    const first = Object.assign(editorFor(a), { setDecorations: vi.fn() });
    const second = Object.assign(editorFor(b), { setDecorations: vi.fn() });
    const visibleListeners: Array<() => void> = [];
    const registrations: string[] = [];
    const activityRequests: Array<{ documentVersion: number; promise: Promise<unknown> }> = [];
    const createDecoration = vi.fn<(options: vscode.DecorationRenderOptions) => { dispose: () => void }>(disposable);
    // Keep the real runtime owner and activation path. Attribute requests only
    // to the decoration service, not to diagnostics, Hover or Canvas.
    mocks.sourceActivityTest = {
      createDecoration,
      onVisibleEditors: listener => {
        visibleListeners.push(listener);
        return disposable();
      },
      observeRuntime: (runtime, site) => {
        if (!site.includes("registerNuiSourceActivityDecorationFeature")) return;
        registrations.push(site);
        const evaluate = runtime.evaluateCurrent.bind(runtime);
        vi.spyOn(runtime, "evaluateCurrent").mockImplementation(request => {
          const promise = evaluate(request);
          activityRequests.push({ documentVersion: request.documentVersion, promise });
          return promise;
        });
      }
    };
    let observed = 0;
    const record = async (label: string) => {
      const current = activityRequests.slice(observed);
      observed = activityRequests.length;
      await Promise.allSettled(current.map(entry => entry.promise));
      expect.soft(current.map(row => row.documentVersion), label).toEqual([]);
    };
    const selection = first.selection;
    setup(false, first, [a, b]);
    await record("production activation");
    expect.soft(registrations, "decoration owner registration").toHaveLength(0);

    mocks.visibleTextEditors = [first, second];
    emitDocumentOpen(b);
    await record("open");
    a.setSourceText(source + "\n// valid content edit");
    a.version += 1;
    emitDocumentChange(a);
    await record("edit");
    mocks.activeTextEditor = second;
    mocks.activeTabInput = new mocks.TabInputText(b.uri);
    emitActiveEditorChange(second);
    await record("active editor switch");
    mocks.visibleTextEditors = [second];
    for (const listener of visibleListeners) listener();
    await record("visible editor switch");

    const wholeLineOpacity = createDecoration.mock.calls
      .map(([options]) => options)
      .filter(options => options.isWholeLine && options.opacity !== undefined);
    expect.soft(wholeLineOpacity).toEqual([]);
    expect.soft(first.setDecorations).not.toHaveBeenCalled();
    expect.soft(second.setDecorations).not.toHaveBeenCalled();
    expect(first.selection).toEqual(selection);
    expect(first.edit).not.toHaveBeenCalled();
    expect(second.edit).not.toHaveBeenCalled();

    b.setSourceText(source + "\npoint Broken = missingConstruction()");
    b.version += 1;
    emitDocumentChange(b);
    await record("invalid edit");
    const diagnostics = mocks.diagnosticCollections.find(c => c.name === "nuinuiCAD")!;
    await vi.waitFor(() => expect(diagnostics.set).toHaveBeenCalledWith(b.uri, expect.arrayContaining([
      expect.objectContaining({ code: "unknown-construction" })
    ])));
  });

  it.each([0, 200])("#1915 does no Source target reads outside Module commands (%i extra statements)", async padding => {
    const source = [
      "nui 1", "module Stamp() {", "  point Anchor = coordinate(x: 0, y: 0)", "}",
      "instance Top = Stamp()", "point Ordinary = coordinate(x: 1, y: 0)", "// no target", "",
      ...Array.from({ length: padding }, (_, i) => `point Unrelated${i} = coordinate(x: 0, y: 0)`)
    ].join("\n");
    const document = documentFor("/tmp/issue-1915.nui", "file:///tmp/issue-1915.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    const counts = { extract: 0, inline: 0 };
    document.onGetText = () => {
      const stack = new Error().stack ?? "";
      if (stack.includes("collectExtractModuleSourceTargets")) counts.extract += 1;
      if (stack.includes("collectInlineModuleSourceTargets")) counts.inline += 1;
    };
    const record = (name: string) => {
      expect.soft({ ...counts }, name).toEqual({ extract: 0, inline: 0 });
      counts.extract = counts.inline = 0;
    };
    let hover: vscode.HoverProvider | undefined;
    mocks.registerHoverProvider = (_selector, provider) => {
      hover = provider;
      return disposable();
    };
    setup(false, editor, [document]);
    record("activation");
    emitDocumentOpen(document);
    for (const listener of mocks.documentSaveListeners) listener(document);
    document.setSourceText(`${source}\n// ordinary edit`);
    document.version += 1;
    emitDocumentChange(document);
    record("open/save/edit");
    if (!hover) throw new Error("Expected the production Hover provider");
    await hover.provideHover(document as unknown as vscode.TextDocument, document.positionAt(source.indexOf("// no target") + 3) as vscode.Position, {
      isCancellationRequested: false
    } as vscode.CancellationToken);
    record("Hover");

    for (const [start, end] of [[4, 4], [5, 6], [6, 6]]) {
      editor.selection = {
        start: { line: start!, character: 0 }, end: { line: end!, character: 0 },
        active: { line: end!, character: 0 }, anchor: { line: start!, character: 0 }
      };
      for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor });
    }
    emitActiveEditorChange(editor);
    emitTabsChange();
    emitTabGroupsChange();
    record("caret/range/editor/tab");

    const panel = openPanelFor(editor);
    panel.active = false;
    mocks.activeTabInput = new mocks.TabInputText(document.uri);
    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();
    record("Canvas to Source");

    const provider = mocks.codeActionRegistrations.find(reg => reg.providedCodeActionKinds.includes("refactor.extract"))
      ?.provider as { provideCodeActions: (doc: TestDocument, range: undefined, context: unknown) =>
        Promise<readonly { command?: { command: string } }[]> };
    for (const triggerKind of [1, 2]) {
      for (const only of ["refactor.extract", "refactor.inline", "refactor", undefined]) {
        const actions = await provider.provideCodeActions(document, undefined, { only, triggerKind });
        const moduleActions = actions.map(action => action.command?.command)
          .filter(command => command === "nuinuiCAD.extractModule" || command === "nuinuiCAD.inlineModuleInstance");
        expect.soft(moduleActions, `listing ${triggerKind}/${only}`).toEqual([
          ...(only !== "refactor.inline" ? ["nuinuiCAD.extractModule"] : []),
          ...(only !== "refactor.extract" ? ["nuinuiCAD.inlineModuleInstance"] : [])
        ]);
      }
    }
    record("automatic/explicit and unrestricted listing");

    // No target at the comment, but both exact collectors run on explicit command.
    commandHandlerFor("nuinuiCAD.inlineModuleInstance")?.();
    commandHandlerFor("nuinuiCAD.extractModule")?.();
    expect(counts.extract).toBeGreaterThan(0);
    expect(counts.inline).toBeGreaterThan(0);
    expect(editor.edit).not.toHaveBeenCalled();
    panel.dispose();
    counts.extract = counts.inline = 0;
    mocks.activeTextEditor = null;
    mocks.activeTabInput = null;
    mocks.textDocuments = [];
    emitDocumentClose(document);
    record("close");
  });

  it.each([
    ["extractModule", "unchanged"], ["extractModule", "applied"], ["extractModule", "different"],
    ["inlineModuleInstance", "unchanged"], ["inlineModuleInstance", "applied"], ["inlineModuleInstance", "different"]
  ] as const)("#1915 checks the actual Source after native %s reports success (%s)", async (command, outcome) => {
    const extract = command === "extractModule";
    const newline = extract ? "\r\n" : "\n";
    const source = (extract ? [
      "nui 1", "point Base = coordinate(x: 10, y: 20)",
      "point Inside = offset(from: Base, dx: 1, dy: 2)",
      "point After = offset(from: Inside, dx: 3, dy: 4)"
    ] : [
      "nui 1", "module Stamp() {", "  export point Anchor = coordinate(x: 0, y: 0)", "}",
      "instance Copy = Stamp()", "point User = offset(from: Copy::Anchor, dx: 1, dy: 0)"
    ]).join(newline);
    const expected = (extract ? [
      "nui 1", "point Base = coordinate(x: 10, y: 20)", "module PartModule(Base: point) {",
      "  export point Inside = offset(from: Base, dx: 1, dy: 2)", "}",
      "instance Part = PartModule(Base: Base)", "point After = offset(from: Part::Inside, dx: 3, dy: 4)"
    ] : [
      "nui 1", "module Stamp() {", "  export point Anchor = coordinate(x: 0, y: 0)", "}",
      "group Copy {", "  point Anchor = coordinate(x: 0, y: 0)", "}",
      "point User = offset(from: Copy::Anchor, dx: 1, dy: 0)"
    ]).join(newline);

    const document = documentFor("/tmp/module-edit-readback.nui", "file:///tmp/module-edit-readback.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    const caret = document.positionAt(source.indexOf(extract ? "point Inside" : "instance Copy") + 2);
    editor.selection = { start: caret, end: caret, active: caret, anchor: caret };
    setup(false, editor, [document]);
    mocks.showInputBox.mockResolvedValue("Part");
    mocks.showQuickPick.mockResolvedValue({ label: "Use module name: PartModule" });
    editor.edit.mockImplementationOnce(async (run: (builder: TestEditor["editBuilder"]) => void) => {
      run(editor.editBuilder);
      if (outcome === "unchanged") return true; // VS Code can report true without altering a locked editor.
      let next = source;
      const edits = editor.editBuilder.replace.mock.calls.map(([range, value]: [vscode.Range, string]) => ({
        from: document.offsetAt(range.start), to: document.offsetAt(range.end), value
      }));
      for (const { from, to, value } of edits.sort((a, b) => b.from - a.from)) {
        next = next.slice(0, from) + value + next.slice(to);
      }
      expect(next).toBe(expected);
      document.setSourceText(outcome === "different" ? source + newline + "// competing edit" : next);
      document.version += 1;
      return true;
    });

    const handler = commandHandlerFor(`nuinuiCAD.${command}`);
    expect(handler).toBeDefined();
    handler?.();
    if (outcome === "applied") {
      await vi.waitFor(() => expect(mocks.showInformationMessage).toHaveBeenCalledOnce());
      expect(mocks.showErrorMessage).not.toHaveBeenCalled();
      expect(document.getText()).toBe(expected);
    } else {
      await vi.waitFor(() => expect(mocks.showErrorMessage).toHaveBeenCalledExactlyOnceWith(
        "nuinuiCAD: The planned Source change could not be verified. Check that the editor is writable and try again."
      ));
      expect(mocks.showInformationMessage).not.toHaveBeenCalled();
      expect(document.getText()).toBe(outcome === "unchanged" ? source : source + newline + "// competing edit");
    }
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
      undoStopBefore: true, undoStopAfter: true
    });
    expect(editor.editBuilder.replace).toHaveBeenCalled();
    expect(mocks.applyEdit).not.toHaveBeenCalled();
  });

  it("#1915 preserves imported Module refusal and leaves the saved library and same-name Source untouched", async () => {
    const directory = await mkdtemp(join(realpathSync(tmpdir()), "nuinui-1915-import-"));
    const root = join(directory, "main.nui");
    const library = join(directory, "library.nui");
    const marker = [
      "nui 1", "export module Marker(base: point) {",
      "  export point Tip = offset(from: base, dx: 10, dy: 0)", "}"
    ].join("\n");
    const source = [
      "nui 1", 'import "./library.nui" as lib',
      "point A = coordinate(x: 0, y: 0)", "instance M = lib::Marker(base: A)",
      "point Read = offset(from: M::Tip, dx: 3, dy: 0)"
    ].join("\n");
    const otherSource = "nui 1\npoint Unrelated = coordinate(x: 7, y: 8)";
    const document = documentFor(root, `file://${root}`, source);
    document.languageId = "nui";
    const editor = editorFor(document);
    const otherPath = join(directory, "elsewhere", "main.nui");
    const other = documentFor(otherPath, `file://${otherPath}`, otherSource);
    const otherEditor = editorFor(other);
    const host = createVscodeModuleMultiDocumentHost();
    const textDocument = document as unknown as vscode.TextDocument;
    const runOnCurrent = async (libraryBytes: string) => {
      for (const command of ["nuinuiCAD.inlineModuleInstance", "nuinuiCAD.extractModule"]) {
        const caret = document.positionAt(source.indexOf("instance M") + "instance ".length);
        editor.selection = { anchor: caret, start: caret, end: caret, active: caret };
        mocks.showErrorMessage.mockClear();
        const handler = commandHandlerFor(command);
        expect(handler).toBeDefined();
        handler?.();
        await vi.waitFor(() => expect(mocks.showErrorMessage).toHaveBeenCalledTimes(1));
        expect(mocks.showErrorMessage.mock.calls[0]?.[0]).toMatch(/^nuinuiCAD: .*?(requires|No authored)/);
        expect(editor.edit).not.toHaveBeenCalled();
        expect(otherEditor.edit).not.toHaveBeenCalled();
        expect(mocks.applyEdit).not.toHaveBeenCalled();
        expect(document.getText()).toBe(source);
        expect(other.getText()).toBe(otherSource);
        expect(await readFile(root, "utf8")).toBe(source);
        expect(await readFile(library, "utf8")).toBe(libraryBytes);
      }
    };
    try {
      await writeFile(root, source);
      await writeFile(library, marker);
      setup(false, editor, [document, other], undefined, () => host.start());
      mocks.visibleTextEditors = [editor, otherEditor];
      await vi.waitFor(() => expect(host.diagnosticsStateFor(textDocument)).toMatchObject({
        status: "current", owner: "multi-document", snapshot: { diagnostics: [] }
      }));
      const tip = document.positionAt(source.indexOf("M::Tip") + "M::".length);
      expect(await host.provideDefinition(textDocument, tip)).toMatchObject({
        handled: true, value: [{ targetUri: { fsPath: library } }]
      });
      await runOnCurrent(marker);

      const changed = marker.replace("module Marker", "module DifferentMarker");
      await writeFile(library, changed);
      expect(mocks.savedFileWatchers[0]?.change).toBeDefined();
      mocks.savedFileWatchers[0]?.change?.({ scheme: "file", fsPath: library, toString: () => `file://${library}` });
      await vi.waitFor(() => expect(host.diagnosticsStateFor(textDocument)).toMatchObject({
        status: "current", owner: "multi-document",
        snapshot: { diagnostics: expect.arrayContaining([expect.objectContaining({ severity: "error" })]) }
      }));
      await runOnCurrent(changed);
    } finally {
      host.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("refreshes Module-refactoring contexts on the Reveal-established Canvas activation", async () => {
    const source = [
      "nui 1",
      "module Stamp() {",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "}",
      "instance Top = Stamp()"
    ].join("\n");
    const document = documentFor("/tmp/module-context-activation.nui", "file:///tmp/module-context-activation.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });

    const registrationHost = mocks.outlineAnalysisSessionHost.mock.calls[0]?.[0] as {
      languageAnalysisSessionFor: (candidate: TestDocument) => {
        getSourceRevision: () => number;
        runtimeEvaluationSnapshot: () => { compiled: CompiledDslDocument } | undefined;
      };
    };
    const session = registrationHost.languageAnalysisSessionFor(document);
    const runtime = session.runtimeEvaluationSnapshot();
    expect(runtime).toBeDefined();
    const compiled = runtime?.compiled;
    const target = compiled?.document?.elements.find((element: { name?: string; type?: string }) => element.name === "Top");
    expect(compiled && target).toBeTruthy();
    if (!compiled || !target) return;
    const sourceSnapshot = {
      normalizedSource: source,
      sourceRevision: session.getSourceRevision()
    };
    const publicationTargets = inlineModuleCanvasTargetProofsFor({
      source: sourceSnapshot,
      compiled,
      elements: compiled.document?.elements ?? [],
      selectedElementIds: [target.id],
      moduleMaterialization: compiled.moduleMaterialization
    });
    expect(publicationTargets).toHaveLength(1);
    const selectedElementSources = selectedElementSourcesForCanvasObservation(
      [target.id],
      compiled,
      compiled.document?.elements ?? []
    );

    panel.active = false;
    mocks.activeTabInput = new mocks.TabInputText(document.uri);
    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();
    mocks.executeCommand.mockClear();
    await handler({
      type: "inlineModuleCanvasTargetsPublication",
      documentVersion: document.version,
      normalizedSource: source,
      targets: publicationTargets
    });
    await handler({
      type: "canvasObservationPublication",
      snapshot: {
        ...canvasObservationSnapshotFor(document.version),
        selectedElementIds: [target.id],
        selectedElementSources
      }
    });
    await vi.waitFor(() => expect(latestContextValueFor("nuinuiCAD.inlineModuleCanvasTarget")).toBe(false));
    expect(latestContextValueFor("nuinuiCAD.extractModuleCanvasTarget")).toBe(false);

    panel.active = true;
    mocks.activeTabInput = new mocks.TabInputWebview("mainThreadWebview-nuinuiCAD.canvas");
    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();
    await vi.waitFor(() => {
      expect(latestContextValueFor("nuinuiCAD.inlineModuleCanvasTarget")).toBe(true);
      expect(latestContextValueFor("nuinuiCAD.extractModuleCanvasTarget")).toBe(true);
    });

    panel.active = false;
    mocks.activeTabInput = new mocks.TabInputText(document.uri);
    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();
    await vi.waitFor(() => {
      expect(latestContextValueFor("nuinuiCAD.inlineModuleCanvasTarget")).toBe(false);
      expect(latestContextValueFor("nuinuiCAD.extractModuleCanvasTarget")).toBe(false);
    });
  });

  it("resets observation state and detaches the host projection on Extension Host disposal", async () => {
    const document = documentFor("/tmp/observation-dispose.nui", "file:///tmp/observation-dispose.nui");
    const editor = editorFor(document);
    const context = setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await publishCanvasObservation(panel, canvasObservationSnapshotFor(document.version));
    expect(vscodeObservationState.snapshot().documents).toHaveLength(1);

    for (const subscription of context.subscriptions) subscription.dispose();
    mocks.textDocuments = [document];

    expect(vscodeObservationState.snapshot()).toEqual({ activeDocumentUri: null, documents: [] });
  });

  it("registers and opens the Output Preview production surface", () => {
    setup();

    expect(mocks.registerCommand).toHaveBeenCalledWith("nuinuiCAD.openOutputPreview", expect.any(Function));
    expect(mocks.registerCommand).toHaveBeenCalledWith("nuinuiCAD.fitOutputPreview", expect.any(Function));
    expect(mocks.registerCommand).toHaveBeenCalledWith("nuinuiCAD.clearOutputPreviewFocus", expect.any(Function));
    expect(mocks.registerCommand).toHaveBeenCalledWith("nuinuiCAD.exportCurrentOutput", expect.any(Function));
    const panel = openOutputPreviewPanelFor();
    expect(mocks.createWebviewPanel.mock.calls[0]?.[0]).toBe("nuinuiCAD.outputPreview");
    expect(panel.webview.html).toContain('<html lang="en" data-nuinui-surface="outputPreview">');
  });

  it("publishes one native Canvas operation failure per event and routes surface feedback to Problems", async () => {
    const editor = editorFor();
    setup(false, editor, [editor.document]);
    const panel = openPanelFor(editor);
    const handle = messageHandlerFor(panel);
    await handle({ type: "webviewReady" });
    await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: editor.document.version });
    const statusItem = canvasUpdateStatusItemFor();
    const sourceCollection = mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD")!;
    const sourceWriteCount = sourceCollection.set.mock.calls.length;
    mocks.showErrorMessage.mockClear();

    const failure = {
      type: "surfaceOperationFailure",
      eventId: 40,
      documentVersion: editor.document.version,
      message: "complete rejection reason"
    };
    await handle(failure);
    await handle(failure);
    await handle({ ...failure, eventId: 41 });
    await handle({ ...failure, eventId: 42, documentVersion: editor.document.version - 1 });
    expect(mocks.showErrorMessage.mock.calls).toEqual([
      ["complete rejection reason"],
      ["complete rejection reason"]
    ]);

    const previousIncarnation = panel.incarnationId!;
    await handle({ type: "webviewReady", incarnationId: "canvas-operation-reload" });
    await handle({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: editor.document.version,
      incarnationId: "canvas-operation-reload"
    });
    await handle({ ...failure, eventId: 40, incarnationId: "canvas-operation-reload" });
    await handle({ ...failure, eventId: 43, incarnationId: previousIncarnation });
    await handle({
      type: "surfaceCompilerFailure",
      incarnationId: previousIncarnation,
      surface: "canvas",
      documentUri: String(canonicalVscodeDocumentId(editor.document.uri)),
      documentVersion: editor.document.version,
      message: "failure from retired Canvas"
    });
    expect(mocks.showErrorMessage.mock.calls).toEqual([
      ["complete rejection reason"],
      ["complete rejection reason"],
      ["complete rejection reason"]
    ]);
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).not.toContain("failure from retired Canvas");

    const publication = {
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: editor.document.version,
      presentationId: 1,
      diagnostics: [{ id: "stale", severity: "warning", message: "stale Canvas geometry" }]
    };
    await handle(publication);
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("stale Canvas geometry");
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("no element ID");
    expect(statusItem.text).toContain("$(sync~spin)");
    expect(mocks.createDiagnosticCollection.mock.calls.map(([name]) => name)).toContain("nuinuiCAD surface feedback");
    await handle({
      ...publication,
      presentationId: 2,
      graphIdentity: {
        hostDocumentUri: "file:///old-document.nui",
        graphRevision: 3,
        sourceRevision: 2
      },
      diagnostics: []
    });
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("stale Canvas geometry");
    await handle({ ...publication, presentationId: 2, diagnostics: [] });
    expect(statusItem.text).toContain("$(sync~spin)");
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).not.toContain("stale Canvas geometry");
    expect(surfaceFeedbackCollectionFor().entries.get(surfaceFeedbackVirtualUriFor(editor.document.uri.toString())))
      .toEqual(expect.arrayContaining([expect.objectContaining({
        code: "canvas-update-progress",
        source: "Canvas",
        severity: 2
      })]));
    expect(sourceCollection.set.mock.calls).toHaveLength(sourceWriteCount);
  });

  it("publishes Output Preview warnings in native Problems without adding a diagnostic StatusBarItem", async () => {
    const editor = editorFor();
    setup(false, editor, [editor.document]);
    const panel = openOutputPreviewPanelFor(editor);
    const handle = messageHandlerFor(panel);
    await handle({ type: "webviewReady" });
    await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: editor.document.version });
    const publication = {
      type: "surfaceDiagnosticsPublication",
      surface: "outputPreview",
      documentVersion: editor.document.version,
      presentationId: 1,
      outputIdentity: { outputKey: "print:A", kind: "print", outputId: "A", layoutId: "L" },
      diagnostics: [{ id: "bounds", severity: "warning", message: "negative rendered bounds" }]
    };
    await handle(publication);
    expect(mocks.statusBarItems).toHaveLength(1);
    expect(mocks.statusBarItems[0]!.visible).toBe(false);
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("Output Preview");
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("negative rendered bounds");
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("no trustworthy current Source location");
    await handle({ ...publication, documentVersion: editor.document.version - 1, presentationId: 2, diagnostics: [] });
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("negative rendered bounds");
    await handle({
      ...publication,
      presentationId: 2,
      graphAuthority: {
        hostDocumentUri: editor.document.uri.toString(),
        documentVersion: editor.document.version - 1,
        graphRevision: 5,
        rootSourceRevision: 2
      },
      diagnostics: []
    });
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("negative rendered bounds");
    await handle({ ...publication, presentationId: 2, diagnostics: [] });
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("No current surface diagnostics.");
  });

  it("projects Canvas element IDs through the current imported graph owner into the imported Source document", async () => {
    const document = documentFor("/tmp/canvas-imported-owner.nui", "file:///tmp/canvas-imported-owner.nui", issue1654CaseCSource);
    const editor = editorFor(document);
    const semantic = await issue1654GraphSnapshotFor(document, document.getText(), document.version, 71);
    const graph = semantic.compiled.moduleRuntimeContext!.graph;
    const snapshot = {
      documentVersion: semantic.documentVersion,
      rootGeneration: semantic.documentVersion,
      graphRevision: semantic.graphRevision,
      graph,
      compiled: semantic.compiled,
      diagnostics: []
    };
    const authority = {
      documentVersion: semantic.documentVersion,
      rootDocumentId: semantic.rootDocumentId,
      sourceRevision: semantic.sourceRevision,
      graphRevision: semantic.graphRevision
    };
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => ({
        status: "current",
        owner: "multi-document",
        documentVersion: semantic.documentVersion,
        rootGeneration: semantic.documentVersion,
        snapshot
      } satisfies VscodeMultiDocumentDiagnosticsState)),
      canvasOpenMeasurementAuthorityFor: vi.fn(() => authority),
      onDiagnosticsChanged: vi.fn()
    };
    setup(false, editor, [document]);
    const runtime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled: semantic.compiled, graphRevision: semantic.graphRevision });
    if (!runtime) throw new Error("current imported Canvas runtime was not projected");
    const importedElementId = [...semantic.compiled.moduleMaterialization!.originByRuntimeElementId.keys()].find((id) =>
      sourceOwnerForRuntimeElementId(semantic.compiled, id)?.sourceDocumentId === "file:///tmp/probe.nui"
    );
    if (!importedElementId) throw new Error("current imported Canvas element has no authoritative Source owner");
    const owner = sourceOwnerForRuntimeElementId(semantic.compiled, importedElementId)!;
    expect(owner.sourceLocation?.source.documentId).toBe("file:///tmp/probe.nui");

    const panel = openPanelFor(editor);
    const handle = messageHandlerFor(panel);
    await handle({ type: "webviewReady" });
    await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await handle({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: document.version,
      presentationId: 1,
      graphIdentity: {
        hostDocumentUri: semantic.rootDocumentId,
        graphRevision: semantic.graphRevision,
        sourceRevision: semantic.sourceRevision
      },
      diagnostics: [{
        id: "imported-runtime-warning",
        elementId: importedElementId,
        severity: "warning",
        message: "Imported geometry warning"
      }]
    });

    const importedDiagnostics = surfaceFeedbackCollectionFor().entries.get("file:///tmp/probe.nui") as Array<{
      source?: string;
      message: string;
      range: { start: { line: number; character: number }; end: { line: number; character: number } };
    }>;
    expect(importedDiagnostics).toHaveLength(1);
    expect(importedDiagnostics[0]).toMatchObject({
      source: "Canvas",
      message: "Imported geometry warning",
      range: {
        start: { line: 2, character: 0 },
        end: { line: 2, character: expect.any(Number) }
      }
    });
    const canvasVirtualDiagnostics = surfaceFeedbackCollectionFor().entries.get(
      surfaceFeedbackVirtualUriFor(document.uri.toString())
    ) as Array<{ code?: string | number; source?: string; message?: string; severity?: number }> | undefined;
    expect(canvasVirtualDiagnostics).toEqual(expect.arrayContaining([expect.objectContaining({
      code: "canvas-update-progress",
      source: "Canvas",
      severity: 2
    })]));
    expect(canvasVirtualDiagnostics?.some(({ message }) => message === "Imported geometry warning")).toBe(false);

    await handle({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: document.version,
      presentationId: 2,
      diagnostics: [{
        id: "missing-graph-identity",
        elementId: importedElementId,
        severity: "warning",
        message: "Current owner without graph identity"
      }]
    });
    expect(surfaceFeedbackTextFor(document.uri.toString())).toContain("no graph identity");
    expect(surfaceFeedbackCollectionFor().entries.has("file:///tmp/probe.nui")).toBe(false);

    await handle({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: document.version,
      presentationId: 3,
      graphIdentity: {
        hostDocumentUri: semantic.rootDocumentId,
        graphRevision: semantic.graphRevision,
        sourceRevision: semantic.sourceRevision
      },
      diagnostics: [{
        id: "missing-element-owner",
        elementId: "unknown-current-runtime-id",
        severity: "warning",
        message: "Runtime ID without authored owner"
      }]
    });
    expect(surfaceFeedbackTextFor(document.uri.toString())).toContain("no authored Source owner");
    expect(surfaceFeedbackCollectionFor().entries.has("file:///tmp/probe.nui")).toBe(false);
  });

  it("maps a current Output Preview physical span and moves stale or invalid spans to a reasoned fallback", async () => {
    const source = [
      "nui 1",
      "group G {",
      "  line AB = segment(start: (0, 0), end: (10, 0))",
      "}",
      "layout L {",
      "  place G(at: (0, 10))",
      "}",
      "print Pages(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 0)",
      ""
    ].join("\n");
    const editor = editorFor(documentFor("/tmp/output-physical-span.nui", "file:///tmp/output-physical-span.nui", source));
    setup(false, editor, [editor.document]);
    const analysis = observationInstrumentation.languageSessions.at(-1) as {
      getSourceRevision: () => number;
      runtimeEvaluationSnapshot: () => { sourceRevision: number; compiled: import("@nuinuicad/nui-language").CompiledDslDocument } | null;
    };
    const sourceSnapshot = analysis.runtimeEvaluationSnapshot();
    if (!sourceSnapshot) throw new Error("expected a valid Host print output snapshot");
    const candidate = outputPreviewCandidatesFor(source, sourceSnapshot.compiled)
      .find((item) => item.kind === "print" && item.output.name === "Pages");
    if (!candidate) throw new Error("expected the current Host print candidate");
    const layoutRange = outputPreviewLayoutSourceRangeFor(
      source,
      analysis.getSourceRevision(),
      sourceSnapshot.compiled,
      candidate.output.layoutId
    );
    if (!layoutRange) throw new Error("expected the current Host layout declaration range");
    const panel = openOutputPreviewPanelFor(editor);
    const handle = messageHandlerFor(panel);
    await handle({ type: "webviewReady" });
    const webviewRevision = 37;
    await handle({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: editor.document.version,
      sourceRevision: webviewRevision
    });
    const publish = async (
      presentationId: number,
      sourceRevision: number,
      segments: readonly { from: number; to: number }[] = [layoutRange],
      outputIdentityOverrides: Partial<{ outputKey: string; kind: "print" | "svg"; outputId: string; layoutId: string }> = {}
    ) => handle({
      type: "surfaceDiagnosticsPublication",
      surface: "outputPreview",
      documentVersion: editor.document.version,
      presentationId,
      outputIdentity: {
        outputKey: candidate.key,
        kind: candidate.kind,
        outputId: candidate.output.id,
        layoutId: candidate.output.layoutId,
        ...outputIdentityOverrides
      },
      diagnostics: [{
        id: `physical-paper-overflow:${candidate.output.id}:${candidate.output.layoutId}`,
        severity: "warning",
        message: "The selected print output layout extends beyond the physical paper.",
        physicalSpan: { sourceRevision, segments },
        sourceProvenance: {
          documentUri: String(canonicalVscodeDocumentId(editor.document.uri)),
          sourceRevision,
          kind: "related-output",
          outputKey: candidate.key,
          outputId: candidate.output.id,
          layoutId: candidate.output.layoutId
        }
      }]
    });

    await publish(1, webviewRevision);
    const current = surfaceFeedbackCollectionFor().entries.get(editor.document.uri.toString()) as Array<{
      source?: string;
      range: { start: { line: number; character: number }; end: { line: number; character: number } };
    }>;
    expect(current).toHaveLength(1);
    expect(current[0]).toMatchObject({
      source: "Output Preview",
      range: {
        start: editor.document.positionAt(layoutRange.from),
        end: editor.document.positionAt(layoutRange.to)
      }
    });
    expect(surfaceFeedbackCollectionFor().entries.has(surfaceFeedbackVirtualUriFor(editor.document.uri.toString(), "outputPreview"))).toBe(false);

    await publish(2, webviewRevision, [layoutRange], { layoutId: "foreign-layout" });
    expect(surfaceFeedbackCollectionFor().entries.has(editor.document.uri.toString())).toBe(false);
    expect(surfaceFeedbackTextFor(editor.document.uri.toString(), "outputPreview"))
      .toContain("does not match the affected Output Preview document");
    await publish(3, webviewRevision);
    expect(surfaceFeedbackCollectionFor().entries.has(editor.document.uri.toString())).toBe(true);
    await publish(4, webviewRevision + 1);
    expect(surfaceFeedbackCollectionFor().entries.has(editor.document.uri.toString())).toBe(false);
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("stale or unavailable Source revision");
    await publish(5, webviewRevision, [{ from: layoutRange.from, to: source.length + 1 }]);
    expect(surfaceFeedbackCollectionFor().entries.has(editor.document.uri.toString())).toBe(false);
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("invalid in the current document");
    await publish(6, webviewRevision, [layoutRange, { from: 0, to: 5 }]);
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("multiple physical Source spans");
  });

  it("keeps different Output Preview failures at the same Source range and deduplicates only the represented cause", async () => {
    const source = "nui 1\nconst width: number = missing\npoint A = coordinate(x: 0, y: 0)\n";
    const editor = editorFor(documentFor("/tmp/output-source-diagnostic.nui", "file:///tmp/output-source-diagnostic.nui", source));
    setup(false, editor, [editor.document]);
    const analysis = observationInstrumentation.languageSessions.at(-1) as {
      getSourceRevision: () => number;
      getDiagnostics: () => Array<{
        severity: "error" | "warning";
        code?: string;
        range: { start: { line: number; character: number }; end: { line: number; character: number } };
      }>;
    };
    const sourceCollection = mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD")!;
    const sourceDiagnostic = (sourceCollection.entries.get(editor.document.uri.toString()) as Array<{
      severity: number;
      message: string;
      range: { start: { line: number; character: number }; end: { line: number; character: number } };
    }>).find((diagnostic) => diagnostic.severity === 0);
    if (!sourceDiagnostic) throw new Error("expected a current Source compiler diagnostic");
    const canonicalDiagnostic = analysis.getDiagnostics().find((diagnostic) =>
      diagnostic.severity === "error" && diagnostic.code === sourceDiagnostic.code &&
      diagnostic.range.start.line === sourceDiagnostic.range.start.line &&
      diagnostic.range.start.character === sourceDiagnostic.range.start.character &&
      diagnostic.range.end.line === sourceDiagnostic.range.end.line &&
      diagnostic.range.end.character === sourceDiagnostic.range.end.character
    );
    if (!canonicalDiagnostic) throw new Error("expected the matching canonical Source diagnostic");
    const sourceSpan = {
      sourceRevision: analysis.getSourceRevision(),
      segments: [{
        from: editor.document.offsetAt(canonicalDiagnostic.range.start),
        to: editor.document.offsetAt(canonicalDiagnostic.range.end)
      }]
    };
    const panel = openOutputPreviewPanelFor(editor);
    const handle = messageHandlerFor(panel);
    await handle({ type: "webviewReady" });
    await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: editor.document.version });
    const unrelatedPublication = {
      type: "surfaceDiagnosticsPublication",
      surface: "outputPreview",
      documentVersion: editor.document.version,
      presentationId: 1,
      diagnostics: [{
        id: "output-preview-unavailable",
        severity: "error",
        message: "Output Preview plan evaluation failed for an unrelated reason.",
        physicalSpan: sourceSpan,
        sourceProvenance: {
          documentUri: editor.document.uri.toString(),
          sourceRevision: sourceSpan.sourceRevision,
          kind: "diagnostic",
          diagnosticIdentity: "different-cause-at-same-range"
        }
      }]
    };
    await handle(unrelatedPublication as never);

    const surfaceDiagnostics = mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD surface feedback")!;
    expect(surfaceDiagnostics.entries.get(surfaceFeedbackVirtualUriFor(editor.document.uri.toString(), "outputPreview")))
      .toEqual(expect.arrayContaining([expect.objectContaining({
        message: "Output Preview plan evaluation failed for an unrelated reason.",
        severity: 0
      })]));
    expect(surfaceFeedbackTextFor(editor.document.uri.toString(), "outputPreview"))
      .toContain("Output Preview plan evaluation failed for an unrelated reason.");

    await handle({
      ...unrelatedPublication,
      presentationId: 2,
      diagnostics: [{
        id: "output-preview-unavailable",
        severity: "error",
        message: `Output Preview is unavailable: ${sourceDiagnostic.message}`,
        physicalSpan: sourceSpan,
        sourceProvenance: {
          documentUri: String(canonicalVscodeDocumentId(editor.document.uri)),
          sourceRevision: sourceSpan.sourceRevision,
          kind: "diagnostic",
          diagnosticIdentity: outputPreviewSourceDiagnosticIdentityFor(
            String(canonicalVscodeDocumentId(editor.document.uri)),
            sourceSpan.sourceRevision,
            canonicalDiagnostic
          )
        }
      }]
    } as never);

    const sourceDiagnostics = mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD")!;
    expect(sourceDiagnostics.entries.get(editor.document.uri.toString())).toEqual(expect.arrayContaining([
      expect.objectContaining({ message: sourceDiagnostic.message, severity: 0 })
    ]));
    expect(surfaceFeedbackCollectionFor().entries.has(editor.document.uri.toString())).toBe(false);
    expect(surfaceFeedbackCollectionFor().entries.has(surfaceFeedbackVirtualUriFor(editor.document.uri.toString(), "outputPreview"))).toBe(false);
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("No current surface diagnostics.");
  });

  it("routes the real Output Preview compiler producer through Host projection once across Source refresh and clear", async () => {
    const brokenSource = "nui 1\nconst width: number = missing\n";
    const document = documentFor("/tmp/output-preview-host-producer.nui", "file:///tmp/output-preview-host-producer.nui", brokenSource);
    document.languageId = "nui";
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const sourceDiagnostics = mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD")!;
    expect(sourceDiagnostics.entries.get(document.uri.toString())).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "undefined-binding", severity: 0 })
    ]));
    sourceDiagnostics.delete(document.uri);

    const panel = openOutputPreviewPanelFor(editor);
    const rendererMessages: VscodeToExtensionMessage[] = [];
    const bridgeErrors: unknown[] = [];
    const pending = new Set<Promise<void>>();
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      const data = JSON.parse(JSON.stringify(message));
      queueMicrotask(() => act(() => { window.dispatchEvent(new MessageEvent("message", { data })); }));
      return Promise.resolve(true);
    });
    const api: VscodeWebviewApi = {
      postMessage: (message) => {
        rendererMessages.push(message);
        const request = messageHandlerFor(panel)(message).catch((error) => { bridgeErrors.push(error); });
        pending.add(request);
        void request.then(() => pending.delete(request));
      }
    };
    useCadDocumentStore.setState(initialCadDocumentState());
    render(createElement(OutputPreviewApp, { api }));

    const failurePublication = () => rendererMessages
      .filter((message): message is Extract<VscodeToExtensionMessage, { type: "surfaceDiagnosticsPublication" }> =>
        message.type === "surfaceDiagnosticsPublication" && message.surface === "outputPreview")
      .at(-1);
    await waitFor(() => expect(failurePublication()).toMatchObject({
        documentVersion: document.version,
        diagnostics: [expect.objectContaining({
          id: "output-preview-unavailable",
          sourceProvenance: expect.objectContaining({
            documentUri: document.uri.toString(),
            kind: "diagnostic",
            diagnosticIdentity: expect.any(String)
          })
        })]
      }));
    expect(surfaceFeedbackCollectionFor().entries.has(document.uri.toString())).toBe(false);
    expect(surfaceFeedbackCollectionFor().entries.has(surfaceFeedbackVirtualUriFor(document.uri.toString(), "outputPreview"))).toBe(false);

    // Republish the unchanged Source diagnostic after the surface producer has already run.
    emitDocumentChange(document);
    await waitFor(() => expect(sourceDiagnostics.entries.get(document.uri.toString())).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "undefined-binding", severity: 0 })
    ])));
    expect(surfaceFeedbackCollectionFor().entries.has(document.uri.toString())).toBe(false);
    expect(surfaceFeedbackCollectionFor().entries.has(surfaceFeedbackVirtualUriFor(document.uri.toString(), "outputPreview"))).toBe(false);

    const repairedSource = "nui 1\npoint A = coordinate(x: 0, y: 0)\n";
    document.version += 1;
    document.setSourceText(repairedSource);
    emitDocumentChange(document);
    await waitFor(() => {
      expect((sourceDiagnostics.entries.get(document.uri.toString()) ?? []).filter((diagnostic) =>
        (diagnostic as { severity?: number }).severity === 0
      )).toHaveLength(0);
      expect(failurePublication()).toMatchObject({ documentVersion: document.version, diagnostics: [] });
    });
    expect(surfaceFeedbackCollectionFor().entries.has(document.uri.toString())).toBe(false);
    expect(surfaceFeedbackTextFor(document.uri.toString())).toContain("No current surface diagnostics.");
    expect(bridgeErrors).toEqual([]);
    await Promise.all([...pending]);
  });

  it("keeps a recreated same-basename Output Preview warning on its exact Source layout after another Preview closes", async () => {
    const sourceAt = (x: number) => [
      "nui 1",
      "group G {",
      "  line AB = segment(start: (0, 0), end: (10, 0))",
      "}",
      "layout L {",
      `  place G(at: (${x}, 10))`,
      "}",
      "print A(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 0)",
      ""
    ].join("\n");
    const documentA = documentFor("/patterns/left/print.nui", "file:///patterns/left/print.nui", sourceAt(-50));
    const documentB = documentFor("/patterns/right/print.nui", "file:///patterns/right/print.nui", sourceAt(-50));
    documentA.languageId = "nui";
    documentB.languageId = "nui";
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    setup(false, editorA, [documentA, documentB]);
    mocks.evaluateRust = async (input) => evaluationResultToPayload(evaluateElementsReference(input.elements, {
      evaluationLimitIndex: input.evaluationLimitIndex
    }));

    const feedbackCollection = surfaceFeedbackCollectionFor();
    const outputDiagnostic = (publication: VscodeToExtensionMessage | undefined) =>
      publication?.type === "surfaceDiagnosticsPublication" && publication.surface === "outputPreview"
        ? publication.diagnostics.find((diagnostic) => diagnostic.id.startsWith("physical-paper-overflow:"))
        : undefined;
    const outputPublicationFor = (mounted: ReturnType<typeof mountOutputPreviewProducerFor>) => mounted.rendererMessages
      .filter((message): message is Extract<VscodeToExtensionMessage, { type: "surfaceDiagnosticsPublication" }> =>
        message.type === "surfaceDiagnosticsPublication" && message.surface === "outputPreview")
      .at(-1);
    const analysisFor = (candidate: TestDocument) => {
      const host = mocks.outlineAnalysisSessionHost.mock.calls[0]?.[0] as {
        languageAnalysisSessionFor?: (document: TestDocument) => {
          getSource: () => string;
          getSourceRevision: () => number;
          runtimeEvaluationSnapshot: () => { sourceRevision: number } | undefined;
        };
      } | undefined;
      const analysis = host?.languageAnalysisSessionFor?.(candidate);
      if (!analysis) throw new Error(`missing Host language session for ${candidate.uri.toString()}`);
      return analysis;
    };
    const routeFor = (candidate: TestDocument): "source" | "virtual-fallback" | "missing" => {
      const native = feedbackCollection.entries.get(candidate.uri.toString()) as Array<{ source?: string; message?: string }> | undefined;
      if (native?.some((diagnostic) => diagnostic.source === "Output Preview" && diagnostic.message?.includes("physical paper"))) {
        return "source";
      }
      const virtual = feedbackCollection.entries.get(surfaceFeedbackVirtualUriFor(candidate.uri.toString(), "outputPreview"));
      return virtual ? "virtual-fallback" : "missing";
    };
    const layoutRangeFor = (source: string) => {
      const from = source.indexOf("layout L {");
      return { from, to: from + "layout L {".length };
    };
    const transitionFor = (
      label: string,
      candidate: TestDocument,
      panel: TestPanel,
      mounted: ReturnType<typeof mountOutputPreviewProducerFor>
    ) => {
      const publication = outputPublicationFor(mounted);
      const diagnostic = outputDiagnostic(publication);
      const analysis = analysisFor(candidate);
      const native = feedbackCollection.entries.get(candidate.uri.toString()) as Array<{
        source?: string;
        message?: string;
        range?: { start: MockPosition; end: MockPosition };
      }> | undefined;
      const virtualUri = surfaceFeedbackVirtualUriFor(candidate.uri.toString(), "outputPreview");
      const virtual = feedbackCollection.entries.get(virtualUri) as Array<{ message?: string }> | undefined;
      const relevantMessageTypes = new Set([
        "surfaceFeedbackIncarnationChallenge", "surfaceFeedbackIncarnationAcknowledgement",
        "replaceTextDocument", "commitText", "webviewPresentation", "webviewReady",
        "webviewAuthoritativeDocumentReady", "surfaceDiagnosticsPublication"
      ]);
      return {
        label,
        documentUri: candidate.uri.toString(),
        documentVersion: candidate.version,
        incarnationId: panel.incarnationId,
        producerIncarnationId: publication?.type === "surfaceDiagnosticsPublication" ? publication.incarnationId : undefined,
        hostCompilerRevision: analysis.getSourceRevision(),
        hostEvaluationRevision: analysis.runtimeEvaluationSnapshot()?.sourceRevision ?? null,
        webviewCompilerRevision: diagnostic?.physicalSpan?.sourceRevision ?? useCadDocumentStore.getState().currentSourceRevision,
        physicalSpan: diagnostic?.physicalSpan,
        sourceProvenance: diagnostic?.sourceProvenance,
        projectionBranch: routeFor(candidate),
        nativeRange: native?.find((item) => item.source === "Output Preview")?.range,
        virtualMessage: virtual?.map((item) => item.message),
        messageSequence: mounted.events
          .filter(({ message }) => relevantMessageTypes.has(message.type))
          .slice(-18)
          .map(({ direction, message }) => ({
            direction,
            type: message.type,
            documentVersion: "documentVersion" in message ? message.documentVersion : undefined,
            incarnationId: "incarnationId" in message ? message.incarnationId : undefined
          }))
      };
    };
    const trace: ReturnType<typeof transitionFor>[] = [];
    const traceSummary = () => JSON.stringify(trace.map(({
      label, documentUri, documentVersion, incarnationId, producerIncarnationId, hostCompilerRevision,
      hostEvaluationRevision, webviewCompilerRevision, physicalSpan, sourceProvenance, projectionBranch,
      nativeRange, virtualMessage, messageSequence
    }) => ({
      label, documentUri, documentVersion, incarnationId, producerIncarnationId, hostCompilerRevision,
      hostEvaluationRevision, webviewCompilerRevision, physicalSpan, sourceProvenance, projectionBranch,
      nativeRange, virtualMessage, messageSequence
    })), null, 2);
    const waitForWarning = async (
      mounted: ReturnType<typeof mountOutputPreviewProducerFor>,
      candidate: TestDocument
    ) => waitFor(() => expect(outputDiagnostic(outputPublicationFor(mounted))).toMatchObject({
      id: expect.stringMatching(/^physical-paper-overflow:/),
      severity: "warning",
      physicalSpan: { segments: [layoutRangeFor(candidate.getText())] },
      sourceProvenance: { documentUri: candidate.uri.toString(), kind: "related-output", layoutId: expect.any(String) }
    }));

    const panelA = openOutputPreviewPanelFor(editorA);
    mocks.textDocuments = [documentA, documentB];
    const firstA = mountOutputPreviewProducerFor(panelA);
    await waitForWarning(firstA, documentA);
    await waitFor(() => expect(routeFor(documentA), surfaceFeedbackTextFor(documentA.uri.toString(), "outputPreview")).toBe("source"));
    trace.push(transitionFor("initial", documentA, panelA, firstA));

    act(() => {
      documentA.version = 2;
      documentA.setSourceText(sourceAt(-60));
      emitDocumentChange(documentA);
    });
    await waitForWarning(firstA, documentA);
    await waitFor(() => expect(routeFor(documentA)).toBe("source"));
    trace.push(transitionFor("same-session-edit-control", documentA, panelA, firstA));

    act(() => {
      panelA.visible = false;
      emitPanelViewState(panelA);
    });
    firstA.mounted.unmount();
    documentA.version = 3;
    documentA.setSourceText(sourceAt(-70));
    emitDocumentChange(documentA);
    act(() => {
      panelA.visible = true;
      emitPanelViewState(panelA);
    });
    const recreatedA = mountOutputPreviewProducerFor(panelA);
    await waitForWarning(recreatedA, documentA);
    await waitFor(() => expect(panelA.incarnationId).not.toBe(firstA.rendererMessages
      .filter((message) => message.type === "webviewReady").at(-1)?.incarnationId));
    trace.push(transitionFor("hidden-edit-and-fresh-incarnation-replay", documentA, panelA, recreatedA));

    const aAfterReplay = trace.at(-1)!;
    const expectedRangeForA = documentA.positionAt(layoutRangeFor(documentA.getText()).from);
    const expectedEndForA = documentA.positionAt(layoutRangeFor(documentA.getText()).to);
    expect.soft(aAfterReplay.hostCompilerRevision, traceSummary()).toBeGreaterThan(2);
    expect.soft(aAfterReplay.webviewCompilerRevision, traceSummary()).toBe(1);
    expect.soft(aAfterReplay.physicalSpan, traceSummary()).toEqual({
      sourceRevision: aAfterReplay.webviewCompilerRevision,
      segments: [layoutRangeFor(documentA.getText())]
    });
    expect.soft(aAfterReplay.projectionBranch, traceSummary()).toBe("source");
    expect.soft(aAfterReplay.nativeRange, traceSummary()).toEqual({
      start: expectedRangeForA,
      end: expectedEndForA
    });
    expect.soft(aAfterReplay.sourceProvenance, traceSummary()).toMatchObject({
      documentUri: documentA.uri.toString(), kind: "related-output", outputKey: expect.any(String), layoutId: expect.any(String)
    });

    const retiredIncarnationId = firstA.rendererMessages
      .filter((message) => message.type === "webviewReady").at(-1);
    const currentPublication = outputPublicationFor(recreatedA);
    const currentWarning = outputDiagnostic(currentPublication);
    if (!currentPublication || !currentWarning || currentPublication.type !== "surfaceDiagnosticsPublication") {
      throw new Error("real Output Preview producer did not publish the current print warning");
    }
    const sourceWarningForA = () => {
      const entries = feedbackCollection.entries.get(documentA.uri.toString()) as Array<{
        source?: string;
        code?: string | number;
        message?: string;
        severity?: number;
        range?: { start: MockPosition; end: MockPosition };
      }> | undefined;
      const diagnostic = entries?.find((entry) => entry.source === "Output Preview" && entry.code === currentWarning.id);
      return diagnostic ? {
        source: diagnostic.source,
        code: diagnostic.code,
        message: diagnostic.message,
        severity: diagnostic.severity,
        range: diagnostic.range
      } : null;
    };
    const sourceWarningBeforeControls = sourceWarningForA();
    expect(sourceWarningBeforeControls).not.toBeNull();

    const incorrectWebviewRevision = currentWarning.physicalSpan!.sourceRevision + 1;
    await messageHandlerFor(panelA)({
      ...currentPublication,
      presentationId: currentPublication.presentationId + 24,
      diagnostics: currentPublication.diagnostics.map((diagnostic) => diagnostic.id === currentWarning.id
        ? {
            ...diagnostic,
            physicalSpan: { ...diagnostic.physicalSpan!, sourceRevision: incorrectWebviewRevision },
            sourceProvenance: { ...diagnostic.sourceProvenance!, sourceRevision: incorrectWebviewRevision }
          }
        : diagnostic)
    });
    expect.soft(routeFor(documentA), traceSummary()).toBe("virtual-fallback");
    expect.soft(surfaceFeedbackTextFor(documentA.uri.toString(), "outputPreview"), traceSummary())
      .toContain("stale or unavailable Source revision");
    await messageHandlerFor(panelA)({
      ...currentPublication,
      presentationId: currentPublication.presentationId + 25
    });
    expect.soft(routeFor(documentA), traceSummary()).toBe("source");
    const exactSourceWarning = sourceWarningForA();
    expect.soft(exactSourceWarning, traceSummary()).toEqual(sourceWarningBeforeControls);
    expect.soft(feedbackCollection.entries.has(
      surfaceFeedbackVirtualUriFor(documentA.uri.toString(), "outputPreview")
    ), traceSummary()).toBe(false);

    const currentWebviewRevision = currentWarning.physicalSpan!.sourceRevision;
    const rawCurrentHandler = rawMessageHandlerFor(panelA);
    await rawCurrentHandler({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: documentA.version,
      incarnationId: panelA.incarnationId,
      sourceRevision: currentWebviewRevision
    });
    await rawCurrentHandler({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: documentA.version,
      incarnationId: panelA.incarnationId,
      sourceRevision: currentWebviewRevision + 1
    });
    await rawCurrentHandler({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: documentA.version,
      incarnationId: panelA.incarnationId
    });
    await rawCurrentHandler({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: documentA.version - 1,
      incarnationId: panelA.incarnationId,
      sourceRevision: currentWebviewRevision + 2
    });
    await rawCurrentHandler({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: documentA.version,
      incarnationId: retiredIncarnationId && "incarnationId" in retiredIncarnationId
        ? retiredIncarnationId.incarnationId
        : "retired-output-preview",
      sourceRevision: currentWebviewRevision + 3
    });
    await messageHandlerFor(panelA)({
      ...currentPublication,
      presentationId: currentPublication.presentationId + 26
    });
    expect.soft(routeFor(documentA), traceSummary()).toBe("source");
    expect.soft(sourceWarningForA(), traceSummary()).toEqual(exactSourceWarning);

    await messageHandlerFor(panelA)({
      ...currentPublication,
      incarnationId: retiredIncarnationId && "incarnationId" in retiredIncarnationId ? retiredIncarnationId.incarnationId : "retired-output-preview",
      presentationId: currentPublication.presentationId + 27,
      diagnostics: currentPublication.diagnostics.map((diagnostic) => diagnostic.id === currentWarning.id
        ? { ...diagnostic, message: "Retired incarnation warning must not replace the current Source warning." }
        : diagnostic)
    });
    expect.soft(routeFor(documentA), traceSummary()).toBe("source");
    expect.soft(sourceWarningForA(), traceSummary()).toEqual(exactSourceWarning);
    expect.soft(feedbackCollection.entries.has(
      surfaceFeedbackVirtualUriFor(documentA.uri.toString(), "outputPreview")
    ), traceSummary()).toBe(false);
    await messageHandlerFor(panelA)({
      ...currentPublication,
      documentVersion: 2,
      presentationId: currentPublication.presentationId + 28,
      diagnostics: currentPublication.diagnostics.map((diagnostic) => diagnostic.id === currentWarning.id
        ? { ...diagnostic, message: "Obsolete document warning must not replace the current Source warning." }
        : diagnostic)
    });
    expect.soft(routeFor(documentA), traceSummary()).toBe("source");
    expect.soft(sourceWarningForA(), traceSummary()).toEqual(exactSourceWarning);
    expect.soft(feedbackCollection.entries.has(
      surfaceFeedbackVirtualUriFor(documentA.uri.toString(), "outputPreview")
    ), traceSummary()).toBe(false);
    const foreignUri = "file:///patterns/foreign/print.nui";
    await messageHandlerFor(panelA)({
      ...currentPublication,
      presentationId: currentPublication.presentationId + 22,
      diagnostics: currentPublication.diagnostics.map((diagnostic) => diagnostic.id === currentWarning.id
        ? { ...diagnostic, sourceProvenance: { ...diagnostic.sourceProvenance!, documentUri: foreignUri } }
        : diagnostic)
    });
    expect.soft(feedbackCollection.entries.has(foreignUri), traceSummary()).toBe(false);
    await messageHandlerFor(panelA)({
      ...currentPublication,
      presentationId: currentPublication.presentationId + 23
    });

    // Keep the Host session for A alive while giving B its own window and
    // Zustand producer lifetime.
    recreatedA.mounted.unmount();
    const panelB = openOutputPreviewPanelFor(editorB);
    mocks.textDocuments = [documentA, documentB];
    const mountedB = mountOutputPreviewProducerFor(panelB);
    await waitForWarning(mountedB, documentB);
    await waitFor(() => expect(routeFor(documentB)).toBe("source"));
    trace.push(transitionFor("second-same-basename-preview", documentB, panelB, mountedB));
    expect.soft(trace.at(-1)?.sourceProvenance, traceSummary()).toMatchObject({
      documentUri: documentB.uri.toString(), layoutId: expect.any(String)
    });

    mountedB.mounted.unmount();
    (panelB.dispose as unknown as () => void)();
    const remainingNativeA = feedbackCollection.entries.get(documentA.uri.toString()) as Array<{
      source?: string;
      message?: string;
      range?: { start: MockPosition; end: MockPosition };
    }> | undefined;
    const remainingVirtualA = feedbackCollection.entries.get(
      surfaceFeedbackVirtualUriFor(documentA.uri.toString(), "outputPreview")
    ) as Array<{ message?: string }> | undefined;
    trace.push({
      ...aAfterReplay,
      label: "after-closing-second-preview",
      projectionBranch: routeFor(documentA),
      nativeRange: remainingNativeA?.find(({ source }) => source === "Output Preview")?.range,
      virtualMessage: remainingVirtualA?.map(({ message }) => message)
    });
    const afterCloseA = trace.at(-1)!;
    expect.soft(afterCloseA.projectionBranch, traceSummary()).toBe("source");
    expect.soft(afterCloseA.documentUri, traceSummary()).toBe(documentA.uri.toString());
    expect.soft(afterCloseA.nativeRange, traceSummary()).toEqual({
      start: expectedRangeForA,
      end: expectedEndForA
    });
    expect.soft(surfaceFeedbackTextFor(documentA.uri.toString(), "outputPreview"), traceSummary())
      .not.toContain("stale or unavailable Source revision");

    const reopenedB = openOutputPreviewPanelFor(editorB);
    mocks.textDocuments = [documentA, documentB];
    const mountedReopenedB = mountOutputPreviewProducerFor(reopenedB);
    await waitForWarning(mountedReopenedB, documentB);
    await waitFor(() => expect(routeFor(documentB)).toBe("source"));
    trace.push(transitionFor("reopened-second-preview-control", documentB, reopenedB, mountedReopenedB));
    expect.soft(trace.at(-1)?.nativeRange, traceSummary()).toEqual({
      start: documentB.positionAt(layoutRangeFor(documentB.getText()).from),
      end: documentB.positionAt(layoutRangeFor(documentB.getText()).to)
    });
    expect.soft(recreatedA.bridgeErrors, JSON.stringify(trace, null, 2)).toEqual([]);
    expect.soft(mountedReopenedB.bridgeErrors, JSON.stringify(trace, null, 2)).toEqual([]);
  });

  it("does not duplicate an exactly represented cold fatal Source diagnostic in Output Preview", async () => {
    const source = "nui 1\npoint A = coordinate(\n";
    const document = documentFor("/patterns/unit-5/print.nui", "file:///patterns/unit-5/print.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const sourceCollection = mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD")!;
    const sourceErrors = () => (sourceCollection.entries.get(document.uri.toString()) ?? []) as Array<{
      code?: string;
      severity: number;
      message: string;
      range: { start: MockPosition; end: MockPosition };
    }>;
    expect(sourceErrors().filter(({ severity }) => severity === 0)).toHaveLength(2);
    const analysis = observationInstrumentation.languageSessions.at(-1) as {
      getSourceRevision: () => number;
      getDiagnostics: () => Array<{
        severity: "error" | "warning";
        code?: string;
        message: string;
        range: { start: MockPosition; end: MockPosition };
      }>;
      runtimeEvaluationSnapshot: () => { sourceRevision: number } | null | undefined;
    };
    expect(analysis.runtimeEvaluationSnapshot()).toBeNull();

    const panel = openOutputPreviewPanelFor(editor);
    mocks.textDocuments = [document];
    const mounted = mountOutputPreviewProducerFor(panel);
    const latestPublication = () => mounted.rendererMessages
      .filter((message): message is Extract<VscodeToExtensionMessage, { type: "surfaceDiagnosticsPublication" }> =>
        message.type === "surfaceDiagnosticsPublication" && message.surface === "outputPreview")
      .at(-1);
    await waitFor(() => expect(latestPublication()).toMatchObject({
      documentVersion: document.version,
      diagnostics: [expect.objectContaining({
        id: "output-preview-unavailable",
        physicalSpan: { sourceRevision: useCadDocumentStore.getState().currentSourceRevision, segments: [expect.any(Object)] },
        sourceProvenance: {
          documentUri: document.uri.toString(),
          sourceRevision: useCadDocumentStore.getState().currentSourceRevision,
          kind: "diagnostic",
          diagnosticIdentity: expect.any(String)
        }
      })]
    }));

    const publication = latestPublication()!;
    const failure = publication.diagnostics[0]!;
    const rangeKey = (range: { start: MockPosition; end: MockPosition }) =>
      `${range.start.line}:${range.start.character}-${range.end.line}:${range.end.character}`;
    const sourceErrorRanges = sourceErrors().filter(({ severity }) => severity === 0).map(({ range }) => rangeKey(range));
    expect.soft(sourceErrors().filter(({ severity }) => severity === 0).map(({ code }) => code))
      .toEqual(["unclosed-call", "unclosed-call"]);
    expect.soft(sourceErrorRanges).toEqual(["1:0-1:21", "1:20-1:21"]);
    expect.soft(sourceErrors().filter(({ severity }) => severity === 0).map(({ message }) => message), JSON.stringify({ sourceErrorRanges, failure }, null, 2))
      .toEqual([expect.any(String), expect.any(String)]);
    expect.soft(new Set(sourceErrorRanges).size, JSON.stringify({ sourceErrorRanges, failure }, null, 2)).toBe(2);
    expect.soft(analysis.runtimeEvaluationSnapshot(), JSON.stringify({ sourceErrorRanges, failure }, null, 2)).toBeNull();
    expect.soft(failure.physicalSpan?.segments[0], JSON.stringify({ sourceErrorRanges, failure }, null, 2)).toEqual(
      expect.objectContaining({ from: expect.any(Number), to: expect.any(Number) })
    );
    const canonicalErrorForFailure = analysis.getDiagnostics().find((diagnostic) =>
      diagnostic.severity === "error" && outputPreviewSourceDiagnosticIdentityFor(
        document.uri.toString(),
        failure.physicalSpan?.sourceRevision ?? -1,
        diagnostic
      ) === failure.sourceProvenance?.diagnosticIdentity
    );
    expect.soft(canonicalErrorForFailure, JSON.stringify({ sourceErrorRanges, failure }, null, 2)).toBeDefined();
    expect.soft(canonicalErrorForFailure?.range, JSON.stringify({ sourceErrorRanges, failure }, null, 2)).toEqual({
      start: { line: 1, character: 0 }, end: { line: 1, character: 21 }
    });
    expect.soft(failure.sourceProvenance?.documentUri, JSON.stringify({ sourceErrorRanges, failure }, null, 2))
      .toBe(document.uri.toString());

    const feedback = surfaceFeedbackCollectionFor();
    const virtualUri = surfaceFeedbackVirtualUriFor(document.uri.toString(), "outputPreview");
    const virtualBeforeRepair = feedback.entries.get(virtualUri) as Array<{ source?: string; message?: string }> | undefined;
    expect.soft(virtualBeforeRepair, JSON.stringify({ sourceErrorRanges, failure, virtualBeforeRepair }, null, 2)).toBeUndefined();
    expect.soft(surfaceFeedbackTextFor(document.uri.toString(), "outputPreview"), JSON.stringify({ sourceErrorRanges, failure, virtualBeforeRepair }, null, 2))
      .toContain("No current surface diagnostics.");
    expect.soft(feedback.entries.has("file:///patterns/unit-5/print.nui"), JSON.stringify({ sourceErrorRanges, failure }))
      .toBe(false);

    document.version = 2;
    document.setSourceText("nui 1\npoint A = coordinate(x: 0, y: 0)\n");
    emitDocumentChange(document);
    await waitFor(() => expect(sourceErrors().filter(({ severity }) => severity === 0)).toHaveLength(0));
    await waitFor(() => expect(latestPublication()).toMatchObject({ documentVersion: 2, diagnostics: [] }));
    expect(feedback.entries.has(virtualUri)).toBe(false);
    expect(surfaceFeedbackTextFor(document.uri.toString(), "outputPreview")).toContain("No current surface diagnostics.");
    await Promise.all([...mounted.pending]);

    const firstIncarnation = mounted.rendererMessages.find((message) => message.type === "webviewReady");
    mounted.mounted.unmount();
    panel.visible = false;
    emitPanelViewState(panel);
    const editedFatalSource = "nui 1\npoint B = coordinate(\n";
    document.version = 3;
    document.setSourceText(editedFatalSource);
    emitDocumentChange(document);
    panel.visible = true;
    emitPanelViewState(panel);

    const recreated = mountOutputPreviewProducerFor(panel);
    const recreatedPublication = () => recreated.rendererMessages
      .filter((message): message is Extract<VscodeToExtensionMessage, { type: "surfaceDiagnosticsPublication" }> =>
        message.type === "surfaceDiagnosticsPublication" && message.surface === "outputPreview")
      .at(-1);
    await waitFor(() => expect(recreatedPublication()).toMatchObject({
      documentVersion: 3,
      diagnostics: [expect.objectContaining({
        id: "output-preview-unavailable",
        sourceProvenance: expect.objectContaining({ kind: "diagnostic", diagnosticIdentity: expect.any(String) })
      })]
    }));
    const recreatedIncarnation = recreated.rendererMessages.find((message) => message.type === "webviewReady");
    expect(recreatedIncarnation).toBeDefined();
    expect(recreatedIncarnation && firstIncarnation && "incarnationId" in recreatedIncarnation &&
      "incarnationId" in firstIncarnation ? recreatedIncarnation.incarnationId : null)
      .not.toBe(firstIncarnation && "incarnationId" in firstIncarnation ? firstIncarnation.incarnationId : null);
    expect(analysis.runtimeEvaluationSnapshot()).toBeNull();

    const recreatedFailure = recreatedPublication()!.diagnostics[0]!;
    const webviewRevision = recreatedFailure.physicalSpan!.sourceRevision;
    expect(webviewRevision).toBe(useCadDocumentStore.getState().currentSourceRevision);
    expect(analysis.getSourceRevision()).not.toBe(webviewRevision);
    const recreatedRange = recreatedFailure.physicalSpan!.segments[0]!;
    const representedHostError = analysis.getDiagnostics().find((hostDiagnostic) =>
      hostDiagnostic.severity === "error" &&
      editor.document.offsetAt(hostDiagnostic.range.start) === recreatedRange.from &&
      editor.document.offsetAt(hostDiagnostic.range.end) === recreatedRange.to &&
      outputPreviewSourceDiagnosticIdentityMatchesFor(
        String(canonicalVscodeDocumentId(document.uri)),
        webviewRevision,
        recreatedFailure.sourceProvenance!.diagnosticIdentity!,
        hostDiagnostic
      )
    );
    expect(representedHostError).toBeDefined();
    expect(feedback.entries.has(virtualUri)).toBe(false);
    expect(feedback.entries.has(document.uri.toString())).toBe(false);
    expect(recreated.bridgeErrors).toEqual([]);
    await Promise.all([...recreated.pending]);
  });

  it("preserves identical compiler messages by exact Source range through the real Output Preview producer", async () => {
    const source = "nui 1\nconst first: number = missing\nconst second: number = missing\n";
    const document = documentFor("/patterns/duplicate-errors/print.nui", "file:///patterns/duplicate-errors/print.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const sourceCollection = mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD")!;
    const sourceErrors = (sourceCollection.entries.get(document.uri.toString()) ?? []) as Array<{
      severity: number;
      message: string;
      code?: string;
      range: { start: MockPosition; end: MockPosition };
    }>;
    const errors = sourceErrors.filter(({ severity, code }) => severity === 0 && code === "undefined-binding");
    const rangeKey = (range: { start: MockPosition; end: MockPosition }) =>
      `${range.start.line}:${range.start.character}-${range.end.line}:${range.end.character}`;
    expect(errors).toHaveLength(2);
    expect(new Set(errors.map(({ message }) => message)).size).toBe(1);
    expect(new Set(errors.map(({ range }) => rangeKey(range))).size).toBe(2);

    const analysis = observationInstrumentation.languageSessions.at(-1) as {
      getSourceRevision: () => number;
      getDiagnostics: () => Array<{
        severity: "error" | "warning";
        code?: string;
        message: string;
        range: { start: MockPosition; end: MockPosition };
      }>;
    };
    const panel = openOutputPreviewPanelFor(editor);
    mocks.textDocuments = [document];
    const mounted = mountOutputPreviewProducerFor(panel);
    const latestPublication = () => mounted.rendererMessages
      .filter((message): message is Extract<VscodeToExtensionMessage, { type: "surfaceDiagnosticsPublication" }> =>
        message.type === "surfaceDiagnosticsPublication" && message.surface === "outputPreview")
      .at(-1);
    await waitFor(() => expect(latestPublication()).toMatchObject({
      documentVersion: document.version,
      diagnostics: [expect.objectContaining({
        id: "output-preview-unavailable",
        sourceProvenance: {
          documentUri: document.uri.toString(),
          sourceRevision: analysis.getSourceRevision(),
          kind: "diagnostic",
          diagnosticIdentity: expect.any(String)
        }
      })]
    }));
    const failure = latestPublication()!.diagnostics[0]!;
    const failureRange = failure.physicalSpan?.segments[0];
    const sourceSpans = errors.map(({ range }) => ({
      from: document.offsetAt(range.start),
      to: document.offsetAt(range.end)
    }));
    const representedError = analysis.getDiagnostics().find((diagnostic) =>
      diagnostic.severity === "error" && outputPreviewSourceDiagnosticIdentityFor(
        document.uri.toString(),
        analysis.getSourceRevision(),
        diagnostic
      ) === failure.sourceProvenance?.diagnosticIdentity
    );
    expect(representedError).toBeDefined();
    expect(sourceSpans).toContainEqual(failureRange);
    expect(new Set(errors.map(({ message }) => message)).size).toBe(1);
    expect(new Set(errors.map(({ range }) => rangeKey(range))).size).toBe(2);
    expect(surfaceFeedbackCollectionFor().entries.has(document.uri.toString())).toBe(false);
    expect(surfaceFeedbackCollectionFor().entries.has(
      surfaceFeedbackVirtualUriFor(document.uri.toString(), "outputPreview")
    )).toBe(false);
    expect(mounted.bridgeErrors).toEqual([]);
  });

  it("forwards the Host-selected current root graph diagnostic through Output Preview with exact Source provenance", async () => {
    const source = ["nui 1", 'import "./missing.nui" as missing'].join("\n");
    const document = documentFor(
      "/tmp/output-preview-current-graph-error.nui",
      "file:///tmp/output-preview-current-graph-error.nui",
      source
    );
    document.languageId = "nui";
    const editor = editorFor(document);
    const graphHost = createVscodeModuleMultiDocumentHost();
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn((candidate: TestDocument) =>
        graphHost.diagnosticsStateFor(candidate as unknown as import("vscode").TextDocument)),
      onDiagnosticsChanged: vi.fn()
    };
    setup(false, editor, [document], undefined, () => graphHost.start());

    let state: VscodeMultiDocumentDiagnosticsState | undefined;
    await vi.waitFor(() => {
      state = graphHost.diagnosticsStateFor(document as unknown as import("vscode").TextDocument);
      expect(state.status).toBe("current");
      if (state.status === "current") expect(state.documentVersion).toBe(document.version);
    });
    if (state?.status !== "current" || state.owner !== "multi-document") {
      throw new Error("missing current Host graph diagnostics state");
    }
    for (const listener of mocks.multiDocumentDiagnosticsListeners) listener(document.uri.toString());
    const selectedDiagnostic = state.snapshot.diagnostics.find((diagnostic) =>
      diagnostic.severity === "error" && diagnostic.location.source.kind === "root-current" &&
      diagnostic.location.source.documentId === document.uri.toString()
    );
    if (!selectedDiagnostic || selectedDiagnostic.location.source.kind !== "root-current") {
      throw new Error("missing selected current root graph error");
    }
    const sourceCollection = mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD")!;
    await vi.waitFor(() => expect(sourceCollection.entries.get(document.uri.toString())).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: selectedDiagnostic.code, severity: 0 })])
    ));

    const panel = openOutputPreviewPanelFor(editor);
    const rendererMessages: VscodeToExtensionMessage[] = [];
    const bridgeErrors: unknown[] = [];
    const pending = new Set<Promise<void>>();
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      const data = JSON.parse(JSON.stringify(message));
      queueMicrotask(() => act(() => window.dispatchEvent(new MessageEvent("message", { data }))));
      return Promise.resolve(true);
    });
    const api: VscodeWebviewApi = {
      postMessage: (message) => {
        rendererMessages.push(message);
        const request = messageHandlerFor(panel)(message).catch((error) => { bridgeErrors.push(error); });
        pending.add(request);
        void request.then(() => pending.delete(request));
      }
    };
    useCadDocumentStore.setState(initialCadDocumentState());
    render(createElement(OutputPreviewApp, { api }));

    const hostGraphMessage = () => panel.webview.postMessage.mock.calls
      .map(([message]) => message as ExtensionToVscodeMessage)
      .filter((message): message is Extract<ExtensionToVscodeMessage, { type: "multiDocumentGraphPublication" }> =>
        message.type === "multiDocumentGraphPublication" && message.status === "current" &&
        message.documentVersion === document.version && message.graph.rootDocumentId === document.uri.toString()
      )
      .at(-1);
    await waitFor(() => {
      expect(hostGraphMessage()?.outputPreview?.error).toBe(selectedDiagnostic.message);
      expect(hostGraphMessage()?.graph.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({
          code: selectedDiagnostic.code,
          message: selectedDiagnostic.message,
          location: expect.objectContaining({
            source: expect.objectContaining({
              kind: "root-current",
              documentId: document.uri.toString(),
              sourceRevision: selectedDiagnostic.location.source.sourceRevision
            }),
            range: selectedDiagnostic.location.range
          })
        })
      ]));
    });
    expect(hostGraphMessage()?.outputPreview?.errorSourceProvenance).toMatchObject({
      documentUri: document.uri.toString(),
      sourceRevision: selectedDiagnostic.location.source.sourceRevision,
      range: selectedDiagnostic.location.range,
      diagnosticIdentity: outputPreviewSourceDiagnosticIdentityFor(
        document.uri.toString(),
        selectedDiagnostic.location.source.sourceRevision,
        selectedDiagnostic
      ),
      severity: "error",
      graphAuthority: {
        hostDocumentUri: document.uri.toString(),
        documentVersion: document.version,
        rootSourceRevision: selectedDiagnostic.location.source.sourceRevision
      }
    });

    const outputFailure = () => rendererMessages
      .filter((message): message is Extract<VscodeToExtensionMessage, { type: "surfaceDiagnosticsPublication" }> =>
        message.type === "surfaceDiagnosticsPublication" && message.surface === "outputPreview"
      )
      .flatMap((message) => message.diagnostics)
      .find((diagnostic) => diagnostic.id === "output-preview-unavailable");
    await waitFor(() => expect(outputFailure()?.sourceProvenance).toMatchObject({
      documentUri: document.uri.toString(),
      sourceRevision: selectedDiagnostic.location.source.sourceRevision,
      kind: "diagnostic",
      diagnosticIdentity: outputPreviewSourceDiagnosticIdentityFor(
        document.uri.toString(),
        selectedDiagnostic.location.source.sourceRevision,
        selectedDiagnostic
      )
    }));
    expect(outputFailure()?.physicalSpan?.segments).toEqual([selectedDiagnostic.location.range]);
    expect(surfaceFeedbackCollectionFor().entries.has(document.uri.toString())).toBe(false);
    expect(surfaceFeedbackCollectionFor().entries.has(
      surfaceFeedbackVirtualUriFor(document.uri.toString(), "outputPreview")
    )).toBe(false);
    expect(sourceCollection.entries.get(document.uri.toString())).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: selectedDiagnostic.code, severity: 0 })])
    );
    expect(sourceCollection.entries.get(document.uri.toString())?.filter((diagnostic) =>
      diagnostic.severity === 0
    )).toHaveLength(1);
    expect(bridgeErrors).toEqual([]);
    await Promise.all([...pending]);
  });

  it("preserves Host-selected root compiler provenance when a valid imported graph has no graph diagnostic", async () => {
    const directory = await mkdtemp(join(tmpdir(), "output-preview-root-compiler-error-"));
    try {
      await writeFile(join(directory, "dependency.nui"), [
        "nui 1",
        "export module Helper() {",
        "  export line Base = segment(start: (0, 0), end: (10, 0))",
        "}"
      ].join("\n"));
      const source = [
        "nui 1",
        'import "./dependency.nui" as dependency',
        "const width: number = missing"
      ].join("\n");
      const fileName = join(realpathSync(directory), "root.nui");
      const document = documentFor(fileName, `file://${fileName}`, source);
      document.languageId = "nui";
      const editor = editorFor(document);
      const graphHost = createVscodeModuleMultiDocumentHost();
      mocks.multiDocumentHost = {
        diagnosticsStateFor: vi.fn((candidate: TestDocument) =>
          graphHost.diagnosticsStateFor(candidate as unknown as import("vscode").TextDocument)),
        isSavedGraphSnapshotCurrent: vi.fn((candidate: TestDocument, snapshot: unknown) =>
          graphHost.isSavedGraphSnapshotCurrent(
            candidate as unknown as import("vscode").TextDocument,
            snapshot as import("./multiDocumentHost").VscodeMultiDocumentDiagnosticSnapshot
          )),
        onDiagnosticsChanged: vi.fn()
      };
      setup(false, editor, [document], undefined, () => graphHost.start());

      let state: VscodeMultiDocumentDiagnosticsState | undefined;
      await vi.waitFor(() => {
        state = graphHost.diagnosticsStateFor(document as unknown as import("vscode").TextDocument);
        expect(state.status).toBe("current");
        if (state.status === "current") expect(state.documentVersion).toBe(document.version);
      });
      if (state?.status !== "current" || state.owner !== "multi-document") {
        throw new Error("missing current Host graph diagnostics state");
      }
      expect(state.snapshot.graph.diagnostics).toEqual([]);
      const selectedDiagnostic = state.snapshot.diagnostics.find((diagnostic) =>
        diagnostic.severity === "error" && diagnostic.location.source.kind === "root-current" &&
        diagnostic.location.source.documentId === document.uri.toString()
      );
      if (!selectedDiagnostic || selectedDiagnostic.location.source.kind !== "root-current") {
        throw new Error("missing current root compiler error in the Host diagnostic snapshot");
      }
      expect(selectedDiagnostic.code ?? selectedDiagnostic.presentation).toBeDefined();
      for (const listener of mocks.multiDocumentDiagnosticsListeners) listener(document.uri.toString());

      const sourceCollection = mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD")!;
      await vi.waitFor(() => expect(sourceCollection.entries.get(document.uri.toString())).toEqual(
        expect.arrayContaining([expect.objectContaining({ code: selectedDiagnostic.code, severity: 0 })])
      ));
      const sourceErrors = (sourceCollection.entries.get(document.uri.toString()) ?? []) as Array<{
        code?: string;
        message: string;
        severity: number;
        range: { start: MockPosition; end: MockPosition };
      }>;
      const nativeSourceError = sourceErrors.find((diagnostic) =>
        diagnostic.severity === 0 && diagnostic.code === selectedDiagnostic.code
      );
      expect(nativeSourceError).toMatchObject({
        range: {
          start: document.positionAt(selectedDiagnostic.location.range.from),
          end: document.positionAt(selectedDiagnostic.location.range.to)
        }
      });
      expect(sourceErrors.filter((diagnostic) => diagnostic.severity === 0)).toHaveLength(1);

      const panel = openOutputPreviewPanelFor(editor);
      const rendererMessages: VscodeToExtensionMessage[] = [];
      const bridgeErrors: unknown[] = [];
      const pending = new Set<Promise<void>>();
      panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
        const data = JSON.parse(JSON.stringify(message));
        queueMicrotask(() => act(() => window.dispatchEvent(new MessageEvent("message", { data }))));
        return Promise.resolve(true);
      });
      const api: VscodeWebviewApi = {
        postMessage: (message) => {
          rendererMessages.push(message);
          const request = messageHandlerFor(panel)(message).catch((error) => { bridgeErrors.push(error); });
          pending.add(request);
          void request.then(() => pending.delete(request));
        }
      };
      useCadDocumentStore.setState(initialCadDocumentState());
      render(createElement(OutputPreviewApp, { api }));

      const hostGraphMessage = () => panel.webview.postMessage.mock.calls
        .map(([message]) => message as ExtensionToVscodeMessage)
        .filter((message): message is Extract<ExtensionToVscodeMessage, { type: "multiDocumentGraphPublication" }> =>
          message.type === "multiDocumentGraphPublication" && message.status === "current" &&
          message.documentVersion === document.version && message.graph.rootDocumentId === document.uri.toString()
        )
        .at(-1);
      await waitFor(() => expect(hostGraphMessage()).toBeDefined());
      await waitFor(() => {
        expect(hostGraphMessage()?.outputPreview?.error).toBe(selectedDiagnostic.message);
        expect(hostGraphMessage()?.graph.diagnostics).toEqual([]);
      });
      expect(hostGraphMessage()?.outputPreview?.errorSourceProvenance).toMatchObject({
        documentUri: document.uri.toString(),
        sourceRevision: selectedDiagnostic.location.source.sourceRevision,
        range: selectedDiagnostic.location.range,
        diagnostic: {
          message: selectedDiagnostic.message,
          ...(selectedDiagnostic.code === undefined ? {} : { code: selectedDiagnostic.code }),
          ...(selectedDiagnostic.presentation === undefined ? {} : { presentation: selectedDiagnostic.presentation })
        },
        diagnosticIdentity: outputPreviewSourceDiagnosticIdentityFor(
          document.uri.toString(),
          selectedDiagnostic.location.source.sourceRevision,
          selectedDiagnostic
        ),
        severity: "error",
        graphAuthority: {
          hostDocumentUri: document.uri.toString(),
          documentVersion: document.version,
          graphRevision: hostGraphMessage()?.graph.revision,
          rootSourceRevision: selectedDiagnostic.location.source.sourceRevision
        }
      });

      const outputFailure = () => rendererMessages
        .filter((message): message is Extract<VscodeToExtensionMessage, { type: "surfaceDiagnosticsPublication" }> =>
          message.type === "surfaceDiagnosticsPublication" && message.surface === "outputPreview"
        )
        .flatMap((message) => message.diagnostics)
        .find((diagnostic) => diagnostic.id === "output-preview-unavailable");
      await waitFor(() => expect(outputFailure()?.sourceProvenance).toMatchObject({
        documentUri: document.uri.toString(),
        sourceRevision: selectedDiagnostic.location.source.sourceRevision,
        kind: "diagnostic",
        diagnosticIdentity: outputPreviewSourceDiagnosticIdentityFor(
          document.uri.toString(),
          selectedDiagnostic.location.source.sourceRevision,
          selectedDiagnostic
        )
      }));
      expect(outputFailure()?.physicalSpan?.segments).toEqual([selectedDiagnostic.location.range]);
      expect(surfaceFeedbackCollectionFor().entries.has(document.uri.toString())).toBe(false);
      expect(surfaceFeedbackCollectionFor().entries.has(
        surfaceFeedbackVirtualUriFor(document.uri.toString(), "outputPreview")
      )).toBe(false);
      expect(sourceErrors.filter((diagnostic) => diagnostic.severity === 0)).toHaveLength(1);
      expect(bridgeErrors).toEqual([]);
      await Promise.all([...pending]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("restarts Output Preview presentation sequence only after confirming a recreated incarnation", async () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const editor = editorFor(documentFor("/tmp/output-incarnation.nui", "file:///tmp/output-incarnation.nui", source));
    setup(false, editor, [editor.document]);
    const panel = openOutputPreviewPanelFor(editor);
    const handle = messageHandlerFor(panel);
    await handle({ type: "webviewReady" });
    const firstIncarnation = panel.incarnationId!;
    await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: editor.document.version });
    const warning = {
      type: "surfaceDiagnosticsPublication",
      surface: "outputPreview",
      documentVersion: editor.document.version,
      presentationId: 19,
      diagnostics: [{ id: "bounds", severity: "warning", message: "Output warning survives recreation" }]
    };
    await handle(warning);
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("Output warning survives recreation");

    await handle({ type: "webviewReady", incarnationId: "output-preview-new-incarnation" });
    await handle({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: editor.document.version,
      incarnationId: "output-preview-new-incarnation"
    });
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("Output warning survives recreation");

    await handle({ type: "webviewReady", incarnationId: firstIncarnation });
    await handle({
      ...warning,
      incarnationId: firstIncarnation,
      presentationId: 20,
      diagnostics: []
    });
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("Output warning survives recreation");

    await handle({
      ...warning,
      incarnationId: "output-preview-new-incarnation",
      presentationId: 1,
      diagnostics: []
    });
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).toContain("No current surface diagnostics.");
  });

  it("replays current Output Preview graph authority across hidden edits and rejects retired feedback", async () => {
    const source = issue1654CaseCSource;
    const document = documentFor("/tmp/output-hidden-authority-lifecycle.nui", "file:///tmp/output-hidden-authority-lifecycle.nui", source);
    const editor = editorFor(document);
    const uri = document.uri.toString();
    const firstSemantic = await issue1654GraphSnapshotFor(document, source, 1, 61);
    const snapshotFor = (semantic: Awaited<ReturnType<typeof issue1654GraphSnapshotFor>>) => ({
      documentVersion: semantic.documentVersion,
      rootGeneration: semantic.documentVersion,
      graphRevision: semantic.graphRevision,
      graph: semantic.compiled.moduleRuntimeContext!.graph,
      compiled: semantic.compiled,
      diagnostics: []
    });
    let currentSemantic = firstSemantic;
    let diagnosticsState: VscodeMultiDocumentDiagnosticsState = {
      status: "current",
      owner: "multi-document",
      documentVersion: firstSemantic.documentVersion,
      rootGeneration: firstSemantic.documentVersion,
      snapshot: snapshotFor(firstSemantic)
    };
    const setCurrentSemantic = (semantic: Awaited<ReturnType<typeof issue1654GraphSnapshotFor>>): void => {
      currentSemantic = semantic;
      diagnosticsState = {
        status: "current",
        owner: "multi-document",
        documentVersion: semantic.documentVersion,
        rootGeneration: semantic.documentVersion,
        snapshot: snapshotFor(semantic)
      };
    };
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => diagnosticsState),
      isSavedGraphSnapshotCurrent: vi.fn(async (_document, snapshot) =>
        diagnosticsState.status === "current" && diagnosticsState.snapshot === snapshot),
      languageSemanticSnapshotFor: vi.fn(async () => currentSemantic),
      onDiagnosticsChanged: vi.fn()
    };
    setup(false, editor, [document]);
    const panel = openOutputPreviewPanelFor(editor);
    const raw = rawMessageHandlerFor(panel);
    const panelMessages = () => panel.webview.postMessage.mock.calls
      .map(([message]) => message as ExtensionToVscodeMessage);
    const latestChallenge = () => panelMessages().filter((message) =>
      message.type === "surfaceFeedbackIncarnationChallenge"
    ).at(-1);
    const graphAuthorityFor = (semantic: Awaited<ReturnType<typeof issue1654GraphSnapshotFor>>) => ({
      hostDocumentUri: uri,
      documentVersion: semantic.documentVersion,
      graphRevision: semantic.graphRevision,
      rootSourceRevision: semantic.sourceRevision
    });
    const publishCurrentGraph = async (semantic: Awaited<ReturnType<typeof issue1654GraphSnapshotFor>>): Promise<void> => {
      setCurrentSemantic(semantic);
      const graph = semantic.compiled.moduleRuntimeContext!.graph;
      const canvasRuntime = projectVscodeMultiDocumentCanvasRuntime({
        graph,
        compiled: semantic.compiled,
        graphRevision: semantic.graphRevision
      });
      if (!canvasRuntime?.preparedRustEvaluation.rustEligible) {
        throw new Error("expected a Rust-eligible current graph for Output Preview");
      }
      publishVscodeMultiDocumentGraphPublication(uri, {
        type: "multiDocumentGraphPublication",
        status: "current",
        documentVersion: semantic.documentVersion,
        hostDocumentUri: uri,
        graph: vscodeMultiDocumentGraphSnapshot(graph, semantic.graphRevision),
        canvasRuntime
      });
      await waitFor(() => expect(panelMessages()).toContainEqual(expect.objectContaining({
        type: "multiDocumentGraphPublication",
        status: "current",
        documentVersion: semantic.documentVersion,
        graph: expect.objectContaining({ revision: semantic.graphRevision })
      })));
    };
    const confirmLatestChallenge = async (incarnationId: string): Promise<string> => {
      const challenge = latestChallenge();
      if (!challenge || challenge.type !== "surfaceFeedbackIncarnationChallenge") {
        throw new Error("expected Host Output Preview incarnation challenge");
      }
      await raw({
        type: "surfaceFeedbackIncarnationAcknowledgement",
        challengeId: challenge.challengeId,
        incarnationId
      });
      return challenge.challengeId;
    };
    const publishFeedback = async (
      semantic: Awaited<ReturnType<typeof issue1654GraphSnapshotFor>>,
      incarnationId: string,
      presentationId: number,
      diagnostics: Array<{ id: string; severity: "warning"; message: string }>
    ): Promise<void> => {
      await raw({
        type: "surfaceDiagnosticsPublication",
        surface: "outputPreview",
        incarnationId,
        documentVersion: semantic.documentVersion,
        presentationId,
        graphAuthority: graphAuthorityFor(semantic),
        diagnostics
      });
    };

    const initialIncarnation = "output-preview-before-hidden-edits";
    await raw({ type: "webviewReady", incarnationId: initialIncarnation });
    await confirmLatestChallenge(initialIncarnation);
    await raw({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1, incarnationId: initialIncarnation });
    await publishCurrentGraph(firstSemantic);
    await publishFeedback(firstSemantic, initialIncarnation, 1, [
      { id: "bounds", severity: "warning", message: "Output warning before hidden edit" }
    ]);
    expect(surfaceFeedbackTextFor(uri)).toContain("Output warning before hidden edit");

    panel.visible = false;
    emitPanelViewState(panel);
    const source2 = `${source}\n// hidden Source edit 2`;
    document.version = 2;
    document.setSourceText(source2);
    emitDocumentChange(document);
    const semantic2 = await issue1654GraphSnapshotFor(document, source2, 2, 62);
    await publishCurrentGraph(semantic2);
    expect(surfaceFeedbackTextFor(uri)).toContain("Output warning before hidden edit");

    panel.visible = true;
    emitPanelViewState(panel);
    await confirmLatestChallenge(initialIncarnation);
    await raw({ type: "webviewAuthoritativeDocumentReady", documentVersion: 2, incarnationId: initialIncarnation });
    expect(panelMessages()).toContainEqual(expect.objectContaining({ type: "replaceTextDocument", documentVersion: 2 }));
    await publishFeedback(semantic2, initialIncarnation, 2, []);
    expect(surfaceFeedbackTextFor(uri)).toContain("No current surface diagnostics.");

    panel.visible = false;
    emitPanelViewState(panel);
    const source3 = `${source2}\n// hidden Source edit 3`;
    document.version = 3;
    document.setSourceText(source3);
    emitDocumentChange(document);
    const semantic3 = await issue1654GraphSnapshotFor(document, source3, 3, 63);
    await publishCurrentGraph(semantic3);
    panel.visible = true;
    emitPanelViewState(panel);
    await confirmLatestChallenge(initialIncarnation);
    await raw({ type: "webviewAuthoritativeDocumentReady", documentVersion: 3, incarnationId: initialIncarnation });
    await publishFeedback(semantic3, initialIncarnation, 3, [
      { id: "bounds", severity: "warning", message: "Output warning after hidden clear" }
    ]);
    expect(surfaceFeedbackTextFor(uri)).toContain("Output warning after hidden clear");

    const replacementIncarnation = "output-preview-after-hidden-edits";
    await raw({ type: "webviewReady", incarnationId: replacementIncarnation });
    await confirmLatestChallenge(replacementIncarnation);
    await raw({ type: "webviewAuthoritativeDocumentReady", documentVersion: 3, incarnationId: replacementIncarnation });
    const postsBeforeRetiredPublication = panel.webview.postMessage.mock.calls.length;
    await publishFeedback(semantic3, initialIncarnation, 99, []);
    expect(panel.webview.postMessage.mock.calls).toHaveLength(postsBeforeRetiredPublication);
    expect(diagnosticsState.status).toBe("current");
    expect(diagnosticsState.status === "current" && diagnosticsState.snapshot.graphRevision).toBe(63);
    expect(document.version).toBe(3);
    expect(surfaceFeedbackTextFor(uri)).toContain("Output warning after hidden clear");
  });

  it("does not copy a current Source diagnostic into Canvas status feedback", async () => {
    const source = "nui 1\nconst x: number = 1\n";
    const editor = editorFor(documentFor("/tmp/surface-source-dedup.nui", "file:///tmp/surface-source-dedup.nui", source));
    setup(false, editor, [editor.document]);
    const panel = openPanelFor(editor);
    const handle = messageHandlerFor(panel);
    await handle({ type: "webviewReady" });
    await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: editor.document.version });
    const statusItem = canvasUpdateStatusItemFor();
    const runtimeDiagnostic = {
      ...runtimeDiagnosticFor("shared-surface-runtime"),
      elementId: "runtime-owner",
      message: "shared current Source runtime diagnostic"
    };
    await handle({
      type: "runtimeDiagnosticsPublication",
      documentVersion: editor.document.version,
      diagnostics: [runtimeDiagnostic]
    });

    await handle({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: editor.document.version,
      presentationId: 1,
      diagnostics: [{
        id: "evaluation:runtime-owner",
        elementId: "runtime-owner",
        severity: runtimeDiagnostic.severity,
        message: runtimeDiagnostic.message
      }]
    });

    expect(statusItem.text).toContain("$(sync~spin)");
    expect(surfaceFeedbackTextFor(editor.document.uri.toString())).not.toContain(runtimeDiagnostic.message);
    expect(surfaceFeedbackCollectionFor().entries.get(surfaceFeedbackVirtualUriFor(editor.document.uri.toString())))
      .toEqual(expect.arrayContaining([expect.objectContaining({
        code: "canvas-update-progress",
        source: "Canvas",
        severity: 2
      })]));
    expect(mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD")!.set).toHaveBeenCalledWith(
      editor.document.uri,
      expect.arrayContaining([expect.objectContaining({ message: runtimeDiagnostic.message })])
    );
  });

  it("uses the Extension Host locale for Canvas and Output Preview HTML and ready publication", async () => {
    mocks.displayLanguage = "ja-JP";
    setup();

    const outputPanel = openOutputPreviewPanelFor();
    expect(outputPanel.webview.html).toContain('<html lang="ja" data-nuinui-surface="outputPreview">');
    await messageHandlerFor(outputPanel)({ type: "webviewReady" });
    expect(outputPanel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "webviewPresentation",
      presentation: expect.objectContaining({
        locale: "ja",
        strings: expect.objectContaining({ "output.noOutputs": "印刷またはSVGの出力がありません" })
      })
    }));

    const canvasPanel = openPanelFor();
    expect(canvasPanel.webview.html).toContain('<html lang="ja" data-nuinui-surface="canvas">');
    await messageHandlerFor(canvasPanel)({ type: "webviewReady" });
    expect(canvasPanel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "webviewPresentation",
      presentation: expect.objectContaining({ locale: "ja" })
    }));
  });

  it("reveals the existing Output Preview instead of creating a second panel", () => {
    setup();
    const panel = openOutputPreviewPanelFor();

    mocks.activeTabInput = new mocks.TabInputText(mocks.activeTextEditor!.document.uri);
    commandHandlerFor("nuinuiCAD.openOutputPreview")?.();

    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(1);
    expect(panel.reveal).toHaveBeenCalledWith(2);
  });

  it("enables Source Reveal in Output Preview for an exact current imported Module root", async () => {
    const source = [
      "nui 1",
      'import "./probe.nui" as probe',
      "group G {",
      "  instance N = probe::Probe(x: 20)",
      "  line edge = segment(start: (0, 0), end: (20, 0))",
      "}",
      "layout L {",
      "  place G(at: (0, 0))",
      "}",
      "svg Probe(layout: L, layers: [default], margin: 1)"
    ].join("\n");
    const document = documentFor("/tmp/import-output-reveal.nui", "file:///tmp/import-output-reveal.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    const position = source.indexOf("group G") + "group ".length;
    const cursor = document.positionAt(position);
    editor.selection = { anchor: cursor, active: cursor, start: cursor, end: cursor };
    editor.selections = [editor.selection];
    const semantic = await issue1654GraphSnapshotFor(document);
    const target = queryDslOutputPreviewRevealSourceTarget({
      source: { normalizedSource: source, sourceRevision: semantic.sourceRevision },
      compiled: semantic.compiled,
      position
    });
    if (target.status !== "resolved") throw new Error(`missing exact Host Reveal target: ${target.reason}`);
    expect(isDslOutputPreviewRevealSourceTargetStructurallyAvailable({
      target: target.target, compiled: semantic.compiled
    })).toBe(true);
    const graph = semantic.compiled.moduleRuntimeContext!.graph;
    const snapshot = {
      documentVersion: document.version, rootGeneration: 1, graphRevision: semantic.graphRevision,
      graph, compiled: semantic.compiled, diagnostics: []
    };
    const current = {
      status: "current", owner: "multi-document", documentVersion: document.version, rootGeneration: 1, snapshot
    } as const;
    let diagnosticsState: VscodeMultiDocumentDiagnosticsState = current;
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => diagnosticsState),
      languageSemanticSnapshotFor: vi.fn(async () => semantic),
      onDiagnosticsChanged: vi.fn()
    };
    setup(false, editor, [document]);
    await vi.waitFor(() => {
      expect(latestContextValueFor("nuinuiCAD.revealInOutputPreviewSourceTarget")).toBe(true);
    });
    diagnosticsState = { status: "building", documentVersion: document.version, rootGeneration: 2 };
    for (const listener of mocks.multiDocumentDiagnosticsListeners) listener(document.uri.toString());
    await vi.waitFor(() => {
      expect(latestContextValueFor("nuinuiCAD.revealInOutputPreviewSourceTarget")).toBe(false);
    });
    commandHandlerFor("nuinuiCAD.revealInOutputPreview")?.();
    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();

    diagnosticsState = {
      ...current, rootGeneration: 2,
      snapshot: { ...snapshot, rootGeneration: 2, graphRevision: semantic.graphRevision + 1 }
    };
    for (const listener of mocks.multiDocumentDiagnosticsListeners) listener(document.uri.toString());
    await vi.waitFor(() => {
      expect(latestContextValueFor("nuinuiCAD.revealInOutputPreviewSourceTarget")).toBe(true);
    });
  });

  it("runs imported Output Preview through the registered panel, retained graph and actual Rust evaluator", async () => {
    const dependency = [
      "nui 1",
      "export module DartCenter() {",
      "  export line center = segment(start: (3, 7), end: (13, 7))",
      "}"
    ].join("\n");
    const noOutputs = [
      "nui 1", 'import "./probe.nui" as probe',
      "group G {",
      "  instance dart_center = probe::DartCenter()",
      "  line copied = mirrorCopy(axis1: (0, 0), axis2: (20, 0), baseLines: [dart_center::center])",
      "}"
    ].join("\n");
    const populated = `${noOutputs}\nlayout L {\n  place G(at: (0, 0))\n}\nsvg Probe(layout: L, layers: [default], margin: 1)`;
    const document = documentFor("/tmp/import-output-roundtrip.nui", "file:///tmp/import-output-roundtrip.nui", noOutputs);
    document.languageId = "nui";
    const editor = editorFor(document);
    const uri = document.uri.toString();
    let diagnosticState: VscodeMultiDocumentDiagnosticsState = { status: "building", documentVersion: 1, rootGeneration: 1 };
    const publish = (publication: VscodeMultiDocumentGraphPublication) => {
      for (const listener of mocks.multiDocumentDiagnosticsListeners) listener(uri);
      publishVscodeMultiDocumentGraphPublication(uri, publication);
    };
    const publishCurrent = async (revision: number, saved = dependency) => {
      const semantic = await issue1654GraphSnapshotFor(document, document.getText(), document.version, revision, saved);
      const { compiled } = semantic;
      const graph = compiled.moduleRuntimeContext!.graph;
      const canvasRuntime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision: revision });
      expect(canvasRuntime?.preparedRustEvaluation.rustEligible).toBe(true);
      diagnosticState = {
        status: "current", owner: "multi-document", rootGeneration: revision, documentVersion: semantic.documentVersion,
        snapshot: {
          documentVersion: semantic.documentVersion, rootGeneration: revision, graphRevision: revision,
          graph, compiled, diagnostics: []
        }
      };
      publish({
        type: "multiDocumentGraphPublication", status: "current", documentVersion: semantic.documentVersion,
        hostDocumentUri: uri, graph: vscodeMultiDocumentGraphSnapshot(graph, revision), canvasRuntime
      });
      return canvasRuntime!;
    };
    const messagesFor = (panel: TestPanel) => panel.webview.postMessage.mock.calls
      .map(([message]) => message as ExtensionToVscodeMessage);
    const planResultsFor = (panel: TestPanel) => messagesFor(panel)
      .filter(message => message.type === "outputPreviewPlanResult" && "plan" in message);
    const currentGraphSnapshot = () => {
      if (diagnosticState.status !== "current" || diagnosticState.owner !== "multi-document") {
        throw new Error("expected a current imported graph");
      }
      return diagnosticState.snapshot;
    };
    const bridgeErrors: unknown[] = [];
    const rendererMessages: VscodeToExtensionMessage[] = [];
    let holdExportProposal = false;
    let heldExportProposal: (() => Promise<void>) | undefined;
    const mount = (panel: TestPanel) => {
      panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
        const data = JSON.parse(JSON.stringify(message));
        queueMicrotask(() => act(() => { window.dispatchEvent(new MessageEvent("message", { data })); }));
        return Promise.resolve(true);
      });
      const api: VscodeWebviewApi = {
        postMessage: (message) => {
          rendererMessages.push(message);
          const deliver = () => messageHandlerFor(panel)(message);
          if (holdExportProposal && message.type === "outputPreviewExportAvailability" && message.format === "svg") {
            heldExportProposal = deliver;
          } else {
            void deliver().catch(error => bridgeErrors.push(error));
          }
        }
      };
      return render(createElement(OutputPreviewApp, { api }));
    };
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    mocks.evaluateRust = rust.evaluateInput;
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => diagnosticState),
      isSavedGraphSnapshotCurrent: vi.fn(async (_document, snapshot) =>
        diagnosticState.status === "current" && diagnosticState.owner === "multi-document" && diagnosticState.snapshot === snapshot),
      onDiagnosticsChanged: vi.fn()
    };
    try {
      await publishCurrent(1);
      setup(false, editor, [document]);
      const panel = openOutputPreviewPanelFor(editor);
      const mounted = mount(panel);
      expect(await screen.findByText("No print or SVG outputs")).toBeInTheDocument();
      const hydrated = messagesFor(panel);
      expect(hydrated.findIndex(message => message.type === "replaceTextDocument")).toBeLessThan(
        hydrated.findIndex(message => message.type === "multiDocumentGraphPublication" && !!message.outputPreview?.sourceEditing)
      );
      expect(screen.getByText("Add a print or svg declaration in the Source Editor.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /insert template/i })).toBeNull();

      document.version = 2;
      document.setSourceText(populated);
      emitDocumentChange(document);
      const first = await publishCurrent(3);
      expect(await screen.findByLabelText(/^output preview$/i)).toBeInTheDocument();
      expect(mocks.rustProcesses[0]?.request).toHaveBeenCalledWith(first.preparedRustEvaluation.input);
      expect(planResultsFor(panel).at(-1)).toMatchObject({
        graphAuthority: { graphRevision: 3, documentVersion: 2 },
        plan: { drawables: expect.arrayContaining([
          expect.objectContaining({ kind: "line", start: { x: 3, y: 7 }, end: { x: 13, y: 7 } }),
          expect.objectContaining({ kind: "joinedPath", segments: [{ kind: "line", start: { x: 3, y: -7 }, end: { x: 13, y: -7 } }] })
        ]), rustPayload: { drawables: expect.arrayContaining([
          expect.objectContaining({ kind: "line", start: { x: 3, y: 7 }, end: { x: 13, y: 7 } }),
          expect.objectContaining({ kind: "joinedPath", segments: [{ kind: "line", start: { x: 3, y: -7 }, end: { x: 13, y: -7 } }] })
        ]) } }
      });

      const exportAvailabilityMessages = () => rendererMessages.filter((message) =>
        message.type === "outputPreviewExportAvailability"
      );
      await waitFor(() => expect(exportAvailabilityMessages().at(-1)).toMatchObject({
        type: "outputPreviewExportAvailability",
        format: "svg",
        graphAuthority: { graphRevision: 3, documentVersion: 2 }
      }));
      const currentAvailability = exportAvailabilityMessages().at(-1);
      if (!currentAvailability || currentAvailability.type !== "outputPreviewExportAvailability") {
        throw new Error("missing current renderer export availability");
      }
      const currentIncarnationId = panel.incarnationId;
      if (!currentIncarnationId || currentAvailability.incarnationId !== currentIncarnationId) {
        throw new Error("missing current renderer incarnation");
      }
      const currentAuthority = currentAvailability.graphAuthority;
      const currentSource = document.getText();
      const currentSnapshot = currentGraphSnapshot();
      mocks.activeTabInput = new mocks.TabInputWebview("mainThreadWebview-nuinuiCAD.outputPreview");
      // Availability is the renderer's proposal, not the host's grant. The
      // host still validates all saved sources asynchronously before Export.
      await waitFor(() => {
        expect(messagesFor(panel).filter(message => message.type === "outputPreviewExportState").at(-1))
          .toMatchObject({
            incarnationId: currentIncarnationId,
            documentVersion: document.version,
            acceptedProposalId: currentAvailability.proposalId,
            sourceValidity: "valid"
          });
        expect(screen.getByRole("button", { name: "Export SVG" })).toBeEnabled();
      });
      const rendererAvailabilityCount = exportAvailabilityMessages().length;
      const planResultCount = planResultsFor(panel).length;
      const rustRequestCount = mocks.rustProcesses[0]?.request.mock.calls.length ?? 0;
      mocks.showSaveDialog.mockResolvedValue(undefined);
      commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();
      await waitFor(() => expect(mocks.showSaveDialog).toHaveBeenCalledOnce());
      expect(messagesFor(panel)).toContainEqual(expect.objectContaining({ type: "outputPreviewExport" }));
      await waitFor(() => expect(messagesFor(panel)).toContainEqual(expect.objectContaining({
        type: "outputPreviewExportResult",
        status: "cancelled"
      })));

      const challengeCountBeforeDuplicateReady = messagesFor(panel).filter((message) =>
        message.type === "surfaceFeedbackIncarnationChallenge"
      ).length;
      const sourceReplayCountBeforeDuplicateReady = messagesFor(panel).filter((message) =>
        message.type === "replaceTextDocument" && message.documentVersion === document.version
      ).length;
      const graphReplayCountBeforeDuplicateReady = messagesFor(panel).filter((message) =>
        message.type === "multiDocumentGraphPublication" && message.status === "current" && message.documentVersion === document.version
      ).length;
      const readyAcknowledgementCountBefore = rendererMessages.filter((message) =>
        message.type === "surfaceFeedbackIncarnationAcknowledgement"
      ).length;
      await rawMessageHandlerFor(panel)({ type: "webviewReady", incarnationId: currentIncarnationId });
      await waitFor(() => expect(messagesFor(panel).filter((message) =>
        message.type === "surfaceFeedbackIncarnationChallenge"
      )).toHaveLength(challengeCountBeforeDuplicateReady + 1));
      const duplicateReadyChallenge = messagesFor(panel).filter((message) =>
        message.type === "surfaceFeedbackIncarnationChallenge"
      ).at(-1);
      if (!duplicateReadyChallenge || duplicateReadyChallenge.type !== "surfaceFeedbackIncarnationChallenge") {
        throw new Error("missing duplicate-ready challenge");
      }
      await waitFor(() => expect(rendererMessages.filter((message) =>
        message.type === "surfaceFeedbackIncarnationAcknowledgement" &&
        message.challengeId === duplicateReadyChallenge.challengeId && message.incarnationId === currentIncarnationId
      )).toHaveLength(1));
      await waitFor(() => expect(messagesFor(panel).filter((message) =>
        message.type === "replaceTextDocument" && message.documentVersion === document.version
      )).toHaveLength(sourceReplayCountBeforeDuplicateReady + 1));
      await waitFor(() => expect(messagesFor(panel).filter((message) =>
        message.type === "multiDocumentGraphPublication" && message.status === "current" && message.documentVersion === document.version
      )).toHaveLength(graphReplayCountBeforeDuplicateReady + 1));
      await waitFor(() => expect(rendererMessages.filter((message) =>
        message.type === "webviewAuthoritativeDocumentReady" && message.documentVersion === document.version
      )).toHaveLength(readyAcknowledgementCountBefore + 1));
      expect(document.getText()).toBe(currentSource);
      expect(currentGraphSnapshot()).toBe(currentSnapshot);
      expect(currentAvailability.graphAuthority).toEqual(currentAuthority);
      expect(exportAvailabilityMessages()).toHaveLength(rendererAvailabilityCount);
      expect(planResultsFor(panel)).toHaveLength(planResultCount);
      expect(mocks.rustProcesses[0]?.request.mock.calls).toHaveLength(rustRequestCount);
      mocks.showErrorMessage.mockClear();
      const exportDispatchesBeforeDuplicateReady = messagesFor(panel).filter((message) => message.type === "outputPreviewExport").length;
      const exportResultsBeforeDuplicateReady = messagesFor(panel).filter((message) => message.type === "outputPreviewExportResult").length;
      commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();
      expect.soft(messagesFor(panel).filter((message) => message.type === "outputPreviewExport"))
        .toHaveLength(exportDispatchesBeforeDuplicateReady + 1);
      expect.soft(mocks.showErrorMessage).not.toHaveBeenCalledWith(
        "nuinuiCAD: The active Output Preview has no current exportable output."
      );
      if (messagesFor(panel).filter((message) => message.type === "outputPreviewExport").length === exportDispatchesBeforeDuplicateReady + 1) {
        await waitFor(() => expect(messagesFor(panel).filter((message) => message.type === "outputPreviewExportResult"))
          .toHaveLength(exportResultsBeforeDuplicateReady + 1));
      }

      // Re-deliver the exact current producer message so the reveal check starts with valid Host authority.
      await messageHandlerFor(panel)(currentAvailability);
      const sourceReplayCountBeforeReveal = messagesFor(panel).filter((message) =>
        message.type === "replaceTextDocument" && message.documentVersion === document.version
      ).length;
      const graphReplayCountBeforeReveal = messagesFor(panel).filter((message) =>
        message.type === "multiDocumentGraphPublication" && message.status === "current" && message.documentVersion === document.version
      ).length;
      const challengeCountBeforeReveal = messagesFor(panel).filter((message) =>
        message.type === "surfaceFeedbackIncarnationChallenge"
      ).length;
      const readyAcknowledgementCountBeforeReveal = rendererMessages.filter((message) =>
        message.type === "surfaceFeedbackIncarnationAcknowledgement"
      ).length;
      panel.visible = false;
      emitPanelViewState(panel);
      panel.visible = true;
      emitPanelViewState(panel);
      await waitFor(() => expect(messagesFor(panel).filter((message) =>
        message.type === "surfaceFeedbackIncarnationChallenge"
      )).toHaveLength(challengeCountBeforeReveal + 1));
      const revealChallenge = messagesFor(panel).filter((message) =>
        message.type === "surfaceFeedbackIncarnationChallenge"
      ).at(-1);
      if (!revealChallenge || revealChallenge.type !== "surfaceFeedbackIncarnationChallenge") {
        throw new Error("missing reveal challenge");
      }
      await waitFor(() => expect(rendererMessages.filter((message) =>
        message.type === "surfaceFeedbackIncarnationAcknowledgement" &&
        message.challengeId === revealChallenge.challengeId && message.incarnationId === currentIncarnationId
      )).toHaveLength(1));
      await waitFor(() => expect(messagesFor(panel).filter((message) =>
        message.type === "replaceTextDocument" && message.documentVersion === document.version
      )).toHaveLength(sourceReplayCountBeforeReveal + 1));
      await waitFor(() => expect(messagesFor(panel).filter((message) =>
        message.type === "multiDocumentGraphPublication" && message.status === "current" && message.documentVersion === document.version
      )).toHaveLength(graphReplayCountBeforeReveal + 1));
      await waitFor(() => expect(rendererMessages.filter((message) =>
        message.type === "webviewAuthoritativeDocumentReady" && message.documentVersion === document.version
      )).toHaveLength(readyAcknowledgementCountBeforeReveal + 1));
      expect(panel.incarnationId).toBe(currentIncarnationId);
      expect(document.getText()).toBe(currentSource);
      expect(currentGraphSnapshot()).toBe(currentSnapshot);
      expect(exportAvailabilityMessages()).toHaveLength(rendererAvailabilityCount);
      expect(planResultsFor(panel)).toHaveLength(planResultCount);
      expect(mocks.rustProcesses[0]?.request.mock.calls).toHaveLength(rustRequestCount);
      mocks.showErrorMessage.mockClear();
      const exportDispatchesBeforeReveal = messagesFor(panel).filter((message) => message.type === "outputPreviewExport").length;
      const exportResultsBeforeReveal = messagesFor(panel).filter((message) => message.type === "outputPreviewExportResult").length;
      commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();
      expect.soft(messagesFor(panel).filter((message) => message.type === "outputPreviewExport"))
        .toHaveLength(exportDispatchesBeforeReveal + 1);
      expect.soft(mocks.showErrorMessage).not.toHaveBeenCalledWith(
        "nuinuiCAD: The active Output Preview has no current exportable output."
      );
      if (messagesFor(panel).filter((message) => message.type === "outputPreviewExport").length === exportDispatchesBeforeReveal + 1) {
        await waitFor(() => expect(messagesFor(panel).filter((message) => message.type === "outputPreviewExportResult"))
          .toHaveLength(exportResultsBeforeReveal + 1));
      }
      mocks.showSaveDialog.mockClear();

      const position = document.positionAt(populated.indexOf("group G") + "group ".length);
      editor.selection = { anchor: position, active: position, start: position, end: position };
      mocks.activeTabInput = new mocks.TabInputText(document.uri);
      commandHandlerFor("nuinuiCAD.revealInOutputPreview")?.();
      await waitFor(() => expect(panel.reveal).toHaveBeenCalledWith(2, false));
      expect(messagesFor(panel)).toContainEqual(expect.objectContaining({
        type: "outputPreviewReveal", graphAuthority: expect.objectContaining({ graphRevision: 3 }),
        runtimeTarget: expect.objectContaining({ kind: "group" })
      }));

      // A saved dependency rebuild changes the graph without changing the root TextDocument.
      mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.outputPreview");
      let completeSaveDialog!: (choice: unknown) => void;
      mocks.showSaveDialog.mockImplementationOnce(() => new Promise(resolve => { completeSaveDialog = resolve; }));
      commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();
      await waitFor(() => expect(mocks.showSaveDialog).toHaveBeenCalledTimes(1));
      diagnosticState = { status: "building", documentVersion: 2, rootGeneration: 4 };
      publish({ type: "multiDocumentGraphPublication", status: "building", hostDocumentUri: uri, documentVersion: 2, graph: null });
      await waitFor(() => expect(screen.queryByLabelText(/^output preview$/i)).toBeNull());
      completeSaveDialog({ scheme: "file", fsPath: "/tmp/stale-import.svg" });
      await waitFor(() => expect(messagesFor(panel)).toContainEqual(expect.objectContaining({
        type: "outputPreviewExportResult", status: "failed"
      })));
      expect(mocks.rustProcesses[0]?.exportOutput).not.toHaveBeenCalled();

      await publishCurrent(4, dependency.replaceAll(", 7)", ", 9)"));
      expect(await screen.findByLabelText(/^output preview$/i)).toBeInTheDocument();
      expect(planResultsFor(panel).at(-1)).toMatchObject({
        graphAuthority: { graphRevision: 4, documentVersion: 2 },
        plan: { drawables: expect.arrayContaining([
          expect.objectContaining({ kind: "line", start: { x: 3, y: 9 }, end: { x: 13, y: 9 } }),
          expect.objectContaining({ kind: "joinedPath", segments: [{ kind: "line", start: { x: 3, y: -9 }, end: { x: 13, y: -9 } }] })
        ]), rustPayload: { drawables: expect.arrayContaining([
          expect.objectContaining({ kind: "line", start: { x: 3, y: 9 }, end: { x: 13, y: 9 } }),
          expect.objectContaining({ kind: "joinedPath", segments: [{ kind: "line", start: { x: 3, y: -9 }, end: { x: 13, y: -9 } }] })
        ]) } }
      });

      mounted.unmount();
      (panel.dispose as unknown as () => void)();
      const reopened = openOutputPreviewPanelFor(editor);
      expect(reopened).not.toBe(panel);
      holdExportProposal = true;
      mount(reopened);
      expect(await screen.findByLabelText(/^output preview$/i)).toBeInTheDocument();
      const updatedPlan = planResultsFor(reopened).at(-1);
      expect(updatedPlan).toMatchObject({ graphAuthority: { documentVersion: 2, graphRevision: 4 } });
      const exportButton = screen.getByRole("button", { name: /export svg/i });
      expect(exportButton).toBeDisabled();
      await waitFor(() => expect(heldExportProposal).toBeDefined());
      document.isDirty = true;
      act(() => emitDocumentChange(document, undefined, []));
      await waitFor(() => expect(exportButton).toBeDisabled());
      expect(await screen.findByText("Save the Source before exporting.")).toBeVisible();
      document.isDirty = false;
      act(() => { for (const listener of mocks.documentSaveListeners) listener(document); });
      expect(document.version).toBe(2);
      expect(exportButton).toBeDisabled(); // Save does not substitute for Host acceptance.
      const dialogCount = mocks.showSaveDialog.mock.calls.length;
      mocks.showSaveDialog.mockResolvedValue({ scheme: "file", fsPath: "/tmp/current-import" });
      reopened.active = false;
      holdExportProposal = false;
      await act(heldExportProposal!);
      await waitFor(() => expect(exportButton).toBeEnabled());
      fireEvent.click(exportButton);
      await waitFor(() => expect(mocks.showSaveDialog).toHaveBeenCalledTimes(dialogCount + 1));
      await waitFor(() => expect(mocks.rustProcesses[0]?.exportOutput).toHaveBeenCalledExactlyOnceWith({
        path: "/tmp/current-import.svg",
        payload: updatedPlan && "plan" in updatedPlan ? updatedPlan.plan.rustPayload : undefined
      }));
      expect(bridgeErrors).toEqual([]);
    } finally {
      rust.dispose();
    }
  }, 30_000);

  it.each([
    "unchanged", "dirty editor", "saved write", "saved delete", "pending plan",
    "retained publication", "before save dialog", "Source Reveal", "navigation", "placement commit", "broken example", "changed while checking export"
  ] as const)(
    "guards Output Preview against a saved dependency race (%s)",
    async (scenario) => {
      const directory = await mkdtemp(join(realpathSync(tmpdir()), "nuinui-1717-freshness-"));
      const rootPath = join(directory, "root.nui");
      const modulePath = join(directory, "dart.nui");
      const dependency = (y: number) => `nui 1\nexport module DartCenter() {\n  export line center = segment(start: (3, ${y}), end: (13, ${y}))\n}\n`;
      const group = [
        "nui 1", 'import "./bridge.nui" as bridge',
        "group G {", "  instance dart = bridge::DartCenter()", "}"
      ];
      const source = [
        ...group,
        "layout L {", "  place G(at: (0, 0))", "}",
        "svg Probe(layout: L, layers: [default], margin: 1)",
        ...(scenario === "broken example" ? ["example {", '  unknown "}" // {', "}"] : []),
        ...(scenario === "changed while checking export"
          ? ["example {", "  line ValidityProbe = segment(start: (20, 1), end: (30, 1))", "}"] : [])
      ].join("\n");
      await Promise.all([
        writeFile(rootPath, source),
        writeFile(join(directory, "bridge.nui"), 'nui 1\nimport "./dart.nui" as dart\nexport dart::DartCenter\n'),
        writeFile(modulePath, dependency(7))
      ]);
      const document = documentFor(rootPath, `file://${rootPath}`, source);
      document.languageId = "nui";
      const dirty = documentFor(modulePath, `file://${modulePath}`, dependency(99));
      dirty.isDirty = true;
      const documents = scenario === "dirty editor" ? [document, dirty] : [document];
      const editor = editorFor(document);
      const host = createVscodeModuleMultiDocumentHost();
      const savedFileChanged = vi.spyOn(
        host as unknown as { savedFileChanged: (uri: TestDocument["uri"], kind: "change") => Promise<void> },
        "savedFileChanged"
      );
      const graphPhases: Array<{ name: string; documentUri: string }> = [];
      const graphPhaseObservation = observeVscodeMultiDocumentGraphPhases(event => graphPhases.push(event));
      const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
      const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
      let releaseEvaluation!: () => void;
      const evaluationGate = new Promise<void>(resolve => { releaseEvaluation = resolve; });
      let heldEvaluation = false;
      let evaluationReady = false;
      mocks.evaluateRust = async input => {
        const shouldHold = !heldEvaluation && (scenario === "pending plan" ||
          (scenario === "changed while checking export" && input.elements.some(element => element.name === "ValidityProbe")));
        if (shouldHold) heldEvaluation = true;
        const evaluated = await rust.evaluateInput(input);
        if (shouldHold) {
          evaluationReady = true;
          await evaluationGate;
        }
        return evaluated;
      };
      const context = setup(false, editor, documents, undefined, () => host.start());
      const panel = openOutputPreviewPanelFor(editor);
      mocks.textDocuments = documents;
      const messages = () => panel.webview.postMessage.mock.calls.map(([value]) => value as ExtensionToVscodeMessage);
      const planAt = (y: number) => messages().find(message =>
        message.type === "outputPreviewPlanResult" && "plan" in message &&
        message.plan.drawables.some(drawable => drawable.kind === "line" && drawable.start.y === y && drawable.end.y === y));
      const pending = new Set<Promise<unknown>>();
      const bridgeErrors: unknown[] = [];
      let finishNativeWait: ((selection?: unknown) => void) | undefined;
      let exportAvailable = false;
      const api: VscodeWebviewApi = {
        postMessage: message => {
          if (message.type === "outputPreviewExportAvailability") {
            exportAvailable = message.format === "svg";
          }
          const request = messageHandlerFor(panel)(message).catch(error => { bridgeErrors.push(error); });
          pending.add(request);
          void request.then(() => pending.delete(request));
        }
      };
      panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
        const data = JSON.parse(JSON.stringify(message));
        queueMicrotask(() => act(() => { window.dispatchEvent(new MessageEvent("message", { data })); }));
        return Promise.resolve(true);
      });
      const hostDocument = document as unknown as Parameters<typeof host.diagnosticsStateFor>[0];
      let mounted: ReturnType<typeof render> | undefined;
      const currentGraph = () => {
        const state = host.diagnosticsStateFor(hostDocument);
        if (state.status !== "current" || state.owner !== "multi-document") throw new Error("expected current imported graph");
        return state;
      };
      const changeSavedDependency = async (remove = false) => {
        const old = currentGraph();
        if (remove) await rm(modulePath);
        else await writeFile(modulePath, dependency(9));
        // The VS Code watcher is deliberately withheld. Its graph cache is still current.
        expect(host.diagnosticsStateFor(hostDocument)).toEqual(old);
      };
      const drainAction = async (complete?: () => void) => {
        await act(async () => {
          complete?.();
          await Promise.all([...pending]);
        });
      };
      try {
        if (scenario === "retained publication") {
          await waitFor(() => expect(currentGraph().snapshot.graph.valid).toBe(true));
          await changeSavedDependency();
        }
        mounted = render(createElement(OutputPreviewApp, { api }));
        if (scenario === "pending plan") {
          await waitFor(() => expect(evaluationReady).toBe(true));
          await changeSavedDependency();
          await drainAction(releaseEvaluation);
          expect(planAt(7), "stale Rust plan from the cached graph").toBeUndefined();
          await waitFor(() => expect(planAt(9)).toBeDefined());
        } else if (scenario === "changed while checking export") {
          await waitFor(() => expect(evaluationReady).toBe(true));
          expect(await screen.findByLabelText(/^output preview$/i)).toBeInTheDocument();
          const button = screen.getByRole("button", { name: "Export SVG" });
          const grants = () => messages().filter(message => message.type === "outputPreviewExportState");
          expect(grants().at(-1)).toMatchObject({ sourceValidity: "pending", acceptedProposalId: null });
          expect(button).toBeDisabled();
          await changeSavedDependency(); // File changed; the watcher has not run.
          await drainAction(releaseEvaluation);
          await waitFor(() => expect(grants().at(-1)?.sourceValidity).not.toBe("pending"));
          // A stale saved graph may revoke the proposal entirely, rather than
          // publishing an unavailable verdict against that old proposal.
          const settledGrant = grants().at(-1);
          expect(settledGrant?.acceptedProposalId).toBeNull();
          expect([undefined, "unavailable"]).toContain(settledGrant?.sourceValidity);
          expect(grants().every(grant => grant.acceptedProposalId === null)).toBe(true);
          expect(button).toBeDisabled();
          expect(latestContextValueFor("nuinuiCAD.outputPreviewExportAvailable")).toBe(false);
          expect(mocks.showSaveDialog).not.toHaveBeenCalled();
          expect(bridgeErrors).toEqual([]);
        } else if (scenario === "retained publication") {
          await waitFor(() => expect(planAt(9)).toBeDefined());
          expect(planAt(7)).toBeUndefined();
          expect(messages().some(message => message.type === "multiDocumentGraphPublication" &&
            message.status === "current" && message.outputPreview?.sourceEditing &&
            message.graph.nodes.some(node => node.source.normalizedSource === dependency(7)))).toBe(false);
        } else {
          expect(await screen.findByLabelText(/^output preview$/i)).toBeInTheDocument();
          expect(planAt(7), "initial plan uses saved bytes").toBeDefined();
          if (scenario === "broken example") {
            expect(currentGraph().snapshot.graph.valid).toBe(false);
            expect(currentGraph().snapshot.formalOutput?.graph.valid).toBe(true);
            expect(messages()).toContainEqual(expect.objectContaining({
              type: "multiDocumentGraphPublication",
              graph: expect.objectContaining({ valid: true }),
              outputPreview: expect.objectContaining({
                formalEvaluation: expect.objectContaining({ graphRevision: expect.any(Number) }),
                sourceEditing: expect.objectContaining({ sourceText: source })
              })
            }));
            await changeSavedDependency();
            const plan = planAt(7);
            if (!plan || plan.type !== "outputPreviewPlanResult" || !("plan" in plan)) throw new Error("missing original plan");
            await messageHandlerFor(panel)({
              type: "outputPreviewPlanRequest", requestId: 1760, graphAuthority: plan.graphAuthority, outputKey: `svg:${plan.plan.outputId}`
            });
            expect(messages()).toContainEqual(expect.objectContaining({
              type: "outputPreviewPlanResult", requestId: 1760, error: expect.any(String)
            }));
            await waitFor(() => expect(planAt(9)).toBeDefined());
          } else if (scenario === "Source Reveal") {
            // The formal plan can render while authored export validation is still running.
            // Let that background check settle so Reveal, not export, detects the disk change.
            await waitFor(() => expect(screen.getByRole("button", { name: "Export SVG" })).toBeEnabled());
            const position = document.positionAt(source.indexOf("group G") + "group ".length);
            editor.selection = { anchor: position, active: position, start: position, end: position };
            mocks.activeTabInput = new mocks.TabInputText(document.uri);
            panel.reveal.mockClear();
            await changeSavedDependency();
            await commandHandlerFor("nuinuiCAD.revealInOutputPreview")?.();
            expect(panel.reveal).not.toHaveBeenCalled();
            expect(messages()).not.toContainEqual(expect.objectContaining({ type: "outputPreviewReveal" }));
          } else if (scenario === "navigation") {
            mocks.showTextDocument.mockImplementation(() => new Promise(resolve => { finishNativeWait = resolve; }));
            fireEvent.click(screen.getByRole("button", { name: "Go to Source" }));
            await waitFor(() => expect(mocks.showTextDocument).toHaveBeenCalledOnce());
            await changeSavedDependency();
            await drainAction(() => finishNativeWait?.(editor));
            expect(mocks.executeCommand).not.toHaveBeenCalledWith("editor.unfold");
            expect(editor.revealRange).not.toHaveBeenCalled();
          } else if (scenario === "placement commit") {
            // Let the background export validity check finish while the saved
            // dependency is unchanged, so the placement commit detects staleness.
            await waitFor(() => expect(screen.getByRole("button", { name: "Export SVG" })).toBeEnabled());
            const plan = planAt(7);
            if (!plan || plan.type !== "outputPreviewPlanResult") throw new Error("missing current placement plan");
            const from = source.indexOf("0, 0");
            const commit = {
              type: "outputPreviewPlaceCommit", documentVersion: document.version, graphAuthority: plan.graphAuthority,
              normalizedSourceSnapshot: source, statementRange: { from: source.indexOf("place G"), to: source.indexOf("))") + 2 },
              patches: [{ range: { from, to: from + 1 }, expectedText: "0", replacement: "1" }]
            };
            mocks.applyEdit.mockResolvedValue(true);
            await messageHandlerFor(panel)(commit);
            expect(mocks.applyEdit).toHaveBeenCalledOnce();
            mocks.applyEdit.mockClear();
            await changeSavedDependency();
            await messageHandlerFor(panel)(commit);
            expect(mocks.applyEdit).not.toHaveBeenCalled();
          } else {
            mocks.showSaveDialog.mockImplementation(() => new Promise(resolve => { finishNativeWait = resolve; }));
            await waitFor(() => expect(exportAvailable).toBe(true));
            await waitFor(() => expect(screen.getByRole("button", { name: "Export SVG" })).toBeEnabled());
            if (scenario === "before save dialog") await changeSavedDependency();
            await commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();
            if (scenario === "before save dialog") {
              await waitFor(() => expect(messages()).toContainEqual(expect.objectContaining({
                type: "outputPreviewExportResult", status: "failed"
              })));
              expect(mocks.showSaveDialog).not.toHaveBeenCalled();
            } else {
              await waitFor(() => expect(mocks.showSaveDialog).toHaveBeenCalledOnce());
              if (scenario === "saved write" || scenario === "saved delete") {
                await changeSavedDependency(scenario === "saved delete");
              }
              await drainAction(() => finishNativeWait?.({ scheme: "file", fsPath: join(directory, "probe.svg") }));
              const exportMock = mocks.rustProcesses[0]?.exportOutput;
              if (scenario === "unchanged" || scenario === "dirty editor") {
                expect(exportMock).toHaveBeenCalledOnce();
              } else {
                expect(exportMock, "stale export from the cached graph").not.toHaveBeenCalled();
                expect(messages()).toContainEqual(expect.objectContaining({ type: "outputPreviewExportResult", status: "failed" }));
              }
            }
            if (scenario === "saved delete") {
              await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
              expect(screen.queryByLabelText(/^output preview$/i)).toBeNull();
              await writeFile(modulePath, dependency(9));
              mocks.savedFileWatchers[0]?.create?.(dirty.uri);
            }
          }
          if (scenario !== "unchanged" && scenario !== "dirty editor") {
            await waitFor(() => expect(planAt(9)).toBeDefined());
          }
          if (scenario === "saved write") {
            const recoveredState = currentGraph();
            const recoveredSnapshot = recoveredState.snapshot;
            const recoveredGraphRevision = recoveredSnapshot.graphRevision;
            const recoveredPlan = planAt(9);
            expect(recoveredPlan).toMatchObject({
              type: "outputPreviewPlanResult",
              graphAuthority: { graphRevision: recoveredGraphRevision, documentVersion: document.version },
              plan: { drawables: expect.arrayContaining([
                expect.objectContaining({ start: { x: 3, y: 9 }, end: { x: 13, y: 9 } })
              ]) }
            });

            const rootDocumentId = String(canonicalVscodeDocumentId(document.uri));
            const currentGraphRevisions = () => new Set(messages().flatMap(message =>
              message.type === "multiDocumentGraphPublication" &&
              message.status === "current" &&
              message.graph.rootDocumentId === rootDocumentId
                ? [message.graph.revision]
                : []
            ));
            const invalidationCount = () => messages().filter(message =>
              message.type === "multiDocumentGraphPublication" &&
              message.status === "invalidated" &&
              message.hostDocumentUri === rootDocumentId
            ).length;
            const planResultCount = () => messages().filter(message => message.type === "outputPreviewPlanResult").length;
            const buildCountBefore = graphPhases.filter(event =>
              event.name === "graphBuildStarted" && event.documentUri === document.uri.toString()
            ).length;
            const invalidationCountBefore = invalidationCount();
            const graphRevisionsBefore = currentGraphRevisions();
            const planResultCountBefore = planResultCount();
            const notifyWatcher = (): Promise<void> => {
              const callIndex = savedFileChanged.mock.results.length;
              mocks.savedFileWatchers[0]?.change?.(dirty.uri);
              const result = savedFileChanged.mock.results[callIndex];
              if (!result || result.type !== "return") throw new Error("watcher notification did not enter saved-file processing");
              return result.value;
            };
            const watcherNotifications = [notifyWatcher(), notifyWatcher()];
            await act(async () => {
              await Promise.all(watcherNotifications);
              while (pending.size > 0) await Promise.all([...pending]);
            });

            expect(graphPhases.filter(event =>
              event.name === "graphBuildStarted" && event.documentUri === document.uri.toString()
            )).toHaveLength(buildCountBefore);
            expect(invalidationCount()).toBe(invalidationCountBefore);
            expect([...currentGraphRevisions()].sort()).toEqual([...graphRevisionsBefore].sort());
            expect(currentGraph().snapshot).toBe(recoveredSnapshot);
            expect(currentGraph().snapshot.graphRevision).toBe(recoveredGraphRevision);
            expect(planResultCount()).toBe(planResultCountBefore);
            expect(planAt(9)).toBe(recoveredPlan);
            expect(planAt(9)).toMatchObject({
              graphAuthority: { graphRevision: recoveredGraphRevision },
              plan: { drawables: expect.arrayContaining([
                expect.objectContaining({ start: { x: 3, y: 9 }, end: { x: 13, y: 9 } })
              ]) }
            });
          }
        }
        expect(document.version).toBe(1);
        expect(bridgeErrors).toEqual([]);
      } finally {
        graphPhaseObservation.dispose();
        mounted?.unmount();
        finishNativeWait?.();
        releaseEvaluation();
        await Promise.all([...pending]);
        for (const subscription of context.subscriptions) subscription.dispose();
        host.dispose();
        rust.dispose();
        await rm(directory, { recursive: true, force: true });
      }
    }, 30_000
  );

  it("opens Output Preview for the active Canvas document without a source cursor", async () => {
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui");
    const editorA = editorFor(documentA);
    setup(false, editorA, [documentA]);
    const canvas = openPanelFor(editorA);
    canvas.active = true;
    mocks.activeTabInput = new mocks.TabInputWebview("mainThreadWebview-nuinuiCAD.canvas");

    commandHandlerFor("nuinuiCAD.openOutputPreview")?.();

    const preview = mocks.panels.at(-1)!;
    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(2);
    expect(preview.webview.html).toContain('<html lang="en" data-nuinui-surface="outputPreview">');

    await messageHandlerFor(preview)({ type: "webviewReady" });
    await messageHandlerFor(preview)({ type: "webviewAuthoritativeDocumentReady", documentVersion: documentA.version });
    expect(preview.webview.postMessage).toHaveBeenCalledWith({
      type: "outputPreviewOpen",
      documentVersion: documentA.version,
      normalizedSourceOffset: null
    });
  });

  it("keeps active Canvas document identity when another document already has an Output Preview", () => {
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui");
    const documentB = documentFor("/tmp/b.nui", "file:///tmp/b.nui");
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    setup(false, editorA, [documentA, documentB]);
    const canvasA = openPanelFor(editorA);
    const previewB = openOutputPreviewPanelFor(editorB);
    canvasA.active = true;
    previewB.active = false;
    mocks.activeTabInput = new mocks.TabInputWebview("mainThreadWebview-nuinuiCAD.canvas");

    commandHandlerFor("nuinuiCAD.openOutputPreview")?.();

    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(3);
    expect(mocks.createWebviewPanel.mock.calls.at(-1)?.[1]).toBe("a.nui — Output Preview");
    expect(mocks.panels.at(-1)?.webview.html).toContain('<html lang="en" data-nuinui-surface="outputPreview">');
    expect(previewB.reveal).not.toHaveBeenCalled();
  });

  it("opens Canvas for the active Output Preview document", () => {
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui");
    const editorA = editorFor(documentA);
    setup(false, editorA, [documentA]);
    const preview = openOutputPreviewPanelFor(editorA);
    mocks.activeTabInput = new mocks.TabInputWebview("mainThreadWebview-nuinuiCAD.outputPreview");

    commandHandlerFor("nuinuiCAD.openCanvas")?.();

    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(2);
    expect(mocks.panels.at(-1)?.webview.html).toContain('<html lang="en" data-nuinui-surface="canvas">');
    expect(preview.reveal).not.toHaveBeenCalled();
  });

  it("fails closed for an unrelated active webview instead of using the active text editor", () => {
    setup();
    mocks.activeTabInput = new mocks.TabInputWebview("unrelated.webview");

    commandHandlerFor("nuinuiCAD.openCanvas")?.();

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: Activate a .nui Text Editor or Output Preview before running this command."
    );
  });

  it("reveals an existing cross-surface target without duplicating it", () => {
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui");
    const editorA = editorFor(documentA);
    setup(false, editorA, [documentA]);
    const canvas = openPanelFor(editorA);
    const preview = openOutputPreviewPanelFor(editorA);
    preview.active = true;
    canvas.active = false;
    mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.outputPreview");

    commandHandlerFor("nuinuiCAD.openCanvas")?.();

    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(2);
    expect(canvas.reveal).toHaveBeenCalledWith(2);
  });

  it("never resolves a cross-surface open command through another document", () => {
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui");
    const documentB = documentFor("/tmp/b.nui", "file:///tmp/b.nui");
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    setup(false, editorA, [documentA, documentB]);
    const previewA = openOutputPreviewPanelFor(editorA);
    const canvasB = openPanelFor(editorB);
    previewA.active = true;
    canvasB.active = false;
    mocks.activeTabInput = new mocks.TabInputWebview("mainThreadWebview-nuinuiCAD.outputPreview");

    commandHandlerFor("nuinuiCAD.openCanvas")?.();

    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(3);
    expect(mocks.panels.at(-1)?.webview.html).toContain('<html lang="en" data-nuinui-surface="canvas">');
    expect(canvasB.reveal).not.toHaveBeenCalled();
  });

  it("fails closed when the active webview has no matching live session", () => {
    setup();
    mocks.activeTabInput = new mocks.TabInputWebview("mainThreadWebview-nuinuiCAD.canvas");

    commandHandlerFor("nuinuiCAD.openOutputPreview")?.();

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith("nuinuiCAD: Output Preview requires an active .nui Text Editor or Canvas.");
  });

  it("keeps Canvas and Output Preview sessions independent for one document", () => {
    setup();
    const canvas = openPanelFor();
    const preview = openOutputPreviewPanelFor();

    preview.dispose();

    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(2);
    expect(canvas.dispose).not.toHaveBeenCalled();
  });

  it("hydrates and live-syncs the authoritative TextDocument in Output Preview", async () => {
    setup();
    const document = mocks.activeTextEditor!.document;
    const panel = openOutputPreviewPanelFor();

    await messageHandlerFor(panel)({ type: "webviewReady" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "replaceTextDocument",
      documentVersion: document.version
    }));
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "outputPreviewOpen",
      documentVersion: document.version,
      normalizedSourceOffset: expect.any(Number)
    }));

    document.setSourceText("nui 1\n// changed\n");
    document.version += 1;
    emitDocumentChange(document);
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "commitText",
      sourceText: "nui 1\n// changed\n",
      documentVersion: document.version
    }));
  });

  it("routes Fit Output Preview through the active Preview session", async () => {
    setup();
    const panel = openOutputPreviewPanelFor();
    const document = mocks.activeTextEditor!.document;
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    panel.webview.postMessage.mockClear();

    commandHandlerFor("nuinuiCAD.fitOutputPreview")?.();

    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "outputPreviewFit" });
  });

  it("routes Reset before authoritative document readiness while Fit remains document-current gated", async () => {
    setup();
    const panel = openOutputPreviewPanelFor();
    await messageHandlerFor(panel)({ type: "webviewReady" });
    panel.webview.postMessage.mockClear();

    await messageHandlerFor(panel)({ type: "outputPreviewResetView" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "outputPreviewResetView" });

    panel.webview.postMessage.mockClear();
    commandHandlerFor("nuinuiCAD.resetOutputPreviewView")?.();
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "outputPreviewResetView" });

    panel.webview.postMessage.mockClear();
    commandHandlerFor("nuinuiCAD.fitOutputPreview")?.();
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith({ type: "outputPreviewFit" });
  });

  it("routes Reset through the last active Output Preview session during a transient inactive panel state", async () => {
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui");
    const documentB = documentFor("/tmp/b.nui", "file:///tmp/b.nui");
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    setup(false, editorA, [documentA, documentB]);
    const previewA = openOutputPreviewPanelFor(editorA);
    const previewB = openOutputPreviewPanelFor(editorB);

    previewA.active = false;
    previewB.active = true;
    mocks.activeTabInput = new mocks.TabInputWebview("mainThreadWebview-nuinuiCAD.outputPreview");
    (previewB as TestPanel & { viewStateHandler: () => void }).viewStateHandler();
    await messageHandlerFor(previewB)({ type: "webviewReady" });
    previewB.active = false;
    previewA.webview.postMessage.mockClear();
    previewB.webview.postMessage.mockClear();

    commandHandlerFor("nuinuiCAD.resetOutputPreviewView")?.();

    expect(previewB.webview.postMessage).toHaveBeenCalledWith({ type: "outputPreviewResetView" });
    expect(previewA.webview.postMessage).not.toHaveBeenCalledWith({ type: "outputPreviewResetView" });
  });

  it("does not route Reset to an inactive session when another surface is active", () => {
    setup();
    const panel = openOutputPreviewPanelFor();
    panel.webview.postMessage.mockClear();
    mocks.activeTabInput = new mocks.TabInputWebview("unrelated.webview");

    commandHandlerFor("nuinuiCAD.resetOutputPreviewView")?.();

    expect(panel.webview.postMessage).not.toHaveBeenCalledWith({ type: "outputPreviewResetView" });
  });

  it("routes Clear Output Preview Focus through the active Preview session", async () => {
    setup();
    const panel = openOutputPreviewPanelFor();
    const document = mocks.activeTextEditor!.document;
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    panel.webview.postMessage.mockClear();

    commandHandlerFor("nuinuiCAD.clearOutputPreviewFocus")?.();

    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "outputPreviewClearFocus" });
  });

  it("routes Export Current Output only through a current active Preview", async () => {
    setup();
    commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: Export Current Output is only available from an active Output Preview."
    );

    const panel = openOutputPreviewPanelFor();
    const document = mocks.activeTextEditor!.document;
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await messageHandlerFor(panel)({
      type: "outputPreviewExportAvailability",
      documentVersion: document.version,
      outputKey: "print:output-a",
      format: "pdf"
    });
    panel.webview.postMessage.mockClear();

    commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();

    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "outputPreviewExport" }));
  });

  it("ignores retired Output Preview availability without invalidating current PDF export", async () => {
    setup();
    const panel = openOutputPreviewPanelFor();
    const document = mocks.activeTextEditor!.document;
    const handle = messageHandlerFor(panel);
    await handle({ type: "webviewReady", incarnationId: "preview-retired" });
    await handle({ type: "webviewReady", incarnationId: "preview-current" });
    await handle({
      type: "webviewAuthoritativeDocumentReady",
      documentVersion: document.version,
      incarnationId: "preview-current"
    });
    const currentAvailability = {
      type: "outputPreviewExportAvailability",
      documentVersion: document.version,
      outputKey: "print:current",
      format: "pdf",
      incarnationId: "preview-current"
    } as const;
    await handle(currentAvailability);
    await handle({
      ...currentAvailability,
      incarnationId: "preview-retired",
      outputKey: null,
      format: null
    });
    panel.webview.postMessage.mockClear();

    commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();

    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "outputPreviewExport" }));
    expect(mocks.showErrorMessage).not.toHaveBeenCalledWith(
      "nuinuiCAD: The active Output Preview has no current exportable output."
    );

    await handle({ ...currentAvailability, outputKey: null, format: null });
    panel.webview.postMessage.mockClear();
    mocks.showErrorMessage.mockClear();
    commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();

    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "outputPreviewExport" }));
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: The active Output Preview has no current exportable output."
    );
  });


  it.each(["pdf", "svg"] as const)("#1828 exports the visible panel on the first %s toolbar click from Source focus", async format => {
    const source = [
      "nui 1",
      "group Piece {",
      "  line Seam = segment(start: (0, 0), end: (10, 0))",
      "}",
      "layout L {",
      "  place Piece(at: (0, 0))",
      "}",
      format === "pdf"
        ? "print Paper(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 0)"
        : "svg Vector(layout: L, layers: [default], margin: 1)"
    ].join("\n");
    const document = documentFor("/tmp/export-direct.nui", "file:///tmp/export-direct.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    mocks.evaluateRust = rust.evaluateInput;
    setup(false, editor, [document]);
    const panel = openOutputPreviewPanelFor(editor);
    const { mounted, rendererMessages, bridgeErrors, pending } = mountOutputPreviewProducerFor(panel, rawMessageHandlerFor(panel));
    try {
      const button = await screen.findByRole("button", { name: format === "pdf" ? "Export PDF" : "Export SVG" });
      await waitFor(() => expect(button).toBeEnabled());
      panel.active = false;
      mocks.activeTabInput = new mocks.TabInputText(document.uri);
      expect(panel.visible).toBe(true);
      expect(panel.active).toBe(false);
      expect(mocks.activeTabInput).toBeInstanceOf(mocks.TabInputText);
      act(() => { for (const listener of mocks.tabListeners) listener(); });
      expect(button).toBeEnabled();
      expect(latestContextValueFor("nuinuiCAD.outputPreviewExportAvailable")).toBe(false);
      mocks.showSaveDialog.mockImplementationOnce(async () => {
        mocks.activeTabInput = new mocks.TabInputWebview("unrelated.webview");
        for (const listener of mocks.tabListeners) listener();
        return { scheme: "file", fsPath: "/tmp/first-direct-export" };
      });

      fireEvent.click(button);
      await waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "outputPreviewExportResult"
      })));
      const requests = rendererMessages.filter(message => message.type === "outputPreviewExportRequest");
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({
        format, documentVersion: document.version,
        payload: { kind: format === "pdf" ? "print" : "svg", drawables: [expect.objectContaining({
          kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }
        })] }
      });
      expect(mocks.showSaveDialog).toHaveBeenCalledOnce();
      expect(mocks.rustProcesses.flatMap(process => process.exportOutput.mock.calls)).toEqual([[
        { path: `/tmp/first-direct-export.${format}`, payload: requests[0]!.payload }
      ]]);
      expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "outputPreviewExportResult", status: "saved"
      }));
      await Promise.all([...pending]);
      expect(bridgeErrors).toEqual([]);

      const original = requests[0]!;
      const exportWrites = () => mocks.rustProcesses.flatMap(process => process.exportOutput.mock.calls);
      mocks.showSaveDialog.mockResolvedValueOnce({ scheme: "file", fsPath: "/tmp/second-direct-export" });
      await act(async () => rawMessageHandlerFor(panel)(original));
      expect(mocks.showSaveDialog).toHaveBeenCalledTimes(1);
      expect(exportWrites()).toHaveLength(1);
      expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "outputPreviewExportResult", requestId: original.requestId, status: "failed"
      }));
      await waitFor(() => expect(button).toBeEnabled());
      fireEvent.click(button);
      await waitFor(() => expect(exportWrites()).toHaveLength(2));
      const fresh = rendererMessages.filter(message => message.type === "outputPreviewExportRequest").at(-1)!;
      expect(fresh.requestId).toBeGreaterThan(original.requestId);
      expect(mocks.showSaveDialog).toHaveBeenCalledTimes(2);
      expect(exportWrites()[1]).toEqual([
        { path: `/tmp/second-direct-export.${format}`, payload: fresh.payload }
      ]);
    } finally {
      mounted.unmount();
      rust.dispose();
    }
  }, 30_000);

  it.each(["same-version resync", "formal edit", "example-only error"] as const)(
    "allows the first standalone SVG only after current Host acceptance following %s",
    async scenario => {
      const source = [
        "nui 1",
        "group Piece {",
        "  line Seam = segment(start: (0, 0), end: (10, 0))",
        "}",
        "layout L {",
        "  place Piece(at: (0, 0))",
        "}",
        "svg Vector(layout: L, layers: [default], margin: 1)",
        "example {",
        "  line Trial = segment(start: (60, 1), end: (70, 1))",
        "}"
      ].join("\n");
      const document = documentFor("/tmp/export-standalone.nui", "file:///tmp/export-standalone.nui", source);
      document.languageId = "nui";
      const editor = editorFor(document);
      const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
      const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
      mocks.evaluateRust = rust.evaluateInput;
      setup(false, editor, [document]);
      const panel = openOutputPreviewPanelFor(editor);
      const deliver = rawMessageHandlerFor(panel);
      let holdReady = false;
      let heldReady: Extract<VscodeToExtensionMessage, { type: "webviewAuthoritativeDocumentReady" }> | undefined;
      const { mounted, rendererMessages: messages, bridgeErrors, pending } = mountOutputPreviewProducerFor(panel, async message => {
        if (holdReady && message.type === "webviewAuthoritativeDocumentReady") {
          heldReady = message;
          return;
        }
        await deliver(message);
      });
      const requests = () => messages.filter(message => message.type === "outputPreviewExportRequest");
      const states = () => panel.webview.postMessage.mock.calls
        .map(([message]) => message as ExtensionToVscodeMessage)
        .filter(message => message.type === "outputPreviewExportState");
      const paletteAvailability = () => latestContextValueFor("nuinuiCAD.outputPreviewExportAvailable");
      const writes = () => mocks.rustProcesses.flatMap(process => process.exportOutput.mock.calls);
      const button = () => screen.getByRole("button", { name: "Export SVG" });
      try {
        expect(await screen.findByLabelText(/^output preview$/i)).toBeInTheDocument();
        await waitFor(() => expect(button()).toBeEnabled());
        expect(paletteAvailability()).toBe(true);
        mocks.showSaveDialog.mockResolvedValueOnce(undefined);
        fireEvent.click(button());
        await waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(
          expect.objectContaining({ type: "outputPreviewExportResult", status: "cancelled" })
        ));
        const oldRequest = requests().at(-1)!;
        expect(oldRequest.format).toBe("svg");
        expect(writes()).toEqual([]);
        await waitFor(() => expect(button()).toBeEnabled());
        const dialogCount = mocks.showSaveDialog.mock.calls.length;
        expect(dialogCount).toBe(1);

        if (scenario === "same-version resync") {
          holdReady = true;
          await act(async () => deliver({
            type: "outputPreviewPlaceCommit", documentVersion: document.version,
            normalizedSourceSnapshot: "not the current Source", statementRange: { from: 0, to: 1 }, patches: []
          }));
          await waitFor(() => expect(heldReady?.documentVersion).toBe(document.version));
          expect(mocks.applyEdit).not.toHaveBeenCalled();
        } else {
          document.version++;
          document.isDirty = true;
          document.setSourceText(scenario === "formal edit"
            ? source.replace("(10, 0)", "(20, 0)")
            : source.replace("start: (60, 1)", "start: Missing.start"));
          act(() => emitDocumentChange(document));
          await screen.findByText("Save the Source before exporting.");
          if (scenario === "example-only error") {
            const sourceDiagnostics = mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD")!;
            await waitFor(() => expect(sourceDiagnostics.entries.get(document.uri.toString())).toEqual(
              expect.arrayContaining([expect.objectContaining({
                code: "undefined-geometry-reference",
                message: expect.stringContaining("Missing"),
                range: expect.objectContaining({
                  start: expect.objectContaining({ line: document.getText().split("\n").findIndex(line => line.includes("Missing.start")) })
                })
              })])
            ));
          }
        }

        const version = document.version;
        // The actual formal SVG is rendered, but neither UI surface has permission.
        expect(screen.getByLabelText(/^output preview$/i)).toBeInTheDocument();
        expect(button()).toBeDisabled();
        expect(paletteAvailability()).toBe(false);
        expect(states().at(-1)).toMatchObject({ documentVersion: version, acceptedProposalId: null });
        const paletteMessagesBefore = panel.webview.postMessage.mock.calls.filter(([message]) =>
          (message as ExtensionToVscodeMessage).type === "outputPreviewExport").length;
        act(() => { commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.(); });
        expect(panel.webview.postMessage.mock.calls.filter(([message]) =>
          (message as ExtensionToVscodeMessage).type === "outputPreviewExport")).toHaveLength(paletteMessagesBefore);
        if (scenario !== "same-version resync") {
          expect(mocks.showErrorMessage).toHaveBeenCalledWith("Save the Source before exporting.");
        }
        await act(async () => deliver({ ...oldRequest, documentVersion: version, requestId: 90 }));
        expect(mocks.showSaveDialog).toHaveBeenCalledTimes(dialogCount);
        expect(writes()).toEqual([]);

        if (scenario === "same-version resync") {
          holdReady = false;
          await act(async () => deliver(heldReady!));
        } else {
          document.isDirty = false;
          act(() => { for (const listener of mocks.documentSaveListeners) listener(document); });
        }
        expect(document.version).toBe(version);
        if (scenario === "example-only error") {
          await waitFor(() => expect(states().at(-1)).toMatchObject({
            documentVersion: version, dirty: false, acceptedProposalId: null
          }));
          expect(screen.getByLabelText(/^output preview$/i)).toBeInTheDocument();
          expect(button()).toBeDisabled();
          expect(paletteAvailability()).toBe(false);
          await act(async () => deliver({ ...oldRequest, documentVersion: version, requestId: 92 }));
          expect(mocks.showSaveDialog).toHaveBeenCalledTimes(dialogCount);
          expect(writes()).toEqual([]);
          await Promise.all([...pending]);
          expect(bridgeErrors).toEqual([]);
          return;
        }
        await waitFor(() => expect(button()).toBeEnabled());
        expect(paletteAvailability()).toBe(true);
        expect(states().at(-1)!.sequence).toBeGreaterThan(oldRequest.exportStateSequence);
        await act(async () => deliver({ ...oldRequest, documentVersion: version, requestId: 91 }));
        expect(mocks.showSaveDialog).toHaveBeenCalledTimes(dialogCount);

        mocks.showSaveDialog.mockResolvedValueOnce({ scheme: "file", fsPath: "/tmp/standalone-vector" });
        fireEvent.click(button());
        await waitFor(() => expect(writes()).toHaveLength(1));
        expect(requests()).toHaveLength(2);
        expect(mocks.showSaveDialog).toHaveBeenCalledTimes(dialogCount + 1);
        const request = requests().at(-1)!;
        expect(request).toMatchObject({ documentVersion: version, outputName: "Vector", format: "svg" });
        expect(request.payload.drawables).toEqual([expect.objectContaining({
          kind: "line", start: { x: 0, y: 0 }, end: { x: scenario === "formal edit" ? 20 : 10, y: 0 }
        })]);
        expect(writes()).toEqual([[{ path: "/tmp/standalone-vector.svg", payload: request.payload }]]);
        await Promise.all([...pending]);
        expect(bridgeErrors).toEqual([]);
      } finally {
        mounted.unmount();
        rust.dispose();
      }
    }, 30_000
  );

  it.each(["formal edit", "example-only error"] as const)(
    "requires saved Source for a valid PDF plan after %s",
    async scenario => {
      const source = [
        "nui 1",
        "group Piece {", "  line Seam = segment(start: (0, 0), end: (10, 0))", "}",
        "layout L {", "  place Piece(at: (0, 0))", "}",
        "print Paper(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 0)",
        "example {", "  line Trial = segment(start: (0, 1), end: (10, 1))", "}"
      ].join("\n");
      const document = documentFor("/tmp/saved-output.nui", "file:///tmp/saved-output.nui", source);
      const editor = editorFor(document);
      setup(false, editor, [document]);
      const panel = openOutputPreviewPanelFor(editor);
      const handle = messageHandlerFor(panel);
      await handle({ type: "webviewReady" });
      document.isDirty = true;
      document.version++;
      document.setSourceText(scenario === "formal edit"
        ? source.replace("(10, 0)", "(20, 0)")
        : source.replace("start: (0, 1)", "start: Missing.start"));
      emitDocumentChange(document);
      const documentVersion = document.version;
      const incarnationId = panel.incarnationId!;
      const proposal = {
        type: "outputPreviewExportAvailability", documentVersion, incarnationId,
        outputKey: "print:paper", format: "pdf", proposalId: 1
      };
      const state = () => panel.webview.postMessage.mock.calls.map(([message]) => message as ExtensionToVscodeMessage)
        .filter(message => message.type === "outputPreviewExportState").at(-1);
      if (scenario === "formal edit") await handle(proposal);
      await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion });
      if (scenario !== "formal edit") await handle(proposal);
      const saveRequired = "Save the Source before exporting.";
      commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();
      expect(mocks.showErrorMessage).toHaveBeenCalledWith(saveRequired);
      const request = {
        type: "outputPreviewExportRequest", requestId: 1, documentVersion, incarnationId,
        exportStateSequence: state()?.sequence ?? 0, outputKey: proposal.outputKey, format: "pdf",
        outputName: "Paper", payload: { version: 1, kind: "print" }
      };
      await handle(request);
      expect(mocks.showSaveDialog).not.toHaveBeenCalled();
      expect(mocks.rustProcesses.flatMap(process => process.exportOutput.mock.calls)).toEqual([]);
      expect(state()).toMatchObject({ dirty: true, acceptedProposalId: null });

      mocks.evaluateRust ??= async input => evaluationResultToPayload(evaluateElementsReference(input.elements));
      document.isDirty = false;
      for (const listener of mocks.documentSaveListeners) listener(document);
      expect(document.version).toBe(documentVersion);
      if (scenario === "example-only error") {
        await waitFor(() => expect(state()).toMatchObject({
          dirty: false, sourceValidity: "error", acceptedProposalId: null
        }));
        commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();
        expect(mocks.showErrorMessage).toHaveBeenCalledWith("Fix Source errors before exporting.");
        await handle({ ...request, requestId: 2, exportStateSequence: state()!.sequence });
        expect(mocks.showSaveDialog).not.toHaveBeenCalled();
        expect(mocks.rustProcesses.flatMap(process => process.exportOutput.mock.calls)).toEqual([]);
        return;
      }
      await waitFor(() => expect(state()).toMatchObject({ sourceValidity: "valid", acceptedProposalId: 1 }));
      const accepted = state()!;
      expect(accepted).toMatchObject({ dirty: false, acceptedProposalId: 1 });
      expect(mocks.executeCommand.mock.calls.filter(([, key]) => key === "nuinuiCAD.outputPreviewExportAvailable").at(-1))
        .toEqual(["setContext", "nuinuiCAD.outputPreviewExportAvailable", true]);
      await handle(request); // Old Webview dispatch is still invalid after saving.
      expect(mocks.showSaveDialog).not.toHaveBeenCalled();
      commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();
      expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "outputPreviewExport" }));

      mocks.showSaveDialog.mockImplementationOnce(async () => {
        document.isDirty = true; // Dirty-only change while the native dialog is open.
        emitDocumentChange(document, undefined, []);
        return { scheme: "file", fsPath: "/tmp/must-not-write" };
      });
      await handle({ ...request, requestId: 2, exportStateSequence: accepted.sequence });
      expect(mocks.showSaveDialog).toHaveBeenCalledTimes(1);
      expect(mocks.rustProcesses.flatMap(process => process.exportOutput.mock.calls)).toEqual([]);
      expect(mocks.executeCommand.mock.calls.filter(([, key]) => key === "nuinuiCAD.outputPreviewExportAvailable").at(-1))
        .toEqual(["setContext", "nuinuiCAD.outputPreviewExportAvailable", false]);
      document.isDirty = false;
      emitDocumentChange(document, undefined, []); // Clean without another Save event.
      const recovered = state()!;
      expect(recovered).toMatchObject({ documentVersion, dirty: false, acceptedProposalId: 1 });
      mocks.showSaveDialog.mockResolvedValueOnce({ scheme: "file", fsPath: "/tmp/recovered" });
      await handle({ ...request, requestId: 3, exportStateSequence: recovered.sequence });
      expect(mocks.showSaveDialog).toHaveBeenCalledTimes(2);
      expect(mocks.rustProcesses[0]?.exportOutput).toHaveBeenCalledExactlyOnceWith({
        path: "/tmp/recovered.pdf", payload: request.payload
      });
    }
  );

  it.each([true, false])("saves the current PDF on the first request with panel.active=%s", async (panelActive) => {
    const source = [
      "nui 1",
      "group Piece {", "  line Seam = segment(start: (0, 0), end: (10, 0))", "}",
      "layout L {", "  place Piece(at: (0, 0))", "}",
      "print Paper(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 0)"
    ].join("\n");
    const document = documentFor("/tmp/export-focus.nui", "file:///tmp/export-focus.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openOutputPreviewPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await messageHandlerFor(panel)({
      type: "outputPreviewExportAvailability",
      documentVersion: document.version,
      outputKey: "print:output-a",
      format: "pdf"
    });
    mocks.showSaveDialog.mockResolvedValue({ scheme: "file", fsPath: "/tmp/chosen", toString: () => "file:///tmp/chosen" });
    const payload = { version: 1, kind: "print" };
    // Hold native panel activation behind a tab that VS Code already identifies as Output Preview.
    expect(mocks.activeTabInput).toBeInstanceOf(mocks.TabInputWebview);
    panel.active = panelActive;

    await messageHandlerFor(panel)({
      type: "outputPreviewExportRequest",
      requestId: 4,
      documentVersion: document.version,
      outputKey: "print:output-a",
      outputName: "家庭用A4",
      format: "pdf",
      payload
    });

    expect(mocks.showSaveDialog).toHaveBeenCalledWith(expect.objectContaining({
      defaultUri: expect.objectContaining({ fsPath: "/tmp/export-focus_家庭用A4.pdf" }),
      filters: { "PDF document": ["pdf"] },
      saveLabel: "Export PDF"
    }));
    expect(mocks.rustProcesses[0]?.exportOutput).toHaveBeenCalledExactlyOnceWith({
      path: "/tmp/chosen.pdf",
      payload
    });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "outputPreviewExportResult",
      requestId: 4,
      status: "saved"
    });
    expect(mocks.showInformationMessage).toHaveBeenCalledWith("nuinuiCAD: Saved chosen.pdf.");
  });

  it.each(["Source tab", "Canvas tab", "unrelated tab", "hidden panel", "disposed panel", "other active Preview", "ambiguous Previews"] as const)(
    "rejects a retired/hidden toolbar request or unrelated/ambiguous Palette target: %s",
    async (scenario) => {
      setup();
      const editor = mocks.activeTextEditor!;
      const panel = openOutputPreviewPanelFor(editor);
      const document = editor.document;
      const handle = messageHandlerFor(panel);
      await handle({ type: "webviewReady" });
      await handle({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      await handle({
        type: "outputPreviewExportAvailability",
        documentVersion: document.version,
        outputKey: "svg:output",
        format: "svg"
      });

      if (scenario === "other active Preview" || scenario === "ambiguous Previews") {
        const otherDocument = documentFor("/tmp/other-export.nui", "file:///tmp/other-export.nui");
        const other = openOutputPreviewPanelFor(editorFor(otherDocument));
        mocks.textDocuments = [document, otherDocument];
        (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();
        other.active = scenario === "other active Preview";
      }
      panel.active = false;
      if (scenario === "Source tab") mocks.activeTabInput = new mocks.TabInputText(document.uri);
      if (scenario === "Canvas tab") mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.canvas");
      if (scenario === "unrelated tab") mocks.activeTabInput = new mocks.TabInputWebview("unrelated.webview");
      if (scenario === "hidden panel") panel.visible = false;
      if (scenario === "disposed panel") (panel.dispose as unknown as () => void)();

      panel.webview.postMessage.mockClear();
      if (scenario === "hidden panel" || scenario === "disposed panel") {
        await handle({
          type: "outputPreviewExportRequest",
          requestId: 1,
          documentVersion: document.version,
          outputKey: "svg:output",
          outputName: "Output",
          format: "svg",
          payload: { version: 1, kind: "svg" }
        });
        expect(mocks.showErrorMessage).toHaveBeenCalledWith(
          "nuinuiCAD: Output Preview changed. Review the current output and export again."
        );
      } else {
        commandHandlerFor("nuinuiCAD.exportCurrentOutput")?.();
        for (const rejected of mocks.panels) {
          expect(rejected.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({
            type: "outputPreviewExport"
          }));
        }
      }

      expect(mocks.showSaveDialog).not.toHaveBeenCalled();
      expect(mocks.rustProcesses.flatMap(process => process.exportOutput.mock.calls)).toEqual([]);
    }
  );

  it("cancels silently and never writes an output file", async () => {
    setup();
    const panel = openOutputPreviewPanelFor();
    const document = mocks.activeTextEditor!.document;
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await messageHandlerFor(panel)({
      type: "outputPreviewExportAvailability",
      documentVersion: document.version,
      outputKey: "svg:output-b",
      format: "svg"
    });
    mocks.showSaveDialog.mockResolvedValue(undefined);

    await messageHandlerFor(panel)({
      type: "outputPreviewExportRequest",
      requestId: 5,
      documentVersion: document.version,
      outputKey: "svg:output-b",
      outputName: "型紙SVG",
      format: "svg",
      payload: { version: 1, kind: "svg" }
    });

    expect(mocks.rustProcesses.flatMap(process => process.exportOutput.mock.calls)).toEqual([]);
    expect(mocks.showInformationMessage).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "outputPreviewExportResult",
      requestId: 5,
      status: "cancelled"
    });
  });

  it("does not write when the document changes while the save dialog is open", async () => {
    setup();
    const panel = openOutputPreviewPanelFor();
    const document = mocks.activeTextEditor!.document;
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await messageHandlerFor(panel)({
      type: "outputPreviewExportAvailability",
      documentVersion: document.version,
      outputKey: "print:output-a",
      format: "pdf"
    });
    let resolveDialog!: (value: unknown) => void;
    mocks.showSaveDialog.mockImplementation(() => new Promise((resolve) => { resolveDialog = resolve; }));
    const exportRequest = messageHandlerFor(panel)({
      type: "outputPreviewExportRequest",
      requestId: 6,
      documentVersion: document.version,
      outputKey: "print:output-a",
      outputName: "A",
      format: "pdf",
      payload: { version: 1, kind: "print" }
    });

    await waitFor(() => expect(mocks.showSaveDialog).toHaveBeenCalledOnce());
    document.version += 1;
    document.setSourceText("nui 1\n// changed\n");
    emitDocumentChange(document);
    resolveDialog({ scheme: "file", fsPath: "/tmp/stale.pdf", toString: () => "file:///tmp/stale.pdf" });
    await exportRequest;

    expect(mocks.rustProcesses.flatMap(process => process.exportOutput.mock.calls)).toEqual([]);
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: Output Preview changed while the save dialog was open. Export again."
    );
  });

  it("fails closed for stale Output Preview source-navigation requests", async () => {
    setup();
    const panel = openOutputPreviewPanelFor();
    const document = mocks.activeTextEditor!.document;
    await messageHandlerFor(panel)({
      type: "outputPreviewSourceNavigation",
      documentVersion: document.version - 1,
      range: { from: 0, to: 4 }
    });

    expect(mocks.showTextDocument).not.toHaveBeenCalled();
  });

  it("routes a current Output Preview place commit through one native WorkspaceEdit", async () => {
    const source = "nui 1\nvalue: 10\n";
    const document = documentFor("/tmp/place.nui", "file:///tmp/place.nui", source);
    const editor = editorFor(document);
    setup(false, editor);
    const panel = openOutputPreviewPanelFor(editor);
    const valueStart = source.indexOf("10");
    mocks.applyEdit.mockResolvedValue(true);

    await messageHandlerFor(panel)({
      type: "outputPreviewPlaceCommit",
      documentVersion: document.version,
      normalizedSourceSnapshot: source,
      statementRange: { from: source.indexOf("value:"), to: source.length - 1 },
      patches: [{
        range: { from: valueStart, to: valueStart + 2 },
        expectedText: "10",
        replacement: "20"
      }]
    });

    expect(mocks.applyEdit).toHaveBeenCalledTimes(1);
    expect(mocks.workspaceEdits).toHaveLength(1);
    expect(mocks.workspaceEdits[0]?.replacements).toHaveLength(1);
    expect(mocks.workspaceEdits[0]?.replacements[0]).toMatchObject({
      uri: document.uri,
      replacement: "20"
    });
  });

  it("disposes all matching sessions when the source document closes", () => {
    setup();
    const canvas = openPanelFor();
    const preview = openOutputPreviewPanelFor();

    emitDocumentClose(mocks.activeTextEditor!.document);

    expect(canvas.dispose).toHaveBeenCalledTimes(1);
    expect(preview.dispose).toHaveBeenCalledTimes(1);
  });

  it("does not create a panel during normal startup, then uses the command path", () => {
    setup();

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();
    expect(mocks.registerCommand).toHaveBeenCalledWith("nuinuiCAD.openCanvas", expect.any(Function));
    commandHandlerFor("nuinuiCAD.openCanvas")?.();
    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(1);
  });

  it("uses the production canvas view type and a unique document title", () => {
    const document = documentFor("/tmp/front.nui", "file:///tmp/front.nui");
    setup(false, editorFor(document));
    const panel = openPanelFor();

    expect(mocks.createWebviewPanel.mock.calls[0]?.[0]).toBe("nuinuiCAD.canvas");
    expect(panel.title).toBe("front.nui — nuinuiCAD");
  });

  it("publishes evaluated string image paths from the host snapshot rather than a Webview evaluation request", async () => {
    const sourceText = 'nui 1\nconst Path: string = "./bound.png"\nimage Ref = image(source: Path, origin: (0, 0))';
    setup(false, editorFor(documentFor("/tmp/front.nui", "file:///tmp/front.nui", sourceText)));
    const panel = openPanelFor();
    panel.webview.asWebviewUri = (uri) => `https://file.vscode-resource.test${new URL(String(uri)).pathname}`;
    await messageHandlerFor(panel)({ type: "rustEvaluationRequest", id: 0, input: { forgedImagePath: "/private/outside.png" } });
    const process = mocks.rustProcesses[0]!;
    const compiled = createLanguageAnalysisSession(sourceText).runtimeEvaluationSnapshot()!.compiled;
    process.request.mockResolvedValue(evaluationResultToPayload(evaluateElementsReference(compiled.document.elements,
      buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }))));
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await vi.waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "replaceTextDocument", sourceText, documentVersion: 1,
      imageResources: { "./bound.png": "https://file.vscode-resource.test/tmp/bound.png" }
    })));
    expect(process.request).toHaveBeenCalledTimes(2);
    expect(process.request.mock.calls[1]?.[0]).not.toHaveProperty("forgedImagePath");
    expect(panel.webview.options.localResourceRoots?.map(String)).toEqual(["extension/dist", "file:///tmp"]);
  });

  it("publishes document-relative image resources and authorizes their Webview origin", async () => {
    const sourceText = 'nui 1\nimage Ref = image(source: "./reference.png", origin: (0, 0))';
    setup(false, editorFor(documentFor("/tmp/front.nui", "file:///tmp/front.nui", sourceText)));
    const panel = openPanelFor();
    panel.webview.asWebviewUri = (uri) => `https://file.vscode-resource.test${new URL(String(uri)).pathname}`;
    await messageHandlerFor(panel)({ type: "webviewReady" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "replaceTextDocument",
      sourceText,
      imageResources: { "./reference.png": "https://file.vscode-resource.test/tmp/reference.png" }
    }));
    expect(panel.webview.html).toContain("img-src csp blob: data:;");
    expect(panel.webview.html).toContain("default-src 'none';");
    expect(panel.webview.html).toMatch(/script-src 'nonce-[^']+';/);
    expect(panel.webview.html).not.toContain("'unsafe-inline'");
    expect(panel.webview.options.localResourceRoots?.map(String)).toEqual(["extension/dist", "file:///tmp"]);

    const document = mocks.activeTextEditor!.document;
    document.version = 2;
    document.setSourceText(sourceText + "\nimage Broken = image(");
    emitDocumentChange(document);
    const latestText = () => panel.webview.postMessage.mock.calls.map(([message]) => message)
      .filter((message) => message.type === "commitText").at(-1);
    expect(latestText()).toMatchObject({ documentVersion: 2, imageResources: { "./reference.png": "https://file.vscode-resource.test/tmp/reference.png" } });
    document.version = 3;
    document.setSourceText(sourceText.replace("reference.png", "next.webp"));
    emitDocumentChange(document);
    expect(latestText()).toMatchObject({ documentVersion: 3, imageResources: { "./next.webp": "https://file.vscode-resource.test/tmp/next.webp" } });
    expect(latestText().imageResources).not.toHaveProperty("./reference.png");
    document.version = 4;
    document.setSourceText(sourceText);
    emitDocumentChange(document, 1);
    expect(latestText()).toMatchObject({ documentVersion: 4, reason: "undo", imageResources: { "./reference.png": "https://file.vscode-resource.test/tmp/reference.png" } });
    await messageHandlerFor(panel)({ type: "canvasImageResources", sourcePaths: ["/etc/private.png"], documentVersion: 4 });
    expect(panel.webview.options.localResourceRoots?.map(String)).toEqual(["extension/dist", "file:///tmp"]);
  });

  it("#1654 cold-opens and reopens an imported-instance Canvas through graph-owned image authority", async () => {
    const document = documentFor("/tmp/front_import_instance.nui", "file:///tmp/front_import_instance.nui", issue1654CaseCSource);
    const editor = editorFor(document);
    const snapshot = await issue1654GraphSnapshotFor(document);
    const diagnostics = imageGraphDiagnosticsFor(snapshot);
    const authorityCheck = vi.fn(async () => true);
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => diagnostics),
      onDiagnosticsChanged: vi.fn(),
      languageSemanticSnapshotFor: vi.fn(async () => snapshot),
      isSavedGraphSnapshotCurrent: authorityCheck
    };
    setup(false, editor);

    const assertPublishedRootImage = async (panel: TestPanel) => {
      panel.webview.asWebviewUri = (uri) => `https://file.vscode-resource.test${new URL(String(uri)).pathname}`;
      await messageHandlerFor(panel)({ type: "webviewReady" });
      await vi.waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "replaceTextDocument",
        sourceText: issue1654CaseCSource,
        documentVersion: 1,
        imageResources: { "./reference.png": "https://file.vscode-resource.test/tmp/reference.png" }
      })));
      expect(panel.webview.options.localResourceRoots?.map(String)).toEqual(["extension/dist", "file:///tmp"]);
      const publications = panel.webview.postMessage.mock.calls.map(([message]) => message)
        .filter((message) => message.type === "replaceTextDocument");
      expect(publications[0]?.imageResources ?? {}).toEqual({});
      expect(canvasImageSourceUrl("./reference.png", publications.at(-1)?.imageResources ?? {}))
        .toBe("https://file.vscode-resource.test/tmp/reference.png");
    };

    const firstPanel = openPanelFor(editor);
    await assertPublishedRootImage(firstPanel);
    expect(authorityCheck).toHaveBeenCalledWith(document, diagnostics.snapshot);

    firstPanel.dispose();
    const reopenedPanel = openPanelFor(editor);
    await assertPublishedRootImage(reopenedPanel);
  });

  it("#1654 keeps graph-owned image grants through same-panel edits, Undo and Redo", async () => {
    const document = documentFor("/tmp/front_import_instance.nui", "file:///tmp/front_import_instance.nui", issue1654CaseCSource);
    const editor = editorFor(document);
    let snapshot = await issue1654GraphSnapshotFor(document);
    let diagnostics = imageGraphDiagnosticsFor(snapshot);
    const authorityCheck = vi.fn(async () => true);
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => diagnostics),
      onDiagnosticsChanged: vi.fn(),
      languageSemanticSnapshotFor: vi.fn(async () => snapshot),
      isSavedGraphSnapshotCurrent: authorityCheck
    };
    setup(false, editor);
    const panel = openPanelFor(editor);
    panel.webview.asWebviewUri = (uri) => `https://file.vscode-resource.test${new URL(String(uri)).pathname}`;
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await vi.waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "replaceTextDocument",
      documentVersion: 1,
      imageResources: { "./reference.png": "https://file.vscode-resource.test/tmp/reference.png" }
    })));

    document.version = 2;
    document.setSourceText(issue1654CaseC2Source);
    emitDocumentChange(document);
    const commitFor = (version: number) => panel.webview.postMessage.mock.calls.map(([message]) => message)
      .filter((message) => message.type === "commitText" && message.documentVersion === version).at(-1);
    expect(commitFor(2)).toMatchObject({
      reason: "edit",
      imageResources: { "./reference.png": "https://file.vscode-resource.test/tmp/reference.png" }
    });

    document.version = 3;
    document.setSourceText(issue1654CaseCSource);
    snapshot = await issue1654GraphSnapshotFor(document, issue1654CaseCSource, 3, 43);
    diagnostics = imageGraphDiagnosticsFor(snapshot);
    emitDocumentChange(document, 2);
    expect(commitFor(3)).toMatchObject({
      reason: "redo",
      imageResources: { "./reference.png": "https://file.vscode-resource.test/tmp/reference.png" }
    });
    await vi.waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "replaceTextDocument",
      documentVersion: 3,
      imageResources: { "./reference.png": "https://file.vscode-resource.test/tmp/reference.png" }
    })));

    document.version = 4;
    document.setSourceText(issue1654CaseC2Source);
    emitDocumentChange(document, 1);
    expect(commitFor(4)).toMatchObject({
      reason: "undo",
      imageResources: { "./reference.png": "https://file.vscode-resource.test/tmp/reference.png" }
    });
    expect(authorityCheck).toHaveBeenCalledWith(document, diagnostics.snapshot);
  });

  it("#1654 rejects stale graph completions after source edits, dependency invalidation and invalid graphs", async () => {
    const document = documentFor("/tmp/front_import_instance.nui", "file:///tmp/front_import_instance.nui", issue1654CaseCSource);
    const editor = editorFor(document);
    const staleSnapshot = await issue1654GraphSnapshotFor(document, issue1654CaseCSource, 1, 51);
    let resolveStale!: (snapshot: Awaited<ReturnType<typeof issue1654GraphSnapshotFor>>) => void;
    const pendingStale = new Promise<Awaited<ReturnType<typeof issue1654GraphSnapshotFor>>>((resolve) => {
      resolveStale = resolve;
    });
    let currentSnapshot: Awaited<ReturnType<typeof issue1654GraphSnapshotFor>> | null = null;
    let diagnostics = imageGraphDiagnosticsFor(staleSnapshot);
    const authorityCheck = vi.fn(async () => false);
    const semanticSnapshotFor = vi.fn()
      .mockReturnValueOnce(pendingStale)
      .mockImplementationOnce(async () => currentSnapshot)
      .mockResolvedValueOnce(null);
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => diagnostics),
      onDiagnosticsChanged: vi.fn(),
      languageSemanticSnapshotFor: semanticSnapshotFor,
      isSavedGraphSnapshotCurrent: authorityCheck
    };
    setup(false, editor);
    const panel = openPanelFor(editor);
    panel.webview.asWebviewUri = (uri) => `https://file.vscode-resource.test${new URL(String(uri)).pathname}`;
    await messageHandlerFor(panel)({ type: "webviewReady" });

    const editedSource = issue1654CaseC2Source.replace("./reference.png", "./edited.png");
    document.version = 2;
    document.setSourceText(editedSource);
    emitDocumentChange(document);
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "commitText",
      documentVersion: 2,
      imageResources: { "./edited.png": "https://file.vscode-resource.test/tmp/edited.png" }
    }));

    resolveStale(staleSnapshot);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(authorityCheck).not.toHaveBeenCalled();
    expect(panel.webview.postMessage.mock.calls.map(([message]) => message).some((message) =>
      message.type === "replaceTextDocument" && message.documentVersion === 1 &&
      message.imageResources?.["./reference.png"] !== undefined
    )).toBe(false);

    document.version = 3;
    document.setSourceText(issue1654CaseCSource);
    currentSnapshot = await issue1654GraphSnapshotFor(document, issue1654CaseCSource, 3, 53);
    diagnostics = imageGraphDiagnosticsFor(currentSnapshot);
    emitDocumentChange(document);
    await vi.waitFor(() => expect(authorityCheck).toHaveBeenCalledWith(document, diagnostics.snapshot));
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "commitText",
      documentVersion: 3,
      imageResources: { "./edited.png": "https://file.vscode-resource.test/tmp/edited.png" }
    }));
    expect(panel.webview.postMessage.mock.calls.map(([message]) => message).some((message) =>
      message.type === "replaceTextDocument" && message.documentVersion === 3 &&
      message.imageResources?.["./reference.png"] !== undefined
    )).toBe(false);

    document.version = 4;
    document.setSourceText(issue1654CaseCSource);
    emitDocumentChange(document);
    await vi.waitFor(() => expect(semanticSnapshotFor).toHaveBeenCalledTimes(3));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(authorityCheck).toHaveBeenCalledTimes(1);
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "commitText",
      documentVersion: 4,
      imageResources: { "./edited.png": "https://file.vscode-resource.test/tmp/edited.png" }
    }));
  });

  it("#1654 does not publish an outstanding graph grant after panel close and document switch", async () => {
    const document = documentFor("/tmp/front_import_instance.nui", "file:///tmp/front_import_instance.nui", issue1654CaseCSource);
    const editor = editorFor(document);
    const snapshot = await issue1654GraphSnapshotFor(document);
    let resolveSnapshot!: (value: typeof snapshot) => void;
    const pendingSnapshot = new Promise<typeof snapshot>((resolve) => { resolveSnapshot = resolve; });
    const diagnostics = imageGraphDiagnosticsFor(snapshot);
    const authorityCheck = vi.fn(async () => true);
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => diagnostics),
      onDiagnosticsChanged: vi.fn(),
      languageSemanticSnapshotFor: vi.fn(async () => pendingSnapshot),
      isSavedGraphSnapshotCurrent: authorityCheck
    };
    setup(false, editor);
    const closedPanel = openPanelFor(editor);
    closedPanel.webview.asWebviewUri = (uri) => `https://file.vscode-resource.test${new URL(String(uri)).pathname}`;
    await messageHandlerFor(closedPanel)({ type: "webviewReady" });
    const closedPanelMessageCount = closedPanel.webview.postMessage.mock.calls.length;
    closedPanel.dispose();

    const otherSource = 'nui 1\nimage Other = image(source: "./other.png", origin: (0, 0))';
    const otherDocument = documentFor("/tmp/other.nui", "file:///tmp/other.nui", otherSource);
    const otherPanel = openPanelFor(editorFor(otherDocument));
    otherPanel.webview.asWebviewUri = (uri) => `https://file.vscode-resource.test${new URL(String(uri)).pathname}`;
    await messageHandlerFor(otherPanel)({ type: "webviewReady" });
    const otherPanelMessages = otherPanel.webview.postMessage.mock.calls.map(([message]) => message);
    expect(otherPanelMessages).toContainEqual(expect.objectContaining({
      type: "replaceTextDocument",
      sourceText: otherSource,
      imageResources: { "./other.png": "https://file.vscode-resource.test/tmp/other.png" }
    }));

    resolveSnapshot(snapshot);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(closedPanel.webview.postMessage.mock.calls).toHaveLength(closedPanelMessageCount);
    expect(otherPanel.webview.postMessage.mock.calls.map(([message]) => message).some((message) =>
      message.sourceText === issue1654CaseCSource || message.imageResources?.["./reference.png"] !== undefined
    )).toBe(false);
    expect(authorityCheck).not.toHaveBeenCalled();
  });

  it("marks the Canvas Webview body with its host-specific layout class", () => {
    setup();
    const panel = openPanelFor();

    expect(panel.webview.html).toContain('<body class="vscode-canvas-webview">');
    expect(panel.webview.html).toContain('<html lang="en" data-nuinui-surface="canvas">');
  });

  it("attaches the production Canvas Webview to the shared editable-focus owner", () => {
    const attachment = disposable();
    const webviewEditableFocusContext = {
      attach: vi.fn(() => ({ ...attachment, setHostFocused: vi.fn() })),
      dispose: vi.fn()
    } satisfies WebviewEditableFocusContext;
    setup(false, editorFor(), undefined, webviewEditableFocusContext);
    const panel = openPanelFor();

    expect(webviewEditableFocusContext.attach).toHaveBeenCalledWith(panel.webview);
    panel.dispose();
    expect(attachment.dispose).toHaveBeenCalledTimes(1);
  });

  it("reuses and reveals the existing panel when the same document command runs twice", () => {
    setup();
    const panel = openPanelFor();
    mocks.activeTabInput = new mocks.TabInputText(mocks.activeTextEditor!.document.uri);
    commandHandlerFor("nuinuiCAD.openCanvas")?.();

    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(1);
    expect(panel.reveal).toHaveBeenCalledWith(2);
  });

  it("routes Canvas command palette commands to the active Canvas webview", () => {
    setup();
    const panel = openPanelFor();
    mocks.activeTabInput = new mocks.TabInputWebview("mainThreadWebview-nuinuiCAD.canvas");

    for (const command of [
      "nuinuiCAD.clearCanvasSelection",
      "nuinuiCAD.selectParentGroup",
      "nuinuiCAD.selectInstance",
      "nuinuiCAD.resetCanvasView",
      "nuinuiCAD.fitDrawing",
      "nuinuiCAD.toggleCanvasPointNames",
      "nuinuiCAD.toggleCanvasGeometryNames",
      "nuinuiCAD.toggleCanvasDirectionArrows",
      "nuinuiCAD.toggleCanvasElementNames",
      "nuinuiCAD.toggleCanvasPoints",
      "nuinuiCAD.duplicateAsSnapshot"
    ]) {
      commandHandlerFor(command)?.();
    }

    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "clearCanvasSelection" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "selectParentGroup" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "selectInstance" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "resetCanvasView" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "fitDrawing" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "toggleCanvasPointNames" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "toggleCanvasGeometryNames" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "toggleCanvasDirectionArrows" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "toggleCanvasElementNames" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "toggleCanvasPoints" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasCommand", commandId: "duplicateAsSnapshot",
      hostDocumentUri: mocks.activeTextEditor!.document.uri.toString(), sourcePosition: null
    });
  });

  it("routes the explicit cursor of the Canvas document to Duplicate as Snapshot (#1716)", async () => {
    const uri = "file:///tmp/snapshot-cursor.nui";
    const source = "nui 1\n// insert here\npoint P = coordinate(x: 1, y: 2)\n";
    const document = documentFor("/tmp/snapshot-cursor.nui", uri, source);
    const editor = editorFor(document);
    setup(false, editor);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor, kind: 1 });

    const other = documentFor("/tmp/other.nui", "file:///tmp/other.nui", "nui 1\n");
    other.languageId = "nui";
    const otherEditor = editorFor(other);
    otherEditor.selection.active.line = 0;
    otherEditor.selection.active.character = 3;
    for (const listener of mocks.selectionChangeListeners) listener({ textEditor: otherEditor, kind: 2 });

    mocks.activeTabInput = new mocks.TabInputWebview("mainThreadWebview-nuinuiCAD.canvas");
    commandHandlerFor("nuinuiCAD.duplicateAsSnapshot")?.();

    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasCommand",
      commandId: "duplicateAsSnapshot",
      hostDocumentUri: uri,
      sourcePosition: { documentVersion: 1, line: 1, character: 0 }
    });

    document.version = 2;
    emitDocumentChange(document);
    panel.webview.postMessage.mockClear();
    commandHandlerFor("nuinuiCAD.duplicateAsSnapshot")?.();
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasCommand", commandId: "duplicateAsSnapshot", hostDocumentUri: uri, sourcePosition: null
    });
  });

  it("accepts the direct Canvas TabInputWebview representation", () => {
    setup();
    const panel = openPanelFor();

    commandHandlerFor("nuinuiCAD.clearCanvasSelection")?.();

    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasCommand",
      commandId: "clearCanvasSelection"
    });
  });

  it("routes Canvas Undo/Redo to the active Canvas webview", () => {
    setup();
    const panel = openPanelFor();

    commandHandlerFor("nuinuiCAD.canvasUndo")?.();
    commandHandlerFor("nuinuiCAD.canvasRedo")?.();

    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "undo" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "redo" });
  });

  it.each(["undo", "redo"] as const)("uses the requested Canvas history direction when the native change has no explicit reason (%s)", async (direction) => {
    const document = documentFor("/tmp/history.nui", "file:///tmp/history.nui");
    const editor = editorFor(document);
    setup(false, editor);
    const panel = openPanelFor(editor);
    mocks.showTextDocument.mockResolvedValue(editor);
    mocks.executeCommand.mockImplementation(async (command: string) => {
      if (command === "setContext") return;
      expect(command).toBe(direction);
      document.version = 2;
      document.setSourceText(`nui 1\n// native ${direction}\n`);
      emitDocumentChange(document);
    });

    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({
      type: "canvasHistoryRequest",
      direction,
      expectedDocumentVersion: 1
    });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: 2 });

    expect(mocks.showTextDocument).toHaveBeenCalledWith(document, expect.objectContaining({
      preserveFocus: false,
      preview: false
    }));
    expect(mocks.executeCommand).toHaveBeenCalledWith(direction);
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "commitText",
      documentVersion: 2,
      reason: direction
    }));
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasHistoryResult",
      direction,
      status: "completed",
      documentVersion: 2
    });
    expect(panel.reveal).toHaveBeenCalledWith(2, false);
  });

  it.each(["undo", "redo"] as const)("waits for a delayed native Canvas %s change event before completing history", async (direction) => {
    const document = documentFor("/tmp/history.nui", "file:///tmp/history.nui");
    const editor = editorFor(document);
    setup(false, editor);
    const panel = openPanelFor(editor);
    mocks.showTextDocument.mockResolvedValue(editor);
    mocks.executeCommand.mockImplementation(async (command: string) => {
      if (command === "setContext") return;
      expect(command).toBe(direction);
      document.version = 2;
      document.setSourceText(`nui 1\n// native ${direction}\n`);
    });

    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({
      type: "canvasHistoryRequest",
      direction,
      expectedDocumentVersion: 1
    });

    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasHistoryResult" }));
    expect(panel.reveal).not.toHaveBeenCalled();

    emitDocumentChange(document);

    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasHistoryResult" }));
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: 2 });

    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "commitText",
      documentVersion: 2,
      reason: direction
    }));
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasHistoryResult",
      direction,
      status: "completed",
      documentVersion: 2
    });
    expect(panel.reveal).toHaveBeenCalledWith(2, false);
  });

  it("completes changed Canvas history before releasing a deferred free-point invocation", async () => {
    const document = documentFor("/tmp/history-free-point.nui", "file:///tmp/history-free-point.nui", "nui 1\n");
    const editor = editorFor(document);
    setup(false, editor);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor, kind: 1 });
    const modeRun = await coordinatePointCreationStartFor(panel);
    await acceptCoordinatePointCreationStart(panel, modeRun);
    mocks.showTextDocument.mockResolvedValue(editor);
    mocks.executeCommand.mockImplementation(async (command: string) => {
      if (command === "setContext") return;
      if (command === "undo") {
        document.version = 2;
        document.setSourceText("nui 1\n// undone\n");
        emitDocumentChange(document);
      }
    });

    await messageHandlerFor(panel)({
      type: "canvasHistoryRequest",
      direction: "undo",
      expectedDocumentVersion: 1
    });
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasHistoryResult" }));

    panel.webview.postMessage.mockClear();
    await messageHandlerFor(panel)({
      type: "canvasCoordinatePointCreationClick",
      modeRunId: modeRun.requestId,
      documentVersion: 2,
      pointer: { x: 24, y: -13 }
    });
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasFreePointAtPointer"
    }));

    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: 2 });

    const messages = panel.webview.postMessage.mock.calls.map(([message]) => message);
    const historyResultIndex = messages.findIndex((message) => message?.type === "canvasHistoryResult");
    const freePointIndex = messages.findIndex((message) => message?.type === "canvasFreePointAtPointer");
    expect(historyResultIndex).toBeGreaterThanOrEqual(0);
    expect(freePointIndex).toBeGreaterThan(historyResultIndex);
    expect(mocks.showTextDocument).toHaveBeenCalledTimes(1);
  });

  it.each(["undo", "redo"] as const)("treats native Canvas %s with no document version change as a completed no-op", async (direction) => {
    const document = documentFor("/tmp/history.nui", "file:///tmp/history.nui");
    const editor = editorFor(document);
    setup(false, editor);
    const panel = openPanelFor(editor);
    mocks.showTextDocument.mockResolvedValue(editor);

    await messageHandlerFor(panel)({
      type: "canvasHistoryRequest",
      direction,
      expectedDocumentVersion: 1
    });

    expect(mocks.executeCommand).toHaveBeenCalledWith(direction);
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "replaceTextDocument" }));
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasHistoryResult",
      direction,
      status: "completed",
      documentVersion: 1
    });
    expect(panel.reveal).toHaveBeenCalledWith(2, false);
  });

  it("restores the Canvas panel when native history fails after source focus is transferred", async () => {
    const document = documentFor("/tmp/history.nui", "file:///tmp/history.nui");
    const editor = editorFor(document);
    setup(false, editor);
    const panel = openPanelFor(editor);
    mocks.showTextDocument.mockImplementation(async () => {
      panel.active = false;
      return editor;
    });
    panel.reveal.mockImplementation(() => {
      panel.active = true;
    });
    mocks.executeCommand.mockImplementation(async (command: string) => {
      if (command === "setContext") return;
      throw new Error("native history failed");
    });

    await messageHandlerFor(panel)({
      type: "canvasHistoryRequest",
      direction: "undo",
      expectedDocumentVersion: 1
    });

    expect(panel.reveal).toHaveBeenCalledWith(2, false);
    expect(mocks.executeCommand).not.toHaveBeenCalledWith("setContext", "nuinuiCAD.canvasHistoryHandoff", false);
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "replaceTextDocument" }));
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasHistoryResult",
      direction: "undo",
      status: "failed",
      documentVersion: 1
    });

    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();
    await vi.waitFor(() => expect(mocks.executeCommand).toHaveBeenCalledWith(
      "setContext",
      "nuinuiCAD.canvasHistoryHandoff",
      false
    ));
  });

  it("resyncs and never executes native history for a stale Canvas document version", async () => {
    setup();
    const panel = openPanelFor();

    await messageHandlerFor(panel)({
      type: "canvasHistoryRequest",
      direction: "redo",
      expectedDocumentVersion: 99
    });

    expect(
      mocks.executeCommand.mock.calls.filter(([command]) => command !== "setContext")
    ).toHaveLength(0);
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "replaceTextDocument",
      documentVersion: 1
    }));
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasHistoryResult",
      direction: "redo",
      status: "resynced",
      documentVersion: 1
    });
  });

  it("fails safely when no Canvas webview is active", () => {
    setup();
    const panel = openPanelFor();
    panel.active = false;

    commandHandlerFor("nuinuiCAD.fitDrawing")?.();

    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: No active Canvas is available. Open Canvas and try again."
    );
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasCommand" }));
  });

  it.each(["undo", "redo"] as const)("routes a second Canvas %s through the handoff session while native history is in flight", async (direction) => {
    const document = documentFor("/tmp/history.nui", "file:///tmp/history.nui");
    const editor = editorFor(document);
    setup(false, editor);
    const panel = openPanelFor(editor);
    let resolveNativeHistory!: () => void;
    const nativeHistory = new Promise<void>((resolve) => {
      resolveNativeHistory = resolve;
    });
    const historyCommand = direction === "undo" ? "nuinuiCAD.canvasUndo" : "nuinuiCAD.canvasRedo";
    mocks.showTextDocument.mockImplementation(async () => {
      panel.active = false;
      return editor;
    });
    panel.reveal.mockImplementation(() => {
      panel.active = true;
    });
    mocks.executeCommand.mockImplementation((command: string) => {
      if (command === "setContext") return Promise.resolve();
      if (command === direction) return nativeHistory;
      return Promise.resolve();
    });

    const firstRequest = messageHandlerFor(panel)({
      type: "canvasHistoryRequest",
      direction,
      expectedDocumentVersion: 1
    });
    await vi.waitFor(() => expect(mocks.executeCommand).toHaveBeenCalledWith(direction));

    const setContextTrueCall = mocks.executeCommand.mock.calls.find(([command, key, enabled]) =>
      command === "setContext" && key === "nuinuiCAD.canvasHistoryHandoff" && enabled === true
    );
    expect(setContextTrueCall).toBeDefined();
    const setContextTrueCallIndex = mocks.executeCommand.mock.calls.indexOf(setContextTrueCall!);
    expect(mocks.executeCommand.mock.invocationCallOrder[setContextTrueCallIndex]).toBeLessThan(mocks.showTextDocument.mock.invocationCallOrder[0]!);

    commandHandlerFor(historyCommand)?.();

    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: direction });

    mocks.showErrorMessage.mockClear();
    panel.webview.postMessage.mockClear();
    commandHandlerFor("nuinuiCAD.fitDrawing")?.();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: No active Canvas is available. Open Canvas and try again."
    );
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasCommand" }));

    resolveNativeHistory();
    await firstRequest;

    expect(panel.reveal).toHaveBeenCalledWith(2, false);
    expect(mocks.executeCommand).not.toHaveBeenCalledWith("setContext", "nuinuiCAD.canvasHistoryHandoff", false);

    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();
    await vi.waitFor(() => expect(mocks.executeCommand).toHaveBeenCalledWith(
      "setContext",
      "nuinuiCAD.canvasHistoryHandoff",
      false
    ));
  });

  it("clears the Canvas history handoff context when its session is disposed", async () => {
    const document = documentFor("/tmp/history.nui", "file:///tmp/history.nui");
    const editor = editorFor(document);
    setup(false, editor);
    const panel = openPanelFor(editor);
    let resolveNativeHistory!: () => void;
    const nativeHistory = new Promise<void>((resolve) => {
      resolveNativeHistory = resolve;
    });
    mocks.showTextDocument.mockImplementation(async () => {
      panel.active = false;
      return editor;
    });
    mocks.executeCommand.mockImplementation((command: string) => {
      if (command === "setContext") return Promise.resolve();
      if (command === "undo") return nativeHistory;
      return Promise.resolve();
    });

    const firstRequest = messageHandlerFor(panel)({
      type: "canvasHistoryRequest",
      direction: "undo",
      expectedDocumentVersion: 1
    });
    await vi.waitFor(() => expect(mocks.executeCommand).toHaveBeenCalledWith(
      "setContext",
      "nuinuiCAD.canvasHistoryHandoff",
      true
    ));

    (panel.dispose as unknown as () => void)();
    await vi.waitFor(() => expect(mocks.executeCommand).toHaveBeenCalledWith(
      "setContext",
      "nuinuiCAD.canvasHistoryHandoff",
      false
    ));

    resolveNativeHistory();
    await firstRequest;
  });

  it.each(["nuinuiCAD.canvasUndo", "nuinuiCAD.canvasRedo"])("rejects %s when no Canvas is active and no history handoff exists", (command) => {
    setup();
    const panel = openPanelFor();
    panel.active = false;

    commandHandlerFor(command)?.();

    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: No active Canvas is available. Open Canvas and try again."
    );
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasCommand" }));
  });

  it("keeps two document sessions independent", () => {
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui");
    const documentB = documentFor("/tmp/b.nui", "file:///tmp/b.nui");
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    setup(false, editorA);
    const panelA = openPanelFor(editorA);
    mocks.activeTextEditor = editorB;
    mocks.visibleTextEditors = [editorB];
    mocks.textDocuments = [documentA, documentB];
    mocks.activeTabInput = new mocks.TabInputText(editorB.document.uri);
    commandHandlerFor("nuinuiCAD.openCanvas")?.();
    const panelB = mocks.panels[1]!;

    expect(panelA.title).toBe("a.nui — nuinuiCAD");
    expect(panelB.title).toBe("b.nui — nuinuiCAD");

    documentA.version = 2;
    documentA.setSourceText("nui 1\nA changed\n");
    emitDocumentChange(documentA);

    expect(mocks.panels).toHaveLength(2);
    expect(panelA.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "commitText", documentVersion: 2 }));
    expect(panelB.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "commitText" }));
  });

  it("invalidates every open Canvas and Output Preview session when the active VS Code theme changes", () => {
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui");
    const documentB = documentFor("/tmp/b.nui", "file:///tmp/b.nui");
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    setup(false, editorA);
    const panelA = openPanelFor(editorA);
    mocks.activeTextEditor = editorB;
    mocks.visibleTextEditors = [editorB];
    mocks.textDocuments = [documentA, documentB];
    mocks.activeTabInput = new mocks.TabInputText(editorB.document.uri);
    commandHandlerFor("nuinuiCAD.openCanvas")?.();
    const panelB = mocks.panels[1]!;
    commandHandlerFor("nuinuiCAD.openOutputPreview")?.();
    const outputPreviewPanel = mocks.panels[2]!;

    const priorMessageCounts = [panelA, panelB, outputPreviewPanel].map(panel => panel.webview.postMessage.mock.calls.length);
    expect(mocks.activeColorThemeListeners).toHaveLength(1);
    mocks.activeColorThemeListeners[0]!();

    expect(panelA.webview.postMessage).toHaveBeenCalledWith({ type: "canvasThemeChanged", generation: 1 });
    expect(panelB.webview.postMessage).toHaveBeenCalledWith({ type: "canvasThemeChanged", generation: 1 });
    expect(outputPreviewPanel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasThemeChanged", generation: 1 });
    expect(panelA.webview.postMessage).toHaveBeenCalledTimes(priorMessageCounts[0]! + 1);
    expect(panelB.webview.postMessage).toHaveBeenCalledTimes(priorMessageCounts[1]! + 1);
    expect(outputPreviewPanel.webview.postMessage).toHaveBeenCalledTimes(priorMessageCounts[2]! + 1);
  });

  it("adds directory context to all sessions when basenames collide", () => {
    const documentA = documentFor("/workspace/patterns/front.nui", "file:///workspace/patterns/front.nui");
    const documentB = documentFor("/workspace/archive/front.nui", "file:///workspace/archive/front.nui");
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    mocks.asRelativePath.mockImplementation((uri: { toString: () => string }) =>
      uri.toString().replace("file:///workspace/", "")
    );
    setup(false, editorA);
    const panelA = openPanelFor(editorA);
    mocks.activeTextEditor = editorB;
    mocks.visibleTextEditors = [editorA, editorB];
    mocks.textDocuments = [documentA, documentB];
    mocks.activeTabInput = new mocks.TabInputText(editorB.document.uri);
    commandHandlerFor("nuinuiCAD.openCanvas")?.();
    const panelB = mocks.panels[1]!;

    expect(panelA.title).toBe("patterns/front.nui — nuinuiCAD");
    expect(panelB.title).toBe("archive/front.nui — nuinuiCAD");
    expect(mocks.asRelativePath).toHaveBeenCalledWith(documentA.uri, true);
    expect(mocks.asRelativePath).toHaveBeenCalledWith(documentB.uri, true);
  });

  it.each([false, true])("#2028 R1 routes Canvas commands when native disposal=%s", async shouldDispose => {
    const a = documentFor("/workspace/patterns/front.nui", "file:///workspace/patterns/front.nui");
    const b = documentFor("/workspace/archive/front.nui", "file:///workspace/archive/front.nui");
    const editorA = editorFor(a), editorB = editorFor(b);
    mocks.asRelativePath.mockImplementation((uri: { toString: () => string }) =>
      uri.toString().replace("file:///workspace/", "")
    );
    setup(false, editorA, [a, b]);
    const panelA = openPanelFor(editorA);
    const open = (editor: TestEditor) => {
      mocks.activeTextEditor = editor;
      mocks.visibleTextEditors = [editorA, editorB];
      mocks.textDocuments = [a, b];
      mocks.activeTabInput = new mocks.TabInputText(editor.document.uri);
      commandHandlerFor("nuinuiCAD.openCanvas")?.();
      return mocks.panels.at(-1)!;
    };
    const panelB = open(editorB);
    await publishCanvasObservation(panelA, canvasObservationSnapshotFor(a.version));
    await publishCanvasObservation(panelB, canvasObservationSnapshotFor(b.version));
    expect(panelA.title).toBe("patterns/front.nui — nuinuiCAD");
    expect(panelB.title).toBe("archive/front.nui — nuinuiCAD");
    panelA.active = true;
    panelB.active = false;
    panelB.visible = false;
    mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.canvas");
    const native = enforceNativePanelLifetime(panelA);
    native.access.mockClear();

    if (shouldDispose) {
      (panelA.dispose as unknown as () => void)();
      expect(native.access).not.toHaveBeenCalled();
      expect(vscodeObservationState.snapshot().documents.find(item => item.documentUri === a.uri.toString())?.canvas)
        .toBeNull();
      expect(panelB.title).toBe("front.nui — nuinuiCAD");
    } else {
      expect(vscodeObservationState.snapshot().documents.find(item => item.documentUri === a.uri.toString())?.canvas)
        .not.toBeNull();
      expect(panelA.title).toBe("patterns/front.nui — nuinuiCAD");
      panelA.active = false;
    }

    panelB.active = true;
    panelB.visible = true;
    mocks.activeTextEditor = editorB;
    emitTabsChange();
    emitTabGroupsChange();
    emitActiveEditorChange(editorB);
    b.version = 2;
    b.setSourceText("nui 1\n// live B change\n");
    emitDocumentChange(b);
    expect(panelB.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "commitText", sourceText: b.getText(), documentVersion: 2
    }));
    if (shouldDispose) {
      const replacement = open(editorA);
      expect(replacement === panelA).toBe(false);
      native.lateDispose();
      expect(open(editorA) === replacement).toBe(true);
      a.version = 2;
      a.setSourceText("nui 1\n// replacement A change\n");
      emitDocumentChange(a);
      expect(replacement.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "commitText", sourceText: a.getText(), documentVersion: 2
      }));
      expect(native.access).not.toHaveBeenCalled();
    }
  });

  it("#2096 keeps Canvas panel identity across reveal and isolates fresh panels from other surfaces", () => {
    const a = documentFor("/tmp/2096-a.nui", "file:///tmp/2096-a.nui", "nui 1");
    const b = documentFor("/tmp/2096-b.nui", "file:///tmp/2096-b.nui", "nui 1");
    a.languageId = b.languageId = "nui";
    const editorA = editorFor(a), editorB = editorFor(b);
    setup(false, editorA, [a, b]);
    const canvasA = openPanelFor(editorA);
    const previewA = openOutputPreviewPanelFor(editorA);
    const canvasB = openPanelFor(editorB);
    const showA = () => {
      mocks.activeTextEditor = editorA;
      mocks.activeTabInput = new mocks.TabInputText(a.uri);
      commandHandlerFor("nuinuiCAD.openCanvas")!();
    };
    const native = enforceNativePanelLifetime(canvasA);
    canvasA.active = false;
    canvasA.visible = false;
    showA();
    expect(mocks.panels).toEqual([canvasA, previewA, canvasB]);
    expect(canvasA.reveal).toHaveBeenCalled();

    canvasA.dispose();
    showA();
    const freshA = mocks.panels.at(-1);
    expect(mocks.panels).toHaveLength(4);
    expect(freshA !== canvasA).toBe(true);
    native.lateDispose();
    showA();
    expect(mocks.panels).toHaveLength(4);
    expect(freshA?.reveal).toHaveBeenCalled();
    expect(previewA.dispose).not.toHaveBeenCalled();
    expect(canvasB.dispose).not.toHaveBeenCalled();
  });

  it("#2028 R2 keeps the imported graph and live providers healthy through save, Canvas close, and Source reopen", async () => {
    const directory = await mkdtemp(join(tmpdir(), "nui-2028-"));
    const rootPath = join(directory, "main.nui");
    const libPath = join(directory, "library.nui");
    const source = [
      "nui 1", 'import "./library.nui" as lib', "instance Piece = lib::Stamp()",
      "style ProbeInk {", "  color: accent,", "}",
      "point Probe[ProbeInk] = coordinate(x: 3, y: 4)"
    ].join("\n");
    const librarySource = "nui 1\nexport module Stamp() {\n  export point Tip = coordinate(x: 1, y: 2)\n}\n";
    await Promise.all([writeFile(rootPath, source), writeFile(libPath, librarySource)]);
    const a = documentFor(rootPath, `file://${rootPath}`, source);
    const b = documentFor(libPath, `file://${libPath}`, librarySource);
    a.languageId = "nui";
    b.languageId = "nui";
    const editorA = editorFor(a), editorB = editorFor(b);
    let hover: vscode.HoverProvider | undefined;
    mocks.registerHoverProvider = (_selector, provider) => { hover = provider; return disposable(); };
    const host = createVscodeModuleMultiDocumentHost();
    const context = setup(false, editorA, [a, b], undefined, () => host.start());
    const observations: string[] = [];
    const phases = observeVscodeMultiDocumentGraphPhases(event => {
      if (event.documentUri === a.uri.toString()) observations.push(event.name);
    });
    const show = (editor: TestEditor, command: string) => {
      mocks.activeTextEditor = editor;
      mocks.activeTabInput = new mocks.TabInputText(editor.document.uri);
      commandHandlerFor(command)?.();
      return mocks.panels.at(-1)!;
    };
    const currentGraph = async (document: TestDocument) => vi.waitFor(() => {
      expect(host.diagnosticsStateFor(document as unknown as vscode.TextDocument)).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: document.version,
        snapshot: { graph: { valid: true }, compiled: { document: expect.any(Object) } }
      });
    });
    const graphMessages = (panel: TestPanel) => panel.webview.postMessage.mock.calls.map(([message]) => message)
      .filter(message => message.type === "multiDocumentGraphPublication");
    try {
      const canvasA = show(editorA, "nuinuiCAD.openCanvas");
      const previewA = show(editorA, "nuinuiCAD.openOutputPreview");
      const canvasB = show(editorB, "nuinuiCAD.openCanvas");
      await messageHandlerFor(canvasA)({ type: "webviewReady" });
      await messageHandlerFor(previewA)({ type: "webviewReady" });
      await currentGraph(a);
      canvasA.active = false;
      canvasA.visible = false;
      const native = enforceNativePanelLifetime(canvasA);
      const staleMessage = rawMessageHandlerFor(canvasA);
      const staleViewState = canvasA.onDidChangeViewState.mock.calls[0]?.[0] as (() => void);
      native.access.mockClear();
      (canvasA.dispose as unknown as () => void)();
      expect(previewA.dispose).not.toHaveBeenCalled();
      expect(canvasB.dispose).not.toHaveBeenCalled();

      const revised = source.replace("x: 3", "x: 8");
      await writeFile(rootPath, revised);
      a.version += 1;
      a.setSourceText(revised);
      emitDocumentChange(a);
      for (const listener of mocks.documentSaveListeners) listener(a);
      await currentGraph(a);
      expect(graphMessages(previewA)).toEqual(expect.arrayContaining([
        expect.objectContaining({ status: "building", documentVersion: 2 }),
        expect.objectContaining({ status: "current", documentVersion: 2 })
      ]));
      expect(graphMessages(previewA)).not.toEqual(expect.arrayContaining([expect.objectContaining({ status: "unavailable" })]));
      expect(observations).toEqual(expect.arrayContaining(["graphBuildStarted", "currentGraphPrepared"]));

      const nextCanvasA = show(editorA, "nuinuiCAD.openCanvas");
      const sourceClose = enforceNativePanelLifetime(nextCanvasA);
      sourceClose.access.mockClear();
      mocks.textDocuments = [b];
      mocks.activeTextEditor = editorB;
      mocks.activeTabInput = new mocks.TabInputText(b.uri);
      emitDocumentClose(a);
      expect(canvasB.dispose).not.toHaveBeenCalled();

      const reopened = documentFor(rootPath, a.uri.toString(), revised);
      reopened.languageId = "nui";
      mocks.textDocuments = [b, reopened];
      const reopenedEditor = editorFor(reopened);
      emitDocumentOpen(reopened);
      const live = show(reopenedEditor, "nuinuiCAD.openCanvas");
      await messageHandlerFor(live)({ type: "webviewReady" });
      await currentGraph(reopened);
      native.lateDispose();
      sourceClose.lateDispose();
      staleViewState();
      await staleMessage({ type: "webviewReady", incarnationId: "retired-2028" });
      expect(show(reopenedEditor, "nuinuiCAD.openCanvas") === live).toBe(true);
      expect(graphMessages(live)).toEqual(expect.arrayContaining([expect.objectContaining({ status: "current" })]));
      expect(native.access).not.toHaveBeenCalled();
      expect(sourceClose.access).not.toHaveBeenCalled();

      const provider = mocks.documentSymbolRegistrations[0]!.provider as vscode.DocumentSymbolProvider;
      const cancellation = { isCancellationRequested: false } as vscode.CancellationToken;
      const doc = reopened as unknown as vscode.TextDocument;
      const symbols = await provider.provideDocumentSymbols(doc, cancellation);
      expect(symbols).toEqual(expect.arrayContaining([expect.objectContaining({ name: "Probe" })]));
      if (!hover) throw new Error("Expected the production Hover provider");
      const rolePosition = reopened.positionAt(revised.indexOf("accent") + 1);
      const roleHover = await hover.provideHover(doc, rolePosition as vscode.Position, cancellation);
      expect(roleHover?.contents).toMatchObject({ value: expect.stringContaining("Theme role: accent") });
      const diagnostics = mocks.diagnosticCollections.find(collection => collection.name === "nuinuiCAD")!;
      expect(diagnostics.entries.get(reopened.uri.toString()) ?? []).toEqual([]);
      b.version += 1;
      b.setSourceText(librarySource + "// live library edit\n");
      emitDocumentChange(b);
      expect(canvasB.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "commitText", sourceText: b.getText(), documentVersion: b.version
      }));
    } finally {
      phases.dispose();
      for (const subscription of context.subscriptions) subscription.dispose();
      host.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it.each([true, false])("#2028 R2 never posts a pending evaluator outcome to a retired Canvas (success=%s)", async succeeds => {
    const editor = editorFor();
    setup(false, editor);
    const panel = openPanelFor(editor);
    let complete!: (payload: EvaluationPayload) => void;
    let fail!: (error: Error) => void;
    const outcome = new Promise<EvaluationPayload>((resolve, reject) => { complete = resolve; fail = reject; });
    mocks.evaluateRust = vi.fn(() => outcome);
    const native = enforceNativePanelLifetime(panel);
    const pending = rawMessageHandlerFor(panel)({ type: "rustEvaluationRequest", id: 1, input: { request: "pending" } });
    expect(mocks.evaluateRust).toHaveBeenCalledTimes(1);
    (panel.dispose as unknown as () => void)();
    const replacement = openPanelFor(editor);
    if (succeeds) complete({ computedGeometry: [], errors: [] } as unknown as EvaluationPayload);
    else fail(new Error("controlled Rust rejection"));
    await pending;
    expect(native.access).not.toHaveBeenCalled();
    expect(replacement.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    expect(mocks.rustProcesses[0]?.dispose).not.toHaveBeenCalled();
  });

  it.each(["choosing", "issued write rejects"] as const)("#2028 R3 retires a registered Canvas while %s and its replacement copies once", async phase => {
    const source = "nui 1\nline Edge = segment(start: (0, 0), end: (10, 0))";
    const document = documentFor("/tmp/2028-copy.nui", "file:///tmp/2028-copy.nui", source);
    const editor = editorFor(document);
    setup(false, editor);
    mocks.writeReferenceClipboard.mockClear();
    const panel = openPanelFor(editor);
    const reference = { base: "Edge" };
    const leafKey = JSON.stringify([referencePickReferenceKey(reference), null]);
    const beginCopy = async (current: TestPanel) => {
      const receive = messageHandlerFor(current);
      await receive({ type: "webviewReady" });
      await receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      await receive({
        type: "canvasReferenceCopyProof", generation: 1, incarnationId: current.incarnationId,
        identity: {
          generation: 1, incarnationId: current.incarnationId, hostDocumentUri: document.uri.toString(),
          documentVersion: document.version, normalizedSource: source, runtimeElementId: "edge"
        },
        localLeaves: [{ key: leafKey, optionKey: "body", kind: "geometry", reference,
          presentation: { kind: "geometry", label: "Edge", reference }, sourceText: "Edge" }]
      });
      current.webview.postMessage.mockResolvedValue(true);
      await commandHandlerFor("nuinuiCAD.copyCanvasReference")?.();
      const opened = current.webview.postMessage.mock.calls.findLast(([message]) => message.type === "canvasReferenceCopyOpen")?.[0];
      expect(opened).toMatchObject({ requestId: 1, generation: 1 });
      return opened as { requestId: number; generation: number };
    };
    const old = await beginCopy(panel);
    const stale = rawMessageHandlerFor(panel);
    const lifetime = enforceNativePanelLifetime(panel);
    let rejectWrite!: (error: Error) => void;
    let pending: Promise<{ status: string; message?: string }> | undefined;
    if (phase === "issued write rejects") {
      mocks.writeReferenceClipboard.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => {
        rejectWrite = reject;
      }));
      await stale({ ...old, type: "canvasReferenceCopyLeaf", leafKey });
      pending = stale({ ...old, type: "canvasReferenceCopyConfirmed", leafKey }).then(
        () => ({ status: "settled" }),
        (error: unknown) => ({ status: "rejected", message: String(error) })
      );
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledExactlyOnceWith("Edge");
    }
    (panel.dispose as unknown as () => void)();
    const replacement = openPanelFor(editor);
    const live = await beginCopy(replacement);
    await stale({ ...old, type: "canvasReferenceCopyLeaf", leafKey });
    await stale({ ...old, type: "canvasReferenceCopyConfirmed", leafKey });
    if (pending) {
      rejectWrite(new Error("controlled clipboard denial after disposal"));
      expect(await pending).toEqual({ status: "settled" });
    }
    const issued = phase === "issued write rejects" ? 1 : 0;
    expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(issued);
    await rawMessageHandlerFor(replacement)({ ...live, type: "canvasReferenceCopyLeaf", leafKey });
    const confirm = { ...live, type: "canvasReferenceCopyConfirmed", leafKey };
    await rawMessageHandlerFor(replacement)(confirm);
    await rawMessageHandlerFor(replacement)(confirm);
    expect(lifetime.access).not.toHaveBeenCalled();
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual(Array.from({ length: issued + 1 }, () => ["Edge"]));
  });

  it("returns the remaining session to its basename title after a collision is disposed", () => {
    const documentA = documentFor("/workspace/patterns/front.nui", "file:///workspace/patterns/front.nui");
    const documentB = documentFor("/workspace/archive/front.nui", "file:///workspace/archive/front.nui");
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    mocks.asRelativePath.mockImplementation((uri: { toString: () => string }) =>
      uri.toString().replace("file:///workspace/", "")
    );
    setup(false, editorA);
    const panelA = openPanelFor(editorA);
    mocks.activeTextEditor = editorB;
    mocks.visibleTextEditors = [editorA, editorB];
    mocks.textDocuments = [documentA, documentB];
    mocks.activeTabInput = new mocks.TabInputText(editorB.document.uri);
    commandHandlerFor("nuinuiCAD.openCanvas")?.();
    const panelB = mocks.panels[1]!;

    (panelA.dispose as unknown as () => void)();

    expect(panelB.title).toBe("front.nui — nuinuiCAD");
  });

  it("disposing panel A leaves panel B alive and syncing its document", () => {
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui");
    const documentB = documentFor("/tmp/b.nui", "file:///tmp/b.nui");
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    setup(false, editorA);
    const panelA = openPanelFor(editorA);
    mocks.activeTextEditor = editorB;
    mocks.visibleTextEditors = [editorA, editorB];
    mocks.textDocuments = [documentA, documentB];
    mocks.activeTabInput = new mocks.TabInputText(editorB.document.uri);
    commandHandlerFor("nuinuiCAD.openCanvas")?.();
    const panelB = mocks.panels[1]!;

    (panelA.dispose as unknown as () => void)();
    expect(panelA.dispose).toHaveBeenCalledTimes(1);
    expect(panelB.dispose).not.toHaveBeenCalled();

    documentB.version = 2;
    documentB.setSourceText("nui 1\n// panel B change\n");
    emitDocumentChange(documentB);

    expect(panelB.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "commitText",
      sourceText: "nui 1\n// panel B change\n",
      documentVersion: 2
    }));
  });

  it("panel disposal does not dispose the shared Rust process used by another panel", async () => {
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui");
    const documentB = documentFor("/tmp/b.nui", "file:///tmp/b.nui");
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    setup(false, editorA);
    const panelA = openPanelFor(editorA);
    mocks.activeTextEditor = editorB;
    mocks.visibleTextEditors = [editorA, editorB];
    mocks.textDocuments = [documentA, documentB];
    mocks.activeTabInput = new mocks.TabInputText(editorB.document.uri);
    commandHandlerFor("nuinuiCAD.openCanvas")?.();
    const panelB = mocks.panels[1]!;

    await messageHandlerFor(panelA)({ type: "rustEvaluationRequest", id: 1, input: { request: "first" } });
    expect(mocks.rustProcesses).toHaveLength(1);
    const sharedProcess = mocks.rustProcesses[0]!;

    (panelA.dispose as unknown as () => void)();
    expect(sharedProcess.dispose).not.toHaveBeenCalled();

    await messageHandlerFor(panelB)({ type: "rustEvaluationRequest", id: 2, input: { request: "second" } });
    expect(mocks.rustProcesses).toHaveLength(1);
    expect(sharedProcess.request).toHaveBeenCalledTimes(2);
    expect(sharedProcess.dispose).not.toHaveBeenCalled();
  });

  it("auto-starts once when benchmark config exists and an active .nui editor becomes ready", () => {
    setup(true, null);

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();
    mocks.activeTextEditor = editorFor();
    mocks.visibleTextEditors = [mocks.activeTextEditor];
    mocks.textDocuments = [mocks.activeTextEditor.document];
    emitActiveEditorChange(mocks.activeTextEditor);
    emitActiveEditorChange(mocks.activeTextEditor);
    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(1);
  });

  it("keeps benchmark lifecycle behavior without document sync or canvas edits", async () => {
    setup(true);
    const panel = mocks.panels[0]!;
    await messageHandlerFor(panel)({
      type: "canvasCommit",
      sourceText: "nui 1\n// webview change\n",
      expectedDocumentVersion: 1,
      mutationKind: "reset"
    });

    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "commitText" }));
    // Diagnostics, Reference Pick, Source Value Step, and Canvas pointer
    // creation still observe edits. The retired tree no longer listens.
    expect(mocks.onDidChangeTextDocument).toHaveBeenCalledTimes(4);
    expect(mocks.activeTextEditor!.edit).not.toHaveBeenCalled();
  });

  it("hydrates from the current authoritative document and ignores unrelated changes", async () => {
    setup();
    const panel = openPanelFor();
    const document = mocks.activeTextEditor!.document;
    await messageHandlerFor(panel)({ type: "webviewReady" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "replaceTextDocument", documentVersion: 1 }));
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "replaceTextDocument",
      documentVersion: 1,
      hostDocumentUri: String(canonicalVscodeDocumentId(document.uri))
    }));

    document.version = 2;
    document.setSourceText("nui 1\n// changed\n");
    emitDocumentChange(document);
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "commitText", documentVersion: 2 }));
  });

  it("replays a retained graph after the current Canvas acknowledges authoritative Source", async () => {
    const document = documentFor(
      "/tmp/cold-graph-replay.nui",
      "file:///tmp/cold-graph-replay.nui",
      "nui 1\n"
    );
    const editor = editorFor(document);
    const publication = {
      type: "multiDocumentGraphPublication" as const,
      documentVersion: document.version,
      status: "building" as const,
      graph: null
    };
    publishVscodeMultiDocumentGraphPublication(document.uri.toString(), publication);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);

    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });

    const messages = panel.webview.postMessage.mock.calls.map(([message]) => message);
    const replaceTextIndex = messages.findIndex((message) => message?.type === "replaceTextDocument");
    const publicationIndexes = messages
      .map((message, index) => message?.type === publication.type &&
        message.documentVersion === publication.documentVersion &&
        message.status === publication.status ? index : -1)
      .filter((index) => index >= 0);
    expect(publicationIndexes).toHaveLength(2);
    expect(publicationIndexes[1]).toBeGreaterThan(replaceTextIndex);
    expect(messages.filter((message) => message?.type === publication.type).every((message) =>
      message.hostDocumentUri === String(canonicalVscodeDocumentId(document.uri))
    )).toBe(true);
  });

  it("rejects a racing graph-backed Canvas commit without overwriting the Host Source", async () => {
    const source = "nui 1\npoint Root = coordinate(x: 0, y: 0)";
    const document = documentFor("/tmp/canvas-commit-race.nui", "file:///tmp/canvas-commit-race.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    const hostDocumentUri = String(canonicalVscodeDocumentId(document.uri));
    const racedSource = `${source}\n// host race`;
    await handler({
      type: "canvasCommit",
      sourceText: "nui 1\npoint Root = coordinate(x: 99, y: 0)",
      expectedDocumentVersion: 1,
      hostDocumentUri: "file:///different/root.nui",
      mutationKind: "reset",
      operationId: -2
    });
    expect(document.getText()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasCommitResult",
      operationId: -2,
      status: "rejected",
      documentVersion: 1
    });
    panel.webview.postMessage.mockClear();
    editor.edit.mockImplementationOnce(async () => {
      document.version = 2;
      document.setSourceText(racedSource);
      emitDocumentChange(document);
      return false;
    });

    await handler({
      type: "canvasCommit",
      sourceText: "nui 1\npoint Root = coordinate(x: 20, y: 0)",
      expectedDocumentVersion: 1,
      hostDocumentUri,
      mutationKind: "reset",
      operationId: -1
    });

    expect(document.getText()).toBe(racedSource);
    expect(editor.edit).toHaveBeenCalledTimes(1);
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasCommitResult",
      operationId: -1,
      status: "rejected",
      documentVersion: 2
    });
  });

  it("rejects a Canvas commit that omits graph authority in the evaluation-only graph", async () => {
    const source = "nui 1\npoint Root = coordinate(x: 0, y: 0)";
    const path = "/tmp/partial-graph-commit.nui";
    const document = documentFor(path, `file://${path}`, source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    const isCanvasEvaluationOnlyFor = vi.fn(async () => true);
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(),
      onDiagnosticsChanged: vi.fn(),
      isCanvasEvaluationOnlyFor
    };

    await handler({
      type: "canvasCommit", mutationKind: "reset", expectedDocumentVersion: 1,
      operationId: -1, sourceText: source.replace("x: 0", "x: 20")
    });

    expect(isCanvasEvaluationOnlyFor).toHaveBeenCalledWith(document);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasCommitResult", operationId: -1, status: "rejected", documentVersion: 1
    });
  });

  it.each(["Source changes without a version bump", "Canvas session is replaced"] as const)(
    "rejects an unqualified Canvas commit when %s during the Host authority check",
    async race => {
      const document = documentFor("/tmp/canvas-unqualified-async-race.nui", "file:///tmp/canvas-unqualified-async-race.nui");
      const editor = editorFor(document);
      let releaseAuthority!: (evaluationOnly: boolean) => void;
      const pendingAuthority = new Promise<boolean>(resolve => { releaseAuthority = resolve; });
      const isCanvasEvaluationOnlyFor = vi.fn(() => pendingAuthority);
      setup(false, editor, [document]);
      mocks.multiDocumentHost = {
        diagnosticsStateFor: vi.fn(),
        onDiagnosticsChanged: vi.fn(),
        isCanvasEvaluationOnlyFor
      };
      const oldPanel = openPanelFor(editor);
      const oldHandler = messageHandlerFor(oldPanel);
      await oldHandler({ type: "webviewReady" });
      await oldHandler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });

      const pendingCommit = oldHandler({
        type: "canvasCommit", mutationKind: "reset", expectedDocumentVersion: document.version,
        operationId: -301, sourceText: `${document.getText()}// pending commit\n`
      });

      let currentHandler = oldHandler;
      let retired: ReturnType<typeof enforceNativePanelLifetime> | undefined;
      if (race === "Source changes without a version bump") {
        document.setSourceText("nui 1\n// current Source after async boundary\n");
        emitDocumentChange(document);
      } else {
        retired = enforceNativePanelLifetime(oldPanel);
        (oldPanel.dispose as unknown as () => void)();
        const replacementPanel = openPanelFor(editor);
        currentHandler = messageHandlerFor(replacementPanel);
        await currentHandler({ type: "webviewReady" });
        await currentHandler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      }

      releaseAuthority(false);
      await pendingCommit;
      expect(editor.edit).not.toHaveBeenCalled();
      if (retired) {
        // Fail closed without delivering a rejection to the dead transport.
        expect(retired.access).not.toHaveBeenCalled();
      } else {
        expect(oldPanel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
          type: "canvasCommitResult", operationId: -301, status: "rejected"
        }));
      }

      if (race === "Source changes without a version bump") {
        await currentHandler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
      }
      isCanvasEvaluationOnlyFor.mockResolvedValue(false);
      await currentHandler({
        type: "canvasCommit", mutationKind: "reset", expectedDocumentVersion: document.version,
        operationId: -302, sourceText: `${document.getText()}// valid current local edit\n`
      });
      expect(editor.edit).toHaveBeenCalledTimes(1);
      expect((race === "Canvas session is replaced" ? mocks.panels.at(-1) : oldPanel)?.webview.postMessage)
        .toHaveBeenCalledWith(expect.objectContaining({
          type: "canvasCommitResult", operationId: -302, status: "accepted"
        }));
    }
  );

  it("rejects a prepared graph-backed coordinate-point insertion after imported dependency authority invalidates", async () => {
    const source = [
      "nui 1",
      'import "./library.nui" as lib',
      "point Root = coordinate(x: 0, y: 0)",
      "instance S = lib::Sample()"
    ].join("\n");
    const document = documentFor("/tmp/canvas-dependency-race.nui", "file:///tmp/canvas-dependency-race.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    const authority = { rootDocumentId: String(canonicalVscodeDocumentId(document.uri)), graphRevision: 43 };
    const authorityCheck = vi.fn(async () => false);
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(),
      onDiagnosticsChanged: vi.fn(),
      isCanvasGraphCommitAuthorityCurrent: authorityCheck
    };

    await handler({
      type: "canvasCommit",
      sourceText: `${source}\npoint = coordinate(\n  x: 24,\n  y: 0,\n)`,
      expectedDocumentVersion: 1,
      hostDocumentUri: String(canonicalVscodeDocumentId(document.uri)),
      graphAuthority: authority,
      mutationKind: "model-patch",
      splices: [{
        startLine: 5,
        endLine: 4,
        replacementLines: ["point = coordinate(", "  x: 24,", "  y: 0,", ")"]
      }],
      operationId: -43
    });

    expect(authorityCheck).toHaveBeenCalledWith(document, authority);
    expect(document.getText()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasCommitResult",
      operationId: -43,
      status: "rejected",
      documentVersion: 1
    });
  });

  it("commits a graph-backed coordinate-point insertion while imported dependency authority is current", async () => {
    const source = [
      "nui 1",
      'import "./library.nui" as lib',
      "point Root = coordinate(x: 0, y: 0)",
      "instance S = lib::Sample()"
    ].join("\n");
    const document = documentFor("/tmp/canvas-current-insertion.nui", "file:///tmp/canvas-current-insertion.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    const authority = { rootDocumentId: String(canonicalVscodeDocumentId(document.uri)), graphRevision: 44 };
    const authorityCheck = vi.fn(async () => true);
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(),
      onDiagnosticsChanged: vi.fn(),
      isCanvasGraphCommitAuthorityCurrent: authorityCheck
    };
    const replacementLines = ["point = coordinate(", "  x: 24,", "  y: 0,", ")"];

    await handler({
      type: "canvasCommit",
      sourceText: `${source}\n${replacementLines.join("\n")}`,
      expectedDocumentVersion: 1,
      hostDocumentUri: String(canonicalVscodeDocumentId(document.uri)),
      graphAuthority: authority,
      mutationKind: "model-patch",
      splices: [{ startLine: 5, endLine: 4, replacementLines }],
      operationId: -44
    });

    expect(authorityCheck).toHaveBeenCalledWith(document, authority);
    expect(editor.edit).toHaveBeenCalledTimes(1);
    expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasCommitResult",
      operationId: -44,
      status: "accepted",
      documentVersion: 1
    });
  });

  it("does not replay a retained graph for a stale or non-current Canvas acknowledgement", async () => {
    const document = documentFor(
      "/tmp/stale-cold-graph-replay.nui",
      "file:///tmp/stale-cold-graph-replay.nui",
      "nui 1\n"
    );
    const editor = editorFor(document);
    const publication = {
      type: "multiDocumentGraphPublication" as const,
      documentVersion: document.version,
      status: "building" as const,
      graph: null
    };
    publishVscodeMultiDocumentGraphPublication(document.uri.toString(), publication);
    setup(false, editor, [document]);
    const firstPanel = openPanelFor(editor);
    const firstHandler = messageHandlerFor(firstPanel);
    await firstHandler({ type: "webviewReady" });

    document.version = 2;
    firstPanel.webview.postMessage.mockClear();
    await firstHandler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    expect(firstPanel.webview.postMessage).not.toHaveBeenCalledWith(publication);

    document.version = 1;
    firstPanel.dispose();
    const secondPanel = openPanelFor(editor);
    const secondHandler = messageHandlerFor(secondPanel);
    await secondHandler({ type: "webviewReady" });
    secondPanel.webview.postMessage.mockClear();
    firstPanel.webview.postMessage.mockClear();

    await firstHandler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });

    expect(firstPanel.webview.postMessage).not.toHaveBeenCalledWith(publication);
    expect(secondPanel.webview.postMessage).not.toHaveBeenCalledWith(publication);
  });

  it("retains an immediate Canvas free-point invocation until the changed document is authoritative again", async () => {
    const document = documentFor("/tmp/free-point-sync.nui", "file:///tmp/free-point-sync.nui", "nui 1\n");
    const editor = editorFor(document);
    setup(false, editor);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor, kind: 1 });
    await messageHandlerFor(panel)({
      type: "canvasPointerPublication",
      documentVersion: 1,
      pointer: { x: 12, y: -8 }
    });

    const modeRunId = await coordinatePointCreationClick(panel, 1, { x: 12, y: -8 });
    const firstRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasFreePointAtPointer") as {
        requestId: number;
      } | undefined;
    expect(firstRequest).toBeDefined();

    const committedSource = "nui 1\n// free point\n";
    editor.edit.mockImplementationOnce(async (callback: (builder: typeof editor.editBuilder) => void) => {
      callback(editor.editBuilder);
      document.version = 2;
      document.setSourceText(committedSource);
      emitDocumentChange(document);
      return true;
    });
    await messageHandlerFor(panel)({
      type: "canvasCommit",
      sourceText: committedSource,
      expectedDocumentVersion: 1,
      mutationKind: "reset",
      operationId: firstRequest!.requestId
    });
    await messageHandlerFor(panel)({
      type: "canvasFreePointAtPointerResult",
      requestId: firstRequest!.requestId,
      status: "applied",
      documentVersion: 2,
      nextSourcePosition: { line: 1, character: "// free point".length }
    });

    panel.webview.postMessage.mockClear();
    await coordinatePointCreationClickOnly(panel, 2, { x: 91, y: -37 }, modeRunId);
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasFreePointAtPointer"
    }));

    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: 2 });

    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasFreePointAtPointer",
      documentVersion: 2,
      pointer: { x: 91, y: -37 },
      sourcePosition: { documentVersion: 2, line: 1, character: "// free point".length }
    }));
  });

  it("projects coordinate-point availability from current Canvas authority without a Source anchor", async () => {
    const document = documentFor("/tmp/free-point-availability.nui", "file:///tmp/free-point-availability.nui", "nui 1\n");
    const editor = editorFor(document);
    setup(false, editor);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);

    await handler({ type: "webviewReady" });
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationAvailable")).toBe(false);

    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationAvailable")).toBe(true);

    // No Webview pointer or Source selection event is sent: active Canvas tab state owns availability.
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationAvailable")).toBe(true);

    panel.active = false;
    mocks.activeTabInput = new mocks.TabInputText(document.uri);
    emitPanelViewState(panel);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationAvailable")).toBe(false);

    for (const viewType of ["nuinuiCAD.outputPreview", "other.webview"]) {
      mocks.activeTabInput = new mocks.TabInputWebview(viewType);
      emitPanelViewState(panel);
      expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationAvailable")).toBe(false);
    }

    panel.active = true;
    mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.canvas");
    emitPanelViewState(panel);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationAvailable")).toBe(true);

    document.version = 2;
    emitDocumentChange(document);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationAvailable")).toBe(false);

    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 2 });
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationAvailable")).toBe(true);
    panel.dispose();
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationAvailable")).toBe(false);
  });

  it("projects active Canvas tab context independently of Webview interior focus", () => {
    setup();
    const panel = openPanelFor();

    expect(latestContextValueFor("nuinuiCAD.activeCanvasTab")).toBe(false);
    emitTabsChange();
    expect(latestContextValueFor("nuinuiCAD.activeCanvasTab")).toBe(true);

    mocks.activeTabInput = new mocks.TabInputText(mocks.activeTextEditor!.document.uri);
    emitTabsChange();
    expect(latestContextValueFor("nuinuiCAD.activeCanvasTab")).toBe(false);

    for (const viewType of [
      "nuinuiCAD.outputPreview",
      "unrelated.webview"
    ]) {
      mocks.activeTabInput = new mocks.TabInputWebview(viewType);
      emitTabsChange();
      expect(latestContextValueFor("nuinuiCAD.activeCanvasTab")).toBe(false);
    }

    mocks.activeTabInput = new mocks.TabInputWebview("mainThreadWebview-nuinuiCAD.canvas");
    emitTabsChange();
    expect(latestContextValueFor("nuinuiCAD.activeCanvasTab")).toBe(true);
    panel.dispose();
    expect(latestContextValueFor("nuinuiCAD.activeCanvasTab")).toBe(false);
  });

  it("starts, finishes, and re-enters coordinate-point mode without a Source anchor", async () => {
    const document = documentFor("/tmp/free-point-reentry.nui", "file:///tmp/free-point-reentry.nui", "nui 1\n");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });

    const startMessages = () => panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message): message is {
        type: "canvasCoordinatePointCreationStart";
        requestId: number;
        documentVersion: number;
      } => message?.type === "canvasCoordinatePointCreationStart");
    const requestStart = async () => {
      await commandHandlerFor("nuinuiCAD.createFreePointAtPointer")?.();
      return startMessages().at(-1);
    };

    const first = await requestStart();
    expect(first).toBeDefined();
    await handler({
      type: "canvasCoordinatePointCreationState",
      active: true,
      modeRunId: first!.requestId,
      documentVersion: first!.documentVersion
    });
    await handler({
      type: "canvasCoordinatePointCreationStartResult",
      requestId: first!.requestId,
      documentVersion: first!.documentVersion,
      status: "started"
    });
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(true);
    const startCountBeforeDuplicate = panel.webview.postMessage.mock.calls
      .filter(([message]) => message?.type === "canvasCoordinatePointCreationStart").length;
    await commandHandlerFor("nuinuiCAD.createFreePointAtPointer")?.();
    expect(panel.webview.postMessage.mock.calls
      .filter(([message]) => message?.type === "canvasCoordinatePointCreationStart")).toHaveLength(startCountBeforeDuplicate);

    await handler({
      type: "canvasCoordinatePointCreationState",
      active: false,
      modeRunId: first!.requestId,
      documentVersion: 1
    });
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(false);
    const second = await requestStart();
    expect(second).toBeDefined();
    expect(second!.requestId).not.toBe(first!.requestId);
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
  });

  it("clears the matching coordinate-point mode when its OFF arrives with an old document version", async () => {
    const document = documentFor("/tmp/free-point-stale-off.nui", "file:///tmp/free-point-stale-off.nui", "nui 1\n");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });

    await commandHandlerFor("nuinuiCAD.createFreePointAtPointer")?.();
    const starts = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message?.type === "canvasCoordinatePointCreationStart") as Array<{
        type: "canvasCoordinatePointCreationStart";
        requestId: number;
        documentVersion: number;
      }>;
    const firstRun = starts.at(-1);
    expect(firstRun).toBeDefined();
    await handler({
      type: "canvasCoordinatePointCreationState",
      active: true,
      modeRunId: firstRun!.requestId,
      documentVersion: firstRun!.documentVersion
    });
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(true);
    await handler({
      type: "canvasCoordinatePointCreationStartResult",
      requestId: firstRun!.requestId,
      documentVersion: firstRun!.documentVersion,
      status: "started"
    });

    document.version = firstRun!.documentVersion + 1;
    document.setSourceText("nui 1\n// changed while coordinate-point mode was active\n");
    emitDocumentChange(document);
    await handler({
      type: "canvasCoordinatePointCreationState",
      active: false,
      modeRunId: firstRun!.requestId,
      documentVersion: firstRun!.documentVersion
    });

    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(false);
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await commandHandlerFor("nuinuiCAD.createFreePointAtPointer")?.();
    const nextRun = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message?.type === "canvasCoordinatePointCreationStart")
      .at(-1) as { requestId: number; documentVersion: number } | undefined;
    expect(nextRun).toBeDefined();
    expect(nextRun!.requestId).not.toBe(firstRun!.requestId);
    expect(nextRun!.documentVersion).toBe(document.version);
  });

  it("ignores stale ON and OFF from a completed coordinate-point mode run", async () => {
    const document = documentFor("/tmp/free-point-mode-run-fence.nui", "file:///tmp/free-point-mode-run-fence.nui", "nui 1\n");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });

    const runA = await coordinatePointCreationStartFor(panel);
    await acceptCoordinatePointCreationStart(panel, runA);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(true);
    await finishCoordinatePointCreationRun(panel, runA.requestId, runA.documentVersion);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(false);

    await handler({
      type: "canvasCoordinatePointCreationState",
      active: true,
      modeRunId: runA.requestId,
      documentVersion: runA.documentVersion
    });
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(false);

    const runB = await coordinatePointCreationStartFor(panel);
    expect(runB.requestId).not.toBe(runA.requestId);
    await acceptCoordinatePointCreationStart(panel, runB);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(true);

    await handler({
      type: "canvasCoordinatePointCreationState",
      active: true,
      modeRunId: runA.requestId,
      documentVersion: runA.documentVersion
    });
    await finishCoordinatePointCreationRun(panel, runA.requestId, runA.documentVersion);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(true);
    await finishCoordinatePointCreationRun(panel, runB.requestId, runB.documentVersion);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(false);
  });

  it("clears coordinate-point mode membership on Webview reinitialization", async () => {
    const document = documentFor("/tmp/free-point-webview-reinit.nui", "file:///tmp/free-point-webview-reinit.nui", "nui 1\n");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });

    const oldRun = await coordinatePointCreationStartFor(panel);
    await acceptCoordinatePointCreationStart(panel, oldRun);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(true);

    await handler({ type: "webviewReady" });
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(false);
    await finishCoordinatePointCreationRun(panel, oldRun.requestId, oldRun.documentVersion);
    await handler({
      type: "canvasCoordinatePointCreationState",
      active: true,
      modeRunId: oldRun.requestId,
      documentVersion: oldRun.documentVersion
    });
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(false);

    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    const newRun = await coordinatePointCreationStartFor(panel);
    expect(newRun.requestId).not.toBe(oldRun.requestId);
    await acceptCoordinatePointCreationStart(panel, newRun);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(true);
  });

  it("ignores mode messages from a disposed Canvas session after its replacement starts", async () => {
    const document = documentFor("/tmp/free-point-replaced-session.nui", "file:///tmp/free-point-replaced-session.nui", "nui 1\n");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    document.languageId = "nui";
    const oldPanel = openPanelFor(editor);
    const oldHandler = messageHandlerFor(oldPanel);
    await oldHandler({ type: "webviewReady" });
    await oldHandler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    const oldRun = await coordinatePointCreationStartFor(oldPanel);
    await acceptCoordinatePointCreationStart(oldPanel, oldRun);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(true);

    oldPanel.dispose();
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(false);
    const replacementPanel = openPanelFor(editor);
    const replacementHandler = messageHandlerFor(replacementPanel);
    await replacementHandler({ type: "webviewReady" });
    await replacementHandler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    const replacementRun = await coordinatePointCreationStartFor(replacementPanel);
    expect(replacementRun.requestId).not.toBe(oldRun.requestId);
    await acceptCoordinatePointCreationStart(replacementPanel, replacementRun);

    await oldHandler({
      type: "canvasCoordinatePointCreationState",
      active: false,
      modeRunId: oldRun.requestId,
      documentVersion: oldRun.documentVersion
    });
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(true);
    await finishCoordinatePointCreationRun(replacementPanel, replacementRun.requestId, 1);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(false);
  });

  it("fences an ended mode from queuing another point after Host OFF", async () => {
    const document = documentFor("/tmp/free-point-ended-queue.nui", "file:///tmp/free-point-ended-queue.nui", "nui 1\n");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor, kind: 1 });
    const modeRunId = await coordinatePointCreationClick(panel, 1, { x: 12, y: -8 });
    const firstRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasFreePointAtPointer") as { requestId: number } | undefined;
    expect(firstRequest).toBeDefined();

    editor.edit.mockImplementationOnce(async (callback: (builder: typeof editor.editBuilder) => void) => {
      callback(editor.editBuilder);
      document.version = 2;
      document.setSourceText("nui 1\n// first click\n");
      emitDocumentChange(document);
      return true;
    });
    await handler({
      type: "canvasCommit",
      sourceText: "nui 1\n// first click\n",
      expectedDocumentVersion: 1,
      mutationKind: "reset",
      operationId: firstRequest!.requestId
    });

    await coordinatePointCreationClickOnly(panel, 2, { x: 91, y: -37 }, modeRunId);
    expect(panel.webview.postMessage.mock.calls.filter(([message]) => message?.type === "canvasFreePointAtPointer")).toHaveLength(1);
    await finishCoordinatePointCreationRun(panel, modeRunId, 2);
    expect(latestContextValueFor("nuinuiCAD.canvasCoordinatePointCreationActive")).toBe(false);

    await handler({
      type: "canvasFreePointAtPointerResult",
      requestId: firstRequest!.requestId,
      status: "applied",
      documentVersion: 2,
      nextSourcePosition: { line: 1, character: "// first click".length }
    });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 2 });
    expect(panel.webview.postMessage.mock.calls.filter(([message]) => message?.type === "canvasFreePointAtPointer")).toHaveLength(1);
  });

  it("shows a rejected stale-version coordinate-creation start for the same current Host session", async () => {
    const document = documentFor("/tmp/free-point-stale-start.nui", "file:///tmp/free-point-stale-start.nui", "nui 1\n");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });

    commandHandlerFor("nuinuiCAD.createFreePointAtPointer")?.();
    const start = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasCoordinatePointCreationStart");
    expect(start).toMatchObject({
      type: "canvasCoordinatePointCreationStart",
      documentVersion: 1,
      hostDocumentUri: String(canonicalVscodeDocumentId(document.uri))
    });

    document.version = 2;
    document.setSourceText("nui 1\n// changed before start acknowledgement\n");
    emitDocumentChange(document);
    mocks.showErrorMessage.mockClear();
    await handler({
      type: "canvasCoordinatePointCreationStartResult",
      requestId: start!.requestId,
      documentVersion: 1,
      status: "rejected",
      errorMessage: "Coordinate point creation was rejected because the Source version is stale."
    });

    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "Coordinate point creation was rejected because the Source version is stale."
    );
    expect(document.getText()).toBe("nui 1\n// changed before start acknowledgement\n");
  });

  it("clears ignored coordinate-creation requests, retries after modal exit, and ignores acknowledgements from before Webview reinitialization", async () => {
    const document = documentFor("/tmp/free-point-ignored-start.nui", "file:///tmp/free-point-ignored-start.nui", "nui 1\n");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor, kind: 1 });

    const startMessages = () => panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message): message is {
        type: "canvasCoordinatePointCreationStart";
        requestId: number;
        documentVersion: number;
      } => message?.type === "canvasCoordinatePointCreationStart");
    const requestStart = () => commandHandlerFor("nuinuiCAD.createFreePointAtPointer")?.();

    requestStart();
    const first = startMessages()[0];
    expect(first).toBeDefined();
    requestStart();
    expect(startMessages()).toHaveLength(1);

    mocks.showErrorMessage.mockClear();
    await handler({
      type: "canvasCoordinatePointCreationStartResult",
      requestId: first!.requestId,
      documentVersion: first!.documentVersion,
      status: "ignored"
    });
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();

    await handler({
      type: "canvasCoordinatePointCreationState",
      active: false,
      modeRunId: first!.requestId,
      documentVersion: 1
    });
    requestStart();
    const second = startMessages()[1];
    expect(second).toBeDefined();
    expect(second!.requestId).not.toBe(first!.requestId);

    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor, kind: 1 });
    requestStart();
    const third = startMessages()[2];
    expect(third).toBeDefined();
    expect(third!.requestId).not.toBe(second!.requestId);

    await handler({
      type: "canvasCoordinatePointCreationStartResult",
      requestId: second!.requestId,
      documentVersion: second!.documentVersion,
      status: "ignored"
    });
    requestStart();
    expect(startMessages()).toHaveLength(3);

    await handler({
      type: "canvasCoordinatePointCreationStartResult",
      requestId: third!.requestId,
      documentVersion: third!.documentVersion,
      status: "ignored"
    });
    requestStart();
    expect(startMessages()).toHaveLength(4);
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
  });

  it("serializes Canvas free-point invocations through the authoritative session boundary", async () => {
    const document = documentFor("/tmp/free-point-queue.nui", "file:///tmp/free-point-queue.nui", "nui 1\n");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor, kind: 1 });

    await handler({
      type: "canvasPointerPublication",
      documentVersion: 1,
      pointer: { x: 12, y: -8 }
    });
    const modeRunId = await coordinatePointCreationClick(panel, 1, { x: 12, y: -8 });

    const freePointMessages = (): Array<{
      requestId: number;
      documentVersion: number;
      pointer: { x: number; y: number };
      sourcePosition: { documentVersion: number; line: number; character: number };
    }> => panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message): message is {
        type: "canvasFreePointAtPointer";
        requestId: number;
        documentVersion: number;
        pointer: { x: number; y: number };
        sourcePosition: { documentVersion: number; line: number; character: number };
      } => message?.type === "canvasFreePointAtPointer");
    expect(freePointMessages()).toHaveLength(1);
    const firstRequest = freePointMessages()[0]!;
    expect(firstRequest.pointer).toEqual({ x: 12, y: -8 });

    const committedSource = "nui 1\n// free point A\n";
    editor.edit.mockImplementationOnce(async (callback: (builder: typeof editor.editBuilder) => void) => {
      callback(editor.editBuilder);
      document.version = 2;
      document.setSourceText(committedSource);
      emitDocumentChange(document);
      return true;
    });
    await handler({
      type: "canvasCommit",
      sourceText: committedSource,
      expectedDocumentVersion: 1,
      mutationKind: "reset",
      operationId: firstRequest.requestId
    });

    mocks.showErrorMessage.mockClear();
    await coordinatePointCreationClickOnly(panel, 2, { x: 91, y: -37 }, modeRunId);
    expect(freePointMessages()).toHaveLength(1);
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();

    await handler({
      type: "canvasFreePointAtPointerResult",
      requestId: firstRequest.requestId,
      status: "applied",
      documentVersion: 2,
      nextSourcePosition: { line: 1, character: "// free point A".length }
    });

    panel.webview.postMessage.mockClear();
    expect(freePointMessages()).toHaveLength(0);
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 2 });

    expect(freePointMessages()).toHaveLength(1);
    expect(freePointMessages()[0]).toMatchObject({
      documentVersion: 2,
      pointer: { x: 91, y: -37 },
      sourcePosition: { documentVersion: 2, line: 1, character: "// free point A".length }
    });
  });

  it("creates two consecutive free points from the real H3 Source anchor across native edits", async () => {
    const document = documentFor("/tmp/free-point-consecutive.nui", "file:///tmp/free-point-consecutive.nui", h3Source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });

    const sourceDefinitionStart = h3Source.indexOf("Guide");
    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const sourceDefinitionRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasSourceDefinitionRequest") as {
        requestId: number;
      } | undefined;
    expect(sourceDefinitionRequest).toBeDefined();
    mocks.showTextDocument.mockImplementation(async () => {
      panel.active = false;
      mocks.activeTextEditor = editor;
      return editor;
    });
    await handler({
      type: "canvasSourceDefinitionResult",
      requestId: sourceDefinitionRequest!.requestId,
      documentVersion: 1,
      range: { from: sourceDefinitionStart, to: sourceDefinitionStart + "Guide".length }
    });
    panel.active = true;
    mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.canvas");

    await handler({
      type: "canvasPointerPublication",
      documentVersion: 1,
      pointer: { x: 12, y: -8 }
    });
    const modeRunId = await coordinatePointCreationClick(panel, 1, { x: 12, y: -8 });
    const firstRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasFreePointAtPointer") as {
        requestId: number;
        documentVersion: number;
        pointer: { x: number; y: number };
        sourcePosition: { documentVersion: number; line: number; character: number };
      } | undefined;
    expect(firstRequest).toMatchObject({
      documentVersion: 1,
      pointer: { x: 12, y: -8 },
      sourcePosition: { documentVersion: 1, line: 3, character: "line ".length }
    });

    const firstSource = [
      h3Source,
      "point = coordinate(",
      "  x: 12,",
      "  y: -8,",
      ")"
    ].join("\n");
    const firstSourcePosition = document.positionAt(firstSource.indexOf("point = coordinate("));
    editor.edit.mockImplementationOnce(async (callback: (builder: typeof editor.editBuilder) => void) => {
      callback(editor.editBuilder);
      document.version = 2;
      document.setSourceText(firstSource);
      emitDocumentChange(document);
      return true;
    });
    await handler({
      type: "canvasCommit",
      sourceText: firstSource,
      expectedDocumentVersion: 1,
      mutationKind: "reset",
      operationId: firstRequest!.requestId
    });

    await coordinatePointCreationClickOnly(panel, 2, { x: 91, y: -37 }, modeRunId);
    expect(panel.webview.postMessage.mock.calls.filter(([message]) => message?.type === "canvasFreePointAtPointer")).toHaveLength(1);

    await handler({
      type: "canvasFreePointAtPointerResult",
      requestId: firstRequest!.requestId,
      status: "applied",
      documentVersion: 2,
      nextSourcePosition: firstSourcePosition
    });

    panel.webview.postMessage.mockClear();
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 2 });
    const secondRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasFreePointAtPointer") as {
        requestId: number;
        documentVersion: number;
        pointer: { x: number; y: number };
        sourcePosition: { documentVersion: number; line: number; character: number };
      } | undefined;
    expect(secondRequest).toMatchObject({
      documentVersion: 2,
      pointer: { x: 91, y: -37 },
      sourcePosition: { documentVersion: 2, line: firstSourcePosition.line, character: firstSourcePosition.character }
    });

    const secondSource = [
      firstSource,
      "point = coordinate(",
      "  x: 91,",
      "  y: -37,",
      ")"
    ].join("\n");
    const secondSourcePosition = document.positionAt(secondSource.indexOf("point = coordinate(", firstSource.length));
    editor.edit.mockImplementationOnce(async (callback: (builder: typeof editor.editBuilder) => void) => {
      callback(editor.editBuilder);
      document.version = 3;
      document.setSourceText(secondSource);
      emitDocumentChange(document);
      return true;
    });
    await handler({
      type: "canvasCommit",
      sourceText: secondSource,
      expectedDocumentVersion: 2,
      mutationKind: "reset",
      operationId: secondRequest!.requestId
    });
    await handler({
      type: "canvasFreePointAtPointerResult",
      requestId: secondRequest!.requestId,
      status: "applied",
      documentVersion: 3,
      nextSourcePosition: secondSourcePosition
    });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 3 });

    const pointDeclarations = document.getText().match(/^point(?: [A-Za-z_][A-Za-z0-9_]*)? = coordinate\(/gm) ?? [];
    expect(pointDeclarations).toHaveLength(4);
    expect(document.getText().indexOf("line Guide = segment(start: Left, end: Right)")).toBeLessThan(
      document.getText().indexOf("point = coordinate(\n  x: 12,\n  y: -8,\n)")
    );
    expect(document.getText().indexOf("point = coordinate(\n  x: 12,\n  y: -8,\n)")).toBeLessThan(
      document.getText().indexOf("point = coordinate(\n  x: 91,\n  y: -37,\n)")
    );
    expect(editor.edit).toHaveBeenCalledTimes(2);
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
  });

  it("disposes only the matching panel when a document closes and creates a fresh session on reopen", async () => {
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui");
    const documentB = documentFor("/tmp/b.nui", "file:///tmp/b.nui");
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    setup(false, editorA);
    const panelA = openPanelFor(editorA);
    mocks.activeTextEditor = editorB;
    mocks.visibleTextEditors = [editorB];
    mocks.textDocuments = [documentA, documentB];
    mocks.activeTabInput = new mocks.TabInputText(editorB.document.uri);
    commandHandlerFor("nuinuiCAD.openCanvas")?.();
    const panelB = mocks.panels[1]!;
    const handlerA = messageHandlerFor(panelA);
    const handlerB = messageHandlerFor(panelB);
    await handlerA({ type: "webviewReady" });
    await handlerA({ type: "webviewAuthoritativeDocumentReady", documentVersion: documentA.version });
    await handlerB({ type: "webviewReady" });
    await handlerB({ type: "webviewAuthoritativeDocumentReady", documentVersion: documentB.version });
    const canvasStatus = canvasUpdateStatusItemFor();
    expect(canvasStatus.text).toContain("$(sync~spin)");
    expect(canvasStatus.text).toContain("2 updating");
    mocks.textDocuments = [documentB];
    emitDocumentClose(documentA);
    expect(panelA.dispose).toHaveBeenCalledTimes(1);
    expect(panelB.dispose).not.toHaveBeenCalled();
    expect(canvasStatus.text).toContain("$(sync~spin)");
    expect(canvasStatus.text).not.toContain("2 updating");

    const reopenedDocument = documentFor("/tmp/a.nui", "file:///tmp/a.nui", "nui 1\n// reopened\n");
    reopenedDocument.version = 4;
    const reopenedEditor = editorFor(reopenedDocument);
    mocks.activeTextEditor = reopenedEditor;
    mocks.visibleTextEditors = [reopenedEditor];
    mocks.textDocuments = [reopenedDocument, documentB];
    emitDocumentOpen(reopenedDocument);
    mocks.activeTabInput = new mocks.TabInputText(reopenedDocument.uri);
    commandHandlerFor("nuinuiCAD.openCanvas")?.();
    const reopened = mocks.panels[2]!;
    const reopenedHandler = messageHandlerFor(reopened);
    await reopenedHandler({ type: "webviewReady" });
    expect(reopened).not.toBe(panelA);
    expect(reopened.webview.postMessage).toHaveBeenCalledWith({
      type: "replaceTextDocument",
      imageResources: {},
      sourceText: "nui 1\n// reopened\n",
      documentVersion: 4,
      hostDocumentUri: String(canonicalVscodeDocumentId(documentA.uri))
    });
    expect(canvasStatus.text).toContain("2 updating");
    await handlerA({
      type: "surfaceDiagnosticsPublication",
      surface: "canvas",
      documentVersion: documentA.version,
      presentationId: 99,
      diagnostics: [{ id: "late", severity: "error", message: "late disposed session message" }]
    });
    expect(canvasStatus.text).toContain("2 updating");
  });

  it("reopens a fresh panel after panel-only disposal and hydrates current document text and version", async () => {
    setup();
    const editor = mocks.activeTextEditor!;
    const panelA = openPanelFor(editor);

    (panelA.dispose as unknown as () => void)();
    editor.document.version = 6;
    editor.document.setSourceText("nui 1\n// panel reopened\n");
    const panelB = openPanelFor(editor);
    await messageHandlerFor(panelB)({ type: "webviewReady" });

    expect(mocks.createWebviewPanel).toHaveBeenCalledTimes(2);
    expect(panelB).not.toBe(panelA);
    expect(panelB.webview.postMessage).toHaveBeenCalledWith({
      type: "replaceTextDocument",
      imageResources: {},
      sourceText: "nui 1\n// panel reopened\n",
      documentVersion: 6,
      hostDocumentUri: String(canonicalVscodeDocumentId(editor.document.uri))
    });
  });

  it("fails closed and resyncs when the expected document version is stale", async () => {
    setup();
    const panel = openPanelFor();
    const document = mocks.activeTextEditor!.document;
    document.version = 2;
    document.setSourceText("nui 1\n// authoritative\n");
    await messageHandlerFor(panel)({
      type: "canvasCommit",
      sourceText: "nui 1\n// stale\n",
      expectedDocumentVersion: 1,
      mutationKind: "reset"
    });

    expect(mocks.activeTextEditor!.edit).not.toHaveBeenCalled();
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "replaceTextDocument",
      imageResources: {},
      sourceText: "nui 1\n// authoritative\n",
      documentVersion: 2,
      hostDocumentUri: String(canonicalVscodeDocumentId(mocks.activeTextEditor!.document.uri))
    });
  });

  it("applies a valid model patch as one snapshot-coordinate edit transaction", async () => {
    const source = "nui 1\nA\nB\n";
    const document = documentFor("/tmp/pattern.nui", "file:///tmp/pattern.nui", source);
    const editor = editorFor(document);
    setup(false, editor);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({
      type: "canvasCommit",
      sourceText: "nui 1\nA changed\nB\n",
      expectedDocumentVersion: 1,
      mutationKind: "model-patch",
      splices: [{ startLine: 2, endLine: 2, replacementLines: ["A changed"] }]
    });

    expect(editor.edit).toHaveBeenCalledTimes(1);
    expect(editor.edit).toHaveBeenCalledWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "commitText" }));
  });

  it("applies a guarded Canvas text insertion with one zero-length Host edit", async () => {
    const source = "nui 1\r\npoint A = coordinate(x: 0, y: 0)\r\npoint B = coordinate(x: 1, y: 1)";
    const document = documentFor("/tmp/canvas-text-insertion.nui", "file:///tmp/canvas-text-insertion.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    const offset = source.indexOf("point A") + "point A = coordinate(x: ".length;
    const insertedText = "\r\npoint = coordinate(\r\n  x: 12,\r\n  y: -4,\r\n)\r\n";
    const expectedSource = `${source.slice(0, offset)}${insertedText}${source.slice(offset)}`;

    await messageHandlerFor(panel)({
      type: "canvasCommit",
      sourceText: expectedSource,
      expectedDocumentVersion: 1,
      hostDocumentUri: String(canonicalVscodeDocumentId(document.uri)),
      mutationKind: "text-insertion",
      textInsertion: { originalSourceText: source, offset, insertedText },
      operationId: -1664
    });

    expect(editor.edit).toHaveBeenCalledTimes(1);
    expect(editor.edit).toHaveBeenCalledWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(editor.editBuilder.insert).toHaveBeenCalledTimes(1);
    expect(editor.editBuilder.insert).toHaveBeenCalledWith(document.positionAt(offset), insertedText);
    expect(editor.editBuilder.replace).not.toHaveBeenCalled();
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasCommitResult",
      operationId: -1664,
      status: "accepted",
      documentVersion: 1
    });
  });

  it("revalidates Host text after awaiting graph authority for an exact insertion", async () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)\n";
    const document = documentFor("/tmp/canvas-text-insertion-race.nui", "file:///tmp/canvas-text-insertion-race.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    const hostDocumentUri = String(canonicalVscodeDocumentId(document.uri));
    const graphAuthority = { rootDocumentId: hostDocumentUri, graphRevision: 1664 };
    const racedSource = `${source}// changed while graph authority was checked`;
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(),
      onDiagnosticsChanged: vi.fn(),
      isCanvasGraphCommitAuthorityCurrent: vi.fn(async () => {
        document.version = 2;
        document.setSourceText(racedSource);
        emitDocumentChange(document);
        return true;
      })
    };
    const offset = source.indexOf("point A") + "point A".length;
    const insertedText = "\npoint = coordinate()\n";

    await messageHandlerFor(panel)({
      type: "canvasCommit",
      sourceText: `${source.slice(0, offset)}${insertedText}${source.slice(offset)}`,
      expectedDocumentVersion: 1,
      hostDocumentUri,
      graphAuthority,
      mutationKind: "text-insertion",
      textInsertion: { originalSourceText: source, offset, insertedText },
      operationId: -1666
    });

    expect(document.getText()).toBe(racedSource);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasCommitResult",
      operationId: -1666,
      status: "rejected",
      documentVersion: 2
    });
  });

  it.each(["Host URI", "document version", "original Source", "resulting Source"]) (
    "rejects a Canvas text insertion with a mismatched %s",
    async (failure) => {
      const source = "nui 1\npoint A = coordinate(x: 0, y: 0)\n";
      const document = documentFor("/tmp/canvas-text-insertion-conflict.nui", "file:///tmp/canvas-text-insertion-conflict.nui", source);
      const editor = editorFor(document);
      setup(false, editor, [document]);
      const panel = openPanelFor(editor);
      await messageHandlerFor(panel)({ type: "webviewReady" });
      const hostDocumentUri = String(canonicalVscodeDocumentId(document.uri));
      const offset = source.indexOf("point A") + "point A".length;
      const insertedText = "\npoint = coordinate()\n";
      const originalSourceText = failure === "original Source" ? `${source}// host changed` : source;
      const resultingSourceText = `${originalSourceText.slice(0, offset)}${insertedText}${originalSourceText.slice(offset)}`;
      const message = {
        type: "canvasCommit" as const,
        sourceText: failure === "resulting Source" ? `${resultingSourceText}// mismatch` : resultingSourceText,
        expectedDocumentVersion: 1,
        hostDocumentUri: failure === "Host URI" ? "file:///tmp/foreign.nui" : hostDocumentUri,
        mutationKind: "text-insertion" as const,
        textInsertion: { originalSourceText, offset, insertedText },
        operationId: -1665
      };
      if (failure === "document version") document.version = 2;

      await messageHandlerFor(panel)(message);

      expect(editor.edit).not.toHaveBeenCalled();
      expect(document.getText()).toBe(source);
      expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "canvasCommitResult",
        operationId: -1665,
        status: "rejected"
      }));
    }
  );

  it("fails closed when a model patch source does not match its LineSplices", async () => {
    const document = documentFor("/tmp/pattern.nui", "file:///tmp/pattern.nui", "nui 1\nA\n");
    const editor = editorFor(document);
    setup(false, editor);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({
      type: "canvasCommit",
      sourceText: "nui 1\nnot the patch result\n",
      expectedDocumentVersion: 1,
      mutationKind: "model-patch",
      splices: [{ startLine: 2, endLine: 2, replacementLines: ["A changed"] }]
    });

    expect(editor.edit).not.toHaveBeenCalled();
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "replaceTextDocument", documentVersion: 1 }));
  });

  it("resyncs when TextEditor.edit returns false", async () => {
    setup();
    const editor = mocks.activeTextEditor!;
    editor.edit.mockImplementationOnce(async () => false);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({
      type: "canvasCommit",
      sourceText: "nui 1\n// reset\n",
      expectedDocumentVersion: 1,
      mutationKind: "reset"
    });

    expect(editor.edit).toHaveBeenCalledTimes(1);
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "replaceTextDocument", documentVersion: 1 }));
  });

  it("uses whole-document replacement only for reset mutations", async () => {
    setup();
    const editor = mocks.activeTextEditor!;
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({
      type: "canvasCommit",
      sourceText: "nui 1\n// reset\n",
      expectedDocumentVersion: 1,
      mutationKind: "reset"
    });

    expect(editor.editBuilder.replace).toHaveBeenCalledTimes(1);
  });

  it("uses the normal document change echo as the only successful commit acknowledgement", async () => {
    setup();
    const editor = mocks.activeTextEditor!;
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({
      type: "canvasCommit",
      sourceText: "nui 1\n// committed\n",
      expectedDocumentVersion: 1,
      mutationKind: "reset"
    });
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "commitText" }));

    editor.document.version = 2;
    editor.document.setSourceText("nui 1\n// committed\n");
    emitDocumentChange(editor.document);
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "commitText", documentVersion: 2 }));
  });

  it("does not forward non-content TextDocument changes during a Canvas commit", async () => {
    const preDrag = "nui 1\n// pre-drag\n";
    const postDrag = "nui 1\n// post-drag\n";
    const document = documentFor("/tmp/drag.nui", "file:///tmp/drag.nui", preDrag);
    const editor = editorFor(document);
    setup(false, editor);
    const panel = openPanelFor(editor);
    editor.edit.mockImplementationOnce(async (callback: (builder: typeof editor.editBuilder) => void) => {
      callback(editor.editBuilder);
      emitDocumentChange(document, undefined, []);
      document.version = 2;
      document.setSourceText(postDrag);
      emitDocumentChange(document, undefined, [{ text: postDrag }]);
      return true;
    });

    await messageHandlerFor(panel)({
      type: "canvasCommit",
      sourceText: postDrag,
      expectedDocumentVersion: 1,
      mutationKind: "reset"
    });

    expect(panel.webview.postMessage.mock.calls.filter(([message]) => message?.type === "commitText")).toEqual([
      [{
        type: "commitText",
        imageResources: {},
        sourceText: postDrag,
        documentVersion: 2,
        reason: "edit",
        hostDocumentUri: String(canonicalVscodeDocumentId(document.uri))
      }]
    ]);
  });

  it.each([
    ["nuinuiCAD.convertPointToXYOffset", "xy"],
    ["nuinuiCAD.convertPointToAngleDistanceOffset", "angle-distance"]
  ] as const)("starts native QuickPick conversion from the Source caret, ignoring a stale Explorer argument for %s", async (command, mode) => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/explorer-conversion.nui", "file:///tmp/explorer-conversion.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    editor.selection.active = { line: 2, character: source.split("\n")[2]!.indexOf("Target") };
    setup(false, editor, [document]);
    mocks.activeTabInput = new mocks.TabInputText(document.uri);
    mocks.showQuickPick.mockImplementation(async (items: readonly { kind?: string; baseKey?: string }[]) =>
      items.find((item) => item.kind === "base")
    );

    commandHandlerFor(command)?.({
      symbol: {
        name: "Base",
        detail: "point",
        kind: "object",
        range: {
          from: source.indexOf("point Base"),
          to: source.indexOf("point Base") + "point Base = coordinate(x: 0, y: 0)".length
        },
        selectionRange: {
          from: source.indexOf("Base"),
          to: source.indexOf("Base") + "Base".length
        },
        children: []
      }
    });

    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    expect(mocks.showQuickPick.mock.calls[0]?.[1]).toMatchObject({
      placeHolder: mode === "xy" ? "Select a shared base point for XY offset" : "Select a shared base point for angle-distance offset",
      matchOnDescription: true,
      matchOnDetail: true
    });
    await vi.waitFor(() => expect(editor.edit).toHaveBeenCalledTimes(1));
    expect(editor.editBuilder.replace).toHaveBeenCalledWith(expect.anything(), expect.stringContaining("point Target ="));
  });

  it.each([
    ["nuinuiCAD.convertPointToXYOffset", "xy"],
    ["nuinuiCAD.convertPointToAngleDistanceOffset", "angle-distance"]
  ] as const)("routes a Source editor resource argument to native QuickPick for %s", async (command, mode) => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/source-context-conversion.nui", "file:///tmp/source-context-conversion.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    editor.selection.active = { line: 2, character: source.split("\n")[2]!.indexOf("Target") };
    setup(false, editor, [document]);
    mocks.activeTabInput = new mocks.TabInputText(document.uri);
    mocks.showQuickPick.mockImplementation(async (items: readonly { kind?: string; baseKey?: string }[]) =>
      items.find((item) => item.kind === "base")
    );

    commandHandlerFor(command)?.(document.uri);

    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    expect(mocks.showQuickPick.mock.calls[0]?.[1]).toMatchObject({
      placeHolder: mode === "xy" ? "Select a shared base point for XY offset" : "Select a shared base point for angle-distance offset",
      matchOnDescription: true,
      matchOnDetail: true
    });
    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();
    expect(editor.edit).toHaveBeenCalledTimes(1);
    expect(mocks.showTextDocument).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["nuinuiCAD.convertPointToXYOffset", "xy"],
    ["nuinuiCAD.convertPointToAngleDistanceOffset", "angle-distance"]
  ] as const)("uses native QuickPick for Canvas-origin conversion without changing routing for %s", async (command, mode) => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/canvas-context-conversion.nui", "file:///tmp/canvas-context-conversion.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    const extensionHostTargetId = elementIdFor(document, "Target");
    const canvasTargetId = "webview-target";
    expect(extensionHostTargetId).not.toBe(canvasTargetId);
    await publishCanvasObservation(panel, {
      ...canvasObservationSnapshotFor(document.version),
      coordinatePointConversionTargetIds: [canvasTargetId],
      selectedElementSources: [{
        runtimeElementId: canvasTargetId,
        sourceStatementIndex: 2,
        elementType: "point"
      }]
    });
    expect(coordinatePointConversionCanvasTargetsFor(vscodeObservationState.cachedSnapshot().documents[0]?.canvas)).toEqual([{
      runtimeElementId: canvasTargetId,
      sourceStatementIndex: 2
    }]);
    expect(vscodeObservationState.cachedSnapshot().documents[0]?.activeSurface).toBe("canvas");
    expect(vscodeObservationState.cachedSnapshot().documents[0]?.canvas?.coordinatePointConversionTargetIds).toEqual([canvasTargetId]);
    panel.webview.postMessage.mockClear();
    mocks.showQuickPick.mockImplementation(async (items: readonly { kind?: string }[]) =>
      items.find((item) => item.kind === "base")
    );

    commandHandlerFor(command)?.();

    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(editor.edit).toHaveBeenCalledTimes(1));
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "coordinatePointConversionSelection",
      requestId: expect.any(Number),
      documentVersion: document.version,
      successfulTargetSourceStatementIndexes: [2]
    });
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "coordinatePointConversionStart",
      mode,
      origin: "canvas"
    }));
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
  });

  it("cancels native conversion without mutating Source when QuickPick returns Esc", async () => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/conversion-cancel.nui", "file:///tmp/conversion-cancel.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    editor.selection.active = { line: 2, character: source.split("\n")[2]!.indexOf("Target") };
    setup(false, editor, [document]);
    mocks.showQuickPick.mockResolvedValue(undefined);

    commandHandlerFor("nuinuiCAD.convertPointToXYOffset")?.();
    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    expect(editor.edit).not.toHaveBeenCalled();
    expect(document.getText()).toBe(source);
  });

  it("represents every legal shared base with searchable canonical references and an explicit Canvas affordance", async () => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "line Guide = segment(start: Base, end: (20, 0))",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/conversion-candidates.nui", "file:///tmp/conversion-candidates.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    editor.selection.active = { line: 3, character: source.split("\n")[3]!.indexOf("Target") };
    setup(false, editor, [document]);
    mocks.showQuickPick.mockResolvedValue(undefined);

    commandHandlerFor("nuinuiCAD.convertPointToXYOffset")?.();

    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    const items = mocks.showQuickPick.mock.calls[0]?.[0] as Array<{ label: string; kind?: string; detail?: string }>;
    expect(items.find((item) => item.kind === "canvas")?.label).toContain("Canvas");
    expect(items.filter((item) => item.kind === "base").map((item) => item.label)).toEqual(
      expect.arrayContaining(["Base", "Guide.start", "Guide.end"])
    );
    expect(items.filter((item) => item.kind === "base").every((item) => item.detail?.includes(item.label))).toBe(true);
  });

  it.each([
    ["en", "nuinuiCAD: Could not apply coordinate-point conversion (revalidation failed ×1).", "Skipped target details", "Show Details"],
    ["ja", "nuinuiCAD: 座標点の変換を適用できませんでした (再検証に失敗 ×1)。", "スキップした対象の詳細", "詳細を表示"]
  ] as const)("uses host-localized native revalidation presentation when Source changes (%s)", async (language, notification, details, showDetails) => {
    mocks.displayLanguage = language;
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/conversion-stale.nui", "file:///tmp/conversion-stale.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    editor.selection.active = { line: 2, character: source.split("\n")[2]!.indexOf("Target") };
    setup(false, editor, [document]);
    let resolvePick: ((value: unknown) => void) | undefined;
    mocks.showQuickPick.mockImplementation(() => new Promise((resolve) => { resolvePick = resolve; }));

    commandHandlerFor("nuinuiCAD.convertPointToXYOffset")?.();
    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    document.version = 2;
    document.setSourceText(`${source}\n// changed`);
    emitDocumentChange(document);
    const base = (mocks.showQuickPick.mock.calls[0]?.[0] as Array<{ kind?: string }>).find((item) => item.kind === "base");
    resolvePick?.(base);

    await vi.waitFor(() => expect(mocks.showErrorMessage).toHaveBeenCalledWith(notification, showDetails));
    const output = mocks.createOutputChannel.mock.results.at(-1)?.value as {
      appendLine: ReturnType<typeof vi.fn>;
    } | undefined;
    expect(output?.appendLine).toHaveBeenCalledWith(expect.stringContaining(details));
    expect(editor.edit).not.toHaveBeenCalled();
  });

  it("fails closed when Canvas-origin targets change before native apply", async () => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/conversion-canvas-stale.nui", "file:///tmp/conversion-canvas-stale.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    const canvasTargetId = "webview-target";
    await publishCanvasObservation(panel, {
      ...canvasObservationSnapshotFor(document.version),
      coordinatePointConversionTargetIds: [canvasTargetId],
      selectedElementSources: [{
        runtimeElementId: canvasTargetId,
        sourceStatementIndex: 2,
        elementType: "point"
      }]
    });
    let resolvePick: ((value: unknown) => void) | undefined;
    mocks.showQuickPick.mockImplementation(() => new Promise((resolve) => { resolvePick = resolve; }));

    commandHandlerFor("nuinuiCAD.convertPointToXYOffset")?.();
    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    await publishCanvasObservation(panel, {
      ...canvasObservationSnapshotFor(document.version),
      coordinatePointConversionTargetIds: [canvasTargetId],
      selectedElementSources: [{
        runtimeElementId: canvasTargetId,
        sourceStatementIndex: 1,
        elementType: "point"
      }]
    });
    const base = (mocks.showQuickPick.mock.calls[0]?.[0] as Array<{ kind?: string }>).find((item) => item.kind === "base");
    resolvePick?.(base);

    await vi.waitFor(() => expect(mocks.showErrorMessage).toHaveBeenCalled());
    expect(editor.edit).not.toHaveBeenCalled();
  });

  it("fails closed when a Canvas conversion target has no ordinary Source owner", async () => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/conversion-canvas-missing-source-owner.nui", "file:///tmp/conversion-canvas-missing-source-owner.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await publishCanvasObservation(panel, {
      ...canvasObservationSnapshotFor(document.version),
      coordinatePointConversionTargetIds: ["webview-target"],
      selectedElementSources: []
    });

    commandHandlerFor("nuinuiCAD.convertPointToXYOffset")?.();

    await Promise.resolve();
    expect(mocks.showQuickPick).not.toHaveBeenCalled();
    expect(editor.edit).not.toHaveBeenCalled();
  });

  it.each([
    ["ambiguous", [
      { runtimeElementId: "webview-target", sourceStatementIndex: 2, elementType: "point" },
      { runtimeElementId: "webview-target", sourceStatementIndex: 2, elementType: "point" }
    ]],
    ["Module", [{ runtimeElementId: "webview-target", runtimeKind: "moduleBody", sourceStatementPath: [2] }]]
  ] as const)("fails closed for %s Canvas Source ownership", (_label, selectedElementSources) => {
    expect(coordinatePointConversionCanvasTargetsFor({
      ...canvasObservationSnapshotFor(1),
      coordinatePointConversionTargetIds: ["webview-target"],
      selectedElementSources
    })).toEqual([]);
  });

  it("hands off Canvas-origin native QuickPick to Canvas with Canvas runtime target IDs", async () => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/conversion-canvas-visual-pick.nui", "file:///tmp/conversion-canvas-visual-pick.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    const extensionHostTargetId = elementIdFor(document, "Target");
    const canvasTargetId = "webview-target";
    await publishCanvasObservation(panel, {
      ...canvasObservationSnapshotFor(document.version),
      coordinatePointConversionTargetIds: [canvasTargetId],
      selectedElementSources: [{
        runtimeElementId: canvasTargetId,
        sourceStatementIndex: 2,
        elementType: "point"
      }]
    });
    mocks.showQuickPick.mockImplementation(async (items: readonly { kind?: string }[]) =>
      items.find((item) => item.kind === "canvas")
    );

    commandHandlerFor("nuinuiCAD.convertPointToXYOffset")?.();

    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "coordinatePointConversionStart",
      mode: "xy",
      origin: "canvas",
      canvasBasePick: true,
      targetIds: [canvasTargetId]
    })));
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "coordinatePointConversionStart",
      origin: "canvas",
      targetIds: [extensionHostTargetId]
    }));
  });

  it("hands off to the existing Canvas point-pick path only after the explicit native affordance", async () => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/conversion-visual-pick.nui", "file:///tmp/conversion-visual-pick.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    editor.selection.active = { line: 2, character: source.split("\n")[2]!.indexOf("Target") };
    setup(false, editor, [document]);
    const targetId = elementIdFor(document, "Target");
    mocks.showQuickPick.mockImplementation(async (items: readonly { kind?: string }[]) =>
      items.find((item) => item.kind === "canvas")
    );

    commandHandlerFor("nuinuiCAD.convertPointToXYOffset")?.();
    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    const panel = mocks.panels.at(-1)!;
    expect(panel.reveal).toHaveBeenCalled();
    const extensionMessageHandler = panel.webview.onDidReceiveMessage.mock.calls[0]?.[0] as (message: unknown) => Promise<void>;
    const incarnationId = await confirmRawCanvasIncarnation(panel, extensionMessageHandler);
    await extensionMessageHandler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version, incarnationId });
    await vi.waitFor(() => expect(panel.webview.onDidReceiveMessage).toHaveBeenCalledTimes(2));
    const conversionMessageHandler = panel.webview.onDidReceiveMessage.mock.calls.at(-1)?.[0] as (message: unknown) => Promise<void>;
    await conversionMessageHandler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version, incarnationId });
    await vi.waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "coordinatePointConversionStart",
      mode: "xy",
      origin: "source",
      canvasBasePick: true,
      targetIds: [targetId]
    })));
  });

  it.each([
    ["caret", "pending", true],
    ["editor", "pending", false],
    ["caret", "active", true],
    ["editor", "active", false]
  ] as const)("#1914 retires a dispatched Source Pick: %s, %s evaluation, cancel delivered=%s", async (change, phase, deliverCancel) => {
    const source = "nui 1\npoint Base = coordinate(x: 10, y: 20)\npoint Target = coordinate(x: 13, y: 24)";
    const path = "/tmp/coordinate-conversion-retirement.nui";
    const document = documentFor(path, `file://${path}`, source);
    document.languageId = "nui";
    const editor = editorFor(document);
    const caret = { line: 2, character: source.split("\n")[2]!.indexOf("Target") };
    editor.selection = { active: caret, anchor: caret, start: caret, end: caret };
    setup(false, editor, [document]);
    mocks.showQuickPick.mockImplementation(async (items: readonly { kind?: string }[]) =>
      items.find(item => item.kind === "canvas")
    );

    await commandHandlerFor("nuinuiCAD.convertPointToXYOffset")?.();
    const panel = mocks.panels.at(-1)!;
    const [handler] = panel.webview.onDidReceiveMessage.mock.calls[0]!;
    const incarnationId = await confirmRawCanvasIncarnation(panel, handler);
    const ready = { type: "webviewAuthoritativeDocumentReady", documentVersion: 1, incarnationId };
    await handler(ready);
    await panel.webview.onDidReceiveMessage.mock.calls[1]![0](ready);
    const start = panel.webview.postMessage.mock.calls.map(([message]) => message)
      .find(message => message.type === "coordinatePointConversionStart") as Extract<
        ExtensionToVscodeMessage, { type: "coordinatePointConversionStart" }
      >;
    expect(start).toMatchObject({ origin: "source", canvasBasePick: true });

    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: null, dirtySinceSave: false });
    const local = useCadDocumentStore.getState();
    const evaluation = evaluateElementsReference(local.doc.document.elements,
      buildEvaluationOptions({ compiledDocument: local.doc, evaluationLimitIndex: undefined }));
    let evaluationIsCurrent = phase === "active";
    const writes: Array<Promise<unknown>> = [];
    const postCanvasCommit = vi.fn((operationId?: number, coordinatePointConversionRequestId?: number) => {
      const { sourceText, sourceUpdate } = useCadDocumentStore.getState();
      if (sourceUpdate.kind !== "model-patch") throw new Error("expected the conversion's model patch");
      writes.push(handler({
        type: "canvasCommit", mutationKind: "model-patch", expectedDocumentVersion: 1,
        hostDocumentUri: String(canonicalVscodeDocumentId(document.uri)),
        operationId, coordinatePointConversionRequestId, sourceText,
        splices: sourceUpdate.splices
      }));
    });
    const hook = renderHook(() => useVSCodeCoordinatePointConversionSession({
      api: { postMessage: message => { void handler(message); } },
      currentAuthorityFor: () => ({ documentVersion: 1, normalizedSource: source,
        hostDocumentUri: String(canonicalVscodeDocumentId(document.uri)) }),
      currentContextFor: () => ({
        document: { sourceText: source, doc: local.doc, docText: local.docText, diagnostics: local.diagnostics,
          bindingIssueDiagnostics: local.bindingIssueDiagnostics, typedDependencyGraph: local.typedDependencyGraph },
        source: { normalizedSource: source, sourceRevision: local.doc.statementMap.sourceRevision },
        evaluation, evaluationIsCurrent
      }),
      postCanvasCommit
    }));
    const deliver = (message: unknown) => act(() => {
      window.dispatchEvent(new MessageEvent("message", { data: JSON.parse(JSON.stringify(message)) }));
    });
    try {
      deliver(start);
      expect(hook.result.current.session !== null).toBe(phase === "active");
      if (change === "editor") {
        const second = editorFor(document);
        mocks.activeTextEditor = second;
        emitActiveEditorChange(second);
        mocks.activeTextEditor = editor;
        emitActiveEditorChange(editor);
      } else {
        const other = { line: 1, character: 7 };
        editor.selection = { active: other, anchor: other, start: other, end: other };
        for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor });
        editor.selection = { active: caret, anchor: caret, start: caret, end: caret };
        for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor });
      }
      const cancel = panel.webview.postMessage.mock.calls.map(([message]) => message)
        .find(message => message.type === "coordinatePointConversionCancel");
      if (deliverCancel && cancel) deliver(cancel);
      evaluationIsCurrent = true;
      hook.rerender();
      deliver(start); // An in-flight duplicate must not revive a cancelled request.
      if (hook.result.current.session) {
        act(() => hook.result.current.setQuery("Base"));
        act(() => hook.result.current.confirm());
      }
      await Promise.all(writes);
      const result = panel.webview.postMessage.mock.calls.map(([message]) => message)
        .find(message => message.type === "canvasCommitResult");
      if (deliverCancel) {
        expect(postCanvasCommit).not.toHaveBeenCalled();
        expect(hook.result.current.session).toBeNull();
      } else {
        // Intentionally hold cancellation in transport until after confirmation.
        expect(postCanvasCommit).toHaveBeenCalledOnce();
        expect(result).toMatchObject({ status: "rejected", documentVersion: 1 });
      }
      expect(editor.edit).not.toHaveBeenCalled();
      expect(document.getText()).toBe(source);
      expect(cancel).toMatchObject({ requestId: start.requestId });
    } finally {
      hook.unmount();
      useCadDocumentStore.setState(initialCadDocumentState());
      useCadUiStore.setState(initialCadUiState());
    }
  });

  it("keeps the explicit Canvas conversion commit connected to one terminal result", async () => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/conversion-lifecycle.nui", "file:///tmp/conversion-lifecycle.nui", source);
    document.languageId = "nui";
    const editor = editorFor(document);
    editor.selection.active = { line: 2, character: source.split("\n")[2]!.indexOf("Target") };
    setup(false, editor, [document]);
    mocks.showQuickPick.mockImplementation(async (items: readonly { kind?: string }[]) =>
      items.find((item) => item.kind === "canvas")
    );

    commandHandlerFor("nuinuiCAD.convertPointToXYOffset")?.();
    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    const panel = mocks.panels.at(-1)!;
    await vi.waitFor(() => expect(panel.webview.onDidReceiveMessage).toHaveBeenCalledTimes(2));
    const extensionMessageHandler = panel.webview.onDidReceiveMessage.mock.calls[0]?.[0] as
      (message: unknown) => Promise<void>;
    const incarnationId = await confirmRawCanvasIncarnation(panel, extensionMessageHandler);
    await extensionMessageHandler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version, incarnationId });
    const conversionMessageHandler = panel.webview.onDidReceiveMessage.mock.calls.at(-1)?.[0] as
      (message: unknown) => Promise<void>;
    await conversionMessageHandler({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version, incarnationId });
    const startRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "coordinatePointConversionStart") as {
        requestId: number;
        documentUri: string;
        targetIds: readonly string[];
      };
    expect(startRequest).toBeDefined();
    const startup = {
      type: "coordinatePointConversionStarted",
      requestId: startRequest.requestId,
      documentUri: startRequest.documentUri,
      documentVersion: document.version,
      sourceStatementIndex: 2
    };
    panel.webview.postMessage.mockResolvedValue(true);
    await conversionMessageHandler(startup);
    expect(panel.reveal).not.toHaveBeenCalledWith(vscode.ViewColumn.Beside, false);
    await conversionMessageHandler({ ...startup, checked: true });
    expect(panel.reveal).toHaveBeenCalledWith(vscode.ViewColumn.Beside, false);

    const committedSource = `${source}\n// converted\n`;
    editor.edit.mockImplementationOnce(async (callback: (builder: typeof editor.editBuilder) => void) => {
      callback(editor.editBuilder);
      document.version = 2;
      document.setSourceText(committedSource);
      emitDocumentChange(document);
      return true;
    });
    await extensionMessageHandler({
      type: "canvasCommit",
      sourceText: committedSource,
      expectedDocumentVersion: 1,
      mutationKind: "reset",
      operationId: 77,
      coordinatePointConversionRequestId: startRequest.requestId
    });

    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasCommitResult",
      operationId: 77,
      status: "accepted",
      documentVersion: 2
    });

    mocks.showTextDocument.mockClear();
    mocks.showInformationMessage.mockClear();
    const terminalResult = {
      type: "coordinatePointConversionResult" as const,
      requestId: startRequest.requestId,
      operationId: 77,
      documentUri: startRequest.documentUri,
      documentVersion: 2,
      origin: "source" as const,
      mode: "xy" as const,
      status: "applied" as const,
      classification: "all-success" as const,
      successfulTargetIds: startRequest.targetIds,
      successfulTargetCount: startRequest.targetIds.length,
      skippedTargets: [],
      skippedTargetCount: 0
    };
    await conversionMessageHandler(terminalResult);
    await conversionMessageHandler(terminalResult);

    expect(mocks.showInformationMessage).toHaveBeenCalledTimes(1);
    expect(mocks.showTextDocument).toHaveBeenCalledTimes(1);
  });

  it("maps accepted Canvas visual-pick terminal successes to Source statement indexes in result order", async () => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point First = coordinate(x: 10, y: 5)",
      "point Skipped = coordinate(x: 20, y: 5)",
      "point Last = coordinate(x: 30, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/conversion-canvas-visual-terminal.nui", "file:///tmp/conversion-canvas-visual-terminal.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await publishCanvasObservation(panel, {
      ...canvasObservationSnapshotFor(document.version),
      coordinatePointConversionTargetIds: ["canvas-last", "canvas-skipped", "canvas-first"],
      selectedElementSources: [
        { runtimeElementId: "canvas-first", sourceStatementIndex: 2, elementType: "point" },
        { runtimeElementId: "canvas-skipped", sourceStatementIndex: 3, elementType: "point" },
        { runtimeElementId: "canvas-last", sourceStatementIndex: 4, elementType: "point" }
      ]
    });
    mocks.showQuickPick.mockImplementation(async (items: readonly { kind?: string }[]) =>
      items.find((item) => item.kind === "canvas")
    );

    commandHandlerFor("nuinuiCAD.convertPointToXYOffset")?.();

    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "coordinatePointConversionStart",
      origin: "canvas",
      canvasBasePick: true,
      targetIds: ["canvas-last", "canvas-skipped", "canvas-first"]
    })));
    const startRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "coordinatePointConversionStart") as {
        requestId: number;
        documentUri: string;
      };
    const conversionMessageHandler = panel.webview.onDidReceiveMessage.mock.calls.at(-1)?.[0] as
      (message: unknown) => Promise<void>;
    panel.webview.postMessage.mockClear();

    await conversionMessageHandler({
      type: "coordinatePointConversionResult",
      requestId: startRequest.requestId,
      operationId: 77,
      documentUri: startRequest.documentUri,
      documentVersion: 2,
      origin: "canvas",
      mode: "xy",
      status: "applied",
      classification: "partial-success",
      successfulTargetIds: ["canvas-last", "canvas-first"],
      successfulTargetCount: 2,
      skippedTargets: [{
        targetId: "canvas-skipped",
        reason: { code: "target-not-eligible", message: "skipped" }
      }],
      skippedTargetCount: 1
    });

    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "coordinatePointConversionSelection",
      requestId: startRequest.requestId,
      documentVersion: 2,
      successfulTargetSourceStatementIndexes: [4, 2]
    });
  });

  it("keeps Canvas visual-pick terminal handling across Source-to-Canvas focus transfer", async () => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point TargetA = coordinate(x: 10, y: 5)",
      "point TargetB = coordinate(x: 20, y: 5)"
    ].join("\n");
    const document = documentFor("/tmp/conversion-canvas-focus-transfer.nui", "file:///tmp/conversion-canvas-focus-transfer.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await publishCanvasObservation(panel, {
      ...canvasObservationSnapshotFor(document.version),
      coordinatePointConversionTargetIds: ["canvas-target-a", "canvas-target-b"],
      selectedElementSources: [
        { runtimeElementId: "canvas-target-a", sourceStatementIndex: 2, elementType: "point" },
        { runtimeElementId: "canvas-target-b", sourceStatementIndex: 3, elementType: "point" }
      ]
    });
    mocks.showQuickPick.mockImplementation(async (items: readonly { kind?: string }[]) =>
      items.find((item) => item.kind === "canvas")
    );

    commandHandlerFor("nuinuiCAD.convertPointToXYOffset")?.();

    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "coordinatePointConversionStart",
      origin: "canvas",
      canvasBasePick: true,
      targetIds: ["canvas-target-a", "canvas-target-b"]
    })));
    const startRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "coordinatePointConversionStart") as {
        requestId: number;
        documentUri: string;
      };
    const conversionMessageHandler = panel.webview.onDidReceiveMessage.mock.calls.at(-1)?.[0] as
      (message: unknown) => Promise<void>;
    panel.webview.postMessage.mockClear();
    mocks.showWarningMessage.mockClear();

    mocks.activeTextEditor = null;
    mocks.visibleTextEditors = [];
    mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.canvas");
    emitActiveEditorChange(undefined);

    const terminalResult = {
      type: "coordinatePointConversionResult" as const,
      requestId: startRequest.requestId,
      operationId: 77,
      documentUri: startRequest.documentUri,
      documentVersion: document.version,
      origin: "canvas" as const,
      mode: "xy" as const,
      status: "applied" as const,
      classification: "partial-success" as const,
      successfulTargetIds: ["canvas-target-b"],
      successfulTargetCount: 1,
      skippedTargets: [{
        targetId: "canvas-target-a",
        reason: { code: "target-not-eligible", message: "skipped" }
      }],
      skippedTargetCount: 1
    };
    await conversionMessageHandler(terminalResult);
    await conversionMessageHandler(terminalResult);

    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "coordinatePointConversionSelection",
      requestId: startRequest.requestId,
      documentVersion: document.version,
      successfulTargetSourceStatementIndexes: [3]
    });
    expect(mocks.showWarningMessage).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["missing", ["canvas-missing"]],
    ["duplicate", ["canvas-target", "canvas-target"]]
  ] as const)("fails closed for %s Canvas visual-pick terminal target mapping", (_label, successfulTargetIds) => {
    expect(canvasVisualPickSourceStatementIndexesFor([
      { runtimeElementId: "canvas-target", sourceStatementIndex: 2 },
      { runtimeElementId: "canvas-other", sourceStatementIndex: 3 }
    ], successfulTargetIds)).toBeNull();
  });

  it.each(["rejected", "noop"] as const)("does not post Canvas selection for a %s visual-pick result", async (status) => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Target = coordinate(x: 10, y: 5)"
    ].join("\n");
    const document = documentFor(`/tmp/conversion-canvas-visual-${status}.nui`, `file:///tmp/conversion-canvas-visual-${status}.nui`, source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await publishCanvasObservation(panel, {
      ...canvasObservationSnapshotFor(document.version),
      coordinatePointConversionTargetIds: ["canvas-target"],
      selectedElementSources: [{ runtimeElementId: "canvas-target", sourceStatementIndex: 2, elementType: "point" }]
    });
    mocks.showQuickPick.mockImplementation(async (items: readonly { kind?: string }[]) =>
      items.find((item) => item.kind === "canvas")
    );

    commandHandlerFor("nuinuiCAD.convertPointToXYOffset")?.();
    await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "coordinatePointConversionStart",
      origin: "canvas"
    })));
    const startRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "coordinatePointConversionStart") as {
        requestId: number;
        documentUri: string;
      };
    const conversionMessageHandler = panel.webview.onDidReceiveMessage.mock.calls.at(-1)?.[0] as
      (message: unknown) => Promise<void>;
    panel.webview.postMessage.mockClear();

    await conversionMessageHandler({
      type: "coordinatePointConversionResult",
      requestId: startRequest.requestId,
      operationId: 77,
      documentUri: startRequest.documentUri,
      documentVersion: 2,
      origin: "canvas",
      mode: "xy",
      status,
      classification: status === "noop" ? "all-skipped" : "all-success",
      successfulTargetIds: ["canvas-target"],
      successfulTargetCount: 1,
      skippedTargets: [],
      skippedTargetCount: 0
    });

    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "coordinatePointConversionSelection"
    }));
  });
});

describe("VS Code activation command ownership", () => {
  it("does not register Create Geometry and retains Canvas coordinate-point creation", () => {
    setup(false, null, []);

    expect(mocks.registerCommand).not.toHaveBeenCalledWith("nuinuiCAD.createGeometry", expect.any(Function));
    expect(commandHandlerFor("nuinuiCAD.createGeometry")).toBeUndefined();
    expect(mocks.registerCommand).toHaveBeenCalledWith("nuinuiCAD.createFreePointAtPointer", expect.any(Function));
    expect(commandHandlerFor("nuinuiCAD.createFreePointAtPointer")).toEqual(expect.any(Function));
  });
});

describe("VS Code explicit Canvas navigation lifecycle", () => {
  it.each([
    ["LF", "\n", "current"], ["CRLF", "\r\n", "current"],
    ["original editor hidden", "\n", "hidden"], ["source version changed", "\n", "drift"],
    ["occupied default name, comment and EOF caret", "\r\n", "current", true]
  ] as const)("#1956 handles the Source caret after actual Canvas extraction (%s)", async (_, newline, state, collision = false) => {
    const expectedInstance = collision ? "Extracted2" : "Extracted";
    const expectedModule = collision ? "Extracted2Module" : "ExtractedModule";
    const declaration = `instance ${expectedInstance} = ${expectedModule}()`;
    const comment = "// Keep this example: instance Extracted2 = Extracted2Module()";
    const source = [
      "nui 1", "", "module Stamp() {", "  group Body {",
      "    point Anchor = coordinate(x: 0, y: 0)", "  }", "}", "",
      "instance First = Stamp()", "instance Second = Stamp()", "",
      ...(collision ? ["instance Extracted = Stamp()", comment, ""] : []),
      "point Ordinary = coordinate(x: 40, y: 20)"
    ].join(newline);
    const document = documentFor("/tmp/extract-caret.nui", "file:///tmp/extract-caret.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const receive = messageHandlerFor(panel);
    await receive({ type: "webviewReady" });
    await receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });

    const sessionHost = mocks.outlineAnalysisSessionHost.mock.calls[0]?.[0] as {
      languageAnalysisSessionFor: (candidate: TestDocument) => {
        runtimeEvaluationSnapshot: () => { compiled: CompiledDslDocument } | undefined;
      };
    };
    const compiled = sessionHost.languageAnalysisSessionFor(document).runtimeEvaluationSnapshot()?.compiled;
    if (!compiled) throw new Error("expected an exact runtime compilation");
    const elements = compiled.document?.elements ?? [];
    const target = elements.find(element => element.name === "Ordinary");
    if (!target) throw new Error("fixture must have an ordinary point");
    await receive({
      type: "canvasObservationPublication",
      snapshot: {
        ...canvasObservationSnapshotFor(document.version),
        selectedElementIds: [target.id],
        selectedElementSources: selectedElementSourcesForCanvasObservation([target.id], compiled, elements)
      }
    });
    await vi.waitFor(() => expect(latestContextValueFor("nuinuiCAD.extractModuleCanvasTarget")).toBe(true));
    mocks.showInputBox.mockImplementation(async (options: { value: string }) => {
      expect(options.value).toBe(expectedInstance);
      return options.value;
    });
    mocks.showQuickPick.mockImplementation(async (items: readonly { label: string }[]) => {
      const choice = items.find(item => item.label === `Use module name: ${expectedModule}`);
      if (!choice) throw new Error("expected to accept the generated default module name");
      return choice;
    });
    editor.edit.mockImplementationOnce(async (apply: (builder: TestEditor["editBuilder"]) => void) => {
      apply(editor.editBuilder);
      const replacements = editor.editBuilder.replace.mock.calls.map(([range, value]: [vscode.Range, string]) => ({
        from: document.offsetAt(range.start), to: document.offsetAt(range.end), value
      }));
      let next = source;
      for (const change of replacements.sort((a, b) => b.from - a.from)) {
        next = next.slice(0, change.from) + change.value + next.slice(change.to);
      }
      document.setSourceText(next);
      document.version += 1;
      const adjusted = document.positionAt(collision ? next.length : next.indexOf(`module ${expectedModule}`));
      editor.selection = { start: adjusted, end: adjusted, anchor: adjusted, active: adjusted };
      emitDocumentChange(document);
      return true;
    });
    const command = commandHandlerFor("nuinuiCAD.extractModule");
    expect(command).toBeDefined();
    command?.();
    await vi.waitFor(() => expect(mocks.showInformationMessage).toHaveBeenCalledOnce());
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
      undoStopBefore: true, undoStopAfter: true
    });
    const applied = document.getText();
    const lines = applied.split(newline);
    const declarationLine = lines.indexOf(declaration);
    expect(declarationLine).toBeGreaterThan(lines.indexOf(`module ${expectedModule}() {`));
    expect(lines.filter(line => line === declaration)).toHaveLength(1);
    const rawOffset = document.offsetAt(new vscode.Position(declarationLine, 0));
    const normalizedSourceOffset = applied.slice(0, rawOffset).replace(/\r\n/g, "\n").length;
    const oldCaret = editor.selection;
    if (collision) {
      expect(oldCaret.active).toEqual(document.positionAt(applied.length));
      expect(lines).toContain(comment);
      expect(lines).toContain("instance Extracted = Stamp()");
      expect(applied.indexOf(declaration)).toBeLessThan(rawOffset); // The comment is not the declaration.
    }
    const otherEditor = editorFor(documentFor("/tmp/other-caret.nui"));
    const otherCaret = otherEditor.selection;
    if (state === "hidden") {
      mocks.visibleTextEditors = [otherEditor];
      mocks.textDocuments = [document, otherEditor.document];
    } else if (state === "drift") {
      document.setSourceText(applied + newline + "// subsequent edit");
      document.version += 1;
      emitDocumentChange(document);
    }
    await receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    await receive({ type: "canvasObservationPublication", snapshot: canvasObservationSnapshotFor(document.version) });
    expect(mocks.showTextDocument).not.toHaveBeenCalled();
    const navigation = panel.webview.postMessage.mock.calls.map(([message]) => message)
      .filter((message) => message.type === "canvasNavigationRequest");
    if (state === "drift") {
      expect(navigation).toHaveLength(0);
      expect(editor.selection).toBe(oldCaret);
      return;
    }
    expect(navigation).toEqual([{
      type: "canvasNavigationRequest", requestId: expect.any(Number),
      documentVersion: document.version, normalizedSourceOffset
    }]);
    if (state === "hidden") {
      expect(editor.selection).toBe(oldCaret);
      expect(otherEditor.selection).toBe(otherCaret);
    } else {
      const expected = document.positionAt(rawOffset);
      expect(editor.selection.anchor).toEqual(expected);
      expect(editor.selection.active).toEqual(expected);
      expect(applied).toContain("point Ordinary = coordinate(x: 40, y: 20)");
      expect(applied).toContain("instance First = Stamp()");
      expect(applied).toContain("instance Second = Stamp()");
    }
    const { requestId } = navigation[0]!;
    const selection = editor.selection;
    await receive({ type: "canvasNavigationResult", requestId: requestId + 100, status: "resolved", degradations: [] });
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "focusCanvas" }));
    await receive({ type: "canvasNavigationResult", requestId, status: "resolved", degradations: [] });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "focusCanvas", requestId });
    expect(editor.selection).toBe(selection);
  });

  const prepareExtractCanvasHost = async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const document = documentFor("/tmp/extract-host-navigation.nui", "file:///tmp/extract-host-navigation.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    const host = extractModuleHostFor();
    const endpoint = host.activeCanvasEndpoint();
    if (!endpoint) throw new Error("expected an active Canvas endpoint");
    return { document, editor, panel, host, endpoint };
  };

  it("classifies loss of Canvas command-active qualification as retryable", async () => {
    const { document, panel, host, endpoint } = await prepareExtractCanvasHost();
    mocks.activeTabInput = new mocks.TabInputText(document.uri);

    expect(host.navigateCanvasToSourceOffset(endpoint, 0)).toEqual({ accepted: false, retryable: true });

    mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.canvas");
    expect(host.navigateCanvasToSourceOffset(endpoint, 0)).toEqual({ accepted: true });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationRequest",
      requestId: expect.any(Number),
      normalizedSourceOffset: 0,
      documentVersion: document.version
    });
  });

  it("classifies Canvas history in flight as retryable", async () => {
    const { document, editor, panel, host, endpoint } = await prepareExtractCanvasHost();
    let resolveNativeHistory!: () => void;
    const nativeHistory = new Promise<void>((resolve) => {
      resolveNativeHistory = resolve;
    });
    mocks.showTextDocument.mockResolvedValue(editor);
    mocks.executeCommand.mockImplementation((command: string) =>
      command === "undo" ? nativeHistory : Promise.resolve()
    );
    const historyRequest = messageHandlerFor(panel)({
      type: "canvasHistoryRequest",
      direction: "undo",
      expectedDocumentVersion: document.version
    });
    await vi.waitFor(() => expect(mocks.executeCommand).toHaveBeenCalledWith(
      "setContext",
      "nuinuiCAD.canvasHistoryHandoff",
      true
    ));

    expect(host.navigateCanvasToSourceOffset(endpoint, 0)).toEqual({ accepted: false, retryable: true });

    resolveNativeHistory();
    await historyRequest;
  });

  it.each(["session", "panel", "open document"] as const)(
    "classifies an actual invalid Canvas %s condition as terminal",
    async (condition) => {
      const { panel, host, endpoint } = await prepareExtractCanvasHost();
      let invalidEndpoint = endpoint;
      if (condition === "session") {
        panel.dispose();
      } else if (condition === "panel") {
        invalidEndpoint = {
          ...(endpoint as Record<string, unknown>),
          panel: panelFor()
        };
      } else {
        mocks.textDocuments = [];
      }

      expect(host.navigateCanvasToSourceOffset(invalidEndpoint, 0)).toEqual({
        accepted: false,
        retryable: false
      });
    }
  );

  it("carries the exact graph-resolved Source target and revision for an imported caller", async () => {
    const librarySource = [
      "nui 1",
      "export module Panel(value: number) {",
      "  point P = coordinate(x: value, y: 0)",
      "}"
    ].join("\n");
    const source = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance Direct = lib::Panel(value: 20)"
    ].join("\n");
    const document = documentFor("/tmp/imported-reveal.nui", "file:///tmp/imported-reveal.nui", source);
    const editor = editorFor(document);
    editor.selection.active = document.positionAt(source.indexOf("Direct"));
    const languageSession = createLanguageAnalysisSession(source);
    const root: RootCurrentSourceSnapshot = {
      kind: "root-current",
      documentId: documentIdFromHost(document.uri.toString()),
      normalizedSource: source,
      sourceRevision: languageSession.getSourceRevision()
    };
    const library: DependencySavedSourceSnapshot = {
      kind: "dependency-saved",
      documentId: documentIdFromHost("file:///tmp/library.nui"),
      savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:extension-reveal-library"),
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
      declarationContributors: [moduleDeclarationContributor]
    });
    const analysis = analyzeMultiDocumentModuleSemantics(graph);
    const moduleRuntimeContext = createModuleRuntimeContext(graph, analysis);
    const rootNode = graph.nodes.get(root.documentId);
    if (!rootNode) throw new Error("missing imported graph root");
    const compiled = compileDslDocument(root.normalizedSource, {
      preparsed: rootNode.artifact.parsed,
      sourceRevision: root.sourceRevision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext
    });
    if (!graph.valid || !analysis.valid || !moduleRuntimeContext.valid || !compiled.moduleMaterialization) {
      throw new Error("missing genuine imported Module graph materialization");
    }
    const rootDirect = compiled.moduleMaterialization.executionStatements.find((entry) =>
      entry.type === "moduleInstance" &&
      entry.sourceStatementIndex === 2 &&
      String(entry.origin?.sourceDocumentId) === document.uri.toString()
    );
    const dependencyCollision = compiled.moduleMaterialization.executionStatements.find((entry) =>
      entry.sourceStatementIndex === 2 &&
      String(entry.origin?.sourceDocumentId) === "file:///tmp/library.nui"
    );
    expect(rootDirect).toBeDefined();
    expect(dependencyCollision).toBeDefined();
    expect(rootDirect!.runtimeElementId).not.toBe(dependencyCollision!.runtimeElementId);
    const semanticSnapshot = {
      documentVersion: document.version,
      rootDocumentId: document.uri.toString(),
      graphRevision: 41,
      sourceRevision: root.sourceRevision,
      sourceText: source,
      compiled
    };
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 })),
      onDiagnosticsChanged: vi.fn(),
      languageSemanticSnapshotFor: vi.fn(async () => semanticSnapshot)
    };
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });

    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();
    await vi.waitFor(() => expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasNavigationRequest",
      documentVersion: document.version,
      graphRevision: 41,
      sourceRevision: semanticSnapshot.sourceRevision,
      sourceTarget: { kind: "statement-owner", sourceStatementIndex: rootDirect!.sourceStatementIndex },
      runtimeProjection: { candidates: [rootDirect!.runtimeElementId] }
    })));
  });

  it.each(["LocalPoint", "30"] as const)("#2048 dispatches a qualified same-document Module body Reveal on the live Host graph (%s)", async token => {
    const directory = await mkdtemp(join(realpathSync(tmpdir()), "nuinui-2045-reveal-"));
    const root = join(directory, "root.nui");
    const parts = join(directory, "parts.nui");
    const source = [
      "nui 1", "", 'import "./parts.nui" as parts', "",
      "instance A = parts::Panel(x: 10)", "instance B = parts::Panel(x: 50)", "",
      "point Root = coordinate(x: 0, y: 40)", "module Local() {",
      "  point LocalPoint = coordinate(x: 30, y: 40)", "}", "instance LocalUse = Local()", ""
    ].join("\n");
    const library = [
      "nui 1", "", "export module Panel(x: number) {",
      "  point P = coordinate(x: x, y: 10)", "  line Edge = segment(start: (x, 20), end: (x + 10, 20))", "}", ""
    ].join("\n");
    const doc = documentFor(root, `file://${root}`, source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    const caret = doc.positionAt(source.indexOf(token) + 1);
    editor.selection = { start: caret, end: caret, active: caret, anchor: caret };
    const host = createVscodeModuleMultiDocumentHost();
    let panel: TestPanel | undefined;
    try {
      await writeFile(root, source);
      await writeFile(parts, library);
      setup(false, editor, [doc], undefined, () => host.start());
      const semantic = await host.languageSemanticSnapshotFor(doc as unknown as vscode.TextDocument);
      expect(semantic?.compiled.document).toBeTruthy();
      const core = semantic?.compiled;
      const bodyIndex = core?.statements.findIndex(statement => statement.kind === "element" &&
        statement.documentRange.from <= source.indexOf("LocalPoint") && statement.documentRange.to > source.indexOf("LocalPoint"));
      const instanceIndex = core?.statements.findIndex(statement => statement.kind === "moduleInstance" && statement.name === "LocalUse");
      if (instanceIndex === undefined || instanceIndex < 0) throw new Error("missing authored LocalUse");
      const body = core?.moduleMaterialization?.executionStatements.find(entry =>
        entry.origin?.kind === "moduleBody" && entry.sourceStatementIndex === bodyIndex &&
        String(entry.origin.sourceDocumentId) === doc.uri.toString() &&
        entry.instancePath[0] === core.statementMap?.statementIdByStatementIndex?.get(instanceIndex));
      if (!semantic || !body) throw new Error("missing current root-qualified LocalUse body occurrence");

      await vi.waitFor(() => expect(latestContextValueFor("nuinuiCAD.revealInCanvasSourceTarget")).toBe(true));
      const reveal = commandHandlerFor("nuinuiCAD.revealInCanvas");
      expect(reveal).toBeTypeOf("function");
      reveal?.();
      await vi.waitFor(() => expect(mocks.panels).toHaveLength(1));
      panel = mocks.panels[0]!;
      const receive = messageHandlerFor(panel);
      await receive({ type: "webviewReady" });
      await receive({ type: "webviewAuthoritativeDocumentReady", documentVersion: doc.version });
      const requests = () => panel!.webview.postMessage.mock.calls.map(([message]) => message).filter(
        message => message.type === "canvasNavigationRequest"
      );
      await vi.waitFor(() => expect(requests()).toMatchObject([{
        documentVersion: doc.version,
        graphRevision: semantic.graphRevision,
        sourceRevision: semantic.sourceRevision,
        sourceTarget: { kind: "statement-owner", sourceStatementIndex: bodyIndex },
        runtimeProjection: { candidates: [body.runtimeElementId] }
      }]));
      const requestId = requests()[0]!.requestId;
      await receive({ type: "canvasNavigationResult", status: "resolved", requestId, degradations: [] });
      expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "focusCanvas", requestId });
      expect(mocks.showWarningMessage).not.toHaveBeenCalled();
      expect(mocks.showErrorMessage).not.toHaveBeenCalled();
      expect(doc.getText()).toBe(source);
    } finally {
      if (panel) (panel.dispose as () => void)();
      host.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it.each([false, true])("#1799 dispatches current-root Reveal on cold and warm production Canvas (reference=%s)", async reference => {
    const directory = await mkdtemp(join(realpathSync(tmpdir()), "nuinui-1799-reveal-"));
    const root = join(directory, "root.nui");
    const library = join(directory, "library.nui");
    const source = [
      "nui 1", 'import "./library.nui" as lib', "instance I = lib::Helper(x: 10)",
      "line L = segment(start: (0, 40), end: (20, 40))",
      ...(reference ? ["point A = coordinate(x: 0, y: 0)", "point B = offset(from: A, dx: 1, dy: 0)"] : [])
    ].join("\n");
    const librarySource = [
      "nui 1", "export module Helper(x: number) {",
      "  export line Edge = segment(start: (x, 0), end: (x, 20))", "}"
    ].join("\n");
    const document = documentFor(root, `file://${root}`, source);
    document.languageId = "nui";
    const editor = editorFor(document);
    const caret = document.positionAt(reference ? source.indexOf("A, dx") : source.indexOf("line L") + 5);
    editor.selection = { start: caret, end: caret, active: caret, anchor: caret };
    const host = createVscodeModuleMultiDocumentHost();
    let panel: TestPanel | undefined;
    try {
      await writeFile(root, source);
      await writeFile(library, librarySource);
      setup(false, editor, [document], undefined, () => host.start());
      await vi.waitFor(() => expect(latestContextValueFor("nuinuiCAD.revealInCanvasSourceTarget")).toBe(true));
      expect(mocks.panels).toHaveLength(0);
      const semantic = await host.languageSemanticSnapshotFor(document as unknown as vscode.TextDocument);
      const id = semantic?.compiled.document?.elements.find(element => element.name === (reference ? "A" : "L"))?.id;
      if (!semantic || !id) throw new Error("missing current root drawable from the real compiler");
      const binding = semantic.compiled.statementMap?.elementIdByStatementIndex.get(reference ? 4 : 3);
      expect(binding).toBe(id);
      const ownerId = semantic.compiled.statementMap?.elementIdByStatementIndex.get(5);
      if (reference) expect(semantic.compiled.document?.elements.find(element => element.name === "B")?.id).toBe(ownerId);

      commandHandlerFor("nuinuiCAD.revealInCanvas")?.();
      await vi.waitFor(() => expect(mocks.panels).toHaveLength(1));
      panel = mocks.panels[0]!;
      const canvas = panel;
      const handleMessage = messageHandlerFor(canvas);
      await handleMessage({ type: "webviewReady" });
      await handleMessage({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });

      const requests = () => canvas.webview.postMessage.mock.calls.map(([message]) => message).filter(
        message => message.type === "canvasNavigationRequest"
      );
      const expected = {
        type: "canvasNavigationRequest", documentVersion: document.version,
        graphRevision: semantic.graphRevision, sourceRevision: semantic.sourceRevision,
        sourceTarget: reference
          ? { kind: "semantic", semantic: { referenceText: "A" }, ownerSourceStatementIndex: 5 }
          : { kind: "statement-owner", sourceStatementIndex: 3 },
        runtimeProjection: reference
          ? { candidates: [id], ownerCandidates: [ownerId], unresolvedCause: "unresolved" }
          : { candidates: [id] }
      };
      await vi.waitFor(() => expect(requests()).toMatchObject([expected]));
      const firstRequestId = requests()[0]!.requestId;
      await handleMessage({ type: "canvasNavigationResult", status: "resolved", requestId: firstRequestId, degradations: [] });
      expect(canvas.webview.postMessage).toHaveBeenCalledWith({ type: "focusCanvas", requestId: firstRequestId });

      commandHandlerFor("nuinuiCAD.revealInCanvas")?.();
      await vi.waitFor(() => expect(requests()).toMatchObject([expected, expected]));
      expect(requests()[1]!.requestId).not.toBe(firstRequestId);
      expect(mocks.panels).toHaveLength(1);
      expect(mocks.showWarningMessage).not.toHaveBeenCalled();
      expect(mocks.showErrorMessage).not.toHaveBeenCalled();
      expect(editor.edit).not.toHaveBeenCalled();
      expect(document.getText()).toBe(source);
    } finally {
      if (panel) (panel.dispose as () => void)();
      host.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it.each([
    { surface: "another Canvas", notify: "during Reveal", incarnation: "new" },
    { surface: "another Canvas", notify: "after Reveal", incarnation: "new" },
    { surface: "same-document Output Preview", notify: "during Reveal", incarnation: "same" },
    { surface: "same-document Output Preview", notify: "after Reveal", incarnation: "new" }
  ])("#1809 waits for the current Canvas Source ACK: $surface / $notify / $incarnation", async ({ surface, notify, incarnation }) => {
    const doc = documentFor("/tmp/issue1809-a.nui", "file:///tmp/issue1809-a.nui",
      "nui 1\nline L = segment(start: (0, 40), end: (20, 40))");
    const editor = editorFor(doc);
    editor.selection.active = doc.positionAt(doc.getText().indexOf("L ="));
    const otherDocument = documentFor("/tmp/issue1809-e.nui", "file:///tmp/issue1809-e.nui",
      "nui 1\nline M = segment(start: (0, 0), end: (0, 30))");
    const otherEditor = editorFor(otherDocument);
    setup(false, editor, [doc, otherDocument]);
    const canvas = openPanelFor(editor);
    const raw = rawMessageHandlerFor(canvas);
    const oldId = await confirmRawCanvasIncarnation(canvas, raw);
    const sourceAck = (id: string) => ({ type: "webviewAuthoritativeDocumentReady", incarnationId: id, documentVersion: doc.version });
    await raw(sourceAck(oldId));

    const preview = surface.includes("Output Preview");
    const competing = preview ? openOutputPreviewPanelFor(editor) : openPanelFor(otherEditor);
    const otherRaw = rawMessageHandlerFor(competing);
    const otherId = await confirmRawCanvasIncarnation(competing, otherRaw);
    if (preview) await otherRaw({ ...sourceAck(otherId), sourceRevision: 1 });
    else await otherRaw({ ...sourceAck(otherId), documentVersion: otherDocument.version });
    mocks.textDocuments = [doc, otherDocument];
    mocks.visibleTextEditors = [editor, otherEditor];
    mocks.activeTextEditor = editor;
    mocks.activeTabInput = new mocks.TabInputText(doc.uri);

    const posted = () => canvas.webview.postMessage.mock.calls.map(([message]) => message as ExtensionToVscodeMessage);
    const requests = () => posted().filter(message => message.type === "canvasNavigationRequest");
    const challenges = () => posted().filter(message => message.type === "surfaceFeedbackIncarnationChallenge");
    const before = challenges().length;
    canvas.visible = false;
    canvas.active = false;
    if (notify === "during Reveal") emitPanelViewState(canvas);
    canvas.reveal.mockImplementation((_column: unknown, preserveFocus: boolean) => {
      canvas.visible = true;
      canvas.active = !preserveFocus;
      if (notify === "during Reveal") emitPanelViewState(canvas);
    });
    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();
    expect(canvas.reveal).toHaveBeenCalledWith(vscode.ViewColumn.Beside, true);
    expect.soft(requests(), "old Source ACK cannot dispatch after panel.reveal").toHaveLength(0);
    if (notify === "after Reveal") emitPanelViewState(canvas);
    expect(challenges().length).toBeGreaterThan(before);
    const newId = incarnation === "same" ? oldId : "issue1809-restored-canvas";
    if (incarnation === "new") await raw({ type: "webviewReady", incarnationId: newId });
    if (preview) await otherRaw({ ...sourceAck(otherId), sourceRevision: 1 });
    await raw(sourceAck(oldId));
    expect.soft(requests(), "neither old Canvas nor other surface ACK is sufficient").toHaveLength(0);
    await raw({ type: "surfaceFeedbackIncarnationAcknowledgement", challengeId: challenges().at(-1)!.challengeId, incarnationId: newId });
    if (incarnation === "new") await raw(sourceAck(oldId));
    expect.soft(requests(), "challenge ACK alone is not Source ACK").toHaveLength(0);
    await raw(sourceAck(newId));
    await raw(sourceAck(newId));
    expect(requests()).toMatchObject([{
      documentVersion: doc.version,
      normalizedSourceOffset: doc.getText().indexOf("L =")
    }]);
    expect(competing.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasNavigationRequest" }));
    const requestId = requests()[0]!.requestId;
    await raw({ type: "canvasNavigationResult", requestId, status: "resolved", degradations: [] });
    expect(posted().filter(message => message.type === "focusCanvas")).toMatchObject([{ requestId }]);
    expect(mocks.showWarningMessage).not.toHaveBeenCalled();
    expect(editor.edit).not.toHaveBeenCalled();
  });

  it.each(["superseded", "caret moved", "Source edited"] as const)("#1809 ignores stale navigation while Canvas rehydrates: %s", async outcome => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint B = coordinate(x: 20, y: 0)";
    const doc = documentFor("/tmp/issue1809-pending.nui", "file:///tmp/issue1809-pending.nui", source);
    const editor = editorFor(doc);
    const moveCaret = (name: string) => {
      editor.selection.active = doc.positionAt(doc.getText().indexOf(`${name} =`));
    };
    moveCaret("A");
    setup(false, editor);
    const canvas = openPanelFor(editor);
    const raw = rawMessageHandlerFor(canvas);
    const old = await confirmRawCanvasIncarnation(canvas, raw);
    await raw({ type: "webviewAuthoritativeDocumentReady", incarnationId: old, documentVersion: doc.version });
    const posted = () => canvas.webview.postMessage.mock.calls.map(([message]) => message as ExtensionToVscodeMessage);
    const requests = () => posted().filter(message => message.type === "canvasNavigationRequest");
    const reveal = () => commandHandlerFor("nuinuiCAD.revealInCanvas")?.();
    const countChallenges = () => posted().filter(message => message.type === "surfaceFeedbackIncarnationChallenge").length;
    const before = countChallenges();
    reveal();
    const oldRequestId = requests()[0]!.requestId;
    expect(countChallenges()).toBe(before); // An already visible current Canvas does not resync.
    canvas.visible = false;
    canvas.active = false;
    emitPanelViewState(canvas);
    canvas.reveal.mockImplementation((_column: unknown, preserveFocus: boolean) => {
      canvas.visible = true;
      canvas.active = !preserveFocus;
    });
    reveal();
    expect(requests()).toHaveLength(1);
    // A late response from the old visible Canvas cannot regain focus.
    await raw({ type: "canvasNavigationResult", requestId: oldRequestId, status: "resolved", degradations: [] });
    expect(posted().filter(message => message.type === "focusCanvas")).toHaveLength(0);
    moveCaret("B");
    if (outcome === "superseded") reveal();
    if (outcome === "Source edited") {
      doc.setSourceText(source + "\npoint C = coordinate(x: 5, y: 5)");
      doc.version++;
      emitDocumentChange(doc);
    }
    const current = "issue1809-next";
    await raw({ type: "webviewReady", incarnationId: current });
    const challenge = posted().filter(message => message.type === "surfaceFeedbackIncarnationChallenge").at(-1)!;
    await raw({ type: "surfaceFeedbackIncarnationAcknowledgement", challengeId: challenge.challengeId, incarnationId: current });
    await raw({ type: "webviewAuthoritativeDocumentReady", incarnationId: current, documentVersion: doc.version });
    if (outcome === "superseded") {
      expect(requests()).toHaveLength(2);
      expect(requests()[1]).toMatchObject({ normalizedSourceOffset: source.indexOf("B =") });
      expect(requests()[1]!.requestId).not.toBe(oldRequestId);
    } else {
      expect(requests()).toHaveLength(1);
    }
  });

  const prepareNavigation = async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const document = documentFor("/tmp/navigation-focus.nui", "file:///tmp/navigation-focus.nui", source);
    const editor = editorFor(document);
    editor.selection.active = { line: 1, character: source.split("\n")[1]!.indexOf("A") };
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();
    const navigationRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message?.type === "canvasNavigationRequest")
      .at(-1) as { requestId: number };
    return { document, panel, navigationRequest };
  };

  const focusMessagesFor = (panel: TestPanel) => panel.webview.postMessage.mock.calls
    .map(([message]) => message)
    .filter((message) => message?.type === "focusCanvas");

  it("does not open Canvas when the source cursor has no runtime target", () => {
    const source = "nui 1\n// comment only";
    const document = documentFor("/tmp/no-target.nui", "file:///tmp/no-target.nui", source);
    const editor = editorFor(document);
    editor.selection.active = { line: 1, character: 3 };
    setup(false, editor, [document]);

    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();
  });

  it("reports source analysis unavailable for a fatal exact-current source without opening Canvas", () => {
    const source = "nui 1\npoint Broken = coordinate(";
    const document = documentFor("/tmp/reveal-fatal.nui", "file:///tmp/reveal-fatal.nui", source);
    const editor = editorFor(document);
    editor.selection.active = { line: 1, character: 8 };
    setup(false, editor, [document]);

    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "Reveal in Canvas is unavailable because source analysis is not ready."
    );
  });

  it("waits for authoritative Webview hydration and latest request wins", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const document = documentFor("/tmp/reveal.nui", "file:///tmp/reveal.nui", source);
    const editor = editorFor(document);
    editor.selection.active = { line: 1, character: source.split("\n")[1]!.indexOf("A") };
    setup(false, editor, [document]);

    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();
    const panel = mocks.panels[0]!;
    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();
    expect(panel.webview.postMessage.mock.calls.filter(([message]) => message?.type === "canvasNavigationRequest")).toHaveLength(0);

    await messageHandlerFor(panel)({ type: "webviewReady" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "replaceTextDocument",
      imageResources: {},
      sourceText: source,
      documentVersion: 1,
      hostDocumentUri: String(canonicalVscodeDocumentId(document.uri))
    });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });

    const navigationRequests = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message?.type === "canvasNavigationRequest");
    expect(navigationRequests).toHaveLength(1);
    expect(navigationRequests[0]).toMatchObject({
      type: "canvasNavigationRequest",
      documentVersion: 1,
      normalizedSourceOffset: source.indexOf("A")
    });
    expect(navigationRequests[0]).not.toHaveProperty("sourceTarget");
    expect(navigationRequests[0]).not.toHaveProperty("runtimeProjection");
  });

  it("defers Canvas focus while the destination panel is inactive", async () => {
    const { panel, navigationRequest } = await prepareNavigation();
    panel.active = false;
    panel.webview.postMessage.mockClear();
    panel.reveal.mockClear();

    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: navigationRequest.requestId,
      status: "resolved",
      degradations: []
    });

    expect(panel.reveal).toHaveBeenCalledWith(2, false);
    expect(focusMessagesFor(panel)).toHaveLength(0);
  });

  it("flushes one deferred Canvas focus when the destination becomes active", async () => {
    const { panel, navigationRequest } = await prepareNavigation();
    panel.active = false;
    panel.webview.postMessage.mockClear();

    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: navigationRequest.requestId,
      status: "resolved",
      degradations: []
    });

    panel.active = true;
    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();

    expect(focusMessagesFor(panel)).toEqual([{
      type: "focusCanvas",
      requestId: navigationRequest.requestId
    }]);
  });

  it("does not duplicate deferred Canvas focus for repeated active view-state events", async () => {
    const { panel, navigationRequest } = await prepareNavigation();
    panel.active = false;
    panel.webview.postMessage.mockClear();

    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: navigationRequest.requestId,
      status: "resolved",
      degradations: []
    });

    panel.active = true;
    const viewStateHandler = (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler;
    viewStateHandler();
    viewStateHandler();

    expect(focusMessagesFor(panel)).toHaveLength(1);
  });

  it("sends Canvas focus immediately when the destination panel is already active", async () => {
    const { panel, navigationRequest } = await prepareNavigation();
    panel.webview.postMessage.mockClear();
    panel.reveal.mockClear();

    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: navigationRequest.requestId,
      status: "resolved",
      degradations: []
    });

    expect(panel.reveal).toHaveBeenCalledWith(2, false);
    expect(focusMessagesFor(panel)).toEqual([{
      type: "focusCanvas",
      requestId: navigationRequest.requestId
    }]);
    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();
    expect(focusMessagesFor(panel)).toHaveLength(1);
  });

  it("clears deferred Canvas focus when navigation completes", async () => {
    const { panel, navigationRequest } = await prepareNavigation();
    panel.active = false;
    panel.webview.postMessage.mockClear();

    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: navigationRequest.requestId,
      status: "resolved",
      degradations: []
    });
    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: navigationRequest.requestId,
      status: "focused"
    });

    panel.active = true;
    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();

    expect(focusMessagesFor(panel)).toHaveLength(0);
  });

  it("prevents a superseded deferred request from focusing the Canvas", async () => {
    const { panel, navigationRequest: firstRequest } = await prepareNavigation();
    panel.active = false;
    panel.webview.postMessage.mockClear();

    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: firstRequest.requestId,
      status: "resolved",
      degradations: []
    });
    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();
    const secondRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message?.type === "canvasNavigationRequest")
      .at(-1) as { requestId: number };

    panel.active = true;
    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();
    expect(focusMessagesFor(panel)).toHaveLength(0);

    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: firstRequest.requestId,
      status: "resolved",
      degradations: []
    });
    expect(focusMessagesFor(panel)).toHaveLength(0);

    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: secondRequest.requestId,
      status: "resolved",
      degradations: []
    });
    expect(focusMessagesFor(panel)).toEqual([{
      type: "focusCanvas",
      requestId: secondRequest.requestId
    }]);
  });

  it("prevents an invalidated deferred request from focusing after a document reset", async () => {
    const { document, panel, navigationRequest } = await prepareNavigation();
    panel.active = false;
    panel.webview.postMessage.mockClear();

    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: navigationRequest.requestId,
      status: "resolved",
      degradations: []
    });
    document.version = 2;
    emitDocumentChange(document);

    panel.active = true;
    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();

    expect(focusMessagesFor(panel)).toHaveLength(0);
  });

  it("clears deferred Canvas focus when navigation fails", async () => {
    const { panel, navigationRequest } = await prepareNavigation();
    panel.active = false;
    panel.webview.postMessage.mockClear();

    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: navigationRequest.requestId,
      status: "resolved",
      degradations: []
    });
    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: navigationRequest.requestId,
      status: "failed",
      reason: "source-mismatch"
    });

    panel.active = true;
    (panel as TestPanel & { viewStateHandler: () => void }).viewStateHandler();

    expect(focusMessagesFor(panel)).toHaveLength(0);
  });

  it("keeps Reveal and Canvas-to-Source navigation isolated per document session", async () => {
    const sourceA = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const sourceB = [
      "nui 1",
      "point B = coordinate(x: 10, y: 0)"
    ].join("\n");
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui", sourceA);
    const documentB = documentFor("/tmp/b.nui", "file:///tmp/b.nui", sourceB);
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    editorA.selection.active = { line: 1, character: "point A = coordinate(x: 0, y: 0)".indexOf("A") };
    editorB.selection.active = { line: 1, character: "point B = coordinate(x: 10, y: 0)".indexOf("B") };
    setup(false, editorA, [documentA, documentB]);
    const panelA = openPanelFor(editorA);
    mocks.activeTextEditor = editorB;
    mocks.visibleTextEditors = [editorA, editorB];
    mocks.textDocuments = [documentA, documentB];
    mocks.activeTabInput = new mocks.TabInputText(editorB.document.uri);
    commandHandlerFor("nuinuiCAD.openCanvas")?.();
    const panelB = mocks.panels[1]!;

    await messageHandlerFor(panelB)({ type: "webviewReady" });
    await messageHandlerFor(panelB)({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();

    expect(panelB.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasNavigationRequest",
      normalizedSourceOffset: sourceB.indexOf("B")
    }));
    expect(panelA.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasNavigationRequest" }));

    panelA.active = true;
    panelB.active = false;
    mocks.activeTextEditor = editorA;
    mocks.visibleTextEditors = [editorA, editorB];
    mocks.activeTabInput = new mocks.TabInputWebview("mainThreadWebview-nuinuiCAD.canvas");
    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const request = panelA.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasSourceDefinitionRequest") as { requestId: number } | undefined;
    expect(request).toBeDefined();

    mocks.showTextDocument.mockResolvedValue(editorA);
    await messageHandlerFor(panelA)({
      type: "canvasSourceDefinitionResult",
      requestId: request!.requestId,
      documentVersion: 1,
      range: { from: sourceA.indexOf("A"), to: sourceA.indexOf("A") + 1 }
    });

    expect(mocks.showTextDocument).toHaveBeenCalledWith(documentA, expect.objectContaining({ preserveFocus: false }));
    expect(mocks.showTextDocument).not.toHaveBeenCalledWith(documentB, expect.anything());
  });

  it("reuses an already-visible cross-file Source Definition editor", async () => {
    const rootSource = "nui 1\npoint Root = coordinate(x: 0, y: 0)";
    const targetSource = "nui 1\npoint Dependency = coordinate(x: 10, y: 20)";
    const rootDocument = documentFor("/tmp/source-definition-root.nui", "file:///tmp/source-definition-root.nui", rootSource);
    const targetDocument = documentFor("/tmp/source-definition-dependency.nui", "file:///tmp/source-definition-dependency.nui", targetSource);
    const rootEditor = editorFor(rootDocument);
    const targetEditor = editorFor(targetDocument);
    rootEditor.viewColumn = 1;
    targetEditor.viewColumn = 3;
    const targetFrom = targetSource.indexOf("Dependency");

    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 })),
      onDiagnosticsChanged: vi.fn(),
      canvasSourceDefinitionFor: vi.fn().mockResolvedValue({
        handled: true,
        value: {
          targetUri: targetDocument.uri,
          normalizedSource: targetSource,
          range: { from: targetFrom, to: targetFrom + "Dependency".length },
          sourceIdentity: { kind: "dependency-saved", documentId: targetDocument.uri.toString() }
        }
      })
    };
    setup(false, rootEditor, [rootDocument, targetDocument]);
    const panel = openPanelFor(rootEditor);
    mocks.visibleTextEditors = [rootEditor, targetEditor];
    mocks.textDocuments = [rootDocument, targetDocument];
    mocks.openTextDocument.mockResolvedValue(targetDocument);
    mocks.showTextDocument.mockResolvedValue(targetEditor);

    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const request = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasSourceDefinitionRequest") as { requestId: number };
    const targetStart = targetDocument.positionAt(targetFrom);
    await messageHandlerFor(panel)({
      type: "canvasSourceDefinitionResult",
      requestId: request.requestId,
      documentVersion: 1,
      runtimeElementId: "dependency-runtime"
    });

    expect(mocks.multiDocumentHost.canvasSourceDefinitionFor).toHaveBeenCalledWith(rootDocument, "dependency-runtime");
    expect(mocks.showTextDocument).toHaveBeenCalledWith(targetDocument, expect.objectContaining({
      viewColumn: targetEditor.viewColumn,
      preserveFocus: false,
      preview: false,
      selection: expect.objectContaining({ start: targetStart, end: targetStart })
    }));
    expect(mocks.showTextDocument.mock.calls[0]?.[1].viewColumn).not.toBe(rootEditor.viewColumn);
    expect(mocks.executeCommand).toHaveBeenCalledWith("editor.unfold");
    expect(targetEditor.revealRange).toHaveBeenCalledWith(
      expect.objectContaining({ start: targetStart, end: targetDocument.positionAt(targetFrom + "Dependency".length) }),
      1
    );
  });

  it("keeps the root-column fallback for a cross-file Source Definition target that is not visible", async () => {
    const rootSource = "nui 1\npoint Root = coordinate(x: 0, y: 0)";
    const targetSource = "nui 1\npoint Dependency = coordinate(x: 10, y: 20)";
    const rootDocument = documentFor("/tmp/source-definition-fallback-root.nui", "file:///tmp/source-definition-fallback-root.nui", rootSource);
    const targetDocument = documentFor("/tmp/source-definition-fallback-dependency.nui", "file:///tmp/source-definition-fallback-dependency.nui", targetSource);
    const rootEditor = editorFor(rootDocument);
    const targetEditor = editorFor(targetDocument);
    rootEditor.viewColumn = 4;
    targetEditor.viewColumn = 6;
    const targetFrom = targetSource.indexOf("Dependency");

    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 })),
      onDiagnosticsChanged: vi.fn(),
      canvasSourceDefinitionFor: vi.fn().mockResolvedValue({
        handled: true,
        value: {
          targetUri: targetDocument.uri,
          normalizedSource: targetSource,
          range: { from: targetFrom, to: targetFrom + "Dependency".length },
          sourceIdentity: { kind: "dependency-saved", documentId: targetDocument.uri.toString() }
        }
      })
    };
    setup(false, rootEditor, [rootDocument, targetDocument]);
    const panel = openPanelFor(rootEditor);
    mocks.visibleTextEditors = [rootEditor];
    mocks.textDocuments = [rootDocument, targetDocument];
    mocks.openTextDocument.mockResolvedValue(targetDocument);
    mocks.showTextDocument.mockResolvedValue(targetEditor);

    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const request = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasSourceDefinitionRequest") as { requestId: number };
    const targetStart = targetDocument.positionAt(targetFrom);
    await messageHandlerFor(panel)({
      type: "canvasSourceDefinitionResult",
      requestId: request.requestId,
      documentVersion: 1,
      runtimeElementId: "dependency-runtime"
    });

    expect(mocks.visibleTextEditors).not.toContain(targetEditor);
    expect(mocks.showTextDocument).toHaveBeenCalledWith(targetDocument, expect.objectContaining({
      viewColumn: rootEditor.viewColumn,
      preserveFocus: false,
      preview: false,
      selection: expect.objectContaining({ start: targetStart, end: targetStart })
    }));
    expect(mocks.executeCommand).toHaveBeenCalledWith("editor.unfold");
    expect(targetEditor.revealRange).toHaveBeenCalledWith(
      expect.objectContaining({ start: targetStart, end: targetDocument.positionAt(targetFrom + "Dependency".length) }),
      1
    );
  });

  it.each([
    { label: "qualified inactive", qualified: true, column: 6, exact: true, visible: false, expected: 6 },
    { label: "qualified visible priority", qualified: true, column: 6, exact: true, visible: true, expected: 3 },
    { label: "qualified closed with unrelated tabs", qualified: true, column: 6, exact: false, visible: false, expected: 4 },
    { label: "local inactive in Canvas group", qualified: false, column: 1, exact: true, visible: false, expected: 1 },
    { label: "inactive duplicates prefer an existing non-Canvas group", qualified: false, column: 7, exact: true, visible: false, expected: 7, duplicateInCanvas: true },
    { label: "qualified focus leaves during delayed open", qualified: true, column: 6, exact: true, visible: false, expected: 6, leavesDuringOpen: true },
    { label: "local focus leaves during delayed open", qualified: false, column: 1, exact: true, visible: false, expected: 1, leavesDuringOpen: true },
    { label: "qualified focus leaves and returns during unfold", qualified: true, column: 6, exact: true, visible: false, expected: 6, leavesDuringUnfold: true }
  ])("#2091 reuses only an exact existing Source tab: $label", async ({ qualified, column, exact, visible, expected, duplicateInCanvas, leavesDuringOpen, leavesDuringUnfold }) => {
    const source = "nui 1\npoint Destination = coordinate(x: 0, y: 0)";
    const range = { from: 12, to: 23 };
    expect(source.slice(range.from, range.to)).toBe("Destination");
    const target = documentFor("/tmp/f12-destination.nui", "file:///tmp/f12-destination.nui", source);
    const root = qualified ? documentFor("/tmp/f12-root.nui", "file:///tmp/f12-root.nui", "nui 1") : target;
    const rootEditor = editorFor(root);
    rootEditor.viewColumn = 4;
    const targetEditor = editorFor(target);
    targetEditor.viewColumn = visible ? 3 : expected;
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 })),
      onDiagnosticsChanged: vi.fn(),
      canvasSourceDefinitionFor: vi.fn().mockResolvedValue(qualified ? {
        handled: true, value: {
          targetUri: target.uri, normalizedSource: source, range,
          sourceIdentity: { kind: "dependency-saved", documentId: target.uri.toString() }
        }
      } : { handled: false })
    };
    setup(false, rootEditor, qualified ? [root, target] : [root]);
    const panel = openPanelFor(rootEditor);
    mocks.visibleTextEditors = qualified ? (visible ? [rootEditor, targetEditor] : [rootEditor]) : [];
    mocks.openTextDocument.mockResolvedValue(target);
    const other = documentFor("/other/f12-destination.nui", "file:///other/f12-destination.nui", source);
    const input = new mocks.TabInputText(exact ? target.uri : other.uri);
    const wrongKind = { uri: target.uri };
    const group = Object.assign(mockTabGroup(column, true), { tabs: [{ input: wrongKind }, { input }] });
    const canvasInput = mocks.activeTabInput;
    mocks.tabGroupsForDefinition = duplicateInCanvas ? [{ viewColumn: 1, tabs: [{ input }] }, group] : [group];
    const layouts: Array<number | undefined> = [];
    // Simulate distinct native groups independently of the routing helper.
    const tabsByColumn = new Map<number, Set<unknown>>([
      [1, new Set(["Canvas"])], [4, new Set([root.uri.toString()])], [column, new Set([exact ? target.uri.toString() : other.uri.toString()])]
    ]);
    if (visible) tabsByColumn.set(3, new Set([target.uri.toString()]));
    if (duplicateInCanvas) tabsByColumn.get(1)!.add(target.uri.toString());
    const tabCount = () => [...tabsByColumn.values()].filter(tabs => tabs.has(target.uri.toString())).length;
    const beforeGroups = tabsByColumn.size;
    const beforeTargetTabs = tabCount();
    let completeOpen: (() => void) | undefined;
    mocks.showTextDocument.mockImplementation(async (document, options) => {
      layouts.push(options.viewColumn);
      if (document !== target) throw new Error("wrong Source document");
      const tabs = tabsByColumn.get(options.viewColumn) ?? new Set();
      tabs.add(document.uri.toString());
      tabsByColumn.set(options.viewColumn, tabs);
      mocks.activeTabInput = input;
      mocks.activeTabColumn = options.viewColumn;
      panel.active = false;
      mocks.activeTextEditor = targetEditor;
      emitTabsChange();
      emitActiveEditorChange(targetEditor);
      if (leavesDuringOpen) await new Promise<void>(resolve => { completeOpen = resolve; });
      return targetEditor;
    });
    const originalSelection = targetEditor.selection;
    const unfolds = () => mocks.executeCommand.mock.calls.filter(([id]) => id === "editor.unfold").length;
    const unfoldBefore = unfolds();
    let finishUnfold: (() => void) | undefined;
    if (leavesDuringUnfold) {
      const execute = mocks.executeCommand.getMockImplementation();
      mocks.executeCommand.mockImplementation((...args) => args[0] === "editor.unfold"
        ? new Promise<void>(resolve => { finishUnfold = resolve; })
        : execute?.(...args));
    }
    for (let run = 0; run < (leavesDuringOpen || leavesDuringUnfold ? 1 : 2); run++) {
      mocks.activeTabColumn = 1;
      mocks.activeTabInput = canvasInput;
      panel.active = true;
      emitTabsChange();
      commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
      const request = [...panel.webview.postMessage.mock.calls].reverse().find(([m]) => m?.type === "canvasSourceDefinitionRequest")?.[0] as { requestId: number };
      const navigation = messageHandlerFor(panel)({
        type: "canvasSourceDefinitionResult", requestId: request.requestId, documentVersion: 1,
        runtimeElementId: "destination", range
      });
      if (leavesDuringOpen || leavesDuringUnfold) {
        await vi.waitFor(() => expect(leavesDuringOpen ? completeOpen : finishUnfold).toBeDefined());
        mocks.activeTabInput = new mocks.TabInputText(other.uri);
        mocks.activeTabColumn = 4;
        mocks.activeTextEditor = editorFor(other);
        emitTabsChange();
        if (leavesDuringUnfold) {
          mocks.activeTabInput = input;
          mocks.activeTabColumn = column;
          mocks.activeTextEditor = targetEditor;
          emitTabsChange();
          finishUnfold!();
        } else completeOpen!();
      }
      await navigation;
    }
    if (leavesDuringOpen || leavesDuringUnfold) {
      expect(layouts).toEqual([expected]);
      if (leavesDuringOpen) expect(targetEditor.selection).toBe(originalSelection);
      else expect(targetEditor.selection.active).toMatchObject(target.positionAt(range.from));
      expect(targetEditor.revealRange).not.toHaveBeenCalled();
      expect(unfolds()).toBe(unfoldBefore + (leavesDuringUnfold ? 1 : 0));
      return;
    }
    expect(layouts).toEqual([expected, expected]);
    expect(tabsByColumn.size).toBe(beforeGroups);
    expect(tabCount()).toBe(beforeTargetTabs + (exact ? 0 : 1));
    const start = target.positionAt(range.from);
    expect(mocks.showTextDocument).toHaveBeenLastCalledWith(target, expect.objectContaining({ preserveFocus: false, preview: false }));
    if (exact && !visible) {
      expect(mocks.showTextDocument.mock.lastCall?.[1]).not.toHaveProperty("selection");
      expect(targetEditor.selection.active).toMatchObject(start);
    } else {
      expect(mocks.showTextDocument.mock.lastCall?.[1]).toHaveProperty("selection", expect.objectContaining({ start, end: start }));
    }
    expect(targetEditor.revealRange).toHaveBeenLastCalledWith(expect.objectContaining({
      start, end: target.positionAt(range.to)
    }), 1);
  });

  it.each(["inactive", "visible"] as const)(
    "#2091 superseded local F12 cannot open a $0 tab or displace the newer focus guard",
    async (placementAtOldCompletion) => {
      const source = "nui 1\npoint Old = coordinate(x: 0, y: 0)\npoint New = coordinate(x: 10, y: 0)";
      const doc = documentFor("/tmp/f12-overlap.nui", "file:///tmp/f12-overlap.nui", source);
      const editor = editorFor(doc);
      editor.viewColumn = 3;
      const completions: (() => void)[] = [];
      const resolveDefinition = vi.fn(() => new Promise<{ handled: false }>(resolve => {
        completions.push(() => resolve({ handled: false }));
      }));
      mocks.multiDocumentHost = {
        diagnosticsStateFor: vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 })),
        onDiagnosticsChanged: vi.fn(),
        canvasSourceDefinitionFor: resolveDefinition
      };
      setup(false, editor, [doc]);
      const panel = openPanelFor(editor);
      const canvasInput = mocks.activeTabInput;
      const sourceInput = new mocks.TabInputText(doc.uri);
      const canvasGroup = Object.assign(mockTabGroup(1, true), { tabs: [{ input: canvasInput }] });
      const sourceGroup = Object.assign(mockTabGroup(3, true), { tabs: [{ input: sourceInput }] });
      mocks.visibleTextEditors = [];
      mocks.tabGroupsForDefinition = [sourceGroup, canvasGroup];
      const other = documentFor("/tmp/f12-other.nui", "file:///tmp/f12-other.nui", source);
      const focusSource = () => {
        mocks.activeTabColumn = 3;
        mocks.activeTabInput = sourceInput;
        mocks.activeTextEditor = editor;
        panel.active = false;
        emitTabsChange();
        emitActiveEditorChange(editor);
      };
      let completeNative!: () => void;
      mocks.showTextDocument.mockImplementationOnce(() => new Promise(resolve => {
        completeNative = () => { focusSource(); resolve(editor); };
      })).mockResolvedValue(editor);
      let completeUnfold: (() => void) | undefined;
      const execute = mocks.executeCommand.getMockImplementation();
      mocks.executeCommand.mockImplementation((...args) => args[0] === "editor.unfold" && !completeUnfold
        ? new Promise<void>(resolve => { completeUnfold = resolve; })
        : execute?.(...args));
      const navigate = (name: "Old" | "New") => {
        commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
        const request = [...panel.webview.postMessage.mock.calls].reverse().find(([m]) => m?.type === "canvasSourceDefinitionRequest")?.[0] as { requestId: number };
        const from = source.indexOf(name);
        return messageHandlerFor(panel)({
          type: "canvasSourceDefinitionResult", requestId: request.requestId, documentVersion: 1,
          runtimeElementId: name, range: { from, to: from + name.length }
        });
      };
      const old = navigate("Old");
      const latest = navigate("New");
      await vi.waitFor(() => expect(completions).toHaveLength(2));
      completions[1]!();
      await vi.waitFor(() => expect(completeNative).toBeDefined());
      if (placementAtOldCompletion === "visible") {
        completeNative();
        await vi.waitFor(() => expect(completeUnfold).toBeDefined());
        // Native activation of the newer request also makes its Source editor visible.
        mocks.visibleTextEditors = [editor];
      }
      completions[0]!();
      await old;
      if (placementAtOldCompletion === "inactive") {
        completeNative();
        await vi.waitFor(() => expect(completeUnfold).toBeDefined());
      }
      expect(editor.selection.active).toMatchObject(doc.positionAt(source.indexOf("New")));
      mocks.activeTabColumn = 1;
      mocks.activeTabInput = new mocks.TabInputText(other.uri);
      mocks.activeTextEditor = editorFor(other);
      emitTabsChange();
      focusSource();
      completeUnfold!();
      await latest;
      expect(mocks.showTextDocument).toHaveBeenCalledExactlyOnceWith(doc, {
        viewColumn: 3, preserveFocus: false, preview: false
      });
      expect(editor.revealRange).not.toHaveBeenCalled();
    });

  it("falls back to the current root Source range when the multi-document host declines ownership", async () => {
    const source = "nui 1\npoint Root = coordinate(x: 0, y: 0)";
    const document = documentFor("/tmp/source-definition-local.nui", "file:///tmp/source-definition-local.nui", source);
    const editor = editorFor(document);
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 })),
      onDiagnosticsChanged: vi.fn(),
      canvasSourceDefinitionFor: vi.fn().mockResolvedValue({ handled: false })
    };
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const request = panel.webview.postMessage.mock.calls.find(([message]) => message?.type === "canvasSourceDefinitionRequest")?.[0] as { requestId: number };
    const range = { from: source.indexOf("Root"), to: source.indexOf("Root") + "Root".length };
    mocks.showTextDocument.mockResolvedValue(editor);

    await handler({
      type: "canvasSourceDefinitionResult",
      requestId: request.requestId,
      documentVersion: 1,
      runtimeElementId: "webview-local-runtime",
      range
    });

    expect(mocks.multiDocumentHost.canvasSourceDefinitionFor).toHaveBeenCalledWith(
      document,
      "webview-local-runtime"
    );
    expect(mocks.showTextDocument).toHaveBeenCalledWith(document, expect.objectContaining({
      preserveFocus: false,
      selection: expect.objectContaining({
        start: document.positionAt(range.from),
        end: document.positionAt(range.from)
      })
    }));
  });

  it("does not use a Webview range when the host owns the request without a target", async () => {
    const source = "nui 1\npoint Root = coordinate(x: 0, y: 0)";
    const document = documentFor("/tmp/source-definition-owned-no-target.nui", "file:///tmp/source-definition-owned-no-target.nui", source);
    const editor = editorFor(document);
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 })),
      onDiagnosticsChanged: vi.fn(),
      canvasSourceDefinitionFor: vi.fn().mockResolvedValue({ handled: true, value: undefined })
    };
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const requestRange = { from: source.indexOf("Root"), to: source.indexOf("Root") + "Root".length };

    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const request = panel.webview.postMessage.mock.calls.find(([message]) => message?.type === "canvasSourceDefinitionRequest")?.[0] as { requestId: number };

    await messageHandlerFor(panel)({
      type: "canvasSourceDefinitionResult",
      requestId: request.requestId,
      documentVersion: 1,
      runtimeElementId: "graph-owned-runtime",
      range: requestRange
    });

    expect(mocks.multiDocumentHost.canvasSourceDefinitionFor).toHaveBeenCalledWith(document, "graph-owned-runtime");
    expect(mocks.showTextDocument).not.toHaveBeenCalled();
  });

  it("routes a graph-projected Canvas ID to the host-owned root definition", async () => {
    const source = [
      "nui 1",
      'import "./probe.nui" as probe',
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const document = documentFor(
      "/tmp/source-definition-graph-root.nui",
      "file:///tmp/source-definition-graph-root.nui",
      source
    );
    const editor = editorFor(document);
    const graphRuntimeId = "graph-compiled-runtime-A";
    const definitionFrom = source.indexOf("A =");
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 })),
      onDiagnosticsChanged: vi.fn(),
      canvasSourceDefinitionFor: vi.fn().mockResolvedValue({
        handled: true,
        value: {
          targetUri: document.uri,
          normalizedSource: source,
          range: { from: definitionFrom, to: definitionFrom + 1 },
          sourceIdentity: {
            kind: "root-current",
            documentId: document.uri.toString(),
            sourceRevision: 12
          },
          rootAuthorityIsCurrent: () => true
        }
      })
    };
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    mocks.openTextDocument.mockResolvedValue(document);
    mocks.showTextDocument.mockResolvedValue(editor);

    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const request = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasSourceDefinitionRequest") as { requestId: number };
    await messageHandlerFor(panel)({
      type: "canvasSourceDefinitionResult",
      requestId: request.requestId,
      documentVersion: 1,
      runtimeElementId: graphRuntimeId,
      range: { from: 0, to: 5 }
    });

    expect(mocks.multiDocumentHost.canvasSourceDefinitionFor).toHaveBeenCalledWith(document, graphRuntimeId);
    expect(mocks.openTextDocument).not.toHaveBeenCalled();
    expect(mocks.showTextDocument).toHaveBeenCalledWith(document, expect.objectContaining({ preserveFocus: false }));
    expect(mocks.showTextDocument.mock.lastCall?.[1]).not.toHaveProperty("selection");
    const caret = document.positionAt(definitionFrom);
    expect(editor.selection).toMatchObject({ start: caret, end: caret });
    expect(editor.revealRange).toHaveBeenCalledWith(expect.objectContaining({
      start: caret, end: document.positionAt(definitionFrom + 1)
    }), 1);
  });

  it.each(["current", "stale dependency", "newer root version", "same URI reopened document"])("applies a redirected Canvas caller only after source revalidation (%s) (#1669)", async state => {
    const source = ["nui 1", 'import "./probe.nui" as probe', "instance G = probe::Panel()"].join("\n");
    const document = documentFor("/tmp/canvas-caller.nui", "file:///tmp/canvas-caller.nui", source);
    const editor = editorFor(document);
    const from = source.indexOf("Panel");
    const revalidate = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(state !== "stale dependency");
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 })),
      onDiagnosticsChanged: vi.fn(),
      canvasSourceDefinitionFor: vi.fn().mockResolvedValue({
        handled: true,
        value: {
          targetUri: document.uri,
          normalizedSource: source,
          range: { from, to: from + 5 },
          sourceIdentity: { kind: "root-current", documentId: document.uri.toString(), sourceRevision: 1 },
          rootAuthorityIsCurrent: () => true,
          revalidateSourceAuthority: revalidate
        }
      })
    };
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    mocks.openTextDocument.mockResolvedValue(document);
    mocks.showTextDocument.mockImplementation(async () => {
      if (state === "newer root version") document.version += 1;
      if (state === "same URI reopened document") {
        const reopened = documentFor(document.fileName, document.uri.toString(), source);
        mocks.textDocuments = [reopened];
        emitDocumentClose(document);
        emitDocumentOpen(reopened);
        return editorFor(reopened);
      }
      return editor;
    });
    const before = editor.selection;
    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const request = panel.webview.postMessage.mock.calls.map(([message]) => message)
      .find((message) => message?.type === "canvasSourceDefinitionRequest") as { requestId: number };
    await messageHandlerFor(panel)({
      type: "canvasSourceDefinitionResult",
      requestId: request.requestId,
      documentVersion: 1,
      runtimeElementId: "imported-runtime",
      range: { from: 0, to: 5 }
    });
    expect(mocks.showTextDocument).toHaveBeenCalledWith(document, expect.not.objectContaining({
      selection: expect.anything()
    }));
    if (state === "current") {
      expect(editor.selection.active).toEqual(document.positionAt(from));
      expect(editor.revealRange).toHaveBeenCalledTimes(1);
    } else {
      expect(editor.selection).toBe(before);
      expect(editor.revealRange).not.toHaveBeenCalled();
    }
  });

  it("#1843 B1 refuses a retired ordinary alias graph while native focus is pending", async () => {
    const directory = await mkdtemp(join(realpathSync(tmpdir()), "nui-1843-focus-"));
    const alias = join(directory, "opened-alias");
    const actualPath = join(directory, "root.nui");
    const openedPath = join(alias, "root.nui");
    const libraryPath = join(directory, "library.nui");
    const source = ["nui 1", 'import "./library.nui" as lib', "instance Use = lib::Panel()",
      "point Root = coordinate(x: 4, y: 5)"].join("\n");
    const library = "nui 1\nexport module Panel() {\n  line Edge = segment(start: (0, 0), end: (10, 5))\n}";
    const doc = documentFor(openedPath, vscode.Uri.file(openedPath).toString(), source);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    const native = doc as unknown as vscode.TextDocument;
    const host = createVscodeModuleMultiDocumentHost();
    const register = canvasFreePointFeature.registerVscodeCanvasFreePointAtPointerFeature;
    const authoring = vi.fn();
    const registerSpy = vi.spyOn(canvasFreePointFeature, "registerVscodeCanvasFreePointAtPointerFeature")
      .mockImplementation((...args) => {
        const feature = register(...args);
        const setPosition = feature.setExplicitSourceAuthoringPosition.bind(feature);
        vi.spyOn(feature, "setExplicitSourceAuthoringPosition").mockImplementation((...input) => {
          authoring(...input);
          return setPosition(...input);
        });
        return feature;
      });
    let panel: TestPanel | undefined;
    let releaseFocus: (() => void) | undefined;
    let pending: Promise<unknown> | undefined;
    const settled = async () => {
      const state = host.diagnosticsStateFor(native);
      if (state.status !== "current" || state.owner !== "multi-document") throw new Error("Expected current root graph");
      return state.snapshot;
    };
    try {
      await symlink(directory, alias, "dir");
      await writeFile(actualPath, source);
      await writeFile(libraryPath, library);
      expect(realpathSync(openedPath)).toBe(actualPath);
      expect(doc.uri.toString()).not.toBe(vscode.Uri.file(actualPath).toString());
      mocks.useRealCanonicalUris = true;
      setup(false, editor, [doc], undefined, () => host.start());
      panel = openPanelFor(editor);
      await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: 1
      }));
      expect(registerSpy).toHaveBeenCalledOnce();
      const first = await settled();
      expect(first.graph.valid).toBe(true);
      const idFor = (snapshot: typeof first) => {
        const id = snapshot.compiled?.document?.elements.find(element => element.name === "Root")?.id;
        if (!id) throw new Error("Expected real ordinary root drawable");
        return id;
      };
      const invoke = async (runtimeElementId: string) => {
        await commandHandlerFor("nuinuiCAD.goToSourceDefinition")!();
        const request = panel!.webview.postMessage.mock.calls.map(([message]) => message)
          .findLast(message => message.type === "canvasSourceDefinitionRequest");
        expect(request).toBeDefined();
        return messageHandlerFor(panel!)({
          type: "canvasSourceDefinitionResult", requestId: request.requestId,
          documentVersion: doc.version, runtimeElementId
        });
      };
      const before = editor.selection;
      const originalUnfolds = mocks.executeCommand.mock.calls.filter(([command]) => command === "editor.unfold").length;
      mocks.showTextDocument.mockImplementationOnce(() => new Promise(resolve => {
        releaseFocus = () => resolve(editor);
      }));
      pending = invoke(idFor(first));
      await vi.waitFor(() => expect(releaseFocus).toBeTypeOf("function"));
      expect(mocks.showTextDocument.mock.lastCall?.[0]).toBe(doc);
      expect(mocks.showTextDocument.mock.lastCall?.[1]).not.toHaveProperty("selection");
      expect(editor.selection).toBe(before);

      await writeFile(libraryPath, library.replace("(10, 5)", "(12, 5)"));
      const watcher = mocks.savedFileWatchers[0]?.change;
      expect(watcher).toBeDefined();
      watcher!(vscode.Uri.file(libraryPath));
      await vi.waitFor(async () => {
        const current = await settled();
        expect(current.graph.valid).toBe(true);
        expect(current.graph).not.toBe(first.graph);
        expect(current.graphRevision).not.toBe(first.graphRevision);
      });
      expect(doc.getText()).toBe(source);
      expect(doc.version).toBe(1);
      releaseFocus!();
      await pending;
      expect.soft(editor.selection, "old result cannot move the caret").toBe(before);
      expect.soft(editor.revealRange, "old result cannot reveal the range").not.toHaveBeenCalled();
      expect.soft(authoring, "old result cannot publish Source authoring position").not.toHaveBeenCalled();
      expect.soft(mocks.executeCommand.mock.calls.filter(([command]) => command === "editor.unfold")).toHaveLength(originalUnfolds);

      expect(mocks.openTextDocument).not.toHaveBeenCalled();
      const subsequent = await settled();
      const revealBeforeCurrent = editor.revealRange?.mock.calls.length ?? 0;
      const authoringBeforeCurrent = authoring.mock.calls.length;
      mocks.showTextDocument.mockResolvedValue(editor);
      await invoke(idFor(subsequent));
      const caret = doc.positionAt(source.indexOf("Root ="));
      expect(editor.selection.active).toEqual(caret);
      expect(editor.revealRange).toHaveBeenCalledTimes(revealBeforeCurrent + 1);
      expect(authoring).toHaveBeenCalledTimes(authoringBeforeCurrent + 1);
      expect(authoring).toHaveBeenLastCalledWith(doc, { documentVersion: 1, line: caret.line, character: caret.character });
      expect(doc.getText()).toBe(source);
    } finally {
      releaseFocus?.();
      await pending?.catch(() => undefined);
      panel?.dispose();
      registerSpy.mockRestore();
      host.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("does not transfer focus for stale or no-target navigation results", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const document = documentFor("/tmp/navigation-stale.nui", "file:///tmp/navigation-stale.nui", source);
    const editor = editorFor(document);
    const initialActive = { line: 1, character: source.split("\n")[1]!.indexOf("A") };
    editor.selection.active = initialActive;
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);

    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const sourceRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasSourceDefinitionRequest") as { requestId: number };
    document.version = 2;
    await messageHandlerFor(panel)({
      type: "canvasSourceDefinitionResult",
      requestId: sourceRequest.requestId,
      documentVersion: 1,
      range: { from: source.indexOf("A"), to: source.indexOf("A") + 1 }
    });
    expect(mocks.showTextDocument).not.toHaveBeenCalled();
    expect(editor.selection.active).toEqual(initialActive);

    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const noTargetRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message, index) => message?.type === "canvasSourceDefinitionRequest" && index > 0) as { requestId: number };
    await messageHandlerFor(panel)({
      type: "canvasSourceDefinitionResult",
      requestId: noTargetRequest.requestId,
      documentVersion: 2,
      range: null
    });
    expect(mocks.showTextDocument).not.toHaveBeenCalled();
    expect(editor.selection.active).toEqual(initialActive);

    panel.webview.postMessage.mockClear();
    panel.reveal.mockClear();
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: 2 });
    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();
    const navigationRequest = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasNavigationRequest") as { requestId: number };
    panel.webview.postMessage.mockClear();
    panel.reveal.mockClear();
    document.version = 3;
    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: navigationRequest.requestId,
      status: "resolved",
      degradations: []
    });

    expect(panel.reveal).not.toHaveBeenCalledWith(2, false);
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "focusCanvas" }));
  });

  it("blocks navigation during Canvas history and its handoff context", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const document = documentFor("/tmp/navigation-history.nui", "file:///tmp/navigation-history.nui", source);
    const editor = editorFor(document);
    editor.selection.active = { line: 1, character: source.split("\n")[1]!.indexOf("A") };
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    let resolveNativeHistory!: () => void;
    const nativeHistory = new Promise<void>((resolve) => {
      resolveNativeHistory = resolve;
    });
    mocks.showTextDocument.mockImplementation(async () => {
      panel.active = false;
      return editor;
    });
    mocks.executeCommand.mockImplementation((command: string) => {
      if (command === "setContext") return Promise.resolve();
      if (command === "undo") return nativeHistory;
      return Promise.resolve();
    });

    const historyRequest = messageHandlerFor(panel)({
      type: "canvasHistoryRequest",
      direction: "undo",
      expectedDocumentVersion: 1
    });
    await vi.waitFor(() => expect(mocks.executeCommand).toHaveBeenCalledWith(
      "setContext",
      "nuinuiCAD.canvasHistoryHandoff",
      true
    ));

    panel.active = true;
    panel.webview.postMessage.mockClear();
    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();

    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasSourceDefinitionRequest"
    }));
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasNavigationRequest"
    }));

    resolveNativeHistory();
    await historyRequest;
  });

  it("establishes the main-thread Rename caret through showTextDocument for named Canvas navigation", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 0",
      ")",
      "",
      "point B = coordinate(",
      "  x: 100,",
      "  y: 0",
      ")",
      "",
      "line BaseLine = segment(",
      "  start: A,",
      "  end: B",
      ")"
    ].join("\n");
    const document = documentFor("/tmp/go-to-source.nui", "file:///tmp/go-to-source.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    document.languageId = "nui";
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });

    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const request = panel.webview.postMessage.mock.calls.find(([message]) => message?.type === "canvasSourceDefinitionRequest")?.[0] as { requestId: number };
    expect(request).toBeDefined();

    let mainThreadPosition: MockPosition | null = null;
    mocks.showTextDocument.mockImplementation(async (
      _document: TestDocument,
      options: { selection?: { start: MockPosition; end: MockPosition } }
    ) => {
      const selection = options.selection;
      expect(selection).toBeDefined();
      mainThreadPosition = selection!.end;
      panel.active = false;
      mocks.activeTextEditor = editor;
      return editor;
    });
    const identifierFrom = source.indexOf("BaseLine");
    const identifierTo = identifierFrom + "BaseLine".length;
    const identifierStart = document.positionAt(identifierFrom);
    const identifierEnd = document.positionAt(identifierTo);
    await messageHandlerFor(panel)({
      type: "canvasSourceDefinitionResult",
      requestId: request.requestId,
      documentVersion: 1,
      range: { from: identifierFrom, to: identifierTo }
    });

    expect(mocks.showTextDocument).toHaveBeenCalledWith(document, expect.objectContaining({
      preserveFocus: false,
      selection: expect.objectContaining({ start: identifierStart, end: identifierStart })
    }));
    expect(mocks.activeTextEditor).toBe(editor);
    expect(panel.active).toBe(false);
    expect(mainThreadPosition).toEqual(identifierStart);
    const renameProvider = mocks.renameRegistrations[0]!.provider as {
      prepareRename: (document: TestDocument, position: { line: number; character: number }) => {
        range: { start: { line: number; character: number }; end: { line: number; character: number } };
        placeholder: string;
      };
    };
    expect(renameProvider.prepareRename(document, mainThreadPosition!)).toMatchObject({
      range: { start: identifierStart, end: identifierEnd },
      placeholder: "BaseLine"
    });
    expect(mocks.executeCommand).toHaveBeenCalledWith("editor.unfold");
    expect(editor.revealRange).toHaveBeenCalledWith(
      expect.objectContaining({ start: identifierStart, end: identifierEnd }),
      1
    );

    panel.active = true;
    mocks.activeTabInput = new mocks.TabInputWebview("nuinuiCAD.canvas");
    await messageHandlerFor(panel)({
      type: "canvasPointerPublication",
      documentVersion: 1,
      pointer: { x: 5, y: -2 }
    });
    await coordinatePointCreationClick(panel, 1, { x: 5, y: -2 });
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "canvasFreePointAtPointer",
      sourcePosition: {
        documentVersion: 1,
        line: identifierStart.line,
        character: identifierStart.character
      }
    }));
  });

  it("keeps unnamed Canvas keyword navigation exact without adding Rename support", async () => {
    const source = [
      "nui 1",
      "point = coordinate(x: 0, y: 0)"
    ].join("\n");
    const document = documentFor("/tmp/go-to-unnamed-source.nui", "file:///tmp/go-to-unnamed-source.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);

    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const request = panel.webview.postMessage.mock.calls.find(([message]) => message?.type === "canvasSourceDefinitionRequest")?.[0] as { requestId: number };
    expect(request).toBeDefined();

    let mainThreadPosition: MockPosition | null = null;
    mocks.showTextDocument.mockImplementation(async (
      _document: TestDocument,
      options: { selection?: { start: MockPosition; end: MockPosition } }
    ) => {
      const selection = options.selection;
      expect(selection).toBeDefined();
      mainThreadPosition = selection!.end;
      return editor;
    });
    await messageHandlerFor(panel)({
      type: "canvasSourceDefinitionResult",
      requestId: request.requestId,
      documentVersion: 1,
      range: { from: source.indexOf("point"), to: source.indexOf("point") + "point".length }
    });

    const keywordStart = document.positionAt(source.indexOf("point"));
    const keywordEnd = document.positionAt(source.indexOf("point") + "point".length);
    expect(mocks.showTextDocument).toHaveBeenCalledWith(document, expect.objectContaining({
      selection: expect.objectContaining({ start: keywordStart, end: keywordStart })
    }));
    expect(mainThreadPosition).toEqual(keywordStart);
    const renameProvider = mocks.renameRegistrations[0]!.provider as {
      prepareRename: (document: TestDocument, position: { line: number; character: number }) => unknown;
    };
    expect(() => renameProvider.prepareRename(document, mainThreadPosition!)).toThrow(
      "Rename is not available at this position."
    );
    expect(mocks.executeCommand).toHaveBeenCalledWith("editor.unfold");
    expect(editor.revealRange).toHaveBeenCalledWith(
      expect.objectContaining({ start: keywordStart, end: keywordEnd }),
      1
    );
  });
});

describe("VS Code compiler diagnostics lifecycle", () => {
  const invalidSource = "nui 1\npoint A = coordinate(x: 0, y: )\n";

  const collectionFor = (): TestDiagnosticCollection => mocks.diagnosticCollections[0]!;

  it("bootstraps already-open supported documents without opening Canvas", () => {
    const document = documentFor("/tmp/bootstrap.nui", "file:///tmp/bootstrap.nui", invalidSource);
    const context = setup(false, null, [document]);
    const collection = collectionFor();

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();
    expect(mocks.createDiagnosticCollection).toHaveBeenCalledWith("nuinuiCAD");
    expect(collection.set).toHaveBeenCalledWith(document.uri, [
      expect.objectContaining({
        message: "Argument 'y' has no value.",
        code: "missing-attribute-value",
        source: "nuinuiCAD",
        severity: 0
      })
    ]);
    expect(context.subscriptions).toContain(collection);
  });

  it("does not warm typo suggestions when multi-document diagnostics republish the same version", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n");
    const document = documentFor("/tmp/duplicate-typo-diagnostics.nui", "file:///tmp/duplicate-typo-diagnostics.nui", source);
    const host = {
      diagnosticsStateFor: vi.fn(() => null),
      onDiagnosticsChanged: vi.fn()
    };
    mocks.multiDocumentHost = host;
    setup(false, null, [document]);

    const collection = collectionFor();
    const initialPublication = collection.set.mock.calls.at(-1)?.[1];
    const session = observationInstrumentation.languageSessions.at(-1) as {
      typoSuggestionCache: { resultByDiagnostic: Map<unknown, unknown> } | null;
    } | undefined;
    const initialTypoCache = session?.typoSuggestionCache;
    expect(initialTypoCache).toBeNull();
    expect(initialPublication).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "undefined-binding", message: expect.stringContaining("widht") })
    ]));
    expect(mocks.multiDocumentDiagnosticsListeners.length).toBeGreaterThan(0);

    for (const listener of mocks.multiDocumentDiagnosticsListeners) listener(document.uri.toString());

    const duplicatePublication = collection.set.mock.calls.at(-1)?.[1];
    expect(document.version).toBe(1);
    expect(document.getText()).toBe(source);
    expect(duplicatePublication).toEqual(initialPublication);
    expect(session?.typoSuggestionCache).toBe(initialTypoCache);
    expect((duplicatePublication as Array<{ message: string }>).some(d => /Did you mean|のことですか/.test(d.message))).toBe(false);
  });

  it("keeps correctness warnings in the existing DiagnosticCollection without automatic quality lint", () => {
    const document = documentFor(
      "/tmp/lint.nui",
      "file:///tmp/lint.nui",
      [
        "nui 1",
        "const Unused: number = 1",
        "style UnusedStyle {",
        "  visible: true,",
        "}"
      ].join("\n")
    );
    setup(false, null, [document]);

    expect(mocks.createDiagnosticCollection.mock.calls.map(([name]) => name)).toEqual([
      "nuinuiCAD",
      "nuinuiCAD surface feedback"
    ]);
    expect(mocks.createStatusBarItem).toHaveBeenCalledTimes(1);
    expect(collectionFor().set).toHaveBeenCalledWith(document.uri, expect.arrayContaining([
      expect.objectContaining({ code: "unused-drawing-style", severity: 1 })
    ]));
    expect(collectionFor().entries.get(document.uri.toString())).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "unused-typed-declaration" })
    ]));
  });

  it.each(["same URI", "distinct opened URI"])("publishes exact graph-qualified imported diagnostics and clears them during invalidation (%s)", mode => {
    const rootSource = "nui 1\nimport \"./dependency.nui\" as dependency\n";
    const dependencySource = "nui 1\nexport module Broken() {\n}\n";
    const root = documentFor("/tmp/importer.nui", "file:///tmp/importer.nui", rootSource);
    const dependency = documentFor("/tmp/dependency.nui", "file:///tmp/dependency.nui", dependencySource);
    const rootId = mode === "distinct opened URI" ? "file:///tmp/real/importer.nui" : root.uri.toString();
    const dependencyId = dependency.uri.toString();
    const snapshot = {
      documentVersion: root.version,
      rootGeneration: 1,
      graphRevision: 1,
      graph: {
        rootDocumentId: rootId,
        nodes: new Map([
          [rootId, { artifact: { source: { kind: "root-current", documentId: rootId, normalizedSource: rootSource, sourceRevision: 1 } } }],
          [dependencyId, { artifact: { source: { kind: "dependency-saved", documentId: dependencyId, normalizedSource: dependencySource, savedSourceFingerprint: "sha256:dependency" } } }]
        ])
      },
      compiled: null,
      diagnostics: [{
        severity: "error",
        code: "import-invalid-dependency",
        message: "dependency is invalid",
        location: {
          source: { kind: "dependency-saved", documentId: dependencyId, savedSourceFingerprint: "sha256:dependency" },
          range: { from: dependencySource.indexOf("Broken"), to: dependencySource.indexOf("Broken") + "Broken".length }
        },
        relatedInformation: [{
          message: "importer reference",
          location: {
            source: { kind: "root-current", documentId: rootId, sourceRevision: 1 },
            range: { from: rootSource.indexOf("dependency"), to: rootSource.indexOf("dependency") + "dependency".length }
          }
        }]
      }]
    } as unknown as import("./multiDocumentHost").VscodeMultiDocumentDiagnosticSnapshot;
    let diagnosticState: VscodeMultiDocumentDiagnosticsState = {
      status: "current",
      owner: "multi-document",
      documentVersion: root.version,
      rootGeneration: 1,
      snapshot
    };
    const localState = {
      status: "current",
      owner: "local",
      documentVersion: dependency.version,
      rootGeneration: 1
    };
    const host = {
      diagnosticsStateFor: vi.fn((document: TestDocument) => document === root ? diagnosticState : localState),
      onDiagnosticsChanged: vi.fn()
    };
    mocks.multiDocumentHost = host;
    setup(false, null, [root, dependency]);
    const collection = collectionFor();

    const dependencyPublication = collection.set.mock.calls.find(([uri]) => uri === dependency.uri)?.[1] as Array<{
      code?: string;
      relatedInformation?: Array<{ location: { uri: { toString: () => string } } }>;
    }> | undefined;
    expect(dependencyPublication).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "import-invalid-dependency",
        relatedInformation: [expect.objectContaining({
          location: expect.objectContaining({ uri: root.uri })
        })]
      })
    ]));
    expect(mocks.multiDocumentDiagnosticsListeners).toHaveLength(2);
    diagnosticState = { status: "building", documentVersion: root.version, rootGeneration: 2 };
    for (const listener of mocks.multiDocumentDiagnosticsListeners) listener(root.uri.toString());
    expect(collection.set).toHaveBeenLastCalledWith(dependency.uri, []);
  });

  it.each(["alias", "canonical"] as const)("#1843 projects the B05 native diagnostic and Quick Fix onto the exact %s editor", async mode => {
    const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-1843-b05-"));
    const canonicalDirectory = join(folder, "real");
    const aliasDirectory = join(folder, "alias");
    const canonicalPath = join(canonicalDirectory, "main.nui");
    const openedPath = join(mode === "alias" ? aliasDirectory : canonicalDirectory, "main.nui");
    const canonicalUri = vscode.Uri.file(canonicalPath).toString();
    const librarySource = "nui 1\nexport module Marker() {\n  line Edge = segment(start: (0, 0), end: (10, 10))\n}\n";
    const badLine = "const result: number = widht";
    const source = [
      "nui 1", 'import "./symbols.nui" as symbols', "instance Use = symbols::Marker()",
      "const width: number = 10", badLine, "point P = coordinate(x: width, y: 0)", ""
    ].join("\n");
    const root = documentFor(openedPath, vscode.Uri.file(openedPath).toString(), source);
    root.languageId = "nui";
    const editor = editorFor(root);
    const host = createVscodeModuleMultiDocumentHost();
    const native = root as unknown as vscode.TextDocument;
    let context: ReturnType<typeof contextFor> | undefined;
    const openedUri = root.uri.toString();
    const tokenRange = new vscode.Range(new vscode.Position(4, 23), new vscode.Position(4, 28));
    expect(badLine.slice(23, 28)).toBe("widht");
    try {
      await mkdir(canonicalDirectory);
      await symlink(canonicalDirectory, aliasDirectory, "dir");
      await writeFile(canonicalPath, source);
      await writeFile(join(canonicalDirectory, "symbols.nui"), librarySource);
      expect(realpathSync(openedPath)).toBe(canonicalPath);
      mocks.useRealCanonicalUris = true;
      expect([openedUri === canonicalUri, String(canonicalVscodeDocumentId(native.uri))]).toEqual([
        mode === "canonical", canonicalUri
      ]);
      expect(await readFile(openedPath, "utf8")).toBe(source);
      mocks.multiDocumentHost = {
        diagnosticsStateFor: vi.fn((document: TestDocument) => host.diagnosticsStateFor(document as unknown as vscode.TextDocument)),
        onDiagnosticsChanged: vi.fn()
      };
      context = setup(false, editor, [root], undefined, () => host.start());
      const byUri = collectionFor().entries;
      const diagnosticsFor = (uri: string): readonly vscode.Diagnostic[] => (byUri.get(uri) ?? []) as vscode.Diagnostic[];
      const publish = () => {
        for (const listener of mocks.multiDocumentDiagnosticsListeners) listener(openedUri);
      };
      await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: 1
      }));
      publish();
      const compiledLocations = host.diagnosticsStateFor(native);
      if (compiledLocations.status !== "current" || compiledLocations.owner !== "multi-document") {
        throw new Error("Expected real graph diagnostic authority");
      }
      expect(compiledLocations.snapshot.graph.rootSource.documentId).toBe(canonicalUri);
      const target = diagnosticsFor(openedUri).find(d => d.code === "undefined-binding");
      expect.soft(target, JSON.stringify({
        collection: diagnosticsFor(openedUri).map(d => d.code),
        graph: compiledLocations.snapshot.diagnostics.map(d => d.code)
      })).toMatchObject({
        source: "nuinuiCAD", code: "undefined-binding", severity: vscode.DiagnosticSeverity.Error, range: tokenRange
      });
      if (mode === "alias") {
        expect.soft(diagnosticsFor(canonicalUri).find(d => d.code === "undefined-binding"), "no ghost canonical diagnostic").toBeUndefined();
      }
      if (!target) return;

      const registration = mocks.codeActionRegistrations.find(r => r.providedCodeActionKinds.includes(vscode.CodeActionKind.QuickFix));
      const provider = registration?.provider as vscode.CodeActionProvider;
      const actions = await provider.provideCodeActions(native, tokenRange, {
        diagnostics: [target], only: undefined, triggerKind: 1
      }, { isCancellationRequested: false } as vscode.CancellationToken);
      const action = actions?.find((entry): entry is vscode.CodeAction =>
        typeof entry.command === "object" && entry.command?.command === "nuinuiCAD.applyChoiceQuickFix");
      expect(action?.title).toBe("Search for typo corrections...");
      expect(mocks.showQuickPick).not.toHaveBeenCalled();
      expect(mocks.applyEdit).not.toHaveBeenCalled();
      mocks.showQuickPick.mockImplementation(async (items: Array<{ label: string }>) => items.find(item => item.label === "width"));
      mocks.applyEdit.mockResolvedValue(true);
      const invoke = commandHandlerFor("nuinuiCAD.applyChoiceQuickFix");
      if (!action?.command?.arguments || !invoke) throw new Error("Expected registered typo search action");
      await invoke(...action.command.arguments);
      expect(mocks.showQuickPick).toHaveBeenCalledOnce();
      expect(mocks.applyEdit).toHaveBeenCalledOnce();
      expect(mocks.workspaceEdits.at(-1)?.replacements).toEqual([
        { uri: root.uri, range: tokenRange, replacement: "width" }
      ]);
      const expected = source.replace(badLine, badLine.replace("widht", "width"));
      root.setSourceText(expected);
      root.version++;
      root.isDirty = true;
      emitDocumentChange(root);
      await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: 2
      }));
      publish();
      expect(diagnosticsFor(openedUri).find(d => d.code === "undefined-binding")).toBeUndefined();
      expect(diagnosticsFor(canonicalUri).find(d => d.code === "undefined-binding")).toBeUndefined();
      await writeFile(canonicalPath, expected);
      root.isDirty = false;
      for (const listener of mocks.documentSaveListeners) listener(root);
      await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: 2
      }));
      publish();
      expect(diagnosticsFor(openedUri).find(d => d.code === "undefined-binding")).toBeUndefined();
      await invoke(...action.command.arguments); // The exact old action must not revive after repair.
      expect(mocks.applyEdit).toHaveBeenCalledOnce();
      mocks.textDocuments = [];
      emitDocumentClose(root);
      expect(byUri.has(openedUri)).toBe(false);
      expect(byUri.has(canonicalUri)).toBe(false);
      const reopened = documentFor(openedPath, openedUri, await readFile(openedPath, "utf8"));
      reopened.languageId = "nui";
      mocks.textDocuments = [reopened];
      emitDocumentOpen(reopened);
      await vi.waitFor(() => expect(host.diagnosticsStateFor(reopened as unknown as vscode.TextDocument)).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: 1
      }));
      publish();
      expect(diagnosticsFor(openedUri).find(d => d.code === "undefined-binding")).toBeUndefined();
      expect(diagnosticsFor(canonicalUri).find(d => d.code === "undefined-binding")).toBeUndefined();
      await invoke(...action.command.arguments);
      expect(mocks.applyEdit).toHaveBeenCalledOnce();
    } finally {
      for (const subscription of context?.subscriptions ?? []) subscription.dispose();
      host.dispose();
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("publishes Issue #1777 current graph diagnostics through the native Source collection", async () => {
    const fixtureDirectory = await mkdtemp(join(tmpdir(), "issue-1777-diagnostics-"));
    const rootPath = join(fixtureDirectory, "main.nui");
    const libraryPath = join(fixtureDirectory, "mini_lib.nui");
    const librarySource = [
      "nui 1",
      "",
      "export module Sample() {",
      "  export line Side = segment(",
      "    start: (0, 0),",
      "    end: (10, 10),",
      "  )",
      "}"
    ].join("\n");
    const rootSourceFor = (origin: "A::P" | "Q", exportName: "Side" | "Missing" = "Side") => [
      "nui 1",
      "",
      'import "./mini_lib.nui" as lib',
      "",
      "instance M = lib::Sample()",
      "",
      `line Preview = segment(start: M::${exportName}.start, end: (30, 10))`,
      "",
      "point Q = coordinate(x: 10, y: 0)",
      "",
      "group A {",
      "  point P = coordinate(x: 0, y: 0)",
      "}",
      "",
      "layout Layout {",
      `  place A(origin: ${origin}, at: (0, 0))`,
      "}"
    ].join("\n");
    await writeFile(libraryPath, librarySource);
    let sourceText = rootSourceFor("A::P");
    const root = documentFor(rootPath, `file://${rootPath}`, sourceText);
    const host = createVscodeModuleMultiDocumentHost();
    mocks.multiDocumentHost = {
      diagnosticsStateFor: vi.fn((document: TestDocument) => host.diagnosticsStateFor(document as unknown as import("vscode").TextDocument)),
      onDiagnosticsChanged: vi.fn()
    };
    let context: ReturnType<typeof contextFor> | undefined;

    const currentStateFor = async (version: number) => {
      let state: ReturnType<typeof host.diagnosticsStateFor> | undefined;
      await vi.waitFor(() => {
        state = host.diagnosticsStateFor(root as unknown as import("vscode").TextDocument);
        expect(state.status).toBe("current");
        if (state.status === "current") expect(state.documentVersion).toBe(version);
      });
      if (state?.status !== "current" || state.owner !== "multi-document") {
        throw new Error("missing current Issue #1777 diagnostics state");
      }
      return state;
    };
    const publishCurrent = () => {
      for (const listener of mocks.multiDocumentDiagnosticsListeners) listener(root.uri.toString());
    };
    const sourceDiagnostics = () => collectionFor().entries.get(root.uri.toString()) as Array<{
      code?: string;
      severity: number;
      range: { start: MockPosition; end: MockPosition };
      source?: string;
    }> | undefined ?? [];
    const edit = async (nextSource: string, version: number) => {
      sourceText = nextSource;
      root.setSourceText(nextSource);
      root.version = version;
      root.isDirty = true;
      emitDocumentChange(root);
      const state = await currentStateFor(version);
      publishCurrent();
      return state;
    };

    try {
      context = setup(false, null, [root], undefined, () => host.start());
      const initial = await currentStateFor(1);
      publishCurrent();
      expect(initial.snapshot.diagnostics).toEqual([]);
      expect(sourceDiagnostics()).toEqual([]);
      expect((await host.languageSemanticSnapshotFor(root as unknown as import("vscode").TextDocument))?.compiled.document).not.toBeNull();

      const invalid = await edit(rootSourceFor("Q"), 2);
      const placeDiagnostics = sourceDiagnostics();
      expect(invalid.snapshot.diagnostics.map(({ code }) => code)).toEqual(["place-origin-outside-target-group"]);
      expect(placeDiagnostics).toHaveLength(1);
      expect(placeDiagnostics[0]).toMatchObject({
        code: "place-origin-outside-target-group",
        severity: 0,
        source: "nuinuiCAD",
        range: { start: { line: 15 } }
      });
      expect(invalid.snapshot.compiled?.document ?? null).toBeNull();
      expect(mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD surface feedback")?.entries.has(root.uri.toString())).toBe(false);

      const recovered = await edit(rootSourceFor("A::P"), 3);
      expect(recovered.snapshot.diagnostics).toEqual([]);
      expect(sourceDiagnostics()).toEqual([]);
      expect((await host.languageSemanticSnapshotFor(root as unknown as import("vscode").TextDocument))?.compiled.document).not.toBeNull();

      const undefinedExport = await edit(rootSourceFor("A::P", "Missing"), 4);
      const undefinedPublished = sourceDiagnostics();
      expect(undefinedExport.snapshot.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "module-undefined-export", severity: "error" })
      ]));
      expect(undefinedPublished).toEqual(expect.arrayContaining([
        expect.objectContaining({
          code: "module-undefined-export",
          severity: 0,
          source: "nuinuiCAD",
          range: expect.objectContaining({ start: expect.objectContaining({ line: 6 }) })
        })
      ]));
      expect(undefinedExport.snapshot.compiled?.document ?? null).toBeNull();

      const bothErrors = await edit(rootSourceFor("Q", "Missing"), 5);
      expect(bothErrors.snapshot.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "module-undefined-export", severity: "error" }),
        expect.objectContaining({ code: "place-origin-outside-target-group", severity: "error" })
      ]));
      expect(sourceDiagnostics()).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "module-undefined-export", severity: 0 }),
        expect.objectContaining({ code: "place-origin-outside-target-group", severity: 0 })
      ]));
      expect(bothErrors.snapshot.compiled?.document ?? null).toBeNull();

      const missingStyle = (source: string) => source.replace("group A {", "group A [MissingStyle] {").split("\nlayout Layout")[0]!;
      const invalidStyle = await edit(missingStyle(rootSourceFor("A::P")), 6);
      expect(invalidStyle.snapshot.compiled?.document ?? null).toBeNull();
      expect(sourceDiagnostics()).toMatchObject([{ code: "undefined-drawing-style", severity: 0, range: { start: { line: 10 } } }]);

      const styleAndExport = await edit(missingStyle(rootSourceFor("A::P", "Missing")), 7);
      expect(styleAndExport.snapshot.compiled?.document ?? null).toBeNull();
      const styleAndExportErrors = sourceDiagnostics().filter(item => item.severity === 0);
      expect(styleAndExportErrors).toHaveLength(2);
      expect(styleAndExportErrors).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "undefined-drawing-style", range: expect.objectContaining({ start: expect.objectContaining({ line: 10 }) }) }),
        expect.objectContaining({ code: "module-undefined-export", range: expect.objectContaining({ start: expect.objectContaining({ line: 6 }) }) })
      ]));
      const bothRecovered = await edit(rootSourceFor("A::P"), 8);
      expect(bothRecovered.snapshot.compiled?.document).not.toBeNull();
      expect(sourceDiagnostics()).toEqual([]);

      for (const [index, { declaration, token, code }] of [
        { declaration: "print Pages(layout: Layout, layers: [default], paper: a4, overlap: 200)", token: "200", code: "print-overlap-too-large" },
        { declaration: "svg PreviewSvg(layout: Layout, layers: [missing])", token: "missing", code: "output-layer-reference-undefined" },
        { declaration: "svg PreviewSvg(\n  layout: Layout,\n  layers: [missing],\n)", token: "missing", code: "output-layer-reference-undefined" }
      ].entries()) {
        const nextSource = rootSourceFor("A::P") + "\n" + declaration;
        const invalidOutput = await edit(nextSource, 9 + index);
        expect(invalidOutput.snapshot.compiled?.document ?? null).toBeNull();
        const lines = nextSource.split("\n");
        const line = lines.findIndex(text => text.includes(token));
        const character = lines[line]!.indexOf(token);
        expect(sourceDiagnostics()).toMatchObject([{
          code, severity: 0, range: { start: { line, character }, end: { line, character: character + token.length } }
        }]);
      }
    } finally {
      for (const subscription of context?.subscriptions ?? []) subscription.dispose();
      host.dispose();
      await rm(fixtureDirectory, { recursive: true, force: true });
    }
  });

  it("publishes invalid choice literals for typed declarations", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const mode: choice(front, back) = @center"
    ].join("\n");
    const document = documentFor("/tmp/invalid-choice.nui", "file:///tmp/invalid-choice.nui", source);
    setup(false, null, [document]);

    const published = collectionFor().set.mock.calls.at(-1)?.[1] as Array<{
      code?: string | number;
      message: string;
      range: { start: MockPosition; end: MockPosition };
      severity: number;
      source?: string;
    }>;
    const diagnostic = published.find((item) => item.code === "invalid-choice-literal");

    expect(diagnostic).toMatchObject({
      code: "invalid-choice-literal",
      source: "nuinuiCAD",
      severity: 0,
      range: {
        start: { line: 2, character: 34 },
        end: { line: 2, character: 41 }
      }
    });
    expect(published.filter((item) => item.code === "invalid-choice-literal")).toHaveLength(1);
  });

  it("creates diagnostics for documents opened after activation", () => {
    setup(false, null, []);
    const document = documentFor("/tmp/opened.nui", "file:///tmp/opened.nui", invalidSource);
    mocks.textDocuments.push(document);

    emitDocumentOpen(document);

    expect(collectionFor().set).toHaveBeenCalledWith(document.uri, expect.any(Array));
  });

  it("recompiles unsaved current text on change and publishes binding issues", () => {
    const document = documentFor(
      "/tmp/changed.nui",
      "file:///tmp/changed.nui",
      "nui 1\nconst x: number = 1\nconst x: number = 2\n"
    );
    setup(false, null, [document]);
    const collection = collectionFor();
    const initialCallCount = collection.set.mock.calls.length;

    document.version = 2;
    document.setSourceText("nui 1\npoint A = coordinate(x: 0, y: 1)\n");
    emitDocumentChange(document);

    expect(initialCallCount).toBe(1);
    expect(collection.set).toHaveBeenLastCalledWith(document.uri, []);
  });

  it("keeps document diagnostics isolated when another URI closes", () => {
    const documentA = documentFor("/tmp/a.nui", "file:///tmp/a.nui", invalidSource);
    const documentB = documentFor("/tmp/b.nui", "file:///tmp/b.nui", invalidSource);
    setup(false, null, [documentA, documentB]);
    const collection = collectionFor();

    emitDocumentClose(documentA);
    expect(collection.delete).toHaveBeenCalledWith(documentA.uri);
    expect(collection.delete).not.toHaveBeenCalledWith(documentB.uri);

    documentB.version = 2;
    documentB.setSourceText("nui 1\npoint B = coordinate(x: 0, y: 1)\n");
    emitDocumentChange(documentB);
    expect(collection.set).toHaveBeenLastCalledWith(documentB.uri, []);
  });

  it("ignores untitled and non-nui documents", () => {
    const untitled = documentFor("/tmp/untitled.nui", "untitled:/tmp/untitled.nui", invalidSource);
    const textFile = documentFor("/tmp/pattern.txt", "file:///tmp/pattern.txt", invalidSource);
    setup(false, null, [untitled, textFile]);
    const collection = collectionFor();

    emitDocumentOpen(untitled);
    emitDocumentOpen(textFile);
    emitDocumentChange(untitled);
    emitDocumentChange(textFile);

    expect(collection.set).not.toHaveBeenCalled();
    expect(collection.delete).not.toHaveBeenCalled();
  });

  it("does not publish when the document version changes during compilation", () => {
    const document = documentFor("/tmp/stale.nui", "file:///tmp/stale.nui", "nui 1\n");
    setup(false, null, [document]);
    const collection = collectionFor();
    const initialCallCount = collection.set.mock.calls.length;

    document.version = 2;
    document.setSourceText(invalidSource);
    document.onGetText = () => { document.version = 3; };
    emitDocumentChange(document);

    expect(collection.set.mock.calls).toHaveLength(initialCallCount);
  });

  it("does not publish an old session after close and same-URI reopen", () => {
    const document = documentFor("/tmp/reopen.nui", "file:///tmp/reopen.nui", "nui 1\n");
    setup(false, null, [document]);
    const collection = collectionFor();
    const reopened = documentFor("/tmp/reopen.nui", "file:///tmp/reopen.nui", invalidSource);

    document.version = 2;
    document.setSourceText(invalidSource);
    document.onGetText = () => {
      mocks.textDocuments = [reopened];
      emitDocumentClose(document);
      emitDocumentOpen(reopened);
    };
    emitDocumentChange(document);

    expect(collection.set).toHaveBeenCalledTimes(2);
    expect(collection.set).toHaveBeenLastCalledWith(reopened.uri, expect.any(Array));
  });
});

describe("VS Code Canvas theme warning lifecycle", () => {
  const sourceFor = (color: string): string => [
    "nui 1",
    "style Guide {",
    `  color: ${color},`,
    "}"
  ].join("\n");

  const warningCodesFor = (collection: TestDiagnosticCollection): Array<string | number | undefined> => {
    const diagnostics = collection.set.mock.calls.at(-1)?.[1] as Array<{ code?: string | number }> | undefined;
    return diagnostics?.map((diagnostic) => diagnostic.code) ?? [];
  };

  const synchronizeCanvasTheme = async (
    panel: TestPanel,
    documentVersion: number,
    background: string,
    generation = 0
  ): Promise<void> => {
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion });
    await publishCanvasTheme(panel, documentVersion, background, generation);
  };

  it("publishes an authoritative initial background into the existing Source diagnostics", async () => {
    const source = sourceFor("#999999");
    const document = documentFor("/tmp/contrast-initial.nui", "file:///tmp/contrast-initial.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const collection = mocks.diagnosticCollections[0]!;

    expect(warningCodesFor(collection)).not.toContain("style-fixed-color-low-contrast");
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await synchronizeCanvasTheme(panel, document.version, "#ffffff");

    expect(warningCodesFor(collection)).toContain("style-fixed-color-low-contrast");
    const warning = (collection.set.mock.calls.at(-1)?.[1] as Array<{
      code?: string | number;
      message: string;
      range: { start: MockPosition; end: MockPosition };
      severity: number;
      source?: string;
    }>).find((diagnostic) => diagnostic.code === "style-fixed-color-low-contrast");
    expect(warning).toMatchObject({
      severity: 1,
      source: "nuinuiCAD",
      message: "Fixed style color #999999 has low contrast against the current Canvas background.",
      range: {
        start: { line: 2, character: "  color: ".length },
        end: { line: 2, character: "  color: #999999".length }
      }
    });
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasWarning" }));
  });

  it("preserves the exact fixed-color token range for CRLF Source documents", async () => {
    const source = sourceFor("#999999").replace(/\n/g, "\r\n");
    const document = documentFor("/tmp/contrast-crlf.nui", "file:///tmp/contrast-crlf.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await synchronizeCanvasTheme(panel, document.version, "#ffffff");

    const diagnostics = mocks.diagnosticCollections[0]!.set.mock.calls.at(-1)?.[1] as Array<{
      code?: string | number;
      range: { start: MockPosition; end: MockPosition };
    }>;
    expect(diagnostics.find((diagnostic) => diagnostic.code === "style-fixed-color-low-contrast")?.range).toEqual({
      start: { line: 2, character: "  color: ".length },
      end: { line: 2, character: "  color: #999999".length }
    });
  });

  it("reevaluates low-to-high and high-to-low only after fresh publication for the new document version", async () => {
    const document = documentFor(
      "/tmp/contrast-edit.nui",
      "file:///tmp/contrast-edit.nui",
      sourceFor("#999999")
    );
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await synchronizeCanvasTheme(panel, 1, "#ffffff");
    const collection = mocks.diagnosticCollections[0]!;
    expect(warningCodesFor(collection)).toContain("style-fixed-color-low-contrast");

    document.version = 2;
    document.setSourceText(sourceFor("#0000ff"));
    emitDocumentChange(document);
    expect(warningCodesFor(collection)).not.toContain("style-fixed-color-low-contrast");
    await synchronizeCanvasTheme(panel, 2, "#ffffff");
    expect(warningCodesFor(collection)).not.toContain("style-fixed-color-low-contrast");

    document.version = 3;
    document.setSourceText(sourceFor("#999999"));
    emitDocumentChange(document);
    expect(warningCodesFor(collection)).not.toContain("style-fixed-color-low-contrast");
    await synchronizeCanvasTheme(panel, 3, "#ffffff");
    expect(warningCodesFor(collection)).toContain("style-fixed-color-low-contrast");
  });

  it("rejects stale and wrong-session background publications", async () => {
    const document = documentFor("/tmp/contrast-stale.nui", "file:///tmp/contrast-stale.nui", sourceFor("#999999"));
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const firstPanel = openPanelFor(editor);
    const firstHandler = messageHandlerFor(firstPanel);
    await firstHandler({ type: "webviewReady" });
    await synchronizeCanvasTheme(firstPanel, 1, "#ffffff");
    const collection = mocks.diagnosticCollections[0]!;
    const callsAfterFresh = collection.set.mock.calls.length;

    await publishCanvasTheme(firstPanel, 0, "#000000");
    expect(collection.set.mock.calls).toHaveLength(callsAfterFresh);

    firstPanel.dispose();
    const secondPanel = openPanelFor(editor);
    const secondHandler = messageHandlerFor(secondPanel);
    await secondHandler({ type: "webviewReady" });
    await secondHandler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    await firstHandler({
      type: "canvasThemePublication",
      documentVersion: 1,
      generation: 0,
      theme: { ...LEGACY_CANVAS_THEME, background: "#ffffff" }
    });
    expect(warningCodesFor(collection)).not.toContain("style-fixed-color-low-contrast");
  });

  it("invalidates on theme change before refresh and clears on Canvas close", async () => {
    const document = documentFor("/tmp/contrast-theme.nui", "file:///tmp/contrast-theme.nui", sourceFor("#999999"));
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await synchronizeCanvasTheme(panel, 1, "#ffffff");
    const collection = mocks.diagnosticCollections[0]!;
    expect(warningCodesFor(collection)).toContain("style-fixed-color-low-contrast");

    mocks.activeColorThemeListeners[0]!();
    expect(warningCodesFor(collection)).not.toContain("style-fixed-color-low-contrast");
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasThemeChanged", generation: 1 });

    await publishCanvasTheme(panel, 1, "#000000", 0);
    expect(warningCodesFor(collection)).not.toContain("style-fixed-color-low-contrast");

    panel.dispose();
    expect(warningCodesFor(collection)).not.toContain("style-fixed-color-low-contrast");
  });

  it("does not guess a warning before Canvas is opened", () => {
    const document = documentFor("/tmp/contrast-no-canvas.nui", "file:///tmp/contrast-no-canvas.nui", sourceFor("#999999"));
    setup(false, null, [document]);

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();
    expect(warningCodesFor(mocks.diagnosticCollections[0]!)).not.toContain("style-fixed-color-low-contrast");
  });
});

describe("VS Code native completion lifecycle", () => {
  it("registers the provider with the requested selector, triggers, and lifecycle disposable", () => {
    const context = setup(false, null, []);
    const registration = mocks.completionRegistrations[0]!;

    expect(registration.selector).toEqual({ language: "nui", scheme: "file" });
    expect(registration.triggerCharacters).toEqual(["@", ".", ":", "=", "(", ",", "[", "{"]);
    expect(context.subscriptions).toContain(registration.disposable);
  });

  it("shares the URI-scoped analysis session and does not start Rust for completion", () => {
    const document = documentFor(
      "/tmp/completion.nui",
      "file:///tmp/completion.nui",
      "nui 1\nconst value: number = ab"
    );
    const fromSource = vi.spyOn(AutomationDocument, "fromSource");
    setup(false, null, [document]);
    const registration = mocks.completionRegistrations[0]!;
    const provider = registration.provider as {
      provideCompletionItems: (document: TestDocument, position: { line: number; character: number }, token: unknown, context: unknown) => unknown;
    };

    const items = provider.provideCompletionItems(document, { line: 1, character: "const value: number = ab".length }, undefined, undefined) as Array<{ label: string }>;

    expect(fromSource).toHaveBeenCalledTimes(1);
    expect(items.map((item) => item.label)).toContain("abs");
    expect(mocks.rustProcesses).toHaveLength(0);
    fromSource.mockRestore();
  });

  it("works for an open document without creating Canvas", () => {
    const document = documentFor("/tmp/no-canvas.nui", "file:///tmp/no-canvas.nui", "nui 1\npoint P = co");
    setup(false, null, [document]);
    const registration = mocks.completionRegistrations[0]!;
    const provider = registration.provider as {
      provideCompletionItems: (document: TestDocument, position: { line: number; character: number }, token: unknown, context: unknown) => unknown;
    };

    const items = provider.provideCompletionItems(document, { line: 1, character: "point P = co".length }, undefined, undefined) as Array<{ label: string }>;

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();
    expect(items.map((item) => item.label)).toContain("coordinate");
  });
});

describe("VS Code native structural folding lifecycle", () => {
  it("registers one nui/file folding provider in the extension lifecycle", () => {
    const context = setup(false, null, []);
    const registration = mocks.foldingRegistrations[0]!;

    expect(mocks.foldingRegistrations).toHaveLength(1);
    expect(registration.selector).toEqual({ language: "nui", scheme: "file" });
    expect(registration.provider).toEqual(expect.objectContaining({ provideFoldingRanges: expect.any(Function) }));
    expect(context.subscriptions).toContain(registration.disposable);
  });

  it("reuses URI-scoped sessions while isolating documents across close and reopen", () => {
    const sourceA = [
      "group A {",
      "  point P = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n");
    const sourceB = "// one\n// two\n";
    const documentA = documentFor("/tmp/folding-a.nui", "file:///tmp/folding-a.nui", sourceA);
    const documentB = documentFor("/tmp/folding-b.nui", "file:///tmp/folding-b.nui", sourceB);
    const fromSource = vi.spyOn(AutomationDocument, "fromSource");
    setup(false, null, [documentA, documentB]);
    const provider = mocks.foldingRegistrations[0]!.provider as {
      provideFoldingRanges: (document: TestDocument) => Array<{ start: number; end: number; kind?: unknown }>;
    };

    expect(provider.provideFoldingRanges(documentA)).toEqual([
      expect.objectContaining({ start: 0, end: 2 })
    ]);
    expect(provider.provideFoldingRanges(documentB)).toEqual([
      expect.objectContaining({ start: 0, end: 1, kind: "comment" })
    ]);

    emitDocumentClose(documentA);
    const reopened = documentFor(
      "/tmp/folding-a.nui",
      "file:///tmp/folding-a.nui",
      "// reopened\n// document\n"
    );
    mocks.textDocuments = [documentB, reopened];
    emitDocumentOpen(reopened);
    expect(provider.provideFoldingRanges(reopened)).toEqual([
      expect.objectContaining({ start: 0, end: 1, kind: "comment" })
    ]);
    expect(provider.provideFoldingRanges(documentB)).toEqual([
      expect.objectContaining({ start: 0, end: 1, kind: "comment" })
    ]);
    expect(fromSource).toHaveBeenCalledTimes(3);
    fromSource.mockRestore();
  });
});

describe("VS Code native document symbol lifecycle", () => {
  it("registers one nui/file document symbol provider with the session lifecycle", () => {
    const context = setup(false, null, []);
    const registration = mocks.documentSymbolRegistrations[0]!;

    expect(mocks.documentSymbolRegistrations).toHaveLength(1);
    expect(registration.selector).toEqual({ language: "nui", scheme: "file" });
    expect(registration.provider).toEqual(expect.objectContaining({ provideDocumentSymbols: expect.any(Function) }));
    expect(context.subscriptions).toContain(registration.disposable);
  });

  it("invalidates the native document symbol cache when a document closes", () => {
    setup(false, null, []);
    const provider = mocks.documentSymbolRegistrations[0]!.provider as {
      invalidateDocument: (document: TestDocument) => void;
    };
    const invalidateDocument = vi.spyOn(provider, "invalidateDocument");
    const document = documentFor("/tmp/closed-symbols.nui", "file:///tmp/closed-symbols.nui", "nui 1\n");

    emitDocumentClose(document);

    expect(invalidateDocument).toHaveBeenCalledWith(document);
  });
});

describe("VS Code native fixed-color lifecycle", () => {
  it("registers one nui/file color provider with the session lifecycle", () => {
    setup(false, null, []);
    const registration = mocks.colorRegistrations[0]!;

    expect(mocks.colorRegistrations).toHaveLength(1);
    expect(registration.selector).toEqual({ language: "nui", scheme: "file" });
    expect(registration.provider).toEqual(expect.objectContaining({
      provideDocumentColors: expect.any(Function),
      provideColorPresentations: expect.any(Function)
    }));
  });

  it("refreshes one current registration as Canvas theme availability changes", async () => {
    const source = ["nui 1", "style Guide {", "  color: accent", "}"].join("\n");
    const document = documentFor("/tmp/colors.nui", "file:///tmp/colors.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);

    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    await publishCanvasTheme(panel, 1, { ...LEGACY_CANVAS_THEME, accent: "#123456" });
    expect(mocks.colorRegistrations).toHaveLength(2);
    expect(mocks.colorRegistrations[0]!.disposable.dispose).toHaveBeenCalledTimes(1);

    mocks.activeColorThemeListeners[0]!();
    expect(mocks.colorRegistrations).toHaveLength(3);
    expect(mocks.colorRegistrations[1]!.disposable.dispose).toHaveBeenCalledTimes(1);
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasThemeChanged", generation: 1 });

    await publishCanvasTheme(panel, 1, { ...LEGACY_CANVAS_THEME, accent: "#654321" }, 1);
    expect(mocks.colorRegistrations).toHaveLength(4);
    expect(mocks.colorRegistrations[2]!.disposable.dispose).toHaveBeenCalledTimes(1);

    panel.dispose();
    expect(mocks.colorRegistrations).toHaveLength(5);
    expect(mocks.colorRegistrations[3]!.disposable.dispose).toHaveBeenCalledTimes(1);
  });

  it("converts semantic color edits without wiring an error notification", async () => {
    const source = ["nui 1", "style Guide {", "  color: accent", "}"].join("\n");
    const document = documentFor("/tmp/colors.nui", "file:///tmp/colors.nui", source);
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);

    await handler({ type: "webviewReady" });
    await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1 });
    await publishCanvasTheme(panel, 1, { ...LEGACY_CANVAS_THEME, accent: "#123456" });
    const provider = mocks.colorRegistrations.at(-1)!.provider as {
      provideColorPresentations: (
        color: { red: number; green: number; blue: number; alpha: number },
        context: { document: TestDocument; range: { start: unknown; end: unknown } }
      ) => Array<{ label: string; textEdit?: unknown }>;
    };
    const start = source.indexOf("accent");
    const range = {
      start: document.positionAt(start),
      end: document.positionAt(start + "accent".length)
    };

    const first = provider.provideColorPresentations({ red: 1, green: 0, blue: 0, alpha: 1 }, { document, range });
    const second = provider.provideColorPresentations({ red: 0, green: 1, blue: 0, alpha: 1 }, { document, range });

    expect(first).toEqual([expect.objectContaining({
      label: "#ff0000",
      textEdit: expect.objectContaining({ range, newText: "#ff0000" })
    })]);
    expect(second).toEqual([expect.objectContaining({
      label: "#00ff00",
      textEdit: expect.objectContaining({ range, newText: "#00ff00" })
    })]);
    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
  });
});

describe("VS Code native definition lifecycle", () => {
  it("registers the provider with the requested selector and lifecycle disposable", () => {
    const context = setup(false, null, []);
    const registration = mocks.definitionRegistrations[0]!;

    expect(registration.selector).toEqual({ language: "nui", scheme: "file" });
    expect(context.subscriptions).toContain(registration.disposable);
  });

  it("shares the diagnostic session for definition lookup without Canvas or Rust", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const document = documentFor("/tmp/definition.nui", "file:///tmp/definition.nui", source);
    const fromSource = vi.spyOn(AutomationDocument, "fromSource");
    setup(false, null, [document]);
    const registration = mocks.definitionRegistrations[0]!;
    const provider = registration.provider as {
      provideDefinition: (
        document: TestDocument,
        position: { line: number; character: number },
        token: unknown
      ) => unknown;
    };
    const referenceLine = source.split("\n")[2]!;
    const links = provider.provideDefinition(
      document,
      { line: 2, character: referenceLine.indexOf("A") + "A".length },
      undefined
    ) as Array<{ targetSelectionRange: { start: { line: number; character: number } } }> | undefined;

    expect(fromSource).toHaveBeenCalledTimes(1);
    expect(links).toHaveLength(1);
    expect(links?.[0]?.targetSelectionRange.start).toEqual({ line: 1, character: "point ".length });
    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();
    expect(mocks.rustProcesses).toHaveLength(0);
    fromSource.mockRestore();
  });
});

describe("VS Code native rename lifecycle", () => {
  it("registers the provider with the requested selector and lifecycle disposable", () => {
    const context = setup(false, null, []);
    const registration = mocks.renameRegistrations[0]!;

    expect(registration.selector).toEqual({ language: "nui", scheme: "file" });
    expect(context.subscriptions).toContain(registration.disposable);
  });

  it("shares the URI-scoped analysis session without Canvas or Rust", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const document = documentFor("/tmp/rename.nui", "file:///tmp/rename.nui", source);
    const fromSource = vi.spyOn(AutomationDocument, "fromSource");
    setup(false, null, [document]);
    const registration = mocks.renameRegistrations[0]!;
    const provider = registration.provider as {
      prepareRename: (
        document: TestDocument,
        position: { line: number; character: number },
        token: unknown
      ) => unknown;
    };
    const referenceLine = source.split("\n")[2]!;
    const result = provider.prepareRename(
      document,
      { line: 2, character: referenceLine.indexOf("from: A") + "from: ".length },
      undefined
    );

    expect(fromSource).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ placeholder: "A" });
    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();
    expect(mocks.rustProcesses).toHaveLength(0);
    fromSource.mockRestore();
  });
});

describe("VS Code native references lifecycle", () => {
  it("registers the provider with the requested selector and lifecycle disposable", () => {
    const context = setup(false, null, []);
    const registration = mocks.referenceRegistrations[0]!;

    expect(mocks.referenceRegistrations).toHaveLength(1);
    expect(registration.selector).toEqual({ language: "nui", scheme: "file" });
    expect(registration.provider).toEqual(expect.objectContaining({ provideReferences: expect.any(Function) }));
    expect(context.subscriptions).toContain(registration.disposable);
  });
});

describe("VS Code native choice Quick Fix lifecycle", () => {
  it("registers only QuickFix CodeActions and the internal apply command", () => {
    const context = setup(false, null, []);
    const registration = mocks.codeActionRegistrations[0]!;

    expect(registration.selector).toEqual({ language: "nui", scheme: "file" });
    expect(registration.providedCodeActionKinds).toEqual(["quickfix"]);
    expect(context.subscriptions).toContain(registration.disposable);
    expect(mocks.registerCommand).toHaveBeenCalledWith(
      "nuinuiCAD.applyChoiceQuickFix",
      expect.any(Function)
    );
    expect(commandHandlerFor("nuinuiCAD.applyChoiceQuickFix")).toEqual(expect.any(Function));
    expect(commandHandlerFor("nuinuiCAD.openCanvas")).toEqual(expect.any(Function));
  });
});

describe("VS Code native Refactor Code Action lifecycle", () => {
  it("registers exactly one nui/file provider with the three Refactor child kinds while preserving Quick Fix", () => {
    const context = setup(false, null, []);
    const quickFixRegistrations = mocks.codeActionRegistrations.filter((registration) =>
      registration.providedCodeActionKinds.includes("quickfix")
    );
    const refactorRegistrations = mocks.codeActionRegistrations.filter((registration) =>
      registration.providedCodeActionKinds.every((kind) => kind !== "quickfix")
    );

    expect(quickFixRegistrations).toHaveLength(1);
    expect(refactorRegistrations).toHaveLength(1);
    expect(refactorRegistrations[0]).toMatchObject({
      selector: { language: "nui", scheme: "file" },
      providedCodeActionKinds: ["refactor.extract", "refactor.inline", "refactor.rewrite"]
    });
    expect(refactorRegistrations[0]?.provider).toEqual(expect.objectContaining({
      provideCodeActions: expect.any(Function)
    }));
    expect(context.subscriptions).toContain(refactorRegistrations[0]?.disposable);
  });
});

describe("VS Code fixed Canvas Ribbon lifecycle", () => {
  it("registers Zoom commands through the existing Canvas command owner", () => {
    const document = documentFor("/tmp/canvas-zoom.nui", "file:///tmp/canvas-zoom.nui");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);

    expect(mocks.registerCommand).toHaveBeenCalledWith("nuinuiCAD.zoomInCanvas", expect.any(Function));
    expect(mocks.registerCommand).toHaveBeenCalledWith("nuinuiCAD.zoomOutCanvas", expect.any(Function));
    commandHandlerFor("nuinuiCAD.zoomInCanvas")?.();
    commandHandlerFor("nuinuiCAD.zoomOutCanvas")?.();
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "zoomInCanvas" });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommand", commandId: "zoomOutCanvas" });
  });

  it("restores independently validated position data from Extension global state", async () => {
    const stateKey = "nuinuiCAD.canvasRibbonPositions";
    mocks.globalStateValues[stateKey] = {
      viewport: { x: 20, y: 36 },
      display: { x: "corrupt", y: 84 },
      grid: { x: 8, y: 132 },
      legacyRibbon: { x: 500, y: 600 }
    };
    const document = documentFor("/tmp/canvas-ribbon-restore.nui", "file:///tmp/canvas-ribbon-restore.nui");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });

    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasRibbonPositions",
      positions: { viewport: { x: 20, y: 36 }, grid: { x: 8, y: 132 } }
    });
    expect(mocks.globalStateUpdates).toEqual([]);
    expect(JSON.stringify(mocks.configurationScopes)).not.toContain("canvasRibbon.ribbons");
  });

  it("persists only a moved fixed Ribbon position and broadcasts the update to Canvas sessions", async () => {
    const stateKey = "nuinuiCAD.canvasRibbonPositions";
    const initialPositions = {
      viewport: { x: 8, y: 10 },
      display: { x: 8, y: 80 },
      grid: { x: 8, y: 150 }
    };
    mocks.globalStateValues[stateKey] = initialPositions;
    const documentA = documentFor("/tmp/canvas-ribbon-a.nui", "file:///tmp/canvas-ribbon-a.nui");
    const documentB = documentFor("/tmp/canvas-ribbon-b.nui", "file:///tmp/canvas-ribbon-b.nui");
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    setup(false, editorA, [documentA]);
    const panelA = openPanelFor(editorA);
    mocks.activeTextEditor = editorB;
    mocks.visibleTextEditors = [editorB];
    mocks.textDocuments = [documentA, documentB];
    mocks.activeTabInput = new mocks.TabInputText(editorB.document.uri);
    commandHandlerFor("nuinuiCAD.openCanvas")?.();
    const panelB = mocks.panels.at(-1)!;
    panelA.webview.postMessage.mockClear();
    panelB.webview.postMessage.mockClear();

    const nextPositions = {
      viewport: initialPositions.viewport,
      display: { x: 44, y: 96 },
      grid: initialPositions.grid
    };
    await messageHandlerFor(panelA)({ type: "canvasRibbonPositionCommit", ribbonId: "display", x: 44, y: 96 });

    expect(mocks.globalStateUpdates).toEqual([{ key: stateKey, value: nextPositions }]);
    expect(mocks.globalStateValues[stateKey]).toEqual(nextPositions);
    expect(panelA.webview.postMessage).toHaveBeenCalledWith({ type: "canvasRibbonPositions", positions: nextPositions });
    expect(panelB.webview.postMessage).toHaveBeenCalledWith({ type: "canvasRibbonPositions", positions: nextPositions });

    await messageHandlerFor(panelA)({ type: "canvasRibbonPositionCommit", ribbonId: "custom", x: 1, y: 2 } as never);
    await messageHandlerFor(panelA)({ type: "canvasRibbonPositionCommit", ribbonId: "grid", x: Number.NaN, y: 2 });
    await messageHandlerFor(panelA)({ type: "canvasRibbonPositionCommit", ribbonId: "grid", x: Number.POSITIVE_INFINITY, y: 2 });
    expect(mocks.globalStateUpdates).toHaveLength(1);
  });
});

describe("VS Code Canvas Grid configuration lifecycle", () => {
  it.each([
    ["workspace when it owns the effective value", { globalValue: true, workspaceValue: false }, 2],
    ["global when it is the only explicit value", { globalValue: false }, 1],
    ["global when no explicit value exists", {}, 1]
  ] as const)("toggles Canvas Grid Snap at the %s configuration target", async (_caseName, inspection, target) => {
    const document = documentFor("/tmp/grid-snap-target.nui", "file:///tmp/grid-snap-target.nui");
    const editor = editorFor(document);
    mocks.canvasGridSettings = { snapEnabled: false };
    mocks.canvasGridConfigurationInspection = { ...inspection };
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);

    expect(mocks.registerCommand).toHaveBeenCalledWith("nuinuiCAD.toggleCanvasGridSnap", expect.any(Function));
    await commandHandlerFor("nuinuiCAD.toggleCanvasGridSnap")?.();

    expect(mocks.configurationUpdates).toEqual([{
      section: CANVAS_GRID_SNAP_ENABLED_SETTING,
      value: true,
      target
    }]);
    expect(mocks.configurationScopes).toContainEqual({ section: undefined, scope: undefined });
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasGridConfiguration" }));
  });

  it.each([
    ["workspace when it owns the effective value", { globalValue: true, workspaceValue: false }, 2],
    ["global when it is the only explicit value", { globalValue: false }, 1],
    ["global when no explicit value exists", {}, 1]
  ] as const)("toggles Canvas Grid at the %s configuration target", async (_caseName, inspection, target) => {
    const document = documentFor("/tmp/grid-target.nui", "file:///tmp/grid-target.nui");
    const editor = editorFor(document);
    mocks.canvasGridSettings = { enabled: false, spacingMm: 10, majorEvery: 5, snapEnabled: false };
    mocks.canvasGridConfigurationInspection = { ...inspection };
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);

    expect(mocks.registerCommand).toHaveBeenCalledWith("nuinuiCAD.toggleCanvasGrid", expect.any(Function));
    await commandHandlerFor("nuinuiCAD.toggleCanvasGrid")?.();

    expect(mocks.configurationUpdates).toEqual([{
      section: CANVAS_GRID_ENABLED_SETTING,
      value: true,
      target
    }]);
    expect(mocks.configurationScopes).toContainEqual({ section: undefined, scope: undefined });
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasGridConfiguration" }));
  });

  it("routes the Ribbon host action through the canonical Grid Snap command", async () => {
    const document = documentFor("/tmp/grid-snap-host-action.nui", "file:///tmp/grid-snap-host-action.nui");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);

    await messageHandlerFor(panel)({ type: "toggleCanvasGridSnap" });

    expect(mocks.executeCommand).toHaveBeenCalledWith("nuinuiCAD.toggleCanvasGridSnap");
    expect(mocks.configurationUpdates).toEqual([]);
  });

  it("routes Canvas Grid Ribbon host actions through the canonical native commands", async () => {
    const document = documentFor("/tmp/grid-host-actions.nui", "file:///tmp/grid-host-actions.nui");
    const editor = editorFor(document);
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);

    await messageHandlerFor(panel)({ type: "toggleCanvasGrid" });
    await messageHandlerFor(panel)({ type: "configureCanvasGrid" });

    expect(mocks.executeCommand).toHaveBeenCalledWith("nuinuiCAD.toggleCanvasGrid");
    expect(mocks.executeCommand).toHaveBeenCalledWith("nuinuiCAD.configureCanvasGrid");
    expect(mocks.configurationUpdates).toEqual([]);
  });

  it("publishes Canvas grid configuration initially and live without broadcasting to Output Preview", async () => {
    mocks.canvasGridSettings = { enabled: false, spacingMm: 2.5, majorEvery: 1, snapEnabled: true };
    const documentA = documentFor("/tmp/grid-a.nui", "file:///tmp/grid-a.nui");
    const documentB = documentFor("/tmp/grid-b.nui", "file:///tmp/grid-b.nui");
    const editorA = editorFor(documentA);
    const editorB = editorFor(documentB);
    setup(false, editorA, [documentA]);
    const panelA = openPanelFor(editorA);
    await messageHandlerFor(panelA)({ type: "webviewReady" });

    expect(panelA.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasGridConfiguration",
      settings: { enabled: false, spacingMm: 2.5, majorEvery: 1, snapEnabled: true }
    });
    expect(mocks.configurationScopes).toContainEqual({ section: undefined, scope: undefined });

    mocks.activeTextEditor = editorB;
    mocks.visibleTextEditors = [editorB];
    mocks.textDocuments = [documentA, documentB];
    mocks.activeTabInput = new mocks.TabInputText(editorB.document.uri);
    commandHandlerFor("nuinuiCAD.openCanvas")?.();
    const panelB = mocks.panels.at(-1)!;
    const outputPanel = openOutputPreviewPanelFor(editorA);
    panelA.webview.postMessage.mockClear();
    panelB.webview.postMessage.mockClear();
    outputPanel.webview.postMessage.mockClear();

    mocks.canvasGridSettings = { enabled: true, spacingMm: 20, majorEvery: 3, snapEnabled: false };
    for (const listener of mocks.configurationChangeListeners) {
      listener({
        affectsConfiguration: (section) => section === CANVAS_GRID_SNAP_ENABLED_SETTING
      });
    }

    const expected = {
      type: "canvasGridConfiguration",
      settings: { enabled: true, spacingMm: 20, majorEvery: 3, snapEnabled: false }
    };
    expect(panelA.webview.postMessage).toHaveBeenCalledWith(expected);
    expect(panelB.webview.postMessage).toHaveBeenCalledWith(expected);
    expect(panelA.webview.postMessage.mock.calls.filter(([message]) => message?.type === "canvasGridConfiguration"))
      .toEqual([[expected]]);
    expect(panelB.webview.postMessage.mock.calls.filter(([message]) => message?.type === "canvasGridConfiguration"))
      .toEqual([[expected]]);
    expect(outputPanel.webview.postMessage).not.toHaveBeenCalledWith(expected);
    expect(mocks.configurationScopes).toContainEqual({ section: undefined, scope: undefined });
  });
});


describe("SAY-81 Module instance Reveal feedback", () => {
  it("treats a resolved Module instance as selectable even when viewport pan has no bounds", async () => {
    const source = [
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 0, y: 0, visible: false)",
      "}",
      "instance A = M()"
    ].join("\n");
    const document = documentFor("/tmp/instance.nui", "file:///tmp/instance.nui", source);
    const editor = editorFor(document);
    editor.selection.active = document.positionAt(source.indexOf("A = M"));
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    await messageHandlerFor(panel)({ type: "webviewReady" });
    await messageHandlerFor(panel)({ type: "webviewAuthoritativeDocumentReady", documentVersion: document.version });
    panel.webview.postMessage.mockClear();
    mocks.showErrorMessage.mockClear();

    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();
    const request = panel.webview.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => message?.type === "canvasNavigationRequest") as { requestId: number } | undefined;
    expect(request).toBeDefined();

    await messageHandlerFor(panel)({
      type: "canvasNavigationResult",
      requestId: request!.requestId,
      status: "resolved",
      degradations: []
    });

    expect(mocks.showErrorMessage).not.toHaveBeenCalled();
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "focusCanvas",
      requestId: request!.requestId
    });
  });
});

it("#1760 production activation and Source events reuse the ordinary analysis sessions", async () => {
  const document = documentFor("/tmp/1760-authoring.nui", "file:///tmp/1760-authoring.nui", exampleLibrary);
  const editor = editorFor(document);
  setup(false, editor, [document], undefined, undefined, activateProductionEntry);
  const diagnostics = mocks.diagnosticCollections.find(collection => collection.name === "nuinuiCAD")!;
  await waitFor(() => expect(diagnostics.entries.get(document.uri.toString())).toEqual([]));
  // Native diagnostics and the multi-document host borrow the same local
  // session across initial activation, caret movement, and edits.
  const sessions = [...observationInstrumentation.languageSessions];
  expect(sessions).toHaveLength(1);
  expect([...mocks.commandHandlers.keys()].filter(name => /modulepreview/i.test(name))).toEqual([]);
  expect(mocks.createWebviewPanel).not.toHaveBeenCalled();

  const position = document.positionAt(exampleLibrary.indexOf("export module") + 14);
  editor.selection = { active: position, anchor: position, start: position, end: position };
  for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor });
  document.version += 1;
  document.setSourceText(exampleLibrary.replace("width: 60", "width: Missing"));
  emitDocumentChange(document);
  await waitFor(() => expect(diagnostics.entries.get(document.uri.toString())).toEqual(expect.arrayContaining([
    expect.objectContaining({ severity: 0 })
  ])));
  expect(observationInstrumentation.languageSessions).toEqual(sessions);
  expect(observationInstrumentation.diagnosticCallSites.some(site => /registerModulePreview|modulePreviewFeature/.test(site))).toBe(false);
  expect(mocks.createWebviewPanel).not.toHaveBeenCalled();

  document.version += 1;
  document.setSourceText(exampleLibrary);
  emitDocumentChange(document);
  await waitFor(() => expect(diagnostics.entries.get(document.uri.toString())).toEqual([]));
  mocks.textDocuments = [];
  mocks.activeTextEditor = null;
  emitDocumentClose(document);
  expect(observationInstrumentation.languageSessions).toEqual(sessions);
});

it.each([false, true])("#1918 native open, Canvas authority and live Observation do not run quality lint (import=%s)", async (imported) => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-1918-"));
  try {
    const singleton = "nui 1\nconst Unused: number = 42\n";
    const { analyzeDslLintDiagnostics } = await import("@nuinuicad/nui-language");
    resetDslLintCallsForTest();
    const control = analyzeDslLintDiagnostics(AutomationDocument.fromSource(singleton).getState().currentCompiled);
    expect(control.map(item => item.code)).toEqual(["unused-typed-declaration"]);
    expect(dslLintCallsForTest(singleton)).toEqual([1, 1]);

    const path = join(folder, "root.nui");
    const source = imported
      ? ['nui 1', 'import "./library.nui" as lib', 'const Unused: number = 42', 'instance Use = lib::Public()', ''].join("\n")
      : singleton;
    await writeFile(path, source);
    if (imported) await writeFile(join(folder, "library.nui"), "nui 1\nexport module Public() {\n}\n");
    const document = documentFor(path, `file://${path}`, source);
    document.languageId = "nui";
    resetDslLintCallsForTest();
    setup(false, editorFor(document), [document], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    expect(host).toBeDefined();

    await vi.waitFor(() => {
      expect(host!.diagnosticsStateFor(document as unknown as vscode.TextDocument)).toMatchObject({
        status: "current", owner: imported ? "multi-document" : "local"
      });
      expect(mocks.diagnosticCollections[0]?.entries.has(document.uri.toString())).toBe(true);
    });
    expect(dslLintCallsForTest(source)).toEqual([0, 0]);
    const native = document as unknown as vscode.TextDocument;
    const panel = openPanelFor();
    await messageHandlerFor(panel)({ type: "webviewReady" });
    expect(host!.canvasOpenMeasurementAuthorityFor(native)).toMatchObject({
      graphValid: true, resolvedImportCount: imported ? 1 : 0, documentVersion: document.version
    });
    observationInstrumentation.diagnosticCallSites.length = 0;
    expect(vscodeObservationState.snapshot().documents).toContainEqual(expect.objectContaining({
      documentUri: document.uri.toString()
    }));
    expect(observationInstrumentation.diagnosticCallSites.some(site => site.includes("observationHostDocuments")))
      .toBe(true);
    expect(dslLintCallsForTest(source)).toEqual([0, 0]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

const observeFindUnusedCommandWork = (host: VscodeMultiDocumentHost) => {
  type Work = { compile: number; graph: number; sessions: number; saved: number };
  const context = new AsyncLocalStorage<Work>();
  const count = (key: "compile" | "graph" | "saved") => {
    const work = context.getStore();
    if (work) work[key]++;
  };
  setDslCompilerEntryObserverForTest(() => count("compile"));
  const graph = observeVscodeMultiDocumentGraphPhases(event => { if (event.name === "graphBuildStarted") count("graph"); });
  const original = host.isSavedGraphSnapshotCurrent.bind(host);
  let failNextSavedProof = false;
  const saved = vi.spyOn(host, "isSavedGraphSnapshotCurrent").mockImplementation((...args) => {
    count("saved");
    if (failNextSavedProof && context.getStore()) {
      failNextSavedProof = false;
      throw new Error("saved authority read failed");
    }
    return original(...args);
  });
  return {
    failNextSavedProof: () => { failNextSavedProof = true; },
    run: async (command: () => unknown) => {
      const work: Work = { compile: 0, graph: 0, sessions: 0, saved: 0 };
      const sessions = observationInstrumentation.languageSessions.length;
      await act(async () => { await context.run(work, command); });
      work.sessions = observationInstrumentation.languageSessions.length - sessions;
      return work;
    },
    dispose: () => {
      saved.mockRestore();
      graph.dispose();
      setDslCompilerEntryObserverForTest();
    }
  };
};

it.each([
  ["en", "Cannot find unused items because the Source contains errors. Check the Problems panel, fix the errors, and try again."],
  ["ja", "ソースにエラーがあるため、未使用項目を検出できません。問題パネルでエラーを確認し、修正してから再試行してください。"]
])("#2092 #2032 preserves actual runtime errors and explains refused inspection (%s)", async (locale, message) => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2032-command-"));
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const graphHost = createVscodeModuleMultiDocumentHost();
  const observeCommand = observeFindUnusedCommandWork(graphHost);
  const previousApi = vscodeWebviewApi();
  const pending = new Set<Promise<void>>();
  const bridgeErrors: unknown[] = [];
  const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
    "../../src/vscode/VSCodeApp.tsx?issue2032-real-canvas"
  );
  let mounted: ReturnType<typeof render> | undefined;
  const drawingContext = new Proxy({ measureText: (value: string) => ({ width: value.length * 6 }) }, {
    get: (target, key) => Reflect.get(target, key) ?? (() => undefined), set: () => true
  }) as unknown as CanvasRenderingContext2D;
  const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(drawingContext);
  const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
  const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
  } as DOMRect);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
  try {
    const validSource = [
      "nui 1",
      "const OtherSpare: number = 42",
      "export module Showing(extra: number) {",
      "}",
      "module Private() {",
      "}",
      "const used: number = 5",
      "point P = coordinate(x: used, y: 0)"
    ].join("\n");
    const path = join(folder, "local.nui");
    await writeFile(path, validSource);
    const doc = documentFor(path, `file://${path}`, validSource);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    const runtimePoints: Array<{ version: number; x: number; y: number }> = [];
    mocks.evaluateRust = async input => {
      const version = doc.version;
      const result = await rust.evaluateInput(input);
      for (const point of result.computedGeometry) {
        if (point.kind === "point" && point.name === "P") runtimePoints.push({ version, x: point.x, y: point.y });
      }
      return result;
    };
    mocks.displayLanguage = locale;
    resetDslLintCallsForTest();
    setup(false, editor, [doc], undefined, () => graphHost.start());
    mocks.showTextDocument.mockResolvedValue(editor);
    const panel = openPanelFor(editor);
    const inbound = messageHandlerFor(panel);
    const emissions: VscodeToExtensionMessage[] = [];
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      const data = JSON.parse(JSON.stringify(message));
      queueMicrotask(() => act(() => { window.dispatchEvent(new MessageEvent("message", { data })); }));
      return Promise.resolve(true);
    });
    const api: VscodeWebviewApi = { postMessage: message => {
      emissions.push(message);
      const delivery = Promise.resolve().then(() => inbound(JSON.parse(JSON.stringify(message))))
        .catch(error => { bridgeErrors.push(error); });
      pending.add(delivery);
      void delivery.then(() => pending.delete(delivery));
    } };
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    setVscodeWebviewApi(api);
    mounted = render(createElement(VSCodeApp, { api }));
    const progress = () => (surfaceFeedbackCollectionFor().entries.get(
      surfaceFeedbackVirtualUriFor(doc.uri.toString(), "canvas")
    ) ?? []).some(item => item && typeof item === "object" && "code" in item && item.code === "canvas-update-progress");
    const host = graphHost;
    const native = doc as unknown as vscode.TextDocument;
    const ready = () => vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: "local", documentVersion: doc.version
    }));
    const entries = () =>
      (mocks.diagnosticCollections[0]!.entries.get(doc.uri.toString()) ?? []) as vscode.Diagnostic[];
    const mandatory = () => entries().filter(diagnostic => diagnostic.severity === 0);
    const findUnused = commandHandlerFor("nuinuiCAD.findUnusedItems");
    expect(findUnused).toBeDefined();

    await ready();
    await vi.waitFor(() => {
      expect(bridgeErrors).toEqual([]);
      const outgoing = panel.webview.postMessage.mock.calls.map(([m]) => (m as ExtensionToVscodeMessage).type);
      expect(outgoing, JSON.stringify({ outgoing, incoming: emissions.map(m => m.type) })).toContain("replaceTextDocument");
      expect(emissions).toContainEqual(expect.objectContaining({
        type: "canvasFrameDrawn", documentVersion: 1
      }));
    }, { timeout: 3000 });
    await vi.waitFor(() => expect(progress()).toBe(false));
    expect(mandatory()).toEqual([]);
    expect(runtimePoints.filter(point => point.version === 1).at(-1)).toEqual({ version: 1, x: 5, y: 0 });
    const brokenLine = "const broken: number = 8 + missing";
    const invalidSource = `${validSource}\n${brokenLine}`;
    doc.version++;
    doc.setSourceText(invalidSource);
    await act(async () => emitDocumentChange(doc));
    await ready();
    await vi.waitFor(() => expect(mandatory()).toContainEqual(expect.objectContaining({
      code: "undefined-binding",
      range: expect.objectContaining({
        start: expect.objectContaining({ line: 8, character: brokenLine.indexOf("missing") }),
        end: expect.objectContaining({ line: 8, character: brokenLine.length })
      })
    })));
    await vi.waitFor(() => expect(emissions).toContainEqual(expect.objectContaining({
      type: "runtimeDiagnosticsPublication", documentVersion: 2,
      diagnostics: expect.arrayContaining([expect.objectContaining({ code: "poisoned-binding" })])
    })));
    await vi.waitFor(() => expect(mandatory()).toContainEqual(expect.objectContaining({
      code: "poisoned-binding", range: expect.objectContaining({
        start: expect.objectContaining({ line: 8, character: 6 }),
        end: expect.objectContaining({ line: 8, character: 12 })
      })
    })));
    const beforeCommand = mandatory();
    expect(beforeCommand.map(diagnostic => diagnostic.code).sort()).toEqual(["poisoned-binding", "undefined-binding"]);
    await vi.waitFor(() => expect(emissions).toContainEqual(expect.objectContaining({
      type: "surfaceDiagnosticsPublication", documentVersion: 2,
      canvasUpdate: expect.objectContaining({ outcome: "terminal" }),
      diagnostics: expect.arrayContaining([expect.objectContaining({ id: "canvas-update-stale" })])
    })));
    await vi.waitFor(() => expect(progress()).toBe(false));
    const progressBeforeCommand = progress();
    const spinnerBeforeCommand = canvasUpdateStatusItemFor().visible;
    expect(spinnerBeforeCommand).toBe(false);
    mocks.activeTabInput = new mocks.TabInputText(doc.uri);
    mocks.showWarningMessage.mockClear();
    expect(dslLintCallsForTest(invalidSource)).toEqual([0, 0]);
    const commandWork = await observeCommand.run(findUnused!);
    expect(commandWork).toEqual({ compile: 0, graph: 0, sessions: 0, saved: 0 });
    const actual = mocks.showWarningMessage.mock.calls;
    process.stdout.write(`[#2092 Base/candidate] ${locale} local v${doc.version}, work=${JSON.stringify(commandWork)}, lint/index=${JSON.stringify(dslLintCallsForTest(invalidSource))}, warning=${JSON.stringify(actual)}\n`);
    expect.soft(actual).toEqual([[message]]);
    expect.soft(dslLintCallsForTest(invalidSource)).toEqual([1, 0]);
    expect(mandatory()).toEqual(beforeCommand);
    expect(doc.getText()).toBe(invalidSource);
    expect(progress()).toBe(progressBeforeCommand);
    expect(canvasUpdateStatusItemFor().visible).toBe(spinnerBeforeCommand);
    process.stdout.write(`[#2032 native command] version 2 progress before/after: ${progressBeforeCommand}/${progress()}; spinner: ${spinnerBeforeCommand}/${canvasUpdateStatusItemFor().visible}\n`);

    doc.version++;
    doc.setSourceText(validSource.replace("used: number = 5", "used: number = 8"));
    await act(async () => emitDocumentChange(doc));
    await ready();
    await vi.waitFor(() => expect(mandatory()).toEqual([]));
    await vi.waitFor(() => expect(emissions).toContainEqual(expect.objectContaining({
      type: "canvasFrameDrawn", documentVersion: 3
    })));
    await vi.waitFor(() => expect(emissions).toContainEqual(expect.objectContaining({
      type: "runtimeDiagnosticsPublication", documentVersion: 3, diagnostics: []
    })));
    await vi.waitFor(() => expect(progress()).toBe(false));
    expect(mandatory()).toEqual([]);
    expect(runtimePoints.filter(point => point.version === 3).at(-1)).toEqual({ version: 3, x: 8, y: 0 });
    const repaired = doc.getText();
    expect(dslLintCallsForTest(repaired)).toEqual([0, 0]);
    mocks.showWarningMessage.mockClear();
    const repairedWork = await observeCommand.run(findUnused!);
    expect(repairedWork).toEqual({ compile: 0, graph: 0, sessions: 0, saved: 0 });
    expect(mocks.showWarningMessage).not.toHaveBeenCalled();
    expect(dslLintCallsForTest(repaired)).toEqual([1, 1]);
    expect(entries().filter(d => String(d.code).startsWith("unused-")).map(d => ({
      code: d.code, severity: d.severity,
      span: [d.range.start.line, d.range.start.character, d.range.end.line, d.range.end.character],
      text: repaired.slice(doc.offsetAt(d.range.start), doc.offsetAt(d.range.end))
    }))).toEqual([
      { code: "unused-typed-declaration", severity: 1, span: [1, 6, 1, 16], text: "OtherSpare" },
      { code: "unused-module-parameter", severity: 1, span: [2, 22, 2, 27], text: "extra" },
      { code: "unused-private-module", severity: 1, span: [4, 7, 4, 14], text: "Private" }
    ]);
    process.stdout.write(`[#2092 Base/candidate] ${locale} repaired v${doc.version}, work=${JSON.stringify(repairedWork)}, lint/index=${JSON.stringify(dslLintCallsForTest(repaired))}\n`);
    expect(bridgeErrors).toEqual([]);
  } finally {
    observeCommand.dispose();
    resetDslLintCallsForTest(false);
    mocks.displayLanguage = "en";
    mounted?.unmount();
    await Promise.allSettled(pending);
    setVscodeWebviewApi(previousApi);
    graphHost.dispose();
    context.mockRestore();
    width.mockRestore();
    height.mockRestore();
    bounds.mockRestore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rust.dispose();
    await rm(folder, { recursive: true, force: true });
  }
}, 25_000);

it.each([
  ["en", "Cannot find unused items in the current Source."],
  ["ja", "現在のソースでは未使用項目を検出できません。"]
])("#2092 refuses unproven graph authority through the registered command (%s)", async (locale, fallback) => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2092-authority-"));
  const path = join(folder, "root.nui");
  const library = join(folder, "lib.nui");
  const source = ['nui 1', 'import "./lib.nui" as lib', 'instance Use = lib::Public()',
    'const Spare: number = 42'].join("\n");
  const dependency = "nui 1\nexport module Public() {\n}\n";
  try {
    await writeFile(path, source);
    await writeFile(library, dependency);
    const doc = documentFor(path, `file://${path}`, source);
    const editor = editorFor(doc);
    const native = doc as unknown as vscode.TextDocument;
    mocks.displayLanguage = locale;
    resetDslLintCallsForTest();
    setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    mocks.activeTabInput = new mocks.TabInputText(doc.uri);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const inspect = commandHandlerFor("nuinuiCAD.findUnusedItems")!;
    const warnings = () => ((mocks.diagnosticCollections[0]!.entries.get(doc.uri.toString()) ?? []) as vscode.Diagnostic[])
      .filter(item => item.code === "unused-typed-declaration");
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: "multi-document", documentVersion: doc.version
    }));
    const current = host.diagnosticsStateFor(native);
    if (current.status !== "current" || current.owner !== "multi-document" || !current.snapshot.compiled) {
      throw new Error("Expected real compiled import graph");
    }
    const { compiled } = current.snapshot;
    const observeCommand = observeFindUnusedCommandWork(host);
    const diagnostics = vi.spyOn(host, "diagnosticsStateFor");
    const expectRefusal = async (reason: string, saved: number, graph = 0) => {
      mocks.showWarningMessage.mockClear();
      resetDslLintCallsForTest();
      const work = await observeCommand.run(inspect);
      expect(work, reason).toEqual({ compile: 0, graph, sessions: 0, saved });
      expect(dslLintCallsForTest(source), reason).toEqual([0, 0]);
      expect(mocks.showWarningMessage.mock.calls, reason).toEqual([[fallback]]);
      expect(warnings(), reason).toEqual([]);
      expect(doc.getText(), reason).toBe(source);
      process.stdout.write(`[#2092 Base/candidate] ${locale} ${reason}, work=${JSON.stringify(work)}, lint/index=[0,0]\n`);
    };

    try {
      // Positive control borrows the real graph and reads saved bytes twice.
      const work = await observeCommand.run(inspect);
      expect(work).toEqual({ compile: 0, graph: 0, sessions: 0, saved: 2 });
      expect(dslLintCallsForTest(source)).toEqual([1, 1]);
      expect(mocks.showWarningMessage).not.toHaveBeenCalled();
      expect(warnings()).toHaveLength(1);
      expect(editor.edit).not.toHaveBeenCalled();
      process.stdout.write(`[#2092 Base/candidate] ${locale} current import, work=${JSON.stringify(work)}, lint/index=[1,1]\n`);

      // Change only one proof at the registered Host boundary. The positive
      // control, actual compiler/graph, and lint implementation stay real.
      const cases: ReadonlyArray<readonly [string, VscodeMultiDocumentDiagnosticsState]> = [
        ["building graph", { status: "building", documentVersion: doc.version, rootGeneration: current.rootGeneration }],
        ["unavailable graph", { status: "unavailable", documentVersion: null, rootGeneration: current.rootGeneration }],
        ["stale graph version", { ...current, documentVersion: doc.version - 1 }],
        ["missing compiled proof", { ...current, snapshot: { ...current.snapshot, compiled: null } }],
        ["mismatched compiled Source", { ...current, snapshot: { ...current.snapshot, compiled: {
          ...compiled, spans: { ...compiled.spans, sourceMap: {
            ...compiled.spans.sourceMap, source: compiled.spans.sourceMap.source + "\n// other Source"
          } }
        } } }],
        ["mismatched compiled revision", { ...current, snapshot: { ...current.snapshot, compiled: {
          ...compiled, spans: { ...compiled.spans, sourceMap: {
            ...compiled.spans.sourceMap, sourceRevision: compiled.spans.sourceMap.sourceRevision + 1
          } }
        } } }]
      ];
      for (const [reason, invalid] of cases) {
        diagnostics.mockReturnValueOnce(invalid);
        await expectRefusal(reason, 0);
      }
      observeCommand.failNextSavedProof();
      await expectRefusal("saved proof throws", 1);

      // Deliberately withhold the watcher: the real saved-byte proof must
      // reject despite the still-current cached compiler graph.
      await writeFile(library, dependency.replace("Public", "Changed"));
      expect(host.diagnosticsStateFor(native)).toEqual(current);
      // The pre-existing saved-byte invalidation route rebuilds the stale graph once.
      await expectRefusal("saved bytes changed", 1, 1);
      expect(editor.edit).not.toHaveBeenCalled();
    } finally {
      diagnostics.mockRestore();
      observeCommand.dispose();
    }
  } finally {
    mocks.displayLanguage = "en";
    resetDslLintCallsForTest(false);
    await rm(folder, { recursive: true, force: true });
  }
});

it.each([
  ["en", "Cannot find unused items in the current Source."],
  ["ja", "現在のソースでは未使用項目を検出できません。"]
])("#2092 distinguishes a real lint analysis exception from empty success (%s)", async (locale, fallback) => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2092-lint-"));
  const path = join(folder, "root.nui");
  const source = "nui 1\nconst used: number = 5\npoint P = coordinate(x: used, y: 0)";
  try {
    await writeFile(path, source);
    const doc = documentFor(path, `file://${path}`, source);
    const editor = editorFor(doc);
    const native = doc as unknown as vscode.TextDocument;
    mocks.displayLanguage = locale;
    resetDslLintCallsForTest();
    setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    mocks.activeTabInput = new mocks.TabInputText(doc.uri);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const inspect = commandHandlerFor("nuinuiCAD.findUnusedItems")!;
    const collection = mocks.diagnosticCollections[0]!;
    const entries = () => collection.entries.get(doc.uri.toString());
    await vi.waitFor(() => {
      expect(host.diagnosticsStateFor(native)).toMatchObject({
        status: "current", owner: "local", documentVersion: doc.version
      });
      expect(entries()).toEqual([]);
    });
    expect(dslLintCallsForTest(source)).toEqual([0, 0]);
    const session = (observationInstrumentation.languageSessions as ReturnType<typeof createLanguageAnalysisSession>[])
      .find(candidate => candidate.getSource() === source);
    const compiled = session && currentCompiledSemanticSnapshotFor(session)?.compiled;
    if (!compiled) throw new Error("Expected the real current local compiler product");
    const observeCommand = observeFindUnusedCommandWork(host);
    try {
      const versionsBefore = [doc.version, doc.getText()];
      const publishesBefore = collection.set.mock.calls.length;
      const statementEntries = compiled.statements.entries.bind(compiled.statements);
      let injectedFailures = 0;
      // Preserve the exact snapshot and real index. Fault only its traversal
      // of the proven statements, without importing Language Core internals.
      const traversal = vi.spyOn(compiled.statements, "entries").mockImplementation(() => {
        if (injectedFailures === 0 && /createDslSemanticOccurrenceIndex/.test(new Error().stack ?? "")) {
          injectedFailures++;
          throw new Error("test: occurrence index traversal unavailable");
        }
        return statementEntries();
      });
      try {
        const work = await observeCommand.run(inspect);
        expect(work).toEqual({ compile: 0, graph: 0, sessions: 0, saved: 0 });
        expect(injectedFailures).toBe(1);
        expect(dslLintCallsForTest(source)).toEqual([1, 1]);
        expect(mocks.showWarningMessage.mock.calls).toEqual([[fallback]]);
        expect(collection.set.mock.calls).toHaveLength(publishesBefore);
        expect(entries()).toEqual([]);
        expect([doc.version, doc.getText()]).toEqual(versionsBefore);
        expect(editor.edit).not.toHaveBeenCalled();
        process.stdout.write(`[#2092 Base/candidate] ${locale} local index exception, work=${JSON.stringify(work)}, lint/index-attempt=[1,1]\n`);
      } finally {
        traversal.mockRestore();
      }

      // Same proof and source: letting the real index run yields a valid
      // empty result, not an unavailable notice or an edit.
      mocks.showWarningMessage.mockClear();
      resetDslLintCallsForTest();
      const work = await observeCommand.run(inspect);
      expect(work).toEqual({ compile: 0, graph: 0, sessions: 0, saved: 0 });
      expect(dslLintCallsForTest(source)).toEqual([1, 1]);
      expect(mocks.showWarningMessage).not.toHaveBeenCalled();
      expect(entries()).toEqual([]);
      expect([doc.version, doc.getText()]).toEqual(versionsBefore);
      expect(editor.edit).not.toHaveBeenCalled();
      process.stdout.write(`[#2092 Base/candidate] ${locale} local empty success, work=${JSON.stringify(work)}, lint/index-attempt=[1,1]\n`);
    } finally {
      observeCommand.dispose();
    }
  } finally {
    mocks.displayLanguage = "en";
    resetDslLintCallsForTest(false);
    await rm(folder, { recursive: true, force: true });
  }
});

it("#2038 settles cold imported bare-Missing Canvas progress and draws on repair", async () => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2038-cold-"));
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const graphHost = createVscodeModuleMultiDocumentHost();
  const previousApi = vscodeWebviewApi();
  const pending = new Set<Promise<void>>();
  const bridgeErrors: unknown[] = [];
  const toHost: VscodeToExtensionMessage[] = [];
  const toCanvas: ExtensionToVscodeMessage[] = [];
  type Graph = Extract<ExtensionToVscodeMessage, { type: "multiDocumentGraphPublication" }>;
  const heldColdGraphs: Graph[] = [];
  let holdColdGraph = true;
  let holdRepairRust = false;
  type RustResponse = Extract<ExtensionToVscodeMessage, { type: "rustEvaluationResponse" }>;
  const heldRepairRust: RustResponse[] = [];
  const { VSCodeApp } = await vi.importActual<typeof import("../../src/vscode/VSCodeApp")>(
    "../../src/vscode/VSCodeApp.tsx?issue2038-cold-real-canvas"
  );
  let mounted: ReturnType<typeof render> | undefined;
  const drawingContext = new Proxy({ measureText: (value: string) => ({ width: value.length * 6 }) }, {
    get: (target, key) => Reflect.get(target, key) ?? (() => undefined), set: () => true
  }) as unknown as CanvasRenderingContext2D;
  const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(drawingContext);
  const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
  const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0, y: 0, width: 500, height: 400, top: 0, right: 500, bottom: 400, left: 0, toJSON: () => ({})
  } as DOMRect);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubEnv("VITE_EVALUATION_ENGINE", "rust");
  try {
    const validSource = [
      "nui 1", "", 'import "./mini_lib.nui" as lib', "",
      "point Base = coordinate(x: 0, y: 0)",
      "instance N = lib::Marker(origin: Base)",
      "line Visible = segment(start: Base, end: (80, 0))",
      "line Probe = segment(start: Visible.start, end: (120, 0))"
    ].join("\n");
    const invalidSource = validSource.replace("start: Visible.start", "start: Missing");
    const path = join(folder, "stage8.nui");
    await writeFile(path, invalidSource);
    await writeFile(join(folder, "mini_lib.nui"), [
      "nui 1", "", "export module Marker(origin: point) {",
      "  export point Tip = offset(from: origin, dx: 10, dy: 20)", "}"
    ].join("\n"));
    const doc = documentFor(path, `file://${path}`, invalidSource);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    mocks.evaluateRust = rust.evaluateInput;
    setup(false, editor, [doc], undefined, () => graphHost.start());
    mocks.showTextDocument.mockResolvedValue(editor);
    mocks.writeReferenceClipboard.mockClear();
    const panel = openPanelFor(editor);
    const inbound = messageHandlerFor(panel);
    const postToCanvas = (message: ExtensionToVscodeMessage) => {
      const data = JSON.parse(JSON.stringify(message));
      queueMicrotask(() => act(() => { window.dispatchEvent(new MessageEvent("message", { data })); }));
    };
    panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => {
      toCanvas.push(message);
      if (holdColdGraph && message.type === "multiDocumentGraphPublication" && message.status === "current") {
        heldColdGraphs.push(message);
      } else if (holdRepairRust && message.type === "rustEvaluationResponse") {
        heldRepairRust.push(message);
      } else postToCanvas(message);
      return Promise.resolve(true);
    });
    const api: VscodeWebviewApi = { postMessage: message => {
      toHost.push(message);
      const delivery = Promise.resolve().then(() => inbound(JSON.parse(JSON.stringify(message))))
        .catch(error => { bridgeErrors.push(error); });
      pending.add(delivery);
      void delivery.then(() => pending.delete(delivery));
    } };
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    setVscodeWebviewApi(api);
    mounted = render(createElement(VSCodeApp, { api }));
    const native = doc as unknown as vscode.TextDocument;
    const diagnosticEntries = () =>
      (mocks.diagnosticCollections[0]!.entries.get(doc.uri.toString()) ?? []) as vscode.Diagnostic[];
    const progress = () => (surfaceFeedbackCollectionFor().entries.get(
      surfaceFeedbackVirtualUriFor(doc.uri.toString(), "canvas")
    ) ?? []).some(item => item && typeof item === "object" && "code" in item && item.code === "canvas-update-progress");
    const version = doc.version;
    await vi.waitFor(() => expect(heldColdGraphs).not.toHaveLength(0), { timeout: 3500 });
    expect(graphHost.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: "multi-document", documentVersion: version
    });
    const from = invalidSource.split("\n")[7]!.indexOf("Missing");
    expect(diagnosticEntries()).toContainEqual(expect.objectContaining({
      code: "undefined-geometry-reference",
      range: expect.objectContaining({
        start: expect.objectContaining({ line: 7, character: from }),
        end: expect.objectContaining({ line: 7, character: from + "Missing".length })
      })
    }));
    await vi.waitFor(() => {
      expect(progress()).toBe(true);
      expect(canvasUpdateStatusItemFor().visible).toBe(true);
    });
    const cold = heldColdGraphs.at(-1);
    if (cold?.status !== "current") throw new Error("No actual cold current Host graph");
    expect(cold.graph.rootSource.normalizedSource).toBe(invalidSource);
    await act(async () => {
      holdColdGraph = false;
      heldColdGraphs.splice(0).forEach(postToCanvas);
      await Promise.allSettled([...pending]);
    });
    expect(bridgeErrors).toEqual([]);
    const viewEvents = () => toCanvas.map(m => m.type === "multiDocumentGraphPublication" ? {
      type: m.type, status: m.status, ...(m.status === "current" ? {
        version: m.documentVersion, graph: m.graph.revision, source: m.graph.rootSource.sourceRevision,
        runtime: m.canvasRuntime ? { identityOnly: m.canvasRuntime.identityOnly, stale: m.canvasRuntime.staleForCurrent,
          rustEligible: m.canvasRuntime.preparedRustEvaluation?.rustEligible } : null
      } : {})
    } : m.type === "canvasUpdateProgress" ? m : m.type);
    const webEvents = () => toHost.map(m => m.type === "surfaceDiagnosticsPublication" ? {
      type: m.type, version: m.documentVersion, canvasUpdate: m.canvasUpdate, diagnostics: m.diagnostics.map(d => d.id)
    } : m.type === "canvasFrameDrawn" ? m : m.type);
    const trace = () => ({ context: graphHost.canvasOpenMeasurementAuthorityFor(native), view: viewEvents(),
      host: webEvents(), progress: progress(), spinner: canvasUpdateStatusItemFor().visible });
    process.stdout.write(`[#2038 cold] ${JSON.stringify(trace())}\n`);
    const coldOutcome = await vi.waitFor(() => {
      expect({ progress: progress(), spinner: canvasUpdateStatusItemFor().visible }, JSON.stringify(trace()))
        .toEqual({ progress: false, spinner: false });
      return webEvents();
    }, { timeout: 1500 }).catch(error => error);
    expect(toHost.some(message => message.type === "canvasFrameDrawn")).toBe(false);
    expect(toHost.some(message => message.type === "rustEvaluationRequest")).toBe(false);
    const coldFeedback = toHost.findLast(message =>
      message.type === "surfaceDiagnosticsPublication" && message.documentVersion === version);
    if (!coldFeedback) throw new Error("Missing actual cold Canvas feedback");
    mocks.activeTabInput = new mocks.TabInputText(doc.uri);
    await act(async () => { await commandHandlerFor("nuinuiCAD.copyCanvasReference")!(); });
    expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();

    holdRepairRust = true;
    doc.version++;
    doc.setSourceText(validSource);
    await act(async () => emitDocumentChange(doc));
    await vi.waitFor(() => {
      expect(heldRepairRust).not.toHaveLength(0);
      expect(progress()).toBe(true);
      expect(canvasUpdateStatusItemFor().visible).toBe(true);
    }, { timeout: 3500 });
    expect(toHost.some(message => message.type === "canvasFrameDrawn")).toBe(false);
    await act(async () => { await inbound(JSON.parse(JSON.stringify(coldFeedback))); });
    expect(progress()).toBe(true);
    expect(canvasUpdateStatusItemFor().visible).toBe(true);

    const repaired = heldRepairRust.at(-1)!;
    const geometry = (repaired.payload as EvaluationPayload).computedGeometry;
    const lines = [80, 120].map(x => geometry.find(shape => shape.kind === "line" &&
      shape.start.x === 0 && shape.start.y === 0 && shape.end.x === x && shape.end.y === 0));
    const tip = geometry.find(shape => shape.kind === "point" && shape.x === 10 && shape.y === 20);
    expect(lines.every(Boolean)).toBe(true);
    expect(tip).toBeDefined();
    await act(async () => {
      holdRepairRust = false;
      heldRepairRust.splice(0).forEach(postToCanvas);
    });
    await vi.waitFor(() => {
      expect(toHost).toContainEqual(expect.objectContaining({ type: "canvasFrameDrawn", documentVersion: doc.version }));
      expect(diagnosticEntries().map(diagnostic => diagnostic.code)).not.toContain("undefined-geometry-reference");
      expect(progress()).toBe(false);
      expect(canvasUpdateStatusItemFor().visible).toBe(false);
      const eligibility = useCadUiStore.getState().canvasSelectionEligibleElementIds;
      expect([...lines, tip].every(shape => shape && eligibility?.has(shape.elementId))).toBe(true);
    }, { timeout: 3500 });
    expect(bridgeErrors).toEqual([]);
    process.stdout.write(`[#2038 recovery] ${JSON.stringify(trace())}\n`);
    if (coldOutcome instanceof Error) throw coldOutcome;
    expect(toHost).toContainEqual(expect.objectContaining({
      type: "surfaceDiagnosticsPublication", documentVersion: version,
      graphIdentity: expect.objectContaining({ graphRevision: cold.graph.revision, sourceRevision: cold.graph.rootSource.sourceRevision }),
      canvasUpdate: expect.objectContaining({ outcome: "terminal" }),
      diagnostics: expect.arrayContaining([expect.objectContaining({ id: "canvas-update-unavailable" })])
    }));
  } finally {
    mounted?.unmount();
    await Promise.allSettled(pending);
    setVscodeWebviewApi(previousApi);
    graphHost.dispose();
    context.mockRestore();
    width.mockRestore();
    height.mockRestore();
    bounds.mockRestore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rust.dispose();
    await rm(folder, { recursive: true, force: true });
  }
}, 25_000);

it.each([false, true])("#1918 publishes only explicit current warnings and preserves required diagnostics (import=%s)", async (imported) => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-1918-command-"));
  try {
    const lines = [
      "nui 1",
      "const Spare: number = 42 // 😀",
      "export module Showing(extra: number) {",
      "}",
      "module Private() {",
      "}",
      "const used: number = 5",
      "point P = coordinate(x: used, y: 0)",
      "style StyleUnused {",
      "  visible: true,",
      "}",
      ...(imported ? ['import "./library.nui" as lib', 'import "./other.nui" as other', "instance Use = lib::Public()"] : [])
    ];
    const source = lines.join("\r\n");
    const normalized = lines.join("\n");
    const path = join(folder, "root.nui");
    await writeFile(path, source);
    if (imported) {
      await writeFile(join(folder, "library.nui"), "nui 1\nexport module Public() {\n}\n");
      await writeFile(join(folder, "other.nui"), "nui 1\nexport module Other() {\n}\n");
    }
    const doc = documentFor(path, `file://${path}`, source);
    const unrelatedPath = join(folder, "unrelated.nui");
    const unrelatedSource = "nui 1\nconst Elsewhere: number = 67";
    await writeFile(unrelatedPath, unrelatedSource);
    const unrelated = documentFor(unrelatedPath, `file://${unrelatedPath}`, unrelatedSource);
    const editor = editorFor(doc);
    resetDslLintCallsForTest();
    setup(false, editor, [doc, unrelated], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const native = doc as unknown as vscode.TextDocument;
    const ready = async () => {
      await vi.waitFor(() => {
        expect(host.diagnosticsStateFor(native)).toMatchObject({
          status: "current", owner: imported ? "multi-document" : "local", documentVersion: doc.version
        });
      });
    };
    const entries = (document = doc) =>
      (mocks.diagnosticCollections[0]!.entries.get(document.uri.toString()) ?? []) as vscode.Diagnostic[];
    const codes = (document = doc) => entries(document).map(diagnostic => diagnostic.code);
    const lintCodes = ["unused-typed-declaration", "unused-module-parameter", "unused-private-module"];
    const lint = (document = doc) => entries(document).filter(diagnostic => lintCodes.includes(String(diagnostic.code)));
    const inspect = commandHandlerFor("nuinuiCAD.findUnusedItems");
    expect(inspect).toBeDefined();
    await ready();
    const quickFix = mocks.codeActionRegistrations.find(registration =>
      registration.providedCodeActionKinds.includes("quickfix"))!.provider as vscode.CodeActionProvider;
    const position = new vscode.Position(1, 6);
    await quickFix.provideCodeActions(native, new vscode.Range(position, position), {
      diagnostics: [], triggerKind: 2
    }, { isCancellationRequested: false } as vscode.CancellationToken);
    expect(dslLintCallsForTest(normalized)).toEqual([0, 0]);
    expect(lint()).toEqual([]);
    expect(entries().filter(diagnostic => diagnostic.severity === 0)).toEqual([]);
    expect(codes()).toContain("unused-drawing-style");
    if (imported) expect(codes()).toContain("unused-import");

    await inspect!();
    expect(lint().map(warning => warning.code)).toEqual(lintCodes);
    expect(lint().map(warning => [
      warning.severity, warning.range.start.line, warning.range.start.character, warning.range.end.character
    ])).toEqual([[1, 1, 6, 11], [1, 2, 22, 27], [1, 4, 7, 14]]);
    expect(lint()).toEqual(expect.arrayContaining([expect.objectContaining({
      message: "Declaration 'Spare' is not used anywhere."
    })]));
    expect(lint(unrelated)).toEqual([]);
    expect(dslLintCallsForTest(normalized)).toEqual([1, 1]);
    await inspect!();
    expect(lint().map(warning => warning.code)).toEqual(lintCodes);
    for (const listener of mocks.documentSaveListeners) listener(doc);
    await ready();
    expect(dslLintCallsForTest(normalized)).toEqual([2, 2]);
    expect(codes()).toContain("unused-drawing-style");
    if (imported) expect(codes()).toContain("unused-import");

    // Use a distinct valid edited Source too. A broken Source alone could
    // skip lint for an unrelated error-recovery reason.
    const validEdit = "// A valid edit of the current Source";
    doc.version++;
    doc.setSourceText(source + "\r\n" + validEdit);
    emitDocumentChange(doc);
    await ready();
    await vi.waitFor(() => expect(codes()).toContain("unused-drawing-style"));
    expect(lint()).toEqual([]);
    expect(dslLintCallsForTest(normalized + "\n" + validEdit)).toEqual([0, 0]);
    if (imported) expect(codes()).toContain("unused-import");

    doc.version++;
    const brokenLine = "const broken: number = 8 + missing";
    doc.setSourceText(source + "\r\n" + brokenLine);
    emitDocumentChange(doc);
    expect(lint()).toEqual([]);
    await ready();
    await vi.waitFor(() => expect(entries()).toContainEqual(expect.objectContaining({
      code: "undefined-binding", severity: 0,
      range: expect.objectContaining({
        start: expect.objectContaining({ line: lines.length, character: brokenLine.indexOf("missing") }),
        end: expect.objectContaining({ line: lines.length, character: brokenLine.length })
      })
    })));
    expect(dslLintCallsForTest(normalized + "\n" + brokenLine)).toEqual([0, 0]);
    expect(dslLintCallsForTest(normalized)).toEqual([2, 2]);
    await inspect!();
    expect(mocks.showWarningMessage.mock.calls).toEqual([[
      imported ? "Cannot find unused items in the current Source." :
        "Cannot find unused items because the Source contains errors. Check the Problems panel, fix the errors, and try again."
    ]]);
    expect(codes()).toContain("undefined-binding");
    expect(lint()).toEqual([]);

    doc.version++;
    doc.setSourceText(source);
    emitDocumentChange(doc);
    await ready();
    expect(codes()).not.toContain("undefined-binding");
    expect(lint()).toEqual([]);
    expect(dslLintCallsForTest(normalized)).toEqual([2, 2]);
    await inspect!();
    expect(lint().map(warning => warning.code)).toEqual(lintCodes);
    mocks.textDocuments = [unrelated];
    emitDocumentClose(doc);
    expect(lint()).toEqual([]);
    const reopened = documentFor(path, `file://${path}`, source);
    mocks.textDocuments = [reopened, unrelated];
    emitDocumentOpen(reopened);
    await vi.waitFor(() => {
      expect(host.diagnosticsStateFor(reopened as unknown as vscode.TextDocument).status).toBe("current");
    });
    expect(lint(reopened)).toEqual([]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it("#1918 registers the inspection only in the Source Command Palette", async () => {
  const manifest = JSON.parse(await readFile(join(process.cwd(), "vscode-extension", "package.json"), "utf8"));
  const en = JSON.parse(await readFile(join(process.cwd(), "vscode-extension", "package.nls.json"), "utf8"));
  const ja = JSON.parse(await readFile(join(process.cwd(), "vscode-extension", "package.nls.ja.json"), "utf8"));
  const command = "nuinuiCAD.findUnusedItems";
  const sourceScope = "editorLangId == nui && resourceScheme == file && resourceExtname == .nui";
  expect(manifest.contributes.commands).toContainEqual({
    command, title: "%command.findUnusedItems.title%", category: "nuinuiCAD", enablement: sourceScope
  });
  expect(manifest.contributes.menus.commandPalette).toContainEqual({ command, when: sourceScope });
  const entriesFor = (entries: unknown) => Array.isArray(entries) && entries.some(entry => entry.command === command);
  expect(Object.entries(manifest.contributes.menus)
    .filter(([name, entries]) => name !== "commandPalette" && entriesFor(entries))).toEqual([]);
  expect(entriesFor(manifest.contributes.keybindings)).toBe(false);
  expect(en["command.findUnusedItems.title"]).toBe("Find Unused Items");
  expect(ja["command.findUnusedItems.title"]).toBe("未使用項目を検出");
});

it("#1918 rejects superseded inspections and removes warnings when saved graph authority changes", async () => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-1918-race-"));
  try {
    const path = join(folder, "root.nui");
    const library = join(folder, "library.nui");
    const source = ['nui 1', 'import "./library.nui" as lib', 'const Spare: number = 42', 'instance Use = lib::Public()'].join("\n");
    const dependency = "nui 1\nexport module Public() {\n}\n";
    await writeFile(path, source);
    await writeFile(library, dependency);
    const doc = documentFor(path, `file://${path}`, source);
    mocks.displayLanguage = "ja-JP";
    setup(false, editorFor(doc), [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const native = doc as unknown as vscode.TextDocument;
    const readState = () => host.diagnosticsStateFor(native);
    const ready = async () => {
      await vi.waitFor(() => expect(readState()).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: doc.version
      }));
    };
    const warnings = () => ((mocks.diagnosticCollections[0]!.entries.get(doc.uri.toString()) ?? []) as vscode.Diagnostic[])
      .filter(diagnostic => diagnostic.code === "unused-typed-declaration");
    const inspect = commandHandlerFor("nuinuiCAD.findUnusedItems")!;
    await ready();

    let finish!: (valid: boolean) => void;
    const gate = new Promise<boolean>(resolve => { finish = resolve; });
    const savedProof = vi.spyOn(host, "isSavedGraphSnapshotCurrent").mockImplementationOnce(() => gate);
    const older = inspect();
    expect(savedProof).toHaveBeenCalledTimes(1);
    await inspect();
    expect(warnings()).toEqual([expect.objectContaining({
      message: "宣言「Spare」はどこからも使用されていません。"
    })]);
    finish(false);
    await older;
    expect(warnings()).toHaveLength(1);
    expect(mocks.showWarningMessage).not.toHaveBeenCalled();

    let rejectOld!: (valid: boolean) => void;
    savedProof.mockImplementationOnce(() => new Promise<boolean>(resolve => { rejectOld = resolve; }));
    const stale = inspect();
    expect(rejectOld).toBeDefined();
    await writeFile(library, dependency.replace("Public", "Renamed"));
    const watcher = mocks.savedFileWatchers[0]?.change;
    expect(watcher).toBeDefined();
    watcher!({ scheme: "file", fsPath: library, toString: () => `file://${library}` });
    await vi.waitFor(() => expect(readState()).toMatchObject({
      status: "current", owner: "multi-document",
      snapshot: { diagnostics: expect.arrayContaining([expect.objectContaining({ severity: "error" })]) }
    }));
    expect(warnings()).toEqual([]);
    rejectOld(true);
    await stale;
    expect(warnings()).toEqual([]);
    expect(mocks.showWarningMessage).toHaveBeenCalledWith("現在のソースでは未使用項目を検出できません。");
    savedProof.mockRestore();

    // Restore the valid saved revision, then change disk bytes without a
    // watcher event as soon as the first saved proof has completed.
    await writeFile(library, dependency);
    watcher!({ scheme: "file", fsPath: library, toString: () => `file://${library}` });
    await vi.waitFor(() => expect(readState()).toMatchObject({
      status: "current", owner: "multi-document", snapshot: { diagnostics: [] }
    }));
    const checkSaved = host.isSavedGraphSnapshotCurrent.bind(host);
    const lateProof = vi.spyOn(host, "isSavedGraphSnapshotCurrent").mockImplementationOnce(async (...args) => {
      const current = await checkSaved(...args);
      expect(current).toBe(true);
      await writeFile(library, dependency.replace("Public", "RenamedAgain"));
      return current;
    });
    mocks.showWarningMessage.mockClear();
    await inspect();
    expect(lateProof).toHaveBeenCalledTimes(2);
    expect(warnings()).toEqual([]);
    expect(mocks.showWarningMessage).toHaveBeenCalledWith("現在のソースでは未使用項目を検出できません。");
    lateProof.mockRestore();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it.each(["A→B→A", "close/reopen", "another Source", "disposal", "unchanged reinspection"] as const)(
  "#1918 drops a completed-but-unpublished inspection after %s",
  async (transition) => {
    const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-1918-lifetime-"));
    let release: ((valid: boolean) => void) | undefined;
    let older: Promise<unknown> | undefined;
    try {
      const library = join(folder, "library.nui");
      const otherLibrary = join(folder, "other.nui");
      await writeFile(library, "nui 1\nexport module Public() {\n}\n");
      await writeFile(otherLibrary, "nui 1\nexport module Other() {\n}\n");
      const sourceFor = (name: string) => [
        "nui 1", 'import "./library.nui" as lib', 'import "./other.nui" as other',
        `const ${name}: number = 42`, "instance Use = lib::Public()"
      ].join("\n");
      const pathA = join(folder, "a.nui");
      const pathB = join(folder, "b.nui");
      const sourceA = sourceFor("Original");
      const sourceB = sourceFor("Replacement");
      await writeFile(pathA, sourceA);
      await writeFile(pathB, sourceB);
      const docA = documentFor(pathA, `file://${pathA}`, sourceA);
      const docB = documentFor(pathB, `file://${pathB}`, sourceB);
      const context = setup(false, editorFor(docA), [docA, docB], undefined, undefined, activateProductionEntry);
      const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
      const collection = mocks.diagnosticCollections[0]!;
      const entriesFor = (doc: TestDocument) =>
        (collection.entries.get(doc.uri.toString()) ?? []) as vscode.Diagnostic[];
      const warningsFor = (doc: TestDocument) =>
        entriesFor(doc).filter(item => item.code === "unused-typed-declaration").map(item => item.message);
      const ready = async (doc: TestDocument) => {
        await vi.waitFor(() => expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument)).toMatchObject({
          status: "current", owner: "multi-document", documentVersion: doc.version
        }));
      };
      const show = (doc: TestDocument) => {
        const editor = editorFor(doc);
        mocks.activeTextEditor = editor;
        mocks.visibleTextEditors = [editor];
        mocks.activeTabInput = new mocks.TabInputText(doc.uri);
        for (const listener of mocks.activeEditorListeners) listener(editor);
      };
      await ready(docA);
      const inspect = commandHandlerFor("nuinuiCAD.findUnusedItems")!;
      const originalWarning = "Declaration 'Original' is not used anywhere.";
      const checkRequired = (doc: TestDocument) => expect(entriesFor(doc)).toContainEqual(
        expect.objectContaining({ code: "unused-import", severity: 1 })
      );
      const effects = () => [
        collection.set.mock.calls.length, collection.delete.mock.calls.length, collection.clear.mock.calls.length,
        mocks.showWarningMessage.mock.calls.length, mocks.showErrorMessage.mock.calls.length
      ];
      if (transition === "unchanged reinspection") {
        await inspect();
        expect(warningsFor(docA)).toEqual([originalWarning]);
        checkRequired(docA);
      }
      const proof = host.isSavedGraphSnapshotCurrent.bind(host);
      const gated = new Promise<boolean>(resolve => { release = resolve; });
      const spy = vi.spyOn(host, "isSavedGraphSnapshotCurrent")
        .mockImplementationOnce(proof)
        .mockImplementationOnce(() => gated);
      older = Promise.resolve(inspect());
      await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
      expect(warningsFor(docA)).toEqual(transition === "unchanged reinspection" ? [originalWarning] : []);

      if (transition === "disposal") {
        // Keep this request latest and the same document active. No edit,
        // focus change or replacement request may mask disposal.
        expect(mocks.activeTextEditor?.document).toBe(docA);
        await ready(docA);
        checkRequired(docA);
        for (const subscription of context.subscriptions.splice(0)) subscription.dispose();
        const afterDispose = effects();
        release!(true);
        await older;
        expect(effects()).toEqual(afterDispose);
        expect(warningsFor(docA)).toEqual([]);
        return;
      }

      if (transition === "unchanged reinspection") {
        const native = docA as unknown as vscode.TextDocument;
        const before = host.diagnosticsStateFor(native);
        expect(before.owner).toBe("multi-document");
        const writes = collection.set.mock.calls.length;
        // An ordinary native diagnostics refresh with no document edit.
        emitDocumentChange(docA, undefined, []);
        expect(collection.set.mock.calls.slice(writes).some(([uri]) =>
          uri.toString() === docA.uri.toString())).toBe(true);
        const after = host.diagnosticsStateFor(native);
        expect(after.rootGeneration).toBe(before.rootGeneration);
        if (before.owner === "multi-document" && after.owner === "multi-document") {
          expect(after.snapshot).toBe(before.snapshot);
        }
        expect(warningsFor(docA)).toEqual([originalWarning]);
        checkRequired(docA);
      }

      let replacement = docA;
      let expected = originalWarning;
      if (transition === "A→B→A") {
        docA.version++;
        docA.setSourceText(sourceA + "\nconst Invalid: number = missing");
        emitDocumentChange(docA);
        await ready(docA);
        await vi.waitFor(() => expect(entriesFor(docA)).toContainEqual(expect.objectContaining({
          code: "undefined-binding", severity: 0
        })));
        docA.version++;
        docA.setSourceText(sourceA);
        emitDocumentChange(docA);
      } else if (transition === "close/reopen") {
        mocks.textDocuments = [docB];
        emitDocumentClose(docA);
        replacement = documentFor(pathA, `file://${pathA}`, sourceB);
        await writeFile(pathA, sourceB);
        mocks.textDocuments = [replacement, docB];
        show(replacement);
        emitDocumentOpen(replacement);
        expected = "Declaration 'Replacement' is not used anywhere.";
      } else {
        replacement = docB;
        show(docB);
        expected = "Declaration 'Replacement' is not used anywhere.";
      }

      await ready(replacement);
      await inspect();
      expect(warningsFor(replacement)).toEqual([expected]);
      checkRequired(replacement);
      const beforeRelease = effects();
      release!(true);
      await older;
      expect(effects()).toEqual(beforeRelease);
      expect(warningsFor(replacement)).toEqual([expected]);
      checkRequired(replacement);
      if (transition === "another Source") expect(warningsFor(docA)).toEqual([]);
      if (transition === "unchanged reinspection") {
        expect(warningsFor(docA)).toEqual([originalWarning]);
        checkRequired(docA);
      }
    } finally {
      release?.(false);
      await older;
      await rm(folder, { recursive: true, force: true });
    }
  }
);

it.each([{ label: "short", points: 1 }, { label: "1506 lines", points: 375 }])(
  "#1848 compiles one shared local edit through the production host ($label)",
  async ({ label, points }) => {
    const initial = [
      "nui 1", "// analysis-count fixture", "", "// opened through production activation",
      ...Array.from({ length: points }, (_, i) => [
        `point P${i} = coordinate(`, `  x: ${i},`, "  y: 0,", ")"
      ].join("\n")),
      "line Edge = segment(start: P0, end: (10, 0))", "// end"
    ].join("\n");
    expect(initial.split("\n")).toHaveLength(6 + 4 * points);
    const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-1848-")));
    const path = join(folder, "pattern.nui");
    const cpuProfileDir = process.env.NUI_1848_PROFILE_DIR;
    let profiler: InspectorSession | undefined;
    try {
      await writeFile(path, initial);
      const document = documentFor(path, `file://${path}`, initial);
      document.languageId = "nui";
      const native = document as unknown as vscode.TextDocument;
      const trace: { source: string; caller: string; elapsedMs: number }[] = [];
      setDslCompilerEntryObserverForTest((source, caller, elapsedMs) => trace.push({ source, caller, elapsedMs }));
      setup(false, editorFor(document), [document], undefined, undefined, activateProductionEntry);
      const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
      expect(host).toBeDefined();
      const current = async () => {
        await vi.waitFor(() => expect(host!.diagnosticsStateFor(native)).toMatchObject({
          status: "current", owner: "local", documentVersion: document.version
        }));
      };
      await current();
      expect(trace.some(entry => entry.source === initial && entry.caller.includes("compileCanonicalText"))).toBe(true);
      const diagnostics = mocks.diagnosticCollections.find(collection => collection.name === "nuinuiCAD")!;
      expect(diagnostics.entries.get(document.uri.toString())).toEqual([]);
      if (cpuProfileDir) {
        profiler = new InspectorSession();
        profiler.connect();
        await profiler.post("Profiler.enable");
        await profiler.post("Profiler.start");
      }
      const localEntries = (start: number, source: string) => trace.slice(start).filter(entry =>
        entry.source === source && entry.caller.includes("compileCanonicalText")
      );
      const sampleCount = process.env.NUI_1848_MEASURE === "1" ? 6 : 1;
      const counts: number[] = [];
      for (let step = 1; step <= sampleCount; step++) {
        const revised = initial.replace("  x: 0,", `  x: ${step},`);
        const sessionBefore = observationInstrumentation.languageSessions[0] as ReturnType<typeof createLanguageAnalysisSession>;
        const before = trace.length;
        const start = performance.now();
        document.version++;
        document.setSourceText(revised);
        emitDocumentChange(document);
        await current();
        const settledMs = performance.now() - start;
        expect(diagnostics.entries.get(document.uri.toString())).toEqual([]);
        // Include fresh local sessions compiling the authored text; empty
        // initialization and direct graph compilation are separate work.
        const local = localEntries(before, revised);
        counts.push(local.length);
        if (process.env.NUI_1848_MEASURE === "1" || local.length !== 1) {
          const sourceSha256 = createHash("sha256").update(revised).digest("hex");
          const state = host!.diagnosticsStateFor(native);
          console.info("#1848 actual local compiler entry", JSON.stringify({
            label, sourceSha256, documentVersion: document.version, settledMs,
            localMs: local.map(entry => entry.elapsedMs),
            caller: local.map(entry => entry.caller.split("\n").filter(frame =>
              /publishCompilerDiagnostics|syncSession|openDocumentAnalysisRegistry/.test(frame)).slice(0, 4)),
            sourceRevision: sessionBefore.getSourceRevision(),
            rootGeneration: "rootGeneration" in state ? state.rootGeneration : null
          }));
        }
      }
      const beforeNoOp = trace.length;
      document.version++;
      emitDocumentChange(document, undefined, []);
      await current();
      expect(localEntries(beforeNoOp, document.getText())).toEqual([]);
      const beforeFreshControl = trace.length;
      const duplicateConsumer = vscode.workspace.onDidChangeTextDocument(event => {
        if (event.document === native) createLanguageAnalysisSession(event.document.getText());
      });
      try {
        document.version++;
        emitDocumentChange(document, undefined, []);
        await current();
        expect(localEntries(beforeFreshControl, document.getText())).toEqual([
          expect.objectContaining({ caller: expect.stringContaining("compileFreshCanonicalText") })
        ]);
      } finally {
        duplicateConsumer.dispose();
      }
      expect(counts).toEqual(Array.from({ length: sampleCount }, () => 1));
    } finally {
      setDslCompilerEntryObserverForTest();
      try {
        if (profiler && cpuProfileDir) {
          const { profile } = await profiler.post("Profiler.stop");
          await writeFile(join(cpuProfileDir, `local-analysis-${points}.cpuprofile`), JSON.stringify(profile));
        }
      } finally {
        profiler?.disconnect();
        await rm(folder, { recursive: true, force: true });
      }
    }
  },
  30000
);

it.each([false, true])("#1848 recovers native diagnostics from a graph-only exception (Canvas already open: %s)", async (alreadyOpen) => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-1848-graph-")));
  const path = join(folder, "pattern.nui");
  const library = join(folder, "probe.nui");
  const source = issue1654CaseCSource;
  const document = documentFor(path, `file://${path}`, source);
  document.languageId = "nui";
  const editor = editorFor(document);
  const native = document as unknown as vscode.TextDocument;
  let failures = 0;
  let failGraph = !alreadyOpen;
  observationInstrumentation.beforeGraphCompile = input => {
    if (input.startsWith(source) && failGraph) {
      failures++;
      throw new Error("injected graph-only failure");
    }
  };
  try {
    await writeFile(path, source);
    await writeFile(library, issue1654ProbeSource);
    setup(false, editor, [document], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const diagnostics = mocks.diagnosticCollections.find(collection => collection.name === "nuinuiCAD")!;
    const deliverCanvasMessage = async (canvas: TestPanel, message: unknown) => {
      // Production activation also registers a focus listener. VS Code
      // dispatches messages to both, not only the last registered callback.
      for (const [callback] of canvas.webview.onDidReceiveMessage.mock.calls) {
        await (callback as (message: unknown) => unknown)(message);
      }
    };
    const confirmCanvas = async (canvas: TestPanel) => {
      canvas.webview.asWebviewUri = uri => `https://file.vscode-resource.test${new URL(String(uri)).pathname}`;
      await confirmRawCanvasIncarnation(canvas, message => deliverCanvasMessage(canvas, message));
      if (!canvas.incarnationId) throw new Error("expected an acknowledged Canvas");
    };
    let canvas: TestPanel | undefined;
    if (alreadyOpen) {
      await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: 1
      }));
      canvas = openPanelFor(editor);
      await confirmCanvas(canvas);
      canvas.webview.postMessage.mockClear();
      failGraph = true;
      document.version++;
      document.setSourceText(`${source}\n// trigger a graph rebuild`);
      emitDocumentChange(document);
    }
    const version = document.version;
    await vi.waitFor(() => {
      expect(host.diagnosticsStateFor(native)).toMatchObject({ status: "unavailable", documentVersion: version });
      expect(diagnostics.entries.get(document.uri.toString())).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "nui-internal-compiler-failure" })
      ]));
    });
    const priorSessions = [...observationInstrumentation.languageSessions];
    expect(priorSessions).toHaveLength(1);
    if (!canvas) {
      canvas = openPanelFor(editor);
      await confirmCanvas(canvas);
      expect(canvas.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "replaceTextDocument", sourceText: source, documentVersion: version
      }));
    }
    expect(canvas.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "multiDocumentGraphPublication", status: "unavailable", documentVersion: version
    }));
    expect(canvas.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "surfaceCompilerFailure", documentVersion: version
    }));
    expect(diagnostics.entries.get(document.uri.toString())).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "nui-internal-compiler-failure",
        message: "Unexpected internal compiler failure: The document compiler failed before publishing a current graph."
      })
    ]));
    await deliverCanvasMessage(canvas, {
      type: "webviewAuthoritativeDocumentReady", incarnationId: canvas.incarnationId, documentVersion: version
    });
    await deliverCanvasMessage(canvas, {
      type: "runtimeDiagnosticsPublication", documentVersion: version, diagnostics: []
    });
    expect(host.diagnosticsStateFor(native)).toMatchObject({ status: "unavailable", documentVersion: version });
    expect(diagnostics.entries.get(document.uri.toString())).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "nui-internal-compiler-failure" })
    ]));

    canvas.webview.postMessage.mockClear();
    failGraph = false;
    const { line, character } = document.positionAt(source.lastIndexOf("Probe"));
    const definition = await host.provideDefinition(native, new vscode.Position(line, character));
    expect(definition).toMatchObject({ handled: true, value: [{
      targetUri: { fsPath: library },
      targetSelectionRange: { start: { line: 1, character: 14 }, end: { line: 1, character: 19 } }
    }] });
    await vi.waitFor(() => expect(diagnostics.entries.get(document.uri.toString())).toEqual([]));
    expect(document.version).toBe(version);
    expect(canvas.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "multiDocumentGraphPublication", status: "current", documentVersion: version
    }));
    await vi.waitFor(() => expect(canvas.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "replaceTextDocument", documentVersion: version,
      imageResources: { "./reference.png": expect.stringContaining("/reference.png") }
    })));
    expect(mocks.panels).toEqual([canvas]);
    expect(failures).toBeGreaterThan(0);
    expect(observationInstrumentation.languageSessions).toEqual(priorSessions);
    const folding = mocks.foldingRegistrations[0]!.provider as {
      provideFoldingRanges(document: TestDocument): unknown;
    };
    expect(() => folding.provideFoldingRanges(document)).not.toThrow();
  } finally {
    observationInstrumentation.beforeGraphCompile = undefined;
    await rm(folder, { recursive: true, force: true });
  }
});

it("#1848 ignores stale document changes and closes after Canvas reopens at the same URI", async () => {
  const uri = "file:///tmp/issue-1848-reopened.nui";
  const path = "/tmp/issue-1848-reopened.nui";
  const oldText = "nui 1\npoint Old = coordinate(x: 4, y: 0)";
  const newText = "nui 1\npoint New = coordinate(x: 7, y: 0)";
  const old = documentFor(path, uri, oldText);
  const originalEditor = editorFor(old);
  setup(false, originalEditor, [old], undefined, undefined, activateProductionEntry);
  const oldPanel = openPanelFor(originalEditor);
  await messageHandlerFor(oldPanel)({ type: "webviewReady" });
  mocks.textDocuments = [];
  mocks.activeTextEditor = null;
  emitDocumentClose(old);
  const reopened = documentFor(path, uri, newText);
  const nextEditor = editorFor(reopened);
  mocks.textDocuments = [reopened];
  mocks.activeTextEditor = nextEditor;
  emitDocumentOpen(reopened);
  const nextPanel = openPanelFor(nextEditor);
  expect(nextPanel).not.toBe(oldPanel);
  await messageHandlerFor(nextPanel)({ type: "webviewReady" });

  nextPanel.webview.postMessage.mockClear();
  old.version++;
  old.setSourceText(oldText.replace("x: 4", "x: 99"));
  emitDocumentChange(old);
  emitDocumentClose(old);
  expect(nextPanel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "commitText" }));
  expect(nextPanel.dispose).not.toHaveBeenCalled();

  reopened.version++;
  reopened.setSourceText(newText.replace("x: 7", "x: 8"));
  emitDocumentChange(reopened);
  expect(nextPanel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
    type: "commitText", sourceText: reopened.getText(), documentVersion: reopened.version
  }));
});

// Keep the large-source zero-work oracle independent of the authority
// transitions. Import/recovery used to rebuild the same 1,200 consts for no
// gain in authority coverage and put both scenarios on one 5s deadline.
it.each([
  { phase: "large Source zero-work and canonical explicit result", padding: 1200, traffic: true },
  { phase: "pending, imported, failed and unavailable Host authority", padding: 0, traffic: false }
])("#1950 real production Host: $phase", async ({ padding, traffic }) => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-1950-")));
  const path = join(folder, "pattern.nui");
  const library = join(folder, "library.nui");
  const source = ["nui 1", ...Array.from({ length: padding }, (_, i) => `const size${i}: number = ${i}`),
    "const width: number = 10 + 5", "const copy: number = width",
    ...(traffic ? ["point Ambient = coordinate(x: copy, y: 0)"] : [])].join("\n");
  const imported = source.replace("nui 1", 'nui 1\nimport "./library.nui" as lib');
  const document = documentFor(path, `file://${path}`, source);
  document.languageId = "nui";
  const editor = editorFor(document);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const evaluation = vi.fn(rust.evaluateInput);
  const commandContext = new AsyncLocalStorage<boolean>();
  // Counts cover the whole production event surface, not just command-origin
  // traffic. Attribute synchronous reads and async transport separately.
  const feature = /showEvaluationResultCommandFeature/;
  const provenance = (site = new Error().stack ?? "") => commandContext.getStore() === true || feature.test(site);
  const trace: Array<{ operation: string; fromFeature: boolean }> = [];
  const count = (operation: string, fromFeature = provenance()) => trace.push({ operation, fromFeature });
  observationInstrumentation.evaluationInspection = operation => count(operation, true);
  const graph = observeVscodeMultiDocumentGraphPhases(() => count("graph"));
  const diagnosticsStateFor = VscodeMultiDocumentHost.prototype.diagnosticsStateFor;
  const stateSpy = vi.spyOn(VscodeMultiDocumentHost.prototype, "diagnosticsStateFor")
    .mockImplementation(function (this: VscodeMultiDocumentHost, candidate) {
      count("Host peek");
      return diagnosticsStateFor.call(this, candidate);
    });
  const ambientRuntimeCalls: string[] = [];
  const runtimeCalls: string[] = [];
  const runtimeDisposals: Array<ReturnType<typeof vi.fn>> = [];
  const observations = new Set<unknown>();
  const recordSessionWork = () => {
    for (const entry of observationInstrumentation.languageSessions) {
      if (observations.has(entry)) continue;
      observations.add(entry);
      const active = entry as ReturnType<typeof createLanguageAnalysisSession>;
      const snapshot = active.runtimeEvaluationSnapshot.bind(active);
      const replace = active.replaceSource.bind(active);
      vi.spyOn(active, "runtimeEvaluationSnapshot").mockImplementation(() => {
        count("compiler snapshot");
        return snapshot();
      });
      vi.spyOn(active, "replaceSource").mockImplementation((text) => {
        count("compile/update");
        return replace(text);
      });
    }
  };
  let hover: vscode.HoverProvider | undefined;
  mocks.registerHoverProvider = (_selector, provider) => { hover = provider; return disposable(); };
  document.onGetText = () => count("Source read");
  mocks.sourceActivityTest = {
    createDecoration: () => disposable(),
    onVisibleEditors: () => disposable(),
    observeRuntime: (service, site) => {
      const fromFeature = provenance(site);
      count("runtime factory", fromFeature);
      if (fromFeature) runtimeDisposals.push(vi.spyOn(service, "dispose"));
      const evaluate = service.evaluateCurrent.bind(service);
      vi.spyOn(service, "evaluateCurrent").mockImplementation(request => {
        (fromFeature ? runtimeCalls : ambientRuntimeCalls).push(request.documentKey);
        return evaluate(request);
      });
    }
  };
  const pickers: Array<{ items: readonly vscode.QuickPickItem[]; dispose: () => void }> = [];
  const disposableListener = () => disposable();
  try {
    mocks.evaluateRust = (input) => {
      count("Rust request");
      return evaluation(input);
    };
    mocks.createEvaluationResultPicker = () => {
      const picker = {
        items: [] as readonly vscode.QuickPickItem[], show: vi.fn(), hide: vi.fn(), dispose: vi.fn(),
        onDidAccept: disposableListener, onDidHide: disposableListener
      };
      pickers.push(picker);
      return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    await writeFile(path, source);
    await writeFile(library, "nui 1\nexport module Marker() {\n  export point Tip = coordinate(x: 0, y: 0)\n}\n");
    setup(false, editor, [document], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    const nativeDoc = document as unknown as vscode.TextDocument;
    expect(host).toBeDefined();
    await vi.waitFor(() => expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({ status: "current", owner: "local" }));
    const setCaret = (offset: number) => {
      const position = document.positionAt(offset);
      editor.selection = { active: position, anchor: position, start: position, end: position };
      for (const listener of mocks.selectionChangeListeners) listener({ textEditor: editor });
    };
    const run = commandHandlerFor("nuinuiCAD.showEvaluationResult")!;
    expect(run).toBeDefined();
    setCaret(source.lastIndexOf("width"));
    const sessions = [...observationInstrumentation.languageSessions];
    recordSessionWork();
    const diagnostics = mocks.diagnosticCollections.find(x => x.name === "nuinuiCAD")!;
    const expectedSource = traffic ? `${source}\n// routine edit` : source;
    if (traffic) {
      emitDocumentOpen(document);
      for (const listener of mocks.documentSaveListeners) listener(document);
      document.version++;
      document.setSourceText(expectedSource);
      emitDocumentChange(document);
      await vi.waitFor(() => expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({
        status: "current", owner: "local", documentVersion: document.version
      }));
      setCaret(source.lastIndexOf("width"));
      emitActiveEditorChange(editor);
      emitTabsChange();
      emitTabGroupsChange();
      expect(hover).toBeDefined();
      // Drive real ambient geometry work via its Hover owner. Coordinate
      // conversion no longer evaluates in the background (#1914).
      const ambientName = document.positionAt(expectedSource.indexOf("Ambient"));
      expect(await hover!.provideHover(nativeDoc, ambientName as vscode.Position,
        { isCancellationRequested: false } as vscode.CancellationToken)).toBeDefined();
      expect(diagnostics.entries.has(document.uri.toString())).toBe(true);
      for (const triggerKind of [1, 2]) {
        for (const registration of mocks.codeActionRegistrations) {
          const provider = registration.provider as vscode.CodeActionProvider;
          await provider.provideCodeActions(nativeDoc, new vscode.Range(new vscode.Position(0, 0), new vscode.Position(0, 0)),
            { diagnostics: [], triggerKind }, { isCancellationRequested: false } as vscode.CancellationToken);
        }
      }
      // Palette/menu expose a manifest condition, not a command call. Native
      // context refresh and a real Canvas open must not activate this feature.
      const panel = openPanelFor(editor);
      expect(panel).toBeDefined();
      panel.dispose();
      mocks.activeTabInput = new mocks.TabInputText(document.uri);
      emitActiveEditorChange(editor);
      emitTabsChange();
      expect(trace.some(call => call.operation === "Rust request")).toBe(true);
      expect(trace.some(call => call.operation === "compile/update")).toBe(true);
      expect(trace.some(call => call.operation === "graph")).toBe(true);
      expect(trace.filter(call => call.fromFeature)).toEqual([]);
      expect(runtimeCalls).toEqual([]);
      expect(pickers).toHaveLength(0);
    }

    const beforeExplicit = trace.length;
    await commandContext.run(true, () => run());
    expect(pickers[0]?.items[0]).toMatchObject({ label: "15", description: "width" });
    const explicit = trace.slice(beforeExplicit).filter(call => call.fromFeature);
    expect(explicit.filter(call => call.operation === "Rust request")).toHaveLength(1);
    expect(explicit.filter(call => call.operation === "runtime factory")).toHaveLength(1);
    expect(explicit.filter(call => call.operation === "target query")).toHaveLength(1);
    expect(explicit.filter(call => call.operation === "result read")).toHaveLength(1);
    expect(explicit.some(call => call.operation === "compiler snapshot")).toBe(true);
    expect(explicit.some(call => call.operation === "Host peek")).toBe(true);
    expect(explicit.filter(call => call.operation === "compile/update" || call.operation === "graph")).toEqual([]);
    expect(runtimeCalls).toEqual([document.uri.toString()]);
    expect(runtimeDisposals.map(spy => spy.mock.calls.length)).toEqual([1]);
    expect(observationInstrumentation.languageSessions).toEqual(sessions);
    expect(document.getText()).toBe(expectedSource);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(mocks.rustProcesses.every(process => !process.dispose.mock.calls.length)).toBe(true);
    if (traffic) {
      // Negative control on the same 1,200-padding Source and current local
      // Host. Moving to a comment does not require an import or a rebuild.
      setCaret(expectedSource.lastIndexOf("routine edit"));
      expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({
        owner: "local", status: "current", documentVersion: document.version
      });
      const beforeUnsupported = trace.length;
      await commandContext.run(true, () => run());
      expect(pickers[1]?.items[0]).toMatchObject({
        label: "Close", detail: expect.stringContaining("Place the cursor on a supported const")
      });
      const rejected = trace.slice(beforeUnsupported).filter(call => call.fromFeature);
      expect(rejected.filter(call => call.operation === "target query")).toHaveLength(1);
      expect(rejected.filter(call => [
        "result read", "Rust request", "runtime factory", "compile/update", "graph"
      ].includes(call.operation))).toEqual([]);
      expect(runtimeCalls).toEqual([document.uri.toString()]);
      expect(runtimeDisposals.map(spy => spy.mock.calls.length)).toEqual([1]);
      expect(observationInstrumentation.languageSessions).toEqual(sessions);
      expect(document.getText()).toBe(expectedSource);
      expect(editor.edit).not.toHaveBeenCalled();
      return;
    }

    // A minimal but real compiled Source is sufficient for these authority
    // states; all guards still run through actual VS Code extension activation.
    const beforeInvalid = trace.length;
    const nextVersion = ++document.version;
    document.setSourceText(imported);
    emitDocumentChange(document);
    expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({ status: "building", documentVersion: nextVersion });
    await commandContext.run(true, () => run());
    expect(pickers[1]?.items[0]).toMatchObject({ label: "Close" });
    expect(runtimeCalls).toHaveLength(1);
    await vi.waitFor(() => expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({
      owner: "multi-document", status: "current", documentVersion: document.version
    }));
    setCaret(imported.lastIndexOf("width"));
    await commandContext.run(true, () => run());
    expect(pickers[2]?.items[0]).toMatchObject({ label: "Close" });
    expect(runtimeCalls).toHaveLength(1);
    expect(runtimeDisposals).toHaveLength(1);
    expect(mocks.rustProcesses.every(process => !process.dispose.mock.calls.length)).toBe(true);
    // Drive the production exception containment while the independent
    // multi-document host still successfully publishes local authority.
    // Keep the document open but not active while injecting the failure;
    // other Source actions are not under test and must not run on it.
    mocks.activeTextEditor = null;
    mocks.activeTabInput = null;
    mocks.visibleTextEditors = [];
    const failedVersion = ++document.version;
    document.setSourceText(source);
    let exceptionObserved = false;
    document.onGetText = () => {
      const site = new Error().stack ?? "";
      if (!exceptionObserved && site.includes("publishCompilerDiagnostics")) {
        exceptionObserved = true;
        throw new Error("synthetic Source compiler exception");
      }
    };
    emitDocumentChange(document);
    await vi.waitFor(() => expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({
      owner: "local", status: "current", documentVersion: failedVersion
    }));
    mocks.activeTextEditor = editor;
    mocks.activeTabInput = new mocks.TabInputText(document.uri);
    const failedCaret = document.positionAt(source.lastIndexOf("width"));
    editor.selection = { active: failedCaret, anchor: failedCaret, start: failedCaret, end: failedCaret };
    expect(exceptionObserved).toBe(true);
    expect(diagnostics.entries.get(document.uri.toString())).toEqual(expect.arrayContaining([
      expect.objectContaining({ message: expect.stringContaining("Unexpected internal compiler failure") })
    ]));
    await commandContext.run(true, () => run());
    expect(pickers[3]?.items[0]).toMatchObject({ label: "Close" });
    expect(runtimeCalls).toHaveLength(1);
    mocks.textDocuments = [];
    emitDocumentClose(document);
    expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({ status: "unavailable" });
    await commandContext.run(true, () => run());
    expect(pickers[4]?.items[0]).toMatchObject({ label: "Close" });
    expect(runtimeCalls).toHaveLength(1);
    expect(trace.slice(beforeInvalid).filter(call => call.fromFeature &&
      ["target query", "result read", "Rust request", "runtime factory", "compile/update", "graph"].includes(call.operation)))
      .toEqual([]);
  } finally {
    observationInstrumentation.evaluationInspection = undefined;
    stateSpy.mockRestore();
    graph.dispose();
    await rust.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it("#1950 consumes real ordered Rust execution histories and preserves nested shadowing", async () => {
  const lines = [
    "nui 1",
    "const width: number = 3",
    "group Inner {",
    "  const width: number = 23",
    "  const chosen: number = width",
    "}",
    "for i in range(min: 0, max: 0, step: 1) carry tally: number = 1 {",
    "  const inside: number = tally",
    "  next tally = i + tally",
    "}",
    "const bad: number = 1 / 0",
    "const cannotRead: number = bad"
  ];
  const session = createLanguageAnalysisSession(lines.join("\n"));
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  expect(compiled.bindingVersions?.requiresExecutionOrdering).toBe(true);
  expect(compiled.moduleRuntimeContext).toBeUndefined();
  const target = (line: number, token: string) => queryDslEvaluationResult(compiled, { line, character: lines[line]!.lastIndexOf(token) });
  const outer = target(1, "width")!;
  const inner = target(3, "width")!;
  const chosen = target(4, "width")!;
  const failed = target(11, "bad")!;
  expect(chosen.reference).toEqual(inner.owner);
  expect(target(7, "inside")).toBeNull();
  const input = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
  }));
  expect(input.rustEligible).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const client = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const transport = vi.fn(client.evaluateInput);
  try {
    const result = await evaluatePreparedRust(input, transport);
    expect(transport).toHaveBeenCalledTimes(1);
    for (const proof of [outer.owner, inner.owner, chosen.owner, chosen.reference!]) {
      expect(result.computedScalarBindingVersions?.get(proof.versionId)).toMatchObject({
        bindingId: proof.bindingId, statementId: proof.statementId, status: "executed",
        evaluation: { status: "ok", value: { kind: "number", value: proof === outer.owner ? 3 : 23 } }
      });
    }
    expect(readDslEvaluationResult(outer, result)?.value).toBe(3);
    expect(readDslEvaluationResult(inner, result)?.value).toBe(23);
    expect(readDslEvaluationResult(chosen, result)?.value).toBe(23);
    expect(result.computedScalarBindings?.get(failed.owner.bindingId)?.status).toBe("error");
    expect(readDslEvaluationResult(failed, result)).toBeNull();
    const observed = result.computedScalarBindingVersions!.get(chosen.owner.versionId)!;
    const corruptions = [
      { status: "skipped-control" },
      { status: "inactive-control" },
      { bindingId: outer.owner.bindingId },
      { evaluation: { status: "ok", type: { kind: "boolean" }, value: { kind: "boolean", value: false } } },
      { evaluation: { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 3 } } }
    ] as const;
    for (const change of corruptions) {
      const history = new Map(result.computedScalarBindingVersions);
      history.set(chosen.owner.versionId, { ...observed, ...change });
      expect(readDslEvaluationResult(chosen, { ...result, computedScalarBindingVersions: history })).toBeNull();
    }
  } finally { await client.dispose(); }
});
