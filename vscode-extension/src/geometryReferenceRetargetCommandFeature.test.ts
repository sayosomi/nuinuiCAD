import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../../src/geometry/rustEvaluationRunner";
import { beforeEach, describe, expect, inject, it, vi } from "vitest";
import * as nuiLanguage from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import * as languageAnalysis from "./languageAnalysisSession";
import { createLanguageAnalysisSession, type NuiLanguageAnalysisSession } from "./languageAnalysisSession";

const mocks = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  executeCommand: vi.fn(),
  showErrorMessage: vi.fn(),
  showQuickPick: vi.fn(),
  activeTextEditor: undefined as TestEditor | undefined,
  writable: true,
  activeEditorListeners: [] as Array<(editor: TestEditor | undefined) => void>,
  selectionListeners: [] as Array<(event: { textEditor: TestEditor }) => void>,
  documentChangeListeners: [] as Array<(event: { document: TestDocument }) => void>,
  closeListeners: [] as Array<(document: TestDocument) => void>
}));

type TestPosition = { line: number; character: number };
type TestRange = { start: TestPosition; end: TestPosition };
type TestSelection = TestRange & { active: TestPosition; anchor: TestPosition };
type TestDocument = {
  readonly uri: { scheme: string; toString: () => string };
  readonly fileName: string;
  readonly languageId: string;
  readonly version: number;
  getText: () => string;
  offsetAt: (position: TestPosition) => number;
  positionAt: (offset: number) => TestPosition;
};
type TestEditor = {
  document: TestDocument;
  selection: TestSelection;
  edit: ReturnType<typeof vi.fn>;
  replaceCalls: Array<{ range: TestRange; text: string }>;
};

const disposableFor = (dispose: () => void = () => undefined) => ({ dispose });
const removeListener = <T,>(listeners: T[], listener: T): void => {
  const index = listeners.indexOf(listener);
  if (index >= 0) listeners.splice(index, 1);
};

vi.mock("vscode", () => {
  class Range {
    constructor(public readonly start: TestPosition, public readonly end: TestPosition) {}
  }
  return {
    Range,
    Disposable: {
      from: (...items: Array<{ dispose: () => void }>) => disposableFor(() => {
        for (const item of items) item.dispose();
      })
    },
    commands: {
      registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
        mocks.commands.set(id, handler);
        return disposableFor(() => mocks.commands.delete(id));
      },
      executeCommand: mocks.executeCommand
    },
    window: {
      get activeTextEditor() {
        return mocks.activeTextEditor;
      },
      showErrorMessage: mocks.showErrorMessage,
      showQuickPick: mocks.showQuickPick,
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
      fs: { isWritableFileSystem: () => mocks.writable },
      onDidChangeTextDocument: (listener: (event: { document: TestDocument }) => void) => {
        mocks.documentChangeListeners.push(listener);
        return disposableFor(() => removeListener(mocks.documentChangeListeners, listener));
      },
      onDidCloseTextDocument: (listener: (document: TestDocument) => void) => {
        mocks.closeListeners.push(listener);
        return disposableFor(() => removeListener(mocks.closeListeners, listener));
      }
    }
  };
});

import {
  registerVscodeGeometryReferenceRetargetFeature,
  VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID
} from "./geometryReferenceRetargetCommandFeature";

const sourceWithReplacement = (lineEnding = "\n"): string => [
  "nui 1",
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 20, y: 0)",
  "point First = offset(from: A, dx: 1, dy: 0)",
  "point Second = offset(from: A, dx: 2, dy: 0)"
].join(lineEnding);

const sourceWithoutReplacement = [
  "nui 1",
  "point A = coordinate(x: 0, y: 0)",
  "point Use = offset(from: A, dx: 1, dy: 0)"
].join("\n");

