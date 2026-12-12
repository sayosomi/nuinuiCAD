import { beforeEach, describe, expect, it, vi } from "vitest";
import * as nuiLanguage from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import * as graphTransport from "../../src/vscode/multiDocumentGraphTransport";
import * as multiDocumentHost from "./multiDocumentHost";
import { createLanguageAnalysisSession, currentCompiledSemanticSnapshotFor } from "./languageAnalysisSession";

const mocks = vi.hoisted(() => ({
  executeCommand: vi.fn(),
  activeTextEditor: undefined as TestEditor | undefined,
  activeEditorListeners: [] as Array<(editor: TestEditor | undefined) => void>,
  selectionListeners: [] as Array<(event: { textEditor: TestEditor }) => void>,
  documentChangeListeners: [] as Array<(event: { document: TestDocument; contentChanges: readonly unknown[] }) => void>,
  documentCloseListeners: [] as Array<(document: TestDocument) => void>
}));

type TestPosition = { offset: number };
type TestDocument = {
  version: number;
  fileName: string;
  uri: { scheme: string; fsPath?: string; toString: () => string };
  getText: () => string;
  offsetAt: (position: TestPosition) => number;
};
type TestEditor = {
  document: TestDocument;
  selection: { active: TestPosition };
  viewColumn: number;
};

const disposableFor = (dispose: () => void = () => undefined) => ({ dispose });
const removeListener = <T,>(listeners: T[], listener: T) => {
  const index = listeners.indexOf(listener);
  if (index >= 0) listeners.splice(index, 1);
};

