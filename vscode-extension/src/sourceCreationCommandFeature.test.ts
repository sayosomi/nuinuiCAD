import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  pickCreationCommand: vi.fn(),
  showQuickPick: vi.fn(),
  insertCreationSnippet: vi.fn(),
  insertExtractSnippet: vi.fn(),
  showErrorMessage: vi.fn(),
  filesystemWritable: true
}));

const disposable = (dispose: () => void = () => undefined) => ({ dispose });

vi.mock("vscode", () => ({
  commands: {
    registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
      mocks.commands.set(id, handler);
      return disposable(() => mocks.commands.delete(id));
    }
  },
  workspace: {
    fs: { isWritableFileSystem: () => mocks.filesystemWritable }
  },
  window: {
    showErrorMessage: mocks.showErrorMessage,
    showQuickPick: mocks.showQuickPick
  }
}));
vi.mock("./creationCommandQuickPick", () => ({
  pickVscodeCreationCommand: mocks.pickCreationCommand
}));
vi.mock("./nativeQuickInput", () => ({
  nativeShowQuickPick: mocks.showQuickPick
}));
vi.mock("./sourceCreationSnippetAdapter", () => ({
  insertSourceCreationSnippet: mocks.insertCreationSnippet,
  insertSourceExtractSnippet: mocks.insertExtractSnippet
}));

import {
  isWritableSourceDocument,
  isWritableSourceEditor,
  registerVscodeSourceCreationCommandFeature,
  VSCODE_SOURCE_CREATE_GEOMETRY_COMMAND_ID
} from "./sourceCreationCommandFeature";

const sourceEditorFor = (line = 1, character = 2) => ({
  document: {
    languageId: "nui",
    fileName: "/tmp/example.nui",
    uri: { scheme: "file" }
  },
  selection: { active: { line, character } }
});

beforeEach(() => {
  mocks.commands.clear();
  mocks.pickCreationCommand.mockReset();
  mocks.showQuickPick.mockReset();
  mocks.insertCreationSnippet.mockReset();
  mocks.insertExtractSnippet.mockReset();
  mocks.showErrorMessage.mockReset();
  mocks.filesystemWritable = true;
});

