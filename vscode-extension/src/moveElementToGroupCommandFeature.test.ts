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
  showWarningMessage: vi.fn(),
  activeListeners: new Set<(editor?: vscode.TextEditor)=>void>(),
  selectionListeners: new Set<(event: vscode.TextEditorSelectionChangeEvent)=>void>()
}));

vi.mock("vscode", () => ({
  Selection: class {
    readonly isEmpty = true;
    constructor(public readonly anchor: {offset:number}, public readonly active: {offset:number}) {}
  },
  Range: class {
    constructor(public readonly start: { offset: number }, public readonly end: { offset: number }) {}
  },
  commands: {
    registerCommand: (name: string, command: () => Promise<void>) => {
      mock.commands.set(name, command);
      return { dispose: () => mock.commands.delete(name) };
    }
  },
  window: { showQuickPick: mock.showQuickPick, showWarningMessage: mock.showWarningMessage,
    onDidChangeActiveTextEditor: (listener: (editor?:vscode.TextEditor)=>void) => {mock.activeListeners.add(listener);return {dispose:()=>mock.activeListeners.delete(listener)};},
    onDidChangeTextEditorSelection: (listener: (event:vscode.TextEditorSelectionChangeEvent)=>void) => {mock.selectionListeners.add(listener);return {dispose:()=>mock.selectionListeners.delete(listener)};}
  },
  workspace: { fs: { isWritableFileSystem: () => true } }
// @ts-expect-error Vitest's runtime supports virtual module mocking.
}), { virtual: true });

const fixture = (explicit = false) => [
  "nui 1", "layer outline", "layer allowance",
  "namespace A {", "  namespace Inner {",
  `    point Tip${explicit ? " in outline" : ""} = coordinate(x: 3, y: 4)`,
  "  }", "}",
  "namespace B {", "  namespace Inner {", "  }", "}",
  "point Use = offset(from: A::Inner::Tip, dx: 1, dy: 0)", ""
].join("\r\n");

const setup = (explicit = false, defaultApply = false, prepare = (source: string) => source, focus = "point Tip") => {
  let raw = prepare(fixture(explicit));
  let version = 1;
  const document = {
    fileName: "/source/move.nui",
    languageId: "nui",
    uri: { scheme: "file", toString: () => "file:///source/move.nui" },
    get version() { return version; },
    isClosed: false,
    getText: () => raw,
    offsetAt: (position: {offset:number}) => position.offset,
    positionAt: (offset: number) => {const lines=raw.slice(0,offset).split(/\r?\n/);return {offset,line:lines.length-1,character:lines.at(-1)!.length};}
  };
  const selectionAt=(offset:number) => {const at=document.positionAt(offset);return {isEmpty:true,active:at,anchor:at,start:at,end:at} as unknown as vscode.Selection;};
  const selection=selectionAt(raw.indexOf(focus)+focus.indexOf(" ")+1);
  let afterEdit: (()=>void|Promise<void>) | undefined;
  const edit = vi.fn(async (apply: (builder: { replace: (range: { start: { offset: number }; end: { offset: number } }, text: string) => void }) => void, options: { undoStopBefore: boolean; undoStopAfter: boolean }) => {
    const replacements: { start: number; end: number; text: string }[] = [];
    apply({ replace: (range, text) => replacements.push({ start: range.start.offset, end: range.end.offset, text }) });
    for (const item of replacements.sort((left, right) => right.start - left.start))
      raw = raw.slice(0, item.start) + item.text + raw.slice(item.end);
    expect(options).toEqual({ undoStopBefore: true, undoStopAfter: true });
    version += 1;
    session.replaceSource(raw);
    await afterEdit?.();
    return true;
  });
  const revealRange=vi.fn();
  const rawEditor = { document, selection, get selections():vscode.Selection[]{return [this.selection];}, edit, revealRange };
  const editor = rawEditor as unknown as vscode.TextEditor;
  let activeEditor:vscode.TextEditor|undefined=editor;
  const session = createLanguageAnalysisSession(raw);
  const apply = vi.fn<typeof applySourceLineSplices>().mockResolvedValue(true);
  registerVscodeMoveElementToGroupCommandFeature({
    activeSourceEditor: () => activeEditor, languageAnalysisSessionFor: () => session,
    displayLanguageFor: () => "en", ...(defaultApply ? {} : { apply })
  });
  return {
    editor, apply, edit, revealRange, selectionAt,
    afterEdit: (action:()=>void|Promise<void>) => {afterEdit=action;},
    changeSelection: (next:vscode.Selection,kind?:vscode.TextEditorSelectionChangeKind) => {editor.selection=next;for(const listener of mock.selectionListeners)listener({textEditor:editor,selections:[next],kind});},
    changeActive: (next?:vscode.TextEditor) => {activeEditor=next;for(const listener of mock.activeListeners)listener(next);},
    close: ()=>{document.isClosed=true;},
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
  mock.activeListeners.clear();
  mock.selectionListeners.clear();
  mock.showQuickPick.mockReset();
  mock.showWarningMessage.mockReset();
});

