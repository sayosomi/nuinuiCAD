import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";
import { createLanguageAnalysisSession, currentCompiledSemanticSnapshotFor } from "./languageAnalysisSession";
import {
  registerVscodeMoveElementToGroupCommandFeature,
  VSCODE_MOVE_ELEMENT_TO_GROUP_COMMAND_ID
} from "./moveElementToGroupCommandFeature";
import type { applySourceLineSplices } from "./textDocumentLineSplices";

const mock = vi.hoisted(() => ({
  commands: new Map<string, () => Promise<void>>(),
  showQuickPick: vi.fn(),
  showWarningMessage: vi.fn()
}));

vi.mock("vscode", () => ({
  Range: class {
    constructor(public readonly start: { offset: number }, public readonly end: { offset: number }) {}
  },
  commands: {
    registerCommand: (name: string, command: () => Promise<void>) => {
      mock.commands.set(name, command);
      return { dispose: () => mock.commands.delete(name) };
    }
  },
  window: { showQuickPick: mock.showQuickPick, showWarningMessage: mock.showWarningMessage },
  workspace: { fs: { isWritableFileSystem: () => true } }
// @ts-expect-error Vitest's runtime supports virtual module mocking.
}), { virtual: true });

const fixture = (explicit = false) => [
  "nui 1", "layer outline", "layer allowance",
  "group A in outline {", "  namespace Inner {",
  `    point Tip${explicit ? " in outline" : ""} = coordinate(x: 3, y: 4)`,
  "  }", "}",
  "group B in allowance {", "  namespace Inner {", "  }", "}",
  "point Use = offset(from: A::Inner::Tip, dx: 1, dy: 0)", ""
].join("\r\n");

const setup = (explicit = false, defaultApply = false, prepare = (source: string) => source) => {
  let raw = prepare(fixture(explicit));
  let version = 1;
  const document = {
    fileName: "/source/move.nui",
    languageId: "nui",
    uri: { scheme: "file", toString: () => "file:///source/move.nui" },
    get version() { return version; },
    isClosed: false,
    getText: () => raw,
    offsetAt: () => raw.indexOf("point Tip") + "point T".length,
    positionAt: (offset: number) => ({ offset })
  };
  const selection = { isEmpty: true, active: {} };
  const edit = vi.fn(async (apply: (builder: { replace: (range: { start: { offset: number }; end: { offset: number } }, text: string) => void }) => void, options: { undoStopBefore: boolean; undoStopAfter: boolean }) => {
    const replacements: { start: number; end: number; text: string }[] = [];
    apply({ replace: (range, text) => replacements.push({ start: range.start.offset, end: range.end.offset, text }) });
    for (const item of replacements.sort((left, right) => right.start - left.start))
      raw = raw.slice(0, item.start) + item.text + raw.slice(item.end);
    expect(options).toEqual({ undoStopBefore: true, undoStopAfter: true });
    version += 1;
    session.replaceSource(raw);
    return true;
  });
  const editor = { document, selection, selections: [selection], edit } as unknown as vscode.TextEditor;
  const session = createLanguageAnalysisSession(raw);
  const apply = vi.fn<typeof applySourceLineSplices>().mockResolvedValue(true);
  registerVscodeMoveElementToGroupCommandFeature({
    activeSourceEditor: () => editor, languageAnalysisSessionFor: () => session,
    displayLanguageFor: () => "en", ...(defaultApply ? {} : { apply })
  });
  return {
    editor, apply, edit,
    snapshot: () => currentCompiledSemanticSnapshotFor(session, {
      normalizedSource: raw.replaceAll("\r\n", "\n"), sourceRevision: session.getSourceRevision()
    })?.compiled,
    invoke: () => mock.commands.get(VSCODE_MOVE_ELEMENT_TO_GROUP_COMMAND_ID)!(),
    update: () => { raw += "// concurrent edit"; version += 1; }
  };
};
const pickB = (rows: readonly { label: string }[]) => rows.find(row => row.label === "B › Inner");

beforeEach(() => {
  mock.commands.clear();
  mock.showQuickPick.mockReset();
  mock.showWarningMessage.mockReset();
});

