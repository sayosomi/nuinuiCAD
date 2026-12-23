import { beforeEach, describe, expect, it, vi } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { createLanguageAnalysisSession, currentCompiledSemanticSnapshotFor } from "./languageAnalysisSession";

const mocks = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  executeCommand: vi.fn(),
  activeTextEditor: undefined as TestEditor | undefined,
  writable: true,
  activeEditorListeners: [] as Array<(editor: TestEditor | undefined) => void>,
  selectionListeners: [] as Array<(event: { textEditor: TestEditor }) => void>,
  documentChangeListeners: [] as Array<(event: { document: TestDocument }) => void>,
  documentCloseListeners: [] as Array<(document: TestDocument) => void>
}));

type TestPosition = { offset: number };
type TestRange = { start: TestPosition; end: TestPosition };
type TestSelection = TestRange & { active: TestPosition; anchor: TestPosition };
type TestDocument = {
  version: number;
  languageId: string;
  fileName: string;
  uri: { scheme: string; toString: () => string };
  getText: () => string;
  offsetAt: (position: TestPosition) => number;
  positionAt: (offset: number) => TestPosition;
};
type TestEditor = {
  document: TestDocument;
  selection: TestSelection;
  selections: TestSelection[];
  edit: ReturnType<typeof vi.fn>;
};

const disposableFor = (dispose: () => void = () => undefined) => ({ dispose });
const removeListener = <T,>(listeners: T[], listener: T) => {
  const index = listeners.indexOf(listener);
  if (index >= 0) listeners.splice(index, 1);
};

vi.mock("vscode", () => {
  class Range {
    constructor(public start: TestPosition, public end: TestPosition) {}
  }
  class Selection extends Range {
    public active: TestPosition;
    public anchor: TestPosition;
    constructor(start: TestPosition, end: TestPosition) {
      super(start, end);
      this.anchor = start;
      this.active = end;
    }
  }
  return {
    Range,
    Selection,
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
        mocks.documentCloseListeners.push(listener);
        return disposableFor(() => removeListener(mocks.documentCloseListeners, listener));
      }
    }
  };
});

import {
  registerVscodeSourceValueStepFeature,
  VSCODE_SOURCE_VALUE_STEP_CONTEXT_KEY,
  VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID,
  VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID,
  VSCODE_SOURCE_VALUE_STEP_FORWARD_KEYBINDING_COMMAND_ID
} from "./sourceValueStepCommandFeature";

const cursor = (offset: number): TestSelection => ({
  start: { offset },
  end: { offset },
  anchor: { offset },
  active: { offset }
});

const createEditor = (initialSource: string, selectionOffset: number) => {
  let source = initialSource;
  const document: TestDocument = {
    version: 7,
    languageId: "nui",
    fileName: "/tmp/value-step.nui",
    uri: { scheme: "file", toString: () => "file:///tmp/value-step.nui" },
    getText: () => source,
    offsetAt: (position) => position.offset,
    positionAt: (offset) => ({ offset })
  };
  const selection = cursor(selectionOffset);
  const editor: TestEditor = {
    document,
    selection,
    selections: [selection],
    edit: vi.fn(async (callback: (builder: { replace: (range: TestRange, text: string) => void }) => void) => {
      let replacement: { range: TestRange; text: string } | null = null;
      callback({ replace: (range, text) => { replacement = { range, text }; } });
      if (!replacement) return false;
      const applied = replacement as { range: TestRange; text: string };
      source = `${source.slice(0, applied.range.start.offset)}${applied.text}${source.slice(applied.range.end.offset)}`;
      document.version += 1;
      return true;
    })
  };
  return { editor, document, source: () => source };
};

const flush = async () => {
  // Drain all serialized setContext work queued by an event sequence, not
  // just the first command's promise chain.
  await new Promise<void>(resolve => setTimeout(resolve, 0));
};

beforeEach(() => {
  mocks.commands.clear();
  mocks.executeCommand.mockReset();
  mocks.executeCommand.mockResolvedValue(undefined);
  mocks.activeTextEditor = undefined;
  mocks.writable = true;
  mocks.activeEditorListeners = [];
  mocks.selectionListeners = [];
  mocks.documentChangeListeners = [];
  mocks.documentCloseListeners = [];
});

