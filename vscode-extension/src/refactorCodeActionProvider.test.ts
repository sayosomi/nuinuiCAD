import { readFileSync } from "node:fs";
import * as ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as nuiLanguage from "@nuinuicad/nui-language";
import * as languageAnalysis from "./languageAnalysisSession";

const mocks = vi.hoisted(() => ({
  language: "en",
  activeTextEditor: null as TestEditor | null,
  writable: true,
  canvasActive: false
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
    CodeActionTriggerKind: { Invoke: 1, Automatic: 2 },
    CodeActionKind: {
      Refactor: "refactor",
      RefactorExtract: "refactor.extract",
      RefactorInline: "refactor.inline",
      RefactorMove: "refactor.move",
      RefactorRewrite: "refactor.rewrite",
      QuickFix: "quickfix"
    },
    CodeAction
  };
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}, { virtual: true });

vi.mock("./extractModuleCommandFeature", () => ({
  VSCODE_EXTRACT_MODULE_COMMAND_ID: "nuinuiCAD.extractModule"
}));

vi.mock("./inlineModuleCommandFeature", () => ({
  VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID: "nuinuiCAD.inlineModuleInstance"
}));

import * as vscode from "vscode";
import {
  createNuiRefactorCodeActionProvider,
  nuiRefactorCodeActionKinds,
  nuiRefactorCodeActionSelector
} from "./refactorCodeActionProvider";

type TestDocument = {
  version: number;
  languageId: string;
  fileName: string;
  uri: { scheme: string; toString: () => string };
  getText: () => string;
  offsetAt: (position: { line: number; character: number }) => number;
};

type TestEditor = {
  document: TestDocument;
  selection: { active: { line: number; character: number } };
  selections: readonly unknown[];
};

const documentFor = (
  fileName = "/tmp/refactor.nui",
  scheme = "file",
  languageId = "nui"
): TestDocument => ({
  version: 1,
  languageId,
  fileName,
  uri: { scheme, toString: () => `${scheme}://${fileName}` },
  getText: () => "nui 1\n",
  offsetAt: () => 0
});

const editorFor = (document: TestDocument): TestEditor => ({
  document,
  selections: [{}],
  selection: { active: { line: 1, character: 0 } }
});