describe("native Source Move to Another Group", () => {
  it("offers full paths, keeps Layer independent and requests exactly one byte-pinned atomic edit", async () => {
    const { editor, invoke, apply } = setup();
    mock.showQuickPick.mockImplementation((items: readonly { label: string }[]) => {
      expect(items.map(item => item.label)).toEqual(["Root (outside namespaces)", "A", "B", "B › Inner"]);
      return pickB(items);
    });
    mock.showWarningMessage.mockResolvedValue("Move");
    await invoke();
    expect(mock.showWarningMessage).not.toHaveBeenCalled();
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
    expect(after?.parentGroupId).toBe(before?.parentGroupId);
    expect(snapshot()?.spans.sourceMap.source).toContain("from: ::B::Inner::Tip");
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
    expect(after?.parentGroupId).toBe(before?.parentGroupId);
    expect(snapshot()?.spans.sourceMap.source).toContain("from: ::B::Inner::Tip");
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
    const { invoke, edit, snapshot } = setup(false, true, source => source + "style Spare {\r\n  width: 2px,\r\n}\r\n");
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
      "namespace B {\r\n  namespace Inner {\r\n",
      "namespace B {\r\n  namespace Inner {\r\n    style Spare {\r\n      width: 2px,\r\n    }\r\n"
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
    const diagnostic = compiled?.diagnostics.find(item => item.code === "undefined-geometry-reference" || item.code === "module-semantic-invalid");
    expect(diagnostic).toBeDefined();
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

  it("does not edit if the namespace picker is cancelled",async()=>{
    const {invoke,apply}=setup();
    mock.showQuickPick.mockResolvedValueOnce(undefined);
    await invoke();
    expect(mock.showWarningMessage).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it("rejects a concurrent Source edit without changing the namespace",async()=>{
    const state=setup();
    mock.showQuickPick.mockImplementationOnce((rows:readonly {label:string}[])=>{
      state.update();return pickB(rows);
    });
    await state.invoke();
    expect(state.apply).not.toHaveBeenCalled();
    expect(mock.showWarningMessage).toHaveBeenLastCalledWith("nuinuiCAD: Source changed. Nothing was moved.");
  });
});

describe("#2309 exact post-edit cursor and interaction",()=>{
  it.each(["LF","CRLF"])("follows the exact moved name after one native edit (%s)",async newline=>{
    const state=setup(false,true,raw=>{
      const decoys=raw.replace("namespace A {","namespace Decoy {\r\n  point Tip = coordinate(x: 70, y: 80)\r\n}\r\n// point Tip = coordinate(x: 3, y: 4)\r\nnamespace A {");
      return newline==="LF"?decoys.replaceAll("\r\n","\n"):decoys;
    },"point Tip = coordinate(x: 3, y: 4)");
    // Focus the actual declaration, not the text-identical comment.
    const text=state.editor.document.getText();
    state.changeSelection(state.selectionAt(text.lastIndexOf("point Tip = coordinate(x: 3, y: 4)")+6));
    const before=state.snapshot()!.document!.elements.filter(e=>e.name==="Tip").map(e=>e.id).sort();
    mock.showQuickPick.mockImplementation(pickB);
    // Natural native edit selection adjustment (undefined kind, exact revision).
    state.afterEdit(()=>state.changeSelection(state.selectionAt(0)));
    await state.invoke();
    expect(state.edit).toHaveBeenCalledOnce();
    const moved=state.editor.document.getText();
    const expected=state.selectionAt(moved.lastIndexOf("point Tip = coordinate(x: 3, y: 4)")+6).active;
    expect(state.editor.selection.active).toEqual(expected);
    expect(state.editor.selection.anchor).toEqual(expected);
    expect(state.revealRange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({start:expected,end:expected}));
    expect(state.snapshot()!.document!.elements.filter(e=>e.name==="Tip").map(e=>e.id).sort()).toEqual(before);
    expect(mock.showWarningMessage).not.toHaveBeenCalled();
  });
  it("follows the declaration moved to root",async()=>{
    const state=setup(false,true);
    mock.showQuickPick.mockImplementation((rows:readonly {label:string}[])=>rows.find(row=>row.label==="Root (outside namespaces)"));
    await state.invoke();
    expect(state.edit).toHaveBeenCalledOnce();
    const moved=state.editor.document.getText();
    const expected=state.selectionAt(moved.indexOf("point Tip")+6).active;
    expect(state.editor.selection.active).toEqual(expected);
    expect(state.revealRange).toHaveBeenCalledOnce();
  });
  it.each(["selection","selection-roundtrip","editor-roundtrip","close","cancel","apply-failure"])("premutation %s doesn't relocate or edit",async mode=>{
    const state=setup(false,true),before=state.editor.document.getText(),original=state.editor.selection;
    mock.showQuickPick.mockImplementation((rows:readonly {label:string}[])=>{
      if(mode==="cancel")return undefined;
      if(mode.startsWith("selection")){
        state.changeSelection(state.selectionAt(0),1);
        if(mode==="selection-roundtrip")state.changeSelection(original,1);
      }else if(mode==="editor-roundtrip"){
        state.changeActive(undefined);state.changeActive(state.editor);
      }else if(mode==="close")state.close();
      return pickB(rows);
    });
    if(mode==="apply-failure")state.edit.mockResolvedValueOnce(false);
    await state.invoke();
    expect(state.editor.document.getText()).toBe(before);
    expect(state.edit).toHaveBeenCalledTimes(mode==="apply-failure"?1:0);
    expect(state.revealRange).not.toHaveBeenCalled();
    expect(state.editor.selection).toEqual(mode==="selection"?state.selectionAt(0):original);
    expect(mock.activeListeners.size).toBe(0);expect(mock.selectionListeners.size).toBe(0);
  });
  it.each(["keyboard","mouse","command","editor-roundtrip","drift","close"])("does not relocate after successful delayed edit and %s",async mode=>{
    const state=setup(false,true),before=state.editor.document.getText(),original=state.editor.selection;
    mock.showQuickPick.mockImplementation(pickB);
    state.afterEdit(async()=>{
      // Simulate user action while the native edit result is pending.
      await Promise.resolve();
      if(mode==="keyboard"||mode==="mouse"||mode==="command")state.changeSelection(state.selectionAt(0),mode==="keyboard"?1:mode==="mouse"?2:3);
      else if(mode==="editor-roundtrip"){state.changeActive(undefined);state.changeActive(state.editor);}
      else if(mode==="drift")state.update();
      else if(mode==="close")state.close();
    });
    await state.invoke();
    expect(state.edit).toHaveBeenCalledOnce();
    expect(state.editor.document.getText()).not.toBe(before);
    expect(state.editor.document.getText()).toContain("::B::Inner::Tip");
    expect(state.revealRange).not.toHaveBeenCalled();
    expect(state.editor.selection).toEqual(["keyboard","mouse","command"].includes(mode)?state.selectionAt(0):original);
  });
});