describe("VS Code Source Value Step feature", () => {
  it.each([
    ["5", "5.1", VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID],
    ["5.1", "5", VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID]
  ])("#1831 the registered command updates only %s, one undoable edit on CRLF", async (oldValue, next, commandId) => {
    const source = `nui 1\r\nconst Size: number = ${oldValue}(step: 0.1, max: 10) // preserve`;
    const start = source.indexOf(oldValue);
    const { editor, source: currentSource } = createEditor(source, start);
    const session = createLanguageAnalysisSession(source);
    mocks.activeTextEditor = editor;
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });
    await mocks.commands.get(commandId)?.();
    expect(currentSource()).toBe(`nui 1\r\nconst Size: number = ${next}(step: 0.1, max: 10) // preserve`);
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext")).toEqual([]);
    feature.dispose();
  });

  it("#1831 the registered command never delegates from a suffix number or explicit bound", async () => {
    const source = "nui 1\nconst Size: number = 10(step: 0.1, max: 10)";
    for (const selection of [source.indexOf("10"), source.indexOf("0.1"), source.lastIndexOf("10")]) {
      const { editor, source: currentSource } = createEditor(source, selection);
      const session = createLanguageAnalysisSession(source);
      mocks.activeTextEditor = editor;
      const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });
      await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)?.();
      expect(currentSource()).toBe(source);
      expect(editor.edit).not.toHaveBeenCalled();
      expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext")).toEqual([]);
      feature.dispose();
    }
  });

  it("#1830 never requests a semantic plan on passive editor events", async () => {
    const source = "nui 1\nconst Size: number = 4(step: 0.1)";
    const { editor, document } = createEditor(source, source.indexOf("= 4") + 2);
    const session = createLanguageAnalysisSession(source);
    const sessionFor = vi.fn(() => session);
    const plan = vi.spyOn(session, "sourceValueStepIntentForSelection");
    const getText = vi.spyOn(document, "getText");
    mocks.activeTextEditor = editor;
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: sessionFor });
    mocks.activeEditorListeners.forEach(listener => listener(editor));
    mocks.selectionListeners.forEach(listener => listener({ textEditor: editor }));
    mocks.documentChangeListeners.forEach(listener => listener({ document }));
    mocks.documentCloseListeners.forEach(listener => listener(document));
    await flush();
    expect(sessionFor).not.toHaveBeenCalled();
    expect(getText).not.toHaveBeenCalled();
    await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)?.();
    expect(sessionFor).toHaveBeenCalledTimes(1);
    expect(plan).toHaveBeenCalledExactlyOnceWith({ start: source.indexOf("= 4") + 2, end: source.indexOf("= 4") + 2 }, 1);
    feature.dispose();
  });

  it.each([
    ["nui 1\nnamespace G {\n}\nlayout L {\n  place G(at: (0, 0), mirror: both)\n}\nprint P(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 0)", "a4", "a3"],
    ["nui 1\nmodule M(side: choice(left, center, right)) {\n}\ninstance I = M(side: @left)", "@left", "@center"]
  ])("#1832 invokes the canonical choice query only for explicit commands (%s)", async (source, token, next) => {
    const start = source.lastIndexOf(token);
    const { editor, document, source: currentSource } = createEditor(source, start);
    const session = createLanguageAnalysisSession(source);
    const sessionFor = vi.fn(() => session);
    const plan = vi.spyOn(session, "sourceValueStepIntentForSelection");
    const graphAuthorityFor = vi.fn(async () => null);
    const getText = vi.spyOn(document, "getText");
    mocks.activeTextEditor = editor;
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: sessionFor, graphAuthorityFor });
    const passive = async () => {
      mocks.activeEditorListeners.forEach(listener => listener(editor));
      mocks.selectionListeners.forEach(listener => listener({ textEditor: editor }));
      mocks.documentChangeListeners.forEach(listener => listener({ document }));
      mocks.documentCloseListeners.forEach(listener => listener(document));
      await flush();
    };
    await passive();
    expect(getText).not.toHaveBeenCalled();
    expect(sessionFor).not.toHaveBeenCalled();
    expect(plan).not.toHaveBeenCalled();
    expect(graphAuthorityFor).not.toHaveBeenCalled();
    const forward = mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)!;
    await forward();
    expect(plan).toHaveBeenCalledExactlyOnceWith({ start, end: start }, 1);
    expect(currentSource()).toBe(source.slice(0, start) + next + source.slice(start + token.length));
    expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    await passive();
    expect(plan).toHaveBeenCalledTimes(1);
    expect(sessionFor).toHaveBeenCalledTimes(1);
    editor.selections = [editor.selection]; // Mirror the real TextEditor selection setter.
    await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID)!();
    expect(plan).toHaveBeenNthCalledWith(2, { start, end: start + next.length }, -1);
    expect(currentSource()).toBe(source);
    expect(editor.edit).toHaveBeenCalledTimes(2);
    await passive();
    expect(plan).toHaveBeenCalledTimes(2);
    expect(sessionFor).toHaveBeenCalledTimes(2);
    expect(graphAuthorityFor).not.toHaveBeenCalled();
    expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext")).toEqual([]);
    feature.dispose();
  });

  it("#1830 delegates a plain numeric value to the standard forward command", async () => {
    const source = "nui 1\nconst Size: number = 4";
    const { editor } = createEditor(source, source.lastIndexOf("4"));
    const session = createLanguageAnalysisSession(source);
    mocks.activeTextEditor = editor;
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });
    await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)?.();
    expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext"))
      .toEqual([["editor.action.inPlaceReplace.down"]]);
    expect(editor.edit).not.toHaveBeenCalled();
    feature.dispose();
  });

  it.each(["current", "selection", "document", "graph", "restored selection", "restored editor"] as const)(
    "#1830 dispatches a graph-resolved native intent only while %s is current",
    async (subject) => {
      const source = "nui 1\nconst Size: number = 4";
      const { editor, document } = createEditor(source, source.lastIndexOf("4"));
      const session = createLanguageAnalysisSession(source);
      const semantic = currentCompiledSemanticSnapshotFor(session, {
        normalizedSource: source, sourceRevision: session.getSourceRevision()
      });
      if (!semantic) throw new Error("fixture semantic authority not available");
      const classify = vi.spyOn(session, "sourceValueStepIntentForSelection").mockReturnValue({ kind: "none", needsGraph: true });
      const graphAuthorityFor = vi.fn(async () => {
        await Promise.resolve();
        if (subject === "selection") editor.selections = [cursor(0)];
        if (subject === "document") document.version += 1;
        if (subject === "restored selection") {
          const original = editor.selections;
          editor.selections = [cursor(0)];
          mocks.selectionListeners.forEach(listener => listener({ textEditor: editor }));
          editor.selections = original;
          mocks.selectionListeners.forEach(listener => listener({ textEditor: editor }));
        }
        if (subject === "restored editor") {
          mocks.activeTextEditor = undefined;
          mocks.activeEditorListeners.forEach(listener => listener(undefined));
          mocks.activeTextEditor = editor;
          mocks.activeEditorListeners.forEach(listener => listener(editor));
        }
        return { semantic: { ...semantic, sourceText: source }, isCurrent: () => subject !== "graph" };
      });
      mocks.activeTextEditor = editor;
      const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session, graphAuthorityFor });
      await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)?.();
      expect(graphAuthorityFor).toHaveBeenCalledExactlyOnceWith(document);
      expect(classify).toHaveBeenCalledTimes(1);
      expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext"))
        .toEqual(subject === "current" ? [["editor.action.inPlaceReplace.down"]] : []);
      expect(editor.edit).not.toHaveBeenCalled();
      feature.dispose();
    }
  );

  it("#1830 does not dispatch native numeric stepping within a Module label string", async () => {
    const source = 'nui 1\nmodule M() {\n  text Label = label(text: "Size + 42 + cm", size: 11(step: 0.1))\n}';
    const { editor, source: currentSource } = createEditor(source, source.indexOf("42"));
    const session = createLanguageAnalysisSession(source);
    mocks.activeTextEditor = editor;
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });
    await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)?.();
    expect(currentSource()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext")).toEqual([]);
    feature.dispose();
  });

  it("#1830 never falls through from an explicit bound to VS Code's standard command", async () => {
    const source = "nui 1\nconst Size: number = 4(max: 4)";
    const { editor, source: currentSource } = createEditor(source, source.indexOf("= 4") + 2);
    const session = createLanguageAnalysisSession(source);
    mocks.activeTextEditor = editor;
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });
    await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)?.();
    expect(currentSource()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext")).toEqual([]);
    await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID)?.();
    expect(currentSource()).toBe("nui 1\nconst Size: number = 3(max: 4)");
    expect(editor.edit).toHaveBeenCalledTimes(1);
    expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext")).toEqual([]);
    feature.dispose();
  });

  it("projects coarse single-selection availability without changing the manifest", async () => {
    const source = ["nui 1", "const count: number = 1.50"].join("\n");
    const { editor } = createEditor(source, source.indexOf("1.50"));
    mocks.activeTextEditor = editor;
    const session = createLanguageAnalysisSession(source);
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });

    await flush();
    expect(mocks.executeCommand).toHaveBeenLastCalledWith(
      "setContext",
      VSCODE_SOURCE_VALUE_STEP_CONTEXT_KEY,
      true
    );

    editor.selections = [cursor(source.indexOf("1.50")), cursor(source.indexOf("1.50"))];
    for (const listener of [...mocks.selectionListeners]) listener({ textEditor: editor });
    await flush();
    expect(mocks.executeCommand).toHaveBeenLastCalledWith(
      "setContext",
      VSCODE_SOURCE_VALUE_STEP_CONTEXT_KEY,
      false
    );
    feature.dispose();
  });

  it("applies one exact edit, normalizes formatting, and selects the replacement", async () => {
    const source = ["nui 1", "const count: number = 1.50(step: 0.5)"].join("\n");
    const start = source.indexOf("1.50");
    const { editor, source: currentSource } = createEditor(source, start);
    mocks.activeTextEditor = editor;
    const session = createLanguageAnalysisSession(source);
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });
    const command = mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID);
    if (!command) throw new Error("Source Value Step command was not registered");

    await command();

    expect(currentSource()).toContain("= 2");
    expect(editor.edit).toHaveBeenCalledWith(expect.any(Function), {
      undoStopBefore: true,
      undoStopAfter: true
    });
    expect(editor.selection.start.offset).toBe(start);
    expect(editor.selection.end.offset).toBe(start + 1);
    feature.dispose();
  });

  it("keeps broad keybinding dispatch separate from target-enabled Palette commands", async () => {
    const source = ["nui 1", "const count: number = 1"].join("\n");
    const start = source.lastIndexOf("1");
    const { editor, source: currentSource } = createEditor(source, start);
    mocks.activeTextEditor = editor;
    const session = createLanguageAnalysisSession(source);
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });

    expect(mocks.commands.has(VSCODE_SOURCE_VALUE_STEP_FORWARD_KEYBINDING_COMMAND_ID)).toBe(true);
    expect(mocks.commands.has(VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID)).toBe(true);
    await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_KEYBINDING_COMMAND_ID)!();
    await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID)!();
    expect(currentSource()).toBe(source);
    expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext"))
      .toEqual([["editor.action.inPlaceReplace.down"], ["editor.action.inPlaceReplace.up"]]);

    feature.dispose();
  });

  it("projects normalized query offsets back onto a CRLF TextDocument", async () => {
    const source = "nui 1\r\nconst count: number = 1.50(step: 1)\r\n";
    const start = source.indexOf("1.50");
    const { editor, source: currentSource } = createEditor(source, start);
    mocks.activeTextEditor = editor;
    const session = createLanguageAnalysisSession(source);
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });
    await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)!();

    expect(currentSource()).toContain("count: number = 2.5(step: 1)\r\n");
    expect(editor.selection.start.offset).toBe(start);
    expect(editor.selection.end.offset).toBe(start + 3);
    feature.dispose();
  });

  it("silently no-ops for a fixed color and for read-only Source", async () => {
    const source = ["nui 1", "style Fixed {", "  color: #336699", "}"].join("\n");
    const { editor } = createEditor(source, source.indexOf("#336699"));
    mocks.activeTextEditor = editor;
    const session = createLanguageAnalysisSession(source);
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });
    const command = mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)!;
    await command();
    expect(editor.edit).not.toHaveBeenCalled();

    mocks.writable = false;
    for (const listener of [...mocks.selectionListeners]) listener({ textEditor: editor });
    await flush();
    expect(mocks.executeCommand).toHaveBeenLastCalledWith(
      "setContext",
      VSCODE_SOURCE_VALUE_STEP_CONTEXT_KEY,
      false
    );
    feature.dispose();
  });

  it("revalidates the captured document version before applying", async () => {
    const source = ["nui 1", "const count: number = 1"].join("\n");
    const { editor, document } = createEditor(source, source.lastIndexOf("1"));
    const base = createLanguageAnalysisSession(source);
    let invalidated = false;
    const session = base;
    const originalStep = base.sourceValueStepIntentForSelection.bind(base);
    vi.spyOn(session, "sourceValueStepIntentForSelection").mockImplementation((selection, direction) => {
      if (!invalidated) {
        invalidated = true;
        document.version += 1;
      }
      return originalStep(selection, direction);
    });
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });
    mocks.activeTextEditor = editor;
    const command = mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)!;
    await command();
    expect(editor.edit).not.toHaveBeenCalled();
    feature.dispose();
  });
});