describe("Source Create Geometry command feature", () => {
  it("keeps Create Geometry on its existing dynamic authoring flow", async () => {
    const position = { line: 4, character: 7 };
    const editor = sourceEditorFor(position.line, position.character);
    const activeSourceEditor = vi.fn(() => editor);
    const displayLanguageFor = vi.fn(() => "ja-JP");
    mocks.pickCreationCommand.mockResolvedValue("addLine");
    const insertionResult = Promise.resolve(true);
    mocks.insertCreationSnippet.mockReturnValue(insertionResult);
    const feature = registerVscodeSourceCreationCommandFeature({
      activeSourceEditor,
      displayLanguageFor
    });

    await expect(mocks.commands.get(VSCODE_SOURCE_CREATE_GEOMETRY_COMMAND_ID)?.()).resolves.toBe(true);

    expect(activeSourceEditor).toHaveBeenCalledTimes(1);
    expect(displayLanguageFor).toHaveBeenCalledTimes(1);
    expect(mocks.pickCreationCommand).toHaveBeenCalledWith({
      displayLanguage: "ja-JP",
      includeSourceExtract: true,
      recentCommandIds: []
    });
    expect(mocks.insertCreationSnippet).toHaveBeenCalledOnce();
    expect(mocks.insertCreationSnippet.mock.calls[0]?.[0]).toBe(editor);
    expect(mocks.insertCreationSnippet.mock.calls[0]?.[2]).toEqual(position);

    mocks.pickCreationCommand.mockResolvedValue("addBezierCurve");
    mocks.insertCreationSnippet.mockResolvedValue(true);
    await expect(mocks.commands.get(VSCODE_SOURCE_CREATE_GEOMETRY_COMMAND_ID)?.()).resolves.toBe(true);
    expect(mocks.pickCreationCommand).toHaveBeenLastCalledWith({
      displayLanguage: "ja-JP",
      includeSourceExtract: true,
      recentCommandIds: ["addLine"]
    });
    feature.dispose();
  });

  it("starts a fresh in-memory MRU for a new Create Geometry registration", async () => {
    const editor = sourceEditorFor();
    mocks.pickCreationCommand.mockResolvedValue("addLine");
    mocks.insertCreationSnippet.mockResolvedValue(true);

    const firstFeature = registerVscodeSourceCreationCommandFeature({
      activeSourceEditor: () => editor,
      displayLanguageFor: () => "en"
    });
    await mocks.commands.get(VSCODE_SOURCE_CREATE_GEOMETRY_COMMAND_ID)?.();
    firstFeature.dispose();

    const secondFeature = registerVscodeSourceCreationCommandFeature({
      activeSourceEditor: () => editor,
      displayLanguageFor: () => "en"
    });
    await mocks.commands.get(VSCODE_SOURCE_CREATE_GEOMETRY_COMMAND_ID)?.();

    expect(mocks.pickCreationCommand).toHaveBeenLastCalledWith({
      displayLanguage: "en",
      includeSourceExtract: true,
      recentCommandIds: []
    });
    secondFeature.dispose();
  });

  it("does nothing when Create Geometry has no active editor", async () => {
    const activeSourceEditor = vi.fn(() => undefined);
    const displayLanguageFor = vi.fn(() => "en");
    const feature = registerVscodeSourceCreationCommandFeature({ activeSourceEditor, displayLanguageFor });

    await expect(mocks.commands.get(VSCODE_SOURCE_CREATE_GEOMETRY_COMMAND_ID)?.()).resolves.toBeUndefined();

    expect(displayLanguageFor).not.toHaveBeenCalled();
    expect(mocks.pickCreationCommand).not.toHaveBeenCalled();
    expect(mocks.insertCreationSnippet).not.toHaveBeenCalled();
    feature.dispose();
  });

  it("keeps Create Geometry type and form cancellation mutation-free", async () => {
    const editor = sourceEditorFor();
    const feature = registerVscodeSourceCreationCommandFeature({
      activeSourceEditor: () => editor,
      displayLanguageFor: () => "en"
    });

    mocks.pickCreationCommand.mockResolvedValue(undefined);
    await expect(mocks.commands.get(VSCODE_SOURCE_CREATE_GEOMETRY_COMMAND_ID)?.()).resolves.toBeUndefined();
    expect(mocks.showQuickPick).not.toHaveBeenCalled();
    expect(mocks.insertCreationSnippet).not.toHaveBeenCalled();

    mocks.pickCreationCommand.mockResolvedValue("addDivisionPoint");
    mocks.showQuickPick.mockResolvedValue(undefined);
    await expect(mocks.commands.get(VSCODE_SOURCE_CREATE_GEOMETRY_COMMAND_ID)?.()).resolves.toBeUndefined();
    expect(mocks.showQuickPick).toHaveBeenCalledOnce();
    expect(mocks.insertCreationSnippet).not.toHaveBeenCalled();
    feature.dispose();
  });

  it("registers only Create Geometry and leaves snippet insertion to VS Code", () => {
    const feature = registerVscodeSourceCreationCommandFeature({
      activeSourceEditor: () => undefined,
      displayLanguageFor: () => "en"
    });

    expect([...mocks.commands.keys()]).toEqual([VSCODE_SOURCE_CREATE_GEOMETRY_COMMAND_ID]);
    feature.dispose();
  });

  it("does not start Create Geometry for a read-only Source document", async () => {
    mocks.filesystemWritable = false;
    const feature = registerVscodeSourceCreationCommandFeature({
      activeSourceEditor: () => sourceEditorFor(),
      displayLanguageFor: () => "en"
    });

    await expect(mocks.commands.get(VSCODE_SOURCE_CREATE_GEOMETRY_COMMAND_ID)?.()).resolves.toBeUndefined();

    expect(mocks.pickCreationCommand).not.toHaveBeenCalled();
    expect(mocks.insertCreationSnippet).not.toHaveBeenCalled();
    feature.dispose();
  });
});

describe("writable Source guards", () => {
  const document = (overrides: Partial<{ languageId: string; scheme: string; fileName: string }> = {}) => ({
    languageId: overrides.languageId ?? "nui",
    uri: { scheme: overrides.scheme ?? "file" },
    fileName: overrides.fileName ?? "/tmp/example.nui"
  });

  it("accepts only writable file-backed nui documents", () => {
    expect(isWritableSourceDocument(document() as never)).toBe(true);
    expect(isWritableSourceDocument(document({ languageId: "typescript" }) as never)).toBe(false);
    expect(isWritableSourceDocument(document({ scheme: "untitled" }) as never)).toBe(false);
    expect(isWritableSourceDocument(document({ fileName: "/tmp/example.txt" }) as never)).toBe(false);

    mocks.filesystemWritable = false;
    expect(isWritableSourceDocument(document() as never)).toBe(false);
    expect(isWritableSourceEditor({ document: document() } as never)).toBe(false);
  });
});
