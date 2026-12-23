import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  registerCommand: vi.fn(),
  writable: true,
  executeCommand: vi.fn<(command: string, ...args: unknown[]) => Promise<void>>(() => Promise.resolve()),
  showInputBox: vi.fn(),
  showQuickPick: vi.fn(),
  showErrorMessage: vi.fn(),
  showInformationMessage: vi.fn(),
  showTextDocument: vi.fn(),
  commandHandler: undefined as (() => unknown) | undefined,
  activeEditorListeners: [] as Array<() => void>,
  selectionListeners: [] as Array<(event: { textEditor: unknown }) => void>
}));

vi.mock("vscode", () => {
  const disposable = () => ({ dispose: vi.fn() });
  return {
    commands: {
      registerCommand: mocks.registerCommand,
      executeCommand: mocks.executeCommand
    },
    workspace: { fs: { isWritableFileSystem: () => mocks.writable } },
    window: {
      onDidChangeActiveTextEditor: (listener: () => void) => {
        mocks.activeEditorListeners.push(listener);
        return disposable();
      },
      onDidChangeTextEditorSelection: (listener: (event: { textEditor: unknown }) => void) => {
        mocks.selectionListeners.push(listener);
        return disposable();
      },
      tabGroups: {},
      visibleTextEditors: [],
      showInputBox: mocks.showInputBox,
      showQuickPick: mocks.showQuickPick,
      showTextDocument: mocks.showTextDocument,
      showErrorMessage: mocks.showErrorMessage,
      showInformationMessage: mocks.showInformationMessage
    },
    Disposable: {
      from: (...items: Array<{ dispose: () => void }>) => ({
        dispose: () => items.forEach((item) => item.dispose())
      })
    }
  };
});

import {
  collectExtractModuleCanvasTargets,
  collectExtractModuleSourceTargets,
  registerVscodeExtractModuleCommandFeature,
  VSCODE_EXTRACT_MODULE_COMMAND_ID,
  type CanvasNavigationHandoffResult,
  type ExtractModuleCanvasEndpoint
} from "./extractModuleCommandFeature";
import { extractModuleRejectionMessageFor } from "./extractModuleLocalization";
import {
  createLanguageAnalysisSession,
  currentCompiledSemanticSnapshotFor
} from "./languageAnalysisSession";
import { selectedElementSourcesForCanvasObservation } from "../../src/vscode/canvasObservation";
import { applyLineSplices, isLastGoodDslDocument, type LineSplice } from "@nuinuicad/nui-language/document";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { evaluateElements } from "../../src/geometry/evaluate";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";

const source = [
  "nui 1",
  "const width: number = 10",
  "const first: number = width + 1",
  "const second: number = first + 1",
  "const after: number = second + 1"
].join("\n");

const moduleSource = [
  "nui 1",
  "module Stamp() {",
  "  namespace Body {",
  "    point Anchor = coordinate(x: 0, y: 0)",
  "  }",
  "}",
  "instance First = Stamp()",
  "instance Second = Stamp()",
  "point Ordinary = coordinate(x: 1, y: 1)"
].join("\n");

const positionAtOffset = (text: string, offset: number): { line: number; character: number } => {
  const prefix = text.slice(0, offset);
  const line = prefix.split("\n").length - 1;
  return { line, character: offset - (prefix.lastIndexOf("\n") + 1) };
};

const editorFor = (
  documentSource: () => string,
  selection: { start: number; end: number; active: number },
  uri = "file:///extract.nui"
) => {
  const document = {
    uri: { scheme: "file", toString: () => uri },
    languageId: "nui",
    fileName: uri.replace("file://", ""),
    version: 1,
    getText: () => documentSource(),
    offsetAt: (position: { line: number; character: number }) => {
      const lines = documentSource().split("\n");
      return lines.slice(0, position.line).reduce((total, line) => total + line.length + 1, 0) + position.character;
    }
  };
  return {
    document,
    selection: {
      start: positionAtOffset(documentSource(), selection.start),
      end: positionAtOffset(documentSource(), selection.end),
      active: positionAtOffset(documentSource(), selection.active)
    }
  };
};

const statementNamesFor = (
  invocation: ReturnType<typeof collectExtractModuleSourceTargets>
): string[] => {
  if (!invocation) return [];
  return invocation.targets.flatMap((statementId) => {
    const index = invocation.compiled.statementMap?.statementIndexByStatementId?.get(statementId);
    const statement = index === undefined ? undefined : invocation.compiled.statements[index];
    return statement?.name ? [statement.name] : [];
  });
};

const observationFor = (input: {
  documentVersion?: number;
  selectedElementIds: readonly string[];
  selectedElementSources: NonNullable<ReturnType<typeof selectedElementSourcesForCanvasObservation>>;
  isCurrent?: boolean;
}) => ({
  documentVersion: input.documentVersion ?? 1,
  selectedElementIds: input.selectedElementIds,
  selectedElementSources: input.selectedElementSources,
  selectionSubject: { kind: "elements" as const },
  canvasCanSelectInstance: true,
  compiledDocumentRevision: 1,
  previewActive: false,
  evaluationRevision: 1,
  evaluationRequestRevision: 1,
  evaluationStatus: "ready" as const,
  evaluationSource: "reference" as const,
  rustEligible: true,
  isStale: false,
  isCurrent: input.isCurrent ?? true,
  errorCount: 0,
  warningCount: 0,
  errorSummaries: [],
  warningSummaries: []
});

const compiledFor = (text: string, authored?: true) => {
  const session = createLanguageAnalysisSession(text, { stagedRootScalarReferenceRoles: authored });
  const sourceSnapshot = {
    normalizedSource: text,
    sourceRevision: session.getSourceRevision()
  };
  const compiled = currentCompiledSemanticSnapshotFor(session, sourceSnapshot)?.compiled;
  if (!compiled) throw new Error("expected a compiled fixture");
  return { session, sourceSnapshot, compiled };
};

const commandFeatureFor = (input: {
  editor?: ReturnType<typeof editorFor>;
  canvasEditor?: ReturnType<typeof editorFor>;
  session: ReturnType<typeof createLanguageAnalysisSession>;
  endpoint?: ExtractModuleCanvasEndpoint | null;
  displayLanguage?: string;
  navigate?: (endpoint: ExtractModuleCanvasEndpoint, sourceOffset: number) => CanvasNavigationHandoffResult;
  apply?: (
    editor: unknown,
    version: number,
    expectedSource: string,
    splices: readonly LineSplice[]
  ) => Promise<boolean>;
}) => {
  mocks.registerCommand.mockImplementation((id: string, handler: () => unknown) => {
    if (id === VSCODE_EXTRACT_MODULE_COMMAND_ID) mocks.commandHandler = handler;
    return { dispose: vi.fn() };
  });
  return registerVscodeExtractModuleCommandFeature({
    languageAnalysisSessionFor: () => input.session,
    activeSourceEditor: () => input.editor as never,
    sourceEditorForDocument: () => (input.canvasEditor ?? input.editor) as never,
    activeCanvasEndpoint: () => input.endpoint ?? null,
    navigateCanvasToSourceOffset: input.navigate ?? vi.fn((): CanvasNavigationHandoffResult => ({ accepted: true })),
    applySourceLineSplices: input.apply ?? (async () => true),
    displayLanguageFor: () => input.displayLanguage ?? "en"
  });
};