describe("#2095 registered own Instance option commands", () => {
  it.each(["forward", "backward", "selection moved", "document changed", "stale graph", "readonly"] as const)(
    "uses a real imported alias, edits one CRLF token, and guards the editor: %s", async (scenario) => {
      const normalizedSource = [
        "nui 1", 'import "./shape.nui" as Alias', "layer finished",
        "instance One(", "  enabled: true, // option", "  visible: false,",
        ") in finished = Alias::Shape(y: 30, enabled: false)",
      ].join("\n");
      const source = normalizedSource.replaceAll("\n", "\r\n");
      const backward = scenario === "backward";
      const old = backward ? "false" : "true";
      const next = backward ? "true" : "false";
      const ownGate = backward ? "visible" : "enabled";
      const start = source.indexOf(`${ownGate}: ${old}`) + ownGate.length + 2;
      const { editor, document, source: currentSource } = createEditor(source, start);
      const session = createLanguageAnalysisSession(source);
      const plan = vi.spyOn(session, "sourceValueStepIntentForSelection");
      const rootId = documentIdFromHost("file:///issue-2095/main.nui");
      const graph = await buildMultiDocumentImportGraph({
        root: { kind: "root-current", documentId: rootId, normalizedSource, sourceRevision: 23 },
        loader: {
          async loadSavedDependency(importer, path) {
            return importer === rootId && path === "./shape.nui"
              ? { status: "loaded", snapshot: {
                kind: "dependency-saved",
                documentId: documentIdFromHost("file:///issue-2095/shape.nui"),
                savedSourceFingerprint: savedSourceFingerprintFromHost("issue-2095-v1"),
                normalizedSource: [
                  "nui 1", "export module Shape(y: number, enabled: boolean = true) {",
                  "  line Mark = segment(start: (0, y), end: (20, y))", "}"
                ].join("\n")
              } }
              : { status: "failed", reason: "missing" };
          }
        },
        declarationContributors: [moduleDeclarationContributor]
      });
      expect(graph.valid).toBe(true);
      const node = graph.nodes.get(rootId)!;
      const compiled = compileDslDocument(normalizedSource, {
        preparsed: node.artifact.parsed, sourceRevision: 23, assignedStatementIds: node.artifact.statementIdByStatementIndex,
        moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
      });
      expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const graphAuthorityFor = vi.fn(async () => {
        await Promise.resolve();
        if (scenario === "selection moved") editor.selections = [cursor(0)];
        if (scenario === "document changed") document.version++;
        return { semantic: { sourceRevision: 23, sourceText: normalizedSource, compiled }, isCurrent: () => scenario !== "stale graph" };
      });
      const sessionFor = vi.fn(() => session);
      mocks.activeTextEditor = editor;
      mocks.writable = scenario !== "readonly";
      const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: sessionFor, graphAuthorityFor });
      try {
        mocks.activeEditorListeners.forEach(listener => listener(editor));
        mocks.selectionListeners.forEach(listener => listener({ textEditor: editor }));
        mocks.documentChangeListeners.forEach(listener => listener({ document }));
        await flush();
        expect(sessionFor).not.toHaveBeenCalled();
        expect(plan).not.toHaveBeenCalled();
        expect(graphAuthorityFor).not.toHaveBeenCalled();
        await mocks.commands.get(backward ? VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID : VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)?.();
        if (scenario === "readonly") {
          expect(graphAuthorityFor).not.toHaveBeenCalled();
          expect(plan).not.toHaveBeenCalled();
        } else {
          expect(graphAuthorityFor).toHaveBeenCalledExactlyOnceWith(document);
          expect(plan).toHaveBeenCalledTimes(1);
        }
        if (scenario === "forward" || backward) {
          expect(currentSource()).toBe(source.slice(0, start) + next + source.slice(start + old.length));
          expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
          expect(editor.selection).toMatchObject({ start: { offset: start }, end: { offset: start + next.length } });
        } else {
          expect(currentSource()).toBe(source);
          expect(editor.edit).not.toHaveBeenCalled();
        }
        expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext")).toEqual([]);
      } finally {
        feature.dispose();
      }
    }
  );
});


