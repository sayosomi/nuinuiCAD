import { afterEach, describe, expect, it, vi } from "vitest";
import * as nuiLanguage from "@nuinuicad/nui-language";
import * as languageAnalysis from "./languageAnalysisSession";

const mocks = vi.hoisted(() => ({
  language: "en",
  activeTextEditor: null as TestEditor | null,
  writable: true,
  collectExtract: vi.fn(),
  collectInline: vi.fn(),
  coordinateAvailable: vi.fn()
}));

vi.mock("vscode", () => {
  class CodeAction {
    command?: { title: string; command: string; arguments?: unknown[] };

    constructor(public readonly title: string, public readonly kind: string) {}
  }
  return {
    env: {
      get language() {
        return mocks.language;
      }
    },
    window: {
      get activeTextEditor() {
        return mocks.activeTextEditor;
      }
    },
    workspace: {
      fs: {
        isWritableFileSystem: () => mocks.writable
      }
    },
    CodeActionKind: {
      Refactor: "refactor",
      RefactorExtract: "refactor.extract",
      RefactorInline: "refactor.inline",
      RefactorRewrite: "refactor.rewrite",
      QuickFix: "quickfix"
    },
    CodeAction
  };
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}, { virtual: true });

vi.mock("./extractModuleCommandFeature", () => ({
  collectExtractModuleSourceTargets: mocks.collectExtract,
  VSCODE_EXTRACT_MODULE_COMMAND_ID: "nuinuiCAD.extractModule"
}));

vi.mock("./inlineModuleCommandFeature", () => ({
  collectInlineModuleSourceTargets: mocks.collectInline,
  VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID: "nuinuiCAD.inlineModuleInstance"
}));

import * as vscode from "vscode";
import {
  createNuiRefactorCodeActionProvider,
  nuiRefactorCodeActionKinds,
  nuiRefactorCodeActionSelector
} from "./refactorCodeActionProvider";

type TestDocument = {
  languageId: string;
  fileName: string;
  uri: { scheme: string; toString: () => string };
  getText: () => string;
  offsetAt: (position: { line: number; character: number }) => number;
};

type TestEditor = {
  document: TestDocument;
  selection: { active: { line: number; character: number } };
};

const documentFor = (
  fileName = "/tmp/refactor.nui",
  scheme = "file",
  languageId = "nui"
): TestDocument => ({
  languageId,
  fileName,
  uri: { scheme, toString: () => `${scheme}://${fileName}` },
  getText: () => "nui 1\n",
  offsetAt: () => 0
});

const editorFor = (document: TestDocument): TestEditor => ({
  document,
  selection: { active: { line: 1, character: 0 } }
});

const providerFor = (language = "en") => {
  mocks.language = language;
  return createNuiRefactorCodeActionProvider({
    languageAnalysisSessionFor: doc => languageAnalysis.createLanguageAnalysisSession(doc.getText()),
    coordinatePointConversionFeature: {
      sourceTargetAvailableForEditor: mocks.coordinateAvailable
    }
  });
};

const actionsFor = async (
  provider: vscode.CodeActionProvider,
  document: TestDocument,
  only?: string,
  triggerKind = 1 as vscode.CodeActionTriggerKind
) => provider.provideCodeActions(
  document as unknown as vscode.TextDocument,
  undefined as never,
  { only: only as unknown as vscode.CodeActionKind, triggerKind } as vscode.CodeActionContext,
  undefined as never
) as Promise<readonly vscode.CodeAction[]>;

afterEach(() => {
  mocks.language = "en";
  mocks.activeTextEditor = null;
  mocks.writable = true;
  mocks.collectExtract.mockReset();
  mocks.collectInline.mockReset();
  mocks.coordinateAvailable.mockReset();
  mocks.collectExtract.mockReturnValue({ targets: [] });
  mocks.collectInline.mockReturnValue({ targets: [] });
  mocks.coordinateAvailable.mockResolvedValue(false);
});