describe("native Source Move to Another Group", () => {
  it("offers full paths, confirms inherited Layer, and requests exactly one byte-pinned atomic edit", async () => {
    const { editor, invoke, apply } = setup();
    mock.showQuickPick.mockImplementation((items: readonly { label: string }[]) => {
      expect(items.map(item => item.label)).toEqual(["Root (outside groups)", "A", "B", "B › Inner"]);
      return pickB(items);
    });
    mock.showWarningMessage.mockResolvedValue("Move");
    await invoke();
    expect(mock.showWarningMessage).toHaveBeenCalledExactlyOnceWith(
      "The Layer will change from “outline” to “allowance”.", { modal: true }, "Move"
    );
    expect(apply).toHaveBeenCalledTimes(1);
    const [sourceEditor, version, raw, splices, expected] = apply.mock.calls[0]!;
    expect(sourceEditor).toBe(editor);
    expect(version).toBe(1);
    expect(raw).toBe(fixture());
    expect(expected).toContain("point Use = offset(from: ::B::Inner::Tip, dx: 1, dy: 0)\r\n");
    expect(splices?.length).toBeGreaterThan(1);
    expect(expected?.replaceAll("\r\n", "")).not.toContain("\n");
  });

  it("preserves the target identity after a single native edit and Source session reconciliation", async () => {
    const { invoke, edit, snapshot } = setup(false, true);
    const before = snapshot()?.document?.elements.find(element => element.name === "Tip");
    expect(before?.id).toBeTruthy();
    mock.showQuickPick.mockImplementation(pickB);
    mock.showWarningMessage.mockResolvedValue("Move");
    await invoke();
    expect(edit).toHaveBeenCalledTimes(1);
    const after = snapshot()?.document?.elements.find(element => element.name === "Tip");
    expect(after?.id).toBe(before?.id);
    expect(after?.parentGroupId).not.toBe(before?.parentGroupId);
    expect(snapshot()?.diagnostics).toEqual([]);
  });

  it.each([
    ["distinct Layer", "    layer Spare"],
    ["same-name Layer", "    layer Tip"],
    ["same-name Style", [
      "    style Tip {", "      width: 2px,", "    }",
      "    line Styled[Tip] = segment(start: (0, 0), end: (10, 0))"
    ].join("\r\n")]
  ])("#2040 moves an ordinary point into a destination with a %s", async (_kind, declaration) => {
    const anchor = "  }\r\n}\r\npoint Use";
    const prepare = (raw: string) => raw.replace(anchor, declaration + "\r\n" + anchor);
    const raw = prepare(fixture());
    const { editor, invoke, edit, snapshot } = setup(false, true, prepare);
    const before = snapshot()?.document?.elements.find(element => element.name === "Tip");
    expect(before?.id).toBeTruthy();
    expect(snapshot()?.diagnostics).toEqual([]);
    mock.showQuickPick.mockImplementation(pickB);
    mock.showWarningMessage.mockResolvedValue("Move");
    await invoke();
    expect(edit).toHaveBeenCalledTimes(1);
    const moved = "    point Tip = coordinate(x: 3, y: 4)\r\n";
    expect(editor.document.getText()).toBe(raw.replace(moved, "").replace(anchor, moved + anchor)
      .replace("from: A::Inner::Tip", "from: ::B::Inner::Tip"));
    const after = snapshot()?.document?.elements.find(element => element.name === "Tip");
    expect(after?.id).toBe(before?.id);
    expect(after?.parentGroupId).not.toBe(before?.parentGroupId);
    expect(snapshot()?.diagnostics).toEqual([]);
  });

  it("#2040 still refuses an ordinary destination declaration with the same name", async () => {
    const anchor = "  }\r\n}\r\npoint Use";
    const prepare = (raw: string) => raw.replace(anchor, "    point Tip = coordinate(x: 18, y: 22)\r\n" + anchor);
    const raw = prepare(fixture());
    const { editor, invoke, edit, snapshot } = setup(false, true, prepare);
    expect(snapshot()?.diagnostics).toEqual([]);
    mock.showQuickPick.mockImplementation(pickB);
    await invoke();
    expect(mock.showQuickPick).toHaveBeenCalledTimes(1);
    expect(edit).not.toHaveBeenCalled();
    expect(editor.document.getText()).toBe(raw);
    expect(mock.showWarningMessage).toHaveBeenCalledExactlyOnceWith(
      "nuinuiCAD: The destination already has a declaration with this name. Nothing was changed."
    );
  });

  it("opens the picker and preserves an unrelated warning after a real Source edit", async () => {
    const { invoke, edit, snapshot } = setup(false, true, source => source + "style Spare {\r\n  visible: false,\r\n}\r\n");
    expect(snapshot()?.diagnostics.map(diagnostic => [diagnostic.code, diagnostic.severity]))
      .toEqual([["unused-drawing-style", "warning"]]);
    mock.showQuickPick.mockImplementation(pickB);
    mock.showWarningMessage.mockResolvedValue("Move");
    await invoke();
    expect(mock.showQuickPick).toHaveBeenCalledTimes(1);
    expect(edit).toHaveBeenCalledTimes(1);
    expect(snapshot()?.diagnostics.map(diagnostic => [diagnostic.code, diagnostic.severity]))
      .toEqual([["unused-drawing-style", "warning"]]);
  });

  it("explains why an existing warning in the destination prevents the edit", async () => {
    const { invoke, edit, snapshot } = setup(false, true, source => source.replace(
      "group B in allowance {\r\n  namespace Inner {\r\n",
      "group B in allowance {\r\n  namespace Inner {\r\n    style Spare {\r\n      visible: false,\r\n    }\r\n"
    ));
    expect(snapshot()?.diagnostics.map(diagnostic => diagnostic.code)).toEqual(["unused-drawing-style"]);
    mock.showQuickPick.mockImplementation(pickB);
    await invoke();
    expect(edit).not.toHaveBeenCalled();
    expect(mock.showWarningMessage).toHaveBeenCalledExactlyOnceWith(
      "nuinuiCAD: An affected Source site has a diagnostic, or an existing diagnostic would change. Nothing was changed."
    );
  });

  it.each([
    ["single-line", "line Broken = segment(start: A::Inner::Tip, end: Missing)"],
    ["multiline", ["line Broken = segment(", "  start: A::Inner::Tip,", "  end: Missing,", ")"].join("\r\n")]
  ])("does not edit a %s affected consumer with a diagnostic on another operand", async (_name, broken) => {
    const { invoke, edit, snapshot } = setup(false, true, source => source.replace(
      "point Use = offset(from: A::Inner::Tip, dx: 1, dy: 0)", broken
    ));
    const compiled = snapshot();
    const diagnostic = compiled?.diagnostics.find(item => item.code === "undefined-geometry-reference");
    expect(diagnostic?.severity).toBe("warning");
    const location = diagnostic?.physicalSpan?.segments[0];
    const source = compiled?.spans.sourceMap.source;
    if (!location || !source) throw new Error("expected exact warning location");
    expect(source.slice(location.from, location.to)).toBe("Missing");
    expect(source.slice(0, location.from).split("\n")).toHaveLength(broken.includes("\r\n") ? 15 : 13);
    mock.showQuickPick.mockImplementation(pickB);
    mock.showWarningMessage.mockResolvedValue("Move");
    await invoke();
    expect(mock.showQuickPick).toHaveBeenCalledTimes(1);
    expect(edit).not.toHaveBeenCalled();
    expect(mock.showWarningMessage).toHaveBeenCalledExactlyOnceWith(
      "nuinuiCAD: An affected Source site has a diagnostic, or an existing diagnostic would change. Nothing was changed."
    );
  });

  it("keeps a proved explicit Layer without confirmation", async () => {
    const { invoke, apply } = setup(true);
    mock.showQuickPick.mockImplementation(pickB);
    await invoke();
    expect(mock.showWarningMessage).not.toHaveBeenCalled();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0]?.[4]).toContain("point Tip in outline");
  });

  it("does not edit if selection is cancelled or Layer confirmation is declined", async () => {
    const { invoke, apply } = setup();
    mock.showQuickPick.mockResolvedValueOnce(undefined).mockImplementationOnce(pickB);
    await invoke();
    await invoke();
    expect(mock.showWarningMessage).toHaveBeenCalledTimes(1);
    expect(apply).not.toHaveBeenCalled();
  });

  it("rejects an intervening write at either interactive boundary", async () => {
    const first = setup();
    mock.showQuickPick.mockImplementationOnce((rows: readonly { label: string }[]) => {
      first.update();
      return pickB(rows);
    });
    await first.invoke();
    expect(first.apply).not.toHaveBeenCalled();

    const second = setup();
    mock.showQuickPick.mockImplementationOnce(pickB);
    mock.showWarningMessage.mockImplementationOnce(() => {
      second.update();
      return "Move";
    });
    await second.invoke();
    expect(second.apply).not.toHaveBeenCalled();
    expect(mock.showWarningMessage).toHaveBeenLastCalledWith("nuinuiCAD: Source changed. Nothing was moved.");
  });
});