describe("#2776 registered root Layer visibility Step", () => {
  const heads = ["layer all drafting", "layer default", "layer drafting"];
  const commands = [VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID, VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID];
  const fullSelection = (from: number, to: number): TestSelection => ({
    start: { offset: from }, end: { offset: to }, anchor: { offset: from }, active: { offset: to }
  });
  const cases = heads.flatMap(head => (["true", "false"] as const).flatMap(old => commands.flatMap(command =>
    (["start", "inside", "end", "whole", "saved", "stale saved"] as const).map(scenario => ({ head, old, command, scenario }))
  )));
  it.each(cases)("applies $command at $scenario to $head ($old)", async ({ head, old, command, scenario }) => {
    const saved = scenario === "saved" || scenario === "stale saved";
    const normalizedSource = ["nui 1", ...(saved ? ['import "./dep.nui" as lib',
      "instance Current = lib::Shape()"] : []), `${head}(visible: ${old}) // keep comment`, "point Kept = coordinate(x: 1, y: 2)"].join("\n");
    const source = normalizedSource.replaceAll("\n", "\r\n");
    const token = source.indexOf(old, source.indexOf("visible:"));
    const offset = token + (scenario === "start" ? 0 : scenario === "end" ? old.length : 1);
    const { editor, document, source: current } = createEditor(source, offset);
    if (scenario === "whole") {
      const selection = fullSelection(token, token + old.length);
      editor.selection = selection;
      editor.selections = [selection];
    }
    mocks.activeTextEditor = editor;
    const session = createLanguageAnalysisSession(source);
    const rootId = documentIdFromHost("file:///layer-step/root.nui");
    const graphAuthorityFor = vi.fn(async () => {
      const graph = await buildMultiDocumentImportGraph({
        root: { kind: "root-current", documentId: rootId, normalizedSource, sourceRevision: 81 },
        loader: {
          async loadSavedDependency(importer, path) {
            if (importer !== rootId || path !== "./dep.nui") return { status: "failed", reason: "missing" };
            return { status: "loaded", snapshot: {
              kind: "dependency-saved", documentId: documentIdFromHost("file:///layer-step/dep.nui"),
              savedSourceFingerprint: savedSourceFingerprintFromHost("layer-step-dependency"),
              normalizedSource: "nui 1\nexport module Shape() {\n line Mark = segment(start:(5,0),end:(10,0))\n}\n"
            } };
          }
        },
        declarationContributors: [moduleDeclarationContributor]
      });
      expect(graph.valid).toBe(true);
      const node = graph.nodes.get(rootId)!;
      const compiled = compileDslDocument(normalizedSource, {
        preparsed: node.artifact.parsed, sourceRevision: 81,
        assignedStatementIds: node.artifact.statementIdByStatementIndex,
        moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
      });
      expect(compiled.diagnostics.filter(row => row.severity === "error")).toEqual([]);
      return { semantic: { sourceRevision: 81, sourceText: normalizedSource, compiled },
        isCurrent: () => scenario !== "stale saved" };
    });
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session, graphAuthorityFor });
    try {
      const handler = mocks.commands.get(command);
      expect(handler).toBeDefined();
      await handler!();
      if (scenario === "stale saved") {
        expect(current()).toBe(source);
        expect(editor.edit).not.toHaveBeenCalled();
      } else {
        const next = old === "true" ? "false" : "true";
        expect(current()).toBe(source.slice(0, token) + next + source.slice(token + old.length));
        expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
      }
      if (saved) expect(graphAuthorityFor).toHaveBeenCalledExactlyOnceWith(document);
      else expect(graphAuthorityFor).not.toHaveBeenCalled();
      expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext")).toEqual([]);
    } finally { feature.dispose(); }
  });

  it.each([
    { line: "layer drafting(visible: Flag)", position: "value" },
    { line: "layer all drafting(visible: true, visible: false)", position: "value" },
    { line: "layer all drafting(visible: true == false)", position: "value" },
    { line: "namespace Work {\nlayer drafting(visible: true)\n}", position: "value" },
    { line: "layer default(visible: @true)", position: "value" },
    { line: "layer default(visible: true) // false", position: "comment" },
    { line: "layer all drafting(visible: false)", position: "partial" }
  ])("leaves $position untouched in $line", async ({ line, position }) => {
    const source = ["nui 1", "const Flag: boolean = false", line].join("\n");
    const value = source.lastIndexOf("visible:") + "visible: ".length;
    const offset = position === "comment" ? source.lastIndexOf("false") + 1 : value + 1;
    const { editor, source: current } = createEditor(source, offset);
    if (position === "partial") {
      const selection = fullSelection(value, value + 2);
      editor.selection = selection;
      editor.selections = [selection];
    }
    mocks.activeTextEditor = editor;
    const session = createLanguageAnalysisSession(source);
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });
    try {
      await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)!();
      expect(current()).toBe(source);
      expect(editor.edit).not.toHaveBeenCalled();
      expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext")).toEqual([]);
    } finally { feature.dispose(); }
  });
});

