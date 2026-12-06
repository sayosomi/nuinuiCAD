import { beforeEach, describe, expect, it, vi } from "vitest";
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
    const source = "nui 1\nconst Size: number(step: 0.1) = 4";
    const { editor, document } = createEditor(source, source.lastIndexOf("4"));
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
    expect(plan).toHaveBeenCalledExactlyOnceWith({ start: source.lastIndexOf("4"), end: source.lastIndexOf("4") }, 1);
    feature.dispose();
  });

  it.each([
    ["nui 1\ngroup G {\n}\nlayout L {\n  place G(at: (0, 0), mirror: both)\n}\nprint P(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 0)", "a4", "a3"],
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
    const source = 'nui 1\nmodule M() {\n  text Label = label(text: "Size + 42 + cm", size: 11, steps: [fontSize: 0.1])\n}';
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
    const source = "nui 1\nconst Size: number(max: 4) = 4";
    const { editor, source: currentSource } = createEditor(source, source.lastIndexOf("4"));
    const session = createLanguageAnalysisSession(source);
    mocks.activeTextEditor = editor;
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });
    await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)?.();
    expect(currentSource()).toBe(source);
    expect(editor.edit).not.toHaveBeenCalled();
    expect(mocks.executeCommand.mock.calls.filter(([id]) => id !== "setContext")).toEqual([]);
    await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_BACKWARD_KEYBINDING_COMMAND_ID)?.();
    expect(currentSource()).toBe("nui 1\nconst Size: number(max: 4) = 3");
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
    const source = ["nui 1", "const count: number(step: 0.5) = 1.50"].join("\n");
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
    const source = "nui 1\r\nconst count: number(step: 1) = 1.50\r\n";
    const start = source.indexOf("1.50");
    const { editor, source: currentSource } = createEditor(source, start);
    mocks.activeTextEditor = editor;
    const session = createLanguageAnalysisSession(source);
    const feature = registerVscodeSourceValueStepFeature({ languageAnalysisSessionFor: () => session });
    await mocks.commands.get(VSCODE_SOURCE_VALUE_STEP_FORWARD_COMMAND_ID)!();

    expect(currentSource()).toContain("count: number(step: 1) = 2.5\r\n");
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