const createEditor = (initialSource: string, selectionOffset: number) => {
  const state = { source: initialSource, version: 7 };
  const document: TestDocument = {
    uri: { scheme: "file", toString: () => "file:///tmp/retarget.nui" },
    fileName: "/tmp/retarget.nui",
    languageId: "nui",
    get version() { return state.version; },
    getText: () => state.source,
    offsetAt: (position) => {
      const starts = [0];
      for (const match of state.source.matchAll(/\r?\n/g)) starts.push((match.index ?? 0) + match[0].length);
      const line = Math.min(Math.max(position.line, 0), starts.length - 1);
      return Math.min(starts[line]! + Math.max(position.character, 0), state.source.length);
    },
    positionAt: (offset) => {
      const bounded = Math.min(Math.max(offset, 0), state.source.length);
      const prefix = state.source.slice(0, bounded);
      const line = [...prefix.matchAll(/\r?\n/g)].length;
      const lastNewline = prefix.lastIndexOf("\n");
      return { line, character: bounded - (lastNewline + 1) };
    }
  };
  const position = document.positionAt(selectionOffset);
  const selection: TestSelection = {
    start: position,
    end: position,
    active: position,
    anchor: position
  };
  const replaceCalls: Array<{ range: TestRange; text: string }> = [];
  const editor: TestEditor = {
    document,
    selection,
    replaceCalls,
    edit: vi.fn(async (callback: (builder: { replace: (range: TestRange, text: string) => void }) => void) => {
      const replacements: Array<{ from: number; to: number; range: TestRange; text: string }> = [];
      callback({
        replace: (range, text) => {
          const from = document.offsetAt(range.start);
          const to = document.offsetAt(range.end);
          replacements.push({ from, to, range, text });
          replaceCalls.push({ range, text });
        }
      });
      for (const replacement of [...replacements].sort((left, right) => right.from - left.from)) {
        state.source = `${state.source.slice(0, replacement.from)}${replacement.text}${state.source.slice(replacement.to)}`;
      }
      state.version += 1;
      return true;
    })
  };
  return {
    editor,
    document,
    source: () => state.source,
    bumpSource: (nextSource: string) => {
      state.source = nextSource;
      state.version += 1;
    },
    setSelectionOffset: (offset: number) => {
      const next = document.positionAt(offset);
      editor.selection = { start: next, end: next, active: next, anchor: next };
    }
  };
};

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

const registerFor = async (fixture: ReturnType<typeof createEditor>, displayLanguage = "en") => {
  mocks.activeTextEditor = fixture.editor;
  const sessions = new Map<string, NuiLanguageAnalysisSession>();
  const feature = registerVscodeGeometryReferenceRetargetFeature({
      languageAnalysisSessionFor: (document) => {
      const key = document.uri.toString();
      const existing = sessions.get(key);
      if (existing) return existing;
      const session = createLanguageAnalysisSession(document.getText());
      sessions.set(key, session);
        return session;
    },
    displayLanguageFor: () => displayLanguage
  });
  await flush();
  return { feature, command: mocks.commands.get(VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID)!, sessions };
};

beforeEach(() => {
  mocks.commands.clear();
  mocks.executeCommand.mockReset();
  mocks.executeCommand.mockResolvedValue(undefined);
  mocks.showErrorMessage.mockReset();
  mocks.showErrorMessage.mockResolvedValue(undefined);
  mocks.showQuickPick.mockReset();
  mocks.activeTextEditor = undefined;
  mocks.writable = true;
  mocks.activeEditorListeners = [];
  mocks.selectionListeners = [];
  mocks.documentChangeListeners = [];
  mocks.closeListeners = [];
});