const providerFor = (language = "en") => {
  mocks.language = language;
  return createNuiRefactorCodeActionProvider({
    activeModuleSourceEditor: () => mocks.canvasActive ? undefined : mocks.activeTextEditor as unknown as vscode.TextEditor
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
) as unknown as readonly vscode.CodeAction[];

afterEach(() => {
  mocks.language = "en";
  mocks.activeTextEditor = null;
  mocks.writable = true;
  mocks.canvasActive = false;
});

describe("VS Code Refactor Code Action provider", () => {
  it("uses the file-backed selector and the four concrete provided child kinds", () => {
    expect(nuiRefactorCodeActionSelector).toEqual({ language: "nui", scheme: "file" });
    expect(nuiRefactorCodeActionKinds).toEqual([
      "refactor.extract",
      "refactor.inline",
      "refactor.move",
      "refactor.rewrite"
    ]);
  });

  it("constructs every Source CodeAction only in the shared actionFor factory", () => {
    const path = "vscode-extension/src/refactorCodeActionProvider.ts";
    const source = readFileSync(path, "utf8");
    const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
    const owners: (string | undefined)[] = [];
    const visit = (node: ts.Node, owner?: string) => {
      const current = ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
        ? node.name.text
        : owner;
      if (ts.isNewExpression(node)) {
        const target = node.expression;
        if ((ts.isPropertyAccessExpression(target) && target.name.text === "CodeAction") ||
            (ts.isElementAccessExpression(target) && ts.isStringLiteral(target.argumentExpression) &&
             target.argumentExpression.text === "CodeAction") ||
            (ts.isIdentifier(target) && target.text === "CodeAction")) {
          owners.push(current);
        }
      }
      ts.forEachChild(node, (child) => visit(child, current));
    };
    visit(tree);
    expect(owners).toEqual(["actionFor"]);
  });

  it.each(["en", "ja"] as const)("projects all ten Refactor actions consistently in %s", async (locale) => {
    const document = documentFor();
    mocks.activeTextEditor = editorFor(document);
    const conversion = { uri: document.uri.toString(), version: 1, caret: 0 };
    const shorten = { uri: document.uri.toString(), version: 1, caret: 11 };
    const expand = { uri: document.uri.toString(), version: 1, caret: 22 };
    const spelling = vi.fn(() => [{ direction: "shorten" as const, ticket: shorten }, { direction: "expand" as const, ticket: expand }]);
    const provider = createNuiRefactorCodeActionProvider({
      activeModuleSourceEditor: () => mocks.activeTextEditor as unknown as vscode.TextEditor,
      displayLanguageFor: () => locale,
      referenceSpellingFor: spelling
    });
    const expected = [
      ["Extract Module", "Moduleを抽出", "refactor.extract", "nuinuiCAD.extractModule"],
      ["Inline Module Instance", "Module instanceをインライン化", "refactor.inline", "nuinuiCAD.inlineModuleInstance"],
      ["Move to Another Group…", "別グループへ移動…", "refactor.move", "nuinuiCAD.moveElementToGroup"],
      ["Replace Geometry References", "ジオメトリ参照を置換", "refactor.rewrite", "nuinuiCAD.replaceGeometryReferences"],
      ["XY Offset…", "XYオフセット…", "refactor.rewrite", "nuinuiCAD.convertPointToXYOffset"],
      ["Angle-Distance Offset…", "角度と距離のオフセット…", "refactor.rewrite", "nuinuiCAD.convertPointToAngleDistanceOffset"],
      ["Convert Point to Coordinate", "座標点に変換", "refactor.rewrite", "nuinuiCAD.convertPointToCoordinate", conversion],
      ["Convert Geometry to Const", "constに変換", "refactor.rewrite", "nuinuiCAD.convertGeometryToConst", conversion],
      ["Convert Const to Drawable Geometry", "描画ジオメトリに変換", "refactor.rewrite", "nuinuiCAD.convertConstToDrawableGeometry", conversion],
      ["Shorten Reference", "参照を短縮形に変換", "refactor.rewrite", "nuinuiCAD.shortenReference", shorten],
      ["Expand Reference", "参照を正規参照に変換", "refactor.rewrite", "nuinuiCAD.expandReference", expand]
    ] as const;

    for (const trigger of [vscode.CodeActionTriggerKind.Automatic, vscode.CodeActionTriggerKind.Invoke]) {
      for (const only of [undefined, "refactor", "refactor.extract", "refactor.inline", "refactor.move", "refactor.rewrite", "quickfix"]) {
        const explicit = trigger === vscode.CodeActionTriggerKind.Invoke;
        const includeSpelling = explicit && (only === "refactor" || only === "refactor.rewrite");
        const rows = expected.filter((_, index) => index < 6 || (index < 9 ? explicit : includeSpelling))
          .filter(([, , kind]) => !only || kind === only || kind.startsWith(`${only}.`));
        const callsBefore = spelling.mock.calls.length;
        const actions = await actionsFor(provider, document, only, trigger);
        expect(spelling.mock.calls.length - callsBefore).toBe(includeSpelling ? 1 : 0);
        for (const action of actions) {
          expect(action.title.match(/nuinuiCAD: /g) ?? []).toHaveLength(1);
          expect(action.title.startsWith("nuinuiCAD: ")).toBe(true);
          expect(action.command?.title).toBe(action.title);
          expect(action.edit).toBeUndefined();
        }
        expect(actions.map(({ title, kind, command }) => [title, kind, command])).toEqual(
          rows.map(([en, ja, kind, command, ticket]) => {
            const title = `nuinuiCAD: ${locale === "ja" ? ja : en}`;
            return [title, kind, { title, command, ...(ticket ? { arguments: [ticket] } : {}) }];
          })
        );
      }
    }
  });

  it("lists all Rewrite commands without reading or analyzing Source for automatic and explicit requests", async () => {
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

    const snapshot = vi.spyOn(languageAnalysis, "currentCompiledSemanticSnapshotFor");
    const query = vi.spyOn(nuiLanguage, "queryDslGeometryReferenceRetargetTarget");
    const plan = vi.spyOn(nuiLanguage, "planDslGeometryReferenceRetargetEditsResult");
    const provider = createNuiRefactorCodeActionProvider({
      activeModuleSourceEditor: () => editor as unknown as vscode.TextEditor
    });
    try {
      for (const active of [{ line: 3, character: 27 }, { line: 1, character: 6 }]) {
        Object.assign(editor.selection, { active });
        for (const triggerKind of [1, 2] as vscode.CodeActionTriggerKind[]) {
          for (const only of ["refactor.rewrite", "quickfix"]) {
            const actions = await actionsFor(provider, document, only, triggerKind);
            expect.soft(actions.map(action => action.command?.command))
              .toEqual(only === "quickfix" ? [] : [
                "nuinuiCAD.replaceGeometryReferences",
                "nuinuiCAD.convertPointToXYOffset",
                "nuinuiCAD.convertPointToAngleDistanceOffset",
                ...(triggerKind === vscode.CodeActionTriggerKind.Invoke
                  ? ["nuinuiCAD.convertPointToCoordinate", "nuinuiCAD.convertGeometryToConst", "nuinuiCAD.convertConstToDrawableGeometry"] : [])
              ]);
          }
        }
      }
      expect.soft([read, snapshot, query, plan].map(spy => spy.mock.calls.length))
        .toEqual([0, 0, 0, 0]);
    } finally {
      snapshot.mockRestore();
      query.mockRestore();
      plan.mockRestore();
    }
  });

  it("respects Refactor, Extract, Inline, Rewrite, and unrelated context.only requests", async () => {
    const document = documentFor();
    mocks.activeTextEditor = editorFor(document);

    const provider = providerFor();

    expect((await actionsFor(provider, document, "refactor")).map((action) => action.kind)).toEqual([
      "refactor.extract",
      "refactor.inline",
      "refactor.move",
      "refactor.rewrite",
      "refactor.rewrite",
      "refactor.rewrite",
      "refactor.rewrite",
      "refactor.rewrite",
      "refactor.rewrite"
    ]);
    expect((await actionsFor(provider, document, "refactor.extract")).map((action) => action.command?.command))
      .toEqual(["nuinuiCAD.extractModule"]);
    expect((await actionsFor(provider, document, "refactor.inline")).map((action) => action.command?.command))
      .toEqual(["nuinuiCAD.inlineModuleInstance"]);
    expect((await actionsFor(provider, document, "refactor.move")).map((action) => action.command?.command))
      .toEqual(["nuinuiCAD.moveElementToGroup"]);
    expect((await actionsFor(provider, document, "refactor.rewrite")).map((action) => action.command?.command))
      .toEqual([
        "nuinuiCAD.replaceGeometryReferences",
        "nuinuiCAD.convertPointToXYOffset",
        "nuinuiCAD.convertPointToAngleDistanceOffset",
        "nuinuiCAD.convertPointToCoordinate",
        "nuinuiCAD.convertGeometryToConst",
        "nuinuiCAD.convertConstToDrawableGeometry"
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
    expect(await actionsFor(provider, supported)).toEqual([]);
    mocks.activeTextEditor = editorFor(supported);
    mocks.canvasActive = true;
    expect(await actionsFor(provider, supported, "refactor.extract")).toEqual([]);
    expect(await actionsFor(provider, supported, "refactor.inline")).toEqual([]);
  });
});


it("#1838 requests spelling availability only on an explicit Refactor or Rewrite invocation", async () => {
  const document = documentFor();
  mocks.activeTextEditor = editorFor(document);
  const ticket = { uri: document.uri.toString(), version: 2, caret: 20 };
  const spelling = vi.fn(() => [{ direction: "expand" as const, ticket }]);
  const provider = createNuiRefactorCodeActionProvider({
    activeModuleSourceEditor: () => mocks.activeTextEditor as unknown as vscode.TextEditor,
    referenceSpellingFor: spelling
  });
  const lists = [
    await actionsFor(provider, document, "refactor", vscode.CodeActionTriggerKind.Automatic),
    await actionsFor(provider, document, "refactor.rewrite", vscode.CodeActionTriggerKind.Automatic),
    await actionsFor(provider, document),
    await actionsFor(provider, document, "quickfix"),
    await actionsFor(provider, document, "source"),
    await actionsFor(provider, document, "refactor.extract")
  ];
  expect(spelling).not.toHaveBeenCalled();
  for (const actions of lists) {
    expect(actions.some(action => /nuinuiCAD\.(shorten|expand)Reference/.test(action.command?.command ?? ""))).toBe(false);
  }
  const native = await actionsFor(provider, document, "refactor");
  expect(spelling).toHaveBeenCalledExactlyOnceWith(mocks.activeTextEditor);
  expect(native.at(-1)?.command).toEqual({ title: "nuinuiCAD: Expand Reference", command: "nuinuiCAD.expandReference", arguments: [ticket] });
  expect(native.some(action => action.command?.command === "nuinuiCAD.shortenReference")).toBe(false);
  await actionsFor(provider, document, "refactor.rewrite");
  expect(spelling).toHaveBeenCalledTimes(2);
});
