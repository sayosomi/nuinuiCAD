import issue1743Stage8 from "../../test/fixtures/issue-1710/stage8.nui?raw";
import issue1743MiniLib from "../../test/fixtures/issue-1710/mini_lib.nui?raw";
import { proveStaleCanvasReference } from "../../src/model/staleCanvasReferenceProof";
import { afterEach, assert, describe, expect, inject, it, vi } from "vitest";
import "../../packages/nui-language/test-support/mockMultiDocumentSemanticOccurrenceIndex";
import * as promiseFs from "node:fs/promises";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { observeMultiDocumentGraphWorkForTest } from "../../packages/nui-language/test-support/observeMultiDocumentGraphWork";
import type { MultiDocumentGraphCoordinator } from "@nuinuicad/nui-language/workspace";

const mocks = vi.hoisted(() => ({
  textDocuments: [] as TestDocument[],
  activeEditor: undefined as vscode.TextEditor | undefined,
  registerCommand: vi.fn(),
  showErrorMessage: vi.fn(),
  showInformationMessage: vi.fn(),
  showWarningMessage: vi.fn(),
  showQuickPick: vi.fn(),
  createQuickPick: vi.fn(),
  clipboard: vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined),
  applyEdit: vi.fn(),
  writeFile: vi.fn(),
  files: new Map<string, Uint8Array>(),
  publications: [] as Array<{ documentUri: string; publication: unknown }>,
  workspaceEdits: new WeakMap<object, TestReplacement[]>(),
  openListeners: [] as Array<(document: TestDocument) => void>,
  changeListeners: [] as Array<(event: { document: TestDocument; contentChanges?: readonly unknown[] }) => void>,
  saveListeners: [] as Array<(document: TestDocument) => void>,
  closeListeners: [] as Array<(document: TestDocument) => void>,
  watcherChangeListeners: [] as Array<(uri: TestUri) => void>,
  watcherCreateListeners: [] as Array<(uri: TestUri) => void>,
  watcherDeleteListeners: [] as Array<(uri: TestUri) => void>,
  watcherDispose: vi.fn(),
  findFiles: vi.fn(async () => [] as TestUri[])
}));

type TestUri = vscode.Uri;
type TestReplacement = { uri: TestUri; range: vscode.Range; newText: string };
type TestDocument = vscode.TextDocument & {
  version: number;
  isDirty: boolean;
};

const disposable = () => ({ dispose: vi.fn() });

vi.mock("vscode", () => {
  const fixtureUri = (value: string, scheme: string, path: string): TestUri => ({
    scheme,
    authority: "",
    path,
    fsPath: path,
    query: "",
    fragment: "",
    with: () => { throw new Error("Unexpected mutation of a URI in the multi-document fixture."); },
    toString: () => value,
    toJSON: () => ({ scheme, authority: "", path, query: "", fragment: "" })
  });
  const fileUri = (filePath: string): TestUri => {
    const normalized = filePath.startsWith("/") ? filePath : `/${filePath}`;
    return fixtureUri(`file://${normalized}`, "file", normalized);
  };

  class Position {
    constructor(public readonly line: number, public readonly character: number) {}
  }
  class Range {
    constructor(public readonly start: Position, public readonly end: Position) {}
  }
  class CompletionItem {
    constructor(public readonly label: string, public readonly kind: number) {}
  }
  class Location {
    constructor(public readonly uri: TestUri, public readonly range: Range) {}
  }
  class WorkspaceEdit {
    readonly replacements: TestReplacement[] = [];
    constructor() {
      mocks.workspaceEdits.set(this, this.replacements);
    }
    replace(uri: TestUri, range: vscode.Range, newText: string): void {
      this.replacements.push({ uri, range, newText });
    }
  }
  class FileSystemError extends Error {
    constructor(message: string, public readonly code?: string) {
      super(message);
    }
  }

  return {
    Disposable: { from: (...items: Array<{ dispose(): void }>) => ({
      dispose: () => items.forEach(item => item.dispose())
    }) },
    commands: { registerCommand: mocks.registerCommand, executeCommand: vi.fn() },
    window: {
      get activeTextEditor() { return mocks.activeEditor; },
      showErrorMessage: mocks.showErrorMessage,
      showInformationMessage: mocks.showInformationMessage,
      showWarningMessage: mocks.showWarningMessage,
      withProgress: async (_options: unknown, run: (progress: unknown, token: { isCancellationRequested: boolean }) => Promise<unknown>) =>
        run(undefined, { isCancellationRequested: false }),
      showQuickPick: mocks.showQuickPick,
      createQuickPick: mocks.createQuickPick,
      onDidChangeActiveTextEditor: () => disposable(),
      onDidChangeTextEditorSelection: () => disposable()
    },
    workspace: {
      applyEdit: mocks.applyEdit,
      get textDocuments() {
        return mocks.textDocuments;
      },
      fs: {
        isWritableFileSystem: () => true,
        writeFile: mocks.writeFile,
        readFile: vi.fn(async (uri: TestUri) => {
          const bytes = mocks.files.get(uri.fsPath);
          if (!bytes) throw new FileSystemError(`missing ${uri.fsPath}`, "FileNotFound");
          return bytes;
        })
      },
      findFiles: mocks.findFiles,
      onDidOpenTextDocument: vi.fn((listener: (document: TestDocument) => void) => {
        mocks.openListeners.push(listener);
        return disposable();
      }),
      onDidChangeTextDocument: vi.fn((listener: (event: { document: TestDocument; contentChanges?: readonly unknown[] }) => void) => {
        mocks.changeListeners.push(listener);
        return disposable();
      }),
      onDidSaveTextDocument: vi.fn((listener: (document: TestDocument) => void) => {
        mocks.saveListeners.push(listener);
        return disposable();
      }),
      onDidCloseTextDocument: vi.fn((listener: (document: TestDocument) => void) => {
        mocks.closeListeners.push(listener);
        return disposable();
      }),
      createFileSystemWatcher: vi.fn(() => ({
        dispose: mocks.watcherDispose,
        onDidChange: (listener: (uri: TestUri) => void) => {
          mocks.watcherChangeListeners.push(listener);
          return disposable();
        },
        onDidCreate: (listener: (uri: TestUri) => void) => {
          mocks.watcherCreateListeners.push(listener);
          return disposable();
        },
        onDidDelete: (listener: (uri: TestUri) => void) => {
          mocks.watcherDeleteListeners.push(listener);
          return disposable();
        }
      }))
    },
    Uri: {
      file: fileUri,
      parse: (value: string) => {
        if (!value.startsWith("file://")) {
          return fixtureUri(value, value.split(":", 1)[0] ?? "", "");
        }
        return fileUri(value.slice("file://".length));
      }
    },
    Position,
    Range,
    CompletionItem,
    MarkdownString: class { constructor(readonly value: string) {} },
    Hover: class { constructor(readonly contents: { value: string }, readonly range: Range) {} },
    CompletionItemKind: { Property: 1, Function: 2, Value: 3 },
    env: { language: "en", clipboard: { writeText: mocks.clipboard } },
    ProgressLocation: { Notification: 15 },
    Location,
    WorkspaceEdit,
    FileSystemError
  };
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}, { virtual: true });

vi.mock("../../src/vscode/vscodeWebviewSession", () => ({
  publishVscodeMultiDocumentGraphPublication: (documentUri: string, publication: unknown) => {
    mocks.publications.push({ documentUri, publication });
  }
}));

import * as vscode from "vscode";
import { sourcePositionTestDocument } from "./sourcePositionTestDocument";
import issue1490 from "../../test/fixtures/issue-1490/matrix.json";
import { authored1490Files, authored1490Ranges } from "../../test/issue1490AuthoredReplay";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeDslLintDiagnostics, compileDslDocument, createDslSemanticOccurrenceIndex, createModuleRuntimeContext, queryDslCompletion, queryDslReferencePickTarget, sourceOwnerForRuntimeElementId } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  buildMultiDocumentSemanticOccurrenceIndex,
  projectMultiDocumentModuleSemanticDocumentView,
  type MultiDocumentImportGraph,
  moduleDeclarationContributor
} from "@nuinuicad/nui-language/workspace";
import { queryDslSignatureHelp } from "@nuinuicad/nui-language";
import { diagnosticTextFor } from "./diagnosticLocalization";
import * as languageAnalysisSession from "./languageAnalysisSession";
import { createLanguageAnalysisSession } from "./languageAnalysisSession";
import { createPreparedNuiHoverProvider } from "./hoverProvider";
import { createOpenDocumentAnalysisRegistry } from "./openDocumentAnalysisRegistry";
import { CanvasImageResources } from "./canvasImageResources";
import { canvasImageSourceUrl } from "../../src/vscode/canvasImageResources";
import {
  activeVscodeMultiDocumentHost,
  canonicalVscodeDocumentId,
  observeVscodeMultiDocumentGraphPhases,
  VscodeMultiDocumentHost,
  type VscodeMultiDocumentHostOptions,
  type VscodeMultiDocumentSemanticRootCompiler
} from "./multiDocumentHost";
import { geometryConstConversionCommands, registerVscodeGeometryConstConversionFeature } from "./geometryConstConversionCommandFeature";
import { createVscodeModuleMultiDocumentHost } from "./moduleMultiDocumentHost";
import { registerVscodeShowEvaluationResultFeature, VSCODE_SHOW_EVALUATION_RESULT } from "./showEvaluationResultCommandFeature";
import { referencePickCandidates } from "../../src/model/referencePickCandidates";
import { successfulFormalFrameMatchesAuthoring } from "../../src/geometry/extractFailureIsolation";
import { prepareRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import { proveGeometryConstConversion } from "../../src/geometry/geometryConstConversionProof";
import { verifyGeometryConstConversionSemantics } from "@nuinuicad/nui-language";
import { createNuiDefinitionProvider } from "./definitionProvider";
import { registerVscodeGeometryReferenceRetargetFeature } from "./geometryReferenceRetargetCommandFeature";
import { createNuiReferenceProvider } from "./referenceProvider";
import { createNuiRenameProvider } from "./renameProvider";
import { createNuiCompletionProvider, normalizedOffsetAt, normalizedPositionAt } from "./completionProvider";
import { evaluateElements } from "../../src/geometry/evaluate";
import { buildOutputPlan } from "../../src/output/outputCore";
import { RustEvaluationProcess } from "../../src/node/rustEvaluationProcess";
import { parsePdf } from "../../test/pdfArtifactInspector";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import type { VscodeMultiDocumentGraphPublication } from "../../src/vscode/multiDocumentGraphTransport";

const encoder = new TextEncoder();

const documentFor = (
  filePath: string,
  source: string | (() => string),
  options: { version?: number; dirty?: boolean } = {}
): TestDocument => {
  const readSource = typeof source === "string" ? () => source : source;
  const base = sourcePositionTestDocument(options.version ?? 1, readSource(), filePath);
  return {
    ...base,
    uri: vscode.Uri.file(filePath),
    isDirty: options.dirty ?? false,
    get lineCount() { return readSource().split("\n").length; },
    getText: (range) => {
      const text = readSource();
      return range ? text.slice(normalizedOffsetAt(text, range.start), normalizedOffsetAt(text, range.end)) : text;
    },
    offsetAt: (position) => normalizedOffsetAt(readSource(), position),
    positionAt: (offset) => normalizedPositionAt(readSource(), offset),
    lineAt(position) {
      const line = typeof position === "number" ? position : position.line;
      const lines = readSource().split("\n");
      const text = lines[line] ?? "";
      const start = new vscode.Position(line, 0);
      const end = new vscode.Position(line, text.length);
      const firstNonWhitespace = text.search(/\S/);
      return {
        lineNumber: line,
        text,
        range: new vscode.Range(start, end),
        rangeIncludingLineBreak: new vscode.Range(start, line < lines.length - 1 ? new vscode.Position(line + 1, 0) : end),
        firstNonWhitespaceCharacterIndex: firstNonWhitespace < 0 ? text.length : firstNonWhitespace,
        isEmptyOrWhitespace: firstNonWhitespace < 0
      };
    }
  };
};

const asTextDocument = (document: TestDocument): vscode.TextDocument => document;

const handledValue = <T>(result: { handled: false } | { handled: true; value: T }): T => {
  if (!result.handled) throw new Error("expected the active host to handle the request");
  return result.value;
};

const editsFor = (edit: vscode.WorkspaceEdit | undefined | null): readonly TestReplacement[] => {
  assert.isNotNull(edit);
  assert.isDefined(edit);
  const replacements = mocks.workspaceEdits.get(edit);
  assert.isDefined(replacements);
  return replacements;
};

const requiredTargetSelection = (link: vscode.LocationLink): vscode.Range => {
  assert.isDefined(link.targetSelectionRange);
  return link.targetSelectionRange;
};

const issue1609RootSourceFor = (testCase: "A" | "B" | "D" | "E" | "F") => {
  if (testCase === "A") return [
      "nui 1",
      'import "./record-settings-lib.nui" as lib',
      "const settings: lib::SeamSettings = lib::SeamSettings(width: 5, cornerAngle: 45)",
      "const seam_width: number = settings.width",
      "line Seam = segment(start: (0, 0), end: (seam_width, 0))",
      'text = label(text: "seam width = ${seam_width}", anchor: (0, 20), size: 6)'
    ].join("\n");
  if (testCase === "B") return [
      "nui 1",
      'import "./record-settings-lib.nui" as lib',
      "const seam_width: number = 5",
      "line Seam = segment(start: (0, 0), end: (seam_width, 0))",
      'text = label(text: "seam width = ${seam_width}", anchor: (0, 20), size: 6)'
    ].join("\n");
  if (testCase === "D") return [
      "nui 1",
      'import "./record-settings-lib.nui" as lib',
      "const settings: lib::SeamSettings = lib::SeamSettings(width: 5, cornerAngle: 45)",
      "const seam_width: number = settings.width",
      "line Control = segment(start: (0, 0), end: (50, 0))",
      'text = label(text: "control = 50", anchor: (0, 20), size: 6)'
    ].join("\n");
  if (testCase === "E") return [
      "nui 1",
      'import "./record-settings-lib.nui" as lib',
      "const settings: lib::SeamSettings = lib::SeamSettings(width: 5, cornerAngle: 45)",
      "line Control = segment(start: (0, 0), end: (50, 0))",
      'text = label(text: "control = 50", anchor: (0, 20), size: 6)'
    ].join("\n");
  return [
      "nui 1",
      'import "./record-settings-lib.nui" as lib',
      "const settings: lib::SeamSettings? = none",
      "line Control = segment(start: (0, 0), end: (50, 0))",
      'text = label(text: "control = 50", anchor: (0, 20), size: 6)'
    ].join("\n");
};

const issue1609LibrarySource = [
  "nui 1",
  "export record SeamSettings(width: number, cornerAngle: number)"
].join("\n");

const currentPublicationsFor = (documentUri: string) => mocks.publications.filter((entry) => {
  const publication = entry.publication as VscodeMultiDocumentGraphPublication;
  return entry.documentUri === documentUri && publication.status === "current";
});

const latestCurrentGraphFor = (documentUri: string) => {
  const entry = currentPublicationsFor(documentUri).at(-1);
  const publication = entry?.publication as VscodeMultiDocumentGraphPublication | undefined;
  return publication?.status === "current" ? publication.graph : null;
};

const latestCurrentPublicationFor = (documentUri: string) => {
  const entry = currentPublicationsFor(documentUri).at(-1);
  return entry?.publication as Extract<VscodeMultiDocumentGraphPublication, { status: "current" }> | undefined;
};

afterEach(() => {
  mocks.activeEditor = undefined;
  for (const mock of [mocks.registerCommand, mocks.showErrorMessage, mocks.showInformationMessage, mocks.showWarningMessage, mocks.showQuickPick, mocks.createQuickPick, mocks.applyEdit, mocks.writeFile]) {
    mock.mockReset();
  }
  mocks.clipboard.mockClear();
  mocks.textDocuments = [];
  mocks.files.clear();
  mocks.publications = [];
  mocks.openListeners = [];
  mocks.changeListeners = [];
  mocks.saveListeners = [];
  mocks.closeListeners = [];
  mocks.watcherChangeListeners = [];
  mocks.watcherCreateListeners = [];
  mocks.watcherDeleteListeners = [];
  mocks.watcherDispose.mockClear();
  mocks.findFiles.mockReset();
  vi.mocked(buildMultiDocumentSemanticOccurrenceIndex).mockReset();
});

describe("#2044 missing Definition refusal authority", () => {
  it.each(["direct", "transitive", "mixed"] as const)(
    "attributes %s saved failure to the exact current root without passive reads",
    async kind => {
      const folder = "/workspace/issue-2044-proof";
      const importPath = kind === "transitive" ? "./parent.nui" : "./missing.nui";
      const root = documentFor(folder + "/root.nui", [
        "nui 1", `import "${importPath}" as Lib`,
        ...(kind === "mixed" ? ['import "./broken.nui" as Broken'] : []),
        "point A = coordinate(x: 0, y: 0)"
      ].join("\n"));
      const host = createVscodeModuleMultiDocumentHost();
      const reads = vi.mocked(vscode.workspace.fs.readFile);
      mocks.files.set(folder + "/parent.nui", new TextEncoder().encode(
        'nui 1\nimport "./missing.nui" as Nested\nexport module Parent() {\n  point P = coordinate(x: 0, y: 0)\n}'
      ));
      mocks.files.set(folder + "/broken.nui", new TextEncoder().encode("nui 1\npoint broken ="));
      mocks.textDocuments = [root];
      host.start();
      try {
        const graph = await vi.waitFor(() => {
          const current = latestCurrentGraphFor(root.uri.toString());
          expect(current?.valid).toBe(false);
          return current!;
        });
        expect(graph.edges.map(edge => edge.failureReason)).toContain("missing");
        if (kind === "mixed") expect(graph.edges.some(edge => edge.failureReason === "invalid-source")).toBe(true);
        if (kind === "transitive") expect(graph.edges.some(edge => edge.failureReason === "invalid-dependency")).toBe(true);
        const display = {
          hostDocumentUri: root.uri.toString(), graphRevision: graph.revision,
          sourceRevision: graph.rootSource.sourceRevision
        };
        const before = reads.mock.calls.length;
        expect(host.hasCanvasMissingDefinition(asTextDocument(root), display)).toBe(kind !== "mixed");
        expect(host.hasCanvasMissingDefinition(asTextDocument(root), { ...display, graphRevision: -1 })).toBe(false);
        expect(host.hasCanvasMissingDefinition(asTextDocument(root), { ...display, sourceRevision: -1 })).toBe(false);
        expect(host.hasCanvasMissingDefinition(asTextDocument(root), { ...display, hostDocumentUri: "file:///foreign.nui" })).toBe(false);
        expect(host.hasCanvasMissingDefinition(asTextDocument({ ...root }), display)).toBe(false);
        expect(reads).toHaveBeenCalledTimes(before);
        const proof = host.captureCanvasMissingDefinition(asTextDocument(root), display);
        if (kind === "mixed") {
          expect(proof).toBeNull();
          return;
        }
        const missingPath = folder + "/missing.nui";
        expect(proof?.isCurrent()).toBe(true);
        await expect(proof?.confirmMissing()).resolves.toBe(true);
        expect(reads.mock.calls.slice(before).map(([uri]) => uri.fsPath)).toEqual([missingPath]);
        mocks.files.set(missingPath, new TextEncoder().encode("nui 1"));
        await expect(proof?.confirmMissing()).resolves.toBe(false); // no watcher required
      } finally {
        host.dispose();
      }
    }
  );
});

describe("#1891 local References in a document using an external Module", () => {
  const rootPath = "/workspace/issue-1891/main.nui";
  const libraryPath = "/workspace/issue-1891/library.nui";
  const librarySource = [
    "nui 1",
    "",
    "export module Marker(base: point) {",
    "  point Tip = offset(from: base, dx: 10, dy: 0)",
    "  export { Tip: Tip }",
    "}"
  ].join("\n");
  const header = ["nui 1", 'import "./library.nui" as lib', ""];
  const a = "point A = coordinate(x: 0, y: 0)";
  const d = "point D = coordinate(x: 20, y: 0)";
  const instance = (argument: "A" | "D") => `instance B = lib::Marker(base: ${argument})`;
  const c = "point C = offset(from: A, dx: 0, dy: 10)";
  const r1 = [...header, a, instance("A"), c].join("\n");
  const r2 = [...header, a, d, instance("D"), c].join("\n");
  const nested = [
    ...header,
    "namespace face {",
    "  namespace seam {",
    "    point ear_notch = coordinate(x: 0, y: 0)",
    "    namespace notch {",
    "      instance B = lib::Marker(base: ear_notch)",
    "    }",
    "  }",
    "}",
    "point C = offset(from: face::seam::ear_notch, dx: 0, dy: 10)",
    "namespace other {",
    "  point ear_notch = coordinate(x: 20, y: 0)",
    "  point D = offset(from: ear_notch, dx: 0, dy: 10)",
    "}"
  ].join("\n");

  // Hand-written zero-based VS Code ranges, not derived from compiler occurrences.
  type Leaf = readonly [line: number, start: number, end: number];
  const aDeclaration = [3, 6, 7] as const;
  const aUsages = [[4, 31, 32], [5, 23, 24]] as const;

  async function withRoot(source: string, run: (fixture: {
    root: TestDocument;
    host: VscodeMultiDocumentHost;
    currentGraph: (valid?: boolean, afterRevision?: number) => Promise<NonNullable<ReturnType<typeof latestCurrentGraphFor>>>;
    expectReferences: (origins: readonly Leaf[], declaration: Leaf | undefined, usages: readonly Leaf[]) => Promise<void>;
    changeRoot: (source: string) => void;
  }) => Promise<void>, roles?: true) {
    let currentRootSource = source;
    const root = documentFor(rootPath, () => currentRootSource);
    const libraryUri = `file://${libraryPath}`;
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    mocks.files.set(rootPath, encoder.encode(source));
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost(undefined, roles);
    const singleDocument = vi.fn(() => createLanguageAnalysisSession(root.getText(), { stagedRootScalarReferenceRoles: roles }));
    const provider = createNuiReferenceProvider(singleDocument);
    const currentGraph = async (valid = true, afterRevision = -1) => {
      return await vi.waitFor(() => {
        const state = host.diagnosticsStateFor(asTextDocument(root));
        if (state.status !== "current" || state.owner !== "multi-document") {
          throw new Error("Expected current graph diagnostics from the active Module host");
        }
        expect(state.documentVersion).toBe(root.version);
        const { diagnostics, compiled } = state.snapshot;
        const publication = latestCurrentPublicationFor(root.uri.toString());
        if (!publication) throw new Error("Expected a published current graph");
        expect(publication.documentVersion).toBe(root.version);
        const { graph } = publication;
        expect(state.snapshot.graph.rootSource.sourceRevision).toBe(graph.rootSource.sourceRevision);
        expect(state.snapshot.graph.valid).toBe(valid);
        expect(graph.revision).toBeGreaterThan(afterRevision);
        expect(graph.rootSource).toMatchObject({
          kind: "root-current", documentId: root.uri.toString(), normalizedSource: root.getText()
        });
        expect(graph.valid).toBe(valid);
        if (valid) {
          expect(compiled).toBeDefined();
          expect(diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
          expect(graph.dependencyFingerprints.map(dependency => dependency.documentId)).toContain(libraryUri);
        } else {
          expect(diagnostics.map(diagnostic => diagnostic.code)).toContain("import-missing");
        }
        return graph;
      });
    };
    const expectReferences = async (
      origins: readonly Leaf[],
      declaration: Leaf | undefined,
      usages: readonly Leaf[]
    ) => {
      for (const [line, start] of origins) {
        for (const includeDeclaration of [true, false]) {
          const positions = includeDeclaration && declaration ? [declaration, ...usages] : usages;
          const locations = await provider.provideReferences(
            asTextDocument(root), new vscode.Position(line, start), { includeDeclaration }, undefined as never
          );
          expect(locations?.map(location => [
            location.uri.toString(), location.range.start.line, location.range.start.character,
            location.range.end.line, location.range.end.character
          ]), `origin ${line}:${start}, includeDeclaration=${includeDeclaration}`).toEqual(
            positions.map(([row, from, to]) => [root.uri.toString(), row, from, row, to])
          );
        }
      }
      expect(singleDocument).not.toHaveBeenCalled();
    };
    host.start();
    try {
      await run({
        get root() { return root; },
        host,
        currentGraph,
        expectReferences,
        changeRoot(next) {
          // A native edit keeps the same open TextDocument object.
          currentRootSource = next;
          root.version += 1;
          root.isDirty = true;
          expect(mocks.changeListeners).toHaveLength(1);
          mocks.changeListeners[0]!({ document: root });
        }
      });
    } finally {
      host.dispose();
    }
  }

  it("#1916 preserves Replace refusal without changing a caller or its live saved Module", async () => {
    const roles = true;
    const member = ".";
    const source = [
      ...header, a, "point B = coordinate(x: 20, y: 0)",
      "instance M = lib::Marker(base: A)",
      c, `point Foreign = offset(from: M${member}Tip, dx: 5, dy: 0)`
    ].join("\n");

    await withRoot(source, async ({ root, host, currentGraph }) => {
      const document = asTextDocument(root);
      expect(activeVscodeMultiDocumentHost()).toBe(host);
      const libraryUri = vscode.Uri.file(libraryPath);
      const positions = [new vscode.Position(6, 23), new vscode.Position(5, 31), new vscode.Position(7, 29 + ("M" + member).length)];
      const savedLibrary = () => vscode.workspace.fs.readFile(libraryUri);
      const sourceIdentities = async () => {
        const definitions = await Promise.all(positions.map(position => host.provideDefinition(document, position)));
        return definitions.map(result => handledValue(result)?.map(link => [
          link.targetUri.toString(), requiredTargetSelection(link).start.line, requiredTargetSelection(link).start.character,
          requiredTargetSelection(link).end.line, requiredTargetSelection(link).end.character
        ]));
      };
      // Hand-written declaration identities: caller A and the saved library's Tip.
      const expectedIdentities = [
        [[root.uri.toString(), 3, 6, 3, 7]],
        [[root.uri.toString(), 3, 6, 3, 7]],
        [[libraryUri.toString(), 4, 11, 4, 14]]
      ];
      const libraryIdentity = async () => {
        const graph = await currentGraph();
        return {
          generation: graph.revision,
          node: graph.nodes.find(node => node.documentId === libraryUri.toString()),
          fingerprint: graph.dependencyFingerprints.find(item => item.documentId === libraryUri.toString())
        };
      };
      const before = await libraryIdentity();
      expect(before.node).toBeDefined();
      expect(before.fingerprint?.savedSourceFingerprint).toBeTruthy();
      expect(await savedLibrary()).toEqual(encoder.encode(librarySource));
      expect(await sourceIdentities()).toEqual(expectedIdentities);

      // Match extension.ts: the active workspace host owns imported definitions and
      // diagnostics; Replace still uses the document's ordinary analysis session.
      // Do not inject a graph-backed edit authority that production does not use.
      const edit = vi.fn();
      const editor = { document, selection: { active: positions[0] }, edit };
      mocks.activeEditor = editor as unknown as vscode.TextEditor;
      const session = createLanguageAnalysisSession(document.getText(), { stagedRootScalarReferenceRoles: roles });
      const sessionFor = vi.fn(() => session);
      mocks.registerCommand.mockImplementation(() => disposable());
      const feature = registerVscodeGeometryReferenceRetargetFeature({ languageAnalysisSessionFor: sessionFor });

      try {
        expect(mocks.registerCommand).toHaveBeenCalledWith("nuinuiCAD.replaceGeometryReferences", expect.any(Function));
        const command = mocks.registerCommand.mock.calls.find(([id]) => id === "nuinuiCAD.replaceGeometryReferences")?.[1];
        if (typeof command !== "function") throw new Error("Replace was not registered");
        sessionFor.mockClear();
        for (const position of positions) {
          editor.selection.active = position;
          mocks.showErrorMessage.mockClear();
          await command();
          expect(mocks.showErrorMessage).toHaveBeenCalledTimes(1);
          // Base uses the caret rejection; the candidate explains unavailable semantics.
          expect(mocks.showErrorMessage.mock.calls[0]?.[0]).toMatch(
            /^nuinuiCAD: (Place the Source caret on an exact geometry reference to replace it\.|Current Source semantics are unavailable\. Fix the current Source diagnostics and try again\.)$/
          );
          expect(mocks.showQuickPick).not.toHaveBeenCalled();
          expect(edit).not.toHaveBeenCalled();
          expect(mocks.applyEdit).not.toHaveBeenCalled();
          expect(mocks.writeFile).not.toHaveBeenCalled();
          expect(document.getText()).toBe(source);
          expect(document.version).toBe(1);
          expect(await vscode.workspace.fs.readFile(document.uri)).toEqual(encoder.encode(source));
          expect(await savedLibrary()).toEqual(encoder.encode(librarySource));
          expect(await libraryIdentity()).toEqual(before);
          expect(await sourceIdentities()).toEqual(expectedIdentities);
        }
        expect(sessionFor).toHaveBeenCalledWith(document);
      } finally {
        feature.dispose();
      }
    }, roles);
  });

  it("finds local A at both ordinary and imported-instance usages, including on the settled graph", async () => {
    await withRoot(r1, async ({ currentGraph, expectReferences }) => {
      const before = await currentGraph();
      const origins = [aDeclaration, ...aUsages];
      await expectReferences(origins, aDeclaration, aUsages);
      const settled = await currentGraph();
      expect(settled.revision).toBe(before.revision);
      expect(settled.rootSource.sourceRevision).toBe(before.rootSource.sourceRevision);
      await expectReferences(origins, aDeclaration, aUsages);
    });
  });

  it("distinguishes the ordinary A usage from the imported instance's D argument", async () => {
    await withRoot(r2, async ({ currentGraph, expectReferences }) => {
      await currentGraph();
      const useA = [6, 23, 24] as const;
      const declarationD = [4, 6, 7] as const;
      const useD = [5, 31, 32] as const;
      await expectReferences([aDeclaration, useA], aDeclaration, [useA]);
      await expectReferences([declarationD, useD], declarationD, [useD]);
    });
  });

  it("matches nested and qualified leaf ranges without conflating same-name points", async () => {
    await withRoot(nested, async ({ currentGraph, expectReferences }) => {
      await currentGraph();
      const local = [5, 10, 19] as const;
      const usages = [[7, 37, 46], [11, 35, 44]] as const;
      const other = [13, 8, 17] as const;
      const otherUse = [14, 25, 34] as const;
      await expectReferences([local, ...usages], local, usages);
      await expectReferences([other, otherUse], other, [otherUse]);
    });
  });

  it("returns the additional exact location from the current dirty root", async () => {
    await withRoot(r1, async fixture => {
      const before = await fixture.currentGraph();
      await fixture.expectReferences([aDeclaration], aDeclaration, aUsages);
      fixture.changeRoot(`${r1}\npoint E = offset(from: A, dx: 5, dy: 5)`);
      const edited = await fixture.currentGraph(true, before.revision);
      expect(edited.rootSource.sourceRevision).not.toBe(before.rootSource.sourceRevision);
      expect(edited.dependencyFingerprints).toEqual(before.dependencyFingerprints);
      expect(fixture.root.version).toBe(2);
      expect(fixture.root.isDirty).toBe(true);
      const added = [6, 23, 24] as const;
      await fixture.expectReferences([aDeclaration, added], aDeclaration, [...aUsages, added]);
    });
  });

  it("keeps ordinary local references in an import-only root", async () => {
    await withRoot([...header, a, c].join("\n"), async ({ currentGraph, expectReferences }) => {
      await currentGraph();
      const usage = [4, 23, 24] as const;
      await expectReferences([aDeclaration, usage], aDeclaration, [usage]);
    });
  });

  it("fails closed after deleting the saved library and recovers when the graph is restored", async () => {
    await withRoot(r1, async ({ currentGraph, expectReferences }) => {
      const before = await currentGraph();
      const uri = vscode.Uri.file(libraryPath);
      await expectReferences([aDeclaration], aDeclaration, aUsages);

      mocks.files.delete(libraryPath);
      expect(mocks.watcherDeleteListeners).toHaveLength(1);
      mocks.watcherDeleteListeners[0]!(uri);
      const missing = await currentGraph(false, before.revision);
      await expectReferences([aDeclaration], undefined, []);

      mocks.files.set(libraryPath, encoder.encode(librarySource));
      expect(mocks.watcherCreateListeners).toHaveLength(1);
      mocks.watcherCreateListeners[0]!(uri);
      const restored = await currentGraph(true, missing.revision);
      expect(restored.dependencyFingerprints).toEqual(before.dependencyFingerprints);
      await expectReferences([aDeclaration], aDeclaration, aUsages);
    });
  });
});

describe("VS Code completion with the active Module host", () => {
  it("keeps Statement identity and provider results through importer close, library open, and importer reopen", async () => {
    const roles = true;
    const member = ".";
    const mainPath = "/workspace/issue-1900/main.nui";
    const libraryPath = "/workspace/issue-1900/library.nui";
    const librarySource = [
      "nui 1",
      "",
      "export module Marker(base: point) {",
      "  point Tip = offset(from: base, dx: 10, dy: 0)",
      "  export { Tip: Tip }",
      "}"
    ].join("\n");
    const mainSource = [
      "nui 1",
      'import "./library.nui" as lib',
      "",
      "point A = coordinate(x: 0, y: 0)",
      "instance B = lib::Marker(base: A)",
      `point C = offset(from: B${member}Tip, dx: 0, dy: 10)`
    ].join("\n");
    const library = documentFor(libraryPath, librarySource);
    const main = documentFor(mainPath, mainSource);
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    mocks.files.set(mainPath, encoder.encode(mainSource));
    mocks.findFiles.mockResolvedValue([
      vscode.Uri.file(libraryPath),
      vscode.Uri.file(mainPath)
    ]);
    mocks.textDocuments = [main];
    const host = createVscodeModuleMultiDocumentHost(undefined, roles);
    const currentGraphFor = (document: TestDocument) => (
      host as unknown as {
        rootByDocumentId: Map<string, { graph: MultiDocumentImportGraph<unknown> | null }>;
      }
    ).rootByDocumentId.get(String(canonicalVscodeDocumentId(document.uri)))?.graph ?? null;
    const authoredIdsFor = (graph: MultiDocumentImportGraph<unknown>, documentPath: string) => {
      const artifact = graph.nodes.get(canonicalVscodeDocumentId(vscode.Uri.file(documentPath)))!.artifact;
      return artifact.authoredStatementIds ?? artifact.statementIdByStatementIndex;
    };
    const identityForName = (graph: MultiDocumentImportGraph<unknown>, documentPath: string, name: string) => {
      const artifact = graph.nodes.get(canonicalVscodeDocumentId(vscode.Uri.file(documentPath)))!.artifact;
      const index = artifact.parsed.statements.findIndex((statement) => statement.name === name);
      return (artifact.authoredStatementIds ?? artifact.statementIdByStatementIndex).get(index);
    };

    host.start();
    try {
      await vi.waitFor(() => expect(currentGraphFor(main)?.valid).toBe(true));
      const originalMainGraph = currentGraphFor(main)!;
      const originalSavedArtifact = originalMainGraph.nodes.get(canonicalVscodeDocumentId(library.uri))!.artifact;

      mocks.textDocuments = [];
      for (const listener of mocks.closeListeners) listener(main);
      expect(mocks.publications.at(-1)?.publication).toMatchObject({ status: "unavailable", graph: null });
      expect(currentGraphFor(main)).toBeNull();

      mocks.textDocuments = [library];
      for (const listener of mocks.openListeners) listener(library);
      await vi.waitFor(() => expect(currentGraphFor(library)?.valid).toBe(true));
      const libraryGraph = currentGraphFor(library)!;
      expect(libraryGraph.nodes.get(canonicalVscodeDocumentId(library.uri))!.artifact).not.toBe(originalSavedArtifact);

      const reopenedMain = documentFor(mainPath, mainSource, { version: 2 });
      mocks.textDocuments = [library, reopenedMain];
      for (const listener of mocks.openListeners) listener(reopenedMain);
      await vi.waitFor(() => expect(currentGraphFor(reopenedMain)?.valid).toBe(true));
      const reopenedGraph = currentGraphFor(reopenedMain)!;
      const reopenedLibraryNode = reopenedGraph.nodes.get(canonicalVscodeDocumentId(library.uri))!;

      expect.soft(reopenedGraph.valid).toBe(true);
      expect.soft(reopenedLibraryNode.valid).toBe(true);
      expect.soft(reopenedLibraryNode.artifact).toBe(originalSavedArtifact);
      expect.soft([...authoredIdsFor(reopenedGraph, libraryPath)]).toEqual([...authoredIdsFor(libraryGraph, libraryPath)]);
      expect.soft(identityForName(reopenedGraph, libraryPath, "Marker")).toBe(identityForName(libraryGraph, libraryPath, "Marker"));
      expect.soft(identityForName(reopenedGraph, libraryPath, "Tip")).toBe(identityForName(libraryGraph, libraryPath, "Tip"));

      const callOffset = mainSource.lastIndexOf("Marker") + 2;
      const callPosition = normalizedPositionAt(mainSource, callOffset);
      const definition = handledValue(await host.provideDefinition(asTextDocument(reopenedMain), callPosition));
      expect.soft(definition?.[0]?.targetUri.fsPath).toBe(libraryPath);

      const declarationPosition = new vscode.Position(2, librarySource.split("\n")[2]!.indexOf("Marker") + 2);
      const referencesWithDeclaration = handledValue(await host.provideReferences(
        asTextDocument(library), declarationPosition, true
      ));
      const referencesWithoutDeclaration = handledValue(await host.provideReferences(
        asTextDocument(library), declarationPosition, false
      ));
      const callReferencesWithDeclaration = handledValue(await host.provideReferences(
        asTextDocument(reopenedMain), callPosition, true
      ));
      const callReferencesWithoutDeclaration = handledValue(await host.provideReferences(
        asTextDocument(reopenedMain), callPosition, false
      ));
      expect.soft(referencesWithDeclaration.map(({ uri }) => uri.fsPath).sort()).toEqual([libraryPath, mainPath]);
      expect.soft(referencesWithoutDeclaration.map(({ uri }) => uri.fsPath)).toEqual([mainPath]);
      expect.soft(callReferencesWithDeclaration.map(({ uri }) => uri.fsPath).sort()).toEqual([libraryPath, mainPath]);
      expect.soft(callReferencesWithoutDeclaration.map(({ uri }) => uri.fsPath)).toEqual([mainPath]);

      const rename = handledValue(await host.provideRenameEdits(
        asTextDocument(library), declarationPosition, "MarkerNew"
      )) as unknown as { replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }> };
      const callRename = handledValue(await host.provideRenameEdits(
        asTextDocument(reopenedMain), callPosition, "MarkerNew"
      )) as unknown as { replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }> };
      const sourceByPath = new Map([[libraryPath, librarySource], [mainPath, mainSource]]);
      const footprint = (plan: typeof rename) => plan.replacements.map(({ uri, range, newText }) => {
          const source = sourceByPath.get(uri.fsPath)!;
          const start = uri.fsPath === libraryPath ? library.offsetAt(range.start) : reopenedMain.offsetAt(range.start);
          const end = uri.fsPath === libraryPath ? library.offsetAt(range.end) : reopenedMain.offsetAt(range.end);
          return { path: uri.fsPath, oldText: source.slice(start, end), newText };
        });
      const renameFootprint = footprint(rename);
      expect.soft(renameFootprint).toEqual([
        { path: libraryPath, oldText: "Marker", newText: "MarkerNew" },
        { path: mainPath, oldText: "Marker", newText: "MarkerNew" }
      ]);
      expect.soft(footprint(callRename)).toEqual(renameFootprint);
    } finally {
      host.dispose();
    }
  });

  it("shares Host identity authority when a dependency resolves before its overlapping root publishes", async () => {
    const libraryPath = "/workspace/issue-1900-overlap/library.nui";
    const basePath = "/workspace/issue-1900-overlap/base.nui";
    const mainPath = "/workspace/issue-1900-overlap/main.nui";
    const baseSource = "nui 1\n";
    const librarySource = [
      "nui 1",
      'import "./base.nui" as base',
      "export module Marker() {",
      "}"
    ].join("\n");
    const mainSource = [
      "nui 1",
      'import "./library.nui" as lib',
      "instance B = lib::Marker()"
    ].join("\n");
    const library = documentFor(libraryPath, librarySource);
    const main = documentFor(mainPath, mainSource);
    mocks.files.set(basePath, encoder.encode(baseSource));
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    mocks.files.set(mainPath, encoder.encode(mainSource));
    mocks.textDocuments = [library];

    let signalBaseRead!: () => void;
    const baseReadStarted = new Promise<void>((resolve) => { signalBaseRead = resolve; });
    let releaseBaseRead!: () => void;
    const baseReadGate = new Promise<void>((resolve) => { releaseBaseRead = resolve; });
    let gateFirstRead = true;
    const originalReadFile = vi.mocked(vscode.workspace.fs.readFile).getMockImplementation();
    vi.mocked(vscode.workspace.fs.readFile).mockImplementation(async (uri) => {
      const testUri = uri;
      if (testUri.fsPath === basePath && gateFirstRead) {
        gateFirstRead = false;
        signalBaseRead();
        await baseReadGate;
      }
      if (!originalReadFile) throw new Error("expected the VS Code file mock implementation");
      return originalReadFile(uri);
    });

    const host = createVscodeModuleMultiDocumentHost();
    const currentGraphFor = (document: TestDocument) => (
      host as unknown as {
        rootByDocumentId: Map<string, { graph: MultiDocumentImportGraph<unknown> | null }>;
      }
    ).rootByDocumentId.get(String(canonicalVscodeDocumentId(document.uri)))?.graph ?? null;
    const authoredIdsFor = (graph: MultiDocumentImportGraph<unknown>, documentPath: string) => {
      const documentId = canonicalVscodeDocumentId(vscode.Uri.file(documentPath));
      const artifact = graph.nodes.get(documentId)!.artifact;
      return artifact.authoredStatementIds ?? artifact.statementIdByStatementIndex;
    };

    host.start();
    try {
      await baseReadStarted;
      expect(currentGraphFor(library)).toBeNull();

      mocks.textDocuments = [library, main];
      for (const listener of mocks.openListeners) listener(main);
      await vi.waitFor(() => expect(currentGraphFor(main)?.valid).toBe(true));
      expect(currentGraphFor(library)).toBeNull();

      releaseBaseRead();
      await vi.waitFor(() => expect(currentGraphFor(library)?.valid).toBe(true));
      const libraryGraph = currentGraphFor(library)!;
      const mainGraph = currentGraphFor(main)!;
      expect.soft(libraryGraph.valid).toBe(true);
      expect.soft(mainGraph.valid).toBe(true);
      expect.soft([...authoredIdsFor(mainGraph, libraryPath)]).toEqual([...authoredIdsFor(libraryGraph, libraryPath)]);
    } finally {
      releaseBaseRead();
      host.dispose();
      if (originalReadFile) vi.mocked(vscode.workspace.fs.readFile).mockImplementation(originalReadFile);
    }
  });

  it("releases stale root authority and bounds retained identity to the active source", async () => {
    const mainPath = "/workspace/issue-1900-retention/main.nui";
    const libraryPath = "/workspace/issue-1900-retention/library.nui";
    const oldSource = ["nui 1", 'import "./library.nui" as lib'].join("\n");
    const activeSource = ["nui 1", "point A = coordinate(x: 0, y: 0)"].join("\n");
    const librarySource = "nui 1\nexport module Marker() {\n}";
    mocks.files.set(libraryPath, encoder.encode(librarySource));

    let signalDependencyRead!: () => void;
    const dependencyReadStarted = new Promise<void>((resolve) => { signalDependencyRead = resolve; });
    let releaseDependencyRead!: () => void;
    const dependencyReadGate = new Promise<void>((resolve) => { releaseDependencyRead = resolve; });
    let gateFirstRead = true;
    const originalReadFile = vi.mocked(vscode.workspace.fs.readFile).getMockImplementation();
    vi.mocked(vscode.workspace.fs.readFile).mockImplementation(async (uri) => {
      const testUri = uri;
      if (testUri.fsPath === libraryPath && gateFirstRead) {
        gateFirstRead = false;
        signalDependencyRead();
        await dependencyReadGate;
      }
      if (!originalReadFile) throw new Error("expected the VS Code file mock implementation");
      return originalReadFile(uri);
    });

    const oldDocument = documentFor(mainPath, oldSource);
    mocks.textDocuments = [oldDocument];
    const host = createVscodeModuleMultiDocumentHost();
    const internals = host as unknown as {
      rootByDocumentId: Map<string, { graph: MultiDocumentImportGraph<unknown> | null }>;
      discoveryCache: {
        authoredStatementIdsForExactSource(documentId: string, source: string): ReadonlyMap<number, string> | undefined;
      };
    };
    const documentId = String(canonicalVscodeDocumentId(oldDocument.uri));

    host.start();
    try {
      await dependencyReadStarted;
      expect(internals.discoveryCache.authoredStatementIdsForExactSource(documentId, oldSource)).toBeDefined();

      const activeDocument = documentFor(mainPath, activeSource, { version: 2 });
      mocks.textDocuments = [activeDocument];
      for (const listener of mocks.changeListeners) listener({ document: activeDocument });
      await vi.waitFor(() => expect(internals.rootByDocumentId.get(documentId)?.graph?.rootSource.normalizedSource).toBe(activeSource));
      expect(internals.discoveryCache.authoredStatementIdsForExactSource(documentId, oldSource)).toBeDefined();
      expect(internals.discoveryCache.authoredStatementIdsForExactSource(documentId, activeSource)).toBeDefined();

      releaseDependencyRead();
      await vi.waitFor(() => expect(
        internals.discoveryCache.authoredStatementIdsForExactSource(documentId, oldSource)
      ).toBeUndefined());
      expect(internals.discoveryCache.authoredStatementIdsForExactSource(documentId, activeSource)).toBeDefined();
    } finally {
      releaseDependencyRead();
      host.dispose();
      if (originalReadFile) vi.mocked(vscode.workspace.fs.readFile).mockImplementation(originalReadFile);
    }
  });

  it("releases root-only identity when its root retires and replaces dirty-source history", async () => {
    const rootPath = "/workspace/issue-1900-root-retention.nui";
    const firstSource = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const secondSource = `${firstSource}\npoint B = coordinate(x: 10, y: 0)`;
    let root = documentFor(rootPath, firstSource);
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    const internals = host as unknown as {
      discoveryCache: {
        authoredStatementIdsForExactSource(documentId: string, source: string): ReadonlyMap<number, string> | undefined;
      };
    };
    const documentId = String(canonicalVscodeDocumentId(root.uri));

    host.start();
    try {
      await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true));
      expect(internals.discoveryCache.authoredStatementIdsForExactSource(documentId, firstSource)).toBeDefined();

      root = documentFor(rootPath, secondSource, { version: 2 });
      mocks.textDocuments = [root];
      for (const listener of mocks.changeListeners) listener({ document: root });
      await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.rootSource.normalizedSource).toBe(secondSource));
      expect(internals.discoveryCache.authoredStatementIdsForExactSource(documentId, firstSource)).toBeUndefined();
      expect(internals.discoveryCache.authoredStatementIdsForExactSource(documentId, secondSource)).toBeDefined();

      mocks.textDocuments = [];
      for (const listener of mocks.closeListeners) listener(root);
      expect(internals.discoveryCache.authoredStatementIdsForExactSource(documentId, secondSource)).toBeUndefined();

      const reopened = documentFor(rootPath, secondSource, { version: 3 });
      mocks.textDocuments = [reopened];
      for (const listener of mocks.openListeners) listener(reopened);
      await vi.waitFor(() => expect((host as unknown as {
        rootByDocumentId: Map<string, { buildRequest: unknown }>;
      }).rootByDocumentId.get(documentId)?.buildRequest).toBeNull());
      expect(internals.discoveryCache.authoredStatementIdsForExactSource(documentId, secondSource)).toBeDefined();
      host.dispose();
      expect(internals.discoveryCache.authoredStatementIdsForExactSource(documentId, secondSource)).toBeUndefined();
    } finally {
      host.dispose();
    }
  });

  it("retains an unopened discovery identity through References and releases it after the query", async () => {
    const libraryPath = "/workspace/issue-1900-discovery/library.nui";
    const mainPath = "/workspace/issue-1900-discovery/main.nui";
    const librarySource = "nui 1\nexport module Marker() {\n}";
    const mainSource = [
      "nui 1",
      'import "./library.nui" as lib',
      "export lib::Marker"
    ].join("\n");
    const library = documentFor(libraryPath, librarySource);
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    mocks.files.set(mainPath, encoder.encode(mainSource));
    mocks.findFiles.mockResolvedValue([vscode.Uri.file(mainPath)]);
    mocks.textDocuments = [library];

    let mainReadCount = 0;
    let signalAuthorityCheck!: () => void;
    const authorityCheckStarted = new Promise<void>((resolve) => { signalAuthorityCheck = resolve; });
    let releaseAuthorityCheck!: () => void;
    const authorityCheckGate = new Promise<void>((resolve) => { releaseAuthorityCheck = resolve; });
    const originalReadFile = vi.mocked(vscode.workspace.fs.readFile).getMockImplementation();
    vi.mocked(vscode.workspace.fs.readFile).mockImplementation(async (uri) => {
      const testUri = uri;
      if (testUri.fsPath === mainPath) {
        mainReadCount += 1;
        if (mainReadCount === 2) {
          signalAuthorityCheck();
          await authorityCheckGate;
        }
      }
      if (!originalReadFile) throw new Error("expected the VS Code file mock implementation");
      return originalReadFile(uri);
    });

    const host = createVscodeModuleMultiDocumentHost();
    const mainId = String(canonicalVscodeDocumentId(vscode.Uri.file(mainPath)));
    const cache = (host as unknown as { discoveryCache: {
      authoredStatementIdsForExactSource(documentId: string, source: string): ReadonlyMap<number, string> | undefined;
    } }).discoveryCache;

    host.start();
    try {
      await vi.waitFor(() => expect(latestCurrentGraphFor(library.uri.toString())?.valid).toBe(true));
      const declarationPosition = new vscode.Position(1, librarySource.split("\n")[1]!.indexOf("Marker") + 1);
      const referencesPromise = host.provideReferences(asTextDocument(library), declarationPosition, true);
      await authorityCheckStarted;

      expect(mainReadCount).toBe(2);
      expect(cache.authoredStatementIdsForExactSource(mainId, mainSource)).toBeDefined();
      releaseAuthorityCheck();

      const references = handledValue(await referencesPromise);
      expect(references.map(({ uri }) => uri.fsPath).sort()).toEqual([libraryPath, mainPath]);
      expect(cache.authoredStatementIdsForExactSource(mainId, mainSource)).toBeUndefined();
    } finally {
      releaseAuthorityCheck();
      host.dispose();
      if (originalReadFile) vi.mocked(vscode.workspace.fs.readFile).mockImplementation(originalReadFile);
    }
  });

  it("#1841 publishes editing and lifecycle updates without constructing search indexes", async () => {
    const directory = "/workspace/issue-1841";
    const libraryPath = `${directory}/library.nui`;
    const librarySource = (end: number) =>
      `nui 1\nexport module Panel() {\n  line Waist = segment(start: (0, 0), end: (${end}, 0))\n  export { Waist: Waist }\n}`;
    const rootSource = (end: number, large: boolean) => [
      "nui 1",
      'import "./library.nui" as lib',
      ...(large ? ['import "./other.nui" as unused'] : []),
      "instance Bodice = lib::Panel()",
      `line Local = segment(start: (0, 4), end: (${end}, 4))`,
      ...(large ? Array.from({ length: 1000 }, (_, index) =>
        `line Extra${index} = segment(start: (0, 8), end: (1, 8))`) : [])
    ].join("\n");
    const rootAPath = `${directory}/root-a.nui`;
    let rootA = documentFor(rootAPath, rootSource(10, true));
    const rootB = documentFor(`${directory}/root-b.nui`, rootSource(10, false));
    const independent = documentFor(`${directory}/independent.nui`, "nui 1\npoint Origin = coordinate(x: 0, y: 0)");
    const dependency = documentFor(libraryPath, librarySource(10));
    mocks.files.set(libraryPath, encoder.encode(dependency.getText()));
    mocks.files.set(`${directory}/other.nui`, encoder.encode(librarySource(99)));
    const builds = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
    builds.mockClear();
    const host = createVscodeModuleMultiDocumentHost();
    const lifecycle = host as unknown as {
      activateRoot(document: TestDocument): Promise<void>;
      savedFileChanged(uri: TestUri, kind: string): Promise<void>;
    };
    const activate = vi.spyOn(lifecycle, "activateRoot");
    const saved = vi.spyOn(lifecycle, "savedFileChanged");
    const timings: Record<string, number> = {};
    const publication = (root: TestDocument, local: number, imported: number) => {
      const current = latestCurrentPublicationFor(root.uri.toString());
      expect(current?.documentVersion).toBe(root.version);
      expect(current?.graph.rootSource.normalizedSource).toBe(root.getText());
      expect(current?.canvasRuntime?.preparedRustEvaluation.rustEligible).toBe(true);
      const diagnostics = host.diagnosticsStateFor(asTextDocument(root));
      if (diagnostics.status !== "current" || diagnostics.owner !== "multi-document" ||
          !diagnostics.snapshot.compiled || !isLastGoodDslDocument(diagnostics.snapshot.compiled)) {
        throw new Error("expected current graph diagnostics and compilation");
      }
      const { compiled, graph } = diagnostics.snapshot;
      const geometry = [...evaluateElements(compiled.document.elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: undefined
      })).computedGeometry.values()];
      expect(geometry.find(element => element.name === "Local")).toMatchObject({ kind: "line", end: { x: local, y: 4 } });
      expect(geometry.find(element => element.name === "Waist")).toMatchObject({ kind: "line", end: { x: imported, y: 0 } });
      const from = root.getText().indexOf("unused");
      expect(diagnostics.snapshot.diagnostics).toEqual(from < 0 ? [] : [
        expect.objectContaining({
          code: "unused-import", severity: "warning",
          location: {
            source: { kind: "root-current", documentId: root.uri.toString(), sourceRevision: graph.rootSource.sourceRevision },
            range: { from, to: from + "unused".length }
          }
        })
      ]);
    };
    mocks.textDocuments = [rootA, rootB, independent, dependency];
    host.start();
    try {
      await Promise.all(activate.mock.results.map(result => result.value));
      publication(rootA, 10, 10);
      publication(rootB, 10, 10);
      const independentGraph = latestCurrentGraphFor(independent.uri.toString());
      expect(independentGraph?.valid).toBe(true);
      for (const [version, end] of [[2, 20], [3, 10]]) {
        const edited = documentFor(rootAPath, rootSource(end!, true), { version, dirty: true });
        mocks.textDocuments = mocks.textDocuments.map(document => document === rootA ? edited : document);
        rootA = edited;
        const start = performance.now();
        mocks.changeListeners[0]!({ document: rootA });
        await activate.mock.results.at(-1)?.value;
        timings[`edit${version}ToCanvasMs`] = performance.now() - start;
        publication(rootA, end!, 10);
      }
      const dirty = documentFor(libraryPath, librarySource(20), { version: 2, dirty: true });
      mocks.textDocuments = mocks.textDocuments.map(document => document === dependency ? dirty : document);
      mocks.changeListeners[0]!({ document: dirty });
      await activate.mock.results.at(-1)?.value;
      publication(rootA, 10, 10);
      publication(rootB, 10, 10);
      dirty.isDirty = false;
      mocks.files.set(libraryPath, encoder.encode(dirty.getText()));
      mocks.saveListeners[0]!(dirty);
      await saved.mock.results.at(-1)?.value;
      publication(rootA, 10, 20);
      publication(rootB, 10, 20);
      mocks.watcherChangeListeners[0]!(dirty.uri);
      await saved.mock.results.at(-1)?.value;
      publication(rootA, 10, 20);
      mocks.textDocuments = mocks.textDocuments.filter(document => document !== rootA);
      for (const listener of mocks.closeListeners) listener(rootA);
      expect(mocks.publications.at(-1)?.publication).toMatchObject({ status: "unavailable" });
      rootA = documentFor(rootAPath, rootSource(10, true));
      mocks.textDocuments.push(rootA);
      for (const listener of mocks.openListeners) listener(rootA);
      await activate.mock.results.at(-1)?.value;
      publication(rootA, 10, 20);
      expect(latestCurrentGraphFor(independent.uri.toString())).toBe(independentGraph);

      const automatic = builds.mock.calls.map(([input]) => input.documentViews ? "host" : "lint");
      const position = rootA.positionAt(rootA.getText().indexOf("lib::Panel") + "lib::".length);
      const firstStart = performance.now();
      const definition = await host.provideDefinition(asTextDocument(rootA), position);
      timings.firstDefinitionMs = performance.now() - firstStart;
      expect(definition).toMatchObject({
        handled: true, value: [{ targetUri: { fsPath: libraryPath }, targetSelectionRange: {
          start: { line: 1, character: 14 }, end: { line: 1, character: 19 }
        } }]
      });
      const repeatStart = performance.now();
      const repeated = await host.provideDefinition(asTextDocument(rootA), position);
      expect(repeated).toMatchObject({
        handled: true, value: [{ targetUri: { fsPath: libraryPath }, targetSelectionRange: {
          start: { line: 1, character: 14 }, end: { line: 1, character: 19 }
        } }]
      });
      timings.repeatDefinitionMs = performance.now() - repeatStart;
      console.info("#1841 lifecycle builder calls and timings", {
        host: automatic.filter(kind => kind === "host").length,
        lint: automatic.filter(kind => kind === "lint").length,
        search: builds.mock.calls.length - automatic.length,
        ...timings
      });
      expect(automatic).toEqual([]);
      expect(builds).toHaveBeenCalledTimes(1);
    } finally {
      host.dispose();
      activate.mockRestore();
      saved.mockRestore();
    }
  }, 60_000);

  it.each([["A.rim","A.","rim"],["item.cut","item.","cut"],["lib::Cloth","lib::","Cloth"],
    ["::lib::Cloth","::lib::","Cloth"]])(
    "#3325 completes an unfinished %s from the active saved graph", async (site,prefix,expected) => {
      const path = "/workspace/sewing-completion";
      mocks.files.set(`${path}/lib.nui`, encoder.encode([
        "nui 1",
        "export fabric Cloth(weftDeg:0,weftStiffness:40,warpStiffness:60,shearStiffness:25,bend:0,densityKgM2:0.3,roughness:0.8)",
        "export module Pattern() {","  line Edge=segment(start:(0,0),end:(8,0))",
        "  panel Local(outline:[rim: Edge])","  export { cut: Local }","}"
      ].join("\n")));
      const template = [
        "nui 1",'import "./lib.nui" as lib',"instance item=lib::Pattern()",
        "assembly Toy(fabric:lib::Cloth,front:A) {","  piece A(panel:item.cut,fabric: ::lib::Cloth)","  piece B(panel:item.cut)",
        "  sew Join(a:[A.rim],b:[B.rim])","  chamber Main(parts:[A,B],pressurePa:100)","}"
      ].join("\n");
      const normalizedSource = template.replace(site,prefix);
      const root = documentFor(`${path}/main.nui`, normalizedSource);
      mocks.textDocuments = [root];
      const host = createVscodeModuleMultiDocumentHost(undefined,true);
      host.start();
      try {
        const semantic = await host.completionSemanticSnapshotFor(asTextDocument(root));
        assert.isNotNull(semantic);
        const query = queryDslCompletion({source:{normalizedSource,sourceRevision:semantic.sourceRevision},
          position:template.indexOf(site)+prefix.length, semantic});
        expect(query?.candidates.map(c=>c.label)).toEqual([expected]);
        expect(query?.requireCurrentSavedGraph).toBe(true);
        expect(await semantic.verifyCurrentGraph()).toBe(true);
        mocks.files.set(`${path}/lib.nui`, encoder.encode("nui 1"));
        expect(await semantic.verifyCurrentGraph()).toBe(false);
      } finally {
        host.dispose();
      }
    }
  );

  it.each([false,true])("#3325 renames a standalone fabric via a saved library (facade %s)", async facade => {
    const directory = "/workspace/sewing-fabric";
    const library = documentFor(`${directory}/fabrics.nui`, [
      "nui 1",
      "export fabric Cloth(weftDeg:0,weftStiffness:40,warpStiffness:60,shearStiffness:25,bend:0,densityKgM2:0.3,roughness:0.8)"
    ].join("\n"));
    const catalog = documentFor(`${directory}/catalog.nui`, [
      "nui 1", 'import "./fabrics.nui" as upstream', "export upstream::Cloth"
    ].join("\n"));
    const main = documentFor(`${directory}/main.nui`, [
      "nui 1", facade ? 'import "./catalog.nui" as kit' : 'import "./fabrics.nui" as kit',
      "line Edge=segment(start:(0,0),end:(8,0))", "panel Cut(outline:[rim:Edge])",
      "fabric Plain(weftDeg:0,weftStiffness:40,warpStiffness:60,shearStiffness:25,bend:0,densityKgM2:0.3,roughness:0.8)",
      "assembly Toy(fabric:Plain,front:kit) {", "  piece kit(panel:Cut,fabric: ::kit::Cloth)",
      "  piece B(panel:Cut)","  sew Join(a:[kit.rim],b:[B.rim])","  chamber Body(parts:[kit,B],pressurePa:100)","}"
    ].join("\n"));
    const docs = facade ? [library,catalog,main] : [library,main];
    for (const doc of docs) mocks.files.set(doc.fileName,encoder.encode(doc.getText()));
    mocks.findFiles.mockResolvedValue(docs.map(doc=>doc.uri));
    mocks.textDocuments = docs;
    const host = createVscodeModuleMultiDocumentHost(undefined,true);
    host.start();
    try {
      await vi.waitFor(()=>docs.forEach(doc=>expect(latestCurrentGraphFor(doc.uri.toString())?.valid).toBe(true)));
      if (facade) {
        const origin = catalog.positionAt(catalog.getText().indexOf("upstream::")+1);
        expect(await host.provideRenameEdits(asTextDocument(catalog),origin,"stock"))
          .toMatchObject({handled:true,value:{replacements:[{newText:"stock"},{newText:"stock"}]}});
      }
      const alias = main.positionAt(main.getText().indexOf("kit::")+1);
      expect(handledValue(await host.provideDefinition(asTextDocument(main),alias))).toMatchObject([{
        targetUri:{fsPath:main.fileName},targetSelectionRange:{start:{line:1}}
      }]);
      expect(await host.provideRenameEdits(asTextDocument(main),alias,"stock"))
        .toMatchObject({handled:true,value:{replacements:[{newText:"stock"},{newText:"stock"}]}});
      expect(await host.provideRenameEdits(asTextDocument(main),main.positionAt(main.getText().indexOf("rim")),"side"))
        .toMatchObject({handled:true,value:{replacements:Array(3).fill({newText:"side"})}});
      for (const doc of docs) {
        const pos = doc.positionAt(doc.getText().indexOf("Cloth")+1);
        expect(handledValue(await host.provideReferences(asTextDocument(doc),pos,true))).toHaveLength(docs.length);
        const edit = await host.provideRenameEdits(asTextDocument(doc),pos,"Changed");
        const replacements = (handledValue(edit) as unknown as {
          replacements: {uri:TestUri;range:vscode.Range;newText:string}[]
        })?.replacements;
        expect(replacements,doc.fileName).toHaveLength(docs.length);
        for (const target of docs) {
          const change = replacements.find(entry=>entry.uri.fsPath===target.fileName)!;
          expect(change.newText).toBe("Changed");
          expect(target.getText().slice(target.offsetAt(change.range.start),target.offsetAt(change.range.end))).toBe("Cloth");
        }
      }
    } finally {
      host.dispose();
    }
  },30_000);

  it.each(["Ink","Shade","Other"])("#3325 protects all %s filters in a saved importer", async filter => {
    const directory = "/workspace/sewing-layers";
    const library = documentFor(`${directory}/library.nui`, [
      "nui 1","export module Artwork() {","  layer Ink","  line Stripe in Ink=segment(start:(0,0),end:(8,0))",
      "  export { Stripe }","}"
    ].join("\n"));
    const main = documentFor(`${directory}/main.nui`, [
      "nui 1",'import "./library.nui" as lib',"instance art=lib::Artwork()",
      "line Edge=segment(start:(0,0),end:(8,0))","panel Cut(outline:[rim:Edge])",
      "fabric Plain(weftDeg:0,weftStiffness:40,warpStiffness:60,shearStiffness:25,bend:0,densityKgM2:0.3,roughness:0.8)",
      "assembly Toy(fabric:Plain,front:A) {","  piece A(panel:Cut)",`  texture Image(target:A,source:art,layers:[all ${filter}])`,
      "  piece B(panel:Cut)","  sew Join(a:[A.rim],b:[B.rim])","  chamber Body(parts:[A,B],pressurePa:100)","}"
    ].join("\n"));
    for (const doc of [library,main]) mocks.files.set(doc.fileName,encoder.encode(doc.getText()));
    mocks.findFiles.mockResolvedValue([library.uri,main.uri]);
    mocks.textDocuments = [library];
    const host = createVscodeModuleMultiDocumentHost(undefined,true);
    host.start();
    try {
      await vi.waitFor(()=>expect(latestCurrentGraphFor(library.uri.toString())?.valid).toBe(true));
      for (const offset of [library.getText().indexOf("Ink"),library.getText().lastIndexOf("Ink")]) {
        const edit = await host.provideRenameEdits(asTextDocument(library),library.positionAt(offset+1),"Shade");
        expect(edit).toMatchObject(filter==="Other" ? {handled:false} : {handled:true,value:undefined});
      }
    } finally {
      host.dispose();
    }
  },30_000);

  it("#3325 follows panel fields, slots and fabric through the active host", async () => {
    const directory = "/workspace/sewing-language";
    const library = documentFor(`${directory}/library.nui`, [
      "nui 1",
      "export fabric Cloth(weftDeg:0,weftStiffness:40,warpStiffness:60,shearStiffness:25,bend:0,densityKgM2:0.3,roughness:0.8)",
      "export module Pattern() {", "  line Edge=segment(start:(0,0),end:(8,0))",
      "  panel Local(outline:[rim: Edge])", "  export { cut: Local }", "}"
    ].join("\n"));
    const main = documentFor(`${directory}/main.nui`, [
      "nui 1", 'import "./library.nui" as lib', "instance item=lib::Pattern()",
      "assembly Toy(fabric:lib::Cloth,front:A) {", "  piece A(panel:item.cut)", "  piece B(panel:item.cut)",
      "  sew Join(a:[A.rim],b:[B.rim])", "  chamber Main(parts:[A,B],pressurePa:100)", "}"
    ].join("\n"));
    for (const doc of [main, library]) mocks.files.set(doc.fileName, encoder.encode(doc.getText()));
    mocks.findFiles.mockResolvedValue([main.uri,library.uri]);
    mocks.textDocuments = [main,library];
    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    host.start();
    try {
      await vi.waitFor(() => {
        expect(latestCurrentGraphFor(main.uri.toString())?.valid).toBe(true);
        expect(latestCurrentGraphFor(library.uri.toString())?.valid).toBe(true);
      });
      for (const [name, line, count] of [["rim",4,3],["cut",5,3],["Cloth",1,2]] as const) {
        const origin = main.positionAt(main.getText().indexOf(name)+1);
        const definition = await host.provideDefinition(asTextDocument(main), origin);
        expect(definition, name).toMatchObject({ handled:true, value:[{
          targetUri:{fsPath:library.fileName},targetSelectionRange:{start:{line}}
        }] });
        const refs = await host.provideReferences(asTextDocument(main), origin, true);
        expect(handledValue(refs), name).toHaveLength(count);
        const edit = await host.provideRenameEdits(asTextDocument(main),origin,"Changed");
        expect(edit, name).toMatchObject({handled:true,value:{replacements:expect.any(Array)}});
        const replacements = (handledValue(edit) as unknown as {replacements: {uri:TestUri;range:vscode.Range;newText:string}[]}).replacements;
        expect(replacements).toHaveLength(count);
        for (const {uri,range,newText} of replacements) {
          const doc = uri.fsPath === library.fileName ? library : main;
          expect(doc.getText().slice(doc.offsetAt(range.start),doc.offsetAt(range.end))).toBe(name);
          expect(newText).toBe("Changed");
        }
      }
      const alias = main.positionAt(main.getText().indexOf("lib::Cloth")+1);
      expect(await host.provideRenameEdits(asTextDocument(main),alias,"materials"))
        .toMatchObject({ handled:true,value:{replacements:[{newText:"materials"},{newText:"materials"},{newText:"materials"}]} });
    } finally {
      host.dispose();
    }
  }, 30_000);

  it("#1841 shares one exact search index across language and Canvas requests and finds open and saved importers", async () => {
    const directory = "/workspace/issue-1841-search";
    const librarySource = "nui 1\nexport module Panel() {\n  point Tip = coordinate(x: 10, y: 0)\n  export { Tip: Tip }\n}\nexport module Blocked() {\n}";
    const facadeSource = 'nui 1\nimport "./library.nui" as lib\nexport lib::Panel';
    const mainSource = [
      "nui 1", 'import "./library.nui" as lib', 'import "./facade.nui" as facade',
      "instance Direct = lib::Panel()", "instance Reexport = facade::Panel()",
      "line Local = segment(start: (0, 0), end: (5, 0))"
    ].join("\n");
    const library = documentFor(`${directory}/library.nui`, librarySource);
    const facade = documentFor(`${directory}/facade.nui`, facadeSource);
    const other = documentFor(`${directory}/other.nui`, librarySource);
    let main = documentFor(`${directory}/main.nui`, mainSource, { dirty: true });
    for (const document of [library, facade, other]) {
      mocks.files.set(document.fileName, encoder.encode(document.getText()));
    }
    mocks.findFiles.mockResolvedValue([main.uri, library.uri, facade.uri, other.uri]);
    mocks.textDocuments = [main, library];
    const host = createVscodeModuleMultiDocumentHost();
    const builds = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
    builds.mockClear();
    const range = (line: number, start: number) => ({
      start: { line, character: start }, end: { line, character: start + 5 }
    });
    host.start();
    try {
      const mainUri = main.uri.toString();
      const libraryUri = library.uri.toString();
      const facadeUri = facade.uri.toString();
      await vi.waitFor(() => {
        expect(latestCurrentPublicationFor(mainUri)?.canvasRuntime).toBeDefined();
        expect(latestCurrentGraphFor(libraryUri)?.valid).toBe(true);
      });
      const publication = latestCurrentPublicationFor(mainUri)!;
      const canvasAuthority = { rootDocumentId: mainUri, graphRevision: publication.graph.revision };
      const direct = new vscode.Position(3, 25);
      const reExported = new vscode.Position(4, 30);
      const declaration = new vscode.Position(1, 15);
      const expectedDefinition = {
        handled: true,
        value: [{ targetUri: { fsPath: library.fileName }, targetSelectionRange: range(1, 14) }]
      };
      expect(builds).toHaveBeenCalledTimes(0);
      const [definition, prepared, allowed] = await Promise.all([
        host.provideDefinition(asTextDocument(main), direct),
        host.prepareRename(asTextDocument(main), reExported),
        host.isCanvasGraphCommitAuthorityCurrent(asTextDocument(main), canvasAuthority)
      ]);
      expect(definition).toMatchObject({ ...expectedDefinition, value: [
        { ...expectedDefinition.value[0], originSelectionRange: range(3, 23) }
      ] });
      expect(prepared).toMatchObject({ handled: true, value: { placeholder: "Panel", range: range(4, 28) } });
      expect(allowed).toBe(true);
      expect(builds).toHaveBeenCalledTimes(1);
      expect(await host.provideDefinition(asTextDocument(main), reExported)).toMatchObject(expectedDefinition);
      expect(builds).toHaveBeenCalledTimes(1);
      expect(latestCurrentPublicationFor(mainUri)).toBe(publication);

      const footprint = [
        { uri: facadeUri, range: range(2, 12) },
        { uri: libraryUri, range: range(1, 14) },
        { uri: mainUri, range: range(3, 23) },
        { uri: mainUri, range: range(4, 28) }
      ];
      const locations = async (includeDeclaration: boolean) => {
        const references = await host.provideReferences(asTextDocument(library), declaration, includeDeclaration);
        assert.isTrue(references.handled);
        return handledValue(references).map(({ uri, range }) => ({ uri: uri.toString(), range }));
      };
      const withDeclaration = await locations(true);
      expect(withDeclaration).toEqual(expect.arrayContaining(footprint));
      expect(withDeclaration).toHaveLength(4);
      const withoutDeclaration = await locations(false);
      expect(withoutDeclaration).toEqual(expect.arrayContaining(footprint.filter(item => item.uri !== libraryUri)));
      expect(withoutDeclaration).toHaveLength(3);

      const rename = await host.provideRenameEdits(asTextDocument(library), declaration, "Renamed");
      const replacements = (handledValue(rename) as unknown as { replacements: Array<{
        uri: TestUri; range: vscode.Range; newText: string;
      }> }).replacements;
      expect(replacements.map(({ uri, range, newText }) => ({ uri: uri.toString(), range, newText })))
        .toEqual(footprint.map(edit => ({ ...edit, newText: "Renamed" })));
      for (const document of [facade, library, main]) {
        const source = document.getText();
        const applied = replacements.filter(edit => edit.uri.fsPath === document.fileName)
          .reverse().reduce((current, edit) => {
            const start = document.offsetAt(edit.range.start);
            const end = document.offsetAt(edit.range.end);
            return current.slice(0, start) + edit.newText + current.slice(end);
          }, source);
        expect(applied).toBe(source.replaceAll("::Panel", "::Renamed").replace("module Panel", "module Renamed"));
      }

      expect(await host.provideRenameEdits(asTextDocument(library), declaration, "Blocked"))
        .toEqual({ handled: true, value: undefined });
      expect(main.getText()).toBe(mainSource);

      const mainIndexCount = () => builds.mock.calls.filter(([input]) =>
        input.documentViews && input.graph.rootDocumentId === mainUri).length;
      expect(mainIndexCount()).toBe(1);
      main = documentFor(main.fileName, `${mainSource}\n// next revision`, { version: 2, dirty: true });
      mocks.textDocuments = [main, library];
      mocks.changeListeners[0]!({ document: main });
      await vi.waitFor(() => expect(latestCurrentPublicationFor(mainUri)?.documentVersion).toBe(2));
      expect(mainIndexCount()).toBe(1);
      expect(await host.provideDefinition(asTextDocument(main), direct)).toMatchObject(expectedDefinition);
      expect(mainIndexCount()).toBe(2);
      const current = latestCurrentPublicationFor(mainUri)!;
      const currentAuthority = { rootDocumentId: mainUri, graphRevision: current.graph.revision };
      mocks.files.set(library.fileName, encoder.encode(librarySource.replace("x: 10", "x: 20")));
      expect(await host.isCanvasGraphCommitAuthorityCurrent(asTextDocument(main), currentAuthority)).toBe(false);
      expect(latestCurrentPublicationFor(mainUri)?.graph.revision).toBeGreaterThan(currentAuthority.graphRevision);
    } finally {
      host.dispose();
    }
  });

  it.each(["reopen", "dispose"] as const)("#1841 discards an in-flight index across %s", async transition => {
    const libraryPath = "/workspace/issue-1841-lifecycle-library.nui";
    const library = "nui 1\nexport module Panel() {\n}";
    const source = 'nui 1\nimport "./issue-1841-lifecycle-library.nui" as lib\ninstance Bodice = lib::Panel()';
    const root = documentFor("/workspace/issue-1841-lifecycle.nui", source);
    mocks.files.set(libraryPath, encoder.encode(library));
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    const internals = host as unknown as { semanticIndexForGraph: (...args: unknown[]) => Promise<unknown> };
    const original = internals.semanticIndexForGraph.bind(host);
    let release!: () => void;
    let markStarted!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { markStarted = resolve; });
    vi.spyOn(internals, "semanticIndexForGraph").mockImplementationOnce(async (...args) => {
      const index = await original(...args);
      markStarted();
      await gate;
      return index;
    });
    const position = root.positionAt(source.indexOf("Panel"));
    host.start();
    let old: ReturnType<typeof host.provideDefinition> | undefined;
    try {
      await vi.waitFor(() => expect(latestCurrentPublicationFor(root.uri.toString())?.documentVersion).toBe(1));
      const initial = latestCurrentPublicationFor(root.uri.toString());
      old = host.provideDefinition(asTextDocument(root), position);
      await started;
      if (transition === "dispose") {
        host.dispose();
        release();
        expect(await old).toEqual({ handled: true, value: undefined });
        expect(latestCurrentPublicationFor(root.uri.toString())).toBe(initial);
      } else {
        mocks.textDocuments = [];
        for (const listener of mocks.closeListeners) listener(root);
        const reopened = documentFor(root.fileName, source); // Same URI, version and bytes.
        mocks.textDocuments = [reopened];
        for (const listener of mocks.openListeners) listener(reopened);
        await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.revision)
          .toBeGreaterThan(initial!.graph.revision));
        expect(handledValue(await host.provideDefinition(asTextDocument(reopened), position))?.[0]?.targetUri.fsPath).toBe(libraryPath);
        const current = latestCurrentPublicationFor(root.uri.toString());
        release();
        expect(await old).toEqual({ handled: true, value: undefined });
        expect(latestCurrentPublicationFor(root.uri.toString())).toBe(current);
        expect(handledValue(await host.provideDefinition(asTextDocument(reopened), position))?.[0]?.targetUri.fsPath).toBe(libraryPath);
      }
    } finally {
      release();
      await old;
      host.dispose();
    }
  });

  it("#1841 retries a search after the dirty dependency's graph settles", async () => {
    const libraryPath = "/workspace/issue-1841-loading-library.nui";
    const original = "nui 1\nexport module Panel() {\n  point Tip = coordinate(x: 10, y: 0)\n  export { Tip: Tip }\n}";
    const library = documentFor(libraryPath, original);
    const root = documentFor("/workspace/issue-1841-loading.nui",
      'nui 1\nimport "./issue-1841-loading-library.nui" as lib\ninstance Bodice = lib::Panel()');
    mocks.files.set(libraryPath, encoder.encode(original));
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    const internals = host as unknown as {
      staleDependenciesForBuild: (
        request: { documentUri: string; documentVersion: number },
        isCurrent: () => boolean
      ) => Promise<unknown>;
    };
    const originalProof = internals.staleDependenciesForBuild.bind(host);
    let release!: () => void;
    let markStarted!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { markStarted = resolve; });
    const proof = vi.spyOn(internals, "staleDependenciesForBuild").mockImplementation(async (request, isCurrent) => {
      if (request.documentUri === library.uri.toString() && request.documentVersion === 2) {
        markStarted();
        await gate;
      }
      return originalProof(request, isCurrent);
    });
    const builds = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
    builds.mockClear();
    host.start();
    try {
      const rootUri = root.uri.toString();
      await vi.waitFor(() => expect(latestCurrentPublicationFor(rootUri)?.canvasRuntime).toBeDefined());
      const initial = latestCurrentPublicationFor(rootUri)!;
      mocks.textDocuments.push(library);
      for (const listener of mocks.openListeners) listener(library);
      await vi.waitFor(() => {
        const importer = latestCurrentPublicationFor(rootUri);
        const savedPanel = importer?.graph.nodes.find(node => node.documentId === library.uri.toString())?.publicEntries[0];
        const openPanel = latestCurrentGraphFor(library.uri.toString())?.nodes[0]?.publicEntries[0];
        expect(importer?.graph.revision).toBeGreaterThan(initial.graph.revision);
        expect(openPanel?.identity).toBeDefined();
        expect(openPanel?.identity).toEqual(savedPanel?.identity);
      });
      const publication = latestCurrentPublicationFor(rootUri);
      const dirty = documentFor(libraryPath, original.replace("export module", "// shifted\nexport module"),
        { version: 2, dirty: true });
      mocks.textDocuments = [root, dirty];
      mocks.changeListeners[0]!({ document: dirty });
      await started;
      const position = root.positionAt(root.getText().indexOf("Panel"));
      expect(await host.provideDefinition(asTextDocument(root), position)).toEqual({ handled: true, value: undefined });
      expect(builds).toHaveBeenCalledTimes(0);
      release();
      await vi.waitFor(() => expect(latestCurrentPublicationFor(dirty.uri.toString())?.documentVersion).toBe(2));
      const result = await host.provideDefinition(asTextDocument(root), position);
      expect(builds).toHaveBeenCalledTimes(1);
      expect(handledValue(result)?.[0]?.targetSelectionRange?.start.line).toBe(2);
      expect(latestCurrentPublicationFor(rootUri)).toBe(publication);
    } finally {
      release();
      proof.mockRestore();
      host.dispose();
    }
  });

  it("#1841 rejects reverse discovery when an importer moves during the workspace lookup", async () => {
    const libraryPath = "/workspace/issue-1841-reverse-library.nui";
    const library = documentFor(libraryPath, "nui 1\nexport module Panel() {\n}");
    const source = 'nui 1\nimport "./issue-1841-reverse-library.nui" as lib\ninstance Bodice = lib::Panel()';
    const importer = documentFor("/workspace/issue-1841-reverse-importer.nui", source, { dirty: true });
    mocks.files.set(libraryPath, encoder.encode(library.getText()));
    mocks.textDocuments = [library, importer];
    let release!: (uris: TestUri[]) => void;
    let markStarted!: () => void;
    const gate = new Promise<TestUri[]>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { markStarted = resolve; });
    mocks.findFiles.mockImplementationOnce(() => {
      markStarted();
      return gate;
    });
    const host = createVscodeModuleMultiDocumentHost();
    const declaration = new vscode.Position(1, 15);
    host.start();
    let old: ReturnType<typeof host.provideReferences> | undefined;
    try {
      await vi.waitFor(() => expect(latestCurrentGraphFor(importer.uri.toString())?.valid).toBe(true));
      old = host.provideReferences(asTextDocument(library), declaration, false);
      await started;
      const shifted = documentFor(importer.fileName, source.replace("instance", "// moved\ninstance"),
        { version: 2, dirty: true });
      mocks.textDocuments = [library, shifted];
      mocks.changeListeners[0]!({ document: shifted });
      await vi.waitFor(() => expect(latestCurrentPublicationFor(shifted.uri.toString())?.documentVersion).toBe(2));
      release([]);
      expect(await old).toEqual({ handled: true, value: [] });
      const current = await host.provideReferences(asTextDocument(library), declaration, false);
      assert.isTrue(current.handled);
      expect(handledValue(current).map(({ uri, range }) => [uri.toString(), range.start.line])).toEqual([
        [shifted.uri.toString(), 3]
      ]);
    } finally {
      release([]);
      await old;
      host.dispose();
    }
  });

  it("#1841 publishes partial Canvas geometry and blocks source edits without building a search index", async () => {
    const savedLibrary = "nui 1\nexport module Marker() {\n  point Tip = coordinate(x: 10, y: 0)\n  export { Tip: Tip }\n}";
    const source = [
      "nui 1", 'import "./issue-1841-partial-library.nui" as lib', "instance N = lib::Marker()",
      "line L = segment(start: (0, 0), end: (100, 0))",
      "extract E(source: L, parts: [whole: start..end])",
      "transformCopy C(startPoint: (0, 0), parts: [good: E.whole, bad: E.Missing])",
      "line Dependent = segment(start: C.bad#end, end: (0, 80))"
    ].join("\n");
    const repaired = source.replace("E.Missing", "E.whole");
    const root = documentFor("/workspace/issue-1841-partial.nui", repaired);
    mocks.files.set("/workspace/issue-1841-partial-library.nui", encoder.encode(savedLibrary));
    mocks.textDocuments = [root];
    const builds = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
    builds.mockClear();
    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    host.start();
    try {
      const current = () => latestCurrentPublicationFor(root.uri.toString());
      await vi.waitFor(() => expect(current()?.canvasRuntime?.preparedRustEvaluation.rustEligible).toBe(true));
      const edited = documentFor(root.fileName, source, { version: 2, dirty: true });
      mocks.textDocuments = [edited];
      mocks.changeListeners[0]!({ document: edited });
      await vi.waitFor(() => expect(current()).toMatchObject({
        documentVersion: 2,
        canvasRuntime: { partialEvaluation: true, evaluationOnly: true, preparedRustEvaluation: { rustEligible: true } }
      }));
      const state = host.diagnosticsStateFor(asTextDocument(edited));
      if (state.status !== "current" || state.owner !== "multi-document") throw new Error("expected partial host diagnostic");
      const from = source.indexOf("E.Missing");
      expect(state.snapshot.diagnostics).toContainEqual(expect.objectContaining({
        severity: "error", code: "module-undefined-geometry-reference",
        location: {
          source: { kind: "root-current", documentId: root.uri.toString(), sourceRevision: state.snapshot.graph.rootSource.sourceRevision },
          range: { from, to: from + "E.Missing".length }
        }
      }));
      expect(await host.isCanvasEvaluationOnlyFor(asTextDocument(edited))).toBe(true);
      expect(await host.isCanvasGraphCommitAuthorityCurrent(asTextDocument(edited), {
        rootDocumentId: root.uri.toString(), graphRevision: current()!.graph.revision
      })).toBe(false);
      expect(builds).toHaveBeenCalledTimes(0);
      for (const [index, wrong] of ["E::Missing", "E.Missing#start"].entries()) {
        const version = index + 3;
        const invalid = documentFor(root.fileName, source.replace("E.Missing", wrong), { version, dirty: true });
        mocks.textDocuments = [invalid];
        mocks.changeListeners[0]!({ document: invalid });
        await vi.waitFor(() => expect(current()).toMatchObject({ documentVersion: version, canvasRuntime: null }));
        expect(builds).toHaveBeenCalledTimes(0);
      }
      const recovered = documentFor(root.fileName, repaired, { version: 5, dirty: true });
      mocks.textDocuments = [recovered];
      mocks.changeListeners[0]!({ document: recovered });
      await vi.waitFor(() => expect(current()?.documentVersion).toBe(5));
      expect(await host.isCanvasEvaluationOnlyFor(asTextDocument(recovered))).toBe(false);
      expect(builds).toHaveBeenCalledTimes(0);
    } finally {
      host.dispose();
    }
  });

  it("#2545 uses a fresh Rust frame and rejects changed saved bytes without a watcher event", async () => {
    const name = "2545-terminal-pick";
    const text = [
      "nui 1", `import "./${name}-lib.nui" as parts`, "instance S = parts::Panel()",
      "line L = segment(start: (0, 0), end: (15, 0))", "path Path = from(source: L)", "point P = coordinate(x: 4, y: 0)",
      "point R = tangentOffset(line: , base: P, distance: 3)"
    ].join("\n");
    const path = `/workspace/${name}-lib.nui`;
    const saved = (x: number) => `nui 1\nexport module Panel() {\n  point Q = coordinate(x: ${x}, y: 0)\n}\n`;
    const root = documentFor(`/workspace/${name}.nui`, text);
    mocks.files.set(path, encoder.encode(saved(2)));
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const doc = asTextDocument(root);
      await vi.waitFor(() => expect(host.diagnosticsStateFor(doc)).toMatchObject({ status: "current", owner: "multi-document" }));
      expect(await host.languageSemanticSnapshotFor(doc)).toBeNull();
      const from=text.indexOf("line: ,")+"line: ".length;
      const semantic=await host.unassignedReferencePickSemanticSnapshotFor(doc,from);
      const candidate=semantic?.compiled.unassignedReferenceDraft?.compiled;
      expect(semantic?.sourceText).toBe(text);
      if(!candidate||!isLastGoodDslDocument(candidate))throw Error("Expected canonical private Pick recovery frame");
      expect(await host.privateRecoveryReferencePickGraphFor(doc,from)).toBeNull();
      const state=host.diagnosticsStateFor(doc);
      if(state.status!=="current"||state.owner!=="multi-document")throw Error("Missing authored draft authority");
      const current=await host.verifySavedUnassignedPickGraph(doc,state.snapshot);
      expect(current?.()).toBe(true);
      const binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
      const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}),native=new RustEvaluationProcess(binary,{localLabelPresentation:true});
      try{
        const input=prepareRustEvaluation(candidate.document.elements,buildEvaluationOptions({compiledDocument:candidate,evaluationLimitIndex:candidate.document.evaluationLimitIndex}));
        const evaluate=async(prepared:typeof input)=>evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
        const complete=(replacement:string)=>host.verifyUnassignedReferencePickCompletion(doc,{range:{from,to:from},replacement},evaluate,native);
        expect(await complete("L")).toBe(true);expect(await complete("Path")).toBe(true);expect(await complete("NotAValidReference")).toBe(false);
        const evaluated=await evaluate(input);expect(evaluated.errors).toEqual([]);
        const selected=input.input.elements.filter(element=>element.name==="L"||element.name==="Path");
        expect(selected).toHaveLength(2);for(const element of selected)expect(evaluated.computedGeometry.has(element.id)).toBe(true);
        expect(await host.languageSemanticSnapshotFor(doc)).toBeNull();
        mocks.files.set(path,encoder.encode(saved(8)));
        expect(await complete("L")).toBe(false);expect(current?.()).toBe(false);
      }finally{rust.dispose();native.dispose();}
    } finally {
      host.dispose();
    }
  });

  it("#1848 does not lend a saved graph to another document at the same URI, version, and text", async () => {
    const dependencyPath = "/workspace/1848-lifetime-library.nui";
    const rootPath = "/workspace/1848-lifetime-root.nui";
    const text = 'nui 1\nimport "./1848-lifetime-library.nui" as lib\ninstance Piece = lib::Panel()';
    const original = documentFor(rootPath, text);
    const replacement = documentFor(rootPath, text);
    mocks.files.set(dependencyPath, encoder.encode("nui 1\nexport module Panel() {\n}"));
    mocks.textDocuments = [original];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const first = asTextDocument(original);
      const next = asTextDocument(replacement);
      await vi.waitFor(() => expect(host.diagnosticsStateFor(first)).toMatchObject({ status: "current", owner: "multi-document" }));
      const scalar = host.captureGraphScalarEvaluation(first);
      expect(scalar).not.toBeNull();
      const state = host.diagnosticsStateFor(first);
      if (state.status !== "current" || state.owner !== "multi-document") throw new Error("expected saved graph proof");
      expect(await host.isSavedGraphSnapshotCurrent(first, state.snapshot)).toBe(true);
      mocks.textDocuments = [replacement];
      for (const listener of mocks.closeListeners) listener(original);
      expect(scalar?.isCurrent()).toBe(false);
      expect(host.captureGraphScalarEvaluation(next)).toBeNull();
      expect(await scalar?.verifySaved(() => true)).toBe(false);
      const beforeBuild = host.diagnosticsStateFor(next);
      const transferred = await host.isSavedGraphSnapshotCurrent(next, state.snapshot);
      expect(transferred).toBe(false);
      expect(beforeBuild.status).toBe("unavailable");
      for (const listener of mocks.openListeners) listener(replacement);
      await vi.waitFor(() => expect(host.diagnosticsStateFor(next)).toMatchObject({ status: "current", owner: "multi-document" }));
      const current = host.diagnosticsStateFor(next);
      if (current.status !== "current" || current.owner !== "multi-document") throw new Error("expected new saved graph proof");
      expect(current.snapshot.graph).not.toBe(state.snapshot.graph);
      expect(host.captureGraphScalarEvaluation(next)?.snapshot).toBe(current.snapshot);
      expect(scalar?.isCurrent()).toBe(false);
      expect(await host.isSavedGraphSnapshotCurrent(next, state.snapshot)).toBe(false);
      expect(await host.isSavedGraphSnapshotCurrent(next, current.snapshot)).toBe(true);
    } finally {
      host.dispose();
    }
  });

  it("#2167 verifies fresh actual saved bytes without refreshing the graph, and rejects edit, delete or retarget", async () => {
    const folder = mkdtempSync(join(realpathSync(tmpdir()), "nui-2167-scalar-"));
    const path = join(folder, "saved.nui");
    const other = join(folder, "other.nui");
    const alias = join(folder, "alias.nui");
    const text = "nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}";
    writeFileSync(path, text);
    writeFileSync(other, text);
    symlinkSync(path, alias);
    const root = documentFor(join(folder, "root.nui"),
      'nui 1\nimport "./alias.nui" as lib\nconst Value: number = 7 + 5\ninstance M = lib::Mark()\nexample {\n  instance Trial = lib::Mark()\n}');
    // The open library's unsaved buffer is unrelated to the saved import.
    const dirty = documentFor(path, text + "\n// unsaved editor contents");
    dirty.isDirty = true;
    const unrelated = [1, 2, 3].map(index =>
      documentFor(join(folder, `unrelated-${index}.nui`), "nui 1\nconst Unrelated: number = 0"));
    const otherRoot = documentFor(join(folder, "different.nui"),
      'nui 1\nimport "./saved.nui" as lib\nconst Elsewhere: number = 4');
    mocks.textDocuments = [...unrelated, otherRoot, root, dirty];
    mocks.files.set(path, encoder.encode(text));
    mocks.files.set(alias, encoder.encode(text));
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const doc = root as unknown as vscode.TextDocument;
      let authority: ReturnType<typeof host.captureGraphScalarEvaluation>;
      await vi.waitFor(() => {
        authority = host.captureGraphScalarEvaluation(doc);
        expect(authority).not.toBeNull();
        expect(host.captureGraphScalarEvaluation(asTextDocument(otherRoot))).not.toBeNull();
      });
      const captured = authority!;
      const formal = captured.snapshot.formalOutput;
      expect(formal).toBeDefined();
      expect(formal?.compiled).not.toBe(captured.compiled);
      expect(formal?.graph).not.toBe(captured.snapshot.graph);
      const different = host.captureGraphScalarEvaluation(asTextDocument(otherRoot));
      expect(different?.snapshot).not.toBe(captured.snapshot);
      expect(different?.snapshot.graph.rootDocumentId).not.toBe(captured.snapshot.graph.rootDocumentId);
      // Actual OS lookup instrumentation: workspace.fs alone cannot detect an
      // openDocumentFor scan via canonicalVscodeDocumentId/realpathSync.native.
      const filesystem = vi.spyOn(realpathSync, "native");
      const read = vi.spyOn(vscode.workspace.fs, "readFile");
      read.mockClear();
      expect(await captured.verifySaved(() => true)).toBe(true);
      expect(await captured.verifySaved(() => false)).toBe(false);
      writeFileSync(path, text + "\n// unobserved disk edit");
      expect(await captured.verifySaved(() => true)).toBe(false);
      expect(host.captureGraphScalarEvaluation(doc)?.snapshot).toBe(captured.snapshot);
      rmSync(path);
      expect(await captured.verifySaved(() => true)).toBe(false);
      mkdirSync(path);
      expect(await captured.verifySaved(() => true)).toBe(false);
      rmSync(path, { recursive: true });
      writeFileSync(path, text);
      expect(await captured.verifySaved(() => true)).toBe(true);
      rmSync(alias);
      symlinkSync(other, alias);
      expect(await captured.verifySaved(() => true)).toBe(false);
      expect(host.captureGraphScalarEvaluation(doc)?.snapshot).toBe(captured.snapshot);
      expect(read).not.toHaveBeenCalled();
      expect(filesystem.mock.calls.flatMap(([path]) => String(path).includes("unrelated-") ? [path] : [])).toEqual([]);
      filesystem.mockRestore();
    } finally {
      host.dispose();
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it.each([
    [64, 64, true], [65, 65, false], [1, 256, true], [1, 257, false]
  ] as const)("#2167 bounds passive graph capture to saved dependency and edge limits (%d files, %d edges)", async (files, edges, accepted) => {
    const folder = mkdtempSync(join(realpathSync(tmpdir()), "nui-2167-budget-"));
    const content = "nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}";
    for (let index = 0; index < files; index++) {
      const file = join(folder, `part-${index}.nui`);
      writeFileSync(file, content);
      mocks.files.set(file, encoder.encode(content));
    }
    const source = ["nui 1", ...Array.from({ length: edges }, (_, index) =>
      `import "./part-${index % files}.nui" as p${index}`), "const Value: number = 7 + 5"].join("\n");
    const root = documentFor(join(folder, "root.nui"), source);
    const doc = root as unknown as vscode.TextDocument;
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      await vi.waitFor(() => {
        const diagnostics = host.diagnosticsStateFor(doc);
        expect(diagnostics).toMatchObject({ status: "current", owner: "multi-document" });
        if (diagnostics.status !== "current" || diagnostics.owner !== "multi-document") return;
        expect(diagnostics.snapshot.graph.valid).toBe(true);
        expect(diagnostics.snapshot.graph.dependencyFingerprints.size).toBe(files);
        expect(diagnostics.snapshot.graph.edges).toHaveLength(edges);
      });
      const authority = host.captureGraphScalarEvaluation(doc);
      expect(authority !== null).toBe(accepted);
      if (accepted) expect(await authority!.verifySaved(() => true)).toBe(true);
    } finally {
      host.dispose();
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it.each([
    [1, 1024 * 1024 - 1, true], [1, 1024 * 1024, false],
    [8, 1024 * 1024 - 1, true], [9, 1024 * 1024 - 1, false]
  ] as const)("#2167 verifies actual files at the per-file and total budget including EOF (%d files, %d bytes)", async (numberOfFiles, fileBytes, expected) => {
    const folder = mkdtempSync(join(realpathSync(tmpdir()), "nui-2167-read-cap-"));
    const header = "nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}\n//";
    const content = header + "z".repeat(fileBytes - header.length);
    const bytes = encoder.encode(content);
    expect(bytes.length).toBe(fileBytes);
    const lines = ["nui 1"];
    for (let index = 0; index < numberOfFiles; index++) {
      const file = join(folder, `part-${index}.nui`);
      writeFileSync(file, bytes);
      mocks.files.set(file, bytes);
      lines.push(`import "./part-${index}.nui" as p${index}`);
    }
    lines.push("const Value: number = 12");
    const root = documentFor(join(folder, "root.nui"), lines.join("\n"));
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const doc = root as unknown as vscode.TextDocument;
      await vi.waitFor(() => expect(host.captureGraphScalarEvaluation(doc)).not.toBeNull());
      const proof = host.captureGraphScalarEvaluation(doc)!;
      expect(await proof.verifySaved(() => true)).toBe(expected);
      expect(host.captureGraphScalarEvaluation(doc)?.snapshot).toBe(proof.snapshot);
    } finally {
      host.dispose();
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("#2167 tolerates bounded short reads, closes on read errors or cancellation, and never attempts a seventeenth read", async () => {
    const folder = mkdtempSync(join(realpathSync(tmpdir()), "nui-2167-short-read-"));
    const file = join(folder, "saved.nui");
    const text = "nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}";
    writeFileSync(file, text);
    mocks.files.set(file, encoder.encode(text));
    const root = documentFor(join(folder, "root.nui"),
      'nui 1\nimport "./saved.nui" as lib\nconst Value: number = 12');
    mocks.textDocuments = [root];
    const doc = root as unknown as vscode.TextDocument;
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const realOpen = promiseFs.open;
    try {
      await vi.waitFor(() => expect(host.captureGraphScalarEvaluation(doc)).not.toBeNull());
      const authority = host.captureGraphScalarEvaluation(doc)!;
      for (const [mode, cap, expected] of [
        ["normal", 8, true], ["too-many", 1, false], ["error", 8, false], ["cancel", 8, false]
      ] as const) {
        let current = true;
        const reads = vi.fn();
        const closed = vi.fn();
        const spy = vi.spyOn(host as unknown as { openScalarInspectionFile: typeof realOpen },
          "openScalarInspectionFile").mockImplementationOnce(async (...args) => {
          const handle = await realOpen(...args);
          const read = handle.read.bind(handle);
          const close = handle.close.bind(handle);
          vi.spyOn(handle, "read").mockImplementation((async (target: Buffer, offset: number, length: number, position: number) => {
            reads();
            if (mode === "error") throw new Error("test read failure");
            const result = await read(target, offset, Math.min(cap, length), position);
            if (mode === "cancel") current = false;
            return result;
          }) as typeof handle.read);
          vi.spyOn(handle, "close").mockImplementation(async () => { closed(); await close(); });
          return handle;
        });
        try {
          expect(await authority.verifySaved(() => current)).toBe(expected);
          expect(spy).toHaveBeenCalledTimes(1);
          expect(closed).toHaveBeenCalledTimes(1);
          if (mode === "too-many") expect(reads).toHaveBeenCalledTimes(16);
          if (mode === "error" || mode === "cancel") expect(reads).toHaveBeenCalledTimes(1);
        } finally {
          spy.mockRestore();
        }
      }
    } finally {
      host.dispose();
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("#2167 retires captured proof immediately on a pending saved observation and refuses invalid graphs", async () => {
    const folder = mkdtempSync(join(realpathSync(tmpdir()), "nui-2167-pending-"));
    const file = join(folder, "saved.nui");
    const text = "nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}";
    writeFileSync(file, text);
    mocks.files.set(file, encoder.encode(text));
    const root = documentFor(join(folder, "root.nui"),
      'nui 1\nimport "./saved.nui" as lib\nconst Value: number = 12\ninstance M = lib::Mark()');
    const doc = asTextDocument(root);
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      await vi.waitFor(() => expect(host.captureGraphScalarEvaluation(doc)).not.toBeNull());
      const old = host.captureGraphScalarEvaluation(doc)!;
      let rejectRead!: (error: Error) => void;
      const readFile = vi.spyOn(vscode.workspace.fs, "readFile").mockImplementationOnce(() =>
        new Promise<Uint8Array>((_resolve, reject) => { rejectRead = reject; }));
      const lifecycle = host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> };
      rmSync(file);
      mocks.files.delete(file);
      const pending = lifecycle.savedFileChanged(vscode.Uri.file(file), "change");
      try {
        expect(host.hasPendingSavedPickGraphObservation(old.snapshot)).toBe(true);
        expect(old.isCurrent()).toBe(false);
        expect(host.captureGraphScalarEvaluation(doc)).toBeNull();
        expect(await old.verifySaved(() => true)).toBe(false);
      } finally {
        rejectRead(Object.assign(new Error("dependency removed"), { code: "ENOENT" }));
        await pending;
        readFile.mockRestore();
      }
      const settled = host.diagnosticsStateFor(doc);
      expect(settled.status).toBe("current");
      if (settled.status !== "current" || settled.owner !== "multi-document") throw new Error("missing graph error publication");
      expect(settled.snapshot.graph.valid).toBe(false);
      expect(host.captureGraphScalarEvaluation(doc)).toBeNull();
    } finally {
      host.dispose();
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("coalesces concurrent saved-graph checks and retires the exact stale graph once", async () => {
    const dependencyPath = "/workspace/freshness-library.nui";
    const dependency = "nui 1\nexport module Panel() {\n  line A = segment(start: (0, 0), end: (3, 0))\n  export { A: A }\n}";
    const root = documentFor("/workspace/freshness-root.nui",
      'nui 1\nimport "./freshness-library.nui" as library\ninstance N = library::Panel()');
    mocks.files.set(dependencyPath, encoder.encode(dependency));
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const document = root as unknown as vscode.TextDocument;
      await vi.waitFor(() => expect(host.diagnosticsStateFor(document)).toMatchObject({ status: "current", owner: "multi-document" }));
      const state = host.diagnosticsStateFor(document);
      if (state.status !== "current" || state.owner !== "multi-document") throw new Error("missing graph");
      const check = () => host.isSavedGraphSnapshotCurrent(document, state.snapshot);
      const reads = () => vi.mocked(vscode.workspace.fs.readFile).mock.calls
        .filter(([uri]) => uri.fsPath === dependencyPath).length;
      const initialReads = reads();
      expect(await Promise.all([check(), check(), check()])).toEqual([true, true, true]);
      expect(reads() - initialReads).toBe(1);
      expect(await check()).toBe(true);
      expect(reads() - initialReads).toBe(2);
      mocks.files.set(dependencyPath, encoder.encode(dependency.replace("(3, 0)", "(5, 0)")));
      expect(await Promise.all([check(), check(), check()])).toEqual([false, false, false]);
      expect(mocks.publications.filter(entry => entry.documentUri === root.uri.toString() &&
        (entry.publication as VscodeMultiDocumentGraphPublication).status === "invalidated")).toHaveLength(1);
      await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.revision).toBeGreaterThan(state.snapshot.graphRevision));
      expect(await check()).toBe(false);
    } finally {
      host.dispose();
    }
  });

  it("publishes unavailability on imported root close and rebuilds its reopened Source", async () => {
    const rootPath = "/workspace/output-root-reopen.nui";
    const root = documentFor(rootPath, [
      "nui 1", 'import "./output-library.nui" as library', "instance piece = library::Panel()"
    ].join("\n"));
    mocks.files.set("/workspace/output-library.nui", encoder.encode([
      "nui 1",
      "export module Panel() {",
      "  line center = segment(start: (3, 7), end: (13, 7))",
      "  export { center: center }",
      "}"
    ].join("\n")));
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const uri = root.uri.toString();
      await vi.waitFor(() => expect(latestCurrentPublicationFor(uri)?.canvasRuntime).toBeTruthy());
      const initial = latestCurrentPublicationFor(uri)!;
      mocks.textDocuments = [];
      for (const listener of mocks.closeListeners) listener(root);
      expect(mocks.publications.at(-1)).toEqual({
        documentUri: uri,
        publication: {
          type: "multiDocumentGraphPublication", status: "unavailable", documentVersion: null,
          hostDocumentUri: String(canonicalVscodeDocumentId(root.uri)), graph: null
        }
      });
      const reopened = documentFor(rootPath, `${root.getText()}\n// reopened Source`);
      mocks.textDocuments = [reopened];
      for (const listener of mocks.openListeners) listener(reopened);
      await vi.waitFor(() => expect(latestCurrentGraphFor(uri)?.rootSource.normalizedSource).toBe(reopened.getText()));
      expect(latestCurrentGraphFor(uri)?.revision).toBeGreaterThan(initial.graph.revision);
    } finally {
      host.dispose();
    }
  });

  it("#1654 separates the exact imported Canvas root from standalone image-resource publication", async () => {
    const rootPath = "/tmp/front_import_instance.nui";
    const probePath = "/tmp/probe.nui";
    const imageDefinition = [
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
    const rootSource = [
      "nui 1",
      'import "./probe.nui" as probe',
      imageDefinition,
      "instance N = probe::Probe(x: 20)"
    ].join("\n");
    const probeSource = [
      "nui 1",
      "export module Probe(x: number) {",
      "  point marker = coordinate(x: x, y: 0)",
      "}"
    ].join("\n");
    mocks.files.set(probePath, encoder.encode(probeSource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const rootUri = root.uri.toString();
      await vi.waitFor(() => {
        expect(latestCurrentPublicationFor(rootUri)?.canvasRuntime).toBeDefined();
      });

      const semantic = await host.languageSemanticSnapshotFor(root);
      expect(semantic).toMatchObject({
        documentVersion: root.version,
        sourceText: rootSource,
        rootDocumentId: rootUri
      });
      expect(semantic?.compiled.spans.sourceMap).toMatchObject({
        source: rootSource,
        sourceRevision: semantic?.sourceRevision
      });
      const graphImages = semantic?.compiled.document?.elements.filter((element) => element.type === "image") ?? [];
      expect(graphImages).toEqual([expect.objectContaining({ sourcePath: "./reference.png" })]);

      const graphPublication = latestCurrentPublicationFor(rootUri);
      const canvasRuntime = graphPublication?.canvasRuntime;
      const canvasImages = canvasRuntime?.preparedRustEvaluation.input.elements
        .filter((element) => element.type === "image") ?? [];
      expect(graphPublication?.graph).toMatchObject({ rootDocumentId: rootUri, rootSource: { normalizedSource: rootSource } });
      expect(canvasRuntime).toMatchObject({
        rootDocumentId: rootUri,
        rootSourceRevision: semantic?.sourceRevision,
        graphRevision: graphPublication?.graph.revision
      });
      expect(canvasImages).toEqual([expect.objectContaining({ sourcePath: "./reference.png" })]);

      const standalone = createLanguageAnalysisSession(rootSource);
      const standaloneSnapshot = standalone.runtimeEvaluationSnapshot();
      const standaloneEvidence = {
        documentVersion: root.version,
        sourceMatchesGraphRoot: standalone.getSource() === semantic?.sourceText,
        sourceRevision: standalone.getSourceRevision(),
        graphSourceRevision: semantic?.sourceRevision,
        diagnostics: standalone.diagnostics().map(({ code, severity }) => ({ code, severity })),
        snapshotAvailable: standaloneSnapshot !== null,
        compiledImageSourcePaths: standaloneSnapshot?.compiled.document?.elements
          .filter((element) => element.type === "image").map((element) => element.sourcePath) ?? []
      };
      expect(standaloneEvidence).toMatchObject({
        documentVersion: 1,
        sourceMatchesGraphRoot: true,
        sourceRevision: semantic?.sourceRevision,
        graphSourceRevision: semantic?.sourceRevision,
        diagnostics: [{ code: "module-unresolved-callee", severity: "error" }],
        snapshotAvailable: false,
        compiledImageSourcePaths: []
      });
      const imageWebview = {
        options: { enableScripts: true },
        asWebviewUri: (uri: TestUri) => ({
          toString: () => `https://file.vscode-resource.test${new URL(uri.toString()).pathname}`
        })
      } as unknown as vscode.Webview;
      const authority = new CanvasImageResources(vscode.Uri.file("/tmp/extension/dist"));
      const standalonePublished = authority.publishDocument(
        imageWebview,
        root as unknown as vscode.TextDocument,
        standalone,
        { evaluateCurrent: vi.fn() } as never,
        () => true,
        vi.fn()
      );
      expect(standalonePublished).toEqual({});
      expect(imageWebview.options.localResourceRoots?.map((uri) => uri.toString())).toEqual(["file:///tmp/extension/dist"]);
      const graphPublished = authority.publishGraphDocument(
        imageWebview,
        root as unknown as vscode.TextDocument,
        semantic!,
        () => true
      );
      expect(graphPublished).toEqual({
        "./reference.png": "https://file.vscode-resource.test/tmp/reference.png"
      });
      assert.isNotNull(semantic);
      const publicationEvidence = {
        ...standaloneEvidence,
        standalonePublication: standalonePublished,
        graphPublication: graphPublished,
        localResourceRoots: imageWebview.options.localResourceRoots?.map((uri) => uri.toString()),
        canvasImageSourceUrl: canvasImageSourceUrl("./reference.png", graphPublished ?? {})
      };
      expect(publicationEvidence.canvasImageSourceUrl).toBe("https://file.vscode-resource.test/tmp/reference.png");
      expect(publicationEvidence.localResourceRoots).toEqual(["file:///tmp/extension/dist", "file:///tmp"]);

      const graphAuthority = {
        rootDocumentId: semantic.rootDocumentId,
        graphRevision: semantic.graphRevision
      };
      expect(await host.isCanvasGraphCommitAuthorityCurrent(root as unknown as vscode.TextDocument, graphAuthority)).toBe(true);
      mocks.files.set(probePath, encoder.encode(`${probeSource}\n// saved dependency revision changed`));
      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(probePath));
      await vi.waitFor(() => {
        const current = latestCurrentPublicationFor(rootUri);
        expect(current?.graph.revision).not.toBe(graphAuthority.graphRevision);
      });
      expect(await host.isCanvasGraphCommitAuthorityCurrent(root as unknown as vscode.TextDocument, graphAuthority)).toBe(false);
    } finally {
      host.dispose();
    }
  });

  it("#1654 records the same relative image path from root and imported Module owners", async () => {
    const rootPath = "/tmp/root-image-owner.nui";
    const libraryPath = "/tmp/modules/image-library.nui";
    const imageFields = (sourcePath: string) => [
      "image Reference = image(",
      `  source: "${sourcePath}",`,
      "  origin: (0, 0),",
      "  naturalWidthPx: 600,",
      "  naturalHeightPx: 400,",
      "  sourceDpi: 150,",
      "  targetPixelsPerMm: 5.905511811,",
      "  scale: 1,",
      ")"
    ].join("\n");
    const rootSource = [
      "nui 1",
      'import "./modules/image-library.nui" as library',
      imageFields("./reference.png"),
      "instance N = library::Panel()"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Panel() {",
      imageFields("./reference.png"),
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const rootUri = root.uri.toString();
      await vi.waitFor(() => {
        expect(latestCurrentPublicationFor(rootUri)?.canvasRuntime).toBeDefined();
      });
      const semantic = await host.languageSemanticSnapshotFor(root);
      assert.isNotNull(semantic);
      if (!isLastGoodDslDocument(semantic.compiled)) throw new Error("Expected accepted image graph compile");
      const compiled = semantic.compiled;
      const runtimeImages = latestCurrentPublicationFor(rootUri)?.canvasRuntime?.preparedRustEvaluation.input.elements
        .filter((element) => element.type === "image") ?? [];
      const collidingRuntimeImages = runtimeImages.filter((element) => element.sourcePath === "./reference.png");
      expect(collidingRuntimeImages).toHaveLength(2);
      const ownerByImageId = new Map(collidingRuntimeImages.map((element) => [
        element.id,
        sourceOwnerForRuntimeElementId(compiled, element.id)
      ]));
      const importedRuntimeImage = collidingRuntimeImages.find((element) =>
        ownerByImageId.get(element.id)?.sourceDocumentId === `file://${libraryPath}`
      );
      expect(importedRuntimeImage).toBeDefined();
      const rootRuntimeImage = collidingRuntimeImages.find((element) =>
        ownerByImageId.get(element.id)?.sourceDocumentId === undefined
      );
      expect(rootRuntimeImage).toBeDefined();
      expect(rootRuntimeImage?.sourcePath).toBe(importedRuntimeImage?.sourcePath);
      expect("/tmp/reference.png").not.toBe("/tmp/modules/reference.png");

      const webview = {
        options: { enableScripts: true },
        asWebviewUri: (uri: TestUri) => ({
          toString: () => `https://file.vscode-resource.test${new URL(uri.toString()).pathname}`
        })
      } as unknown as vscode.Webview;
      const authority = new CanvasImageResources(vscode.Uri.file("/tmp/extension/dist"));
      const published = authority.publishGraphDocument(
        webview,
        root as unknown as vscode.TextDocument,
        semantic,
        () => true
      );

      expect(published).toEqual({
        "./reference.png": "https://file.vscode-resource.test/tmp/reference.png"
      });
      expect(webview.options.localResourceRoots?.map((uri) => uri.toString())).toEqual([
        "file:///tmp/extension/dist",
        "file:///tmp"
      ]);
    } finally {
      host.dispose();
    }
  });

  it("#1631 keeps the exact opened Source URI beside the realpath graph identity", async () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const nfcPath = "/synthetic/型紙-ず/pick_ascii.nui";
    const nfdPath = nfcPath.normalize("NFD");
    const openedUri = `file://${nfcPath}`;
    const originalRealpath = realpathSync.native;
    const realpath = vi.spyOn(realpathSync, "native").mockImplementation((candidate) =>
      String(candidate) === nfcPath ? nfdPath : originalRealpath(candidate)
    );
    const root = documentFor(nfcPath, source);
    root.uri.toString = () => openedUri;
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();

    try {
      const snapshot = await host.languageSemanticSnapshotFor(root);
      expect(snapshot).toMatchObject({ sourceDocumentUri: openedUri, rootDocumentId: `file://${nfdPath}` });
      const currentPublication = mocks.publications
        .map(({ publication }) => publication as VscodeMultiDocumentGraphPublication)
        .find((publication) => publication.type === "multiDocumentGraphPublication" && publication.status === "current");
      expect(currentPublication).toMatchObject({
        hostDocumentUri: String(canonicalVscodeDocumentId(root.uri as unknown as vscode.Uri)),
        graph: { rootDocumentId: String(canonicalVscodeDocumentId(root.uri as unknown as vscode.Uri)) }
      });

      const forgedAlias = documentFor(nfcPath, source);
      forgedAlias.uri.toString = () => `file:///foreign/型紙-ず/pick_ascii.nui`;
      expect(await host.languageSemanticSnapshotFor(forgedAlias)).toBeNull();
    } finally {
      host.dispose();
      realpath.mockRestore();
    }
  });

  it("#1631 keeps an ASCII-parent Source and graph identity equal", async () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const root = documentFor("/synthetic/ascii-parent/pick_ascii.nui", source);
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const snapshot = await host.languageSemanticSnapshotFor(root);
      expect(snapshot?.sourceDocumentUri).toBe(root.uri.toString());
      expect(snapshot?.rootDocumentId).toBe(root.uri.toString());
    } finally {
      host.dispose();
    }
  });

  it("retains canonical knot IDs when the graph recompiles a current Source revision (#1537)", async () => {
    let text = `nui 1
module Shape() {
  curve C = bezier(start: (0, 0), end: (10, 0), intermediates: [knot(point: (5, 2), angle: 90, incoming: 1, outgoing: 2)])
  export { C: C }
}
instance One = Shape()`;
    const root = documentFor("/workspace/knot-identity.nui", text);
    root.getText = () => text;
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const first = await host.languageSemanticSnapshotFor(root);
    expect(first).not.toBeNull();
    const firstCurve = first!.compiled.document!.elements.find(element => element.type === "bezierCurve")!;
    text = text.replace("angle: 90", "angle: 80");
    root.version += 1;
    for (const listener of mocks.changeListeners) listener({ document: root, contentChanges: [{}] });
    const second = await host.languageSemanticSnapshotFor(root);
    expect(second).not.toBeNull();
    const secondCurve = second!.compiled.document!.elements.find(element => element.type === "bezierCurve")!;
    expect(secondCurve.intermediatePoints[0]!.id).toBe(firstCurve.intermediatePoints[0]!.id);
    host.dispose();
  });

  const minimalSource = [
    "nui 1",
    "line Horizontal = segment(start: (0, 0), end: (10, 0))",
    "const Arc: path = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
    "const lineArc: number = lineAngle(Horizontal.start, Arc.start)"
  ].join("\n");
  const humanSource = [
      "nui 1",
      "line Horizontal = segment(start: (0, 0), end: (10, 0))",
      "const Arc: path = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "const Curve: path = bezier(start: (0, 0), end: (10, 0), startAngle: 0, startLength: 0, endAngle: 180, endLength: 0)",
      "const Offset: path = offset(sources: [Curve], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)",
      "arc Quarter = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "const Quarter_base: path = Quarter",
      "reverse Quarter ()",
      "const lineArc: number = lineAngle(Horizontal.start, Arc.start)",
      "const arcEnds: number = lineAngle(Arc.start, Arc.end)",
      "const zeroHandleBezier: number = lineAngle(Curve.start, Curve.end)",
      "const offsetArc: number = lineAngle(Offset.end, Arc.start)",
      "const stageAngle: number = lineAngle(Quarter_base.start, Horizontal.end)"
    ].join("\n");
  const validCall = "lineAngle(Horizontal.start, Arc.start)";

  const completionDocument = (source: string, stagedRootScalarReferenceRoles?: true) => {
    let text = source;
    let session: ReturnType<typeof createLanguageAnalysisSession> | undefined;
    const root = documentFor("/workspace/endpoint-completion.nui", text);
    root.getText = () => text;
    const host = createVscodeModuleMultiDocumentHost(undefined, stagedRootScalarReferenceRoles);
    host.start();
    mocks.textDocuments = [root];
    const provider = createNuiCompletionProvider(() => session ??= createLanguageAnalysisSession(text, { stagedRootScalarReferenceRoles }));
    return {
      host,
      root,
      session: () => session!,
      edit: (next: string) => {
        text = next;
        root.version += 1;
        root.isDirty = true;
        for (const listener of mocks.changeListeners) listener({ document: root });
      },
      items: async (needle: string) => {
        const offset = text.indexOf(needle) + needle.length;
        expect(offset).toBeGreaterThanOrEqual(needle.length);
        return await provider.provideCompletionItems(
          root as unknown as vscode.TextDocument,
          normalizedPositionAt(text, offset),
          undefined as never,
          undefined as never
        ) as vscode.CompletionItem[];
      }
    };
  };


  it.each([[false, false], [true, false], [false, true], [true, true]] as const)(
    "#1648 native Host restores a fully deleted numeric member (live=%s, saved graph=%s)", async (live, graph) => {
    const roles = true;
    const marker = "#";
    const prefix = `Lower${marker}input${marker}`;
    const complete = ["nui 1", ...(graph ? ['import "./lib-1648.nui" as lib', "instance Mark = lib::Mark()"] : []),
      "line Center = segment(start: (0, 0), end: (100, 0))",
      `point Lower = onLine(from: Center${marker}end, distance: 10)`,
      `point Upper = onLine(from: Center${marker}end, distance: ${prefix}distance + 28)`].join("\n");
    const incomplete = complete.replace(prefix + "distance + 28", prefix + " + 28");
    const caret = incomplete.indexOf(prefix) + prefix.length;
    if (graph) mocks.files.set("/workspace/lib-1648.nui", encoder.encode(
      "nui 1\nexport module Mark() {\n  point Marker = coordinate(x: 40, y: 40)\n}\n"
    ));
    const test = completionDocument(live ? complete : incomplete, roles);
    const snapshotFor = vi.spyOn(test.host, "completionSemanticSnapshotFor");
    try {
      if (live) {
        await test.items(prefix);
        if (graph) await vi.waitFor(() => expect(latestCurrentGraphFor(test.root.uri.toString())?.nodes).toHaveLength(2));
        test.edit(incomplete);
      }
      const result = await test.items(prefix);
      const items = Array.isArray(result) ? result : (result as unknown as vscode.CompletionList)?.items ?? [];
      expect(snapshotFor).toHaveBeenCalledWith(test.root);
      const snapshot = await test.host.completionSemanticSnapshotFor(test.root);
      expect(snapshot?.sourceText).toBe(incomplete);
      expect((snapshot?.compiled.moduleSemanticAnalysis ?? snapshot?.compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles)
        .toBe(roles);
      expect(snapshot?.sourceRevision).toBe(live ? 2 : 1);
      expect(test.session().getSource()).toBe(incomplete);
      const candidate = items.find(item => item.label === "distance");
      expect(candidate).toBeDefined();
      const position = normalizedPositionAt(incomplete, caret);
      expect(candidate?.range).toMatchObject({ start: position, end: position });
      expect(candidate?.insertText).toBe("distance");
      expect(incomplete.slice(0, caret) + candidate!.insertText + incomplete.slice(caret)).toBe(complete);
      test.edit(complete);
      await test.items(prefix);
      const repaired = await test.host.languageSemanticSnapshotFor(test.root as unknown as vscode.TextDocument);
      expect(repaired?.sourceText).toBe(complete);
      expect(repaired?.sourceRevision).toBe(live ? 3 : 2);
      expect(repaired?.compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    } finally {
      test.host.dispose();
    }
  });

  it.each([
    { fixture: "minimal", mode: "cold", call: "lineAngle(Horizontal.|, Arc.start)", member: "" },
    { fixture: "human", mode: "cold", call: "lineAngle(Horizontal.start, Arc.|)", member: "" },
    { fixture: "human", mode: "live", call: "lineAngle(Arc.|, Arc.start)", member: "" },
    { fixture: "human", mode: "live", call: "lineAngle(Horizontal.start, Horizontal.|)", member: "" },
    { fixture: "human", mode: "live", call: "lineAngle(Quarter_base.st|, Arc.start)", member: "st" },
    { fixture: "human", mode: "cold", call: "ab|", member: "ab" },
    { fixture: "human", mode: "live", call: "ab|", member: "ab" }
  ])("inserts current candidates for $fixture $mode $call", async ({ fixture, mode, call: fixtureCall, member }) => {
    const roles = true;
    // Only these fixture owners are endpoints; these aren't generic dot rewrites.
    const role = (text: string) => text.replace(/\b(Horizontal|Arc|Curve|Offset|Quarter_base)\./g, "$1#");
    const valid = role(fixture === "minimal" ? minimalSource : humanSource);
    const call = role(fixtureCall);
    const source = valid.replace(role(validCall), call.replace("|", ""));
    const cursorPrefix = `const lineArc: number = ${call.slice(0, call.indexOf("|"))}`;
    const test = completionDocument(mode === "cold" ? source : valid, roles);
    const snapshotFor = vi.spyOn(test.host, "completionSemanticSnapshotFor");
    try {
      if (mode === "live") {
        await test.items(role("Horizontal.start"));
        test.edit(source);
      }
      const items = await test.items(cursorPrefix);
      expect(snapshotFor).toHaveBeenCalledWith(test.root);
      const snapshot = await test.host.completionSemanticSnapshotFor(test.root);
      assert.isNotNull(snapshot);
      expect(snapshot!.sourceText).toBe(source);
      expect(snapshot!.sourceRevision).toBe(test.session().getSourceRevision());
      expect(snapshot!.sourceRevision).toBe(mode === "cold" ? 1 : 2);
      expect(snapshot!.compiled.spans.sourceMap).toMatchObject({ source, sourceRevision: snapshot!.sourceRevision });
      expect(test.session().getSource()).toBe(source);
      expect(test.host.diagnosticsStateFor(test.root)).toMatchObject({ documentVersion: mode === "cold" ? 1 : 2 });

      const scalar = member === "ab";
      expect(items.map(item => item.label)).toEqual(expect.arrayContaining(scalar ? ["abs"] : ["start", "end"]));
      const item = items.find(item => item.label === (scalar ? "abs" : "start"))!;
      const offset = source.indexOf(cursorPrefix) + cursorPrefix.length;
      const from = offset - member.length;
      expect(item.range).toEqual(new vscode.Range(normalizedPositionAt(source, from), normalizedPositionAt(source, offset)));
      expect(item.insertText).toBe(scalar ? "abs" : "start");
      const range = item.range as vscode.Range;
      const applied = source.slice(0, normalizedOffsetAt(source, range.start)) + item.insertText + source.slice(normalizedOffsetAt(source, range.end));
      expect(applied).toBe(source.slice(0, from) + (scalar ? "abs" : "start") + source.slice(offset));
      const query = queryDslCompletion({
        source: { normalizedSource: source, sourceRevision: snapshot!.sourceRevision },
        position: offset,
        semantic: snapshot!
      });
      if (member === "st") {
        expect(query?.candidates.find(candidate => candidate.label === "start")?.identity).toContain(":start");
        expect(applied).toContain(role("lineAngle(Quarter_base.start, Arc.start)"));
      }
      if (!scalar) {
        test.edit(applied);
        await test.items(role("Arc.start"));
        expect(test.session().getDiagnostics().filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      }
    } finally {
      test.host.dispose();
    }
  });

  it("does not reuse endpoint candidates after invalid edits and restores argument diagnostics", async () => {
      const roles = true;
      const separator = "#";
      const valid = humanSource.replace(/\b(Horizontal|Arc|Curve|Offset|Quarter_base)\./g, "$1#");
      const originalCall = `lineAngle(Horizontal${separator}start, Arc${separator}start)`;
      const incomplete = `Horizontal${separator}`;
      const source = valid.replace(originalCall, `lineAngle(${incomplete}, Arc${separator}start)`);
      const test = completionDocument(valid, roles);
      try {
        await test.items(incomplete + "start");
        test.edit(source);
        expect((await test.items(incomplete)).map(item => item.label)).toEqual(expect.arrayContaining(["start", "end"]));

        const invalidMember = `Quarter${separator}missing${separator}st`;
        for (const [invalid, cursor] of [
          [source.replace("line Horizontal =", "line Renamed ="), incomplete],
          [source.replace("line Horizontal = segment(start: (0, 0), end: (10, 0))", "point Horizontal = coordinate(x: 0, y: 0)"), incomplete],
          [source.replace(incomplete + ",", invalidMember + ","), invalidMember],
          [source.replace(incomplete + ",", "Horizontal.,"), "Horizontal."]
        ]) {
          test.edit(invalid);
          const items = await test.items(cursor);
          expect(items.map(item => item.label)).not.toContain("start");
          expect(items.map(item => item.label)).not.toContain("end");
          const snapshot = await test.host.completionSemanticSnapshotFor(test.root);
          expect(snapshot!.sourceText).toBe(invalid);
          expect(snapshot!.sourceRevision).toBe(test.session().getSourceRevision());
          expect(test.session().getDiagnostics().some(diagnostic => diagnostic.severity === "error")).toBe(true);
        }

        test.edit(valid.replace(originalCall, "lineAngle(Horizontal, Arc)"));
        await test.items("Horizontal,");
        expect(test.session().getDiagnostics().filter(diagnostic => diagnostic.code === "builtin-geometry-argument-invalid")).toHaveLength(2);
        test.edit(valid);
        await test.items(incomplete + "start");
        expect(test.session().getDiagnostics().filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      } finally {
        test.host.dispose();
      }
    }
  );
});

describe("VS Code multi-document host lifecycle", () => {
  it.each(["point", "line"] as const)(
    "#1890 original %s fixture through native providers", async kind => {
    const roles = true;
    const member = ".";
    const property = "#";
    const point = kind === "point";
    const mainPath = "/workspace/1890-provider/main.nui";
    const libraryPath = "/workspace/1890-provider/library.nui";
    const librarySource = [
      "nui 1", "", point ? "export module Marker(base: point) {" : "export module Marker() {",
      point ? "  point Tip = offset(from: base, dx: 10, dy: 0)"
        : "  line Edge = segment(start: (0, 0), end: (20, 0))",
      point ? "  export { Tip: Tip }" : "  export { Edge: Edge }", "}"
    ].join("\n");
    const mainSource = [
      "nui 1", 'import "./library.nui" as lib', "",
      ...(point ? ["point A = coordinate(x: 0, y: 0)", "instance B = lib::Marker(base: A)",
        `point C = offset(from: B${member}Tip, dx: 0, dy: 10)`]
        : ["instance B = lib::Marker()", `line L = from(source: B${member}Edge)`,
          `point P = offset(from: B${member}Edge${property}start, dx: 0, dy: 10)`])
    ].join("\n");
    const main = documentFor(mainPath, mainSource);
    const library = documentFor(libraryPath, librarySource);
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    mocks.files.set(mainPath, encoder.encode(mainSource));
    mocks.textDocuments = [main];
    mocks.findFiles.mockResolvedValue([main.uri, library.uri]);

    const host = createVscodeModuleMultiDocumentHost(undefined, roles);
    host.start();
    try {
      await vi.waitFor(() => {
        expect(latestCurrentGraphFor(main.uri.toString())?.valid).toBe(true);
        expect(host.diagnosticsStateFor(main)).toMatchObject({
          status: "current", owner: "multi-document", snapshot: { diagnostics: [] }
        });
      });

      const session = (doc: vscode.TextDocument) => createLanguageAnalysisSession(doc.getText(), { stagedRootScalarReferenceRoles: roles });
      const definition = createNuiDefinitionProvider(session);
      const references = createNuiReferenceProvider(session);
      const rename = createNuiRenameProvider(session);
      const mainDoc = main as unknown as vscode.TextDocument;
      const libraryDoc = library as unknown as vscode.TextDocument;
      const position = (line: number, column: number) => new vscode.Position(line, column);
      const range = (path: string, span: vscode.Range) =>
        [path, span.start.line, span.start.character, span.end.line, span.end.character];
      const memberDecl = point ? [libraryPath, 4, 11, 4, 14] : [libraryPath, 4, 11, 4, 15];
      const memberColumnDelta = member.length - "::".length;
      const memberUses = point ? [[mainPath, 5, 26 + memberColumnDelta, 5, 29 + memberColumnDelta]]
        : [[mainPath, 4, 25 + memberColumnDelta, 4, 29 + memberColumnDelta], [mainPath, 5, 26 + memberColumnDelta, 5, 30 + memberColumnDelta]];
      const usePositions = point ? [position(5, 26 + memberColumnDelta)]
        : [position(4, 25 + memberColumnDelta), position(5, 26 + memberColumnDelta)];
      const declPos = position(4, 11);
      const instanceDecl = point ? [mainPath, 4, 9, 4, 10] : [mainPath, 3, 9, 3, 10];
      const instanceUse = point ? position(5, 23) : position(4, 22);
      const token = undefined as never;
      const defsAt = async (pos: vscode.Position) => {
        const links = await definition.provideDefinition(mainDoc, pos, token) as vscode.DefinitionLink[] | undefined;
        return links?.map(link => range(link.targetUri.fsPath, requiredTargetSelection(link))) ?? [];
      };
      const sorted = <T,>(values: readonly T[]) => [...values].sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b)));
      const refsAt = async (doc: vscode.TextDocument, pos: vscode.Position, includeDeclaration: boolean) => {
        const locations = await references.provideReferences(doc, pos, { includeDeclaration }, token);
        return sorted(locations?.map(location => range(location.uri.fsPath, location.range)) ?? []);
      };
      const newName = point ? "TipNew" : "EdgeNew";
      const expectedEdits = sorted([memberDecl, ...memberUses].map(span => [...span, newName]));
      const editsAt = async (doc: vscode.TextDocument, pos: vscode.Position) => {
        const request = Promise.resolve().then(() => rename.provideRenameEdits!(doc, pos, newName, token));
        const edit = await request.catch(() => undefined) as unknown as {
          replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }>;
        } | undefined;
        return sorted(edit?.replacements.map(change => [...range(change.uri.fsPath, change.range), change.newText]) ?? []);
      };

      // Cold F12 and all references from the saved, unopened library.
      expect(await defsAt(position(point ? 4 : 3, 18))).toEqual([[libraryPath, 2, 14, 2, 20]]);
      expect.soft(await defsAt(instanceUse), "instance prefix Definition").toEqual([instanceDecl]);
      for (const pos of usePositions) {
        expect.soft(await defsAt(pos), "member Definition").toEqual([memberDecl]);
        expect.soft(await refsAt(mainDoc, pos, true), "member References from use")
          .toEqual(sorted([memberDecl, ...memberUses]));
      }
      expect.soft(await refsAt(mainDoc, usePositions[0]!, false), "exclude declaration")
        .toEqual(sorted(memberUses));
      expect.soft(await editsAt(mainDoc, usePositions[0]!), "Rename from use").toEqual(expectedEdits);

      mocks.textDocuments.push(library);
      for (const listener of mocks.openListeners) listener(library);
      await vi.waitFor(() => expect(latestCurrentGraphFor(library.uri.toString())?.valid).toBe(true));
      expect.soft(await refsAt(libraryDoc, declPos, true), "member References from declaration")
        .toEqual(sorted([memberDecl, ...memberUses]));
      expect.soft(await editsAt(libraryDoc, declPos), "Rename from declaration").toEqual(expectedEdits);
    } finally {
      host.dispose();
    }
  });

  it("#1841 retries explicit Definition after a one-shot graph compiler failure", async () => {
    const libraryPath = "/workspace/issue-1841-recovery-library.nui";
    const rootPath = "/workspace/issue-1841-recovery-root.nui";
    const librarySource = (endX: number) => [
      "nui 1",
      "export module Panel() {",
      `  line Waist = segment(start: (0, 0), end: (${endX}, 0))`,
      "  export { Waist: Waist }",
      "}"
    ].join("\n");
    const rootSource = [
      "nui 1",
      'import "./issue-1841-recovery-library.nui" as lib',
      "instance Bodice = lib::Panel()"
    ].join("\n");
    const root = documentFor(rootPath, rootSource);
    mocks.files.set(libraryPath, encoder.encode(librarySource(10)));
    mocks.textDocuments = [root];

    const moduleHost = createVscodeModuleMultiDocumentHost();
    const moduleOptions = (moduleHost as unknown as { options: VscodeMultiDocumentHostOptions }).options;
    moduleHost.dispose();
    const compileModuleRoot = moduleOptions.semanticRootCompiler;
    if (!compileModuleRoot) throw new Error("expected the Module root compiler");
    const position = root.positionAt(rootSource.indexOf("Panel"));
    let compileCalls = 0;
    let failNextCompile = false;
    let markFailedCompileStarted!: () => void;
    const failedCompileStarted = new Promise<void>(resolve => { markFailedCompileStarted = resolve; });
    let failedRequest: ReturnType<VscodeMultiDocumentHost["provideDefinition"]> | undefined;
    const hostRef: { current?: VscodeMultiDocumentHost } = {};
    const failOnce: VscodeMultiDocumentSemanticRootCompiler = (graph, identityContext) => {
      compileCalls += 1;
      if (failNextCompile) {
        failNextCompile = false;
        markFailedCompileStarted();
        const activeHost = hostRef.current;
        if (!activeHost) throw new Error("expected the Module host to be initialized");
        failedRequest = activeHost.provideDefinition(asTextDocument(root), position);
        throw new Error("injected one-shot Module compiler failure");
      }
      return compileModuleRoot(graph, identityContext);
    };
    const host = new VscodeMultiDocumentHost({ ...moduleOptions, semanticRootCompiler: failOnce });
    hostRef.current = host;
    const builds = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
    builds.mockClear();
    const savedFileChanged = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
      "savedFileChanged"
    );
    host.start();

    try {
      await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true));
      expect(compileCalls).toBe(1);
      expect(builds).toHaveBeenCalledTimes(0);

      mocks.files.set(libraryPath, encoder.encode(librarySource(20)));
      failNextCompile = true;
      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));
      await failedCompileStarted;
      if (!failedRequest) throw new Error("expected the explicit Definition request to join the failed build");
      const failedResult = await failedRequest;
      await savedFileChanged.mock.results.at(-1)?.value;
      expect(failedResult).toEqual({ handled: true, value: undefined });
      expect(host.diagnosticsStateFor(asTextDocument(root)).status).toBe("unavailable");
      expect(compileCalls).toBe(2);
      expect(builds).toHaveBeenCalledTimes(0);
      expect(mocks.textDocuments).toEqual([root]);
      expect(root.version).toBe(1);
      expect(root.getText()).toBe(rootSource);

      const recovered = await host.provideDefinition(asTextDocument(root), position);
      expect(recovered).toMatchObject({
        handled: true,
        value: [{
          targetUri: { fsPath: libraryPath },
          targetSelectionRange: {
            start: { line: 1, character: 14 },
            end: { line: 1, character: 19 }
          }
        }]
      });
      expect(compileCalls).toBe(3);
      expect(builds).toHaveBeenCalledTimes(1);
      expect(mocks.textDocuments).toEqual([root]);
      expect(root.version).toBe(1);
      expect(root.getText()).toBe(rootSource);
    } finally {
      host.dispose();
    }
  });

  it("#1848 blocks Definition after initial local failure until a new open lifetime", async () => {
    const libraryPath = "/workspace/issue-1841-session-create-library.nui";
    const rootPath = "/workspace/issue-1841-session-create-root.nui";
    const librarySource = "nui 1\nexport module Panel() {\n}";
    const rootSource = [
      "nui 1",
      'import "./issue-1841-session-create-library.nui" as lib',
      "instance Bodice = lib::Panel()"
    ].join("\n");
    const root = documentFor(rootPath, rootSource);
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    mocks.textDocuments = [root];

    const createSession = languageAnalysisSession.createLanguageAnalysisSession;
    let failNextCreation = true;
    const createSpy = vi.spyOn(languageAnalysisSession, "createLanguageAnalysisSession")
      .mockImplementation(sourceText => {
        if (failNextCreation) {
          failNextCreation = false;
          throw new Error("injected one-shot language session creation failure");
        }
        return createSession(sourceText);
      });
    const host = createVscodeModuleMultiDocumentHost();
    const builds = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
    builds.mockClear();
    host.start();

    try {
      await vi.waitFor(() => expect(host.diagnosticsStateFor(asTextDocument(root))).toMatchObject({
        status: "unavailable",
        documentVersion: 1
      }));
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(builds).toHaveBeenCalledTimes(0);

      expect(await host.provideDefinition(
        asTextDocument(root), root.positionAt(rootSource.indexOf("Panel"))
      )).toEqual({ handled: true, value: undefined });
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(builds).not.toHaveBeenCalled();

      mocks.textDocuments = [];
      for (const listener of mocks.closeListeners) listener(root);
      const reopened = documentFor(rootPath, rootSource);
      mocks.textDocuments = [reopened];
      for (const listener of mocks.openListeners) listener(reopened);
      await vi.waitFor(() => expect(host.diagnosticsStateFor(asTextDocument(reopened))).toMatchObject({
        status: "current", owner: "multi-document", documentVersion: 1
      }));
      const result = await host.provideDefinition(
        asTextDocument(reopened), reopened.positionAt(rootSource.indexOf("Panel"))
      );
      expect(result).toMatchObject({
        handled: true,
        value: [{
          targetUri: { fsPath: libraryPath },
          targetSelectionRange: {
            start: { line: 1, character: 14 },
            end: { line: 1, character: 19 }
          }
        }]
      });
      expect(createSpy).toHaveBeenCalledTimes(2);
      expect(builds).toHaveBeenCalledTimes(1);
      expect(mocks.textDocuments).toEqual([reopened]);
      expect(reopened.version).toBe(1);
      expect(reopened.getText()).toBe(rootSource);
    } finally {
      host.dispose();
      createSpy.mockRestore();
    }
  });

  it("#1848 blocks Definition after local replacement failure until a genuine edit", async () => {
    const libraryPath = "/workspace/issue-1841-session-replace-library.nui";
    const rootPath = "/workspace/issue-1841-session-replace-root.nui";
    const librarySource = "nui 1\nexport module Panel() {\n}";
    let rootSource = [
      "nui 1",
      'import "./issue-1841-session-replace-library.nui" as lib',
      "instance Bodice = lib::Panel()"
    ].join("\n");
    const rootBase = documentFor(rootPath, rootSource);
    const root = documentFor(rootBase.fileName, () => rootSource);
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    mocks.textDocuments = [root];

    const createSession = languageAnalysisSession.createLanguageAnalysisSession;
    let failNextReplacement = false;
    let replaceCalls = 0;
    const createSpy = vi.spyOn(languageAnalysisSession, "createLanguageAnalysisSession")
      .mockImplementation(sourceText => {
        const session = createSession(sourceText);
        const replaceSource = session.replaceSource.bind(session);
        session.replaceSource = nextSource => {
          replaceCalls += 1;
          if (failNextReplacement) {
            failNextReplacement = false;
            throw new Error("injected one-shot language session replacement failure");
          }
          replaceSource(nextSource);
        };
        return session;
      });
    const host = createVscodeModuleMultiDocumentHost();
    const builds = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
    builds.mockClear();
    host.start();

    try {
      await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true));
      expect(builds).toHaveBeenCalledTimes(0);

      const originalSource = rootSource;
      rootSource = `${rootSource}\n// single simulated editor change`;
      root.version = 2;
      failNextReplacement = true;
      mocks.changeListeners[0]?.({ document: root });
      await vi.waitFor(() => expect(host.diagnosticsStateFor(asTextDocument(root))).toMatchObject({
        status: "unavailable",
        documentVersion: 2
      }));
      expect(replaceCalls).toBe(1);
      expect(builds).toHaveBeenCalledTimes(0);

      expect(await host.provideDefinition(
        asTextDocument(root), root.positionAt(rootSource.indexOf("Panel"))
      )).toEqual({ handled: true, value: undefined });
      expect(replaceCalls).toBe(1);
      expect(builds).not.toHaveBeenCalled();

      root.version = 3;
      rootSource = originalSource;
      for (const listener of mocks.changeListeners) listener({ document: root });
      const result = await host.provideDefinition(
        asTextDocument(root), root.positionAt(rootSource.indexOf("Panel"))
      );
      expect(result).toMatchObject({
        handled: true,
        value: [{
          targetUri: { fsPath: libraryPath },
          targetSelectionRange: {
            start: { line: 1, character: 14 },
            end: { line: 1, character: 19 }
          }
        }]
      });
      expect(replaceCalls).toBe(1);
      expect(createSpy).toHaveBeenCalledTimes(2);
      expect(builds).toHaveBeenCalledTimes(1);
      expect(mocks.textDocuments).toEqual([root]);
      expect(root.version).toBe(3);
      expect(root.getText()).toBe(originalSource);
    } finally {
      host.dispose();
      createSpy.mockRestore();
    }
  });

  it("keeps settled local and import-only graph authorities unrestricted", async () => {
    const local = documentFor("/workspace/canvas-authority-local.nui", "nui 1\npoint Local = coordinate(x: 0, y: 0)");
    const dependencyPath = "/workspace/canvas-authority-library.nui";
    const importOnly = documentFor("/workspace/canvas-authority-import-only.nui", [
      "nui 1",
      'import "./canvas-authority-library.nui" as lib',
      "line Local = segment(start: (0, 0), end: (20, 0))"
    ].join("\n"));
    mocks.files.set(dependencyPath, encoder.encode([
      "nui 1",
      "export module Marker() {",
      "}"
    ].join("\n")));
    mocks.textDocuments = [local, importOnly];
    const builds = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
    builds.mockClear();
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      await vi.waitFor(() => {
        expect(latestCurrentGraphFor(local.uri.toString())?.valid).toBe(true);
        expect(latestCurrentGraphFor(importOnly.uri.toString())?.nodes).toHaveLength(2);
      });
      expect(await host.isCanvasEvaluationOnlyFor(local as unknown as vscode.TextDocument)).toBe(false);
      expect(await host.isCanvasEvaluationOnlyFor(importOnly as unknown as vscode.TextDocument)).toBe(false);
      expect(builds).toHaveBeenCalledTimes(0);
    } finally {
      host.dispose();
    }
  });

  it("#1811 keeps an importing root current through a request-scoped index failure and retries", async () => {
    const libraryPath = "/workspace/issue-1811-b3-dependency.nui";
    const savedSource = "nui 1\nexport module Panel() {\n  line Waist = segment(start: (0, 0), end: (10, 0))\n  export { Waist: Waist }\n}";
    const root = documentFor("/workspace/issue-1811-b3-root.nui",
      'nui 1\nimport "./issue-1811-b3-dependency.nui" as lib\ninstance Bodice = lib::Panel()');
    const dependency = documentFor(libraryPath, savedSource);
    const unrelated = documentFor("/workspace/issue-1811-b3-unrelated.nui",
      "nui 1\npoint Control = coordinate(x: 40, y: 0)");
    mocks.files.set(libraryPath, encoder.encode(savedSource));
    mocks.textDocuments = [root, dependency, unrelated];

    const host = createVscodeModuleMultiDocumentHost();
    const builds = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (reason: unknown) => unhandledRejections.push(reason);
    process.on("unhandledRejection", onUnhandledRejection);
    host.start();
    try {
      await vi.waitFor(() => {
        expect(latestCurrentPublicationFor(root.uri.toString())?.canvasRuntime).toBeDefined();
        expect(latestCurrentGraphFor(dependency.uri.toString())?.valid).toBe(true);
        expect(latestCurrentGraphFor(unrelated.uri.toString())?.valid).toBe(true);
      });
      const rootPublication = latestCurrentPublicationFor(root.uri.toString());
      const unrelatedPublication = latestCurrentPublicationFor(unrelated.uri.toString());
      const before = host.diagnosticsStateFor(asTextDocument(root));
      if (before.status !== "current" || before.owner !== "multi-document") throw new Error("expected root snapshot");
      const dirty = documentFor(libraryPath, savedSource.replace("export module", "// shifted dirty range\nexport module"),
        { dirty: true, version: 2 });
      mocks.textDocuments = [root, dirty, unrelated];
      builds.mockClear();
      expect(() => mocks.changeListeners.forEach(listener => listener({ document: dirty }))).not.toThrow();
      await vi.waitFor(() => expect(latestCurrentPublicationFor(dirty.uri.toString())?.documentVersion).toBe(2));
      expect(builds).toHaveBeenCalledTimes(0);
      builds.mockImplementationOnce(() => { throw new Error("injected importing-root semantic-index failure"); });
      const position = root.positionAt(root.getText().indexOf("Panel"));
      expect(await host.provideDefinition(asTextDocument(root), position)).toEqual({ handled: true, value: undefined });
      expect(builds).toHaveBeenCalledTimes(1);
      expect(builds.mock.calls[0]?.[0].graph).toBe(before.snapshot.graph);
      expect(host.diagnosticsStateFor(asTextDocument(root))).toEqual(before);
      expect(latestCurrentPublicationFor(root.uri.toString())).toBe(rootPublication);
      expect(latestCurrentPublicationFor(unrelated.uri.toString())).toBe(unrelatedPublication);
      expect(host.diagnosticsStateFor(asTextDocument(dirty)).status).toBe("current");
      expect(mocks.publications.some(({ publication }) =>
        (publication as VscodeMultiDocumentGraphPublication).status === "unavailable")).toBe(false);

      const recovered = await host.provideDefinition(asTextDocument(root), position);
      const recoveredTarget = handledValue(recovered)?.[0];
      expect(recoveredTarget?.targetUri.toString()).toBe(dirty.uri.toString());
      const recoveredSelectionRange = recoveredTarget?.targetSelectionRange;
      if (!recoveredSelectionRange) throw new Error("expected a Definition target selection range");
      expect(recoveredSelectionRange.start.line).toBe(2);
      expect(builds).toHaveBeenCalledTimes(2);
      expect(latestCurrentPublicationFor(root.uri.toString())).toBe(rootPublication);
      expect(host.diagnosticsStateFor(asTextDocument(root))).toEqual(before);
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(unhandledRejections).toEqual([]);
    } finally {
      host.dispose();
      await new Promise<void>(resolve => setImmediate(resolve));
      process.off("unhandledRejection", onUnhandledRejection);
    }
  });

  it.each(["rejected", "successful"] as const)(
    "does not let an older %s dependent-index attempt replace the newest result",
    async olderOutcome => {
      const rootPath = `/workspace/issue-1811-b3-race-root-${olderOutcome}.nui`;
      const dependencyPath = `/workspace/issue-1811-b3-race-dependency-${olderOutcome}.nui`;
      const unrelatedPath = `/workspace/issue-1811-b3-race-unrelated-${olderOutcome}.nui`;
      const moduleSource = (endX: number) => [
        "nui 1",
        "export module Panel() {",
        `  line Waist = segment(start: (0, 0), end: (${endX}, 0))`,
        "  export { Waist: Waist }",
        "}"
      ].join("\n");
      const rootSource = [
        "nui 1",
        `import "./issue-1811-b3-race-dependency-${olderOutcome}.nui" as lib`,
        "instance Bodice = lib::Panel()"
      ].join("\n");
      const rootText = rootSource;
      let dependencyText = moduleSource(10);
      const root = documentFor(rootPath, () => rootText);
      const dependency = documentFor(dependencyPath, () => dependencyText);
      const unrelated = documentFor(unrelatedPath, "nui 1\npoint Control = coordinate(x: 40, y: 0)");
      mocks.files.set(dependencyPath, encoder.encode(dependencyText));
      mocks.textDocuments = [root, dependency, unrelated];

      const host = createVscodeModuleMultiDocumentHost();
      const internals = host as unknown as {
        rootByDocumentId: Map<string, {
          requestRevision: number;
          rootGeneration: number;
          documentVersion: number;
          graph: unknown | null;
          indexAuthority?: { index: unknown };
          compiled: unknown | null;
          diagnosticsStatus: string;
        }>;
        semanticIndexForGraph: (...args: unknown[]) => Promise<unknown>;
      };
      const originalIndex = internals.semanticIndexForGraph.bind(host);
      let releaseOlderAttempt!: () => void;
      let markOlderAttemptStarted!: () => void;
      let markOlderAttemptSettled!: () => void;
      let markNewerAttemptStarted!: () => void;
      const olderAttemptGate = new Promise<void>(resolve => { releaseOlderAttempt = resolve; });
      const olderAttemptStarted = new Promise<void>(resolve => { markOlderAttemptStarted = resolve; });
      const olderAttemptSettled = new Promise<void>(resolve => { markOlderAttemptSettled = resolve; });
      const newerAttemptStarted = new Promise<void>(resolve => { markNewerAttemptStarted = resolve; });
      const rootId = String(canonicalVscodeDocumentId(root.uri as unknown as vscode.Uri));
      let rootReindexAttempt = 0;
      let olderRequest: ReturnType<typeof host.provideDefinition> | undefined;
      let olderResult: unknown;
      let newerResult: unknown;

      const unhandledRejections: unknown[] = [];
      const onUnhandledRejection = (reason: unknown) => unhandledRejections.push(reason);
      process.on("unhandledRejection", onUnhandledRejection);
      host.start();
      try {
        const rootUri = root.uri.toString();
        const dependencyUri = dependency.uri.toString();
        const unrelatedUri = unrelated.uri.toString();
        await vi.waitFor(() => {
          expect(latestCurrentGraphFor(rootUri)?.nodes).toHaveLength(2);
          expect(latestCurrentGraphFor(dependencyUri)?.valid).toBe(true);
          expect(latestCurrentGraphFor(unrelatedUri)?.valid).toBe(true);
        });
        internals.semanticIndexForGraph = async (...args) => {
          const graph = args[0] as { rootDocumentId?: string };
          if (graph.rootDocumentId !== rootId) return originalIndex(...args);
          rootReindexAttempt += 1;
          if (rootReindexAttempt === 1) {
            const index = await originalIndex(...args);
            olderResult = { ...(index as object), refreshAttempt: 1 };
            markOlderAttemptStarted();
            try {
              await olderAttemptGate;
              if (olderOutcome === "rejected") throw new Error("injected stale dependent-index rejection");
              return olderResult;
            } finally {
              markOlderAttemptSettled();
            }
          }
          const index = await originalIndex(...args);
          if (rootReindexAttempt === 2) {
            newerResult = { ...(index as object), refreshAttempt: 2 };
            markNewerAttemptStarted();
            return newerResult;
          }
          return index;
        };
        const rootState = internals.rootByDocumentId.get(rootId)!;
        const initialRootAuthority = {
          requestRevision: rootState.requestRevision,
          rootGeneration: rootState.rootGeneration,
          documentVersion: rootState.documentVersion,
          graph: rootState.graph,
          compiled: rootState.compiled
        };
        const unrelatedId = String(canonicalVscodeDocumentId(unrelated.uri as unknown as vscode.Uri));
        const unrelatedBefore = internals.rootByDocumentId.get(unrelatedId)!;

        dependencyText = moduleSource(20);
        dependency.version = 2;
        dependency.isDirty = true;
        expect(() => mocks.changeListeners.forEach(listener => listener({ document: dependency }))).not.toThrow();
        await vi.waitFor(() => expect(host.diagnosticsStateFor(asTextDocument(dependency))).toMatchObject({
          status: "current",
          documentVersion: 2
        }));
        const position = root.positionAt(rootText.indexOf("Panel"));
        olderRequest = host.provideDefinition(asTextDocument(root), position);
        await olderAttemptStarted;
        expect({
          requestRevision: rootState.requestRevision,
          rootGeneration: rootState.rootGeneration,
          documentVersion: rootState.documentVersion,
          graph: rootState.graph,
          compiled: rootState.compiled
        }).toEqual(initialRootAuthority);

        dependencyText = moduleSource(10);
        dependency.version = 3;
        expect(() => mocks.changeListeners.forEach(listener => listener({ document: dependency }))).not.toThrow();
        await vi.waitFor(() => expect(host.diagnosticsStateFor(asTextDocument(dependency))).toMatchObject({
          status: "current",
          documentVersion: 3
        }));
        const newerRequest = host.provideDefinition(asTextDocument(root), position);
        await newerAttemptStarted;
        expect(handledValue(await newerRequest)?.[0]?.targetUri.toString()).toBe(dependencyUri);
        expect(rootState.indexAuthority?.index).toBe(newerResult);
        expect(newerResult).not.toBe(olderResult);

        releaseOlderAttempt();
        await olderAttemptSettled;
        expect(await olderRequest).toEqual({ handled: true, value: undefined });
        expect(rootState.indexAuthority?.index).toBe(newerResult);
        expect(rootState.diagnosticsStatus).toBe("current");
        expect(host.diagnosticsStateFor(root as unknown as vscode.TextDocument).status).toBe("current");
        expect(host.diagnosticsStateFor(dependency as unknown as vscode.TextDocument)).toMatchObject({
          status: "current",
          documentVersion: 3
        });
        expect(host.diagnosticsStateFor(unrelated as unknown as vscode.TextDocument).status).toBe("current");
        const unrelatedAfter = internals.rootByDocumentId.get(unrelatedId)!;
        expect(unrelatedAfter.graph).toBe(unrelatedBefore.graph);
        expect(unrelatedAfter.indexAuthority).toBe(unrelatedBefore.indexAuthority);
        expect(unrelatedAfter.compiled).toBe(unrelatedBefore.compiled);
        expect(mocks.publications.some(({ documentUri, publication }) =>
          (documentUri === rootUri || documentUri === dependencyUri) &&
          (publication as VscodeMultiDocumentGraphPublication).status === "unavailable"
        )).toBe(false);
        expect(unhandledRejections).toEqual([]);
      } finally {
        releaseOlderAttempt();
        await olderRequest;
        host.dispose();
        await new Promise<void>(resolve => setImmediate(resolve));
        process.off("unhandledRejection", onUnhandledRejection);
        internals.semanticIndexForGraph = originalIndex;
      }
    }
  );

  it("contains an injected compiler exception per root and recovers that document", async () => {
    const failedPath = "/workspace/compiler-failure.nui";
    const failedUri = `file://${failedPath}`;
    let failedText = "nui 1\npoint A = coordinate(x: 0, y: 0) // injected compiler failure";
    const failedBase = documentFor(failedPath, failedText);
    const failed = {
      ...failedBase,
      version: 1,
      getText: () => failedText,
      offsetAt: (position: vscode.Position) => normalizedOffsetAt(failedText, position),
      positionAt: (offset: number) => normalizedPositionAt(failedText, offset)
    } satisfies TestDocument;
    const unaffected = documentFor(
      "/workspace/compiler-failure-neighbor.nui",
      "nui 1\npoint B = coordinate(x: 10, y: 0)"
    );
    mocks.textDocuments = [failed, unaffected];
    const createSession = languageAnalysisSession.createLanguageAnalysisSession;
    const createSpy = vi.spyOn(languageAnalysisSession, "createLanguageAnalysisSession")
      .mockImplementation((sourceText) => {
        if (sourceText.includes("injected compiler failure")) throw new Error("injected compiler exception");
        const session = createSession(sourceText);
        const replaceSource = session.replaceSource.bind(session);
        session.replaceSource = (nextSource) => {
          if (nextSource.includes("injected compiler failure")) throw new Error("injected compiler exception");
          replaceSource(nextSource);
        };
        return session;
      });
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      await vi.waitFor(() => {
        expect(host.diagnosticsStateFor(failed as unknown as vscode.TextDocument)).toMatchObject({
          status: "unavailable",
          documentVersion: 1
        });
        expect(host.diagnosticsStateFor(unaffected as unknown as vscode.TextDocument).status).toBe("current");
      });
      expect(mocks.publications.filter((publication) => publication.documentUri === failedUri).at(-1)).toMatchObject({
        documentUri: failedUri,
        publication: { status: "unavailable", documentVersion: 1, graph: null }
      });

      failedText = "nui 1\npoint A = coordinate(x: 0, y: 0)";
      failed.version = 2;
      expect(() => mocks.changeListeners[0]?.({ document: failed })).not.toThrow();
      await vi.waitFor(() => expect(host.diagnosticsStateFor(failed as unknown as vscode.TextDocument)).toMatchObject({
        status: "current",
        documentVersion: 2
      }));

      failedText = "nui 1\npoint A = coordinate(x: 0, y: 0) // injected compiler failure";
      failed.version = 3;
      expect(() => mocks.changeListeners[0]?.({ document: failed })).not.toThrow();
      await vi.waitFor(() => expect(host.diagnosticsStateFor(failed as unknown as vscode.TextDocument)).toMatchObject({
        status: "unavailable",
        documentVersion: 3
      }));
      expect(host.diagnosticsStateFor(unaffected as unknown as vscode.TextDocument).status).toBe("current");
    } finally {
      host.dispose();
      createSpy.mockRestore();
    }
  });

  it("does not let a late asynchronous failure publish over a newer current root", async () => {
    const path = "/workspace/stale-compiler-failure.nui";
    let source = "nui 1\npoint A = coordinate(x: 0, y: 0)\n// STALE_ASYNC_BUILD";
    const base = documentFor(path, source);
    const root = {
      ...base,
      getText: () => source,
      offsetAt: (position: vscode.Position) => normalizedOffsetAt(source, position),
      positionAt: (offset: number) => normalizedPositionAt(source, offset)
    } satisfies TestDocument;
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    const internals = host as unknown as {
      staleDependenciesForBuild: (...args: unknown[]) => Promise<unknown>;
      rootByDocumentId: Map<string, { pending: Promise<void> | null }>;
    };
    const originalProof = internals.staleDependenciesForBuild.bind(host);
    let releaseOldProof!: () => void;
    let markOldProofStarted!: () => void;
    let markOldProofFinished!: () => void;
    const oldProofGate = new Promise<void>(resolve => { releaseOldProof = resolve; });
    const oldProofStarted = new Promise<void>(resolve => { markOldProofStarted = resolve; });
    const oldProofFinished = new Promise<void>(resolve => { markOldProofFinished = resolve; });
    internals.staleDependenciesForBuild = async (...args) => {
      const request = args[0] as { documentUri: string; documentVersion: number };
      if (request.documentUri === root.uri.toString() && request.documentVersion === 1) {
        markOldProofStarted();
        try {
          await oldProofGate;
          throw new Error("late injected compiler exception");
        } finally {
          markOldProofFinished();
        }
      }
      return originalProof(...args);
    };
    host.start();
    try {
      await oldProofStarted;
      source = "nui 1\npoint A = coordinate(x: 10, y: 0)";
      root.version = 2;
      expect(() => mocks.changeListeners[0]?.({ document: root })).not.toThrow();
      await vi.waitFor(() => expect(host.diagnosticsStateFor(root as unknown as vscode.TextDocument)).toMatchObject({
        status: "current",
        documentVersion: 2
      }));

      releaseOldProof();
      await oldProofFinished;
      await vi.waitFor(() => {
        expect(host.diagnosticsStateFor(root as unknown as vscode.TextDocument)).toMatchObject({
          status: "current",
          documentVersion: 2
        });
      });
      expect(mocks.publications.filter(({ documentUri }) => documentUri === root.uri.toString())
        .some(({ publication }) => (publication as VscodeMultiDocumentGraphPublication).status === "unavailable"))
        .toBe(false);
      expect((mocks.publications.filter(({ documentUri }) => documentUri === root.uri.toString()).at(-1)?.publication as VscodeMultiDocumentGraphPublication)
        .documentVersion).toBe(2);
    } finally {
      releaseOldProof();
      host.dispose();
    }
  });

  it("contains a current asynchronous root rebuild exception and recovers beside a current neighbor", async () => {
    const rootPath = "/workspace/async-build-failure.nui";
    let source = "nui 1\npoint A = coordinate(x: 0, y: 0) // INJECTED_ASYNC_BUILD";
    const base = documentFor(rootPath, source);
    const root = {
      ...base,
      getText: () => source,
      offsetAt: (position: vscode.Position) => normalizedOffsetAt(source, position),
      positionAt: (offset: number) => normalizedPositionAt(source, offset)
    } satisfies TestDocument;
    const neighbor = documentFor("/workspace/async-build-neighbor.nui", "nui 1\npoint B = coordinate(x: 2, y: 0)");
    mocks.textDocuments = [root, neighbor];
    const host = createVscodeModuleMultiDocumentHost();
    const internals = host as unknown as {
      staleDependenciesForBuild: (...args: unknown[]) => Promise<unknown>;
    };
    const originalProof = internals.staleDependenciesForBuild.bind(host);
    internals.staleDependenciesForBuild = async (...args) => {
      const request = args[0] as { documentUri: string; documentVersion: number };
      if (request.documentUri === root.uri.toString() && request.documentVersion === 1) {
        throw new Error("injected asynchronous compiler exception");
      }
      return originalProof(...args);
    };
    host.start();
    try {
      await vi.waitFor(() => {
        expect(host.diagnosticsStateFor(root as unknown as vscode.TextDocument)).toMatchObject({
          status: "unavailable",
          documentVersion: 1
        });
        expect(host.diagnosticsStateFor(neighbor as unknown as vscode.TextDocument).status).toBe("current");
      });
      expect(mocks.publications.filter(({ documentUri }) => documentUri === root.uri.toString()).at(-1)?.publication)
        .toMatchObject({ status: "unavailable", documentVersion: 1, graph: null });

      source = "nui 1\npoint A = coordinate(x: 1, y: 0)";
      root.version = 2;
      expect(() => mocks.changeListeners[0]?.({ document: root })).not.toThrow();
      await vi.waitFor(() => expect(host.diagnosticsStateFor(root as unknown as vscode.TextDocument)).toMatchObject({
        status: "current",
        documentVersion: 2
      }));
      expect(host.diagnosticsStateFor(neighbor as unknown as vscode.TextDocument).status).toBe("current");
    } finally {
      host.dispose();
    }
  });

  it.each(["save", "watcher"] as const)(
    "does not invalidate a current root after a no-op %s notification",
    async eventKind => {
      const rootPath = `/workspace/issue-1745-noop-${eventKind}.nui`;
      const source = "nui 1\npoint A = coordinate(x: 10, y: 20)";
      mocks.files.set(rootPath, encoder.encode(source));
      const root = documentFor(rootPath, source);
      mocks.textDocuments = [root];
      const host = new VscodeMultiDocumentHost();
      const phases: Array<{ name: string; documentUri: string }> = [];
      const observation = observeVscodeMultiDocumentGraphPhases(event => phases.push(event));
      const savedFileChanged = vi.spyOn(
        host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
        "savedFileChanged"
      );
      host.start();
      try {
        const rootUri = root.uri.toString();
        await vi.waitFor(() => expect(latestCurrentPublicationFor(rootUri)?.graph.valid).toBe(true));
        const currentPublication = latestCurrentPublicationFor(rootUri)!;
        const initialPhases = phases.filter(event => event.documentUri === rootUri).length;
        const initialCurrentPublications = currentPublicationsFor(rootUri).length;
        const initialInvalidatedPublications = mocks.publications.filter(entry =>
          entry.documentUri === rootUri &&
          (entry.publication as VscodeMultiDocumentGraphPublication).status === "invalidated"
        ).length;

        if (eventKind === "save") mocks.saveListeners[0]?.(root);
        else mocks.watcherChangeListeners[0]?.(root.uri);
        await savedFileChanged.mock.results.at(-1)?.value;

        expect(phases.filter(event => event.documentUri === rootUri)).toHaveLength(initialPhases);
        expect(currentPublicationsFor(rootUri)).toHaveLength(initialCurrentPublications);
        expect(mocks.publications.filter(entry =>
          entry.documentUri === rootUri &&
          (entry.publication as VscodeMultiDocumentGraphPublication).status === "invalidated"
        )).toHaveLength(initialInvalidatedPublications);
        expect(latestCurrentPublicationFor(rootUri)).toBe(currentPublication);
        expect(host.canvasOpenMeasurementAuthorityFor(root as unknown as vscode.TextDocument)).toMatchObject({
          documentVersion: root.version,
          sourceRevision: currentPublication.graph.rootSource.sourceRevision,
          graphRevision: currentPublication.graph.revision,
          graphValid: true
        });
      } finally {
        observation.dispose();
        host.dispose();
      }
    }
  );

  it("keeps a live root edit current without saving and ignores its later save and watcher echoes", async () => {
    const rootPath = "/workspace/issue-1745-live-root.nui";
    const sourceBefore = "nui 1\nconst width: number = 10\nline Waist = segment(start: (0, 0), end: (width, 0))";
    const sourceAfter = sourceBefore.replace("= 10", "= 20");
    let sourceText = sourceBefore;
    const root = documentFor(rootPath, () => sourceText);
    mocks.files.set(rootPath, encoder.encode(sourceBefore));
    mocks.textDocuments = [root];
    const host = new VscodeMultiDocumentHost();
    const rootDocument = root as unknown as vscode.TextDocument;
    const activateRoot = vi.spyOn(
      host as unknown as { activateRoot: (document: vscode.TextDocument) => Promise<void> },
      "activateRoot"
    );
    const savedFileChanged = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
      "savedFileChanged"
    );
    const phases: Array<{ name: string; documentUri: string }> = [];
    const observation = observeVscodeMultiDocumentGraphPhases(event => phases.push(event));
    host.start();
    try {
      const rootUri = root.uri.toString();
      await vi.waitFor(() => expect(latestCurrentPublicationFor(rootUri)?.graph.valid).toBe(true));
      const initial = latestCurrentPublicationFor(rootUri)!;
      const initialPhaseCount = phases.filter(event => event.documentUri === rootUri).length;
      const initialPublicationCount = currentPublicationsFor(rootUri).length;
      activateRoot.mockClear();

      sourceText = sourceAfter;
      root.version = 2;
      root.isDirty = true;
      mocks.changeListeners[0]?.({ document: root });
      await activateRoot.mock.results.at(-1)?.value;

      const edited = latestCurrentPublicationFor(rootUri)!;
      expect(edited.graph.rootSource).toMatchObject({
        kind: "root-current",
        normalizedSource: sourceAfter
      });
      expect(edited.graph.rootSource.sourceRevision).toBeGreaterThan(initial.graph.rootSource.sourceRevision);
      expect(edited.documentVersion).toBe(root.version);
      expect(host.canvasOpenMeasurementAuthorityFor(rootDocument)).toMatchObject({
        documentVersion: 2,
        sourceRevision: edited.graph.rootSource.sourceRevision,
        graphRevision: edited.graph.revision,
        graphValid: true
      });

      mocks.files.set(rootPath, encoder.encode(sourceAfter));
      root.isDirty = false;
      for (const eventKind of ["save", "watcher", "watcher", "save"] as const) {
        if (eventKind === "save") mocks.saveListeners[0]?.(root);
        else mocks.watcherChangeListeners[0]?.(root.uri);
        await savedFileChanged.mock.results.at(-1)?.value;
      }

      expect(phases.filter(event => event.documentUri === rootUri)).toHaveLength(initialPhaseCount + 2);
      expect(currentPublicationsFor(rootUri)).toHaveLength(initialPublicationCount + 1);
      expect(latestCurrentPublicationFor(rootUri)).toBe(edited);
      expect(host.diagnosticsStateFor(rootDocument)).toMatchObject({ status: "current", documentVersion: 2 });
    } finally {
      observation.dispose();
      host.dispose();
    }
  });

  it("keeps unsaved root edits local, then refreshes only saved importers", async () => {
    const libraryPath = "/workspace/issue-1745-library.nui";
    const importerBPath = "/workspace/issue-1745-importer-b.nui";
    const importerCPath = "/workspace/issue-1745-importer-c.nui";
    const unrelatedPath = "/workspace/issue-1745-unrelated.nui";
    const librarySourceFor = (endX: number) => [
      "nui 1",
      `line Draft = segment(start: (0, 0), end: (${endX}, 0))`,
      "export module Panel() {",
      `  line Waist = segment(start: (0, 0), end: (${endX}, 0))`,
      "  export { Waist: Waist }",
      "}"
    ].join("\n");
    const rootBefore = librarySourceFor(10);
    const rootAfter = librarySourceFor(20);
    let rootSource = rootBefore;
    const root = documentFor(libraryPath, () => rootSource);
    const importerSource = [
      "nui 1",
      'import "./issue-1745-library.nui" as lib',
      "instance Bodice = lib::Panel()"
    ].join("\n");
    const importerB = documentFor(importerBPath, importerSource);
    const importerC = documentFor(importerCPath, importerSource);
    const unrelated = documentFor(unrelatedPath, "nui 1\npoint Control = coordinate(x: 0, y: 0)");
    mocks.files.set(libraryPath, encoder.encode(rootBefore));
    mocks.textDocuments = [root, importerB, importerC, unrelated];

    const host = new VscodeMultiDocumentHost();
    const activateRoot = vi.spyOn(
      host as unknown as { activateRoot: (document: vscode.TextDocument) => Promise<void> },
      "activateRoot"
    );
    const savedFileChanged = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
      "savedFileChanged"
    );
    const phases: Array<{ name: string; documentUri: string }> = [];
    const observation = observeVscodeMultiDocumentGraphPhases(event => phases.push(event));
    host.start();
    try {
      const rootUri = root.uri.toString();
      const importerBUri = importerB.uri.toString();
      const importerCUri = importerC.uri.toString();
      const unrelatedUri = unrelated.uri.toString();
      await vi.waitFor(() => {
        expect(latestCurrentPublicationFor(rootUri)?.graph.valid).toBe(true);
        expect(latestCurrentGraphFor(importerBUri)?.nodes).toHaveLength(2);
        expect(latestCurrentGraphFor(importerCUri)?.nodes).toHaveLength(2);
        expect(latestCurrentPublicationFor(unrelatedUri)?.graph.valid).toBe(true);
      });

      const initialRoot = latestCurrentPublicationFor(rootUri)!;
      const initialImporterB = latestCurrentPublicationFor(importerBUri)!;
      const initialImporterC = latestCurrentPublicationFor(importerCUri)!;
      const initialUnrelated = latestCurrentPublicationFor(unrelatedUri)!;
      const initialPhaseCount = phases.filter(event => event.name === "graphBuildStarted").length;
      const initialRootBuilds = phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri).length;
      const initialImporterBBuilds = phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === importerBUri).length;
      const initialImporterCBuilds = phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === importerCUri).length;

      rootSource = rootAfter;
      root.version = 2;
      root.isDirty = true;
      mocks.changeListeners[0]?.({ document: root });
      await activateRoot.mock.results.at(-1)?.value;

      const editedRoot = latestCurrentPublicationFor(rootUri)!;
      expect(editedRoot.graph.rootSource).toMatchObject({
        kind: "root-current",
        normalizedSource: rootAfter
      });
      expect(editedRoot.graph.revision).not.toBe(initialRoot.graph.revision);
      expect(latestCurrentPublicationFor(importerBUri)).toBe(initialImporterB);
      expect(latestCurrentPublicationFor(importerCUri)).toBe(initialImporterC);
      expect(latestCurrentPublicationFor(unrelatedUri)).toBe(initialUnrelated);
      expect(phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === importerBUri)).toHaveLength(initialImporterBBuilds);
      expect(phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === importerCUri)).toHaveLength(initialImporterCBuilds);

      mocks.files.set(libraryPath, encoder.encode(rootAfter));
      root.isDirty = false;
      mocks.saveListeners[0]?.(root);
      await savedFileChanged.mock.results.at(-1)?.value;
      await vi.waitFor(() => {
        for (const importerUri of [importerBUri, importerCUri]) {
          const dependency = latestCurrentGraphFor(importerUri)?.nodes.find(node => node.documentId === rootUri);
          expect(dependency?.source).toMatchObject({
            kind: "dependency-saved",
            normalizedSource: rootAfter
          });
        }
      });

      expect(latestCurrentPublicationFor(rootUri)).toBe(editedRoot);
      expect(latestCurrentPublicationFor(unrelatedUri)).toBe(initialUnrelated);
      expect(phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri)).toHaveLength(initialRootBuilds + 1);
      expect(phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === importerBUri)).toHaveLength(initialImporterBBuilds + 1);
      expect(phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === importerCUri)).toHaveLength(initialImporterCBuilds + 1);
      expect(phases.filter(event => event.name === "graphBuildStarted")).toHaveLength(initialPhaseCount + 3);

      const stablePublications = new Map([
        [rootUri, currentPublicationsFor(rootUri).length],
        [importerBUri, currentPublicationsFor(importerBUri).length],
        [importerCUri, currentPublicationsFor(importerCUri).length],
        [unrelatedUri, currentPublicationsFor(unrelatedUri).length]
      ]);
      mocks.watcherChangeListeners[0]?.(root.uri);
      await savedFileChanged.mock.results.at(-1)?.value;
      expect(phases.filter(event => event.name === "graphBuildStarted")).toHaveLength(initialPhaseCount + 3);
      for (const [documentUri, count] of stablePublications) {
        expect(currentPublicationsFor(documentUri)).toHaveLength(count);
      }
    } finally {
      observation.dispose();
      host.dispose();
    }
  });

  it("#1846 joins a reentrant consumer and a concurrent consumer in one current root build", async () => {
    const rootPath = "/workspace/issue-1846-shared-root.nui";
    const dependencyPath = "/workspace/issue-1846-shared-library.nui";
    const source = [
      "nui 1",
      'import "./issue-1846-shared-library.nui" as lib',
      "instance Part = lib::Panel()",
      "const Marker: number = 20"
    ].join("\n");
    const dependencyBytes = encoder.encode("nui 1\nexport module Panel() {\n}");
    const fake = documentFor(rootPath, source);
    const document = asTextDocument(fake);
    const uri = document.uri.toString();
    mocks.textDocuments = [fake];
    mocks.files.set(dependencyPath, dependencyBytes);
    const host = createVscodeModuleMultiDocumentHost();
    const phases: string[] = [];
    const observation = observeVscodeMultiDocumentGraphPhases(event => {
      if (event.documentUri === uri) phases.push(event.name);
    });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let enter!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const readFile = vi.spyOn(vscode.workspace.fs, "readFile").mockImplementation(async file => {
      if (file.fsPath !== dependencyPath) throw new Error(`unexpected path ${file.fsPath}`);
      enter();
      await gate;
      return dependencyBytes;
    });
    readFile.mockClear();
    let reentered: ReturnType<typeof host.completionSemanticSnapshotFor> | undefined;
    let started = false;
    const subscription = host.onDiagnosticsChanged(changedUri => {
      if (changedUri === uri && !started) {
        started = true;
        reentered = host.completionSemanticSnapshotFor(document);
      }
    });
    try {
      host.start();
      await entered;
      const noOp = { document: fake, contentChanges: [] };
      for (const listener of mocks.changeListeners) listener(noOp);
      const concurrent = host.languageSemanticSnapshotFor(document);
      expect(reentered).toBeDefined();
      release();
      const [fromListener, fromConcurrent] = await Promise.all([reentered, concurrent]);
      expect(fromListener?.sourceText).toBe(source);
      expect(fromConcurrent?.sourceText).toBe(source);
      expect(fromListener?.compiled).toBe(fromConcurrent?.compiled);
      expect(fromConcurrent?.compiled.moduleRuntimeContext?.graph.valid).toBe(true);
      for (const listener of mocks.changeListeners) listener(noOp);
      expect((await host.languageSemanticSnapshotFor(document))?.compiled).toBe(fromConcurrent?.compiled);
      expect(phases).toEqual(["graphBuildStarted", "currentGraphPrepared"]);
      expect(readFile).toHaveBeenCalledTimes(1);
      expect(currentPublicationsFor(uri)).toHaveLength(1);
    } finally {
      release();
      await reentered;
      subscription.dispose();
      observation.dispose();
      readFile.mockRestore();
      host.dispose();
    }
  });

  it.each(["source replaced", "host disposed"] as const)(
    "#1846 retires a root's remaining saved reads when %s",
    async mode => {
      const rootPath = "/workspace/issue-1846-retired-root.nui";
      const firstPath = "/workspace/issue-1846-retired-first.nui";
      const secondPath = "/workspace/issue-1846-retired-second.nui";
      let source = [
        "nui 1",
        'import "./issue-1846-retired-first.nui" as first',
        'import "./issue-1846-retired-second.nui" as second'
      ].join("\n");
      const newSource = "nui 1\nconst Fresh: number = 20";
      const fake = documentFor(rootPath, source);
      fake.getText = () => source;
      const document = asTextDocument(fake);
      const uri = document.uri.toString();
      mocks.textDocuments = [fake];
      const host = createVscodeModuleMultiDocumentHost();
      let release!: (bytes: Uint8Array) => void;
      const gate = new Promise<Uint8Array>(resolve => { release = resolve; });
      let enter!: () => void;
      const entered = new Promise<void>(resolve => { enter = resolve; });
      const reads: string[] = [];
      const readFile = vi.spyOn(vscode.workspace.fs, "readFile").mockImplementation(async file => {
        reads.push(file.fsPath);
        if (file.fsPath === firstPath) {
          enter();
          return gate;
        }
        if (file.fsPath === secondPath) return encoder.encode("nui 1\n");
        throw new Error(`unexpected path ${file.fsPath}`);
      });
      let old: ReturnType<typeof host.languageSemanticSnapshotFor> | undefined;
      try {
        host.start();
        await entered;
        old = host.languageSemanticSnapshotFor(document);
        if (mode === "source replaced") {
          source = newSource;
          fake.version += 1;
          fake.isDirty = true;
          mocks.changeListeners[0]?.({ document: fake });
          const fresh = await host.languageSemanticSnapshotFor(document);
          expect(fresh?.sourceText).toBe(newSource);
          expect(latestCurrentPublicationFor(uri)?.graph.rootSource.normalizedSource).toBe(newSource);
        } else {
          host.dispose();
        }
        release(encoder.encode("nui 1\n"));
        expect(await old).toBeNull();
        expect(reads).toEqual([firstPath]);
        expect(currentPublicationsFor(uri)).toHaveLength(mode === "source replaced" ? 1 : 0);
      } finally {
        release(encoder.encode("nui 1\n"));
        await old;
        readFile.mockRestore();
        host.dispose();
      }
    }
  );

  it.each(["language", "completion", "canvas"] as const)(
    "#1846 rejects the %s consumer after its checked root is edited before handoff",
    async consumer => {
      const rootPath = "/workspace/issue-1846-handoff.nui";
      const libraryPath = "/workspace/issue-1846-handoff-library.nui";
      let source = [
        "nui 1",
        'import "./issue-1846-handoff-library.nui" as lib',
        "instance Part = lib::Panel()",
        "point Probe = coordinate(x: 20, y: 0)"
      ].join("\n");
      const fake = documentFor(rootPath, source);
      fake.getText = () => source;
      const document = asTextDocument(fake);
      mocks.textDocuments = [fake];
      mocks.files.set(libraryPath, encoder.encode("nui 1\nexport module Panel() {\n}"));
      const host = createVscodeModuleMultiDocumentHost();
      host.start();
      try {
        const snapshot = await host.languageSemanticSnapshotFor(document);
        expect(snapshot?.sourceText).toBe(source);
        const probe = latestCurrentPublicationFor(document.uri.toString())?.canvasRuntime?.preparedRustEvaluation.input.elements.find(element => element.name === "Probe");
        if (!probe) throw new Error("missing Probe");
        const read = () => consumer === "language" ? host.languageSemanticSnapshotFor(document)
          : consumer === "completion" ? host.completionSemanticSnapshotFor(document)
          : host.canvasSourceDefinitionFor(document, probe.id);
        const initial = await read();
        if (consumer === "canvas") expect(initial).toMatchObject({ handled: true, value: expect.any(Object) });
        else expect(initial).not.toBeNull();

        const internals = host as unknown as {
          activateRootForConsumer: (document: vscode.TextDocument) => Promise<unknown>;
        };
        const original = internals.activateRootForConsumer.bind(host);
        const handoff = vi.spyOn(internals, "activateRootForConsumer").mockImplementationOnce(async candidate => {
          const checked = await original(candidate);
          expect(checked).not.toBeNull();
          queueMicrotask(() => {
            source = source.replace("x: 20", "x: 30");
            fake.version += 1;
            fake.isDirty = true;
            mocks.changeListeners[0]?.({ document: fake });
          });
          return checked;
        });
        expect(await read()).toEqual(consumer === "canvas" ? { handled: true, value: undefined } : null);
        expect(handoff).toHaveBeenCalled();
        expect((await host.languageSemanticSnapshotFor(document))?.sourceText).toBe(source);
      } finally {
        host.dispose();
      }
    }
  );

  it("#1846 measures a 1500-line imported root edit burst against real graph and Canvas input", async () => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    const samples = [];
    const sourceFor = (edit: number) => [
      "nui 1",
      'import "./first.nui" as first',
      'import "./second.nui" as second',
      "instance Left = first::Panel()",
      "instance Right = second::Panel()",
      // Alternate the group-closing line while making real source revisions.
      ...(edit % 2 ? ["namespace Added {", "}", "// group boundary"] : ["namespace Added {", "// group boundary", "}"]),
      ...Array.from({ length: 1491 }, (_, n) => `const f${n}: number = ${n}`),
      `point Probe = coordinate(x: ${100 + edit}, y: 0)`
    ].join("\n");
    try {
      for (let trial = 0; trial < 4; trial += 1) {
        const folder = `/workspace/issue-1846-burst-${trial}`;
        const first = `${folder}/first.nui`;
        const second = `${folder}/second.nui`;
        let source = sourceFor(0);
        const fake = documentFor(`${folder}/root.nui`, source);
        fake.getText = () => source;
        const document = asTextDocument(fake);
        const uri = document.uri.toString();
        mocks.textDocuments = [fake];
        const bytes = encoder.encode("nui 1\nexport module Panel() {\n}");
        mocks.files.set(first, bytes);
        mocks.files.set(second, bytes);
        const host = createVscodeModuleMultiDocumentHost();
        const { options, coordinator } = host as unknown as {
          options: VscodeMultiDocumentHostOptions;
          coordinator: MultiDocumentGraphCoordinator;
        };
        const compile = vi.spyOn(options, "semanticRootCompiler");
        const { bind, catalog } = observeMultiDocumentGraphWorkForTest();
        const rebuildOriginal = coordinator.rebuild.bind(coordinator);
        const statuses: string[] = [];
        const rebuild = vi.spyOn(coordinator, "rebuild").mockImplementation(async (...args) => {
          const result = await rebuildOriginal(...args);
          statuses.push(result.status);
          return result;
        });
        const phases: string[] = [];
        const observation = observeVscodeMultiDocumentGraphPhases(event => {
          if (event.documentUri === uri) phases.push(event.name);
        });
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        let noteRead!: () => void;
        const firstRead = new Promise<void>(resolve => { noteRead = resolve; });
        const reads: string[] = [];
        let hold = true;
        const readFile = vi.spyOn(vscode.workspace.fs, "readFile").mockImplementation(async file => {
          if (file.fsPath !== first && file.fsPath !== second) {
            throw vscode.FileSystemError.FileNotFound(file);
          }
          reads.push(file.fsPath);
          if (hold && file.fsPath === first) {
            hold = false;
            noteRead();
            await gate;
          }
          return bytes;
        });
        let old: ReturnType<typeof host.languageSemanticSnapshotFor> | undefined;
        try {
          host.start();
          await firstRead;
          old = host.languageSemanticSnapshotFor(document);
          const change = mocks.changeListeners[0]!;
          for (let edit = 1; edit <= 10; edit += 1) {
            source = sourceFor(edit);
            fake.version += 1;
            fake.isDirty = true;
            const changeEvent = { document: fake, contentChanges: [{ text: source }] };
            change(changeEvent);
          }
          const stoppedAt = performance.now();
          const latest = await host.languageSemanticSnapshotFor(document);
          expect(latest?.sourceText).toBe(sourceFor(10));
          const published = latestCurrentPublicationFor(uri);
          expect(published?.documentVersion).toBe(11);
          expect(published?.graph.valid).toBe(true);
          expect(published?.graph.nodes).toHaveLength(3);
          expect(latest?.compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
          const targetOffset = source.indexOf("first::Panel") + "first::".length + 1;
          const links = handledValue(await host.provideDefinition(document, fake.positionAt(targetOffset)));
          expect(links?.[0]).toMatchObject({
            targetUri: expect.objectContaining({ fsPath: first }),
            targetSelectionRange: {
              start: expect.objectContaining({ line: 1, character: 14 }),
              end: expect.objectContaining({ line: 1, character: 19 })
            }
          });
          const input = published?.canvasRuntime?.preparedRustEvaluation.input;
          if (!input) throw new Error("missing current Canvas evaluation input");
          const evaluated = await rust.evaluateInput(input);
          const finalCanvasMs = performance.now() - stoppedAt;
          expect(evaluated.errors).toEqual([]);
          expect(evaluated.computedGeometry).toContainEqual(expect.objectContaining({ name: "Probe", kind: "point", x: 110, y: 0 }));
          const readsBeforeRelease = reads.length;
          const bindsBeforeRelease = bind.mock.calls.length;
          const catalogsBeforeRelease = catalog.mock.calls.length;
          const compilesBeforeRelease = compile.mock.calls.length;
          expect(bindsBeforeRelease).toBeGreaterThan(0);
          expect(compilesBeforeRelease).toBeGreaterThan(0);
          expect(catalogsBeforeRelease).toBeGreaterThan(0);
          release();
          await old;
          const starts = phases.filter(name => name === "graphBuildStarted").length;
          const prepared = phases.filter(name => name === "currentGraphPrepared").length;
          expect(prepared).toBe(1);
          expect(statuses).toEqual(["current", "stale"]);
          expect(starts).toBe(2);
          if (trial > 0) samples.push({
            starts, prepared, stale: statuses.filter(status => status === "stale").length,
            reads: reads.length, readsAfterOldRelease: reads.length - readsBeforeRelease,
            recordBinds: bind.mock.calls.length, recordBindsAfterOldRelease: bind.mock.calls.length - bindsBeforeRelease,
            catalogs: catalog.mock.calls.length, catalogsAfterOldRelease: catalog.mock.calls.length - catalogsBeforeRelease,
            graphCompiles: compile.mock.calls.length, graphCompilesAfterOldRelease: compile.mock.calls.length - compilesBeforeRelease,
            finalCanvasMs: Number(finalCanvasMs.toFixed(2))
          });
        } finally {
          release();
          await old;
          observation.dispose();
          rebuild.mockRestore();
          catalog.mockRestore();
          bind.mockRestore();
          compile.mockRestore();
          readFile.mockRestore();
          host.dispose();
        }
      }
    } finally {
      rust.dispose();
    }
    expect(sourceFor(10).split("\n")).toHaveLength(1500);
    process.stdout.write("#1846 imported edit burst: " + JSON.stringify({
      node: process.version, platform: process.platform, arch: process.arch,
      sourceSha256: createHash("sha256").update(sourceFor(10)).digest("hex"),
      warmups: 1, measuredRuns: samples
    }) + "\n");
    for (const sample of samples) {
      expect(sample).toMatchObject({ readsAfterOldRelease: 0, recordBindsAfterOldRelease: 0, catalogsAfterOldRelease: 0, graphCompilesAfterOldRelease: 0 });
    }
  }, 30000);

  it("keeps a matching in-flight dependency read when a watcher echoes its saved identity", async () => {
    const rootPath = "/workspace/issue-1745-inflight-root.nui";
    const libraryPath = "/workspace/issue-1745-inflight-library.nui";
    const librarySourceFor = (endX: number) => [
      "nui 1",
      "export module Panel() {",
      `  line Waist = segment(start: (0, 0), end: (${endX}, 0))`,
      "  export { Waist: Waist }",
      "}"
    ].join("\n");
    const oldLibrary = librarySourceFor(10);
    const newLibrary = librarySourceFor(20);
    const rootBefore = [
      "nui 1",
      'import "./issue-1745-inflight-library.nui" as lib',
      "instance Bodice = lib::Panel()",
      "const Marker: number = 1"
    ].join("\n");
    const rootAfter = rootBefore.replace("Marker: number = 1", "Marker: number = 2");
    let rootSource = rootBefore;
    const root = documentFor(rootPath, () => rootSource);
    mocks.files.set(libraryPath, encoder.encode(oldLibrary));
    mocks.textDocuments = [root];
    const host = new VscodeMultiDocumentHost();
    const activateRoot = vi.spyOn(
      host as unknown as { activateRoot: (document: vscode.TextDocument) => Promise<void> },
      "activateRoot"
    );
    const savedFileChanged = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
      "savedFileChanged"
    );
    const phases: Array<{ name: string; documentUri: string }> = [];
    const observation = observeVscodeMultiDocumentGraphPhases(event => phases.push(event));
    let restoreReadFile: (() => void) | undefined;
    host.start();
    try {
      const rootUri = root.uri.toString();
      await vi.waitFor(() => expect(latestCurrentPublicationFor(rootUri)?.graph.valid).toBe(true));
      const currentBefore = latestCurrentPublicationFor(rootUri)!;
      const initialBuildCount = phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri).length;

      const libraryBytes = encoder.encode(newLibrary);
      mocks.files.set(libraryPath, libraryBytes);
      let releaseRead!: (bytes: Uint8Array) => void;
      let markReadStarted!: () => void;
      const deferredRead = new Promise<Uint8Array>(resolve => { releaseRead = resolve; });
      const readStarted = new Promise<void>(resolve => { markReadStarted = resolve; });
      let deferNextLibraryRead = true;
      const readFileSpy = vi.spyOn(vscode.workspace.fs, "readFile").mockImplementation(async uri => {
        if (uri.fsPath === libraryPath && deferNextLibraryRead) {
          deferNextLibraryRead = false;
          markReadStarted();
          return deferredRead;
        }
        const bytes = mocks.files.get(uri.fsPath);
        if (!bytes) throw new Error(`missing ${uri.fsPath}`);
        return bytes;
      });
      restoreReadFile = () => readFileSpy.mockRestore();

      rootSource = rootAfter;
      root.version = 2;
      root.isDirty = true;
      mocks.changeListeners[0]?.({ document: root });
      await readStarted;
      const editBuild = activateRoot.mock.results.at(-1)?.value;

      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));
      const watcherEvent = savedFileChanged.mock.results.at(-1)?.value;
      releaseRead(libraryBytes);
      await watcherEvent;
      await editBuild;

      await vi.waitFor(() => {
        const dependency = latestCurrentGraphFor(rootUri)?.nodes.find(node =>
          node.documentId === `file://${libraryPath}`
        );
        expect(dependency?.source).toMatchObject({
          kind: "dependency-saved",
          normalizedSource: newLibrary
        });
      });
      const after = latestCurrentPublicationFor(rootUri)!;
      expect(after.graph.rootSource).toMatchObject({ kind: "root-current", normalizedSource: rootAfter });
      expect(after.graph.revision).not.toBe(currentBefore.graph.revision);
      expect(phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri))
        .toHaveLength(initialBuildCount + 1);
      expect(currentPublicationsFor(rootUri).filter(entry => {
        const publication = entry.publication as Extract<VscodeMultiDocumentGraphPublication, { status: "current" }>;
        return publication.graph.rootSource.normalizedSource === rootAfter;
      })).toHaveLength(1);
    } finally {
      restoreReadFile?.();
      observation.dispose();
      host.dispose();
    }
  });

  it("restarts a root that imports a dependency while an older saved read is in flight", async () => {
    const rootPath = "/workspace/issue-1745-new-import-root.nui";
    const libraryPath = "/workspace/issue-1745-new-import-library.nui";
    const librarySourceFor = (endX: number) => [
      "nui 1",
      "export module Panel() {",
      `  line Waist = segment(start: (0, 0), end: (${endX}, 0))`,
      "  export { Waist: Waist }",
      "}"
    ].join("\n");
    const oldLibrary = librarySourceFor(10);
    const newLibrary = librarySourceFor(20);
    const rootBefore = "nui 1\npoint Control = coordinate(x: 0, y: 0)";
    const rootAfter = [
      "nui 1",
      'import "./issue-1745-new-import-library.nui" as lib',
      "point Control = coordinate(x: 0, y: 0)",
      "instance Bodice = lib::Panel()"
    ].join("\n");
    let rootSource = rootBefore;
    const root = documentFor(rootPath, () => rootSource);
    mocks.files.set(libraryPath, encoder.encode(oldLibrary));
    mocks.textDocuments = [root];
    const host = new VscodeMultiDocumentHost();
    const activateRoot = vi.spyOn(
      host as unknown as { activateRoot: (document: vscode.TextDocument) => Promise<void> },
      "activateRoot"
    );
    const savedFileChanged = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
      "savedFileChanged"
    );
    const phases: Array<{ name: string; documentUri: string }> = [];
    const observation = observeVscodeMultiDocumentGraphPhases(event => phases.push(event));
    let restoreReadFile: (() => void) | undefined;
    host.start();
    try {
      const rootUri = root.uri.toString();
      await vi.waitFor(() => expect(latestCurrentPublicationFor(rootUri)?.graph.valid).toBe(true));
      const initialBuildCount = phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri).length;

      let releaseRead!: (bytes: Uint8Array) => void;
      let markReadStarted!: () => void;
      const deferredRead = new Promise<Uint8Array>(resolve => { releaseRead = resolve; });
      const readStarted = new Promise<void>(resolve => { markReadStarted = resolve; });
      let deferNextLibraryRead = true;
      const readFileSpy = vi.spyOn(vscode.workspace.fs, "readFile").mockImplementation(async uri => {
        if (uri.fsPath === libraryPath && deferNextLibraryRead) {
          deferNextLibraryRead = false;
          markReadStarted();
          return deferredRead;
        }
        const bytes = mocks.files.get(uri.fsPath);
        if (!bytes) throw new Error(`missing ${uri.fsPath}`);
        return bytes;
      });
      restoreReadFile = () => readFileSpy.mockRestore();

      rootSource = rootAfter;
      root.version = 2;
      root.isDirty = true;
      mocks.changeListeners[0]?.({ document: root });
      await readStarted;
      const firstBuild = activateRoot.mock.results.at(-1)?.value;

      mocks.files.set(libraryPath, encoder.encode(newLibrary));
      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));
      const watcherEvent = savedFileChanged.mock.results.at(-1)?.value;
      releaseRead(encoder.encode(oldLibrary));
      await watcherEvent;
      await firstBuild;

      await vi.waitFor(() => {
        const dependency = latestCurrentGraphFor(rootUri)?.nodes.find(node =>
          node.documentId === `file://${libraryPath}`
        );
        expect(dependency?.source).toMatchObject({
          kind: "dependency-saved",
          normalizedSource: newLibrary
        });
      });
      expect(latestCurrentPublicationFor(rootUri)?.graph.rootSource).toMatchObject({
        kind: "root-current",
        normalizedSource: rootAfter
      });
      expect(phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri))
        .toHaveLength(initialBuildCount + 2);
      expect(currentPublicationsFor(rootUri).filter(entry => {
        const publication = entry.publication as Extract<VscodeMultiDocumentGraphPublication, { status: "current" }>;
        return publication.graph.rootSource.normalizedSource === rootAfter &&
          publication.graph.nodes.find(node => node.documentId === `file://${libraryPath}`)?.source.normalizedSource === oldLibrary;
      })).toHaveLength(0);
    } finally {
      restoreReadFile?.();
      observation.dispose();
      host.dispose();
    }
  });

  it("does not let a later-completing older saved observation replace the latest one", async () => {
    const rootPath = "/workspace/issue-1745-observation-root.nui";
    const libraryPath = "/workspace/issue-1745-observation-library.nui";
    const librarySourceFor = (endX: number) => [
      "nui 1",
      "export module Panel() {",
      `  line Waist = segment(start: (0, 0), end: (${endX}, 0))`,
      "  export { Waist: Waist }",
      "}"
    ].join("\n");
    const oldLibrary = librarySourceFor(10);
    const newLibrary = librarySourceFor(20);
    const rootSource = [
      "nui 1",
      'import "./issue-1745-observation-library.nui" as lib',
      "instance Bodice = lib::Panel()"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(oldLibrary));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];
    const host = new VscodeMultiDocumentHost();
    const savedFileChanged = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
      "savedFileChanged"
    );
    const phases: Array<{ name: string; documentUri: string }> = [];
    const observation = observeVscodeMultiDocumentGraphPhases(event => phases.push(event));
    let restoreReadFile: (() => void) | undefined;
    host.start();
    try {
      const rootUri = root.uri.toString();
      await vi.waitFor(() => expect(latestCurrentGraphFor(rootUri)?.nodes).toHaveLength(2));
      const initialBuildCount = phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri).length;
      const oldBytes = encoder.encode(oldLibrary);
      let releaseRead!: (bytes: Uint8Array) => void;
      let markReadStarted!: () => void;
      const deferredRead = new Promise<Uint8Array>(resolve => { releaseRead = resolve; });
      const readStarted = new Promise<void>(resolve => { markReadStarted = resolve; });
      let deferNextLibraryRead = true;
      const readFileSpy = vi.spyOn(vscode.workspace.fs, "readFile").mockImplementation(async uri => {
        if (uri.fsPath === libraryPath && deferNextLibraryRead) {
          deferNextLibraryRead = false;
          markReadStarted();
          return deferredRead;
        }
        const bytes = mocks.files.get(uri.fsPath);
        if (!bytes) throw new Error(`missing ${uri.fsPath}`);
        return bytes;
      });
      restoreReadFile = () => readFileSpy.mockRestore();

      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));
      const oldObservation = savedFileChanged.mock.results.at(-1)?.value;
      await readStarted;
      mocks.files.set(libraryPath, encoder.encode(newLibrary));
      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));
      const latestObservation = savedFileChanged.mock.results.at(-1)?.value;
      await latestObservation;
      await vi.waitFor(() => {
        const dependency = latestCurrentGraphFor(rootUri)?.nodes.find(node =>
          node.documentId === `file://${libraryPath}`
        );
        expect(dependency?.source).toMatchObject({
          kind: "dependency-saved",
          normalizedSource: newLibrary
        });
      });
      const latestPublication = latestCurrentPublicationFor(rootUri)!;
      releaseRead(oldBytes);
      await oldObservation;

      expect(latestCurrentPublicationFor(rootUri)).toBe(latestPublication);
      expect(phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri))
        .toHaveLength(initialBuildCount + 1);
    } finally {
      restoreReadFile?.();
      observation.dispose();
      host.dispose();
    }
  });

  it("publishes the single-root Canvas-open fixture as a current dependency-free graph", async () => {
    const fixtureDirectory = join(process.cwd(), "performance/fixtures/canvas-open-v1");
    const rootPath = "/workspace/canvas-open-single-root.nui";
    const rootSource = readFileSync(join(fixtureDirectory, "single-root.nui"), "utf8");
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];
    const phaseEvents: Array<{ name: string; documentUri: string; documentVersion: number; sourceRevision: number; graphRevision: number | null; atMs: number }> = [];
    const phaseObservation = observeVscodeMultiDocumentGraphPhases((event) => phaseEvents.push(event));
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const document = root as unknown as vscode.TextDocument;
      const rootUri = root.uri.toString();
      await vi.waitFor(() => expect(latestCurrentPublicationFor(rootUri)?.graph.valid).toBe(true));
      expect(host.canvasOpenMeasurementAuthorityFor(document)).toMatchObject({
        documentVersion: root.version,
        rootDocumentId: rootUri,
        dependencyCount: 0,
        resolvedImportCount: 0,
        graphValid: true
      });
      expect(phaseEvents.map((event) => event.name)).toEqual(["graphBuildStarted", "currentGraphPrepared"]);
      expect(phaseEvents[0]).toMatchObject({ documentUri: rootUri, documentVersion: root.version });
      expect(phaseEvents[1]).toMatchObject({
        documentUri: rootUri,
        documentVersion: root.version,
        sourceRevision: phaseEvents[0]?.sourceRevision,
        graphRevision: expect.any(Number)
      });
      expect(phaseEvents[1]!.atMs).toBeGreaterThanOrEqual(phaseEvents[0]!.atMs);
    } finally {
      phaseObservation.dispose();
      host.dispose();
    }
  });

  it("prepares the imported Canvas-open fixture through the saved graph and Rust-eligible runtime path", async () => {
    const fixtureDirectory = join(process.cwd(), "performance/fixtures/canvas-open-v1");
    const rootPath = "/workspace/canvas-open-imported.nui";
    const rootSource = readFileSync(join(fixtureDirectory, "imported-root.nui"), "utf8");
    const librarySource = readFileSync(join(fixtureDirectory, "panel-library.nui"), "utf8");
    mocks.files.set("/workspace/panel-library.nui", encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const document = root as unknown as vscode.TextDocument;
      const rootUri = root.uri.toString();
      await vi.waitFor(() => {
        const runtime = latestCurrentPublicationFor(rootUri)?.canvasRuntime;
        expect(runtime?.preparedRustEvaluation.rustEligible).toBe(true);
        expect(runtime?.preparedRustEvaluation.input.elements.length).toBeGreaterThanOrEqual(1000);
      });
      const publication = latestCurrentPublicationFor(rootUri);
      expect(publication?.graph.valid).toBe(true);
      expect(host.canvasOpenMeasurementAuthorityFor(document)).toMatchObject({
        documentVersion: root.version,
        rootDocumentId: rootUri,
        dependencyCount: 1,
        resolvedImportCount: 1,
        graphValid: true
      });
    } finally {
      host.dispose();
    }
  });

  it("exposes only the exact current root graph identity for Canvas-open validation", async () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const root = documentFor("/workspace/canvas-open-authority.nui", source);
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const document = root as unknown as vscode.TextDocument;
      const rootUri = root.uri.toString();
      await vi.waitFor(() => expect(latestCurrentPublicationFor(rootUri)?.graph.valid).toBe(true));

      const authority = host.canvasOpenMeasurementAuthorityFor(document);
      expect(authority).toMatchObject({
        documentVersion: root.version,
        rootDocumentId: rootUri,
        graphRevision: latestCurrentPublicationFor(rootUri)?.graph.revision,
        sourceRevision: latestCurrentPublicationFor(rootUri)?.graph.rootSource.sourceRevision,
        dependencyCount: 0,
        resolvedImportCount: 0,
        graphValid: true
      });
      root.version += 1;
      expect(host.canvasOpenMeasurementAuthorityFor(document)).toBeNull();
    } finally {
      host.dispose();
    }
  });

  it.each(["A", "B", "D", "E", "F"] as const)("publishes drawable Rust input for saved imported-record case %s", async (testCase) => {
    const rootPath = `/workspace/issue-1609-${testCase.toLowerCase()}.nui`;
    const libraryPath = "/workspace/record-settings-lib.nui";
    const rootSource = issue1609RootSourceFor(testCase);
    mocks.files.set(libraryPath, encoder.encode(issue1609LibrarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const rootUri = root.uri.toString();
    await vi.waitFor(() => {
      const publication = latestCurrentPublicationFor(rootUri);
      expect(publication?.graph.valid).toBe(true);
      expect(publication?.canvasRuntime).toBeDefined();
    });

    const publication = latestCurrentPublicationFor(rootUri);
    const runtime = publication?.canvasRuntime;
    expect(publication?.documentVersion).toBe(root.version);
    expect(publication?.graph.rootDocumentId).toBe(rootUri);
    expect(publication?.graph.rootSource).toMatchObject({
      kind: "root-current",
      documentId: rootUri,
      normalizedSource: rootSource
    });
    const libraryNode = publication?.graph.nodes.find((node) => node.documentId === `file://${libraryPath}`);
    expect(libraryNode?.publicEntries).toEqual(expect.arrayContaining([
      expect.objectContaining({
        name: "SeamSettings",
        family: "record",
        identity: expect.objectContaining({ documentId: `file://${libraryPath}` })
      })
    ]));

    const expectedElementName = testCase === "A" || testCase === "B" ? "Seam" : "Control";
    const expectedLabel = testCase === "A" || testCase === "B" ? "seam width = ${seam_width}" : "control = 50";
    expect(runtime?.preparedRustEvaluation.rustEligible).toBe(true);
    expect(runtime?.preparedRustEvaluation.input.elements).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "line", name: expectedElementName }),
      expect.objectContaining({ type: "text", text: expectedLabel })
    ]));
    expect(runtime?.graphRevision).toBe(publication?.graph.revision);
    expect(runtime?.rootDocumentId).toBe(rootUri);
    if (testCase === "B") {
      expect(runtime?.identityOnly).toBe(true);
      expect(runtime?.rootOnly).not.toBe(true);
    } else {
      expect(runtime?.rootOnly).toBe(true);
      expect(runtime?.identityOnly).not.toBe(true);
      expect(runtime?.modulePresentation.origins).toEqual([]);
      expect(runtime?.modulePresentation.instanceBaseGeometrySnapshots).toEqual([]);
      expect(runtime?.modulePresentation.revealMaterialization).toBeUndefined();
      expect(runtime?.modulePresentation.sourceEditing?.sourceText).toBe(rootSource);
    }
    host.dispose();
  });

  it("classifies a root-only record dependency by its defining identity through a saved re-export", async () => {
    const rootPath = "/workspace/reexport-record-root.nui";
    const facadePath = "/workspace/record-facade.nui";
    const definitionPath = "/workspace/record-definition.nui";
    const rootSource = [
      "nui 1",
      'import "./record-facade.nui" as lib',
      "const settings: lib::SeamSettings? = none",
      "line Control = segment(start: (0, 0), end: (50, 0))",
      'text = label(text: "control = 50", anchor: (0, 20), size: 6)'
    ].join("\n");
    const facadeSource = [
      "nui 1",
      'import "./record-definition.nui" as types',
      "export types::SeamSettings"
    ].join("\n");
    const definitionSource = [
      "nui 1",
      "export record SeamSettings(width: number, cornerAngle: number)"
    ].join("\n");
    mocks.files.set(facadePath, encoder.encode(facadeSource));
    mocks.files.set(definitionPath, encoder.encode(definitionSource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];
    mocks.findFiles.mockResolvedValue([
      root.uri,
      vscode.Uri.file(facadePath),
      vscode.Uri.file(definitionPath)
    ]);

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const rootUri = root.uri.toString();
    await vi.waitFor(() => {
      const publication = latestCurrentPublicationFor(rootUri);
      expect(publication?.graph.nodes).toHaveLength(3);
      expect(publication?.canvasRuntime?.rootOnly).toBe(true);
    });

    const publication = latestCurrentPublicationFor(rootUri);
    const runtime = publication?.canvasRuntime;
    const definitionNode = publication?.graph.nodes.find((node) => node.documentId === `file://${definitionPath}`);
    expect(definitionNode?.publicEntries).toEqual(expect.arrayContaining([
      expect.objectContaining({
        name: "SeamSettings",
        family: "record",
        identity: expect.objectContaining({ documentId: `file://${definitionPath}` })
      })
    ]));
    expect(runtime?.rootOnly).toBe(true);
    expect(runtime?.identityOnly).not.toBe(true);
    expect(runtime?.rootDocumentId).toBe(rootUri);
    expect(runtime?.preparedRustEvaluation.input.elements).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "line", name: "Control" }),
      expect.objectContaining({ type: "text", text: "control = 50" })
    ]));
    expect(runtime?.modulePresentation.origins).toEqual([]);
    expect(runtime?.modulePresentation.revealMaterialization).toBeUndefined();
    host.dispose();
  });

  it("leaves quality lint unprojected but available from exact-current root semantics", async () => {
    const rootPath = "/workspace/root.nui";
    const dependencyPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "module Private() {",
      "}",
      "instance Use = lib::Public()"
    ].join("\n");
    const dependencySource = [
      "nui 1",
      "export module Public() {",
      "}"
    ].join("\n");
    mocks.files.set(dependencyPath, encoder.encode(dependencySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();

    await vi.waitFor(() => {
      const state = host.diagnosticsStateFor(root);
      expect(state.status).toBe("current");
      if (state.status !== "current") return;
      expect(state.owner).toBe("multi-document");
      if (state.owner !== "multi-document") return;
      expect(state.snapshot.diagnostics.some(diagnostic => diagnostic.code === "unused-private-module")).toBe(false);
      expect(state.snapshot.compiled).not.toBeNull();
      expect(analyzeDslLintDiagnostics(state.snapshot.compiled!)).toEqual([
        expect.objectContaining({
          code: "unused-private-module",
          physicalSpan: expect.objectContaining({
            segments: [{
              from: rootSource.indexOf("Private"),
              to: rootSource.indexOf("Private") + "Private".length
            }]
          })
        })
      ]);
    });

    const state = host.diagnosticsStateFor(root);
    if (state.status !== "current" || state.owner !== "multi-document") throw new Error("missing current multi-document diagnostics");
    expect(state.snapshot.diagnostics.filter((diagnostic) => diagnostic.code?.startsWith("unused-") &&
      diagnostic.location.source.kind === "dependency-saved")).toEqual([]);
    host.dispose();
  });

  it.each(["normal", "main", "formal-output"] as const)(
    "#2263 S1 keeps example-only import usage in the %s diagnostic projection",
    async purpose => {
      const path = "/workspace/issue2263/";
      const normalSource = [
        "nui 1", 'import "./lib.nui" as bangLib', 'import "./other.nui" as unused',
        "export module Expression() {", "  line L = segment(start: (0, 0), end: (10, 0))", "}",
        "example {", "  namespace face {", "    instance bang = bangLib::Bang()", "  }", "}"
      ].join("\n");
      const mainSource = ["nui 1", 'import "./normal.nui" as faceParts', "instance expression = faceParts::Expression()"].join("\n");
      mocks.files.set(path + "normal.nui", encoder.encode(normalSource));
      mocks.files.set(path + "lib.nui", encoder.encode("nui 1\nexport module Bang() {\n}"));
      mocks.files.set(path + "other.nui", encoder.encode("nui 1\nexport module Other() {\n}"));
      const root = purpose === "main" ? documentFor(path + "main.nui", mainSource) :
        documentFor(path + "normal.nui", normalSource);
      mocks.textDocuments = [root];
      const host = createVscodeModuleMultiDocumentHost();
      host.start();
      try {
        await vi.waitFor(() => {
          expect(host.diagnosticsStateFor(root))
            .toMatchObject({ status: "current", owner: "multi-document", documentVersion: root.version });
        });
        const state = host.diagnosticsStateFor(root);
        if (state.status !== "current" || state.owner !== "multi-document") throw new Error("missing current diagnostics");
        const snapshot = purpose === "formal-output" ? state.snapshot.formalOutput : state.snapshot;
        if (!snapshot) throw new Error("missing formal-output snapshot");
        expect(snapshot.graph.valid).toBe(true);
        expect(snapshot.documentVersion).toBe(root.version);
        const node = [...snapshot.graph.nodes.values()].find(item => String(item.documentId).endsWith("/normal.nui"));
        if (!node) throw new Error("missing normal source node");
        expect(node.artifact.source.kind).toBe(purpose === "main" ? "dependency-saved" : "root-current");
        expect(node.artifact.parsed.statements.some(item => item.kind === "example")).toBe(purpose === "normal");
        const offset = normalSource.indexOf("unused");
        const warnings = snapshot.diagnostics.filter(item => item.code === "unused-import" &&
          item.location.source.documentId === node.documentId);
        expect(warnings).toEqual([expect.objectContaining({
          severity: "warning",
          presentation: { key: "diagnostic.unused-import", parameters: { name: "unused" } },
          location: expect.objectContaining({
            source: expect.objectContaining({ kind: node.artifact.source.kind, documentId: node.documentId }),
            range: { from: offset, to: offset + "unused".length }
          })
        })]);
      } finally {
        host.dispose();
      }
    }
  );

  it("projects graph-backed unused imports through the multi-document diagnostic owner", async () => {
    const rootPath = "/workspace/root-unused-import.nui";
    const dependencyPath = "/workspace/library-unused-import.nui";
    const rootSource = [
      "nui 1",
      "import \"./library-unused-import.nui\" as library"
    ].join("\n");
    const dependencySource = [
      "nui 1",
      "export module Pocket() {",
      "}"
    ].join("\n");
    mocks.files.set(dependencyPath, encoder.encode(dependencySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();

    await vi.waitFor(() => {
      const state = host.diagnosticsStateFor(root);
      expect(state.status).toBe("current");
      if (state.status !== "current" || state.owner !== "multi-document") return;
      const diagnostic = state.snapshot.diagnostics.find((candidate) => candidate.code === "unused-import");
      expect(diagnostic).toMatchObject({
        severity: "warning",
        presentation: { key: "diagnostic.unused-import", parameters: { name: "library" } },
        location: {
          source: { kind: "root-current", documentId: root.uri.toString() },
          range: {
            from: rootSource.lastIndexOf("library"),
            to: rootSource.lastIndexOf("library") + "library".length
          }
        }
      });
      if (diagnostic) {
        expect(diagnosticTextFor(diagnostic, "en")).toBe("Import alias 'library' is not used anywhere.");
        expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe("import alias「library」はどこからも使用されていません。");
      }
    });

    host.dispose();
  });

  it("#1791 publishes the exact root member token across root edits and save, dependency saves, and reopen", async () => {
    const roles = true;
    const memberSeparator = ".";
    const geometrySeparator = "#";
    const rootPath = "/workspace/issue1791/root.nui";
    const dependencyPath = "/workspace/issue1791/lib.nui";
    const library = (exportName: string) => [
      "nui 1",
      "export module Sample() {",
      `  line ${exportName} = segment(start: (0, 0), end: (10, 10))`,
      `  export { ${exportName}: ${exportName} }`,
      "}"
    ].join("\n");
    const rootSource = (member: string) => [
      "nui 1", 'import "./lib.nui" as lib', "instance M = lib::Sample()",
      'text Note = label(text: "🧵 Missing", anchor: (0, 30), size: 4)',
      "line Preview = segment(", `  start: M${memberSeparator}${member}${geometrySeparator}start,`, "  end: (30, 10),", ")"
    ].join("\r\n");
    mocks.files.set(dependencyPath, encoder.encode(library("Side")));
    const root = documentFor(rootPath, rootSource("Side"), { version: 1 });
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost(undefined, roles);
    host.start();

    const current = (doc: TestDocument) => {
      const state = host.diagnosticsStateFor(asTextDocument(doc));
      expect(state).toMatchObject({ status: "current", owner: "multi-document", documentVersion: doc.version });
      if (state.status !== "current" || state.owner !== "multi-document") throw new Error("missing exact-current graph diagnostics");
      expect(state.snapshot.graph.rootSource.normalizedSource).toBe(doc.getText().replace(/\r\n/g, "\n"));
      return state.snapshot;
    };
    const expectGood = (doc: TestDocument) => vi.waitFor(() => {
      const state = current(doc);
      expect(state.compiled?.document).toBeTruthy();
      expect(state.diagnostics.filter(item => item.severity === "error")).toEqual([]);
    });
    const expectMissing = (doc: TestDocument) => vi.waitFor(() => {
      const snapshot = current(doc);
      const normalized = doc.getText().replace(/\r\n/g, "\n");
      const needle = `M${memberSeparator}Missing${geometrySeparator}start`;
      expect(normalized.indexOf(needle)).toBeGreaterThanOrEqual(0);
      const from = normalized.indexOf(needle) + ("M" + memberSeparator).length;
      expect(snapshot.compiled?.document).toBeFalsy();
      const matched = snapshot.diagnostics.filter(item => item.code === "module-undefined-export");
      expect(matched).toMatchObject([{
        severity: "error",
        location: {
          source: {
            kind: "root-current", documentId: doc.uri.toString(),
            sourceRevision: snapshot.graph.rootSource.sourceRevision
          },
          range: { from, to: from + "Missing".length }
        }
      }]);
      expect(normalized.slice(matched[0]!.location.range.from, matched[0]!.location.range.to)).toBe("Missing");
      return snapshot.graphRevision;
    });
    const saveDependency = (exportName: string, version: number) => {
      const source = library(exportName);
      mocks.files.set(dependencyPath, encoder.encode(source));
      const saved = documentFor(dependencyPath, source, { version });
      for (const listener of mocks.saveListeners) listener(saved);
    };

    try {
      await expectGood(root);
      const edited = documentFor(rootPath, rootSource("Missing"), { version: 2, dirty: true });
      mocks.textDocuments = [edited];
      for (const listener of mocks.changeListeners) listener({ document: edited });
      const errorGraph = await expectMissing(edited);
      saveDependency("Missing", 2); // Same root version, new dependency fingerprint.
      await expectGood(edited);
      expect(current(edited).graphRevision).toBeGreaterThan(errorGraph);
      saveDependency("Side", 3);
      await expectMissing(edited);

      // Persist the invalid root itself, as VS Code does before emitting save.
      const readFile = vi.mocked(vscode.workspace.fs.readFile);
      const readsBeforeRootSave = readFile.mock.calls.length;
      mocks.files.set(rootPath, encoder.encode(edited.getText()));
      edited.isDirty = false;
      for (const listener of mocks.saveListeners) listener(edited);
      await vi.waitFor(() => expect(readFile.mock.calls.slice(readsBeforeRootSave))
        .toContainEqual([expect.objectContaining({ fsPath: rootPath })]));
      const savedBytes = mocks.files.get(rootPath);
      if (!savedBytes) throw new Error("missing persisted invalid root");
      const savedSource = new TextDecoder().decode(savedBytes);
      expect(savedSource).toBe(edited.getText());
      await expectMissing(edited);

      mocks.textDocuments = [];
      for (const listener of mocks.closeListeners) listener(edited);
      const reopened = documentFor(rootPath, savedSource, { version: 1 });
      mocks.textDocuments = [reopened];
      for (const listener of mocks.openListeners) listener(reopened);
      await expectMissing(reopened);
      const recovered = documentFor(rootPath, rootSource("Side"), { version: 2 });
      mocks.textDocuments = [recovered];
      for (const listener of mocks.changeListeners) listener({ document: recovered });
      await expectGood(recovered);
    } finally {
      host.dispose();
    }
  });

  it("#1849 verifies the rebuilt root while another importer is still rebuilding", async () => {
    const libraryPath = "/workspace/pick-shared-save/library.nui";
    const library = (x: number) => `nui 1\nexport module Panel() {\n  line Waist = segment(start: (0, 0), end: (${x}, 0))\n  export { Waist: Waist }\n}`;
    const source = 'nui 1\nimport "./library.nui" as lib\ninstance Body = lib::Panel()';
    const roots = ["a", "b"].map(name => documentFor(`/workspace/pick-shared-save/${name}.nui`, source));
    const dependency = documentFor(libraryPath, library(10));
    mocks.files.set(libraryPath, encoder.encode(library(10)));
    mocks.textDocuments = roots;
    const host = createVscodeModuleMultiDocumentHost();
    const lifecycle = host as unknown as {
      activateRoot(document: TestDocument): Promise<void>;
      savedFileChanged(uri: TestUri, kind: "change"): Promise<void>;
    };
    const activate = lifecycle.activateRoot.bind(lifecycle);
    let allowSecond!: () => void;
    const secondGate = new Promise<void>(resolve => { allowSecond = resolve; });
    const rebuilding: TestDocument[] = [];
    let changing = false;
    const rootBuild = vi.spyOn(lifecycle, "activateRoot").mockImplementation(document => {
      if (changing) {
        rebuilding.push(document);
        if (rebuilding.length === 2) return secondGate.then(() => activate(document));
      }
      return activate(document);
    });
    let save: Promise<void> | undefined;
    try {
      host.start();
      await Promise.all(rootBuild.mock.results.map(result => result.value));
      const before = new Map(roots.map(document => [document, latestCurrentPublicationFor(document.uri.toString())?.graph.revision]));
      expect([...before.values()].every(revision => revision !== undefined)).toBe(true);
      changing = true;
      mocks.files.set(libraryPath, encoder.encode(library(25)));
      save = lifecycle.savedFileChanged(dependency.uri, "change");
      await vi.waitFor(() => expect(rebuilding).toHaveLength(2));
      const [ready, blocked] = rebuilding;
      const next = host.diagnosticsStateFor(asTextDocument(ready!));
      if (next.status !== "current" || next.owner !== "multi-document") throw new Error("First root did not rebuild");
      expect(next.snapshot.graphRevision).not.toBe(before.get(ready!));
      expect(host.diagnosticsStateFor(asTextDocument(blocked!)).status).not.toBe("current");
      expect(host.hasPendingSavedPickGraphObservation(next.snapshot)).toBe(false);
      const isCurrent = await host.verifySavedPickGraph(asTextDocument(ready!), next.snapshot);
      expect(isCurrent?.()).toBe(true);
      expect(host.diagnosticsStateFor(asTextDocument(blocked!)).status).not.toBe("current");
    } finally {
      allowSecond();
      await save;
      rootBuild.mockRestore();
      host.dispose();
    }
  });

  it("keeps dependencies disk-authoritative and rebuilds importing roots after a saved dependency watch change", async () => {
    const rootPath = "/workspace/root.nui";
    const dependencyPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as library"
    ].join("\n");
    const savedDependency = [
      "nui 1",
      "// saved dependency"
    ].join("\n");
    const dirtyDependency = [
      "nui 1",
      "// dirty editor buffer must not replace graph authority"
    ].join("\n");

    mocks.files.set(dependencyPath, encoder.encode(savedDependency));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = new VscodeMultiDocumentHost();
    host.start();
    const rootUri = root.uri.toString();

    await vi.waitFor(() => {
      expect(latestCurrentGraphFor(rootUri)?.nodes).toHaveLength(2);
    });

    const initialGraph = latestCurrentGraphFor(rootUri);
    const initialDependency = initialGraph?.nodes.find((node) => node.documentId === "file:///workspace/library.nui");
    expect(initialDependency?.source).toMatchObject({
      kind: "dependency-saved",
      normalizedSource: savedDependency
    });

    const dirty = documentFor(dependencyPath, dirtyDependency, { dirty: true });
    mocks.textDocuments.push(dirty);
    const rootPublicationCountBeforeOpen = currentPublicationsFor(rootUri).length;
    for (const listener of mocks.openListeners) listener(dirty);

    await vi.waitFor(() => {
      expect(currentPublicationsFor(rootUri).length).toBeGreaterThan(rootPublicationCountBeforeOpen);
    });
    const graphWithDirtyOpenDependency = latestCurrentGraphFor(rootUri);
    const dirtyProjectedDependency = graphWithDirtyOpenDependency?.nodes.find(
      (node) => node.documentId === "file:///workspace/library.nui"
    );
    expect(dirtyProjectedDependency?.source).toMatchObject({
      kind: "dependency-saved",
      normalizedSource: savedDependency
    });

    const nextSavedDependency = [
      "nui 1",
      "// changed on disk"
    ].join("\n");
    mocks.files.set(dependencyPath, encoder.encode(nextSavedDependency));
    const rootPublicationCountBeforeWatch = currentPublicationsFor(rootUri).length;
    mocks.watcherChangeListeners[0]?.(dirty.uri);

    await vi.waitFor(() => {
      expect(currentPublicationsFor(rootUri).length).toBeGreaterThan(rootPublicationCountBeforeWatch);
      const latest = latestCurrentGraphFor(rootUri);
      const dependency = latest?.nodes.find((node) => node.documentId === "file:///workspace/library.nui");
      expect(dependency?.source).toMatchObject({
        kind: "dependency-saved",
        normalizedSource: nextSavedDependency
      });
    });

    host.dispose();
    expect(mocks.watcherDispose).toHaveBeenCalledOnce();
  });

  it("rebuilds only importers whose installed saved fingerprint is stale", async () => {
    const libraryPath = "/workspace/issue-1745-mixed-library.nui";
    const oldImporterPath = "/workspace/issue-1745-old-importer.nui";
    const freshImporterPath = "/workspace/issue-1745-fresh-importer.nui";
    const unrelatedPath = "/workspace/issue-1745-mixed-unrelated.nui";
    const oldLibrary = [
      "nui 1",
      "/// @en",
      "/// Original documentation.",
      "export module Panel() {",
      "  line Waist = segment(start: (0, 0), end: (10, 0))",
      "  export { Waist: Waist }",
      "}"
    ].join("\n");
    const newLibrary = oldLibrary.replace("Original documentation.", "Updated documentation.");
    const importerSource = [
      "nui 1",
      'import "./issue-1745-mixed-library.nui" as lib',
      "instance Bodice = lib::Panel()"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(oldLibrary));
    const oldImporter = documentFor(oldImporterPath, importerSource);
    const unrelated = documentFor(unrelatedPath, "nui 1\npoint Control = coordinate(x: 1, y: 2)");
    mocks.textDocuments = [oldImporter, unrelated];
    const host = new VscodeMultiDocumentHost();
    const savedFileChanged = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
      "savedFileChanged"
    );
    const phaseEvents: Array<{ name: string; documentUri: string }> = [];
    const observation = observeVscodeMultiDocumentGraphPhases(event => phaseEvents.push(event));
    host.start();
    try {
      const oldImporterUri = oldImporter.uri.toString();
      const unrelatedUri = unrelated.uri.toString();
      await vi.waitFor(() => {
        expect(latestCurrentGraphFor(oldImporterUri)?.nodes).toHaveLength(2);
        expect(latestCurrentPublicationFor(unrelatedUri)?.graph.valid).toBe(true);
      });
      const oldBefore = latestCurrentPublicationFor(oldImporterUri)!;
      const unrelatedBefore = latestCurrentPublicationFor(unrelatedUri)!;

      mocks.files.set(libraryPath, encoder.encode(newLibrary));
      const freshImporter = documentFor(freshImporterPath, importerSource);
      mocks.textDocuments.push(freshImporter);
      for (const listener of mocks.openListeners) listener(freshImporter);
      const freshImporterUri = freshImporter.uri.toString();
      await vi.waitFor(() => {
        const dependency = latestCurrentGraphFor(freshImporterUri)?.nodes.find(node =>
          node.documentId === `file://${libraryPath}`
        );
        expect(dependency?.source).toMatchObject({
          kind: "dependency-saved",
          normalizedSource: newLibrary
        });
      });
      const freshBefore = latestCurrentPublicationFor(freshImporterUri)!;
      const oldBuilds = phaseEvents.filter(event => event.name === "graphBuildStarted" && event.documentUri === oldImporterUri).length;
      const freshBuilds = phaseEvents.filter(event => event.name === "graphBuildStarted" && event.documentUri === freshImporterUri).length;
      const unrelatedBuilds = phaseEvents.filter(event => event.name === "graphBuildStarted" && event.documentUri === unrelatedUri).length;

      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));
      await savedFileChanged.mock.results.at(-1)?.value;
      await vi.waitFor(() => {
        const dependency = latestCurrentGraphFor(oldImporterUri)?.nodes.find(node =>
          node.documentId === `file://${libraryPath}`
        );
        expect(dependency?.source).toMatchObject({
          kind: "dependency-saved",
          normalizedSource: newLibrary
        });
      });

      expect(latestCurrentPublicationFor(oldImporterUri)?.graph.revision).not.toBe(oldBefore.graph.revision);
      expect(latestCurrentPublicationFor(freshImporterUri)).toBe(freshBefore);
      expect(latestCurrentPublicationFor(unrelatedUri)).toBe(unrelatedBefore);
      expect(phaseEvents.filter(event => event.name === "graphBuildStarted" && event.documentUri === oldImporterUri)).toHaveLength(oldBuilds + 1);
      expect(phaseEvents.filter(event => event.name === "graphBuildStarted" && event.documentUri === freshImporterUri)).toHaveLength(freshBuilds);
      expect(phaseEvents.filter(event => event.name === "graphBuildStarted" && event.documentUri === unrelatedUri)).toHaveLength(unrelatedBuilds);
    } finally {
      observation.dispose();
      host.dispose();
    }
  });

  it("direct saved freshness retires only roots whose installed dependency fingerprint is stale", async () => {
    const libraryPath = "/workspace/issue-1745-direct-freshness-library.nui";
    const oldLibrary = [
      "nui 1",
      "export module Panel() {",
      "  line Waist = segment(start: (3, 9), end: (13, 9))",
      "  export { Waist: Waist }",
      "}"
    ].join("\n");
    const newLibrary = oldLibrary.replace("(13, 9)", "(23, 9)");
    const importerSource = [
      "nui 1",
      'import "./issue-1745-direct-freshness-library.nui" as lib',
      "instance Bodice = lib::Panel()"
    ].join("\n");
    const oldImporter = documentFor("/workspace/issue-1745-direct-freshness-old.nui", importerSource);
    const dependencyRoot = documentFor(libraryPath, oldLibrary);
    const unrelated = documentFor("/workspace/issue-1745-direct-freshness-unrelated.nui", "nui 1\npoint Marker = coordinate(x: 1, y: 2)");
    mocks.files.set(libraryPath, encoder.encode(oldLibrary));
    mocks.textDocuments = [oldImporter, dependencyRoot, unrelated];
    const host = createVscodeModuleMultiDocumentHost();
    const observation = observeVscodeMultiDocumentGraphPhases(() => undefined);
    host.start();
    let releaseDirectRead!: (bytes: Uint8Array) => void;
    let markDirectReadStarted!: () => void;
    const deferredDirectRead = new Promise<Uint8Array>(resolve => { releaseDirectRead = resolve; });
    const directReadStarted = new Promise<void>(resolve => { markDirectReadStarted = resolve; });
    let deferDirectRead = false;
    let directCheck: Promise<boolean> | undefined;
    let restoreReadFile: (() => void) | undefined;
    try {
      const oldUri = oldImporter.uri.toString();
      const dependencyUri = dependencyRoot.uri.toString();
      const unrelatedUri = unrelated.uri.toString();
      await vi.waitFor(() => {
        expect(latestCurrentGraphFor(oldUri)?.nodes).toHaveLength(2);
        expect(latestCurrentPublicationFor(dependencyUri)?.graph.valid).toBe(true);
        expect(latestCurrentPublicationFor(unrelatedUri)?.graph.valid).toBe(true);
      });
      const oldState = host.diagnosticsStateFor(oldImporter as unknown as vscode.TextDocument);
      if (oldState.status !== "current" || oldState.owner !== "multi-document") throw new Error("missing saved graph");

      mocks.files.set(libraryPath, encoder.encode(newLibrary));
      deferDirectRead = true;
      const readFileSpy = vi.spyOn(vscode.workspace.fs, "readFile").mockImplementation(async uri => {
        if (uri.fsPath === libraryPath && deferDirectRead) {
          deferDirectRead = false;
          markDirectReadStarted();
          return deferredDirectRead;
        }
        const bytes = mocks.files.get(uri.fsPath);
        if (!bytes) throw new Error(`missing ${uri.fsPath}`);
        return bytes;
      });
      restoreReadFile = () => readFileSpy.mockRestore();
      directCheck = host.isSavedGraphSnapshotCurrent(oldImporter as unknown as vscode.TextDocument, oldState.snapshot);
      await directReadStarted;

      const freshImporter = documentFor("/workspace/issue-1745-direct-freshness-fresh.nui", importerSource);
      mocks.textDocuments.push(freshImporter);
      for (const listener of mocks.openListeners) listener(freshImporter);
      const freshUri = freshImporter.uri.toString();
      await vi.waitFor(() => {
        expect(latestCurrentGraphFor(freshUri)?.nodes.find(node => node.documentId === `file://${libraryPath}`)?.source)
          .toMatchObject({ kind: "dependency-saved", normalizedSource: newLibrary });
      });

      const freshBefore = latestCurrentPublicationFor(freshUri)!;
      const dependencyBefore = latestCurrentPublicationFor(dependencyUri)!;
      const unrelatedBefore = latestCurrentPublicationFor(unrelatedUri)!;
      releaseDirectRead(encoder.encode(newLibrary));
      expect(await directCheck).toBe(false);
      await vi.waitFor(() => {
        const dependency = latestCurrentGraphFor(oldUri)?.nodes.find(node => node.documentId === `file://${libraryPath}`);
        expect(dependency?.source).toMatchObject({ kind: "dependency-saved", normalizedSource: newLibrary });
      });

      expect(latestCurrentPublicationFor(freshUri)?.graph.revision).toBe(freshBefore.graph.revision);
      expect(latestCurrentPublicationFor(dependencyUri)?.graph.revision).toBe(dependencyBefore.graph.revision);
      expect(latestCurrentPublicationFor(unrelatedUri)?.graph.revision).toBe(unrelatedBefore.graph.revision);
      expect(latestCurrentGraphFor(oldUri)?.nodes.find(node => node.documentId === `file://${libraryPath}`)?.source)
        .toMatchObject({ kind: "dependency-saved", normalizedSource: newLibrary });
      expect(latestCurrentGraphFor(freshUri)?.nodes.find(node => node.documentId === `file://${libraryPath}`)?.source)
        .toMatchObject({ kind: "dependency-saved", normalizedSource: newLibrary });
      const oldAfter = host.diagnosticsStateFor(oldImporter as unknown as vscode.TextDocument);
      const freshAfter = host.diagnosticsStateFor(freshImporter as unknown as vscode.TextDocument);
      if (oldAfter.status !== "current" || oldAfter.owner !== "multi-document" || !oldAfter.snapshot.compiled ||
        freshAfter.status !== "current" || freshAfter.owner !== "multi-document" || !freshAfter.snapshot.compiled) {
        throw new Error("expected current importer compilations after direct freshness recovery");
      }
      const importedGeometry = (compiled: NonNullable<typeof oldAfter.snapshot.compiled>) => {
        if (!isLastGoodDslDocument(compiled)) throw new Error("expected valid imported geometry");
        return [...evaluateElements(
          compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
        ).computedGeometry.values()];
      };
      expect(importedGeometry(oldAfter.snapshot.compiled).some(element =>
        element.kind === "line" && element.end.x === 23 && element.end.y === 9
      )).toBe(true);
      expect(importedGeometry(freshAfter.snapshot.compiled).some(element =>
        element.kind === "line" && element.end.x === 23 && element.end.y === 9
      )).toBe(true);
      expect(oldAfter.snapshot.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      expect(freshAfter.snapshot.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    } finally {
      releaseDirectRead(encoder.encode(newLibrary));
      restoreReadFile?.();
      await directCheck?.catch(() => false);
      observation.dispose();
      host.dispose();
    }
  });

  it("adopts a saved symlink target transition without rebuilding independent imports of the old target", async () => {
    const directory = mkdtempSync(join(tmpdir(), "nuinuiCAD-issue-1745-symlink-"));
    const rootPath = join(directory, "alias-importer.nui");
    const directRootPath = join(directory, "direct-old-importer.nui");
    const aliasPath = join(directory, "alias.nui");
    const oldLibraryPath = join(directory, "target-a.nui");
    const newLibraryPath = join(directory, "target-b.nui");
    const librarySource = (endX: number) => [
      "nui 1",
      "export module Panel() {",
      `  line Waist = segment(start: (3, 9), end: (${endX}, 9))`,
      "  export { Waist: Waist }",
      "}"
    ].join("\n");
    const oldLibrary = librarySource(13);
    const newLibrary = librarySource(23);
    writeFileSync(oldLibraryPath, oldLibrary);
    writeFileSync(newLibraryPath, newLibrary);
    symlinkSync(oldLibraryPath, aliasPath);
    const aliasSource = ["nui 1", 'import "./alias.nui" as lib', "instance Bodice = lib::Panel()"].join("\n");
    const directSource = ["nui 1", 'import "./target-a.nui" as lib', "instance Bodice = lib::Panel()"].join("\n");
    let rootSource = aliasSource;
    const root = documentFor(rootPath, () => rootSource);
    const directRoot = documentFor(directRootPath, directSource);
    mocks.files.set(aliasPath, encoder.encode(oldLibrary));
    mocks.files.set(oldLibraryPath, encoder.encode(oldLibrary));
    mocks.files.set(newLibraryPath, encoder.encode(newLibrary));
    mocks.textDocuments = [root, directRoot];
    const host = createVscodeModuleMultiDocumentHost();
    const activateRoot = vi.spyOn(
      host as unknown as { activateRoot: (document: vscode.TextDocument) => Promise<void> },
      "activateRoot"
    );
    const savedFileChanged = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
      "savedFileChanged"
    );
    const phaseEvents: Array<{ name: string; documentUri: string }> = [];
    const observation = observeVscodeMultiDocumentGraphPhases(event => phaseEvents.push(event));
    host.start();
    let releaseOldRead: ((bytes: Uint8Array) => void) | undefined;
    let readStartedResolve: (() => void) | undefined;
    let deferredReadStarted: Promise<void> | undefined;
    let restoreReadFile: (() => void) | undefined;
    let staleBuild: Promise<void> | undefined;
    try {
      const rootUri = root.uri.toString();
      const directUri = directRoot.uri.toString();
      const oldTargetId = canonicalVscodeDocumentId(vscode.Uri.file(oldLibraryPath));
      const newTargetId = canonicalVscodeDocumentId(vscode.Uri.file(newLibraryPath));
      await vi.waitFor(() => {
        expect(latestCurrentGraphFor(rootUri)?.nodes.find(node => node.documentId === String(oldTargetId))?.source)
          .toMatchObject({ kind: "dependency-saved", normalizedSource: oldLibrary });
        expect(latestCurrentGraphFor(directUri)?.nodes.find(node => node.documentId === String(oldTargetId))?.source)
          .toMatchObject({ kind: "dependency-saved", normalizedSource: oldLibrary });
      });
      const directBefore = latestCurrentPublicationFor(directUri)!;
      const aliasBefore = latestCurrentPublicationFor(rootUri)!;

      let deferAliasRead = true;
      const deferredRead = new Promise<Uint8Array>(resolve => { releaseOldRead = resolve; });
      deferredReadStarted = new Promise<void>(resolve => { readStartedResolve = resolve; });
      const readFileSpy = vi.spyOn(vscode.workspace.fs, "readFile").mockImplementation(async target => {
        if (target.fsPath === aliasPath && deferAliasRead) {
          deferAliasRead = false;
          readStartedResolve?.();
          return deferredRead;
        }
        const bytes = mocks.files.get(target.fsPath);
        if (!bytes) throw new Error(`missing ${target.fsPath}`);
        return bytes;
      });
      restoreReadFile = () => readFileSpy.mockRestore();
      rootSource = `${aliasSource}\n// outstanding import read`;
      root.version = 2;
      root.isDirty = true;
      mocks.changeListeners[0]?.({ document: root });
      staleBuild = activateRoot.mock.results.at(-1)?.value as Promise<void>;
      await deferredReadStarted;

      rmSync(aliasPath);
      symlinkSync(newLibraryPath, aliasPath);
      mocks.files.set(aliasPath, encoder.encode(newLibrary));
      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(aliasPath));
      const watcherEvent = savedFileChanged.mock.results.at(-1)?.value as Promise<void>;
      const knownIds = (host as unknown as { knownDocumentIdByUri: Map<string, string> }).knownDocumentIdByUri;
      await vi.waitFor(() => expect(knownIds.get(vscode.Uri.file(aliasPath).toString())).toBe(newTargetId));
      await watcherEvent;

      await vi.waitFor(() => {
        const dependency = latestCurrentGraphFor(rootUri)?.nodes.find(node => node.documentId === String(newTargetId));
        expect(dependency?.source).toMatchObject({ kind: "dependency-saved", normalizedSource: newLibrary });
      });
      expect(latestCurrentPublicationFor(rootUri)?.graph.revision).not.toBe(aliasBefore.graph.revision);
      expect(latestCurrentPublicationFor(directUri)?.graph.revision).toBe(directBefore.graph.revision);
      expect(latestCurrentGraphFor(rootUri)?.nodes.some(node => node.documentId === String(oldTargetId))).toBe(false);
      const aliasState = host.diagnosticsStateFor(root as unknown as vscode.TextDocument);
      const directState = host.diagnosticsStateFor(directRoot as unknown as vscode.TextDocument);
      if (aliasState.status !== "current" || aliasState.owner !== "multi-document" || !aliasState.snapshot.compiled ||
        directState.status !== "current" || directState.owner !== "multi-document" || !directState.snapshot.compiled) {
        throw new Error("expected current compiled importers after symlink transition");
      }
      const evaluateSnapshot = (compiled: NonNullable<typeof aliasState.snapshot.compiled>) => {
        if (!isLastGoodDslDocument(compiled)) throw new Error("expected valid imported geometry");
        return evaluateElements(
          compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
        );
      };
      const aliasGeometry = [...evaluateSnapshot(aliasState.snapshot.compiled).computedGeometry.values()];
      const directGeometry = [...evaluateSnapshot(directState.snapshot.compiled).computedGeometry.values()];
      expect(aliasGeometry.some(element => element.kind === "line" && element.end.x === 23 && element.end.y === 9)).toBe(true);
      expect(directGeometry.some(element => element.kind === "line" && element.end.x === 13 && element.end.y === 9)).toBe(true);
      expect(aliasState.snapshot.diagnostics).toEqual([]);
      expect(directState.snapshot.diagnostics).toEqual([]);
      expect(latestCurrentPublicationFor(rootUri)?.graph.rootSource.normalizedSource).toBe(rootSource);

      releaseOldRead?.(encoder.encode(oldLibrary));
      await staleBuild;
      expect(knownIds.get(vscode.Uri.file(aliasPath).toString())).toBe(newTargetId);
      expect(latestCurrentGraphFor(rootUri)?.nodes.find(node => node.documentId === String(newTargetId))?.source)
        .toMatchObject({ kind: "dependency-saved", normalizedSource: newLibrary });
      expect(latestCurrentPublicationFor(rootUri)?.graph.revision).not.toBe(aliasBefore.graph.revision);
      expect(phaseEvents.some(event => event.name === "graphBuildStarted" && event.documentUri === rootUri)).toBe(true);
    } finally {
      releaseOldRead?.(encoder.encode(oldLibrary));
      restoreReadFile?.();
      if (staleBuild) await staleBuild.catch(() => undefined);
      observation.dispose();
      host.dispose();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rechecks every dependency observation before publishing a multi-import build", async () => {
    const earlierPath = "/workspace/issue-1745-atomic-earlier.nui";
    const targetPath = "/workspace/issue-1745-atomic-target.nui";
    const firstPath = "/workspace/issue-1745-atomic-first.nui";
    const secondPath = "/workspace/issue-1745-atomic-second.nui";
    const panel = (endX: number) => [
      "nui 1",
      "export module Panel() {",
      `  line Waist = segment(start: (3, 9), end: (${endX}, 9))`,
      "  export { Waist: Waist }",
      "}"
    ].join("\n");
    const oldFirst = panel(13);
    const newFirst = panel(23);
    const second = panel(33);
    const importSource = (includeSecond: boolean) => [
      "nui 1",
      'import "./issue-1745-atomic-first.nui" as first',
      ...(includeSecond ? ['import "./issue-1745-atomic-second.nui" as second'] : []),
      "instance Bodice = first::Panel()",
      ...(includeSecond ? ["instance Sleeve = second::Panel()"] : []),
      "// Marker 1"
    ].join("\n");
    let earlierSource = importSource(false);
    let targetSource = importSource(true);
    const earlier = documentFor(earlierPath, () => earlierSource);
    const target = documentFor(targetPath, () => targetSource);
    mocks.files.set(firstPath, encoder.encode(oldFirst));
    mocks.files.set(secondPath, encoder.encode(second));
    mocks.textDocuments = [earlier, target];
    const host = createVscodeModuleMultiDocumentHost();
    const hostInternals = host as unknown as Record<string, (...args: unknown[]) => Promise<unknown>> & {
      rootByDocumentId: Map<string, { buildRequest?: { dependencyReads: Map<string, Array<{ result: Promise<unknown> }>> } }>;
    };
    const activateRoot = vi.spyOn(
      host as unknown as { activateRoot: (document: vscode.TextDocument) => Promise<void> },
      "activateRoot"
    );
    const savedFileChanged = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
      "savedFileChanged"
    );
    const phases: Array<{ name: string; documentUri: string }> = [];
    const observation = observeVscodeMultiDocumentGraphPhases(event => phases.push(event));
    let releaseEarlierRead!: (bytes: Uint8Array) => void;
    let releaseSecondObservation!: (bytes: Uint8Array) => void;
    let releaseTargetPublicationProof!: () => void;
    let markEarlierReadStarted!: () => void;
    let markTargetPublicationProofStarted!: () => void;
    let markFirstValidation!: () => void;
    const earlierRead = new Promise<Uint8Array>(resolve => { releaseEarlierRead = resolve; });
    const secondObservationRead = new Promise<Uint8Array>(resolve => { releaseSecondObservation = resolve; });
    const targetPublicationProofGate = new Promise<void>(resolve => { releaseTargetPublicationProof = resolve; });
    const earlierReadStarted = new Promise<void>(resolve => { markEarlierReadStarted = resolve; });
    const targetPublicationProofStarted = new Promise<void>(resolve => { markTargetPublicationProofStarted = resolve; });
    const firstValidation = new Promise<void>(resolve => { markFirstValidation = resolve; });
    let deferEarlierRead = false;
    let deferSecondObservation = false;
    let deferTargetPublicationProof = false;
    let targetFirstRead: Promise<unknown> | undefined;
    const targetDocumentId = canonicalVscodeDocumentId(target.uri as unknown as vscode.Uri);
    const firstDocumentId = canonicalVscodeDocumentId(vscode.Uri.file(firstPath));
    const secondDocumentId = canonicalVscodeDocumentId(vscode.Uri.file(secondPath));
    const originalProof = hostInternals.staleDependenciesForBuild.bind(host);
    const originalMatch = hostInternals.savedLoadMatchesObservation.bind(host);
    const readFile = vi.spyOn(vscode.workspace.fs, "readFile").mockImplementation(async uri => {
      if (uri.fsPath === firstPath && deferEarlierRead) {
        deferEarlierRead = false;
        markEarlierReadStarted();
        return earlierRead;
      }
      if (uri.fsPath === secondPath && deferSecondObservation) {
        deferSecondObservation = false;
        return secondObservationRead;
      }
      const bytes = mocks.files.get(uri.fsPath);
      if (!bytes) throw new Error(`missing ${uri.fsPath}`);
      return bytes;
    });
    let targetProofCalls = 0;
    hostInternals.staleDependenciesForBuild = async (...args) => {
      const request = args[0] as { documentUri: string; documentVersion: number };
      if (deferTargetPublicationProof && request.documentUri === target.uri.toString() &&
        request.documentVersion === 2 && ++targetProofCalls === 2) {
        deferTargetPublicationProof = false;
        markTargetPublicationProofStarted();
        await targetPublicationProofGate;
      }
      return originalProof(...args);
    };
    hostInternals.savedLoadMatchesObservation = async (...args) => {
      const result = args[0] as Promise<unknown>;
      const outcome = args[1] as { kind?: string; snapshot?: { documentId?: string } };
      const matched = await originalMatch(...args);
      if (result === targetFirstRead && outcome.kind === "snapshot" &&
        outcome.snapshot?.documentId === String(firstDocumentId)) markFirstValidation();
      return matched;
    };

    host.start();
    try {
      const earlierUri = earlier.uri.toString();
      const targetUri = target.uri.toString();
      await vi.waitFor(() => {
        expect(latestCurrentGraphFor(earlierUri)?.nodes).toHaveLength(2);
        expect(latestCurrentGraphFor(targetUri)?.nodes).toHaveLength(3);
      });

      deferEarlierRead = true;
      earlierSource = importSource(false).replace("// Marker 1", "// Marker 2");
      earlier.version = 2;
      mocks.changeListeners[0]?.({ document: earlier });
      const earlierBuild = activateRoot.mock.results.at(-1)?.value as Promise<void>;
      await earlierReadStarted;

      deferTargetPublicationProof = true;
      targetSource = importSource(true).replace("// Marker 1", "// Marker 2");
      target.version = 2;
      mocks.changeListeners[0]?.({ document: target });
      const targetBuild = activateRoot.mock.results.at(-1)?.value as Promise<void>;
      await targetPublicationProofStarted;
      const targetState = hostInternals.rootByDocumentId.get(String(targetDocumentId));
      targetFirstRead = targetState?.buildRequest?.dependencyReads.get(firstDocumentId)?.[0]?.result;
      expect(targetFirstRead).toBeDefined();

      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(firstPath));
      const firstObservationEvent = savedFileChanged.mock.results.at(-1)?.value as Promise<void>;
      deferSecondObservation = true;
      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(secondPath));
      const secondObservationEvent = savedFileChanged.mock.results.at(-1)?.value as Promise<void>;

      releaseTargetPublicationProof();
      await firstValidation;
      await Promise.resolve();

      mocks.files.set(firstPath, encoder.encode(newFirst));
      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(firstPath));
      const newestFirstEvent = savedFileChanged.mock.results.at(-1)?.value as Promise<void>;
      const latestFirstObservation = (host as unknown as {
        latestSavedObservationByDocumentId: Map<string, { outcome: Promise<unknown> }>;
      }).latestSavedObservationByDocumentId.get(firstDocumentId);
      await latestFirstObservation?.outcome;
      releaseSecondObservation(encoder.encode(second));

      await targetBuild;
      await vi.waitFor(() => {
        const graph = latestCurrentGraphFor(targetUri);
        const first = graph?.nodes.find(node => node.documentId === String(firstDocumentId));
        expect(graph?.rootSource.normalizedSource).toBe(targetSource);
        expect(first?.source).toMatchObject({ kind: "dependency-saved", normalizedSource: newFirst });
      });

      releaseEarlierRead(encoder.encode(oldFirst));
      await Promise.all([earlierBuild, firstObservationEvent, secondObservationEvent, newestFirstEvent]);
      const finalTarget = latestCurrentGraphFor(targetUri);
      expect(finalTarget?.rootSource.normalizedSource).toBe(targetSource);
      expect(finalTarget?.nodes.find(node => node.documentId === String(firstDocumentId))?.source)
        .toMatchObject({ kind: "dependency-saved", normalizedSource: newFirst });
      expect(finalTarget?.nodes.find(node => node.documentId === String(secondDocumentId))?.source)
        .toMatchObject({ kind: "dependency-saved", normalizedSource: second });
      const targetStateAfter = host.diagnosticsStateFor(target as unknown as vscode.TextDocument);
      if (targetStateAfter.status !== "current" || targetStateAfter.owner !== "multi-document" ||
        !targetStateAfter.snapshot.compiled || !isLastGoodDslDocument(targetStateAfter.snapshot.compiled)) {
        throw new Error("expected current target diagnostics and compiled geometry");
      }
      const targetEvaluation = evaluateElements(
        targetStateAfter.snapshot.compiled.document.elements,
        buildEvaluationOptions({ compiledDocument: targetStateAfter.snapshot.compiled, evaluationLimitIndex: undefined })
      );
      expect([...targetEvaluation.computedGeometry.values()].some(element =>
        element.kind === "line" && element.end.x === 23 && element.end.y === 9
      )).toBe(true);
      expect([...targetEvaluation.computedGeometry.values()].some(element =>
        element.kind === "line" && element.end.x === 33 && element.end.y === 9
      )).toBe(true);
      expect(targetStateAfter.snapshot.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    } finally {
      releaseTargetPublicationProof();
      releaseEarlierRead(encoder.encode(oldFirst));
      releaseSecondObservation(encoder.encode(second));
      readFile.mockRestore();
      hostInternals.staleDependenciesForBuild = originalProof;
      hostInternals.savedLoadMatchesObservation = originalMatch;
      observation.dispose();
      host.dispose();
    }
  });

  it("does not retire a root that becomes fresh while a saved-event scan awaits its pending read", async () => {
    const rootPath = "/workspace/issue-1745-fresh-during-scan-root.nui";
    const libraryPath = "/workspace/issue-1745-fresh-during-scan-library.nui";
    const librarySource = (endX: number) => [
      "nui 1",
      "export module Panel() {",
      `  line Waist = segment(start: (3, 9), end: (${endX}, 9))`,
      "  export { Waist: Waist }",
      "}"
    ].join("\n");
    const oldLibrary = librarySource(13);
    const newLibrary = librarySource(23);
    const sourceBefore = [
      "nui 1",
      'import "./issue-1745-fresh-during-scan-library.nui" as lib',
      "instance Bodice = lib::Panel()"
    ].join("\n");
    let rootSource = sourceBefore;
    const root = documentFor(rootPath, () => rootSource);
    mocks.files.set(libraryPath, encoder.encode(oldLibrary));
    mocks.textDocuments = [root];
    const host = new VscodeMultiDocumentHost();
    const activateRoot = vi.spyOn(
      host as unknown as { activateRoot: (document: vscode.TextDocument) => Promise<void> },
      "activateRoot"
    );
    const savedFileChanged = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change") => Promise<void> },
      "savedFileChanged"
    );
    const phases: Array<{ name: string; documentUri: string }> = [];
    const observation = observeVscodeMultiDocumentGraphPhases(event => phases.push(event));
    let releaseRead!: (bytes: Uint8Array) => void;
    let markReadStarted!: () => void;
    const deferredRead = new Promise<Uint8Array>(resolve => { releaseRead = resolve; });
    const readStarted = new Promise<void>(resolve => { markReadStarted = resolve; });
    let deferLibraryRead = false;
    const readFileSpy = vi.spyOn(vscode.workspace.fs, "readFile").mockImplementation(async uri => {
      if (uri.fsPath === libraryPath && deferLibraryRead) {
        deferLibraryRead = false;
        markReadStarted();
        return deferredRead;
      }
      const bytes = mocks.files.get(uri.fsPath);
      if (!bytes) throw new Error(`missing ${uri.fsPath}`);
      return bytes;
    });
    let editBuild: Promise<void> | undefined;
    let watcherEvent: Promise<void> | undefined;
    host.start();
    try {
      const rootUri = root.uri.toString();
      await vi.waitFor(() => expect(latestCurrentGraphFor(rootUri)?.nodes).toHaveLength(2));
      const initial = latestCurrentPublicationFor(rootUri)!;
      deferLibraryRead = true;
      const initialBuildCount = phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri).length;
      const initialInvalidations = mocks.publications.filter(entry =>
        entry.documentUri === rootUri &&
        (entry.publication as VscodeMultiDocumentGraphPublication).status === "invalidated"
      ).length;

      rootSource = `${sourceBefore}\n// edit while saved read is in flight`;
      root.version = 2;
      root.isDirty = true;
      mocks.changeListeners[0]?.({ document: root });
      editBuild = activateRoot.mock.results.at(-1)?.value as Promise<void>;
      await readStarted;

      mocks.files.set(libraryPath, encoder.encode(newLibrary));
      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));
      watcherEvent = savedFileChanged.mock.results.at(-1)?.value as Promise<void>;
      releaseRead(encoder.encode(newLibrary));
      await Promise.all([editBuild, watcherEvent]);

      const final = latestCurrentPublicationFor(rootUri)!;
      expect(final.graph.rootSource.normalizedSource).toBe(rootSource);
      expect(final.graph.revision).not.toBe(initial.graph.revision);
      expect(final.graph.nodes.find(node => node.documentId === `file://${libraryPath}`)?.source)
        .toMatchObject({ kind: "dependency-saved", normalizedSource: newLibrary });
      expect(phases.filter(event => event.name === "graphBuildStarted" && event.documentUri === rootUri))
        .toHaveLength(initialBuildCount + 1);
      expect(mocks.publications.filter(entry =>
        entry.documentUri === rootUri &&
        (entry.publication as VscodeMultiDocumentGraphPublication).status === "invalidated"
      )).toHaveLength(initialInvalidations);
    } finally {
      releaseRead(encoder.encode(newLibrary));
      readFileSpy.mockRestore();
      await Promise.all([editBuild?.catch(() => undefined), watcherEvent?.catch(() => undefined)]);
      observation.dispose();
      host.dispose();
    }
  });

  it("#2391 uses disk palette values rather than an open dirty palette before and after save", async () => {
    const rootPath = "/workspace/palette-2391/root.nui";
    const libraryPath = "/workspace/palette-2391/palette.nui";
    const root = documentFor(rootPath, [
      "nui 1", 'import "./palette.nui" as lib', "instance Palette = lib::Catalog()", "style Ink {",
      "  width: 0px,", "  fill: Palette.Shade,", "}",
      "line Shape[Ink] = polyline(points: [(0,0),(10,0),(10,10)], closed: true)"
    ].join("\n"));
    const palette = (value: string) => [
      "nui 1", "export module Catalog() {", `  const Light: string = "${value}"`, "  export { Shade: Light }", "}"
    ].join("\n");
    const dirty = documentFor(libraryPath, palette("#aa1122"), { dirty: true });
    mocks.files.set(libraryPath, encoder.encode(palette("#d0fbb2")));
    mocks.textDocuments = [root, dirty];
    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    host.start();
    const expectFill = async (hex: string) => vi.waitFor(async () => {
      const snapshot = await host.languageSemanticSnapshotFor(asTextDocument(root));
      expect(snapshot?.compiled.document?.modifiers).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: "Ink", widthPx: 0, fill: { kind: "fixed", hex } })
      ]));
    });
    try {
      await expectFill("#d0fbb2");
      expect(dirty.getText()).toContain("#aa1122");
      mocks.files.set(libraryPath, encoder.encode(palette("#fe9821")));
      mocks.watcherChangeListeners[0]?.(dirty.uri);
      await expectFill("#fe9821");
      expect(dirty.getText()).toContain("#aa1122");
    } finally { host.dispose(); }
  });

  it("keeps imported Module documentation disk-authoritative when a dependency is dirty", async () => {
    const rootPath = "/workspace/root.nui";
    const dependencyPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel(value: 1, ",
      ")"
    ].join("\n");
    const savedDependency = [
      "nui 1",
      "/// @en",
      "/// Saved panel documentation.",
      "export module Panel(",
      "  /// @en",
      "  /// Saved value documentation.",
      "  value: number",
      ") {",
      "}"
    ].join("\n");
    const dirtyDependency = savedDependency
      .replace("Saved panel documentation.", "Dirty panel documentation.")
      .replace("Saved value documentation.", "Dirty value documentation.");
    mocks.files.set(dependencyPath, encoder.encode(savedDependency));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const query = async () => {
      const semantic = await host.languageSemanticSnapshotFor(root);
      if (!semantic) return null;
      const source = { normalizedSource: rootSource, sourceRevision: semantic.sourceRevision };
      return {
        completion: queryDslCompletion({
          source,
          position: rootSource.indexOf("lib::Pa") + "lib::Pa".length,
          semantic
        }),
        signature: queryDslSignatureHelp({
          source,
          position: rootSource.indexOf("lib::Panel(value: 1, ") + "lib::Panel(value: 1, ".length,
          semantic
        })
      };
    };

    await vi.waitFor(async () => {
      const observed = await query();
      expect(observed?.completion?.candidates.find((candidate) => candidate.label === "Panel")).toMatchObject({
        kind: "module",
        documentation: { variants: [{ locale: "en", markdown: "Saved panel documentation." }] }
      });
      expect(observed?.signature?.signatures[0]).toMatchObject({
        name: "Panel",
        authoredDocumentation: { variants: [{ locale: "en", markdown: "Saved panel documentation." }] }
      });
      expect(observed?.signature?.signatures[0]?.parameters[0]).toMatchObject({
        name: "value",
        authoredDocumentation: { variants: [{ locale: "en", markdown: "Saved value documentation." }] }
      });
    });

    const dirty = documentFor(dependencyPath, dirtyDependency, { version: 2, dirty: true });
    mocks.textDocuments.push(dirty);
    for (const listener of mocks.openListeners) listener(dirty);

    await vi.waitFor(async () => {
      const observed = await query();
      expect(observed?.completion?.candidates.find((candidate) => candidate.label === "Panel")).toMatchObject({
        kind: "module",
        documentation: { variants: [{ locale: "en", markdown: "Saved panel documentation." }] }
      });
      expect(observed?.signature?.signatures[0]).toMatchObject({
        name: "Panel",
        authoredDocumentation: { variants: [{ locale: "en", markdown: "Saved panel documentation." }] }
      });
      expect(observed?.signature?.signatures[0]?.parameters[0]).toMatchObject({
        name: "value",
        authoredDocumentation: { variants: [{ locale: "en", markdown: "Saved value documentation." }] }
      });
    });

    host.dispose();
  });

  it("refreshes imported Module documentation after docs-only saved dependency rebuilds", async () => {
    const rootPath = "/workspace/root.nui";
    const dependencyPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel(value: 1)"
    ].join("\n");
    const initialDependency = [
      "nui 1",
      "/// @en",
      "/// Initial panel documentation.",
      "export module Panel(",
      "  /// @en",
      "  /// Initial value documentation.",
      "  value: number",
      ") {",
      "}"
    ].join("\n");
    const refreshedDependency = initialDependency
      .replace("Initial panel documentation.", "Refreshed panel documentation.")
      .replace("Initial value documentation.", "Refreshed value documentation.");
    const removedDependency = [
      "nui 1",
      "export module Panel(value: number) {",
      "}"
    ].join("\n");
    mocks.files.set(dependencyPath, encoder.encode(initialDependency));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const query = async () => {
      const semantic = await host.languageSemanticSnapshotFor(root);
      if (!semantic) return null;
      const source = { normalizedSource: rootSource, sourceRevision: semantic.sourceRevision };
      return {
        completion: queryDslCompletion({
          source,
          position: rootSource.indexOf("lib::Pa") + "lib::Pa".length,
          semantic
        }),
        signature: queryDslSignatureHelp({
          source,
          position: rootSource.indexOf("lib::Panel(value: 1") + "lib::Panel(value: 1".length,
          semantic
        })
      };
    };
    const assertDocumentation = async (definition: string, parameter: string) => {
      const observed = await query();
      expect(observed?.completion?.candidates.find((candidate) => candidate.label === "Panel")).toMatchObject({
        kind: "module",
        documentation: { variants: [{ locale: "en", markdown: definition }] }
      });
      expect(observed?.signature?.signatures[0]).toMatchObject({
        name: "Panel",
        authoredDocumentation: { variants: [{ locale: "en", markdown: definition }] }
      });
      expect(observed?.signature?.signatures[0]?.parameters[0]).toMatchObject({
        name: "value",
        authoredDocumentation: { variants: [{ locale: "en", markdown: parameter }] }
      });
    };

    await vi.waitFor(() => assertDocumentation("Initial panel documentation.", "Initial value documentation."));

    mocks.files.set(dependencyPath, encoder.encode(refreshedDependency));
    mocks.watcherChangeListeners[0]?.(vscode.Uri.file(dependencyPath));
    await vi.waitFor(() => assertDocumentation("Refreshed panel documentation.", "Refreshed value documentation."));

    mocks.files.set(dependencyPath, encoder.encode(removedDependency));
    mocks.watcherChangeListeners[0]?.(vscode.Uri.file(dependencyPath));
    await vi.waitFor(async () => {
      const observed = await query();
      const candidate = observed?.completion?.candidates.find((entry) => entry.label === "Panel");
      const signature = observed?.signature?.signatures[0];
      expect(candidate).toMatchObject({ kind: "module", label: "Panel" });
      expect(candidate?.documentation).toBeUndefined();
      expect(signature).toMatchObject({ name: "Panel" });
      expect(signature?.authoredDocumentation).toBeUndefined();
      expect(signature?.parameters[0]).toMatchObject({ name: "value" });
      expect(signature?.parameters[0]?.authoredDocumentation).toBeUndefined();
    });

    host.dispose();
  });

  it("#2943 native F12 separates same-named local and imported Module argument labels from their qualified RHS",async()=>{
    const rootPath="/workspace/2943-root.nui",libPath="/workspace/2943-library.nui";
    const text=[
      "nui 1",'import "./2943-library.nui" as lib',"module Maker(centerEnd: point) {",
      "  point LocalOut = offset(from: centerEnd, dx: 1, dy: 0)","  export { LocalOut }","}",
      "module Caller() {","  point center_bottom = coordinate(x:10,y:20)","  namespace G {",
      "    instance Local = Maker(centerEnd: ::center_bottom)",
      "    instance Remote = lib::Maker(centerEnd: ::center_bottom)","  }","}","instance Use = Caller()"
    ].join("\n");
    const libraryText=["nui 1","export module Maker(centerEnd: point) {",
      "  point RemoteOut = offset(from: centerEnd, dx: 2, dy: 0)","  export { RemoteOut }","}"].join("\n");
    const root=documentFor(rootPath,text),library=documentFor(libPath,libraryText);
    mocks.files.set(libPath,encoder.encode(libraryText));mocks.files.set(rootPath,encoder.encode(text));
    mocks.textDocuments=[root];mocks.findFiles.mockResolvedValue([root.uri,library.uri]);
    const host=createVscodeModuleMultiDocumentHost(undefined,true);host.start();
    try {
      await vi.waitFor(()=>expect(host.diagnosticsStateFor(root)).toMatchObject({status:"current",owner:"multi-document"}));
      const provider=createNuiDefinitionProvider(doc=>createLanguageAnalysisSession(doc.getText(),{stagedRootScalarReferenceRoles:true}));
      const local=text.indexOf("centerEnd: ::"),remote=text.lastIndexOf("centerEnd: ::");
      for(const [offset,path,expectedText,expectedFrom,word] of [
        [local,rootPath,text,text.indexOf("centerEnd: point"),"centerEnd"],
        [remote,libPath,libraryText,libraryText.indexOf("centerEnd: point"),"centerEnd"],
        [local+"centerEnd: ::".length,rootPath,text,text.indexOf("center_bottom ="),"center_bottom"],
        [remote+"centerEnd: ::".length,rootPath,text,text.indexOf("center_bottom ="),"center_bottom"]
      ] as const){
        const result=await provider.provideDefinition(root,root.positionAt(offset+1),undefined as never) as vscode.DefinitionLink[];
        expect(result).toHaveLength(1);
        expect(result[0]!.targetUri.fsPath).toBe(path);
        const targetPathDoc=documentFor(path,expectedText);
        const range=result[0]!.targetSelectionRange!;
        expect([targetPathDoc.offsetAt(range.start),targetPathDoc.offsetAt(range.end)]).toEqual([expectedFrom,expectedFrom+word.length]);
      }
      expect(await provider.provideDefinition(root,root.positionAt(remote+1),{isCancellationRequested:true} as never)).toBeUndefined();
      const references=createNuiReferenceProvider(doc=>createLanguageAnalysisSession(doc.getText(),{stagedRootScalarReferenceRoles:true}));
      for(const [offset,path,ownerText] of [[local,rootPath,text],[remote,libPath,libraryText]] as const){
        const argument=offset, declaration=ownerText.indexOf("centerEnd: point"),body=ownerText.indexOf("from: centerEnd")+"from: ".length;
        for(const includeDeclaration of [false,true]){
          const list=await references.provideReferences(root,root.positionAt(offset+1),{includeDeclaration},undefined as never);
          const actual=list?.map(location=>{
            const doc=location.uri.fsPath===rootPath?root:library;
            return [location.uri.fsPath,doc.offsetAt(location.range.start),doc.offsetAt(location.range.end)].join(":");
          }).sort();
          const expected=[[rootPath,argument,argument+9],[path,body,body+9],
            ...(includeDeclaration?[[path,declaration,declaration+9]]:[])].map(row=>row.join(":")).sort();
          expect(actual).toEqual(expected);
        }
      }
      expect(await references.provideReferences(root,root.positionAt(remote+1),{includeDeclaration:true},{isCancellationRequested:true} as never)).toEqual([]);

    } finally {host.dispose();}
  });

  it.each([0,1,2,3,4])("#2943 native F2 rewrites only the qualified const leaf through %i namespace levels",async depth=>{
    const rootPath="/workspace/2943-const.nui",libPath="/workspace/2943-const-lib.nui";
    const groups=Array.from({length:depth},(_,index)=>"G"+index);
    const path=[...groups,"upper"].join("::");
    const text=["nui 1",'import "./2943-const-lib.nui" as lib',
      "module Other() {","point upper=coordinate(x:1,y:2)","point Use=offset(from:upper,dx:2,dy:0)","}",
      "module Shape() {",...groups.map(group=>"namespace "+group+" {"),
      "const upper: path=polar(start:(0,0),angle:0,length:10)","// upper is a note",
      ...groups.map(()=>"}"),
      "line Rail=segment(start:(5,-1),end:(5,1))",
      "point Hit=intersection(line1:"+path+",line2:Rail,index:0)","}",
      "example {","instance A=Shape()","instance B=Other()","instance C=lib::Mark()","}"
    ].join("\n");
    const libraryText=["nui 1","export module Mark() {","point P=coordinate(x:99,y:98)","}"].join("\n");
    const root=documentFor(rootPath,text),library=documentFor(libPath,libraryText);
    mocks.files.set(libPath,encoder.encode(libraryText));mocks.files.set(rootPath,encoder.encode(text));
    mocks.textDocuments=[root];mocks.findFiles.mockResolvedValue([root.uri,library.uri]);
    const host=createVscodeModuleMultiDocumentHost(undefined,true);host.start();
    try {
      await vi.waitFor(()=>expect(host.diagnosticsStateFor(root)).toMatchObject({status:"current",owner:"multi-document"}));
      const snapshot=await host.languageSemanticSnapshotFor(root);
      expect(snapshot?.compiled.diagnostics.filter(item=>item.severity==="error")).toEqual([]);
      const declaration=text.indexOf("const upper:")+"const ".length,reference=text.indexOf("line1:"+path)+"line1:".length+path.length-5;
      const provider=createNuiRenameProvider(doc=>createLanguageAnalysisSession(doc.getText(),{stagedRootScalarReferenceRoles:true}));
      for(const offset of [declaration,reference]){
        expect(await provider.prepareRename!(root,root.positionAt(offset+1),undefined as never)).toMatchObject({placeholder:"upper"});
        const edits=await provider.provideRenameEdits!(root,root.positionAt(offset+1),"Renamed",undefined as never);
        expect(edits).toBeInstanceOf(vscode.WorkspaceEdit);
        const replacements=(edits as unknown as {replacements:{range:vscode.Range;newText:string;uri:vscode.Uri}[]}).replacements;
        expect(replacements.map(edit=>[edit.uri.fsPath,root.offsetAt(edit.range.start),root.offsetAt(edit.range.end),edit.newText]))
          .toEqual([[rootPath,declaration,declaration+5,"Renamed"],[rootPath,reference,reference+5,"Renamed"]]);
      }
    } finally {host.dispose();}
  });

  it.each([
    { name: "generated member", oldName: "upper", newName: "dart", text: [
      "nui 1", "module Piece() {", "line dart=segment(start:(0,0),end:(10,0))",
      "transformCopy open(startPoint:(0,0),endPoint:(20,0),parts:[upper:dart,Other:dart])",
      "move [open.upper](from:(0,0),to:(0,5))",
      "point Axis1=coordinate(x:0,y:0)", "point Axis2=coordinate(x:0,y:30)",
      "line Ref=mirrorCopy(axis1:Axis1,axis2:Axis2,baseLines:[open.upper])",
      "const L:number=open.upper#length", "}", "instance Use=Piece()"
    ].join("\n") },
    { name: "point-list leaf", oldName: "Origin", newName: "Renamed", text: [
      "nui 1", "namespace Border {", "point Origin=coordinate(x:0,y:0)",
      "point A=coordinate(x:20,y:0)", "point B=coordinate(x:20,y:20)",
      "line Edge=polyline(points:[Origin,A,B],closed:false)", "}",
      "point Read=offset(from:Border::Origin,dx:1,dy:2)"
    ].join("\n") }
  ])("#2943 native commands agree on every $name occurrence through candidate replay", async ({text: body,oldName,newName})=>{
    const path="/workspace/2943-complete.nui", libraryPath="/workspace/2943-complete-lib.nui";
    const text=body.replace("nui 1",'nui 1\nimport "./2943-complete-lib.nui" as lib')+"\ninstance Remote=lib::Marker()";
    const libraryText="nui 1\nexport module Marker() {\npoint P=coordinate(x:99,y:99)\n}";
    const library=documentFor(libraryPath,libraryText);
    mocks.files.set(libraryPath,encoder.encode(libraryText));
    let currentText=text;
    const root=documentFor(path,()=>currentText);
    mocks.files.set(path,encoder.encode(text)); mocks.textDocuments=[root];
    mocks.findFiles.mockResolvedValue([root.uri,library.uri]);
    const host=createVscodeModuleMultiDocumentHost(undefined,true); host.start();
    const session=()=>createLanguageAnalysisSession(currentText,{stagedRootScalarReferenceRoles:true});
    const definition=createNuiDefinitionProvider(session), references=createNuiReferenceProvider(session), rename=createNuiRenameProvider(session);
    const ranges=[...text.matchAll(new RegExp("\\b"+oldName+"\\b","g"))].map(match=>({from:match.index!,to:match.index!+oldName.length}));
    const declaration=ranges[0]!;
    const expected=ranges.reduceRight((source,range)=>source.slice(0,range.from)+newName+source.slice(range.to),text);
    try {
      await vi.waitFor(()=>expect(host.diagnosticsStateFor(root)).toMatchObject({status:"current",owner:"multi-document"}));
      const compiled=await host.languageSemanticSnapshotFor(root);
      expect(compiled?.compiled.diagnostics).toEqual([]);
      for(const range of ranges.slice(1)){
        const found=await definition.provideDefinition(root,root.positionAt(range.from+1),undefined as never) as vscode.DefinitionLink[];
        expect(found).toHaveLength(1); expect(found[0]!.targetUri.fsPath).toBe(path);
        expect([root.offsetAt(found[0]!.targetSelectionRange!.start),root.offsetAt(found[0]!.targetSelectionRange!.end)]).toEqual([declaration.from,declaration.to]);
        const refs=await references.provideReferences(root,root.positionAt(range.from+1),{includeDeclaration:true},undefined as never);
        expect(refs?.map(item=>({from:root.offsetAt(item.range.start),to:root.offsetAt(item.range.end)}))).toEqual(ranges);
      }
      const edits=await rename.provideRenameEdits!(root,root.positionAt(declaration.from+1),newName,undefined as never);
      expect(edits).toBeInstanceOf(vscode.WorkspaceEdit);
      const replacements=(edits as unknown as {replacements:{range:vscode.Range;newText:string;uri:vscode.Uri}[]}).replacements;
      expect(replacements.map(edit=>({from:root.offsetAt(edit.range.start),to:root.offsetAt(edit.range.end),newText:edit.newText,uri:edit.uri.fsPath})))
        .toEqual(ranges.map(range=>({...range,newText:newName,uri:path})));
      for(const next of [expected,text,expected]){
        currentText=next;root.version+=1;root.isDirty=true;
        mocks.changeListeners[0]?.({document:root});
        await vi.waitFor(()=>expect(host.diagnosticsStateFor(root)).toMatchObject({status:"current",documentVersion:root.version,owner:"multi-document"}));
        const snapshot=await host.languageSemanticSnapshotFor(root);
        expect(snapshot?.compiled.diagnostics).toEqual([]);
        const name=next===text?oldName:newName;
        const start=declaration.from;
        expect(await rename.prepareRename!(root,root.positionAt(start+1),undefined as never)).toMatchObject({placeholder:name});
      }
    } finally {host.dispose();}
  });

  it.each([false, true])("#1967 navigates from saved geometry to the current public export slot (facade=%s)", async facade => {
    const rootPath = "/workspace/1967-root.nui";
    const libraryPath = "/workspace/1967-library.nui";
    const facadePath = "/workspace/1967-facade.nui";
    const otherPath = "/workspace/1967-other.nui";
    const rootText = [
      "nui 1", `import "./1967-${facade ? "facade" : "library"}.nui" as lib`,
      "instance B = lib::Marker()",
      "point P = offset(from: B.Tip, dx: 0, dy: 10)"
    ].join("\n");
    const libraryText = [
      "nui 1", "export module Marker() {",
      "  point Hidden = coordinate(x: 0, y: 0)",
      "  point Other = coordinate(x: 0, y: 0)",
      "  export { Tip: Hidden, OtherTip: Other }", "}"
    ].join("\n");
    const root = documentFor(rootPath, rootText);
    const library = documentFor(libraryPath, libraryText);
    const otherText = rootText.replace("./1967-facade.nui", "./1967-library.nui").replace("dx: 0", "dx: 10");
    const other = documentFor(otherPath, otherText);
    mocks.files.set(libraryPath, encoder.encode(libraryText));
    mocks.files.set(otherPath, encoder.encode(otherText));
    if (facade) mocks.files.set(facadePath, encoder.encode(
      'nui 1\nimport "./1967-library.nui" as nested\nexport nested::Marker'
    ));
    mocks.textDocuments = [root];
    mocks.findFiles.mockResolvedValue([root.uri, library.uri, other.uri, ...(facade ? [vscode.Uri.file(facadePath)] : [])]);
    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    host.start();
    try {
      await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true));
      const column = rootText.split("\n")[3]!.indexOf("Tip") + 1;
      const definition = async () => {
        const result = await host.provideDefinition(asTextDocument(root), new vscode.Position(3, column));
        return result.handled ? result.value?.map(link => {
          const range = link.targetSelectionRange;
          return range ? [link.targetUri.fsPath, range.start.line, range.start.character, range.end.character] : null;
        }) : undefined;
      };
      expect(await definition()).toEqual([[libraryPath, 4, 11, 14]]);
      const rename = async (newName: string) => {
        const result = await host.provideRenameEdits(asTextDocument(root), new vscode.Position(3, column), newName);
        const edit = (result.handled ? result.value : undefined) as unknown as {
          replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }>;
        } | undefined;
        return edit?.replacements.map(replacement => ({
          path: replacement.uri.fsPath, line: replacement.range.start.line, from: replacement.range.start.character,
          to: replacement.range.end.character, text: replacement.newText
        })).sort((a, b) => a.path.localeCompare(b.path));
      };
      expect(await rename("OtherTip")).toBeUndefined();
      expect(await rename("Hidden")).toEqual([
        { path: libraryPath, line: 4, from: 11, to: 14, text: "Hidden" },
        { path: otherPath, line: 3, from: column - 1, to: column + 2, text: "Hidden" },
        { path: rootPath, line: 3, from: column - 1, to: column + 2, text: "Hidden" }
      ]);
      mocks.textDocuments = [root, library];
      for (const listener of mocks.openListeners) listener(library);
      await vi.waitFor(() => expect(latestCurrentGraphFor(library.uri.toString())?.valid).toBe(true));
      const shifted = documentFor(libraryPath, libraryText.replace("  export", "    export"), { version: 2, dirty: true });
      mocks.textDocuments = [root, shifted];
      mocks.changeListeners[0]?.({ document: shifted });
      await vi.waitFor(async () => expect(await definition()).toEqual([[libraryPath, 4, 13, 16]]));
      expect(await rename("NewTip")).toBeUndefined();
      const retargeted = documentFor(libraryPath, libraryText.replace("Tip: Hidden, OtherTip: Other", "Tip: Other, OtherTip: Hidden"), { version: 3, dirty: true });
      mocks.textDocuments = [root, retargeted];
      mocks.changeListeners[0]?.({ document: retargeted });
      await vi.waitFor(async () => {
        expect(await host.languageSemanticSnapshotFor(asTextDocument(retargeted))).not.toBeNull();
        expect(await definition()).toBeUndefined();
      });
    } finally {
      host.dispose();
    }
  });

  it.each([false, true])("#1890 navigates and finds public geometry across documents (re-export=%s)", async reexport => {
    const roles = true;
    const member = ".";
    const property = "#";
    const rootPath = "/workspace/1890-root.nui";
    const libraryPath = "/workspace/1890-library.nui";
    const facadePath = "/workspace/1890-facade.nui";
    const unopenedPath = "/workspace/1890-unopened.nui";
    const librarySource = [
      "nui 1", "export module Marker() {",
      "  point Tip = coordinate(x: 0, y: 0)",
      "  line Edge = segment(start: (0, 0), end: (20, 0))",
      "  const Value: line = Edge",
      "  export { Tip: Tip, Edge: Edge, Value: Value }", "}",
      "export module Unrelated() {",
      "  line Edge = segment(start: (0, 10), end: (20, 10))",
      "  export { Edge: Edge }", "}",
      "module Internal() {", "  line Hidden = segment(start: (0, 20), end: (20, 20))",
      "  const Copy: line = Hidden", "}"
    ].join("\n");
    const rootSource = [
      "nui 1",
      `import "./1890-${reexport ? "facade" : "library"}.nui" as lib`,
      "instance B = lib::Marker()",
      `point T = offset(from: B${member}Tip, dx: 0, dy: 10)`,
      `line L = from(source: B${member}Edge)`,
      `point P = offset(from: B${member}Edge${property}start, dx: 0, dy: 10)`,
      `const size: number = B${member}Edge${property}length`,
      `const Copy: line = B${member}Value`,
      "module Consumer(e: line) {",
      "  line L = from(source: e)",
      "}",
      `instance C = Consumer(e: B${member}Edge)`,
      "const Seeds: point[] = [(1, 2)]",
      `const ByTip: point[] = for item in Seeds { offset(from: B${member}Tip, dx: item${property}x, dy: 0) }`,
      "instance Other = lib::Unrelated()",
      `line OtherEdge = from(source: Other${member}Edge)`
    ].join("\n");
    const unopenedSource = [
      "nui 1", 'import "./1890-library.nui" as lib',
      "instance X = lib::Marker()",
      "instance Y = lib::Marker()",
      `line U = from(source: X${member}Edge)`,
      `point V = offset(from: Y${member}Edge${property}start, dx: 0, dy: 5)`
    ].join("\n");
    const root = documentFor(rootPath, rootSource);
    const unopened = documentFor(unopenedPath, unopenedSource);
    mocks.files.set(unopenedPath, encoder.encode(unopenedSource));
    const library = documentFor(libraryPath, librarySource);
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    if (reexport) mocks.files.set(facadePath, encoder.encode('nui 1\nimport "./1890-library.nui" as target\nexport target::Marker\nexport target::Unrelated'));
    mocks.textDocuments = [root];
    mocks.findFiles.mockResolvedValue([root.uri, library.uri, unopened.uri, ...(reexport ? [vscode.Uri.file(facadePath)] : [])]);

    const host = createVscodeModuleMultiDocumentHost(undefined, roles);
    host.start();
    try {
      await vi.waitFor(() => expect(host.diagnosticsStateFor(root).status).toBe("current"));
      const diagnostic = host.diagnosticsStateFor(root);
      if (diagnostic.status === "current" && diagnostic.owner === "multi-document") {
        expect(diagnostic.snapshot.diagnostics.filter(d => d.severity === "error").map(d => [d.code, d.message])).toEqual([]);
      }
      expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true);
      expect(await host.languageSemanticSnapshotFor(root)).not.toBeNull();
      const lines = rootSource.split("\n");
      const location = (path: string, line: number, from: number, to: number) => ({ path, line, from, to });
      const origin = (line: number, word: string) => {
        const column = lines[line]!.indexOf(word) + ("B" + member).length;
        return new vscode.Position(line, column);
      };
      const memberPos = origin(4, `B${member}Edge`);
      const definition = async (pos: vscode.Position) => {
        const result = await host.provideDefinition(root, pos);
        return handledValue(result)?.map(link => location(link.targetUri.fsPath,
          requiredTargetSelection(link).start.line, requiredTargetSelection(link).start.character, requiredTargetSelection(link).end.character));
      };
      expect.soft(await definition(new vscode.Position(4, memberPos.character - ("B" + member).length))).toEqual([location(rootPath, 2, 9, 10)]);
      for (const line of [3, 13]) {
        expect.soft(await definition(origin(line, `B${member}Tip`))).toEqual([location(libraryPath, 5, 11, 14)]);
      }
      for (const line of [4, 5, 6, 11]) {
        expect.soft(await definition(origin(line, `B${member}Edge`))).toEqual([location(libraryPath, 5, 21, 25)]);
      }
      expect.soft(await definition(origin(7, `B${member}Value`))).toEqual([location(libraryPath, 5, 33, 38)]);
      expect.soft(await definition(new vscode.Position(6, lines[6]!.indexOf("length")))).toBeUndefined();

      const declEdge = location(libraryPath, 5, 21, 25);
      const usages = [4, 5, 6, 11].map(line => {
        const position = origin(line, `B${member}Edge`);
        return location(rootPath, line, position.character, position.character + 4);
      });
      const unopenedUsages = [4, 5].map(line => {
        const column = unopenedSource.split("\n")[line]!.indexOf(member + "Edge") + member.length;
        return location(unopenedPath, line, column, column + 4);
      });
      const allUses = [...usages, ...unopenedUsages];
      const sort = (values: (typeof usages)[number][]) => [...values].sort((a, b) =>
        a.path.localeCompare(b.path) || a.line - b.line || a.from - b.from);
      const references = async (document: typeof root, position: vscode.Position, includeDeclaration: boolean) => {
        const result = await host.provideReferences(document, position, includeDeclaration);
        return sort(handledValue(result)?.map(value => location(value.uri.fsPath, value.range.start.line,
          value.range.start.character, value.range.end.character)) ?? []);
      };
      expect.soft(await references(root, memberPos, true)).toEqual(sort([declEdge, ...allUses]));
      expect.soft(await references(root, memberPos, false)).toEqual(sort(allUses));
      const renamed = async (document: typeof root, position: vscode.Position, name: string) => {
        const result = await host.provideRenameEdits(document, position, name);
        const edit = (result.handled ? result.value : undefined) as unknown as {
          replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }>;
        } | undefined;
        return edit?.replacements;
      };
      const expectedEdits = sort([declEdge, ...allUses]);
      const expectEdits = async (document: typeof root, position: vscode.Position) => {
        const edits = await renamed(document, position, "Renamed");
        expect.soft(edits?.every(edit => edit.newText === "Renamed")).toBe(true);
        expect.soft(sort(edits?.map(edit => location(edit.uri.fsPath, edit.range.start.line,
          edit.range.start.character, edit.range.end.character)) ?? [])).toEqual(expectedEdits);
        return edits;
      };
      const fromUse = await expectEdits(root, memberPos);
      expect(await renamed(root, memberPos, "Tip")).toBeUndefined();
      expect(await renamed(root, memberPos, "not a DSL name")).toBeUndefined();
      mocks.findFiles.mockRejectedValueOnce(new Error("incomplete importer discovery"));
      expect(await renamed(root, memberPos, "Renamed")).toBeUndefined();

      mocks.textDocuments.push(library);
      for (const listener of mocks.openListeners) listener(library);
      await vi.waitFor(() => expect(latestCurrentGraphFor(library.uri.toString())?.valid).toBe(true));
      const declarationPosition = new vscode.Position(5, 21);
      expect.soft(await references(library, declarationPosition, true)).toEqual(sort([declEdge, ...allUses]));
      await expectEdits(library, declarationPosition);
      expect(await renamed(library, declarationPosition, "Value")).toBeUndefined();

      const shiftedSource = librarySource.replace("nui 1", "nui 1\n// moved declaration");
      const shifted = documentFor(libraryPath, shiftedSource, { version: 2, dirty: true });
      mocks.textDocuments = [root, shifted];
      mocks.changeListeners[0]?.({ document: shifted });
      await vi.waitFor(async () => {
        expect(await host.languageSemanticSnapshotFor(shifted)).not.toBeNull();
        expect(await definition(memberPos)).toEqual([location(libraryPath, 6, 21, 25)]);
      });
      expect(await references(root, memberPos, true)).toEqual(sort([
        location(libraryPath, 6, 21, 25), ...usages, ...unopenedUsages
      ]));

      expect(await renamed(root, memberPos, "Renamed")).toBeUndefined();

      const privateSource = shiftedSource.replace("Edge: Edge, ", "");
      const privateLibrary = documentFor(libraryPath, privateSource, { version: 3, dirty: true });
      mocks.textDocuments = [root, privateLibrary];
      mocks.changeListeners[0]?.({ document: privateLibrary });
      await vi.waitFor(async () => {
        expect(await host.languageSemanticSnapshotFor(privateLibrary)).not.toBeNull();
        expect(await definition(memberPos)).toBeUndefined();
      });
      expect(await references(root, memberPos, true)).toEqual([]);
      const privatePosition = new vscode.Position(4, 7);
      expect(await host.prepareRename(privateLibrary, privatePosition)).toEqual({ handled: false });
      expect(await host.provideRenameEdits(privateLibrary, privatePosition, "Renamed")).toEqual({ handled: false });
      expect(await host.provideRenameEdits(root, memberPos, "Renamed")).toEqual({ handled: true, value: undefined });
      const fallback = vi.fn((document: vscode.TextDocument) =>
        createLanguageAnalysisSession(document.getText(), { stagedRootScalarReferenceRoles: roles }));
      const provider = createNuiRenameProvider(fallback);
      // Removed public slots are refused without trying standalone Source.
      await expect(provider.provideRenameEdits!(
        root as unknown as vscode.TextDocument, memberPos, "Renamed", undefined as never
      )).rejects.toThrow();
      // Prepare only identifies the authored token. Actual edit dispatch is
      // refused above and must never fall back to the standalone Source.
      await expect(provider.prepareRename!(
        root as unknown as vscode.TextDocument, memberPos, undefined as never
      )).resolves.toMatchObject({ placeholder: "Edge",
        range: { start: memberPos, end: new vscode.Position(4, memberPos.character + 4) } });
      expect(fallback).not.toHaveBeenCalled();
      // The backing name is now genuinely private and can be renamed locally
      // without touching any importer or the unrelated Module's Edge.
      await expect(provider.prepareRename!(
        privateLibrary as unknown as vscode.TextDocument, privatePosition, undefined as never
      )).resolves.toMatchObject({ placeholder: "Edge" });
      const formerlyPublicBacking = await provider.provideRenameEdits!(
        privateLibrary as unknown as vscode.TextDocument, privatePosition, "PrivateEdge", undefined as never
      ) as unknown as { replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }> };
      expect(formerlyPublicBacking.replacements.map(edit => [
        edit.uri.fsPath, edit.range.start.line, edit.range.start.character, edit.range.end.character, edit.newText
      ])).toEqual([
        [libraryPath, 4, 7, 11, "PrivateEdge"], [libraryPath, 5, 22, 26, "PrivateEdge"]
      ]);

      const internalPosition = normalizedPositionAt(privateSource, privateSource.indexOf("Hidden"));
      await expect(provider.prepareRename!(
        privateLibrary as unknown as vscode.TextDocument, internalPosition, undefined as never
      )).resolves.toMatchObject({ placeholder: "Hidden" });
      const internal = await provider.provideRenameEdits!(
        privateLibrary as unknown as vscode.TextDocument, internalPosition, "StillHidden", undefined as never
      ) as unknown as { replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }> };
      expect(internal.replacements.map(edit => [
        edit.uri.fsPath, edit.range.start.line, edit.range.start.character, edit.range.end.character, edit.newText
      ])).toEqual([
        [libraryPath, 13, 7, 13, "StillHidden"], [libraryPath, 14, 21, 27, "StillHidden"]
      ]);

      // Apply the returned source edits to a fresh graph and compare against
      // authored expected source, not an oracle derived from the proof.
      const expectedSources = new Map([
        [rootPath, rootSource.replaceAll(`B${member}Edge`, `B${member}Renamed`)],
        [libraryPath, librarySource.replace("Edge: Edge", "Renamed: Edge")],
        [unopenedPath, unopenedSource.replace(`X${member}Edge`, `X${member}Renamed`).replace(`Y${member}Edge`, `Y${member}Renamed`)]
      ]);
      const apply = (document: typeof root) => (fromUse ?? []).filter(edit => edit.uri.fsPath === document.fileName)
        .map(edit => ({ from: document.offsetAt(edit.range.start), to: document.offsetAt(edit.range.end), text: edit.newText }))
        .sort((a, b) => b.from - a.from)
        .reduce((text, edit) => text.slice(0, edit.from) + edit.text + text.slice(edit.to), document.getText());
      const applied = [root, library, unopened].map(document => {
        const edited = apply(document);
        expect(edited).toBe(expectedSources.get(document.fileName));
        mocks.files.set(document.fileName, encoder.encode(edited));
        return documentFor(document.fileName, edited);
      });
      host.dispose();
      mocks.textDocuments = applied;
      const resultHost = createVscodeModuleMultiDocumentHost(undefined, roles);
      resultHost.start();
      try {
        for (const doc of applied) {
          await vi.waitFor(() => expect(resultHost.diagnosticsStateFor(doc).status).toBe("current"));
          const state = resultHost.diagnosticsStateFor(doc);
          expect(await resultHost.languageSemanticSnapshotFor(doc)).not.toBeNull();
          expect(latestCurrentGraphFor(doc.uri.toString())?.valid).toBe(true);
          if (state.status === "current" && state.owner === "multi-document") {
            expect(state.snapshot.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
          }
        }
      } finally {
        resultHost.dispose();
      }
    } finally {
      host.dispose();
    }
  });

  it.each([true, false])("#1890 navigates proven Group prefixes only (public member: %s)", async publicMember => {
    const roles = true;
    const rootPath = "/workspace/1890-group-root.nui";
    const libraryPath = "/workspace/1890-group-library.nui";
    const librarySource = [
      "nui 1", "export module Marker() {",
      "  point Tip = coordinate(x: 0, y: 0)", "  export { Tip: Tip }", "}"
    ].join("\n");
    const memberSeparator = ".";
    const useLine = `point C = offset(from: G::H::B${memberSeparator}${publicMember ? "Tip" : "Missing"}, dx: 0, dy: 10)`;
    const source = [
      "nui 1", 'import "./1890-group-library.nui" as lib',
      "namespace G {", "  namespace H {", "    instance B = lib::Marker()", "  }", "}", useLine
    ].join("\n");
    const root = documentFor(rootPath, source);
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost(undefined, roles);
    host.start();
    try {
      await vi.waitFor(() => expect(host.diagnosticsStateFor(root).status).toBe("current"));
      const state = host.diagnosticsStateFor(root);
      if (state.status !== "current" || state.owner !== "multi-document") throw new Error("missing graph-backed diagnostics");
      if (publicMember) expect(state.snapshot.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const pathStart = useLine.indexOf("G::H::B" + memberSeparator);
      const expected = [
        { start: 0, file: rootPath, line: 2, column: 10, width: 1 },
        { start: 3, file: rootPath, line: 3, column: 12, width: 1 },
        { start: 6, file: rootPath, line: 4, column: 13, width: 1 },
        { start: 7 + memberSeparator.length, file: libraryPath, line: 3, column: 11, width: 3 }
      ];
      for (const { start, file, line, column, width } of expected) {
        const definition = await host.provideDefinition(root, new vscode.Position(7, pathStart + start));
        if (!publicMember) {
          expect.soft(definition).toEqual({ handled: true, value: undefined });
          continue;
        }
        expect.soft(definition.handled).toBe(true);
        const links = definition.handled ? definition.value : undefined;
        expect.soft(links?.map(link => ({
          file: link.targetUri.fsPath,
          from: [requiredTargetSelection(link).start.line, requiredTargetSelection(link).start.character],
          to: [requiredTargetSelection(link).end.line, requiredTargetSelection(link).end.character]
        }))).toEqual([{ file, from: [line, column], to: [line, column + width] }]);
      }
    } finally {
      host.dispose();
    }
  });

  it("keeps exact local numeric input Hover while the graph builds, but not after adding an import", async () => {
    const before = "nui 1\npoint A = coordinate(x: 2 + 3, y: 0)\nconst Read: number = A#input#x";
    const after = before.replace("2 + 3", "7");
    const imported = after.replace("nui 1", 'nui 1\nimport "./library.nui" as lib');
    const root = documentFor("/workspace/local-input-hover/main.nui", after);
    const importedRoot = documentFor("/workspace/local-input-hover/main.nui", imported);
    const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    registry.enableSourceHover();
    const original = documentFor("/workspace/local-input-hover/main.nui", before);
    mocks.textDocuments = [original, root, importedRoot];
    registry.getOrSync(original);
    registry.getOrSync(root);
    registry.getOrSync(importedRoot);
    const host = createVscodeModuleMultiDocumentHost(registry, true);
    const diagnostics = vi.spyOn(host, "diagnosticsStateFor").mockReturnValue({
      status: "building", documentVersion: root.version, rootGeneration: 2
    });
    host.start();
    try {
      const graph = vi.fn(() => undefined);
      const presentationFor = vi.fn(() => undefined);
      const provider = createPreparedNuiHoverProvider({ sourceViewFor: registry.peekSourceHover,
        graphViewFor: graph, presentationFor });
      const cancellation = { isCancellationRequested: false } as vscode.CancellationToken;
      const positionFor = (document: TestDocument) => document.positionAt(document.getText().lastIndexOf("input#x") + "input#".length);
      const position = positionFor(root);
      expect(await provider.provideHover(asTextDocument(root), position, cancellation)).toMatchObject({
        range: { start: position, end: root.positionAt(after.lastIndexOf("x") + 1) },
        contents: { value: expect.stringContaining("x: 7") }
      });
      expect(diagnostics).not.toHaveBeenCalled();
      expect(await provider.provideHover(asTextDocument(importedRoot), positionFor(importedRoot), cancellation)).toBeUndefined();
      expect(diagnostics).not.toHaveBeenCalled();
      expect(graph).toHaveBeenCalledExactlyOnceWith(importedRoot, imported);
      for (const wrong of ["A.input.x", "A#input.x", "A#input#unknown"]) {
        const text = after.replace("A#input#x", wrong);
        const document = documentFor("/workspace/local-input-hover/main.nui", text);
        mocks.textDocuments.push(document);
        registry.getOrSync(document);
        const caret = document.positionAt(text.lastIndexOf(wrong) + Math.max(wrong.lastIndexOf("#"), wrong.lastIndexOf(".")) + 1);
        expect(await provider.provideHover(asTextDocument(document), caret, cancellation), wrong).toBeUndefined();
      }
      expect(presentationFor).not.toHaveBeenCalled();
    } finally {
      diagnostics.mockRestore();
      host.dispose();
      registry.dispose();
    }
  });

  it("#1967 hovers the saved public entry with locale selection without evaluating", async () => {
    const rootSource = [
      "nui 1", 'import "./library.nui" as lib', "instance A = lib::Provider()",
      "const Copy: number = A.Visible", "const Quiet: number = A.Quiet"
    ].join("\r\n");
    const root = documentFor("/workspace/slot-doc/main.nui", rootSource);
    const libraryPath = "/workspace/slot-doc/library.nui";
    mocks.files.set(libraryPath, encoder.encode([
      "nui 1", "export module Provider() {",
      "  /// @en", "  /// Private implementation.", "  const Hidden: number = 10", "  const Other: number = 20",
      "  export {", "    /// @ja", "    /// 公開名。", "    /// @en", "    /// Public label.",
      "    Visible: Hidden,", "    Quiet: Other", "  }", "}"
    ].join("\n")));
    mocks.textDocuments = [root];
    const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    registry.enableSourceHover();
    const host = createVscodeModuleMultiDocumentHost(registry, true);
    const sourceViewFor = registry.peekSourceHover;
    const graphViewFor = host.peekSourceHoverGraph.bind(host);
    host.start();
    try {
      await vi.waitFor(() => expect(host.diagnosticsStateFor(asTextDocument(root)).status).toBe("current"));
      let locale = "ja";
      const provider = createPreparedNuiHoverProvider({ sourceViewFor, graphViewFor, displayLanguageFor: () => locale });
      const from = rootSource.indexOf("A.Visible") + 2;
      const position = root.positionAt(from + 1);
      const cancellation = { isCancellationRequested: false } as vscode.CancellationToken;
      const hover = () => provider.provideHover(asTextDocument(root), position, cancellation);
      expect(await hover()).toMatchObject({
        range: { start: root.positionAt(from), end: root.positionAt(from + "Visible".length) },
        contents: { value: "公開名。" }
      });
      locale = "ja-JP";
      expect(await hover()).toMatchObject({ contents: { value: "Public label." } });
      const quiet = root.positionAt(rootSource.indexOf("A.Quiet") + 3);
      expect(await provider.provideHover(asTextDocument(root), quiet, cancellation)).toBeUndefined();
      const read = vi.mocked(vscode.workspace.fs.readFile);
      const readsBefore = read.mock.calls.length;
      const exactView = graphViewFor(root, rootSource);
      expect(exactView).toBeDefined();
      expect(await hover()).toMatchObject({ contents: { value: "Public label." } });
      expect(read.mock.calls.length).toBe(readsBefore);

      const duringObservation: Array<ReturnType<typeof graphViewFor>> = [];
      const observer = host.onSavedDiagnosticObservationChanged(() =>
        duringObservation.push(graphViewFor(root, rootSource))
      );
      try {
        const publications = currentPublicationsFor(root.uri.toString()).length;
        mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));
        expect(duringObservation).toEqual([undefined]);
        expect(await hover()).toBeUndefined();
        await vi.waitFor(() => expect(duringObservation.at(-1)).toBe(exactView));
        expect(currentPublicationsFor(root.uri.toString())).toHaveLength(publications);
        expect(await hover()).toMatchObject({ contents: { value: "Public label." } });

        mocks.files.delete(libraryPath);
        mocks.watcherDeleteListeners[0]?.(vscode.Uri.file(libraryPath));
        expect(graphViewFor(root, rootSource)).toBeUndefined();
        expect(await hover()).toBeUndefined();
        await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(false));
        expect(await hover()).toBeUndefined();
      } finally {
        observer.dispose();
      }
    } finally {
      host.dispose();
      registry.dispose();
    }
  });

  it("hovers a numeric input whose authored value depends on the current saved import graph", async () => {
    const rootSource = [
      "nui 1",
      'import "./library.nui" as lib',
      "module Pattern() {",
      "  instance I = lib::Other(width: 5)",
      "  point A = coordinate(x: I.P#x, y: 0)",
      "  point B = coordinate(x: A#input#x, y: 0)",
      "  export { B: B }",
      "}",
      "instance Use = Pattern()"
    ].join("\n");
    const root = documentFor("/workspace/numeric-input-hover/main.nui", rootSource);
    const libraryPath = "/workspace/numeric-input-hover/library.nui";
    const library = vscode.Uri.file(libraryPath);
    mocks.files.set(libraryPath, encoder.encode([
      "nui 1",
      "export module Other(width: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "  export { P: P }",
      "}"
    ].join("\n")));
    mocks.textDocuments = [root];
    mocks.findFiles.mockResolvedValue([root.uri, library]);
    const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    registry.enableSourceHover();
    const host = createVscodeModuleMultiDocumentHost(registry, true);
    const sourceViewFor = registry.peekSourceHover;
    const graphViewFor = host.peekSourceHoverGraph.bind(host);
    host.start();
    try {
      await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.nodes).toHaveLength(2));
      const session = createLanguageAnalysisSession(rootSource, { stagedRootScalarReferenceRoles: true });
      const provider = createPreparedNuiHoverProvider({ sourceViewFor, graphViewFor });
      const from = rootSource.indexOf("A#input#x") + "A#input#".length;
      const cancellation = { isCancellationRequested: false } as vscode.CancellationToken;

      expect(session.numericConstructionInputHover(from)).toBeNull();
      const result = await provider.provideHover(asTextDocument(root), root.positionAt(from), cancellation);
      expect(result).toMatchObject({
        range: { start: root.positionAt(from), end: root.positionAt(from + 1) },
        contents: { value: expect.stringContaining("x: I.P#x") }
      });

      mocks.files.delete(libraryPath);
      mocks.watcherDeleteListeners[0]?.(library);
      expect(await provider.provideHover(asTextDocument(root), root.positionAt(from), cancellation)).toBeUndefined();
    } finally {
      host.dispose();
      registry.dispose();
    }
  });

  it("uses the exact graph-root Module compile for native Definition and Rename", async () => {
    const rootPath = "/workspace/root.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel()"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Panel() {",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];
    mocks.findFiles.mockResolvedValue([root.uri, vscode.Uri.file(libraryPath)]);

    const host = createVscodeModuleMultiDocumentHost();
    host.start();

    await vi.waitFor(() => {
      expect(latestCurrentGraphFor(root.uri.toString())?.nodes).toHaveLength(2);
    });

    const diagnosticsState = host.diagnosticsStateFor(root);
    expect(diagnosticsState).toMatchObject({ status: "current", owner: "multi-document" });
    if (diagnosticsState.status === "current" && diagnosticsState.owner === "multi-document") {
      expect(diagnosticsState.snapshot.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain("module-unresolved-callee");
    }

    const callLine = rootSource.split("\n")[2]!;
    const callOffset = callLine.indexOf("Panel") + 2;
    const definition = await host.provideDefinition(root, new vscode.Position(2, callOffset));
    assert.isTrue(definition.handled);
    assert.isTrue(definition.handled);
    expect(definition.value?.[0]?.targetUri.toString()).toBe(`file://${libraryPath}`);

    const semantic = await host.languageSemanticSnapshotFor(root);
    assert.isNotNull(semantic);
    const completionSemantic = await host.completionSemanticSnapshotFor(root);
    expect(completionSemantic).not.toBeNull();
    const source = { normalizedSource: rootSource, sourceRevision: semantic!.sourceRevision };
    const completion = queryDslCompletion({
      source,
      position: rootSource.indexOf("lib::Pa") + "lib::Pa".length,
      semantic
    });
    const signature = queryDslSignatureHelp({
      source,
      position: rootSource.indexOf("lib::Panel(") + "lib::Panel(".length,
      semantic
    });
    expect(completion?.candidates.map((candidate) => candidate.label)).toContain("Panel");
    expect(signature?.signatures[0]?.name).toBe("Panel");

    const rename = await host.provideRenameEdits(root, new vscode.Position(2, callOffset), "Renamed");
    assert.isTrue(rename.handled);
    const replacements = editsFor(rename.value);
    expect(replacements.map((replacement) => [replacement.uri.toString(), replacement.newText])).toEqual([
      [`file://${libraryPath}`, "Renamed"],
      [`file://${rootPath}`, "Renamed"]
    ]);

    host.dispose();
  });

  it("provides imported Module completion from an actually incomplete root", async () => {
    const rootPath = "/workspace/root.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Pa"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Panel() {",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    await vi.waitFor(async () => {
      expect(await host.languageSemanticSnapshotFor(root)).toBeNull();
      const snapshot = await host.completionSemanticSnapshotFor(root);
      assert.isNotNull(snapshot);
      const result = queryDslCompletion({
        source: { normalizedSource: rootSource, sourceRevision: snapshot!.sourceRevision },
        position: rootSource.indexOf("lib::Pa") + "lib::Pa".length,
        semantic: snapshot!
      });
      expect(result?.candidates.map((candidate) => candidate.label)).toContain("Panel");
    });
    host.dispose();
  });

  it("provides facade-qualified imported Module completion from an actually incomplete root", async () => {
    const rootPath = "/workspace/root.nui";
    const facadePath = "/workspace/facade.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./facade.nui\" as facade",
      "instance use = facade::Pa"
    ].join("\n");
    const facadeSource = [
      "nui 1",
      "import \"./library.nui\" as library",
      "export library::Panel"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Panel() {",
      "}"
    ].join("\n");
    mocks.files.set(facadePath, encoder.encode(facadeSource));
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    await vi.waitFor(async () => {
      const snapshot = await host.completionSemanticSnapshotFor(root);
      assert.isNotNull(snapshot);
      const result = queryDslCompletion({
        source: { normalizedSource: rootSource, sourceRevision: snapshot!.sourceRevision },
        position: rootSource.indexOf("facade::Pa") + "facade::Pa".length,
        semantic: snapshot!
      });
      expect(result?.candidates.map((candidate) => candidate.label)).toContain("Panel");
    });
    host.dispose();
  });

  it("does not expose private dependency Modules through incomplete imported completion", async () => {
    const rootPath = "/workspace/root.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "module Private() {",
      "}",
      "export module Panel() {",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    await vi.waitFor(async () => {
      const snapshot = await host.completionSemanticSnapshotFor(root);
      assert.isNotNull(snapshot);
      const result = queryDslCompletion({
        source: { normalizedSource: rootSource, sourceRevision: snapshot!.sourceRevision },
        position: rootSource.length,
        semantic: snapshot!
      });
      expect(result?.candidates.map((candidate) => candidate.label)).toContain("Panel");
      expect(result?.candidates.map((candidate) => candidate.label)).not.toContain("Private");
    });
    host.dispose();
  });

  it("fails closed for unavailable or invalid imported completion authority", async () => {
    const rootPath = "/workspace/root.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Pa"
    ].join("\n");
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const unavailableHost = createVscodeModuleMultiDocumentHost();
    unavailableHost.start();
    await vi.waitFor(async () => {
      expect(await unavailableHost.completionSemanticSnapshotFor(root)).toBeNull();
    });
    unavailableHost.dispose();

    mocks.files.set(libraryPath, encoder.encode("nui 3\n"));
    const invalidHost = createVscodeModuleMultiDocumentHost();
    invalidHost.start();
    await vi.waitFor(async () => {
      expect(await invalidHost.completionSemanticSnapshotFor(root)).toBeNull();
    });
    invalidHost.dispose();
  });

  it("publishes exact imported Canvas runtime and fails closed for dirty or deleted dependencies", async () => {
    const rootPath = "/workspace/root.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel()"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Panel() {",
      "  point P = coordinate(x: 3, y: 4)",
      "  line Edge = segment(start: (3, 4), end: (6, 7))",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    const savedFileChanged = vi.spyOn(
      host as unknown as { savedFileChanged: (uri: vscode.Uri, kind: "change" | "create" | "delete") => Promise<void> },
      "savedFileChanged"
    );
    host.start();
    const rootUri = root.uri.toString();
    await vi.waitFor(() => {
      const publication = latestCurrentPublicationFor(rootUri);
      expect(publication?.canvasRuntime).toBeDefined();
    });

    const publication = latestCurrentPublicationFor(rootUri);
    const runtime = publication?.canvasRuntime;
    expect(runtime?.preparedRustEvaluation.rustEligible).toBe(true);
    expect(runtime?.preparedRustEvaluation.input.elements.some((element) => element.name === "P")).toBe(true);
    expect(runtime?.modulePresentation.instanceBaseGeometrySnapshots.length).toBeGreaterThan(0);
    const bodyId = runtime?.preparedRustEvaluation.input.elements.find((element) => element.name === "P")?.id;
    expect(bodyId).toBeDefined();
    if (!bodyId) return;

    const target = await host.canvasSourceDefinitionFor(root, bodyId);
    assert.isTrue(target.handled);
    const caller = rootSource.indexOf("Panel");
    expect(target.value).toMatchObject({
      targetUri: { scheme: "file", fsPath: rootPath },
      normalizedSource: rootSource,
      range: { from: caller, to: caller + "Panel".length },
      sourceIdentity: { kind: "root-current", documentId: rootUri }
    });
    await expect(target.value?.revalidateSourceAuthority?.()).resolves.toBe(true);
    const edgeId = runtime!.preparedRustEvaluation.input.elements.find(element => element.name === "Edge")!.id;
    await expect(host.canvasSourceDefinitionFor(root, edgeId)).resolves.toMatchObject({
      handled: true, value: { range: { from: caller, to: caller + "Panel".length } }
    });

    const sourceDefinition = await host.provideDefinition(root, root.positionAt(caller));
    expect(sourceDefinition).toMatchObject({ handled: true, value: [{ targetUri: { fsPath: libraryPath } }] });

    const dirtyDependency = documentFor(libraryPath, [
      "nui 1",
      "// dirty buffer must not be revealed into the saved target",
      "export module Panel() {",
      "  point P = coordinate(x: 30, y: 40)",
      "}"
    ].join("\n"), { version: 2, dirty: true });
    mocks.textDocuments = [root, dirtyDependency];
    const reportDirtyDependency = vi.fn<(proof: () => Promise<boolean>) => void>();
    const currentGraph = host.diagnosticsStateFor(root);
    if (currentGraph.status !== "current" || currentGraph.owner !== "multi-document") throw Error("missing current graph");
    const definitionOptions = { requireCurrentSnapshot: false, expectedDirtyDependencyGraph: currentGraph.snapshot.graph, reportDirtyDependency };
    const dirtyTarget = await host.canvasSourceDefinitionFor(root, bodyId, definitionOptions);
    expect(dirtyTarget).toEqual({ handled: true, value: undefined });
    await expect(target.value?.revalidateSourceAuthority?.()).resolves.toBe(false);
    expect(reportDirtyDependency).toHaveBeenCalledOnce();
    const exactDirty = reportDirtyDependency.mock.calls[0]![0];
    await expect(exactDirty()).resolves.toBe(true);

    // A revision number alone is not the exact graph authority.
    reportDirtyDependency.mockClear();
    await expect(host.canvasSourceDefinitionFor(root, bodyId, {
      ...definitionOptions, expectedDirtyDependencyGraph: { ...currentGraph.snapshot.graph }
    })).resolves.toEqual({ handled: true, value: undefined });
    expect(reportDirtyDependency).not.toHaveBeenCalled();

    // A dirty dependency does not explain an unknown/foreign target.
    await expect(host.canvasSourceDefinitionFor(root, "foreign-runtime-id", definitionOptions))
      .resolves.toEqual({ handled: true, value: undefined });
    expect(reportDirtyDependency).not.toHaveBeenCalled();

    mocks.textDocuments = [root];
    await expect(exactDirty()).resolves.toBe(false);
    const libraryUri = vscode.Uri.file(libraryPath);
    mocks.files.delete(libraryPath);
    mocks.watcherDeleteListeners[0]?.(libraryUri);
    await savedFileChanged.mock.results.at(-1)?.value;
    await vi.waitFor(() => {
      const current = latestCurrentPublicationFor(rootUri);
      expect(current).toBeDefined();
      expect(current?.canvasRuntime).toBeNull();
    });
    expect(latestCurrentPublicationFor(rootUri)?.documentVersion).toBe(publication?.documentVersion);
    // A missing saved dependency is not a supported dirty refusal, even
    // when a dirty editor for the former library URI remains open.
    mocks.textDocuments = [root, dirtyDependency];
    await expect(host.canvasSourceDefinitionFor(root, bodyId, definitionOptions))
      .resolves.toEqual({ handled: true, value: undefined });
    expect(reportDirtyDependency).not.toHaveBeenCalled();
    mocks.textDocuments = [root];
    const diagnosticsState = host.diagnosticsStateFor(root);
    expect(diagnosticsState).toMatchObject({ status: "current", owner: "multi-document" });
    if (diagnosticsState.status === "current" && diagnosticsState.owner === "multi-document") {
      expect(diagnosticsState.snapshot.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({
          code: "import-missing",
          presentation: { key: "diagnostic.import-missing", parameters: { path: "./library.nui" } }
        })
      ]));
      const importDiagnostic = diagnosticsState.snapshot.diagnostics.find((diagnostic) => diagnostic.code === "import-missing");
      if (!importDiagnostic) throw new Error("missing production import diagnostic");
      expect(diagnosticTextFor(importDiagnostic, "en")).toBe("The imported file './library.nui' was not found.");
      expect(diagnosticTextFor(importDiagnostic, "ja-JP")).toBe("import先「./library.nui」が見つかりません。");
    }

    mocks.files.set(libraryPath, encoder.encode(librarySource));
    mocks.watcherCreateListeners[0]?.(libraryUri);
    await savedFileChanged.mock.results.at(-1)?.value;
    await vi.waitFor(() => {
      const current = latestCurrentPublicationFor(rootUri);
      expect(current?.graph.valid).toBe(true);
      expect(current?.canvasRuntime?.preparedRustEvaluation.rustEligible).toBe(true);
    });

    // The root is unchanged; dependency recovery is a different runtime
    // universe when the saved Module no longer contains the former selection.
    mocks.files.set(libraryPath, encoder.encode("nui 1\nexport module Panel() {\n}"));
    mocks.watcherChangeListeners[0]?.(libraryUri);
    await savedFileChanged.mock.results.at(-1)?.value;
    const recovered = latestCurrentPublicationFor(rootUri);
    expect(recovered?.documentVersion).toBe(publication?.documentVersion);
    expect(recovered?.graph.valid).toBe(true);
    const recoveredIds = recovered?.canvasRuntime?.preparedRustEvaluation.input.elements.map(element => element.id);
    expect(recoveredIds).toBeDefined();
    expect(recoveredIds).not.toContain(bodyId);
    await expect(host.canvasSourceDefinitionFor(root, bodyId))
      .resolves.toEqual({ handled: true, value: undefined });

    const invalidLibrary = "nui 1\nexport module Panel( {";
    mocks.files.set(libraryPath, encoder.encode(invalidLibrary));
    mocks.watcherChangeListeners[0]?.(libraryUri);
    await savedFileChanged.mock.results.at(-1)?.value;
    await vi.waitFor(() => {
      expect(latestCurrentPublicationFor(rootUri)?.graph.valid).toBe(false);
      expect(latestCurrentPublicationFor(rootUri)?.canvasRuntime).toBeNull();
    });

    mocks.files.set(libraryPath, encoder.encode(librarySource));
    mocks.watcherChangeListeners[0]?.(libraryUri);
    await savedFileChanged.mock.results.at(-1)?.value;
    await vi.waitFor(() => {
      const current = latestCurrentPublicationFor(rootUri);
      expect(current?.graph.valid).toBe(true);
      expect(current?.canvasRuntime?.preparedRustEvaluation.rustEligible).toBe(true);
    });

    const readFailure = vi.spyOn(vscode.workspace.fs, "readFile").mockRejectedValue(new Error("simulated read failure"));
    try {
      mocks.watcherChangeListeners[0]?.(libraryUri);
      await savedFileChanged.mock.results.at(-1)?.value;
      expect(latestCurrentPublicationFor(rootUri)?.graph.valid).toBe(false);
    } finally {
      readFailure.mockRestore();
    }

    mocks.watcherChangeListeners[0]?.(libraryUri);
    await savedFileChanged.mock.results.at(-1)?.value;
    await vi.waitFor(() => {
      const current = latestCurrentPublicationFor(rootUri);
      expect(current?.graph.valid).toBe(true);
      expect(current?.canvasRuntime?.preparedRustEvaluation.rustEligible).toBe(true);
    });

    host.dispose();
  });

  it("resolves a root Canvas geometry through the production host runtime identity", async () => {
    const rootPath = "/workspace/root-direct.nui";
    const libraryPath = "/workspace/library-direct.nui";
    const rootSource = [
      "nui 1",
      "import \"./library-direct.nui\" as lib",
      "instance use = lib::Panel()",
      "point Root = coordinate(x: 20, y: 10)"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Panel() {",
      "  point P = coordinate(x: 3, y: 4)",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const rootUri = root.uri.toString();
    await vi.waitFor(() => {
      expect(latestCurrentPublicationFor(rootUri)?.canvasRuntime).toBeDefined();
    });

    const runtime = latestCurrentPublicationFor(rootUri)?.canvasRuntime;
    const rootId = runtime?.preparedRustEvaluation.input.elements.find(
      (element) => element.name === "Root"
    )?.id;
    expect(rootId).toBeDefined();
    if (!rootId) return;

    const target = await host.canvasSourceDefinitionFor(root, rootId);

    expect(target).toMatchObject({
      handled: true,
      value: {
        targetUri: { scheme: "file", fsPath: rootPath },
        normalizedSource: rootSource,
        range: {
          from: rootSource.indexOf("Root"),
          to: rootSource.indexOf("Root") + "Root".length
        },
        sourceIdentity: {
          kind: "root-current",
          documentId: rootUri
        }
      }
    });

    host.dispose();
  });

  it("keeps graph-backed compilation and Canvas source definitions for imported group knot scalars", async () => {
    const rootPath = "/workspace/scalar-knot-root.nui";
    const probePath = "/workspace/scalar-knot-probe.nui";
    const rootSource = [
      "nui 1",
      'import "./scalar-knot-probe.nui" as probe',
      "namespace test {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 20, y: 0)",
      "  point M = coordinate(x: 10, y: 5)",
      "  const bulge: number = 4(step: 0.1)",
      "  curve C = bezier(",
      "    start: A,",
      "    end: B,",
      "    startAngle: 30,",
      "    startLength: bulge,",
      "    endAngle: 150,",
      "    endLength: bulge,",
      "    intermediates: [",
      "      knot(point: M, angle: 0, incoming: bulge, outgoing: bulge),",
      "    ],",
      "  )",
      "}"
    ].join("\n");
    const probeSource = [
      "nui 1",
      "export module Probe() {",
      "  point P = coordinate(x: 0, y: 0)",
      "  export { P: P }",
      "}"
    ].join("\n");
    mocks.files.set(probePath, encoder.encode(probeSource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      await vi.waitFor(() => {
        const publication = latestCurrentPublicationFor(root.uri.toString());
        expect(publication?.graph.valid).toBe(true);
        expect(publication?.graph.nodes).toHaveLength(2);
        expect(publication?.graph.edges).toHaveLength(1);
      });

      const localCompiled = compileFreshCanonicalText(rootSource).doc;
      const compiled = await host.languageSemanticSnapshotFor(root);
      const hostElements = compiled?.compiled.document?.elements ?? [];
      const localPointId = localCompiled.document.elements.find((element) => element.name === "A")?.id;
      const localCurveId = localCompiled.document.elements.find((element) => element.name === "C")?.id;
      const hostPointId = hostElements.find((element) => element.name === "A")?.id;
      const hostCurveId = hostElements.find((element) => element.name === "C")?.id;
      const identityProjection = latestCurrentPublicationFor(root.uri.toString())?.canvasRuntime;
      expect(localPointId).toBeDefined();
      expect(localCurveId).toBeDefined();
      expect(hostPointId).toBeDefined();
      expect(hostCurveId).toBeDefined();
      expect(localPointId).not.toBe(hostPointId);
      expect(localCurveId).not.toBe(hostCurveId);
      expect(identityProjection?.identityOnly).toBe(true);
      const pointOwner = localPointId
        ? sourceOwnerForRuntimeElementId(localCompiled, localPointId)
        : null;
      const curveOwner = localCurveId
        ? sourceOwnerForRuntimeElementId(localCompiled, localCurveId)
        : null;
      const graphIdsBySourceStatementIndex = new Map(identityProjection?.sourceElementRuntimeIdsByStatementIndex ?? []);
      const pointId = pointOwner?.kind === "ordinary"
        ? graphIdsBySourceStatementIndex.get(pointOwner.sourceStatementIndex)
        : undefined;
      const curveId = curveOwner?.kind === "ordinary"
        ? graphIdsBySourceStatementIndex.get(curveOwner.sourceStatementIndex)
        : undefined;
      expect(pointId).toBe(hostPointId);
      expect(curveId).toBe(hostCurveId);
      if (!pointId || !curveId) return;

      const pointTarget = await host.canvasSourceDefinitionFor(root, pointId);
      const curveTarget = await host.canvasSourceDefinitionFor(root, curveId);
      const unprojectedLocalTarget = await host.canvasSourceDefinitionFor(root, localPointId!);
      const pointFrom = rootSource.indexOf("A =");
      const curveFrom = rootSource.indexOf("C =");

      expect(unprojectedLocalTarget).toEqual({ handled: true, value: undefined });
      expect({ compiled: compiled !== null, pointTarget, curveTarget }).toMatchObject({
        compiled: true,
        pointTarget: {
          handled: true,
          value: {
            targetUri: { fsPath: rootPath },
            normalizedSource: rootSource,
            range: { from: pointFrom, to: pointFrom + 1 }
          }
        },
        curveTarget: {
          handled: true,
          value: {
            targetUri: { fsPath: rootPath },
            normalizedSource: rootSource,
            range: { from: curveFrom, to: curveFrom + 1 }
          }
        }
      });
    } finally {
      host.dispose();
    }
  });

  it("leaves single-document Canvas source navigation to the local owner", async () => {
    const rootPath = "/workspace/root-local.nui";
    const rootSource = "nui 1\npoint Root = coordinate(x: 20, y: 10)";
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const rootUri = root.uri.toString();
    await vi.waitFor(() => {
      expect(latestCurrentPublicationFor(rootUri)).toBeDefined();
    });

    const localRuntimeId = compileFreshCanonicalText(rootSource).doc.document.elements.find(
      (element) => element.name === "Root"
    )?.id;
    expect(localRuntimeId).toBeDefined();
    if (!localRuntimeId) return;

    await expect(host.canvasSourceDefinitionFor(root, localRuntimeId)).resolves.toEqual({
      handled: false
    });

    host.dispose();
  });

  it("preserves the caller for a re-export and rejects changed dependency bytes before handoff (#1669)", async () => {
    const dir = "/workspace/canvas-caller-reexport";
    const rootPath = `${dir}/main.nui`;
    const facadePath = `${dir}/facade.nui`;
    const libraryPath = `${dir}/library.nui`;
    const librarySource = "nui 1\nexport module Panel() {\n  point Tip = coordinate(x: 10, y: 0)\n}";
    const facadeSource = 'nui 1\nimport "./library.nui" as lib\nexport lib::Panel';
    const rootSource = 'nui 1\nimport "./facade.nui" as f\ninstance Picked = f::Panel()';
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    mocks.files.set(facadePath, encoder.encode(facadeSource));
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      const id = await vi.waitFor(() => {
        const runtime = latestCurrentPublicationFor(root.uri.toString())?.canvasRuntime;
        const element = runtime?.preparedRustEvaluation.input.elements.find(el => el.name === "Tip");
        if (!element) throw new Error("missing imported runtime element");
        return element.id;
      });
      const caller = rootSource.indexOf("Panel");
      const target = await host.canvasSourceDefinitionFor(root, id);
      expect(target).toMatchObject({
        handled: true, value: { targetUri: { fsPath: rootPath }, range: { from: caller, to: caller + 5 } }
      });
      if (!target.handled || !target.value?.revalidateSourceAuthority) throw new Error("missing navigation authority");
      await expect(host.provideDefinition(root, root.positionAt(caller))).resolves.toMatchObject({
        handled: true, value: [{ targetUri: { fsPath: libraryPath } }]
      });
      // No watcher publication: the handoff must still prove the saved bytes.
      mocks.files.set(facadePath, encoder.encode(facadeSource + "\n// changed on disk"));
      await expect(target.value.revalidateSourceAuthority()).resolves.toBe(false);
    } finally {
      host.dispose();
    }
  });

  it("recovers the importer Canvas runtime after opening a clean dependency following a caller navigation", async () => {
    const rootPath = "/workspace/root.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel()",
      "point Root = coordinate(x: 20, y: 10)"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Panel() {",
      "  point P = coordinate(x: 3, y: 4)",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const rootUri = root.uri.toString();
    await vi.waitFor(() => {
      const runtime = latestCurrentPublicationFor(rootUri)?.canvasRuntime;
      expect(runtime?.preparedRustEvaluation.input.elements.some((element) => element.name === "P")).toBe(true);
      expect(runtime?.preparedRustEvaluation.input.elements.some((element) => element.name === "Root")).toBe(true);
    });

    const initialPublication = latestCurrentPublicationFor(rootUri);
    const importedId = initialPublication?.canvasRuntime?.preparedRustEvaluation.input.elements
      .find((element) => element.name === "P")?.id;
    expect(importedId).toBeDefined();
    if (!importedId) return;

    const target = await host.canvasSourceDefinitionFor(root, importedId);
    expect(target).toMatchObject({
      handled: true,
      value: {
        targetUri: { scheme: "file", fsPath: rootPath },
        normalizedSource: rootSource,
        range: { from: rootSource.indexOf("Panel"), to: rootSource.indexOf("Panel") + 5 },
        sourceIdentity: { kind: "root-current", documentId: rootUri }
      }
    });

    const dependency = documentFor(libraryPath, librarySource);
    mocks.textDocuments = [root, dependency];
    const rootPublicationCountBeforeOpen = currentPublicationsFor(rootUri).length;
    for (const listener of mocks.openListeners) listener(dependency);

    await vi.waitFor(() => {
      expect(currentPublicationsFor(rootUri).length).toBeGreaterThan(rootPublicationCountBeforeOpen);
      const recovered = latestCurrentPublicationFor(rootUri);
      expect(recovered?.graph.rootDocumentId).toBe(rootUri);
      expect(recovered?.canvasRuntime?.rootDocumentId).toBe(rootUri);
      expect(recovered?.canvasRuntime?.preparedRustEvaluation.input.elements.some((element) => element.name === "P")).toBe(true);
      expect(recovered?.canvasRuntime?.preparedRustEvaluation.input.elements.some((element) => element.name === "Root")).toBe(true);
      expect(recovered?.canvasRuntime?.graphRevision).toBe(recovered?.graph.revision);
    });

    host.dispose();
  });

  it("preserves exact same-file compiler diagnostics on imported roots", async () => {
    const rootPath = "/workspace/root.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel()",
      "point Broken = nope(x: 1)"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Panel() {",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    await vi.waitFor(() => {
      const state = host.diagnosticsStateFor(root);
      if (state.status !== "current" || !("owner" in state)) throw new Error("Expected a current diagnostics owner");
      expect(state.owner).toBe("multi-document");
    });

    const state = host.diagnosticsStateFor(root);
    if (state.status === "current" && state.owner === "multi-document") {
      expect(state.snapshot.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({
          code: "unknown-construction",
          presentation: expect.objectContaining({ key: "diagnostic.unknown-construction" })
        })
      ]));
    }
    host.dispose();
  });

  it.each(["place-origin-unresolved", "undefined-drawing-style"] as const)(
    "finalizes Issue #1777 %s diagnostics across save, reopen, and dependency save", async independentCode => {
    const rootPath = "/workspace/issue-1777-main.nui";
    const libraryPath = "/workspace/mini_lib.nui";
    const librarySource = [
      "nui 1",
      "",
      "export module Sample() {",
      "  line Side = segment(",
      "    start: (0, 0),",
      "    end: (10, 10),",
      "  )",
      "  export { Side: Side }",
      "}"
    ].join("\n");
    const rootSourceFor = (origin: "A::P" | "MissingOrigin", exportName: "Side" | "Missing" = "Side") => [
      "nui 1",
      "",
      'import "./mini_lib.nui" as lib',
      "",
      "instance M = lib::Sample()",
      "",
      `line Preview = segment(start: M.${exportName}#start, end: (30, 10))`,
      "",
      "point Q = coordinate(x: 10, y: 0)",
      "",
      "namespace A {",
      "  point P = coordinate(x: 0, y: 0)",
      "}",
      "",
      "group Selected = A::*",
      "layout Layout {",
      `  place Selected(origin: ${origin}, at: (0, 0))`,
      "}"
    ].join("\n");
    let sourceText = rootSourceFor("A::P");
    const rootBase = documentFor(rootPath, sourceText);
    const root = {
      ...rootBase,
      version: 1,
      isDirty: rootBase.isDirty,
      getText: () => sourceText,
      offsetAt: (position: vscode.Position) => normalizedOffsetAt(sourceText, position),
      positionAt: (offset: number) => normalizedPositionAt(sourceText, offset)
    } satisfies TestDocument;
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    host.start();
    const rootUri = root.uri.toString();
    const currentStateFor = async (document: TestDocument, version: number) => {
      let state: ReturnType<typeof host.diagnosticsStateFor> | undefined;
      await vi.waitFor(() => {
        state = host.diagnosticsStateFor(document as unknown as vscode.TextDocument);
        expect(state.status).toBe("current");
        if (state.status === "current") expect(state.documentVersion).toBe(version);
      });
      if (state?.status !== "current" || state.owner !== "multi-document") {
        throw new Error("missing current Issue #1777 graph diagnostics");
      }
      return state;
    };
    const changeRoot = async (document: typeof root, nextSource: string, version: number) => {
      sourceText = nextSource;
      document.version = version;
      document.isDirty = true;
      for (const listener of mocks.changeListeners) listener({ document, contentChanges: [{}] });
      return await currentStateFor(document, version);
    };

    try {
      const initial = await currentStateFor(root, 1);
      const initialPublication = latestCurrentPublicationFor(rootUri)!;
      const initialFingerprint = initialPublication.graph.dependencyFingerprints.find((entry) => entry.documentId === `file://${libraryPath}`)?.savedSourceFingerprint;
      expect(initial.snapshot.diagnostics).toEqual([]);
      expect(initialPublication.graph.rootSource).toMatchObject({ kind: "root-current", normalizedSource: sourceText });
      expect(initialPublication.graph.valid).toBe(true);
      expect(initialPublication.canvasRuntime).toBeTruthy();
      expect(initialFingerprint).toBeDefined();

      root.isDirty = false;
      for (const listener of mocks.saveListeners) listener(root);
      await vi.waitFor(() => {
        const state = host.diagnosticsStateFor(root as unknown as vscode.TextDocument);
        expect(state).toMatchObject({ status: "current", documentVersion: 1, owner: "multi-document" });
      });

      const invalidSource = independentCode === "undefined-drawing-style"
        ? rootSourceFor("A::P").replace("point P =", "point P [MissingStyle] =").split("\nlayout Layout")[0]!
        : rootSourceFor("MissingOrigin");
      const invalid = await changeRoot(root, invalidSource, 2);
      const invalidPublication = latestCurrentPublicationFor(rootUri)!;
      expect(invalid.snapshot.diagnostics.map(({ code, severity, location }) => ({
        code,
        severity,
        sourceKind: location.source.kind,
        sourceDocumentId: location.source.documentId
      }))).toEqual([{
        code: independentCode,
        severity: "error",
        sourceKind: "root-current",
        sourceDocumentId: rootUri
      }]);
      expect(invalidPublication.documentVersion).toBe(2);
      expect(invalidPublication.graph.rootSource).toMatchObject({
        kind: "root-current",
        normalizedSource: invalidSource
      });
      expect(invalidPublication.canvasRuntime).toBeFalsy();
      expect(invalid.snapshot.compiled?.document ?? null).toBeNull();

      root.isDirty = false;
      for (const listener of mocks.saveListeners) listener(root);
      const savedInvalid = await currentStateFor(root, 2);
      expect(savedInvalid.snapshot.diagnostics.map(({ code }) => code)).toEqual([independentCode]);

      mocks.textDocuments = [];
      for (const listener of mocks.closeListeners) listener(root);
      sourceText = invalidSource;
      const reopened = {
        ...documentFor(rootPath, sourceText),
        getText: () => sourceText,
        offsetAt: (position: vscode.Position) => normalizedOffsetAt(sourceText, position),
        positionAt: (offset: number) => normalizedPositionAt(sourceText, offset)
      } satisfies TestDocument;
      mocks.textDocuments = [reopened];
      for (const listener of mocks.openListeners) listener(reopened);
      const reopenedState = await currentStateFor(reopened, 1);
      expect(reopenedState.snapshot.diagnostics.map(({ code }) => code)).toEqual([independentCode]);
      expect(latestCurrentPublicationFor(rootUri)?.canvasRuntime).toBeFalsy();

      const beforeDependencySave = latestCurrentPublicationFor(rootUri)!;
      const nextLibrarySource = `${librarySource}\n// saved dependency generation 2`;
      mocks.files.set(libraryPath, encoder.encode(nextLibrarySource));
      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));
      await vi.waitFor(() => {
        const publication = latestCurrentPublicationFor(rootUri);
        expect(publication?.graph.revision).toBeGreaterThan(beforeDependencySave.graph.revision);
        expect(publication?.graph.dependencyFingerprints.find((entry) => entry.documentId === `file://${libraryPath}`)?.savedSourceFingerprint)
          .not.toBe(initialFingerprint);
      });
      const afterDependencySave = await currentStateFor(reopened, 1);
      expect(afterDependencySave.snapshot.diagnostics.map(({ code }) => code)).toEqual([independentCode]);
      expect(latestCurrentPublicationFor(rootUri)?.canvasRuntime).toBeFalsy();

      const recoveredSource = rootSourceFor("A::P");
      const recovered = await changeRoot(reopened, recoveredSource, 2);
      const recoveredPublication = latestCurrentPublicationFor(rootUri)!;
      expect(recovered.snapshot.diagnostics).toEqual([]);
      expect(recovered.snapshot.graph.rootSource.sourceRevision).toBe(recoveredPublication.graph.rootSource.sourceRevision);
      expect(recoveredPublication.graph.rootSource.normalizedSource).toBe(recoveredSource);
      expect(recoveredPublication.canvasRuntime).toBeTruthy();

      const undefinedExport = await changeRoot(reopened, rootSourceFor("A::P", "Missing"), 3);
      expect(undefinedExport.snapshot.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "module-undefined-export", severity: "error" })
      ]));
      expect(latestCurrentPublicationFor(rootUri)?.canvasRuntime).toBeFalsy();

      const bothErrors = await changeRoot(reopened, rootSourceFor("MissingOrigin", "Missing"), 4);
      expect(bothErrors.snapshot.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "module-undefined-export", severity: "error" }),
        expect.objectContaining({ code: "place-origin-unresolved", severity: "error" })
      ]));
      expect(latestCurrentPublicationFor(rootUri)?.canvasRuntime).toBeFalsy();
    } finally {
      host.dispose();
    }
  });

  it("preserves distinct legacy fallback diagnostics at the same location", async () => {
    const rootPath = "/workspace/root.nui";
    const rootSource = [
      "nui 1",
      "import \"./missing.nui\" as missing",
      "for [ {"
    ].join("\n");
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    await vi.waitFor(() => {
      const state = host.diagnosticsStateFor(root);
      if (state.status !== "current" || !("owner" in state)) throw new Error("Expected a current diagnostics owner");
      expect(state.owner).toBe("multi-document");
    });

    const state = host.diagnosticsStateFor(root);
    if (state.status === "current" && state.owner === "multi-document") {
      const headerOpenOffset = rootSource.indexOf("[");
      const atHeader = state.snapshot.diagnostics.filter((diagnostic) => diagnostic.location.range.from === headerOpenOffset);
      expect(atHeader.map(diagnostic => diagnostic.code).sort()).toEqual([
        "invalid-for-header", "style-reference-list-unclosed", "style-reference-name-required"
      ]);
      expect(new Set(atHeader.map(diagnostic => diagnostic.message)).size).toBe(3);
      expect(atHeader.every((diagnostic) => diagnostic.code !== undefined && diagnostic.presentation !== undefined)).toBe(true);
    }
    host.dispose();
  });

  it("keeps imported Module instance export/member references on exact graph semantics", async () => {
    const rootPath = "/workspace/root.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Direct()",
      "point Used = offset(from: use.Outline, dx: 1, dy: 0)"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Direct() {",
      "  point Outline = coordinate(x: 0, y: 0)",
      "  export { Outline: Outline }",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    host.start();
    await vi.waitFor(() => {
      const state = host.diagnosticsStateFor(root);
      if (state.status !== "current" || !("owner" in state)) throw new Error("Expected a current diagnostics owner");
      expect(state.owner).toBe("multi-document");
    });

    try {
      const state = host.diagnosticsStateFor(root);
      if (state.status !== "current" || state.owner !== "multi-document") throw new Error("missing exact graph state");
      expect(state.snapshot.diagnostics).toEqual([]);
      const position = root.positionAt(rootSource.indexOf("use.Outline") + "use.".length + 1);
      const definition = await host.provideDefinition(asTextDocument(root), position);
      if (!definition.handled) throw new Error("graph did not handle authored member Definition");
      expect(definition.value).toHaveLength(1);
      assert.isTrue(definition.handled);
    expect(definition.value?.[0]?.targetUri.toString()).toBe(`file://${libraryPath}`);
      expect(definition.value?.[0]?.targetSelectionRange).toMatchObject({
        start: { line: 3, character: "  export { ".length },
        end: { line: 3, character: "  export { Outline".length }
      });
    } finally {
      host.dispose();
    }
  });

  it("keeps one defining identity through a saved re-export chain", async () => {
    const rootPath = "/workspace/root.nui";
    const facadePath = "/workspace/facade.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./facade.nui\" as facade",
      "instance use = facade::Panel()"
    ].join("\n");
    const facadeSource = [
      "nui 1",
      "import \"./library.nui\" as library",
      "export library::Panel"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Panel() {",
      "}"
    ].join("\n");
    mocks.files.set(facadePath, encoder.encode(facadeSource));
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];
    mocks.findFiles.mockResolvedValue([
      root.uri,
      vscode.Uri.file(facadePath),
      vscode.Uri.file(libraryPath)
    ]);

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    await vi.waitFor(() => {
      expect(latestCurrentGraphFor(root.uri.toString())?.nodes).toHaveLength(3);
    });

    const diagnosticsState = host.diagnosticsStateFor(root);
    expect(diagnosticsState).toMatchObject({ status: "current", owner: "multi-document" });
    if (diagnosticsState.status === "current" && diagnosticsState.owner === "multi-document") {
      expect(diagnosticsState.snapshot.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain("module-unresolved-callee");
    }

    const callLine = rootSource.split("\n")[2]!;
    const callOffset = callLine.indexOf("Panel") + 2;
    const definition = await host.provideDefinition(root, new vscode.Position(2, callOffset));
    assert.isTrue(definition.handled);
    expect(definition.value?.[0]?.targetUri.toString()).toBe(`file://${libraryPath}`);

    const rename = await host.provideRenameEdits(root, new vscode.Position(2, callOffset), "Renamed");
    assert.isTrue(rename.handled);
    expect(rename.value).toBeDefined();
    const replacements = editsFor(rename.value);
    expect(replacements.map((replacement) => [replacement.uri.toString(), replacement.newText])).toEqual([
      [`file://${facadePath}`, "Renamed"],
      [`file://${libraryPath}`, "Renamed"],
      [`file://${rootPath}`, "Renamed"]
    ]);

    host.dispose();
  });

  it.each([false, true])("renames a Module through open and saved Source including example references %s", async (includeExamples) => {
    const mainPath = "/workspace/main.nui";
    const facadePath = "/workspace/facade.nui";
    const libraryPath = "/workspace/library.nui";
    const mainSource = [
      "nui 1",
      "import \"./library.nui\" as library",
      "import \"./facade.nui\" as facade",
      "instance direct = library::Panel()",
      "instance reexport = facade::Panel()",
      ...(includeExamples ? ["example {", "  instance Trial = facade::Panel()", "}"] : [])
    ].join("\n");
    const facadeSource = [
      "nui 1",
      "import \"./library.nui\" as library",
      "export library::Panel",
      ...(includeExamples ? ["example {", "  instance Trial = library::Panel()", "}"] : [])
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Panel() {",
      "}",
      ...(includeExamples ? ["example {", "  instance Trial = Panel()", "}"] : [])
    ].join("\n");
    mocks.files.set(facadePath, encoder.encode(facadeSource));
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const main = documentFor(mainPath, mainSource);
    const library = documentFor(libraryPath, librarySource);
    mocks.textDocuments = [main];
    mocks.findFiles.mockResolvedValue(includeExamples ? [vscode.Uri.file(facadePath)] : []);

    const host = createVscodeModuleMultiDocumentHost();
    host.start();

    await vi.waitFor(() => {
      expect(latestCurrentGraphFor(main.uri.toString())?.nodes).toHaveLength(3);
    });
    mocks.textDocuments.push(library);
    for (const listener of mocks.openListeners) listener(library);
    await vi.waitFor(() => {
      expect(latestCurrentGraphFor(library.uri.toString())?.nodes).toHaveLength(1);
    });

    const provider = createNuiRenameProvider(() => createLanguageAnalysisSession(librarySource));
    const declarationLine = librarySource.split("\n")[1]!;
    const declarationPosition = new vscode.Position(1, declarationLine.indexOf("Panel") + 2);
    await expect(provider.prepareRename!(library, declarationPosition, undefined as never)).resolves.toMatchObject({
      placeholder: "Panel",
      range: {
        start: { line: 1, character: declarationLine.indexOf("Panel") },
        end: { line: 1, character: declarationLine.indexOf("Panel") + "Panel".length }
      }
    });

    const edit = await provider.provideRenameEdits!(library, declarationPosition, "Renamed", undefined as never);
    const replacements = editsFor(edit);
    const sourceByUri = new Map([
      [library.uri.toString(), librarySource],
      [vscode.Uri.file(facadePath).toString(), facadeSource],
      [main.uri.toString(), mainSource]
    ]);
    const offsetFor = (source: string, position: { line: number; character: number }): number => {
      const lines = source.split("\n");
      return lines.slice(0, position.line).reduce((offset, line) => offset + line.length + 1, 0) + position.character;
    };
    expect(replacements.map((replacement) => {
      const source = sourceByUri.get(replacement.uri.toString())!;
      const from = offsetFor(source, replacement.range.start);
      const to = offsetFor(source, replacement.range.end);
      return [replacement.uri.toString(), source.slice(from, to), replacement.newText];
    })).toEqual([
      [`file://${facadePath}`, "Panel", "Renamed"],
      ...(includeExamples ? [[`file://${facadePath}`, "Panel", "Renamed"]] : []),
      [`file://${libraryPath}`, "Panel", "Renamed"],
      ...(includeExamples ? [[`file://${libraryPath}`, "Panel", "Renamed"]] : []),
      [`file://${mainPath}`, "Panel", "Renamed"],
      [`file://${mainPath}`, "Panel", "Renamed"],
      ...(includeExamples ? [[`file://${mainPath}`, "Panel", "Renamed"]] : [])
    ]);
    expect(replacements.map((replacement) => [
      replacement.uri.toString(),
      replacement.range.start.line,
      replacement.range.start.character,
      replacement.range.end.line,
      replacement.range.end.character
    ])).toEqual([
      [`file://${facadePath}`, 2, facadeSource.split("\n")[2]!.indexOf("Panel"), 2, facadeSource.split("\n")[2]!.indexOf("Panel") + "Panel".length],
      ...(includeExamples ? [[`file://${facadePath}`, 4, 28, 4, 33]] : []),
      [`file://${libraryPath}`, 1, declarationLine.indexOf("Panel"), 1, declarationLine.indexOf("Panel") + "Panel".length],
      ...(includeExamples ? [[`file://${libraryPath}`, 4, 19, 4, 24]] : []),
      [`file://${mainPath}`, 3, mainSource.split("\n")[3]!.indexOf("Panel"), 3, mainSource.split("\n")[3]!.indexOf("Panel") + "Panel".length],
      [`file://${mainPath}`, 4, mainSource.split("\n")[4]!.indexOf("Panel"), 4, mainSource.split("\n")[4]!.indexOf("Panel") + "Panel".length],
      ...(includeExamples ? [[`file://${mainPath}`, 6, 27, 6, 32]] : [])
    ]);

    host.dispose();
  });

  it("#1636 routes local Rename through graph-aware semantics with an imported Module instance", async () => {
    const rootPath = "/workspace/patterns/1536.nui";
    const libraryPath = "/workspace/modules/library.nui";
    const rootSource = [
      "nui 1",
      'import "../modules/library.nui" as lib',
      "const rename_probe: number = 15",
      "const use_angle: number = rename_probe + 5",
      "point Angle = coordinate(x: use_angle, y: 0)",
      "",
      "instance top = lib::Panel()"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "",
      "export module Panel() {",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      await vi.waitFor(() => {
        const state = host.diagnosticsStateFor(root);
        expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true);
        expect(state).toMatchObject({ status: "current", owner: "multi-document" });
        if (state.status === "current" && state.owner === "multi-document") {
          expect(state.snapshot.diagnostics).toEqual([]);
        }
      });

      const isolatedSession = createLanguageAnalysisSession(rootSource);
      expect(isolatedSession.diagnostics().map((diagnostic) => diagnostic.code)).toContain("module-unresolved-callee");

      const sessionFor = vi.fn(() => createLanguageAnalysisSession(rootSource));
      const provider = createNuiRenameProvider(sessionFor);
      const declarationOffset = rootSource.indexOf("rename_probe");
      const referenceOffset = rootSource.lastIndexOf("rename_probe");
      const declaration = normalizedPositionAt(rootSource, declarationOffset);
      const reference = normalizedPositionAt(rootSource, referenceOffset);

      const hostPrepared = await host.prepareRename(root, declaration);
      assert.isTrue(hostPrepared.handled);
      if (!hostPrepared.handled) throw new Error("expected graph-aware Rename handling");
      expect(hostPrepared.value).toMatchObject({
        placeholder: "rename_probe",
        range: {
          start: normalizedPositionAt(rootSource, 51),
          end: normalizedPositionAt(rootSource, 63)
        }
      });
      await expect(provider.prepareRename!(root as unknown as vscode.TextDocument, declaration, undefined as never)).resolves.toMatchObject({
        placeholder: "rename_probe"
      });
      const semantic = await host.languageSemanticSnapshotFor(root);
      assert.isNotNull(semantic);
      if (!semantic || !isLastGoodDslDocument(semantic.compiled)) {
        throw new Error("expected the exact current compiled imported root");
      }

      const hostEdit = await host.provideRenameEdits(root, reference, "renamed_probe");
      assert.isTrue(hostEdit.handled);
      if (!hostEdit.handled || !hostEdit.value) throw new Error("expected graph-aware Rename edits");
      const hostReplacements = (hostEdit.value as unknown as { replacements: Array<{
        range: vscode.Range;
        newText: string;
      }> }).replacements;
      const offsetsFor = (range: vscode.Range) => {
        const lines = rootSource.split("\n");
        const offsetAt = (position: vscode.Position) =>
          lines.slice(0, position.line).reduce((offset, line) => offset + line.length + 1, 0) + position.character;
        return [offsetAt(range.start), offsetAt(range.end)];
      };
      expect(hostReplacements.map((replacement) => [
        ...offsetsFor(replacement.range),
        replacement.newText
      ])).toEqual([
        [51, 63, "renamed_probe"],
        [103, 115, "renamed_probe"]
      ]);

      const providerEdit = await provider.provideRenameEdits!(
        root as unknown as vscode.TextDocument,
        reference,
        "renamed_probe",
        undefined as never
      ) as unknown as { replacements: Array<{ range: vscode.Range; newText: string }> };
      expect(providerEdit.replacements.map((replacement) => [
        ...offsetsFor(replacement.range),
        replacement.newText
      ])).toEqual([
        [51, 63, "renamed_probe"],
        [103, 115, "renamed_probe"]
      ]);
      expect(sessionFor).not.toHaveBeenCalled();

      const candidateSource = [...hostReplacements]
        .sort((left, right) => offsetsFor(right.range)[0]! - offsetsFor(left.range)[0]!)
        .reduce((source, replacement) => {
          const [from, to] = offsetsFor(replacement.range);
          return source.slice(0, from!) + replacement.newText + source.slice(to!);
        }, rootSource);
      const originalGraph = semantic.compiled.moduleRuntimeContext?.graph;
      if (!originalGraph) throw new Error("missing imported-root module graph");
      const rootNode = originalGraph.nodes.get(originalGraph.rootDocumentId);
      const dependencyNode = [...originalGraph.nodes.values()].find((node) => node.documentId !== originalGraph.rootDocumentId);
      const dependencySource = dependencyNode?.artifact.source;
      if (!rootNode || dependencySource?.kind !== "dependency-saved") {
        throw new Error("missing exact saved Module dependency snapshot");
      }
      const candidateRootSource = {
        kind: "root-current" as const,
        documentId: originalGraph.rootDocumentId,
        normalizedSource: candidateSource,
        sourceRevision: semantic.compiled.spans.sourceMap.sourceRevision + 1
      };
      const candidateGraph = await buildMultiDocumentImportGraph({
        root: candidateRootSource,
        loader: {
          loadSavedDependency: async () => ({ status: "loaded" as const, snapshot: dependencySource })
        },
        declarationContributors: [moduleDeclarationContributor],
        rootStatementIdByStatementIndex: rootNode.artifact.statementIdByStatementIndex
      });
      expect(candidateGraph.valid).toBe(true);
      const candidateModuleAnalysis = analyzeMultiDocumentModuleSemantics(candidateGraph);
      const candidateModuleContext = createModuleRuntimeContext(candidateGraph, candidateModuleAnalysis);
      expect(candidateModuleContext.valid).toBe(true);
      const candidateRoot = candidateGraph.nodes.get(candidateGraph.rootDocumentId);
      if (!candidateRoot) throw new Error("missing candidate root graph artifact");
      const candidate = compileDslDocument(candidateSource, {
        preparsed: candidateRoot.artifact.parsed,
        sourceRevision: candidateRootSource.sourceRevision,
        assignedStatementIds: candidateRoot.artifact.statementIdByStatementIndex,
        moduleRuntimeContext: candidateModuleContext
      });
      expect(candidate.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      expect(isLastGoodDslDocument(candidate)).toBe(true);
      if (!isLastGoodDslDocument(candidate)) throw new Error("expected a valid rename candidate compile");
      const evaluate = (compiled: LastGoodDslDocument) =>
        evaluateElements(
          compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
        );
      const beforeEvaluation = evaluate(semantic.compiled);
      const afterEvaluation = evaluate(candidate);
      const scalarBindingId = (compiled: typeof semantic.compiled, name: string) => {
        const binding = compiled.bindingAnalysis?.catalog.bindings.find((entry) => entry.name === name);
        if (!binding) throw new Error(`missing scalar binding ${name}`);
        return binding.id;
      };
      expect(beforeEvaluation.computedScalarBindings?.get(scalarBindingId(semantic.compiled, "rename_probe")))
        .toMatchObject({ status: "ok", value: { value: 15 } });
      expect(beforeEvaluation.computedScalarBindings?.get(scalarBindingId(semantic.compiled, "use_angle")))
        .toMatchObject({ status: "ok", value: { value: 20 } });
      expect(afterEvaluation.computedScalarBindings?.get(scalarBindingId(candidate, "renamed_probe")))
        .toMatchObject({ status: "ok", value: { value: 15 } });
      expect(afterEvaluation.computedScalarBindings?.get(scalarBindingId(candidate, "use_angle")))
        .toMatchObject({ status: "ok", value: { value: 20 } });
      expect(semantic.compiled.bindingAnalysis?.initializerReferences
        .filter((reference) => reference.name === "rename_probe")
        .map((reference) => reference.resolution.kind === "resolved" ? reference.resolution.binding.id : null))
        .toEqual([scalarBindingId(semantic.compiled, "rename_probe")]);
      expect(candidate.bindingAnalysis?.initializerReferences
        .filter((reference) => reference.name === "renamed_probe")
        .map((reference) => reference.resolution.kind === "resolved" ? reference.resolution.binding.id : null))
        .toEqual([scalarBindingId(candidate, "renamed_probe")]);
      expect(afterEvaluation.errors).toEqual(beforeEvaluation.errors);
      expect(afterEvaluation.computedGeometry).toEqual(beforeEvaluation.computedGeometry);
      expect(candidate.moduleRuntimeContext?.valid).toBe(true);
      expect(candidate.moduleRuntimeContext?.rootDocumentId).toBe(semantic.compiled.moduleRuntimeContext?.rootDocumentId);
      const beforeGraph = semantic.compiled.moduleRuntimeContext?.graph;
      const afterGraph = candidate.moduleRuntimeContext?.graph;
      const beforeImport = semantic.compiled.moduleRuntimeContext?.graph.nodes
        .get(semantic.compiled.moduleRuntimeContext.rootDocumentId)?.artifact.imports[0];
      const afterImport = candidate.moduleRuntimeContext?.graph.nodes
        .get(candidate.moduleRuntimeContext.rootDocumentId)?.artifact.imports[0];
      assert.isDefined(beforeImport);
      assert.isDefined(afterImport);
      const beforeEdge = beforeGraph?.edges.find(edge =>
        edge.importIdentity.localIdentity === beforeImport.identity.localIdentity &&
        edge.importerDocumentId === beforeGraph.rootDocumentId && edge.status === "resolved");
      const afterEdge = afterGraph?.edges.find(edge =>
        edge.importIdentity.localIdentity === afterImport.identity.localIdentity &&
        edge.importerDocumentId === afterGraph.rootDocumentId && edge.status === "resolved");
      assert.isDefined(beforeEdge?.targetDocumentId);
      assert.isDefined(afterEdge?.targetDocumentId);
      expect({
        localIdentity: afterImport.identity.localIdentity,
        alias: afterImport.alias,
        importPath: afterImport.importPath,
        targetDocumentId: afterEdge.targetDocumentId
      }).toEqual({
        localIdentity: beforeImport.identity.localIdentity,
        alias: beforeImport.alias,
        importPath: beforeImport.importPath,
        targetDocumentId: beforeEdge.targetDocumentId
      });
      expect(candidate.document?.elements.find((element) => element.name === "top")?.type)
        .toBe(semantic.compiled.document?.elements.find((element) => element.name === "top")?.type);
    } finally {
      host.dispose();
    }
  });

  it.each(["start", "end"] as const)("#1743 keeps current partial Missing#%s separate from stale proof", async missingKey => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string") throw new Error("expected shared Rust prebuild");
    const source = issue1743Stage8.replace("Visible.start", "Missing#" + missingKey) +
      "\nline Follower = segment(start: Probe#start, end: (140, 0))\n";
    const root = documentFor("/workspace/issue-1743-current-partial.nui", source);
    mocks.files.set("/workspace/mini_lib.nui", encoder.encode(issue1743MiniLib));
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    host.start();
    try {
      const publication = () => latestCurrentPublicationFor(root.uri.toString())?.canvasRuntime;
      await vi.waitFor(() => expect(publication()?.partialEvaluation).toBe(true));
      const current = publication()!;
      expect(current.staleForCurrent).toBeUndefined();
      expect(host.staleCanvasReferenceContinuityFor(asTextDocument(root))).toBeNull();
      const input = current.preparedRustEvaluation.input;
      const evaluation = evaluationPayloadToResult(await rust.evaluateInput(input));
      const id = (name: string) => input.elements.find(element => element.name === name)!.id;
      expect(evaluation.computedGeometry.get(id("Visible"))).toMatchObject({
        start: { x: 0, y: 0 }, end: { x: 80, y: 0 }
      });
      expect(evaluation.computedGeometry.get(id("Tip"))).toMatchObject({ x: 10, y: 0 });
      expect(evaluation.computedGeometry.has(id("Probe"))).toBe(false);
      expect(evaluation.computedGeometry.has(id("Follower"))).toBe(false);
      expect(evaluation.errors).toEqual(expect.arrayContaining([
        expect.objectContaining({ elementId: id("Probe"), missingDependencyId: "Missing" }),
        expect.objectContaining({ elementId: id("Follower"), missingDependencyId: id("Probe") })
      ]));
    } finally {
      host.dispose();
      rust.dispose();
    }
  });

  it.each(["delete/recreate", "close/reopen", "saved dependency changed"] as const)("#1743 proves exact last-good Rust input, then retires it on %s", async (cause) => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string") throw new Error("expected shared Rust prebuild");
    const rootPath = "/workspace/issue-1743-stage8.nui";
    const libraryPath = "/workspace/mini_lib.nui";
    const authored = issue1743Stage8.replace("Visible.start", "Visible#start");
    let text = authored;
    const root = { ...documentFor(rootPath, text), getText: () => text };
    mocks.files.set(libraryPath, encoder.encode(issue1743MiniLib));
    mocks.textDocuments = [root];
    const document = asTextDocument(root);
    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    host.start();
    try {
      await vi.waitFor(() => expect(latestCurrentPublicationFor(root.uri.toString())?.canvasRuntime?.preparedRustEvaluation.rustEligible).toBe(true));
      const oldPrepared = latestCurrentPublicationFor(root.uri.toString())!.canvasRuntime!.preparedRustEvaluation;
      const evaluation = evaluationPayloadToResult(await rust.evaluateInput(oldPrepared.input));
      expect(evaluation.errors).toEqual([]);
      const oldLine = [...evaluation.computedGeometry.values()].find(geometry =>
        geometry.kind === "line" && geometry.start.x === 0 && geometry.end.x === 80 && geometry.start.y === 0 && geometry.end.y === 0
      );
      const oldPoint = [...evaluation.computedGeometry.values()].find(geometry =>
        geometry.kind === "point" && geometry.x === 10 && geometry.y === 0
      );
      expect(oldLine).toBeDefined();
      expect(oldPoint).toBeDefined();
      text = authored.replace("Visible#start", "Missing");
      root.version += 1;
      root.isDirty = true;
      for (const listener of mocks.changeListeners) listener({ document: root });
      await vi.waitFor(() => expect(latestCurrentPublicationFor(root.uri.toString())?.canvasRuntime?.staleForCurrent?.status).toBe("stale"));
      const continuity = host.staleCanvasReferenceContinuityFor(document);
      expect(continuity).not.toBeNull();
      if (!continuity) throw new Error("expected adjacent exact continuity");
      expect(continuity.oldPrepared).toBe(oldPrepared);
      for (const [elementId, literal] of [[oldLine!.elementId, "Visible#start"], [oldPoint!.elementId, "N.Tip"]] as const) {
        const proof = proveStaleCanvasReference({
          continuity, accepted: { prepared: oldPrepared, evaluation }, elementId,
          oldCanvasEligibleElementIds: new Set([elementId])
        });
        if (proof.status !== "unverified") throw Error(proof.reason + ": " + literal);
        expect(proof.leaves.map(leaf => leaf.sourceText)).toContain(literal);
      }
      if (cause === "delete/recreate") {
        // Delete the complete declaration, then recreate the same name and
        // bytes without any intervening evaluation. Both changes are witnessed.
        for (const next of [text.replace("line Visible = segment(start: Base, end: (80, 0))", "// removed Visible"), text]) {
          text = next;
          root.version += 1;
          for (const listener of mocks.changeListeners) listener({ document: root });
        }
        expect(continuity.isCurrent()).toBe(false);
        await vi.waitFor(() => expect(latestCurrentPublicationFor(root.uri.toString())?.documentVersion).toBe(root.version));
        expect(host.staleCanvasReferenceContinuityFor(document)).toBeNull();
      } else if (cause === "close/reopen") {
        mocks.textDocuments = [];
        for (const listener of mocks.closeListeners) listener(root);
        const reopened = documentFor(rootPath, text, { version: root.version, dirty: true });
        mocks.textDocuments = [reopened];
        for (const listener of mocks.openListeners) listener(reopened);
        expect(continuity.isCurrent()).toBe(false);
        await vi.waitFor(() => expect(host.diagnosticsStateFor(asTextDocument(reopened)).status).toBe("current"));
        expect(host.staleCanvasReferenceContinuityFor(asTextDocument(reopened))).toBeNull();
      } else {
        mocks.files.set(libraryPath, encoder.encode(issue1743MiniLib.replace("dx: 10", "dx: 11")));
        const uri = vscode.Uri.file(libraryPath);
        for (const listener of mocks.watcherChangeListeners) listener(uri);
        expect(continuity.isCurrent()).toBe(false);
        expect(host.staleCanvasReferenceContinuityFor(document)).toBeNull();
      }
    } finally {
      host.dispose();
      rust.dispose();
    }
  });

  it("#1843 projects root definitions to the exact open alias without changing canonical source authority", async () => {
    const folder = mkdtempSync(join(realpathSync(tmpdir()), "nui-1843-f12-"));
    const actual = join(folder, "real");
    const alias = join(folder, "alias");
    const libraryPath = join(actual, "library.nui");
    const canonicalPath = join(actual, "root.nui");
    const openedPath = join(alias, "root.nui");
    const canonicalUri = vscode.Uri.file(canonicalPath).toString();
    const libraryUri = vscode.Uri.file(libraryPath).toString();
    const librarySource = "nui 1\nexport module Panel() {\n  line Edge = segment(start: (1, 2), end: (3, 4))\n  export { Edge: Edge }\n}";
    const source = [
      "nui 1", 'import "./library.nui" as lib', "instance I = lib::Panel()",
      "line L = segment(start: (0, 10), end: (20, 10))",
      "transformCopy C(", "  startPoint: (0, 0),", "  endPoint: (100, 50),", "  parts: [local: L],", ")",
      "point Probe = offset(from: C.local#start, dx: 1, dy: 0)",
      "point Local = offset(from: L#start, dx: 1, dy: 0)",
      "point Imported = offset(from: I.Edge#start, dx: 1, dy: 0)"
    ].join("\n");
    const root = documentFor(openedPath, source);
    const openedUri = root.uri.toString();
    const native = asTextDocument(root);
    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    try {
      mkdirSync(actual);
      symlinkSync(actual, alias, "dir");
      writeFileSync(canonicalPath, source);
      writeFileSync(libraryPath, librarySource);
      expect(realpathSync(openedPath)).toBe(canonicalPath);
      expect(readFileSync(openedPath, "utf8")).toBe(source);
      expect(openedUri).not.toBe(canonicalUri);
      expect(String(canonicalVscodeDocumentId(native.uri))).toBe(canonicalUri);
      mocks.files.set(libraryPath, encoder.encode(readFileSync(libraryPath, "utf8")));
      mocks.files.set(join(alias, "library.nui"), encoder.encode(readFileSync(join(alias, "library.nui"), "utf8")));
      mocks.textDocuments = [root];
      host.start();
      await vi.waitFor(() => {
        const publication = latestCurrentPublicationFor(openedUri);
        expect(publication?.graph.valid, JSON.stringify(publication?.graph.diagnostics)).toBe(true);
      });
      const cases = [
        { name: "ordinary local name", offset: source.indexOf("L#start, dx"), text: source, token: "L", declaration: source.indexOf("line L") + 5, uri: openedUri },
        { name: "qualified root operand", offset: source.indexOf("C.local#start") + 2, text: source, token: "local", declaration: source.indexOf("local: L"), uri: openedUri },
        { name: "saved imported Module", offset: source.indexOf("Panel()"), text: librarySource, token: "Panel", declaration: librarySource.indexOf("Panel"), uri: libraryUri },
        { name: "saved imported part", offset: source.indexOf("I.Edge#start") + 2, text: librarySource, token: "Edge", declaration: librarySource.indexOf("Edge: Edge"), uri: libraryUri }
      ];
      for (const item of cases) {
        const result = await host.provideDefinition(native, root.positionAt(item.offset));
        const link = handledValue(result)?.[0];
        expect.soft(link?.targetUri.toString(), item.name).toBe(item.uri);
        expect.soft(link?.targetSelectionRange, item.name).toEqual(new vscode.Range(
          normalizedPositionAt(item.text, item.declaration),
          normalizedPositionAt(item.text, item.declaration + item.token.length)
        ));
      }
      const state = await host.languageSemanticSnapshotFor(native);
      const rootId = state?.compiled.document?.elements.find(e => e.name === "Probe")?.id;
      const importedId = latestCurrentPublicationFor(openedUri)?.canvasRuntime?.preparedRustEvaluation.input.elements
        .find(e => e.name === "Edge")?.id;
      if (!rootId || !importedId) throw new Error("Expected current ordinary and imported Canvas subjects");
      for (const [name, id, start, size] of [
        ["root Canvas", rootId, source.indexOf("point Probe") + 6, 5],
        ["imported body redirects to caller", importedId, source.indexOf("Panel()"), 5]
      ] as const) {
        const resolution = await host.canvasSourceDefinitionFor(native, id, { requireCurrentSnapshot: true });
        const target = handledValue(resolution);
        expect.soft(target?.targetUri.toString(), name).toBe(openedUri);
        expect.soft(target, name).toMatchObject({
          normalizedSource: source, range: { from: start, to: start + size },
          sourceIdentity: { documentId: canonicalUri, kind: "root-current" }
        });
        await expect(target?.revalidateSourceAuthority?.()).resolves.toBe(true);
        const foreign = documentFor(canonicalPath, source);
        await expect(host.canvasSourceDefinitionFor(asTextDocument(foreign), id, { requireCurrentSnapshot: true }))
          .resolves.toEqual({ handled: true, value: undefined });
      }
    } finally {
      host.dispose();
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it.each(["local", "import-only", "unrelated-instances", "imported-parts"] as const)(
    "#1757 evaluates named copies through the VS Code Host with %s",
    async (variant) => {
      const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
      if (typeof prebuiltBinaryPath !== "string" || !prebuiltBinaryPath) {
        throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
      }
      const directory = realpathSync(mkdtempSync(join(tmpdir(), "nui-copy-host-")));
      const rootPath = join(directory, "copy-root.nui");
      const libraryPath = join(directory, "copy-lib.nui");
      const librarySource = `nui 1
export module Helper(x: number) {
  line Edge = segment(start: (x, 0), end: (x, 20))
  export { Edge: Edge }
}`;
      const imported = variant !== "local";
      const instances = variant === "unrelated-instances" || variant === "imported-parts";
      const importedParts = variant === "imported-parts";
      const rootSource = [
        "nui 1",
        ...(imported ? ['import "./copy-lib.nui" as lib'] : []),
        ...(instances ? ["instance I = lib::Helper(x: 10)", "instance J = lib::Helper(x: 40)"] : []),
        "line L = segment(start: (0, 10), end: (20, 10))",
        "transformCopy C(",
        "  startPoint: (0, 0),",
        "  endPoint: (100, 50),",
        importedParts ? "  parts: [local: L, first: I.Edge, second: J.Edge]," : "  parts: [local: L],",
        ")",
        "point Probe = offset(from: C.local#start, dx: 1, dy: 0)",
        ...(importedParts ? ["point Other = offset(from: C.first#end, dx: 1, dy: 0)"] : [])
      ].join("\n");
      writeFileSync(rootPath, rootSource);
      writeFileSync(libraryPath, librarySource);
      mocks.files.set(libraryPath, encoder.encode(readFileSync(libraryPath, "utf8")));
      let currentText = readFileSync(rootPath, "utf8");
      const root = {
        ...documentFor(rootPath, currentText),
        getText: () => currentText,
        offsetAt: (position: vscode.Position) => normalizedOffsetAt(currentText, position),
        positionAt: (offset: number) => normalizedPositionAt(currentText, offset)
      };
      mocks.textDocuments = [root];
      const host = createVscodeModuleMultiDocumentHost(undefined, true);
      host.start();
      try {
        if (imported) await vi.waitFor(() => {
          const graph = latestCurrentGraphFor(root.uri.toString());
          expect(graph?.valid, JSON.stringify(graph?.diagnostics)).toBe(true);
        });
        const semantic = await host.languageSemanticSnapshotFor(root);
        const compiled = imported ? semantic?.compiled : compileFreshCanonicalText(rootSource, true).doc;
        expect(compiled?.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
        expect(compiled?.document?.elements.map(element => element.name)).toContain("local");
        if (!compiled || !isLastGoodDslDocument(compiled)) throw new Error("Expected the current compiled root");
        const current = latestCurrentPublicationFor(root.uri.toString());
        const prepared = imported ? current?.canvasRuntime?.preparedRustEvaluation
          : prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex }));
        expect(prepared?.rustEligible).toBe(true);
        if (!prepared) throw new Error("Expected the current host's Rust input");
        const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
        try {
          const input = prepared.input;
          const payload = await rust.evaluateInput(input);
          expect(payload.errors).toEqual([]);
          expect(payload.geometryValueErrors ?? []).toEqual([]);
          const expected = {
            local: { start: { x: 100, y: 60 }, end: { x: 120, y: 60 } },
            ...(importedParts ? {
              first: { start: { x: 110, y: 50 }, end: { x: 110, y: 70 } },
              second: { start: { x: 140, y: 50 }, end: { x: 140, y: 70 } }
            } : {})
          };
          for (const [name, endpoints] of Object.entries(expected)) {
            const id = input.elements.find(element => element.name === name)?.id;
            expect(id).toBeDefined();
            expect(evaluationPayloadToResult(payload).computedGeometry.get(id!)).toMatchObject(endpoints);
          }
          if (instances) {
            const offset = rootSource.indexOf("C.local#start");
            const sourceRevision = compiled.spans.sourceMap.sourceRevision;
            const target = queryDslReferencePickTarget({
              source: { normalizedSource: rootSource, sourceRevision },
              position: offset,
              semantic: { sourceRevision, sourceText: rootSource, compiled }
            });
            expect(target).toBeTruthy();
            const result = evaluationPayloadToResult(payload);
            const candidates = referencePickCandidates({ compiled, evaluation: result, target, stagedAuthoredMembers: true });
            const expectedCandidates: readonly (readonly [string, number, number])[] = importedParts
              ? [["local", 100, 60], ["first", 110, 50], ["second", 140, 50]]
              : [["local", 100, 60]];
            for (const [name, x, y] of expectedCandidates) {
              const id = input.elements.find(element => element.name === name)?.id;
              const candidate = candidates.find(entry => entry.elementId === id);
              expect(candidate?.options).toContainEqual(expect.objectContaining({
                reference: { base: `C::${name}`, pointKey: "start", authoredMember: { receiver: "C", name } },
                point: expect.objectContaining({ x, y })
              }));
            }
          }
        } finally {
          rust.dispose();
        }
        if (instances) {
          const editorDocument = root as unknown as vscode.TextDocument;
          const session = vi.fn(() => createLanguageAnalysisSession(rootSource, { stagedRootScalarReferenceRoles: true }));
          const rename = createNuiRenameProvider(session);
          const definition = createNuiDefinitionProvider(session);
          const references = createNuiReferenceProvider(session);
          const projectRoot = async (next: string) => {
            currentText = next;
            root.version += 1;
            root.isDirty = true;
            mocks.changeListeners[0]?.({ document: root });
            await vi.waitFor(() => expect(host.diagnosticsStateFor(editorDocument)).toMatchObject({
              status: "current", documentVersion: root.version, owner: "multi-document"
            }));
            const active = await host.languageSemanticSnapshotFor(root);
            if (!active?.compiled) throw new Error("Expected the edited graph's compiled root");
            return active.compiled;
          };
          const head = rootSource.indexOf("transformCopy C") + "transformCopy ".length;
          const local = rootSource.indexOf("local: L");
          const useLocal = rootSource.indexOf("C.local#start");
          const headOffsets = importedParts
            ? [head, useLocal, rootSource.indexOf("C.first#end")]
            : [head, useLocal];
          const memberOffsets = [local, useLocal + "C.".length];
          const renamePlans = [
            { oldName: "C", newName: "Renamed", offsets: headOffsets },
            { oldName: "local", newName: "edgeLocal", offsets: memberOffsets }
          ] as const;
          const applyOffsets = (source: string, offsets: readonly number[], oldName: string, newName: string) =>
            [...offsets].sort((left, right) => right - left).reduce((text, from) =>
              text.slice(0, from) + newName + text.slice(from + oldName.length), source);
          const applyWorkspaceEdit = (
            source: string,
            changes: readonly { range: vscode.Range; newText: string }[]
          ) => [...changes]
            .sort((left, right) => normalizedOffsetAt(source, right.range.start) - normalizedOffsetAt(source, left.range.start))
            .reduce((text, change) => {
              const from = normalizedOffsetAt(source, change.range.start);
              const to = normalizedOffsetAt(source, change.range.end);
              return text.slice(0, from) + change.newText + text.slice(to);
            }, source);
          const initialMemberNames = importedParts ? ["local", "first", "second"] : ["local"];
          const initialMemberIds = new Map(initialMemberNames.map(name => {
            const id = compiled.document!.elements.find(element => element.name === name)?.id;
            expect(id).toBeDefined();
            return [name, id!];
          }));
          const copyStatementIdentity = (snapshot: typeof compiled, name: string) => {
            const index = snapshot.statements.findIndex(statement => statement.kind === "extract" && statement.name === name);
            expect(index).toBeGreaterThanOrEqual(0);
            const identity = snapshot.statementMap?.statementIdByStatementIndex?.get(index);
            expect(identity).toBeDefined();
            return identity;
          };
          const initialCopyStatementIdentity = copyStatementIdentity(compiled, "C");
          const initialModuleRuntimeIdentities = (snapshot: typeof compiled) =>
            (snapshot.moduleMaterialization?.executionStatements ?? []).map(entry => [
              entry.runtimeElementId,
              entry.sourceStatementId,
              entry.runtimeIdentity?.key ?? null
            ]);
          const initialModuleIdentitySnapshot = initialModuleRuntimeIdentities(compiled);
          const initialGraphContext = compiled.moduleRuntimeContext;
          expect(initialGraphContext?.valid).toBe(true);
          const initialDependencyFingerprints = initialGraphContext?.graph.dependencyFingerprints;
          const initialLibrarySource = readFileSync(libraryPath, "utf8");
          expect(initialLibrarySource).toBe(librarySource);
          const unrelatedModuleGeometry = ["I", "J"].map((instanceName, index) => {
            const instance = compiled.moduleMaterialization?.executionStatements.find(entry =>
              entry.type === "moduleInstance" && entry.statement.kind === "moduleInstance" && entry.statement.name === instanceName);
            expect(instance).toBeDefined();
            const edge = compiled.moduleMaterialization?.executionStatements.find(entry =>
              entry.type === "line" && entry.statement.kind === "element" && entry.statement.name === "Edge" &&
              entry.instancePath.includes(instance!.sourceStatementId));
            expect(edge).toBeDefined();
            return {
              instanceId: instance!.runtimeElementId,
              edgeId: edge!.runtimeElementId,
              endpoints: {
                start: { x: index === 0 ? 10 : 40, y: 0 },
                end: { x: index === 0 ? 10 : 40, y: 20 }
              }
            };
          });
          const plannedRenames: Array<{ oldName: string; newName: string; source: string }> = [];
          for (const { oldName, newName, offsets } of renamePlans) {
            let expectedSource: string | undefined;
            for (const offset of [offsets[0], offsets[1]]) {
              const position = root.positionAt(offset);
              expect(await rename.prepareRename!(editorDocument, position, undefined as never)).toMatchObject({ placeholder: oldName });
              const edit = await rename.provideRenameEdits!(editorDocument, position, newName, undefined as never);
              expect(edit).toBeInstanceOf(vscode.WorkspaceEdit);
              const changes = editsFor(edit);
              expect(changes).toHaveLength(offsets.length);
              expect(changes.map(change => [change.uri.fsPath, root.offsetAt(change.range.start), root.offsetAt(change.range.end), change.newText]))
                .toEqual(offsets.map(from => [rootPath, from, from + oldName.length, newName]));
              const appliedSource = applyWorkspaceEdit(rootSource, changes);
              const oracleSource = applyOffsets(rootSource, offsets, oldName, newName);
              expect(appliedSource).toBe(oracleSource);
              if (expectedSource === undefined) expectedSource = appliedSource;
              else expect(appliedSource).toBe(expectedSource);
              const locations = await references.provideReferences(editorDocument, position, { includeDeclaration: true }, undefined as never);
              expect(locations?.map(location => [location.uri.fsPath, root.offsetAt(location.range.start), root.offsetAt(location.range.end)]))
                .toEqual(offsets.map(from => [rootPath, from, from + oldName.length]));
            }
            if (expectedSource === undefined) throw new Error(`Missing ${oldName} rename edit`);
            plannedRenames.push({ oldName, newName, source: expectedSource });
          }
          const memberReferences = importedParts
            ? [["local", local, useLocal], ["first", rootSource.indexOf("first: I"), rootSource.indexOf("C.first#end")]] as const
            : [["local", local, useLocal]] as const;
          for (const [name, declaration, use] of memberReferences) {
            for (const offset of [0, 2, 8]) {
              const links = await definition.provideDefinition(editorDocument, root.positionAt(use + offset), undefined as never) as vscode.DefinitionLink[];
              expect(links).toHaveLength(1);
              expect(links[0]?.targetUri.fsPath).toBe(rootPath);
              // The authored head and the generated member have distinct
              // declarations; the endpoint selector remains on its member.
              const destination = offset === 0 ? head : declaration;
              const length = offset === 0 ? "C".length : name.length;
              expect(root.offsetAt(links[0]!.targetSelectionRange!.start)).toBe(destination);
              expect(root.offsetAt(links[0]!.targetSelectionRange!.end)).toBe(destination + length);
            }
            const member = compiled.document.elements.find(element => element.name === name)!;
            const target = await host.canvasSourceDefinitionFor(editorDocument, member.id);
            expect(target).toMatchObject({ handled: true, value: { targetUri: { fsPath: rootPath }, range: { from: declaration, to: declaration + name.length } } });
          }
          if (importedParts) for (const operand of ["I.Edge", "J.Edge"]) {
            const links = await definition.provideDefinition(editorDocument, root.positionAt(rootSource.indexOf(operand) + 2), undefined as never) as vscode.DefinitionLink[];
            expect(links).toHaveLength(1);
            expect(links[0]?.targetUri.fsPath).toBe(libraryPath);
            const library = documentFor(libraryPath, librarySource);
            expect(library.offsetAt(links[0]!.targetSelectionRange!.start)).toBe(librarySource.indexOf("Edge: Edge"));
          }
          await expect(rename.provideRenameEdits!(editorDocument, root.positionAt(head), "L", undefined as never)).rejects.toThrow();
          if(importedParts) await expect(rename.provideRenameEdits!(editorDocument, root.positionAt(local), "first", undefined as never)).rejects.toThrow();
          else {
            const separate=await rename.provideRenameEdits!(editorDocument,root.positionAt(local),"L",undefined as never);
            expect(separate).toBeDefined();
            const edits=editsFor(separate);
            expect(applyWorkspaceEdit(rootSource,edits)).toBe(applyOffsets(rootSource,memberOffsets,"local","L"));
          }
          const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
          try {
            const expectCurrentProductionState = async (source: string, headName: string, localName: string) => {
              const active = await projectRoot(source);
              expect(active.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
              if (!isLastGoodDslDocument(active)) throw new Error("Expected accepted production compile");
              expect(active.moduleRuntimeContext?.valid).toBe(true);
              expect(copyStatementIdentity(active, headName)).toBe(initialCopyStatementIdentity);
              expect(active.moduleRuntimeContext?.rootDocumentId).toBe(initialGraphContext?.rootDocumentId);
              expect(active.moduleRuntimeContext?.graph.dependencyFingerprints).toEqual(initialDependencyFingerprints);
              expect(active.moduleMaterialization?.executionStatements.map(entry => [
                entry.runtimeElementId,
                entry.sourceStatementId,
                entry.runtimeIdentity?.key ?? null
              ])).toEqual(initialModuleIdentitySnapshot);
              expect(readFileSync(libraryPath, "utf8")).toBe(initialLibrarySource);
              expect(new TextDecoder().decode(mocks.files.get(libraryPath))).toBe(initialLibrarySource);
              const activeNames = initialMemberNames.map(name => name === "local" ? localName : name);
              expect(activeNames.map(name => active.document!.elements.find(element => element.name === name)?.id))
                .toEqual(initialMemberNames.map(name => initialMemberIds.get(name)));
              const prepared = latestCurrentPublicationFor(root.uri.toString())?.canvasRuntime?.preparedRustEvaluation;
              if (!prepared?.rustEligible) throw new Error("Expected current Rust evaluation input");
              expect(latestCurrentPublicationFor(root.uri.toString())?.graph.rootSource.normalizedSource).toBe(source);
              const payload = await rust.evaluateInput(prepared.input);
              expect(payload.errors).toEqual([]);
              expect(payload.geometryValueErrors ?? []).toEqual([]);
              const evaluation = evaluationPayloadToResult(payload);
              for (const [index, name] of activeNames.entries()) {
                const inputElement = prepared.input.elements.find(element => element.name === name);
                expect(inputElement?.id).toBe(initialMemberIds.get(initialMemberNames[index]!));
                const expectedGeometry = name === "local" || name === "edgeLocal"
                  ? { start: { x: 100, y: 60 }, end: { x: 120, y: 60 } }
                  : name === "first"
                    ? { start: { x: 110, y: 50 }, end: { x: 110, y: 70 } }
                    : { start: { x: 140, y: 50 }, end: { x: 140, y: 70 } };
                expect(evaluation.computedGeometry.get(inputElement!.id)).toMatchObject(expectedGeometry);
                const declaration = source.indexOf(`${name}: ${name === "local" || name === "edgeLocal" ? "L" : name === "first" ? "I.Edge" : "J.Edge"}`);
                const canvasTarget = await host.canvasSourceDefinitionFor(editorDocument, inputElement!.id);
                expect(canvasTarget).toMatchObject({ handled: true, value: {
                  targetUri: { fsPath: rootPath }, range: { from: declaration, to: declaration + name.length }
                } });
              }
              for (const instance of unrelatedModuleGeometry) {
                const instanceElement = prepared.input.elements.find(element => element.id === instance.instanceId);
                const edgeElement = prepared.input.elements.find(element => element.id === instance.edgeId);
                expect(instanceElement).toBeDefined();
                expect(edgeElement?.name).toBe("Edge");
                expect(evaluation.computedGeometry.get(instance.edgeId)).toMatchObject(instance.endpoints);
              }
              const headReference = `${headName}.${localName}#start`;
              const headReferenceOffset = source.indexOf(headReference);
              const memberDeclarationOffset = source.indexOf(`${localName}: L`);
              expect(headReferenceOffset).toBeGreaterThanOrEqual(0);
              expect(memberDeclarationOffset).toBeGreaterThanOrEqual(0);
              const memberReferenceOffset = headReferenceOffset + headName.length + 1;
              const memberDefinition = await definition.provideDefinition(
                editorDocument, root.positionAt(memberReferenceOffset), undefined as never
              ) as vscode.DefinitionLink[];
              expect(memberDefinition).toHaveLength(1);
              expect(memberDefinition[0]?.targetUri.fsPath).toBe(rootPath);
              expect(root.offsetAt(memberDefinition[0]!.targetSelectionRange!.start)).toBe(memberDeclarationOffset);
              expect(root.offsetAt(memberDefinition[0]!.targetSelectionRange!.end)).toBe(memberDeclarationOffset + localName.length);
              const memberReferencesFound = await references.provideReferences(
                editorDocument, root.positionAt(memberReferenceOffset), { includeDeclaration: true }, undefined as never
              );
              expect(memberReferencesFound?.map(location => [
                location.uri.fsPath,
                root.offsetAt(location.range.start),
                root.offsetAt(location.range.end)
              ])).toEqual([
                [rootPath, memberDeclarationOffset, memberDeclarationOffset + localName.length],
                [rootPath, memberReferenceOffset, memberReferenceOffset + localName.length]
              ]);
            };
            for (const plan of plannedRenames) {
              const headName = plan.oldName === "C" ? plan.newName : "C";
              const localName = plan.oldName === "local" ? plan.newName : "local";
              // Replaying the original source models Undo; replaying the applied source models Redo.
              for (const state of [
                { source: plan.source, headName, localName },
                { source: rootSource, headName: "C", localName: "local" },
                { source: plan.source, headName, localName }
              ]) {
                await expectCurrentProductionState(state.source, state.headName, state.localName);
              }
            }
            await projectRoot(rootSource);
            expect(readFileSync(libraryPath, "utf8")).toBe(initialLibrarySource);
            expect(mocks.files.get(libraryPath)).toEqual(encoder.encode(initialLibrarySource));
            await projectRoot(rootSource.replace("Helper(x: 10)", "Helper(x: 15)"));
            const changedInstance = latestCurrentPublicationFor(root.uri.toString())?.canvasRuntime?.preparedRustEvaluation;
            expect(changedInstance?.rustEligible).toBe(true);
            if (!changedInstance?.rustEligible) throw new Error("Expected current Rust evaluation input after the instance edit");
            const changedPayload = await rust.evaluateInput(changedInstance.input);
            expect(changedPayload.errors).toEqual([]);
            if (importedParts) {
              const first = changedInstance.input.elements.find(element => element.name === "first");
              expect(first).toBeDefined();
              expect(evaluationPayloadToResult(changedPayload).computedGeometry.get(first!.id)).toMatchObject({ end: { x: 115, y: 70 } });
            } else {
              for (const [index, instance] of unrelatedModuleGeometry.entries()) {
                const edgeElement = changedInstance.input.elements.find(element => element.id === instance.edgeId);
                expect(edgeElement).toBeDefined();
                const edge = evaluationPayloadToResult(changedPayload).computedGeometry.get(instance.edgeId);
                if (edge?.kind !== "line") throw new Error("Expected the unrelated instance edge");
                expect(edge.end.x).toBe(index === 0 ? 15 : 40);
              }
            }
            await projectRoot(rootSource);
            if (importedParts) {
              const changeLibrary = (next: string) => {
                writeFileSync(libraryPath, next);
                mocks.files.set(libraryPath, encoder.encode(next));
              };
              changeLibrary('nui 1\nimport "./missing.nui" as Missing');
              expect(await definition.provideDefinition(editorDocument, root.positionAt(useLocal), undefined as never)).toBeUndefined();
              await expect(rename.provideRenameEdits!(editorDocument, root.positionAt(head), "Fresh", undefined as never)).rejects.toThrow();
              const libraryUri = vscode.Uri.file(libraryPath);
              mocks.watcherChangeListeners[0]?.(libraryUri);
              await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(false));
              const useOperand = root.positionAt(rootSource.indexOf("I.Edge") + 2);
              expect(await definition.provideDefinition(editorDocument, useOperand, undefined as never)).toBeUndefined();
              changeLibrary(librarySource.replace("end: (x, 20)", "end: (x, 24)"));
              mocks.watcherChangeListeners[0]?.(libraryUri);
              await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true));
              const recovered = await definition.provideDefinition(editorDocument, useOperand, undefined as never) as vscode.DefinitionLink[];
              expect(recovered[0]?.targetUri.fsPath).toBe(libraryPath);
              expect(await rename.prepareRename!(editorDocument, root.positionAt(head), undefined as never)).toMatchObject({ placeholder: "C" });
              const recoveredPublication = latestCurrentPublicationFor(root.uri.toString());
              expect(recoveredPublication?.canvasRuntime?.preparedRustEvaluation?.rustEligible).toBe(true);
              const recoveredPrepared = recoveredPublication?.canvasRuntime?.preparedRustEvaluation;
              if (!recoveredPrepared?.rustEligible) throw new Error("Expected current Rust evaluation input after dependency recovery");
              const recoveredPayload = await rust.evaluateInput(recoveredPrepared.input);
              expect(recoveredPayload.errors).toEqual([]);
              const first = recoveredPrepared.input.elements.find(element => element.name === "first");
              expect(first).toBeDefined();
              expect(evaluationPayloadToResult(recoveredPayload).computedGeometry.get(first!.id)).toMatchObject({ end: { x: 110, y: 74 } });
            }
          } finally {
            rust.dispose();
          }
          expect(session).not.toHaveBeenCalled();
        }
      } finally {
        host.dispose();
        rmSync(directory, { recursive: true, force: true });
      }
    }
  );

  it.each(["no-import", "import-only", "instance"] as const)(
    "#2256 renames the local nominal record from all three origins with %s",
    async mode => {
      const rootPath = "/workspace/record-rename/test.nui";
      const libraryPath = "/workspace/record-rename/library.nui";
      const librarySource = "nui 1\n\nexport module Part() {\n  point A = coordinate(x: 0, y: 0)\n  export { A: A }\n}";
      const prefix = mode === "no-import" ? "nui 1\n\n" :
        'nui 1\nimport "./library.nui" as lib\n\n' + (mode === "instance" ? "instance P = lib::Part()\n\n" : "");
      const source = prefix + "record seamSize(wide: number = 7)\nconst S: seamSize = seamSize()";
      const candidate = prefix + "record seamSizeRenamed(wide: number = 7)\nconst S: seamSizeRenamed = seamSizeRenamed()";
      const origins = ["record ", "const S: ", " = "].map(anchor => source.indexOf(anchor + "seamSize") + anchor.length);
      const root = documentFor(rootPath, source);
      mocks.files.set(libraryPath, encoder.encode(librarySource));
      mocks.textDocuments = [root];

      const host = createVscodeModuleMultiDocumentHost(undefined, true);
      host.start();
      const sessionFor = vi.fn((document: vscode.TextDocument) => createLanguageAnalysisSession(document.getText()));
      const provider = createNuiRenameProvider(sessionFor);
      type Replacements = { replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }> };
      const positionRange = (range: vscode.Range) => [
        normalizedOffsetAt(source, range.start),
        normalizedOffsetAt(source, range.end)
      ];
      const expected = origins.map(from => [root.uri.toString(), from, from + "seamSize".length, "seamSize", "seamSizeRenamed"]);
      try {
        await vi.waitFor(() => {
          expect(host.diagnosticsStateFor(root).status).toBe("current");
          if (mode === "instance") expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true);
        });
        if (mode === "instance") {
          const state = await host.languageSemanticSnapshotFor(root);
          if (!state || !isLastGoodDslDocument(state.compiled)) throw new Error("expected exact current graph compilation");
          expect(state.compiled.moduleRuntimeContext?.valid).toBe(true);
          expect(state.compiled.spans.sourceMap.source).toBe(source);
          expect(state.compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
        }
        const editorDocument = root as unknown as vscode.TextDocument;
        for (const from of origins) {
          const position = normalizedPositionAt(source, from + 1);
          const preparation = await Promise.resolve(
            provider.prepareRename!(editorDocument, position, undefined as never)
          ).then(prepared => ({ prepared }), (error: unknown) => ({ error: String(error) }));
          const prepared = "prepared" in preparation ? preparation.prepared : undefined;
          expect.soft(prepared, `prepare at ${from}: ${"error" in preparation ? preparation.error : "no rejection"}`).toMatchObject({
            placeholder: "seamSize"
          });
          if (prepared && "range" in prepared) {
            expect.soft(positionRange(prepared.range)).toEqual([from, from + "seamSize".length]);
          }
          const result = await Promise.resolve(
            provider.provideRenameEdits!(editorDocument, position, "seamSizeRenamed", undefined as never)
          ).then(value => ({ edit: value as unknown as Replacements }), (error: unknown) => ({ error: String(error) }));
          const rows = "edit" in result ? (result.edit?.replacements ?? []).map(({ uri, range, newText }) => {
            const [start, end] = positionRange(range);
            return [uri.toString(), start, end, source.slice(start, end), newText];
          }) : [];
          expect.soft(rows, `edit at ${from}: ${"error" in result ? result.error : "no rejection"}`).toEqual(expected);
          if ("edit" in result && result.edit?.replacements?.length === 3) {
            const edited = [...result.edit.replacements].reverse().reduce((text, { range, newText }) => {
              const [start, end] = positionRange(range);
              return text.slice(0, start) + newText + text.slice(end);
            }, source);
            expect.soft(edited).toBe(candidate);
          }
        }
        if (mode === "instance") {
          const line = source.split("\n").findIndex(row => row.startsWith("const S:")) + 1;
          expect(line).toBeGreaterThan(0);
          const position = normalizedPositionAt(source, origins[0]! + 1);
          for (const [locale, expected] of [
            ["en", `Rename rejected: 'S' already exists in this scope on line ${line}. Choose a different name.`],
            ["ja", `名前を変更できませんでした。'S' はこのスコープの ${line} 行目にすでに存在します。別の名前を指定してください。`]
          ] as const) {
            const collisionProvider = createNuiRenameProvider(sessionFor, () => locale);
            await expect.soft(collisionProvider.provideRenameEdits!(editorDocument, position, "S", undefined as never))
              .rejects.toThrow(new Error(expected));
          }
          expect(root.getText()).toBe(source);
          expect(mocks.files.get(libraryPath)).toEqual(encoder.encode(librarySource));
          expect(sessionFor).not.toHaveBeenCalled();
        }
      } finally {
        host.dispose();
      }
    }
  );

  it("#1711 prepares and plans extract Rename through the production multi-document Host/provider", async () => {
    const rootPath = "/workspace/rename-test.nui";
    const libraryPath = "/workspace/rename-lib.nui";
    const rootSource = [
      "nui 1",
      'import "./rename-lib.nui" as lib',
      "instance test = lib::Helper()",
      "line L = segment(start: (0, 0), end: (100, 0))",
      "extract E(source: L, parts: [part: start..end])",
      "reverse E::part()"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Helper() {",
      "  point P = coordinate(x: 0, y: 0)",
      "  export { P: P }",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const sessionFor = vi.fn(() => createLanguageAnalysisSession(rootSource));
    const provider = createNuiRenameProvider(sessionFor);
    try {
      await vi.waitFor(() => {
        expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true);
        const state = host.diagnosticsStateFor(root);
        expect(state).toMatchObject({ status: "current", owner: "multi-document" });
        if (state.status === "current" && state.owner === "multi-document") {
          expect(state.snapshot.diagnostics).toEqual([]);
        }
      });

      const semantic = await host.languageSemanticSnapshotFor(root);
      assert.isNotNull(semantic);
      if (!semantic || !isLastGoodDslDocument(semantic.compiled)) {
        throw new Error("expected the exact current compiled Issue 1711 root");
      }
      const compiled = semantic.compiled;
      expect(compiled.spans.sourceMap.source).toBe(rootSource);
      expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      expect(compiled.moduleRuntimeContext?.valid).toBe(true);
      const declaration = compiled.sourceLexicalNamespace?.allDeclarations.find(
        (candidate) => candidate.kind === "extract" && candidate.name === "E"
      );
      const declarationFrom = rootSource.indexOf("extract E") + "extract ".length;
      const referenceFrom = rootSource.lastIndexOf("E::part");
      const occurrences = createDslSemanticOccurrenceIndex(compiled).occurrences;
      const declarationOccurrence = occurrences.find((occurrence) =>
        occurrence.kind === "declaration" && occurrence.from === declarationFrom && occurrence.to === declarationFrom + 1
      );
      const referenceOccurrence = occurrences.find((occurrence) =>
        occurrence.kind === "reference" && occurrence.from === referenceFrom && occurrence.to === referenceFrom + 1
      );
      expect(declaration).toBeDefined();
      expect(declarationOccurrence?.identity).toEqual({ kind: "source", statementId: declaration?.statementId });
      expect(referenceOccurrence?.identity).toEqual(declarationOccurrence?.identity);

      const offsetsFor = (range: vscode.Range) => [
        normalizedOffsetAt(rootSource, range.start),
        normalizedOffsetAt(rootSource, range.end)
      ];
      const expected = [
        [declarationFrom, declarationFrom + 1, "Renamed"],
        [referenceFrom, referenceFrom + 1, "Renamed"]
      ];
      const outcomes = [] as Array<{
        origin: vscode.Position;
        host: Awaited<ReturnType<typeof host.provideRenameEdits>>;
        providerEdit?: { replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }> };
        providerError?: unknown;
      }>;
      const hostRowsByOrigin: unknown[][] = [];
      const providerRowsByOrigin: unknown[][] = [];

      for (const offset of [declarationFrom, referenceFrom]) {
        const origin = normalizedPositionAt(rootSource, offset);
        const hostPrepared = await host.prepareRename(root, origin);
        expect(hostPrepared).toMatchObject({ handled: true, value: { placeholder: "E" } });
        const providerPrepared = await provider.prepareRename!(
          root as unknown as vscode.TextDocument,
          origin,
          undefined as never
        );
        expect(providerPrepared).toMatchObject({ placeholder: "E" });

        const hostEdit = await host.provideRenameEdits(root, origin, "Renamed");
        try {
          const providerEdit = await provider.provideRenameEdits!(
            root as unknown as vscode.TextDocument,
            origin,
            "Renamed",
            undefined as never
          ) as unknown as { replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }> };
          outcomes.push({ origin, host: hostEdit, providerEdit });
        } catch (providerError) {
          outcomes.push({ origin, host: hostEdit, providerError });
        }
      }

      for (const outcome of outcomes) {
        expect(outcome.host, JSON.stringify(outcome.host)).toMatchObject({ handled: true, value: { replacements: expect.any(Array) } });
        expect(outcome.providerError).toBeUndefined();
        const hostWorkspaceEdit = outcome.host.handled ? outcome.host.value : undefined;
        expect(hostWorkspaceEdit).toBeInstanceOf(vscode.WorkspaceEdit);
        expect(outcome.providerEdit).toBeInstanceOf(vscode.WorkspaceEdit);
        const hostRows = hostWorkspaceEdit
          ? (hostWorkspaceEdit as unknown as { replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }> }).replacements
            .map((replacement) => [replacement.uri.toString(), ...offsetsFor(replacement.range), replacement.newText])
          : [];
        const providerRows = outcome.providerEdit?.replacements.map((replacement) => [
          replacement.uri.toString(),
          ...offsetsFor(replacement.range),
          replacement.newText
        ]) ?? [];
        expect(hostRows).toEqual(expected.map(([from, to, newText]) => [root.uri.toString(), from, to, newText]));
        expect(providerRows).toEqual(expected.map(([from, to, newText]) => [root.uri.toString(), from, to, newText]));
        hostRowsByOrigin.push(hostRows);
        providerRowsByOrigin.push(providerRows);
      }
      expect(hostRowsByOrigin[0]).toEqual(hostRowsByOrigin[1]);
      expect(providerRowsByOrigin[0]).toEqual(providerRowsByOrigin[1]);
      expect(sessionFor).not.toHaveBeenCalled();
    } finally {
      host.dispose();
    }
  });

  it("#1680 routes imported-root element Rename from declarations and references through WorkspaceEdit", async () => {
    const rootPath = "/workspace/patterns/rename.nui";
    const libraryPath = "/workspace/modules/library.nui";
    const rootSource = [
      "nui 1",
      'import "../modules/library.nui" as lib',
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Segment = segment(start: A, end: B)",
      "instance top = lib::Panel()",
      "point Unused = coordinate(x: 25, y: 0)"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode("nui 1\nexport module Panel() {\n}"));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const sessionFor = vi.fn(() => createLanguageAnalysisSession(rootSource));
    const provider = createNuiRenameProvider(sessionFor);
    try {
      await vi.waitFor(() => {
        expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true);
        const state = host.diagnosticsStateFor(root);
        expect(state).toMatchObject({ status: "current", owner: "multi-document" });
        if (state.status === "current" && state.owner === "multi-document") {
          expect(state.snapshot.diagnostics).toEqual([]);
        }
      });

      const declarationOffset = rootSource.indexOf("A =");
      const referenceOffset = rootSource.indexOf("start: A") + "start: ".length;
      const origins = [
        normalizedPositionAt(rootSource, declarationOffset),
        normalizedPositionAt(rootSource, referenceOffset)
      ];
      const expected = [
        [declarationOffset, declarationOffset + 1, "StartPoint"],
        [referenceOffset, referenceOffset + 1, "StartPoint"]
      ];
      const offsetsFor = (range: vscode.Range) => {
        const lines = rootSource.split("\n");
        const offsetAt = (position: vscode.Position) =>
          lines.slice(0, position.line).reduce((offset, line) => offset + line.length + 1, 0) + position.character;
        return [offsetAt(range.start), offsetAt(range.end)];
      };

      for (const origin of origins) {
        const prepared = await host.prepareRename(root, origin);
        expect(prepared).toMatchObject({ handled: true, value: { placeholder: "A" } });
        const providerPrepared = await provider.prepareRename!(root as unknown as vscode.TextDocument, origin, undefined as never);
        expect(providerPrepared).toMatchObject({ placeholder: "A" });

        const hostEdit = await host.provideRenameEdits(root, origin, "StartPoint");
        assert.isTrue(hostEdit.handled);
        if (!hostEdit.handled || !hostEdit.value) throw new Error("expected imported-root element Rename WorkspaceEdit");
        const hostReplacements = (hostEdit.value as unknown as { replacements: Array<{
          range: vscode.Range;
          newText: string;
        }> }).replacements;
        expect(hostReplacements.map((replacement) => [
          ...offsetsFor(replacement.range), replacement.newText
        ])).toEqual(expected);

        const providerEdit = await provider.provideRenameEdits!(
          root as unknown as vscode.TextDocument,
          origin,
          "StartPoint",
          undefined as never
        ) as unknown as { replacements: Array<{ range: vscode.Range; newText: string }> };
        expect(providerEdit.replacements.map((replacement) => [
          ...offsetsFor(replacement.range), replacement.newText
        ])).toEqual(expected);
      }
      expect(sessionFor).not.toHaveBeenCalled();
    } finally {
      host.dispose();
    }
  });

  it("#1636 preserves single-document fallback for no-import and import-only roots", async () => {
    const libraryPath = "/workspace/modules/library.nui";
    const noImportPath = "/workspace/patterns/no-import.nui";
    const importOnlyPath = "/workspace/patterns/import-only.nui";
    const noImportSource = [
      "nui 1",
      "const local_value: number = 15",
      "const use_value: number = local_value + 5"
    ].join("\n");
    const importOnlySource = [
      "nui 1",
      'import "../modules/library.nui" as lib',
      "const local_value: number = 15",
      "const use_value: number = local_value + 5"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode("nui 1\nexport module Panel() {\n}"));
    const noImport = documentFor(noImportPath, noImportSource);
    const importOnly = documentFor(importOnlyPath, importOnlySource);
    mocks.textDocuments = [noImport, importOnly];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const sessionFor = vi.fn((document: vscode.TextDocument) => createLanguageAnalysisSession(document.getText()));
    const provider = createNuiRenameProvider(sessionFor);
    try {
      await vi.waitFor(() => {
        expect(host.diagnosticsStateFor(noImport).status).toBe("current");
        expect(host.diagnosticsStateFor(importOnly).status).toBe("current");
      });

      for (const [document, source] of [[noImport, noImportSource], [importOnly, importOnlySource]] as const) {
        const position = normalizedPositionAt(source, source.indexOf("local_value"));
        await expect(host.prepareRename(document, position)).resolves.toEqual({ handled: false });
        await expect(provider.prepareRename!(document as unknown as vscode.TextDocument, position, undefined as never))
          .resolves.toMatchObject({ placeholder: "local_value" });
        const edit = await provider.provideRenameEdits!(
          document as unknown as vscode.TextDocument,
          position,
          "renamed_value",
          undefined as never
        ) as unknown as { replacements: Array<{ newText: string }> };
        expect(edit.replacements).toHaveLength(2);
        expect(edit.replacements.every((replacement) => replacement.newText === "renamed_value")).toBe(true);
      }
      expect(sessionFor).toHaveBeenCalledTimes(4);
    } finally {
      host.dispose();
    }
  });

  it("#1636 preserves typed collision rejection and applies capture-safe qualification through the provider", async () => {
    const libraryPath = "/workspace/modules/library.nui";
    const collisionPath = "/workspace/patterns/collision.nui";
    const capturePath = "/workspace/patterns/capture.nui";
    const collisionSource = [
      "nui 1",
      'import "../modules/library.nui" as lib',
      "const outer: number = 1",
      "const collision: number = 2",
      "instance top = lib::Panel()"
    ].join("\n");
    const captureSource = [
      "nui 1",
      'import "../modules/library.nui" as lib',
      "const outer: number = 1",
      "namespace G {",
      "  const inner: number = 2",
      "  const use_outer: number = outer",
      "}",
      "instance top = lib::Panel()"
    ].join("\n");
    const librarySource = "nui 1\nexport module Panel() {\n}";
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const collision = documentFor(collisionPath, collisionSource);
    const capture = documentFor(capturePath, captureSource);
    mocks.textDocuments = [collision, capture];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    const sessionFor = vi.fn(() => createLanguageAnalysisSession("nui 1"));
    const provider = createNuiRenameProvider(sessionFor);
    try {
      await vi.waitFor(() => {
        expect(latestCurrentGraphFor(collision.uri.toString())?.valid).toBe(true);
        expect(latestCurrentGraphFor(capture.uri.toString())?.valid).toBe(true);
      });

      const collisionResult = await host.provideRenameEdits(
        collision,
        normalizedPositionAt(collisionSource, collisionSource.indexOf("outer")),
        "collision"
      );
      expect(collisionResult).toMatchObject({
        handled: true,
        rejection: { reason: "same-scope-collision", conflictingName: "collision" }
      });
      await expect(provider.provideRenameEdits!(
        collision as unknown as vscode.TextDocument,
        normalizedPositionAt(collisionSource, collisionSource.indexOf("outer")),
        "collision",
        undefined as never
      )).rejects.toThrow(/'collision' already exists in this scope/);

      const captureResult = await host.provideRenameEdits(
        capture,
        normalizedPositionAt(captureSource, captureSource.indexOf("outer")),
        "inner"
      );
      const declaration=captureSource.indexOf("const outer")+"const ".length;
      const reader=captureSource.indexOf("= outer")+"= ".length;
      const expected=[[declaration,"inner"],[reader,"::inner"]] as const;
      const check=(edit:vscode.WorkspaceEdit|undefined|null)=>expect(editsFor(edit).map(row=>[row.range.start,row.range.end,row.newText])).toEqual(expected.map(([offset,text])=>[
        normalizedPositionAt(captureSource,offset),normalizedPositionAt(captureSource,offset+"outer".length),text
      ]));
      check(handledValue(captureResult));
      check(await provider.provideRenameEdits!(
        capture as unknown as vscode.TextDocument,
        normalizedPositionAt(captureSource,declaration),"inner",undefined as never
      ));
      expect(sessionFor).not.toHaveBeenCalled();
    } finally {
      host.dispose();
    }
  });

  const invalidImportedRenameDependencies = [
    { name: "missing", dependencySource: null, moduleName: "Panel" },
    { name: "invalid", dependencySource: "nui 1\nexport module Panel( {", moduleName: "Panel" },
    { name: "unresolved Module", dependencySource: "nui 1\nexport module Other() {\n}", moduleName: "Panel" },
    {
      name: "cyclic",
      dependencySource: [
        "nui 1",
        'import "../patterns/cyclic.nui" as pattern',
        "export module Panel() {",
        "}"
      ].join("\n"),
      moduleName: "Panel"
    }
  ] as const;

  for (const externalRecordOnly of [false, true]) it.each(invalidImportedRenameDependencies)(`#${externalRecordOnly ? "3176 external Record" : "1636 Module"} fails closed for $name dependency graphs`, async ({
    dependencySource,
    moduleName
  }) => {
    const rootPath = "/workspace/patterns/cyclic.nui";
    const libraryPath = "/workspace/modules/library.nui";
    const rootSource = [
      "nui 1",
      'import "../modules/library.nui" as lib',
      ...(externalRecordOnly
        ? ["const rename_probe: lib::P = lib::P(v:15)", "point use_probe = coordinate(x:rename_probe.v,y:0)"]
        : ["const rename_probe: number = 15", "const use_probe: number = rename_probe + 5", `instance top = lib::${moduleName}()`])
    ].join("\n");
    if (dependencySource !== null) mocks.files.set(libraryPath, encoder.encode(dependencySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      await vi.waitFor(() => expect(host.diagnosticsStateFor(root).status).toBe("current"));
      const result = await host.provideRenameEdits(
        root,
        normalizedPositionAt(rootSource, rootSource.indexOf("rename_probe")),
        "renamed_probe"
      );
      expect(result).toEqual({ handled: true, value: undefined });
    } finally {
      host.dispose();
    }
  });

  const staleImportedRenameAuthorityCases = [
    "building graph",
    "graph revision",
    "root generation",
    "diagnostic document version",
    "root source revision",
    "graph identity",
    "compiled identity",
    "dependency fingerprint",
    "dirty dependency"
  ] as const;

  for (const externalRecordOnly of [false, true]) it.each(staleImportedRenameAuthorityCases)(`#${externalRecordOnly ? "3176 external Record" : "1636 Module"} rejects a stale or changing %s`, async (staleCase) => {
    const rootPath = "/workspace/patterns/stale.nui";
    const libraryPath = "/workspace/modules/library.nui";
    let rootSource = [
      "nui 1",
      'import "../modules/library.nui" as lib',
      ...(externalRecordOnly
        ? ["const rename_probe: lib::P = lib::P(v:15)", "point use_probe = coordinate(x:rename_probe.v,y:0)"]
        : ["const rename_probe: number = 15", "const use_probe: number = rename_probe + 5", "instance top = lib::Panel()"])
    ].join("\n");
    const librarySource = externalRecordOnly ? "nui 1\nexport record P(v:number)" : "nui 1\nexport module Panel() {\n}";
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    root.getText = () => rootSource;
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true));
      type MutableRootState = {
        diagnosticsStatus: "building" | "invalidated" | "current";
        graphRevision: number;
        rootGeneration: number;
        graph: Record<string, unknown>;
        compiled: Record<string, unknown>;
        diagnostics: { documentVersion: number };
      };
      const state = (host as unknown as { rootByDocumentId: Map<string, MutableRootState> })
        .rootByDocumentId.get(root.uri.toString());
      if (!state) throw new Error("missing active imported root state");
      switch (staleCase) {
        case "building graph":
          state.diagnosticsStatus = "building";
          break;
        case "graph revision":
          state.graphRevision += 1;
          break;
        case "root generation":
          state.rootGeneration += 1;
          break;
        case "diagnostic document version":
          state.diagnostics.documentVersion += 1;
          break;
        case "root source revision":
          rootSource += "\n// changed while rename was pending";
          break;
        case "graph identity":
          state.graph = { ...state.graph };
          break;
        case "compiled identity":
          state.compiled = { ...state.compiled };
          break;
        case "dependency fingerprint":
          mocks.files.set(libraryPath, encoder.encode(`${librarySource}\n// changed on disk`));
          break;
        case "dirty dependency":
          mocks.textDocuments.push(documentFor(libraryPath, `${librarySource}\n// unsaved`, { dirty: true }));
          break;
      }

      const result = await host.provideRenameEdits(
        root,
        normalizedPositionAt(rootSource, rootSource.indexOf("rename_probe")),
        "renamed_probe"
      );
      expect(result).toEqual({ handled: true, value: undefined });
    } finally {
      host.dispose();
    }
  });

  it.each([false,true])("#3176 partial navigation index allows only proven unused imports (external Record=%s)",async used=>{
    const path="/workspace/patterns/partial-index.nui",lib="/workspace/modules/library.nui";
    const source=["nui 1",'import "../modules/library.nui" as lib',...(used?["const External:lib::P=lib::P(v:7)"]:[]),"const NumberValue:number=2","const Read:number=NumberValue+1"].join("\n");
    mocks.files.set(lib,encoder.encode("nui 1\nexport record P(v:number)"));
    const doc=documentFor(path,source);mocks.textDocuments=[doc];
    const host=createVscodeModuleMultiDocumentHost();host.start();
    try{
      await vi.waitFor(()=>expect(latestCurrentGraphFor(doc.uri.toString())?.valid).toBe(true));
      const position=normalizedPositionAt(source,source.indexOf("NumberValue"));
      await host.prepareRename(doc,position);
      const state=(host as unknown as {rootByDocumentId:Map<string,{indexAuthority?:{index:{valid:boolean}}}>}).rootByDocumentId.get(doc.uri.toString());
      if(!state?.indexAuthority?.index.valid)throw Error("missing exact initial index");
      state.indexAuthority.index={...state.indexAuthority.index,valid:false};
      const prepared=await host.prepareRename(doc,position);
      const edit=await host.provideRenameEdits(doc,position,"Changed");
      expect(prepared).toEqual(used?{handled:true,value:undefined}:{handled:false});
      expect(edit).toEqual(used?{handled:true,value:undefined}:{handled:false});
    }finally{host.dispose();}
  });

  it("#3176 a partial index caused by a dirty dependency cannot authorize import-only fallback",async()=>{
    const path="/workspace/patterns/dirty-unused.nui",lib="/workspace/modules/library.nui";
    const source=["nui 1",'import "../modules/library.nui" as lib',"const NumberValue:number=2","const Read:number=NumberValue+1"].join("\n");
    mocks.files.set(lib,encoder.encode("nui 1\nexport record P(v:number)"));
    const doc=documentFor(path,source),dirty=documentFor(lib,"nui 1\nexport record P(",{dirty:true});
    mocks.textDocuments=[doc,dirty];const host=createVscodeModuleMultiDocumentHost();host.start();
    try{
      await vi.waitFor(()=>expect(latestCurrentGraphFor(doc.uri.toString())?.valid).toBe(true));
      const position=normalizedPositionAt(source,source.indexOf("NumberValue"));
      expect(await host.prepareRename(doc,position)).toEqual({handled:true,value:undefined});
      expect(await host.provideRenameEdits(doc,position,"Changed")).toEqual({handled:true,value:undefined});
    }finally{host.dispose();}
  });

  it("#1636 discards edits when root state changes during dependency verification", async () => {
    const rootPath = "/workspace/patterns/concurrent.nui";
    const libraryPath = "/workspace/modules/library.nui";
    let rootSource = [
      "nui 1",
      'import "../modules/library.nui" as lib',
      "const rename_probe: number = 15",
      "const use_probe: number = rename_probe + 5",
      "instance top = lib::Panel()"
    ].join("\n");
    const librarySource = "nui 1\nexport module Panel() {\n}";
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    root.getText = () => rootSource;
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true));
      const readSpy = vi.spyOn(vscode.workspace.fs, "readFile").mockImplementation(async (uri) => {
        const bytes = mocks.files.get(uri.fsPath);
        if (!bytes) throw new Error(`missing ${uri.fsPath}`);
        if (uri.fsPath === libraryPath) {
          root.version += 1;
          rootSource += "\n// changed during rename planning";
        }
        return bytes;
      });
      try {
        const result = await host.provideRenameEdits(
          root,
          normalizedPositionAt(rootSource, rootSource.indexOf("rename_probe")),
          "renamed_probe"
        );
        expect(result).toEqual({ handled: true, value: undefined });
        expect(readSpy).toHaveBeenCalled();
      } finally {
        readSpy.mockRestore();
      }
    } finally {
      host.dispose();
    }
  });

  it("fails closed at a definition-root Module when an active reverse importer is invalid", async () => {
    const mainPath = "/workspace/main.nui";
    const libraryPath = "/workspace/library.nui";
    const mainSource = [
      "nui 1",
      "import \"./library.nui\" as library",
      "instance direct = library::Panel()"
    ].join("\n");
    const invalidMainSource = [
      "nui 1",
      "import \"./library.nui\" as library",
      "instance direct = library::"
    ].join("\n");
    const librarySource = [
      "nui 1",
      "export module Panel() {",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const main = documentFor(mainPath, mainSource);
    const library = documentFor(libraryPath, librarySource);
    mocks.textDocuments = [main];

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    await vi.waitFor(() => {
      expect(latestCurrentGraphFor(main.uri.toString())?.nodes).toHaveLength(2);
    });
    mocks.textDocuments.push(library);
    for (const listener of mocks.openListeners) listener(library);
    await vi.waitFor(() => {
      expect(latestCurrentGraphFor(library.uri.toString())?.nodes).toHaveLength(1);
    });

    const sessionFor = vi.fn(() => createLanguageAnalysisSession(librarySource));
    const provider = createNuiRenameProvider(sessionFor);
    const invalidMain = documentFor(mainPath, invalidMainSource, { version: 2 });
    mocks.textDocuments = [invalidMain, library];
    mocks.changeListeners[0]?.({ document: invalidMain });
    await vi.waitFor(() => {
      expect(host.diagnosticsStateFor(invalidMain)).toMatchObject({ status: "current" });
      expect(latestCurrentGraphFor(invalidMain.uri.toString())?.nodes).toHaveLength(2);
    });

    const declarationLine = librarySource.split("\n")[1]!;
    const declarationPosition = new vscode.Position(1, declarationLine.indexOf("Panel") + 2);
    await expect(provider.provideRenameEdits!(library, declarationPosition, "Renamed", undefined as never)).rejects.toThrow(
      "Rename could not be applied."
    );
    expect(sessionFor).not.toHaveBeenCalled();

    host.dispose();
  });

  it("keeps importer semantics on saved bytes until a watcher rebuild, then fails closed", async () => {
    const rootPath = "/workspace/root.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel()"
    ].join("\n");
    const savedLibrary = [
      "nui 1",
      "export module Panel() {",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(savedLibrary));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();

    await vi.waitFor(async () => {
      expect(await host.languageSemanticSnapshotFor(root)).not.toBeNull();
    });
    const dirty = documentFor(libraryPath, ["nui 1", "export module Other() {", "}"].join("\n"), { dirty: true });
    mocks.textDocuments.push(dirty);
    for (const listener of mocks.openListeners) listener(dirty);
    await vi.waitFor(async () => {
      const snapshot = await host.languageSemanticSnapshotFor(root);
      assert.isNotNull(snapshot);
      const result = queryDslCompletion({
        source: { normalizedSource: rootSource, sourceRevision: snapshot!.sourceRevision },
        position: rootSource.indexOf("lib::Pa") + "lib::Pa".length,
        semantic: snapshot
      });
      expect(result?.candidates.map((candidate) => candidate.label)).toContain("Panel");
    });

    mocks.files.set(libraryPath, encoder.encode("nui 1\nexport module Panel("));
    mocks.watcherChangeListeners[0]?.(dirty.uri);
    await vi.waitFor(async () => {
      expect(await host.languageSemanticSnapshotFor(root)).toBeNull();
    });

    host.dispose();
  });

  it("rejects a prepared Canvas graph revision after its imported dependency changes", async () => {
    const rootPath = "/workspace/canvas-root.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      'import "./library.nui" as lib',
      "point Root = coordinate(x: 0, y: 0)",
      "instance use = lib::Sample()"
    ].join("\n");
    const librarySource = "nui 1\nexport module Sample() {\n}";
    mocks.files.set(libraryPath, encoder.encode(librarySource));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];
    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    try {
      await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.valid).toBe(true));
      const initial = latestCurrentPublicationFor(root.uri.toString());
      if (!initial) throw new Error("missing current imported graph publication");
      const preparedAuthority = {
        rootDocumentId: String(canonicalVscodeDocumentId(root.uri as unknown as vscode.Uri)),
        graphRevision: initial.graph.revision
      };
      expect(await host.isCanvasGraphCommitAuthorityCurrent(root as unknown as vscode.TextDocument, preparedAuthority)).toBe(true);

      mocks.files.set(libraryPath, encoder.encode(`${librarySource}\n// dependency changed after drag preview`));
      mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));

      await vi.waitFor(() => {
        const current = latestCurrentPublicationFor(root.uri.toString());
        expect(current?.graph.revision).not.toBe(preparedAuthority.graphRevision);
        expect(current?.graph.valid).toBe(true);
      });
      expect(await host.isCanvasGraphCommitAuthorityCurrent(root as unknown as vscode.TextDocument, preparedAuthority)).toBe(false);
      expect(root.getText()).toBe(rootSource);
    } finally {
      host.dispose();
    }
  });

  it("re-proves dirty dependency navigation or fails closed without leaking saved ranges", async () => {
    const rootPath = "/workspace/root.nui";
    const libraryPath = "/workspace/library.nui";
    const rootSource = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel()"
    ].join("\n");
    const savedLibrary = [
      "nui 1",
      "export module Panel() {",
      "}"
    ].join("\n");
    mocks.files.set(libraryPath, encoder.encode(savedLibrary));
    const root = documentFor(rootPath, rootSource);
    mocks.textDocuments = [root];
    mocks.findFiles.mockResolvedValue([
      root.uri,
      vscode.Uri.file(libraryPath)
    ]);

    const host = createVscodeModuleMultiDocumentHost();
    host.start();
    await vi.waitFor(() => {
      expect(latestCurrentGraphFor(root.uri.toString())?.nodes).toHaveLength(2);
    });

    const savedLibraryDocument = documentFor(libraryPath, savedLibrary, { version: 1 });
    mocks.textDocuments.push(savedLibraryDocument);
    for (const listener of mocks.openListeners) listener(savedLibraryDocument);
    await vi.waitFor(async () => {
      expect(latestCurrentGraphFor(savedLibraryDocument.uri.toString())?.nodes).toHaveLength(1);
      expect(await host.languageSemanticSnapshotFor(savedLibraryDocument)).not.toBeNull();
    });

    const shiftedDirtyLibrary = [
      "nui 1",
      "// shifted dirty declaration",
      "export module Panel() {",
      "}"
    ].join("\n");
    const shiftedDirtyDocument = documentFor(libraryPath, shiftedDirtyLibrary, { version: 2, dirty: true });
    mocks.textDocuments = [root, shiftedDirtyDocument];
    mocks.changeListeners[0]?.({ document: shiftedDirtyDocument });

    const callLine = rootSource.split("\n")[2]!;
    const callPosition = new vscode.Position(2, callLine.indexOf("Panel") + 2);
    await vi.waitFor(async () => {
      expect(await host.languageSemanticSnapshotFor(shiftedDirtyDocument)).not.toBeNull();
      const snapshot = await host.languageSemanticSnapshotFor(root);
      assert.isNotNull(snapshot);
      const completion = queryDslCompletion({
        source: { normalizedSource: rootSource, sourceRevision: snapshot!.sourceRevision },
        position: rootSource.indexOf("lib::Pa") + "lib::Pa".length,
        semantic: snapshot
      });
      const signature = queryDslSignatureHelp({
        source: { normalizedSource: rootSource, sourceRevision: snapshot!.sourceRevision },
        position: rootSource.indexOf("lib::Panel(") + "lib::Panel(".length,
        semantic: snapshot
      });
      expect(completion?.candidates.map((candidate) => candidate.label)).toContain("Panel");
      expect(signature?.signatures[0]?.name).toBe("Panel");

      const definition = await host.provideDefinition(root, callPosition);
      assert.isTrue(definition.handled);
      assert.isTrue(definition.handled);
    expect(definition.value?.[0]?.targetUri.toString()).toBe(`file://${libraryPath}`);
      expect(definition.value?.[0]?.targetSelectionRange?.start.line).toBe(2);

      const references = await host.provideReferences(root, callPosition, true);
      assert.isTrue(references.handled);
      const dirtyLocations = references.value?.filter((location) => location.uri.toString() === `file://${libraryPath}`);
      expect(dirtyLocations).toHaveLength(1);
      expect(dirtyLocations?.[0]?.range.start.line).toBe(2);
    });

    const unprovedDirtyLibrary = [
      "nui 1",
      "export module Other() {",
      "}"
    ].join("\n");
    const unprovedDirtyDocument = documentFor(libraryPath, unprovedDirtyLibrary, { version: 3, dirty: true });
    mocks.textDocuments = [root, unprovedDirtyDocument];
    mocks.changeListeners[0]?.({ document: unprovedDirtyDocument });

    await vi.waitFor(async () => {
      const snapshot = await host.languageSemanticSnapshotFor(root);
      assert.isNotNull(snapshot);
      const completion = queryDslCompletion({
        source: { normalizedSource: rootSource, sourceRevision: snapshot!.sourceRevision },
        position: rootSource.indexOf("lib::Pa") + "lib::Pa".length,
        semantic: snapshot
      });
      const signature = queryDslSignatureHelp({
        source: { normalizedSource: rootSource, sourceRevision: snapshot!.sourceRevision },
        position: rootSource.indexOf("lib::Panel(") + "lib::Panel(".length,
        semantic: snapshot
      });
      expect(completion?.candidates.map((candidate) => candidate.label)).toContain("Panel");
      expect(signature?.signatures[0]?.name).toBe("Panel");

      const definition = await host.provideDefinition(root, callPosition);
      assert.isTrue(definition.handled);
      expect(definition.value).toBeUndefined();

      const references = await host.provideReferences(root, callPosition, true);
      assert.isTrue(references.handled);
      expect(references.value).toEqual([]);

      const rename = await host.provideRenameEdits(root, callPosition, "Renamed");
      assert.isTrue(rename.handled);
      expect(rename.value).toBeUndefined();
    });

    host.dispose();
  });
});

// Replay the already sealed #1490 sources through the actual production
// discovery/provider owner. This is structured host testing, not native GUI E2E.
it.each([1,2,3,4])("#1490 R%i complete saved-workspace reverse discovery preserves exact rename footprint",async root=>{
 const cell=issue1490.find(c=>c.root===root&&c.state===0)!;
 const archived = cell.files as Record<string, string>;
 const files = authored1490Files(archived);
 for(const[file,text]of Object.entries(files))mocks.files.set(`/workspace/${file}`,encoder.encode(text));
 const module=documentFor("/workspace/module.nui",files["module.nui"]!);
 mocks.textDocuments=[module];
 mocks.findFiles.mockResolvedValue(Object.keys(files).map(file=>vscode.Uri.file(`/workspace/${file}`)));
 const host=createVscodeModuleMultiDocumentHost(undefined, true);host.start();
 try{
  await vi.waitFor(()=>expect(latestCurrentGraphFor(module.uri.toString())?.nodes).toHaveLength(2));
  const offset=files["module.nui"].indexOf("export module Pocket")+"export module ".length;
  const lines=files["module.nui"].slice(0,offset).split("\n");
  const provider=createNuiRenameProvider(()=>createLanguageAnalysisSession(files["module.nui"], { stagedRootScalarReferenceRoles: true }));
  const edit=await provider.provideRenameEdits!(module,new vscode.Position(lines.length-1,lines.at(-1)!.length),"PocketRenamed",undefined as never);
  const replacements=editsFor(edit);
  const actual=replacements.map(r=>{
   const file=r.uri.fsPath.split("/").at(-1)!,text=files[file]!;
   const offset=(p:{line:number;character:number})=>text.split("\n").slice(0,p.line).reduce((n,line)=>n+line.length+1,0)+p.character;
   const from=offset(r.range.start),to=offset(r.range.end);
   return {file,from,to,expectedText:text.slice(from,to),newText:r.newText};
  });
  const expected=Object.entries(cell.edits).flatMap(([file,edits])=>authored1490Ranges(archived[file], edits ?? []).map(e=>({file,...e}))).sort((a,b)=>a.file.localeCompare(b.file)||a.from-b.from);
  expect(actual).toEqual(expected);expect(mocks.findFiles).toHaveBeenCalledWith("**/*.nui");
 }finally{host.dispose();}
},30000);

it.each(["fresh", "reused-stale", "reused-current"] as const)("#1624/#3040 proves saved Marker graph conversion with %s evaluation", async mode => {
  const dependencyPath = "/workspace/conversion-library.nui";
  const initial = [
    "nui 1", "export module Marker(base: point) {",
    "  point Tip = offset(from: base, dx: 10, dy: 0)", "  export { Tip: Tip }", "}"
  ].join("\n");
  const source = [
    "nui 1", 'import "./conversion-library.nui" as lib',
    "point A = coordinate(x: 3, y: 4)", "instance B = lib::Marker(base: A)",
    "point C = offset(from: B.Tip, dx: 0, dy: 10)"
  ].join("\n");
  const root = documentFor("/workspace/conversion-root.nui", source);
  mocks.files.set(dependencyPath, encoder.encode(initial));
  mocks.textDocuments = [root];
  const host = createVscodeModuleMultiDocumentHost(undefined, true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !binary) throw new Error("missing Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  host.start();
  try {
    const doc = root as unknown as vscode.TextDocument;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(doc)).toMatchObject({ status: "current", owner: "multi-document" }));
    const state = host.diagnosticsStateFor(doc);
    if (state.status !== "current" || state.owner !== "multi-document" || !state.snapshot.compiled) throw new Error("missing graph");
    const { snapshot } = state;
    const compiled = snapshot.compiled;
    if (!compiled) throw new Error("missing graph compiler result");
    const fresh = () => host.isSavedGraphSnapshotCurrent(doc, snapshot);
    expect(await fresh()).toBe(true);
    const revision = compiled.spans.sourceMap.sourceRevision;
    const before = { normalizedSource: source, sourceRevision: revision };
    const result = verifyGeometryConstConversionSemantics(before, compiled, source.indexOf("A ="), "to-const");
    expect(result.status, JSON.stringify(result.status === "rejected" ? result : {})).toBe("candidate");
    if (result.status !== "candidate") return;
    const candidate = result.change;
    expect(candidate.candidate.moduleRuntimeContext?.graph.rootSource.sourceRevision).toBe(revision + 1);
    expect(candidate.proposedSource).toBe(source.replace("point A =", "const A: point ="));
    const reverse = verifyGeometryConstConversionSemantics(
      { normalizedSource: candidate.proposedSource, sourceRevision: revision + 1 },
      candidate.candidate, candidate.proposedSource.indexOf("A:"), "to-drawable"
    );
    expect(reverse.status).toBe("candidate");
    if (reverse.status !== "candidate") return;
    expect(reverse.change.proposedSource).toBe(source);
    const libraryId = canonicalVscodeDocumentId(vscode.Uri.file(dependencyPath));
    const library = candidate.before.moduleRuntimeContext?.documentFor(libraryId);
    const tipStatement = library?.statements.findIndex(statement =>
      initial.slice(statement.documentRange.from, statement.documentRange.to).trim().startsWith("point Tip =")
    );
    const tipIdentity = tipStatement !== undefined && library?.statementIdByStatementIndex.get(tipStatement);
    expect(tipIdentity).toBeTruthy();
    for (const [proof, toConst] of [[candidate, true], [reverse.change, false]] as const) {
      const outputs: Awaited<ReturnType<typeof rust.evaluateInput>>[] = [];
      expect(await proveGeometryConstConversion(proof, async input => {
        const payload = await rust.evaluateInput(input);
        outputs.push(payload);
        return payload;
      }, () => true)).toEqual({ status: "proven" });
      expect(outputs).toHaveLength(2);
      for (const [payload, artifact, drawn] of [[outputs[0]!, proof.before, toConst], [outputs[1]!, proof.candidate, !toConst]] as const) {
        expect(payload.errors).toEqual([]);
        expect(payload.computedGeometry.find(item => item.name === "C")).toMatchObject({ kind: "point", x: 13, y: 14 });
        const pointA = payload.computedGeometry.filter(item => item.name === "A");
        const valueA = (payload.computedGeometryValues ?? []).filter(item =>
          item.occurrence.sourceStatementId === proof.header.statementId && item.occurrence.instancePath.length === 0);
        expect(pointA).toHaveLength(drawn ? 1 : 0);
        expect(valueA).toHaveLength(drawn ? 0 : 1);
        expect(drawn ? pointA[0] : valueA[0]?.value).toMatchObject({ kind: "point", x: 3, y: 4 });
        const tip = payload.computedGeometry.find(item => {
          const owner = sourceOwnerForRuntimeElementId(artifact, item.elementId);
          return owner?.sourceDocumentId === libraryId && owner.sourceStatementId === tipIdentity;
        });
        expect(tip).toMatchObject({ kind: "point", x: 13, y: 4 });
      }
    }

    const position = doc.positionAt(source.indexOf("A ="));
    const selection = { active: position, anchor: position };
    const edit = vi.fn(async () => true);
    const editor = { document: doc, selection, selections: [selection], edit } as unknown as vscode.TextEditor;
    const staleBytes = encoder.encode(initial.replace("dx: 10", "dx: 12"));
    const cached=prepareRustEvaluation(candidate.before.document.elements,buildEvaluationOptions({
      compiledDocument:candidate.before,evaluationLimitIndex:candidate.before.document.evaluationLimitIndex,purpose:"canvas-authoring"
    }));
    const cachedPayload=await rust.evaluateInput(cached.input);
    let rustRequests = 0,reuses=0;
    const expectedRequests=mode==="fresh"?2:1;
    const installedGraphIsCurrent = () => {
      const current = host.diagnosticsStateFor(doc);
      return current.status === "current" && current.owner === "multi-document" && current.snapshot === snapshot;
    };
    const freshnessChecks: Array<{ installedBefore: boolean; bytesCurrent: boolean }> = [];
    const savedDependenciesAreCurrent = async () => {
      const installedBefore = installedGraphIsCurrent();
      const bytesCurrent = await fresh();
      freshnessChecks.push({ installedBefore, bytesCurrent });
      return bytesCurrent;
    };
    mocks.registerCommand.mockReturnValue({ dispose: vi.fn() });
    const feature = registerVscodeGeometryConstConversionFeature({
      activeSourceEditor: () => editor,
      readAuthority: document => document === doc && installedGraphIsCurrent() ? {
        compiled, sourceRevision: revision, isCurrent: installedGraphIsCurrent, savedDependenciesAreCurrent,
        ...(mode!=="fresh"?{currentNativeEvaluation:(input:typeof cached.input)=>{
          if(!installedGraphIsCurrent()||!successfulFormalFrameMatchesAuthoring(input,cached.input,cachedPayload))return undefined;
          reuses++;return cachedPayload;
        }}:{})
      } : null,
      transport: async input => {
        const payload = await rust.evaluateInput(input);
        if (++rustRequests === expectedRequests&&mode!=="reused-current") mocks.files.set(dependencyPath, staleBytes);
        return payload;
      }
    });
    try {
      const invoke = mocks.registerCommand.mock.calls.find(([id]) => id === geometryConstConversionCommands["to-const"])?.[1];
      expect(invoke).toBeTypeOf("function");
      expect(await fresh()).toBe(true);
      await invoke();
      expect(rustRequests).toBe(expectedRequests);
      expect(reuses).toBe(mode==="fresh"?0:1);
      if(mode==="reused-current"){
        expect(edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
        expect(freshnessChecks).toEqual([{installedBefore:true,bytesCurrent:true},{installedBefore:true,bytesCurrent:true}]);
        return;
      }
      // The old graph stayed installed until the final byte check found
      // and retired it. No file-watcher event was needed to prevent editing.
      expect(freshnessChecks).toEqual([
        { installedBefore: true, bytesCurrent: true },
        { installedBefore: true, bytesCurrent: false }
      ]);
      expect(await fresh()).toBe(false);
      expect(edit).not.toHaveBeenCalled();
      expect(mocks.showInformationMessage).toHaveBeenLastCalledWith(
        "Cannot verify current Source or dependencies. Check the document and try again."
      );
      await invoke();
      expect(rustRequests).toBe(expectedRequests); // Already stale at admission: no new evaluation.
      expect(edit).not.toHaveBeenCalled();
      expect(mocks.showInformationMessage).toHaveBeenCalledTimes(2);
      expect(root.getText()).toBe(source);
    } finally {
      feature.dispose();
    }
  } finally {
    rust.dispose();
    host.dispose();
  }
});

it("#2351 publishes reciprocal example roots without lending preview dependencies to formal output", async () => {
  const aPath = "/workspace/2351-a.nui";
  const bPath = "/workspace/2351-b.nui";
  const aText = [
    "nui 1", "namespace Printed {", "  line Formal = segment(start: (0, 50), end: (7, 50))", "}",
    "group Selected = Printed::*", "layout Sheet {", "  place Selected(at: (0, 0))", "}",
    "svg Vector(layout: Sheet, layers: [default], margin: 0)",
    "print Paper(layout: Sheet, layers: [default], paper: a4, overlap: 0)",
    "export module A() {", "  line FromA = segment(start: (0, 0), end: (20, 0))", "}",
    "example {", '  import "./2351-b.nui" as b', "  instance Own = A()", "  instance Other = b::B()", "}"
  ].join("\n");
  const bText = [
    "nui 1", "export module B() {", "  line FromB = segment(start: (0, 10), end: (30, 10))", "}",
    "example {", '  import "./2351-a.nui" as a', "  instance Own = B()", "  instance Other = a::A()", "}"
  ].join("\n");
  const a = documentFor(aPath, aText);
  const dirtyB = documentFor(bPath, bText.replace("(30, 10)", "(40, 10)"), { version: 2, dirty: true });
  mocks.files.set(aPath, encoder.encode(aText));
  mocks.files.set(bPath, encoder.encode(bText));
  mocks.textDocuments = [a, dirtyB];
  const host = createVscodeModuleMultiDocumentHost();
  const reads = vi.mocked(vscode.workspace.fs.readFile);
  const builds = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
  builds.mockClear();
  const saved = vi.spyOn(host as unknown as {
    savedFileChanged(uri: TestUri, kind: string): Promise<void>;
  }, "savedFileChanged");
  reads.mockClear();
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  host.start();
  const snapshot = (document: TestDocument) => {
    const state = host.diagnosticsStateFor(asTextDocument(document));
    return state.status === "current" && state.owner === "multi-document" ? state.snapshot : null;
  };
  const lengths = (compiled: NonNullable<NonNullable<ReturnType<typeof snapshot>>["compiled"]>) => {
    if (!isLastGoodDslDocument(compiled)) throw new Error("missing accepted compile");
    const result = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(result.errors).toEqual([]);
    return [...result.computedGeometry.values()].flatMap(value => value.kind === "line" ? [value.length] : []).sort((a, b) => a - b);
  };
  const rustLengths = async (compiled: NonNullable<NonNullable<ReturnType<typeof snapshot>>["compiled"]>) => {
    if (!isLastGoodDslDocument(compiled)) throw new Error("missing accepted Rust compile");
    const prepared = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(prepared.rustEligible).toBe(true);
    if (!prepared.rustEligible) throw new Error("expected canonical production wire");
    const result = await rust.evaluateInput(prepared.input);
    expect(result.errors).toEqual([]);
    return result.computedGeometry.flatMap(value => value.kind === "line" ? [value.length] : []).sort((a, b) => a - b);
  };
  try {
    await vi.waitFor(() => {
      expect(snapshot(a)?.documentVersion).toBe(a.version);
      expect(snapshot(dirtyB)?.documentVersion).toBe(dirtyB.version);
    });
    const initialA = snapshot(a)!;
    const initialB = snapshot(dirtyB)!;
    const formalA = initialA.formalOutput!;
    for (const [compiled, expected] of [[initialA.compiled!, [7, 20, 30]],
      [initialB.compiled!, [20, 40]], [formalA.compiled!, [7]]] as const) {
      expect(lengths(compiled)).toEqual(expected);
      expect(await rustLengths(compiled)).toEqual(expected);
    }
    expect([...initialA.graph.dependencyFingerprints.keys()].map(String)).toEqual([String(canonicalVscodeDocumentId(dirtyB.uri))]);
    expect([...initialB.graph.dependencyFingerprints.keys()].map(String)).toEqual([String(canonicalVscodeDocumentId(a.uri))]);
    expect(formalA.graph.edges).toEqual([]);
    expect(formalA.graph.dependencyFingerprints.size).toBe(0);
    const exportDir = mkdtempSync(join(tmpdir(), "nui-2351-output-"));
    const exporter = new RustEvaluationProcess(binary);
    try {
      const compiled = formalA.compiled;
      if (!compiled || !isLastGoodDslDocument(compiled)) throw new Error("missing accepted formal compile");
      const evaluation = evaluateElements(compiled.document!.elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: compiled.document!.evaluationLimitIndex
      }));
      expect(evaluation.errors).toEqual([]);
      expect(compiled.document!.svgOutputs).toHaveLength(1);
      expect(compiled.document!.printOutputs).toHaveLength(1);
      for (const output of [...compiled.document!.svgOutputs, ...compiled.document!.printOutputs]) {
        const plan = buildOutputPlan({ compiledDocument: compiled, evaluation, output });
        expect(plan.drawables.map(drawable => drawable.name)).toEqual(["Formal"]);
        const pathname = join(exportDir, plan.kind === "svg" ? "pattern.svg" : "pattern.pdf");
        expect(await exporter.exportOutput({ path: pathname, payload: plan.rustPayload })).toEqual({ exported: true });
        if (plan.kind === "svg") {
          const markup = new DOMParser().parseFromString(readFileSync(pathname, "utf8"), "image/svg+xml");
          expect(markup.querySelector("parsererror")).toBeNull();
          const paths = [...markup.querySelectorAll("path")];
          expect(paths).toHaveLength(1);
          const coordinates = paths[0]!.getAttribute("d")!.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
          expect(coordinates).toHaveLength(4);
          expect(coordinates[2]! - coordinates[0]!).toBeCloseTo(7, 2);
          expect(coordinates[3]).toBe(coordinates[1]);
        } else {
          const pdf = parsePdf(readFileSync(pathname));
          expect(pdf.pages).toHaveLength(1);
          const pathOps = pdf.pages[0]!.ops.filter(op => op.op === "m" || op.op === "l");
          expect(pathOps.map(op => op.op)).toEqual(["m", "l"]);
          const [start, end] = pathOps.map(op => op.args.map(Number));
          expect(end![0]! - start![0]!).toBeCloseTo(7 * 72 / 25.4, 2);
          expect(end![1]).toBe(start![1]);
        }
      }
    } finally {
      exporter.dispose();
      rmSync(exportDir, { recursive: true, force: true });
    }
    reads.mockClear();
    expect(await host.isSavedGraphSnapshotCurrent(asTextDocument(a), formalA)).toBe(true);
    expect(reads).not.toHaveBeenCalled();

    expect(builds).not.toHaveBeenCalled();
    const unchanged = snapshot(a);
    const graphWork = observeMultiDocumentGraphWorkForTest();
    graphWork.catalog.mockClear();
    graphWork.bind.mockClear();
    try {
      for (const callback of mocks.watcherChangeListeners) callback(dirtyB.uri);
      const unchangedObservation = saved.mock.results.at(-1);
      if (!unchangedObservation) throw new Error("missing unchanged save observation");
      await unchangedObservation.value;
      expect(snapshot(a)).toBe(unchanged);
      expect(graphWork.catalog).not.toHaveBeenCalled();
      expect(graphWork.bind).not.toHaveBeenCalled();
      expect(builds).not.toHaveBeenCalled();
    } finally {
      graphWork.catalog.mockRestore();
      graphWork.bind.mockRestore();
    }
    mocks.files.set(bPath, encoder.encode(dirtyB.getText()));
    dirtyB.isDirty = false;
    for (const callback of mocks.saveListeners) callback(dirtyB);
    await vi.waitFor(() => expect(snapshot(a)?.graphRevision).toBeGreaterThan(initialA.graphRevision));
    const savedA = snapshot(a)!;
    expect(lengths(savedA.compiled!)).toEqual([7, 20, 40]);
    expect(await rustLengths(savedA.compiled!)).toEqual([7, 20, 40]);
    expect(lengths(savedA.formalOutput!.compiled!)).toEqual([7]);
    expect(savedA.formalOutput!.graph.dependencyFingerprints.size).toBe(0);

    const sourceDocument = asTextDocument(a);
    const session = (doc: vscode.TextDocument) => createLanguageAnalysisSession(doc.getText(), { stagedRootScalarReferenceRoles: true });
    const aliasOffset = aText.indexOf("b::B()");
    const memberOffset = aliasOffset + "b::".length;
    const definition = createNuiDefinitionProvider(session);
    const links = await definition.provideDefinition(sourceDocument, normalizedPositionAt(aText, memberOffset),
      undefined as never) as vscode.DefinitionLink[];
    expect(links.map(link => [link.targetUri.fsPath, requiredTargetSelection(link).start.line,
      requiredTargetSelection(link).start.character, requiredTargetSelection(link).end.character]))
      .toEqual([[bPath, 1, 14, 15]]);
    const references = createNuiReferenceProvider(session);
    const refs = await references.provideReferences(sourceDocument, normalizedPositionAt(aText, aliasOffset),
      { includeDeclaration: true }, undefined as never);
    expect(refs?.map(location => [location.uri.fsPath, normalizedOffsetAt(aText, location.range.start),
      normalizedOffsetAt(aText, location.range.end)]).sort((a, b) => Number(a[1]) - Number(b[1])))
      .toEqual([aText.indexOf("as b") + 3, aliasOffset].map(offset => [aPath, offset, offset + 1]));
    const rename = createNuiRenameProvider(session);
    const edits = await rename.provideRenameEdits!(sourceDocument, normalizedPositionAt(aText, aliasOffset), "demo",
      undefined as never) as unknown as { replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }> };
    expect(edits.replacements.map(edit => [edit.uri.fsPath, normalizedOffsetAt(aText, edit.range.start),
      normalizedOffsetAt(aText, edit.range.end), edit.newText]).sort((a, b) => Number(a[1]) - Number(b[1])))
      .toEqual([aText.indexOf("as b") + 3, aliasOffset].map(offset => [aPath, offset, offset + 1, "demo"]));
    const completion = createNuiCompletionProvider(session);
    const items = await completion.provideCompletionItems(sourceDocument, normalizedPositionAt(aText, memberOffset),
      undefined as never, undefined as never) as vscode.CompletionItem[];
    expect(items.map(item => typeof item.label === "string" ? item.label : item.label.label)).toContain("B");


    mocks.files.delete(bPath);
    for (const callback of mocks.watcherDeleteListeners) callback(dirtyB.uri);
    await vi.waitFor(() => expect(snapshot(a)?.graphRevision).toBeGreaterThan(savedA.graphRevision));
    const missingA = snapshot(a)!;
    expect(missingA.graph.valid).toBe(false);
    expect(missingA.graph.diagnostics).toContainEqual(expect.objectContaining({ code: "import-missing" }));
    expect(lengths(missingA.formalOutput!.compiled!)).toEqual([7]);
    expect(await rustLengths(missingA.formalOutput!.compiled!)).toEqual([7]);
    reads.mockClear();
    expect(await host.isSavedGraphSnapshotCurrent(asTextDocument(a), missingA.formalOutput!)).toBe(true);
    expect(reads).not.toHaveBeenCalled();
  } finally {
    saved.mockRestore();
    await rust.dispose();
    host.dispose();
  }
}, 20_000);

it.each([false,true])("#2351 resolves Record type and constructor separately from the alias (scoped=%s)", async (scoped) => {
  const rootPath = "/workspace/2351-record.nui";
  const libraryPath = "/workspace/2351-record-library.nui";
  const originPath = "/workspace/2351-formal-library.nui";
  const source = ["nui 1", 'import "./2351-formal-library.nui" as taken', ...(scoped?["example {"]:[]), '  import "./2351-record-library.nui" as sample',
    "  const opts: sample::Options = sample::Options(width: 27)",
    "  const other: taken::Options = taken::Options(width: 41)",
    "  point P = coordinate(x: opts.width, y: other.width)", ...(scoped?["}"]:[])].join("\n");
  const root = documentFor(rootPath, source);
  mocks.files.set(libraryPath, encoder.encode("nui 1\nexport record Options(width: number)"));
  mocks.files.set(originPath, encoder.encode("nui 1\nexport record Options(width: number)"));
  mocks.textDocuments = [root];
  const host = createVscodeModuleMultiDocumentHost();
  host.start();
  try {
    const doc = asTextDocument(root);
    await vi.waitFor(() => expect(host.diagnosticsStateFor(doc)).toMatchObject({
      status: "current", owner: "multi-document", snapshot: { compiled: expect.anything() }
    }));
    const session = (value: vscode.TextDocument) => createLanguageAnalysisSession(value.getText());
    const defs = createNuiDefinitionProvider(session);
    const refs = createNuiReferenceProvider(session);
    const rename = createNuiRenameProvider(session);
    const aliases = [source.indexOf("sample"), source.indexOf("sample::"), source.lastIndexOf("sample::")];
    for (const alias of aliases.slice(1)) {
      const member = normalizedPositionAt(source, alias + "sample::".length + 1);
      const links = await defs.provideDefinition(doc, member, undefined as never) as vscode.DefinitionLink[];
      expect(links?.map(link => [link.targetUri.fsPath, requiredTargetSelection(link).start.line,
        requiredTargetSelection(link).start.character, requiredTargetSelection(link).end.character]))
        .toEqual([[libraryPath, 1, 14, 21]]);
    }
    const outerOffset = source.indexOf("taken::Options") + "taken::".length + 1;
    const outer = await defs.provideDefinition(doc, normalizedPositionAt(source, outerOffset), undefined as never) as vscode.DefinitionLink[];
    expect(outer?.map(link => link.targetUri.fsPath)).toEqual([originPath]);
    const captured = await host.provideRenameEdits(doc, normalizedPositionAt(source, aliases[2]! + 1), "taken");
    expect(captured).toEqual({ handled: true, value: undefined });
    const hits = await refs.provideReferences(doc, normalizedPositionAt(source, aliases[1]! + 1),
      { includeDeclaration: true }, undefined as never);
    expect(hits?.map(hit => [hit.uri.fsPath, normalizedOffsetAt(source, hit.range.start),
      normalizedOffsetAt(source, hit.range.end)]).sort((a, b) => Number(a[1]) - Number(b[1])))
      .toEqual(aliases.map(offset => [rootPath, offset, offset + "sample".length]));
    const plan = await rename.provideRenameEdits!(doc, normalizedPositionAt(source, aliases[2]! + 1), "preview",
      undefined as never) as unknown as { replacements: Array<{ uri: TestUri; range: vscode.Range; newText: string }> };
    expect(plan?.replacements.map(edit => [edit.uri.fsPath, normalizedOffsetAt(source, edit.range.start),
      normalizedOffsetAt(source, edit.range.end), edit.newText]).sort((a, b) => Number(a[1]) - Number(b[1])))
      .toEqual(aliases.map(offset => [rootPath, offset, offset + "sample".length, "preview"]));
  } finally {
    host.dispose();
  }
});

const proof2350Library = "nui 1\nexport record Pair(x: number)";
const proof2350Cases = [
  ["coalesce", "maybe ?? for item in pairs { ctorLib::Pair(x: item.x + 1) }"],
  ["direct", "for item in pairs {\n    ctorLib::Pair(x: item.x + 1)\n  }"],
  ["unused-constructor", "for item in pairs {\n    typeLib::Pair(x: item.x + 1)\n  }"],
  ["two-branches", "if (true) {\n    for item in pairs { ctorLib::Pair(x: item.x + 1) }\n  } else {\n    for item in pairs { typeLib::Pair(x: item.x + 2) }\n  }"]
] as const;
const proof2350Source = (initializer: string) => [
  "nui 1",
  'import "./lib.nui" as typeLib',
  'import "./lib.nui" as ctorLib',
  'import "./lib.nui" as unusedLib',
  "export module Anchor() {", "}", "example {",
  "  const pairs: typeLib::Pair[] = [typeLib::Pair(x: 1)]",
  "  const maybe: typeLib::Pair[]? = none",
  "  const mapped: typeLib::Pair[] = " + initializer,
  "}"
].join("\n");
const proof2350Importer = [
  "nui 1", 'import "./normal.nui" as normal',
  'import "./lib.nui" as importerUnused', "instance a = normal::Anchor()"
].join("\n");

it.each(proof2350Cases)("#2350 authored proof probe host %s", async (name, initializer) => {
  const folder = "/workspace/proof2350-" + name;
  const source = proof2350Source(initializer);
  for (const mode of ["direct", "saved"] as const) {
    const expectedSource = mode === "direct" ? source : proof2350Importer;
    const fake = documentFor(folder + (mode === "direct" ? "/normal.nui" : "/main.nui"), expectedSource);
    mocks.textDocuments = [fake];
    mocks.files.set(folder + "/lib.nui", encoder.encode(proof2350Library));
    mocks.files.set(folder + "/normal.nui", encoder.encode(source));
    const host = createVscodeModuleMultiDocumentHost();
    const { options } = host as unknown as { options: VscodeMultiDocumentHostOptions };
    const compile = vi.spyOn(options, "semanticRootCompiler");
    const activate = vi.spyOn(host as unknown as {
      activateRoot(document: TestDocument): Promise<void>
    }, "activateRoot");
    try {
      host.start();
      expect(activate).toHaveBeenCalledExactlyOnceWith(fake);
      const activation = activate.mock.results[0];
      expect(activation?.type).toBe("return");
      await activation?.value;
      expect(compile).toHaveBeenCalledTimes(mode === "direct" ? 2 : 1);
      expect(latestCurrentPublicationFor(fake.uri.toString())).toMatchObject({
        status: "current", documentVersion: fake.version
      });
      const state = host.diagnosticsStateFor(fake as unknown as vscode.TextDocument);
      expect(state).toMatchObject({ status: "current", owner: "multi-document" });
      if (state.status !== "current" || state.owner !== "multi-document") throw new Error("missing host diagnostics");
      const expectedAliases = [
        ...(mode === "saved" ? ["importerUnused"] : []),
        ...(name === "unused-constructor" ? ["ctorLib", "unusedLib"] : ["unusedLib"])
      ];
      const assertWarnings = (snapshot: typeof state.snapshot, graph: typeof state.snapshot.graph) => {
        expect(snapshot.graph).toBe(graph);
        expect(snapshot.documentVersion).toBe(fake.version);
        expect(snapshot.compiled?.spans.sourceMap.sourceRevision).toBe(graph.rootSource.sourceRevision);
        expect.soft(snapshot.diagnostics.filter(row => row.code === "unused-import")
          .map(({ code, severity, presentation, location }) => ({ code, severity, presentation, location })))
          .toEqual(expectedAliases.map(alias => {
            const own = alias === "importerUnused";
            const authored = own ? proof2350Importer : source;
            const from = authored.indexOf(" as " + alias) + 4;
            const documentId = canonicalVscodeDocumentId(vscode.Uri.file(folder + (own ? "/main.nui" : "/normal.nui")));
            const authority = mode === "saved" && !own
              ? { documentId, kind: "dependency-saved",
                savedSourceFingerprint: `sha256:${createHash("sha256").update(encoder.encode(source)).digest("hex")}` }
              : { documentId, kind: "root-current", sourceRevision: graph.rootSource.sourceRevision };
            return { code: "unused-import", severity: "warning",
              presentation: { key: "diagnostic.unused-import", parameters: { name: alias } },
              location: { source: authority, range: { from, to: from + alias.length } } };
          }));
      };
      assertWarnings(state.snapshot, compile.mock.calls[0]![0]);
      if (mode === "direct") {
        const formal = state.snapshot.formalOutput;
        if (!formal) throw new Error("missing settled formal diagnostics");
        assertWarnings(formal, compile.mock.calls[1]![0]);
      }
      for (const [i, [graph]] of compile.mock.calls.entries()) {
        expect(graph.valid).toBe(true);
        expect(graph.diagnostics).toEqual([]);
        expect(graph.rootSource.normalizedSource).toBe(expectedSource);
        const root = graph.nodes.get(graph.rootDocumentId)!;
        const normal = [...graph.nodes.values()].find(node => node.artifact.source.normalizedSource === source)!;
        expect(normal.valid).toBe(true);
        const presented = normal.artifact.parsed.statements.some(statement => statement.name === "mapped");
        expect(presented).toBe(mode === "direct" && i === 0);
        if (mode === "saved") expect(normal.artifact.source).toMatchObject({ kind: "dependency-saved",
          savedSourceFingerprint: expect.any(String) });
        else expect(normal).toBe(root);
        const result = compile.mock.results[i];
        expect(result?.type).toBe("return");
        const compiled = result?.type === "return" ? result.value : null;
        expect(compiled?.document).not.toBeNull();
        expect(compiled).toBeTruthy();
        expect([...compiled!.diagnostics, ...(compiled!.bindingIssueDiagnostics ?? [])]
          .filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
        const semantic = analyzeMultiDocumentModuleSemantics(graph);
        expect(semantic.valid).toBe(true);
        const checked = semantic.analysesByDocument.get(normal.documentId)?.mappedRecordCollectionBodies;
        expect(checked).toHaveLength(!presented ? 0 : name === "two-branches" ? 2 : 1);
        if (presented && name === "coalesce") {
          const raw = normal.artifact.parsed.statements.findIndex(statement => statement.name === "mapped");
          const ownerId = normal.artifact.statementIdByStatementIndex.get(raw);
          expect(ownerId).toBeTruthy();
          expect(checked![0]).toMatchObject({ statementId: ownerId, statementIndex: raw,
            expression: { kind: "constructor", constructor: { name: "ctorLib::Pair",
              targetTypeIdentity: checked![0]!.resultTypeIdentity } } });
          expect(checked![0]!.resultTypeIdentity).toBe(checked![0]!.sourceTypeIdentity);
        }
      }
    } finally { host.dispose(); compile.mockRestore(); activate.mockRestore(); }
  }
});

it("#2350 Problems authority notifies start and settlement and isolates disposed or throwing observers", async () => {
  const target = vscode.Uri.file("/workspace/unused-observer.nui");
  mocks.files.set(target.fsPath, encoder.encode("nui 1"));
  const host = createVscodeModuleMultiDocumentHost();
  const lifecycle = host as unknown as {
    savedFileChanged(uri: vscode.Uri, kind: "change" | "delete"): Promise<void>;
    pendingSavedFileObservations: WeakSet<object>;
    latestSavedObservationByUri: ReadonlyMap<string, object>;
  };
  const pending = () => {
    const observed = lifecycle.latestSavedObservationByUri.get(target.toString());
    return observed !== undefined && lifecycle.pendingSavedFileObservations.has(observed);
  };
  const seen: unknown[] = [];
  const discarded = vi.fn();
  host.onSavedDiagnosticObservationChanged(() => { throw new Error("diagnostic listener failed"); });
  const removed = host.onSavedDiagnosticObservationChanged(discarded);
  removed.dispose();
  host.onSavedDiagnosticObservationChanged(event => seen.push({ event, pending: pending() }));
  const event = { documentId: target.toString(), previousDocumentId: target.toString(), uriKey: target.toString() };
  const changed = lifecycle.savedFileChanged(target, "change");
  expect([...seen]).toEqual([{ event, pending: true }]);
  await changed;
  expect(seen).toEqual([{ event, pending: true }, { event, pending: false }]);
  expect(discarded).not.toHaveBeenCalled();
  const deleted = lifecycle.savedFileChanged(target, "delete");
  expect(seen.at(-1)).toEqual({ event, pending: true });
  host.dispose();
  await deleted;
  expect(seen).toHaveLength(3);
  expect(pending()).toBe(false);
});

it.each([false, true])("#2393 native saved-graph F2 expands only the shorthand backing (Layer=%s)", async layer => {
  const rootPath = "/workspace/shorthand-root.nui";
  const dependencyPath = "/workspace/shorthand-lib.nui";
  const dependency = "nui 1\nexport module Other() {\n}\n";
  const lines = [
    "nui 1", 'import "./shorthand-lib.nui" as lib', "instance Foreign = lib::Other()",
    "module Local() {",
    layer ? "  layer Ink" : "  line Ink = segment(start: (0,0), end: (20,0))",
    ...(layer ? ["  line Stitch in Ink = segment(start: (0,5), end: (20,5))"] : []),
    layer ? "  export { layer Ink }" : "  export { Ink }", "}",
    "namespace Result {", "  instance Use = Local()", "}",
    ...(layer
      ? ["group Selected = Result::*", "layout L {", "  place Selected(at: (0,0))", "}", "svg S(layout: L, layers: [Result::Use.Ink])"]
      : ["const Length: number = Result::Use.Ink#length"])
  ];
  const source = lines.join("\n");
  const exportLine = lines.findIndex(line => line.startsWith("  export"));
  const column = lines[exportLine]!.lastIndexOf("Ink");
  const position = new vscode.Position(exportLine, column + 1);
  const root = documentFor(rootPath, source);
  mocks.files.set(rootPath, encoder.encode(source));
  mocks.files.set(dependencyPath, encoder.encode(dependency));
  mocks.textDocuments = [root];
  mocks.findFiles.mockResolvedValue([rootPath, dependencyPath].map(file => vscode.Uri.file(file)));
  const host = createVscodeModuleMultiDocumentHost(undefined, true);
  host.start();
  try {
    await vi.waitFor(() => expect(latestCurrentGraphFor(root.uri.toString())?.nodes).toHaveLength(2));
    const prepared = await host.prepareRename(root, position);
    expect(prepared).toMatchObject({ handled: true, value: {
      placeholder: "Ink", range: { start: { line: exportLine, character: column },
        end: { line: exportLine, character: column + 3 } }
    } });
    const result = await host.provideRenameEdits(root, position, "Moved");
    assert.isTrue(result.handled);
    const edits = editsFor(result.value);
    const actual = edits.map(edit => [
      edit.uri.fsPath, edit.range.start.line, edit.range.start.character, edit.range.end.character, edit.newText
    ]).sort((a, b) => Number(a[1]) - Number(b[1]));
    const editedRows = layer ? [4, 5, exportLine] : [4, exportLine];
    expect(actual).toEqual(editedRows.map(line => {
      const from = lines[line]!.indexOf("Ink");
      return [rootPath, line, from, from + 3, line === exportLine ? (layer ? "Ink: layer Moved" : "Ink: Moved") : "Moved"];
    }));
    const changedDependency = documentFor(dependencyPath, dependency.replace("Other", "DirtyOther"), { dirty: true, version: 2 });
    mocks.textDocuments = [root, changedDependency];
    mocks.changeListeners[0]?.({ document: changedDependency });
    await vi.waitFor(async () => {
      expect(await host.provideRenameEdits(root, position, "Moved")).toMatchObject({ handled: true, value: undefined });
    });
  } finally {
    host.dispose();
  }
});

it("#2398 applies the native public rename to both importers and refreshes the saved owner", async () => {
  const owner = "/workspace/direct-piece.nui";
  const a = "/workspace/direct-a.nui";
  const b = "/workspace/direct-b.nui";
  const ownerText = [
    "nui 1", "export module Piece() {", "  const Base: number = 11",
    "  export {", "    const Cap: number = 7,", "    const Outline: number = Base + 9",
    "  }", "  point Private = coordinate(x: Outline, y: 0)", "}"
  ].join("\n");
  const callerText = [
    "nui 1", 'import "./direct-piece.nui" as p', "instance A = p::Piece()",
    "point Result = coordinate(x: A.Outline, y: 0)"
  ].join("\n");
  const texts = new Map([[owner, ownerText], [a, callerText], [b, callerText]]);
  const docs = new Map([...texts].map(([path, source]) => {
    const document = documentFor(path, source);
    document.getText = () => texts.get(path)!;
    mocks.files.set(path, encoder.encode(source));
    return [path, document];
  }));
  const caller = docs.get(a)!;
  const target = docs.get(owner)!;
  mocks.textDocuments = [...docs.values()];
  mocks.findFiles.mockResolvedValue([...docs.values()].map(document => document.uri));
  const host = createVscodeModuleMultiDocumentHost(undefined, true);
  host.start();
  try {
    const location = callerText.indexOf("A.Outline") + 2;
    const position = normalizedPositionAt(callerText, location + 1);
    await vi.waitFor(async () => {
      for (const path of [a, b]) expect((await host.languageSemanticSnapshotFor(docs.get(path)!))?.compiled)
        .toBeDefined();
    });
    const ownerIdentity = (
      compiled: NonNullable<Awaited<ReturnType<typeof host.languageSemanticSnapshotFor>>>["compiled"],
      expectedOwnerSource: string, publicName: string
    ) => {
      const context = compiled.moduleRuntimeContext;
      const ownerId = canonicalVscodeDocumentId(target.uri);
      const owner = context?.documentFor(ownerId);
      if (!context?.valid || !owner || owner.source.kind !== "dependency-saved") {
        throw new Error("Expected a current saved native owner");
      }
      expect(owner.source.normalizedSource).toBe(expectedOwnerSource);
      const backing = owner.statementIdByStatementIndex.get(owner.statements.findIndex(
        statement => statement.kind === "typedDeclaration" && statement.name === "Outline"
      ));
      const table = owner.statementIdByStatementIndex.get(owner.statements.findIndex(
        statement => statement.kind === "moduleExportBlock"
      ));
      const slot = owner.moduleSemanticAnalysis.definitions[0]?.sourceExportEntries?.find(entry => entry.name === publicName);
      const reference = projectMultiDocumentModuleSemanticDocumentView({
        source: context.graph.rootSource, compiled
      }).occurrences.find(row => row.kind === "reference" &&
        row.range.from === location && row.range.to === location + publicName.length);
      expect(backing).toBeDefined();
      expect(table).toBeDefined();
      expect(slot?.targetStatementId).toBe(backing);
      expect(reference?.identity.documentId).toBe(ownerId);
      return { backing, table, publicIdentity: reference?.identity };
    };
    const identitiesBefore = new Map();
    for (const path of [a, b]) {
      const compiled = (await host.languageSemanticSnapshotFor(docs.get(path)!))?.compiled;
      if (!compiled) throw new Error("Expected the initial native saved importer graph");
      identitiesBefore.set(path, ownerIdentity(compiled, ownerText, "Outline"));
    }
    expect(identitiesBefore.get(a)).toEqual(identitiesBefore.get(b));
    const provider = createNuiRenameProvider(vi.fn(() =>
      createLanguageAnalysisSession(callerText, { stagedRootScalarReferenceRoles: true })));
    expect(await provider.prepareRename!(asTextDocument(caller), position, undefined as never))
      .toMatchObject({ placeholder: "Outline" });
    const rename = await provider.provideRenameEdits!(asTextDocument(caller), position, "Width", undefined as never);
    const replacements = (rename as unknown as { replacements: {
      uri: TestUri; range: vscode.Range; newText: string;
    }[] })?.replacements;
    expect([...new Set(replacements?.map(edit => edit.uri.fsPath))].sort()).toEqual([a, b, owner].sort());
    const targets = new Map([...texts].map(([path, text]) => [
      path, replacements.filter(edit => edit.uri.fsPath === path)
        .sort((left, right) => normalizedOffsetAt(text, right.range.start) - normalizedOffsetAt(text, left.range.start))
        .reduce((source, edit) => source.slice(0, normalizedOffsetAt(text, edit.range.start)) +
          edit.newText + source.slice(normalizedOffsetAt(text, edit.range.end)), text)
    ]));
    expect(targets.get(owner)).toBe(ownerText
      .replace("  export {", "  const Outline: number = Base + 9\n  export {")
      .replace("    const Outline: number = Base + 9", "    Width: Outline"));
    for (const path of [a, b]) expect(targets.get(path)).toBe(callerText.replace("A.Outline", "A.Width"));
    for (const [path, next] of targets) {
      const document = docs.get(path)!;
      texts.set(path, next);
      document.version += 1;
      document.isDirty = true;
      mocks.changeListeners.forEach(listener => listener({ document }));
    }
    for (const [path, next] of targets) {
      const document = docs.get(path)!;
      mocks.files.set(path, encoder.encode(next));
      document.isDirty = false;
      mocks.saveListeners.forEach(listener => listener(document));
    }
    const definition = createNuiDefinitionProvider(vi.fn(() =>
      createLanguageAnalysisSession(callerText, { stagedRootScalarReferenceRoles: true })));
    await vi.waitFor(async () => {
      for (const path of [a, b]) {
        const document = docs.get(path)!;
        const compiled = (await host.languageSemanticSnapshotFor(document))?.compiled;
        if (!compiled?.document) throw new Error("Expected recompiled saved importer");
        expect(compiled.diagnostics).toEqual([]);
        expect(ownerIdentity(compiled, targets.get(owner)!, "Width")).toEqual(identitiesBefore.get(path));
        const point = compiled.document.elements.find(element => element.name === "Result");
        expect(point).toBeDefined();
        const evaluated = evaluateElements(compiled.document.elements, buildEvaluationOptions({
          compiledDocument: compiled as Parameters<typeof buildEvaluationOptions>[0]["compiledDocument"],
          evaluationLimitIndex: compiled.document.evaluationLimitIndex
        }));
        expect(evaluated.errors).toEqual([]);
        expect(evaluated.computedGeometry.get(point!.id)).toMatchObject({ kind: "point", x: 20, y: 0 });
        const linked = await definition.provideDefinition!(asTextDocument(document),
          normalizedPositionAt(targets.get(path)!, location + 1), undefined as never);
        expect(Array.isArray(linked)).toBe(true);
        const links = linked as readonly vscode.LocationLink[];
        expect(links.map(link => [
          link.targetUri.toString(), link.targetSelectionRange?.start.line,
          link.targetSelectionRange?.start.character, link.targetSelectionRange?.end.character
        ])).toEqual([[target.uri.toString(), 6, 4, 9]]);
      }
    });
  } finally {
    host.dispose();
  }
});

it("#2131 native Definition and References use the direct import file identity", async () => {
  const rootPath = "/workspace/2131/main.nui";
  const libraryPath = "/workspace/2131/lib/face_parts.nui";
  const bPath = "/workspace/2131/sub/secondary.nui";
  const indirectPath = "/workspace/2131/d.nui";
  const otherPath = "/workspace/2131/sub/other.nui";
  const otherLibraryPath = "/workspace/2131/sub/face_parts.nui";
  const library = ["nui 1", "export module NormalEye(dx: number) {", "  point Tip = coordinate(x: dx, y: 0)", "  export { Tip: Tip }", "}"].join("\n");
  const rootText = [
    "nui 1", 'import "./lib/face_parts.nui" as faceParts', "",
    "instance Top = faceParts::NormalEye(dx: 3)", "namespace Panel {",
    "  instance Inside = faceParts::NormalEye(dx: 7)", "  instance Split = faceParts::NormalEye(", "    dx: 11,", "  )", "}", "export module Facade() {", "}"
  ].join("\n");
  const secondary = 'nui 1\nimport "../lib/face_parts.nui" as alternate';
  const indirect = 'nui 1\nimport "./main.nui" as intermediary\ninstance Consumer = intermediary::Facade()';
  const other = 'nui 1\nimport "./face_parts.nui" as alternate';
  const rootDocument = documentFor(rootPath, rootText);
  for (const [path, source] of [[rootPath, rootText], [libraryPath, library], [bPath, secondary], [indirectPath, indirect], [otherPath, other], [otherLibraryPath, library]]) {
    mocks.files.set(path!, encoder.encode(source));
  }
  mocks.textDocuments = [rootDocument];
  mocks.findFiles.mockResolvedValue([rootPath, libraryPath, bPath, indirectPath, otherPath, otherLibraryPath].map(path => vscode.Uri.file(path)));
  const host = createVscodeModuleMultiDocumentHost(undefined, true);
  host.start();
  try {
    await vi.waitFor(() => expect(host.diagnosticsStateFor(rootDocument)).toMatchObject({
      status: "current", owner: "multi-document", snapshot: { diagnostics: [] }
    }));
    const session = (doc: vscode.TextDocument) => createLanguageAnalysisSession(doc.getText(), { stagedRootScalarReferenceRoles: true });
    const definition = createNuiDefinitionProvider(session);
    const refs = createNuiReferenceProvider(session);
    const doc = asTextDocument(rootDocument);
    const aliasDecl = rootText.indexOf("faceParts");
    const quotedPath = rootText.indexOf('"./lib/');
    const uses = [...rootText.matchAll(/faceParts::NormalEye/g)].map(match => match.index);
    const toOffset = (location: vscode.Location) => [location.uri.fsPath, doc.offsetAt(location.range.start), doc.offsetAt(location.range.end)];
    const base = {
      definition: {
        path: await definition.provideDefinition(doc, rootDocument.positionAt(quotedPath + 3), undefined as never),
        alias: await definition.provideDefinition(doc, rootDocument.positionAt(aliasDecl + 2), undefined as never)
      },
      pathReferences: await refs.provideReferences(doc, rootDocument.positionAt(quotedPath + 3), { includeDeclaration: true }, undefined as never),
      aliasReferences: (await refs.provideReferences(doc, rootDocument.positionAt(aliasDecl + 2), { includeDeclaration: true }, undefined as never))?.map(toOffset)
    };
    const anchor = new vscode.Range(new vscode.Position(0, 0), new vscode.Position(0, 0));
    for (const result of [base.definition.path, base.definition.alias]) {
      expect(result).toMatchObject([{ targetUri: { fsPath: libraryPath }, targetSelectionRange: anchor }]);
    }
    for (const [start, size] of [[quotedPath, 22], [aliasDecl, "faceParts".length]] as const) {
      for (const delta of [0, 2, size]) {
        const result = await definition.provideDefinition(doc, rootDocument.positionAt(start + delta), undefined as never);
        expect(result).toMatchObject([{
          originSelectionRange: new vscode.Range(rootDocument.positionAt(start), rootDocument.positionAt(start + size)),
          targetUri: { fsPath: libraryPath }, targetSelectionRange: anchor
        }]);
      }
    }
    for (const offset of [rootText.indexOf("import") + 2, rootText.indexOf(" as ") + 2, rootText.indexOf(" as ") + 3]) {
      expect(await definition.provideDefinition(doc, rootDocument.positionAt(offset), undefined as never)).toBeUndefined();
    }
    const expectedPaths = [
      [rootPath, 1, 7, 1, 29],
      [bPath, 1, 7, 1, 30]
    ];
    const fileRanges = (locations: vscode.Location[] | null | undefined) => locations?.map(location =>
      [location.uri.fsPath, location.range.start.line, location.range.start.character, location.range.end.line, location.range.end.character]);
    expect(fileRanges(base.pathReferences)).toEqual(expectedPaths);
    const noDeclaration = await refs.provideReferences(doc, rootDocument.positionAt(quotedPath + 3), { includeDeclaration: false }, undefined as never);
    expect(fileRanges(noDeclaration)).toEqual(expectedPaths);
    expect(base.aliasReferences).toEqual([aliasDecl, ...uses].map(offset => [rootPath, offset, offset + "faceParts".length]));
    for (const offset of uses) {
      for (const delta of [0, 2, "faceParts".length]) {
        const result = await definition.provideDefinition(doc, rootDocument.positionAt(offset + delta), undefined as never) as vscode.DefinitionLink[];
        const link = result?.[0];
        expect(link?.targetUri.fsPath).toBe(rootPath);
        expect(doc.offsetAt(requiredTargetSelection(link!).start)).toBe(aliasDecl);
      }
      const result = await definition.provideDefinition(doc, rootDocument.positionAt(offset + "faceParts::No".length), undefined as never) as vscode.DefinitionLink[];
      expect(result?.[0]?.targetUri.fsPath).toBe(libraryPath);
    }
    expect(mocks.findFiles).toHaveBeenCalledTimes(2);
    const pathPosition = rootDocument.positionAt(quotedPath + 3);
    const pathResults = async () => fileRanges(await refs.provideReferences(doc, pathPosition, { includeDeclaration: false }, undefined as never));
    let currentB = secondary.replace("nui 1\n", "nui 1\n// shifted\n");
    const shifted = documentFor(bPath, () => currentB, { version: 2, dirty: true });
    mocks.textDocuments = [rootDocument, shifted];
    for (const listener of mocks.openListeners) listener(shifted);
    await vi.waitFor(() => expect(host.diagnosticsStateFor(shifted)).toMatchObject({ status: "current" }));
    expect(await pathResults()).toEqual([expectedPaths[0], [bPath, 2, 7, 2, 30]]);
    currentB = "nui 1\n// import removed in the editor";
    shifted.version++;
    for (const listener of mocks.changeListeners) listener({ document: shifted });
    await vi.waitFor(() => expect(host.diagnosticsStateFor(shifted)).toMatchObject({ status: "current" }));
    expect(await pathResults()).toEqual([expectedPaths[0]]);

    let cancelled = false;
    const token: vscode.CancellationToken = {
      get isCancellationRequested() { return cancelled; },
      onCancellationRequested: () => disposable()
    };
    const interruptSearch = async (interrupt: () => void) => {
      let release!: (uris: TestUri[]) => void;
      const gate = new Promise<TestUri[]>(resolve => { release = resolve; });
      let started = false;
      mocks.findFiles.mockImplementationOnce(() => {
        started = true;
        return gate;
      });
      const pending = refs.provideReferences(doc, pathPosition, { includeDeclaration: false }, token);
      try {
        await vi.waitFor(() => expect(started).toBe(true));
        interrupt();
        release([rootDocument.uri, shifted.uri]);
        expect(await pending).toEqual([]);
      } finally {
        release([]);
        await pending;
      }
    };
    await interruptSearch(() => { cancelled = true; });
    cancelled = false;
    expect(await pathResults()).toEqual([expectedPaths[0]]);
    await interruptSearch(() => {
      currentB = secondary;
      shifted.version++;
      for (const listener of mocks.changeListeners) listener({ document: shifted });
    });
    await vi.waitFor(() => expect(host.diagnosticsStateFor(shifted)).toMatchObject({ status: "current" }));
    expect(await pathResults()).toEqual(expectedPaths);
  } finally {
    host.dispose();
  }
});

it("#2468 D3 registers the command against published caller roots and rechecks real saved bytes", async () => {
  const folder = mkdtempSync(join(realpathSync(tmpdir()), "nui-2468-d3-"));
  const library = "nui 1\nexport module Mark(tag: number, stop: number) {\n  for i in range(min: 0, max: stop, step: 1) {\n    const selected: number = i + tag * 10 + 12\n    point P = coordinate(x: selected, y: tag)\n  }\n}";
  const extra = "nui 1\nexport module Extra() {\n  point Origin = coordinate(x: 0, y: 0)\n}";
  for (const [name, contents] of [["parts",library],["a-only",extra],["b-only",extra]]) {
    const path = join(folder, name + ".nui");
    writeFileSync(path, contents!);
    mocks.files.set(path, encoder.encode(contents!));
  }
  let partsText = library;
  const parts = documentFor(join(folder, "parts.nui"), () => partsText);
  const a = documentFor(join(folder,"a.nui"),[
    "nui 1",'import "./parts.nui" as lib','import "./a-only.nui" as extra',
    "instance First = lib::Mark(tag: 0, stop: 11)","instance Second = lib::Mark(tag: 1, stop: 11)"
  ].join("\n"));
  const b = documentFor(join(folder,"b.nui"),[
    "nui 1",'import "./parts.nui" as lib','import "./b-only.nui" as extra',
    "instance Third = lib::Mark(tag: 2, stop: 1)"
  ].join("\n"));
  const unrelated = documentFor(join(folder,"unrelated.nui"),"nui 1\nconst Other: number = 12");
  const pretendRoot = documentFor(join(folder,"never-published.nui"),a.getText());
  mocks.textDocuments = [parts, a, b, unrelated];
  const host = createVscodeModuleMultiDocumentHost();
  host.start();
  const filesystem = vi.spyOn(realpathSync, "native");
  try {
    await vi.waitFor(() => {
      for (const root of [a, b]) {
        const diagnostic = host.diagnosticsStateFor(asTextDocument(root));
        expect(diagnostic).toMatchObject({status:"current",owner:"multi-document"});
        if (diagnostic.status !== "current" || diagnostic.owner !== "multi-document") throw new Error("missing published graph");
        expect(diagnostic.snapshot.graph.diagnostics).toEqual([]);
        expect(host.captureGraphScalarEvaluation(asTextDocument(root))).not.toBeNull();
      }
    });
    mocks.textDocuments.push(pretendRoot);
    filesystem.mockClear();
    const read = vi.spyOn(vscode.workspace.fs,"readFile");
    read.mockClear();
    const candidates = host.publishedScalarInspectionRootsForDependency(asTextDocument(parts));
    expect(candidates?.map(candidate=>candidate.document)).toEqual([a,b]);
    expect(candidates?.every(candidate=>candidate.artifact.source.kind==="dependency-saved" && candidate.isCurrent())).toBe(true);
    const {queryDslSavedModuleRangeConstInstances} = await import("@nuinuicad/nui-language");
    const [aRoot,bRoot] = candidates!;
    const wanted = {line:3,character:12};
    const forA = queryDslSavedModuleRangeConstInstances(aRoot!.compiled,aRoot!.artifact,wanted);
    const forB = queryDslSavedModuleRangeConstInstances(bRoot!.compiled,bRoot!.artifact,wanted);
    expect(forA?.map(site=>site.expression)).toEqual(["i + tag * 10 + 12","i + tag * 10 + 12"]);
    expect(forB?.map(site=>site.expression)).toEqual(["i + tag * 10 + 12"]);
    expect(forA?.every(site=>!forB?.some(other=>other.moduleInstanceId===site.moduleInstanceId))).toBe(true);
    expect(queryDslSavedModuleRangeConstInstances(aRoot!.compiled,{...aRoot!.artifact},wanted)).toBeNull();
    expect(filesystem).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    const selected = host.captureGraphScalarEvaluation(candidates![0]!.document);
    expect(selected?.snapshot).toBe(candidates![0]!.snapshot);
    rmSync(join(folder,"b-only.nui"));
    expect(await selected?.verifySaved(()=>true)).toBe(true);
    expect(await host.captureGraphScalarEvaluation(asTextDocument(b))?.verifySaved(()=>true)).toBe(false);
    writeFileSync(join(folder, "b-only.nui"), extra);
    filesystem.mockClear();
    read.mockClear();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    const aOnly = join(folder, "a-only.nui");
    const bOnly = join(folder, "b-only.nui");
    const reads = vi.spyOn(host as unknown as { openScalarInspectionFile: typeof promiseFs.open }, "openScalarInspectionFile");
    const authority = vi.fn((document: vscode.TextDocument) => {
      const graphAuthority = host.captureGraphScalarEvaluation(document);
      return graphAuthority ? { host, rootGeneration: graphAuthority.snapshot.rootGeneration,
        session: graphAuthority.session, graphAuthority } : null;
    });
    let invalidateAfterEvaluation = false;
    const request = vi.fn(async (wire: Parameters<typeof rust.evaluateInput>[0]) => {
      const result = await rust.evaluateInput(wire);
      if (invalidateAfterEvaluation) writeFileSync(aOnly, extra.replace("x: 0", "x: 5"));
      return result;
    });
    const get = vi.fn(() => ({ request, dispose: vi.fn() }));
    type Item = vscode.QuickPickItem & { copy?: string };
    const disposables = () => ({ dispose: vi.fn() });
    const pickers: Array<ReturnType<typeof pickerFor>> = [];
    function pickerFor() {
      let accept: () => unknown;
      let hide: () => unknown;
      let items: readonly Item[] = [];
      let value = "";
      const valueListeners = new Set<(value: string) => unknown>();
      const publications: Array<readonly Item[]> = [];
      const picker = {
        get value() { return value; },
        set value(next: string) {
          if (next === value) return;
          value = next;
          for (const listener of valueListeners) listener(next);
        },
        onDidChangeValue(listener: (value: string) => unknown) {
          valueListeners.add(listener);
          return { dispose: () => { valueListeners.delete(listener); } };
        },
        get items() { return items; },
        set items(next: readonly Item[]) { items = next; publications.push(next); },
        publications,
        selectedItems: [] as readonly Item[],
        onDidAccept: (listener: () => unknown) => { accept = listener; return disposables(); },
        onDidHide: (listener: () => unknown) => { hide = listener; return disposables(); },
        show: vi.fn(),
        hide: vi.fn(),
        dispose: vi.fn(),
        esc: () => hide(),
        async choose(index: number) {
          picker.selectedItems = [picker.items[index]!];
          await accept();
        }
      };
      return picker;
    }
    mocks.createQuickPick.mockImplementation(() => {
      const picker = pickerFor();
      pickers.push(picker);
      return picker;
    });
    mocks.registerCommand.mockReturnValue(disposables());
    const editor = { document: parts, selection: { active: wanted } } as unknown as vscode.TextEditor;
    const feature = registerVscodeShowEvaluationResultFeature({
      activeSourceEditor: () => editor, authorityFor: authority,
      publishedRootsForDependency: document => host.publishedScalarInspectionRootsForDependency(document),
      language: () => "en", rustProcessOwner: { get } as never
    });
    try {
      expect(mocks.registerCommand.mock.lastCall?.[0]).toBe(VSCODE_SHOW_EVALUATION_RESULT);
      const run = mocks.registerCommand.mock.lastCall?.[1] as () => Promise<void>;
      const open = () => {
        const completion = run();
        const picker = pickers.at(-1)!;
        expect(picker.items.map(item => item.label)).toEqual(["a.nui", "b.nui"]);
        return { completion, picker };
      };
      const cancelled = open();
      expect(authority).not.toHaveBeenCalled();
      expect(reads).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
      cancelled.picker.esc();
      await cancelled.completion;
      expect(authority).not.toHaveBeenCalled();
      expect(reads).not.toHaveBeenCalled();
      expect(request).not.toHaveBeenCalled();
      expect(read).not.toHaveBeenCalled();
      expect(filesystem).not.toHaveBeenCalled();
      expect(mocks.clipboard).not.toHaveBeenCalled();

      // A stale saved dependency of B must neither be read nor veto A.
      writeFileSync(bOnly, extra.replace("x: 0", "x: 7"));
      const chosen = open();
      await chosen.picker.choose(0);
      await chosen.completion;
      const firstPage = [
        "12","13","14","15","16","17","18","19","20","21","22","23",
        "22","23","24","25","26","27","28","29"
      ];
      expect(chosen.picker.items.map(item => item.label)).toEqual([...firstPage, "More…"]);
      expect(authority.mock.calls).toEqual([[a]]);
      expect(request).toHaveBeenCalledOnce();
      const partsPath = join(folder, "parts.nui");
      expect(reads.mock.calls.map(([path]) => path).sort()).toEqual([partsPath, aOnly, partsPath, aOnly].sort());
      expect(bRoot!.isCurrent()).toBe(true);
      expect(mocks.clipboard).not.toHaveBeenCalled();
      await chosen.picker.choose(20);
      expect(chosen.picker.items.map(item => item.label)).toEqual([...firstPage, "30", "31", "32", "33"]);
      expect(mocks.clipboard).not.toHaveBeenCalled();
      expect(request).toHaveBeenCalledOnce();
      await chosen.picker.choose(22);
      expect(mocks.clipboard).toHaveBeenCalledExactlyOnceWith("32");
      expect(request).toHaveBeenCalledOnce();
      mocks.clipboard.mockClear();

      // The exact same Source caret binds to B only when B is explicitly selected.
      writeFileSync(bOnly, extra);
      reads.mockClear();
      const chosenB = open();
      await chosenB.picker.choose(1);
      await chosenB.completion;
      expect(chosenB.picker.items.map(item => [item.label, item.copy])).toEqual([["32", "32"], ["33", "33"]]);
      expect(authority.mock.calls).toEqual([[a], [b]]);
      expect(request).toHaveBeenCalledTimes(2);
      expect(reads.mock.calls.map(([path]) => path).sort()).toEqual([partsPath, bOnly, partsPath, bOnly].sort());
      expect(mocks.clipboard).not.toHaveBeenCalled();
      chosenB.picker.esc();
      reads.mockClear();
      authority.mockClear();
      request.mockClear();

      const beforeCopy = open();
      await beforeCopy.picker.choose(0);
      await beforeCopy.completion;
      expect(beforeCopy.picker.items[0]?.copy).toBe("12");
      writeFileSync(aOnly, extra.replace("x: 0", "x: 4"));
      expect(aRoot!.isCurrent()).toBe(true);
      await beforeCopy.picker.choose(0);
      expect(beforeCopy.picker.hide).toHaveBeenCalledOnce();
      expect(mocks.clipboard).not.toHaveBeenCalled();
      expect(request).toHaveBeenCalledOnce();
      writeFileSync(aOnly, extra);

      const beforeMore = open();
      await beforeMore.picker.choose(0);
      await beforeMore.completion;
      const publicationsBeforeMore = beforeMore.picker.publications.length;
      writeFileSync(aOnly, extra.replace("x: 0", "x: 3"));
      await beforeMore.picker.choose(20);
      expect(beforeMore.picker.hide).toHaveBeenCalledOnce();
      expect(beforeMore.picker.publications).toHaveLength(publicationsBeforeMore);
      expect(mocks.clipboard).not.toHaveBeenCalled();
      expect(request).toHaveBeenCalledTimes(2);
      writeFileSync(aOnly, extra);

      invalidateAfterEvaluation = true;
      const beforePublish = open();
      await beforePublish.picker.choose(0);
      await beforePublish.completion;
      expect(readFileSync(aOnly, "utf8")).toContain("x: 5");
      expect(aRoot!.isCurrent()).toBe(true);
      expect(beforePublish.picker.items.map(item => item.label)).toEqual(["Close"]);
      expect(beforePublish.picker.publications.flat().some(item => item.copy !== undefined)).toBe(false);
      await beforePublish.picker.choose(0);
      expect(mocks.clipboard).not.toHaveBeenCalled();
      const overlappingChoice = open();
      mocks.textDocuments = mocks.textDocuments.filter(document => document !== b);
      for (const close of mocks.closeListeners) close(b);
      expect(bRoot!.isCurrent()).toBe(false);
      await overlappingChoice.picker.choose(1);
      await overlappingChoice.completion;
      expect(authority.mock.calls).toEqual([[a], [a], [a]]);
      expect(request).toHaveBeenCalledTimes(3);
      expect(mocks.clipboard).not.toHaveBeenCalled();
      expect(reads.mock.calls.some(([path]) => path === bOnly)).toBe(false);

      writeFileSync(aOnly, extra);
      const beforeEdit = run();
      const editedPicker = pickers.at(-1)!;
      expect(editedPicker.items.map(item => item.label)).toEqual(["a.nui"]);
      partsText = library.replace("tag * 10", "tag * 11");
      parts.version++;
      parts.isDirty = true;
      for (const change of mocks.changeListeners) change({ document: parts });
      await editedPicker.choose(0);
      await beforeEdit;
      expect(editedPicker.hide).toHaveBeenCalledOnce();
      expect(authority.mock.calls).toEqual([[a], [a], [a]]);
      expect(request).toHaveBeenCalledTimes(3);
      expect(mocks.clipboard).not.toHaveBeenCalled();
    } finally {
      feature.dispose();
      rust.dispose();
      reads.mockRestore();
    }
    expect(candidates?.every(candidate=>!candidate.isCurrent())).toBe(true);
    expect(host.publishedScalarInspectionRootsForDependency(asTextDocument(parts))).toBeNull();
  } finally {
    filesystem.mockRestore();
    host.dispose();
    rmSync(folder,{recursive:true,force:true});
  }
});

it.each([
  "edit", "edit-no-import", "guide-later", "reader-earlier", "two-readers",
  "zero-readers", "many-readers", "many-readers-no-import", "many-readers-stale",
  "extra-non-offset-reader", "extra-nested-reader", "qualified-reader", "conditional-instance",
  "no-instance", "saved-changed", "direct-export", "unsupported-reader", "foreign-guide", "intersection"
] as const)(
  "#2736 registered Module point conversion: %s", async mode => {
    const positive = ["edit", "edit-no-import", "guide-later", "reader-earlier", "two-readers",
      "zero-readers", "many-readers", "many-readers-no-import",
      "extra-non-offset-reader", "extra-nested-reader", "qualified-reader", "unsupported-reader", "foreign-guide"].some(value => value === mode);
    const many = mode.startsWith("many-readers") || [
      "extra-non-offset-reader", "extra-nested-reader", "qualified-reader", "conditional-instance"
    ].some(value => value === mode);
    const saved = mode !== "edit-no-import" && mode !== "many-readers-no-import" && mode !== "zero-readers";
    const stale = mode === "saved-changed" || mode === "many-readers-stale";
    const instances = Array.from({ length: mode === "no-instance" ? 0 : mode === "zero-readers" ? 1 : many ? 3 : 2 },
      (_, index) => ({ box: `Box${index + 1}`, name: `Occurrence${index + 1}`, x: 100 * index, y: 10 * index }));
    const readers = Array.from({ length: mode === "zero-readers" ? 0 : many ? 7 : mode === "two-readers" ? 2 : 1 },
      (_, index) => ({ name: index === 0 ? "Read" : `Read${index + 1}`, dx: index === 0 ? 2 : -index, dy: index === 0 ? 3 : -2 * index }));
    const readerLine = ({ name, dx, dy }: typeof readers[number]) =>
      `  point ${name} = offset(from: Mid, dx: ${dx}, dy: ${dy})`;
    const outputs = readers.length ? readers.map(({ name }, index) => ({ reader: name, name: `Output${index + 1}` })) :
      [{ reader: "base", name: "Output1" }];
    const dependencyPath = "/workspace/point-conversion-library.nui";
    const library = [
      "nui 1", "export module Marker(base: point) {",
      "  line Edge = segment(start: base, end: (220, 20))", "  export { Edge }", "}"
    ].join("\n");
    const target = mode === "foreign-guide" ? "Inlet.Edge#start" : "Guide#start";
    const initializer = mode === "intersection"
      ? "intersection(line1: Guide, line2: Cross)"
      : `onLine(from: ${target}, distance: 3.3(step: 0.1))`;
    const guide = "  line Guide = segment(start: base, end: Far)";
    const source = [
      "nui 1", ...(!saved ? [] : ['import "./point-conversion-library.nui" as lib']),
      "module Pattern(base: point) {",
      "  point Far = offset(from: base, dx: 20, dy: 0)",
      ...(mode === "guide-later" ? [] : [guide]),
      ...(mode === "reader-earlier" ? readers.map(readerLine) : []),
      ...(mode === "intersection" ? ["  line Cross = segment(start: (50, -100), end: (50, 100))"] : []),
      ...(mode === "foreign-guide" ? ["  instance Inlet = lib::Marker(base: base)"] : []),
      `  point Mid = ${initializer}`,
      ...(mode === "guide-later" ? [guide] : []),
      ...(mode === "reader-earlier" || mode === "unsupported-reader" ? [] : readers.map(readerLine)),
      ...outputs.map(({ reader, name }) =>
        `  line ${name} = segment(start: ${mode === "unsupported-reader" ? "Mid" : reader}, end: Far)`),
      ...(mode === "extra-non-offset-reader" ? ["  line Unhandled = segment(start: Mid, end: Far)"] : []),
      ...(mode === "qualified-reader" ? ["  point Qualified = offset(from: ::Mid, dx: 1, dy: 1)"] : []),
      ...(mode === "extra-nested-reader" ? ["  namespace Other {", "    point Nested = offset(from: Mid, dx: 1, dy: 1)", "  }"] : []),
      `  export { ${outputs.map(row => row.name).join(", ")}, ${mode === "direct-export" ? "Mid," : ""} }`, "}",
      ...(!saved ? [] : ["instance Separate = lib::Marker(base: (200, 20))"]),
      ...instances.flatMap(({ box, name, x, y }, index) => {
        const declaration = `  instance ${name} = Pattern(base: (${x}, ${y}))`;
        return [`namespace ${box} {`, ...(mode === "conditional-instance" && index === 2 ?
          ["  if (true) {", `  ${declaration}`, "  }"] : [declaration]), "}"];
      }),
      ...(instances.length ? [
        ...instances.map(({box}) => `group ${box}Set=${box}::*`),
        "layout Sheet {", ...instances.map(({ box }, index) => `  place ${box}Set(at: (0, ${20 * index}))`), "}"
      ] : ["namespace Empty {", "  point Origin = coordinate(x: 0, y: 0)", "}", "group EmptySet=Empty::*", "layout Sheet {", "  place EmptySet(at: (0, 0))", "}"]),
      "svg Vector(layout: Sheet, layers: [default])",
      "print Paper(layout: Sheet, layers: [default], paper: a4, overlap: 2)"
    ].join("\n");
    let raw = source;
    const doc = documentFor("/workspace/module-point-conversion.nui", () => raw);
    mocks.files.set(dependencyPath, encoder.encode(library));
    mocks.textDocuments = [doc];
    const host = createVscodeModuleMultiDocumentHost(undefined, true);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !binary) throw new Error("missing Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    host.start();
    try {
      const owner = saved ? "multi-document" : "local";
      await vi.waitFor(() => expect(host.diagnosticsStateFor(doc)).toMatchObject({ status: "current", owner }));
      const publication = host.captureReferenceSpellingPublication(doc, source);
      const compiled = publication?.owner === "multi-document" ? publication.compiled : publication?.moduleCompiled;
      const state = host.diagnosticsStateFor(doc);
      if (!compiled || !isLastGoodDslDocument(compiled) || state.status !== "current") throw new Error("missing valid Graph");
      expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const snapshot = state.owner === "multi-document" ? state.snapshot : null;
      const position = doc.positionAt(source.indexOf("Mid ="));
      const selection = { active: position, anchor: position };
      const inverse: (() => void)[] = [];
      const replace = vi.fn((range: vscode.Range, text: string) => {
        const from = doc.offsetAt(range.start), to = doc.offsetAt(range.end), old = raw.slice(from, to);
        raw = raw.slice(0, from) + text + raw.slice(to);
        inverse.push(() => { raw = raw.slice(0, from) + old + raw.slice(from + text.length); });
      });
      const edit = vi.fn(async (commit: (builder: { replace: typeof replace }) => void, options: unknown) => {
        expect(options).toEqual({ undoStopBefore: true, undoStopAfter: true });
        commit({ replace });
        return true;
      });
      const isCurrent = () => {
        const state = host.diagnosticsStateFor(doc);
        return state.status === "current" &&
          (state.owner === "multi-document" ? state.snapshot === snapshot :
            publication?.owner === "local" && publication.moduleCompiledIsCurrent?.() === true);
      };
      const editor = { document: doc, selection, selections: [selection], edit } as unknown as vscode.TextEditor;
      mocks.registerCommand.mockReturnValue({ dispose: vi.fn() });
      const requests: Awaited<ReturnType<typeof rust.evaluateInput>>[] = [];
      const feature = registerVscodeGeometryConstConversionFeature({
        activeSourceEditor: () => editor,
        readAuthority: () => ({
          compiled, sourceRevision: compiled.spans.sourceMap.sourceRevision, isCurrent,
          savedDependenciesAreCurrent: async () => snapshot ? host.isSavedGraphSnapshotCurrent(doc, snapshot) : true
        }),
        transport: async input => {
          const payload = await rust.evaluateInput(input);
          requests.push(payload);
          if (stale && requests.length === 2) {
            mocks.files.set(dependencyPath, encoder.encode(library.replace("220", "221")));
          }
          return payload;
        }
      });
      try {
        const invoke = mocks.registerCommand.mock.calls.find(([id]) => id === geometryConstConversionCommands["to-const"])?.[1];
        expect(invoke).toBeTypeOf("function");
        await invoke!();
        if (positive) {
          expect(edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
          expect(replace).toHaveBeenCalledTimes(1);
          expect(raw).toBe(source.replace("point Mid =", "const Mid: point ="));
          expect(requests.map(payload => payload.computedGeometry.filter(row => row.name === "Mid").length)).toEqual([instances.length, 0]);
          for (const payload of requests) {
            expect(payload.errors).toEqual([]);
            for (const { name, dx, dy } of mode==="unsupported-reader"?[]:readers) {
              expect(payload.computedGeometry.filter(row => row.name === name)).toEqual(instances.map(({ x, y }) =>{
                const length=Math.hypot(220-x,20-y);
                const midX=mode==="foreign-guide"?x+3.3*(220-x)/length:x+3.3;
                const midY=mode==="foreign-guide"?y+3.3*(20-y)/length:y;
                return expect.objectContaining({x:expect.closeTo(midX+dx,9),y:expect.closeTo(midY+dy,9)});
              }));
            }
            if(mode==="extra-non-offset-reader"||mode==="unsupported-reader"){
              const lines=payload.computedGeometry.filter(row=>row.name===(mode==="unsupported-reader"?"Output1":"Unhandled"));
              expect(lines).toEqual(instances.map(({x,y})=>expect.objectContaining({kind:"line",
                start:expect.objectContaining({x:x+3.3,y}),end:expect.objectContaining({x:x+20,y})})));
            }
            if(mode==="extra-nested-reader"||mode==="qualified-reader"){
              const points=payload.computedGeometry.filter(row=>row.name===(mode==="extra-nested-reader"?"Nested":"Qualified"));
              expect(points).toEqual(instances.map(({x,y})=>expect.objectContaining({kind:"point",x:x+4.3,y:y+1})));
            }
          }
          const semantic = verifyGeometryConstConversionSemantics(
            { normalizedSource: source, sourceRevision: compiled.spans.sourceMap.sourceRevision },
            compiled, source.indexOf("Mid ="), "to-const"
          );
          if (semantic.status !== "candidate") throw new Error("missing static Module proof");
          const { change } = semantic;
          const tsResults = [change.before, change.candidate].map(document => evaluateElements(
            document.document.elements, buildEvaluationOptions({ compiledDocument: document, evaluationLimitIndex: undefined })
          ));
          const removed = new Set(change.pairs.map(pair => pair.drawableId));
          expect(removed.size).toBe(instances.length);
          // A const endpoint is materialized at the reader's exact slot,
          // not published as a selectable producer point. Assert that sole
          // identity change using the already-proven converted occurrence.
          const retained=[...tsResults[0]!.computedGeometry].filter(([id])=>!removed.has(id)).map(([id,row])=>{
            if(row.kind!=="line"||!row.startPointId||!removed.has(row.startPointId))return [id,row];
            expect(row.name).toBe(mode==="unsupported-reader"?"Output1":"Unhandled");
            expect(row.start.elementId).toBe(row.startPointId);
            return [id,{...row,startPointId:null,start:{...row.start,elementId:id+":start",name:row.name+".start"}}];
          });
          expect(retained).toEqual([...tsResults[1]!.computedGeometry]);
          const formalPlans = ([change.before, change.candidate] as const).map((compiledDocument, index) =>
            [...compiledDocument.document.svgOutputs, ...compiledDocument.document.printOutputs].map(output =>
              buildOutputPlan({ compiledDocument, output, evaluation: tsResults[index]! })));
          expect(formalPlans[0]).toHaveLength(2);
          expect(formalPlans[1]).toEqual(formalPlans[0]);
          const rustPlans = ([change.before, change.candidate] as const).map((compiledDocument, index) =>
            [...compiledDocument.document.svgOutputs, ...compiledDocument.document.printOutputs].map(output =>
              buildOutputPlan({ compiledDocument, output, evaluation: evaluationPayloadToResult(requests[index]!) })));
          expect(rustPlans).toEqual(formalPlans);
          expect(inverse).toHaveLength(1);
          inverse.pop()!();
        } else {
          expect(edit).not.toHaveBeenCalled();
          expect(requests).toHaveLength(stale||mode==="intersection" ? 2 : 0);
        }
        expect(raw).toBe(source);
      } finally { feature.dispose(); }
    } finally {
      await rust.dispose();
      host.dispose();
    }
  }
);

it.each([
  "clean", "unused", "style", "broken", "malformed", "missing", "style-drift", "late-drift", "broken-indirect",
  "unreadable", "open-style", "caller", "edited-final-drift", "dependency-final-drift", "dependency-discovery-drift", "valid-isolated", "valid-isolated-drift", "open-final-drift", "root-discovery-drift"
])("#2822 preserves exact public alias rename authority: %s", async (variant) => {
  const library = [
    "nui 1",
    "export module Face() {",
    "  point P = coordinate(x: 0, y: 0)",
    "  export { tip: P }",
    "}"
  ].join("\n");
  const facade = 'nui 1\nimport "./lib.nui" as lib\nexport lib::Face';
  const use = (importPath: string, member = "tip") => [
    "nui 1", `import "${importPath}" as imported`, "instance A = imported::Face()",
    `point Q = offset(from: A.${member}, dx: 0, dy: 0)`
  ].join("\n");
  const badStyle = [
    "nui 1", "style Ink {", "  fill: Missing,", "}", "line L[Ink] = segment(start: (0, 0), end: (2, 0))"
  ].join("\n");
  const texts = new Map([["lib.nui", library]]);
  if (variant !== "unused") {
    texts.set("direct.nui", use("./lib.nui"));
    texts.set("facade.nui", facade);
    texts.set("indirect.nui", use("./facade.nui"));
  }
  if (["style", "style-drift", "late-drift", "open-style", "caller", "edited-final-drift",
    "dependency-final-drift", "dependency-discovery-drift"].includes(variant)) texts.set("bad.nui", badStyle);
  if (variant === "valid-isolated" || variant === "valid-isolated-drift") {
    texts.set("bad.nui", "nui 1\npoint Other = coordinate(x: 3, y: 4)");
  }
  if (variant === "broken") texts.set("bad.nui", use("./lib.nui", "unknown"));
  if (variant === "broken-indirect") texts.set("bad.nui", use("./facade.nui", "unknown"));
  if (variant === "malformed") texts.set("bad.nui", 'nui 1\nimport "./lib.nui');
  if (variant === "missing") texts.set("bad.nui", 'nui 1\nimport "./missing.nui" as missing');
  for (const [file, source] of texts) mocks.files.set(`/workspace/${file}`, encoder.encode(source));
  let rootSource = library;
  const root = documentFor("/workspace/lib.nui", () => rootSource);
  const caller = variant === "caller" ? documentFor("/workspace/direct.nui", use("./lib.nui")) : undefined;
  let editorSource = "nui 1\npoint Other = coordinate(x: 3, y: 4)";
  const editorProbe = variant === "open-final-drift"
    ? documentFor("/workspace/editor-probe.nui", () => editorSource) : undefined;
  mocks.textDocuments = [root, ...(caller ? [caller] : []), ...(editorProbe ? [editorProbe] : []),
    ...(variant === "open-style" ? [documentFor("/workspace/bad.nui", badStyle)] : [])];
  const candidates = [...texts.keys(), ...(variant === "unreadable" ? ["bad.nui"] : [])]
      // Even a graph dependency not independently enumerated must stay current.
      .filter(file => !["dependency-final-drift", "dependency-discovery-drift"].includes(variant) || file !== "facade.nui")
    .map(file => vscode.Uri.file(`/workspace/${file}`));
  mocks.findFiles.mockImplementation(async () => {
    if (variant === "root-discovery-drift") rootSource = library + "\n// editor changed";
    return candidates;
  });
  const host = createVscodeModuleMultiDocumentHost(undefined, true);
  const read = vi.mocked(vscode.workspace.fs.readFile);
  const readOriginal = read.getMockImplementation()!;
  let badReads = 0;
  let directReads = 0;
  let facadeReads = 0;
  let readsBeforeLateDrift: number | undefined;
  let directReadsBeforeDrift: number | undefined;
  let directReadsDuringEarlyDependencyDrift: number | undefined;
  read.mockImplementation(async (uri) => {
    if (uri.fsPath === "/workspace/bad.nui") {
      badReads += 1;
      if (variant === "edited-final-drift" && badReads === 3) {
        directReadsBeforeDrift = directReads;
        mocks.files.set("/workspace/direct.nui", encoder.encode(use("./lib.nui", "replacement")));
      }
      if (variant === "dependency-final-drift" && badReads === 3) {
        mocks.files.set("/workspace/facade.nui", encoder.encode(`${facade}
// dependency changed`));
      }
      if (variant === "style-drift" && badReads === 2) return encoder.encode(use("./lib.nui"));
    }
    if (uri.fsPath === "/workspace/facade.nui" && ++facadeReads === 2 && variant === "dependency-discovery-drift") {
      // Change a known graph dependency on the early saved check, not the final seal.
      directReadsDuringEarlyDependencyDrift = directReads;
      mocks.files.set("/workspace/facade.nui", encoder.encode(facade + "\n// dependency changed during discovery"));
    }
    if (uri.fsPath === "/workspace/direct.nui") directReads += 1;
    if (editorProbe && uri.fsPath === "/workspace/direct.nui" && directReads === 4) {
      // Change an unrelated open snapshot during the terminal saved read set.
      editorSource = use("./lib.nui");
    }
    if (uri.fsPath === "/workspace/direct.nui" && directReads === 3 &&
        (variant === "late-drift" || variant === "valid-isolated-drift")) {
      // The first two reads of the unrelated file have completed. A change
      // during the later edit-source validation need not deliver a watcher.
      readsBeforeLateDrift = badReads;
      mocks.files.set("/workspace/bad.nui", encoder.encode(use("./lib.nui")));
    }
    return readOriginal(uri);
  });
  host.start();
  try {
    const requester = caller ?? root;
    await vi.waitFor(() => expect(latestCurrentGraphFor(requester.uri.toString())?.valid).toBe(true));
    if (editorProbe) {
      await vi.waitFor(() => expect(latestCurrentGraphFor(editorProbe.uri.toString())?.valid).toBe(true));
    }
    const provider = createNuiRenameProvider(() => createLanguageAnalysisSession(library, { stagedRootScalarReferenceRoles: true }), () => "ja");
    const position = caller ? new vscode.Position(3, 26) : new vscode.Position(3, 12);
    await expect(provider.prepareRename!(requester, position, undefined as never)).resolves.toMatchObject({ placeholder: "tip" });
    const request = provider.provideRenameEdits!(requester, position, "renamed", undefined as never);
    if (["clean", "unused", "style", "valid-isolated"].includes(variant)) {
      const result = editsFor(await request);
      expect(result.map(({ uri, range, newText }) =>
        [uri.fsPath, range.start.line, range.start.character, range.end.character, newText]).sort()).toEqual([
          ...(variant === "unused" ? [] : [
            ["/workspace/direct.nui", 3, 25, 28, "renamed"],
            ["/workspace/indirect.nui", 3, 25, 28, "renamed"]
          ]),
          ["/workspace/lib.nui", 3, 11, 14, "renamed"]
        ]);
      if (variant === "style") {
        expect(badReads).toBe(4);
        const references=await host.provideReferences(root,position,true);
        expect(references).toMatchObject({handled:true,partial:{files:[{file:"/workspace/bad.nui",reason:"invalid"}],workspaceEnumerationFailed:false}});
        expect(handledValue(references)?.map(value=>[value.uri.fsPath,value.range.start.line,value.range.start.character,value.range.end.character]).sort()).toEqual([
          ["/workspace/direct.nui",3,25,28],["/workspace/indirect.nui",3,25,28],["/workspace/lib.nui",3,11,14]
        ]);
      }
    } else {
      const message = {
        caller: /名前の変更を適用できませんでした/u,
        "edited-final-drift": /direct\.nui.*変更がないこと/u,
        "dependency-discovery-drift": /facade\.nui.*変更がないこと/u,
        "dependency-final-drift": /facade\.nui.*変更がないこと/u,
        "style-drift": /bad\.nui.*変更がないこと/u,
        "late-drift": /bad\.nui.*変更がないこと/u,
        "valid-isolated-drift": /bad\.nui.*変更がないこと/u,
        "root-discovery-drift": /lib\.nui.*変更がないこと/u,
        "open-final-drift": /editor-probe\.nui.*変更がないこと/u,
        missing: /bad\.nui.*missing\.nui/u,
        unreadable: /bad\.nui.*参照を確認できなかった/u,
        broken: /bad\.nui.*unknown/u,
        "broken-indirect": /bad\.nui.*unknown/u
      }[variant] ?? /bad\.nui.*整合性/u;
      if (variant === "late-drift" || variant === "valid-isolated-drift") {
        const result = await Promise.resolve(request).catch((error: unknown) => error);
        expect(readsBeforeLateDrift).toBe(2);
        expect(result).toEqual(expect.objectContaining({ message: expect.stringMatching(message) }));
        expect(badReads).toBe(3);
      } else {
        await expect(request).rejects.toThrow(message);
        if (variant === "style-drift") expect(badReads).toBe(2);
        if (variant === "edited-final-drift") expect(directReadsBeforeDrift).toBeGreaterThanOrEqual(3);
        if (variant === "dependency-discovery-drift") expect(directReadsDuringEarlyDependencyDrift).toBe(1);
        if (variant === "root-discovery-drift") {
          expect(rootSource).not.toBe(library);
          expect(directReads).toBe(0);
        }
        if (editorProbe) expect(editorSource).toContain("A.tip");
      }
    }
    expect(mocks.applyEdit).not.toHaveBeenCalled();
  } finally {
    read.mockImplementation(readOriginal);
    host.dispose();
  }
});


it.each(["complete","broken-first","broken-middle","broken-last","unreadable","dirty-invalid","enumeration","partial-zero","cancel","stale","unreadable-recovered","saved-drift","invalid-drift","open-drift","caller-declaration","escaped-japanese","many","invalid-root","missing-import","untracked-open"] as const)(
  "#2915 public References retains only proved current locations: %s",async variant=>{
    const fileName=(name:string)=>variant==="escaped-japanese"&&name==="lib"?'2915-lib "quoted".nui':`2915-${name}.nui`;
    const path=(name:string)=>`/workspace/${fileName(name)}`;
    const publicName=variant==="escaped-japanese"?"先端":"tip";
    const library=["nui 1","export module Face() {","  point P = coordinate(x: 1, y: 2)",`  export { ${publicName}: P }`,"}"].join("\n");
    const importToken=(name:string)=>JSON.stringify("./"+fileName(name));
    const facade=`nui 1\nimport ${importToken("lib")} as lib\nexport lib::Face`;
    const use=(file:string,member=publicName)=>["nui 1",`import ${importToken(file)} as imported`,"instance A = imported::Face()",`point Q = offset(from: A.${member}, dx: 0, dy: 0)`].join("\n");
    let rootText=variant==="invalid-root"?library.replace("tip: P","tip: Missing"):library;
    const root=documentFor(path("lib"),()=>rootText);
    let openText=use("lib");
    const open=documentFor(path("open"),()=>openText);
    const broken=use("lib","missing");
    const dirty=documentFor(path("bad"),broken,{dirty:true,version:2});
    const files=new Map([["lib",library],["facade",facade],["direct",use("lib")],["indirect",use("facade")],["other",library],["wrong",use("other")]]);
    if(variant==="dirty-invalid")files.set("bad",use("lib"));
    else if(!["complete","enumeration","unreadable","unreadable-recovered","cancel","stale"].includes(variant))files.set("bad",broken);
    if(variant==="invalid-root")files.set("lib",rootText);
    if(variant==="missing-import")files.set("bad",use("missing-library"));
    if(variant==="many")for(let i=1;i<=4;i++)files.set("bad"+i,broken);
    for(const [name,source] of files)mocks.files.set(path(name),encoder.encode(source));
    mocks.textDocuments=[root,...(variant==="partial-zero"?[]:[open]),...(variant==="dirty-invalid"?[dirty]:[])];
    const names=variant==="partial-zero"?["lib","bad"]:["lib","direct","facade","indirect","other","wrong"];
    if(["broken-first","unreadable","unreadable-recovered","dirty-invalid"].includes(variant))names.unshift("bad");
    if(variant==="broken-middle")names.splice(2,0,"bad");
    if(variant==="broken-last"||["saved-drift","invalid-drift","open-drift","caller-declaration","escaped-japanese","many","invalid-root","missing-import","untracked-open"].includes(variant))names.push("bad");
    if(variant==="many")for(let i=1;i<=4;i++)names.push("bad"+i);
    const token={isCancellationRequested:false};
    mocks.findFiles.mockImplementation(async()=>{
      if(variant==="enumeration")throw Error("workspace unavailable");
      if(variant==="cancel")token.isCancellationRequested=true;
      if(variant==="stale")rootText=library+"\n// changed while discovering";
      return names.map(name=>vscode.Uri.file(path(name)));
    });
    const host=createVscodeModuleMultiDocumentHost(undefined,true);
    const read=vi.mocked(vscode.workspace.fs.readFile);
    const original=read.getMockImplementation()!;
    let badReads=0,directReads=0;
    read.mockImplementation(async uri=>{
      if(uri.fsPath===path("bad")&&++badReads===2&&["unreadable-recovered","invalid-drift"].includes(variant))
        mocks.files.set(path("bad"),encoder.encode(use("lib")));
      if(uri.fsPath===path("direct")&&++directReads===2&&variant==="saved-drift")
        mocks.files.set(path("direct"),encoder.encode(use("lib")+"\n// saved edit"));
      if(uri.fsPath===path("direct")&&variant==="open-drift")openText=use("lib")+"\n// open edit";
      return original(uri);
    });
    host.start();
    try{
      await vi.waitFor(()=>expect(host.diagnosticsStateFor(root).status).toBe("current"));
      if(variant!=="partial-zero")await vi.waitFor(()=>expect(host.diagnosticsStateFor(open).status).toBe("current"));
      if(variant==="dirty-invalid")await vi.waitFor(()=>expect(host.diagnosticsStateFor(dirty).status).toBe("current"));
      if(variant==="untracked-open")mocks.textDocuments.push(dirty);
      const p=createNuiReferenceProvider(()=>createLanguageAnalysisSession(library,{stagedRootScalarReferenceRoles:true}),
        ()=>variant==="escaped-japanese"?"ja":"en");
      const caller=variant==="caller-declaration";
      const pos=new vscode.Position(3,caller?26:12);
      if(variant==="many")mocks.showWarningMessage.mockImplementation(async (_message:string,action:string)=>action);
      const locations=await p.provideReferences(caller?open:root,pos,{includeDeclaration:caller},token as never);
      const expectedNames=variant==="enumeration"?["open"]:variant==="partial-zero"?[]:["direct","indirect","open"];
      const refused=["cancel","stale","unreadable-recovered","saved-drift","invalid-drift","open-drift","invalid-root"].includes(variant);
      const expected=refused?[]:expectedNames.map(name=>[path(name),3,25,25+publicName.length]);
      if(caller)expected.push([path("lib"),3,11,14]);
      expect(locations?.map(l=>[l.uri.fsPath,l.range.start.line,l.range.start.character,l.range.end.character]).sort()).toEqual(expected.sort());
      if(variant==="complete"||refused)expect(mocks.showWarningMessage).not.toHaveBeenCalled();
      else{
        expect(mocks.showWarningMessage).toHaveBeenCalledTimes(1);
        expect(mocks.showWarningMessage.mock.calls[0]?.[0]).toMatch(variant==="escaped-japanese"?/部分結果.*解析エラー/:/partial/i);
        if(variant!=="enumeration")expect(mocks.showWarningMessage.mock.calls[0]?.[0]).toContain("2915-bad.nui");
        if(variant==="partial-zero")expect(mocks.showWarningMessage.mock.calls[0]?.[0]).toContain("zero results does not prove");
        if(variant==="many"){
          await vi.waitFor(()=>expect(mocks.showQuickPick).toHaveBeenCalledTimes(1));
          expect(mocks.showQuickPick.mock.calls[0]?.[0]).toEqual(["bad","bad1","bad2","bad3","bad4"].map(name=>`${path(name)} (invalid source)`));
        }
      }
      expect(mocks.applyEdit).not.toHaveBeenCalled();
      expect(mocks.writeFile).not.toHaveBeenCalled();
      if(!refused&&variant!=="complete"){
        const rename=await host.provideRenameEdits(root,new vscode.Position(3,12),"renamed");
        expect(rename).toMatchObject({handled:true,value:undefined});
      }
    }finally{read.mockImplementation(original);host.dispose();}
  }
);

it.each(["unreadable-recovery-late","missing-dependency-recovery-late","import-path-complete-only"] as const)("independent #2915 %s", async mode=>{
  const library="nui 1\nexport module Face(){\n point P=coordinate(x:1,y:2)\n export {tip:P}\n}";
  const reader=(lib:string)=>"nui 1\nimport "+JSON.stringify("./"+lib+".nui")+" as lib\ninstance A=lib::Face()\npoint Q=offset(from:A.tip,dx:0,dy:0)";
  const root=documentFor("/workspace/lib.nui",library);
  const open=documentFor("/workspace/open.nui",reader("lib"));
  mocks.textDocuments=[root,open];
  mocks.files.set("/workspace/lib.nui",encoder.encode(library));
  mocks.files.set("/workspace/direct.nui",encoder.encode(reader("lib")));
  if(mode==="missing-dependency-recovery-late") mocks.files.set("/workspace/bad.nui",encoder.encode(reader("new")));
  const original=vi.mocked(vscode.workspace.fs.readFile).getMockImplementation()!;
  let direct=0;
  vi.mocked(vscode.workspace.fs.readFile).mockImplementation(async uri=>{
    if(uri.fsPath==="/workspace/direct.nui"&&++direct===2){
      if(mode==="unreadable-recovery-late")mocks.files.set("/workspace/bad.nui",encoder.encode(reader("lib")));
      if(mode==="missing-dependency-recovery-late")mocks.files.set("/workspace/new.nui",encoder.encode("nui 1\nimport \"./lib.nui\" as lib\nexport lib::Face"));
    }
    return original(uri);
  });
  mocks.findFiles.mockResolvedValue(["lib","bad","direct"].map(n=>vscode.Uri.file("/workspace/"+n+".nui")));
  const host=createVscodeModuleMultiDocumentHost(undefined,true);host.start();
  try{
    await vi.waitFor(()=>expect(host.diagnosticsStateFor(root).status).toBe("current"));
    await vi.waitFor(()=>expect(host.diagnosticsStateFor(open).status).toBe("current"));
    const p=createNuiReferenceProvider(()=>createLanguageAnalysisSession(library,{stagedRootScalarReferenceRoles:true}),()=>"en");
    const locations=await p.provideReferences(mode==="import-path-complete-only"?open:root,new vscode.Position(mode==="import-path-complete-only"?1:3,mode==="import-path-complete-only"?11:10),{includeDeclaration:false},undefined as never);
    expect(locations).toEqual([]);
    expect(mocks.showWarningMessage).not.toHaveBeenCalled();
  } finally {vi.mocked(vscode.workspace.fs.readFile).mockImplementation(original);host.dispose();}
});

it("#2982 current graph diagnostics retain a healthy saved Record across edit, reopen and dependency save",async()=>{
  const rootPath="/workspace/issue-2982-main.nui",libraryPath="/workspace/issue-2982-lib.nui";
  const lib="nui 1\nexport record Options(value: number = 7)\n";
  const sourceFor=(reference:string,start:string)=>[
    "nui 1","module M() {","  point Top=coordinate(x:0,y:0)","  point Bottom=coordinate(x:0,y:10)",
    "  namespace Guide {","    point P=between(start: Top,end: Bottom,ratio:0.7)","  }","  namespace Colored {",
    `    line Guide=polar(start: ${start},angle:0,length:10)`,`    point Mark=between(start: Top,end: ${reference},ratio:1)`,"  }","}",
    "example {",'  import "./issue-2982-lib.nui" as settings',"  const Opt:settings::Options=settings::Options()","  instance I=M()","}",""
  ].join("\n");
  let source=sourceFor("Guide::P","<?>");
  const makeDocument=()=>({...documentFor(rootPath,source),getText:()=>source,
    offsetAt:(position:vscode.Position)=>normalizedOffsetAt(source,position),positionAt:(offset:number)=>normalizedPositionAt(source,offset)});
  let document=makeDocument();
  mocks.files.set(libraryPath,encoder.encode(lib));mocks.textDocuments=[document];
  const host=createVscodeModuleMultiDocumentHost(undefined,true);host.start();
  const uri=document.uri.toString();
  const current=async()=>{
    let state:ReturnType<typeof host.diagnosticsStateFor>|undefined;
    await vi.waitFor(()=>{
      state=host.diagnosticsStateFor(document as unknown as vscode.TextDocument);
      expect(state.status).toBe("current");
      if(state.status==="current")expect(state.documentVersion).toBe(document.version);
    });
    if(state?.status!=="current"||state.owner!=="multi-document")throw Error("Missing verified graph publication");
    return state.snapshot;
  };
  const checkError=async()=>{
    const state=await current();
    expect(state.diagnostics.filter(row=>row.severity==="error").map(row=>row.code)).not.toContain("record-type-undefined");
    expect(state.diagnostics.map(row=>row.code)).not.toContain("record-constructor-undefined");
    const cause=state.diagnostics.find(row=>row.message.includes("namespace/container"));
    expect(cause).toBeDefined();
    const token=source.indexOf("Guide::P");
    expect(cause!.location.range.from).toBeLessThanOrEqual(token);
    expect(cause!.location.range.to).toBeGreaterThanOrEqual(token+"Guide::P".length);
    expect(state.compiled?.document??null).toBeNull();
    expect(latestCurrentPublicationFor(uri)?.canvasRuntime).toBeFalsy();
  };
  const edit=async(next:string)=>{
    source=next;document.version++;document.isDirty=true;
    for(const listener of mocks.changeListeners)listener({document,contentChanges:[{}]});
    return current();
  };
  try{
    await checkError();
    await edit(sourceFor("Guide::P","Top"));await checkError();
    document.isDirty=false;for(const listener of mocks.saveListeners)listener(document);
    await checkError();
    mocks.textDocuments=[];for(const listener of mocks.closeListeners)listener(document);
    document=makeDocument();mocks.textDocuments=[document];for(const listener of mocks.openListeners)listener(document);
    await checkError();
    const before=latestCurrentPublicationFor(uri)!;
    mocks.files.set(libraryPath,encoder.encode(lib+"// changed saved revision\n"));
    mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));
    await vi.waitFor(()=>expect(latestCurrentPublicationFor(uri)?.graph.revision).toBeGreaterThan(before.graph.revision));
    await checkError();
    const draft=await edit(sourceFor("::Guide::P","<?>"));
    expect(draft.diagnostics.map(row=>row.code)).not.toContain("record-type-undefined");
    expect(draft.compiled?.unassignedReferenceDraft).toBeDefined();
    expect(latestCurrentPublicationFor(uri)?.canvasRuntime).toBeTruthy();
    const fixed=await edit(sourceFor("::Guide::P","Top"));
    expect(fixed.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
    expect(latestCurrentPublicationFor(uri)?.canvasRuntime).toBeTruthy();
  }finally{host.dispose();}
});

it("#2994 rejects a delayed saved diagnostic response after the newer repair, preserving the other owner",async()=>{
  const rootPath="/workspace/issue-2994-order/root.nui";
  const libraryPath="/workspace/issue-2994-order/library.nui";
  const otherPath="/workspace/issue-2994-order/other.nui";
  const oldSource=["nui 1","export module Pattern() {","  point P=coordinate(x:1,y:2)",
    "  module Read(X:number=P#x) {","    point Out=coordinate(x:X,y:0)","  }","  instance Child=Read()","}"].join("\n");
  const newSource=oldSource.replace("X:number=P#x","X:number=2");
  const rootSource=["nui 1",'import "./library.nui" as lib','import "./other.nui" as other',
    "instance One=lib::Pattern()","instance Two=other::Pattern()"].join("\n");
  mocks.files.set(libraryPath,encoder.encode(oldSource));
  mocks.files.set(otherPath,encoder.encode(oldSource));
  const root=documentFor(rootPath,rootSource);
  mocks.textDocuments=[root];
  const host=createVscodeModuleMultiDocumentHost(undefined,true);
  const savedFileChanged=vi.spyOn(host as unknown as {savedFileChanged:(uri:vscode.Uri,kind:"change")=>Promise<void>},"savedFileChanged");
  let releaseRead:(bytes:Uint8Array)=>void=()=>{};
  let restoreReadFile:()=>void=()=>{};
  const diagnosticKey="diagnostic.module-geometry-reference-in-default";
  const getCurrent=()=>{
    const state=host.diagnosticsStateFor(root);
    if(state.status!=="current"||state.owner!=="multi-document")throw Error("Current graph diagnostic snapshot unavailable");
    return state.snapshot;
  };
  const errorsFor=(snapshot:ReturnType<typeof getCurrent>)=>
    snapshot.diagnostics.filter(row=>row.presentation?.key===diagnosticKey);
  host.start();
  try{
    await vi.waitFor(()=>expect(errorsFor(getCurrent())).toHaveLength(2));
    let markReadStarted!:()=>void;
    const readStarted=new Promise<void>(resolve=>{markReadStarted=resolve;});
    const delayedRead=new Promise<Uint8Array>(resolve=>{releaseRead=resolve;});
    let deferNextRead=true;
    const readFileSpy=vi.spyOn(vscode.workspace.fs,"readFile").mockImplementation(async uri=>{
      if(uri.fsPath===libraryPath&&deferNextRead){
        deferNextRead=false;markReadStarted();return delayedRead;
      }
      const bytes=mocks.files.get(uri.fsPath);
      if(!bytes)throw Error(`missing ${uri.fsPath}`);
      return bytes;
    });
    restoreReadFile=()=>readFileSpy.mockRestore();
    mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));
    const older=savedFileChanged.mock.results.at(-1)?.value;
    await readStarted;
    mocks.files.set(libraryPath,encoder.encode(newSource));
    mocks.watcherChangeListeners[0]?.(vscode.Uri.file(libraryPath));
    const newer=savedFileChanged.mock.results.at(-1)?.value;
    await newer;
    const check=()=>{
      const snapshot=getCurrent(),errors=errorsFor(snapshot);
      const at=oldSource.indexOf("P#x"),declaration=oldSource.indexOf("point P")+6;
      expect(errors).toHaveLength(1);
      expect(errors[0]?.location).toMatchObject({source:{documentId:`file://${otherPath}`},range:{from:at,to:at+3}});
      expect(errors[0]?.relatedInformation).toEqual([expect.objectContaining({
        location:{source:expect.objectContaining({documentId:`file://${otherPath}`}),range:{from:declaration,to:declaration+1}}
      })]);
      expect([...snapshot.graph.nodes.values()].find(node=>String(node.documentId)===`file://${libraryPath}`)?.artifact.source.normalizedSource).toBe(newSource);
      return snapshot;
    };
    await vi.waitFor(check);
    const current=check();
    releaseRead(encoder.encode(oldSource));
    await older;
    await vi.waitFor(()=>expect(check()).toBe(current));
    expect(root.getText()).toBe(rootSource);
  }finally{
    releaseRead(encoder.encode(oldSource));
    restoreReadFile();
    host.dispose();
  }
},15000);