describe("VS Code geometry-reference retarget feature", () => {
  it("does not acquire, synchronize, or search Source during registration or ordinary editor events", async () => {
    const source = `${sourceWithReplacement()}\n// from: A`;
    const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
    mocks.activeTextEditor = fixture.editor;
    const session = createLanguageAnalysisSession(source);
    const acquire = vi.fn(() => session);
    const read = vi.spyOn(fixture.document, "getText");
    const synchronize = vi.spyOn(session, "replaceSource");
    const snapshot = vi.spyOn(languageAnalysis, "currentCompiledSemanticSnapshotFor");
    const query = vi.spyOn(nuiLanguage, "queryDslGeometryReferenceRetargetTarget");
    const plan = vi.spyOn(nuiLanguage, "planDslGeometryReferenceRetargetEditsResult");
    const feature = registerVscodeGeometryReferenceRetargetFeature({ languageAnalysisSessionFor: acquire });
    const counts = () => [acquire, read, synchronize, snapshot, query, plan].map(spy => spy.mock.calls.length);
    try {
      expect.soft(counts(), "registration").toEqual([0, 0, 0, 0, 0, 0]);
      for (const listener of mocks.activeEditorListeners) listener(fixture.editor);
      for (const offset of [source.indexOf("from: A") + "from: ".length,
        source.indexOf("point A") + "point ".length, source.lastIndexOf("A")]) {
        fixture.setSelectionOffset(offset);
        for (const listener of mocks.selectionListeners) listener({ textEditor: fixture.editor });
      }
      fixture.bumpSource(source.replace("dx: 1", "dx: 3"));
      for (const listener of mocks.documentChangeListeners) listener({ document: fixture.document });
      for (const listener of mocks.closeListeners) listener(fixture.document);
      expect.soft(counts(), "switch, selection, edit and close").toEqual([0, 0, 0, 0, 0, 0]);

      // Real positive control: the same feature/session resolves A and prepares a picker
      // only after invocation. Cancelling never asks the planner or changes the Source.
      fixture.setSelectionOffset(fixture.source().indexOf("from: A") + "from: ".length);
      const previouslyQueried = query.mock.calls.length;
      const previouslyPlanned = plan.mock.calls.length;
      await mocks.commands.get(VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID)?.();
      expect(query.mock.calls.length - previouslyQueried).toBeGreaterThan(0);
      expect(mocks.showQuickPick.mock.calls[0]?.[0]).toEqual([expect.objectContaining({ label: "B" })]);
      expect(plan).toHaveBeenCalledTimes(previouslyPlanned);
      expect(fixture.editor.edit).not.toHaveBeenCalled();
    } finally {
      feature.dispose();
      for (const spy of [read, synchronize, snapshot, query, plan]) spy.mockRestore();
    }
  });

  it.each(["unsupported", "readonly"] as const)("does not execute on %s Source", async mode => {
    const source = sourceWithReplacement();
    const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
    if (mode === "unsupported") {
      Object.defineProperty(fixture.document, "languageId", { value: "plaintext" });
    } else {
      mocks.writable = false;
    }
    const { feature, command } = await registerFor(fixture);
    try {
      await command();
      expect(mocks.showQuickPick).not.toHaveBeenCalled();
      expect(fixture.editor.edit).not.toHaveBeenCalled();
    } finally {
      feature.dispose();
    }
  });

  it("preserves fail-closed execution for a real imported Module when the Source session has no exact edit proof", async () => {
    const library = "nui 1\nexport module Marker(base: point) {\n  point Tip = offset(from: base, dx: 10, dy: 0)\n  export { Tip: Tip }\n}\n";
    const source = sourceWithReplacement()
      .replace("nui 1", 'nui 1\nimport "./library.nui" as lib')
      + "\ninstance M = lib::Marker(base: A)\npoint Foreign = offset(from: M.Tip, dx: 5, dy: 0)";
    const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
    const root = {
      kind: "root-current" as const,
      documentId: documentIdFromHost(fixture.document.uri.toString()),
      normalizedSource: source,
      sourceRevision: 1
    };
    const dependency = {
      kind: "dependency-saved" as const,
      documentId: documentIdFromHost("file:///tmp/library.nui"),
      savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:issue1916-library"),
      normalizedSource: library
    };
    const graph = await buildMultiDocumentImportGraph({
      root,
      stagedAuthoredEndpoint: true,
      declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async (id, path) => id === root.documentId && path === "./library.nui"
        ? { status: "loaded", snapshot: dependency }
        : { status: "failed", reason: "missing" } }
    });
    expect(graph.valid).toBe(true);
    const runtime = nuiLanguage.createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }));
    expect(runtime.valid).toBe(true);
    const artifact = graph.nodes.get(root.documentId)?.artifact;
    if (!artifact) throw new Error("Expected root artifact");
    const compiled = nuiLanguage.compileDslDocument(source, {
      preparsed: artifact.parsed,
      stagedRootScalarReferenceRoles: true,
      assignedStatementIds: artifact.statementIdByStatementIndex,
      moduleRuntimeContext: runtime,
      sourceRevision: root.sourceRevision
    });
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document).not.toBeNull();

    const { feature, command } = await registerFor(fixture);
    try {
      await command();
      fixture.setSelectionOffset(source.indexOf("M.Tip") + "M.".length);
      await command();
      expect(mocks.showErrorMessage).toHaveBeenCalledTimes(2);
      expect(mocks.showQuickPick).not.toHaveBeenCalled();
      expect(fixture.editor.edit).not.toHaveBeenCalled();
      expect(fixture.source()).toBe(source);
      expect(graph.nodes.get(dependency.documentId)?.artifact.source).toEqual(dependency);
    } finally {
      feature.dispose();
    }
  });

  it("fails closed on a non-target caret without mutation", async () => {
    const fixture = createEditor(sourceWithReplacement(), 0);
    const { feature, command } = await registerFor(fixture);

    await command();

    expect(fixture.editor.edit).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: Place the Source caret on an exact geometry reference to replace it."
    );
    feature.dispose();
  });

  it("passes searchable, disambiguated candidate presentation to native QuickPick", async () => {
    const source = [
      "nui 1",
      "namespace Outer {",
      "  point A = coordinate(x: 0, y: 0)",
      "}",
      "namespace Other {",
      "  point B = coordinate(x: 20, y: 0)",
      "}",
      "point Use = offset(from: Outer::A, dx: 1, dy: 0)"
    ].join("\n");
    const fixture = createEditor(source, source.indexOf("Outer::A") + "Outer::".length);
    mocks.showQuickPick.mockResolvedValue(undefined);
    const { feature, command } = await registerFor(fixture);

    await command();

    const [items, options] = mocks.showQuickPick.mock.calls[0] ?? [];
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      label: "B",
      description: "point geometry",
      detail: "Reference path: Other::B"
    });
    expect(options).toMatchObject({ matchOnDescription: true, matchOnDetail: true });
    expect(fixture.editor.edit).not.toHaveBeenCalled();
    feature.dispose();
  });

  it("localizes candidate presentation while preserving the semantic candidate", async () => {
    const fixture = createEditor(sourceWithReplacement(), sourceWithReplacement().indexOf("from: A") + "from: ".length);
    mocks.showQuickPick.mockResolvedValue(undefined);
    const { feature } = await registerFor(fixture, "ja-JP");

    await mocks.commands.get(VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID)?.();

    const [items] = mocks.showQuickPick.mock.calls[0] ?? [];
    expect(items?.[0]).toMatchObject({
      label: "B",
      description: "point ジオメトリ",
      detail: "参照パス: B, B"
    });
    feature.dispose();
  });

  it("reports zero compatible candidates without opening a picker or editing", async () => {
    const source = sourceWithoutReplacement;
    const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
    const { feature, command } = await registerFor(fixture);

    await command();

    expect(mocks.showQuickPick).not.toHaveBeenCalled();
    expect(fixture.editor.edit).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: No compatible geometry replacement is available for this reference."
    );
    feature.dispose();
  });

  it("applies every planned replacement in one native edit transaction", async () => {
    const source = sourceWithReplacement();
    const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
    mocks.showQuickPick.mockImplementation(async (items: readonly unknown[]) => items[0]);
    const { feature, command, sessions } = await registerFor(fixture);

    await command();

    expect(fixture.source()).toBe(source.replaceAll("from: A", "from: B"));
    expect(fixture.editor.edit).toHaveBeenCalledTimes(1);
    expect(fixture.editor.replaceCalls).toHaveLength(2);
    expect(fixture.editor.edit.mock.calls[0]?.[1]).toEqual({ undoStopBefore: true, undoStopAfter: true });

    const session = sessions.get(fixture.document.uri.toString());
    if (!session) throw new Error("Expected the invoked real Source session");
    session.replaceSource(fixture.source());
    const current = { normalizedSource: fixture.source(), sourceRevision: session.getSourceRevision() };
    const semantic = languageAnalysis.currentCompiledSemanticSnapshotFor(session, current);
    const replacement = semantic?.compiled?.document?.elements.find(element => element.name === "B");
    expect(replacement).toBeDefined();
    const uses = [...fixture.source().matchAll(/from: B/g)];
    expect(uses).toHaveLength(2);
    for (const use of uses) {
      expect(nuiLanguage.queryDslGeometryReferenceRetargetTarget(
        { source: current, semantic }, use.index! + "from: ".length
      )?.identity).toEqual({ kind: "element", elementId: replacement?.id });
    }
    feature.dispose();
  });

  it("cancels without editing when the document version changes while QuickPick is active", async () => {
    const source = sourceWithReplacement();
    const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
    let resolvePick: ((item: unknown) => void) | undefined;
    mocks.showQuickPick.mockImplementation(() => new Promise((resolve) => {
      resolvePick = resolve;
    }));
    const { feature, command } = await registerFor(fixture);
    const pending = command();
    await flush();

    const item = mocks.showQuickPick.mock.calls[0]?.[0]?.[0];
    fixture.bumpSource(source.replace("dx: 1", "dx: 9"));
    resolvePick?.(item);
    await pending;

    expect(fixture.editor.edit).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: Source changed while choosing a replacement. No changes were made."
    );
    feature.dispose();
  });

  it("rejects a retired editor and succeeds only on a fresh explicit invocation", async () => {
    const source = sourceWithReplacement();
    const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
    const current = createEditor(source, source.indexOf("from: A") + "from: ".length);
    let resolvePick: ((item: unknown) => void) | undefined;
    mocks.showQuickPick.mockImplementationOnce(() => new Promise(resolve => { resolvePick = resolve; }))
      .mockImplementation(async (items: readonly unknown[]) => items[0]);
    const { feature, command } = await registerFor(fixture);
    try {
      const pending = command();
      await flush();
      expect(resolvePick).toBeDefined();
      mocks.activeTextEditor = current.editor;
      resolvePick?.(mocks.showQuickPick.mock.calls[0]?.[0]?.[0]);
      await pending;
      expect(fixture.editor.edit).not.toHaveBeenCalled();
      expect(current.editor.edit).not.toHaveBeenCalled();
      await command();
      expect(current.editor.edit).toHaveBeenCalledTimes(1);
      expect(current.source()).toBe(source.replaceAll("from: A", "from: B"));
    } finally {
      feature.dispose();
    }
  });

  it("rejects a missing current snapshot and an incomplete edit without a partial mutation", async () => {
    const source = sourceWithReplacement();
    const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
    const { feature, command } = await registerFor(fixture);
    const stale = vi.spyOn(languageAnalysis, "currentCompiledSemanticSnapshotFor").mockReturnValueOnce(undefined);
    try {
      await command();
      expect(mocks.showErrorMessage).toHaveBeenCalledWith(
        "nuinuiCAD: Current Source semantics are unavailable. Fix the current Source diagnostics and try again."
      );
      fixture.bumpSource(source.replace("from: A", "from: Missing"));
      await command();
      expect(mocks.showQuickPick).not.toHaveBeenCalled();
      expect(fixture.editor.edit).not.toHaveBeenCalled();
      fixture.bumpSource(source);
      mocks.showQuickPick.mockImplementation(async (items: readonly unknown[]) => items[0]);
      await command();
      expect(fixture.editor.edit).toHaveBeenCalledTimes(1);
      expect(fixture.source()).toBe(source.replaceAll("from: A", "from: B"));
    } finally {
      stale.mockRestore();
      feature.dispose();
    }
  });

  it("reports planner rejection without editing", async () => {
    const source = sourceWithReplacement();
    const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
    mocks.showQuickPick.mockImplementation(async (items: readonly { candidate: { identity: unknown } }[]) => {
      const item = items[0]!;
      return {
        ...item,
        candidate: {
          ...item.candidate,
          identity: { kind: "element", elementId: "missing" }
        }
      };
    });
    const { feature, command } = await registerFor(fixture);

    await command();

    expect(fixture.editor.edit).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: The selected geometry is no longer an available replacement. Run the command again."
    );
    feature.dispose();
  });

  it("maps normalized plans to CRLF raw ranges without offset drift", async () => {
    const source = sourceWithReplacement("\r\n");
    const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
    mocks.showQuickPick.mockImplementation(async (items: readonly unknown[]) => items[0]);
    const { feature, command } = await registerFor(fixture);

    await command();

    expect(fixture.source()).toBe(source.replaceAll("from: A", "from: B"));
    expect(fixture.editor.replaceCalls.map(({ range, text }) => ({
      start: range.start,
      end: range.end,
      text
    }))).toEqual([
      {
        start: fixture.document.positionAt(source.indexOf("from: A") + "from: ".length),
        end: fixture.document.positionAt(source.indexOf("from: A") + "from: ".length + 1),
        text: "B"
      },
      {
        start: fixture.document.positionAt(source.lastIndexOf("A")),
        end: fixture.document.positionAt(source.lastIndexOf("A") + 1),
        text: "B"
      }
    ]);
    feature.dispose();
  });
});

