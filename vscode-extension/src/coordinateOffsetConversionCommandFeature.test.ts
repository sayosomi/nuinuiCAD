import { beforeEach, expect, it, vi } from "vitest";
import type * as vscode from "vscode";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { registerVscodeCoordinateOffsetConversionFeature, VSCODE_CONVERT_POINT_TO_COORDINATE_COMMAND_ID } from "./coordinateOffsetConversionCommandFeature";

const mock = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
  info: vi.fn(), warning: vi.fn(), prove: vi.fn(), progress: { isCancellationRequested: false },
  selection: undefined as ((event: { textEditor: unknown }) => void) | undefined
}));
vi.mock("../../src/geometry/coordinateOffsetConversionProof", () => ({ proveCoordinateOffsetConversion: mock.prove }));
vi.mock("vscode", () => ({
  Range: class { constructor(readonly start: number, readonly end: number) {} },
  EndOfLine: { CRLF: 2 }, ProgressLocation: { Notification: 1 },
  commands: { registerCommand: (id: string, call: (...args: unknown[]) => Promise<unknown>) => {
    mock.commands.set(id, call); return { dispose() { mock.commands.delete(id); } };
  } },
  window: {
    showInformationMessage: mock.info,
    showWarningMessage: mock.warning,
    withProgress: (_: unknown, call: (event: unknown, token: unknown) => Promise<unknown>) => call({}, mock.progress),
    onDidChangeActiveTextEditor: () => ({ dispose() {} }),
    onDidChangeTextEditorSelection: (listener: typeof mock.selection) => { mock.selection = listener; return { dispose() {} }; }
  },
  workspace: { fs: { isWritableFileSystem: () => true } }
// @ts-expect-error Vitest supports virtual modules.
}), { virtual: true });

const setup = (body: string, language = "en") => {
  let raw = ["nui 1", "point Base = coordinate(x: 10, y: 20)", "point Target = " + body, ""].join("\r\n");
  const selection = { active: raw.indexOf("Target"), anchor: raw.indexOf("Target"), isEmpty: true };
  const document = {
    uri: { toString: () => "file:///fixture.nui", scheme: "file" },
    version: 1, getText: (range?: { start: number; end: number }) => range ? raw.slice(range.start, range.end) : raw,
    fileName: "/fixture.nui", languageId: "nui", eol: 2, isClosed: false,
    offsetAt: (position: number) => position, positionAt: (position: number) => position
  };
  const edit = vi.fn(async (callback: (builder: { replace: (range: { start: number; end: number }, text: string) => void }) => void) => {
    const changes: { start: number; end: number; text: string }[] = [];
    callback({ replace: ({ start, end }, text) => changes.push({ start, end, text }) });
    for (const change of changes.sort((a, b) => b.start - a.start))
      raw = raw.slice(0, change.start) + change.text + raw.slice(change.end);
    return true;
  });
  const editor = { selection, selections: [selection], document, edit } as unknown as vscode.TextEditor;
  const compiled = compileFreshCanonicalText(raw, true);
  if (compiled.status === "fatal") throw Error(JSON.stringify(compiled.diagnostics));
  const authority = vi.fn(() => ({
    compiled: compiled.doc, sourceRevision: compiled.doc.spans.sourceMap.sourceRevision, isCurrent: () => true,
    savedDependenciesAreCurrent: async () => true
  }));
  const feature = registerVscodeCoordinateOffsetConversionFeature({
    activeSourceEditor: () => editor, readAuthority: authority, displayLanguageFor: () => language,
    transport: () => Promise.reject(Error("proof mocked; no direct transport"))
  });
  return { editor, edit, authority, feature, read: () => raw };
};
beforeEach(() => {
  mock.commands.clear();
  mock.progress.isCancellationRequested = false;
  mock.info.mockReset();
  mock.warning.mockReset();
  mock.prove.mockReset().mockResolvedValue("proven");
});