const postApplyCanvasLifecycleFixtureFor = () => {
  let currentSource = moduleSource;
  const initial = compiledFor(moduleSource);
  const { session } = initial;
  const editor = editorFor(() => currentSource, { start: 0, end: 0, active: 0 }, "file:///canvas-extract-lifecycle.nui");
  editor.document.getText = () => currentSource;
  const first = initial.compiled.document?.elements.find((element) => element.name === "First");
  if (!first) throw new Error("expected a concrete Module instance fixture");
  let currentObservation: ReturnType<typeof observationFor> & {
    nativeSelection?: { generation: number; count: number; containsGenerated: boolean };
  } = observationFor({
    selectedElementIds: [first.id],
    selectedElementSources: selectedElementSourcesForCanvasObservation(
      [first.id],
      initial.compiled,
      initial.compiled.document?.elements ?? []
    )
  });
  let authoritativeReady = true;
  const endpoint: ExtractModuleCanvasEndpoint = {
    document: editor.document as never,
    panel: { webview: {} } as never,
    isAuthoritativeReady: () => authoritativeReady,
    observation: () => currentObservation as never
  };
  let activeEndpoint: ExtractModuleCanvasEndpoint | null = endpoint;
  let dropEndpointAfterApply = false;
  let navigationResult: CanvasNavigationHandoffResult = { accepted: true };
  const navigate = vi.fn(() => navigationResult);
  mocks.showInputBox.mockResolvedValue("Part");
  mocks.showQuickPick.mockResolvedValue({ label: "Use module name: PartModule" });
  mocks.registerCommand.mockImplementation((id: string, handler: () => unknown) => {
    if (id === VSCODE_EXTRACT_MODULE_COMMAND_ID) mocks.commandHandler = handler;
    return { dispose: vi.fn() };
  });
  const apply = vi.fn(async (_editor, version, expectedSource, splices) => {
    expect(version).toBe(1);
    expect(expectedSource).toBe(moduleSource);
    authoritativeReady = false;
    currentSource = applyLineSplices(expectedSource, splices);
    editor.document.version = 2;
    session.replaceSource(currentSource);
    const next = currentCompiledSemanticSnapshotFor(session, {
      normalizedSource: currentSource,
      sourceRevision: session.getSourceRevision()
    })?.compiled;
    if (!next) throw new Error("expected post-edit compilation");
    const generated = next.document?.elements.find((element) => element.name === "First");
    if (!generated) throw new Error("expected generated Module instance fixture");
    currentObservation = observationFor({
      documentVersion: 2,
      selectedElementIds: [generated.id],
      selectedElementSources: selectedElementSourcesForCanvasObservation(
        [generated.id],
        next,
        next.document?.elements ?? []
      )
    });
    if (dropEndpointAfterApply) activeEndpoint = null;
    return true;
  });
  const feature = registerVscodeExtractModuleCommandFeature({
    languageAnalysisSessionFor: () => session,
    activeSourceEditor: () => undefined,
    sourceEditorForDocument: () => editor as never,
    activeCanvasEndpoint: () => activeEndpoint,
    navigateCanvasToSourceOffset: navigate,
    applySourceLineSplices: apply
  });

  return {
    apply,
    currentSource: () => currentSource,
    editor,
    endpoint,
    feature,
    navigate,
    setActiveEndpoint: (next: ExtractModuleCanvasEndpoint | null) => { activeEndpoint = next; },
    setNativeSelection: (generation: number, containsGenerated = false) => {
      currentObservation = { ...currentObservation, nativeSelection: {
        generation, count: containsGenerated ? 2 : 1, containsGenerated
      } };
      feature.handleCanvasObservationPublication(editor.document as never);
    },
    setAuthoritativeReady: (next: boolean) => { authoritativeReady = next; },
    setDropEndpointAfterApply: (next: boolean) => { dropEndpointAfterApply = next; },
    setNavigationResult: (next: CanvasNavigationHandoffResult) => { navigationResult = next; },
    setSource: (next: string) => {
      currentSource = next;
      session.replaceSource(currentSource);
    }
  };
};

const flushCommand = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const latestContextValueFor = (key: string): boolean | undefined => {
  const calls = mocks.executeCommand.mock.calls.filter(([command, candidate]) =>
    command === "setContext" && candidate === key
  );
  return calls.at(-1)?.[2] as boolean | undefined;
};

beforeEach(() => {
  mocks.registerCommand.mockReset();
  mocks.executeCommand.mockClear();
  mocks.showInputBox.mockReset();
  mocks.showQuickPick.mockReset();
  mocks.showErrorMessage.mockReset();
  mocks.showInformationMessage.mockReset();
  mocks.showTextDocument.mockReset();
  mocks.commandHandler = undefined;
  mocks.activeEditorListeners.length = 0;
  mocks.selectionListeners.length = 0;
});