describe("VS Code Refactor Code Action provider", () => {
  it("uses the file-backed selector and the three concrete provided child kinds", () => {
    expect(nuiRefactorCodeActionSelector).toEqual({ language: "nui", scheme: "file" });
    expect(nuiRefactorCodeActionKinds).toEqual([
      "refactor.extract",
      "refactor.inline",
      "refactor.rewrite"
    ]);
  });

  it("projects all five canonical Source transformations with localized titles and commands", async () => {
    const document = documentFor();
    mocks.activeTextEditor = editorFor(document);
    mocks.collectExtract.mockReturnValue({ targets: ["statement"] });
    mocks.collectInline.mockReturnValue({ targets: ["module-instance"] });
    mocks.coordinateAvailable.mockResolvedValue(true);

    const english = await actionsFor(providerFor("en"), document);
    expect(english.map((action) => [action.title, action.kind, action.command?.command])).toEqual([
      ["nuinuiCAD: Extract Module", "refactor.extract", "nuinuiCAD.extractModule"],
      ["nuinuiCAD: Inline Module Instance", "refactor.inline", "nuinuiCAD.inlineModuleInstance"],
      ["nuinuiCAD: Replace Geometry References", "refactor.rewrite", "nuinuiCAD.replaceGeometryReferences"],
      ["nuinuiCAD: XY Offset…", "refactor.rewrite", "nuinuiCAD.convertPointToXYOffset"],
      ["nuinuiCAD: Angle-Distance Offset…", "refactor.rewrite", "nuinuiCAD.convertPointToAngleDistanceOffset"]
    ]);
    expect(english.every((action) => action.edit === undefined)).toBe(true);

    const japanese = await actionsFor(providerFor("ja"), document);
    expect(japanese.map((action) => action.title)).toEqual([
      "nuinuiCAD: Moduleを抽出",
      "nuinuiCAD: Module instanceをインライン化",
      "nuinuiCAD: ジオメトリ参照を置換",
      "nuinuiCAD: XYオフセット…",
      "nuinuiCAD: 角度と距離のオフセット…"
    ]);
    expect(mocks.collectExtract).toHaveBeenCalledWith(mocks.activeTextEditor, expect.any(Function));
    expect(mocks.collectInline).toHaveBeenCalledWith(mocks.activeTextEditor, expect.any(Function));
    expect(mocks.coordinateAvailable).toHaveBeenCalledWith(mocks.activeTextEditor);
  });

  it("preserves other target-specific actions and offers coarse Replace on writable Source", async () => {
    const document = documentFor();
    mocks.activeTextEditor = editorFor(document);
    mocks.collectExtract.mockReturnValue({ targets: ["statement"] });
    mocks.collectInline.mockReturnValue({ targets: [] });
    mocks.coordinateAvailable.mockResolvedValue(false);

    const actions = await actionsFor(providerFor(), document);
    expect(actions.map((action) => action.command?.command)).toEqual(["nuinuiCAD.extractModule", "nuinuiCAD.replaceGeometryReferences"]);
  });

  it("lists Replace without reading or analyzing Source for automatic and explicit requests", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "point First = offset(from: A, dx: 1, dy: 0)",
      "point Second = offset(from: A, dx: 2, dy: 0)"
    ].join("\n");
    const document = documentFor();
    const read = vi.fn(() => source);
    document.getText = read;
    document.offsetAt = ({ line, character }) => source.split("\n").slice(0, line).join("\n").length + (line > 0 ? 1 : 0) + character;
    const editor = editorFor(document);
    mocks.activeTextEditor = editor;
    mocks.coordinateAvailable.mockResolvedValue(false);
    const session = languageAnalysis.createLanguageAnalysisSession(source);
    const acquire = vi.fn(() => session);
    const snapshot = vi.spyOn(languageAnalysis, "currentCompiledSemanticSnapshotFor");
    const query = vi.spyOn(nuiLanguage, "queryDslGeometryReferenceRetargetTarget");
    const plan = vi.spyOn(nuiLanguage, "planDslGeometryReferenceRetargetEditsResult");
    const provider = createNuiRefactorCodeActionProvider({
      languageAnalysisSessionFor: acquire,
      coordinatePointConversionFeature: { sourceTargetAvailableForEditor: mocks.coordinateAvailable }
    });
    try {
      for (const active of [{ line: 3, character: 27 }, { line: 1, character: 6 }]) {
        Object.assign(editor.selection, { active });
        for (const triggerKind of [1, 2] as vscode.CodeActionTriggerKind[]) {
          for (const only of [undefined, "refactor", "refactor.rewrite", "quickfix"]) {
            const actions = await actionsFor(provider, document, only, triggerKind);
            expect.soft(actions.map(action => action.command?.command))
              .toEqual(only === "quickfix" ? [] : ["nuinuiCAD.replaceGeometryReferences"]);
          }
        }
      }
      expect.soft([acquire, read, snapshot, query, plan].map(spy => spy.mock.calls.length))
        .toEqual([0, 0, 0, 0, 0]);
    } finally {
      snapshot.mockRestore();
      query.mockRestore();
      plan.mockRestore();
    }
  });

  it("respects Refactor, Extract, Inline, Rewrite, and unrelated context.only requests", async () => {
    const document = documentFor();
    mocks.activeTextEditor = editorFor(document);
    mocks.collectExtract.mockReturnValue({ targets: ["statement"] });
    mocks.collectInline.mockReturnValue({ targets: ["module-instance"] });
    mocks.coordinateAvailable.mockResolvedValue(true);
    const provider = providerFor();

    expect((await actionsFor(provider, document, "refactor")).map((action) => action.kind)).toEqual([
      "refactor.extract",
      "refactor.inline",
      "refactor.rewrite",
      "refactor.rewrite",
      "refactor.rewrite"
    ]);
    expect((await actionsFor(provider, document, "refactor.extract")).map((action) => action.command?.command))
      .toEqual(["nuinuiCAD.extractModule"]);
    expect((await actionsFor(provider, document, "refactor.inline")).map((action) => action.command?.command))
      .toEqual(["nuinuiCAD.inlineModuleInstance"]);
    expect((await actionsFor(provider, document, "refactor.rewrite")).map((action) => action.command?.command))
      .toEqual([
        "nuinuiCAD.replaceGeometryReferences",
        "nuinuiCAD.convertPointToXYOffset",
        "nuinuiCAD.convertPointToAngleDistanceOffset"
      ]);
    expect(await actionsFor(provider, document, "quickfix")).toEqual([]);
  });

  it("fails closed for unsupported, read-only, and non-current Source contexts", async () => {
    const supported = documentFor();
    const provider = providerFor();

    mocks.activeTextEditor = editorFor(supported);
    mocks.writable = false;
    expect(await actionsFor(provider, supported)).toEqual([]);

    mocks.writable = true;
    expect(await actionsFor(provider, documentFor("/tmp/refactor.txt"))).toEqual([]);
    expect(await actionsFor(provider, documentFor("/tmp/refactor.nui", "untitled"))).toEqual([]);
    expect(await actionsFor(provider, documentFor("/tmp/refactor.nui", "file", "plaintext"))).toEqual([]);

    const otherDocument = documentFor("/tmp/other.nui");
    mocks.activeTextEditor = editorFor(otherDocument);
    expect(await actionsFor(provider, supported)).toEqual([]);
    mocks.activeTextEditor = editorFor(documentFor());
    expect(await actionsFor(provider, supported, "refactor.rewrite")).toEqual([]);
  });
});