vi.mock("vscode", () => ({
  Uri: { file: (fsPath: string) => ({ scheme: "file", fsPath, toString: () => `file://${fsPath}` }) },
  ViewColumn: { Beside: 2 },
  Disposable: {
    from: (...items: Array<{ dispose: () => void }>) => disposableFor(() => {
      for (const item of items) item.dispose();
    })
  },
  commands: {
    registerCommand: () => disposableFor(),
    executeCommand: mocks.executeCommand
  },
  window: {
    get activeTextEditor() {
      return mocks.activeTextEditor;
    },
    showTextDocument: vi.fn(),
    showErrorMessage: vi.fn(),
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
    onDidChangeTextDocument: (listener: (event: { document: TestDocument; contentChanges: readonly unknown[] }) => void) => {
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
  createVscodeReferencePickSourceBridge: vi.fn()
}));

import {
  outputPreviewRevealSourceTargetForEditor,
  registerVscodeReferencePickFeature,
  VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY,
  VSCODE_REVEAL_IN_OUTPUT_PREVIEW_SOURCE_TARGET_CONTEXT_KEY
} from "./referencePickCommandFeature";

const flushContextUpdates = async () => {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
};

const contextValue = (key: string): boolean | undefined => {
  const matches = mocks.executeCommand.mock.calls.filter((call) => call[0] === "setContext" && call[1] === key);
  return matches.at(-1)?.[2] as boolean | undefined;
};

beforeEach(() => {
  mocks.executeCommand.mockReset();
  mocks.executeCommand.mockResolvedValue(undefined);
  mocks.activeTextEditor = undefined;
  mocks.activeEditorListeners = [];
  mocks.selectionListeners = [];
  mocks.documentChangeListeners = [];
  mocks.documentCloseListeners = [];
});

describe("Source target availability projection", () => {
  const placedSource = [
    "nui 1",
    "group G {",
    "  line L = segment(start: (0, 0), end: (10, 0))",
    "}",
    "layout Printed {",
    "  place G(at: (0, 0))",
    "}",
    "print P(layout: Printed, layers: [default], paper: a4, orientation: portrait, overlap: 0)"
  ].join("\n");

  const editorFor = (initial: string) => {
    const fsPath = "/tmp/issue-1845-placed.nui";
    let source = initial;
    const document: TestDocument = {
      version: 1,
      fileName: fsPath,
      uri: { scheme: "file", fsPath, toString: () => `file://${fsPath}` },
      getText: () => source,
      offsetAt: position => position.offset
    };
    const editor: TestEditor = {
      document,
      viewColumn: 1,
      selection: { active: { offset: initial.indexOf("line L") + 5 } }
    };
    return {
      editor,
      replaceSource(next: string) {
        source = next;
        document.version += 1;
        editor.selection.active.offset = next.indexOf("line L") + 5;
        for (const listener of mocks.documentChangeListeners) listener({ document, contentChanges: [{}] });
      }
    };
  };

  const topLevelImport = 'import "./library.nui" as lib';
  const importSource = placedSource.replace("nui 1", `nui 1\n${topLevelImport}`);
  const partialPoint = "\npoint Broken = coordinate(x: , y: 0)";
  const fatalPoint = "\npoint Broken =";

  it.each([
    ["standalone", placedSource, false, [], [], true],
    ["comment", placedSource.replace("nui 1", `nui 1\n// ${topLevelImport}`), false, [], [], true],
    ["CRLF top-level import", importSource.replace(/\n/g, "\r\n"), true, [], [], true],
    ["nested import", placedSource.replace("group G {", `group G {\n  ${topLevelImport}`), false,
      ["import-top-level-only"], ["import-top-level-only"], false],
    ["unfinished import", `${placedSource}\nimport`, false, ["invalid-import-path"], ["invalid-import-path"], false],
    ["partial local", placedSource + partialPoint, false, ["missing-attribute-value"], ["missing-attribute-value"], true],
    ["partial with recognized import", importSource + partialPoint, true,
      ["missing-attribute-value"], ["missing-attribute-value"], true],
    ["fatal local", placedSource + fatalPoint, false, ["missing-element-construction"], ["missing-element-construction"], false],
    ["fatal with recognized import", importSource + fatalPoint, true,
      ["missing-element-construction"], ["missing-element-construction"], false],
    ["fatal version with recognized import", importSource.replace("nui 1", "nui 999"), true,
      [], ["unsupported-dsl-version"], false]
  ] as const)("#1845 agrees with the root import oracle on exact current %s analysis",
    (_name, source, graphRequired, parserErrors, compilerErrors, hasDocument) => {
      const { editor } = editorFor(source);
      const analysis = createLanguageAnalysisSession(source);
      const diagnosticsStateFor = vi.fn(() => undefined);
      const host = vi.spyOn(multiDocumentHost, "activeVscodeMultiDocumentHost").mockReturnValue({
        diagnosticsStateFor
      } as unknown as ReturnType<typeof multiDocumentHost.activeVscodeMultiDocumentHost>);
      try {
        const snapshot = { normalizedSource: source.replace(/\r\n/g, "\n"), sourceRevision: analysis.getSourceRevision() };
        const parsed = nuiLanguage.parseDslSnapshot(snapshot);
        const semantic = currentCompiledSemanticSnapshotFor(analysis, snapshot);
        expect(semantic).toMatchObject({ sourceText: snapshot.normalizedSource, sourceRevision: snapshot.sourceRevision });
        if (!semantic) throw new Error("Expected the exact current compiler product");
        const { compiled } = semantic;

        const rootImports = (statements: typeof compiled.statements) => statements.flatMap(statement =>
          statement.kind === "import" && !statement.enclosing ? [[statement.importPath, statement.alias]] : []);
        const expectedImports = graphRequired ? [["./library.nui", "lib"]] : [];
        expect(graphTransport.outputPreviewRequiresGraph(source)).toBe(graphRequired);
        expect(rootImports(parsed.statements)).toEqual(expectedImports);
        expect(rootImports(compiled.statements)).toEqual(expectedImports);
        expect(parsed.diagnostics.map(d => d.code)).toEqual(parserErrors);
        expect(compiled.diagnostics.map(d => d.code)).toEqual(compilerErrors);

        const reveal = outputPreviewRevealSourceTargetForEditor(editor, analysis);
        expect(diagnosticsStateFor).toHaveBeenCalledTimes(graphRequired ? 1 : 0);
        if (hasDocument) {
          const line = compiled.document?.elements.find(element => element.name === "L");
          expect(line).toBeDefined();
          expect(compiled.statementMap).toBeTruthy();
          if (!graphRequired) {
            expect(reveal).toMatchObject({ status: "resolved", target: { kind: "geometry", elementId: line?.id } });
            expect(reveal).not.toHaveProperty("graphAuthority");
          }
        } else {
          expect(compiled.document).toBeNull();
          expect(compiled.statementMap).toBeNull();
          if (!graphRequired) expect(reveal).toEqual({ status: "failed", reason: "source-mismatch" });
        }
        if (graphRequired) expect(reveal).toEqual({ status: "failed", reason: "analysis-unavailable" });
      } finally {
        host.mockRestore();
      }
    }
  );

  it("#1845 keeps graph authority through same-session local → import → local edits", async () => {
    const withImport = importSource.replace("group G {", "group G {\n  instance Inserted = lib::Panel()");
    const { editor, replaceSource } = editorFor(placedSource);
    const { document } = editor;
    mocks.activeTextEditor = editor;
    const analysis = createLanguageAnalysisSession(placedSource);
    const firstRevision = analysis.getSourceRevision();
    let current: multiDocumentHost.VscodeMultiDocumentDiagnosticsState | undefined;
    let onGraphUpdate: ((uri: string) => void) | undefined;
    const host = vi.spyOn(multiDocumentHost, "activeVscodeMultiDocumentHost").mockReturnValue({
      diagnosticsStateFor: () => current,
      onDiagnosticsChanged(listener: (uri: string) => void) {
        onGraphUpdate = listener;
        return disposableFor(() => { onGraphUpdate = undefined; });
      }
    } as unknown as ReturnType<typeof multiDocumentHost.activeVscodeMultiDocumentHost>);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => analysis,
      ensureCanvas: () => null
    });
    const publish = async (next: multiDocumentHost.VscodeMultiDocumentDiagnosticsState) => {
      current = next;
      expect(onGraphUpdate).toBeDefined();
      onGraphUpdate!(document.uri.toString());
      await flushContextUpdates();
    };
    const key = VSCODE_REVEAL_IN_OUTPUT_PREVIEW_SOURCE_TARGET_CONTEXT_KEY;
    const reveal = () => outputPreviewRevealSourceTargetForEditor(editor, analysis);
    const unavailable = () => {
      expect(contextValue(key)).toBe(false);
      expect(reveal()).toEqual({ status: "failed", reason: "analysis-unavailable" });
    };
    try {
      await flushContextUpdates();
      expect(contextValue(key)).toBe(true);
      expect(reveal()).toMatchObject({ status: "resolved", target: { kind: "geometry" } });
      expect(reveal()).not.toHaveProperty("graphAuthority");

      replaceSource(withImport);
      await flushContextUpdates();
      expect(analysis.getSource()).toBe(withImport);
      expect(analysis.getSourceRevision()).toBe(firstRevision + 1);
      unavailable();

      const root = {
        kind: "root-current" as const,
        documentId: documentIdFromHost(document.uri.toString()),
        normalizedSource: withImport,
        sourceRevision: analysis.getSourceRevision()
      };
      const library = {
        kind: "dependency-saved" as const,
        documentId: documentIdFromHost("file:///tmp/library.nui"),
        savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:issue-1845-library"),
        normalizedSource: "nui 1\nexport module Panel() {\n  line Edge = segment(start: (0, 10), end: (10, 10))\n}"
      };
      const graph = await buildMultiDocumentImportGraph({
        root,
        loader: {
          loadSavedDependency: async (importer, path) => importer === root.documentId && path === "./library.nui"
            ? { status: "loaded", snapshot: library }
            : { status: "failed", reason: "missing" }
        },
        declarationContributors: [moduleDeclarationContributor]
      });
      const rootNode = graph.nodes.get(root.documentId);
      if (!rootNode) throw new Error("Missing the real root graph artifact");
      const moduleRuntimeContext = nuiLanguage.createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
      expect(graph.valid).toBe(true);
      expect(moduleRuntimeContext.valid).toBe(true);
      const compiled = nuiLanguage.compileDslDocument(root.normalizedSource, {
        preparsed: rootNode.artifact.parsed,
        sourceRevision: root.sourceRevision,
        assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
        moduleRuntimeContext,
        sourcePurpose: "formal-output"
      });
      expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const target = compiled.document?.elements.find(element => element.name === "L");
      if (!target) throw new Error("Compiled graph is missing the authored line");
      const snapshot = {
        documentVersion: document.version, rootGeneration: 3, graphRevision: 7,
        graph, compiled, diagnostics: []
      } satisfies multiDocumentHost.VscodeMultiDocumentDiagnosticSnapshot;
      const stateFor = (next: multiDocumentHost.VscodeMultiDocumentDiagnosticSnapshot) => ({
        status: "current" as const, owner: "multi-document" as const,
        documentVersion: document.version, rootGeneration: 3, snapshot: next
      });
      await publish(stateFor(snapshot));
      expect(contextValue(key)).toBe(true);
      expect(reveal()).toMatchObject({
        status: "resolved",
        normalizedSourceOffset: withImport.indexOf("line L") + 5,
        target: { kind: "geometry", elementId: target.id },
        graphAuthority: {
          hostDocumentUri: document.uri.toString(), documentVersion: 2,
          graphRevision: 7, rootSourceRevision: root.sourceRevision
        }
      });

      for (const rejected of [
        { ...snapshot, documentVersion: 0 },
        { ...snapshot, rootGeneration: 2 },
        { ...snapshot, graph: { ...graph, rootSource: { ...root, normalizedSource: `${withImport}\n// stale` } } },
        { ...snapshot, graph: { ...graph, rootSource: { ...root, documentId: documentIdFromHost("file:///tmp/another.nui") } } },
        { ...snapshot, graph: { ...graph, valid: false } },
        { ...snapshot, graph: { ...graph } } // compiled runtime still owns the original graph instance
      ]) {
        await publish(stateFor(rejected));
        unavailable();
      }

      await publish(stateFor({ ...snapshot, graphRevision: 8 }));
      expect(contextValue(key)).toBe(true);
      expect(reveal()).toMatchObject({ status: "resolved", graphAuthority: { graphRevision: 8 } });
      replaceSource(placedSource);
      await flushContextUpdates();
      expect(contextValue(key)).toBe(true);
      expect(analysis.getSource()).toBe(placedSource);
      expect(analysis.getSourceRevision()).toBe(firstRevision + 2);
      const local = reveal();
      expect(local.status).toBe("resolved");
      expect(local).not.toHaveProperty("graphAuthority");

      // Same text as the first A is not authority for the returned A revision.
      const stale = vi.spyOn(analysis, "getSourceRevision").mockReturnValue(firstRevision);
      try {
        expect(reveal()).toEqual({ status: "failed", reason: "analysis-unavailable" });
      } finally {
        stale.mockRestore();
      }
      expect(reveal()).toEqual(local);
    } finally {
      feature.dispose();
      await flushContextUpdates();
      host.mockRestore();
    }
  });

  it("#1845 clears previously available context on a failed session refresh and recovers", async () => {
    const { editor, replaceSource } = editorFor(placedSource);
    mocks.activeTextEditor = editor;
    const analysis = createLanguageAnalysisSession(placedSource);
    let sessionFails = false;
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => {
        if (sessionFails) throw new Error("test session unavailable");
        return analysis;
      },
      ensureCanvas: () => null
    });
    const key = VSCODE_REVEAL_IN_OUTPUT_PREVIEW_SOURCE_TARGET_CONTEXT_KEY;
    try {
      await flushContextUpdates();
      expect(contextValue(key)).toBe(true);
      sessionFails = true;
      replaceSource(`${placedSource}\n// changed`);
      await flushContextUpdates();
      expect(contextValue(key)).toBe(false);
      expect(contextValue(VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY)).toBe(false);
      const sync = vi.spyOn(analysis, "replaceSource").mockImplementationOnce(() => { throw new Error("test compiler failure"); });
      try {
        expect(outputPreviewRevealSourceTargetForEditor(editor, analysis)).toEqual({
          status: "failed", reason: "analysis-unavailable"
        });
      } finally {
        sync.mockRestore();
      }
      sessionFails = false;
      for (const listener of mocks.selectionListeners) listener({ textEditor: editor });
      await flushContextUpdates();
      expect(contextValue(key)).toBe(true);
    } finally {
      feature.dispose();
      await flushContextUpdates();
    }
  });

  it("#1845 does not use a snapshot for a different source revision", () => {
    const { editor } = editorFor(placedSource);
    const analysis = createLanguageAnalysisSession(placedSource);
    const revision = analysis.getSourceRevision();
    const stale = vi.spyOn(analysis, "getSourceRevision").mockReturnValue(revision + 1);
    try {
      expect(outputPreviewRevealSourceTargetForEditor(editor, analysis)).toEqual({
        status: "failed", reason: "analysis-unavailable"
      });
    } finally {
      stale.mockRestore();
    }
  });

  it("#1845 runs no extra import parse on Source listeners or explicit Reveal", async () => {
    let source = [
      "nui 1",
      'import "./library.nui" as lib',
      "group G {",
      "  line L = segment(start: (0, 0), end: (10, 0))",
      "}",
      "layout Printed {",
      "  place G(at: (0, 0))",
      "}",
      "print P(layout: Printed, layers: [default], paper: a4, overlap: 0)"
    ].join("\n");
    const document: TestDocument = {
      version: 1,
      fileName: "/tmp/issue-1845.nui",
      uri: { scheme: "file", toString: () => "file:///tmp/issue-1845.nui" },
      getText: () => source,
      offsetAt: (position) => position.offset
    };
    const editor = { document, viewColumn: 1, selection: { active: { offset: source.indexOf("line L") + 5 } } };
    mocks.activeTextEditor = editor;
    const analysis = createLanguageAnalysisSession(source);
    const replaceSource = vi.spyOn(analysis, "replaceSource");
    let onGraphUpdate: ((uri: string) => void) | undefined;
    const activeHost = vi.spyOn(multiDocumentHost, "activeVscodeMultiDocumentHost").mockReturnValue({
      diagnosticsStateFor: () => undefined,
      onDiagnosticsChanged(listener: (uri: string) => void) {
        onGraphUpdate = listener;
        return disposableFor(() => { onGraphUpdate = undefined; });
      }
    } as unknown as ReturnType<typeof multiDocumentHost.activeVscodeMultiDocumentHost>);
    const rawPredicate = vi.spyOn(graphTransport, "outputPreviewRequiresGraph");
    const publicParser = vi.spyOn(nuiLanguage, "parseDslSnapshot");
    try {
      // The control traverses the real raw helper and public parser, not a stub result.
      expect(graphTransport.outputPreviewRequiresGraph(source)).toBe(true);
      expect(publicParser).toHaveBeenCalledExactlyOnceWith({ normalizedSource: source, sourceRevision: 0 });
      rawPredicate.mockClear();
      publicParser.mockClear();

      const counts: Record<string, readonly [number, number]> = {};
      const record = (stage: string) => {
        counts[stage] = [rawPredicate.mock.calls.length, publicParser.mock.calls.length];
        rawPredicate.mockClear();
        publicParser.mockClear();
      };
      const feature = registerVscodeReferencePickFeature({
        languageAnalysisSessionFor: () => analysis,
        ensureCanvas: () => null
      });
      try {
        record("register");
        await flushContextUpdates();
        expect(contextValue(VSCODE_REVEAL_IN_OUTPUT_PREVIEW_SOURCE_TARGET_CONTEXT_KEY)).toBe(false);
        for (const listener of mocks.selectionListeners) listener({ textEditor: editor });
        record("same selection");
        editor.selection.active.offset += 1;
        for (const listener of mocks.selectionListeners) listener({ textEditor: editor });
        record("caret change");
        expect(onGraphUpdate).toBeDefined();
        onGraphUpdate!(document.uri.toString());
        record("same-version graph change");

        const originalRevision = analysis.getSourceRevision();
        source = source.replace("group G {", "group Extra {\n}\ngroup G {");
        document.version += 1;
        editor.selection.active.offset = source.indexOf("line L") + 5;
        for (const listener of mocks.documentChangeListeners) listener({ document, contentChanges: [{}] });
        record("group inserted");
        source = source.replace("group Extra {\n}", "group Extra {\n\n}");
        document.version += 1;
        editor.selection.active.offset = source.indexOf("line L") + 5;
        for (const listener of mocks.documentChangeListeners) listener({ document, contentChanges: [{}] });
        record("closing brace moved");
        expect(replaceSource).toHaveBeenCalledTimes(2);
        const revision = analysis.getSourceRevision();
        expect(revision).toBeGreaterThan(originalRevision);
        const current = currentCompiledSemanticSnapshotFor(analysis, { normalizedSource: source, sourceRevision: revision });
        expect(current?.compiled.statements).toContainEqual(expect.objectContaining({ kind: "group", name: "Extra" }));

        expect(outputPreviewRevealSourceTargetForEditor(editor, analysis)).toEqual({
          status: "failed", reason: "analysis-unavailable"
        });
        record("explicit Reveal without graph");
        expect(counts).toEqual({
          register: [0, 0],
          "same selection": [0, 0],
          "caret change": [0, 0],
          "same-version graph change": [0, 0],
          "group inserted": [0, 0],
          "closing brace moved": [0, 0],
          "explicit Reveal without graph": [0, 0]
        });
      } finally {
        feature.dispose();
        await flushContextUpdates();
      }
    } finally {
      publicParser.mockRestore();
      rawPredicate.mockRestore();
      activeHost.mockRestore();
    }
  });


  it("reuses Reveal target semantics without conflating its hit areas", async () => {
    const source = [
      "nui 1",
      "group G {",
      "  line L = segment(start: (0, 0), end: (10, 0))",
      "  const width: number = L#length",
      "}",
      "layout Printed {",
      "  place G(at: (0, 0))",
      "}",
      "print P(layout: Printed, layers: [default], paper: a4, orientation: portrait, overlap: 0)"
    ].join("\n");
    const document: TestDocument = {
      version: 1,
      fileName: "/tmp/source-targets.nui",
      uri: { scheme: "file", toString: () => "file:///tmp/source-targets.nui" },
      getText: () => source,
      offsetAt: (position) => position.offset
    };
    const editor: TestEditor = {
      document,
      selection: { active: { offset: source.indexOf("L#length") + 3 } },
      viewColumn: 1
    };
    mocks.activeTextEditor = editor;
    const analysis = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: true });
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => analysis,
      ensureCanvas: () => null
    });

    await flushContextUpdates();
    expect(contextValue(VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY)).toBe(true);
    expect(contextValue(VSCODE_REVEAL_IN_OUTPUT_PREVIEW_SOURCE_TARGET_CONTEXT_KEY)).toBe(true);

    editor.selection = { active: { offset: source.indexOf("segment") } };
    for (const listener of [...mocks.selectionListeners]) listener({ textEditor: editor });
    await flushContextUpdates();
    expect(contextValue(VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY)).toBe(true);
    expect(contextValue(VSCODE_REVEAL_IN_OUTPUT_PREVIEW_SOURCE_TARGET_CONTEXT_KEY)).toBe(true);

    mocks.executeCommand.mockClear();
    editor.selection = { active: { offset: 0 } };
    for (const listener of [...mocks.selectionListeners]) listener({ textEditor: editor });
    await flushContextUpdates();
    expect(contextValue(VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_REVEAL_IN_OUTPUT_PREVIEW_SOURCE_TARGET_CONTEXT_KEY)).toBe(false);

    feature.dispose();
  });

  it("keeps command-time Source target resolution broader than menu containment availability", async () => {
    const source = [
      "nui 1",
      "group Unplaced {",
      "  line L = segment(start: (0, 0), end: (10, 0))",
      "  const width: number = L#length",
      "}",
      "layout Unused {",
      "  place Unplaced(at: (0, 0))",
      "}"
    ].join("\n");
    const document: TestDocument = {
      version: 1,
      fileName: "/tmp/source-unplaced.nui",
      uri: { scheme: "file", toString: () => "file:///tmp/source-unplaced.nui" },
      getText: () => source,
      offsetAt: (position) => position.offset
    };
    const editor: TestEditor = {
      document,
      selection: { active: { offset: source.indexOf("L#length") + 3 } },
      viewColumn: 1
    };
    mocks.activeTextEditor = editor;
    const analysis = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: true });
    const commandTarget = outputPreviewRevealSourceTargetForEditor(editor, analysis);
    expect(commandTarget.status).toBe("resolved");

    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => analysis,
      ensureCanvas: () => null
    });
    await flushContextUpdates();
    expect(contextValue(VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY)).toBe(true);
    expect(contextValue(VSCODE_REVEAL_IN_OUTPUT_PREVIEW_SOURCE_TARGET_CONTEXT_KEY)).toBe(false);

    feature.dispose();
  });

  it("refreshes fail-closed after the active Source document loses its target", async () => {
    let source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    const document: TestDocument = {
      version: 1,
      fileName: "/tmp/source-refresh.nui",
      uri: { scheme: "file", toString: () => "file:///tmp/source-refresh.nui" },
      getText: () => source,
      offsetAt: (position) => position.offset
    };
    const editor: TestEditor = {
      document,
      selection: { active: { offset: source.indexOf("coordinate") } },
      viewColumn: 1
    };
    mocks.activeTextEditor = editor;
    const analysis = createLanguageAnalysisSession(source);
    const feature = registerVscodeReferencePickFeature({
      languageAnalysisSessionFor: () => analysis,
      ensureCanvas: () => null
    });

    await flushContextUpdates();
    expect(contextValue(VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY)).toBe(true);
    expect(contextValue(VSCODE_REVEAL_IN_OUTPUT_PREVIEW_SOURCE_TARGET_CONTEXT_KEY)).toBe(false);

    source = "nui 1\n// target removed";
    document.version += 1;
    editor.selection = { active: { offset: 0 } };
    mocks.executeCommand.mockClear();
    for (const listener of [...mocks.documentChangeListeners]) {
      listener({ document, contentChanges: [{}] });
    }
    await flushContextUpdates();
    expect(contextValue(VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_REVEAL_IN_OUTPUT_PREVIEW_SOURCE_TARGET_CONTEXT_KEY)).toBe(false);

    mocks.executeCommand.mockClear();
    feature.dispose();
    await flushContextUpdates();
    expect(contextValue(VSCODE_REVEAL_IN_CANVAS_SOURCE_TARGET_CONTEXT_KEY)).toBe(false);
  });
});