describe("#2845 registered polyline closed Step", () => {
  const geometry = (call: string) => [
    "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 10, y: 0)",
    "point C = coordinate(x: 10, y: 10)", "line AB = segment(start: A, end: B)",
    "line BC = segment(start: B, end: C)", "line CA = segment(start: C, end: A)",
    "const Flag: boolean = true", `line Border = ${call} // preserve`
  ];
  const polyline = (value: string) => `polyline(points: [A, B, C], closed: ${value})`;

  it.each([
    { scope: "module", old: "true", saved: false, outcome: "edit" },
    { scope: "nested", old: "false", saved: false, outcome: "edit" },
    { scope: "nested", old: "true", saved: true, outcome: "edit" },
    { scope: "nested", old: "false", saved: true, outcome: "edit" },
    { scope: "nested", old: "true", saved: true, outcome: "stale graph" },
    { scope: "nested", old: "true", saved: true, outcome: "stale Source" },
    { scope: "nested", old: "true", saved: true, outcome: "stale selection" },
    { scope: "nested", old: "Flag", saved: false, outcome: "refuse" },
    { scope: "nested", old: "1", saved: false, outcome: "refuse" },
    { scope: "nested", old: "true", saved: false, outcome: "refuse", call: polyline("false, closed: true") },
    { scope: "if", old: "true", saved: false, outcome: "refuse" },
    { scope: "loop", old: "true", saved: false, outcome: "refuse" },
    { scope: "nested", old: "true", saved: false, outcome: "refuse", call: "join(paths: [AB, BC, CA], closed: true)" },
    { scope: "nested", old: "true", saved: false, outcome: "refuse", call: "offset(sources: [AB, BC, CA], distance: 1, closed: true)" },
    { scope: "root", old: "true", saved: false, outcome: "edit" },
    { scope: "example", old: "false", saved: false, outcome: "edit" }
  ])("uses the exact Source target in $scope ($old, saved=$saved, $outcome, $call)", async ({
    scope, old, saved, outcome, call = polyline(old)
  }) => {
    const body = geometry(call);
    const normalizedSource = [
      "nui 1",
      ...(saved ? ['import "./dep.nui" as lib', "instance Neighbor = lib::Neighbor()"] : []),
      ...({
        root: body,
        example: ["example {", ...body, "}"],
        module: ["module Ear() {", ...body, "}", "example {", "instance Own = Ear()", "}"],
        nested: ["module Ear() {", "namespace Seam {", "namespace Box {", ...body, "}", "}", "}", "example {", "instance Own = Ear()", "}"],
        if: ["module Ear() {", "if (true) {", "namespace Box {", ...body, "}", "}", "}", "example {", "instance Own = Ear()", "}"],
        loop: ["module Ear() {", "for i in range(min: 0, max: 1, step: 1) {", ...body, "}", "}", "example {", "instance Own = Ear()", "}"]
      }[scope] ?? [])
    ].join("\n");
    const source = normalizedSource.replaceAll("\n", "\r\n");
    const tokenStart = source.lastIndexOf(`closed: ${old}`) + "closed: ".length;
    const { editor, document, source: currentSource } = createEditor(source, tokenStart + 1);
    const session = createLanguageAnalysisSession(source);
    const root = documentIdFromHost(document.uri.toString());
    const graph = saved ? await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: root, normalizedSource, sourceRevision: 43 },
      declarationContributors: [moduleDeclarationContributor],
      loader: { async loadSavedDependency() {
        return { status: "loaded", snapshot: {
          kind: "dependency-saved", documentId: documentIdFromHost("file:///tmp/dep.nui"),
          savedSourceFingerprint: savedSourceFingerprintFromHost("2845-dep"),
          normalizedSource: "nui 1\nexport module Neighbor() {\npoint Different = coordinate(x: 40, y: 50)\n}"
        } };
      } }
    }) : null;
    const artifact = graph?.nodes.get(root)?.artifact;
    const compiled = graph && artifact ? compileDslDocument(normalizedSource, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 43,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
    }) : null;
    if (saved) expect(compiled?.diagnostics).toEqual([]);
    const graphAuthorityFor = vi.fn(async () => {
      if (outcome === "stale Source") document.version++;
      if (outcome === "stale selection") editor.selections = [cursor(0)];
      return compiled ? {
        semantic: { compiled, sourceRevision: 43, sourceText: normalizedSource },
        isCurrent: () => outcome !== "stale graph"
      } : null;
    });
    mocks.activeTextEditor = editor;
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session, graphAuthorityFor });
    try {
      const command = old === "true" ? VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID :
        VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID;
      await mocks.commands.get(command)?.();
      if (saved) expect(graphAuthorityFor).toHaveBeenCalledExactlyOnceWith(document);
      if (outcome === "edit") {
        const next = old === "true" ? "false" : "true";
        expect(currentSource()).toBe(source.slice(0, tokenStart) + next + source.slice(tokenStart + old.length));
        expect(editor.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
        expect(editor.selection).toMatchObject({ start: { offset: tokenStart }, end: { offset: tokenStart + next.length } });
      } else {
        expect(currentSource()).toBe(source);
        expect(editor.edit).not.toHaveBeenCalled();
      }
      expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext")).toEqual([]);
    } finally {
      feature.dispose();
    }
  });
});