describe("#2198 native catalogue and Canvas handoff", () => {
  it.each(["name", "canvas"] as const)("uses the same exact edit from %s", async entry => {
    const source = sourceWithReplacement("\r\n");
    const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
    mocks.activeTextEditor = fixture.editor;
    const chooseCanvasCandidate = vi.fn<NonNullable<Parameters<typeof registerVscodeGeometryReferenceRetargetFeature>[0]["chooseCanvasCandidate"]>>()
      .mockImplementation(async current => {
        expect(current.documentVersion).toBe(fixture.document.version);
        expect(fixture.editor.edit).not.toHaveBeenCalled();
        expect(current.proofs).toHaveLength(1);
        expect(current.isSourceCurrent()).toBe(true);
        return current.proofs[0]!.candidateIndex;
      });
    const feature = registerVscodeGeometryReferenceRetargetFeature({
      languageAnalysisSessionFor: () => createLanguageAnalysisSession(source),
      chooseCanvasCandidate
    });
    mocks.showQuickPick.mockImplementation(async items => items.find((item: {entryType: string}) => item.entryType === entry));
    try {
      await mocks.commands.get(VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID)!();
      expect(mocks.showQuickPick.mock.calls[0]?.[0]).toEqual([
        expect.objectContaining({ label: "B" }), expect.objectContaining({ label: "Choose from Canvas…" })
      ]);
      expect(chooseCanvasCandidate).toHaveBeenCalledTimes(entry === "canvas" ? 1 : 0);
      expect(fixture.source()).toBe(source.replaceAll("from: A", "from: B"));
      expect(fixture.editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    } finally { feature.dispose(); }
  });

  it("does not hand off to Canvas when the Source caret moved while the catalogue was open", async () => {
    const source = sourceWithReplacement();
    const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
    mocks.activeTextEditor = fixture.editor;
    const chooseCanvasCandidate = vi.fn(async () => 0);
    const feature = registerVscodeGeometryReferenceRetargetFeature({
      languageAnalysisSessionFor: () => createLanguageAnalysisSession(source),
      chooseCanvasCandidate
    });
    mocks.showQuickPick.mockImplementation(async items => {
      const moved = fixture.document.positionAt(source.lastIndexOf("from: A") + "from: ".length);
      Object.assign(fixture.editor.selection, { start: moved, end: moved, anchor: moved, active: moved });
      return items.find((item: {entryType: string}) => item.entryType === "canvas");
    });
    try {
      await mocks.commands.get(VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID)!();
      expect(chooseCanvasCandidate).not.toHaveBeenCalled();
      expect(fixture.editor.edit).not.toHaveBeenCalled();
      expect(fixture.source()).toBe(source);
    } finally { feature.dispose(); }
  });

  it.each(["cancel", "not-in-catalogue", "changed-source", "foreign-editor"] as const)(
    "leaves Source unchanged on %s without reopening native Quick Pick", async scenario => {
      const source = sourceWithReplacement();
      const fixture = createEditor(source, source.indexOf("from: A") + "from: ".length);
      mocks.activeTextEditor = fixture.editor;
      const feature = registerVscodeGeometryReferenceRetargetFeature({
        languageAnalysisSessionFor: () => createLanguageAnalysisSession(source),
        chooseCanvasCandidate: async current => {
          if (scenario === "cancel") return null;
          if (scenario === "not-in-catalogue") return current.proofs.length + 1;
          if (scenario === "changed-source") fixture.bumpSource(source + "\n");
          if (scenario === "foreign-editor") {
            const foreign = createEditor(source, 0).editor;
            for (const listener of mocks.activeEditorListeners) listener(foreign);
            for (const listener of mocks.activeEditorListeners) listener(fixture.editor);
          }
          expect(current.isSourceCurrent()).toBe(false);
          return current.proofs[0]!.candidateIndex;
        }
      });
      mocks.showQuickPick.mockImplementation(async items => items.find((item: {entryType: string}) => item.entryType === "canvas"));
      try {
        await mocks.commands.get(VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID)!();
        expect(fixture.editor.edit).not.toHaveBeenCalled();
        expect(mocks.showQuickPick).toHaveBeenCalledTimes(1);
        expect(mocks.activeEditorListeners).toEqual([]);
        expect(mocks.selectionListeners).toEqual([]);
      } finally { feature.dispose(); }
    });
});

it.each(["const-to-const","const-to-drawable","drawable-to-const"] as const)(
  "#2527 registered name-only immutable geometry replacement %s (real Rust)",async mode=>{
  const source=[
    "nui 1",
    mode==="drawable-to-const"?"point A = coordinate(x: 1, y: 0)":"const A: point = coordinate(x: 1, y: 0)",
    mode==="const-to-drawable"?"point B = coordinate(x: 21, y: 0)":"const B: point = coordinate(x: 21, y: 0)",
    "namespace G {","  const A: point = coordinate(x: 40, y: 0)",
    "  point Shadow = from(source: A)","  point Qualified = from(source: ::A)","}",
    "const Alias: point = A","point Use = offset(from: A, dx: 1, dy: 0)",
    "point N = coordinate(x: A#x, y: 0)","point ViaAlias = offset(from: Alias, dx: 2, dy: 0)"
  ].join("\n");
  const fixture=createEditor(source,source.indexOf("from: A, dx:")+6);
  mocks.activeTextEditor=fixture.editor;
  const session=createLanguageAnalysisSession(source,{stagedRootScalarReferenceRoles:true});
  const chooseCanvasCandidate=vi.fn();
  const feature=registerVscodeGeometryReferenceRetargetFeature({
    languageAnalysisSessionFor:()=>session,chooseCanvasCandidate
  });
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const observe=async (text:string)=>{
      const compiled=createLanguageAnalysisSession(text,{stagedRootScalarReferenceRoles:true}).runtimeEvaluationSnapshot()?.compiled;
      if(!compiled?.document)throw Error("No compiled source");
      expect(compiled.diagnostics).toEqual([]);
      const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
      expect(prepared.rustEligible).toBe(true);
      const result=await rust.evaluateInput(prepared.input);
      expect(result.errors).toEqual([]);
      return ["Shadow","Qualified","Use","N","ViaAlias"].map(name=>{
        const point=result.computedGeometry.find(row=>row.kind==="point"&&row.name===name);
        if(point?.kind!=="point")throw Error("No point "+name);
        return [point.x,point.y];
      });
    };
    expect(await observe(source)).toEqual([[40,0],[1,0],[2,0],[1,0],[3,0]]);
    mocks.showQuickPick.mockImplementation(async items=>items.find((item:{label:string})=>item.label==="B"));
    await mocks.commands.get(VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID)!();
    expect(fixture.editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
    expect(fixture.editor.replaceCalls).toHaveLength(4);
    expect(chooseCanvasCandidate).not.toHaveBeenCalled();
    const expected=source.replace("source: ::A","source: B").replace("Alias: point = A","Alias: point = B")
      .replace("from: A, dx:","from: B, dx:").replace("A#x","B#x");
    expect(fixture.source()).toBe(expected);
    expect(await observe(fixture.source())).toEqual([[40,0],[21,0],[22,0],[21,0],[23,0]]);
    // The native edit is fenced as a single Undo transaction. The inverse
    // document change restores the original current-source evaluation.
    fixture.bumpSource(source);
    expect(await observe(fixture.source())).toEqual([[40,0],[1,0],[2,0],[1,0],[3,0]]);
  }finally{feature.dispose();await rust.dispose();}
});

it.each(["line","path","arc","endpoint"] as const)("#2527 registered const %s attribute and alias replacement (real Rust)",async mode=>{
  const source=mode==="arc"?[
    "nui 1","const A: path = arc(center: (7,8), radius: 4, start: 0, end: 90, direction: @counterclockwise)",
    "const B: path = arc(center: (20,8), radius: 5, start: 0, end: 90, direction: @counterclockwise)",
    "const Broad: path = B","const Other: path = segment(start: (0,0), end: (5,0))",
    "const CenterAlias: point = A#center","point First = offset(from: CenterAlias, dx: 1, dy: 0)","point Second = coordinate(x: A#radius, y: 0)"
  ].join("\n"):mode==="endpoint"?[
    "nui 1","const A: line = segment(start: (0,0), end: (10,0))",
    "const B: line = segment(start: (20,0), end: (30,0))",
    "const End: point = A#end","point First = from(source: A#end)","point Second = offset(from: End, dx: 2, dy: 0)"
  ].join("\n"):[
    "nui 1",`const A: ${mode} = segment(start: (0,0), end: (10,0))`,
    "const B: line = segment(start: (20,0), end: (30,0))","const Other: path = segment(start: (40,0), end: (50,0))",
    `const Alias: ${mode} = A`,"point First = from(source: A#end)","point Second = offset(from: Alias#end, dx: 2, dy: 0)"
  ].join("\n");
  const caret=source.indexOf(mode==="arc"?"A#center":"A#end");
  const fixture=createEditor(source,caret);
  mocks.activeTextEditor=fixture.editor;
  const session=createLanguageAnalysisSession(source,{stagedRootScalarReferenceRoles:true});
  const chooseCanvasCandidate=vi.fn();
  const feature=registerVscodeGeometryReferenceRetargetFeature({languageAnalysisSessionFor:()=>session,chooseCanvasCandidate});
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const observe=async(text:string)=>{
      const compiled=createLanguageAnalysisSession(text,{stagedRootScalarReferenceRoles:true}).runtimeEvaluationSnapshot()?.compiled;
      if(!compiled?.document)throw Error("No compiled source");
      expect(compiled.diagnostics).toEqual([]);
      const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
      expect(prepared.rustEligible).toBe(true);
      const result=await rust.evaluateInput(prepared.input);
      expect(result.errors).toEqual([]);
      return ["First","Second"].map(name=>{
        const point=result.computedGeometry.find(row=>row.kind==="point"&&row.name===name);
        if(point?.kind!=="point")throw Error("Missing "+name);
        return [point.x,point.y];
      });
    };
    expect(await observe(source)).toEqual(mode==="arc"?[[8,8],[4,0]]:[[10,0],[12,0]]);
    mocks.showQuickPick.mockImplementation(async items=>{
      if(mode==="arc"||mode==="line")expect(items.some((item:{label:string})=>item.label==="Other")).toBe(false);
      expect(items.some((item:{entryType:string})=>item.entryType==="canvas")).toBe(false);
      return items.find((item:{label:string})=>item.label==="B");
    });
    await mocks.commands.get(VSCODE_GEOMETRY_REFERENCE_RETARGET_COMMAND_ID)!();
    expect(fixture.editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
    expect(fixture.editor.replaceCalls).toHaveLength(2);
    expect(chooseCanvasCandidate).not.toHaveBeenCalled();
    const expected=mode==="arc"?source.replace("A#center","B#center").replace("A#radius","B#radius")
      :mode==="endpoint"?source.replaceAll("A#end","B#end")
      :source.replace(`Alias: ${mode} = A`,`Alias: ${mode} = B`).replace("A#end","B#end");
    expect(fixture.source()).toBe(expected);
    expect(await observe(fixture.source())).toEqual(mode==="arc"?[[21,8],[5,0]]:[[30,0],[32,0]]);
  }finally{feature.dispose();await rust.dispose();}
});
