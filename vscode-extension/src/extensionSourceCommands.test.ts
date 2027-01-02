import {completedPointConversionDirectionLedger,pointConversionConstructionInventory,registeredPointConversionEvidence,verifyPointConversionDirections}
  from "../../packages/nui-language/test-support/pointConversionDirectionLedger";
import { withRegisteredHostProof } from "../../test/registeredHostProof";
import {
  canvasTabInputFor,
  canvasObservationSnapshotFor,
  canvasUpdateStatusItemFor,
  commandHandlerFor,
  confirmRawCanvasIncarnation,
  contextFor,
  coordinatePointCreationClick,
  copyCompilerTrace,
  disposable,
  documentFor,
  editorFor,
  emitActiveEditorChange,
  emitDocumentChange,
  emitDocumentClose,
  emitDocumentOpen,
  emitPanelViewState,
  emitTabGroupsChange,
  emitTabsChange,
  extractModuleHostFor,
  issue1654CaseCSource,
  issue1654ProbeSource,
  latestContextValueFor,
  messageHandlerFor,
  mockTabGroup,
  mocks,
  isNuiRefactorRegistration,
  observationInstrumentation,
  openOutputPreviewPanelFor,
  openPanelFor,
  publishCanvasTheme,
  publishSingleNativeDefinitionSelection,
  rawMessageHandlerFor,
  setup,
  setupAuthoredNativeGraph,
  surfaceFeedbackCollectionFor,
  surfaceFeedbackVirtualUriFor,
  testUri,
  trackMock,
  type MockPosition,
  type TestDiagnosticCollection,
  type TestDocument,
  type TestEditor,
  type TestPanel
} from "./extensionTestFixture";
import { dslLintCallsForTest, resetDslLintCallsForTest } from "../../packages/nui-language/test-support/mockDslLintExecution";
import { setDslCompilerEntryObserverForTest } from "../../packages/nui-language/test-support/mockDslCompilerEntry";
import { emptyEvaluationResult, evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import { act, render, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { realpathSync } from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { Session as InspectorSession } from "node:inspector/promises";
import * as vscode from "vscode";
import { sourceTestPanel } from "./sourceEditorTestFixture";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, inject, it, vi } from "vitest";
import { AutomationDocument, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { compileDslDocument, createModuleRuntimeContext, queryDslEvaluationResult, readDslEvaluationResult, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, buildMultiDocumentSemanticOccurrenceIndex, currentCompiledSemanticSnapshotFor, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost, type DependencySavedSourceSnapshot, type RootCurrentSourceSnapshot } from "@nuinuicad/nui-language/workspace";
import { createLanguageAnalysisSession } from "./languageAnalysisSession";
import { createOpenDocumentAnalysisRegistry } from "./openDocumentAnalysisRegistry";
import { NuiRuntimeEvaluationService } from "./runtimeEvaluationService";
import { LEGACY_CANVAS_THEME } from "../../src/components/canvasTheme";
import { CANVAS_GRID_ENABLED_SETTING, CANVAS_GRID_SNAP_ENABLED_SETTING } from "../../src/components/canvasGrid";
import type { ExtensionToVscodeMessage, VscodeToExtensionMessage, VscodeWebviewApi } from "../../src/vscode/protocol";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { setVscodeWebviewApi, vscodeWebviewApi } from "../../src/vscode/vscodeWebviewApiContext";
import * as referencePickCandidatesModule from "../../src/model/referencePickCandidates";
import * as canvasFreePointFeature from "./canvasFreePointAtPointerFeature";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { RustEvaluationProcess } from "../../src/node/rustEvaluationProcess";
import { needsNativeScheduleReceipt } from "../../src/node/nativeRuntimePublication";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { initialCadDocumentState, useCadDocumentStore } from "../../src/state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../../src/state/cadUiStore";
import { selectedElementSourcesForCanvasObservation } from "../../src/vscode/canvasObservation";
import { vscodeObservationState } from "./vscodeObservationState";
import { canonicalVscodeDocumentId, VscodeMultiDocumentHost, observeVscodeMultiDocumentGraphPhases, type VscodeMultiDocumentDiagnosticsState } from "./multiDocumentHost";
import { createVscodeModuleMultiDocumentHost } from "./moduleMultiDocumentHost";
import { activate } from "./extension";
import { activate as activateProductionEntry } from "./extensionEntry";
import exampleLibrary from "../../test/fixtures/issue-1760/library.nui?raw";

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
  ] as const)("#1956 handles the Source caret after actual Canvas extraction (%s)", async (_, newline, state, collision: boolean = false) => {
    const expectedInstance = collision ? "Extracted2" : "Extracted";
    const expectedModule = collision ? "Extracted2Module" : "ExtractedModule";
    const declaration = `instance ${expectedInstance} = ${expectedModule}()`;
    const comment = "// Keep this example: instance Extracted2 = Extracted2Module()";
    const source = [
      "nui 1", "", "module Stamp() {", "  namespace Body {",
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

    mocks.activeTabInput = canvasTabInputFor();
    expect(host.navigateCanvasToSourceOffset(endpoint, 0)).toEqual({ accepted: true });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({
      type: "canvasNavigationRequest",
      requestId: expect.any(Number),
      normalizedSourceOffset: 0,
      documentVersion: document.version
    });
  });

  it("#3147 classifies a pending native Canvas edit as retryable", async () => {
    const { document, editor, panel, host, endpoint } = await prepareExtractCanvasHost();
    const handler=messageHandlerFor(panel);
    let finish!: (value: boolean) => void;
    editor.edit.mockImplementationOnce(()=>new Promise<boolean>(resolve=>{finish=resolve;}));
    const running=handler({type:"canvasCommit",operationId:1,expectedDocumentVersion:document.version,sourceText:document.getText()+"\n// pending"});
    await vi.waitFor(()=>expect(editor.edit).toHaveBeenCalledTimes(1));
    expect(host.navigateCanvasToSourceOffset(endpoint, 0)).toEqual({ accepted:false,retryable:true });
    finish(false);
    await running;
    expect(panel.reveal).not.toHaveBeenCalled();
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
          ...endpoint,
          panel: sourceTestPanel(trackMock(vi.fn<Parameters<typeof sourceTestPanel>[0]>()), trackMock(vi.fn<NonNullable<Parameters<typeof sourceTestPanel>[1]>>()))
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
      diagnosticsStateFor: trackMock(vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 }))),
      onDiagnosticsChanged: trackMock(vi.fn()),
      languageSemanticSnapshotFor: trackMock(vi.fn(async () => semanticSnapshot))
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
      "  line Edge = segment(start: (x, 0), end: (x, 20))", "  export { Edge: Edge }", "}"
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

  it.each(["superseded", "caret moved", "Source edited"] as const)("#1809 ignores stale navigation while Canvas rehydrates: %s", withRegisteredHostProof(async outcome => {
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
  }));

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

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
  });

  it("reports source analysis unavailable for a fatal exact-current source without opening Canvas", () => {
    const source = "nui 1\npoint Broken = coordinate(";
    const document = documentFor("/tmp/reveal-fatal.nui", "file:///tmp/reveal-fatal.nui", source);
    const editor = editorFor(document);
    editor.selection.active = { line: 1, character: 8 };
    setup(false, editor, [document]);

    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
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
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "replaceTextDocument",
      hoverSourceGeneration: expect.any(Number),
      imageResources: {},
      sourceText: source,
      documentVersion: 1,
      hostDocumentUri: String(canonicalVscodeDocumentId(document.uri))
    }));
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
    mocks.activeTabInput = canvasTabInputFor(documentA);
    await publishSingleNativeDefinitionSelection(panelA, documentA, "point-a");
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
      diagnosticsStateFor: trackMock(vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 }))),
      onDiagnosticsChanged: trackMock(vi.fn()),
      canvasSourceDefinitionFor: trackMock(vi.fn()).mockResolvedValue({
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

    await publishSingleNativeDefinitionSelection(panel, rootDocument, "dependency-runtime");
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
      preview: false
    }));
    expect(mocks.showTextDocument.mock.lastCall?.[1]).not.toHaveProperty("selection");
    expect(targetEditor.selection.active).toMatchObject(targetStart);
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
      diagnosticsStateFor: trackMock(vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 }))),
      onDiagnosticsChanged: trackMock(vi.fn()),
      canvasSourceDefinitionFor: trackMock(vi.fn()).mockResolvedValue({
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

    await publishSingleNativeDefinitionSelection(panel, rootDocument, "dependency-runtime");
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
      preview: false
    }));
    expect(mocks.showTextDocument.mock.lastCall?.[1]).not.toHaveProperty("selection");
    expect(targetEditor.selection.active).toMatchObject(targetStart);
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
      diagnosticsStateFor: trackMock(vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 }))),
      onDiagnosticsChanged: trackMock(vi.fn()),
      canvasSourceDefinitionFor: trackMock(vi.fn()).mockResolvedValue(qualified ? {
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
      await publishSingleNativeDefinitionSelection(panel, root, "destination");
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
    expect(mocks.showTextDocument.mock.lastCall?.[1]).not.toHaveProperty("selection");
    expect(targetEditor.selection.active).toMatchObject(start);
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
      const resolveDefinition = trackMock(vi.fn(() => new Promise<{ handled: false }>(resolve => {
        completions.push(() => resolve({ handled: false }));
      })));
      mocks.multiDocumentHost = {
        diagnosticsStateFor: trackMock(vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 }))),
        onDiagnosticsChanged: trackMock(vi.fn()),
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
      const navigate = async (name: "Old" | "New") => {
        await publishSingleNativeDefinitionSelection(panel, doc, name, name === "Old" ? 1 : 2);
        commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
        const request = [...panel.webview.postMessage.mock.calls].reverse().find(([m]) => m?.type === "canvasSourceDefinitionRequest")?.[0] as { requestId: number };
        const from = source.indexOf(name);
        return messageHandlerFor(panel)({
          type: "canvasSourceDefinitionResult", requestId: request.requestId, documentVersion: 1,
          runtimeElementId: name, range: { from, to: from + name.length }
        });
      };
      const old = navigate("Old");
      await vi.waitFor(() => expect(completions).toHaveLength(1));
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
      diagnosticsStateFor: trackMock(vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 }))),
      onDiagnosticsChanged: trackMock(vi.fn()),
      canvasSourceDefinitionFor: trackMock(vi.fn()).mockResolvedValue({ handled: false })
    };
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const handler = messageHandlerFor(panel);
    await publishSingleNativeDefinitionSelection(panel, document, "webview-local-runtime");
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
    expect(mocks.showTextDocument).toHaveBeenCalledWith(document, expect.objectContaining({ preserveFocus: false }));
    expect(mocks.showTextDocument.mock.lastCall?.[1]).not.toHaveProperty("selection");
    expect(editor.selection.active).toMatchObject(document.positionAt(range.from));
  });

  it("does not use a Webview range when the host owns the request without a target", async () => {
    const source = "nui 1\npoint Root = coordinate(x: 0, y: 0)";
    const document = documentFor("/tmp/source-definition-owned-no-target.nui", "file:///tmp/source-definition-owned-no-target.nui", source);
    const editor = editorFor(document);
    mocks.multiDocumentHost = {
      diagnosticsStateFor: trackMock(vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 }))),
      onDiagnosticsChanged: trackMock(vi.fn()),
      canvasSourceDefinitionFor: trackMock(vi.fn()).mockResolvedValue({ handled: true, value: undefined })
    };
    setup(false, editor, [document]);
    const panel = openPanelFor(editor);
    const requestRange = { from: source.indexOf("Root"), to: source.indexOf("Root") + "Root".length };

    await publishSingleNativeDefinitionSelection(panel, document, "graph-owned-runtime");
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
      diagnosticsStateFor: trackMock(vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 }))),
      onDiagnosticsChanged: trackMock(vi.fn()),
      canvasSourceDefinitionFor: trackMock(vi.fn()).mockResolvedValue({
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

    await publishSingleNativeDefinitionSelection(panel, document, graphRuntimeId);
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
    const revalidate = trackMock(vi.fn()).mockResolvedValueOnce(true).mockResolvedValue(state !== "stale dependency");
    mocks.multiDocumentHost = {
      diagnosticsStateFor: trackMock(vi.fn(() => ({ status: "current", owner: "local", documentVersion: 1, rootGeneration: 1 }))),
      onDiagnosticsChanged: trackMock(vi.fn()),
      canvasSourceDefinitionFor: trackMock(vi.fn()).mockResolvedValue({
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
    await publishSingleNativeDefinitionSelection(panel, document, "imported-runtime");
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
    const authoring = trackMock(vi.fn());
    const registerSpy = trackMock(vi.spyOn(canvasFreePointFeature, "registerVscodeCanvasFreePointAtPointerFeature"))
      .mockImplementation((...args) => {
        const feature = register(...args);
        const setPosition = feature.setExplicitSourceAuthoringPosition.bind(feature);
        trackMock(vi.spyOn(feature, "setExplicitSourceAuthoringPosition")).mockImplementation((...input) => {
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
        const state = await settled();
        await publishSingleNativeDefinitionSelection(panel!, doc, runtimeElementId, state.graphRevision);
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

    await publishSingleNativeDefinitionSelection(panel, document, "point-a", document.version);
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

    await publishSingleNativeDefinitionSelection(panel, document, "point-a", document.version);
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

  it("#3147 blocks navigation and Source Definition until the native edit settles", async () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const document = documentFor("/tmp/navigation-history.nui", "file:///tmp/navigation-history.nui", source);
    const editor = editorFor(document);
    editor.selection.active = { line: 1, character: 6 };
    setup(false, editor);
    const panel = openPanelFor(editor);
    const handler=messageHandlerFor(panel);
    let finish!: (value: boolean) => void;
    editor.edit.mockImplementationOnce(()=>new Promise<boolean>(resolve=>{finish=resolve;}));
    const running=handler({type:"canvasCommit",operationId:1,expectedDocumentVersion:document.version,sourceText:source+"\n// pending"});
    await vi.waitFor(()=>expect(editor.edit).toHaveBeenCalledTimes(1));
    panel.webview.postMessage.mockClear();
    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    commandHandlerFor("nuinuiCAD.revealInCanvas")?.();
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasSourceDefinitionRequest" }));
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasNavigationRequest" }));
    finish(false);
    await running;
    expect(panel.reveal).not.toHaveBeenCalled();
  });

  it("establishes the Rename caret only after a current native Canvas handoff", async () => {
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

    await publishSingleNativeDefinitionSelection(panel, document, "line-baseline");
    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const request = panel.webview.postMessage.mock.calls.find(([message]) => message?.type === "canvasSourceDefinitionRequest")?.[0] as { requestId: number };
    expect(request).toBeDefined();

    mocks.showTextDocument.mockImplementation(async (
      _document: TestDocument,
      options: { selection?: { start: MockPosition; end: MockPosition } }
    ) => {
      expect(options).not.toHaveProperty("selection");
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

    expect(mocks.showTextDocument).toHaveBeenCalledWith(document, expect.objectContaining({ preserveFocus: false }));
    const mainThreadPosition = editor.selection.active;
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
    mocks.activeTabInput = canvasTabInputFor();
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

    await publishSingleNativeDefinitionSelection(panel, document, "point-unnamed");
    commandHandlerFor("nuinuiCAD.goToSourceDefinition")?.();
    const request = panel.webview.postMessage.mock.calls.find(([message]) => message?.type === "canvasSourceDefinitionRequest")?.[0] as { requestId: number };
    expect(request).toBeDefined();

    mocks.showTextDocument.mockImplementation(async (
      _document: TestDocument,
      options: { selection?: { start: MockPosition; end: MockPosition } }
    ) => {
      expect(options).not.toHaveProperty("selection");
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
    expect(mocks.showTextDocument).toHaveBeenCalledWith(document, expect.objectContaining({ preserveFocus: false }));
    const mainThreadPosition = editor.selection.active;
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

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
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

  it("publishes the exact reserved name of a multiline direct export choice option", () => {
    const source = [
      "nui 1", "module Face() {", "  export {", "    const Mode: choice(", "      module,",
      "      other", "    ) = @module", "  }", "}", "instance FaceDraw = Face()"
    ].join("\n");
    const document = documentFor("/tmp/export-choice.nui", "file:///tmp/export-choice.nui", source);
    setup(false, null, [document]);

    const errors = ((collectionFor().entries.get(document.uri.toString()) ?? []) as Array<{
      code?: string; severity: number; range: { start: MockPosition; end: MockPosition };
    }>).filter(item => item.code === "reserved-module-identifier");
    const from = source.indexOf("module,", source.indexOf("choice("));
    expect(errors).toEqual([expect.objectContaining({
      severity: 0, range: { start: document.positionAt(from), end: document.positionAt(from + "module".length) }
    })]);
  });

  it("reports an incompatible :: curve at the exact native Source range", async () => {
    const source = [
      "nui 1", "module Strict(source: line) {", "  line Echo = from(source: source)", "}",
      "module Face() {", "  arc Target = arc(center: (0,0), radius: 5, start: 0, end: 90)",
      "  namespace Near {", "    line Target = segment(start: (0,0), end: (10,0))",
      "    instance Read = Strict(source: ::Target)", "  }", "}", "instance Draw = Face()"
    ].join("\n");
    const doc = documentFor("/tmp/module-body-strict-line.nui", "file:///tmp/module-body-strict-line.nui", source);
    setup(false, null, [doc]);
    const from = source.indexOf("::Target");
    const published = (collectionFor().entries.get(doc.uri.toString()) ?? []) as Array<{ code?: string; range: vscode.Range }>;
    expect(published).toContainEqual(expect.objectContaining({
      code: "module-geometry-type-mismatch", severity: 0,
      range: { start: doc.positionAt(from), end: doc.positionAt(from + "::Target".length) }
    }));
    const definitions = mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider;
    const rejected = await definitions.provideDefinition(doc as unknown as vscode.TextDocument,
      doc.positionAt(from + "::".length + 1) as unknown as vscode.Position, undefined as unknown as vscode.CancellationToken);
    expect(rejected).toBeUndefined();
  });

  it.each([1, 2, 3])("publishes exact static Module Group collision ranges and links (%i declarations)", (count) => {
    const declaringLine = "    line Mirrored = mirrorCopy(axis1: AxisA, axis2: AxisB, baseLines: [Edge])";
    const source = [
      "nui 1", "module Face() {",
      "  point AxisA = coordinate(x: 0, y: 0)", "  point AxisB = coordinate(x: 0, y: 10)",
      "  line Edge = segment(start: (2, 0), end: (5, 0))",
      "  namespace Near {", "    namespace Nested {", ...Array(count).fill(`  ${declaringLine}`), "    }", "  }",
      "  namespace Sibling {", declaringLine, "  }", "}",
      "example {", "  line Mirrored = segment(start: (10, 10), end: (11, 10))", "}"
    ].join("\n");
    const doc = documentFor("/tmp/module-group-collision.nui", "file:///tmp/module-group-collision.nui", source);
    setup(false, null, [doc]);
    const expected = [...source.matchAll(/line Mirrored/g)].slice(0, count).map(match => {
      const start = match.index + "line ".length;
      return { start: doc.positionAt(start), end: doc.positionAt(start + "Mirrored".length) };
    });
    const errors = ((collectionFor().entries.get(doc.uri.toString()) ?? []) as vscode.Diagnostic[])
      .filter(item => item.severity === 0);
    expect(errors.map(item => ({ code: item.code, range: item.range, links: item.relatedInformation?.map(({ location }) =>
      ({ uri: location.uri.toString(), range: location.range })) }))).toEqual(count === 1 ? [] : expected.map((range, index) => ({
      code: "source-namespace-collision", range,
      links: expected.filter((_, other) => index !== other).map(peer => ({ uri: doc.uri.toString(), range: peer }))
    })));
    const formal = compileDslDocument(source, { sourcePurpose: "formal-output", stagedRootScalarReferenceRoles: true });
    if (count === 1) expect(formal.document).not.toBeNull();
    else expect(formal.document).toBeNull();
  });

  it("does not warm typo suggestions when multi-document diagnostics republish the same version", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n");
    const document = documentFor("/tmp/duplicate-typo-diagnostics.nui", "file:///tmp/duplicate-typo-diagnostics.nui", source);
    const host = {
      diagnosticsStateFor: trackMock(vi.fn(() => null)),
      onDiagnosticsChanged: trackMock(vi.fn())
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

    for (const listener of [...mocks.multiDocumentDiagnosticsListeners]) listener(document.uri.toString());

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
        "  width: 1px,",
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
      diagnosticsStateFor: trackMock(vi.fn((document: TestDocument) => document === root ? diagnosticState : localState)),
      onDiagnosticsChanged: trackMock(vi.fn())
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
    for (const listener of [...mocks.multiDocumentDiagnosticsListeners]) listener(root.uri.toString());
    expect(collection.set).toHaveBeenLastCalledWith(dependency.uri, []);
  });

  it.each(["en", "ja"] as const)("#2751 publishes the localized import cycle and exact related range (%s)", async locale => {
    const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2751-"));
    const rootPath = join(folder, "a.nui");
    const dependencyPath = join(folder, "b.nui");
    const rootImport = 'import "./b.nui" as b';
    const dependencyImport = 'import "./a.nui" as a';
    const source = ["nui 1", "example {", `  ${rootImport}`, "}", ""].join("\n");
    const root = documentFor(rootPath, vscode.Uri.file(rootPath).toString(), source);
    root.languageId = "nui";
    const native = root as unknown as vscode.TextDocument;
    const rootUri = root.uri.toString();
    const dependencyUri = vscode.Uri.file(dependencyPath).toString();
    const host = createVscodeModuleMultiDocumentHost();
    let context: ReturnType<typeof contextFor> | undefined;
    try {
      await writeFile(rootPath, source);
      await writeFile(dependencyPath, `nui 1\n${dependencyImport}\n`);
      mocks.displayLanguage = locale;
      mocks.useRealCanonicalUris = true;
      mocks.multiDocumentHost = {
        diagnosticsStateFor: trackMock(vi.fn((document: TestDocument) => host.diagnosticsStateFor(document as unknown as vscode.TextDocument))),
        onDiagnosticsChanged: trackMock(vi.fn())
      };
      context = setup(false, editorFor(root), [root], undefined, () => host.start());
      await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({ status: "current", owner: "multi-document" }));
      for (const listener of [...mocks.multiDocumentDiagnosticsListeners]) listener(rootUri);
      const rows = ((collectionFor().entries.get(rootUri) ?? []) as vscode.Diagnostic[]).filter(row => row.code === "import-cycle");
      const chain = `${rootUri} -> ${dependencyUri} -> ${rootUri}`;
      expect(rows).toEqual([expect.objectContaining({
        severity: vscode.DiagnosticSeverity.Error,
        message: locale === "ja" ? `import cycleを検出しました: ${chain}。` : `An import cycle was detected: ${chain}.`,
        range: new vscode.Range(new vscode.Position(2, 0), new vscode.Position(2, 2 + rootImport.length)),
        relatedInformation: [expect.objectContaining({
          location: expect.objectContaining({
            uri: expect.objectContaining({ toString: expect.any(Function) }),
            range: new vscode.Range(new vscode.Position(1, 0), new vscode.Position(1, dependencyImport.length))
          })
        })]
      })]);
      expect(rows[0]?.relatedInformation?.[0]?.location.uri.toString()).toBe(dependencyUri);
    } finally {
      for (const entry of context?.subscriptions ?? []) entry.dispose();
      host.dispose();
      await rm(folder, { recursive: true, force: true });
    }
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
        diagnosticsStateFor: trackMock(vi.fn((document: TestDocument) => host.diagnosticsStateFor(document as unknown as vscode.TextDocument))),
        onDiagnosticsChanged: trackMock(vi.fn())
      };
      context = setup(false, editor, [root], undefined, () => host.start());
      const byUri = collectionFor().entries;
      const diagnosticsFor = (uri: string): readonly vscode.Diagnostic[] => (byUri.get(uri) ?? []) as vscode.Diagnostic[];
      const publish = () => {
        for (const listener of [...mocks.multiDocumentDiagnosticsListeners]) listener(openedUri);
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
      for (const listener of [...mocks.documentSaveListeners]) listener(root);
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
      "  line Side = segment(",
      "    start: (0, 0),",
      "    end: (10, 10),",
      "  )",
      "  export { Side: Side }",
      "}"
    ].join("\n");
    const rootSourceFor = (origin: "A::P" | "Q" | "MissingOrigin", exportName: "Side" | "Missing" = "Side") => [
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
      "group ASet = A::*",
      "layout Layout {",
      `  place ASet(origin: ${origin}, at: (0, 0))`,
      "}"
    ].join("\n");
    await writeFile(libraryPath, librarySource);
    let sourceText = rootSourceFor("A::P");
    const root = documentFor(rootPath, `file://${rootPath}`, sourceText);
    const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
    const host = createVscodeModuleMultiDocumentHost(registry, true);
    mocks.multiDocumentHost = {
      diagnosticsStateFor: trackMock(vi.fn((document: TestDocument) => host.diagnosticsStateFor(document as unknown as import("vscode").TextDocument))),
      onDiagnosticsChanged: trackMock(vi.fn())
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
      for (const listener of [...mocks.multiDocumentDiagnosticsListeners]) listener(root.uri.toString());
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
      context = setup(false, null, [root], undefined, () => { registry.start(); host.start(); },
        (context, focus) => { context.subscriptions.push(registry); activate(context, focus, registry); });
      const initial = await currentStateFor(1);
      publishCurrent();
      expect(initial.snapshot.diagnostics).toEqual([]);
      expect(sourceDiagnostics()).toEqual([]);
      expect((await host.languageSemanticSnapshotFor(root as unknown as import("vscode").TextDocument))?.compiled.document).not.toBeNull();

      // Placement origins are independent of the selected geometry set.
      const externalOrigin = await edit(rootSourceFor("Q"), 2);
      expect(externalOrigin.snapshot.diagnostics).toEqual([]);
      expect(externalOrigin.snapshot.compiled?.document).not.toBeNull();
      const invalid = await edit(rootSourceFor("MissingOrigin"), 3);
      const placeDiagnostics = sourceDiagnostics();
      expect(invalid.snapshot.diagnostics.map(({ code }) => code)).toEqual(["place-origin-unresolved"]);
      expect(placeDiagnostics).toHaveLength(1);
      expect(placeDiagnostics[0]).toMatchObject({
        code: "place-origin-unresolved",
        severity: 0,
        source: "nuinuiCAD",
        range: { start: { line: 16 } }
      });
      expect(invalid.snapshot.compiled?.document ?? null).toBeNull();
      expect(mocks.diagnosticCollections.find(({ name }) => name === "nuinuiCAD surface feedback")?.entries.has(root.uri.toString())).toBe(false);

      const recovered = await edit(rootSourceFor("A::P"), 4);
      expect(recovered.snapshot.diagnostics).toEqual([]);
      expect(sourceDiagnostics()).toEqual([]);
      expect((await host.languageSemanticSnapshotFor(root as unknown as import("vscode").TextDocument))?.compiled.document).not.toBeNull();

      const undefinedExport = await edit(rootSourceFor("A::P", "Missing"), 5);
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

      const bothErrors = await edit(rootSourceFor("MissingOrigin", "Missing"), 6);
      expect(bothErrors.snapshot.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "module-undefined-export", severity: "error" }),
        expect.objectContaining({ code: "place-origin-unresolved", severity: "error" })
      ]));
      expect(sourceDiagnostics()).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "module-undefined-export", severity: 0 }),
        expect.objectContaining({ code: "place-origin-unresolved", severity: 0 })
      ]));
      expect(bothErrors.snapshot.compiled?.document ?? null).toBeNull();

      const missingStyle = (source: string) => source.replace("point P = coordinate", "point P[MissingStyle] = coordinate").split("\nlayout Layout")[0]!;
      const invalidStyle = await edit(missingStyle(rootSourceFor("A::P")), 7);
      expect(invalidStyle.snapshot.compiled?.document ?? null).toBeNull();
      expect(sourceDiagnostics()).toMatchObject([{ code: "undefined-drawing-style", severity: 0, range: { start: { line: 11 } } }]);

      const styleAndExport = await edit(missingStyle(rootSourceFor("A::P", "Missing")), 8);
      expect(styleAndExport.snapshot.compiled?.document ?? null).toBeNull();
      const styleAndExportErrors = sourceDiagnostics().filter(item => item.severity === 0);
      expect(styleAndExportErrors).toHaveLength(2);
      expect(styleAndExportErrors).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "undefined-drawing-style", range: expect.objectContaining({ start: expect.objectContaining({ line: 11 }) }) }),
        expect.objectContaining({ code: "module-undefined-export", range: expect.objectContaining({ start: expect.objectContaining({ line: 6 }) }) })
      ]));
      const bothRecovered = await edit(rootSourceFor("A::P"), 9);
      expect(bothRecovered.snapshot.compiled?.document).not.toBeNull();
      expect(sourceDiagnostics()).toEqual([]);

      for (const [index, { declaration, token, code }] of [
        { declaration: "print Pages(layout: Layout, layers: [default], paper: a4, overlap: 200)", token: "200", code: "print-overlap-too-large" },
        { declaration: "svg PreviewSvg(layout: Layout, layers: [missing])", token: "missing", code: "output-layer-reference-undefined" },
        { declaration: "svg PreviewSvg(\n  layout: Layout,\n  layers: [missing],\n)", token: "missing", code: "output-layer-reference-undefined" }
      ].entries()) {
        const nextSource = rootSourceFor("A::P") + "\n" + declaration;
        const invalidOutput = await edit(nextSource, 10 + index);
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
    const source = sourceFor("#eeeeee");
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
      message: "Fixed style color #eeeeee has low contrast against the current Canvas background.",
      range: {
        start: { line: 2, character: "  color: ".length },
        end: { line: 2, character: "  color: #eeeeee".length }
      }
    });
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "canvasWarning" }));
  });

  it("compares a root fixed color to an imported label's saved backdrop", async () => {
    const directory = realpathSync(await mkdtemp(join(tmpdir(), "nui-2416-contrast-")));
    const rootPath = join(directory, "root.nui");
    const labelPath = join(directory, "label.nui");
    const unrelatedRootPath = join(directory, "unrelated-root.nui");
    const unrelatedLabelPath = join(directory, "unrelated-label.nui");
    const root = [
      "nui 1", 'import "./label.nui" as labels',
      "style Ink {", "  color: #FFFFFF,", "}",
      "instance I[Ink] = labels::Plate()",
      "line Control[Ink] = segment(start: (0, 0), end: (0, 12))",
    ].join("\n");
    const library = [
      "nui 1", "export module Plate() {",
      "  style Paper {", "    background: #FFFFFF,", "  }",
      '  text Caption[Paper] = label(text: "Text", anchor: (0, 0), size: 4)',
      "}",
    ].join("\n");
    const document = documentFor(rootPath, `file://${rootPath}`, root);
    document.languageId = "nui";
    const hostDocument = document as unknown as vscode.TextDocument;
    const unrelatedRoot = root.replace("./label.nui", "./unrelated-label.nui");
    const unrelatedDocument = documentFor(unrelatedRootPath, `file://${unrelatedRootPath}`, unrelatedRoot);
    unrelatedDocument.languageId = "nui";
    const unrelatedHostDocument = unrelatedDocument as unknown as vscode.TextDocument;
    const editor = editorFor(document);
    const registry = createOpenDocumentAnalysisRegistry();
    const host = createVscodeModuleMultiDocumentHost(registry, true);
    let panel: TestPanel | undefined;
    try {
      await writeFile(rootPath, root);
      await writeFile(labelPath, library);
      await writeFile(unrelatedRootPath, unrelatedRoot);
      await writeFile(unrelatedLabelPath, library);
      setup(false, editor, [document], undefined, () => host.start(),
        (context, focus) => activate(context, focus, registry));
      panel = openPanelFor(editor);
      await messageHandlerFor(panel)({ type: "webviewReady" });
      await vi.waitFor(() => {
        const state = host.diagnosticsStateFor(hostDocument);
        expect(state).toMatchObject({ status: "current", owner: "multi-document" });
        if (state.status !== "current" || state.owner !== "multi-document") return;
        expect(state.snapshot.compiled?.document?.elements).toEqual(expect.arrayContaining([
          expect.objectContaining({ name: "Caption", type: "text" }),
        ]));
      });
      await synchronizeCanvasTheme(panel, document.version, "#111111");
      const collection = mocks.diagnosticCollections[0]!;
      const latestRootWarnings = () => {
        const call = collection.set.mock.calls.findLast(([uri]) => String(uri) === document.uri.toString());
        const diagnostics = call?.[1] as Array<{ code?: string; message: string; range: unknown }> | undefined;
        return diagnostics?.filter(({ code }) => code === "style-fixed-color-low-contrast") ?? [];
      };
      expect(latestRootWarnings()).toMatchObject([{
        message: expect.stringContaining("Caption"),
        range: { start: { line: 3, character: 9 }, end: { line: 3, character: 16 } },
      }]);
      // The VS Code watcher callback returns void. Observe and await the real
      // host operation it starts instead of polling for a generation change.
      const lifecycle = host as unknown as {
        savedFileChanged(uri: vscode.Uri, kind: "change"): Promise<void>;
        readSavedSnapshot(uri: vscode.Uri): Promise<DependencySavedSourceSnapshot>;
        retireRootStates(rootIds: readonly ReturnType<typeof canonicalVscodeDocumentId>[]): void;
        activateRoot(document: vscode.TextDocument): Promise<void>;
      };
      mocks.textDocuments.push(unrelatedDocument);
      emitDocumentOpen(unrelatedDocument);
      await lifecycle.activateRoot(unrelatedHostDocument);
      const rootState = host.diagnosticsStateFor(hostDocument);
      const unrelatedState = host.diagnosticsStateFor(unrelatedHostDocument);
      if (rootState.status !== "current" || rootState.owner !== "multi-document" ||
          unrelatedState.status !== "current" || unrelatedState.owner !== "multi-document") {
        throw new Error("Expected current graphs for the affected and unrelated roots");
      }
      const labelUri = vscode.Uri.file(labelPath);
      const labelId = canonicalVscodeDocumentId(labelUri);
      const beforeFingerprint = savedSourceFingerprintFromHost(
        `sha256:${createHash("sha256").update(library).digest("hex")}`
      );
      expect(rootState.snapshot.graph.dependencyFingerprints.get(labelId)).toBe(beforeFingerprint);
      expect(unrelatedState.snapshot.graph.dependencyFingerprints.has(labelId)).toBe(false);

      const changes = trackMock(vi.spyOn(lifecycle, "savedFileChanged"));
      const retire = trackMock(vi.spyOn(lifecycle, "retireRootStates"));
      const activateSavedRoot = trackMock(vi.spyOn(lifecycle, "activateRoot"));
      const notify = mocks.savedFileWatchers.at(-1)?.change;
      if (!notify) throw new Error("Expected saved file change watcher");
      const notifyAndGetSettlement = (call: number): Promise<void> => {
        notify(labelUri);
        expect(changes).toHaveBeenNthCalledWith(call, labelUri, "change");
        return changes.mock.results[call - 1]!.value;
      };

      const initialWarnings = latestRootWarnings();
      await notifyAndGetSettlement(1);
      expect(retire).not.toHaveBeenCalled();
      expect(activateSavedRoot).not.toHaveBeenCalled();
      expect(host.diagnosticsStateFor(hostDocument).rootGeneration).toBe(rootState.rootGeneration);
      expect(host.diagnosticsStateFor(unrelatedHostDocument).rootGeneration).toBe(unrelatedState.rootGeneration);
      expect(latestRootWarnings()).toEqual(initialWarnings);

      const changedLibrary = library.replace("#FFFFFF", "#111111");
      const changedFingerprint = savedSourceFingerprintFromHost(
        `sha256:${createHash("sha256").update(changedLibrary).digest("hex")}`
      );
      await writeFile(labelPath, changedLibrary);
      const readSavedSnapshot = lifecycle.readSavedSnapshot.bind(lifecycle);
      let releaseRead!: () => void;
      const holdRead = new Promise<void>(resolve => { releaseRead = resolve; });
      let capturedRead!: (snapshot: DependencySavedSourceSnapshot) => void;
      let rejectRead!: (error: unknown) => void;
      const observedRead = new Promise<DependencySavedSourceSnapshot>((resolve, reject) => {
        capturedRead = resolve;
        rejectRead = reject;
      });
      trackMock(vi.spyOn(lifecycle, "readSavedSnapshot")).mockImplementationOnce(async uri => {
        try {
          const snapshot = await readSavedSnapshot(uri);
          capturedRead(snapshot);
          await holdRead;
          return snapshot;
        } catch (error) {
          rejectRead(error);
          throw error;
        }
      });
      const settlement = notifyAndGetSettlement(2);
      try {
        const observed = await Promise.race([observedRead, settlement.then(() => {
          throw new Error("Saved file watcher completed without reading the changed file");
        })]);
        expect(observed).toMatchObject({ documentId: labelId, savedSourceFingerprint: changedFingerprint });
        expect(retire).not.toHaveBeenCalled();
        expect(activateSavedRoot).not.toHaveBeenCalled();
        expect(host.diagnosticsStateFor(hostDocument).rootGeneration).toBe(rootState.rootGeneration);
        expect(latestRootWarnings()).toEqual(initialWarnings);
      } finally {
        releaseRead();
        await settlement;
      }

      expect(retire).toHaveBeenCalledExactlyOnceWith([canonicalVscodeDocumentId(hostDocument.uri)]);
      expect(activateSavedRoot).toHaveBeenCalledExactlyOnceWith(hostDocument);
      const current = host.diagnosticsStateFor(hostDocument);
      expect(current).toMatchObject({ status: "current", owner: "multi-document" });
      expect(current.rootGeneration).toBeGreaterThan(rootState.rootGeneration);
      if (current.status !== "current" || current.owner !== "multi-document") {
        throw new Error("Expected the rebuilt root to have a current graph");
      }
      expect(current.snapshot.graph.dependencyFingerprints.get(labelId)).toBe(changedFingerprint);
      expect(host.diagnosticsStateFor(unrelatedHostDocument).rootGeneration).toBe(unrelatedState.rootGeneration);
      expect(latestRootWarnings()).toEqual([]);
    } finally {
      panel?.dispose();
      host.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("preserves the exact fixed-color token range for CRLF Source documents", async () => {
    const source = sourceFor("#eeeeee").replace(/\n/g, "\r\n");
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
      end: { line: 2, character: "  color: #eeeeee".length }
    });
  });

  it("reevaluates low-to-high and high-to-low only after fresh publication for the new document version", async () => {
    const document = documentFor(
      "/tmp/contrast-edit.nui",
      "file:///tmp/contrast-edit.nui",
      sourceFor("#eeeeee")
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
    document.setSourceText(sourceFor("#eeeeee"));
    emitDocumentChange(document);
    expect(warningCodesFor(collection)).not.toContain("style-fixed-color-low-contrast");
    await synchronizeCanvasTheme(panel, 3, "#ffffff");
    expect(warningCodesFor(collection)).toContain("style-fixed-color-low-contrast");
  });

  it("rejects stale and wrong-session background publications", async () => {
    const document = documentFor("/tmp/contrast-stale.nui", "file:///tmp/contrast-stale.nui", sourceFor("#eeeeee"));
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
    const document = documentFor("/tmp/contrast-theme.nui", "file:///tmp/contrast-theme.nui", sourceFor("#eeeeee"));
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
    const document = documentFor("/tmp/contrast-no-canvas.nui", "file:///tmp/contrast-no-canvas.nui", sourceFor("#eeeeee"));
    setup(false, null, [document]);

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
    expect(warningCodesFor(mocks.diagnosticCollections[0]!)).not.toContain("style-fixed-color-low-contrast");
  });
});

describe("VS Code native completion lifecycle", () => {
  it("registers the provider with the requested selector, triggers, and lifecycle disposable", () => {
    const context = setup(false, null, []);
    const registration = mocks.completionRegistrations[0]!;

    expect(registration.selector).toEqual({ language: "nui", scheme: "file" });
    expect(registration.triggerCharacters).toEqual(["@", ".", ":", "=", "(", ",", "[", "{", "#"]);
    expect(context.subscriptions).toContain(registration.disposable);
  });

  it("shares the URI-scoped analysis session and does not start Rust for completion", () => {
    const document = documentFor(
      "/tmp/completion.nui",
      "file:///tmp/completion.nui",
      "nui 1\nconst value: number = ab"
    );
    const fromSource = trackMock(vi.spyOn(AutomationDocument, "fromSource"));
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

    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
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
      "namespace A {",
      "  point P = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n");
    const sourceB = "// one\n// two\n";
    const documentA = documentFor("/tmp/folding-a.nui", "file:///tmp/folding-a.nui", sourceA);
    const documentB = documentFor("/tmp/folding-b.nui", "file:///tmp/folding-b.nui", sourceB);
    const fromSource = trackMock(vi.spyOn(AutomationDocument, "fromSource"));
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
    const invalidateDocument = trackMock(vi.spyOn(provider, "invalidateDocument"));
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

  it("finds the exact named transformCopy part from every character of a direct export RHS", async () => {
    const source = [
      "nui 1",
      ...["First", "Second"].flatMap(name => [
        `module ${name}() {`,
        "  line Rail = segment(start: (0,0), end: (30,0))",
        "  transformCopy Placed(startPoint: (0,0), endPoint: (8,4), parts: [Outline: Rail])",
        "  point Read = offset(from: Placed.Outline#end, dx: 1, dy: 2)",
        "  extract Trim(source: Rail, parts: [Edge: start..end])",
        "  export { outline: Placed.Outline, tip: Placed.Outline#end, strip: Trim.Edge, Line: Rail }",
        "}"
      ]),
      "instance Demo = First()",
      "point Outside = offset(from: Demo.tip, dx: 1, dy: 2)"
    ].join("\n");
    const doc = documentFor("/tmp/copy-export-definition.nui", "file:///tmp/copy-export-definition.nui", source);
    setup(false, null, [doc]);
    const provider = mocks.definitionRegistrations[0]!.provider as {
      provideDefinition: (document: TestDocument, position: ReturnType<TestDocument["positionAt"]>, token: undefined) =>
        vscode.DefinitionLink[] | undefined | Promise<vscode.DefinitionLink[] | undefined>;
    };
    const at = async (offset: number) => (await provider.provideDefinition(doc, doc.positionAt(offset), undefined))?.[0];
    for (const name of ["First", "Second"]) {
      const start = source.indexOf(`module ${name}`);
      const part = source.indexOf("Outline:", start);
      const block = source.indexOf("export {", start);
      for (const key of ["outline:", "tip:"]) {
        const label = source.indexOf(key, block);
        const rhs = source.indexOf("Placed.Outline", label);
        for (let offset = rhs; offset < rhs + "Placed.Outline".length; offset++) {
          const link = await at(offset);
          expect(link?.targetSelectionRange?.start).toEqual(doc.positionAt(part));
          expect(link?.targetSelectionRange?.end).toEqual(doc.positionAt(part + "Outline".length));
          expect(link?.originSelectionRange?.start).toEqual(doc.positionAt(rhs));
          expect(link?.originSelectionRange?.end).toEqual(doc.positionAt(rhs + "Placed.Outline".length));
        }
        expect(await at(label + 1)).toBeUndefined();
      }
      const trim = source.indexOf("Trim.Edge", block);
      expect(await at(trim + 1)).toBeUndefined();
      expect((await at(trim + "Trim.".length + 1))?.targetSelectionRange?.start).toEqual(doc.positionAt(source.indexOf("Edge:", start)));
      const ordinary = source.indexOf("Line: Rail", block) + "Line: ".length;
      expect((await at(ordinary + 1))?.targetSelectionRange?.start).toEqual(doc.positionAt(source.indexOf("Rail =", start)));
      const use = source.indexOf("Placed.Outline#end", start);
      expect((await at(use + "Placed.".length + 1))?.targetSelectionRange?.start).toEqual(doc.positionAt(part));
    }
    expect((await at(source.indexOf("Demo.tip") + "Demo.".length + 1))?.targetSelectionRange?.start)
      .toEqual(doc.positionAt(source.indexOf("tip:")));
  });

  it("binds :: to the authored body point in registered Definition and References", async () => {
    const source = [
      "nui 1",
      "point top = coordinate(x: 30, y: 0)",
      "module Small(base: point) {",
      "point N = offset(from: base, dx: 1, dy: 2)",
      "export { N }", "}",
      ...["First", "Second"].flatMap((name, index) => [
        `module ${name}() {`,
        `  point top = coordinate(x: ${index + 5}, y: 0)`,
        "  namespace notch {",
        "    instance top = Small(base: ::top)",
        "    point Read = offset(from: top.N, dx: 0, dy: 0)", "  }",
        "  export { top: ::top }", "}"
      ]),
      "instance Face = First()",
      "point Outside = offset(from: Face.top, dx: 1, dy: 2)"
    ].join("\n");
    const doc = documentFor("/tmp/module-body-point.nui", "file:///tmp/module-body-point.nui", source);
    setup(false, null, [doc]);
    const definitions = mocks.definitionRegistrations[0]!.provider as {
      provideDefinition: (document: TestDocument, position: ReturnType<TestDocument["positionAt"]>, token: undefined) =>
        vscode.DefinitionLink[] | undefined | Promise<vscode.DefinitionLink[] | undefined>;
    };
    const references = mocks.referenceRegistrations[0]!.provider as {
      provideReferences: (document: TestDocument, position: ReturnType<TestDocument["positionAt"]>,
        context: { includeDeclaration: boolean }, token: undefined) =>
        vscode.Location[] | undefined | Promise<vscode.Location[] | undefined>;
    };
    const renames = mocks.renameRegistrations[0]!.provider as {
      provideRenameEdits: (document: TestDocument, position: ReturnType<TestDocument["positionAt"]>,
        newName: string, token: undefined) => { replacements: Array<{ range: unknown; replacement: string }> } |
        Promise<{ replacements: Array<{ range: unknown; replacement: string }> }>;
    };
    const first = source.indexOf("module First");
    const second = source.indexOf("module Second");
    const at = (offset: number) => doc.positionAt(offset);
    for (const owner of [first, second]) {
      const declaration = source.indexOf("top =", owner);
      const argument = source.indexOf("::top", owner) + "::".length;
      const publicName = source.indexOf("top:", source.indexOf("export {", argument));
      const rhs = source.indexOf("::top", publicName) + "::".length;
      for (const terminal of [argument, rhs]) {
        const link = (await definitions.provideDefinition(doc, at(terminal + 1), undefined))?.[0];
        expect(link?.targetSelectionRange?.start).toEqual(at(declaration));
        expect(link?.targetSelectionRange?.end).toEqual(at(declaration + 3));
        const found = await references.provideReferences(doc, at(terminal + 1), { includeDeclaration: true }, undefined);
        expect(found?.map(item => item.range.start), JSON.stringify(found?.map(item=>item.range.start))).toEqual([at(declaration), at(argument), at(rhs)]);
      }
      const edit = await renames.provideRenameEdits(doc, at(rhs + 1), "Anchor", undefined);
      expect(edit.replacements.map(item => ({ range: item.range, text: item.replacement }))).toEqual(
        [declaration, argument, rhs].map(start => ({ range: { start: at(start), end: at(start + 3) }, text: "Anchor" }))
      );
    }
    const external = source.indexOf("Face.top") + "Face.".length;
    const link = (await definitions.provideDefinition(doc, at(external + 1), undefined))?.[0];
    expect(link?.targetSelectionRange?.start).toEqual(at(source.indexOf("top: ::", first)));
  });

  it("binds the deep Group's :: curve argument and export to the same authored curve", async () => {
    const name = "head_dart_lower";
    const source = [
      "nui 1", `line ${name} = segment(start: (80,90), end: (90,90))`,
      ...["First", "Second"].flatMap(owner => [
        `module ${owner}() {`,
        `  curve ${name} = bezier(start: (0,0), end: (10,0), startAngle: 0, startLength: 2, endAngle: 180, endLength: 2)`,
        "  namespace Outer {", "    namespace Deep {",
        `      line ${name} = segment(start: I, end: (30,10))`,
        "      line Axis = segment(start: (5,-5), end: (5,5))",
        `      point I = intersection(line1: ::${name}, line2: Axis, index: 0, extensions: false)`,
        "    }", "  }", `  export { Wire: ::${name} }`, "}"
      ]),
      "instance Face = First()", "point Read = offset(from: Face.Wire#start, dx: 0, dy: 0)"
    ].join("\n");
    const doc = documentFor("/tmp/module-body-geometry.nui", "file:///tmp/module-body-geometry.nui", source);
    setup(false, null, [doc]);
    const at = (offset: number) => doc.positionAt(offset);
    const native = doc as unknown as vscode.TextDocument;
    const position = (offset: number) => at(offset) as unknown as vscode.Position;
    const token = undefined as unknown as vscode.CancellationToken;
    const definitions = mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider;
    const references = mocks.referenceRegistrations[0]!.provider as vscode.ReferenceProvider;
    const renames = mocks.renameRegistrations[0]!.provider as vscode.RenameProvider;
    for (const owner of ["First", "Second"]) {
      const start = source.indexOf(`module ${owner}`);
      const declaration = source.indexOf(`curve ${name}`, start) + "curve ".length;
      const argument = source.indexOf(`::${name}`, declaration) + "::".length;
      const rhs = source.indexOf(`::${name}`, argument) + "::".length;
      for (const terminal of [argument, rhs]) {
        const result = await definitions.provideDefinition(native, position(terminal + 1), token) as vscode.DefinitionLink[] | undefined;
        expect(result?.[0]?.targetSelectionRange).toEqual({ start: at(declaration), end: at(declaration + name.length) });
        const found = await references.provideReferences(native, position(terminal + 1), { includeDeclaration: true }, token);
        expect(found?.map(item => item.range.start), JSON.stringify(found?.map(item=>item.range.start))).toEqual([at(declaration), at(argument), at(rhs)]);
      }
      const edit = await renames.provideRenameEdits(native, position(rhs + 1), "CurveRoot", token) as unknown as {
        replacements: Array<{ range: unknown; replacement: string }>;
      };
      expect(edit.replacements.map(item => [item.range, item.replacement])).toEqual([declaration, argument, rhs].map(offset => [
        { start: at(offset), end: at(offset + name.length) }, "CurveRoot"
      ]));
    }
    const caller = source.indexOf("Face.Wire") + "Face.".length;
    const result = await definitions.provideDefinition(native, position(caller + 1), token) as vscode.DefinitionLink[] | undefined;
    expect(result?.[0]?.targetSelectionRange?.start).toEqual(at(source.indexOf("Wire: ::")));
  });

  it("shares the diagnostic session for definition lookup without Canvas or Rust", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const document = documentFor("/tmp/definition.nui", "file:///tmp/definition.nui", source);
    const fromSource = trackMock(vi.spyOn(AutomationDocument, "fromSource"));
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
    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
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
    const fromSource = trackMock(vi.spyOn(AutomationDocument, "fromSource"));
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
    expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();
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

it.each([0, 1000])("#2105 registered provider filters the five target-dependent actions (%i extra statements)", async (extra) => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2105-"));
  const path = join(folder, "pattern.nui");
  const source = [
    "nui 1", "// plain comment", "const width: number = 10",
    "point Alpha = coordinate(x: 0, y: 0)", "point Beta = coordinate(x: 20, y: 0)",
    "point Dep = coordinate(x: width, y: 0)", "point Use = offset(from: Alpha, dx: 1, dy: 0)",
    "module Stamp() {", "  point Anchor = coordinate(x: 2, y: 3)", "}", "instance Copy = Stamp()",
    ...Array.from({ length: extra }, (_, i) => `point Unrelated${i} = coordinate(x: 1, y: 0)`), ""
  ].join("\n");
  const doc = documentFor(path, `file://${path}`, source);
  doc.languageId = "nui";
  const editor = editorFor(doc);
  let handle: ReturnType<typeof setup> | undefined;
  let compilerEntries = 0;
  setDslCompilerEntryObserverForTest(() => { compilerEntries += 1; });
  const work = () => ({
    compiles: compilerEntries,
    sessions: observationInstrumentation.languageSessions.length,
    rust: mocks.rustProcesses.reduce((total, process) => total + process.request.mock.calls.length, 0)
  });
  const ids = {
    E: "nuinuiCAD.extractModule", I: "nuinuiCAD.inlineModuleInstance", R: "nuinuiCAD.replaceGeometryReferences",
    X: "nuinuiCAD.convertPointToXYOffset", P: "nuinuiCAD.convertPointToAngleDistanceOffset"
  } as const;
  try {
    await writeFile(path, source);
    handle = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const document = doc as unknown as vscode.TextDocument;
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(document)).toMatchObject({
      status: "current", owner: "local", documentVersion: 1
    }));
    const provider = mocks.codeActionRegistrations.find(isNuiRefactorRegistration)!
      .provider as vscode.CodeActionProvider;
    const onlyFive = (triggerKind: vscode.CodeActionTriggerKind, only?: string, cancel = false) =>
      (provider.provideCodeActions(document, undefined as never,
        { diagnostics: [], triggerKind, only: only as unknown as vscode.CodeActionKind },
        { isCancellationRequested: cancel } as vscode.CancellationToken) as vscode.CodeAction[])
        .map(action => action.command?.command).filter(id => id && Object.values(ids).includes(id as never));
    const select = (from: number, to = from) => {
      const start = doc.positionAt(from);
      const end = doc.positionAt(to);
      editor.selection = { start, end, anchor: start, active: end };
      editor.selections = [editor.selection];
    };
    const invoke = vscode.CodeActionTriggerKind.Invoke;
    const automatic = vscode.CodeActionTriggerKind.Automatic;
    let sourceReads = 0;
    doc.onGetText = () => { sourceReads += 1; };
    const readsWhile = (run: () => void) => {
      const before = sourceReads;
      run();
      return sourceReads - before;
    };
    for (const [token, at, expected] of [
      ["nui 1", 1, []], ["plain comment", 2, []], ["width:", 1, [ids.E]], ["x: width", 4, [ids.E]],
      ["Alpha = coordinate", 2, [ids.E, ids.X, ids.P]], ["x: 20", 4, [ids.E, ids.X, ids.P]],
      ["Use =", 1, [ids.E, ids.P]], ["from: Alpha", 7, [ids.E, ids.R, ids.P]], ["Copy = Stamp", 2, [ids.E, ids.I]]
    ] as const) {
      select(source.indexOf(token) + at);
      const beforeListing = work();
      expect.soft(readsWhile(() => expect.soft(onlyFive(invoke), token).toEqual(expected)), token).toBe(1);
      expect.soft(readsWhile(() => {
        expect.soft(onlyFive(automatic), token).toEqual([]);
        expect.soft(onlyFive(99 as vscode.CodeActionTriggerKind), token).toEqual([]);
        expect.soft(onlyFive(invoke, "quickfix"), token).toEqual([]);
      }), token).toBe(0);
      expect.soft(work(), token).toEqual(beforeListing);
    }
    select(source.indexOf("Alpha = coordinate") + 2);
    expect(onlyFive(invoke, "refactor.rewrite")).toEqual([ids.X, ids.P]);
    expect(readsWhile(() => expect(onlyFive(invoke, undefined, true)).toEqual([]))).toBe(0);
    select(source.indexOf("point Alpha"), source.indexOf("Beta = coordinate") + 2);
    expect(onlyFive(invoke)).toEqual([ids.E]);
    select(source.indexOf("point Use"), source.indexOf("Anchor = coordinate") + 2);
    expect(onlyFive(invoke)).not.toContain(ids.E);
    if (extra === 0) {
      const session = observationInstrumentation.languageSessions.at(-1) as ReturnType<typeof createLanguageAnalysisSession>;
      expect(session.getSource()).toBe(source);
      const commentCaret = source.indexOf("plain comment") + 2;
      select(commentCaret);
      expect(onlyFive(invoke)).toEqual([]);
      session.replaceSource(source.replace("// plain comment", "point Replacement = coordinate(x: 1, y: 0)"));
      const beforeDifferentText = work();
      expect.soft(readsWhile(() => expect.soft(onlyFive(invoke)).toEqual([]))).toBe(1);
      expect(work()).toEqual(beforeDifferentText);

      select(source.indexOf("Alpha = coordinate") + 2);
      session.replaceSource(source.replaceAll("\n", "\r\n"));
      expect(onlyFive(invoke)).toEqual([]);
      session.replaceSource(source);
      expect(onlyFive(invoke)).toEqual([ids.E, ids.X, ids.P]);

      const bad = source + "const typo: number = widht\n";
      doc.setSourceText(bad);
      doc.version++;
      select(bad.indexOf("Alpha = coordinate") + 2);
      expect(readsWhile(() => expect(onlyFive(invoke)).toEqual([]))).toBe(0); // registry still owns version 1
      emitDocumentChange(doc);
      await vi.waitFor(() => expect(host.diagnosticsStateFor(document)).toMatchObject({
        status: "current", owner: "local", documentVersion: 2
      }));
      select(bad.indexOf("widht") + 2);
      expect(onlyFive(invoke)).toEqual([]);
      select(bad.indexOf("from: Alpha") + 7);
      expect(onlyFive(invoke)).toEqual([ids.R, ids.P]);
      select(bad.indexOf("Copy = Stamp") + 2);
      expect(onlyFive(invoke)).toEqual([]);
    }
    expect(editor.edit).not.toHaveBeenCalled();
  } finally {
    setDslCompilerEntryObserverForTest();
    try {
      for (const sub of handle?.subscriptions ?? []) sub.dispose();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
}, 30000);

describe("VS Code native Refactor Code Action lifecycle", () => {
  it("dispatches the new TS provider only to matching source and a current ticket", async () => {
    const context = setup(false, null, []);
    const {registerTypeScriptPointConversionRefactor}=await import("./typeScriptPointConversionRefactor");
    const document=documentFor("/tmp/registered-ts.ts","file:///tmp/registered-ts.ts","const p=point(1,2)\n");
    document.languageId="typescript";
    const editor=editorFor(document),at=document.positionAt(6);
    editor.selection={anchor:at,active:at,start:at,end:at};mocks.activeTextEditor=editor;
    let offer={operation:"point" as const,fingerprint:"accepted-1",generation:1,session:"test-session"};
    const convert=vi.fn(()=>true),readOffer=vi.fn(()=>offer);
    context.subscriptions.push(registerTypeScriptPointConversionRefactor(readOffer,convert));
    const provider=mocks.codeActionRegistrations.at(-1)!.provider as vscode.CodeActionProvider;
    const native=document as unknown as vscode.TextDocument,position=new vscode.Position(at.line,at.character),range=new vscode.Range(position,position);
    const actions=(doc:vscode.TextDocument,only:string)=>provider.provideCodeActions(doc,range,
      {diagnostics:[],triggerKind:vscode.CodeActionTriggerKind.Invoke,only:only as unknown as vscode.CodeActionKind},
      {isCancellationRequested:false} as vscode.CancellationToken) as vscode.CodeAction[];
    expect(actions(documentFor() as unknown as vscode.TextDocument,"refactor")).toEqual([]);
    expect(actions(native,"quickfix")).toEqual([]);
    expect(readOffer).not.toHaveBeenCalled();
    const offered=actions(native,"refactor");expect(offered).toHaveLength(2);expect(convert).not.toHaveBeenCalled();
    const invoke=mocks.registerCommand.mock.calls.at(-1)![1] as (ticket:unknown)=>void;
    const ticket=offered[0]!.command!.arguments![0];offer={...offer,generation:2};invoke(ticket);expect(convert).not.toHaveBeenCalled();
    const fresh=actions(native,"refactor.rewrite")[0]!.command!.arguments![0];invoke(fresh);expect(convert).toHaveBeenCalledTimes(1);
  });
  it("registers exactly one nui/file provider with the current Refactor child kinds while preserving Quick Fix", () => {
    const context = setup(false, null, []);
    const quickFixRegistrations = mocks.codeActionRegistrations.filter((registration) =>
      registration.providedCodeActionKinds.includes("quickfix")
    );
    const refactorRegistrations = mocks.codeActionRegistrations.filter(isNuiRefactorRegistration);
    const tsRefactorRegistrations = mocks.codeActionRegistrations.filter(registration=>Array.isArray(registration.selector)&&registration.providedCodeActionKinds.includes("refactor.rewrite"));

    expect(quickFixRegistrations).toHaveLength(1);
    expect(refactorRegistrations).toHaveLength(1);
    expect(tsRefactorRegistrations).toHaveLength(1);
    expect(tsRefactorRegistrations[0]!.selector).toEqual([{language:"typescript",scheme:"file",pattern:"**/*.ts"},{language:"typescript",scheme:"file",pattern:"**/*.mts"}]);
    expect(tsRefactorRegistrations[0]!.providedCodeActionKinds).toEqual(["refactor.rewrite"]);
    expect(mocks.codeActionRegistrations).toHaveLength(3);
    expect(refactorRegistrations[0]!.selector).toEqual({ language: "nui", scheme: "file" });
    expect(refactorRegistrations[0]!.providedCodeActionKinds).toEqual([
      "refactor.extract", "refactor.inline", "refactor.move", "refactor.rewrite"
    ]);
    expect(refactorRegistrations[0]?.provider).toEqual(expect.objectContaining({
      provideCodeActions: expect.any(Function)
    }));
    expect(context.subscriptions).toContain(refactorRegistrations[0]?.disposable);
  });
});


it("#1838 production Source composition: ordinary traffic does not query spelling, explicit Refactor edits one operand", async () => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-1838-")));
  const path = join(folder, "pattern.nui");
  const source = [
    "nui 1", "point A = coordinate(x: 0, y: 0)",
    ...Array.from({ length: 1024 }, (_, index) => `point P${index} = coordinate(x: 1, y: 0)`),
    "line L = segment(start: ::A, end: P0)"
  ].join("\n") + "\n";
  const document = documentFor(path, `file://${path}`, source);
  document.languageId = "nui";
  const raw = document.getText;
  document.getText = (range?: vscode.Range) => range
    ? raw().slice(document.offsetAt(range.start), document.offsetAt(range.end))
    : raw();
  const editor = editorFor(document);
  const start = document.positionAt(source.lastIndexOf("::A"));
  const at = document.positionAt(source.lastIndexOf("::A") + "::A".length);
  editor.selection = { anchor: at, active: at, start: at, end: at };
  editor.selections = [editor.selection];
  const hostModule = await import("./multiDocumentHost");
  const original = VscodeMultiDocumentHost.prototype.captureReferenceSpellingPublication;
  let spellingPeeks = 0;
  const hostPeek = trackMock(vi.spyOn(VscodeMultiDocumentHost.prototype, "captureReferenceSpellingPublication"))
    .mockImplementation(function (this: VscodeMultiDocumentHost, candidate, rawSource) {
      spellingPeeks += 1;
      return original.call(this, candidate, rawSource);
    });
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    context = setup(false, editor, [document], undefined, undefined, activateProductionEntry);
    const documentHandle = document as unknown as vscode.TextDocument;
    const host = hostModule.activeVscodeMultiDocumentHost();
    await vi.waitFor(() => expect(host?.diagnosticsStateFor(documentHandle)).toMatchObject({ status: "current", owner: "local", documentVersion: 1 }));
    const registration = mocks.codeActionRegistrations.find(isNuiRefactorRegistration);
    const provider = registration!.provider as vscode.CodeActionProvider;
    const actions = (triggerKind: vscode.CodeActionTriggerKind, only?: string) => provider.provideCodeActions(
      documentHandle, undefined as never,
      { diagnostics: [], triggerKind, only: only as unknown as vscode.CodeActionKind },
      { isCancellationRequested: false } as vscode.CancellationToken
    ) as vscode.CodeAction[];
    document.setSourceText(source + "// ordinary edit\n");
    document.version += 1;
    emitDocumentChange(document);
    for (const listener of [...mocks.selectionChangeListeners]) listener({ textEditor: editor });
    actions(vscode.CodeActionTriggerKind.Automatic, "refactor");
    expect(spellingPeeks).toBe(0);
    expect(editor.edit).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(host?.diagnosticsStateFor(documentHandle)).toMatchObject({ status: "current", owner: "local", documentVersion: 2 }));

    const newActions = actions(vscode.CodeActionTriggerKind.Invoke, "refactor")
      .filter(action => /nuinuiCAD\.(shorten|expand)Reference/.test(action.command?.command ?? ""));
    expect(newActions.map(action => action.command?.command)).toEqual(["nuinuiCAD.shortenReference"]);
    expect(spellingPeeks).toBe(1);
    const command = newActions[0]!.command!;
    await commandHandlerFor(command.command)!(...command.arguments!);
    expect(editor.edit).toHaveBeenCalledTimes(1);
    expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith(
      { start, end: at },
      "A"
    );
    expect(spellingPeeks).toBe(2);
  } finally {
    hostPeek.mockRestore();
    // Unregister this production Host before mock workspace state is reset.
    try {
      for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
});


it.each([
  ["local", "shorten"], ["local", "expand"],
  ["import-only", "shorten"], ["import-only", "expand"],
  ["instance", "shorten"], ["instance", "expand"]
] as const)("#2118/#2141: native Palette %s %s at exact terminal preserves the authored point anchor", async (mode, direction) => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2118-"));
  const path = join(folder, "root.nui");
  const library = join(folder, "library.nui");
  const imported = mode !== "local";
  const owner = imported ? "multi-document" : "local";
  const from = direction === "shorten" ? "::Front::A" : "A";
  const to = direction === "shorten" ? "A" : "::Front::A";
  const dependency = "nui 1\nexport module Public() {\n  point X = coordinate(x: 20, y: 20)\n}\n";
  const sourceFor = (operand: string) => [
    "nui 1", ...(imported ? ['import "./library.nui" as lib'] : []),
    ...(mode === "instance" ? ["instance Use = lib::Public()"] : []),
    "namespace Front {", "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 5, y: 0)",
    `  line L = segment(start: ${operand}, end: B) // unchanged`, "}",
    "style ProbeInk {", "  color: accent,", "}",
    "point Probe[ProbeInk] = coordinate(x: 3, y: 4)", ""
  ].join("\n");
  const source = sourceFor(from);
  const nativePath = (raw: string) => raw.indexOf("start: ") + "start: ".length;
  let context: ReturnType<typeof setup> | undefined;
  let hover: vscode.HoverProvider | undefined;
  const previousHoverRegistration = mocks.registerHoverProvider;
  mocks.registerHoverProvider = (_selector, provider) => { hover = provider; return disposable(); };
  try {
    await writeFile(path, source);
    if (imported) await writeFile(library, dependency);
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const raw = doc.getText;
    doc.getText = (range?: vscode.Range) => range
      ? raw().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : raw();
    const caret = nativePath(source) + from.length;
    const at = doc.positionAt(caret);
    const editor = editorFor(doc);
    editor.selection = { start: at, end: at, anchor: at, active: at };
    editor.selections = [editor.selection];
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const native = doc as unknown as vscode.TextDocument;
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const compiledFor = async () => {
      await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
        status: "current", owner, documentVersion: doc.version
      }));
      const s = host.diagnosticsStateFor(native);
      const compiled = s.status === "current" && s.owner === "multi-document"
        ? s.snapshot.compiled : compileDslDocument(doc.getText());
      if (!compiled?.document || !compiled.statementMap) throw new Error("Missing canonical compile for current fixture");
      return compiled;
    };
    const prove = (compiled: Awaited<ReturnType<typeof compiledFor>>) => {
      const a = compiled.statements.findIndex(s => s.kind === "element" && s.name === "A");
      const b = compiled.statements.findIndex(s => s.kind === "element" && s.name === "B");
      const l = compiled.statements.findIndex(s => s.kind === "element" && s.name === "L");
      const point = compiled.sourceElementsByStatementIndex.get(a);
      const end = compiled.sourceElementsByStatementIndex.get(b);
      const line = compiled.sourceElementsByStatementIndex.get(l);
      expect(point?.type).toBe("freePoint");
      expect(compiled.statementMap!.elementIdByStatementIndex.get(a)).toBe(point?.id);
      expect(compiled.statementMap!.elementIdByStatementIndex.get(b)).toBe(end?.id);
      expect(compiled.statementMap!.elementIdByStatementIndex.get(l)).toBe(line?.id);
      expect(line).toMatchObject({ type: "line", startPoint: { mode: "reference", pointId: point?.id },
        endPoint: { mode: "reference", pointId: end?.id } });
    };
    prove(await compiledFor());
    const command = commandHandlerFor(`nuinuiCAD.${direction}Reference`)!;
    const observe = observeReferenceSpellingWork(host);
    try {
      if (imported) {
        const registration = mocks.codeActionRegistrations.find(isNuiRefactorRegistration)!;
        const provider = registration.provider as vscode.CodeActionProvider;
        const actions = (triggerKind: vscode.CodeActionTriggerKind, only?: string) => provider.provideCodeActions(native, undefined as never,
          { diagnostics: [], triggerKind, only: only as unknown as vscode.CodeActionKind },
          { isCancellationRequested: false } as vscode.CancellationToken) as vscode.CodeAction[];
        expect(await observe.run(() => {
          for (const [trigger, only] of [
            [vscode.CodeActionTriggerKind.Automatic, "refactor"], [99, "refactor"],
            [vscode.CodeActionTriggerKind.Invoke, "quickfix"]
          ] as const) {
            // 99 is intentionally outside the declared native enum; exercise the runtime refusal.
            expect(actions(trigger as vscode.CodeActionTriggerKind, only).filter(action => /nuinuiCAD\.(shorten|expand)Reference/.test(action.command?.command ?? ""))).toEqual([]);
          }
        })).toEqual(observe.empty());
        // The ordinary Host may do its own work. Only new spelling work
        // (query or saved-graph authority) is prohibited on these events.
        const ordinary = await observe.run(async () => {
          emitDocumentOpen(doc);
          const diagnostics = mocks.diagnosticCollections.find(collection => collection.name === "nuinuiCAD")!;
          const publishedBeforeEdit = diagnostics.set.mock.calls.length;
          // Force an actual new diagnostic generation, and keep the observer
          // active until the new graph and its diagnostic publication arrive.
          doc.version++;
          doc.setSourceText(source + "// ordinary edit\n");
          emitDocumentChange(doc);
          for (const listener of [...mocks.documentSaveListeners]) listener(doc);
          for (const listener of [...mocks.selectionChangeListeners]) listener({ textEditor: editor });
          await vi.waitFor(() => {
            expect(host.diagnosticsStateFor(native)).toMatchObject({
              status: "current", owner: "multi-document", documentVersion: doc.version,
              snapshot: { graph: { rootSource: { normalizedSource: doc.getText() } } }
            });
            expect(diagnostics.set.mock.calls.slice(publishedBeforeEdit).some(([uri]) =>
              uri.toString() === native.uri.toString())).toBe(true);
            expect((diagnostics.entries.get(native.uri.toString()) as readonly vscode.Diagnostic[]).map(item => item.code))
              .toEqual(mode === "import-only" ? ["unused-import"] : []);
          });
          if (!hover) throw new Error("Expected the registered Source Hover provider");
          const result = await hover.provideHover(native, doc.positionAt(source.indexOf("accent") + 1) as vscode.Position,
            { isCancellationRequested: false } as vscode.CancellationToken);
          expect(result?.contents).toMatchObject({ value: expect.stringContaining("Theme role: accent") });
          doc.version++;
          doc.setSourceText(source);
          emitDocumentChange(doc);
          prove(await compiledFor());
        });
        expect(ordinary).toMatchObject({ authorityReads: 0, spelling: [], proofOrder: [], saved: 0 });
      }
      if (mode === "instance" && direction === "shorten") {
        observe.afterProof(() => { editor.selection.anchor = doc.positionAt(nativePath(source) - 1); });
        try {
          expect(await observe.run(command)).toEqual({ ...observe.empty(), authorityReads: 1, saved: 1, proofOrder: ["start", "done"] });
          expect(editor.edit).not.toHaveBeenCalled();
          expect(mocks.showInformationMessage).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^Cannot verify the reference/));
          mocks.showInformationMessage.mockClear();
        } finally {
          editor.selection.anchor = at;
        }
      }
      expect(await observe.run(command)).toEqual({
        ...observe.empty(), authorityReads: 1, saved: imported ? 1 : 0,
        proofOrder: imported ? ["start", "done", "query"] : ["query"],
        spelling: [[source, caret]]
      });
    } finally {
      observe.dispose();
    }
    expect(mocks.showInformationMessage).not.toHaveBeenCalled();
    expect(editor.edit, `${mode}/${direction}: authority admitted at native entry`).toHaveBeenCalledExactlyOnceWith(
      expect.any(Function), { undoStopBefore: true, undoStopAfter: true }
    );
    expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith(
      { start: doc.positionAt(nativePath(source)), end: at }, to
    );
    const [range, replacement] = editor.editBuilder.replace.mock.calls[0]!;
    const candidate = source.slice(0, doc.offsetAt(range.start)) + replacement + source.slice(doc.offsetAt(range.end));
    expect(candidate).toBe(sourceFor(to));
    doc.setSourceText(candidate);
    doc.version += 1;
    emitDocumentChange(doc);
    prove(await compiledFor());
    if (imported) expect(await readFile(library, "utf8")).toBe(dependency);
    if (mode === "instance" && direction === "shorten") {
      // No watcher delivery: old graph is still published, but the actual
      // saved dependency check must refuse the inverse edit.
      const state = host.diagnosticsStateFor(native);
      await writeFile(library, dependency.replace("20, y: 20", "25, y: 20"));
      expect(host.diagnosticsStateFor(native)).toEqual(state);
      editor.edit.mockClear();
      const terminal = doc.positionAt(nativePath(candidate) + to.length);
      editor.selection.anchor = editor.selection.active = terminal;
      await commandHandlerFor("nuinuiCAD.expandReference")!();
      expect(editor.edit).not.toHaveBeenCalled();
    }
  } finally {
    mocks.registerHoverProvider = previousHoverRegistration;
    try {
      for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
}, 15_000);

const observeReferenceSpellingWork = (host: VscodeMultiDocumentHost) => {
  const ordinary = observeFindUnusedCommandWork(host);
  const empty = () => ({
    compile: 0, graph: 0, sessions: 0, saved: 0, evaluation: 0, rustRequests: 0, index: 0, semanticReads: 0, authorityReads: 0,
    spelling: [] as Array<[string, number]>, proofOrder: [] as string[]
  });
  const context = new AsyncLocalStorage<ReturnType<typeof empty>>();
  // Only capture for the exact spelling publication is counted here;
  // the ordinary diagnostics owner remains available to other consumers.
  const capture = host.captureReferenceSpellingPublication.bind(host);
  const authority = trackMock(vi.spyOn(host, "captureReferenceSpellingPublication")).mockImplementation((document, raw) => {
    const work = context.getStore();
    if (work) work.authorityReads++;
    return capture(document, raw);
  });
  const originalVerify = host.verifySavedPickGraph.bind(host);
  let afterProof: (() => void) | undefined;
  const verify = trackMock(vi.spyOn(host, "verifySavedPickGraph")).mockImplementation(async (...args) => {
    context.getStore()?.proofOrder.push("start");
    try {
      const guarded = await originalVerify(...args);
      const action = afterProof;
      afterProof = undefined;
      if (action && guarded?.()) action();
      return guarded;
    }
    finally { context.getStore()?.proofOrder.push("done"); }
  });
  const read = host.languageSemanticSnapshotFor.bind(host);
  const semantic = trackMock(vi.spyOn(host, "languageSemanticSnapshotFor")).mockImplementation((...args) => {
    const work = context.getStore();
    if (work) work.semanticReads++;
    return read(...args);
  });
  const evaluate = NuiRuntimeEvaluationService.prototype.evaluateCurrent;
  const runtime = trackMock(vi.spyOn(NuiRuntimeEvaluationService.prototype, "evaluateCurrent")).mockImplementation(function (
    this: NuiRuntimeEvaluationService, ...args
  ) {
    const work = context.getStore();
    if (work) work.evaluation++;
    return evaluate.apply(this, args);
  });
  observationInstrumentation.spellingQuery = (source, offset) => {
    const work = context.getStore();
    work?.spelling.push([source, offset]);
    work?.proofOrder.push("query");
  };
  return {
    empty,
    afterProof: (fn: () => void) => { afterProof = fn; },
    run: async (invoke: () => unknown) => {
      const work = empty();
      const index = vi.mocked(buildMultiDocumentSemanticOccurrenceIndex);
      const indexStart = index.mock.calls.length;
      const evaluationCount = () => mocks.rustProcesses.reduce((count, process) => count + process.request.mock.calls.length, 0);
      const evaluationStart = evaluationCount();
      const counts = await ordinary.run(() => context.run(work, invoke));
      return { ...work, ...counts, rustRequests: evaluationCount() - evaluationStart, index: index.mock.calls.length - indexStart };
    },
    dispose: () => {
      observationInstrumentation.spellingQuery = undefined;
      verify.mockRestore();
      semantic.mockRestore();
      runtime.mockRestore();
      authority.mockRestore();
      ordinary.dispose();
    }
  };
};

it.each([
  "shadowed", "unavailable", "stale", "missing dependency", "changed alias",
  "pending observation", "caret drift", "version drift", "host drift", "post-proof observation"
])("#2118: explicit imported reference spelling refuses %s", async scenario => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2118-refusal-"));
  const path = join(folder, "root.nui");
  const library = join(folder, "library.nui");
  const shadowed = scenario === "shadowed";
  const operand = shadowed ? "::A" : "::Front::A";
  const contents = "nui 1\nexport module Public() {\n  point X = coordinate(x: 20, y: 20)\n}\n";
  const source = ["nui 1", 'import "./library.nui" as lib', "instance Use = lib::Public()",
    ...(shadowed ? ["point A = coordinate(x: 45, y: 45)"] : []),
    "namespace Front {", "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 5, y: 0)",
    `  line L = segment(start: ${operand}, end: B)`, "}", ""].join("\n");
  const oldCanonical = mocks.useRealCanonicalUris;
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    if (scenario === "changed alias") {
      mocks.useRealCanonicalUris = true;
      await writeFile(join(folder, "first.nui"), contents);
      await writeFile(join(folder, "second.nui"), contents);
      await symlink("first.nui", library);
    } else await writeFile(library, contents);
    const doc = documentFor(path, `file://${path}`, source);
    doc.languageId = "nui";
    const raw = doc.getText;
    doc.getText = (range?: vscode.Range) => range
      ? raw().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : raw();
    const caret = source.indexOf("start: ") + "start: ".length;
    const at = doc.positionAt(caret);
    const editor = editorFor(doc);
    editor.selection = { anchor: at, active: at, start: at, end: at };
    editor.selections = [editor.selection];
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const native = doc as unknown as vscode.TextDocument;
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: "multi-document", documentVersion: 1
    }));
    const current = host.diagnosticsStateFor(native);
    if (current.status !== "current" || current.owner !== "multi-document" || !current.snapshot.compiled?.document) {
      throw new Error("Expected a valid graph containing the eligible imported target");
    }
    const observe = observeReferenceSpellingWork(host);
    let externalSpy: { mockRestore: () => void } | undefined;
    try {
      switch (scenario) {
        case "unavailable":
          host.dispose();
          break;
        case "stale":
          doc.version++;
          break;
        case "missing dependency":
          await rm(library);
          expect(host.diagnosticsStateFor(native)).toEqual(current);
          break;
        case "changed alias":
          await rm(library);
          await symlink("second.nui", library);
          expect(host.diagnosticsStateFor(native)).toEqual(current);
          break;
        case "pending observation":
          externalSpy = trackMock(vi.spyOn(host, "hasPendingSavedPickGraphObservation")).mockReturnValue(true);
          break;
        case "caret drift":
          observe.afterProof(() => { editor.selection.active = doc.positionAt(caret + 1); });
          break;
        case "version drift":
          observe.afterProof(() => { doc.version++; });
          break;
        case "host drift":
          observe.afterProof(() => host.dispose());
          break;
        case "post-proof observation":
          // The real guard has already succeeded. An observation becomes
          // pending before the command can use the retained guard.
          observe.afterProof(() => {
            externalSpy = trackMock(vi.spyOn(host, "hasPendingSavedPickGraphObservation")).mockReturnValue(true);
          });
          break;
      }
      const work = await observe.run(commandHandlerFor("nuinuiCAD.shortenReference")!);
      const beforeProof = scenario === "unavailable" || scenario === "stale" || scenario === "pending observation";
      expect(work.proofOrder).toEqual(beforeProof ? [] : shadowed ? ["start", "done", "query"] : ["start", "done"]);
      expect(work.spelling).toEqual(shadowed ? [[source, caret]] : []);
      // A changed/deleted dependency can legitimately start the Host's
      // existing invalidation refresh. Other refusals must not admit work.
      if (scenario !== "missing dependency" && scenario !== "changed alias") {
        expect(work).toMatchObject({ compile: 0, graph: 0, sessions: 0, evaluation: 0, rustRequests: 0, index: 0, semanticReads: 0 });
      }
      expect(editor.edit).not.toHaveBeenCalled();
      expect(editor.editBuilder.replace).not.toHaveBeenCalled();
      expect(doc.getText()).toBe(source);
      expect(mocks.showInformationMessage).toHaveBeenCalledWith(expect.stringMatching(
        shadowed ? /^No equivalent reference spelling/ : /^Cannot verify the reference/
      ));
    } finally {
      externalSpy?.mockRestore();
      observe.dispose();
    }
  } finally {
    mocks.useRealCanonicalUris = oldCanonical;
    try {
      for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
}, 15_000);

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
    for (const listener of [...mocks.configurationChangeListeners]) {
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
      "  if (false) {", "  point P = coordinate(x: 0, y: 0)", "  }",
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
  expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();

  const position = document.positionAt(exampleLibrary.indexOf("export module") + 14);
  editor.selection = { active: position, anchor: position, start: position, end: position };
  for (const listener of [...mocks.selectionChangeListeners]) listener({ textEditor: editor });
  document.version += 1;
  document.setSourceText(exampleLibrary.replace("width: 60", "width: Missing"));
  emitDocumentChange(document);
  await waitFor(() => expect(diagnostics.entries.get(document.uri.toString())).toEqual(expect.arrayContaining([
    expect.objectContaining({ severity: 0 })
  ])));
  expect(observationInstrumentation.languageSessions).toEqual(sessions);
  expect(observationInstrumentation.diagnosticCallSites.some(site => /registerModulePreview|modulePreviewFeature/.test(site))).toBe(false);
  expect(mocks.createWebviewPanel).not.toHaveBeenCalled();expect(mocks.createCustomEditorPanel).not.toHaveBeenCalled();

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
  const saved = trackMock(vi.spyOn(host, "isSavedGraphSnapshotCurrent")).mockImplementation((...args) => {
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
  const context = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(drawingContext);
  const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(500);
  const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(400);
  const bounds = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")).mockReturnValue({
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
      diagnostics: []
    })));
    const beforeCommand = mandatory();
    expect(beforeCommand.map(diagnostic => diagnostic.code)).toEqual(["undefined-binding"]);
    await vi.waitFor(() => expect(emissions).toContainEqual(expect.objectContaining({
      type: "surfaceDiagnosticsPublication", documentVersion: 2,
      canvasUpdate: expect.objectContaining({ outcome: "terminal" }),
      diagnostics: expect.arrayContaining([expect.objectContaining({ id: "canvas-update-stale" })])
    })));
    await vi.waitFor(() => expect(progress()).toBe(false));
    expect(emissions.filter(message => message.type === "runtimeDiagnosticsPublication" && message.documentVersion === 2)
      .flatMap(message => message.type === "runtimeDiagnosticsPublication" && "diagnostics" in message ? message.diagnostics : []))
      .not.toContainEqual(expect.objectContaining({ code: "poisoned-binding" }));
    expect(mandatory()).toEqual(beforeCommand);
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
    const diagnostics = trackMock(vi.spyOn(host, "diagnosticsStateFor"));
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
      const traversal = trackMock(vi.spyOn(compiled.statements, "entries")).mockImplementation(() => {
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
  const registry = createOpenDocumentAnalysisRegistry({ stagedRootScalarReferenceRoles: true });
  const graphHost = createVscodeModuleMultiDocumentHost(registry, true);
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
  const context = trackMock(vi.spyOn(HTMLCanvasElement.prototype, "getContext")).mockReturnValue(drawingContext);
  const width = trackMock(vi.spyOn(HTMLElement.prototype, "clientWidth", "get")).mockReturnValue(500);
  const height = trackMock(vi.spyOn(HTMLElement.prototype, "clientHeight", "get")).mockReturnValue(400);
  const bounds = trackMock(vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")).mockReturnValue({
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
      "line Probe = segment(start: Visible#start, end: (120, 0))"
    ].join("\n");
    const invalidSource = validSource.replace("start: Visible#start", "start: Missing");
    const path = join(folder, "stage8.nui");
    await writeFile(path, invalidSource);
    await writeFile(join(folder, "mini_lib.nui"), [
      "nui 1", "", "export module Marker(origin: point) {",
      "  point Tip = offset(from: origin, dx: 10, dy: 20)", "  export { Tip: Tip }", "}"
    ].join("\n"));
    const doc = documentFor(path, `file://${path}`, invalidSource);
    doc.languageId = "nui";
    const editor = editorFor(doc);
    mocks.evaluateRust = rust.evaluateInput;
    setup(false, editor, [doc], undefined, () => { registry.start(); graphHost.start(); },
      (context, focus) => { context.subscriptions.push(registry); activate(context, focus, registry); });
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
      "  width: 1px,",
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
      diagnostics: [], triggerKind: 2, only: undefined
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
    for (const listener of [...mocks.documentSaveListeners]) listener(doc);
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
    const savedProof = trackMock(vi.spyOn(host, "isSavedGraphSnapshotCurrent")).mockImplementationOnce(() => gate);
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
    watcher!(testUri(`file://${library}`, library, "file"));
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
    watcher!(testUri(`file://${library}`, library, "file"));
    await vi.waitFor(() => expect(readState()).toMatchObject({
      status: "current", owner: "multi-document", snapshot: { diagnostics: [] }
    }));
    const checkSaved = host.isSavedGraphSnapshotCurrent.bind(host);
    const lateProof = trackMock(vi.spyOn(host, "isSavedGraphSnapshotCurrent")).mockImplementationOnce(async (...args) => {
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

it.each(["normal-only", "main-only", "normal-first", "main-first", "two-importers", "edit-save-reopen"] as const)(
  "#2263 S1 reports a single authored unused alias through Problems for %s",
  async mode => {
    const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2263-"));
    let context: ReturnType<typeof setup> | undefined;
    try {
      const normalSource = [
        "nui 1", 'import "./lib.nui" as bangLib', 'import "./other.nui" as unused',
        "export module Expression() {", "  line L = segment(start: (0, 0), end: (10, 0))", "}",
        "example {", "  namespace face {", "    instance bang = bangLib::Bang()", "  }", "}"
      ].join("\n");
      const mainSource = ["nui 1", 'import "./normal.nui" as faceParts', "instance expression = faceParts::Expression()"].join("\n");
      const normalPath = join(folder, "normal.nui");
      const mainPath = join(folder, "main.nui");
      const secondPath = join(folder, "second.nui");
      await Promise.all([
        writeFile(normalPath, normalSource), writeFile(mainPath, mainSource), writeFile(secondPath, mainSource),
        writeFile(join(folder, "lib.nui"), "nui 1\nexport module Bang() {\n}"),
        writeFile(join(folder, "other.nui"), "nui 1\nexport module Other() {\n}")
      ]);
      const normal = documentFor(normalPath, `file://${normalPath}`, normalSource);
      const main = documentFor(mainPath, `file://${mainPath}`, mainSource);
      const second = documentFor(secondPath, `file://${secondPath}`, mainSource);
      const docs = mode === "normal-only" ? [normal] : mode === "main-only" ? [main] :
        mode === "normal-first" || mode === "edit-save-reopen" ? [normal, main] :
        mode === "main-first" ? [main, normal] : [main, second];
      context = setup(false, editorFor(docs[0]!), docs, undefined, undefined, activateProductionEntry);
      const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
      const collection = mocks.diagnosticCollections[0]!;
      const entries = () => (collection.entries.get(normal.uri.toString()) ?? []) as vscode.Diagnostic[];
      const warnings = () => entries().filter(item => item.code === "unused-import");
      await vi.waitFor(() => {
        for (const doc of docs) {
          expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument)).toMatchObject({
            status: "current", owner: "multi-document", documentVersion: doc.version,
            snapshot: { graph: { valid: true } }
          });
        }
      });
      const line = normalSource.split("\n")[2]!;
      const start = line.lastIndexOf("unused");
      const unused = expect.objectContaining({
        severity: 1, code: "unused-import", message: "Import alias 'unused' is not used anywhere.",
        range: expect.objectContaining({
          start: expect.objectContaining({ line: 2, character: start }),
          end: expect.objectContaining({ line: 2, character: start + "unused".length })
        })
      });
      if (mode !== "edit-save-reopen") {
        if (mode === "normal-only") {
          const state = host.diagnosticsStateFor(normal as unknown as vscode.TextDocument);
          if (state.status !== "current" || state.owner !== "multi-document") throw new Error("missing authoring snapshot");
          // Problems uses the authoring bucket, not the parallel formal-output projection.
          expect(state.snapshot.formalOutput?.graph.valid).toBe(true);
        }
        expect(warnings()).toEqual([unused]);
        return;
      }

      // Observe the real event-handler promises and the collection writes made
      // inside each synchronous host notification, without substituting results.
      const lifecycle = host as unknown as {
        activateRoot(document: vscode.TextDocument): Promise<void>;
        refreshRootsContaining(documentId: string, exclude?: string): Promise<void>;
        savedFileChanged(uri: vscode.Uri, kind: "change"): Promise<void>;
        readSavedSnapshot(uri: vscode.Uri): Promise<{ normalizedSource: string; savedSourceFingerprint: string }>;
        notifyDiagnosticsChanged(uri: string): void;
      };
      const activateRoot = trackMock(vi.spyOn(lifecycle, "activateRoot"));
      const refreshRoots = trackMock(vi.spyOn(lifecycle, "refreshRootsContaining"));
      const savedFileChanged = trackMock(vi.spyOn(lifecycle, "savedFileChanged"));
      const readSavedSnapshot = trackMock(vi.spyOn(lifecycle, "readSavedSnapshot"));
      const current = (doc: TestDocument, source: string) => {
        const state = host.diagnosticsStateFor(doc as unknown as vscode.TextDocument);
        if (state.status !== "current" || state.owner !== "multi-document") {
          throw new Error(`expected a settled multi-document graph for ${doc.uri.toString()}`);
        }
        expect(state.documentVersion).toBe(doc.version);
        expect(state.snapshot.graph.rootSource).toMatchObject({
          documentId: doc.uri.toString(), normalizedSource: source, kind: "root-current"
        });
        expect(state.snapshot.graph.valid).toBe(true);
        return state.snapshot;
      };
      const publications: Array<{ root: string; snapshot: unknown; keys: string[] }> = [];
      const notify = lifecycle.notifyDiagnosticsChanged.bind(lifecycle);
      const notifications = trackMock(vi.spyOn(lifecycle, "notifyDiagnosticsChanged")).mockImplementation(uri => {
        const priorWrites = collection.set.mock.calls.length;
        notify(uri);
        const doc = mocks.textDocuments.find(candidate => candidate.uri.toString() === uri);
        const state = doc && host.diagnosticsStateFor(doc as unknown as vscode.TextDocument);
        if (state && state.status === "current" && state.owner === "multi-document") {
          publications.push({
            root: uri, snapshot: state.snapshot,
            keys: collection.set.mock.calls.slice(priorWrites).map(([target]) => target.toString())
          });
        }
      });
      const normalUri = normal.uri.toString();
      const mainUri = main.uri.toString();
      const published = (since: number, root: string, snapshot: unknown) => {
        const matching = publications.slice(since).findLast(row => row.root === root);
        expect(matching?.snapshot).toBe(snapshot);
        expect(matching?.keys).toContain(normalUri);
      };
      const savedDependency = (snapshot: ReturnType<typeof current>, source: string) => {
        const node = [...snapshot.graph.nodes.values()].find(node => node.artifact.source.documentId === normalUri);
        expect(node?.artifact.source).toMatchObject({
          kind: "dependency-saved", normalizedSource: source,
          savedSourceFingerprint: `sha256:${createHash("sha256").update(source).digest("hex")}`
        });
      };
      const unusedRow = "Import alias 'unused' is not used anywhere. | warning | 2:24–2:30";
      const bangRow = "Import alias 'bangLib' is not used anywhere. | warning | 1:22–1:29";
      const rows = () => warnings().map(({ message, severity, range }) =>
        `${message} | ${severity === 1 ? "warning" : severity} | ${range.start.line}:${range.start.character}–${range.end.line}:${range.end.character}`
      ).sort();
      const updateSource = async (source: string) => {
        const before = current(normal, normal.getText());
        const importer = current(main, mainSource);
        const since = publications.length;
        const activation = activateRoot.mock.calls.length;
        normal.isDirty = true;
        normal.setSourceText(source);
        normal.version += 1;
        emitDocumentChange(normal);
        expect(activateRoot.mock.calls[activation]?.[0]).toBe(normal);
        await activateRoot.mock.results[activation]!.value;
        const after = current(normal, source);
        expect(after.graph.rootSource.sourceRevision).toBeGreaterThan(before.graph.rootSource.sourceRevision);
        published(since, normalUri, after);
        expect(current(main, mainSource)).toBe(importer);
        savedDependency(importer, normalSource);
      };

      try {
        savedDependency(current(main, mainSource), normalSource);
        expect.soft(rows(), "initial clean aggregate").toEqual([unusedRow]);
        await updateSource(normalSource.slice(0, normalSource.indexOf("\nexample")));
        expect.soft(rows(), "dirty authoring after deleting the example").toEqual([bangRow, unusedRow]);
        await updateSource(normalSource);
        expect.soft(rows(), "dirty authoring after restoring the example").toEqual([unusedRow]);

        const beforeSave = [current(normal, normalSource), current(main, mainSource)];
        const saveIndex = savedFileChanged.mock.calls.length;
        const readIndex = readSavedSnapshot.mock.calls.length;
        const savePublications = publications.length;
        await writeFile(normalPath, normalSource);
        normal.isDirty = false;
        for (const listener of [...mocks.documentSaveListeners]) listener(normal);
        expect(savedFileChanged.mock.calls[saveIndex]).toEqual([normal.uri, "change"]);
        await savedFileChanged.mock.results[saveIndex]!.value;
        expect(readSavedSnapshot.mock.calls[readIndex]).toEqual([normal.uri]);
        expect(await readSavedSnapshot.mock.results[readIndex]!.value).toMatchObject({
          normalizedSource: normalSource,
          savedSourceFingerprint: `sha256:${createHash("sha256").update(normalSource).digest("hex")}`
        });
        expect(current(normal, normalSource)).toBe(beforeSave[0]);
        expect(current(main, mainSource)).toBe(beforeSave[1]);
        // An unchanged saved fingerprint does not require a graph rebuild.
        // If the host republishes diagnostics, tie the write to the retained graph.
        for (const root of [normalUri, mainUri]) {
          if (publications.slice(savePublications).some(row => row.root === root)) {
            published(savePublications, root, beforeSave[root === normalUri ? 0 : 1]);
          }
        }
        expect.soft(rows(), "completed unchanged-byte save retains the settled publication").toEqual([unusedRow]);

        const closeIndex = refreshRoots.mock.calls.length;
        const closePublications = publications.length;
        mocks.textDocuments = [main];
        emitDocumentClose(normal);
        expect(refreshRoots.mock.calls[closeIndex]).toEqual([normalUri, normalUri]);
        await refreshRoots.mock.results[closeIndex]!.value;
        expect(host.diagnosticsStateFor(normal as unknown as vscode.TextDocument).status).toBe("unavailable");
        const closedImporter = current(main, mainSource);
        expect(closedImporter).not.toBe(beforeSave[1]);
        savedDependency(closedImporter, normalSource);
        published(closePublications, mainUri, closedImporter);
        expect.soft(rows(), "closed dependency after importer publication").toEqual([unusedRow]);

        const reopened = documentFor(normalPath, normalUri, normalSource);
        const openPublications = publications.length;
        const openIndex = refreshRoots.mock.calls.length;
        const openActivation = activateRoot.mock.calls.length;
        mocks.textDocuments = [main, reopened];
        emitDocumentOpen(reopened);
        expect(activateRoot.mock.calls[openActivation]?.[0]).toBe(reopened);
        await activateRoot.mock.results[openActivation]!.value;
        expect(refreshRoots.mock.calls[openIndex]).toEqual([normalUri]);
        await refreshRoots.mock.results[openIndex]!.value;
        const openedRoot = current(reopened, normalSource);
        const openedImporter = current(main, mainSource);
        expect(openedImporter).not.toBe(closedImporter);
        savedDependency(openedImporter, normalSource);
        published(openPublications, normalUri, openedRoot);
        published(openPublications, mainUri, openedImporter);
        expect.soft(rows(), "reopened exact source after both root publications").toEqual([unusedRow]);
      } finally {
        notifications.mockRestore();
        readSavedSnapshot.mockRestore();
        savedFileChanged.mockRestore();
        refreshRoots.mockRestore();
        activateRoot.mockRestore();
      }
    } finally {
      for (const subscription of context?.subscriptions.splice(0) ?? []) subscription.dispose();
      await rm(folder, { recursive: true, force: true });
    }
  }
);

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
        for (const listener of [...mocks.activeEditorListeners]) listener(editor);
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
      const spy = trackMock(vi.spyOn(host, "isSavedGraphSnapshotCurrent"))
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
        if (!("snapshot" in before) || before.owner !== "multi-document") throw new Error("Missing current graph snapshot");
        const writes = collection.set.mock.calls.length;
        // An ordinary native diagnostics refresh with no document edit.
        emitDocumentChange(docA, undefined, []);
        expect(collection.set.mock.calls.slice(writes).some(([uri]) =>
          uri.toString() === docA.uri.toString())).toBe(true);
        const after = host.diagnosticsStateFor(native);
        expect(after.rootGeneration).toBe(before.rootGeneration);
        if ("snapshot" in after && after.owner === "multi-document") {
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
      type: "canvasImageResources", documentVersion: version,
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
  const evaluation = trackMock(vi.fn(rust.evaluateInput));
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
  const stateSpy = trackMock(vi.spyOn(VscodeMultiDocumentHost.prototype, "diagnosticsStateFor"))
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
      trackMock(vi.spyOn(active, "runtimeEvaluationSnapshot")).mockImplementation(() => {
        count("compiler snapshot");
        return snapshot();
      });
      trackMock(vi.spyOn(active, "replaceSource")).mockImplementation((text) => {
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
      if (fromFeature) runtimeDisposals.push(trackMock(vi.spyOn(service, "dispose")));
      const evaluate = service.evaluateCurrent.bind(service);
      trackMock(vi.spyOn(service, "evaluateCurrent")).mockImplementation(request => {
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
        items: [] as readonly vscode.QuickPickItem[], show: trackMock(vi.fn()), hide: trackMock(vi.fn()), dispose: trackMock(vi.fn()),
        onDidAccept: disposableListener, onDidHide: disposableListener
      };
      pickers.push(picker);
      return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    await writeFile(path, source);
    await writeFile(library, "nui 1\nexport module Marker() {\n  point Tip = coordinate(x: 0, y: 0)\n  export { Tip: Tip }\n}\n");
    setup(false, editor, [document], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    const nativeDoc = document as unknown as vscode.TextDocument;
    expect(host).toBeDefined();
    await vi.waitFor(() => expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({ status: "current", owner: "local" }));
    const setCaret = (offset: number) => {
      const position = document.positionAt(offset);
      editor.selection = { active: position, anchor: position, start: position, end: position };
      for (const listener of [...mocks.selectionChangeListeners]) listener({ textEditor: editor });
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
      for (const listener of [...mocks.documentSaveListeners]) listener(document);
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
      // Source Hover is passive (#1917). Actual ambient geometry work still
      // goes through the registered Canvas evaluation transport.
      const ambientName = document.positionAt(expectedSource.indexOf("Ambient"));
      expect(await hover!.provideHover(nativeDoc, ambientName as vscode.Position,
        { isCancellationRequested: false } as vscode.CancellationToken)).toBeDefined();
      expect(diagnostics.entries.has(document.uri.toString())).toBe(true);
      for (const triggerKind of [1, 2]) {
        for (const registration of mocks.codeActionRegistrations) {
          const provider = registration.provider as vscode.CodeActionProvider;
          await provider.provideCodeActions(nativeDoc, new vscode.Range(new vscode.Position(0, 0), new vscode.Position(0, 0)),
            { diagnostics: [], triggerKind, only: undefined }, { isCancellationRequested: false } as vscode.CancellationToken);
        }
      }
      // Palette/menu expose a manifest condition, not a command call. Native
      // context refresh and a real Canvas open must not activate this feature.
      const panel = openPanelFor(editor);
      expect(panel).toBeDefined();
      const baseline = trace.filter(call => call.operation === "Rust request").length;
      const ambient = sessions.map(session => session as ReturnType<typeof createLanguageAnalysisSession>)
        .find(session => session.getSource() === expectedSource)?.runtimeEvaluationSnapshot();
      if (!ambient) throw new Error("Expected the existing current Source session for the ambient Canvas request");
      const compiled = ambient.compiled;
      const prepared = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
      }));
      const receive = async (message: unknown) => {
        for (const [handler] of panel.webview.onDidReceiveMessage.mock.calls) await handler(message);
      };
      await confirmRawCanvasIncarnation(panel, receive);
      await receive({ type: "rustEvaluationRequest", id: 1950, input: prepared.input });
      expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: "rustEvaluationResponse", id: 1950, payload: expect.anything()
      }));
      panel.dispose();
      mocks.activeTabInput = new mocks.TabInputText(document.uri);
      emitActiveEditorChange(editor);
      emitTabsChange();
      expect(trace.filter(call => call.operation === "Rust request")).toHaveLength(baseline + 1);
      expect(trace.some(call => call.operation === "compile/update")).toBe(true);
      expect(trace.some(call => call.operation === "graph")).toBe(true);
      expect(trace.filter(call => call.fromFeature)).toEqual([]);
      expect(runtimeCalls).toEqual([]);
      expect(pickers).toHaveLength(0);
    }

    const beforeExplicit = trace.length;
    await commandContext.run(true, () => run());
    expect(pickers[0]?.items[0]).toMatchObject({ label: "15", description: "= width" });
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
    // #2167 now admits a current imported root, but it may not evaluate
    // after a saved dependency drift the Host has not observed yet.
    await writeFile(library, "nui 1\nexport module Marker() {\n  point Tip = coordinate(x: 0, y: 1)\n  export { Tip: Tip }\n}\n");
    setCaret(imported.lastIndexOf("width"));
    await commandContext.run(true, () => run());
    expect(pickers[2]?.items[0]).toMatchObject({ label: "Close" });
    expect(runtimeCalls).toHaveLength(1);
    expect(runtimeDisposals).toHaveLength(2);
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
      ["result read", "Rust request", "compile/update", "graph"].includes(call.operation)))
      .toEqual([]);
    expect(trace.slice(beforeInvalid).filter(call => call.fromFeature && call.operation === "target query")).toHaveLength(1);
  } finally {
    observationInstrumentation.evaluationInspection = undefined;
    stateSpy.mockRestore();
    graph.dispose();
    await rust.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it("#2167 wires the actual saved graph to the native picker and real Rust; rejects stale and mismatched output", async () => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2167-native-")));
  const path = join(folder, "root.nui");
  const dependency = join(folder, "library.nui");
  const library = "nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}\n";
  const source = ['nui 1', 'import "./library.nui" as lib', "const Width: number = 7 + 5",
    "const Flag: boolean = false", 'const Text: string = "cotton"', "const Depth: number = Width + 1"].join("\n");
  const document = documentFor(path, `file://${path}`, source);
  document.languageId = "nui";
  const editor = editorFor(document);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const requests = trackMock(vi.fn(rust.evaluateInput));
  let corrupt = false;
  let driftWhileEvaluating = false;
  const pickers: Array<{ items: readonly vscode.QuickPickItem[]; selectedItems: readonly vscode.QuickPickItem[];
    accept?: () => unknown; dispose: () => void }> = [];
  try {
    await writeFile(path, source);
    await writeFile(dependency, library);
    mocks.evaluateRust = async (input) => {
      const result = await requests(input);
      if (driftWhileEvaluating) await writeFile(dependency, library + "// changed after Rust replied\n");
      if (corrupt && result.inspectionResult?.status === "ok") {
        const { selector } = result.inspectionResult;
        return { ...result, inspectionResult: { ...result.inspectionResult, selector: {
          ...selector, targetSpan: { ...selector.targetSpan, end: selector.targetSpan.end + 1 }
        } } };
      }
      return result;
    };
    mocks.createEvaluationResultPicker = () => {
      const picker = {
        items: [] as readonly vscode.QuickPickItem[],
        selectedItems: [] as readonly vscode.QuickPickItem[],
        accept: undefined as (() => unknown) | undefined,
        show: trackMock(vi.fn()), hide: trackMock(vi.fn()), dispose: trackMock(vi.fn()),
        onDidAccept: (listener: () => unknown) => { picker.accept = listener; return disposable(); },
        onDidHide: () => disposable()
      };
      pickers.push(picker);
      return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    setup(false, editor, [document], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    const nativeDoc = document as unknown as vscode.TextDocument;
    await vi.waitFor(() => expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({
      status: "current", owner: "multi-document"
    }));
    requests.mockClear();
    mocks.writeReferenceClipboard.mockClear();
    const run = commandHandlerFor("nuinuiCAD.showEvaluationResult")!;
    const show = async (token: string) => {
      const position = document.positionAt(source.lastIndexOf(token));
      editor.selection = { active: position, anchor: position, start: position, end: position };
      await run();
      return pickers.at(-1)!;
    };
    const choose = async (picker: typeof pickers[number]) => {
      picker.selectedItems = picker.items.slice(0, 1);
      await picker.accept?.();
    };
    await writeFile(dependency, library + "// changed before dispatch\n");
    expect((await show("Width + 1")).items[0]?.label).toBe("Close");
    expect(requests).not.toHaveBeenCalled();
    expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
    await writeFile(dependency, library);
    const selected = await show("Width + 1");
    expect(selected.items).toEqual([expect.objectContaining({ label: "12", description: "= Width" })]);
    await choose(selected);
    const flag = await show("Flag");
    expect(flag.items).toEqual([expect.objectContaining({ label: "false", description: "= false" })]);
    await choose(flag);
    const word = await show("Text");
    expect(word.items).toEqual([expect.objectContaining({ label: '"cotton"', description: '= "cotton"' })]);
    await choose(word);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual([["12"], ["false"], ["cotton"]]);
    corrupt = true;
    expect((await show("Width + 1")).items[0]?.label).toBe("Close");
    corrupt = false;
    driftWhileEvaluating = true;
    expect((await show("Width + 1")).items[0]?.label).toBe("Close");
    driftWhileEvaluating = false;
    await writeFile(dependency, library);
    const beforeAccept = await show("Width + 1");
    expect(beforeAccept.items[0]?.label).toBe("12");
    await writeFile(dependency, library + "// changed before accept\n");
    await choose(beforeAccept);
    expect(mocks.writeReferenceClipboard.mock.calls).toEqual([["12"], ["false"], ["cotton"]]);
    expect(requests).toHaveBeenCalledTimes(6);
    expect(document.getText()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
  } finally {
    await rust.dispose();
    await rm(folder, { recursive: true, force: true });
  }
}, 30_000);

it.each([
  { stage: "S0", ordered: false, materialized: false }, { stage: "S0", ordered: true, materialized: false },
  { stage: "S1", ordered: false, materialized: true }, { stage: "S1", ordered: true, materialized: true },
  { stage: "S2", ordered: false, materialized: false }, { stage: "S2", ordered: true, materialized: false },
  { stage: "S3a", ordered: false, materialized: true }, { stage: "S3a", ordered: true, materialized: true },
  { stage: "S3b", ordered: false, materialized: true }, { stage: "S3b", ordered: true, materialized: true },
  { stage: "Operand", ordered: false, materialized: false }, { stage: "Operand", ordered: true, materialized: false },
  { stage: "ConstOperand", ordered: false, materialized: true }, { stage: "ConstOperand", ordered: true, materialized: true }
].map(entry=>({...entry,issue:entry.stage.endsWith("Operand")?"#2214":"#2202",route:entry.stage.endsWith("Operand")?"operand":"declaration"})))("$issue $stage registered graph drawable $route (instance/carry=$ordered)", async ({ stage, ordered, materialized }) => {
  const operand = stage === "Operand";
  const constOperand = stage === "ConstOperand";
  const member = stage === "S3b";
  const nonpoint = stage === "S2" || stage === "S3a" || member;
  const fromNonpoint = stage === "S3a";
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2202-native-")));
  const path = join(folder, "root.nui");
  const dependency = join(folder, "library.nui");
  const library = "nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}\n";
  const source = ['nui 1', 'import "./library.nui" as lib',
    ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry count: number = 0 {",
      "  next count = count + 1", "}"] : []),
    ...(constOperand ? ["const Immutable:point=coordinate(x:25,y:10)", "const Twin:point=coordinate(x:-9,y:12)",
      "line RootRead=segment(start:Immutable,end:Twin)", "namespace Details {",
      "  const Immutable:point=coordinate(x:7,y:8)", "  line NestedRead=segment(start:Immutable,end:(0,0))",
      "  const NestedAlias:point=Immutable","  line NestedAliasRead=segment(start:(0,0),end:NestedAlias)", "}",
      "const ConstAlias:point=Immutable", "line AliasConstRead=segment(start:ConstAlias,end:ConstAlias)",
      "const DeepAlias:point=ConstAlias","line DeepAliasRead=segment(start:DeepAlias,end:(0,0))",
      "point FailedSource=coordinate(x:3,y:1/0)", "line FailedRead=segment(start:Immutable,end:FailedSource)",
      "line FailedAliasRead=segment(start:ConstAlias,end:FailedSource)",
      "point BetweenA=coordinate(x:-4,y:6)","point BetweenB=coordinate(x:20,y:14)",
      "const BetweenMid:point=between(start:BetweenA,end:BetweenB,ratio:0.25)",
      "const BetweenEnd:point=between(start:BetweenA,end:BetweenB,ratio:1)",
      "line BetweenRead=segment(start:BetweenMid,end:BetweenEnd)",
      "line FailedBetweenRead=segment(start:BetweenMid,end:FailedSource)",
      "const BetweenAlias:point=BetweenMid","line BetweenAliasRead=segment(start:BetweenAlias,end:(0,0))"] :
      operand ? ["point Ratio = coordinate(x: 25,y:10)", "point Other = coordinate(x:-9,y:12)",
      "line RootRead = segment(start: Ratio,end: Other)", "namespace Details {", "  point Ratio = coordinate(x: 7,y:8)",
      "  line NestedRead = segment(start: Ratio,end: Other)", "  namespace Deep {", "    point Anchor = coordinate(x:-3,y:17)", "  }",
      "  line DeepRead = segment(start: (0,0),end: Deep::Anchor)", "}", "line Qualified = segment(start: Details::Ratio,end: Other)",
      "line QualifiedDeep = segment(start: Details::Deep::Anchor,end: Other)", "line Absolute = segment(start: ::Details::Ratio,end: Other)",
      "line Base = segment(start: Ratio,end: (35,12))", "line Derived = segment(start: Base#end,end: Base#start)",
      "namespace Endpoints {", "  line Base = segment(start:(8,9),end:(12,20))", "  line LocalDerived = segment(start:Base#start,end:Base#end)", "}",
      ...(ordered?["line MovedBase = segment(start:(0,0),end:(10,0))","line BeforeMove = segment(start:MovedBase#start,end:(0,0))",
        "move MovedBase(from:(0,0),to:(10,20))","line AfterMove = segment(start:MovedBase#end,end:(0,0))"]:[]),
      "point FailedSource = coordinate(x:3,y:1/0)", "line FailedRead = segment(start: FailedSource,end: Other)",
      "line PolarRead=polar(start:Ratio,angle:0,length:10)","line PolarOther=polar(start:Other,angle:90,length:10)",
      "namespace PolarScope {","  point Ratio=coordinate(x:7,y:8)","  line PolarNested=polar(start:Ratio,angle:0,length:10)","}",
      "line PolarQualified=polar(start:Details::Ratio,angle:0,length:10)","line PolarFailed=polar(start:Ratio,angle:0,length:1/0)",
      "arc ArcRead=arc(center:Ratio,radius:5,start:0,end:90)","arc ArcOther=arc(center:Other,radius:5,start:90,end:180)",
      "namespace ArcScope {","  point Ratio=coordinate(x:7,y:8)","  arc ArcNested=arc(center:Ratio,radius:5,start:0,end:90)","}",
      "arc ArcQualified=arc(center:Details::Ratio,radius:5,start:0,end:90)","arc ArcFailed=arc(center:Ratio,radius:1/0,start:0,end:90)",
      "point OffsetRead=offset(from:Ratio,dx:5,dy:-2)","point OffsetOther=offset(from:Other,dx:-3,dy:4)",
      "namespace OffsetScope {","  point Ratio=coordinate(x:7,y:8)","  point OffsetNested=offset(from:Ratio,dx:5,dy:-2)","}",
      "point OffsetQualified=offset(from:Details::Ratio,dx:5,dy:-2)","point OffsetFailed=offset(from:Ratio,dx:1/0,dy:2)",
      "point PolarPointRead=polar(from:Ratio,angle:0,distance:5)","point PolarPointOther=polar(from:Other,angle:90,distance:4)",
      "namespace PolarPointScope {","  point Ratio=coordinate(x:7,y:8)","  point PolarPointNested=polar(from:Ratio,angle:0,distance:5)","}",
      "point PolarPointQualified=polar(from:Details::Ratio,angle:0,distance:5)","point PolarPointFailed=polar(from:Ratio,angle:0,distance:1/0)",
      "curve BezierRead=bezier(start:Ratio,end:Other,startAngle:0,startLength:3,endAngle:0,endLength:3)",
      "curve BezierQualified=bezier(start:Details::Ratio,end:Other,startAngle:0,startLength:3,endAngle:0,endLength:3)",
      "curve BezierFailed=bezier(start:Ratio,end:Other,startAngle:1/0,startLength:3,endAngle:0,endLength:3)",
      "curve BezierEndRead=bezier(start:Other,end:Ratio,startAngle:0,startLength:3,endAngle:0,endLength:3)",
      "curve BezierEndQualified=bezier(start:Other,end:Details::Ratio,startAngle:0,startLength:3,endAngle:0,endLength:3)",
      "curve BezierEndFailed=bezier(start:Other,end:Ratio,startAngle:1/0,startLength:3,endAngle:0,endLength:3)",
      "namespace BezierScope {","  point Ratio=coordinate(x:7,y:8)","  point Other=coordinate(x:17,y:8)",
      "  curve BezierNested=bezier(start:Ratio,end:Other,startAngle:0,startLength:3,endAngle:0,endLength:3)","}",
      "point BetweenRead=between(start:Ratio,end:Other,ratio:0.25)","point BetweenEndRead=between(start:Other,end:Ratio,distance:2.5)",
      "point BetweenQualified=between(start:Details::Ratio,end:Other,ratio:0.25)","point BetweenFailed=between(start:Ratio,end:Other,ratio:1/0)",
      "point BetweenEndQualified=between(start:Other,end:Details::Ratio,ratio:0.25)","point BetweenEndFailed=between(start:Other,end:Ratio,distance:1/0)",
      "namespace BetweenScope {","  point Ratio=coordinate(x:7,y:8)","  point Other=coordinate(x:17,y:8)",
      "  point BetweenNested=between(start:Ratio,end:Other,ratio:0.25)","}"] :
      member ? ["line Seed = segment(start: (0,0), end: (100,0))", "point Cut = coordinate(x: 40,y: 0)",
      "extract Split(source: Seed, parts: [Ratio: start..Cut, Peer: Cut..end])", "namespace Details {",
      "  transformCopy Copies(startPoint: (0,0), endPoint: (20,30), parts: [Ratio: Seed])", "}",
      "point FailedSource = coordinate(x: 3, y: 1/0)", "line BadSource = segment(start: FailedSource, end: (5,5))",
      "transformCopy Probes(startPoint: (0,0), parts: [Good: Seed, Failed: BadSource])"] : fromNonpoint ? ["const RootSource: line = segment(start: (0,0), end: (10,0))", "line Ratio = from(source: RootSource)",
      "line OtherSource = segment(start: (0,0), end: (0,6))", "namespace Details {", "  path Ratio = from(source: OtherSource)", "}",
      "point FailedSource = coordinate(x: 3, y: 1/0)", "line BadSource = segment(start: FailedSource, end: (5,5))",
      "line Failed = from(source: BadSource)"] : nonpoint ? ["line Ratio = segment(start: (0,0), end: (10,0))", "namespace Details {",
      "  line Ratio = segment(start: (0,0), end: (0,6))", "}",
      'text Caption = label(text: "probe", anchor: (2,3), size: 6, angleDeg: -30)',
      'image Picture = image(source: "positive.png", origin: (2,3), naturalWidthPx: 300, naturalHeightPx: 150, sourceDpi: 300, targetPixelsPerMm: 10, scale: 2, angleDeg: -30, mirrorX: false)',
      "point FailedSource = coordinate(x: 3, y: 1/0)", "line Failed = segment(start: FailedSource, end: (5,5))"] :
      materialized ? ["const P: point = coordinate(x: 25, y: 10)", "point Ratio = from(source: P)",
      "point Original = coordinate(x: -9, y: 12)", "namespace Details {", "  point Ratio = from(source: Original)", "}",
      "point FailedSource = coordinate(x: 3, y: 1/0)", "point Failed = from(source: FailedSource)"] : [
      "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 100, y: 40)",
      "point Ratio = between(start: A, end: B, ratio: 0.25)",
      "namespace Details {", "  point Ratio = coordinate(x: -9, y: 12)", "}",
      "point Failed = coordinate(x: 3, y: 1/0)"]),
    ...(ordered ? ["instance Part = lib::Mark()"] : [])].join(ordered ? "\r\n" : "\n");
  const document = documentFor(path, `file://${path}`, source);
  document.languageId = "nui";
  const editor = editorFor(document);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const requests = trackMock(vi.fn(rust.evaluateInput));
  let failNative = false;
  let drift = false;
  const pickers: Array<{ items: readonly vscode.QuickPickItem[]; selectedItems: readonly vscode.QuickPickItem[];
    accept?: () => unknown; dismiss?: () => unknown; dispose: () => void }> = [];
  try {
    await writeFile(path, source);
    await writeFile(dependency, library);
    mocks.evaluateRust = async input => {
      if (failNative) { await requests(input); throw new Error("Rust unavailable"); }
      const result = await requests(input);
      if (drift) await writeFile(dependency, library + "// stale after dispatch\n");
      return result;
    };
    mocks.createEvaluationResultPicker = () => {
      const picker = {
        items: [] as readonly vscode.QuickPickItem[],
        selectedItems: [] as readonly vscode.QuickPickItem[],
        accept: undefined as (() => unknown) | undefined,
        dismiss: undefined as (() => unknown) | undefined,
        show: trackMock(vi.fn()), hide: trackMock(vi.fn()), dispose: trackMock(vi.fn()),
        onDidAccept: (listener: () => unknown) => { picker.accept = listener; return disposable(); },
        onDidHide: (listener: () => unknown) => { picker.dismiss = listener; return disposable(); }
      };
      pickers.push(picker);
      return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    setup(false, editor, [document], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    const nativeDoc = document as unknown as vscode.TextDocument;
    await vi.waitFor(() => expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({
      status: "current", owner: "multi-document"
    }));
    requests.mockClear();
    mocks.writeReferenceClipboard.mockClear();
    const run = commandHandlerFor("nuinuiCAD.showEvaluationResult")!;
    const show = async (offset: number) => {
      const position = document.positionAt(offset);
      editor.selection = { active: position, anchor: position, start: position, end: position };
      await run();
      return pickers.at(-1)!;
    };
    const lineDescriptions = ["= Line length", "= Start point", "= End point", "= Start angle", "= End angle"] as const;
    const pointDescriptions = ["= Coordinates", "= x", "= y"] as const;
    const pathDescriptions = ["= Path length", "= Start point", "= End point", "= Closed", "= Start angle", "= End angle"] as const;
    const cases = constOperand ? [
      {offset:source.indexOf("start:Immutable")+"start:".length,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("end:Twin")+"end:".length+1,labels:["(-9, 12)","-9","12"],values:["(-9, 12)","-9","12"],descriptions:pointDescriptions},
      {offset:source.indexOf("start:Immutable",source.indexOf("line NestedRead"))+"start:Immutable".length,labels:["(7, 8)","7","8"],values:["(7, 8)","7","8"],descriptions:pointDescriptions},
      {offset:source.indexOf("start:ConstAlias")+"start:".length,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("end:ConstAlias")+"end:ConstAlias".length,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("end:NestedAlias")+"end:".length+1,labels:["(7, 8)","7","8"],values:["(7, 8)","7","8"],descriptions:pointDescriptions},
      {offset:source.indexOf("start:BetweenMid")+"start:".length,labels:["(2, 8)","2","8"],values:["(2, 8)","2","8"],descriptions:pointDescriptions},
      {offset:source.indexOf("end:BetweenEnd")+"end:BetweenEnd".length,labels:["(20, 14)","20","14"],values:["(20, 14)","20","14"],descriptions:pointDescriptions}
    ] : operand ? [
      {offset:source.indexOf("start: Ratio")+"start: ".length,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("end: Other")+"end: ".length+1,labels:["(-9, 12)","-9","12"],values:["(-9, 12)","-9","12"],descriptions:pointDescriptions},
      {offset:source.indexOf("start: Ratio",source.indexOf("line NestedRead"))+"start: Ratio".length,labels:["(7, 8)","7","8"],values:["(7, 8)","7","8"],descriptions:pointDescriptions},
      {offset:source.indexOf("Details::Ratio"),labels:["(7, 8)","7","8"],values:["(7, 8)","7","8"],descriptions:pointDescriptions},
      {offset:source.indexOf("Deep::Anchor")+"Deep::Anchor".length,labels:["(-3, 17)","-3","17"],values:["(-3, 17)","-3","17"],descriptions:pointDescriptions},
      {offset:source.indexOf("Details::Deep::Anchor")+"Details::Deep:".length,labels:["(-3, 17)","-3","17"],values:["(-3, 17)","-3","17"],descriptions:pointDescriptions},
      {offset:source.indexOf("Base#end")+"Base#end".length,labels:["(35, 12)","35","12"],values:["(35, 12)","35","12"],descriptions:pointDescriptions},
      {offset:source.indexOf("Base#start")+4,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("Base#start",source.indexOf("line LocalDerived"))+6,labels:["(8, 9)","8","9"],values:["(8, 9)","8","9"],descriptions:pointDescriptions},
      {offset:source.indexOf("start:Ratio",source.indexOf("line PolarRead"))+"start:".length,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("start:Other",source.indexOf("line PolarOther"))+"start:".length+1,labels:["(-9, 12)","-9","12"],values:["(-9, 12)","-9","12"],descriptions:pointDescriptions},
      {offset:source.indexOf("start:Ratio",source.indexOf("line PolarNested"))+"start:Ratio".length,labels:["(7, 8)","7","8"],values:["(7, 8)","7","8"],descriptions:pointDescriptions},
      {offset:source.indexOf("center:Ratio",source.indexOf("arc ArcRead"))+"center:".length,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("center:Other",source.indexOf("arc ArcOther"))+"center:".length+1,labels:["(-9, 12)","-9","12"],values:["(-9, 12)","-9","12"],descriptions:pointDescriptions},
      {offset:source.indexOf("center:Ratio",source.indexOf("arc ArcNested"))+"center:Ratio".length,labels:["(7, 8)","7","8"],values:["(7, 8)","7","8"],descriptions:pointDescriptions},
      {offset:source.indexOf("from:Ratio",source.indexOf("point OffsetRead"))+"from:".length,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("from:Other",source.indexOf("point OffsetOther"))+"from:".length+1,labels:["(-9, 12)","-9","12"],values:["(-9, 12)","-9","12"],descriptions:pointDescriptions},
      {offset:source.indexOf("from:Ratio",source.indexOf("point OffsetNested"))+"from:Ratio".length,labels:["(7, 8)","7","8"],values:["(7, 8)","7","8"],descriptions:pointDescriptions},
      {offset:source.indexOf("from:Ratio",source.indexOf("point PolarPointRead"))+"from:".length,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("from:Other",source.indexOf("point PolarPointOther"))+"from:".length+1,labels:["(-9, 12)","-9","12"],values:["(-9, 12)","-9","12"],descriptions:pointDescriptions},
      {offset:source.indexOf("from:Ratio",source.indexOf("point PolarPointNested"))+"from:Ratio".length,labels:["(7, 8)","7","8"],values:["(7, 8)","7","8"],descriptions:pointDescriptions} ,
      {offset:source.indexOf("start:Ratio",source.indexOf("curve BezierRead"))+"start:".length,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("end:Other",source.indexOf("curve BezierRead"))+"end:".length+1,labels:["(-9, 12)","-9","12"],values:["(-9, 12)","-9","12"],descriptions:pointDescriptions},
      {offset:source.indexOf("end:Ratio",source.indexOf("curve BezierEndRead"))+"end:Ratio".length,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("start:Ratio",source.indexOf("curve BezierNested"))+"start:Ratio".length,labels:["(7, 8)","7","8"],values:["(7, 8)","7","8"],descriptions:pointDescriptions},
      {offset:source.indexOf("end:Other",source.indexOf("curve BezierNested"))+"end:Other".length,labels:["(17, 8)","17","8"],values:["(17, 8)","17","8"],descriptions:pointDescriptions},
      {offset:source.indexOf("start:Ratio",source.indexOf("point BetweenRead"))+"start:".length,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("end:Other",source.indexOf("point BetweenRead"))+"end:Other".length,labels:["(-9, 12)","-9","12"],values:["(-9, 12)","-9","12"],descriptions:pointDescriptions},
      {offset:source.indexOf("end:Ratio",source.indexOf("point BetweenEndRead"))+"end:Ratio".length,labels:["(25, 10)","25","10"],values:["(25, 10)","25","10"],descriptions:pointDescriptions},
      {offset:source.indexOf("start:Ratio",source.indexOf("point BetweenNested"))+"start:Ratio".length,labels:["(7, 8)","7","8"],values:["(7, 8)","7","8"],descriptions:pointDescriptions},
      {offset:source.indexOf("end:Other",source.indexOf("point BetweenNested"))+"end:Other".length,labels:["(17, 8)","17","8"],values:["(17, 8)","17","8"],descriptions:pointDescriptions}
    ] : member ? [
      { offset: source.indexOf("Ratio: start"), labels: ["40 mm", "(0, 0)", "(40, 0)", "false", "0", "180"],
        values: ["40", "(0, 0)", "(40, 0)", "false", "0", "180"], descriptions:pathDescriptions },
      { offset: source.indexOf("Ratio: Seed"), labels: ["100 mm", "(20, 30)", "(120, 30)", "false", "0", "180"],
        values: ["100", "(20, 30)", "(120, 30)", "false", "0", "180"], descriptions:pathDescriptions },
      { offset: source.indexOf("Good: Seed"), labels: ["100 mm", "(0, 0)", "(100, 0)", "false", "0", "180"],
        values: ["100", "(0, 0)", "(100, 0)", "false", "0", "180"], descriptions:pathDescriptions }
    ] : nonpoint ? [
      { offset: source.indexOf("line Ratio") + 5, labels: ["10 mm", "(0, 0)", "(10, 0)", "0", "180"],
        values: ["10", "(0, 0)", "(10, 0)", "0", "180"], descriptions: lineDescriptions },
      { offset: source.lastIndexOf(fromNonpoint ? "path Ratio" : "line Ratio") + 5, labels: ["6 mm", "(0, 0)", "(0, 6)", "90", "270"],
        values: ["6", "(0, 0)", "(0, 6)", "90", "270"], descriptions: lineDescriptions },
      ...(!fromNonpoint ? [{ offset: source.indexOf("text Caption") + 5, labels: ['"probe"', "(2, 3)", "6", "-30"],
        values: ["probe", "(2, 3)", "6", "-30"], descriptions: ["= Text", "= Anchor", "= Font size", "= Angle"] },
        { offset: source.indexOf("image Picture") + 6, labels: ["(2, 3)", "50.8", "25.4", "-30"],
          values: ["(2, 3)", "50.8", "25.4", "-30"], descriptions: ["= Origin", "= Width", "= Height", "= Angle"] }] : [])
    ] : [
      { offset: source.indexOf("point Ratio") + 6, labels: ["(25, 10)", "25", "10"], values: ["(25, 10)", "25", "10"], descriptions: pointDescriptions },
      { offset: source.lastIndexOf("point Ratio") + 6, labels: ["(-9, 12)", "-9", "12"], values: ["(-9, 12)", "-9", "12"], descriptions: pointDescriptions },
      ...(!materialized ? [{offset:source.indexOf("start: A")+"start: ".length,labels:["(0, 0)","0","0"],values:["(0, 0)","0","0"],descriptions:pointDescriptions}] : [])
    ];
    for (const { offset, values, labels, descriptions } of cases) {
      for (const [row, value] of values.entries()) {
        const count = requests.mock.calls.length;
        const copies = mocks.writeReferenceClipboard.mock.calls.length;
        const picker = await show(offset);
        expect(picker.items.map(item => [item.label, item.description])).toEqual(labels.map((label, index) => [label, descriptions[index]]));
        expect(requests).toHaveBeenCalledTimes(count + 1);
        expect(requests.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
        picker.selectedItems = [picker.items[row]!];
        await picker.accept?.();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies + 1);
        expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(value);
      }
    }
    if(operand&&ordered){
      const before=requests.mock.calls.length;
      for(const token of ["MovedBase#start","MovedBase#end"])expect((await show(source.indexOf(token))).items.map(row=>row.label)).toEqual(["Close"]);
      expect(requests).toHaveBeenCalledTimes(before);
    }
    const rootCase=cases[operand?6:0]!;
    const rootOffset = rootCase.offset;
    const count = requests.mock.calls.length;
    const copies = mocks.writeReferenceClipboard.mock.calls.length;
    await writeFile(dependency, library + "// stale before dispatch\n");
    expect((await show(rootOffset)).items.map(row => row.label)).toEqual(["Close"]);
    expect(requests).toHaveBeenCalledTimes(count);
    await writeFile(dependency, library);
    failNative = true;
    expect((await show(rootOffset)).items.map(row => row.label)).toEqual(["Close"]);
    failNative = false;
    expect(requests).toHaveBeenCalledTimes(count + 1);
    drift = true;
    expect((await show(rootOffset)).items.map(row => row.label)).toEqual(["Close"]);
    drift = false;
    expect(requests).toHaveBeenCalledTimes(count + 2);
    await writeFile(dependency, library);
    const stale = await show(rootOffset);
    expect(stale.items.map(row => row.label)).toEqual(rootCase.labels);
    await writeFile(dependency, library + "// stale before accept\n");
    stale.selectedItems = stale.items.slice(0, 1);
    await stale.accept?.();
    expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    await writeFile(dependency, library);
    expect((await show(constOperand ? source.indexOf("start:DeepAlias")+"start:".length : operand ? source.indexOf("::Details::Ratio",source.indexOf("line Absolute")) : member ? source.indexOf("source: Seed") + "source: ".length : fromNonpoint ? source.indexOf("source: RootSource") + "source: ".length :
      nonpoint ? source.indexOf("start: FailedSource") + "start: ".length :
      materialized ? source.indexOf("source: P") + "source: ".length : source.indexOf("between(start: A"))).items.map(row => row.label)).toEqual(["Close"]);
    // #2214 admits ordinary relative segment source points. The S2 failed
    // source operand now makes one canonical request and still cannot copy;
    // the construction callee remains outside the new lane.
    const failedOperandAdmitted=stage==="S2";
    expect(requests).toHaveBeenCalledTimes(count + 3 + Number(failedOperandAdmitted));
    if(failedOperandAdmitted){
      expect((await show(source.indexOf("segment(start: FailedSource"))).items.map(row=>row.label)).toEqual(["Close"]);
      expect(requests).toHaveBeenCalledTimes(count+4);
    }
    if(member){
      expect((await show(source.indexOf("extract Split")+8)).items.map(row=>row.label)).toEqual(["Close"]);
      expect(requests).toHaveBeenCalledTimes(count+3);
    }
    const failed = await show(constOperand ? source.indexOf("start:Immutable",source.indexOf("line FailedRead"))+"start:".length : operand ? source.indexOf("start: FailedSource")+"start: ".length : member ? source.indexOf("Failed: BadSource") : nonpoint ? source.indexOf("line Failed =") + 5 : source.indexOf("point Failed =") + 6);
    expect(failed.items.map(row => row.label)).toEqual(["Close"]);
    expect(requests).toHaveBeenCalledTimes(count + 4 + Number(failedOperandAdmitted));
    failed.selectedItems = failed.items.slice(0, 1);
    await failed.accept?.();
    expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    if(operand)for(const [key,category,form] of [["start","line","Polar"],["center","arc","Arc"],["from","point","Offset"],["from","point","PolarPoint"],["start","curve","Bezier"],["end","curve","BezierEnd"],["start","point","Between"],["end","point","BetweenEnd"]]){
      const offset=source.indexOf(key+":Ratio",source.indexOf(category+" "+form+"Read"))+key.length+1;
      const before=requests.mock.calls.length;
      for(const [line,token] of [[form+"Qualified","Details::Ratio"],[form+"Failed","Ratio"]]){
        const at=source.indexOf(key+":"+token,source.indexOf(category+" "+line))+key.length+1;
        expect((await show(at)).items.map(row=>row.label)).toEqual(["Close"]);
      }
      expect(requests).toHaveBeenCalledTimes(before);
      await writeFile(dependency,library+"// polar stale before dispatch\n");
      expect((await show(offset)).items.map(row=>row.label)).toEqual(["Close"]);expect(requests).toHaveBeenCalledTimes(before);
      await writeFile(dependency,library);
      failNative=true;expect((await show(offset)).items.map(row=>row.label)).toEqual(["Close"]);failNative=false;
      drift=true;expect((await show(offset)).items.map(row=>row.label)).toEqual(["Close"]);drift=false;
      expect(requests).toHaveBeenCalledTimes(before+2);await writeFile(dependency,library);
      const stalePolar=await show(offset);expect(stalePolar.items[0]?.label).toBe("(25, 10)");
      await writeFile(dependency,library+"// polar stale before accept\n");stalePolar.selectedItems=stalePolar.items.slice(0,1);await stalePolar.accept?.();
      await writeFile(dependency,library);
      const cancelled=await show(offset);expect(cancelled.items[0]?.label).toBe("(25, 10)");expect(cancelled.dismiss).toBeTypeOf("function");await cancelled.dismiss?.();
      expect(requests).toHaveBeenCalledTimes(before+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    }
    if(constOperand){
      for(const [token,failedLine,label] of [["ConstAlias","FailedAliasRead","(25, 10)"],["BetweenMid","FailedBetweenRead","(2, 8)"]]){
        const offset=source.indexOf("start:"+token)+"start:".length;
        const before=requests.mock.calls.length;
        await writeFile(dependency,library+"// const operand stale before dispatch\n");
        expect((await show(offset)).items.map(row=>row.label)).toEqual(["Close"]);expect(requests).toHaveBeenCalledTimes(before);
        await writeFile(dependency,library);
        failNative=true;expect((await show(offset)).items.map(row=>row.label)).toEqual(["Close"]);failNative=false;
        drift=true;expect((await show(offset)).items.map(row=>row.label)).toEqual(["Close"]);drift=false;
        expect(requests).toHaveBeenCalledTimes(before+2);await writeFile(dependency,library);
        const stale=await show(offset);expect(stale.items[0]?.label).toBe(label);
        await writeFile(dependency,library+"// const operand stale before accept\n");stale.selectedItems=stale.items.slice(0,1);await stale.accept?.();
        await writeFile(dependency,library);
        const failed=await show(source.indexOf("start:"+token,source.indexOf("line "+failedLine))+"start:".length);
        expect(failed.items.map(row=>row.label)).toEqual(["Close"]);
        failed.selectedItems=failed.items.slice(0,1);await failed.accept?.();
        const cancelled=await show(offset);expect(cancelled.items[0]?.label).toBe(label);
        expect(cancelled.dismiss).toBeTypeOf("function");await cancelled.dismiss?.();
        expect(requests).toHaveBeenCalledTimes(before+5);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
      }
      const before=requests.mock.calls.length;
      expect((await show(source.indexOf("start:BetweenAlias")+"start:".length)).items.map(row=>row.label)).toEqual(["Close"]);
      expect(requests).toHaveBeenCalledTimes(before);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    }
    expect(document.getText()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
  } finally {
    await rust.dispose();
    await rm(folder, { recursive: true, force: true });
  }
}, 30_000);

it("#1950 consumes real ordered Rust execution histories and preserves nested shadowing", async () => {
  const lines = [
    "nui 1",
    "const width: number = 3",
    "namespace Inner {",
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
  const transport = trackMock(vi.fn(client.evaluateInput));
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

it.each([false, true])("#2620 lists only the applicable conversions in a Module Group (saved import: %s)", async (saved) => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2620-")));
  const path = join(folder, "pattern.nui");
  const source = [
    "nui 1", ...(saved ? ['import "./library.nui" as lib'] : []),
    saved ? "module Draft(Base: point) {" : "module Draft() {", "  namespace Piece {",
    "    point Anchor = coordinate(x: 3, y: 4)",
    saved ? "    point Offset = offset(from: Base, dx: 1, dy: 2)"
      : "    point Offset = offset(from: Anchor, dx: 1, dy: 2)",
    "    const Helper: point = coordinate(x: 6, y: 7)",
    "    const Scalar: number = 5",
    "    // comment", "    ", "  }", "}", "example {",
    ...(saved ? ["  instance External = lib::Public()", "  instance Demo = Draft(Base: External.Tip)"]
      : ["  instance Demo = Draft()"]), "}"
  ].join("\n");
  const document = documentFor(path, `file://${path}`, source);
  document.languageId = "nui";
  const editor = editorFor(document);
  const native = document as unknown as vscode.TextDocument;
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    await writeFile(join(folder, "library.nui"), "nui 1\nexport module Public() {\n  point Tip = coordinate(x: 8, y: 9)\n  export { Tip: Tip }\n}\n");
    context = setup(false, editor, [document], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    await vi.waitFor(() => expect(host?.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: saved ? "multi-document" : "local", documentVersion: document.version
    }));
    expect(mocks.diagnosticCollections.find(d => d.name === "nuinuiCAD")?.entries.get(document.uri.toString())).toEqual([]);
    const provider = mocks.codeActionRegistrations.find(isNuiRefactorRegistration)!
      .provider as vscode.CodeActionProvider;
    const conversionIds = ["nuinuiCAD.convertPointToCoordinate", "nuinuiCAD.convertGeometryToConst",
      "nuinuiCAD.convertConstToDrawableGeometry", "nuinuiCAD.convertPointToAngleDistanceOffset"];
    for (const [needle, expected, anchorNeedle] of [
      ["point Anchor", [conversionIds[3],conversionIds[1]]],
      ["y: 4)", [conversionIds[3],conversionIds[1]]],
      ["point Offset", [conversionIds[3], conversionIds[0], conversionIds[1]]],
      ["const Helper", [conversionIds[2]]],
      ["const Scalar", []],
      ["// comment", []],
      ["    \n  }", []],
      ["const Helper", [], "point Offset"]
    ] as const) {
      const active = document.positionAt(source.indexOf(needle) + (needle === "y: 4)" ? needle.length : 0));
      const anchor = anchorNeedle ? document.positionAt(source.indexOf(anchorNeedle)) : active;
      editor.selection = { active, anchor, start: anchor, end: active };
      editor.selections = [editor.selection];
      const actions = await provider.provideCodeActions(native, undefined as never, {
        diagnostics: [], triggerKind: vscode.CodeActionTriggerKind.Invoke,
        only: "refactor.rewrite" as unknown as vscode.CodeActionKind
      }, { isCancellationRequested: false } as vscode.CancellationToken);
      expect(actions?.flatMap(action => "kind" in action && action.command ? [action.command.command] : [])
        .filter(id => conversionIds.includes(id)), needle)
        .toEqual(expected);
    }
    expect(editor.edit).not.toHaveBeenCalled();
  } finally {
    for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it.each(["root","namespace","module-example","multiple","external","stale-selection","forged-source","forged-module-path","stale-menu","stale-graph","source-change","saved-change","cancelled","graph-runtime","retry-menu-lag","generated-conditional-demand"] as const)("#3042 registered Canvas to-const conversion: %s",withRegisteredHostProof(async scenario=>{
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3042-canvas-"));
  const path=join(folder,"pattern.nui");
  const root="nui 1\npoint Other = coordinate(x: 20, y: 30)\n";
  const source=root+(scenario==="namespace"?"namespace Draft {\n point Corner = coordinate(x: 3, y: 4)\n}\n":
    (scenario==="module-example"||scenario==="forged-module-path")?"module Piece(){\n point Corner = coordinate(x: 3, y: 4)\n}\nexample {\n instance A = Piece()\n instance B = Piece()\n}\n":
    scenario==="external"?'import "./lib.nui" as lib\ninstance A = lib::Piece()\n':(scenario==="stale-graph"||scenario==="saved-change"||scenario==="graph-runtime")?'import "./lib.nui" as lib\npoint Corner=coordinate(x:3,y:4)\ninstance A=lib::Piece()\n':
    scenario==="generated-conditional-demand"?[
      "point Corner = coordinate(x: 3, y: 4)",
      "module M(I:number){","point Guide=coordinate(x:I,y:0)","point Poison=coordinate(x:1/0,y:0)","export {Guide,Poison}","}",
      "for k in range(min:0,max:2,step:1){","const instance A=M(I:k+10)","const N:number=A.Guide#x","const instance B=M(I:N+10)","point P=coordinate(x:k,y:0)",
      "if(P#x>1){","point Force=from(source:B.Guide)","} else {","point Other=coordinate(x:k,y:-1)","}","}",""
    ].join("\n"):
    "point Corner = coordinate(x: 3, y: 4)\n");
  const document=documentFor(path,"file://"+path,source);
  document.languageId="nui";
  const raw=document.getText;
  document.getText=(range?:vscode.Range)=>range?raw().slice(document.offsetAt(range.start),document.offsetAt(range.end)):raw();
  const editor=editorFor(document);
  const caret=document.positionAt(source.indexOf("Other"));
  editor.selection={anchor:caret,active:caret,start:caret,end:caret};editor.selections=[editor.selection];
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("Missing native binary");
  const process=new RustEvaluationProcess(binary,{localLabelPresentation:true,scheduleReceipt:needsNativeScheduleReceipt});
  const generatedWireSpy=scenario==="generated-conditional-demand"?vi.spyOn(process,"requestWithWireReceipt"):undefined;
  const generatedProofSpy=scenario==="generated-conditional-demand"?vi.spyOn(process,"request"):undefined;
  let context:ReturnType<typeof setup>|undefined;
  try{
    mocks.actualNativeRustProcess=process;
    await writeFile(path,source);
    if(scenario==="external"||scenario==="stale-graph"||scenario==="saved-change"||scenario==="graph-runtime")await writeFile(join(folder,"lib.nui"),"nui 1\nexport module Piece(){\n point Corner=coordinate(x:3,y:4)\n export { Corner }\n}\n");
    context=setup(false,editor,[document],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    await vi.waitFor(()=>expect(host?.diagnosticsStateFor(document as unknown as vscode.TextDocument)).toMatchObject({status:"current",documentVersion:document.version}));
    await commandHandlerFor("nuinuiCAD.openCanvas")!();
    const panel=mocks.panels.at(-1)!;
    mocks.activeTabInput=canvasTabInputFor();
    mocks.activeTextEditor=null;
    emitTabGroupsChange();emitPanelViewState(panel);
    // Production registers both its protocol and editable-focus listeners.
    // The mock's convenience helper stores only the last listener; native
    // Webview delivery invokes every registered callback.
    const handle=async(message:unknown)=>{
      for(const [callback] of panel.webview.onDidReceiveMessage.mock.calls)
        await (callback as (message:unknown)=>Promise<void>)(message);
    };
    const incarnationId=await confirmRawCanvasIncarnation(panel,handle);
    await handle({type:"webviewAuthoritativeDocumentReady",documentVersion:document.version,incarnationId});
    const publication=panel.webview.postMessage.mock.calls.map(([message])=>message as import("../../src/vscode/protocol").ExtensionToVscodeMessage)
      .findLast(message=>message.type==="multiDocumentGraphPublication"&&message.status==="current");
    if(publication?.type!=="multiDocumentGraphPublication"||publication.status!=="current")throw Error("Missing graph publication");
    const nativeDoc=document as unknown as vscode.TextDocument;
    const diagnosticState=host?.diagnosticsStateFor(nativeDoc);
    const localPublication=host?.captureReferenceSpellingPublication(nativeDoc,source);
    const compiled=diagnosticState?.status==="current"&&diagnosticState.owner==="multi-document"?
      diagnosticState.snapshot.compiled:localPublication?.owner==="local"?localPublication.moduleCompiled:undefined;
    const sessionHost=mocks.outlineAnalysisSessionHost.mock.calls[0]?.[0] as {languageAnalysisSessionFor:(candidate:TestDocument)=>{runtimeEvaluationSnapshot:()=>{compiled:CompiledDslDocument}|undefined}};
    const authoritative=compiled??sessionHost.languageAnalysisSessionFor(document).runtimeEvaluationSnapshot()?.compiled;
    if(!authoritative)throw Error("Missing compiled target");
    const elements=authoritative.document?.elements??[];
    const chosen=elements.find(element=>element.name==="Corner"||element.name.endsWith(" Corner"));
    if(!chosen)throw Error("Missing selected Corner");
    const selected=scenario==="multiple"?[chosen.id,elements.find(element=>element.name==="Other")!.id]:[chosen.id];
    const selectionSnapshot={...canvasObservationSnapshotFor(document.version),
      compiledDocumentRevision:publication.graph.revision,selectedElementIds:selected,
      selectedElementSources:selectedElementSourcesForCanvasObservation(selected,authoritative,elements),
      nativeSelection:{generation:4,count:selected.length,containsGenerated:false,...(scenario==="external"?{containsReadOnlyOrdinary:true as const}:{})}};
    if(scenario==="graph-runtime")selectionSnapshot.selectedElementSources=[];
    if(scenario==="forged-source"){
      const other=elements.find(element=>element.name==="Other")!;
      const forged=selectedElementSourcesForCanvasObservation([other.id],authoritative,elements)[0]!;
      selectionSnapshot.selectedElementSources=[{...forged,runtimeElementId:chosen.id}];
    }
    if(scenario==="forged-module-path"){
      const entry=selectionSnapshot.selectedElementSources[0];
      if(!entry||!("runtimeKind" in entry))throw Error("Missing complete Module identity");
      const otherPath=elements.filter(element=>element.id!==chosen.id).flatMap(element=>
        selectedElementSourcesForCanvasObservation([element.id],authoritative,elements))
        .find(candidate=>"runtimeKind" in candidate&&candidate.runtimeKind==="moduleBody"&&candidate.sourceStatementPath.at(-1)===entry.sourceStatementPath.at(-1));
      if(!otherPath||!("runtimeKind" in otherPath))throw Error("Missing second runtime instance");
      selectionSnapshot.selectedElementSources=[{...otherPath,runtimeElementId:chosen.id}];
    }
    if(scenario==="stale-graph")selectionSnapshot.compiledDocumentRevision=publication.graph.revision-1;
    await handle({type:"canvasObservationPublication",snapshot:selectionSnapshot});
    const admitted=scenario!=="multiple"&&scenario!=="external";
    const positive=scenario==="root"||scenario==="namespace"||scenario==="module-example"||scenario==="graph-runtime"||scenario==="retry-menu-lag"||scenario==="generated-conditional-demand";
    await vi.waitFor(()=>expect(latestContextValueFor("nuinuiCAD.canvasHasGeometryConstConversionTarget")).toBe(admitted));
    if(positive)editor.edit.mockImplementationOnce(async(apply:(builder:TestEditor["editBuilder"])=>void)=>{
      apply(editor.editBuilder);
      const [range,replacement]=editor.editBuilder.replace.mock.calls.at(-1)! as [vscode.Range,string];
      const before=document.getText();
      document.setSourceText(before.slice(0,document.offsetAt(range.start))+replacement+before.slice(document.offsetAt(range.end)));
      document.version++;
      emitDocumentChange(document);
      return true;
    });
    const nativeRequest=process.request.bind(process);
    const cancelToken={isCancellationRequested:false,onCancellationRequested:()=>disposable()} as vscode.CancellationToken;
    const progressSpy=scenario==="cancelled"?trackMock(vi.spyOn(vscode.window,"withProgress").mockImplementationOnce(
      (_options,task)=>Promise.resolve(task({report:()=>{}},cancelToken)))):undefined;
    const requestSpy=(scenario==="stale-selection"||scenario==="source-change"||scenario==="saved-change"||scenario==="cancelled"||scenario==="retry-menu-lag")?vi.spyOn(process,"request").mockImplementationOnce(async(input)=>{
      if(scenario==="retry-menu-lag")throw Error("intentional native transport failure");
      const payload=await nativeRequest(input);
      if(scenario==="cancelled"){
        (cancelToken as {isCancellationRequested:boolean}).isCancellationRequested=true;
      }else if(scenario==="source-change"){
        document.setSourceText(source+"// edited during evaluation\n");document.version++;emitDocumentChange(document);
      }else if(scenario==="saved-change"){
        await writeFile(join(folder,"lib.nui"),"nui 1\nexport module Piece(){\n point Corner=coordinate(x:8,y:4)\n export { Corner }\n}\n");
        const watcher=mocks.savedFileWatchers[0]?.change;
        if(!watcher)throw Error("Missing saved dependency watcher");
        watcher(vscode.Uri.file(join(folder,"lib.nui")));
      }else await handle({type:"canvasObservationPublication",snapshot:{...selectionSnapshot,
        nativeSelection:{...selectionSnapshot.nativeSelection,generation:5}}});
      return payload;
    }):undefined;
    const menu={webview:"nuinuiCAD.canvas",webviewSection:"element","nuinuiCAD.canvasSnapshotReady":true,
      "nuinuiCAD.canvasSnapshotDocument":publication.hostDocumentUri,
      "nuinuiCAD.canvasSnapshotDocumentVersion":scenario==="stale-menu"?document.version-1:document.version,
      "nuinuiCAD.canvasSnapshotIncarnation":incarnationId,"nuinuiCAD.canvasSnapshotGeneration":4,
      "nuinuiCAD.canvasSnapshotSelectionCount":selected.length,
      "nuinuiCAD.canvasSnapshotCompiledRevision":selectionSnapshot.compiledDocumentRevision,
      "nuinuiCAD.canvasSnapshotEvaluationRequestRevision":selectionSnapshot.evaluationRequestRevision};
    if(scenario==="retry-menu-lag"){
      mocks.showInformationMessage.mockImplementation(async(_message:string,action?:string)=>action==="Retry"?"Retry":undefined);
      const prior=mocks.executeCommand.getMockImplementation();
      mocks.executeCommand.mockImplementation((id:string,...args:unknown[])=>id==="nuinuiCAD.convertGeometryToConst"?
        commandHandlerFor(id)!(...args):prior?.(id,...args));
    }
    if(scenario==="namespace"||scenario==="retry-menu-lag"){
      // Native right-click can fire before the active-tab event. The exact
      // captured Canvas, not the retained Source caret, owns the operation.
      mocks.activeTabInput=new mocks.TabInputText(document.uri);mocks.activeTextEditor=editor;
    }
    if(scenario==="root"||scenario==="source-change"||scenario==="stale-graph"||scenario==="stale-selection"||scenario==="saved-change"||scenario==="cancelled"||scenario==="graph-runtime"||scenario==="generated-conditional-demand")
      await commandHandlerFor("nuinuiCAD.convertGeometryToConst")!();
    else await commandHandlerFor("nuinuiCAD.convertGeometryToConst")!(menu);
    if(positive){
      if(scenario==="retry-menu-lag"){
        await vi.waitFor(()=>expect(editor.edit, JSON.stringify({info:mocks.showInformationMessage.mock.calls,commands:mocks.executeCommand.mock.calls,requests:requestSpy?.mock.calls.length})).toHaveBeenCalledOnce(), {timeout:5000});
        expect(mocks.executeCommand).toHaveBeenCalledWith("nuinuiCAD.convertGeometryToConst",menu);
      }
      expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
      expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith(expect.any(Object),"const Corner: point");
      expect(document.getText()).toBe(source.replace("point Corner","const Corner: point"));
      if(generatedProofSpy){
        const payloads=await Promise.all(generatedProofSpy.mock.results.filter(row=>row.type==="return").map(row=>row.value));
        const wires=await Promise.all(generatedWireSpy!.mock.results.filter(row=>row.type==="return").map(row=>row.value));
        const branchReceipts=[...payloads,...wires.map(row=>row.payload)].map(row=>row as EvaluationPayload).filter(payload=>payload.conditionEvaluationTraces?.length===3);
        expect(branchReceipts.length).toBeGreaterThan(0);
        for(const payload of branchReceipts){
          expect(payload.errors).toEqual([]);
          expect(payload.computedGeometry.filter(row=>row.name?.endsWith("Force"))).toEqual([expect.objectContaining({kind:"point",x:22})]);
          expect(payload.computedGeometry.filter(row=>row.name?.endsWith("Guide")).map(row=>row.kind==="point"&&row.x)).toEqual([12,22]);
          expect(payload.computedGeometry.filter(row=>row.name?.endsWith("] Other"))).toHaveLength(2);
          expect(payload.computedGeometry.filter(row=>row.name?.endsWith("Poison"))).toEqual([]);
        }
      }
      expect(editor.selection.active).toEqual(caret);
      await vi.waitFor(()=>expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({status:"current",documentVersion:document.version}));
      if(scenario==="root"){
        // The native shared document owns history without switching focus.
        const converted=document.getText();
        for(const [direction,next] of [["undo",source],["redo",converted]] as const){
          expect(panel.active).toBe(true);
          await handle({type:"webviewAuthoritativeDocumentReady",documentVersion:document.version,incarnationId});
          // Independent native history steps from this single editor edit.
          document.setSourceText(next);document.version++;emitDocumentChange(document,direction==="undo"?1:2);
          await vi.waitFor(()=>expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({status:"current",documentVersion:document.version}));
          expect(document.getText()).toBe(next);
          expect(editor.edit).toHaveBeenCalledTimes(1);
        }
      }
    }else {
      if(requestSpy)expect(requestSpy).toHaveBeenCalled();
      expect(editor.edit).not.toHaveBeenCalled();
      expect(document.getText()).toBe(scenario==="source-change"?source+"// edited during evaluation\n":source);
    }
    requestSpy?.mockRestore();progressSpy?.mockRestore();generatedProofSpy?.mockRestore();generatedWireSpy?.mockRestore();
  }finally{
    process.dispose();mocks.actualNativeRustProcess=undefined;
    for(const subscription of context?.subscriptions??[])subscription.dispose();
    await rm(folder,{recursive:true,force:true});
  }
}),30_000);

it.each([false, true])("#1624 measures native Source/Canvas work separately from explicit conversion (with local Module: %s)", async withModule => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-1624-work-"));
  const path = join(folder, "pattern.nui");
  const rootSource = "nui 1\npoint Corner = coordinate(x: 3, y: 4)\nline Edge = segment(start: (0, 0), end: Corner)\n";
  const source = rootSource + (withModule ? [
    "module Pattern(base: point) {",
    "  point Far = offset(from: base, dx: 20, dy: 0)",
    "  line Guide = segment(start: base, end: Far)",
    "  point Mid = onLine(from: Guide#start, distance: 3.3(step: 0.1))",
    "  point Read = offset(from: Mid, dx: 2, dy: 3)",
    "  line Output = segment(start: Read, end: Far)",
    "  export { Output }", "}",
    "instance One = Pattern(base: (0, 0))", "instance Two = Pattern(base: (100, 10))", ""
  ].join("\n") : "");
  const document = documentFor(path, `file://${path}`, source);
  document.languageId = "nui";
  const raw = document.getText;
  document.getText = (range?: vscode.Range) => range
    ? raw().slice(document.offsetAt(range.start), document.offsetAt(range.end))
    : raw();
  const editor = editorFor(document);
  const at = document.positionAt(source.indexOf("Corner"));
  editor.selection = { anchor: at, active: at, start: at, end: at };
  editor.selections = [editor.selection];
  const native = document as unknown as vscode.TextDocument;
  const compiles: Array<{ candidate: boolean }> = [];
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(process.env.NUI_1624_BASELINE!=="1"&&(typeof binary!=="string"||!binary))throw Error("missing Rust stdio binary");
  const nativeProcess=process.env.NUI_1624_BASELINE!=="1"?new RustEvaluationProcess(binary as string,{localLabelPresentation:true,scheduleReceipt:needsNativeScheduleReceipt}):undefined;
  const nativeRequests=nativeProcess&&trackMock(vi.spyOn(nativeProcess,"request"));
  const work = () => ({
    compiles: compiles.length,
    candidateCompiles: compiles.filter(entry => entry.candidate).length,
    sessions: observationInstrumentation.languageSessions.length,
    rustRequests: mocks.rustProcesses.reduce((count, process) => count + process.request.mock.calls.length, 0)+(nativeRequests?.mock.calls.length??0)
  });
  const rows: Record<string, ReturnType<typeof work>> = {};
  const since = (name: string, before: ReturnType<typeof work>) => {
    const now = work();
    rows[name] = {
      compiles: now.compiles - before.compiles, candidateCompiles: now.candidateCompiles - before.candidateCompiles,
      sessions: now.sessions - before.sessions, rustRequests: now.rustRequests - before.rustRequests
    };
  };
  setDslCompilerEntryObserverForTest(text => compiles.push({ candidate: text.includes("const Corner: point") }));
  let context: ReturnType<typeof setup> | undefined;
  try {
    mocks.actualNativeRustProcess=nativeProcess;
    await writeFile(path, source);
    const beforeOpen = work();
    context = setup(false, editor, [document], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    const settled = () => vi.waitFor(() => expect(host?.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: "local", documentVersion: document.version
    }));
    await settled();
    since("open", beforeOpen);
    const beforeEdit = work();
    document.setSourceText(source + "// normal edit\n");
    document.version++;
    emitDocumentChange(document);
    for (const listener of [...mocks.selectionChangeListeners]) listener({ textEditor: editor });
    await settled();
    since("editAndSelection", beforeEdit);
    const compilerDiagnostics = mocks.diagnosticCollections.find(d => d.name === "nuinuiCAD");
    expect(compilerDiagnostics?.entries.get(document.uri.toString())).toEqual([]);

    const registration = mocks.codeActionRegistrations.find(isNuiRefactorRegistration);
    const provider = registration!.provider as vscode.CodeActionProvider;
    const listing = (triggerKind: vscode.CodeActionTriggerKind) => provider.provideCodeActions(
      native, undefined as never,
      { diagnostics: [], triggerKind, only: "refactor" as unknown as vscode.CodeActionKind },
      { isCancellationRequested: false } as vscode.CancellationToken
    ) as vscode.CodeAction[];
    const isConversion = (action: vscode.CodeAction) =>
      ["nuinuiCAD.convertGeometryToConst", "nuinuiCAD.convertConstToDrawableGeometry"].includes(action.command?.command ?? "");
    const beforeListing = work();
    const automatic = listing(vscode.CodeActionTriggerKind.Automatic);
    const explicit = listing(vscode.CodeActionTriggerKind.Invoke);
    for (const action of explicit) await provider.resolveCodeAction?.(action, { isCancellationRequested: false } as vscode.CancellationToken);
    since("listingAndResolve", beforeListing);
    expect(automatic.map(action => action.command?.command)).toEqual(["nuinuiCAD.moveElementToGroup"]);
    expect(explicit.filter(action => !isConversion(action)).map(action => action.command?.command)).toEqual([
      "nuinuiCAD.extractModule", "nuinuiCAD.moveElementToGroup", "nuinuiCAD.convertPointToXYOffset", "nuinuiCAD.convertPointToAngleDistanceOffset"
    ]);

    const beforeCanvas = work();
    const panel = openPanelFor();
    await messageHandlerFor(panel)({ type: "webviewReady" });
    since("canvasOpen", beforeCanvas);
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "multiDocumentGraphPublication", status: "current",
      graph: expect.objectContaining({ rootSource: expect.objectContaining({ normalizedSource: document.getText() }) })
    }));
    expect(editor.edit).not.toHaveBeenCalled();
    for (const row of Object.values(rows)) expect(row.candidateCompiles).toBe(0);
    expect(rows.listingAndResolve).toEqual({ compiles: 0, candidateCompiles: 0, sessions: 0, rustRequests: 0 });

    if (process.env.NUI_1624_BASELINE !== "1") {
      expect(explicit.filter(isConversion).map(action => action.command?.command))
        .toEqual(["nuinuiCAD.convertGeometryToConst"]);
      mocks.activeTextEditor = editor;
      mocks.activeTabInput = new mocks.TabInputText(document.uri);
      // The genuine process owns its request/payload custody. A parity
      // callback cannot stand in for the production native receipt.
      const beforeCommand = work();
      const command = explicit.find(isConversion)!.command!;
      await commandHandlerFor(command.command)!(...command.arguments!);
      since("explicitConversion", beforeCommand);
      // Positive control: the instruments detect the deferred compiler and
      // production Rust request once the conversion command runs.
      expect(rows.explicitConversion?.candidateCompiles).toBe(1);
      expect(rows.explicitConversion?.rustRequests).toBe(2);
      expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
        undoStopBefore: true, undoStopAfter: true
      });
      expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith(
        { start: { line: 1, character: 0 }, end: { line: 1, character: "point Corner".length } },
        "const Corner: point"
      );
    }
    if (withModule && process.env.NUI_1624_BASELINE !== "1") {
      editor.edit.mockClear();
      editor.editBuilder.replace.mockClear();
      const site = document.positionAt(source.indexOf("Mid ="));
      editor.selection = { anchor: site, active: site, start: site, end: site };
      editor.selections = [editor.selection];
      const moduleActions = listing(vscode.CodeActionTriggerKind.Invoke).filter(isConversion);
      expect(moduleActions.map(action => action.command?.command)).toEqual(["nuinuiCAD.convertGeometryToConst"]);
      const beforeModuleCommand = work();
      const command = moduleActions[0]!.command!;
      await commandHandlerFor(command.command)!(...command.arguments!);
      since("moduleExplicitConversion", beforeModuleCommand);
      expect(rows.moduleExplicitConversion?.rustRequests).toBe(2);
      expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
        undoStopBefore: true, undoStopAfter: true
      });
      expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith(
        { start: { line: site.line, character: 2 }, end: { line: site.line, character: 11 } }, "const Mid: point"
      );
    }
    const evidencePath = process.env.NUI_1624_EVIDENCE_PATH;
    if (evidencePath && !withModule) await writeFile(evidencePath, JSON.stringify({
      sourceHash: createHash("sha256").update(source).digest("hex"), rows
    }));
  } finally {
    nativeRequests?.mockRestore();nativeProcess?.dispose();mocks.actualNativeRustProcess=undefined;
    setDslCompilerEntryObserverForTest();
    try {
      for (const subscription of context?.subscriptions ?? []) subscription.dispose();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
}, 30_000);



it("#2161 classifies every native and hidden command registration", async () => {
  const inventory = {
    "Canvas mutation": "inlineModuleInstance extractModule convertPointToXYOffset convertPointToAngleDistanceOffset duplicateAsSnapshot",
    "Canvas menu mutation": "webview.duplicateAsSnapshot",
    "Single proof": "copyCanvasReference goToSourceDefinition",
    "Selection": "clearCanvasSelection selectParentGroup selectInstance",
    "Source": "revealInCanvas pickReferenceFromCanvas replaceGeometryReferences moveElementToGroup convertPointToCoordinate shortenReference expandReference convertGeometryToConst convertConstToDrawableGeometry stepSourceValueForward stepSourceValueBackward showEvaluationResult generateRandomNumber copySourceGeometryReference addReturnGeometry addNamedObjectGeometry editNamedObjectMembers",
    "Open/find": "openCanvas findUnusedItems",
    "Output": "exportSewingJson showSeamLengths openOutputPreview revealInOutputPreview outputPreviewUndo outputPreviewRedo resetOutputPreviewView fitOutputPreview clearOutputPreviewFocus exportCurrentOutput",
    "Canvas history/view/create": "zoomInCanvas zoomOutCanvas resetCanvasView fitDrawing toggleCanvasPointNames toggleCanvasGeometryNames toggleCanvasDirectionArrows toggleCanvasFills toggleCanvasDraggableTargets toggleCanvasElementNames toggleCanvasPoints toggleCanvasGridSnap toggleCanvasGrid configureCanvasGrid createFreePointAtPointer",
    "Aliases": "webview.showCanvasPointNames webview.hideCanvasPointNames webview.showCanvasGeometryNames webview.hideCanvasGeometryNames webview.showCanvasDirectionArrows webview.hideCanvasDirectionArrows webview.showCanvasFills webview.hideCanvasFills webview.showCanvasDraggableTargets webview.hideCanvasDraggableTargets webview.showCanvasPoints webview.hideCanvasPoints webview.showCanvasGrid webview.hideCanvasGrid webview.canvasGridSettings webview.enableCanvasGridSnap webview.disableCanvasGridSnap",
  };
  const manifestIds = Object.values(inventory).flatMap(ids => ids.split(" ").map(id => "nuinuiCAD." + id));
  const hiddenIds = ["explainEmptyCanvasCopyShortcut", "explainEmptyCanvasDefinitionShortcut", "goToSourceDefinitionFromCanvasShortcut", "stepSourceValueForward.keybinding", "stepSourceValueBackward.keybinding", "applyChoiceQuickFix", "canvasNativeEditBusy", "tsConvertPointRefactor", "cancelTypeScriptPaintSourceIntent"]
    .map(id => "nuinuiCAD." + id);
  const manifest = JSON.parse(await readFile("vscode-extension/package.json", "utf8")) as {
    contributes: { commands: Array<{ command: string }> };
  };
  expect(manifestIds).toHaveLength(72);
  expect(new Set(manifestIds).size).toBe(72);
  expect(manifest.contributes.commands.map(item => item.command).sort()).toEqual([...manifestIds].sort());
  setup(false);
  const registered = mocks.registerCommand.mock.calls.map(([id]) => id).filter(id => typeof id === "string" && id.startsWith("nuinuiCAD."));
  expect(registered.filter(id=>id==='nuinuiCAD.canvasNativeEditBusy')).toHaveLength(1);
  expect(registered).not.toContain('nuinuiCAD.testTsCanvasHoldNativeResult');
  expect(registered).not.toContain('nuinuiCAD.testTsCanvasNumericStart');
  expect(registered).not.toContain('nuinuiCAD.testTsCanvasPaintRefreshFailure');
  expect(registered).not.toContain('nuinuiCAD.testTsNativeHistoryFrame');
  expect(registered.sort()).toEqual([...manifestIds, ...hiddenIds].sort());
});

it.each(
  (["local", "import-only", "instance"] as const).flatMap(mode =>
    (["shorten", "expand"] as const).flatMap(direction =>
      ["offset", "list", "knot", "materialization", "carryMaterialization"].map(family => [mode, direction, family] as const)))
)("#2119 registered Palette %s %s preserves the %s Source path", async (mode, direction, family) => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2119-"));
  const filename = join(folder, "root.nui");
  const library = join(folder, "library.nui");
  const dependency = "nui 1\nexport module Public() {\n  point Hidden = coordinate(x: 12, y: 9)\n}\n";
  const imported = mode !== "local";
  const requiredFamily: Record<string, string> = {
    offset: "point Probe = offset(from: $, dx: 1, dy: 0)",
    list: "line Probe = polyline(points: [A, (1, 2), $, A])",
    knot: "curve Probe = bezier(start: A, end: C, intermediates: [knot(angle: 0, point: $, incoming: 1, outgoing: 2)])",
    materialization: "point Probe = from(source: $)",
    carryMaterialization: "point Probe = from(source: $)"
  };
  const reference = family === "offset" ? "AB" : family === "carryMaterialization" ? "Pos" : "B";
  const property = family === "offset" ? "#end" : "";
  const from = direction === "shorten" ? `::Front::${reference}` : reference;
  const to = direction === "shorten" ? reference : `::Front::${reference}`;
  const template = [
    "nui 1", ...(imported ? ['import "./library.nui" as lib'] : []),
    ...(mode === "instance" ? ["instance Use = lib::Public()"] : []),
    "namespace Front {", "  point A = coordinate(x: 0, y: 0)",
    "  point B = coordinate(x: 6, y: 0)", "  point C = coordinate(x: 10, y: 3)",
    "  line AB = segment(start: A, end: B)",
    ...(family === "carryMaterialization" ? ["  const Seed:point=coordinate(x:3,y:4)", "  const Empty:number[]=[]",
      "  for i in Empty carry Pos:point=Seed {", "    next Pos=Pos", "  }"] : []),
    `  ${requiredFamily[family]} // retain`, "}", ""
  ].join("\n").replace("$", "$" + property);
  const source = template.replace("$", from);
  const startOffset = template.indexOf("$");
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(filename, source);
    if (imported) await writeFile(library, dependency);
    const doc = documentFor(filename, `file://${filename}`, source);
    doc.languageId = "nui";
    const raw = doc.getText;
    doc.getText = (range?: vscode.Range) => range
      ? raw().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : raw();
    const caret = startOffset + Math.floor(from.length / 2);
    const at = doc.positionAt(caret);
    const editor = editorFor(doc);
    editor.selection = { start: at, end: at, anchor: at, active: at };
    editor.selections = [editor.selection];
    context = setupAuthoredNativeGraph(editor, doc);
    const native = doc as unknown as vscode.TextDocument;
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: imported ? "multi-document" : "local", documentVersion: doc.version
    }));
    const command = commandHandlerFor(`nuinuiCAD.${direction}Reference`)!;
    const observe = observeReferenceSpellingWork(host);
    try {
      expect(await observe.run(command)).toEqual({
        ...observe.empty(), authorityReads: 1, saved: imported ? 1 : 0,
        proofOrder: imported ? ["start", "done", "query"] : ["query"],
        spelling: [[source, caret]]
      });
    } finally { observe.dispose(); }
    expect(mocks.showInformationMessage).not.toHaveBeenCalled();
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith(
      { start: doc.positionAt(startOffset), end: doc.positionAt(startOffset + from.length) }, to
    );
    const [range, replacement] = editor.editBuilder.replace.mock.calls[0]!;
    expect(source.slice(0, doc.offsetAt(range.start)) + replacement + source.slice(doc.offsetAt(range.end))).toBe(template.replace("$", to));
    if (imported) expect(await readFile(library, "utf8")).toBe(dependency);
  } finally {
    try { for (const subscription of context?.subscriptions ?? []) subscription.dispose(); }
    finally { await rm(folder, { recursive: true, force: true }); }
  }
});

it("#2171 shows only the selected public scalar or authored argument through native saved graph and real Rust", async () => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2171-native-")));
  const path = join(folder, "root.nui");
  const dependency = join(folder, "library.nui");
  const otherDependency = join(folder, "other.nui");
  const library = [
    "nui 1", 'export module Sample(value: number = 30, flag: boolean = true, word: string = "default") {',
    "  const answer: number = value + 1", "  const active: boolean = flag",
    "  const label: string = word", "  export { answer: answer, active: active, label: label }", "}",
    "export module Geometry(value: number) {",
    "  point P = coordinate(x: value, y: 0)",
    "  line L = segment(start: P, end: (0, 10))",
    "}"
  ].join("\n");
  const lines = [
    "nui 1", 'import "./library.nui" as lib', 'import "./other.nui" as other', "const caller: number = 10",
    'instance First = lib::Sample(value: abs(caller - 20), flag: false, word: "")',
    "instance Second = other::Sample(value: 19)", "instance Default = lib::Sample()",
    "const Number: number = First.answer + Second.answer",
    "const Status: boolean = First.active", "const Caption: string = First.label",
    "instance Ordered = lib::Geometry(value: spreadAngle(length: 20, spread: 10))",
    "instance Reordered = lib::Geometry(value: spreadAngle(spread: 10, length: 20))"
  ];
  const source = lines.join("\n");
  const document = documentFor(path, `file://${path}`, source);
  document.languageId = "nui";
  const editor = editorFor(document);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const requests = trackMock(vi.fn(rust.evaluateInput));
  let corruption: "duplicate" | "missing" | "null-geometry" | "line-angle" | undefined;
  const pickers: Array<{ items: readonly vscode.QuickPickItem[]; selectedItems: readonly vscode.QuickPickItem[];
    accept?: () => unknown }> = [];
  try {
    await writeFile(path, source);
    await writeFile(dependency, library);
    await writeFile(otherDependency, library.replace("value + 1", "value + 2"));
    mocks.evaluateRust = async input => {
      const result = await requests(input);
      if (corruption === "line-angle") {
        let didCorrupt = false;
        return { ...result, instanceBaseGeometry: result.instanceBaseGeometry?.map(receipt => {
          if (didCorrupt || !receipt.geometry.some(value => value.kind === "line")) return receipt;
          didCorrupt = true;
          return { ...receipt, geometry: receipt.geometry.map(value => value.kind !== "line" ? value : {
            ...value, startAngleDeg: { invalid: true } as unknown as number
          }) };
        }) };
      }
      const first = result.instanceBaseGeometry?.[0];
      if (!first || !corruption) return result;
      const tail = result.instanceBaseGeometry?.slice(1) ?? [];
      const malformed = { ...first, geometry: [null] as unknown as typeof first.geometry };
      return { ...result, instanceBaseGeometry: corruption === "duplicate"
        ? [first, ...tail, first] : corruption === "missing" ? tail : [malformed, ...tail] };
    };
    mocks.createEvaluationResultPicker = () => {
      const picker = { items: [] as readonly vscode.QuickPickItem[], selectedItems: [] as readonly vscode.QuickPickItem[],
        accept: undefined as (() => unknown) | undefined, show: trackMock(vi.fn()), hide: trackMock(vi.fn()), dispose: trackMock(vi.fn()),
        onDidAccept: (listener: () => unknown) => { picker.accept = listener; return disposable(); }, onDidHide: () => disposable() };
      pickers.push(picker);
      return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    setupAuthoredNativeGraph(editor, document);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    const nativeDoc = document as unknown as vscode.TextDocument;
    await vi.waitFor(() => expect(host?.diagnosticsStateFor(nativeDoc)).toMatchObject({
      status: "current", owner: "multi-document"
    }));
    requests.mockClear();
    mocks.writeReferenceClipboard.mockClear();
    const run = commandHandlerFor("nuinuiCAD.showEvaluationResult")!;
    const show = async (line: number, token: string) => {
      const col = lines[line]!.lastIndexOf(token);
      expect(col).toBeGreaterThanOrEqual(0);
      const position = document.positionAt(lines.slice(0, line).reduce((sum, text) => sum + text.length + 1, 0) + col);
      editor.selection = { active: position, anchor: position, start: position, end: position };
      await run();
      return pickers.at(-1)!;
    };
    const choose = async (picker: typeof pickers[number]) => {
      picker.selectedItems = picker.items.slice(0, 1);
      await picker.accept?.();
    };
    for (const [line, name, result, expr, copy] of [
      [7, "First.answer", "11", "First.answer", "11"],
      [7, "Second.answer", "21", "Second.answer", "21"],
      [4, "abs", "10", "abs(caller - 20)", "10"],
      [4, "-", "-10", "caller - 20", "-10"],
      [8, "First.active", "false", "First.active", "false"],
      [9, "First.label", '""', "First.label", ""]
    ] as const) {
      const picker = await show(line, name);
      expect(picker.items).toEqual([expect.objectContaining({ label: result, description: `= ${expr}` })]);
      await choose(picker);
      expect(mocks.writeReferenceClipboard.mock.lastCall).toEqual([copy]);
    }
    expect(requests).toHaveBeenCalledTimes(6);
    for (const [input] of requests.mock.calls) {
      expect(input).toHaveProperty("inspectionSelector");
      expect(input).not.toHaveProperty("selectedModuleInstanceIds");
    }
    expect((await show(6, "()")).items[0]?.label).toBe("Close");
    expect(requests).toHaveBeenCalledTimes(6);
    // The named child's Source range is authored, but its capture role
    // stays in the evaluator's signature order. Both valid selections
    // also have a non-empty terminal geometry produced by actual Rust.
    expect((await show(10, "10")).items).toEqual([expect.objectContaining({ label: "10", description: "= 10" })]);
    expect.soft((await show(11, "10")).items)
      .toEqual([expect.objectContaining({ label: "10", description: "= 10" })]);
    for (const malformed of ["duplicate", "missing", "null-geometry"] as const) {
      corruption = malformed;
      const picker = await show(7, "First.answer");
      expect.soft(picker.items[0]?.label, malformed).toBe("Close");
      if (picker.items[0]?.label === "Close") await choose(picker);
    }
    corruption = "line-angle";
    const invalid = await show(10, "10");
    expect(invalid.items[0]?.label).toBe("Close");
    await choose(invalid);
    expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(6);
    corruption = undefined;
    const fresh = await show(7, "Second.answer");
    expect(fresh.items[0]?.label).toBe("21");
    await writeFile(otherDependency, library.replace("value + 1", "value + 12"));
    await choose(fresh);
    expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(6);
    expect(document.getText()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
  } finally {
    await rust.dispose();
    await rm(folder, { recursive: true, force: true });
  }
}, 30_000);

it.each([
  "registered Refactor", "registered command", "accept from Refactor", "cancel", "identical instances",
  "different instances", "changed Source", "changed dependency", "dependency changes during failed proof", "same-file only",
  "shared caller parameter", "equal caller parameter values", "different caller parameter values", "forward declaration","absolute polar exact","absolute polar approximate","absolute polar cancel"
] as const)("#2621 converts from an authored Module group: %s", async entry => {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "nui-2621-native-")));
  const path = join(folder, "root.nui");
  const library = join(folder, "library.nui");
  const imported = entry !== "same-file only";
  const parameterBasis = entry.endsWith("caller parameter") || entry.endsWith("caller parameter values");
  const sameDelta = entry === "shared caller parameter" || entry === "equal caller parameter values";
  const differs = entry === "different instances" || entry === "different caller parameter values";
  const primaryBasis=parameterBasis?"BaseParam":"Notch";
  const polar=entry.startsWith("absolute polar"),polarExact=entry==="absolute polar exact";
  const targetX=polar&&!polarExact?6:10,targetY=polarExact?2:polar?6:5;
  const raw = [
    "nui 1", ...(imported ? ['import "./library.nui" as lib'] : []),
    "point Notch = coordinate(x: 40, y: 50)",
    "module Other() {", "  namespace EarParts {", "    point Notch = coordinate(x: 80, y: 90)", "  }", "}",
    ...(parameterBasis ? [
      "point CallerFirst = coordinate(x: 3, y: 2)",
      `point CallerSecond = coordinate(x: ${sameDelta ? 3 : 4}, y: 2)`
    ] : []),
    `export module Ear(${parameterBasis ? "BaseParam: point" : "Shift: number"}) {`, "  namespace EarParts {",
    ...(parameterBasis || entry==="forward declaration" ? [] : ["    point Notch = coordinate(x: Shift, y: 2)"]),
    `    point SafeEnd = offset(from: ${primaryBasis}, dx: 13, dy: 18)`,
    `    line Stable = segment(start: ${primaryBasis}, end: SafeEnd)`,
    "    point Target = coordinate(", `      x: ${targetX}, // preserve nearby text`,`      y: ${targetY},`, "    )",
    `    line Witness = segment(start: ${primaryBasis}, end: Target)`,
    ...(entry==="forward declaration"?["    point Notch = coordinate(x: Shift, y: 2)"]:[]),"  }",
    "  export { Witness: EarParts::Witness }", "}",
    "example {", `  instance Sample = Ear(${parameterBasis ? "BaseParam: CallerFirst" : "Shift: 3"})`,
    ...(parameterBasis
      ? [`  instance SampleOther = Ear(BaseParam: ${entry === "shared caller parameter" ? "CallerFirst" : "CallerSecond"})`]
      : entry === "identical instances" || entry === "different instances"
        ? [`  instance SampleOther = Ear(Shift: ${entry === "identical instances" ? 3 : 4})`] : []),
    "  instance Decoy = Other()", ...(imported ? ["  instance External = lib::Marker(Base: (0, 0))"] : []), "}"
  ].join("\n");
  const document = documentFor(path, `file://${path}`, raw);
  document.languageId = "nui";
  const read = document.getText;
  document.getText = (range?: vscode.Range) => range
    ? read().slice(document.offsetAt(range.start), document.offsetAt(range.end)) : read();
  const editor = editorFor(document);
  const caret = document.positionAt(raw.indexOf("point Target") + "point T".length);
  editor.selection = { anchor: caret, active: caret, start: caret, end: caret };
  editor.selections = [editor.selection];
  const native = document as unknown as vscode.TextDocument;
  const rust = createRustStdioParityClient(process.cwd(), {
    prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
  });
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, raw);
    await writeFile(library, [
      "nui 1", "export module Marker(Base: point) {",
      "  point Anchor = coordinate(x: Base#x, y: Base#y)", "  export { Anchor: Anchor }", "}"
    ].join("\n"));
    mocks.evaluateRust = input => rust.evaluateInput(input);
    context = setupAuthoredNativeGraph(editor, document);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: imported ? "multi-document" : "local", documentVersion: 1
    }));
    const snapshot = await host.languageSemanticSnapshotFor(native);
    const state = host.diagnosticsStateFor(native);
    if (!snapshot && state.status === "current" && state.owner === "multi-document") throw new Error(JSON.stringify(state.snapshot.compiled?.diagnostics));
    expect(snapshot?.compiled.diagnostics).toEqual([]);
    const compiled = snapshot?.compiled;
    if (!compiled || !isLastGoodDslDocument(compiled)) throw new Error("Expected exact graph");
    const target = compiled.document.elements.find(item => item.name === "Target");
    const notch = compiled.document.elements.find(item => parameterBasis ? item.name === "CallerFirst" : item.name === "Notch" &&
      compiled.moduleMaterialization?.originByRuntimeElementId.get(item.id)?.moduleDefinitionStatementId ===
      (target && compiled.moduleMaterialization?.originByRuntimeElementId.get(target.id)?.moduleDefinitionStatementId));
    if (!target || !notch) throw new Error("Expected materialized Ear points");
    const origin = compiled.moduleMaterialization?.originByRuntimeElementId.get(target.id);
    expect(origin?.sourceDocumentId).toBe(compiled.moduleRuntimeContext?.rootDocumentId);
    const prepared = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(prepared.rustEligible).toBe(true);
    const evaluation = await evaluatePreparedRust(prepared, input => rust.evaluateInput(input));
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.computedGeometry.get(target.id)).toMatchObject({kind:"point",x:targetX,y:targetY});
    expect(evaluation.computedGeometry.get(notch.id)).toMatchObject({ kind: "point", x: 3, y: 2 });
    const index = origin!.sourceStatementIndex;
    const statement = compiled.statements[index]!;
    const scopeId = compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(index);
    if (!scopeId) throw new Error("Expected authored Group scope");
    const candidates = referencePickCandidatesModule.referencePickCandidates({
      compiled, evaluation, includeHidden: true, stagedAuthoredMembers: compiled.stagedRootScalarReferenceRoles,
      target: {
        sourceAnchor: { sourceRevision: compiled.statementMap.sourceRevision, statementId: origin!.sourceStatementId,
          statementIndex: index, sourceOrderIndex: index, scopeId,
          statementRange: { from: statement.documentRange.from, to: statement.documentRange.to,
            startLine: document.positionAt(statement.documentRange.from).line + 1,
            endLine: document.positionAt(statement.documentRange.to).line + 1 } },
        expectedGeometryInterface: "point", role: "geometry", multiplicity: "single",
        range: { from: statement.documentRange.from, to: statement.documentRange.to }
      }
    });
    expect(candidates.find(item => item.elementId === notch.id)?.options).toContainEqual(expect.objectContaining({
      kind: "point", point: expect.objectContaining({ x: 3, y: 2 }), reference: { base: primaryBasis }
    }));
    const command=polar?"nuinuiCAD.convertPointToAngleDistanceOffset":"nuinuiCAD.convertPointToXYOffset";
    if(polar)mocks.showWarningMessage.mockImplementation(async(_message,_options,...choices)=>entry==="absolute polar cancel"?undefined:choices[0]);
    const provider = mocks.codeActionRegistrations.find(isNuiRefactorRegistration)!
      .provider as vscode.CodeActionProvider;
    const work = () => ({
      rust: mocks.rustProcesses.reduce((count, process) => count + process.request.mock.calls.length, 0),
      compile: copyCompilerTrace.host, sessions: observationInstrumentation.languageSessions.length
    });
    const beforeListing = work();
    const actions = await provider.provideCodeActions(native, undefined as never, {
      diagnostics: [], triggerKind: vscode.CodeActionTriggerKind.Invoke, only: vscode.CodeActionKind.RefactorRewrite
    }, { isCancellationRequested: false } as vscode.CancellationToken);
    const action = actions?.find(item => "command" in item && typeof item.command === "object" && item.command.command === command);
    expect(action).toBeDefined();
    expect(work()).toEqual(beforeListing);
    if (entry === "registered Refactor") return;

    mocks.showQuickPick.mockImplementation(async (items: readonly { kind?: string; label?: string }[]) => {
      expect(editor.edit).not.toHaveBeenCalled();
      expect(items.filter(item => item.label === primaryBasis)).toHaveLength(1);
      expect(items.some(item => item.label === "Target" || /^Witness[#.]/.test(item.label ?? ""))).toBe(false);
      expect(items.some(item => item.label === "Stable#start")).toBe(true);
      if (entry === "cancel") return undefined;
      if (entry === "changed Source") {
        document.version++;
        emitDocumentChange(document);
      } else if (entry === "changed dependency") {
        await writeFile(library, "nui 1\nexport module Marker(Base: point) { point Anchor = coordinate(x: 999, y: 999) }\n");
      } else if (entry === "dependency changes during failed proof") {
        mocks.evaluateRust = async () => {
          await writeFile(library, "nui 1\nexport module Marker(Base: point) { point Anchor = coordinate(x: 999, y: 999) }\n");
          throw new Error("Controlled proof transport loss");
        };
      }
      return items.find(item => item.kind === "base" && item.label === primaryBasis);
    });
    const invoke = entry === "accept from Refactor" && action && "command" in action && typeof action.command === "object"
      ? action.command.command : command;
    await commandHandlerFor(invoke)!();
    if (differs) {
      expect(mocks.showQuickPick).not.toHaveBeenCalled();
      expect(mocks.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("every current Module instance"));
    } else expect(mocks.showQuickPick).toHaveBeenCalledOnce();
    if(entry==="absolute polar cancel")expect(mocks.showWarningMessage).toHaveBeenCalledOnce();
    if (entry === "cancel" || entry==="absolute polar cancel" || differs || entry === "changed Source" || entry === "changed dependency" ||
        entry === "dependency changes during failed proof") {
      expect(editor.edit).not.toHaveBeenCalled();
      expect(document.getText()).toBe(raw);
      if (entry === "dependency changes during failed proof") expect(mocks.showErrorMessage)
        .toHaveBeenCalledExactlyOnceWith(expect.stringContaining("The current document or evaluation result is stale"));
      return;
    }
    expect(mocks.showErrorMessage.mock.calls).toEqual([]);
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    const [range, replacement] = editor.editBuilder.replace.mock.calls[0]!;
    expect(editor.editBuilder.replace).toHaveBeenCalledOnce();
    expect(document.offsetAt(range.start)).toBe(raw.indexOf("    point Target"));
    expect(document.offsetAt(range.end)).toBe(raw.indexOf("    line Witness"));
    expect(replacement).toMatch(polar?/point Target = polar\(/:/point Target = offset\(/);
    expect(replacement).toContain(`from: ${primaryBasis}`);
    if(polar){
      expect(replacement).toContain(polarExact?"angle: 0":"angle: 53.13010235415");
      expect(replacement).toContain(polarExact?"distance: 7":"distance: 5");
      expect(mocks.showWarningMessage).toHaveBeenCalledTimes(polarExact?0:1);
    }else{expect(replacement).toContain("dx: 7");expect(replacement).toContain("dy: 3");}
    expect(replacement).toContain("// preserve nearby text");
    const rewritten = raw.slice(0, document.offsetAt(range.start)) + replacement + raw.slice(document.offsetAt(range.end));
    document.setSourceText(rewritten);
    document.version++;
    emitDocumentChange(document);
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: imported ? "multi-document" : "local", documentVersion: document.version
    }));
    const edited = (await host.languageSemanticSnapshotFor(native))?.compiled;
    if (!edited || !isLastGoodDslDocument(edited)) throw new Error("Edited graph did not compile");
    const editedPrepared = prepareRustEvaluation(edited.document.elements, buildEvaluationOptions({
      compiledDocument: edited, evaluationLimitIndex: edited.document.evaluationLimitIndex
    }));
    const actual = await evaluatePreparedRust(editedPrepared, input => rust.evaluateInput(input));
    expect(actual.errors).toEqual([]);
    const newTargets = edited.document.elements.filter(item => item.name === "Target");
    expect(newTargets).toHaveLength(entry === "identical instances" || sameDelta ? 2 : 1);
    for(const{id}of newTargets)expect(actual.computedGeometry.get(id)).toMatchObject({kind:"point",x:expect.closeTo(targetX,8),y:expect.closeTo(targetY,8)});
  } finally {
    try { for (const subscription of context?.subscriptions ?? []) subscription.dispose(); }
    finally { rust.dispose(); await rm(folder, { recursive: true, force: true }); }
  }
});

it.each(["round trip", "pending dependency"] as const)(
  "#2232 native XY conversion for an exact saved imported point (%s)", async scenario => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2232-list-"));
  const path = join(folder, "root.nui");
  const libraryPath = join(folder, "library.nui");
  const source = [
    "nui 1", 'import "./library.nui" as lib',
    "instance First = lib::Marker(Base: (20, 20))",
    "instance Second = lib::Marker(Base: (55, 37))",
    "point Target = coordinate(x: Second.Anchor#x - 10, y: Second.Anchor#y + 4)",
    "line Witness = segment(start: First.Anchor, end: Target)"
  ].join("\n");
  const document = documentFor(path, `file://${path}`, source);
  document.languageId = "nui";
  const readWholeSource = document.getText;
  document.getText = (range?: vscode.Range) => {
    const raw = readWholeSource();
    return range ? raw.slice(document.offsetAt(range.start), document.offsetAt(range.end)) : raw;
  };
  const native = document as unknown as vscode.TextDocument;
  const editor = editorFor(document);
  const selectTarget = (raw: string) => {
    const caret = document.positionAt(raw.indexOf("Target") + 1);
    editor.selection = { anchor: caret, active: caret, start: caret, end: caret };
    editor.selections = [editor.selection];
  };
  selectTarget(source);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  let context: ReturnType<typeof setup> | undefined;
  let compileCount = 0;
  let graphBuilds = 0;
  const graphPhases = observeVscodeMultiDocumentGraphPhases(event => {
    if (event.name === "graphBuildStarted") graphBuilds += 1;
  });
  const readSavedFile = trackMock(vi.spyOn(vscode.workspace.fs, "readFile"));
  setDslCompilerEntryObserverForTest(() => { compileCount += 1; });
  try {
    await writeFile(path, source);
    await writeFile(libraryPath, [
      "nui 1", "export module Marker(Base: point) {",
      "  point Anchor = coordinate(x: Base#x, y: Base#y)", "  export { Anchor: Anchor }", "}"
    ].join("\n"));
    mocks.evaluateRust = input => rust.evaluateInput(input);
    context = setupAuthoredNativeGraph(editor, document);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: "multi-document", documentVersion: 1
    }));
    const provider = mocks.codeActionRegistrations.find(isNuiRefactorRegistration)!
      .provider as vscode.CodeActionProvider;
    const actionsFor = (trigger: vscode.CodeActionTriggerKind, only?: vscode.CodeActionKind) =>
      provider.provideCodeActions(native, undefined as never, { diagnostics: [], triggerKind: trigger, only },
        { isCancellationRequested: false } as vscode.CancellationToken) as vscode.CodeAction[];
    const offer = (trigger: vscode.CodeActionTriggerKind, only?: vscode.CodeActionKind) =>
      actionsFor(trigger, only).flatMap(action => action.command ? [action.command.command] : []);
    let reads = 0;
    document.onGetText = () => { reads += 1; };
    const work = () => ({
      compileCount, graphBuilds, savedReads: readSavedFile.mock.calls.length,
      sessions: observationInstrumentation.languageSessions.length,
      rust: mocks.rustProcesses.reduce((sum, process) => sum + process.request.mock.calls.length, 0)
    });
    const before = work();
    const xy = "nuinuiCAD.convertPointToXYOffset";
    expect(offer(vscode.CodeActionTriggerKind.Invoke)).toContain(xy);
    expect(reads).toBe(1);
    expect(offer(vscode.CodeActionTriggerKind.Automatic)).not.toContain(xy);
    expect(reads).toBe(1);
    expect(work()).toEqual(before);
    expect(offer(vscode.CodeActionTriggerKind.Invoke, vscode.CodeActionKind.RefactorRewrite)).toContain(xy);
    expect(work()).toEqual(before);
    expect(editor.edit).not.toHaveBeenCalled();
    if (scenario === "pending dependency") {
      const current = host.diagnosticsStateFor(native);
      if (current.status !== "current" || current.owner !== "multi-document") throw new Error("Expected settled graph");
      const savedFileChanged = trackMock(vi.spyOn(
        host as unknown as { savedFileChanged(uri: vscode.Uri, kind: "change"): Promise<void> },
        "savedFileChanged"
      ));
      await writeFile(libraryPath, "nui 1\nexport module Marker(Base: point) {\n  point Other = coordinate(x: Base#x, y: Base#y)\n  export { Other: Other }\n}\n");
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      readSavedFile.mockImplementationOnce(async uri => {
        expect(uri.fsPath).toBe(libraryPath);
        await gate;
        return readFile(uri.fsPath);
      });
      try {
        const watcher = mocks.savedFileWatchers[0]?.change;
        if (!watcher) throw new Error("Expected the registered saved dependency watcher");
        watcher(vscode.Uri.file(libraryPath));
        expect(savedFileChanged).toHaveBeenCalledOnce();
        expect(host.hasPendingSavedPickGraphObservation(current.snapshot)).toBe(true);
        expect(host.diagnosticsStateFor(native)).toEqual(current);
        const pendingWork = work();
        const readsBeforePending = reads;
        expect(offer(vscode.CodeActionTriggerKind.Invoke)).not.toContain(xy);
        expect(reads - readsBeforePending).toBe(1);
        expect(work()).toEqual(pendingWork);
        expect(editor.edit).not.toHaveBeenCalled();
      } finally {
        release();
        await savedFileChanged.mock.results[0]?.value;
        savedFileChanged.mockRestore();
      }
      expect(offer(vscode.CodeActionTriggerKind.Invoke)).not.toContain(xy);
      expect(document.version).toBe(1);
      expect(document.getText()).toBe(source);
      return;
    }
    await commandHandlerFor(xy)!();
    expect(mocks.showInformationMessage.mock.calls).toEqual([]);
    expect(mocks.showErrorMessage.mock.calls).toEqual([]);
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    const rewritten = (editor.editBuilder.replace.mock.calls as [vscode.Range, string][]).map(([range, replacement]) =>
      ({ from: document.offsetAt(range.start), to: document.offsetAt(range.end), replacement }))
      .sort((a, b) => b.from - a.from)
      .reduce((raw, { from, to, replacement }) => raw.slice(0, from) + replacement + raw.slice(to), source);
    expect(rewritten).toContain("offset(from: Second.Anchor, dx: -10, dy: 4)");
    document.setSourceText(rewritten);
    document.version++;
    selectTarget(rewritten);
    const beforeStale = work();
    expect(offer(vscode.CodeActionTriggerKind.Invoke)).not.toContain(xy);
    expect(work()).toEqual(beforeStale);
    emitDocumentChange(document);
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: "multi-document", documentVersion: 2
    }));
    const inverse = "nuinuiCAD.convertPointToCoordinate";
    const reverse = actionsFor(vscode.CodeActionTriggerKind.Invoke)
      .find(action => action.command?.command === inverse)?.command;
    expect(reverse).toBeDefined();
    await commandHandlerFor(inverse)!(...reverse!.arguments!);
    expect(editor.edit).toHaveBeenCalledTimes(2);
    expect(editor.edit).toHaveBeenLastCalledWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(editor.editBuilder.replace.mock.calls.some(([, replacement]) =>
      typeof replacement === "string" && replacement.includes("Second.Anchor#x - 10"))).toBe(true);
  } finally {
    setDslCompilerEntryObserverForTest();
    readSavedFile.mockRestore();
    graphPhases.dispose();
    try { for (const sub of context?.subscriptions ?? []) sub.dispose(); }
    finally { rust.dispose(); await rm(folder, { recursive: true, force: true }); }
  }
}, 30000);

it.each([
  "hidden point", "hidden Bezier handle", "already visible", "no tab", "same group",
  "wrong URI", "not a drag", "stale version", "wrong incarnation", "reopened document",
  "layout race", "focus leaves and returns", "window blurs and returns", "graph stale", "graph Source edit", "graph recheck Source ABA", "graph physical permission flip", "graph readonly config flip",
  "readonly returns true", "physical readonly", "provider readonly", "configured readonly", "unrelated configured readonly", "configured exclude", "unsupported configured readonly", "edit returns false", "native edit throws",
  "native focus moves after apply", "later intervening Source edit"
] as const)("#3147 #2261 respects the native shared Source target: %s", async scenario => {
  const source = scenario === "hidden Bezier handle"
    ? "nui 1\npoint Grip = coordinate(x: 0, y: 0)\npoint End = coordinate(x: 40, y: 0)\ncurve Curve = bezier(start: Grip, startAngle: 0, startLength: 15, end: End, endAngle: 0, endLength: 10)"
    : "nui 1\npoint A = coordinate(x: 0, y: 0)";
  const editLine = scenario === "hidden Bezier handle" ? 4 : 2;
  const changed = editLine === 4 ? source.replace("startLength: 15", "startLength: 23") : source.replace("x: 0", "x: 12");
  const a = documentFor("/tmp/nui2261-a.nui", "file:///tmp/nui2261-a.nui", source);
  const b = documentFor("/tmp/nui2261-b.nui", "file:///tmp/nui2261-b.nui", "nui 1\n// other");
  const editorA = editorFor(a), editorB = editorFor(b);
  editorA.viewColumn = editorB.viewColumn = 2;
  setup(false, editorA, [a, b]);
  const panel = openPanelFor(editorA);
  const handler = messageHandlerFor(panel);
  const incarnationId = await confirmRawCanvasIncarnation(panel, handler);
  await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1, incarnationId });
  const canvasInput = mocks.activeTabInput;
  const canvasTab = { input: canvasInput, isActive: true };
  const tabA = { input: new mocks.TabInputText(scenario === "wrong URI"
    ? documentFor("/else/nui2261-a.nui", "file:///else/nui2261-a.nui", source).uri : a.uri), isActive: false, isPreview: false };
  const tabB = { input: new mocks.TabInputText(b.uri), isActive: true, isPreview: false };
  const canvasGroup = Object.assign(mockTabGroup(1, true), { tabs: [canvasTab] });
  const sourceGroup = { viewColumn: 2, tabs: [tabA, tabB], get activeTab() { return tabA.isActive ? tabA : tabB; } };
  if (scenario === "same group") canvasGroup.tabs.push(tabA);
  if (scenario === "no tab" || scenario === "same group") sourceGroup.tabs.shift();
  mocks.tabGroupsForDefinition = [canvasGroup, sourceGroup];
  mocks.activeTabColumn = 1;
  mocks.activeTextEditor = editorB;
  const graphAuthority = scenario.startsWith("graph ") ? {
    rootDocumentId: String(canonicalVscodeDocumentId(a.uri as vscode.Uri)), graphRevision: 11
  } : undefined;
  const graphCheck = trackMock(vi.fn()).mockResolvedValue(false);
  if (graphAuthority) {
    if(scenario==="graph Source edit"||scenario==="graph recheck Source ABA"){
      graphCheck.mockImplementationOnce(async()=>{
        a.setSourceText(source+"\n// intervening");a.version++;emitDocumentChange(a);
        if(scenario==="graph recheck Source ABA"){a.setSourceText(source);a.version++;emitDocumentChange(a);}
        return true;
      });
    }
    if(scenario==="graph physical permission flip"||scenario==="graph readonly config flip"){
      graphCheck.mockImplementationOnce(async()=>{
        if(scenario==="graph physical permission flip")mocks.nativeCanvasPhysicalWritable=false;
        else mocks.nativeCanvasReadonlyInclude={"**/nui2261-a.nui":true};
        return true;
      });
    }
    mocks.multiDocumentHost = {
      diagnosticsStateFor: trackMock(vi.fn()), onDiagnosticsChanged: trackMock(vi.fn()), isCanvasGraphCommitAuthorityCurrent: graphCheck
    };
  }
  mocks.visibleTextEditors = scenario === "already visible" ? [editorA] : [editorB];
  if (scenario === "already visible") { tabA.isActive = true; tabB.isActive = false; }
  const preDispatchRace=async()=>{
    if(scenario==="reopened document")mocks.textDocuments=[documentFor(a.fileName,a.uri.toString(),source),b];
    if(scenario==="layout race"){mocks.activeTabInput=tabB.input;emitTabsChange();}
    if(scenario==="focus leaves and returns"){
      panel.active=false;emitPanelViewState(panel);panel.active=true;emitPanelViewState(panel);
    }
    if(scenario==="window blurs and returns"){
      for(const focused of [false,true]){
        mocks.windowFocused=focused;
        for(const listener of [...mocks.windowStateListeners])listener({focused,active:focused});
      }
    }
    return false;
  };
  if(!graphAuthority)mocks.multiDocumentHost={
    diagnosticsStateFor:trackMock(vi.fn()),onDiagnosticsChanged:trackMock(vi.fn()),
    isCanvasEvaluationOnlyFor:trackMock(vi.fn(preDispatchRace))
  };
  if(scenario==="physical readonly")mocks.nativeCanvasPhysicalWritable=false;
  if(scenario==="provider readonly")mocks.nativeCanvasStatPermissions=1;
  if(scenario==="configured readonly"||scenario==="configured exclude")mocks.nativeCanvasReadonlyInclude={"**/nui2261-a.nui":true};
  if(scenario==="unrelated configured readonly")mocks.nativeCanvasReadonlyInclude={"**/nui2261-b.nui":true};
  if(scenario==="unsupported configured readonly")mocks.nativeCanvasReadonlyInclude={"**/{nui2261-a,nui2261-b}.nui":true};
  if(scenario==="configured exclude")mocks.nativeCanvasReadonlyExclude={"**/nui2261-a.nui":true};
  const applyNative=()=>{
    if(scenario==="readonly returns true")return true;
    if(scenario==="edit returns false")return false;
    if(scenario==="native edit throws")throw Error("synthetic native failure");
    a.setSourceText(changed);a.version=2;emitDocumentChange(a);
    if(scenario==="native focus moves after apply"){panel.active=false;emitPanelViewState(panel);}
    if(scenario==="later intervening Source edit"){a.version=3;a.setSourceText(changed+"\n// later");emitDocumentChange(a);}
    return true;
  };
  editorA.edit.mockImplementation(async(callback,options)=>{
    expect(options).toEqual({undoStopBefore:true,undoStopAfter:true});callback(editorA.editBuilder);return applyNative();
  });
  mocks.applyEdit.mockImplementation(async edit=>{
    expect(edit.replacements).toHaveLength(1);
    const replacement=edit.replacements[0];
    expect(replacement.uri).toBe(a.uri);
    const start=a.offsetAt(replacement.range.start),end=a.offsetAt(replacement.range.end);
    expect(source.slice(0,start)+replacement.replacement+source.slice(end)).toBe(changed);
    return applyNative();
  });
  await handler({
    type: "canvasCommit", mutationKind: "model-patch",
    ...(scenario === "not a drag" ? {} : { dragOrigin: { incarnationId: scenario === "wrong incarnation" ? "old" : incarnationId } }),
    sourceText: changed, expectedDocumentVersion: scenario === "stale version" ? 0 : 1, hostDocumentUri: String(canonicalVscodeDocumentId(a.uri as vscode.Uri)),
    operationId: 2261, ...(graphAuthority ? { graphAuthority } : {}), splices: [{ startLine: editLine, endLine: editLine, replacementLines: [changed.split("\n")[editLine - 1]] }]
  });
  const accepted=["hidden point","hidden Bezier handle","already visible","no tab","same group","wrong URI",
    "native focus moves after apply","later intervening Source edit","unrelated configured readonly","configured exclude"].includes(scenario);
  const edit=accepted||["readonly returns true","edit returns false","native edit throws"].includes(scenario);
  expect(mocks.showTextDocument).not.toHaveBeenCalled();
  if(graphAuthority)expect(graphCheck).toHaveBeenCalledTimes(1);
  expect(editorA.edit).toHaveBeenCalledTimes(scenario==="already visible"?1:0);
  expect(mocks.applyEdit).toHaveBeenCalledTimes(edit&&scenario!=="already visible"?1:0);
  expect(mocks.showErrorMessage).toHaveBeenCalledTimes(accepted||scenario==="not a drag"||scenario==="wrong incarnation"?0:1);
  expect(editorB.edit).not.toHaveBeenCalled();
  expect(a.getText()).toBe(accepted?changed+(scenario==="later intervening Source edit"?"\n// later":""):
    scenario==="graph Source edit"?source+"\n// intervening":source);
  expect(b.getText()).toBe("nui 1\n// other");
  expect(mocks.activeTabColumn).toBe(1);
  expect(mocks.activeTabInput).toBe(scenario==="layout race"?tabB.input:canvasInput);
  expect(mocks.tabGroupsForDefinition).toEqual([canvasGroup,sourceGroup]);
  expect(panel.webview.postMessage).toHaveBeenCalledWith({
    type:"canvasCommitResult",operationId:2261,status:accepted?"accepted":"rejected",
    documentVersion:accepted?2:a.version
  });
});

it("#2261 keeps the first dispatched edit's proof after a competing drag and later Source change", async () => {
  const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
  const a = documentFor("/tmp/nui2261-concurrent.nui", "file:///tmp/nui2261-concurrent.nui", source);
  const editor = editorFor(a);
  setup(false, editor, [a]);
  const panel = openPanelFor(editor);
  const handler = messageHandlerFor(panel);
  const incarnationId = await confirmRawCanvasIncarnation(panel, handler);
  await handler({ type: "webviewAuthoritativeDocumentReady", documentVersion: 1, incarnationId });
  const hostDocumentUri = String(canonicalVscodeDocumentId(a.uri as vscode.Uri));
  const dispatched: Array<{ apply: (next: string) => boolean; reply: (success: boolean) => void }> = [];
  editor.edit.mockImplementation((build: (builder: typeof editor.editBuilder) => void) => {
    const modelVersion = a.version;
    build(editor.editBuilder);
    return new Promise<boolean>(reply => dispatched.push({
      reply,
      apply(next) {
        if (a.version !== modelVersion) return false;
        a.setSourceText(next);
        a.version++;
        emitDocumentChange(a);
        return true;
      }
    }));
  });
  const drag = (operationId: number, sourceText: string) => handler({
    type: "canvasCommit", mutationKind: "model-patch", dragOrigin: { incarnationId }, expectedDocumentVersion: 1,
    hostDocumentUri, operationId, sourceText, splices: [{ startLine: 2, endLine: 2, replacementLines: [sourceText.split("\n")[1]] }]
  });
  const landed = source.replace("x: 0", "x: 12");
  const first = drag(22611, landed);
  await vi.waitFor(() => expect(dispatched).toHaveLength(1));
  const second = drag(22612, source.replace("x: 0", "x: 99"));
  await vi.waitFor(() => expect(dispatched).toHaveLength(2));
  expect(dispatched[0]!.apply(landed)).toBe(true);
  expect(dispatched[1]!.apply(source.replace("x: 0", "x: 99"))).toBe(false);
  dispatched[1]!.reply(false);
  await second;
  const subsequent = landed + "\n// later";
  a.setSourceText(subsequent);
  a.version = 3;
  emitDocumentChange(a);
  dispatched[0]!.reply(true);
  await first;
  expect(a.getText()).toBe(subsequent);
  expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommitResult",
    operationId: 22612, status: "rejected", documentVersion: 2 });
  expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: "canvasCommitResult",
    operationId: 22611, status: "accepted", documentVersion: 2 });
  expect(mocks.showErrorMessage).toHaveBeenCalledTimes(1);
});

it.each((["unchanged", "changed", "superseded", "pending-reopen", "settled-reopen", "deleted", "unavailable"] as const)
  .flatMap(mode => [false, true].map(exampleScoped => ({ mode, exampleScoped }))))(
  "#2350/#2351 Problems authority hides closed saved warnings through $mode (example-scoped=$exampleScoped)",
  async ({ mode, exampleScoped }) => {
    const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2350-obs-"));
    let context: ReturnType<typeof setup> | undefined;
    let release: (() => void) | undefined;
    let pendingEvent: Promise<void> | undefined;
    let releaseBuild: (() => void) | undefined;
    let pendingReopen: Promise<void> | undefined;
    let releaseRefresh: (() => void) | undefined;
    let pendingRefresh: Promise<void> | undefined;
    try {
      const mainPath = join(folder, "main.nui");
      const normalPath = join(folder, "normal.nui");
      const normalUri = `file://${normalPath}`;
      const source = ['nui 1', 'import "./normal.nui" as normal', 'instance A = normal::Anchor()'].join("\n");
      const preview = ["example {", '  import "./lib.nui" as Spare', "}"];
      const saved = ['nui 1', 'import "./lib.nui" as Spare', 'export module Anchor() {', '}',
        ...(exampleScoped ? preview : [])].join("\n");
      const changed = saved.replace("Spare", "Replacement");
      const unrelatedPath = join(folder, "unrelated.nui");
      const unrelatedUri = `file://${unrelatedPath}`;
      const unrelatedSource = ['nui 1', 'import "./lib.nui" as OutsideSpare'].join("\n");
      if (exampleScoped) await writeFile(unrelatedPath, unrelatedSource);
      await Promise.all([
        writeFile(mainPath, source), writeFile(normalPath, saved),
        writeFile(join(folder, "lib.nui"), "nui 1\nexport module Helper() {\n}")
      ]);
      const doc = documentFor(mainPath, `file://${mainPath}`, source);
      const sibling = documentFor(unrelatedPath, unrelatedUri, unrelatedSource);
      const openRoots = exampleScoped ? [doc, sibling] : [doc];
      context = setup(false, editorFor(doc), openRoots, undefined, undefined, activateProductionEntry);
      const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
      const native = doc as unknown as vscode.TextDocument;
      await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
        status: "current", owner: "multi-document", snapshot: { graph: { valid: true } }
      }));
      const current = () => {
        const state = host.diagnosticsStateFor(native);
        if (state.status !== "current" || state.owner !== "multi-document") throw new Error("missing installed graph");
        return state.snapshot;
      };
      if (exampleScoped) {
        emitDocumentOpen(sibling);
        await vi.waitFor(() => expect(host.diagnosticsStateFor(sibling as unknown as vscode.TextDocument)).toMatchObject({
          status: "current", owner: "multi-document", snapshot: { graph: { valid: true } }
        }));
      }
      const original = current();
      const collection = mocks.diagnosticCollections.find(item => item.name === "nuinuiCAD")!;
      const assertSibling = () => {
        if (!exampleScoped) return;
        const from = unrelatedSource.split("\n")[1]!.indexOf("OutsideSpare");
        const items = (collection.entries.get(unrelatedUri) ?? []) as vscode.Diagnostic[];
        expect(items.filter(item => item.code === "unused-import").map(item => [
          item.severity, item.range.start.line, item.range.start.character, item.range.end.character
        ])).toEqual([[1, 1, from, from + "OutsideSpare".length]]);
      };
      assertSibling();
      const warnings = () => ((collection.entries.get(normalUri) ?? []) as vscode.Diagnostic[])
        .filter(item => item.code === "unused-import").map(item => ({
          text: item.message, severity: item.severity, line: item.range.start.line,
          from: item.range.start.character, to: item.range.end.character
        }));
      const row = (alias: string) => [{ text: `Import alias '${alias}' is not used anywhere.`,
        severity: 1, line: 1, from: saved.split("\n")[1]!.indexOf("Spare"),
        to: saved.split("\n")[1]!.indexOf("Spare") + alias.length }];
      expect(warnings()).toEqual(row("Spare"));

      const lifecycle = host as unknown as {
        savedFileChanged(uri: vscode.Uri, kind: "change" | "delete" | "create"): Promise<void>;
        readSavedSnapshot(uri: vscode.Uri): Promise<unknown>;
        activateRoot(document: vscode.TextDocument): Promise<void>;
        refreshRootsContaining(id: string, exclude?: string): Promise<void>;
        rebuildRoot(document: vscode.TextDocument, state: unknown, request: unknown): Promise<void>;
        retireRootStates(rootIds: readonly string[]): void;
      };
      const processObservation = trackMock(vi.spyOn(lifecycle, "savedFileChanged"));
      const originalActivate = lifecycle.activateRoot.bind(lifecycle);
      const activate = trackMock(vi.spyOn(lifecycle, "activateRoot"));
      const readActual = lifecycle.readSavedSnapshot.bind(lifecycle);
      let heldOnce = false;
      const hold = new Promise<void>(resolve => { release = resolve; });
      let captured!: () => void;
      const bytesObserved = new Promise<void>(resolve => { captured = resolve; });
      const read = trackMock(vi.spyOn(lifecycle, "readSavedSnapshot")).mockImplementation(async uri => {
        const snapshot = await readActual(uri);
        if (!heldOnce && uri.toString() === normalUri) {
          heldOnce = true;
          captured();
          await hold;
        }
        return snapshot;
      });
      type Warning = ReturnType<typeof warnings>[number];
      const project = (items: readonly unknown[]): Warning[] => (items as vscode.Diagnostic[])
        .filter(item => item.code === "unused-import").map(item => ({
          text: item.message, severity: item.severity, line: item.range.start.line,
          from: item.range.start.character, to: item.range.end.character
        }));
      const frames: Array<{
        step: "set" | "delete" | "pending" | "settled" | "retired" | "activated";
        status: string;
        graph: unknown;
        fingerprint: unknown;
        pending: boolean;
        targetStatus: string | undefined;
        rows: Warning[];
      }> = [];
      let reopenTarget: vscode.TextDocument | undefined;
      const capture = (step: typeof frames[number]["step"], rows = warnings()) => {
        const state = host.diagnosticsStateFor(native);
        const graph = state.status === "current" && state.owner === "multi-document" ? state.snapshot.graph : null;
        frames.push({ step, status: state.status, graph, rows,
          fingerprint: graph && [...graph.dependencyFingerprints].find(([id]) => String(id) === normalUri)?.[1],
          pending: host.hasPendingSavedPickGraphObservation(original),
          targetStatus: reopenTarget && host.diagnosticsStateFor(reopenTarget).status });
      };
      const setRows = collection.set.getMockImplementation()!;
      collection.set.mockImplementation((uri, rows) => {
        if (uri.toString() === normalUri) capture("set", project(rows));
        return Reflect.apply(setRows, collection, [uri, rows]);
      });
      const deleteRows = collection.delete.getMockImplementation()!;
      collection.delete.mockImplementation(uri => {
        if (uri.toString() === normalUri) capture("delete", []);
        return Reflect.apply(deleteRows, collection, [uri]);
      });
      const retireOriginal = lifecycle.retireRootStates.bind(lifecycle);
      const retire = trackMock(vi.spyOn(lifecycle, "retireRootStates")).mockImplementation(ids => {
        retireOriginal(ids);
        if (ids.includes(doc.uri.toString())) capture("retired");
      });
      activate.mockImplementation(async document => {
        await originalActivate(document);
        if (document === native) capture("activated");
      });
      const observe = host.onSavedDiagnosticObservationChanged(() =>
        capture(host.hasPendingSavedPickGraphObservation(original) ? "pending" : "settled"));
      const writeAtPending = collection.set.mock.calls.length;
      if (mode === "changed") await writeFile(normalPath, changed);
      const watcher = mocks.savedFileWatchers[0]!.change!;
      const eventUri = testUri(normalUri, normalPath, "file");
      watcher(eventUri);
      expect(processObservation).toHaveBeenCalledTimes(1);
      pendingEvent = processObservation.mock.results[0]!.value;
      await bytesObserved;
      assertSibling();
      expect(current()).toBe(original);
      expect(warnings()).toEqual([]);
      const during = collection.set.mock.calls.slice(writeAtPending)
        .filter(([uri]) => uri.toString() === normalUri);
      expect(during).toHaveLength(1);
      expect(during[0]![1]).toEqual([]);
      expect(activate).not.toHaveBeenCalled();

      if (mode === "pending-reopen") {
        const closed = documentFor(normalPath, normalUri, "nui 1\nconst local: number = 1");
        const reopenedSource = exampleScoped ? ["nui 1", ...preview.slice(0, 2),
          "  instance Demo = Spare::Helper()", "}"].join("\n") : "nui 1\nconst local: number = 2";
        const reopened = documentFor(normalPath, normalUri, reopenedSource);
        const invalid = documentFor(normalPath, normalUri,
          'nui 1\nimport "./lib.nui" as broken\ninstance A = broken::NotExported()');
        for (const target of [closed, invalid, reopened]) {
          target.isDirty = true;
          const start = activate.mock.calls.length;
          mocks.textDocuments = [...openRoots, target];
          emitDocumentOpen(target);
          expect(activate.mock.calls[start]?.[0]).toBe(target);
          if (target === invalid) {
            expect(host.diagnosticsStateFor(target as unknown as vscode.TextDocument).status).toBe("building");
            expect(warnings()).toEqual([]);
          }
          await activate.mock.results[start]!.value;
          if (target === invalid) {
            expect(host.diagnosticsStateFor(target as unknown as vscode.TextDocument)).toMatchObject({
              status: "current", owner: "multi-document", snapshot: {
                diagnostics: expect.arrayContaining([expect.objectContaining({ severity: "error" })])
              }
            });
          }
          expect(warnings()).toEqual([]);
          if (target !== reopened) {
            mocks.textDocuments = openRoots;
            emitDocumentClose(target);
            expect(warnings()).toEqual([]);
          }
        }
        emitDocumentClose(closed);
        release!();
        await pendingEvent;
        expect(warnings()).toEqual([]);
        expect(host.diagnosticsStateFor(reopened as unknown as vscode.TextDocument)).toMatchObject({
          status: "current", owner: exampleScoped ? "multi-document" : "local",
          ...(exampleScoped ? { snapshot: { graph: { rootSource: { normalizedSource: reopenedSource } } } } : {})
        });
      } else if (mode === "settled-reopen") {
        release!();
        await pendingEvent;
        expect(host.hasPendingSavedPickGraphObservation(original)).toBe(false);
        expect(current()).toBe(original);
        expect(warnings()).toEqual(row("Spare"));
        const invalid = documentFor(normalPath, normalUri,
          'nui 1\nimport "./lib.nui" as broken\ninstance A = broken::NotExported()');
        invalid.isDirty = true;
        reopenTarget = invalid as unknown as vscode.TextDocument;
        const rebuilding = lifecycle.rebuildRoot.bind(lifecycle);
        const holdBuild = new Promise<void>(resolve => { releaseBuild = resolve; });
        let entered!: () => void;
        const buildStarted = new Promise<void>(resolve => { entered = resolve; });
        const rebuild = trackMock(vi.spyOn(lifecycle, "rebuildRoot")).mockImplementation(async (document, state, request) => {
          if (document === reopenTarget) {
            entered();
            await holdBuild;
          }
          return rebuilding(document, state, request);
        });
        // The open listener refreshes importers after the target settles. Keep
        // their real saved candidate installed through both tested boundaries.
        const refreshActual = lifecycle.refreshRootsContaining.bind(lifecycle);
        const holdRefresh = new Promise<void>(resolve => { releaseRefresh = resolve; });
        const refresh = trackMock(vi.spyOn(lifecycle, "refreshRootsContaining")).mockImplementation(async (id, exclude) => {
          if (id === normalUri && exclude === undefined) await holdRefresh;
          return refreshActual(id, exclude);
        });
        const start = activate.mock.calls.length;
        const firstReopenFrame = frames.length;
        const expectedFingerprint = "sha256:" + createHash("sha256").update(saved).digest("hex");
        mocks.textDocuments = [...openRoots, invalid];
        emitDocumentOpen(invalid);
        expect(activate.mock.calls[start]?.[0]).toBe(invalid);
        pendingReopen = activate.mock.results[start]!.value;
        await buildStarted;
        expect(host.diagnosticsStateFor(reopenTarget).status).toBe("building");
        expect(current()).toBe(original);
        expect(host.hasPendingSavedPickGraphObservation(original)).toBe(false);
        expect(warnings()).toEqual([]);

        releaseBuild!();
        await pendingReopen;
        expect(host.diagnosticsStateFor(reopenTarget)).toMatchObject({
          status: "current", owner: "multi-document", snapshot: {
            diagnostics: expect.arrayContaining([expect.objectContaining({ severity: "error" })])
          }
        });
        expect(current()).toBe(original);
        expect(host.hasPendingSavedPickGraphObservation(original)).toBe(false);
        expect(warnings()).toEqual([]);
        expect(refresh).toHaveBeenCalledExactlyOnceWith(normalUri);
        pendingRefresh = refresh.mock.results[0]!.value;
        const writes = frames.slice(firstReopenFrame).filter(frame => frame.step === "set" || frame.step === "delete");
        expect(writes.map(frame => frame.targetStatus)).toContain("building");
        expect(writes.map(frame => frame.targetStatus)).toContain("current");
        for (const frame of writes) {
          expect(frame.graph).toBe(original.graph);
          expect(frame.fingerprint).toBe(expectedFingerprint);
          expect(frame.pending).toBe(false);
          expect(frame.rows).toEqual([]);
        }
        releaseRefresh!();
        await pendingRefresh;
        expect(warnings()).toEqual([]);
        rebuild.mockRestore();
        mocks.textDocuments = openRoots;
        emitDocumentClose(invalid);
        expect(refresh.mock.calls[1]).toEqual([normalUri, normalUri]);
        pendingRefresh = refresh.mock.results[1]!.value;
        await pendingRefresh;
        expect(current().graph.valid).toBe(true);
        refresh.mockRestore();
        expect(warnings()).toEqual(row("Spare"));
      } else if (mode === "superseded") {
        await writeFile(normalPath, changed);
        const savingDocument = documentFor(normalPath, normalUri, changed);
        for (const listener of [...mocks.documentSaveListeners]) listener(savingDocument);
        expect(processObservation.mock.calls[1]).toEqual([savingDocument.uri, "change"]);
        await processObservation.mock.results[1]!.value;
        expect(current()).not.toBe(original);
        expect(warnings()).toEqual(row("Replacement"));
        const newest = current();
        release!();
        await pendingEvent;
        expect(current()).toBe(newest);
        expect(warnings()).toEqual(row("Replacement"));
        expect(activate).toHaveBeenCalledTimes(1);
      } else if (mode === "deleted" || mode === "unavailable") {
        await rm(normalPath);
        if (mode === "deleted") mocks.savedFileWatchers[0]!.delete!(eventUri);
        else watcher(eventUri);
        await processObservation.mock.results[1]!.value;
        const unavailable = host.diagnosticsStateFor(native);
        expect(unavailable).toMatchObject({ status: "current", owner: "multi-document", snapshot: {
          graph: { valid: false }, diagnostics: expect.arrayContaining([expect.objectContaining({ severity: "error" })])
        } });
        expect(warnings()).toEqual([]);
        release!();
        await pendingEvent;
        expect(host.diagnosticsStateFor(native)).toEqual(unavailable);
        expect(warnings()).toEqual([]);
      } else {
        release!();
        await pendingEvent;
        expect(warnings()).toEqual(row(mode === "changed" ? "Replacement" : "Spare"));
        if (mode === "unchanged") {
          expect(current()).toBe(original);
          expect(activate).not.toHaveBeenCalled();
          expect(read).toHaveBeenCalledExactlyOnceWith(eventUri);
        } else {
          expect(current()).not.toBe(original);
          expect(activate).toHaveBeenCalledExactlyOnceWith(doc);
        }
      }
      const firstPending = frames.findIndex(frame => frame.step === "pending");
      expect(firstPending).toBeGreaterThanOrEqual(0);
      expect(frames[firstPending]?.graph).toBe(original.graph);
      expect(frames[firstPending]?.rows).toEqual([]);
      if (mode === "changed" || mode === "superseded" || mode === "deleted" || mode === "unavailable") {
        const retired = frames.findIndex(frame => frame.step === "retired");
        const settled = frames.findIndex((frame, index) => index > retired && frame.step === "settled");
        const installed = frames.findIndex((frame, index) => index > settled && frame.step === "activated");
        expect(retired).toBeGreaterThan(firstPending);
        expect(settled).toBeGreaterThan(retired);
        expect(installed).toBeGreaterThan(settled);
        expect(frames[retired]).toMatchObject({ status: "invalidated", graph: null, pending: true, rows: [] });
        expect(frames[settled]).toMatchObject({ status: "invalidated", graph: null, pending: false, rows: [] });
        expect(frames[installed]?.graph).not.toBe(original.graph);
        expect(frames.slice(firstPending, settled + 1).every(frame => frame.rows.length === 0)).toBe(true);
        if (mode === "deleted" || mode === "unavailable") {
          expect(frames.slice(settled).every(frame => frame.rows.length === 0)).toBe(true);
        } else {
          const fingerprint = "sha256:" + createHash("sha256").update(changed).digest("hex");
          const newRows = frames.slice(settled).filter(frame => frame.rows.length > 0);
          expect(newRows.length).toBeGreaterThan(0);
          for (const frame of newRows) {
            expect(frame.fingerprint).toBe(fingerprint);
            expect(frame.graph).toBe(current().graph);
            expect(frame.rows).toEqual(row("Replacement"));
          }
        }
      } else if (mode === "unchanged") {
        const settled = frames.find(frame => frame.step === "settled");
        expect(settled?.graph).toBe(original.graph);
        expect(settled?.rows).toEqual(row("Spare"));
        expect(frames.filter(frame => frame.step === "retired" || frame.step === "activated")).toEqual([]);
      } else if (mode === "pending-reopen") {
        expect(frames.slice(firstPending).every(frame => frame.rows.length === 0)).toBe(true);
      }
      if (mode === "deleted" || mode === "unavailable") {
        const firstRecoveryFrame = frames.length;
        const firstRecoveryEvent = processObservation.mock.calls.length;
        await writeFile(normalPath, changed);
        mocks.savedFileWatchers[0]!.create!(eventUri);
        expect(processObservation.mock.calls[firstRecoveryEvent]).toEqual([eventUri, "create"]);
        await processObservation.mock.results[firstRecoveryEvent]!.value;
        const recovered = current();
        expect(recovered.graph.valid).toBe(true);
        expect(recovered.graph).not.toBe(original.graph);
        expect(warnings()).toEqual(row("Replacement"));
        const recoveredRows = frames.slice(firstRecoveryFrame).filter(frame => frame.rows.length);
        expect(recoveredRows.length).toBeGreaterThan(0);
        const fingerprint = "sha256:" + createHash("sha256").update(changed).digest("hex");
        for (const frame of recoveredRows) {
          expect(frame.fingerprint).toBe(fingerprint);
          expect(frame.graph).toBe(recovered.graph);
          expect(frame.rows).toEqual(row("Replacement"));
        }
      }
      assertSibling();
      observe.dispose();
      retire.mockRestore();
      read.mockRestore();
      activate.mockRestore();
      processObservation.mockRestore();
    } finally {
      release?.();
      releaseBuild?.();
      releaseRefresh?.();
      await pendingEvent;
      await pendingReopen;
      await pendingRefresh;
      for (const subscription of context?.subscriptions.splice(0) ?? []) subscription.dispose();
      await rm(folder, { recursive: true, force: true });
    }
  }
);

it("#2350 Problems authority moves canonical saved rows to the live alias and never borrows them for a no-import reopen", async () => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2350-alias-"));
  let context: ReturnType<typeof setup> | undefined;
  try {
    const normalPath = join(folder, "normal.nui");
    const aliasPath = join(folder, "alias.nui");
    const mainPath = join(folder, "main.nui");
    const mainSource = ['nui 1', 'import "./normal.nui" as normal', 'instance A = normal::Anchor()'].join("\n");
    const normalSource = ['nui 1', 'import "./lib.nui" as Spare', 'export module Anchor() {', '}'].join("\n");
    await Promise.all([
      writeFile(mainPath, mainSource), writeFile(normalPath, normalSource),
      writeFile(join(folder, "lib.nui"), "nui 1\nexport module Helper() {\n}")
    ]);
    await symlink("normal.nui", aliasPath);
    const main = documentFor(mainPath, `file://${mainPath}`, mainSource);
    const alias = documentFor(aliasPath, `file://${aliasPath}`, normalSource);
    context = setup(false, editorFor(main), [main], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(main as unknown as vscode.TextDocument)).toMatchObject({
      status: "current", owner: "multi-document", snapshot: { graph: { valid: true } }
    }));
    const collection = mocks.diagnosticCollections.find(item => item.name === "nuinuiCAD")!;
    const rows = (key: string) => ((collection.entries.get(key) ?? []) as vscode.Diagnostic[])
      .filter(item => item.code === "unused-import").map(item => [item.message, item.severity,
        item.range.start.line, item.range.start.character, item.range.end.character]);
    const normalUri = `file://${normalPath}`;
    const aliasUri = alias.uri.toString();
    const expected = [["Import alias 'Spare' is not used anywhere.", 1, 1, 22, 27]];
    expect(rows(normalUri)).toEqual(expected);
    expect(rows(aliasUri)).toEqual([]);

    const lifecycle = host as unknown as {
      activateRoot(document: vscode.TextDocument): Promise<void>;
      refreshRootsContaining(documentId: string, exclude?: string): Promise<void>;
    };
    const activate = trackMock(vi.spyOn(lifecycle, "activateRoot"));
    const refresh = trackMock(vi.spyOn(lifecycle, "refreshRootsContaining"));
    const opened = async (document: TestDocument) => {
      const start = activate.mock.calls.length;
      const rebuild = refresh.mock.calls.length;
      mocks.textDocuments = [main, document];
      emitDocumentOpen(document);
      expect(activate.mock.calls[start]?.[0]).toBe(document);
      await activate.mock.results[start]!.value;
      await refresh.mock.results[rebuild]?.value;
    };
    const closed = async (document: TestDocument) => {
      const rebuild = refresh.mock.calls.length;
      mocks.textDocuments = [main];
      emitDocumentClose(document);
      await refresh.mock.results[rebuild]?.value;
    };
    try {
      await opened(alias);
      expect(rows(normalUri)).toEqual([]);
      expect(rows(aliasUri)).toEqual(expected);
      await closed(alias);
      expect(rows(normalUri)).toEqual(expected);
      expect(rows(aliasUri)).toEqual([]);
      const newer = documentFor(aliasPath, aliasUri, "nui 1\nconst local: number = 7");
      newer.isDirty = true;
      await opened(newer);
      expect(rows(normalUri)).toEqual([]);
      expect(rows(aliasUri)).toEqual([]);
      // Late close for the old object must not resurrect saved authority.
      emitDocumentClose(alias);
      expect(rows(normalUri)).toEqual([]);
      expect(rows(aliasUri)).toEqual([]);
      await closed(newer);
      expect(rows(normalUri)).toEqual(expected);
      expect(rows(aliasUri)).toEqual([]);
    } finally {
      activate.mockRestore();
      refresh.mockRestore();
    }
  } finally {
    for (const subscription of context?.subscriptions.splice(0) ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it("#2351 publishes an example-only unused alias only while its own document is open", async () => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2351-problems-"));
  let context: ReturnType<typeof setup> | undefined;
  try {
    const rootPath = join(folder, "a.nui");
    const peerPath = join(folder, "peer.nui");
    const usedLine = '  import "./b.nui" as Used';
    const spareLine = '  import "./b.nui" as Spare';
    const rootSource = ["nui 1", "export module A() {", "}", "example {",
      usedLine, spareLine, "  instance Example = Used::B()", "}"].join("\r\n");
    const peerSource = ["nui 1", 'import "./a.nui" as Root', "instance Peer = Root::A()"].join("\n");
    await Promise.all([
      writeFile(rootPath, rootSource), writeFile(peerPath, peerSource),
      writeFile(join(folder, "b.nui"), "nui 1\nexport module B() {\n}")
    ]);
    const root = documentFor(rootPath, `file://${rootPath}`, rootSource);
    const peer = documentFor(peerPath, `file://${peerPath}`, peerSource);
    context = setup(false, editorFor(peer), [peer], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(peer as unknown as vscode.TextDocument)).toMatchObject({
      status: "current", owner: "multi-document", snapshot: { graph: { valid: true } }
    }));
    const collection = mocks.diagnosticCollections.find(item => item.name === "nuinuiCAD")!;
    const rows = () => ((collection.entries.get(root.uri.toString()) ?? []) as vscode.Diagnostic[])
      .filter(item => item.code === "unused-import").map(item => [
        item.message, item.severity, item.range.start.line, item.range.start.character, item.range.end.character
      ]);
    expect(rows()).toEqual([]);

    const lifecycle = host as unknown as {
      activateRoot(document: vscode.TextDocument): Promise<void>;
      refreshRootsContaining(documentId: string, exclude?: string): Promise<void>;
      savedFileChanged(uri: vscode.Uri, kind: "change" | "delete"): Promise<void>;
    };
    const activate = trackMock(vi.spyOn(lifecycle, "activateRoot"));
    const refresh = trackMock(vi.spyOn(lifecycle, "refreshRootsContaining"));
    const save = trackMock(vi.spyOn(lifecycle, "savedFileChanged"));
    try {
      mocks.textDocuments = [peer, root];
      emitDocumentOpen(root);
      expect(activate.mock.calls[0]?.[0]).toBe(root);
      await activate.mock.results[0]!.value;
      await refresh.mock.results[0]?.value;
      expect(host.diagnosticsStateFor(root as unknown as vscode.TextDocument)).toMatchObject({
        status: "current", owner: "multi-document", snapshot: { graph: { valid: true } }
      });
      const from = spareLine.indexOf("Spare");
      const expected = [["Import alias 'Spare' is not used anywhere.", 1, 5, from, from + 5]];
      expect(rows()).toEqual(expected);
      const update = async (source: string) => {
        const index = activate.mock.calls.length;
        root.isDirty = true;
        root.setSourceText(source);
        root.version += 1;
        emitDocumentChange(root);
        expect(activate.mock.calls[index]?.[0]).toBe(root);
        await activate.mock.results[index]!.value;
        expect(host.diagnosticsStateFor(root as unknown as vscode.TextDocument)).toMatchObject({
          status: "current", owner: "multi-document",
          snapshot: { documentVersion: root.version, graph: { rootSource: { normalizedSource: source.replace(/\r\n/g, "\n") } } }
        });
      };
      await update(rootSource.replace("instance Example = Used::B()", "instance Example = Used::B()\r\n  instance Another = Spare::B()"));
      expect(rows()).toEqual([]);
      await update(rootSource);
      expect(rows()).toEqual(expected);

      const savedState = host.diagnosticsStateFor(root as unknown as vscode.TextDocument);
      const saveBefore = save.mock.calls.length;
      root.isDirty = false;
      for (const listener of [...mocks.documentSaveListeners]) listener(root);
      expect(save.mock.calls[saveBefore]).toEqual([root.uri, "change"]);
      await save.mock.results[saveBefore]!.value;
      const afterSave = host.diagnosticsStateFor(root as unknown as vscode.TextDocument);
      expect(afterSave).toEqual(savedState);
      if (savedState.status === "current" && savedState.owner === "multi-document" &&
          afterSave.status === "current" && afterSave.owner === "multi-document") {
        expect(afterSave.snapshot).toBe(savedState.snapshot);
      }
      expect(rows()).toEqual(expected);

      const before = refresh.mock.calls.length;
      mocks.textDocuments = [peer];
      emitDocumentClose(root);
      await refresh.mock.results[before]?.value;
      expect(rows()).toEqual([]);
    } finally {
      activate.mockRestore();
      refresh.mockRestore();
      save.mockRestore();
    }
  } finally {
    for (const subscription of context?.subscriptions.splice(0) ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it("#2350 Problems authority keeps equal alias ranges in distinct saved documents", async () => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2350-distinct-"));
  let context: ReturnType<typeof setup> | undefined;
  try {
    const source = ["nui 1", 'import "./a.nui" as A', 'import "./b.nui" as B',
      "instance Left = A::Anchor()", "instance Right = B::Anchor()"].join("\n");
    const dependency = ["nui 1", 'import "./lib.nui" as Spare', "export module Anchor() {", "}"].join("\n");
    const path = join(folder, "main.nui");
    const files = [join(folder, "a.nui"), join(folder, "b.nui")];
    await Promise.all([writeFile(path, source), ...files.map(file => writeFile(file, dependency)),
      writeFile(join(folder, "lib.nui"), "nui 1\nexport module Helper() {\n}")]);
    const doc = documentFor(path, `file://${path}`, source);
    context = setup(false, editorFor(doc), [doc], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(doc as unknown as vscode.TextDocument)).toMatchObject({
      status: "current", owner: "multi-document", snapshot: { graph: { valid: true } }
    }));
    const collection = mocks.diagnosticCollections.find(item => item.name === "nuinuiCAD")!;
    for (const file of files) {
      const rows = ((collection.entries.get(`file://${file}`) ?? []) as vscode.Diagnostic[])
        .filter(item => item.code === "unused-import");
      expect(rows).toEqual([expect.objectContaining({
        severity: 1, message: "Import alias 'Spare' is not used anywhere.",
        range: expect.objectContaining({
          start: expect.objectContaining({ line: 1, character: 22 }),
          end: expect.objectContaining({ line: 1, character: 27 })
        })
      })]);
    }
  } finally {
    for (const subscription of context?.subscriptions.splice(0) ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it("#2350 Problems authority preserves ordinary and explicit rows during automatic-only saved observation", async () => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2350-mixed-"));
  let context: ReturnType<typeof setup> | undefined;
  let release: (() => void) | undefined;
  let observation: Promise<void> | undefined;
  try {
    const rootPath = join(folder, "root.nui");
    const leafPath = join(folder, "leaf.nui");
    const leafUri = `file://${leafPath}`;
    const text = [
      "nui 1", 'import "./leaf.nui" as Leaf', 'import "./other.nui" as UnusedImport',
      "const Spare: number = 42", "style StyleUnused {", "  width: 1px,", "}",
      "instance Use = Leaf::Anchor()"
    ].join("\n");
    const leaf = ["nui 1", 'import "./other.nui" as LeafSpare', "export module Anchor() {", "}"].join("\n");
    await Promise.all([writeFile(rootPath, text), writeFile(leafPath, leaf),
      writeFile(join(folder, "other.nui"), "nui 1\nexport module Other() {\n}")]);
    const root = documentFor(rootPath, `file://${rootPath}`, text);
    context = setup(false, editorFor(root), [root], undefined, undefined, activateProductionEntry);
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const native = root as unknown as vscode.TextDocument;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: "multi-document", snapshot: { graph: { valid: true } }
    }));
    const before = host.diagnosticsStateFor(native);
    const collection = mocks.diagnosticCollections.find(item => item.name === "nuinuiCAD")!;
    const items = (key: string) => (collection.entries.get(key) ?? []) as vscode.Diagnostic[];
    const oracle = (items: readonly vscode.Diagnostic[]) => items.map(d =>
      [d.code, d.severity, d.range.start.line, d.range.start.character, d.range.end.character]);
    const rootUri = root.uri.toString();
    const ordinary = ["unused-drawing-style", 1, 4, 6, 17];
    const explicit = ["unused-typed-declaration", 1, 3, 6, 11];
    const automatic = ["unused-import", 1, 2, text.split("\n")[2]!.indexOf("UnusedImport"), text.split("\n")[2]!.length];
    expect(oracle(items(rootUri))).toEqual([ordinary, automatic]);
    await commandHandlerFor("nuinuiCAD.findUnusedItems")!();
    expect(oracle(items(rootUri))).toEqual([ordinary, explicit, automatic]);
    const exact = [...items(rootUri)];
    expect(items(leafUri).map(row => row.message)).toEqual(["Import alias 'LeafSpare' is not used anywhere."]);

    const lifecycle = host as unknown as {
      savedFileChanged(uri: vscode.Uri, kind: "change"): Promise<void>;
      readSavedSnapshot(uri: vscode.Uri): Promise<unknown>;
      activateRoot(document: vscode.TextDocument): Promise<void>;
    };
    const readSaved = lifecycle.readSavedSnapshot.bind(lifecycle);
    const hold = new Promise<void>(resolve => { release = resolve; });
    let captured!: () => void;
    const bytesObserved = new Promise<void>(resolve => { captured = resolve; });
    const saved = trackMock(vi.spyOn(lifecycle, "readSavedSnapshot")).mockImplementationOnce(async uri => {
      const snapshot = await readSaved(uri);
      captured();
      await hold;
      return snapshot;
    });
    const changes = trackMock(vi.spyOn(lifecycle, "savedFileChanged"));
    const activate = trackMock(vi.spyOn(lifecycle, "activateRoot"));
    const expensiveProof = trackMock(vi.spyOn(host, "isSavedGraphSnapshotCurrent"));
    const ordinaryAuthority = trackMock(vi.spyOn(host, "diagnosticsStateFor"));
    const fromWrite = collection.set.mock.calls.length;
    const uri = testUri(leafUri, leafPath, "file");
    mocks.savedFileWatchers[0]!.change!(uri);
    observation = changes.mock.results[0]!.value;
    await bytesObserved;
    expect(items(leafUri)).toEqual([]);
    expect(oracle(items(rootUri))).toEqual([ordinary, explicit, automatic]);
    release!();
    await observation;
    const mixedWrites = collection.set.mock.calls.slice(fromWrite)
      .filter(([target]) => target.toString() === rootUri).map(([, rows]) => rows as vscode.Diagnostic[]);
    expect(mixedWrites).toHaveLength(2);
    for (const rows of mixedWrites) {
      expect(oracle(rows)).toEqual([ordinary, explicit, automatic]);
      expect(rows[0]).toBe(exact[0]);
      expect(rows[1]).toBe(exact[1]);
    }
    expect(items(leafUri).map(row => row.message)).toEqual(["Import alias 'LeafSpare' is not used anywhere."]);
    expect(ordinaryAuthority).not.toHaveBeenCalled();
    expect(expensiveProof).not.toHaveBeenCalled();
    expect(activate).not.toHaveBeenCalled();
    expect(saved).toHaveBeenCalledExactlyOnceWith(uri);
    expect(host.diagnosticsStateFor(native)).toEqual(before);

    // A genuine edit still retires the explicit projection through the normal path.
    root.version++;
    root.isDirty = true;
    root.setSourceText(text + "\n// edit");
    emitDocumentChange(root);
    expect(activate.mock.calls[0]?.[0]).toBe(root);
    await activate.mock.results[0]!.value;
    expect(oracle(items(rootUri))).toEqual([ordinary, automatic]);
    ordinaryAuthority.mockRestore();
    expensiveProof.mockRestore();
    activate.mockRestore();
    changes.mockRestore();
    saved.mockRestore();
  } finally {
    release?.();
    await observation;
    for (const subscription of context?.subscriptions.splice(0) ?? []) subscription.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it("#2310 rejects retired default visibility binding navigation even with same-spelling scoped consts", async () => {
  const source = [
    "nui 1", "const Show: boolean = true", "// default is view-owned", "namespace Inner {",
    "  const Show: boolean = false", "  layer Guide",
    "  line Edge in Guide = segment(start: (0, 0), end: (10, 0))", "}"
  ].join("\n") + "\n";
  const document = documentFor("/tmp/local-layer-default.nui", "file:///tmp/local-layer-default.nui", source);
  document.languageId = "nui";
  const editor = editorFor(document);
  setup(false, editor, [document], undefined, undefined, activateProductionEntry);
  const panel = openPanelFor(editor);
  const handlers = panel.webview.onDidReceiveMessage.mock.calls.map(([listener]) =>
    listener as (message: unknown) => Promise<void> | void);
  const handle = async (message: unknown) => { for (const handler of handlers) await handler(message); };
  await handle({ type: "webviewReady" });
  const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
  await vi.waitFor(() => expect(host.diagnosticsStateFor(document as unknown as vscode.TextDocument)).toMatchObject({
    status: "current", owner: "local", documentVersion: document.version
  }));
  const liveSession = observationInstrumentation.languageSessions.find(item =>
    (item as { getSource(): string }).getSource() === source) as Parameters<typeof currentCompiledSemanticSnapshotFor>[0];
  const native = currentCompiledSemanticSnapshotFor(liveSession)!.compiled;
  const web = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
  const outer = source.indexOf("Show:");
  const inner = source.lastIndexOf("Show:");
  expect(native.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  expect(web.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  expect(native.document!.sourceLayerBindingControls ?? []).toEqual([]);
  expect(web.document!.sourceLayerBindingControls ?? []).toEqual([]);
  const request = { type: "canvasLayerBindingDefinition",
    documentUri: String(canonicalVscodeDocumentId(document.uri as unknown as vscode.Uri)),
    documentVersion: document.version, sourceRevision: native.spans.sourceMap.sourceRevision,
    normalizedSource: source };
  const from = source.indexOf("Guide");
  for (const witness of [
    { kind: "default", terminalOffset: outer },
    { kind: "declaration", from, to: from + 5, terminalOffset: inner },
    { kind: "declaration", from, to: from + 5, terminalOffset: outer }
  ]) {
    await handle({ ...request, bindingId: "retired-binding", localWitness: witness });
  }
  expect(mocks.showTextDocument).not.toHaveBeenCalled();
  expect(editor.edit).not.toHaveBeenCalled();
  expect(document.getText()).toBe(source);
});

it("#2310 ignores retired visibility binding and write requests in a CRLF document", async () => {
  const normalizedSource = "nui 1\nconst Show: boolean = true\nconst Alias: boolean = Show\nlayer Guide\n// keep\nconst Other: boolean = true\nlayer OtherLayer\npoint P = coordinate(x: 0, y: 0)\n" +
    "module Piece(Input: boolean = true) {\n  const Local: boolean = true\n  layer Ink\n" +
    "  layer Detail\n  line Edge in Ink = segment(start: (0, 0), end: (10, 0))\n" +
    "  line EdgeOther in Detail = segment(start: (0, 2), end: (10, 2))\n" +
    "  export { layer Ink: layer Ink, layer Detail: layer Detail }\n}\ninstance A = Piece(Input: false)\n";
  const source = normalizedSource.replace(/\n/g, "\r\n");
  const document = documentFor("/tmp/layer-native.nui", "file:///tmp/layer-native.nui", source);
  document.languageId = "nui";
  const getText = document.getText;
  document.getText = (range?: vscode.Range) => range
    ? getText().slice(document.offsetAt(range.start), document.offsetAt(range.end))
    : getText();
  const editor = editorFor(document);
  const context = setup(false, editor, [document], undefined, undefined, activateProductionEntry);
  const panel = openPanelFor(editor);
  // The lightweight panel fixture retains only the last listener by default.
  // Production registers the Canvas handler and the editable-focus observer.
  const handlers = panel.webview.onDidReceiveMessage.mock.calls.map(([listener]) =>
    listener as (message: unknown) => Promise<void> | void);
  (panel as TestPanel & { messageHandler: (message: unknown) => Promise<void> }).messageHandler = async message => {
    for (const listener of handlers) await listener(message);
  };
  const handler = messageHandlerFor(panel);
  await handler({ type: "webviewReady" });
  const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
  await vi.waitFor(() => expect(host.diagnosticsStateFor(document as unknown as vscode.TextDocument)).toMatchObject({
    status: "current", owner: "local", documentVersion: document.version
  }));
  const liveSession = observationInstrumentation.languageSessions.find(session =>
    (session as { getSource(): string }).getSource() === source) as { getSourceRevision(): number } | undefined;
  expect(liveSession).toBeDefined();
  const snapshot = currentCompiledSemanticSnapshotFor(liveSession as Parameters<typeof currentCompiledSemanticSnapshotFor>[0]);
  expect(snapshot?.compiled.document?.sourceLayerBindingControls ?? []).toEqual([]);
  expect(snapshot?.compiled.document?.sourcePublicLayerVisibilitySlots?.every(slot => !slot.callerParameter && !slot.definitionControl) ?? true).toBe(true);
  const from=normalizedSource.indexOf("Guide");
  const retired = { type: "canvasLayerBindingDefinition", bindingId: "retired-binding",
    documentUri: String(canonicalVscodeDocumentId(document.uri as unknown as vscode.Uri)),
    documentVersion: document.version, sourceRevision: liveSession!.getSourceRevision(),
    normalizedSource, localWitness: { kind: "declaration", from, to: from+5, terminalOffset: normalizedSource.indexOf("Show:") } };
  for (const invalid of [retired, {...retired, documentVersion: document.version+1},
    {...retired, sourceRevision: liveSession!.getSourceRevision()+1},
    {...retired, normalizedSource: normalizedSource+" "}, {...retired, localWitness: undefined}]) {
    await handler(invalid);
    expect(mocks.showTextDocument).not.toHaveBeenCalled();
    expect(editor.edit).not.toHaveBeenCalled();
  }
  const request = { type: "canvasLayerVisibilityEdit" as const,
    documentUri: String(canonicalVscodeDocumentId(document.uri as unknown as vscode.Uri)), documentVersion: document.version,
    sourceRevision: liveSession!.getSourceRevision(), operation: { targets: [{ kind: "default" as const }], visible: true } };
  await handler(request);
  expect(editor.edit).not.toHaveBeenCalled();
  expect(mocks.applyEdit).not.toHaveBeenCalled();
  expect(document.getText()).toBe(source);
  expect(document.version).toBe(1);
  for (const subscription of context.subscriptions) subscription.dispose();
});

describe("#2636 registered layer declaration navigation", () => {
  const open = async (document: TestDocument, host: ReturnType<typeof createVscodeModuleMultiDocumentHost>) => {
    document.languageId = "nui";
    const editor = editorFor(document);
    const context = setup(false, editor, [document], undefined, () => host.start());
    const panel = openPanelFor(editor);
    const listeners = panel.webview.onDidReceiveMessage.mock.calls.map(([callback]) =>
      callback as (message: unknown) => Promise<void> | void);
    const receive = async (message: unknown) => {
      for (const listener of listeners) await listener(message);
    };
    await receive({ type: "webviewReady" });
    const current = () => host.diagnosticsStateFor(document as unknown as vscode.TextDocument);
    await vi.waitFor(() => expect(current().status).toBe("current"));
    return {
      request: (sourceRevision: number, graphRevision?: number) => ({
        type: "canvasLayerDeclarationDefinition",
        documentUri: String(canonicalVscodeDocumentId(document.uri as unknown as vscode.Uri)),
        documentVersion: document.version, normalizedSource: document.getText().replace(/\r\n/g, "\n"),
        sourceRevision, graphRevision
      }),
      current, receive, editor, panel, dispose: () => {
        (panel as unknown as vscode.WebviewPanel).dispose();
        for (const entry of context.subscriptions.splice(0)) entry.dispose();
      }
    };
  };
  const selected = (line: number, column: number, name: string, viewColumn = vscode.ViewColumn.Beside) => ({
    viewColumn, preserveFocus: false, preview: false,
    selection: new vscode.Range(new vscode.Position(line, column), new vscode.Position(line, column + name.length))
  });

  it("opens only exact local declaration spans, and never picks a same-name definition itself", async () => {
    const dir = await mkdtemp(join(realpathSync(tmpdir()), "nui-2636-local-"));
    const file = join(dir, "root.nui");
    const source = [
      "nui 1", "layer Seam", "namespace Work {", "  layer Seam",
      "  point Mark in Seam = coordinate(x: 0, y: 0)", "}", "// Orphan is not a declared layer",
      "module LocalPart() {", "  layer ModuleDraft",
      "  point LocalMark in ModuleDraft = coordinate(x: 0, y: 0)", "}", "instance Demonstration = LocalPart()", ""
    ].join("\r\n");
    const document = documentFor(file, `file://${file}`, source);
    const host = createVscodeModuleMultiDocumentHost();
    let session: Awaited<ReturnType<typeof open>> | undefined;
    try {
      await writeFile(file, source);
      session = await open(document, host);
      session.editor.viewColumn = 1;
      const otherDir = join(dir, "other");
      const decoyPath = join(otherDir, "root.nui");
      const decoy = editorFor(documentFor(decoyPath, `file://${decoyPath}`, source));
      decoy.viewColumn = 3;
      mocks.visibleTextEditors = [decoy, session.editor];
      const canvasTab = { input: mocks.activeTabInput };
      const canvasGroup = { viewColumn: 2, tabs: [canvasTab], activeTab: canvasTab };
      mocks.historyActiveGroupOverride = canvasGroup;
      mocks.tabGroupsForDefinition = [canvasGroup];
      expect(session.current()).toMatchObject({ status: "current", owner: "local" });
      const live = observationInstrumentation.languageSessions.find(item =>
        (item as { getSource(): string }).getSource() === source);
      const revision = (live as { getSourceRevision(): number }).getSourceRevision();
      const request = session.request(revision);
      const webCompile = compileDslDocument(source);
      const nested = webCompile.sourceLexicalNamespace?.layerDeclarations.find(item => item.statement.line === 4);
      expect(nested?.statement.kind).toBe("layerDeclaration");
      const span = nested?.statement.kind === "layerDeclaration" ? nested.statement.namePhysicalSpan?.segments[0] : undefined;
      expect(span).toBeDefined();
      await session.receive({ ...request, selection: { kind: "row", name: "Seam", ...span } });
      expect(mocks.showTextDocument).toHaveBeenCalledExactlyOnceWith(document, selected(3, 8, "Seam", 1));
      mocks.showTextDocument.mockClear();
      const group = { ...request, selection: { kind: "group", name: "Seam" } };
      mocks.showQuickPick.mockResolvedValueOnce(undefined);
      await session.receive(group);
      expect(mocks.showTextDocument).not.toHaveBeenCalled();
      mocks.showQuickPick.mockImplementationOnce(async (items: { label: string; description: string }[]) => {
        expect(items).toHaveLength(2);
        expect(items[0]?.label).toBe("Seam · root.nui:2");
        return items.find(item => item.description.includes("Work"));
      });
      await session.receive(group);
      expect(mocks.showTextDocument).toHaveBeenCalledExactlyOnceWith(document, selected(3, 8, "Seam", 1));
      mocks.showTextDocument.mockClear();
      await session.receive({ ...request, selection: { kind: "group", name: "ModuleDraft" } });
      expect(mocks.showTextDocument).toHaveBeenCalledExactlyOnceWith(document, selected(8, 8, "ModuleDraft", 1));
      mocks.showTextDocument.mockClear();
      for (const invalid of [
        { ...group, documentVersion: document.version + 1 },
        { ...group, normalizedSource: request.normalizedSource + " " },
        { ...request, selection: { kind: "row", name: "Seam", from: span!.from + 1, to: span!.to } },
        ...["default", "Orphan"].map(name => ({ ...request, selection: { kind: "group", name } }))
      ]) await session.receive(invalid);
      expect(mocks.showTextDocument).not.toHaveBeenCalled();
      expect(mocks.showQuickPick).toHaveBeenCalledTimes(2);
      expect(session.editor.edit).not.toHaveBeenCalled();
      expect(document.getText()).toBe(source);
      expect(await readFile(file, "utf8")).toBe(source);
    } finally {
      session?.dispose();
      host.dispose();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("opens authored saved Module layer names behind aliases and private instances, refusing stale picks", async () => {
    const dir = await mkdtemp(join(realpathSync(tmpdir()), "nui-2636-graph-"));
    const file = join(dir, "root.nui"), libraryFile = join(dir, "piece.nui");
    const source = [
      "nui 1", 'import "./piece.nui" as Lib', "layer Seam",
      "instance A = Lib::Piece()", "instance B = Lib::Piece()", ""
    ].join("\n");
    const library = [
      "nui 1", "module Under() {", "  layer Private",
      "  point HiddenMark in Private = coordinate(x: 1, y: 1)", "}",
      "export module Piece() {", "  layer Seam", "  instance Inner = Under()",
      "  point Mark in Seam = coordinate(x: 2, y: 2)", "  export { layer Alias: layer Seam }", "}", ""
    ].join("\n");
    const document = documentFor(file, `file://${file}`, source);
    const dependency = documentFor(libraryFile, `file://${libraryFile}`, library);
    const host = createVscodeModuleMultiDocumentHost();
    let session: Awaited<ReturnType<typeof open>> | undefined;
    try {
      await Promise.all([writeFile(file, source), writeFile(libraryFile, library)]);
      session = await open(document, host);
      const state = session.current();
      if (state.status !== "current" || state.owner !== "multi-document") throw Error("Missing actual saved graph");
      const compiled = state.snapshot.compiled;
      if (!compiled || !isLastGoodDslDocument(compiled)) throw Error("Missing actual graph compile");
      const request = session.request(state.snapshot.graph.rootSource.sourceRevision, state.snapshot.graphRevision);
      const { projectCanvasLayerPresentation } = await import("../../src/model/canvasLayerPresentation");
      const rows = projectCanvasLayerPresentation({
        compiledDocument: compiled, moduleMaterialization: compiled.moduleMaterialization,
        elements: compiled.document.elements, evaluation: emptyEvaluationResult([]), sourceVisibility: true
      }).layers;
      const privateRows = rows.filter(row => row.name === "Private");
      expect(privateRows).toHaveLength(2);
      expect(privateRows.every(row => row.sourceTarget === undefined && row.definition?.documentId.endsWith("/piece.nui"))).toBe(true);
      const publicRow = rows.find(row => row.name === "Seam" && row.label.includes("A.Alias"));
      expect(publicRow?.definition?.documentId.endsWith("/piece.nui")).toBe(true);
      mocks.openTextDocument.mockResolvedValue(dependency);
      session.editor.viewColumn = 1;
      const existingDependencyEditor = editorFor(dependency);
      existingDependencyEditor.viewColumn = 3;
      mocks.visibleTextEditors = [session.editor, existingDependencyEditor];
      await session.receive({ ...request, selection: { kind: "row", name: "Seam",
        rowId: publicRow!.id, ...publicRow!.definition!.nameRange } });
      expect(mocks.showTextDocument).toHaveBeenCalledExactlyOnceWith(dependency, selected(6, 8, "Seam", 3));
      mocks.showTextDocument.mockClear();
      const privateGroup = { ...request, selection: { kind: "group", name: "Private" } };
      mocks.visibleTextEditors = [session.editor];
      await session.receive(privateGroup);
      expect(mocks.showTextDocument).toHaveBeenCalledExactlyOnceWith(dependency, selected(2, 8, "Private", 1));
      mocks.showTextDocument.mockClear();
      mocks.visibleTextEditors = [session.editor, existingDependencyEditor];
      await session.receive(privateGroup);
      expect(mocks.showQuickPick).not.toHaveBeenCalled();
      expect(mocks.showTextDocument).toHaveBeenCalledExactlyOnceWith(dependency, selected(2, 8, "Private", 3));
      mocks.showTextDocument.mockClear();

      const seam = { ...request, selection: { kind: "group", name: "Seam" } };
      mocks.showQuickPick.mockImplementationOnce(async (items: { label: string; description: string; detail: string }[]) => {
        expect(items).toHaveLength(2);
        expect(items.find(item => item.detail === libraryFile)?.description).toContain("A.Alias");
        expect(items.find(item => item.detail === libraryFile)?.description).toContain("B.Alias");
        return items.find(item => item.detail === libraryFile);
      });
      await session.receive(seam);
      expect(mocks.showTextDocument).toHaveBeenCalledExactlyOnceWith(dependency, selected(6, 8, "Seam", 3));
      mocks.showTextDocument.mockClear();

      const originalSnapshot = session.current();
      const live = session;
      const rootVersion = document.version;
      const otherPath = join(dir, "elsewhere.nui");
      const other = documentFor(otherPath, `file://${otherPath}`, "nui 1\n");
      const otherEditor = editorFor(other);
      mocks.textDocuments = [...mocks.textDocuments, other];
      const originalInput = mocks.activeTabInput;
      const canvasTab = { input: originalInput };
      const otherTab = { input: new mocks.TabInputText(other.uri), isPreview: false };
      const canvasGroup = { viewColumn: 1, tabs: [canvasTab], activeTab: canvasTab };
      const otherGroup = { viewColumn: 2, tabs: [otherTab], activeTab: otherTab };
      mocks.tabGroupsForDefinition = [canvasGroup, otherGroup];
      mocks.historyActiveGroupOverride = canvasGroup;
      const previousEditor = mocks.activeTextEditor;
      const restoreOrigin = () => {
        mocks.historyActiveGroupOverride = canvasGroup;
        mocks.activeTabInput = originalInput;
        mocks.activeTextEditor = previousEditor;
        live.panel.active = true;
        emitPanelViewState(live.panel);
        emitTabsChange();
        emitActiveEditorChange(previousEditor ?? undefined);
      };
      for (const departure of ["tab", "tab ABA", "editor ABA", "modal"] as const) {
        mocks.showQuickPick.mockImplementationOnce(async (items: { detail: string }[]) => {
          if (departure === "modal") {
            live.panel.active = false;
            mocks.activeTextEditor = null;
            emitPanelViewState(live.panel);
            emitActiveEditorChange(undefined);
            restoreOrigin();
          } else {
            if (departure !== "editor ABA") {
              mocks.historyActiveGroupOverride = otherGroup;
              mocks.activeTabInput = otherTab.input;
              live.panel.active = false;
              emitPanelViewState(live.panel);
              emitTabsChange();
            }
            mocks.activeTextEditor = otherEditor;
            emitActiveEditorChange(otherEditor);
            if (departure !== "tab") restoreOrigin();
          }
          expect(document.version).toBe(rootVersion);
          expect(live.current()).toEqual(originalSnapshot);
          return items.find(item => item.detail === libraryFile);
        });
        await live.receive(seam);
        if (departure === "modal") {
          expect(mocks.showTextDocument).toHaveBeenCalledExactlyOnceWith(dependency, selected(6, 8, "Seam", 3));
        } else {
          expect(mocks.showTextDocument).not.toHaveBeenCalled();
        }
        mocks.showTextDocument.mockClear();
        restoreOrigin();
      }

      mocks.openTextDocument.mockImplementationOnce(async () => {
        // A navigation started from one exact row also loses authority if
        // another editor was selected while opening its saved Source.
        emitActiveEditorChange(otherEditor);
        emitActiveEditorChange(previousEditor ?? undefined);
        return dependency;
      });
      await live.receive(privateGroup);
      expect(mocks.showTextDocument).not.toHaveBeenCalled();

      dependency.isDirty = true;
      await session.receive(privateGroup);
      dependency.isDirty = false;
      mocks.openTextDocument.mockClear();
      await session.receive({ ...privateGroup, graphRevision: state.snapshot.graphRevision + 1 });
      expect(mocks.openTextDocument).not.toHaveBeenCalled();
      expect(mocks.showTextDocument).not.toHaveBeenCalled();

      mocks.showQuickPick.mockImplementationOnce(async (items: { detail: string }[]) => {
        await writeFile(libraryFile, library.replace("module Under", "// changed while choosing\nmodule Under"));
        return items.find(item => item.detail === libraryFile);
      });
      await session.receive(seam);
      expect(mocks.openTextDocument).not.toHaveBeenCalled();
      expect(mocks.showTextDocument).not.toHaveBeenCalled();
      expect(session.editor.edit).not.toHaveBeenCalled();
      expect(dependency.getText()).toBe(library);
      expect(document.getText()).toBe(source);
    } finally {
      session?.dispose();
      host.dispose();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

it("#2310 rejects an old graph Layer F12 after saved dependency replacement and opens only the current owner", async () => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2310-layer-definition-"));
  const rootPath = join(folder, "root.nui");
  const libraryPath = join(folder, "piece.nui");
  const source = 'nui 1\nimport "./piece.nui" as lib\nconst Root: boolean = true\nlayer Guide\ninstance A = lib::Piece()\n';
  const library = "nui 1\nexport module Piece() {\n  const Show: boolean = true\n  layer Ink\n  point Mark in Ink = coordinate(x: 1, y: 2)\n  export { layer Ink: layer Ink }\n}\n";
  const changed = library.replace("  const Show:", "  // shifted declaration\n  const Show:");
  const document = documentFor(rootPath, `file://${rootPath}`, source);
  const dependency = documentFor(libraryPath, `file://${libraryPath}`, library);
  document.languageId = dependency.languageId = "nui";
  const editor = editorFor(document);
  const host = createVscodeModuleMultiDocumentHost();
  let context: ReturnType<typeof setup> | undefined;
  let panel: TestPanel | undefined;
  try {
    await Promise.all([writeFile(rootPath, source), writeFile(libraryPath, library)]);
    context = setup(false, editor, [document], undefined, () => host.start());
    mocks.openTextDocument.mockImplementation(async uri => {
      expect(uri.fsPath).toBe(libraryPath);
      return dependency;
    });
    panel = openPanelFor(editor);
    const handlers = panel.webview.onDidReceiveMessage.mock.calls.map(([listener]) =>
      listener as (message: unknown) => Promise<void> | void);
    (panel as TestPanel & { messageHandler: (message: unknown) => Promise<void> }).messageHandler = async message => {
      for (const listener of handlers) await listener(message);
    };
    const handler = messageHandlerFor(panel);
    await handler({ type: "webviewReady" });
    const current = () => host.diagnosticsStateFor(document as unknown as vscode.TextDocument);
    await vi.waitFor(() => expect(current()).toMatchObject({ status: "current", owner: "multi-document" }));
    const original = current();
    if (original.status !== "current" || original.owner !== "multi-document") throw new Error("Expected the original graph");
    const oldRequest = {
      type: "canvasLayerDeclarationDefinition",
      documentUri: String(canonicalVscodeDocumentId(document.uri as unknown as vscode.Uri)),
      documentVersion: document.version, sourceRevision: original.snapshot.graph.rootSource.sourceRevision,
      normalizedSource: source, graphRevision: original.snapshot.graphRevision,
      selection: {kind: "group", name: "Ink"}
    };
    await writeFile(libraryPath, changed);
    dependency.setSourceText(changed);
    await (host as unknown as { savedFileChanged(uri: vscode.Uri, kind: "change"): Promise<void> })
      .savedFileChanged(vscode.Uri.file(libraryPath), "change");
    await vi.waitFor(() => {
      const state = current();
      expect(state).toMatchObject({ status: "current", owner: "multi-document" });
      if (state.status === "current" && state.owner === "multi-document") {
        expect(state.snapshot.graphRevision).toBeGreaterThan(original.snapshot.graphRevision);
      }
    });
    const refreshed = current();
    if (refreshed.status !== "current" || refreshed.owner !== "multi-document") throw new Error("Expected the replacement graph");
    expect(refreshed.snapshot.graph.rootSource.sourceRevision).toBe(oldRequest.sourceRevision);
    mocks.openTextDocument.mockClear();
    mocks.showTextDocument.mockClear();
    await handler(oldRequest);
    expect(mocks.openTextDocument).not.toHaveBeenCalled();
    expect(mocks.showTextDocument).not.toHaveBeenCalled();
    const graphRequest = { ...oldRequest, graphRevision: refreshed.snapshot.graphRevision };
    await handler({ ...graphRequest, normalizedSource: source+" " });
    expect(mocks.showTextDocument).not.toHaveBeenCalled();
    await handler(graphRequest);
    const caret = new vscode.Position(4, "  layer ".length);
    expect(mocks.openTextDocument).toHaveBeenCalledTimes(1);
    expect(mocks.showTextDocument).toHaveBeenCalledWith(dependency, expect.objectContaining({
      selection: new vscode.Range(caret, new vscode.Position(4, "  layer Ink".length))
    }));
    expect(editor.edit).not.toHaveBeenCalled();
  } finally {
    (panel as unknown as vscode.WebviewPanel | undefined)?.dispose();
    for (const sub of context?.subscriptions.splice(0) ?? []) sub.dispose();
    host.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

it.each([
  ["local", "shorten"], ["local", "expand"],
  ["import-only", "shorten"], ["import-only", "expand"],
  ["instance", "shorten"], ["instance", "expand"]
] as const)("#2124 lists the exact spelling direction on the registered Refactor entry (%s, %s)", async (mode, direction) => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2124-"));
  const path = join(folder, "root.nui");
  const library = join(folder, "library.nui");
  const imported = mode !== "local";
  const from = direction === "shorten" ? "::Front::A" : "A";
  const to = direction === "shorten" ? "A" : "::Front::A";
  const dependency = "nui 1\nexport module Public() {\n  point X = coordinate(x: 20, y: 20)\n}\n";
  const source = [
    "nui 1", ...(imported ? ['import "./library.nui" as lib'] : []),
    ...(mode === "instance" ? ["instance Use = lib::Public()"] : []),
    "namespace Front {", "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 5, y: 0)",
    `  line L = segment(start: ${from}, end: B) // unchanged`, "}", ""
  ].join("\n");
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    if (imported) await writeFile(library, dependency);
    const doc = documentFor(path, `file://${path}`, source);
    const raw = doc.getText;
    doc.getText = (range?: vscode.Range) => range ? raw().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : raw();
    doc.languageId = "nui";
    const begin = source.indexOf("start: ") + "start: ".length;
    const at = doc.positionAt(begin + from.length);
    const editor = editorFor(doc);
    editor.selection = {start: at, end: at, active: at, anchor: at};
    editor.selections = [editor.selection];
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const native = doc as unknown as vscode.TextDocument;
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const owner = imported ? "multi-document" : "local";
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({status: "current", owner, documentVersion: doc.version}));
    const state = host.diagnosticsStateFor(native);
    const compiled = state.status === "current" && state.owner === "multi-document"
      ? state.snapshot.compiled : compileDslDocument(source);
    if (!compiled) throw new Error("Expected a compiled current root");
    const anchor = compiled.statements.findIndex(stmt => stmt.kind === "element" && stmt.name === "A");
    const line = compiled.statements.findIndex(stmt => stmt.kind === "element" && stmt.name === "L");
    const anchorId = compiled.statementMap?.elementIdByStatementIndex.get(anchor);
    expect(anchorId).toBeTruthy();
    expect(compiled.sourceElementsByStatementIndex.get(line)).toMatchObject({type: "line", startPoint: {mode: "reference", pointId: anchorId}});
    const provider = mocks.codeActionRegistrations.find(isNuiRefactorRegistration)!.provider as vscode.CodeActionProvider;
    const spelling = (triggerKind: number, only?: string, cancelled = false) => (provider.provideCodeActions(
      native, undefined as never, { diagnostics: [], triggerKind, only: only as unknown as vscode.CodeActionKind },
      {isCancellationRequested: cancelled} as vscode.CancellationToken
    ) as vscode.CodeAction[]).filter(action => /^nuinuiCAD\.(shorten|expand)Reference$/.test(action.command?.command ?? ""));
    const invoke = vscode.CodeActionTriggerKind.Invoke;
    expect(spelling(vscode.CodeActionTriggerKind.Automatic, "refactor")).toEqual([]);
    expect(spelling(99, "refactor")).toEqual([]);
    expect(spelling(invoke, "quickfix")).toEqual([]);
    const cmd = `nuinuiCAD.${direction}Reference`;
    for (const only of ["refactor.rewrite", "refactor", undefined]) {
      expect.soft(spelling(invoke, only).map(action => action.command?.command)).toEqual([cmd]);
    }
    const explicit = spelling(invoke, "refactor.rewrite")[0]?.command;
    if (explicit) {
      await commandHandlerFor(explicit.command)!(...(explicit.arguments ?? []));
      expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {undoStopBefore: true, undoStopAfter: true});
      expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith({start: doc.positionAt(begin), end: at}, to);
      const [range, replacement] = editor.editBuilder.replace.mock.calls[0]!;
      const changed = source.slice(0, doc.offsetAt(range.start)) + replacement + source.slice(doc.offsetAt(range.end));
      expect(changed).toBe(source.slice(0, begin) + to + source.slice(begin + from.length));
      doc.setSourceText(changed);
      doc.version++;
      emitDocumentChange(doc);
      await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({status: "current", owner, documentVersion: doc.version}));
      const refreshed = host.diagnosticsStateFor(native);
      const reparsed = refreshed.status === "current" && refreshed.owner === "multi-document"
        ? refreshed.snapshot.compiled : compileDslDocument(changed);
      const newAnchor = reparsed?.statements.findIndex(stmt => stmt.kind === "element" && stmt.name === "A") ?? -1;
      const newLine = reparsed?.statements.findIndex(stmt => stmt.kind === "element" && stmt.name === "L") ?? -1;
      expect(newAnchor).toBe(anchor);
      expect(newLine).toBe(line);
      const refreshedId = reparsed?.statementMap?.elementIdByStatementIndex.get(newAnchor);
      expect(refreshedId).toBeTruthy();
      expect(reparsed?.sourceElementsByStatementIndex.get(newLine)).toMatchObject({
        type: "line", startPoint: {mode: "reference", pointId: refreshedId}
      });
    }
    if (imported) expect(await readFile(library, "utf8")).toBe(dependency);
  } finally {
    try { for (const subscription of context?.subscriptions ?? []) subscription.dispose(); }
    finally { await rm(folder, {recursive: true, force: true}); }
  }
}, 15_000);

it.each(["new graph", "silent saved change", "silent saved deletion", "anchor drift", "same URI reopen", "same document different editor", "selection leaves and returns during proof", "focus leaves and returns during proof", "Canvas tab leaves and returns during proof", "tab group leaves and returns during proof"] as const)(
  "#2124 graph tickets reject %s after passive listing", async scenario => {
    const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2124-ticket-"));
    const path = join(folder, "root.nui");
    const library = join(folder, "library.nui");
    const initialLibrary = "nui 1\nexport module Public() {\n  point X = coordinate(x: 20, y: 20)\n}\n";
    const changedLibrary = initialLibrary.replace("20, y: 20", "25, y: 20");
    const source = ["nui 1", 'import "./library.nui" as lib', "instance Use = lib::Public()",
      "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 5, y: 0)", "line L = segment(start: ::A, end: B)", ""].join("\r\n");
    let context: ReturnType<typeof setup> | undefined;
    try {
      await writeFile(path, source);
      await writeFile(library, initialLibrary);
      const doc = documentFor(path, `file://${path}`, source);
      doc.languageId = "nui";
      const read = doc.getText;
      doc.getText = trackMock(vi.fn((range?: vscode.Range) => range ? read().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : read()));
      const offset = source.lastIndexOf("::A") + "::A".length;
      const at = doc.positionAt(offset);
      const editor = editorFor(doc);
      editor.selection = {start: at, end: at, active: at, anchor: at};
      editor.selections = [editor.selection];
      context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
      let target = doc;
      let activeEditor = editor;
      const native = doc as unknown as vscode.TextDocument;
      const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
      const current = () => {
        const s = host.diagnosticsStateFor(native);
        return s.status === "current" && s.owner === "multi-document" ? s : null;
      };
      await vi.waitFor(() => expect(current()?.snapshot.graph.valid).toBe(true));
      const initial = current()!.snapshot;
      const provider = mocks.codeActionRegistrations.find(isNuiRefactorRegistration)!.provider as vscode.CodeActionProvider;
      const listing = (cancelled = false) => (provider.provideCodeActions(target as unknown as vscode.TextDocument, undefined as never, {
        diagnostics: [], triggerKind: vscode.CodeActionTriggerKind.Invoke, only: undefined
      }, {isCancellationRequested: cancelled} as vscode.CancellationToken) as vscode.CodeAction[]).filter(a =>
        a.command?.command === "nuinuiCAD.shortenReference");
      const io = trackMock(vi.spyOn(realpathSync, "native"));
      const observe = observeReferenceSpellingWork(host);
      try {
        expect(listing(true)).toEqual([]);
        vi.mocked(doc.getText).mockClear();
        io.mockClear();
        let offered: vscode.CodeAction[] = [];
        const work = await observe.run(() => { offered = listing(); });
        expect(offered).toHaveLength(1);
        expect(io).not.toHaveBeenCalled();
        expect(doc.getText).toHaveBeenCalledTimes(1);
        expect(work).toMatchObject({saved: 0, graph: 0, compile: 0, sessions: 0, evaluation: 0, rustRequests: 0, index: 0,
          authorityReads: 1, spelling: [[source.replace(/\r\n/g, "\n"), source.replace(/\r\n/g, "\n").lastIndexOf("::A") + 3]]});
        const listed = offered[0]!.command!;
        expect(JSON.parse(JSON.stringify(listed.arguments))).toEqual(listed.arguments);
        if (scenario === "anchor drift") {
          editor.selection.anchor = doc.positionAt(offset - 1);
        } else if (scenario === "selection leaves and returns during proof") {
          observe.afterProof(() => {
            editor.selection.anchor = doc.positionAt(offset - 1);
            mocks.selectionChangeListeners.forEach(listener => listener({ textEditor: editor, selections: editor.selections }));
            editor.selection.anchor = at;
            mocks.selectionChangeListeners.forEach(listener => listener({ textEditor: editor, selections: editor.selections }));
          });
        } else if (scenario === "focus leaves and returns during proof") {
          observe.afterProof(() => {
            mocks.activeTextEditor = null;
            emitActiveEditorChange();
            mocks.activeTextEditor = editor;
            emitActiveEditorChange(editor);
          });
        } else if (scenario === "Canvas tab leaves and returns during proof") {
          observe.afterProof(() => {
            const sourceTabInput = mocks.activeTabInput;
            mocks.activeTabInput = canvasTabInputFor();
            emitTabsChange();
            mocks.activeTabInput = sourceTabInput;
            emitTabsChange();
          });
        } else if (scenario === "tab group leaves and returns during proof") {
          observe.afterProof(() => {
            const sourceColumn = mocks.activeTabColumn;
            mocks.activeTabColumn = sourceColumn === 2 ? 1 : 2;
            emitTabGroupsChange();
            mocks.activeTabColumn = sourceColumn;
            emitTabGroupsChange();
          });
        } else if (scenario === "same document different editor") {
          const otherEditor = editorFor(doc);
          otherEditor.selection = {start: at, end: at, active: at, anchor: at};
          otherEditor.selections = [otherEditor.selection];
          mocks.activeTextEditor = otherEditor;
          emitActiveEditorChange(otherEditor);
          activeEditor = otherEditor;
          expect(listing()).toHaveLength(1);
        } else if (scenario === "same URI reopen") {
          const reopened = documentFor(path, `file://${path}`, source);
          reopened.languageId = "nui";
          const reopenedEditor = editorFor(reopened);
          reopenedEditor.selection = {start: at, end: at, active: at, anchor: at};
          reopenedEditor.selections = [reopenedEditor.selection];
          mocks.textDocuments = [reopened];
          emitDocumentClose(doc);
          emitDocumentOpen(reopened);
          mocks.activeTextEditor = reopenedEditor;
          emitActiveEditorChange(reopenedEditor);
          target = reopened;
          activeEditor = reopenedEditor;
          await vi.waitFor(() => expect(listing()).toHaveLength(1));
          expect(reopened.version).toBe(doc.version);
        } else {
          if (scenario === "silent saved deletion") await rm(library);
          else await writeFile(library, changedLibrary);
          if (scenario === "new graph") {
            mocks.savedFileWatchers[0]!.change!(vscode.Uri.file(library));
            await vi.waitFor(() => {
              const next = current()?.snapshot;
              expect(next?.graph.valid).toBe(true);
              expect(next?.graph).not.toBe(initial.graph);
              expect(next?.documentVersion).toBe(1);
            });
          } else {
            expect(current()!.snapshot).toBe(initial);
          }
        }
        const result = await observe.run(() => commandHandlerFor(listed.command)!(...listed.arguments!));
        if (scenario.endsWith("during proof")) {
          expect(mocks.onDidChangeActiveTextEditor.mock.results.at(-1)?.value.dispose).toHaveBeenCalledOnce();
          expect(mocks.onDidChangeTextEditorSelection.mock.results.at(-1)?.value.dispose).toHaveBeenCalledOnce();
        }
        expect(editor.edit).not.toHaveBeenCalled();
        expect(activeEditor.edit).not.toHaveBeenCalled();
        expect(target.getText()).toBe(source);
        expect(result.spelling).toEqual([]);
        expect(result.proofOrder).toEqual(scenario.startsWith("silent saved") || scenario.endsWith("during proof") ? ["start", "done"] : []);
        expect(mocks.showInformationMessage).toHaveBeenCalledWith(expect.stringMatching(/^Cannot verify the reference/));
      } finally {
        io.mockRestore();
        observe.dispose();
      }
    } finally {
      try { for (const subscription of context?.subscriptions ?? []) subscription.dispose(); }
      finally { await rm(folder, {recursive: true, force: true}); }
    }
  }, 15_000);

it.each([
  { role: "argument collapse", direction: "shorten", from: "base: ::base", to: "base", neighbor: ", width: 4" },
  { role: "argument expansion", direction: "expand", from: "base", to: "base: ::base", neighbor: ", width: 4" },
  { role: "saved argument collapse", direction: "shorten", from: "base: ::base", to: "base", neighbor: ", width: 4" },
  { role: "typed Layer export collapse", direction: "shorten", from: "layer Outline: layer Outline", to: "layer Outline", neighbor: ", Width" }
] as const)("#2121 applies a single registered Refactor edit to $role in a CRLF document", async ({ role, direction, from, to, neighbor }) => {
  const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2121-"));
  const path = join(folder, "root.nui");
  const other = join(folder, "other.nui");
  const saved = role === "saved argument collapse";
  const otherSource = saved
    ? [
      "nui 1", "export module Piece(base: number, width: number) {",
      "  point Mark = coordinate(x: base, y: width)", "  export { Mark }", "}", ""
    ].join("\r\n")
    : "nui 1\r\npoint A = coordinate(x: 1, y: 2)\r\n";
  const lines = role === "typed Layer export collapse" ? [
    "nui 1", "module Piece() {", "  layer Outline", "  const Width: number = 7",
    `  export { ${from}${neighbor} } // untouched trailing comment`, "}", "instance Run = Piece()", ""
  ] : saved ? [
    "nui 1", 'import "./other.nui" as lib', "const base: number = 3",
    `instance Run = lib::Piece(${from}${neighbor}) // untouched trailing comment`, ""
  ] : [
    "nui 1", "const base: number = 3", "module Piece(base: number, width: number) {",
    "  point Mark = coordinate(x: base, y: width)", "}",
    `instance Run = Piece(${from}${neighbor}) // untouched trailing comment`, ""
  ];
  const source = lines.join("\r\n");
  const begin = source.indexOf(from + neighbor);
  expect(begin).toBeGreaterThan(0);
  const end = begin + from.length;
  let context: ReturnType<typeof setup> | undefined;
  try {
    await writeFile(path, source);
    await writeFile(other, otherSource);
    const doc = documentFor(path, `file://${path}`, source);
    const raw = doc.getText;
    doc.getText = (range?: vscode.Range) => range ? raw().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)) : raw();
    doc.languageId = "nui";
    const editor = editorFor(doc);
    const at = doc.positionAt(end - 2);
    editor.selection = { start: at, end: at, anchor: at, active: at };
    editor.selections = [editor.selection];
    context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
    const native = doc as unknown as vscode.TextDocument;
    const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
      status: "current", owner: saved ? "multi-document" : "local", documentVersion: doc.version
    }));
    const provider = mocks.codeActionRegistrations.find(isNuiRefactorRegistration)!
      .provider as vscode.CodeActionProvider;
    const available = (triggerKind: vscode.CodeActionTriggerKind) => (provider.provideCodeActions(
      native, undefined as never, {
        diagnostics: [], triggerKind, only: vscode.CodeActionKind.RefactorRewrite
      }, { isCancellationRequested: false } as vscode.CancellationToken
    ) as vscode.CodeAction[]).filter(action => /^nuinuiCAD\.(shorten|expand)Reference$/.test(action.command?.command ?? ""));
    expect(available(vscode.CodeActionTriggerKind.Automatic)).toEqual([]);
    const actions = available(vscode.CodeActionTriggerKind.Invoke);
    expect(actions.map(action => action.command?.command)).toEqual([`nuinuiCAD.${direction}Reference`]);
    const invocation = actions[0]!.command!;
    await commandHandlerFor(invocation.command)!(...(invocation.arguments ?? []));
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
      undoStopBefore: true, undoStopAfter: true
    });
    expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith({
      start: doc.positionAt(begin), end: doc.positionAt(end)
    }, to);
    const [range, replacement] = editor.editBuilder.replace.mock.calls[0]!;
    const changed = source.slice(0, doc.offsetAt(range.start)) + replacement + source.slice(doc.offsetAt(range.end));
    expect(changed).toBe(source.slice(0, begin) + to + source.slice(end));
    expect(changed).toContain(neighbor);
    expect(changed).toContain("// untouched trailing comment\r\n");
    expect(await readFile(other, "utf8")).toBe(otherSource);
  } finally {
    try { for (const subscription of context?.subscriptions ?? []) subscription.dispose(); }
    finally { await rm(folder, { recursive: true, force: true }); }
  }
}, 15_000);

describe("#2565 registered Move to Another Group", () => {
  const savedLibrary = "nui 1\nexport module Other() {\n point L = coordinate(x: 1, y: 2)\n}\n";
  const curve = "  curve C = bezier(start: Shift.Part#start, end: Shift.Part#end, startAngle: Shift.Part#startAngleDeg, endAngle: Shift.Part#endAngleDeg, startLength: 5, endLength: 5)";
  const source = [
    "nui 1", 'import "./lib.nui" as lib', "module Face() {",
    "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 80, y: 0)",
    "  point X = coordinate(x: 0, y: 20)", "  line Base = segment(start: A, end: B)",
    "  transformCopy Shift(startPoint: A, endPoint: X, parts: [Part: Base])",
    "  namespace Closed {", "    point Marker = coordinate(x: 1, y: 20)", "  }", curve,
    "  line Cross = segment(start: (40, 1), end: (40, 40))",
    "  point Hit = intersection(line1: C, line2: Cross)", "  extract E(source: C, parts: [Whole: start..end])", "}",
    "module Other() {", "  namespace Closed {", "    line C = segment(start: (10,5), end: (15,7))", "  }", "}",
    "example {", "  instance One = Face()", "  instance Two = Face()", "  instance Neighbor = lib::Other()", "}", ""
  ].join("\n");

  const inRegisteredHost = async (run: (p: { doc: TestDocument; editor: TestEditor; libPath: string;
    command: NonNullable<ReturnType<typeof commandHandlerFor>>;
    host: NonNullable<ReturnType<typeof import("./multiDocumentHost").activeVscodeMultiDocumentHost>>;
    }) => Promise<void>, text = source, withImport = true, fixture = {
      focus: curve.trimStart(), name: "C", type: "bezierCurve", library: savedLibrary
    }) => {
    const folder = await mkdtemp(join(realpathSync(tmpdir()), "nui-2565-reg-"));
    const path = join(folder, "root.nui"), libPath = join(folder, "lib.nui");
    const doc = documentFor(path, `file://${path}`, text);
    doc.languageId = "nui";
    const native = doc as unknown as vscode.TextDocument;
    const editor = editorFor(doc);
    const focus = text.indexOf(fixture.focus);
    expect(focus).toBeGreaterThanOrEqual(0);
    const at = doc.positionAt(focus + fixture.focus.indexOf(fixture.name));
    editor.selection = { start: at, end: at, anchor: at, active: at, isEmpty: true } as TestEditor["selection"];
    editor.selections = [editor.selection];
    let context: ReturnType<typeof setup> | undefined;
    try {
      await writeFile(path, text);
      await writeFile(libPath, fixture.library);
      context = setup(false, editor, [doc], undefined, undefined, activateProductionEntry);
      const host = (await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
      const owner = withImport ? "multi-document" : "local";
      await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
        status: "current", owner, documentVersion: doc.version
      }));
      const snapshot = await host.languageSemanticSnapshotFor(native);
      const state = host.diagnosticsStateFor(native);
      if (state.status !== "current" || state.owner !== owner || !snapshot)
        throw new Error("Expected a production graph-backed compiler snapshot");
      if (state.owner === "multi-document") {
        expect(snapshot.compiled).toBe(state.snapshot.compiled);
        expect(state.snapshot.graph.valid).toBe(true);
        expect(state.snapshot.graph.nodes.size).toBe(2);
        expect(await host.isSavedGraphSnapshotCurrent(native, state.snapshot)).toBe(true);
      } else {
        expect(snapshot.compiled.moduleRuntimeContext?.graph.valid).toBe(true);
        expect(snapshot.compiled.moduleRuntimeContext?.graph.nodes.size).toBe(1);
      }
      const compiled = snapshot.compiled;
      const index = compiled.statements.findIndex(st => st.name === fixture.name &&
        (st.kind === "element" && st.type === fixture.type || fixture.type === "namespace" && st.kind === "namespace"));
      const authoredId = compiled.statementMap!.statementIdByStatementIndex!.get(index)!;
      expect(authoredId).toBeTruthy();
      expect(compiled.moduleMaterialization?.originByRuntimeElementId.size).toBeGreaterThan(0);
      const owners=[...compiled.moduleMaterialization!.originByRuntimeElementId.values()]
        .filter(origin => origin.kind === "moduleBody" && origin.sourceStatementId === authoredId);
      expect(owners).toHaveLength(fixture.type==="namespace"?0:2);
      if(fixture.type==="namespace")expect(compiled.sourceLexicalNamespace?.allDeclarations.some(d=>d.statementId===authoredId&&d.kind==="namespace")).toBe(true);
      const command = commandHandlerFor("nuinuiCAD.moveElementToGroup");
      expect(command).toBeDefined();
      await run({doc, editor, libPath, command: command!, host});
    } finally {
      try { for (const entry of context?.subscriptions ?? []) entry.dispose(); }
      finally { await rm(folder, { recursive: true, force: true }); }
    }
  };

  it.each([
    "shadowed argument", "bare argument", "explicit unchanged Layer", "inherited Layer change",
    "collision", "expired dependency", "compound argument", "compound argument ja"
  ] as const)(
    "#2710 registered move preserves the public slot and the named point argument: %s", async scenario => {
      const explicitLayer = scenario === "explicit unchanged Layer";
      const changedLayer = scenario === "inherited Layer change";
      const declaration = `    point top${explicitLayer ? " in Keeper" : ""} = offset(from: Base.Anchor, dx: 1, dy: 3) // point comment`;
      const shadow = scenario !== "bare argument";
      const child = shadow ? "top" : "Child";
      const compound = scenario.startsWith("compound argument");
      const ja = scenario === "compound argument ja";
      const authoredArgument = compound ? "face::top + (1, 0)" : "face::top";
      const library = [
        "nui 1", "export module Seed(X: number) {", "  point Anchor = coordinate(x: X, y: 0)", "  export { Anchor }", "}"
      ].join("\n");
      const source = [
        "nui 1", 'import "./lib.nui" as Lib', "point top = coordinate(x: 900, y: 40)",
        "module Small(base: point) {", "  point N = offset(from: base, dx: 1, dy: 2)", "  export { N }", "}",
        "module Face(X: number) {", "  instance Base = Lib::Seed(X: X)",
        ...(explicitLayer || changedLayer ? ["  layer Keeper", "  layer Parent"] : []),
        ...(scenario === "collision" ? ["  point top = coordinate(x: 23, y: 17)"] : []),
        ...(scenario === "shadowed argument" ? [
          "  namespace Other {", "    point top = coordinate(x: 32, y: 19)", "  }"
        ] : []),
        ...(changedLayer ? ["  group FaceSet = face::*","  apply FaceSet(layer: Parent)"] : []),
        "  namespace face {", declaration, "  }",
        "  namespace notch {",
        ...(ja ? [`    instance ${child} = Small(`, `      base: ${authoredArgument}`, "    )"]
          : [`    instance ${child} = Small(base: ${authoredArgument})`]),
        ...(scenario === "shadowed argument" ? ["    instance Decoy = Small(base: Other::top + (1, 0))"] : []),
        `    point Use = offset(from: ${child}.N, dx: 1, dy: 0)`, "  }",
        "  export { top: face::top, PublicRead: notch::Use }", "}",
        "instance One = Face(X: 2)", "instance Two = Face(X: 7)",
        "point R1 = offset(from: One.top, dx: 0, dy: 1)", "point R2 = offset(from: Two.top, dx: 0, dy: 1)"
      ].join(ja ? "\r\n" : "\n");
      await inRegisteredHost(async ({ doc, editor, command, host, libPath }) => {
        if (ja) mocks.displayLanguage = "ja-JP";
        const native = doc as unknown as vscode.TextDocument;
        const capture = async (text: string) => vi.waitFor(async () => {
          const compiled = (await host.languageSemanticSnapshotFor(native))?.compiled;
          if (!compiled || !isLastGoodDslDocument(compiled) || compiled.spans.sourceMap.source !== text.replace(/\r\n/g, "\n")) {
            throw new Error("Missing current saved Module snapshot");
          }
          return compiled;
        });
        const before = await capture(source);
        const provider = mocks.codeActionRegistrations.find(reg => reg.providedCodeActionKinds.includes("refactor.move"))!.provider as vscode.CodeActionProvider;
        const actions = await provider.provideCodeActions(native, undefined as never, {
          diagnostics: [], triggerKind: vscode.CodeActionTriggerKind.Invoke, only: "refactor.move" as unknown as vscode.CodeActionKind
        }, { isCancellationRequested: false } as vscode.CancellationToken);
        const invocation = actions?.flatMap(action =>
          typeof action.command === "object" && action.command.command === "nuinuiCAD.moveElementToGroup"
            ? [action.command] : []
        )[0];
        expect(invocation).toBeDefined();
        mocks.showQuickPick.mockImplementation(async (rows: readonly { label: string }[]) => {
          if (scenario === "expired dependency") await writeFile(libPath, library + "\n// saved revision changed\n");
          return rows.find(row => row.label === (ja ? "Module本体（名前空間外）" : "Module body (outside namespaces)"));
        });
        if (scenario === "shadowed argument") {
          if (!invocation) throw new Error("Missing registered Move code action");
          await commandHandlerFor(invocation.command)!(...(invocation.arguments ?? []));
        } else await command();
        expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
        if (scenario !== "shadowed argument" && scenario !== "bare argument" && !explicitLayer) {
          expect(editor.edit).not.toHaveBeenCalled();
          expect(doc.getText()).toBe(source);
          if (compound) {
            expect(await readFile(libPath, "utf8")).toBe(library);
            const row = source.split("\n").findIndex(line => line.includes(`base: ${authoredArgument}`));
            const column = source.split("\n")[row]!.indexOf(authoredArgument) + 1;
            expect(mocks.showWarningMessage).toHaveBeenCalledExactlyOnceWith(ja
              ? `nuinuiCAD: 引数「base」（${row + 1}行${column}列）は移動する点を含む式です。点の参照を単独で指定した場合にのみ書き換えられます。 変更はありません。`
              : `nuinuiCAD: The argument “base” (line ${row + 1}, column ${column}) uses the moved point in an expression. Only a standalone point reference can be rewritten. Nothing was changed.`);
            return;
          }
          expect(mocks.showWarningMessage).toHaveBeenCalledWith(expect.stringMatching(
            scenario === "expired dependency" ? /Source changed.+Nothing was moved/
              : changedLayer ? /dependent operation.+Nothing was changed/ : /Nothing was changed/
          ));
          return;
        }

        expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
        const edits = editor.editBuilder.replace.mock.calls.map(([range, replacement]) =>
          [doc.offsetAt(range.start), doc.offsetAt(range.end), replacement] as const
        ).sort((a, b) => b[0] - a[0]);
        const changed = edits.reduce((text, [start, end, replacement]) => text.slice(0, start) + replacement + text.slice(end), source);
        expect(changed).toBe(source
          .replace(`${declaration}\n  }`, `  }\n${declaration.slice(2)}`)
          .replace("base: face::top", `base: ${shadow ? "::top" : "top"}`)
          .replace("export { top: face::top, PublicRead: notch::Use }", "export { top: top, PublicRead: notch::Use }"));
        expect(await readFile(libPath, "utf8")).toBe(library);

        const rust = createRustStdioParityClient(process.cwd(), {
          prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
        });
        try {
          const evaluate = async (compiled: Awaited<ReturnType<typeof capture>>) => {
            if (explicitLayer) {
              const movedIndex = compiled.statements.findIndex(statement =>
                statement.kind === "element" && statement.name === "top" && statement.construction === "offset");
              expect(compiled.sourceLexicalNamespace?.layerMembershipsByStatementIndex.get(movedIndex))
                .toMatchObject({ layerName: "Keeper", explicit: true });
            }
            const payload = await rust.evaluate(compiled.document.elements, buildEvaluationOptions({
              compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
            }));
            const result = evaluationPayloadToResult(payload);
            expect(result.errors).toEqual([]);
            expect(result.geometryValueErrors).toEqual([]);
            const points = [...result.computedGeometry.values()].flatMap(item => item.kind === "point" &&
              ["Use", "R1", "R2"].includes(item.name ?? "") ? [[item.name, item.x, item.y]] : []);
            expect(points).toEqual([["Use", 5, 5], ["Use", 10, 5], ["R1", 3, 4], ["R2", 8, 4]]);
            return {
              geometry: [...result.computedGeometry], baseOrder: payload.instanceBaseGeometry,
              execution: compiled.moduleMaterialization?.executionStatements.map(entry => [entry.runtimeElementId, entry.sourceStatementId]),
              dependency: compiled.typedDependencyGraph?.edges.map(edge => JSON.stringify(
                [edge.kind, edge.from, edge.to, edge.requiredness, edge.activation],
                (key, value) => key === "statementIndex" ? undefined : value
              )).sort()
            };
          };
          const expected = await evaluate(before);
          for (const [bytes, reason] of [[changed, undefined], [source, 1], [changed, 2]] as const) {
            doc.setSourceText(bytes);
            doc.version++;
            doc.isDirty = true;
            emitDocumentChange(doc, reason);
            expect(await evaluate(await capture(bytes))).toEqual(expected);
          }
        } finally {
          await rust.dispose();
        }
      }, source, true, { focus: declaration, name: "top", type: "offsetPoint", library });
    }
  );

  it("permits one exact same-Module edit on a clean saved graph", async () => {
    await inRegisteredHost(async ({doc, editor, libPath, command, host}) => {
      const native = doc as unknown as vscode.TextDocument;
      const capture = async () => {
        await vi.waitFor(() => expect(host.diagnosticsStateFor(native)).toMatchObject({
          status: "current", owner: "multi-document", documentVersion: doc.version
        }));
        const snapshot = await host.languageSemanticSnapshotFor(native);
        if (!snapshot || !isLastGoodDslDocument(snapshot.compiled)) throw Error("Expected current materialized document");
        return snapshot.compiled;
      };
      const rust = createRustStdioParityClient(process.cwd(), {
        prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
      });
      const project = async (compiled: Awaited<ReturnType<typeof capture>>) => {
        const document = compiled.document!;
        const options = buildEvaluationOptions({compiledDocument: compiled, evaluationLimitIndex: document.evaluationLimitIndex});
        const input = prepareRustEvaluation(document.elements, options);
        expect(input.rustEligible).toBe(true);
        const ts = evaluateElementsReference(document.elements, options);
        const nativeEvaluation = await evaluatePreparedRust(input, rust.evaluateInput);
        const targetIds = document.elements.filter(el => ["C", "Hit", "Whole"].includes(el.name?.split("::").at(-1) ?? ""))
          .filter(el => compiled.moduleMaterialization?.originByRuntimeElementId.get(el.id)?.kind === "moduleBody")
          .map(el => el.id);
        expect(targetIds).toHaveLength(6);
        const rows = (result: typeof ts) => targetIds.map(id => {
          const geometry = result.computedGeometry.get(id);
          expect(geometry).toBeDefined();
          return [id, geometry];
        });
        return {
          declaration: compiled.statementMap?.statementIdByStatementIndex?.get(compiled.statements.findIndex(
            st => st.kind === "element" && st.name === "C" && st.type === "bezierCurve")),
          order: compiled.moduleMaterialization?.executionStatements.map(entry => [entry.runtimeElementId, entry.sourceStatementId]),
          ts: rows(ts), rust: rows(nativeEvaluation)
        };
      };
      try {
        const baseline = await project(await capture());
        mocks.showQuickPick.mockImplementation(async (rows: readonly { label: string }[]) => {
          expect(rows).toHaveLength(1);
          expect(rows[0]!.label.split(" › ").at(-1)).toBe("Closed");
          return rows[0]!;
        });
        await command();
        expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
        expect(mocks.showWarningMessage).not.toHaveBeenCalled();
        expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {undoStopBefore:true, undoStopAfter:true});
        let applied = doc.getText();
        const changes = editor.editBuilder.replace.mock.calls.map(([range, replacement]) =>
          [doc.offsetAt(range.start), doc.offsetAt(range.end), replacement] as const);
        expect(changes.length).toBeGreaterThan(0);
        for (const [start, end, replacement] of changes.sort((a,b)=>b[0]-a[0]))
          applied = applied.slice(0,start) + replacement + applied.slice(end);
        expect(applied).toBe(source
          .replace("  }\n"+curve, "  "+curve+"\n  }")
          .replace("intersection(line1: C,", "intersection(line1: Closed::C,")
          .replace("extract E(source: C,", "extract E(source: Closed::C,"));
        expect(await readFile(libPath, "utf8")).toBe(savedLibrary);
        // Deliver the transaction as a document change, then drive the same
        // exact authored bytes through Host history events in both directions.
        for (const [bytes, reason] of [[applied, undefined], [source, 1], [applied, 2]] as const) {
          doc.setSourceText(bytes);
          doc.version += 1;
          doc.isDirty = true;
          emitDocumentChange(doc, reason);
          expect(await project(await capture())).toEqual(baseline);
        }
      } finally {
        rust.dispose();
      }
    });
  });
  it("admits an exact same-Module move when the whole Source is local", async () => {
    const local = source.replace('import "./lib.nui" as lib\n', "").replace("  instance Neighbor = lib::Other()\n", "");
    await inRegisteredHost(async ({editor, command}) => {
      mocks.showQuickPick.mockImplementation(async (rows: readonly { label: string }[]) => rows[0]);
      await command();
      expect(mocks.showWarningMessage).not.toHaveBeenCalled();
      expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    }, local, false);
  });

  it("moves the same authored drawable back to its Module body, not the file root", async () => {
    const grouped = source.replace("  }\n" + curve, "  " + curve + "\n  }")
      .replace("intersection(line1: C,", "intersection(line1: Closed::C,")
      .replace("extract E(source: C,", "extract E(source: Closed::C,");
    await inRegisteredHost(async ({doc, editor, command}) => {
      mocks.showQuickPick.mockImplementation(async (rows: readonly { label: string }[]) => {
        expect(rows.map(row => row.label)).toEqual(["Module body (outside namespaces)"]);
        return rows[0];
      });
      await command();
      expect(mocks.showWarningMessage).not.toHaveBeenCalled();
      expect(editor.edit).toHaveBeenCalledTimes(1);
      let applied = grouped;
      const updates = editor.editBuilder.replace.mock.calls.map(([range, text]) =>
        [doc.offsetAt(range.start), doc.offsetAt(range.end), text] as const).sort((a, b) => b[0] - a[0]);
      for (const [start, end, text] of updates) applied = applied.slice(0, start) + text + applied.slice(end);
      // A surviving qualified reference is respelled only as needed. The
      // atomic inverse reconstitutes the original authored Source.
      expect(applied).toBe(source);
    }, grouped);
  });

  it("protected saved graph detects changed bytes without a root edit or watcher notification", async () => {
    await inRegisteredHost(async ({doc, libPath, host}) => {
      const native = doc as unknown as vscode.TextDocument;
      const state = host.diagnosticsStateFor(native);
      if (state.status !== "current" || state.owner !== "multi-document")
        throw new Error("Expected current graph ownership");
      const version = doc.version;
      await writeFile(libPath, savedLibrary.replace("x: 1", "x: 7"));
      expect(await host.isSavedGraphSnapshotCurrent(native, state.snapshot)).toBe(false);
      expect(doc.version).toBe(version);
      expect(doc.getText()).toBe(source);
    });
  });

  it("refuses when a saved dependency changes while the destination picker is open", async () => {
    await inRegisteredHost(async ({doc, editor, libPath, command}) => {
      mocks.showQuickPick.mockImplementation(async (rows: readonly { label: string }[]) => {
        await writeFile(libPath, savedLibrary.replace("x: 1", "x: 7"));
        return rows.find(row => row.label.split(" › ").at(-1) === "Closed");
      });
      await command();
      expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
      expect(editor.edit).not.toHaveBeenCalled();
      expect(doc.getText()).toBe(source);
      expect(mocks.showWarningMessage).toHaveBeenCalledTimes(1);
    });
  });

  it.each([["B", true], ["A", false]] as const)(
    "preserves the authored Style winner, not just the current equal width (%s)",
    async (innerStyle, allowed) => {
      const styledCurve = curve.replace("curve C =", "curve C[A] =");
      const text = source.replace("  namespace Closed {", [
        "  style A {", "    width: 2px,", "  }",
        "  namespace Outer {", "  namespace Closed {",
        `    style ${innerStyle} {`, "      width: 2px,", "    }"
      ].join("\n")).replace("point Marker =", `point Marker[${innerStyle}] =`)
        .replace(curve, styledCurve + "\n  }")
        .replace("intersection(line1: C,", "intersection(line1: Outer::C,")
        .replace("extract E(source: C,", "extract E(source: Outer::C,");
      await inRegisteredHost(async ({doc, editor, command}) => {
        mocks.showQuickPick.mockImplementation(async (rows: readonly { label: string }[]) =>
          rows.find(row => row.label === "Outer › Closed"));
        await command();
        expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
        if (allowed) {
          expect(mocks.showWarningMessage).not.toHaveBeenCalled();
          expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
        } else {
          expect(mocks.showWarningMessage).toHaveBeenCalledExactlyOnceWith(
            "nuinuiCAD: The move could not preserve visibility, enabled state, or an explicit Style or Layer. Nothing was changed."
          );
          expect(editor.edit).not.toHaveBeenCalled();
          expect(doc.getText()).toBe(text);
        }
      }, text, true, {focus:styledCurve.trimStart(),name:"C",type:"bezierCurve",library:savedLibrary});
    }
  );

  it.each([
    ["same destination name", source.replace("    point Marker", "    point C = coordinate(x: 2, y: 25)\n    point Marker"),
      "The destination already has a declaration with this name."],
    ["different runtime order", source.replace("  }\n" + curve + "\n", "  }\n    point New = coordinate(x: 2, y: 25)\n" + curve + "\n"),
      "The move could not preserve the Module instances or their execution order."]
  ])("does not edit a saved graph with %s", async (_label, text, message) => {
    await inRegisteredHost(async ({doc, editor, command}) => {
      mocks.showQuickPick.mockImplementation(async (rows: readonly { label: string }[]) => rows[0]);
      await command();
      expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
      expect(editor.edit).not.toHaveBeenCalled();
      expect(doc.getText()).toBe(text);
      expect(mocks.showWarningMessage).toHaveBeenCalledWith(`nuinuiCAD: ${message} Nothing was changed.`);
    }, text);
  });

  // Model the native editor's edit publication before its promise resolves,
  // rather than leaving old bytes in place until the test's later replay.
  const applyRegisteredMoveAndFollow=(doc:TestDocument,editor:TestEditor,source:string)=>{
    let applied:string|undefined;
    editor.edit.mockImplementationOnce(async (apply:(builder:TestEditor["editBuilder"])=>void)=>{
      apply(editor.editBuilder);
      const edits=editor.editBuilder.replace.mock.calls.map(([range,text])=>[doc.offsetAt(range.start),doc.offsetAt(range.end),text] as const).sort((a,b)=>b[0]-a[0]);
      applied=edits.reduce((text,[from,to,replacement])=>text.slice(0,from)+replacement+text.slice(to),source);
      doc.setSourceText(applied);doc.version++;doc.isDirty=true;emitDocumentChange(doc);
      const at=doc.positionAt(0);
      editor.selection={start:at,end:at,anchor:at,active:at,isEmpty:true} as TestEditor["selection"];
      editor.selections=[editor.selection];
      mocks.selectionChangeListeners.forEach(listener=>listener({textEditor:editor,selections:editor.selections}));
      return true;
    });
    return (declaration:string,name:string)=>{
      expect(applied).toBeDefined();
      const expected=doc.positionAt(applied!.indexOf(declaration)+declaration.indexOf(name));
      expect(editor.selection.active).toEqual(expected);expect(editor.selection.anchor).toEqual(expected);
      expect(editor.revealRange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({start:expected,end:expected}));
      return applied!;
    };
  };

  it.each(["confirm", "cancel", "dependency drift", "tab departed", "caret departed", "formal outputs", "formal-only point changed", "same Canvas order", "Japanese confirm", "mixed layer conditions", "same named owners"] as const)(
    "#2761 registered sibling segment with an overlap-order change: %s", async action => {
      const moving = "    line Travel = segment(start: (2, 0), end: (8, 0))";
      const formal = action === "formal outputs" || action === "formal-only point changed";
      const sameOrder = action === "same Canvas order";
      const japanese = action === "Japanese confirm";
      const mixed = action === "mixed layer conditions";
      const sameNamed = action === "same named owners";
      const text = [
        "nui 1", 'import "./lib.nui" as lib',
        "module Pattern(X: number) {", ...(mixed ? ["  layer Guide", "  layer Ink", "  style Paint {", "    fill: #aabbcc,", "  }"] : []),
        "  namespace Destination {", "    point Mark = coordinate(x: X, y: 4)", "  }",
        "  namespace Between {", ...(sameOrder ? ["    point Guide = coordinate(x: X, y: 4)"] :
          [mixed ? "    line Rail in Guide = segment(start: (0, 0), end: (12, 0))" : "    line Rail = segment(start: (0, 0), end: (12, 0))",
            "    extract Pieces(source: Rail, parts: [Whole: start..end])",
            ...(mixed ? ["    line InkLine in Ink = segment(start: (0, 0), end: (12, 0))",
              "    line Panel [Paint] = polyline(points: [(0,-1),(12,-1),(12,1),(0,1)], closed:true)"] : [])]), "  }",
        ...(sameNamed ? ["  namespace BetweenOther {", "    line Rail = segment(start: (0, 0), end: (12, 0))", "  }"] : []),
        "  namespace Origin {", moving, "  }",
        "  point Read = offset(from: Origin::Travel#end, dx: X, dy: 1)", "}",
        ...(formal ? ["namespace G1 {", "  instance One = Pattern(X: 1)", "}", "namespace G2 {",
          "  instance Two = Pattern(X: 3)", "}", "group G1Set=G1::*", "group G2Set=G2::*"] : []),
        "example {", ...(formal ? [] : ["  instance One = Pattern(X: 1)", "  instance Two = Pattern(X: 3)"]),
        "  instance Control = lib::Other()", "}",
        ...(formal ? ["layout Sheet {", "  place G1Set(at: (20,20))", "  place G2Set(at: (40,20))", "}",
          "svg SOut(layout:Sheet,layers:[default],margin:1)",
          "print POut(layout:Sheet,layers:[default],paper:a4,orientation:portrait,overlap:0)"] : []), ""
      ].join("\n");
      await inRegisteredHost(async ({doc, editor, libPath, command}) => {
        const rust = createRustStdioParityClient(process.cwd(), {
          prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
        });
        const previous = mocks.evaluateRust;
        if(japanese) mocks.displayLanguage = "ja";
        let forcedFormalChange = false;
        mocks.evaluateRust = async input => {
          const result = await rust.evaluateInput(input);
          // The formal projection excludes Example's Control. The moved
          // occurrence is in Destination only in the prospective evaluation.
          const travel = input.elements.findIndex(element=>element.name==="Travel");
          const rail=input.elements.findIndex(element=>element.name==="Rail");
          if (action === "formal-only point changed" && travel>=0&&rail>=0&&travel<rail &&
              !input.elements.some(element => element.name === "Control")) {
            const mark = result.computedGeometry.find(element => element.kind === "point" && element.name === "Mark");
            if (!mark || mark.kind !== "point") throw Error("Formal projection omitted unpainted Mark");
            forcedFormalChange = true;
            return {
              ...result,
              computedGeometry: result.computedGeometry.map(value => value === mark ? { ...mark, x: mark.x + 1 } : value)
            };
          }
          return result;
        };
        try {
          mocks.showQuickPick.mockImplementation(async (items: readonly { label: string }[]) =>
            items.find(item => item.label === "Destination"));
          mocks.showWarningMessage.mockImplementation(async (...args: unknown[]) => {
            if (action === "dependency drift") await writeFile(libPath, savedLibrary + "// changed\n");
            if (action === "tab departed") {
              mocks.activeTabColumn = 2;
              for (const listener of [...mocks.tabGroupListeners]) listener();
              mocks.activeTabColumn = 1;
              for (const listener of [...mocks.tabGroupListeners]) listener();
            }
            if (action === "caret departed") {
              const original = editor.selection;
              const active = doc.positionAt(doc.offsetAt(original.active) + 1);
              const changed = { start: active, end: active, anchor: active, active, isEmpty: true } as TestEditor["selection"];
              for (const listener of [...mocks.selectionChangeListeners]) listener({ textEditor: editor, selections: [changed] });
              for (const listener of [...mocks.selectionChangeListeners]) listener({ textEditor: editor, selections: [original] });
            }
            return action === "cancel" ? undefined : args[2];
          });
          const follow=["confirm","formal outputs","same Canvas order","Japanese confirm","mixed layer conditions","same named owners"].includes(action)?applyRegisteredMoveAndFollow(doc,editor,text):undefined;
          await command();
          if (action === "formal-only point changed") {
            expect(forcedFormalChange).toBe(true);
            expect(mocks.showWarningMessage).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/SVG or print result could not be verified/));
            expect(editor.edit).not.toHaveBeenCalled();
            expect(doc.getText()).toBe(text);
            return;
          }
          if (sameOrder) expect(mocks.showWarningMessage).not.toHaveBeenCalled();
          else {
            const [message, options, choice] = mocks.showWarningMessage.mock.calls[0]!;
            const detail = (options as {detail:string;modal:boolean}).detail;
            expect(options).toMatchObject({modal:true});
            expect(choice).toBe(japanese ? "順序の変更を確認して移動" : "Move with these order changes");
            if (japanese) {
              expect(message).toBe("確認した図形の形状・位置・寸法は変わりません。重なった部分の見た目や、クリック時に選ばれる図形が変わることがあります。");
              expect(detail).toContain("Travel が Rail・Pieces.Whole より奥");
              expect(detail.startsWith("影響する実体：One、Two")).toBe(true);
              expect((detail.match(/レイヤー：default/g) ?? [])).toHaveLength(1);
              expect(detail).toContain("縮尺・クリック位置");
              expect(detail).toContain("他ファイルからの実体は未確認");
            } else if(mixed) {
              expect(message).toContain("The checked figures keep their shapes, positions and dimensions.");
              expect(message).toContain("a click may select a different figure");
              expect(detail).toContain("InkLine");
              expect(detail).toMatch(/Rail/);
              expect(detail).toMatch(/Layers:.*Guide/);
              expect(detail).toMatch(/Layers:.*Ink/);
              expect(detail).toContain("Panel");
              expect(detail).toContain("also depends on fill display");
              expect(detail).toContain("Instances: One");
              expect(detail).toContain("Instances: Two");
            } else if(sameNamed) {
              expect(detail).toContain("Between › Rail");
              expect(detail).toContain("BetweenOther › Rail");
              expect(detail.startsWith("Affected instances: One, Two")).toBe(true);
            } else {
              expect(message).toBe(formal ? "The checked figures keep their shapes, positions and dimensions. Overlapping areas in Canvas or formal outputs may look different, or a Canvas click may select a different figure." : "The checked figures keep their shapes, positions and dimensions. Overlapping areas may look different, or a click may select a different figure.");
              expect(detail).toContain("Travel behind Rail and Pieces.Whole");
              expect(detail).toMatch(/Affected instances:.*One.*Two/);
              expect((detail.match(/Layers: default/g) ?? [])).toHaveLength(1);
              expect(detail).toContain("zoom and click position");
              expect(detail).toContain("Other importing files not checked");
            }
            if (formal) {
              expect(detail).toMatch(/SVG SOut \/ G1Set \(1\)\nTravel behind Rail and Pieces\.Whole/);
              expect(detail).toMatch(/Print POut \/ G2Set \(2\)\nTravel behind Rail and Pieces\.Whole/);
              expect((detail.match(/Formal outputs \(if overlapping\)/g)??[])).toHaveLength(1);
            }
            if (action !== "confirm" && !formal && !japanese && !mixed && !sameNamed) {
              expect(editor.edit).not.toHaveBeenCalled();
              expect(doc.getText()).toBe(text);
              return;
            }
          }
          expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
          const actual=follow!(moving.trimStart(),"Travel");
          expect(actual.indexOf(moving)).toBeLessThan(actual.indexOf("  namespace Between {"));
          expect(actual).toContain("from: Destination::Travel#end");
        } finally {
          mocks.evaluateRust = previous;
          await rust.dispose();
        }
      }, text, true, { focus: moving.trimStart(), name: "Travel", type: "line", library: savedLibrary });
    }
  );

  it.each(["single","namespace"] as const)("#2946 registered mixed reader move, native output and Undo/Redo: %s",async move=>{
    const drawing="point Result = coordinate(x: if(Flag){(-Values[Index]+P#input#x)}else{match Optional { none => P#x some Bound => Bound+P#y }}, y: Values[Index])";
    const head=["nui 1",'import "./lib.nui" as lib',"module Pattern(X:number) {",
      "  const Flag:boolean=X==1","  const Optional:number?=X","  const Values:number[]=[3,5,7]","  const Index:number=1",
      "  point P=coordinate(x:2,y:3)","  instance Seed=lib::Other()","  namespace Dest {"];
    const tail=["  point Reader=offset(from: Origin::Result,dx:10,dy:0)","  line Edge=segment(start:Reader,end:(20,0))",
      "}","namespace Placed {","  instance One=Pattern(X:1)","  instance Two=Pattern(X:3)","}",
      "group PlacedSet=Placed::*","layout Sheet {","  place PlacedSet(at:(0,0))","}",
      "svg Vector(layout:Sheet,layers:[default],margin:1)","print Paper(layout:Sheet,layers:[default],paper:a4,orientation:portrait,overlap:0)","example {","  point Preview=coordinate(x:100,y:100)","}",""];
    const raw=[...head,"  }","  namespace Origin {","    "+drawing,"  }",...tail].join("\n");
    const expected=move==="single"?[...head,"    "+drawing,"  }","  namespace Origin {","  }",...tail.map(line=>line.replace("Origin::Result","Dest::Result"))].join("\n"):
      [...head,"    namespace Origin {","      "+drawing,"    }","  }",...tail.map(line=>line.replace("Origin::Result","Dest::Origin::Result"))].join("\n");
    await inRegisteredHost(async({doc,editor,host,command,libPath})=>{
      const native=doc as unknown as vscode.TextDocument;
      const capture=async(raw:string)=>{
        const revision=doc.version;
        await new Promise<void>((resolve,reject)=>{
          const examine=()=>{
            if(doc.version!==revision||doc.getText()!==raw){subscription.dispose();reject(Error("Source changed before graph publication"));return;}
            const state=host.diagnosticsStateFor(native);
            if(state.documentVersion!==revision)return;
            if(state.status==="unavailable"){subscription.dispose();reject(Error("Current diagnostics unavailable"));return;}
            if(state.status==="current"){subscription.dispose();resolve();}
          };
          const subscription=host.onDiagnosticsChanged(uri=>{if(uri===native.uri.toString())examine();});
          examine();
        });
        const state=host.diagnosticsStateFor(native);
        const compiled=(await host.languageSemanticSnapshotFor(native))?.compiled;
        if(state.status!=="current"||state.owner!=="multi-document"||!compiled||!isLastGoodDslDocument(compiled)||
          state.snapshot.compiled!==compiled||compiled.spans.sourceMap.source!==raw||!state.snapshot.formalOutput?.compiled||
          !isLastGoodDslDocument(state.snapshot.formalOutput.compiled))throw Error("No current authoring/formal graph");
        return {compiled,formal:state.snapshot.formalOutput.compiled};
      };
      const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
      const {buildOutputPlan}=await import("../../src/output/outputCore");
      const {canvasAuthoredPaintOrder}=await import("../../src/components/canvasDrawOrder");
      const evaluate=async({compiled,formal}:Awaited<ReturnType<typeof capture>>)=>{
        const run=async(document:typeof compiled)=>{
          const options=buildEvaluationOptions({compiledDocument:document,evaluationLimitIndex:document.document.evaluationLimitIndex});
          const prepared=prepareRustEvaluation(document.document.elements,options);expect(prepared.rustEligible).toBe(true);
          const result=await evaluatePreparedRust(prepared,rust.evaluateInput);
          expect(result.errors).toEqual([]);expect(result.geometryValueErrors??[]).toEqual([]);
          return result;
        };
        const a=await run(compiled),b=await run(formal);
        const rows=[...a.computedGeometry.values()].filter(row=>row.name==="Result");
        expect(rows.map(row=>row.kind==="point"?[row.x,row.y]:null)).toEqual([[-3,5],[6,5]]);
        const outputs=[...formal.document.svgOutputs,...formal.document.printOutputs].map(output=>buildOutputPlan({compiledDocument:formal,output,evaluation:b}));
        expect(outputs).toHaveLength(2);expect(outputs.every(plan=>plan.placements.some(p=>p.drawables.length>0))).toBe(true);
        return {geometry:a.computedGeometry,base:a.instanceBaseGeometry,paint:canvasAuthoredPaintOrder(compiled.document.elements,a),outputs,
          identities:compiled.document.elements.map(row=>[row.id,row.type])};
      };
      try{
        const original=await evaluate(await capture(raw));
        mocks.showQuickPick.mockImplementation(async(rows:readonly {label:string}[])=>rows.find(row=>row.label==="Dest"));
        await command();
        expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
        expect(mocks.showWarningMessage).not.toHaveBeenCalled();
        const changes=editor.editBuilder.replace.mock.calls.map(([range,replacement])=>
          [doc.offsetAt(range.start),doc.offsetAt(range.end),replacement] as const).sort((a,b)=>b[0]-a[0]);
        const actual=changes.reduce((text,[from,to,replacement])=>text.slice(0,from)+replacement+text.slice(to),raw);
        expect(actual).toBe(expected);expect(await readFile(libPath,"utf8")).toBe(savedLibrary);
        for(const [bytes,reason] of [[actual,undefined],[raw,1],[actual,2]] as const){
          doc.setSourceText(bytes);doc.version++;doc.isDirty=true;emitDocumentChange(doc,reason);
          expect(await evaluate(await capture(bytes))).toEqual(original);
        }
      }finally{await rust.dispose();}
    },raw,true,{focus:move==="single"?drawing:"namespace Origin",name:move==="single"?"Result":"Origin",type:move==="single"?"freePoint":"namespace",library:savedLibrary});
  },60000);

  it.each(["clean","unrelated","unrelated-const","affected","affected-const","unknown","changed","duplicate","formal"] as const)(
    "#2946 preserves unchanged unrelated native diagnostics while confirming segment move: %s",async mode=>{
    const moving="    line Travel = segment(start: (2, 0), end: (8, 0))";
    const broken=mode!=="clean"&&mode!=="duplicate",formal=mode==="formal",immutable=mode.endsWith("-const"),affected=mode.startsWith("affected");
    const text=["nui 1",'import "./lib.nui" as lib',"module Pattern(X: number) {",
      "  namespace Destination {","    point Mark = coordinate(x: X, y: 4)","  }",
      "  namespace Between {","    line Rail = segment(start: (0, 0), end: (12, 0))","    extract Pieces(source: Rail, parts: [Whole: start..end])","  }",
      "  namespace Origin {",moving,"  }","  point Read = offset(from: Origin::Travel#end, dx: X, dy: 1)",
      ...(broken?["  namespace Independent {","    line L1 = segment(start: (0, 20), end: (10, 20))","    line L2 = segment(start: (0, 30), end: (10, 30))",
        `    ${immutable?"const Broken: point":"point Broken"} = intersection(line1: ${affected?"Origin::Travel":"L1"}, line2: L2, extensions: false)`,"  }"]:[]),
      "}", ...(formal?["namespace G1 {","  instance One=Pattern(X:1)","}","namespace G2 {","  instance Two=Pattern(X:3)","}","group G1Set=G1::*","group G2Set=G2::*"]:[]),
      "example {",...(formal?[]:["  instance One = Pattern(X: 1)","  instance Two = Pattern(X: 3)"]),"  instance Control = lib::Other()","}",
      ...(formal?["layout Sheet {","  place G1Set(at:(20,20))","  place G2Set(at:(40,20))","}","svg SOut(layout:Sheet,layers:[default],margin:1)"]:[]),""].join("\n");
    await inRegisteredHost(async({doc,editor,command})=>{
      const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
      const previous=mocks.evaluateRust,observed:string[][]=[],published:unknown[]=[],authoringRows:number[]=[];
      mocks.evaluateRust=async input=>{
        authoringRows.push(input.moduleMaterialization?.extractFailureIsolation?.elementIds.length??0);
        const result=await rust.evaluateInput(input);
        observed.push([...result.errors.map(error=>error.elementId),...(result.geometryValueErrors??[]).map(error=>error.occurrence.sourceStatementId)]);
        if(mode==="unknown")for(const error of result.errors){error.elementId="unissued-owner";error.missingDependencyId="unissued-owner";}
        if(mode==="changed"&&observed.length===2)for(const error of result.errors)error.message+=" changed";
        if(mode==="duplicate")result.computedGeometry.push(result.computedGeometry[0]!);
        published.push({errors:result.errors,geometry:[...result.computedGeometry].sort((a,b)=>a.elementId.localeCompare(b.elementId)),values:result.computedGeometryValues});
        return result;
      };
      try{
        mocks.showQuickPick.mockImplementation(async(items:readonly {label:string}[])=>items.find(item=>item.label==="Destination"));
        mocks.showWarningMessage.mockImplementation(async (...args:unknown[])=>args[2]);
        await command();
        expect(observed.length).toBeGreaterThan(0);
        if(broken)expect(observed.some(errors=>errors.length>0)).toBe(true);
        if(mode==="clean"||mode.startsWith("unrelated")){
          expect(observed).toHaveLength(2);expect(published[0]).toEqual(published[1]);
          expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
          const edits=editor.editBuilder.replace.mock.calls.map(([range,replacement])=>
            [doc.offsetAt(range.start),doc.offsetAt(range.end),replacement] as const).sort((a,b)=>b[0]-a[0]);
          const actual=edits.reduce((source,[from,to,replacement])=>source.slice(0,from)+replacement+source.slice(to),text);
          expect(actual.indexOf(moving)).toBeLessThan(actual.indexOf("  namespace Between {"));
          expect(actual).toContain("from: Destination::Travel#end");
          if(broken)expect(actual).toContain(`${immutable?"const Broken: point":"point Broken"} = intersection(line1: L1, line2: L2, extensions: false)`);
          expect(mocks.showWarningMessage.mock.calls[0]?.[1]).toMatchObject({modal:true});
        }else{
          expect(editor.edit).not.toHaveBeenCalled();
          expect(mocks.showWarningMessage.mock.calls[0]?.[0]).toMatch(formal?/SVG or print result could not be verified/:/calculation, transformation stage, or presentation/);
          if(formal){
            expect(observed).toHaveLength(4);
            expect(authoringRows[0]).toBeGreaterThan(authoringRows[2]!);
            expect(authoringRows[1]).toBeGreaterThan(authoringRows[3]!);
          }
        }
        expect(doc.getText()).toBe(text);
      }finally{mocks.evaluateRust=previous;await rust.dispose();}
    },text,true,{focus:moving.trimStart(),name:"Travel",type:"line",library:savedLibrary});
  },60000);

  it.each(["point","line","path","cancel","dependency drift","formal line","formal path"] as const)("#3230 registered nonadjacent authored from with checked order: %s",async scenario=>{
    const formal=scenario==="formal line"||scenario==="formal path";
    const kind=scenario==="line"||scenario==="formal line"?"line":scenario==="path"||scenario==="formal path"?"path":"point";
    const anchor=`    ${kind} Anchor${formal?"":" in placed"} = from(source:FaceRef.Seed)`;
    const independent=kind==="point"?"    point Intervening=coordinate(x:7,y:9)":"    line Intervening=segment(start:(7,9),end:(13,9))";
    const source=["nui 1",'import "./lib.nui" as lib',"module Ear(S:lib::Config){","  layer placed","  instance FaceRef=lib::Face()","  namespace Outer {",anchor,independent,"    namespace Destination {","      point Mark=coordinate(x:7,y:9)","    }","  }",`  point Use=offset(from:Outer::Anchor${kind==="point"?"":"#start"},dx:S.x,dy:3)`,"  export { Published:Use }","}",...(formal?["namespace G1 {","  instance One=Ear(S:lib::Config(x:1))","}","namespace G2 {","  instance Two=Ear(S:lib::Config(x:5))","}","group G1Set=G1::*","group G2Set=G2::*","layout Sheet {","  place G1Set(at:(20,20))","  place G2Set(at:(40,20))","}","svg SOut(layout:Sheet,layers:[default],margin:1)","print POut(layout:Sheet,layers:[default],paper:a4,orientation:portrait,overlap:0)"]:["example {","  instance One=Ear(S:lib::Config(x:1))","  instance Two=Ear(S:lib::Config(x:5))","  point ReportOne=from(source:One.Published)","  point ReportTwo=from(source:Two.Published)","}"]),""].join("\n");
    const library=["nui 1","export record Config(x:number)","export module Face(){",kind==="point"?"point Seed=coordinate(x:7,y:9)":kind==="line"?"line Seed=segment(start:(7,9),end:(13,9))":"const Seed:path=polyline(points:[(7,9),(13,9),(13,12)],closed:false)","export { Seed }","}"].join("\n");
    await inRegisteredHost(async({doc,editor,host,command,libPath})=>{
      const native=doc as unknown as vscode.TextDocument;
      const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
      let commandEvaluations=0, destinationChosen=false;
      const previous=mocks.evaluateRust;
      mocks.evaluateRust=async input=>{
        const result=await rust.evaluateInput(input);
        if(destinationChosen && ++commandEvaluations===2 && scenario==="dependency drift")
          await writeFile(libPath,library+"// changed during native verification\n");
        return result;
      };
      const read=async(text:string)=>vi.waitFor(async()=>{const c=(await host.languageSemanticSnapshotFor(native))?.compiled;if(!c||!isLastGoodDslDocument(c)||c.spans.sourceMap.source!==text)throw Error("stale graph");return c;});
      try{
        const original=await read(source);
        const runtime=async(c:typeof original)=>{
          const result=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex})));
          expect(result.errors).toEqual([]);return {geometry:result.computedGeometry,values:result.computedGeometryValues};
        };
        const before=await runtime(original);
        mocks.showQuickPick.mockImplementation(async(items:readonly {label:string}[])=>{
          if(scenario==="cancel")return undefined;
          destinationChosen=true;
          return items.find(row=>row.label.endsWith("Destination"));
        });
        const follow=scenario!=="cancel"&&scenario!=="dependency drift"?applyRegisteredMoveAndFollow(doc,editor,source):undefined;
        await command();
        expect(mocks.showQuickPick).toHaveBeenCalledOnce();
        expect(mocks.showWarningMessage.mock.calls.find(call=>call[2]==="Move with these order changes")).toBeUndefined();
        if(scenario==="cancel"||scenario==="dependency drift"){
          expect(editor.edit).not.toHaveBeenCalled();expect(doc.getText()).toBe(source);
          if(scenario==="dependency drift")expect(commandEvaluations).toBeGreaterThanOrEqual(2);
          return;
        }
        expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
        const changed=follow!(anchor.trimStart(),"Anchor");
        expect(changed).toContain("      "+anchor.trimStart());expect(changed.indexOf("namespace Destination")).toBeLessThan(changed.indexOf(anchor.trimStart()));
        expect(changed).toContain("from:Outer::Destination::Anchor");
        const publish=async(text:string,reason?:number)=>{doc.setSourceText(text);doc.version++;doc.isDirty=true;emitDocumentChange(doc,reason);return read(text);};
        expect(await runtime(await publish(changed))).toEqual(before);
        expect(await runtime(await publish(source,1))).toEqual(before);
        expect(await runtime(await publish(changed,2))).toEqual(before);
        expect(await readFile(libPath,"utf8")).toBe(library);
      }finally{mocks.evaluateRust=previous;await rust.dispose();}
    },source,true,{focus:anchor.trimStart(),name:"Anchor",type:kind==="point"?"materializedPoint":kind==="line"?"materializedLine":"materializedPath",library});
  },60000);
  it.each(["example","formal","backward","two moves","reverse provider","dependency drift"] as const)("#3230 registered exact stage-changing from(point): %s",async scenario=>{
    const formal=scenario==="formal",backward=scenario==="backward";
    const denied=scenario==="two moves"||scenario==="reverse provider";
    const anchor="    point Anchor = from(source:Rail#start)";
    const providerMove=scenario==="reverse provider"?"    reverse Rail()":"    move Rail(from:(0,0),to:(5,0))";
    const source=["nui 1",'import "./lib.nui" as lib',"module Ear(S:lib::Config){","  namespace Outer {","    line Rail=segment(start:(7,9),end:(13,9))",
      ...(backward?["    namespace Destination {","      point Mark=coordinate(x:7,y:9)","    }",providerMove,"    namespace Start {","  "+anchor,"    }"]:
        [anchor,providerMove,...(scenario==="two moves"?["    move Rail(from:(0,0),to:(2,0))"]:[]),"    namespace Destination {","      point Mark=coordinate(x:7,y:9)","    }"]),
      "  }",`  point Use=offset(from:Outer::${backward?"Start::":""}Anchor,dx:S.x,dy:3)`,
      "  line Tail=segment(start:Use,end:(25,20))","  export { Published:Use }","}",
      ...(formal?["namespace G1 {","  instance One=Ear(S:lib::Config(x:1))","}","namespace G2 {","  instance Two=Ear(S:lib::Config(x:5))","}",
        "group G1Set=G1::*","group G2Set=G2::*","layout Sheet {","  place G1Set(at:(20,20))","  place G2Set(at:(40,20))","}",
        "svg SOut(layout:Sheet,layers:[default],margin:1)","print POut(layout:Sheet,layers:[default],paper:a4,orientation:portrait,overlap:0)","example {","  point Preview=coordinate(x:100,y:100)","}"]:
        ["example {","  instance One=Ear(S:lib::Config(x:1))","  instance Two=Ear(S:lib::Config(x:5))","}"]),""] .join("\n");
    const library="nui 1\nexport record Config(x:number)\n";
    await inRegisteredHost(async({doc,editor,command,host,libPath})=>{
      const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
      let selected=false, evaluations=0;
      const previous=mocks.evaluateRust;mocks.evaluateRust=async input=>{
        const result=await rust.evaluateInput(input);
        if(selected && ++evaluations===2 && scenario==="dependency drift")await writeFile(libPath,library+"// saved change\n");
        return result;
      };
      try{
        const native=doc as unknown as vscode.TextDocument;
        const read=async(text:string)=>vi.waitFor(async()=>{const c=(await host.languageSemanticSnapshotFor(native))?.compiled;if(!c||!isLastGoodDslDocument(c)||c.spans.sourceMap.source!==text)throw Error("stale graph");return c;});
        const evaluate=async(c:Awaited<ReturnType<typeof read>>)=>{
          const result=evaluationPayloadToResult(await rust.evaluate(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex})));
          expect(result.errors).toEqual([]);
          return result;
        };
        const before=await evaluate(await read(source));
        const points=(result:typeof before,name:string)=>[...result.computedGeometry.values()].flatMap(g=>g.kind==="point"&&g.name.endsWith(name)?[g.x]:[]).sort((a,b)=>a-b);
        expect(points(before,"Anchor")).toEqual(backward?[12,12]:[7,7]);
        expect(points(before,"Use")).toEqual(backward?[13,17]:[8,12]);
        const outputPlans=async()=>{
          if(!formal)return [];
          const c=await vi.waitFor(()=>{
            const state=host.diagnosticsStateFor(native);
            if(state.status!=="current"||state.owner!=="multi-document"||!state.snapshot.formalOutput?.compiled||
                !isLastGoodDslDocument(state.snapshot.formalOutput.compiled))throw Error("Missing formal graph");
            return state.snapshot.formalOutput.compiled;
          },{timeout:10000});
          const result=await evaluate(c);
          const {buildOutputPlan}=await import("../../src/output/outputCore");
          return [...c.document.svgOutputs,...c.document.printOutputs].map(output=>buildOutputPlan({compiledDocument:c,output,evaluation:result}));
        };
        const beforeOutputs=await outputPlans();
        mocks.showQuickPick.mockImplementation(async(items:readonly {label:string}[])=>{selected=true;return items.find(row=>row.label.endsWith("Destination"));});
        await command();
        expect(mocks.showQuickPick.mock.calls[0]?.[0]).toEqual(expect.arrayContaining([expect.objectContaining({label:"Outer › Destination"})]));
        if(denied||scenario==="dependency drift"){
          expect(editor.edit).not.toHaveBeenCalled();
          expect(doc.getText()).toBe(source);
          if(denied)expect(mocks.showWarningMessage.mock.calls.some(call=>String(call[0]).includes("Nothing was changed"))).toBe(true);
          else expect(evaluations).toBeGreaterThanOrEqual(2);
          return;
        }
        expect(mocks.showWarningMessage.mock.calls).toEqual([]);
        expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
        const edits=editor.editBuilder.replace.mock.calls.map(([range,replacement])=>[doc.offsetAt(range.start),doc.offsetAt(range.end),replacement] as const).sort((a,b)=>b[0]-a[0]);
        const changed=edits.reduce((text,[from,to,replacement])=>text.slice(0,from)+replacement+text.slice(to),source);
        expect(changed).toContain("      "+anchor.trimStart());expect(changed).toContain("from:Outer::Destination::Anchor");
        const publish=async(text:string,reason?:number)=>{doc.setSourceText(text);doc.version++;doc.isDirty=true;emitDocumentChange(doc,reason);return evaluate(await read(text));};
        const after=await publish(changed);
        expect(points(after,"Anchor")).toEqual(backward?[7,7]:[12,12]);expect(points(after,"Use")).toEqual(backward?[8,12]:[13,17]);
        if(formal){
          const afterOutputs=await outputPlans();
          expect(afterOutputs.map(plan=>plan.kind)).toEqual(["svg","print"]);
          const exporter = new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
          try {
            for(let i=0;i<afterOutputs.length;i++){
              const a=beforeOutputs[i]!,b=afterOutputs[i]!;
              expect(b.drawables.map(row=>row.elementId)).toEqual(a.drawables.map(row=>row.elementId));
              expect(b.drawables.filter(row=>row.name.endsWith("Tail"))).not.toEqual(a.drawables.filter(row=>row.name.endsWith("Tail")));
              expect(b.rustPayload.drawables).toEqual(b.drawables);
              const ext=b.kind==="svg"?"svg":"pdf";
              const paths=[join(libPath,"..",`before.${ext}`),join(libPath,"..",`after.${ext}`)];
              expect(await exporter.exportOutput({path:paths[0]!,payload:a.rustPayload})).toEqual({exported:true});
              expect(await exporter.exportOutput({path:paths[1]!,payload:b.rustPayload})).toEqual({exported:true});
              const oldBytes=await readFile(paths[0]!),newBytes=await readFile(paths[1]!);
              expect(newBytes.equals(oldBytes)).toBe(false);
              if(ext==="svg"){
                const count=(bytes:Buffer)=>new DOMParser().parseFromString(bytes.toString(),"image/svg+xml").querySelectorAll("path").length;
                expect(count(newBytes)).toBe(count(oldBytes));
                expect(count(newBytes)).toBeGreaterThan(0);
              }else expect(newBytes.subarray(0,4).toString()).toBe("%PDF");
            }
          } finally { await exporter.dispose(); }
        }
        expect([...after.computedGeometry.keys()].sort()).toEqual([...before.computedGeometry.keys()].sort());
        expect((await publish(source,1)).computedGeometry).toEqual(before.computedGeometry);
        expect((await publish(changed,2)).computedGeometry).toEqual(after.computedGeometry);
        expect(await readFile(libPath,"utf8")).toBe(library);
      }finally{mocks.evaluateRust=previous;await rust.dispose();}
    },source,true,{focus:anchor.trimStart(),name:"Anchor",type:"materializedPoint",library});
  },60000);

  it("#2761 refuses crossing a geometry reader even when native coordinates stay equal", async () => {
    const moving = "    line Travel = segment(start: (2, 0), end: (8, 0))";
    const mark = "    point Mark = coordinate(x: X, y: 4)";
    const source = [
      "nui 1", 'import "./lib.nui" as lib', "module Pattern(X: number) {",
      "  namespace Origin {", moving, "  }",
      "  point Read = offset(from: Origin::Travel#end, dx: X, dy: 1)",
      "  namespace Destination {", mark, "  }", "}",
      "example {", "  instance One = Pattern(X: 1)", "  instance Two = Pattern(X: 3)",
      "  instance Control = lib::Other()", "}", ""
    ].join("\n");
    await inRegisteredHost(async ({doc, editor, command, host}) => {
      mocks.showQuickPick.mockImplementation(async (items: readonly { label: string }[]) =>
        items.find(item => item.label === "Destination"));
      await command();
      expect(mocks.showWarningMessage).toHaveBeenCalledExactlyOnceWith(
        expect.stringMatching(/Cannot move “Travel”.+A dependency or the order it reads and writes geometry/)
      );
      expect(editor.edit).not.toHaveBeenCalled();
      expect(doc.getText()).toBe(source);

      // An independent edit builds the forbidden candidate without calling
      // the registered command. Equal final coordinates do not satisfy the
      // compiler's order constraints for a stage/geometry consumer.
      const hypothetical = source.replace(moving + "\n", "").replace(mark, mark + "\n" + moving)
        .replace("Origin::Travel", "Destination::Travel");
      const native = doc as unknown as vscode.TextDocument;
      const rust = createRustStdioParityClient(process.cwd(), {
        prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
      });
      try {
        const read = (text: string) => vi.waitFor(async () => {
          const compiled = (await host.languageSemanticSnapshotFor(native))?.compiled;
          if (!compiled || !isLastGoodDslDocument(compiled) || compiled.spans.sourceMap.source !== text)
            throw Error("Missing current Module evaluation");
          return compiled;
        });
        const evaluate = async (compiled: Awaited<ReturnType<typeof read>>) => {
          const result = evaluationPayloadToResult(await rust.evaluate(compiled.document.elements, buildEvaluationOptions({
            compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
          })));
          expect(result.errors).toEqual([]);
          expect(result.geometryValueErrors).toEqual([]);
          return [...result.computedGeometry.values()].flatMap(geometry =>
            geometry.kind === "point" && geometry.name === "Read" ? [[geometry.x, geometry.y]]
              : geometry.kind === "line" && geometry.name === "Travel"
                ? [[geometry.start.x, geometry.start.y, geometry.end.x, geometry.end.y]] : []
          ).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
        };
        const before = await evaluate(await read(source));
        expect(before).toHaveLength(4);
        doc.setSourceText(hypothetical);
        doc.version++;
        doc.isDirty = true;
        emitDocumentChange(doc);
        expect(await evaluate(await read(hypothetical))).toEqual(before);
      } finally {
        await rust.dispose();
      }
    }, source, true, { focus: moving.trimStart(), name: "Travel", type: "line", library: savedLibrary });
  });

  it.each(["line-adjacent", "path-adjacent", "line-cross-stage", "path-cross-stage", "line-foreign", "path-foreign", "line-generated", "path-generated", "line-cross-order", "path-cross-order", "line-saved", "path-saved", "line-layer", "path-layer", "line-export", "path-export", "path-closed", "line-style", "path-style", "line-disabled", "path-disabled"] as const)(
    "#2638 registered adjacent authored from drawable: %s", async scenario => {
      const kind = scenario.startsWith("line") ? "line" : "path";
      const cross = scenario.endsWith("cross-stage");
      const crossOrder = scenario.endsWith("cross-order");
      const saved = scenario.endsWith("saved");
      const foreign = scenario.endsWith("foreign");
      const generated = scenario.endsWith("generated");
      const layerChange = scenario.endsWith("layer");
      const directExport = scenario.endsWith("export");
      const closed = scenario.endsWith("closed");
      const differentStyle = scenario.endsWith("style");
      const disabled = scenario.endsWith("disabled");
      const library = [
        "nui 1", "export record Config(x: number)", "export module Face() {",
        kind === "line" ? "  line Seed = segment(start:(7,9), end:(13,9))"
          : `  const Seed: path = polyline(points:[(7,9),(13,9),(13,12)],closed:${closed})`,
        "  namespace Foreign {", "    point Fixed = coordinate(x: 1, y: 2)", "  }",
        "  export { Seed }", "}", ""
      ].join("\n");
      const author = `    ${kind} DraftBase in Fabric = from(source: FaceRef.Seed)`;
      const destination = disabled ? ["    if (false) {", "      namespace Destination {", "        point Marker = coordinate(x: 17, y: 19)", "      }", "    }"] : ["    namespace Destination {", "      point Marker = coordinate(x: 17, y: 19)", "    }"];
      const source = [
        "nui 1", 'import "./lib.nui" as lib', "const Settings: lib::Config = lib::Config(x: 1)",
        "module Decoy() {", "  namespace Foreign {", "    point Fixed = coordinate(x: 1, y: 2)", "  }", "}",
        "module Pattern(S: lib::Config) {", "  layer Fabric", ...(layerChange ? ["  layer OtherLayer"] : []),
        ...(differentStyle ? ["  style Guide {", "    width: 3px,", "  }"] : []), "  instance FaceRef = lib::Face()", "  namespace Outer {",
        ...(layerChange?["    group DestSet=Destination::*","    apply DestSet(layer: OtherLayer)"]:differentStyle?["    group DestSet=Destination::*","    apply DestSet(style: Guide)"]:[]),
        ...((cross || crossOrder) ? [author, "    line Intervening = segment(start: (5, 6), end: (7, 8))",
          ...(cross ? ["    move DraftBase(from: (7,9), to: (9,9))"] : []), ...destination] : [...destination, author]),
        ...(generated ? ["    transformCopy Copy(startPoint:(0,0), endPoint:(0,10), parts:[Top: DraftBase])"] : []),
        "  }", "  point Use = offset(from: Outer::DraftBase#start, dx: S.x, dy: 3)",
        directExport ? "  export { Published: Use, Direct: Outer::DraftBase }" : "  export { Published: Use }", "}",
        "example {", "  instance Sample = Pattern(S: Settings)", "  instance Other = Pattern(S: lib::Config(x: 5))",
        "  point ReportOne = from(source: Sample.Published)", "  point ReportTwo = from(source: Other.Published)", "}", ""
      ].join("\n");
      const moved = source.replace(destination[2]+"\n"+author, "  "+author+"\n"+destination[2])
        .replaceAll("Outer::DraftBase", "Outer::Destination::DraftBase");
      await inRegisteredHost(async ({ doc, editor, host, libPath, command }) => {
        const native = doc as unknown as vscode.TextDocument;
        const capture = (text: string) => vi.waitFor(async () => {
          const compiled = (await host.languageSemanticSnapshotFor(native))?.compiled;
          if (!compiled || !isLastGoodDslDocument(compiled) || compiled.spans.sourceMap.source !== text) throw Error("No exact current graph");
          return compiled;
        });
        const original = await capture(source);
        if (generated) {
          const pos = doc.positionAt(source.indexOf("Top:"));
          editor.selection = { start:pos, end:pos, anchor:pos, active:pos, isEmpty:true } as TestEditor["selection"];
          editor.selections = [editor.selection];
          expect(original.statements.some(st => st.kind === "element" && st.name === "Top" && st.extractPart)).toBe(true);
        }
        const actionMove = expect.objectContaining({ command: expect.objectContaining({ command:"nuinuiCAD.moveElementToGroup" }) });
        const provider = mocks.codeActionRegistrations.find(reg => reg.providedCodeActionKinds.includes("refactor.move"))?.provider as vscode.CodeActionProvider;
        const compilerEntries = trackMock(vi.fn());
        setDslCompilerEntryObserverForTest(compilerEntries);
        const actions = await Promise.resolve().then(() => provider.provideCodeActions(native, undefined as never,
          { diagnostics: [], triggerKind: vscode.CodeActionTriggerKind.Invoke, only: "refactor.move" as unknown as vscode.CodeActionKind },
          { isCancellationRequested: false } as vscode.CancellationToken
        )).finally(() => setDslCompilerEntryObserverForTest());
        expect(compilerEntries).not.toHaveBeenCalled();
        if (directExport || closed) expect(actions).not.toContainEqual(actionMove);
        else if (!generated) expect(actions).toContainEqual(actionMove);
        mocks.showQuickPick.mockImplementation(async (rows: readonly { label: string }[]) => {
          expect(rows.some(row => row.label.endsWith("Foreign"))).toBe(false);
          if (foreign) {
            const id = original.sourceLexicalNamespace?.allDeclarations.find(d => d.kind === "namespace" && d.name === "Foreign")?.statementId;
            expect(id).toBeDefined();
            return { label: "Foreign", destination: { id, path: ["Foreign"] } };
          }
          if (saved) await writeFile(libPath, library + "// changed after choose was offered\n");
          const dest = rows.find(row => row.label.endsWith("Destination"));
          expect(rows.map(row => row.label)).toEqual(["Outer › Destination"]);
          expect(dest).toBeDefined();
          return dest;
        });
        const follow=!(cross || crossOrder || saved || foreign || generated || layerChange || directExport || closed || differentStyle || disabled)?applyRegisteredMoveAndFollow(doc,editor,source):undefined;
        await command();
        if (cross || crossOrder || saved || foreign || generated || layerChange || directExport || closed || differentStyle || disabled) {
          expect(mocks.showQuickPick).toHaveBeenCalledTimes(saved || foreign || crossOrder ? 1 : 0);
          expect(editor.edit).not.toHaveBeenCalled();
          expect(doc.getText()).toBe(source);
          if (saved || foreign) expect(mocks.showWarningMessage).toHaveBeenCalledWith(expect.stringMatching(/Source changed/));
          return;
        }
        expect(mocks.showWarningMessage).not.toHaveBeenCalled();
        expect(editor.edit).toHaveBeenCalledOnce();
        const changed=follow!(author.trimStart(),"DraftBase");
        expect(changed).toBe(moved);
        expect(await readFile(libPath, "utf8")).toBe(library);
        const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string });
        try {
          const evaluate = async (compiled: typeof original) => {
            const payload = await rust.evaluate(compiled.document.elements, buildEvaluationOptions({
              compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
            }));
            const result = evaluationPayloadToResult(payload);
            expect(result.errors).toEqual([]);
            const uses = payload.computedGeometry.flatMap(g => g.kind === "point" && g.name === "Use" ? [[g.x,g.y]] : []);
            expect(uses).toEqual([[8,12],[12,12]]);
            const execution = compiled.moduleMaterialization!;
            const exported = payload.computedGeometry.flatMap(g => g.kind === "point" && g.name?.startsWith("Report") ? [[g.x,g.y]] : []);
            expect(exported).toEqual([[8,12],[12,12]]);
            const declaration = compiled.statements.findIndex(st => st.name === "DraftBase");
            let layer = null;
            for (let at: number | undefined = declaration; at !== undefined; at = compiled.statements[at]?.enclosing?.statementIndex) {
              const membership = compiled.sourceLexicalNamespace?.layerMembershipsByStatementIndex.get(at);
              if (membership?.explicit) { layer = membership.layerIdentity; break; }
            }
            const ownerIdentities = compiled.sourceLexicalNamespace!.layerDeclarations.filter(d => d.name === "Fabric");
            expect(ownerIdentities).toHaveLength(1);
            expect(layer).toEqual(ownerIdentities[0]!.statementId);

            const edges = compiled.typedDependencyGraph?.edges.map(({from,to,kind,requiredness,activation}) => {
              const stable = (endpoint: typeof from) =>
                Object.fromEntries(Object.entries(endpoint).filter(([key]) => key !== "statementIndex"));
              return JSON.stringify([stable(from),stable(to),kind,requiredness,activation]);
            }).sort();
            return {
              geometry: payload.computedGeometry, runtimeBaseOrder: payload.instanceBaseGeometry,
              compiledBaseOrder: execution.instanceBaseGeometrySnapshots,
              order: execution.executionStatements.map(entry => [
                entry.sourceStatementId, entry.runtimeElementId, entry.type, entry.instancePath,
                execution.sourceExecutionPositionByRuntimeElementId.get(entry.runtimeElementId)
              ]),
              edges, active: [...result.effectiveEnabledElementIds ?? []], visible: [...result.effectiveVisibleElementIds ?? []],
              layer
            };
          };
          const before = await evaluate(original);
          for (const [bytes, reason] of [[changed, undefined], [source, 1], [changed, 2]] as const) {
            doc.setSourceText(bytes); doc.version++; doc.isDirty = true;
            emitDocumentChange(doc, reason);
            expect(await evaluate(await capture(bytes))).toEqual(before);
          }
        } finally { await rust.dispose(); }
      }, source, true, {focus: author, name:"DraftBase", type: kind === "line" ? "materializedLine" : "materializedPath", library });
    }
  );

  it.each(["safe", "nonadjacent", "foreign destination", "saved dependency changed"] as const)(
    "#2638 registered authored from point: %s", async scenario => {
      const nonadjacent = scenario === "nonadjacent";
      const point = "    point DraftBase = from(source: FaceRef.Tip)";
      const destination = ["    namespace Destination {", "      point Marker = coordinate(x: 17, y: 19)", "    }"];
      const source = [
        "nui 1", 'import "./lib.nui" as lib', "const Settings: lib::Config = lib::Config(x: 1)",
        "module Face() {", "  point Tip = coordinate(x: 7, y: 9)",
        "  namespace Foreign {", "    point Fixed = coordinate(x: 1, y: 2)", "  }",
        "  export { Tip }", "}",
        "module Pattern(S: lib::Config) {", "  instance FaceRef = Face()", "  namespace Outer {",
        ...(nonadjacent ? [point, "    line Intervening = segment(start: (5, 6), end: (7, 8))", ...destination]
          : [...destination, point]),
        "  }", "  point Use = offset(from: Outer::DraftBase, dx: S.x, dy: 3)", "}",
        "example {", "  instance Sample = Pattern(S: Settings)", "  instance Other = Pattern(S: lib::Config(x: 5))", "}", ""
      ].join("\n");
      const library = "nui 1\nexport record Config(x: number)\n";
      await inRegisteredHost(async ({ doc, editor, libPath, command, host }) => {
        const native = doc as unknown as vscode.TextDocument;
        const capture = async (text: string) => vi.waitFor(async () => {
          const compiled = (await host.languageSemanticSnapshotFor(native))?.compiled;
          if (!compiled || !isLastGoodDslDocument(compiled) || compiled.spans.sourceMap.source !== text) {
            throw new Error("Missing current saved Module snapshot");
          }
          return compiled;
        });
        const original = await capture(source);
        const provider = mocks.codeActionRegistrations.find(reg => reg.providedCodeActionKinds.includes("refactor.move"))?.provider as vscode.CodeActionProvider | undefined;
        expect(provider).toBeDefined();
        const list = () => provider!.provideCodeActions(
          native, undefined as never,
          { diagnostics: [], triggerKind: vscode.CodeActionTriggerKind.Invoke, only: "refactor.move" as unknown as vscode.CodeActionKind },
          { isCancellationRequested: false } as vscode.CancellationToken
        );
        const move = expect.objectContaining({ command: expect.objectContaining({ command: "nuinuiCAD.moveElementToGroup" }) });
        const compilerEntries = trackMock(vi.fn());
        setDslCompilerEntryObserverForTest(compilerEntries);
        try {
          expect(await list()).toContainEqual(move);
          if (scenario === "safe") {
            const caret = editor.selection;
            const start = doc.positionAt(doc.offsetAt(caret.active) - 1);
            const rangeSelection = { ...caret, anchor: start, start, isEmpty: false };
            editor.selection = rangeSelection;
            editor.selections = [editor.selection];
            expect(await list()).not.toContainEqual(move);
            await command();
            expect(mocks.showQuickPick).not.toHaveBeenCalled();
            editor.selection = caret;
            editor.selections = [caret, { ...caret, active: start, anchor: start, start, end: start }];
            expect(await list()).not.toContainEqual(move);
            await command();
            expect(mocks.showQuickPick).not.toHaveBeenCalled();
            expect(editor.edit).not.toHaveBeenCalled();
            editor.selections = [caret];
            mocks.showWarningMessage.mockClear();
            expect(await list()).toContainEqual(move);
          }
        } finally {
          setDslCompilerEntryObserverForTest();
        }
        expect(compilerEntries).not.toHaveBeenCalled();
        mocks.showQuickPick.mockImplementation(async (rows: readonly {label: string}[]) => {
          expect(rows.some(row => row.label.endsWith("Foreign"))).toBe(false);
          const option = rows.find(row => row.label.endsWith("Destination"));
          expect(option).toBeDefined();
          if (scenario === "foreign destination") {
            const id = original.sourceLexicalNamespace?.allDeclarations.find(declaration =>
              declaration.kind === "namespace" && declaration.name === "Foreign")?.statementId;
            expect(id).toBeDefined();
            return { label: "Foreign", destination: { id, path: ["Foreign"] } };
          }
          if (scenario === "saved dependency changed") {
            await writeFile(libPath, library + "// changed after showQuickPick\n");
          }
          return option;
        });
        await command();
        if (scenario !== "safe") {
          expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
          expect(editor.edit).not.toHaveBeenCalled();
          expect(mocks.showWarningMessage).toHaveBeenCalledWith(expect.stringMatching(nonadjacent
            ? /calculation, transformation stage, or presentation/ : /Source changed.+Nothing was moved/));
          expect(doc.getText()).toBe(source);
          return;
        }
        expect(mocks.showWarningMessage).not.toHaveBeenCalled();
        expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {undoStopBefore:true, undoStopAfter:true});
        const edits = editor.editBuilder.replace.mock.calls.map(([range, replacement]) =>
          [doc.offsetAt(range.start), doc.offsetAt(range.end), replacement] as const
        ).sort((a,b) => b[0] - a[0]);
        const changed = edits.reduce((text, [from,to,replacement]) => text.slice(0,from) + replacement + text.slice(to), source);
        expect(changed).toBe(source.replace(destination[2]+"\n"+point, "  "+point+"\n"+destination[2])
          .replace("from: Outer::DraftBase", "from: Outer::Destination::DraftBase"));
        expect(await readFile(libPath, "utf8")).toBe(library);
        const rust = createRustStdioParityClient(process.cwd(), {
          prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
        });
        try {
          const evaluate = async (compiled: Awaited<ReturnType<typeof capture>>) => {
            const payload = await rust.evaluate(compiled.document.elements, buildEvaluationOptions({
              compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
            }));
            const result = evaluationPayloadToResult(payload);
            const baseOrder = payload.instanceBaseGeometry;
            expect(baseOrder && baseOrder.length >= 2).toBeTruthy();
            expect(baseOrder?.filter(row => row.geometry.some(item => item.name === "DraftBase"))).toHaveLength(2);
            expect(result.errors).toEqual([]);
            const values = [...result.computedGeometry.values()].filter(g => g.kind === "point" && g.name === "Use");
            expect(values.map(g => g.kind === "point" ? [g.x, g.y] : []).sort((a,b) => a[0]! - b[0]!)).toEqual([[8,12],[12,12]]);
            return {
              usedIds: values.map(g => g.elementId),
              baseOrder,
              compilerBaseOrder: compiled.moduleMaterialization?.instanceBaseGeometrySnapshots,
              execution: compiled.moduleMaterialization?.executionStatements.map(entry => [entry.runtimeElementId, entry.sourceStatementId])
            };
          };
          const before = await evaluate(original);
          for (const [bytes, reason] of [[changed, undefined], [source, 1], [changed, 2]] as const) {
            doc.setSourceText(bytes);
            doc.version++;
            doc.isDirty = true;
            emitDocumentChange(doc, reason);
            expect(await evaluate(await capture(bytes))).toEqual(before);
          }
        } finally { await rust.dispose(); }
      }, source, true, { focus: point, name: "DraftBase", type: "materializedPoint", library });
  });

  it.each(["safe", "underindented comments", "descendant", "style", "layer", "visible", "stale", "forged", "nonadjacent", "public"] as const)(
    "#2714 registered static Group subtree: %s", async scenario => {
      const destination = "    namespace Dest {";
      const root = [
        "nui 1", 'import "./lib.nui" as Lib', "module Face(X: number) {",
        "  layer Common", "  layer Other", "  style Guide {", "    width: 3px,", "  }",
        "  instance Base = Lib::Seed(X: X)", "  namespace Seam {",
        ...(scenario==="layer"||scenario==="visible"?["    group DestSet=Dest::*","    apply DestSet(layer: Other)"]:scenario==="style"?["    group DestSet=Dest::*","    apply DestSet(style: Guide)"]:[]),
        "    point Origin = offset(from: Base.Anchor, dx: 0, dy: 0)",
        destination, "      point Origin = coordinate(x: 900, y: 40)", ...(scenario==="descendant"?["      namespace Last {","        point TailSeed=coordinate(x:X,y:11)"]:[])
      ];
      const exactComments = scenario === "underindented comments"
        ? ["// column zero", "  // below Group indentation   "] : [];
      const box = [
        "    namespace box {", "      // owned comment", ...exactComments, "      point Tip = offset(from: Origin, dx: 2, dy: 3)",
        "      namespace Token {", "        line Edge = segment(start: Tip, end: (10, 0))",
        '        text Label = label(anchor: Tip, text: "tip", size: 2)', "      }", "    }"
      ];
      const instances = ["}", "instance One = Face(X: 2)", "instance Two = Face(X: 7)"];
      const source = [
        ...root, ...(scenario==="descendant"?["      } // Last"]:[]), "    }",
        ...(scenario === "nonadjacent" ? ["    point Between = coordinate(x: 20, y: 30)"] : []),
        ...box, "    point Tail = coordinate(x: 80, y: 80)", "  }", "  point Read = offset(from: Seam::box::Tip, dx: 1, dy: 0)",
        ...(scenario === "public" ? ["  export { Result: Seam::box::Tip }"] : []), ...instances
      ].join("\n");
      const expected = [
        ...root, ...box.map(line => exactComments.includes(line) ? line : (scenario==="descendant"?"    ":"  ") + line.replace("from: Origin", "from: Seam::Origin")),
        ...(scenario==="descendant"?["      } // Last"]:[]), "    }", "    point Tail = coordinate(x: 80, y: 80)", "  }", `  point Read = offset(from: Seam::Dest::${scenario==="descendant"?"Last::":""}box::Tip, dx: 1, dy: 0)`, ...instances
      ].join("\n");
      const library = "nui 1\nexport module Seed(X: number) {\npoint Anchor = coordinate(x: X, y: 0)\nexport { Anchor }\n}\n";
      await inRegisteredHost(async ({ doc, editor, libPath, command, host }) => {
        const native = doc as unknown as vscode.TextDocument;
        const capture = (text: string) => vi.waitFor(async () => {
          const compiled = (await host.languageSemanticSnapshotFor(native))?.compiled;
          if (!compiled || !isLastGoodDslDocument(compiled) || compiled.spans.sourceMap.source !== text) throw Error("No current graph");
          return compiled;
        });
        const before = await capture(source);
        const provider = mocks.codeActionRegistrations.find(reg => reg.providedCodeActionKinds.includes("refactor.move"))?.provider as vscode.CodeActionProvider;
        expect(await provider.provideCodeActions(native, undefined as never, {
          diagnostics: [], triggerKind: vscode.CodeActionTriggerKind.Invoke, only: "refactor.move" as unknown as vscode.CodeActionKind
        }, { isCancellationRequested: false } as vscode.CancellationToken)).toContainEqual(expect.objectContaining({
          command: expect.objectContaining({ command: "nuinuiCAD.moveElementToGroup" })
        }));
        mocks.showQuickPick.mockImplementationOnce(async (rows: readonly { label: string }[]) => {
          expect(rows.map(row => row.label)).toEqual(scenario==="descendant"?["Seam › Dest","Seam › Dest › Last"]:[expect.stringMatching(/Dest$/)]);
          if (scenario === "stale") await writeFile(libPath, library + "// stale\n");
          if (scenario === "forged") {
            const id = before.sourceLexicalNamespace?.allDeclarations.find(declaration => declaration.kind === "namespace" && declaration.name === "Token")?.statementId;
            return { label: "Token", destination: { id, path: ["Seam", "box", "Token"] } };
          }
          return scenario==="descendant"?rows[1]:rows[0];
        });
        const follow=["safe","underindented comments","descendant"].includes(scenario)?applyRegisteredMoveAndFollow(doc,editor,source):undefined;
        await command();
        expect(mocks.showQuickPick).toHaveBeenCalledTimes(["nonadjacent","style","layer","visible","public"].includes(scenario)?0:1);
        if (scenario !== "safe" && scenario !== "underindented comments" && scenario !== "descendant") {
          expect(editor.edit).not.toHaveBeenCalled();
          expect(doc.getText()).toBe(source);
          return;
        }
        expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
        const changed=follow!("namespace box","box");
        expect(changed).toBe(expected);
        const rust = createRustStdioParityClient(process.cwd(), {
          prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
        });
        try {
          const evaluate = async (compiled: typeof before) => {
            const payload = await rust.evaluate(compiled.document.elements, buildEvaluationOptions({
              compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
            }));
            expect(payload.errors).toEqual([]);
            const edges = compiled.typedDependencyGraph?.edges.map(({ from, to, kind, requiredness, activation }) => {
              const withoutPosition = (endpoint: typeof from) =>
                Object.fromEntries(Object.entries(endpoint).filter(([key]) => key !== "statementIndex"));
              return JSON.stringify([withoutPosition(from), withoutPosition(to), kind, requiredness, activation]);
            }).sort();
            return {
              geometry: payload.computedGeometry, order: compiled.document.elements.map(element => [element.id, element.type]),
              instanceBaseGeometry: payload.instanceBaseGeometry, edges
            };
          };
          const original = await evaluate(before);
          expect(original.order).toHaveLength(scenario==="descendant"?22:20);
          expect(original.geometry).toHaveLength(scenario==="descendant"?18:16);
          for (const [bytes, reason] of [[changed, undefined], [source, 1], [changed, 2]] as const) {
            doc.setSourceText(bytes);
            doc.version++;
            emitDocumentChange(doc, reason);
            expect(await evaluate(await capture(bytes))).toEqual(original);
          }
        } finally { await rust.dispose(); }
      }, source, true, { focus: "namespace box", name: "box", type: "namespace", library });
    }
  );

  it.each(["safe", "early", "layer", "style", "visible", "stale", "foreign", "collision", "collision-ja", "public", "nested", "following", "following-layer", "following-style", "following-style-ja", "following-stale", "following-gap", "sibling only"] as const)(
    "#2714 registered Module-body Group lift: %s", async testCase => {
      const scenario = testCase === "collision-ja" ? "collision" : testCase === "following-style-ja" ? "following-style" : testCase;
      if (testCase.endsWith("-ja")) mocks.displayLanguage = "ja";
      const following=scenario.startsWith("following");
      const box = [
        "    namespace Box {  \t", "// internal column-zero comment  \t", "      // internal owned comment  \t",
        "      point Tip = offset(from: Origin, dx: 2, dy: 3)", "      namespace Sub {",
        "        line Edge = segment(start: Tip, end: (20, 0))",
        '        text Caption = label(anchor: Tip, text: "tip", size: 2)', "      }", "    }  \t"
      ];
      const head = [
        "nui 1", 'import "./lib.nui" as lib', "module Face(X: number) {", "  layer Common",
        "  style Guide {", "    width: 3px,", "  }", "  instance Seed = lib::Seed(X: X)",
        "  point Origin = coordinate(x: 100, y: 200)",
        ...(["layer","style","visible","sibling only"].includes(scenario)?["  group SeamSet=Seam::*", scenario==="style"?"  apply SeamSet(style: Guide)":"  apply SeamSet(layer: Common)"]:[]),
        ...(scenario==="following-layer"||scenario==="following-style"?["  group DestSet=Seam::Dest::*",scenario==="following-style"?"  apply DestSet(style: Guide)":"  apply DestSet(layer: Common)"]:[]),
        "  namespace Seam {",
        "    point Origin = offset(from: Seed.Anchor, dx: 0, dy: 0)"
      ];
      const close = ["    // belongs to Seam  \t", "  } // Seam closing comment  \t"];
      const tail = [
        "  \t", `  point Read = offset(from: Seam::${scenario === "nested" ? "Wrapper::" : ""}Box::Tip, dx: 1, dy: 0)`,
        "  line After = segment(start: Read, end: (30, 0))", "}",
        ...(scenario === "foreign" ? ["module Other() {", "  namespace Decoy {", "    point Tip = coordinate(x: 100, y: 200)", "  }", "}"] : []),
        "namespace Sheet {", "  instance One = Face(X: 2)", "  instance Two = Face(X: 7)", "}", "group SheetSet=Sheet::*",
        "layout L {", "  place SheetSet(at: (0, 0))", "}",
        "svg Vector(layout: L, layers: [default], margin: 1)",
        "print Paper(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 0)",
        "example {", "  point PreviewOnly = coordinate(x: 91, y: 2)", "}", ""
      ];
      const source = [
        ...head, ...(scenario === "sibling only" ? ["    namespace Dest {", "      point Mark = coordinate(x: 40, y: 20)", "    }"] : []),
        ...(scenario === "nested" ? ["    namespace Wrapper {"] : []), ...box,
        ...(scenario==="following-gap"?["    namespace Gap {","    } // Gap"]:[]),
        ...(following?["    namespace Dest {","      point TailSeed=coordinate(x:X,y:11)","    } // Dest"]:[]),
        ...(scenario === "nested" ? ["    }"] : []),
        ...(scenario === "early" ? ["    point Later = coordinate(x: 80, y: 2)"] : []),
        ...close,
        ...(scenario === "collision" ? ["  namespace Box {", "    point Decoy = coordinate(x: 80, y: 2)", "  }"] : []),
        ...(scenario === "public" ? ["  export { Result: Seam::Box::Tip }"] : []), ...tail
      ].join("\r\n");
      const expected = following?[...head,...(scenario==="following-gap"?["    namespace Gap {","    } // Gap"]:[]),"    namespace Dest {",...box.map(line=>line.startsWith("//")?line:"  "+line),"      point TailSeed=coordinate(x:X,y:11)","    } // Dest",...close,...tail.map(line=>line.replace("from: Seam::Box::Tip","from: Seam::Dest::Box::Tip"))].join("\r\n"):
        [...head, ...(scenario==="nested"?["    namespace Wrapper {","    }"]:[]), ...close, ...box.map(line => line.startsWith("//") ? line :
        line.slice(2).replace("from: Origin", "from: Seam::Origin")), ...tail.map(line =>
          line.replace(scenario==="nested"?"from: Seam::Wrapper::Box::Tip":"from: Seam::Box::Tip", "from: Box::Tip"))].join("\r\n");
      const library = "nui 1\nexport module Seed(X: number) {\n point Anchor = coordinate(x: X, y: 0)\n export { Anchor }\n}\n";
      await inRegisteredHost(async ({ doc, editor, libPath, command, host }) => {
        const native = doc as unknown as vscode.TextDocument;
        const capture = (raw: string) => vi.waitFor(async () => {
          const compiled = (await host.languageSemanticSnapshotFor(native))?.compiled;
          const current = host.diagnosticsStateFor(native);
          if (!compiled || !isLastGoodDslDocument(compiled) || compiled.spans.sourceMap.source !== raw.replace(/\r\n/g, "\n") ||
              current.status !== "current" || current.owner !== "multi-document" || current.snapshot.compiled !== compiled) {
            throw Error("Expected the current saved graph");
          }
          const formal = current.snapshot.formalOutput?.compiled;
          if (!formal || !isLastGoodDslDocument(formal)) throw Error("Expected formal output graph");
          return { compiled, formal };
        });
        const before = await capture(source);
        mocks.showQuickPick.mockImplementationOnce(async (rows: readonly { label: string }[]) => {
          expect(rows.map(row => row.label)).toEqual(scenario==="following-gap"?["Seam › Gap","Seam › Dest"]: scenario === "sibling only" || following ? ["Seam › Dest"] : scenario==="nested"?["Module body (after “Seam”)","Seam"]:["Module body (after “Seam”)"]);
          if (scenario === "sibling only") return undefined;
          if (scenario === "stale" || scenario==="following-stale") await writeFile(libPath, library + "// replaced during choice\n");
          return scenario==="following-gap"?rows.find(row=>row.label==="Seam › Dest"):rows[0];
        });
        await command();
        expect(mocks.showQuickPick).toHaveBeenCalledTimes(["safe", "stale", "foreign", "sibling only", "nested", "following", "following-stale", "following-gap"].includes(scenario) ? 1 : 0);
        if (scenario !== "safe" && scenario !== "foreign" && scenario !== "nested" && scenario!=="following" && scenario!=="following-gap") {
          expect(editor.edit).not.toHaveBeenCalled();
          expect(doc.getText()).toBe(source);
          if (scenario === "collision") {
            expect(mocks.showWarningMessage).toHaveBeenCalledExactlyOnceWith(testCase === "collision-ja"
              ? "nuinuiCAD: 「Seam」の直後のModule本体: 移動先に同じ名前の宣言があります。 変更はありません。"
              : "nuinuiCAD: Module body after “Seam”: The destination already has a declaration with this name. Nothing was changed.");
          } else if (scenario === "layer" || scenario === "style" || scenario === "visible") {
            expect(mocks.showWarningMessage).toHaveBeenCalledExactlyOnceWith(scenario === "style"
              ? "nuinuiCAD: Module body after “Seam”: The move could not preserve visibility, enabled state, or an explicit Style or Layer. Nothing was changed."
              : "nuinuiCAD: Module body after “Seam”: A dependent operation could not be preserved. Nothing was changed.");
          } else if (scenario === "following-layer" || scenario === "following-style") {
            expect(mocks.showWarningMessage).toHaveBeenCalledExactlyOnceWith(scenario === "following-layer"
              ? "nuinuiCAD: Namespace “Seam › Dest”: A dependent operation could not be preserved. Nothing was changed."
              : testCase === "following-style-ja"
                ? "nuinuiCAD: 名前空間「Seam › Dest」: 表示・有効状態、または明示したStyle・Layerを維持できません。 変更はありません。"
                : "nuinuiCAD: Namespace “Seam › Dest”: The move could not preserve visibility, enabled state, or an explicit Style or Layer. Nothing was changed.");
          } else if (scenario === "public") {
            expect(mocks.showWarningMessage).toHaveBeenCalledExactlyOnceWith(
              "nuinuiCAD: Module body after “Seam”: A dependent operation could not be preserved. Nothing was changed.");
          } else if (scenario === "sibling only") {
            expect(mocks.showWarningMessage).not.toHaveBeenCalled();
          } else if (scenario === "early") {
            expect(mocks.showWarningMessage).toHaveBeenCalledExactlyOnceWith(
              "nuinuiCAD: No namespace destination preserves the execution order and reference meaning. Nothing was moved.");
          }
          return;
        }
        expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
        const changes = editor.editBuilder.replace.mock.calls.map(([range, replacement]) =>
          [doc.offsetAt(range.start), doc.offsetAt(range.end), replacement] as const).sort((a, b) => b[0] - a[0]);
        const changed = changes.reduce((text, [from, to, replacement]) => text.slice(0, from) + replacement + text.slice(to), source);
        expect(changed).toBe(expected);
        expect(await readFile(libPath, "utf8")).toBe(library);
        const { buildOutputPlan } = await import("../../src/output/outputCore");
        const { canvasAuthoredPaintOrder } = await import("../../src/components/canvasDrawOrder");
        const rust = createRustStdioParityClient(process.cwd(), {
          prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
        });
        try {
          const evaluate = async ({ compiled, formal }: typeof before) => {
            const run = async (document: typeof compiled) => {
              const payload = await rust.evaluate(document.document.elements, buildEvaluationOptions({
                compiledDocument: document, evaluationLimitIndex: document.document.evaluationLimitIndex
              }));
              expect(payload.errors).toEqual([]);
              return payload;
            };
            const payload = await run(compiled);
            const evaluation = evaluationPayloadToResult(payload);
            const exported = evaluationPayloadToResult(await run(formal));
            const output = [formal.document.svgOutputs[0]!, formal.document.printOutputs[0]!].map(spec => {
              const plan = buildOutputPlan({ compiledDocument: formal, output: spec, evaluation: exported });
              expect(plan.placements.some(placement => placement.drawables.length)).toBe(true);
              return plan;
            });
            const endpoints = compiled.typedDependencyGraph?.edges.map(({ from, to, kind, requiredness, activation }) => {
              const stable = (endpoint: typeof from) =>
                Object.fromEntries(Object.entries(endpoint).filter(([key]) => key !== "statementIndex"));
              return JSON.stringify([stable(from), stable(to), kind, requiredness, activation]);
            }).sort();
            const plan = compiled.moduleMaterialization!;
            const rows = plan.executionStatements.map(row => ({
              id: row.runtimeElementId, stage: plan.sourceExecutionPositionByRuntimeElementId.get(row.runtimeElementId),
              parent: row.parentGroupId, child: row.sourceBlockChild,
              origin: [row.origin?.kind, row.origin?.sourceIdentity, row.origin?.moduleDefinitionIdentity,
                row.origin?.callerModuleDefinitionIdentity, row.runtimeInstancePath, row.conditionalBranch]
            }));
            const moved = compiled.document.elements.filter(element => element.name === "Box").map(element => element.id);
            expect(moved).toEqual([]);
            return {
              rows, moved, endpoints, output, geometry: payload.computedGeometry, base: payload.instanceBaseGeometry,
              order: compiled.document.elements.map(element => [element.id, element.type]),
              hitOrder: [...evaluation.computedGeometry.keys()], paint: canvasAuthoredPaintOrder(compiled.document.elements, evaluation)
            };
          };
          const original = await evaluate(before);
          expect(original.geometry).toHaveLength(following?19:17);
          expect(original.moved).toHaveLength(0);
          for (const [bytes, reason] of [[changed, undefined], [source, 1], [changed, 2]] as const) {
            doc.setSourceText(bytes); doc.version++; doc.isDirty = true; emitDocumentChange(doc, reason);
            const result = await evaluate(await capture(bytes));
            if (bytes === source) expect(result).toEqual(original);
            else {
              expect(result.rows.filter(row => !original.moved.includes(row.id))).toEqual(
                original.rows.filter(row => !original.moved.includes(row.id)));
              result.rows.forEach((row, index) => {
                if (!original.moved.includes(row.id)) return;
                expect(row).toEqual({ ...original.rows[index], parent: row.parent, child: false });
                expect(row.parent).not.toBe(original.rows[index]!.parent);
              });
              expect({ ...result, rows: original.rows }).toEqual(original);
            }
          }
        } finally { await rust.dispose(); }
      }, source, true, { focus: "namespace Box", name: "Box", type: "namespace", library });
    }
  );

});

it.each([false,true])("#2985 S3 registered saved-forwarded point receiver roundtrip and stale dependency refusal (nested=%s)",async nested=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2985-")));
  const path=join(folder,"root.nui"),library=join(folder,"library.nui");
  const dependency=["nui 1","export module Wrap() {","instance Next=Mid()","export { A: Next.A }","}",
    "module Mid() {","instance Inner=Shape()","export { A: Inner.A }","}",
    "module Shape() {","point A=coordinate(x:3,y:4)","export { A }","}"].join("\n");
  const sourceFor=(receiver:string)=>{
    const body=["instance Cut=lib::Wrap()","instance Other=lib::Wrap()",`point Read=offset(from: ${receiver}.A,dx:1,dy:0)`];
    return ["nui 1",'import "./library.nui" as lib',...(nested?
      ["namespace One {","namespace Two {","namespace Three {",...body,"}","}","}"]:body)].join("\n");
  };
  const source=sourceFor("Cut"),qualified=nested?"::One::Two::Three::Cut":"::Cut",expanded=sourceFor(qualified);
  let context:ReturnType<typeof setup>|undefined;
  try{
    await writeFile(path,source);await writeFile(library,dependency);
    const doc=documentFor(path,`file://${path}`,source);
    doc.languageId="nui";
    const raw=doc.getText;
    doc.getText=(range?:vscode.Range)=>range?raw().slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):raw();
    const editor=editorFor(doc);
    const from=source.indexOf("Cut.A");
    const select=(offset:number)=>{
      const at=doc.positionAt(offset);editor.selection={anchor:at,active:at,start:at,end:at};editor.selections=[editor.selection];
    };
    select(from+1);
    context=setup(false,editor,[doc],undefined,undefined,activateProductionEntry);
    const native=doc as unknown as vscode.TextDocument;
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const ready=()=>vi.waitFor(()=>expect(host.diagnosticsStateFor(native)).toMatchObject({
      status:"current",owner:"multi-document",documentVersion:doc.version
    }));
    const apply=(next:string)=>{
      const [range,replacement]=editor.editBuilder.replace.mock.calls.at(-1)!;
      const current=doc.getText();
      expect(current.slice(0,doc.offsetAt(range.start))+replacement+current.slice(doc.offsetAt(range.end))).toBe(next);
      expect(editor.edit).toHaveBeenLastCalledWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
      doc.setSourceText(next);doc.version++;emitDocumentChange(doc);
    };
    await ready();
    await commandHandlerFor("nuinuiCAD.expandReference")!();
    expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith({start:doc.positionAt(from),end:doc.positionAt(from+3)},qualified);
    apply(expanded);await ready();select(from+qualified.length-1);
    await commandHandlerFor("nuinuiCAD.shortenReference")!();
    expect(editor.editBuilder.replace).toHaveBeenCalledTimes(2);
    apply(source);await ready();select(from+1);
    // A changed saved file cannot authorize the same old published reference
    // ticket even though the root text and version are untouched.
    const published=host.diagnosticsStateFor(native);
    await writeFile(library,dependency.replace("x:3","x:30"));
    expect(host.diagnosticsStateFor(native)).toEqual(published);
    await commandHandlerFor("nuinuiCAD.expandReference")!();
    expect(editor.editBuilder.replace).toHaveBeenCalledTimes(2);
  }finally{
    try{for(const sub of context?.subscriptions??[])sub.dispose();}
    finally{await rm(folder,{recursive:true,force:true});}
  }
},15_000);

it.each([
  ["reverse E()","reverse E","E"],["move E(from: P,to:(10,1))","from: P","P"],
  ["for i in range(min: N,max:3,step:1) {\npoint Temp=coordinate(x:i,y:0)\n}","min: N","N"]
])("#2985 S3 root header registered command uses a current saved graph: %s",async(body,marker,name)=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2985-header-")));
  const path=join(folder,"root.nui"),library=join(folder,"library.nui");
  const dependency="nui 1\nexport module Shape() {\npoint A=coordinate(x:90,y:91)\n}\n";
  const source=["nui 1",'import "./library.nui" as lib',"instance Other=lib::Shape()","const N:number=2",
    "point P=coordinate(x:0,y:0)","line E=segment(start:P,end:(10,0))",body].join("\n");
  const from=source.lastIndexOf(marker)+marker.length-name.length;
  const expanded=source.slice(0,from)+"::"+name+source.slice(from+name.length);
  let context:ReturnType<typeof setup>|undefined;
  try{
    await writeFile(path,source);await writeFile(library,dependency);
    const doc=documentFor(path,`file://${path}`,source);doc.languageId="nui";
    const raw=doc.getText;doc.getText=(range?:vscode.Range)=>range?raw().slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):raw();
    const editor=editorFor(doc);
    const select=(offset:number)=>{const at=doc.positionAt(offset);editor.selection={anchor:at,active:at,start:at,end:at};editor.selections=[editor.selection];};
    select(from+1);
    context=setup(false,editor,[doc],undefined,undefined,activateProductionEntry);
    const native=doc as unknown as vscode.TextDocument;
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const ready=()=>vi.waitFor(()=>expect(host.diagnosticsStateFor(native)).toMatchObject({
      status:"current",owner:"multi-document",documentVersion:doc.version
    }));
    await ready();await commandHandlerFor("nuinuiCAD.expandReference")!();
    expect(editor.editBuilder.replace).toHaveBeenCalledExactlyOnceWith({start:doc.positionAt(from),end:doc.positionAt(from+name.length)},"::"+name);
    expect(editor.edit).toHaveBeenLastCalledWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
    doc.setSourceText(expanded);doc.version++;emitDocumentChange(doc);await ready();select(from+name.length+2);
    await commandHandlerFor("nuinuiCAD.shortenReference")!();
    expect(editor.editBuilder.replace).toHaveBeenLastCalledWith({start:doc.positionAt(from),end:doc.positionAt(from+name.length+2)},name);
    expect(editor.editBuilder.replace).toHaveBeenCalledTimes(2);
  }finally{
    try{for(const sub of context?.subscriptions??[])sub.dispose();}
    finally{await rm(folder,{recursive:true,force:true});}
  }
},15_000);

describe("#2918 final registered Source coverage",()=>{
const pointConversionNativeReceipts=new Map<string,Set<string>>();
const absolutePointReceipts=new Set<string>();
const omittedPointReceipts=new Set<string>();
const pointConversionRegisteredForms={
  coordinate:"coordinate(x: Base#x + 3, y: Base#y + 0)",
  offset:"offset(from: Base, dx: 3, dy: 0)",
  polar:"polar(from: Base, angle: 0, distance: 3)"
} as const;
const pointConversionRegisteredDirections=[
  ["coordinate","offset","offset(from: Base, dx: 3, dy: 0)"],
  ["coordinate","polar","polar(from: Base, angle: 0, distance: 3)"],
  ["offset","coordinate","coordinate( x: Base#x + 3, y: Base#y + 0)"],
  ["offset","polar","polar(from: Base, angle: 0, distance: 3)"],
  ["polar","coordinate","coordinate( x: Base#x + 3, y: Base#y + 0)"],
  ["polar","offset","offset(from: Base, dx: 3, dy: 0)"]
] as const;
const pointCommandFor={coordinate:"nuinuiCAD.convertPointToCoordinate",offset:"nuinuiCAD.convertPointToXYOffset",polar:"nuinuiCAD.convertPointToAngleDistanceOffset"} as const;
it.each([
  ...pointConversionRegisteredDirections.flatMap(([from,to,expected])=>["root","namespace","module","example"].map(scope=>({from,to,form:pointConversionRegisteredForms[from],expected,scope,absolute:false,approximate:false,cancel:false}))),
  ...["root","namespace","example"].flatMap(scope=>[
    {from:"coordinate",to:"offset",form:"coordinate(x: 5, y: 7)",expected:"offset(from: Base, dx: 3, dy: 0)",scope,absolute:true,approximate:false,cancel:false},
    {from:"coordinate",to:"polar",form:"coordinate(x: 5, y: 7)",expected:"polar(from: Base, angle: 0, distance: 3)",scope,absolute:true,approximate:false,cancel:false}
  ]),
  ...[false,true].map(cancel=>({from:"coordinate",to:"polar",form:"coordinate(x: 5, y: 11)",expected:"polar(from: Base, angle: 53.13010235415598, distance: 5)",scope:"root",absolute:true,approximate:true,cancel})),
  ...[
    {from:"offset",to:"polar",form:"offset(from: Base, dy: 4)",expected:"polar(from: Base, angle: 90, distance: 4)",x:2,y:11,approximate:true},
    {from:"offset",to:"polar",form:"offset(from: Base, dx: 3)",expected:"polar(from: Base, distance: 3, angle: 0)",x:5,y:7,approximate:false},
    {from:"offset",to:"polar",form:"offset(from: Base)",expected:"polar(from: Base, angle: 0, distance: 0)",x:2,y:7,approximate:false},
    {from:"polar",to:"offset",form:"polar(from: Base, distance: 3)",expected:"offset(from: Base, dx: 3, dy: 0)",x:5,y:7,approximate:false},
    {from:"polar",to:"offset",form:"polar(from: Base, angle: 0)",expected:"offset(from: Base, dy: 0, dx: 0)",x:2,y:7,approximate:false},
    {from:"polar",to:"offset",form:"polar(from: Base)",expected:"offset(from: Base, dx: 0, dy: 0)",x:2,y:7,approximate:false},
    {from:"offset",to:"coordinate",form:"offset(from: Base, dy: 4)",expected:"coordinate(x: Base#x + 0, y: Base#y + 4)",x:2,y:11,approximate:false},
    {from:"offset",to:"coordinate",form:"offset(from: Base, dx: 3)",expected:"coordinate(y: Base#y + 0, x: Base#x + 3)",x:5,y:7,approximate:false},
    {from:"offset",to:"coordinate",form:"offset(from: Base)",expected:"coordinate(x: Base#x + 0, y: Base#y + 0)",x:2,y:7,approximate:false},
    {from:"polar",to:"coordinate",form:"polar(from: Base, distance: 3)",expected:"coordinate(x: Base#x + 3, y: Base#y + 0)",x:5,y:7,approximate:false},
    {from:"polar",to:"coordinate",form:"polar(from: Base, angle: 0)",expected:"coordinate(y: Base#y + 0, x: Base#x + 0)",x:2,y:7,approximate:false},
    {from:"polar",to:"coordinate",form:"polar(from: Base)",expected:"coordinate(x: Base#x + 0, y: Base#y + 0)",x:2,y:7,approximate:false}
  ].flatMap(row=>["root","module"].map(scope=>({...row,scope,absolute:false,cancel:false,omitted:true}))),
  ...[
    {to:"offset",form:"coordinate(x: 3)",expected:"offset(from: Base, dx: 3, dy: 0)",x:3,y:0,approximate:false},
    {to:"offset",form:"coordinate(y: 4)",expected:"offset(from: Base, dy: 4, dx: 0)",x:0,y:4,approximate:false},
    {to:"offset",form:"coordinate()",expected:"offset(from: Base, dx: 0, dy: 0)",x:0,y:0,approximate:false},
    {to:"polar",form:"coordinate(x: 3)",expected:"polar(from: Base, angle: 0, distance: 3)",x:3,y:0,approximate:false},
    {to:"polar",form:"coordinate(y: 4)",expected:"polar(from: Base, distance: 4, angle: 90)",x:0,y:4,approximate:true},
    {to:"polar",form:"coordinate()",expected:"polar(from: Base, angle: 0, distance: 0)",x:0,y:0,approximate:false}
  ].flatMap(row=>["root","namespace","module","example"].map(scope=>({...row,from:"coordinate",scope,absolute:true,cancel:false,omitted:true,zeroBase:true})))
])("#2918 registered $scope $from -> $to absolute=$absolute approx=$approximate cancel=$cancel",async entry=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2918-native-"))),path=join(folder,"root.nui"),libPath=join(folder,"lib.nui");
  const library="nui 1\nexport module External(){\n point Independent=coordinate(x:100,y:200)\n export {Independent}\n}\n";
  const header=["nui 1",'import "./lib.nui" as lib',"instance Foreign=lib::External()"];
  const start=entry.scope==="root"?header:entry.scope==="module"?[...header,"module Pattern() {","namespace Shape {"]:
    entry.scope==="namespace"?[...header,"namespace Shape {"]:[...header,"example {"];
  const end=entry.scope==="root"?[]:entry.scope==="module"?["}","}","instance One=Pattern()","instance Two=Pattern()"]:["}"];
  const raw=[...start,"zeroBase" in entry?"point Base=coordinate(x: 0, y: 0)":"point Base=coordinate(x: 2, y: 7)",`point Target=${entry.form}`,"// adjacent text","point Reader=offset(from: Target,dx:1,dy:2)",...end,""].join("\n");
  const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";
  const get=doc.getText;doc.getText=(range?:vscode.Range)=>range?get().slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):get();
  const editor=editorFor(doc),caret=doc.positionAt(raw.indexOf("point Target")+6);editor.selection={active:caret,anchor:caret,start:caret,end:caret};editor.selections=[editor.selection];
  const native=doc as unknown as vscode.TextDocument;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  let context:ReturnType<typeof setup>|undefined;
  try{
    await writeFile(path,raw);await writeFile(libPath,library);mocks.evaluateRust=input=>rust.evaluateInput(input);
    context=setupAuthoredNativeGraph(editor,doc);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost()!;
    const settled=async()=>{
      const revision=doc.version;
      await new Promise<void>((resolve,reject)=>{
        const examine=()=>{
          const state=host.diagnosticsStateFor(native);
          if(doc.version!==revision){subscription.dispose();reject(Error("Unexpected Source change"));return;}
          if(state.documentVersion!==revision)return;
          if(state.status==="unavailable"){subscription.dispose();reject(Error("Current diagnostics unavailable"));return;}
          if(state.status==="current"){subscription.dispose();resolve();}
        };
        const subscription=host.onDiagnosticsChanged(uri=>{if(uri===native.uri.toString())examine();});examine();
      });
      const compiled=(await host.languageSemanticSnapshotFor(native))?.compiled;
      if(!compiled||!isLastGoodDslDocument(compiled))throw Error("Expected exact compiled graph");
      return compiled;
    };
    const evaluate=async(compiled:Awaited<ReturnType<typeof settled>>)=>{
      const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}));
      expect(prepared.rustEligible).toBe(true);
      const result=await evaluatePreparedRust(prepared,rust.evaluateInput);
      expect(result.errors).toEqual([]);
      const targets=[...result.computedGeometry.values()].filter(row=>row.name==="Target");
      expect(targets).toHaveLength(entry.scope==="module"?2:1);
      for(const row of targets)expect(row).toMatchObject({kind:"point",x:expect.closeTo("x" in entry&&typeof entry.x==="number"?entry.x:5,8),y:expect.closeTo("y" in entry&&typeof entry.y==="number"?entry.y:entry.approximate?11:7,8)});
      return {ids:targets.map(row=>row.elementId),reader:[...result.computedGeometry.values()].filter(row=>row.name==="Reader").map(row=>row.elementId)};
    };
    const before=await evaluate(await settled());
    const provider=mocks.codeActionRegistrations.find(isNuiRefactorRegistration)!.provider as vscode.CodeActionProvider;
    const actions=await provider.provideCodeActions(native,undefined as never,{diagnostics:[],triggerKind:vscode.CodeActionTriggerKind.Invoke,
      only:vscode.CodeActionKind.RefactorRewrite},{isCancellationRequested:false} as vscode.CancellationToken);
    const action=actions?.find(item=>"command" in item&&typeof item.command==="object"&&item.command.command===pointCommandFor[entry.to as keyof typeof pointCommandFor]);
    expect(action).toBeDefined();
    if(entry.absolute)mocks.showQuickPick.mockImplementation(async(rows:readonly {label:string}[])=>rows.find(row=>row.label==="Base"));
    mocks.showWarningMessage.mockImplementation(async(_message,_options,...choices)=>entry.cancel?undefined:choices[0]);
    await commandHandlerFor(pointCommandFor[entry.to as keyof typeof pointCommandFor])!(...((action as vscode.CodeAction).command?.arguments??[]));
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(entry.absolute?1:0);
    expect(mocks.showWarningMessage).toHaveBeenCalledTimes(entry.approximate?1:0);
    const absoluteReceipt=[entry.scope,entry.to,entry.approximate?"approximate":"exact",entry.cancel?"cancel":"accept"].join("/");
    if(entry.cancel){expect(editor.edit).not.toHaveBeenCalled();expect(doc.getText()).toBe(raw);absolutePointReceipts.add(absoluteReceipt);return;}
    expect(mocks.showErrorMessage.mock.calls).toEqual([]);
    expect(editor.edit, JSON.stringify({info:mocks.showInformationMessage.mock.calls,error:mocks.showErrorMessage.mock.calls})).toHaveBeenCalledExactlyOnceWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
    const changes=editor.editBuilder.replace.mock.calls.map(([range,text])=>[doc.offsetAt(range.start),doc.offsetAt(range.end),text] as const).sort((x,y)=>y[0]-x[0]);
    const actual=changes.reduce((text,[from,to,replacement])=>text.slice(0,from)+replacement+text.slice(to),raw);
    expect(actual).toBe(raw.replace(entry.form,entry.expected));
    expect(await readFile(libPath,"utf8")).toBe(library);
    for(const [bytes,reason] of [[actual,undefined],[raw,1],[actual,2]] as const){
      doc.setSourceText(bytes);doc.version++;doc.isDirty=true;emitDocumentChange(doc,reason);
      expect(await evaluate(await settled())).toEqual(before);
    }
    if("omitted" in entry)omittedPointReceipts.add([entry.scope,entry.form,entry.to].join("/"));
    else if(!entry.absolute){
      const link=entry.from+"->"+entry.to;
      const scopes=pointConversionNativeReceipts.get(link)??new Set<string>();
      scopes.add(entry.scope);pointConversionNativeReceipts.set(link,scopes);
    }else absolutePointReceipts.add(absoluteReceipt);
  }finally{try{for(const sub of context?.subscriptions??[])sub.dispose();}finally{await rust.dispose();await rm(folder,{recursive:true,force:true});}}
},60000);


// Unlike the static direction table, this receipt is earned only after
// every registered test for that link has actually finished successfully.
afterAll(()=>{
  const expectedScopes=["example","module","namespace","root"];
  expect([...omittedPointReceipts].sort()).toEqual(["root","module"].flatMap(scope=>[
    ["offset(from: Base, dy: 4)","polar"],["offset(from: Base, dx: 3)","polar"],["offset(from: Base)","polar"],
    ["polar(from: Base, distance: 3)","offset"],["polar(from: Base, angle: 0)","offset"],["polar(from: Base)","offset"],
    ["offset(from: Base, dy: 4)","coordinate"],["offset(from: Base, dx: 3)","coordinate"],["offset(from: Base)","coordinate"],
    ["polar(from: Base, distance: 3)","coordinate"],["polar(from: Base, angle: 0)","coordinate"],["polar(from: Base)","coordinate"]
  ].map(([form,to])=>[scope,form,to].join("/"))).concat(["root","namespace","module","example"].flatMap(scope=>
    ["coordinate(x: 3)","coordinate(y: 4)","coordinate()"].flatMap(form=>["offset","polar"].map(to=>[scope,form,to].join("/"))))).sort());
  expect([...absolutePointReceipts].sort()).toEqual([
    "example/offset/exact/accept","example/polar/exact/accept","namespace/offset/exact/accept","namespace/polar/exact/accept",
    "root/offset/exact/accept","root/polar/exact/accept","root/polar/approximate/accept","root/polar/approximate/cancel"
  ].sort());
  const complete=new Set([...pointConversionNativeReceipts].flatMap(([direction,scopes])=>
    [...scopes].sort().join(",")===expectedScopes.join(",")?[direction]:[]));
  const inventory=pointConversionConstructionInventory(),ledger=completedPointConversionDirectionLedger;
  const receipt=new Map([[registeredPointConversionEvidence,complete]]);
  expect(()=>verifyPointConversionDirections(inventory,ledger,receipt,true)).not.toThrow();
  for(const missing of complete){
    const incomplete=new Set(complete);incomplete.delete(missing);
    expect(()=>verifyPointConversionDirections(inventory,ledger,new Map([[registeredPointConversionEvidence,incomplete]]),true))
      .toThrow("Missing point conversion proof "+missing);
  }
});

});

it("#2982 native Source diagnostics preserve a healthy saved Record during unrelated namespace failure",async()=>{
  const folder=await mkdtemp(join(tmpdir(),"issue-2982-source-"));
  const path=join(folder,"main.nui"),library=join(folder,"lib.nui");
  const textFor=(reference:string,start:string)=>[
    "nui 1","module M() {","  point Top=coordinate(x:0,y:0)","  point Bottom=coordinate(x:0,y:10)",
    "  namespace Guide {","    point P=between(start: Top,end: Bottom,ratio:0.7)","  }","  namespace Colored {",
    `    line Guide=polar(start: ${start},angle:0,length:10)`,`    point Mark=between(start: Top,end: ${reference},ratio:1)`,"  }","}",
    "example {",'  import "./lib.nui" as settings',"  const Opt:settings::Options=settings::Options()","  instance I=M()","}",""
  ].join("\n");
  await writeFile(library,"nui 1\nexport record Options(value:number=7)\n");
  const document=documentFor(path,`file://${path}`,textFor("Guide::P","<?>"));
  const registry=createOpenDocumentAnalysisRegistry({stagedRootScalarReferenceRoles:true});
  const host=createVscodeModuleMultiDocumentHost(registry,true);
  mocks.multiDocumentHost={
    diagnosticsStateFor:trackMock(vi.fn((candidate:TestDocument)=>host.diagnosticsStateFor(candidate as unknown as vscode.TextDocument))),
    onDiagnosticsChanged:trackMock(vi.fn())
  };
  let context:ReturnType<typeof contextFor>|undefined;
  const current=async()=>{
    let state:ReturnType<typeof host.diagnosticsStateFor>|undefined;
    await vi.waitFor(()=>{
      state=host.diagnosticsStateFor(document as unknown as vscode.TextDocument);
      expect(state.status).toBe("current");
      if(state.status==="current")expect(state.documentVersion).toBe(document.version);
    });
    if(state?.status!=="current"||state.owner!=="multi-document")throw Error("Missing native graph diagnostics");
    for(const listener of [...mocks.multiDocumentDiagnosticsListeners])listener(document.uri.toString());
    return state;
  };
  const diagnostics=()=>((mocks.diagnosticCollections.find(collection=>collection.name==="nuinuiCAD")?.entries.get(document.uri.toString())??[]) as vscode.Diagnostic[]);
  const edit=async(next:string)=>{document.setSourceText(next);document.version++;document.isDirty=true;emitDocumentChange(document);return current();};
  const invalid=async()=>{
    await current();
    const rows=diagnostics();
    expect(rows.some(row=>String(row.code).includes("record-type-undefined")||String(row.code).includes("record-constructor-undefined"))).toBe(false);
    const cause=rows.find(row=>row.severity===0&&document.getText().split("\n")[row.range.start.line]?.includes("point Mark"));
    expect(cause).toBeDefined();
  };
  try{
    context=setup(false,null,[document],undefined,()=>{registry.start();host.start();},
      (context,focus)=>{context.subscriptions.push(registry);activate(context,focus,registry);});
    await invalid();
    await edit(textFor("Guide::P","Top"));await invalid();
    const draft=await edit(textFor("::Guide::P","<?>"));
    expect(draft.snapshot.compiled?.unassignedReferenceDraft).toBeDefined();
    expect(diagnostics().some(row=>String(row.code).includes("record-type-undefined")||String(row.code).includes("record-constructor-undefined"))).toBe(false);
    const valid=await edit(textFor("::Guide::P","Top"));
    expect(valid.snapshot.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
    expect(diagnostics().filter(row=>row.severity===0)).toEqual([]);
  }finally{
    for(const subscription of context?.subscriptions??[])subscription.dispose();
    host.dispose();await rm(folder,{recursive:true,force:true});
  }
});

it("#2203 S1 production local registered exported point member uses exact native Rust values",async()=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2203-native-")));
  const path=join(folder,"root.nui");
  const lines=["nui 1","module M(x:number){","  point Marker=coordinate(x:x,y:4)","  export {Marker}","}",
    "instance First=M(x:3)","instance Second=M(x:7)","point A=from(source:First.Marker)","point B=from(source:Second.Marker)"];
  const source=lines.join("\n"),document=documentFor(path,`file://${path}`,source);document.languageId="nui";
  const editor=editorFor(document),binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  const requests=trackMock(vi.fn(rust.evaluateInput));
  const pickers:Array<{items:readonly vscode.QuickPickItem[];selectedItems:readonly vscode.QuickPickItem[];accept?:()=>unknown}>=[];
  try{
    await writeFile(path,source);
    mocks.evaluateRust=input=>requests(input);
    mocks.createEvaluationResultPicker=()=>{
      const picker={items:[] as readonly vscode.QuickPickItem[],selectedItems:[] as readonly vscode.QuickPickItem[],accept:undefined as (()=>unknown)|undefined,
        show:trackMock(vi.fn()),hide:trackMock(vi.fn()),dispose:trackMock(vi.fn()),onDidAccept:(listener:()=>unknown)=>{picker.accept=listener;return disposable();},onDidHide:()=>disposable()};
      pickers.push(picker);return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    setup(false,editor,[document],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    await vi.waitFor(()=>expect(host?.diagnosticsStateFor(document as unknown as vscode.TextDocument)).toMatchObject({status:"current",owner:"local"}));
    requests.mockClear();mocks.writeReferenceClipboard.mockClear();
    const run=commandHandlerFor("nuinuiCAD.showEvaluationResult")!;
    const show=async(offset:number)=>{const position=document.positionAt(offset);editor.selection={active:position,anchor:position,start:position,end:position};await run();return pickers.at(-1)!;};
    expect((await show(source.indexOf("First.Marker"))).items.map(row=>row.label)).toEqual(["Close"]);
    expect(requests).not.toHaveBeenCalled();
    for(const [name,x] of [["First",3],["Second",7]] as const){
      const at=source.indexOf(`${name}.Marker`)+name.length+1;
      const before=requests.mock.calls.length,copyCount=mocks.writeReferenceClipboard.mock.calls.length;
      const picker=await show(at+1);
      expect(picker.items.map(row=>[row.label,row.description])).toEqual([[`(${x}, 4)`,"= Coordinates"],[String(x),"= x"],["4","= y"]]);
      expect(requests).toHaveBeenCalledTimes(before+1);
      expect(requests.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copyCount);
      picker.selectedItems=[picker.items[0]!];await picker.accept?.();
      expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copyCount+1);
      expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(`(${x}, 4)`);
    }
    expect(document.getText()).toBe(source);expect(editor.edit).not.toHaveBeenCalled();
  }finally{await rust.dispose();await rm(folder,{recursive:true,force:true});}
},30_000);

it.each(["segment","from"] as const)("#2215 S1 registered graph direct public point %s",async form=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2215-native-")));
  const path=join(folder,"root.nui"),dependency=join(folder,"left.nui"),other=join(folder,"right.nui");
  const library=["nui 1","export module Mark(x:number){","  point Marker=coordinate(x:x,y:4)","  export {Marker}","}",
    "export module Broken(){","  point Marker=coordinate(x:3,y:4)","  point Bad=coordinate(x:1/0,y:0)","  export {Marker}","}"].join("\n");
  const read=(name:string,reference:string,end=false)=>form==="from"?"point "+name+"=from(source:"+reference+")":
    "line "+name+"=segment(start:"+(end?"(0,0)":reference)+",end:"+(end?reference:"(0,0)")+")";
  const source=["nui 1",'import "./left.nui" as l','import "./right.nui" as r',
    "instance First=l::Mark(x:3)","instance Second=r::Mark(x:7)","instance Broken=l::Broken()",
    read("A","First.Marker"),read("B","Second.Marker",true),read("Failed","Broken.Marker")].join("\n");
  const document=documentFor(path,`file://${path}`,source);document.languageId="nui";
  const editor=editorFor(document),binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  const requests=trackMock(vi.fn(rust.evaluateInput));
  let fail=false,drift=false;
  const pickers:Array<{items:readonly vscode.QuickPickItem[];selectedItems:readonly vscode.QuickPickItem[];accept?:()=>unknown;dismiss?:()=>unknown}>=[];
  try{
    await writeFile(path,source);await writeFile(dependency,library);await writeFile(other,library);
    mocks.evaluateRust=async input=>{
      const result=await requests(input);
      if(fail)throw Error("Rust unavailable");
      if(drift)await writeFile(dependency,library+"\n// changed after dispatch");
      return result;
    };
    mocks.createEvaluationResultPicker=()=>{
      const picker={items:[] as readonly vscode.QuickPickItem[],selectedItems:[] as readonly vscode.QuickPickItem[],accept:undefined as (()=>unknown)|undefined,dismiss:undefined as (()=>unknown)|undefined,
        show:trackMock(vi.fn()),hide:trackMock(vi.fn()),dispose:trackMock(vi.fn()),onDidAccept:(listener:()=>unknown)=>{picker.accept=listener;return disposable();},onDidHide:(listener:()=>unknown)=>{picker.dismiss=listener;return disposable();}};
      pickers.push(picker);return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    setup(false,editor,[document],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    await vi.waitFor(()=>expect(host?.diagnosticsStateFor(document as unknown as vscode.TextDocument)).toMatchObject({status:"current",owner:"multi-document"}));
    requests.mockClear();mocks.writeReferenceClipboard.mockClear();
    const run=commandHandlerFor("nuinuiCAD.showEvaluationResult")!;
    const show=async(offset:number)=>{const position=document.positionAt(offset);editor.selection={active:position,anchor:position,start:position,end:position};await run();return pickers.at(-1)!;};
    const at=(name:string)=>source.indexOf(name+".Marker")+name.length+1;
    const close=async(offset:number)=>expect((await show(offset)).items.map(row=>row.label)).toEqual(["Close"]);
    await close(source.indexOf("First.Marker"));await close(at("First")-1);
    expect(requests).not.toHaveBeenCalled();
    for(const [name,x] of [["First",3],["Second",7]] as const){
      for(const [row,value] of [`(${x}, 4)`,String(x),"4"].entries()){
        const before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
        const picker=await show(at(name)+row);
        expect(picker.items.map(item=>[item.label,item.description])).toEqual([[`(${x}, 4)`,"= Coordinates"],[String(x),"= x"],["4","= y"]]);
        expect(requests).toHaveBeenCalledTimes(before+1);expect(requests.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
        picker.selectedItems=[picker.items[row]!];await picker.accept?.();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies+1);
        expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(value);
      }
    }
    const count=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
    await writeFile(other,library+"\n// drift before dispatch");
    await close(at("First"));expect(requests).toHaveBeenCalledTimes(count);
    await writeFile(other,library);
    fail=true;await close(at("First"));fail=false;expect(requests).toHaveBeenCalledTimes(count+1);
    drift=true;await close(at("First"));drift=false;expect(requests).toHaveBeenCalledTimes(count+2);
    await writeFile(dependency,library);
    const stale=await show(at("First"));expect(stale.items[0]?.label).toBe("(3, 4)");
    stale.selectedItems=stale.items.slice(0,1);await writeFile(dependency,library+"\n// drift before accept");await stale.accept?.();
    expect(requests).toHaveBeenCalledTimes(count+3);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    await writeFile(dependency,library);
    await close(at("Broken"));expect(requests).toHaveBeenCalledTimes(count+4);
    const cancelled=await show(at("First"));expect(cancelled.items[0]?.label).toBe("(3, 4)");
    await cancelled.dismiss?.();expect(requests).toHaveBeenCalledTimes(count+5);
    expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);expect(document.getText()).toBe(source);expect(editor.edit).not.toHaveBeenCalled();
  }finally{await rust.dispose();await rm(folder,{recursive:true,force:true});}
},30_000);

it.each([false,true])("#2213 S1/S2/S3/S4/S5/S6/S7/S8/S9/S10/S11/S12/S13/S14 registered graph immutable point, alias, literal line/path value-if, coalesce and match names (saved instance=%s)",async ordered=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2213-native-")));
  const path=join(folder,"root.nui"),dependency=join(folder,"parts.nui");
  const library="nui 1\nexport module Mark(){\n  point P=coordinate(x:1,y:2)\n}\n";
  const source=["nui 1",'import "./parts.nui" as lib',...(ordered?["instance Part=lib::Mark()"]:[]),
    "const Saved:point=coordinate(x:3,y:4)","const Twin:point=coordinate(x:3,y:4)",
    "point A=coordinate(x:0,y:0)","point B=coordinate(x:100,y:40)","const Mid:point=between(start:A,end:B,ratio:0.25)",
    "namespace N {","  const Saved:point=coordinate(x:8,y:9)","  const NestedAlias:point=Saved","}",
    "const Alias:point=Saved","const Deep:point=Alias","const DrawAlias:point=A","const Failed:point=coordinate(x:1/0,y:4)","const FailedAlias:point=Failed",
    "const Rail:line=segment(","  start:(-3,2),","  end:(5,2)",")",
    "const Trace:path=polyline(","  points:[(-3,2),(2,2),(2,8)]",")",
    "namespace Shape {","  const Rail:line=segment(start:(6,7),end:(6,11))","  const Trace:path=polyline(points:[(1,2),(1,5),(6,5)],closed:false)","  const NestedLine:line=Rail","  const NestedPath:path=Trace","  const NestedPathChain:path=NestedPath","}",
    "const AliasLine:line=Rail","const AliasPath:path=Trace","const ChainLine:line=AliasLine","const ChainLineLong:line=ChainLine","const ChainPath:path=AliasPath","const ChainPathLong:path=ChainPath","const Dynamic:line=segment(start:(1+2,2),end:(5,2))","const Closed:path=polyline(points:[(0,0),(3,0),(3,4)],closed:true)",
    "const ClosedBox:path=polyline(points:[(0,0),(3,0),(3,4),(0,4)],closed:true)",
    "namespace ClosedShape {","  const ClosedBox:path=polyline(points:[(6,7),(8,7),(8,10),(6,10)],closed:true)","  const NestedClosedAlias:path=ClosedBox","  const NestedClosedChain:path=NestedClosedAlias","}",
    "const Flat:line=segment(start:(0,0),end:(0,0))","const BadHop:line=Dynamic","const BadChain:line=BadHop","const ClosedHop:path=Closed","const ClosedChain:path=ClosedHop","const ClosedBoxAlias:path=ClosedBox","const ClosedBoxChain:path=ClosedBoxAlias",
    "const Round:path=arc(center:(0,0),radius:10,start:0,end:90)",
    "const TwinRound:path=arc(center:(0,0),radius:10,start:0,end:90,direction:@counterclockwise)",
    "namespace ArcShape {","  const Round:path=arc(center:(6,7),radius:5,start:90,end:180)","}",
    "const ArcAlias:path=Round","const ArcDynamic:path=arc(center:(0,0),radius:1+2,start:0,end:90)",
    "const ArcClock:path=arc(center:(0,0),radius:10,start:0,end:90,direction:@clockwise)",
    "const ArcHalf:path=arc(center:(0,0),radius:10,start:0,end:180)",
    "const BezierRail:path=bezier(start:(0,0),end:(10,0),startAngle:0,startLength:3,endAngle:0,endLength:3)",
    "const BezierTwin:path=bezier(start:(0,0),end:(10,0),startAngle:0,startLength:3,endAngle:0,endLength:3)",
    "namespace BezierShape {","  const BezierRail:path=bezier(start:(6,7),end:(6,11),startAngle:90,startLength:1,endAngle:90,endLength:1)","}",
    "const BezierBow:path=bezier(start:(0,0),end:(6,0),startAngle:45,startLength:2.8284271247461903,endAngle:-45,endLength:2.8284271247461903)",
    "const BezierAlias:path=BezierRail","const BezierDynamic:path=bezier(start:(0,0),end:(10,0),startAngle:0,startLength:1+2,endAngle:0,endLength:3)",
    "const BezierFlat:path=bezier(start:(0,0),end:(0,0),startAngle:0,startLength:3,endAngle:0,endLength:3)",
    "const PolarRail:line=polar(start:(0,0),angle:0,length:10)",
    "const PolarTwin:line=polar(start:(0,0),angle:0,length:10)",
    "namespace PolarShape {","  const PolarRail:line=polar(start:(6,7),angle:90,length:4)","}",
    "const PolarDown:line=polar(start:(-3,2),angle:-90,length:6)",
    "const PolarAlias:line=PolarRail","const PolarDynamic:line=polar(start:(0,0),angle:0,length:1+2)",
    "const PolarZero:line=polar(start:(0,0),angle:0,length:0)",
    "const PolarDefaultAngle:line=polar(start:(2,3),length:5)","const PolarDefaultLength:line=polar(start:(2,3),angle:90)",
    "const PolarAsPath:path=polar(start:(2,3),angle:0,length:5)",
    "const LiteralOffset:point=offset(from:(4,6),dx:5,dy:-2)","const LiteralOffsetTwin:point=offset(from:(4,6),dx:5,dy:-2)",
    "namespace OffsetShape {","  const LiteralOffset:point=offset(from:(8,9),dx:5,dy:-2)","}",
    "const OffsetDefaultDy:point=offset(from:(4,6),dx:5)","const OffsetDefaultDx:point=offset(from:(4,6),dy:-2)",
    "const OffsetDynamic:point=offset(from:(4,6),dx:2+3,dy:-2)","const OffsetDynamicFrom:point=offset(from:(4+0,6),dx:5,dy:-2)",
    "const OffsetNamed:point=offset(from:A,dx:5,dy:-2)","const OffsetAlias:point=LiteralOffset",
    "const IfPoint:point=if(true){coordinate(x:1,y:2)}else{coordinate(x:7,y:8)}",
    "const IfOther:point=if(false){coordinate(x:1,y:2)}else{coordinate(x:-7,y:8)}",
    "const MaybeSome:point?=if(true){coordinate(x:3,y:4)}else{none}",
    "const MaybeNone:point?=if(false){coordinate(x:3,y:4)}else{none}",
    "const OmitSome:point?=if(true){coordinate(x:5,y:6)}",
    "const OmitNone:point?=if(false){coordinate(x:5,y:6)}",
    "const Fallback:point=MaybeNone ?? coordinate(x:9,y:10)",
    "const Present:point=MaybeSome ?? coordinate(x:90,y:99)",
    "const OmittedFallback:point=OmitNone ?? coordinate(x:-3,y:4)",
    "const BadCoalesce:point=MaybeNone ?? coordinate(x:1+2,y:4)",
    "const Side:choice(left,right)=@right","const OtherSide:choice(left,right)=@left",
    "const MatchPoint:point=match Side { @left=>coordinate(x:1,y:2) @right=>coordinate(x:3,y:4) }",
    "const MatchOther:point=match OtherSide { @right=>coordinate(x:3,y:4) @left=>coordinate(x:-7,y:8) }",
    "const MatchDynamic:point=match Side { @left=>coordinate(x:1/0,y:2) @right=>coordinate(x:3,y:4) }",
    "const WideSide:choice(left,right,center)=@center",
    "const MatchWide:point=match WideSide { @left=>coordinate(x:1,y:2) @right=>coordinate(x:3,y:4) @center=>coordinate(x:5,y:6) }",
    "const Flag:boolean=true","const DynamicIf:point=if(Flag){coordinate(x:1,y:2)}else{coordinate(x:7,y:8)}",
    "const OtherBranch:point=if(true){Saved}else{coordinate(x:7,y:8)}",
    "const OptionalBoth:point?=if(true){coordinate(x:1,y:2)}else{coordinate(x:7,y:8)}",
    "namespace Guard {","  const NamespaceIf:point=if(true){coordinate(x:1,y:2)}else{coordinate(x:7,y:8)}","}",
    ...(ordered?["point Consumer=from(source:Deep)","line RailRead=from(source:Rail)","path TraceRead=from(source:Trace)"]:[])].join("\n");
  const document=documentFor(path,`file://${path}`,source);document.languageId="nui";
  const editor=editorFor(document),binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  const requests=trackMock(vi.fn(rust.evaluateInput));
  let fail=false,drift=false;
  const pickers:Array<{items:readonly vscode.QuickPickItem[];selectedItems:readonly vscode.QuickPickItem[];accept?:()=>unknown;dismiss?:()=>unknown}>=[];
  try{
    await writeFile(path,source);await writeFile(dependency,library);
    mocks.evaluateRust=async input=>{
      const result=await requests(input);
      if(fail)throw Error("Rust unavailable");
      if(drift)await writeFile(dependency,library+"// changed during evaluation\n");
      return result;
    };
    mocks.createEvaluationResultPicker=()=>{
      const picker={items:[] as readonly vscode.QuickPickItem[],selectedItems:[] as readonly vscode.QuickPickItem[],
        accept:undefined as (()=>unknown)|undefined,dismiss:undefined as (()=>unknown)|undefined,
        show:trackMock(vi.fn()),hide:trackMock(vi.fn()),dispose:trackMock(vi.fn()),
        onDidAccept:(listener:()=>unknown)=>{picker.accept=listener;return disposable();},
        onDidHide:(listener:()=>unknown)=>{picker.dismiss=listener;return disposable();}};
      pickers.push(picker);return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    setup(false,editor,[document],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    await vi.waitFor(()=>expect(host?.diagnosticsStateFor(document as unknown as vscode.TextDocument)).toMatchObject({status:"current",owner:"multi-document"}));
    requests.mockClear();mocks.writeReferenceClipboard.mockClear();
    const run=commandHandlerFor("nuinuiCAD.showEvaluationResult")!;
    const show=async(offset:number)=>{const position=document.positionAt(offset);editor.selection={active:position,anchor:position,start:position,end:position};await run();return pickers.at(-1)!;};
    const close=async(offset:number)=>expect((await show(offset)).items.map(row=>row.label)).toEqual(["Close"]);
    const first=source.indexOf("const Saved:")+6,mid=source.indexOf("const Mid:")+6,nested=source.lastIndexOf("const Saved:")+6;
    const alias=source.indexOf("const Alias:")+6,deep=source.indexOf("const Deep:")+6,drawAlias=source.indexOf("const DrawAlias:")+6,nestedAlias=source.indexOf("const NestedAlias:")+6;
    await close(source.indexOf("=Saved",alias)+1);
    await close(source.indexOf("coordinate(x:3"));await close(first-1);expect(requests).not.toHaveBeenCalled();
    const nameOffset=(name:string)=>source.indexOf("const "+name+":")+6;
    const ifPoint=nameOffset("IfPoint"),ifOther=nameOffset("IfOther"),maybeSome=nameOffset("MaybeSome"),omitSome=nameOffset("OmitSome");
    for(const [offset,x,y] of [[nameOffset("LiteralOffset"),9,4],[nameOffset("LiteralOffsetTwin"),9,4],
      [source.lastIndexOf("const LiteralOffset:")+6,13,7],[first,3,4],[mid,25,10],[nested,8,9],[alias,3,4],[deep,3,4],[drawAlias,0,0],[nestedAlias,8,9],
      [ifPoint,1,2],[ifOther,-7,8],[maybeSome,3,4],[omitSome,5,6],
      [nameOffset("Fallback"),9,10],[nameOffset("Present"),3,4],[nameOffset("OmittedFallback"),-3,4],[nameOffset("MatchPoint"),3,4],[nameOffset("MatchOther"),-7,8]] as const){
      for(const [index,value] of [`(${x}, ${y})`,String(x),String(y)].entries()){
        const before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
        const picker=await show(offset+index);
        expect(picker.items.map(item=>[item.label,item.description])).toEqual([[`(${x}, ${y})`,"= Coordinates"],[String(x),"= x"],[String(y),"= y"]]);
        expect(requests).toHaveBeenCalledTimes(before+1);expect(requests.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
        picker.selectedItems=[picker.items[index]!];await picker.accept?.();expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies+1);
        expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(value);
      }
    }
    const offsetCount=requests.mock.calls.length,offsetCopies=mocks.writeReferenceClipboard.mock.calls.length;
    for(const name of ["OffsetDefaultDy","OffsetDefaultDx","OffsetDynamic","OffsetDynamicFrom","OffsetNamed","OffsetAlias"])await close(nameOffset(name));
    await close(source.indexOf("offset(from:",nameOffset("LiteralOffset")));
    expect(requests).toHaveBeenCalledTimes(offsetCount);
    await writeFile(dependency,library+"// offset drift before dispatch\n");await close(nameOffset("LiteralOffset"));
    expect(requests).toHaveBeenCalledTimes(offsetCount);await writeFile(dependency,library);
    fail=true;await close(nameOffset("LiteralOffset"));fail=false;
    drift=true;await close(nameOffset("LiteralOffsetTwin"));drift=false;await writeFile(dependency,library);
    expect(requests).toHaveBeenCalledTimes(offsetCount+2);
    const staleOffset=await show(nameOffset("LiteralOffset"));expect(staleOffset.items[0]?.label).toBe("(9, 4)");staleOffset.selectedItems=staleOffset.items.slice(0,1);
    await writeFile(dependency,library+"// offset drift before accept\n");await staleOffset.accept?.();await writeFile(dependency,library);
    const cancelOffset=await show(nameOffset("LiteralOffsetTwin"));expect(cancelOffset.items[0]?.label).toBe("(9, 4)");await cancelOffset.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(offsetCount+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(offsetCopies);
    const ifCount=requests.mock.calls.length,ifCopies=mocks.writeReferenceClipboard.mock.calls.length;
    for(const name of ["DynamicIf","OtherBranch","OptionalBoth","NamespaceIf","BadCoalesce","MatchDynamic","MatchWide"])await close(nameOffset(name));
    await close(ifPoint-1);await close(source.indexOf("MaybeNone ??",nameOffset("Fallback")));await close(source.indexOf("match Side",nameOffset("MatchPoint")));
    expect(requests).toHaveBeenCalledTimes(ifCount);
    await close(nameOffset("MaybeNone"));await close(nameOffset("OmitNone"));
    expect(requests).toHaveBeenCalledTimes(ifCount+2);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(ifCopies);
    await writeFile(dependency,library+"// value-if drift before dispatch\n");await close(ifPoint);
    expect(requests).toHaveBeenCalledTimes(ifCount+2);await writeFile(dependency,library);
    fail=true;await close(ifOther);fail=false;expect(requests).toHaveBeenCalledTimes(ifCount+3);
    drift=true;await close(maybeSome);drift=false;await writeFile(dependency,library);expect(requests).toHaveBeenCalledTimes(ifCount+4);
    const staleIf=await show(ifPoint);expect(staleIf.items[0]?.label).toBe("(1, 2)");staleIf.selectedItems=staleIf.items.slice(0,1);
    await writeFile(dependency,library+"// if drift before accept\n");await staleIf.accept?.();await writeFile(dependency,library);
    const cancelIf=await show(omitSome);expect(cancelIf.items[0]?.label).toBe("(5, 6)");await cancelIf.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(ifCount+6);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(ifCopies);
    const coalesceCount=requests.mock.calls.length,coalesceCopies=mocks.writeReferenceClipboard.mock.calls.length;
    await writeFile(dependency,library+"// coalesce drift before dispatch\n");await close(nameOffset("Fallback"));
    expect(requests).toHaveBeenCalledTimes(coalesceCount);await writeFile(dependency,library);
    fail=true;await close(nameOffset("Present"));fail=false;expect(requests).toHaveBeenCalledTimes(coalesceCount+1);
    drift=true;await close(nameOffset("OmittedFallback"));drift=false;await writeFile(dependency,library);expect(requests).toHaveBeenCalledTimes(coalesceCount+2);
    const staleCoalesce=await show(nameOffset("Fallback"));expect(staleCoalesce.items[0]?.label).toBe("(9, 10)");staleCoalesce.selectedItems=staleCoalesce.items.slice(0,1);
    await writeFile(dependency,library+"// coalesce drift before accept\n");await staleCoalesce.accept?.();await writeFile(dependency,library);
    const cancelCoalesce=await show(nameOffset("Present"));expect(cancelCoalesce.items[0]?.label).toBe("(3, 4)");await cancelCoalesce.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(coalesceCount+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(coalesceCopies);
    const matchCount=requests.mock.calls.length,matchCopies=mocks.writeReferenceClipboard.mock.calls.length;
    await writeFile(dependency,library+"// match drift before dispatch\n");await close(nameOffset("MatchPoint"));
    expect(requests).toHaveBeenCalledTimes(matchCount);await writeFile(dependency,library);
    fail=true;await close(nameOffset("MatchOther"));fail=false;expect(requests).toHaveBeenCalledTimes(matchCount+1);
    drift=true;await close(nameOffset("MatchPoint"));drift=false;await writeFile(dependency,library);expect(requests).toHaveBeenCalledTimes(matchCount+2);
    const staleMatch=await show(nameOffset("MatchOther"));expect(staleMatch.items[0]?.label).toBe("(-7, 8)");staleMatch.selectedItems=staleMatch.items.slice(0,1);
    await writeFile(dependency,library+"// match drift before accept\n");await staleMatch.accept?.();await writeFile(dependency,library);
    const cancelMatch=await show(nameOffset("MatchPoint"));expect(cancelMatch.items[0]?.label).toBe("(3, 4)");await cancelMatch.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(matchCount+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(matchCopies);
    const rail=source.indexOf("const Rail:")+6,trace=source.indexOf("const Trace:")+6,
      shadowRail=source.lastIndexOf("const Rail:")+6,shadowTrace=source.lastIndexOf("const Trace:")+6;
    const lineFields=["= Line length","= Start point","= End point","= Start angle","= End angle"],
      pathFields=["= Path length","= Start point","= End point","= Closed","= Start angle","= End angle"];
    for(const [offset,values,fields] of [
      [rail,["8","(-3, 2)","(5, 2)","0","180"],lineFields],
      [trace,["11","(-3, 2)","(2, 8)","false","0","270"],pathFields],
      [shadowRail,["4","(6, 7)","(6, 11)","90","270"],lineFields],
      [shadowTrace,["8","(1, 2)","(6, 5)","false","90","180"],pathFields],
      [nameOffset("AliasLine"),["8","(-3, 2)","(5, 2)","0","180"],lineFields],
      [nameOffset("AliasPath"),["11","(-3, 2)","(2, 8)","false","0","270"],pathFields],
      [nameOffset("NestedLine"),["4","(6, 7)","(6, 11)","90","270"],lineFields],
      [nameOffset("NestedPath"),["8","(1, 2)","(6, 5)","false","90","180"],pathFields],
      [nameOffset("ChainLine"),["8","(-3, 2)","(5, 2)","0","180"],lineFields],
      [nameOffset("ChainLineLong"),["8","(-3, 2)","(5, 2)","0","180"],lineFields],
      [nameOffset("ChainPathLong"),["11","(-3, 2)","(2, 8)","false","0","270"],pathFields],
      [nameOffset("NestedPathChain"),["8","(1, 2)","(6, 5)","false","90","180"],pathFields],
      [nameOffset("Closed"),["12","(0, 0)","(0, 0)","true","0","53.13010235415598"],pathFields],
      [nameOffset("ClosedBox"),["14","(0, 0)","(0, 0)","true","0","90"],pathFields],
      [source.lastIndexOf("const ClosedBox:")+6,["10","(6, 7)","(6, 7)","true","0","90"],pathFields],
      [nameOffset("ClosedHop"),["12","(0, 0)","(0, 0)","true","0","53.13010235415598"],pathFields],
      [nameOffset("ClosedChain"),["12","(0, 0)","(0, 0)","true","0","53.13010235415598"],pathFields],
      [nameOffset("ClosedBoxChain"),["14","(0, 0)","(0, 0)","true","0","90"],pathFields],
      [nameOffset("NestedClosedChain"),["10","(6, 7)","(6, 7)","true","0","90"],pathFields]
    ] as const){
      for(let i=0;i<values.length;i++){
        const before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
        const picker=await show(offset+Math.min(i,source.indexOf(":",offset)-offset));
        const labels=picker.items.map(item=>item.label),triangle=[nameOffset("Closed"),nameOffset("ClosedHop"),nameOffset("ClosedChain")].includes(offset);
        if(triangle){
          expect(labels.slice(0,5)).toEqual([values[0]+" mm",...values.slice(1,5)]);
          expect(labels).toHaveLength(6);expect(Number(labels[5])).toBeCloseTo(Math.atan2(4,3)*180/Math.PI,10);
        }else expect(labels).toEqual([values[0]+" mm",...values.slice(1)]);
        expect(picker.items.map(item=>item.description)).toEqual(fields);
        expect(requests).toHaveBeenCalledTimes(before+1);expect(requests.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
        picker.selectedItems=[picker.items[i]!];await picker.accept?.();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies+1);
        expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(triangle&&i===5?labels[5]:values[i]);
      }
    }
    const arcFields=["= Arc length","= Radius","= Center point","= Start point","= End point","= Start angle","= End angle","= Sweep angle","= Start radius angle","= End radius angle"];
    const arcRoot=[String(Math.PI*5),"10","(0, 0)","(10, 0)",`(${Math.cos(Math.PI/2)*10}, 10)`,"90","0","90","0","90"];
    const arcNested=[String(Math.PI*2.5),"5","(6, 7)","(6, 12)","(1, 7.000000000000001)","180","90","90","90","180"];
    for(const [offset,values] of [[nameOffset("Round"),arcRoot],[nameOffset("TwinRound"),arcRoot],[source.lastIndexOf("const Round:")+6,arcNested]] as const){
      for(let i=0;i<values.length;i++){
        const before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
        const picker=await show(offset+Math.min(i,source.indexOf(":",offset)-offset));
        expect(picker.items.map(item=>item.label)).toEqual([values[0]+" mm",...values.slice(1)]);
        expect(picker.items.map(item=>item.description)).toEqual(arcFields);
        expect(requests).toHaveBeenCalledTimes(before+1);expect(requests.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
        picker.selectedItems=[picker.items[i]!];await picker.accept?.();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies+1);
        expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(values[i]);
      }
    }
    const arcCount=requests.mock.calls.length,arcCopies=mocks.writeReferenceClipboard.mock.calls.length;
    for(const name of ["ArcAlias","ArcDynamic","ArcClock","ArcHalf"])await close(nameOffset(name));
    await close(source.indexOf("arc(center:",nameOffset("Round")));
    await writeFile(dependency,library+"// arc drift before dispatch\n");await close(nameOffset("Round"));
    expect(requests).toHaveBeenCalledTimes(arcCount);await writeFile(dependency,library);
    fail=true;await close(nameOffset("Round"));fail=false;expect(requests).toHaveBeenCalledTimes(arcCount+1);
    drift=true;await close(nameOffset("TwinRound"));drift=false;await writeFile(dependency,library);expect(requests).toHaveBeenCalledTimes(arcCount+2);
    const staleArc=await show(nameOffset("Round"));expect(staleArc.items[0]?.label).toBe(arcRoot[0]+" mm");staleArc.selectedItems=staleArc.items.slice(0,1);
    await writeFile(dependency,library+"// arc drift before accept\n");await staleArc.accept?.();await writeFile(dependency,library);
    const cancelledArc=await show(nameOffset("TwinRound"));expect(cancelledArc.items[0]?.label).toBe(arcRoot[0]+" mm");await cancelledArc.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(arcCount+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(arcCopies);
    const curveFields=["= Curve length","= Start point","= End point","= Start angle","= End angle"];
    for(const [offset,expectedLength,start,end,sa,ea] of [
      [nameOffset("BezierRail"),10,"(0, 0)","(10, 0)",0,180],
      [nameOffset("BezierTwin"),10,"(0, 0)","(10, 0)",0,180],
      [source.lastIndexOf("const BezierRail:")+6,4,"(6, 7)","(6, 11)",90,270],
      [nameOffset("BezierBow"),3*(Math.SQRT2+Math.asinh(1)),"(0, 0)","(6, 0)",45,135]
    ] as const){
      for(let i=0;i<curveFields.length;i++){
        const before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
        const picker=await show(offset+Math.min(i,source.indexOf(":",offset)-offset));
        const labels=picker.items.map(item=>item.label);
        expect(labels).toHaveLength(5);expect(labels[0]).toMatch(/ mm$/);expect(Number(labels[0]!.slice(0,-3))).toBeCloseTo(expectedLength,2);
        expect(labels.slice(1,3)).toEqual([start,end]);expect(Number(labels[3])).toBeCloseTo(sa,10);expect(Number(labels[4])).toBeCloseTo(ea,10);
        expect(picker.items.map(item=>item.description)).toEqual(curveFields);
        expect(requests).toHaveBeenCalledTimes(before+1);expect(requests.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
        picker.selectedItems=[picker.items[i]!];await picker.accept?.();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies+1);
        expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(i===0?labels[0]!.slice(0,-3):labels[i]);
      }
    }
    const curveCount=requests.mock.calls.length,curveCopies=mocks.writeReferenceClipboard.mock.calls.length;
    for(const name of ["BezierAlias","BezierDynamic","BezierFlat"])await close(nameOffset(name));
    await close(source.indexOf("bezier(start:",nameOffset("BezierRail")));
    await writeFile(dependency,library+"// bezier drift before dispatch\n");await close(nameOffset("BezierRail"));
    expect(requests).toHaveBeenCalledTimes(curveCount);await writeFile(dependency,library);
    fail=true;await close(nameOffset("BezierRail"));fail=false;expect(requests).toHaveBeenCalledTimes(curveCount+1);
    drift=true;await close(nameOffset("BezierTwin"));drift=false;await writeFile(dependency,library);expect(requests).toHaveBeenCalledTimes(curveCount+2);
    const staleCurve=await show(nameOffset("BezierRail"));expect(staleCurve.items[0]?.label).toBe("10 mm");staleCurve.selectedItems=staleCurve.items.slice(0,1);
    await writeFile(dependency,library+"// bezier drift before accept\n");await staleCurve.accept?.();await writeFile(dependency,library);
    const cancelledCurve=await show(nameOffset("BezierTwin"));expect(cancelledCurve.items[0]?.label).toBe("10 mm");await cancelledCurve.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(curveCount+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(curveCopies);
    for(const [offset,expected] of [
      [nameOffset("PolarRail"),["10 mm","(0, 0)","(10, 0)","0","180"]],
      [nameOffset("PolarTwin"),["10 mm","(0, 0)","(10, 0)","0","180"]],
      [source.lastIndexOf("const PolarRail:")+6,["4 mm","(6, 7)","(6, 11)","90","270"]],
      [nameOffset("PolarDown"),["6 mm","(-3, 2)","(-3, -4)","270","90"]]
    ] as const){
      for(let i=0;i<lineFields.length;i++){
        const before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
        const picker=await show(offset+Math.min(i,source.indexOf(":",offset)-offset));
        const labels=picker.items.map(item=>item.label);
        // Native trigonometry retains its raw floating-point precision.
        expect(labels.slice(0,2)).toEqual(expected.slice(0,2));expect(labels.slice(3)).toEqual(expected.slice(3));
        const pair=(label:string)=>label.slice(1,-1).split(",").map(Number);
        expect(pair(labels[2]!)).toEqual(pair(expected[2]).map(n=>expect.closeTo(n,12)));
        expect(picker.items.map(item=>item.description)).toEqual(lineFields);
        expect(requests).toHaveBeenCalledTimes(before+1);expect(requests.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
        picker.selectedItems=[picker.items[i]!];await picker.accept?.();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies+1);
        expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(i===0?labels[0]!.slice(0,-3):labels[i]);
      }
    }
    const polarCount=requests.mock.calls.length,polarCopies=mocks.writeReferenceClipboard.mock.calls.length;
    for(const name of ["PolarAlias","PolarDynamic","PolarZero","PolarDefaultAngle","PolarDefaultLength","PolarAsPath"])await close(nameOffset(name));
    await close(source.indexOf("polar(start:",nameOffset("PolarRail")));
    await writeFile(dependency,library+"// polar drift before dispatch\n");await close(nameOffset("PolarRail"));
    expect(requests).toHaveBeenCalledTimes(polarCount);await writeFile(dependency,library);
    fail=true;await close(nameOffset("PolarRail"));fail=false;expect(requests).toHaveBeenCalledTimes(polarCount+1);
    drift=true;await close(nameOffset("PolarTwin"));drift=false;await writeFile(dependency,library);expect(requests).toHaveBeenCalledTimes(polarCount+2);
    const stalePolar=await show(nameOffset("PolarRail"));expect(stalePolar.items[0]?.label).toBe("10 mm");stalePolar.selectedItems=stalePolar.items.slice(0,1);
    await writeFile(dependency,library+"// polar drift before accept\n");await stalePolar.accept?.();await writeFile(dependency,library);
    const cancelledPolar=await show(nameOffset("PolarTwin"));expect(cancelledPolar.items[0]?.label).toBe("10 mm");await cancelledPolar.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(polarCount+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(polarCopies);
    const invalidCount=requests.mock.calls.length;
    for(const name of ["Dynamic","Flat","BadChain"])await close(source.indexOf("const "+name+":")+6);
    await close(rail-1);
    expect(requests).toHaveBeenCalledTimes(invalidCount);
    const lineCount=requests.mock.calls.length,lineCopies=mocks.writeReferenceClipboard.mock.calls.length;
    await writeFile(dependency,library+"// line drift before dispatch\n");await close(rail);
    expect(requests).toHaveBeenCalledTimes(lineCount);await writeFile(dependency,library);
    fail=true;await close(trace);fail=false;expect(requests).toHaveBeenCalledTimes(lineCount+1);
    drift=true;await close(rail);drift=false;await writeFile(dependency,library);expect(requests).toHaveBeenCalledTimes(lineCount+2);
    const staleLine=await show(shadowRail);expect(staleLine.items[0]?.label).toBe("4 mm");staleLine.selectedItems=staleLine.items.slice(0,1);
    await writeFile(dependency,library+"// line drift before accept\n");await staleLine.accept?.();await writeFile(dependency,library);
    const cancelledPath=await show(trace);expect(cancelledPath.items[0]?.label).toBe("11 mm");await cancelledPath.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(lineCount+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(lineCopies);
    const linearAliasCount=requests.mock.calls.length,linearAliasCopies=mocks.writeReferenceClipboard.mock.calls.length;
    await close(source.indexOf("=Rail",nameOffset("AliasLine"))+1);
    await writeFile(dependency,library+"// linear alias drift before dispatch\n");await close(nameOffset("AliasLine"));
    expect(requests).toHaveBeenCalledTimes(linearAliasCount);await writeFile(dependency,library);
    fail=true;await close(nameOffset("AliasPath"));fail=false;expect(requests).toHaveBeenCalledTimes(linearAliasCount+1);
    drift=true;await close(nameOffset("NestedLine"));drift=false;await writeFile(dependency,library);expect(requests).toHaveBeenCalledTimes(linearAliasCount+2);
    const staleLinearAlias=await show(nameOffset("NestedPath"));expect(staleLinearAlias.items[0]?.label).toBe("8 mm");staleLinearAlias.selectedItems=staleLinearAlias.items.slice(0,1);
    await writeFile(dependency,library+"// linear alias drift before accept\n");await staleLinearAlias.accept?.();await writeFile(dependency,library);
    const cancelledLinearAlias=await show(nameOffset("AliasPath"));expect(cancelledLinearAlias.items[0]?.label).toBe("11 mm");await cancelledLinearAlias.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(linearAliasCount+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(linearAliasCopies);
    const chainCount=requests.mock.calls.length,chainCopies=mocks.writeReferenceClipboard.mock.calls.length;
    await close(source.indexOf("=ChainLine",nameOffset("ChainLineLong"))+1);
    await writeFile(dependency,library+"// chain drift before dispatch\n");await close(nameOffset("ChainLineLong"));
    expect(requests).toHaveBeenCalledTimes(chainCount);await writeFile(dependency,library);
    fail=true;await close(nameOffset("ChainPathLong"));fail=false;expect(requests).toHaveBeenCalledTimes(chainCount+1);
    drift=true;await close(nameOffset("NestedPathChain"));drift=false;await writeFile(dependency,library);expect(requests).toHaveBeenCalledTimes(chainCount+2);
    const staleChain=await show(nameOffset("ChainLineLong"));expect(staleChain.items[0]?.label).toBe("8 mm");staleChain.selectedItems=staleChain.items.slice(0,1);
    await writeFile(dependency,library+"// chain drift before accept\n");await staleChain.accept?.();await writeFile(dependency,library);
    const cancelledChain=await show(nameOffset("ChainPathLong"));expect(cancelledChain.items[0]?.label).toBe("11 mm");await cancelledChain.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(chainCount+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(chainCopies);
    for(const closedName of ["ClosedBox","ClosedBoxChain"]){
    const closedCount=requests.mock.calls.length,closedCopies=mocks.writeReferenceClipboard.mock.calls.length;
    await close(closedName==="ClosedBox"?source.indexOf("polyline(points:",nameOffset(closedName)):source.indexOf("=ClosedBoxAlias",nameOffset(closedName))+1);
    await writeFile(dependency,library+"// closed drift before dispatch\n");await close(nameOffset(closedName));
    expect(requests).toHaveBeenCalledTimes(closedCount);await writeFile(dependency,library);
    fail=true;await close(nameOffset(closedName));fail=false;expect(requests).toHaveBeenCalledTimes(closedCount+1);
    drift=true;await close(nameOffset(closedName));drift=false;await writeFile(dependency,library);expect(requests).toHaveBeenCalledTimes(closedCount+2);
    const staleClosed=await show(nameOffset(closedName));expect(staleClosed.items[0]?.label).toBe("14 mm");staleClosed.selectedItems=staleClosed.items.slice(0,1);
    await writeFile(dependency,library+"// closed drift before accept\n");await staleClosed.accept?.();await writeFile(dependency,library);
    const cancelledClosed=await show(nameOffset(closedName));expect(cancelledClosed.items[0]?.label).toBe("14 mm");await cancelledClosed.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(closedCount+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(closedCopies);
    }
    const count=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
    await writeFile(dependency,library+"// changed before dispatch\n");
    await close(first);expect(requests).toHaveBeenCalledTimes(count);await writeFile(dependency,library);
    fail=true;await close(first);fail=false;expect(requests).toHaveBeenCalledTimes(count+1);
    drift=true;await close(mid);drift=false;expect(requests).toHaveBeenCalledTimes(count+2);await writeFile(dependency,library);
    const stale=await show(nested);expect(stale.items[0]?.label).toBe("(8, 9)");stale.selectedItems=stale.items.slice(0,1);
    await writeFile(dependency,library+"// changed before accept\n");await stale.accept?.();
    expect(requests).toHaveBeenCalledTimes(count+3);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    await writeFile(dependency,library);
    await close(source.indexOf("const Failed:")+6);expect(requests).toHaveBeenCalledTimes(count+4);
    const cancelled=await show(mid);expect(cancelled.items[0]?.label).toBe("(25, 10)");await cancelled.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(count+5);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    await close(source.indexOf("const FailedAlias:")+6);expect(requests).toHaveBeenCalledTimes(count+6);
    const aliasStale=await show(nestedAlias);expect(aliasStale.items[0]?.label).toBe("(8, 9)");aliasStale.selectedItems=aliasStale.items.slice(0,1);
    await writeFile(dependency,library+"// alias changed before accept\n");await aliasStale.accept?.();await writeFile(dependency,library);
    expect(requests).toHaveBeenCalledTimes(count+7);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    expect(document.getText()).toBe(source);expect(editor.edit).not.toHaveBeenCalled();
  }finally{await rust.dispose();await rm(folder,{recursive:true,force:true});}
},30_000);

it.each([false,true].flatMap(imported=>[false,true].map(ja=>({imported,ja}))))("#2203/#2215 S1-L/S2-R registered direct public line result ($imported $ja)",async({imported,ja})=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2203-2215-line-native-"))),path=join(folder,"root.nui"),dependency=join(folder,"parts.nui");
  const provider=["nui 1","export module M(n:number){","  line Rail=segment(start:(0,0),end:(n,0))","  export {Rail}","}",
    "export module Broken(){","  line Rail=segment(start:(0,0),end:(10,0))","  point Bad=coordinate(x:1/0,y:0)","  export {Rail}","}",
    "export module Translated(){","  line Rail=segment(start:(0,0),end:(10,0))","  move Rail(from:(0,0),to:(5,6))","  export {Rail}","}"];
  const tail=["instance First=lib::M(n:10)","instance Second=lib::M(n:15)","instance Moved=lib::M(n:10)","instance Failed=lib::Broken()",
    "line A=from(source:First.Rail)","line B=from(source:Second.Rail)","move A(from:(0,0),to:(20,30))",
    "move Moved.Rail(from:(0,0),to:(30,40))","line C=from(source:Moved.Rail)","line D=from(source:Failed.Rail)",
    "instance Trans=lib::Translated()","instance Same=lib::Translated()","line Before=from(source:Trans.Rail)",
    "move Trans.Rail(from:(0,0),to:(10,20))","line After=from(source:Trans.Rail)","line Other=from(source:Same.Rail)",
    "move Before(from:(0,0),to:(100,50))"];
  const source=(imported?["nui 1",'import "./parts.nui" as lib',...tail]:
    [...provider.map(line=>line.replace("export module","module")),...tail.map(line=>line.replace("lib::",""))]).join("\n"),library=provider.join("\n");
  const document=documentFor(path,`file://${path}`,source);document.languageId="nui";
  const editor=editorFor(document),binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  const requests=trackMock(vi.fn(rust.evaluateInput));let fail=false,drift=false;
  const pickers:Array<{items:readonly vscode.QuickPickItem[];selectedItems:readonly vscode.QuickPickItem[];accept?:()=>unknown;dismiss?:()=>unknown}>=[];
  try{
    await writeFile(path,source);if(imported)await writeFile(dependency,library);
    mocks.evaluateRust=async input=>{const result=await requests(input);if(fail)throw Error("Rust unavailable");
      if(imported&&drift)await writeFile(dependency,library+"\n// drift during request");return result;};
    mocks.createEvaluationResultPicker=()=>{
      const picker={items:[] as readonly vscode.QuickPickItem[],selectedItems:[] as readonly vscode.QuickPickItem[],
        accept:undefined as (()=>unknown)|undefined,dismiss:undefined as (()=>unknown)|undefined,show:trackMock(vi.fn()),hide:trackMock(vi.fn()),dispose:trackMock(vi.fn()),
        onDidAccept:(listener:()=>unknown)=>{picker.accept=listener;return disposable();},onDidHide:(listener:()=>unknown)=>{picker.dismiss=listener;return disposable();}};
      pickers.push(picker);return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    if(ja)mocks.displayLanguage="ja";
    setup(false,editor,[document],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    await vi.waitFor(()=>expect(host?.diagnosticsStateFor(document as unknown as vscode.TextDocument)).toMatchObject({status:"current",owner:imported?"multi-document":"local"}));
    requests.mockClear();mocks.writeReferenceClipboard.mockClear();
    const run=commandHandlerFor("nuinuiCAD.showEvaluationResult")!;
    const select=(offset:number)=>{const position=document.positionAt(offset);editor.selection={active:position,anchor:position,start:position,end:position};};
    const show=async(offset:number)=>{select(offset);await run();return pickers.at(-1)!;};
    const at=(name:string)=>source.lastIndexOf(name+".Rail")+name.length+1;
    const atRead=(consumer:string,name:string)=>source.indexOf(name+".Rail",source.indexOf("line "+consumer+"="))+name.length+1;
    const close=async(offset:number)=>expect((await show(offset)).items.map(row=>row.label)).toEqual([ja?"閉じる":"Close"]);
    await close(at("First")-6);await close(at("First")-1);await close(at("Moved"));expect(requests).not.toHaveBeenCalled();
    for(const [offset,n,x,y] of [[at("First"),10,0,0],[at("Second"),15,0,0],
      [atRead("Before","Trans"),10,5,6],[atRead("After","Trans"),10,15,26],[atRead("Other","Same"),10,5,6]] as const){
      const values=[String(n),`(${x}, ${y})`,`(${x+n}, ${y})`,"0","180"],labels=[`${n} mm`,...values.slice(1)],
        descriptions=ja?["= 直線の長さ","= 始点","= 終点","= 始点角度","= 終点角度"]:["= Line length","= Start point","= End point","= Start angle","= End angle"];
      for(let i=0;i<5;i++){
        const before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
        const picker=await show(offset+i);
        expect(picker.items.map(row=>row.label)).toEqual(labels);expect(picker.items.map(row=>row.description)).toEqual(descriptions);
        expect(requests).toHaveBeenCalledTimes(before+1);expect(requests.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
        picker.selectedItems=[picker.items[i]!];await picker.accept?.();expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(values[i]);
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies+1);
      }
    }
    const count=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
    await close(at("Failed"));expect(requests).toHaveBeenCalledTimes(count+1);
    fail=true;await close(atRead("Before","Trans"));fail=false;expect(requests).toHaveBeenCalledTimes(count+2);
    if(imported){
      await writeFile(dependency,library+"\n// drift before dispatch");await close(atRead("Before","Trans"));expect(requests).toHaveBeenCalledTimes(count+2);
      await writeFile(dependency,library);drift=true;await close(atRead("Before","Trans"));drift=false;expect(requests).toHaveBeenCalledTimes(count+3);await writeFile(dependency,library);
    }
    const stale=await show(atRead("Before","Trans"));expect(stale.items[0]?.label).toBe("10 mm");stale.selectedItems=stale.items.slice(0,1);
    if(imported)await writeFile(dependency,library+"\n// drift before accept");else select(at("Second"));
    await stale.accept?.();if(imported)await writeFile(dependency,library);
    expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    const cancelled=await show(at("Second"));expect(cancelled.items[0]?.label).toBe("15 mm");await cancelled.dismiss?.();
    expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    expect(document.getText()).toBe(source);expect(editor.edit).not.toHaveBeenCalled();
  }finally{await rust.dispose();await rm(folder,{recursive:true,force:true});}
},30_000);

it.each([false,true])("#2214 S13 registered graph intersection literal segment operands (saved instance=%s)",async ordered=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2214-intersection-")));
  const path=join(folder,"root.nui"),dependency=join(folder,"parts.nui");
  const library="nui 1\nexport module Mark(){\n  point P=coordinate(x:1,y:2)\n}\n";
  const source=["nui 1",'import "./parts.nui" as lib',...(ordered?["instance Part=lib::Mark()"]:[]),
    "line H=segment(start:(0,0),end:(10,0))","line V=segment(start:(4,-5),end:(4,5))",
    "point Cross=intersection(line1:H,line2:V)","line Outside=segment(start:(14,-5),end:(14,5))","point Exterior=intersection(line1:H,line2:Outside)",
    "const X:number=4","line Dynamic=segment(start:(X,-5),end:(4,5))","point DynamicRead=intersection(line1:H,line2:Dynamic)",
    "namespace N {","  line V=segment(start:(4,-5),end:(4,5))","}","point Qualified=intersection(line1:H,line2:N::V)"].join("\n");
  const document=documentFor(path,`file://${path}`,source);document.languageId="nui";
  const editor=editorFor(document),binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  const requests=trackMock(vi.fn(rust.evaluateInput));let fail=false,drift=false;
  const pickers:Array<{items:readonly vscode.QuickPickItem[];selectedItems:readonly vscode.QuickPickItem[];accept?:()=>unknown;dismiss?:()=>unknown}>=[];
  try{
    await writeFile(path,source);await writeFile(dependency,library);
    mocks.evaluateRust=async input=>{const result=await requests(input);if(fail)throw Error("Rust unavailable");if(drift)await writeFile(dependency,library+"\n// drift");return result;};
    mocks.createEvaluationResultPicker=()=>{
      const picker={items:[] as readonly vscode.QuickPickItem[],selectedItems:[] as readonly vscode.QuickPickItem[],accept:undefined as (()=>unknown)|undefined,dismiss:undefined as (()=>unknown)|undefined,
        show:trackMock(vi.fn()),hide:trackMock(vi.fn()),dispose:trackMock(vi.fn()),onDidAccept:(listener:()=>unknown)=>{picker.accept=listener;return disposable();},onDidHide:(listener:()=>unknown)=>{picker.dismiss=listener;return disposable();}};
      pickers.push(picker);return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    setup(false,editor,[document],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    await vi.waitFor(()=>expect(host?.diagnosticsStateFor(document as unknown as vscode.TextDocument)).toMatchObject({status:"current",owner:"multi-document"}));
    requests.mockClear();mocks.writeReferenceClipboard.mockClear();
    const run=commandHandlerFor("nuinuiCAD.showEvaluationResult")!;
    const show=async(offset:number)=>{const position=document.positionAt(offset);editor.selection={active:position,anchor:position,start:position,end:position};await run();return pickers.at(-1)!;};
    const offset=(name:string,slot:string)=>source.indexOf(slot+":",source.indexOf("point "+name+"="))+slot.length+1;
    const close=async(at:number)=>expect((await show(at)).items.map(row=>row.label)).toEqual(["Close"]);
    for(const name of ["Exterior","DynamicRead","Qualified"]){await close(offset(name,"line1"));await close(offset(name,"line2"));}
    expect(requests).not.toHaveBeenCalled();
    const descriptions=["= Line length","= Start point","= End point","= Start angle","= End angle"];
    for(const [slot,values] of [["line1",["10","(0, 0)","(10, 0)","0","180"]],["line2",["10","(4, -5)","(4, 5)","90","270"]]] as const){
      for(let i=0;i<values.length;i++){
        const before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
        const picker=await show(offset("Cross",slot));
        expect(picker.items.map(row=>row.label)).toEqual([values[0]+" mm",...values.slice(1)]);
        expect(picker.items.map(row=>row.description)).toEqual(descriptions);
        expect(requests).toHaveBeenCalledTimes(before+1);expect(requests.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
        picker.selectedItems=[picker.items[i]!];await picker.accept?.();expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies+1);
        expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(values[i]);
      }
    }
    const at=offset("Cross","line1"),before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
    await writeFile(dependency,library+"\n// before dispatch");await close(at);expect(requests).toHaveBeenCalledTimes(before);
    await writeFile(dependency,library);fail=true;await close(at);fail=false;
    drift=true;await close(at);drift=false;expect(requests).toHaveBeenCalledTimes(before+2);
    await writeFile(dependency,library);const stale=await show(at);expect(stale.items[0]?.label).toBe("10 mm");stale.selectedItems=stale.items.slice(0,1);
    await writeFile(dependency,library+"\n// before accept");await stale.accept?.();await writeFile(dependency,library);
    const cancelled=await show(at);expect(cancelled.items[0]?.label).toBe("10 mm");await cancelled.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(before+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    expect(document.getText()).toBe(source);expect(editor.edit).not.toHaveBeenCalled();
  }finally{await rust.dispose();await rm(folder,{recursive:true,force:true});}
},30_000);

it.each([false,true])("#2214 S14 registered graph onLine literal segment operands (saved instance=%s)",async ordered=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2214-on-line-")));
  const path=join(folder,"root.nui"),dependency=join(folder,"parts.nui");
  const library="nui 1\nexport module Mark(){\n  point P=coordinate(x:1,y:2)\n}\n";
  const source=["nui 1",'import "./parts.nui" as lib',...(ordered?["instance Part=lib::Mark()"]:[]),
    "line H=segment(start:(0,0),end:(10,0))","line Twin=segment(start:(8,9),end:(18,9))",
    "point Cross=onLine(from:H,ratio:0.25)","point Other=onLine(from:Twin,distance:2.5)",
    "const R:number=0.25","point Dynamic=onLine(from:H,ratio:R)","point Exterior=onLine(from:H,distance:11)",
    "point Explicit=onLine(from:H#start,ratio:0.25)","line V=segment(start:(0,0),end:(0,10))","point Vertical=onLine(from:V,ratio:0.25)"].join("\n");
  const document=documentFor(path,`file://${path}`,source);document.languageId="nui";
  const editor=editorFor(document),binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  const requests=trackMock(vi.fn(rust.evaluateInput));let fail=false,drift=false;
  const pickers:Array<{items:readonly vscode.QuickPickItem[];selectedItems:readonly vscode.QuickPickItem[];accept?:()=>unknown;dismiss?:()=>unknown}>=[];
  try{
    await writeFile(path,source);await writeFile(dependency,library);
    mocks.evaluateRust=async input=>{const result=await requests(input);if(fail)throw Error("Rust unavailable");if(drift)await writeFile(dependency,library+"\n// drift");return result;};
    mocks.createEvaluationResultPicker=()=>{
      const picker={items:[] as readonly vscode.QuickPickItem[],selectedItems:[] as readonly vscode.QuickPickItem[],accept:undefined as (()=>unknown)|undefined,dismiss:undefined as (()=>unknown)|undefined,
        show:trackMock(vi.fn()),hide:trackMock(vi.fn()),dispose:trackMock(vi.fn()),onDidAccept:(listener:()=>unknown)=>{picker.accept=listener;return disposable();},onDidHide:(listener:()=>unknown)=>{picker.dismiss=listener;return disposable();}};
      pickers.push(picker);return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    setup(false,editor,[document],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    await vi.waitFor(()=>expect(host?.diagnosticsStateFor(document as unknown as vscode.TextDocument)).toMatchObject({status:"current",owner:"multi-document"}));
    requests.mockClear();mocks.writeReferenceClipboard.mockClear();
    const run=commandHandlerFor("nuinuiCAD.showEvaluationResult")!;
    const show=async(offset:number)=>{const position=document.positionAt(offset);editor.selection={active:position,anchor:position,start:position,end:position};await run();return pickers.at(-1)!;};
    const offset=(name:string,slot:string)=>source.indexOf(slot+":",source.indexOf("point "+name+"="))+slot.length+1;
    const close=async(at:number)=>expect((await show(at)).items.map(row=>row.label)).toEqual(["Close"]);
    for(const name of ["Exterior","Dynamic","Vertical"])await close(offset(name,"from"));
    expect(requests).not.toHaveBeenCalled();
    const explicit=await show(offset("Explicit","from"));
    expect(explicit.items.map(row=>row.label)).toEqual(["(0, 0)","0","0"]);
    expect(requests).toHaveBeenCalledTimes(1);expect(requests.mock.calls[0]?.[0].inspectionSelector).toBeUndefined();
    await explicit.dismiss?.();expect(mocks.writeReferenceClipboard).not.toHaveBeenCalled();
    const descriptions=["= Line length","= Start point","= End point","= Start angle","= End angle"];
    for(const [name,values] of [["Cross",["10","(0, 0)","(10, 0)","0","180"]],["Other",["10","(8, 9)","(18, 9)","0","180"]]] as const){
      for(let i=0;i<values.length;i++){
        const before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
        const picker=await show(offset(name,"from"));
        expect(picker.items.map(row=>row.label)).toEqual([values[0]+" mm",...values.slice(1)]);
        expect(picker.items.map(row=>row.description)).toEqual(descriptions);
        expect(requests).toHaveBeenCalledTimes(before+1);expect(requests.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
        picker.selectedItems=[picker.items[i]!];await picker.accept?.();expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies+1);
        expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(values[i]);
      }
    }
    const at=offset("Cross","from"),before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
    await writeFile(dependency,library+"\n// before dispatch");await close(at);expect(requests).toHaveBeenCalledTimes(before);
    await writeFile(dependency,library);fail=true;await close(at);fail=false;
    drift=true;await close(at);drift=false;expect(requests).toHaveBeenCalledTimes(before+2);
    await writeFile(dependency,library);const stale=await show(at);expect(stale.items[0]?.label).toBe("10 mm");stale.selectedItems=stale.items.slice(0,1);
    await writeFile(dependency,library+"\n// before accept");await stale.accept?.();await writeFile(dependency,library);
    const cancelled=await show(at);expect(cancelled.items[0]?.label).toBe("10 mm");await cancelled.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(before+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    expect(document.getText()).toBe(source);expect(editor.edit).not.toHaveBeenCalled();
  }finally{await rust.dispose();await rm(folder,{recursive:true,force:true});}
},30_000);

it.each([false,true])("#2214 S15 registered graph explicit onLine endpoint (saved instance=%s)",async ordered=>{
  const folder=realpathSync(await mkdtemp(join(tmpdir(),"nui-2214-explicit-endpoint-")));
  const path=join(folder,"root.nui"),dependency=join(folder,"parts.nui");
  const library="nui 1\nexport module Mark(){\n  point P=coordinate(x:1,y:2)\n}\n";
  const source=["nui 1",'import "./parts.nui" as lib',...(ordered?["instance Part=lib::Mark()"]:[]),
    "line H=segment(start:(0,0),end:(10,0))","line Twin=segment(start:(8,9),end:(18,9))",
    "point Cross=onLine(from:H#start,ratio:0.25)","point Other=onLine(from:Twin#end,distance:2.5)",
    "const R:number=0.25","point Dynamic=onLine(from:H#start,ratio:R)","point Exterior=onLine(from:H#start,distance:11)",
    "point Implicit=onLine(from:H,ratio:0.25)","line V=segment(start:(0,0),end:(0,10))","point Vertical=onLine(from:V#start,ratio:0.25)"].join("\n");
  const document=documentFor(path,`file://${path}`,source);document.languageId="nui";
  const editor=editorFor(document),binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  const requests=trackMock(vi.fn(rust.evaluateInput));let fail=false,drift=false;
  const pickers:Array<{items:readonly vscode.QuickPickItem[];selectedItems:readonly vscode.QuickPickItem[];accept?:()=>unknown;dismiss?:()=>unknown}>=[];
  try{
    await writeFile(path,source);await writeFile(dependency,library);
    mocks.evaluateRust=async input=>{const result=await requests(input);if(fail)throw Error("Rust unavailable");if(drift)await writeFile(dependency,library+"\n// drift");return result;};
    mocks.createEvaluationResultPicker=()=>{
      const picker={items:[] as readonly vscode.QuickPickItem[],selectedItems:[] as readonly vscode.QuickPickItem[],accept:undefined as (()=>unknown)|undefined,dismiss:undefined as (()=>unknown)|undefined,
        show:trackMock(vi.fn()),hide:trackMock(vi.fn()),dispose:trackMock(vi.fn()),onDidAccept:(listener:()=>unknown)=>{picker.accept=listener;return disposable();},onDidHide:(listener:()=>unknown)=>{picker.dismiss=listener;return disposable();}};
      pickers.push(picker);return picker as unknown as vscode.QuickPick<vscode.QuickPickItem>;
    };
    setup(false,editor,[document],undefined,undefined,activateProductionEntry);
    const host=(await import("./multiDocumentHost")).activeVscodeMultiDocumentHost();
    await vi.waitFor(()=>expect(host?.diagnosticsStateFor(document as unknown as vscode.TextDocument)).toMatchObject({status:"current",owner:"multi-document"}));
    requests.mockClear();mocks.writeReferenceClipboard.mockClear();
    const run=commandHandlerFor("nuinuiCAD.showEvaluationResult")!;
    const show=async(offset:number)=>{const position=document.positionAt(offset);editor.selection={active:position,anchor:position,start:position,end:position};await run();return pickers.at(-1)!;};
    const offset=(name:string,slot:string)=>source.indexOf(slot+":",source.indexOf("point "+name+"="))+slot.length+1;
    const close=async(at:number)=>expect((await show(at)).items.map(row=>row.label)).toEqual(["Close"]);
    for(const name of ["Exterior","Dynamic","Vertical"])await close(offset(name,"from"));
    expect(requests).not.toHaveBeenCalled();
    const descriptions=["= Coordinates","= x","= y"];
    for(const [name,values] of [["Cross",["(0, 0)","0","0"]],["Other",["(18, 9)","18","9"]]] as const){
      for(let i=0;i<values.length;i++){
        const before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
        const picker=await show(offset(name,"from"));
        expect(picker.items.map(row=>row.label)).toEqual(values);
        expect(picker.items.map(row=>row.description)).toEqual(descriptions);
        expect(requests).toHaveBeenCalledTimes(before+1);expect(requests.mock.calls.at(-1)?.[0].inspectionSelector).toBeUndefined();
        expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
        picker.selectedItems=[picker.items[i]!];await picker.accept?.();expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies+1);
        expect(mocks.writeReferenceClipboard).toHaveBeenLastCalledWith(values[i]);
      }
    }
    const at=offset("Cross","from"),before=requests.mock.calls.length,copies=mocks.writeReferenceClipboard.mock.calls.length;
    await writeFile(dependency,library+"\n// before dispatch");await close(at);expect(requests).toHaveBeenCalledTimes(before);
    await writeFile(dependency,library);fail=true;await close(at);fail=false;
    drift=true;await close(at);drift=false;expect(requests).toHaveBeenCalledTimes(before+2);
    await writeFile(dependency,library);const stale=await show(at);expect(stale.items[0]?.label).toBe("(0, 0)");stale.selectedItems=stale.items.slice(0,1);
    await writeFile(dependency,library+"\n// before accept");await stale.accept?.();await writeFile(dependency,library);
    const cancelled=await show(at);expect(cancelled.items[0]?.label).toBe("(0, 0)");await cancelled.dismiss?.();
    expect(requests).toHaveBeenCalledTimes(before+4);expect(mocks.writeReferenceClipboard).toHaveBeenCalledTimes(copies);
    expect(document.getText()).toBe(source);expect(editor.edit).not.toHaveBeenCalled();
  }finally{await rust.dispose();await rm(folder,{recursive:true,force:true});}
},30_000);