describe("VS Code Extract Module command feature", () => {
  it("maps native rejection presentation from the stable code", () => {
    expect(extractModuleRejectionMessageFor({ code: "name-collision" }, "en")).toBe(
      "That Module or instance name is already used in this Source scope."
    );
    expect(extractModuleRejectionMessageFor({ code: "name-collision" }, "ja-JP")).toBe(
      "その Module 名またはインスタンス名は、この Source スコープですでに使用されています。"
    );
  });

  it("collects all complete intersected authored statements and one caret statement", () => {
    const session = createLanguageAnalysisSession(source);
    const firstOffset = source.indexOf("const first");
    const secondEnd = source.indexOf("\nconst after");
    const selected = collectExtractModuleSourceTargets(
      editorFor(() => source, { start: firstOffset + 3, end: secondEnd - 2, active: firstOffset + 3 }) as never,
      () => session
    );
    expect(statementNamesFor(selected)).toEqual(["first", "second"]);

    const caretOffset = source.indexOf("const second") + 8;
    const caret = collectExtractModuleSourceTargets(
      editorFor(() => source, { start: caretOffset, end: caretOffset, active: caretOffset }) as never,
      () => session
    );
    expect(statementNamesFor(caret)).toEqual(["second"]);
    const terminal = collectExtractModuleSourceTargets(
      editorFor(() => source, { start: secondEnd, end: secondEnd, active: secondEnd }) as never,
      () => session
    );
    expect(statementNamesFor(terminal)).toEqual(["second"]);
  });

  it("recovers Source availability from the current selection or caret without planner legality", () => {
    const session = createLanguageAnalysisSession(source);
    let start = source.indexOf("const first");
    const editor = editorFor(() => source, { start, end: start, active: start });
    expect(collectExtractModuleSourceTargets(editor as never, () => session)?.targets).toHaveLength(1);

    start = source.indexOf("const width");
    editor.selection.start = positionAtOffset(source, start);
    editor.selection.end = positionAtOffset(source, start);
    editor.selection.active = positionAtOffset(source, start);
    expect(collectExtractModuleSourceTargets(editor as never, () => session)?.targets).toHaveLength(1);
    expect(mocks.executeCommand).not.toHaveBeenCalledWith("planExtractModule", expect.anything());
  });

  it("projects ordinary, concrete module-instance, and repeated Canvas selections in source order", () => {
    const { compiled, sourceSnapshot } = compiledFor(moduleSource);
    const elements = compiled.document?.elements ?? [];
    const first = elements.find((element) => element.name === "First");
    const second = elements.find((element) => element.name === "Second");
    const ordinary = elements.find((element) => element.name === "Ordinary");
    const body = elements.find((element) => element.name === "Anchor");
    expect(first && second && ordinary && body).toBeTruthy();
    if (!first || !second || !ordinary || !body) return;
    const selectedIds = [second.id, ordinary.id, first.id, second.id, body.id];
    const selectedSources = selectedElementSourcesForCanvasObservation(selectedIds, compiled, elements);
    const targets = collectExtractModuleCanvasTargets({
      snapshot: observationFor({ selectedElementIds: selectedIds, selectedElementSources: selectedSources }),
      source: sourceSnapshot,
      compiled
    });
    const names = targets.flatMap((statementId) => {
      const index = compiled.statementMap?.statementIndexByStatementId?.get(statementId);
      const statement = index === undefined ? undefined : compiled.statements[index];
      return statement?.name ? [statement.name] : [];
    });
    expect(names).toEqual(["First", "Second", "Ordinary"]);
  });

  it("projects an independent producer Module-instance observation through the consumer Host compile", () => {
    const producer = compiledFor(moduleSource);
    const consumer = compiledFor(moduleSource);
    const producerElements = producer.compiled.document?.elements ?? [];
    const producerFirst = producerElements.find((element) => element.name === "First");
    const consumerFirst = consumer.compiled.document?.elements.find((element) => element.name === "First");
    expect(producerFirst && consumerFirst).toBeTruthy();
    if (!producerFirst || !consumerFirst) return;

    const producerStatementId = producer.compiled.statementMap?.statementIdByStatementIndex?.get(
      producer.compiled.statements.findIndex((statement) => statement.kind === "moduleInstance" && statement.name === "First")
    );
    const consumerStatementId = consumer.compiled.statementMap?.statementIdByStatementIndex?.get(
      consumer.compiled.statements.findIndex((statement) => statement.kind === "moduleInstance" && statement.name === "First")
    );
    expect(producerFirst.id).not.toBe(consumerFirst.id);
    expect(producerStatementId).not.toBe(consumerStatementId);

    const selectedElementSources = selectedElementSourcesForCanvasObservation(
      [producerFirst.id],
      producer.compiled,
      producerElements
    );
    const targets = collectExtractModuleCanvasTargets({
      snapshot: observationFor({ selectedElementIds: [producerFirst.id], selectedElementSources }),
      source: consumer.sourceSnapshot,
      compiled: consumer.compiled
    });
    expect(targets).toEqual([consumerStatementId]);
  });

  it("rejects malformed, wrong-source, and ambiguous Module-instance structural observations", () => {
    const producer = compiledFor(moduleSource);
    const consumer = compiledFor(moduleSource);
    const producerElements = producer.compiled.document?.elements ?? [];
    const producerFirst = producerElements.find((element) => element.name === "First");
    expect(producerFirst).toBeDefined();
    if (!producerFirst) return;
    const selectedElementSources = selectedElementSourcesForCanvasObservation(
      [producerFirst.id],
      producer.compiled,
      producerElements
    );
    expect(selectedElementSources).toHaveLength(1);
    const selectedSource = selectedElementSources[0];
    expect(selectedSource && "runtimeKind" in selectedSource).toBe(true);
    if (!selectedSource || !("runtimeKind" in selectedSource)) return;

    expect(collectExtractModuleCanvasTargets({
      snapshot: observationFor({
        selectedElementIds: [producerFirst.id],
        selectedElementSources: [{ ...selectedSource, sourceStatementPath: [-1] }]
      }),
      source: consumer.sourceSnapshot,
      compiled: consumer.compiled
    })).toEqual([]);
    expect(collectExtractModuleCanvasTargets({
      snapshot: observationFor({
        selectedElementIds: [producerFirst.id],
        selectedElementSources
      }),
      source: { ...consumer.sourceSnapshot, normalizedSource: `${moduleSource}\n` },
      compiled: consumer.compiled
    })).toEqual([]);

    const consumerMaterialization = consumer.compiled.moduleMaterialization!;
    const consumerFirstRuntime = consumerMaterialization.executionStatements.find(
      (entry) => entry.type === "moduleInstance" && entry.statement.name === "First"
    );
    expect(consumerFirstRuntime?.origin).toBeDefined();
    if (!consumerFirstRuntime?.origin) return;
    const ambiguousOrigins = new Map(consumerMaterialization.originByRuntimeElementId);
    ambiguousOrigins.set("ambiguous-runtime", consumerFirstRuntime.origin);
    const ambiguousCompiled = {
      ...consumer.compiled,
      moduleMaterialization: {
        ...consumerMaterialization,
        originByRuntimeElementId: ambiguousOrigins
      }
    };
    expect(collectExtractModuleCanvasTargets({
      snapshot: observationFor({ selectedElementIds: [producerFirst.id], selectedElementSources }),
      source: consumer.sourceSnapshot,
      compiled: ambiguousCompiled
    })).toEqual([]);
  });

  it("keeps ordinary Canvas projection index-based across independent producer and consumer compiles", () => {
    const producer = compiledFor(moduleSource);
    const consumer = compiledFor(moduleSource);
    const producerElements = producer.compiled.document?.elements ?? [];
    const producerOrdinary = producerElements.find((element) => element.name === "Ordinary");
    const consumerOrdinary = consumer.compiled.document?.elements.find((element) => element.name === "Ordinary");
    expect(producerOrdinary && consumerOrdinary).toBeTruthy();
    if (!producerOrdinary || !consumerOrdinary) return;

    const selectedElementSources = selectedElementSourcesForCanvasObservation(
      [producerOrdinary.id],
      producer.compiled,
      producerElements
    );
    expect(collectExtractModuleCanvasTargets({
      snapshot: observationFor({ selectedElementIds: [producerOrdinary.id], selectedElementSources }),
      source: consumer.sourceSnapshot,
      compiled: consumer.compiled
    })).toEqual([
      consumer.compiled.statementMap!.statementIdByStatementIndex!.get(
        consumer.compiled.statements.findIndex((statement) => statement.kind === "element" && statement.name === "Ordinary")
      )
    ]);
  });

  it("rejects a mixed authored and moduleBody Canvas selection before naming or mutation", async () => {
    const { session, compiled, sourceSnapshot } = compiledFor(moduleSource);
    const elements = compiled.document?.elements ?? [];
    const first = elements.find((element) => element.name === "First");
    const body = elements.find((element) => element.name === "Anchor");
    expect(first && body).toBeTruthy();
    if (!first || !body) return;
    const selectedElementIds = [first.id, body.id];
    const selectedElementSources = selectedElementSourcesForCanvasObservation(selectedElementIds, compiled, elements);
    const editor = editorFor(() => moduleSource, { start: 0, end: 0, active: 0 }, "file:///mixed-extract.nui");
    const endpoint: ExtractModuleCanvasEndpoint = {
      document: editor.document as never,
      panel: { webview: {} } as never,
      isAuthoritativeReady: () => true,
      observation: () => observationFor({ selectedElementIds, selectedElementSources, documentVersion: 1 }) as never
    };
    const apply = vi.fn(async () => true);
    mocks.showInputBox.mockImplementation(() => {
      throw new Error("naming flow must not start for a mixed moduleBody selection");
    });
    const feature = commandFeatureFor({ session, canvasEditor: editor, endpoint, apply });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(mocks.showInputBox).not.toHaveBeenCalled();
    expect(mocks.showQuickPick).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("materialized Module body descendant"));
    expect(collectExtractModuleCanvasTargets({ snapshot: observationFor({ selectedElementIds, selectedElementSources }), source: sourceSnapshot, compiled })).toHaveLength(1);
    feature.dispose();
  });

  it("rejects a moduleBody-only Canvas selection and stale observation", () => {
    const { compiled, sourceSnapshot } = compiledFor(moduleSource);
    const body = compiled.document?.elements.find((element) => element.name === "Anchor");
    expect(body).toBeDefined();
    if (!body) return;
    const selectedSources = selectedElementSourcesForCanvasObservation([body.id], compiled, compiled.document?.elements ?? []);
    expect(selectedSources).toHaveLength(1);
    expect(collectExtractModuleCanvasTargets({
      snapshot: observationFor({ selectedElementIds: [body.id], selectedElementSources: selectedSources }),
      source: sourceSnapshot,
      compiled
    })).toEqual([]);
    expect(collectExtractModuleCanvasTargets({
      snapshot: observationFor({ selectedElementIds: [body.id], selectedElementSources: selectedSources, isCurrent: false }),
      source: sourceSnapshot,
      compiled
    })).toEqual([]);
  });

  it("follows InputBox and QuickPick normal naming and applies the complete planner batch once", async () => {
    const editor = editorFor(() => source, {
      start: source.indexOf("const first"),
      end: source.indexOf("const first") + "const first: number = width + 1".length,
      active: source.indexOf("const first")
    });
    const { session } = compiledFor(source);
    mocks.showInputBox.mockResolvedValue("Part");
    mocks.showQuickPick.mockResolvedValue({ label: "Use module name: PartModule" });
    const apply = vi.fn(async () => true);
    const navigate = vi.fn((): CanvasNavigationHandoffResult => ({ accepted: true }));
    const feature = commandFeatureFor({ editor, session, apply, navigate });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(mocks.showInputBox).toHaveBeenCalledWith(expect.objectContaining({
      title: "Instance name",
      prompt: "Instance name",
      value: "Extracted"
    }));
    expect(mocks.showQuickPick).toHaveBeenCalledWith([
      { label: "Use module name: PartModule" },
      { label: "Rename module..." }
    ], { title: "Module name", ignoreFocusOut: true });
    expect(apply).toHaveBeenCalledTimes(1);
    const applyCall = apply.mock.calls[0] as unknown as [unknown, number, string, readonly LineSplice[]] | undefined;
    expect(applyCall?.[3].length ?? 0).toBeGreaterThan(0);
    expect(navigate).not.toHaveBeenCalled();
    feature.dispose();
  });

  it.each(["readonly", "unsupported", "unavailable"] as const)("#1915 refuses %s active Source without probing Canvas", async mode => {
    const text = "nui 1\npoint Ordinary = coordinate(x: 1, y: 1)";
    const editor = editorFor(() => text, { start: 0, end: 0, active: 0 });
    const acquire = vi.fn(() => { throw new Error("unavailable current semantics"); });
    const canvas = vi.fn(() => null);
    const apply = vi.fn(async () => true);
    mocks.showErrorMessage.mockClear();
    mocks.writable = mode !== "readonly";
    if (mode === "unsupported") editor.document.languageId = "plaintext";
    mocks.registerCommand.mockImplementation((id: string, handler: () => unknown) => {
      if (id === VSCODE_EXTRACT_MODULE_COMMAND_ID) mocks.commandHandler = handler;
      return { dispose: vi.fn() };
    });
    const feature = registerVscodeExtractModuleCommandFeature({
      languageAnalysisSessionFor: acquire,
      activeSourceEditor: () => editor as never,
      sourceEditorForDocument: () => editor as never,
      activeCanvasEndpoint: canvas,
      navigateCanvasToSourceOffset: vi.fn(() => ({ accepted: true as const })),
      applySourceLineSplices: apply
    });
    try {
      expect(acquire).not.toHaveBeenCalled();
      await mocks.commandHandler?.();
      expect(mocks.showErrorMessage).toHaveBeenCalledOnce();
      expect(mocks.showErrorMessage.mock.calls[0]?.[0]).toContain(
        mode === "unavailable" ? "current Source semantic snapshot" : "writable .nui Source editor"
      );
      expect(acquire).toHaveBeenCalledTimes(mode === "unavailable" ? 1 : 0);
      expect(canvas).not.toHaveBeenCalled();
      expect(apply).not.toHaveBeenCalled();
      expect(mocks.showInputBox).not.toHaveBeenCalled();
    } finally {
      feature.dispose();
      mocks.writable = true;
    }
  });

  it("#1915 extracts the execution-time selection and preserves standalone geometry and references", async () => {
    const text = [
      "nui 1", "point Base = coordinate(x: 10, y: 20)", "// keep this note",
      "point Inside = offset(from: Base, dx: 1, dy: 2)",
      "point After = offset(from: Inside, dx: 3, dy: 4)"
    ].join("\n");
    const oldCaret = text.indexOf("point After");
    const editor = editorFor(() => text, { start: oldCaret, end: oldCaret, active: oldCaret });
    const { session } = compiledFor(text, true);
    const apply = vi.fn<(editor: unknown, version: number, sourceText: string, splices: readonly LineSplice[]) => Promise<boolean>>(async () => true);
    mocks.showInputBox.mockResolvedValue("Part");
    mocks.showQuickPick.mockResolvedValue({ label: "Use module name: PartModule" });
    const feature = commandFeatureFor({ editor, session, apply });
    try {
      const selected = positionAtOffset(text, text.indexOf("point Inside") + 2);
      editor.selection = { start: selected, end: selected, active: selected };
      await mocks.commandHandler?.();
      await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
      const [targetEditor, version, original, splices] = apply.mock.calls[0]!;
      expect([targetEditor, version, original]).toEqual([editor, 1, text]);
      const next = applyLineSplices(original, splices);
      expect(next).toBe([
        "nui 1", "point Base = coordinate(x: 10, y: 20)", "// keep this note",
        "module PartModule(Base: point) {",
        "  point Inside = offset(from: Base, dx: 1, dy: 2)",
        "  export {", "    Inside: Inside,", "  }", "}",
        "instance Part = PartModule(Base: Base)", "point After = offset(from: Part.Inside, dx: 3, dy: 4)"
      ].join("\n"));
      const compiled = compileDslDocument(next, { stagedRootScalarReferenceRoles: true });
      if (!isLastGoodDslDocument(compiled)) throw new Error("expected a valid extracted document");
      const result = evaluateElements(compiled.document.elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: undefined
      }));
      expect(result.errors).toEqual([]);
      const points = [...result.computedGeometry.values()];
      expect(points).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "point", x: 10, y: 20 }),
        expect.objectContaining({ kind: "point", x: 11, y: 22 }),
        expect.objectContaining({ kind: "point", x: 14, y: 26 })
      ]));
    } finally {
      feature.dispose();
    }
  });

  it("prefills Extracted when the preferred pair is unoccupied", async () => {
    const emptyTargetNamespaceSource = [
      "nui 1",
      "const value: number = 1"
    ].join("\n");
    const targetOffset = emptyTargetNamespaceSource.indexOf("const value");
    const editor = editorFor(() => emptyTargetNamespaceSource, { start: targetOffset, end: targetOffset, active: targetOffset });
    const { session } = compiledFor(emptyTargetNamespaceSource);
    mocks.showInputBox.mockResolvedValue("Extracted");
    mocks.showQuickPick.mockResolvedValue({ label: "Use module name: ExtractedModule" });
    const apply = vi.fn(async () => true);
    const feature = commandFeatureFor({ editor, session, apply });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(mocks.showInputBox).toHaveBeenCalledWith(expect.objectContaining({ value: "Extracted" }));
    expect(mocks.showQuickPick).toHaveBeenCalledWith([
      { label: "Use module name: ExtractedModule" },
      { label: "Rename module..." }
    ], { title: "Module name", ignoreFocusOut: true });
    expect(apply).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it.each([
    ["module", ["module ExtractedModule() {", "}"].join("\n")],
    ["instance", ["module Stamp() {", "}", "instance Extracted = Stamp()"].join("\n")]
  ])("advances the initial suggestion when the preferred %s name collides", async (_kind, occupiedSource) => {
    const collisionSource = ["nui 1", occupiedSource, "const value: number = 1"].join("\n");
    const targetOffset = collisionSource.indexOf("const value");
    const editor = editorFor(() => collisionSource, { start: targetOffset, end: targetOffset, active: targetOffset });
    const { session } = compiledFor(collisionSource);
    mocks.showInputBox.mockResolvedValue("Extracted2");
    mocks.showQuickPick.mockResolvedValue({ label: "Use module name: Extracted2Module" });
    const apply = vi.fn(async () => true);
    const feature = commandFeatureFor({ editor, session, apply });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(mocks.showInputBox).toHaveBeenCalledWith(expect.objectContaining({ value: "Extracted2" }));
    expect(mocks.showQuickPick).toHaveBeenCalledWith([
      { label: "Use module name: Extracted2Module" },
      { label: "Rename module..." }
    ], { title: "Module name", ignoreFocusOut: true });
    expect(apply).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it("chooses the smallest available paired suffix and derives its Module candidate", async () => {
    const occupiedSource = [
      "nui 1",
      "module ExtractedModule() {",
      "}",
      "module Extracted2Module() {",
      "}",
      "const value: number = 1"
    ].join("\n");
    const targetOffset = occupiedSource.indexOf("const value");
    const editor = editorFor(() => occupiedSource, { start: targetOffset, end: targetOffset, active: targetOffset });
    const { session } = compiledFor(occupiedSource);
    mocks.showInputBox.mockResolvedValue("Extracted3");
    mocks.showQuickPick.mockResolvedValue({ label: "Use module name: Extracted3Module" });
    const apply = vi.fn(async () => true);
    const feature = commandFeatureFor({ editor, session, apply });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(mocks.showInputBox).toHaveBeenCalledWith(expect.objectContaining({ value: "Extracted3" }));
    expect(mocks.showQuickPick).toHaveBeenCalledWith([
      { label: "Use module name: Extracted3Module" },
      { label: "Rename module..." }
    ], { title: "Module name", ignoreFocusOut: true });
    expect(apply).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it("keeps a user-edited instance name unsuffixed and derives its Module candidate", async () => {
    const editor = editorFor(() => source, {
      start: source.indexOf("const first"),
      end: source.indexOf("const first") + "const first: number = width + 1".length,
      active: source.indexOf("const first")
    });
    const { session } = compiledFor(source);
    mocks.showInputBox.mockResolvedValue("Part");
    mocks.showQuickPick.mockResolvedValue({ label: "Use module name: PartModule" });
    const apply = vi.fn(async () => true);
    const feature = commandFeatureFor({ editor, session, apply });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(mocks.showInputBox).toHaveBeenCalledWith(expect.objectContaining({ value: "Extracted" }));
    expect(mocks.showQuickPick).toHaveBeenCalledWith([
      { label: "Use module name: PartModule" },
      { label: "Rename module..." }
    ], { title: "Module name", ignoreFocusOut: true });
    expect(apply).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it("uses the explicit Rename module... second InputBox", async () => {
    const editor = editorFor(() => source, {
      start: source.indexOf("const first"),
      end: source.indexOf("const first") + "const first: number = width + 1".length,
      active: source.indexOf("const first")
    });
    const { session } = compiledFor(source);
    mocks.showInputBox.mockResolvedValueOnce("Part").mockResolvedValueOnce("Custom");
    mocks.showQuickPick.mockResolvedValue({ label: "Rename module..." });
    const apply = vi.fn(async () => true);
    const feature = commandFeatureFor({ editor, session, apply });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(mocks.showInputBox).toHaveBeenNthCalledWith(2, expect.objectContaining({ title: "Module name", prompt: "Module name" }));
    expect(apply).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it("requires explicit rename for an invalid or colliding deterministic module candidate", async () => {
    const collisionSource = [
      "nui 1",
      "module PartModule() {",
      "}",
      "const value: number = 1"
    ].join("\n");
    const targetOffset = collisionSource.indexOf("const value");
    const editor = editorFor(() => collisionSource, { start: targetOffset, end: targetOffset, active: targetOffset });
    const { session } = compiledFor(collisionSource);
    mocks.showInputBox.mockResolvedValue("Part");
    mocks.showQuickPick.mockResolvedValue({ label: "Use module name: PartModule" });
    const apply = vi.fn(async () => true);
    const feature = commandFeatureFor({ editor, session, apply });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(mocks.showInputBox).toHaveBeenCalledWith(expect.objectContaining({ value: "Extracted" }));
    expect(apply).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage.mock.calls.some(([message]) => String(message).includes("already used in this Source scope"))).toBe(true);
    feature.dispose();
  });

  it("keeps an edited-name Module collision on the explicit Rename module path", async () => {
    const collisionSource = [
      "nui 1",
      "module PartModule() {",
      "}",
      "const value: number = 1"
    ].join("\n");
    const targetOffset = collisionSource.indexOf("const value");
    const editor = editorFor(() => collisionSource, { start: targetOffset, end: targetOffset, active: targetOffset });
    const { session } = compiledFor(collisionSource);
    mocks.showInputBox.mockResolvedValueOnce("Part").mockResolvedValueOnce("Custom");
    mocks.showQuickPick.mockResolvedValue({ label: "Rename module..." });
    const apply = vi.fn(async () => true);
    const feature = commandFeatureFor({ editor, session, apply });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(mocks.showInputBox).toHaveBeenNthCalledWith(1, expect.objectContaining({ value: "Extracted" }));
    expect(mocks.showInputBox).toHaveBeenNthCalledWith(2, expect.objectContaining({
      title: "Module name",
      prompt: "Module name"
    }));
    expect(apply).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it("localizes naming presentation without changing the extraction flow", async () => {
    const editor = editorFor(() => source, {
      start: source.indexOf("const first"),
      end: source.indexOf("const first") + "const first: number = width + 1".length,
      active: source.indexOf("const first")
    });
    const { session } = compiledFor(source);
    mocks.showInputBox.mockResolvedValue("Part");
    mocks.showQuickPick.mockResolvedValue({ label: "Module 名に PartModule を使用" });
    const apply = vi.fn(async () => true);
    const feature = commandFeatureFor({ editor, session, apply, displayLanguage: "ja-JP" });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(mocks.showInputBox).toHaveBeenCalledWith(expect.objectContaining({ title: "インスタンス名", prompt: "インスタンス名" }));
    expect(mocks.showQuickPick).toHaveBeenCalledWith([
      { label: "Module 名に PartModule を使用" },
      { label: "Module 名を変更..." }
    ], { title: "Module 名", ignoreFocusOut: true });
    expect(apply).toHaveBeenCalledTimes(1);
    feature.dispose();
  });

  it.each([
    ["instance InputBox", undefined, undefined],
    ["QuickPick", "Part", undefined],
    ["module InputBox", "Part", "Rename module..."]
  ])("cancelling at %s leaves Source unchanged", async (_stage, instanceName, choice) => {
    const editor = editorFor(() => source, {
      start: source.indexOf("const first"),
      end: source.indexOf("const first") + "const first: number = width + 1".length,
      active: source.indexOf("const first")
    });
    const { session } = compiledFor(source);
    if (instanceName === undefined) {
      mocks.showInputBox.mockResolvedValue(undefined);
    } else if (choice === undefined) {
      mocks.showInputBox.mockResolvedValue(instanceName);
      mocks.showQuickPick.mockResolvedValue(undefined);
    } else {
      mocks.showInputBox.mockResolvedValueOnce(instanceName).mockResolvedValueOnce(undefined);
      mocks.showQuickPick.mockResolvedValue({ label: choice });
    }
    const apply = vi.fn(async () => true);
    const feature = commandFeatureFor({ editor, session, apply });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(apply).not.toHaveBeenCalled();
    expect(editor.document.getText()).toBe(source);
    feature.dispose();
  });

  it("propagates planner rejection and performs no edit", async () => {
    const versionOffset = 0;
    const editor = editorFor(() => source, { start: versionOffset, end: versionOffset, active: versionOffset });
    const { session } = compiledFor(source);
    mocks.showInputBox.mockResolvedValue("Part");
    mocks.showQuickPick.mockResolvedValue({ label: "Use module name: PartModule" });
    const apply = vi.fn(async () => true);
    const feature = commandFeatureFor({ editor, session, apply });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(apply).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("nuinuiCAD:"));
    feature.dispose();
  });

  it("fails closed when Source changes while naming is in progress", async () => {
    let currentSource = source;
    const editor = editorFor(() => currentSource, {
      start: source.indexOf("const first"),
      end: source.indexOf("const first") + "const first: number = width + 1".length,
      active: source.indexOf("const first")
    });
    const { session } = compiledFor(source);
    mocks.showInputBox.mockImplementation(async () => {
      currentSource = `${source}\nconst changed: number = 1`;
      editor.document.version = 2;
      return "Part";
    });
    mocks.showQuickPick.mockResolvedValue({ label: "Use module name: PartModule" });
    const apply = vi.fn(async () => true);
    const feature = commandFeatureFor({ editor, session, apply });

    await mocks.commandHandler?.();
    await flushCommand();

    expect(apply).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("state changed"));
    feature.dispose();
  });

  it("notifies without editing when Source semantic acquisition throws after naming", async () => {
    const offset = source.indexOf("const first") + 1;
    const editor = editorFor(() => source, { start: offset, end: offset, active: offset });
    const { session } = compiledFor(source);
    const apply = vi.fn(async () => true);
    const canvas = vi.fn(() => null);
    let releaseNaming!: (choice: { label: string }) => void;
    let failureVersion: number | undefined;
    const acquire = vi.fn(() => {
      if (failureVersion === editor.document.version) throw new Error("current compiler failure");
      return session;
    });
    mocks.showInputBox.mockResolvedValue("Part");
    mocks.showQuickPick.mockImplementation(() => new Promise<{ label: string }>(resolve => { releaseNaming = resolve; }));
    mocks.registerCommand.mockImplementation((id: string, handler: () => unknown) => {
      if (id === VSCODE_EXTRACT_MODULE_COMMAND_ID) mocks.commandHandler = handler;
      return { dispose: vi.fn() };
    });
    const feature = registerVscodeExtractModuleCommandFeature({
      languageAnalysisSessionFor: acquire,
      activeSourceEditor: () => editor as never,
      sourceEditorForDocument: () => editor as never,
      activeCanvasEndpoint: canvas,
      navigateCanvasToSourceOffset: vi.fn(() => ({ accepted: true as const })),
      applySourceLineSplices: apply
    });
    try {
      mocks.commandHandler?.();
      await vi.waitFor(() => expect(mocks.showQuickPick).toHaveBeenCalledOnce());
      expect(acquire).toHaveBeenCalledOnce();
      failureVersion = ++editor.document.version;
      releaseNaming({ label: "Use module name: PartModule" });
      await vi.waitFor(() => expect(mocks.showErrorMessage).toHaveBeenCalledExactlyOnceWith(
        "nuinuiCAD: Extract Module requires a current Source semantic snapshot."
      ));
      expect(acquire).toHaveBeenCalledTimes(2);
      expect(canvas).not.toHaveBeenCalled();
      expect(apply).not.toHaveBeenCalled();
    } finally {
      feature.dispose();
    }
  });

  it("refreshes a retained Canvas observation when Canvas becomes active", async () => {
    const initial = compiledFor(moduleSource);
    const sourceEditor = editorFor(
      () => moduleSource,
      {
        start: moduleSource.indexOf("instance First"),
        end: moduleSource.indexOf("instance First"),
        active: moduleSource.indexOf("instance First")
      },
      "file:///source-extract-lifecycle.nui"
    );
    const canvasEditor = editorFor(
      () => moduleSource,
      { start: 0, end: 0, active: 0 },
      "file:///canvas-extract-lifecycle.nui"
    );
    const first = initial.compiled.document?.elements.find((element) => element.name === "First");
    const body = initial.compiled.document?.elements.find((element) => element.name === "Anchor");
    expect(first && body).toBeTruthy();
    if (!first || !body) return;
    let currentObservation = observationFor({
      selectedElementIds: [first.id],
      selectedElementSources: selectedElementSourcesForCanvasObservation(
        [first.id],
        initial.compiled,
        initial.compiled.document?.elements ?? []
      )
    });
    let sourceActive = true;
    let canvasActive = false;
    let authoritativeReady = true;
    const endpoint: ExtractModuleCanvasEndpoint = {
      document: canvasEditor.document as never,
      panel: { webview: {} } as never,
      isAuthoritativeReady: () => authoritativeReady,
      observation: () => currentObservation as never
    };
    mocks.executeCommand.mockClear();
    mocks.registerCommand.mockImplementation(() => ({ dispose: vi.fn() }));
    const feature = registerVscodeExtractModuleCommandFeature({
      languageAnalysisSessionFor: () => initial.session,
      activeSourceEditor: () => sourceActive ? sourceEditor as never : undefined,
      sourceEditorForDocument: () => canvasEditor as never,
      activeCanvasEndpoint: () => canvasActive ? endpoint : null,
      navigateCanvasToSourceOffset: vi.fn((): CanvasNavigationHandoffResult => ({ accepted: true })),
      applySourceLineSplices: async () => true
    });

    feature.handleCanvasObservationPublication(canvasEditor.document as never);
    await flushCommand();
    expect(latestContextValueFor("nuinuiCAD.extractModuleCanvasTarget")).toBe(false);

    sourceActive = false;
    canvasActive = true;
    feature.handleCanvasViewStateChange();
    await flushCommand();
    expect(latestContextValueFor("nuinuiCAD.extractModuleCanvasTarget")).toBe(true);

    currentObservation = observationFor({
      selectedElementIds: [body.id],
      selectedElementSources: selectedElementSourcesForCanvasObservation(
        [body.id],
        initial.compiled,
        initial.compiled.document?.elements ?? []
      )
    });
    feature.handleCanvasViewStateChange();
    await flushCommand();
    expect(latestContextValueFor("nuinuiCAD.extractModuleCanvasTarget")).toBe(false);

    currentObservation = observationFor({
      selectedElementIds: [first.id],
      selectedElementSources: selectedElementSourcesForCanvasObservation(
        [first.id],
        initial.compiled,
        initial.compiled.document?.elements ?? []
      ),
      isCurrent: false
    });
    feature.handleCanvasViewStateChange();
    await flushCommand();
    expect(latestContextValueFor("nuinuiCAD.extractModuleCanvasTarget")).toBe(false);

    sourceActive = true;
    canvasActive = false;
    authoritativeReady = true;
    feature.handleCanvasViewStateChange();
    await flushCommand();
    expect(latestContextValueFor("nuinuiCAD.extractModuleSourceTarget")).toBe(true);
    expect(latestContextValueFor("nuinuiCAD.extractModuleCanvasTarget")).toBe(false);
    feature.dispose();
  });

  it("#2161 refuses Extract with hidden generated members and retires naming on same-target reselection", async () => {
    const fixture = postApplyCanvasLifecycleFixtureFor();
    const before = fixture.currentSource();
    try {
      fixture.setNativeSelection(1, true);
      await mocks.commandHandler?.();
      await flushCommand();
      expect(mocks.showInputBox).not.toHaveBeenCalled();
      expect(fixture.apply).not.toHaveBeenCalled();

      fixture.setNativeSelection(2);
      let release!: (value: { label: string }) => void;
      mocks.showQuickPick.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
      const attempt = mocks.commandHandler?.();
      await flushCommand();
      expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
      fixture.setNativeSelection(3, true);
      fixture.setNativeSelection(4); // Same authored projection; different selection authority.
      release({ label: "Use module name: PartModule" });
      await attempt;
      await flushCommand();
      expect(fixture.apply).not.toHaveBeenCalled();
      expect(fixture.currentSource()).toBe(before);

      await mocks.commandHandler?.();
      await flushCommand();
      expect(fixture.apply).toHaveBeenCalledTimes(1);
      expect(fixture.currentSource()).not.toBe(before);
    } finally {
      fixture.feature.dispose();
    }
  });

  it("retains post-apply navigation while Canvas is unavailable and delivers once on view-state reentry", async () => {
    const fixture = postApplyCanvasLifecycleFixtureFor();
    fixture.setDropEndpointAfterApply(true);

    await mocks.commandHandler?.();
    await flushCommand();

    expect(fixture.apply).toHaveBeenCalledTimes(1);
    expect(fixture.navigate).not.toHaveBeenCalled();

    fixture.setActiveEndpoint(fixture.endpoint);
    fixture.setAuthoritativeReady(true);
    fixture.feature.handleCanvasViewStateChange();

    expect(fixture.navigate).toHaveBeenCalledTimes(1);
    expect(fixture.navigate).toHaveBeenCalledWith(
      fixture.endpoint,
      fixture.currentSource().indexOf("instance Part")
    );

    fixture.feature.handleCanvasAuthoritativeDocumentReady(fixture.editor.document as never, 2);
    fixture.feature.handleCanvasObservationPublication(fixture.editor.document as never);
    fixture.feature.handleCanvasViewStateChange();
    expect(fixture.navigate).toHaveBeenCalledTimes(1);
    fixture.feature.dispose();
  });

  it("retains a retryable navigation refusal until an existing Canvas retry signal accepts it", async () => {
    const fixture = postApplyCanvasLifecycleFixtureFor();
    fixture.setNavigationResult({ accepted: false, retryable: true });

    await mocks.commandHandler?.();
    await flushCommand();
    expect(fixture.apply).toHaveBeenCalledTimes(1);
    expect(fixture.navigate).not.toHaveBeenCalled();

    fixture.setAuthoritativeReady(true);
    fixture.feature.handleCanvasViewStateChange();
    expect(fixture.navigate).toHaveBeenCalledTimes(1);

    fixture.setNavigationResult({ accepted: true });
    fixture.feature.handleCanvasObservationPublication(fixture.editor.document as never);
    expect(fixture.navigate).toHaveBeenCalledTimes(2);
    expect(fixture.navigate).toHaveBeenNthCalledWith(
      2,
      fixture.endpoint,
      fixture.currentSource().indexOf("instance Part")
    );

    fixture.feature.handleCanvasAuthoritativeDocumentReady(fixture.editor.document as never, 2);
    fixture.feature.handleCanvasObservationPublication(fixture.editor.document as never);
    fixture.feature.handleCanvasViewStateChange();
    expect(fixture.navigate).toHaveBeenCalledTimes(2);
    fixture.feature.dispose();
  });

  it("consumes a terminal navigation refusal instead of retaining the handoff", async () => {
    const fixture = postApplyCanvasLifecycleFixtureFor();
    fixture.setNavigationResult({ accepted: false, retryable: false });

    await mocks.commandHandler?.();
    await flushCommand();
    fixture.setAuthoritativeReady(true);
    fixture.feature.handleCanvasViewStateChange();
    expect(fixture.navigate).toHaveBeenCalledTimes(1);

    fixture.setNavigationResult({ accepted: true });
    fixture.feature.handleCanvasObservationPublication(fixture.editor.document as never);
    fixture.feature.handleCanvasAuthoritativeDocumentReady(fixture.editor.document as never, 2);
    fixture.feature.handleCanvasViewStateChange();
    expect(fixture.navigate).toHaveBeenCalledTimes(1);
    fixture.feature.dispose();
  });

  it("clears retained navigation when the originating Canvas session is disposed", async () => {
    const fixture = postApplyCanvasLifecycleFixtureFor();
    fixture.setDropEndpointAfterApply(true);

    await mocks.commandHandler?.();
    await flushCommand();
    fixture.feature.handleCanvasSessionDispose(fixture.editor.document as never, fixture.endpoint.panel);
    fixture.setActiveEndpoint(fixture.endpoint);
    fixture.setAuthoritativeReady(true);
    fixture.feature.handleCanvasAuthoritativeDocumentReady(fixture.editor.document as never, 2);
    fixture.feature.handleCanvasObservationPublication(fixture.editor.document as never);
    fixture.feature.handleCanvasViewStateChange();

    expect(fixture.navigate).not.toHaveBeenCalled();
    fixture.feature.dispose();
  });

  it("does not clear retained navigation for an unrelated Canvas session disposal", async () => {
    const fixture = postApplyCanvasLifecycleFixtureFor();
    fixture.setDropEndpointAfterApply(true);

    await mocks.commandHandler?.();
    await flushCommand();
    const unrelatedPanel = { webview: {} } as never;
    fixture.feature.handleCanvasSessionDispose(fixture.editor.document as never, unrelatedPanel);
    fixture.setActiveEndpoint(fixture.endpoint);
    fixture.setAuthoritativeReady(true);
    fixture.feature.handleCanvasViewStateChange();

    expect(fixture.navigate).toHaveBeenCalledTimes(1);
    fixture.feature.dispose();
  });

  it("fails closed when a replacement Canvas panel becomes active for the same document", async () => {
    const fixture = postApplyCanvasLifecycleFixtureFor();
    fixture.setDropEndpointAfterApply(true);

    await mocks.commandHandler?.();
    await flushCommand();

    const otherEndpoint: ExtractModuleCanvasEndpoint = {
      document: fixture.editor.document as never,
      panel: { webview: {} } as never,
      isAuthoritativeReady: () => true,
      observation: () => null
    };
    fixture.setActiveEndpoint(otherEndpoint);
    fixture.setAuthoritativeReady(true);
    fixture.feature.handleCanvasViewStateChange();
    expect(fixture.navigate).not.toHaveBeenCalled();

    fixture.setActiveEndpoint(fixture.endpoint);
    fixture.feature.handleCanvasViewStateChange();
    expect(fixture.navigate).not.toHaveBeenCalled();
    fixture.feature.dispose();
  });

  it.each(["source", "version"])("clears pending navigation after post-edit %s drift", async (drift) => {
    const fixture = postApplyCanvasLifecycleFixtureFor();

    await mocks.commandHandler?.();
    await flushCommand();
    const appliedSource = fixture.currentSource();
    if (drift === "source") fixture.setSource(`${appliedSource}\nconst drift: number = 1`);
    else fixture.editor.document.version = 3;
    fixture.setAuthoritativeReady(true);
    fixture.feature.handleCanvasViewStateChange();
    expect(fixture.navigate).not.toHaveBeenCalled();

    fixture.setSource(appliedSource);
    fixture.editor.document.version = 2;
    fixture.feature.handleCanvasViewStateChange();
    expect(fixture.navigate).not.toHaveBeenCalled();
    fixture.feature.dispose();
  });

  it("clears pending navigation when the document closes", async () => {
    const fixture = postApplyCanvasLifecycleFixtureFor();

    await mocks.commandHandler?.();
    await flushCommand();
    fixture.feature.handleDocumentClose(fixture.editor.document as never);
    fixture.setAuthoritativeReady(true);
    fixture.feature.handleCanvasViewStateChange();

    expect(fixture.navigate).not.toHaveBeenCalled();
    fixture.feature.dispose();
  });

  it("clears pending navigation when the feature is disposed", async () => {
    const fixture = postApplyCanvasLifecycleFixtureFor();

    await mocks.commandHandler?.();
    await flushCommand();
    fixture.feature.dispose();
    fixture.setAuthoritativeReady(true);
    fixture.feature.handleCanvasAuthoritativeDocumentReady(fixture.editor.document as never, 2);
    fixture.feature.handleCanvasObservationPublication(fixture.editor.document as never);
    fixture.feature.handleCanvasViewStateChange();

    expect(fixture.navigate).not.toHaveBeenCalled();
  });

  it("waits for the authoritative new Canvas state, resolves the generated instance, and navigates by new source offset", async () => {
    let currentSource = moduleSource;
    const initial = compiledFor(moduleSource);
    const { session } = initial;
    const editor = editorFor(() => currentSource, { start: 0, end: 0, active: 0 }, "file:///canvas-extract.nui");
    editor.document.getText = () => currentSource;
    const first = initial.compiled.document?.elements.find((element) => element.name === "First");
    expect(first).toBeDefined();
    if (!first) return;
    const initialSources = selectedElementSourcesForCanvasObservation([first.id], initial.compiled, initial.compiled.document?.elements ?? []);
    let currentObservation = observationFor({ selectedElementIds: [first.id], selectedElementSources: initialSources });
    let authoritativeReady = true;
    const endpoint: ExtractModuleCanvasEndpoint = {
      document: editor.document as never,
      panel: { webview: {} } as never,
      isAuthoritativeReady: () => authoritativeReady,
      observation: () => currentObservation as never
    };
    const navigate = vi.fn((): CanvasNavigationHandoffResult => ({ accepted: true }));
    mocks.showInputBox.mockResolvedValue("Part");
    mocks.showQuickPick.mockResolvedValue({ label: "Use module name: PartModule" });
    mocks.registerCommand.mockImplementation((id: string, handler: () => unknown) => {
      if (id === VSCODE_EXTRACT_MODULE_COMMAND_ID) mocks.commandHandler = handler;
      return { dispose: vi.fn() };
    });
    let appliedSource = "";
    const apply = vi.fn(async (_editor, version, expectedSource, splices) => {
      expect(version).toBe(1);
      expect(expectedSource).toBe(moduleSource);
      authoritativeReady = false;
      appliedSource = applyLineSplices(expectedSource, splices);
      currentSource = appliedSource;
      editor.document.version = 2;
      session.replaceSource(currentSource);
      const next = currentCompiledSemanticSnapshotFor(session, {
        normalizedSource: currentSource,
        sourceRevision: session.getSourceRevision()
      })?.compiled;
      if (!next) throw new Error("expected post-edit compilation");
      const generated = next.document?.elements.find((element) => element.name === "First");
      expect(generated).toBeDefined();
      currentObservation = observationFor({
        documentVersion: 2,
        selectedElementIds: generated ? [generated.id] : [],
        selectedElementSources: generated
          ? selectedElementSourcesForCanvasObservation([generated.id], next, next.document?.elements ?? [])
          : []
      });
      return true;
    });
    const feature = registerVscodeExtractModuleCommandFeature({
      languageAnalysisSessionFor: () => session,
      activeSourceEditor: () => undefined,
      sourceEditorForDocument: () => editor as never,
      activeCanvasEndpoint: () => endpoint,
      navigateCanvasToSourceOffset: navigate,
      applySourceLineSplices: apply
    });

    await mocks.commandHandler?.();
    await flushCommand();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();

    authoritativeReady = true;
    feature.handleCanvasAuthoritativeDocumentReady(editor.document as never, 2);

    expect(appliedSource).toContain("instance Part = PartModule()");
    expect(navigate).toHaveBeenCalledWith(endpoint, appliedSource.indexOf("instance Part = PartModule()"));
    feature.dispose();
  });
});