it("uses one native Source edit with Undo stops; keeps CRLF and no picker", async () => {
  const { editor, edit, feature, read } = setup("coordinate(x: Base#x - 10, y: Base#y + 4)");
  expect(await feature.sourceToOffset(editor, () => true)).toBe("applied");
  expect(edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
  expect(read()).toContain("point Target = offset(from: Base, dx: -10, dy: 4)\r\n");
  expect(read().replaceAll("\r\n", "")).not.toContain("\n");
  expect(mock.prove).toHaveBeenCalledTimes(1);
  expect(mock.info).not.toHaveBeenCalled();
});

it("uses the same proof on the explicit reverse command", async () => {
  const { edit, read } = setup("offset(from: Base, dx: -10, dy: 4)");
  expect(await mock.commands.get(VSCODE_CONVERT_POINT_TO_COORDINATE_COMMAND_ID)!()).toBe("applied");
  expect(edit).toHaveBeenCalledTimes(1);
  expect(read()).toContain("x: Base#x - 10, y: Base#y + 4");
});

it("rejects an editor ABA while awaiting proof", async () => {
  const { editor, edit, feature } = setup("coordinate(x: Base#x - 10, y: Base#y + 4)");
  mock.prove.mockImplementation(async () => {
    mock.selection?.({ textEditor: editor });
    return "proven";
  });
  expect(await feature.sourceToOffset(editor, () => true)).toBe("rejected");
  expect(edit).not.toHaveBeenCalled();
});

it("keeps an absolute constant on the established selection route", async () => {
  const { editor, edit, feature } = setup("coordinate(x: 3 * 4, y: 4)");
  expect(await feature.sourceToOffset(editor, () => true)).toBe("not-relative-coordinate");
  expect(edit).not.toHaveBeenCalled();
  expect(mock.prove).not.toHaveBeenCalled();
});

it("does not apply a previously proved edit after saved dependencies change", async () => {
  const { editor, edit, authority, feature, read } = setup("coordinate(x: Base#x - 10, y: Base#y + 4)");
  const before = read();
  const captured = authority();
  const savedDependenciesAreCurrent = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  authority.mockReturnValue({ ...captured, savedDependenciesAreCurrent });
  expect(await feature.sourceToOffset(editor, () => true)).toBe("rejected");
  expect(mock.prove).toHaveBeenCalledTimes(1);
  expect(savedDependenciesAreCurrent).toHaveBeenCalledTimes(2);
  expect(edit).not.toHaveBeenCalled();
  expect(read()).toBe(before);
});

it("#2640 does not write a proved candidate after progress cancellation", async () => {
  const { editor, edit, feature, read } = setup("offset(from: Base, dx: 3, dy: 4)");
  const before = read();
  mock.prove.mockImplementation(async () => {
    mock.progress.isCancellationRequested = true;
    return "proven";
  });
  expect(await feature.sourceToPolar(editor, () => true)).toBe("rejected");
  expect(mock.prove).toHaveBeenCalledOnce();
  expect(mock.info).not.toHaveBeenCalled();
  expect(edit).not.toHaveBeenCalled();
  expect(read()).toBe(before);
});

it("#2640 uses a localized per-edit confirmation and treats dismissal as Cancel", async () => {
  const { editor, edit, feature, read } = setup("offset(from: Base, dx: 1, dy: 1)", "ja");
  mock.prove.mockResolvedValue({ status: "approximate", original: { x: 1, y: 1 },
    rust: { x: 1.0000000000000002, y: 1 }, reference: { x: 1.0000000000000002, y: 1 } });
  mock.warning.mockResolvedValueOnce(undefined).mockResolvedValueOnce("近似で変換");
  const before = read();
  expect(await feature.sourceToPolar(editor, () => true)).toBe("rejected");
  expect(edit).not.toHaveBeenCalled();
  expect(read()).toBe(before);
  expect(await feature.sourceToPolar(editor, () => true)).toBe("applied");
  expect(mock.warning).toHaveBeenCalledTimes(2);
  expect(mock.warning).toHaveBeenLastCalledWith(expect.stringContaining("完全には一致しません"), {
    modal: true, detail: expect.stringMatching(/\(1, 1\) → \(1\.0000000000000002, 1\)[\s\S]*基準点[\s\S]*条件分岐/)
  }, "近似で変換");
  expect(edit).toHaveBeenCalledOnce();
  expect(read()).toContain("point Target = polar(");
});

it.each([
  { language: "en", issue: "caret", message: "Place it on the name or an argument" },
  { language: "ja", issue: "selection", message: "選択が点の宣言をまたいでいます" },
  { language: "ja", issue: "wrong", message: "座標点に変換できる offset(...) または polar(...)" },
  { language: "ja", issue: "base", message: "現在のスコープで基準点と式の参照関係を確認できません" },
  { language: "en", issue: "evaluation", message: "Runtime verification is unavailable" },
  { language: "en", issue: "mismatch", message: "Cannot verify matching geometry in the before and after evaluations" },
  { language: "ja", issue: "stale", message: "現在のソースまたは依存ファイルを確認できません" }
])("#2641 reports $issue without writing ($language)", async ({ language, issue, message }) => {
  const { editor, edit, authority, feature, read } = setup(issue === "base"
    ? "coordinate(x: Base#x + 3, y: 4)" : issue === "wrong"
      ? "coordinate(x: 17, y: 4)" : "offset(from: Base, dx: 3, dy: 4)", language);
  const original = read();
  if (issue === "caret") Object.assign(editor.selection, { active: 0, anchor: 0 });
  if (issue === "selection") Object.assign(editor.selection, { anchor: original.indexOf("Base") });
  if (issue === "evaluation" || issue === "mismatch") mock.prove.mockResolvedValue(issue === "evaluation"
    ? "rust-unavailable" : "runtime-mismatch");
  if (issue === "stale") authority.mockReturnValue({ ...authority(), savedDependenciesAreCurrent: async () => false });
  try {
    const actual = issue === "base" ? await feature.sourceToOffset(editor, () => true) :
      await mock.commands.get(VSCODE_CONVERT_POINT_TO_COORDINATE_COMMAND_ID)!();
    expect(actual).toBe("rejected");
    expect(mock.info).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(message));
    expect(mock.prove).toHaveBeenCalledTimes(issue === "evaluation" || issue === "mismatch" ? 1 : 0);
    expect(edit).not.toHaveBeenCalled();
    expect(read()).toBe(original);
  } finally { feature.dispose(); }
});

it.each(["runtime-mismatch", "rust-unavailable"])("#2641 reports stale saved dependencies before an obsolete %s result", async proof => {
  const { editor, edit, authority, feature, read } = setup("offset(from: Base, dx: 3, dy: 4)");
  const savedDependenciesAreCurrent = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  authority.mockReturnValue({ ...authority(), savedDependenciesAreCurrent });
  mock.prove.mockResolvedValue(proof);
  const original = read();
  try {
    expect(await mock.commands.get(VSCODE_CONVERT_POINT_TO_COORDINATE_COMMAND_ID)!()).toBe("rejected");
    expect(savedDependenciesAreCurrent).toHaveBeenCalledTimes(2);
    expect(mock.info).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Cannot verify the current Source or dependencies"));
    expect(edit).not.toHaveBeenCalled();
    expect(read()).toBe(original);
    expect(editor.document.getText()).toBe(original);
  } finally { feature.dispose(); }
});
