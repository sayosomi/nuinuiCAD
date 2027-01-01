import { readFileSync } from "node:fs";
import * as ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as nuiLanguage from "@nuinuicad/nui-language";
import * as languageAnalysis from "./languageAnalysisSession";

const mocks = vi.hoisted(() => ({
  language: "en",
  activeTextEditor: null as TestEditor | null,
  writable: true,
  canvasActive: false,
  tsProvider: undefined as vscode.CodeActionProvider | undefined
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
    languages: {
      registerCodeActionsProvider: (_selector: unknown, provider: vscode.CodeActionProvider) => {
        mocks.tsProvider = provider;
        return { dispose: () => { mocks.tsProvider = undefined; } };
      }
    },
    commands: { registerCommand: () => ({ dispose: () => undefined }) },
    Disposable: { from: (...items: vscode.Disposable[]) => ({ dispose: () => items.forEach(item => item.dispose()) }) },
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

import * as vscode from "vscode";
import {
  createNuiRefactorCodeActionProvider
} from "./refactorCodeActionProvider";

type TestDocument = {
  version: number;
  languageId: string;
  fileName: string;
  uri: { scheme: string; fsPath: string; toString: () => string };
  getText: () => string;
  offsetAt: (position: { line: number; character: number }) => number;
};

type TestPosition = { line: number; character: number };
type TestSelection = { anchor: TestPosition; active: TestPosition; start: TestPosition; end: TestPosition };
const selectionAt = (line: number, character: number): TestSelection => {
  const position = { line, character };
  return { anchor: position, active: position, start: position, end: position };
};

type TestEditor = {
  document: TestDocument;
  selection: TestSelection;
  selections: readonly TestSelection[];
};

const documentFor = (
  fileName = "/tmp/refactor.nui",
  scheme = "file",
  languageId = "nui"
): TestDocument => ({
  version: 1,
  languageId,
  fileName,
  uri: { scheme, fsPath: fileName, toString: () => `${scheme}://${fileName}` },
  getText: () => "nui 1\n",
  offsetAt: () => 0
});

const editorFor = (document: TestDocument): TestEditor => {
  const selection = selectionAt(1, 0);
  return { document, selection, selections: [selection] };
};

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
  mocks.tsProvider = undefined;
});

describe("VS Code Refactor Code Action provider", () => {
  it.each([
    ["en", ["nuinuiCAD: XY Offset…", "nuinuiCAD: Angle-Distance Offset…"]],
    ["ja", ["nuinuiCAD: XYオフセットに変換…", "nuinuiCAD: 角度と距離のオフセットに変換…"]]
  ] as const)("uses the canonical conversion titles in actual TS Source Refactor actions (%s)", async (language, titles) => {
    const { registerTypeScriptPointConversionRefactor } = await import("./typeScriptPointConversionRefactor");
    mocks.language = language;
    const document = documentFor("/tmp/refactor.ts", "file", "typescript");
    const editor = editorFor(document);
    mocks.activeTextEditor = editor;
    const convert = vi.fn(() => true);
    const registration = registerTypeScriptPointConversionRefactor(
      () => ({ operation: "point", fingerprint: "test-current", generation: 1, session: "test" }),
      convert
    );
    try {
      const actions = await mocks.tsProvider!.provideCodeActions(
        document as unknown as vscode.TextDocument,
        editor.selection as unknown as vscode.Range,
        { only: "refactor.rewrite" as unknown as vscode.CodeActionKind } as vscode.CodeActionContext,
        { isCancellationRequested: false } as vscode.CancellationToken
      ) as vscode.CodeAction[];
      expect(actions.map(action => action.title)).toEqual(titles);
      expect(convert).not.toHaveBeenCalled();
    } finally {
      registration.dispose();
    }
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

  it.each(["en", "ja"] as const)("preserves Refactor localization, creation tickets and kind filters in %s", async (locale) => {
    const rawSource = [
      "nui 1", "point Alpha = coordinate(x: 0, y: 0)", "point Use = offset(from: Alpha, dx: 1, dy: 0)",
      "module Stamp() {", "  point Anchor = coordinate(x: 2, y: 3)", "}", "instance Copy = Stamp()"
    ].join("\n");
    const document = documentFor();
    document.getText = () => rawSource;
    document.offsetAt = ({ line, character }) => rawSource.split("\n").slice(0, line).reduce((sum, text) => sum + text.length + 1, 0) + character;
    const editor = editorFor(document);
    mocks.activeTextEditor = editor;
    const compiled = nuiLanguage.compileDslDocument(rawSource);
    const source = { normalizedSource: rawSource, sourceRevision: compiled.spans.sourceMap.sourceRevision };
    let conversion = { uri: document.uri.toString(), version: 1, caret: 0,anchor:0 };
    const stamp = {owner: "local" as const, host: 1, publication: 1, rootGeneration: 1};
    const proof = {compiled, sourceRevision: source.sourceRevision, stamp, isCurrent: () => true};
    const shorten = { uri: document.uri.toString(), version: 1, caret: 11, anchor: 11, sourceRevision: source.sourceRevision, editorStamp: 1, stamp };
    const expand = { uri: document.uri.toString(), version: 1, caret: 22, anchor: 22, sourceRevision: source.sourceRevision, editorStamp: 1, stamp };
    const spelling = vi.fn(() => [{ direction: "shorten" as const, ticket: shorten }, { direction: "expand" as const, ticket: expand }]);
    const provider = createNuiRefactorCodeActionProvider({
      activeModuleSourceEditor: () => mocks.activeTextEditor as unknown as vscode.TextEditor,
      displayLanguageFor: () => locale,
      currentSourceFor: () => ({ rawSource, source, compiled, conversionCompiled: compiled, spellingAuthority: proof }),
      referenceSpellingFor: spelling
    });
    const expected = [
      ["Extract Module", "Moduleを抽出", "refactor.extract", "nuinuiCAD.extractModule"],
      ["Inline Module Instance", "Module instanceをインライン化", "refactor.inline", "nuinuiCAD.inlineModuleInstance"],
      ["Move to Another Namespace…", "別の名前空間へ移動…", "refactor.move", "nuinuiCAD.moveElementToGroup"],
      ["Replace Geometry References", "ジオメトリ参照を置換", "refactor.rewrite", "nuinuiCAD.replaceGeometryReferences"],
      ["XY Offset…", "XYオフセットに変換…", "refactor.rewrite", "nuinuiCAD.convertPointToXYOffset"],
      ["Angle-Distance Offset…", "角度と距離のオフセットに変換…", "refactor.rewrite", "nuinuiCAD.convertPointToAngleDistanceOffset"],
      ["Convert Point to Coordinate", "座標点に変換", "refactor.rewrite", "nuinuiCAD.convertPointToCoordinate"],
      ["Convert Geometry to Const", "constに変換", "refactor.rewrite", "nuinuiCAD.convertGeometryToConst"],
      ["Convert Const to Drawable Geometry", "描画ジオメトリに変換", "refactor.rewrite", "nuinuiCAD.convertConstToDrawableGeometry"],
      ["Shorten Reference", "参照を短縮形に変換", "refactor.rewrite", "nuinuiCAD.shortenReference", shorten],
      ["Expand Reference", "参照を正規参照に変換", "refactor.rewrite", "nuinuiCAD.expandReference", expand]
    ] as const;

    for (const { line, character, eligible } of [
      { line: 1, character: 8, eligible: [0, 4, 5, 7] }, // ordinary coordinate point
      { line: 2, character: rawSource.split("\n")[2]!.indexOf("Alpha") + 1, eligible: [0, 3, 5, 6, 7] }, // authored reference within the XY offset
      { line: 6, character: 11, eligible: [0, 1] } // authored Module instance
    ]) {
      editor.selection = selectionAt(line, character);
      editor.selections = [editor.selection];
      conversion = { uri: document.uri.toString(), version: 1, caret: document.offsetAt(editor.selection.active),anchor:document.offsetAt(editor.selection.anchor) };
      for (const trigger of [vscode.CodeActionTriggerKind.Automatic, vscode.CodeActionTriggerKind.Invoke]) {
        for (const only of [undefined, "refactor", "refactor.extract", "refactor.inline", "refactor.move", "refactor.rewrite", "quickfix"]) {
          const explicit = trigger === vscode.CodeActionTriggerKind.Invoke;
          const includeSpelling = explicit && (!only || only === "refactor" || only === "refactor.rewrite");
          const rows = expected.map((v, index) => ({ v, index }))
            .filter(({ index }) => index === 2 ? true : index < 9 ? explicit && eligible.includes(index) : includeSpelling)
            .filter(({ v: [, , kind] }) => !only || kind === only || kind.startsWith(`${only}.`));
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
            rows.map(({ v: [en, ja, kind, command, fixedTicket], index }) => {
              const title = `nuinuiCAD: ${locale === "ja" ? ja : en}`;
              const ticket = index === 5 && line === 2
                ? { ...conversion, kind: "nuinuiCAD.xyOffsetToPolar", anchor: conversion.caret }
                : index >= 6 && index < 9 ? conversion : fixedTicket;
              return [title, kind, { title, command, ...(ticket ? { arguments: [ticket] } : {}) }];
            })
          );
        }
      }
    }
  });

  it.each([
    ["root", [
      "point Base = coordinate(x: 10, y: 20)",
      "point Target = coordinate(x: Base#x + 3, y: Base#y + 4)"
    ], 2, 8],
    ["Module", [
      "module M(Base: point) {",
      "  point Target = coordinate(x: Base#x + 3, y: Base#y + 4)",
      "  export { Target: Target }",
      "}", "instance One = M(Base: (10, 20))"
    ], 2, 17]
  ] as const)("offers XY and angle-distance for a finite relative %s coordinate on explicit native Refactor",
  async (_scope, rows, line, column) => {
    const lines = ["nui 1", ...rows];
    const rawSource = lines.join("\n");
    const compiled = nuiLanguage.compileDslDocument(rawSource, { stagedRootScalarReferenceRoles: true });
    const source = { normalizedSource: rawSource, sourceRevision: compiled.spans.sourceMap.sourceRevision };
    const document = documentFor();
    document.getText = () => rawSource;
    document.offsetAt = ({ line, character }) =>
      lines.slice(0, line).reduce((offset, row) => offset + row.length + 1, 0) + character;
    const editor = editorFor(document);
    editor.selection = selectionAt(line, column);
    editor.selections = [editor.selection];
    mocks.activeTextEditor = editor;
    const exact = vi.fn(() => ({ rawSource, source, compiled }));
    const provider = createNuiRefactorCodeActionProvider({
      activeModuleSourceEditor: () => editor as unknown as vscode.TextEditor, currentSourceFor: exact
    });
    const automatic = await actionsFor(provider, document, "refactor.rewrite", vscode.CodeActionTriggerKind.Automatic);
    expect(automatic).toEqual([]);
    expect(exact).not.toHaveBeenCalled();
    const explicit = await actionsFor(provider, document, "refactor.rewrite", vscode.CodeActionTriggerKind.Invoke);
    const commands = explicit.map(action => action.command?.command);
    expect(commands).toContain("nuinuiCAD.convertPointToXYOffset");
    expect(commands).toContain("nuinuiCAD.convertPointToAngleDistanceOffset");
    expect(exact).toHaveBeenCalledTimes(1);
  });

  it("projects the selected element of a CRLF multiline array without probing its neighbor", async () => {
    const lines = [
      "nui 1",
      "point P = coordinate(x: 0, y: 0)",
      "point Q = coordinate(x: 20, y: 0)",
      "line Alpha = segment(start: P, end: Q)",
      "line Beta = segment(start: Q, end: P)",
      "line Use = offset(sources: [",
      "  Alpha,",
      "  Beta",
      "], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ];
    const rawSource = lines.join("\r\n");
    const normalizedSource = lines.join("\n");
    const document = documentFor();
    document.getText = () => rawSource;
    document.offsetAt = ({ line, character }) =>
      lines.slice(0, line).reduce((sum, text) => sum + text.length + 2, 0) + character;
    const editor = editorFor(document);
    mocks.activeTextEditor = editor;
    const compiled = nuiLanguage.compileDslDocument(normalizedSource);
    const source = { normalizedSource, sourceRevision: compiled.spans.sourceMap.sourceRevision };
    const provider = createNuiRefactorCodeActionProvider({
      activeModuleSourceEditor: () => editor as unknown as vscode.TextEditor,
      currentSourceFor: () => ({ rawSource, source, compiled })
    });

    const betaStart = normalizedSource.indexOf("\n  Beta") + "\n  ".length;
    const probes = vi.fn();
    nuiLanguage.setDslReferencePickProbeObserverForTest(probes);
    try {
      editor.selection = selectionAt(7, 6); // Exact terminal of Beta.
      editor.selections = [editor.selection];
      const inArray = await actionsFor(provider, document, "refactor.rewrite");
      expect(inArray.map(action => action.command?.command)).toContain("nuinuiCAD.replaceGeometryReferences");
      expect(probes.mock.calls).toEqual([["targetCandidateAt", betaStart + 1]]);
      probes.mockClear();
      editor.selection = selectionAt(7, 1); // Indentation, outside either reference.
      editor.selections = [editor.selection];
      const outside = await actionsFor(provider, document, "refactor.rewrite");
      expect(outside.map(action => action.command?.command)).not.toContain("nuinuiCAD.replaceGeometryReferences");
      expect(probes).not.toHaveBeenCalled();
    } finally {
      nuiLanguage.setDslReferencePickProbeObserverForTest();
    }
  });

  it("keeps automatic cold and does not fall back to work when the exact Invoke snapshot is unavailable", async () => {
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
    const capture = vi.fn(() => null);
    const provider = createNuiRefactorCodeActionProvider({
      activeModuleSourceEditor: () => editor as unknown as vscode.TextEditor,
      currentSourceFor: capture
    });
    try {
      for (const active of [{ line: 3, character: 27 }, { line: 1, character: 6 }]) {
        editor.selection = selectionAt(active.line, active.character);
        editor.selections = [editor.selection];
        for (const trigger of [1, 2, 99] as vscode.CodeActionTriggerKind[]) {
          for (const only of ["refactor.rewrite", "quickfix"]) {
            const previous = capture.mock.calls.length;
            const actions = await actionsFor(provider, document, only, trigger);
            const shouldCapture = only === "refactor.rewrite" && trigger === vscode.CodeActionTriggerKind.Invoke;
            expect(capture.mock.calls.length - previous).toBe(shouldCapture ? 1 : 0);
            expect(actions).toEqual([]);
          }
        }
      }
      expect([read, snapshot, query, plan].map(spy => spy.mock.calls.length)).toEqual([0, 0, 0, 0]);
    } finally {
      snapshot.mockRestore();
      query.mockRestore();
      plan.mockRestore();
    }
  });

  it.each(["version", "selection", "editor"] as const)("discards a snapshot if the %s changes during capture", async (drift) => {
    const rawSource = "nui 1\npoint Alpha = coordinate(x: 0, y: 0)";
    const compiled = nuiLanguage.compileDslDocument(rawSource);
    const source = { normalizedSource: rawSource, sourceRevision: compiled.spans.sourceMap.sourceRevision };
    const document = documentFor();
    document.getText = () => rawSource;
    document.offsetAt = ({ line, character }) => (line === 0 ? 0 : "nui 1\n".length) + character;
    const editor = editorFor(document);
    editor.selection = selectionAt(1, 8);
    editor.selections = [editor.selection];
    mocks.activeTextEditor = editor;
    const capture = vi.fn(() => {
      if (drift === "version") document.version++;
      if (drift === "selection") {
        editor.selection = selectionAt(0, 0);
        editor.selections = [editor.selection];
      }
      if (drift === "editor") mocks.activeTextEditor = editorFor(documentFor());
      return { rawSource, source, compiled, conversionCompiled: compiled };
    });
    const provider = createNuiRefactorCodeActionProvider({
      activeModuleSourceEditor: () => mocks.activeTextEditor as unknown as vscode.TextEditor,
      currentSourceFor: capture
    });
    expect(await actionsFor(provider, document, "refactor.rewrite")).toEqual([]);
    expect(capture).toHaveBeenCalledTimes(1);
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


it("#1838 requests spelling availability only on explicit applicable Refactor invocations", async () => {
  const document = documentFor();
  mocks.activeTextEditor = editorFor(document);
  const rawSource = "nui 1\n";
  const compiled = nuiLanguage.compileDslDocument(rawSource);
  const source = {normalizedSource: rawSource, sourceRevision: compiled.spans.sourceMap.sourceRevision};
  const stamp = {owner: "local" as const, host: 1, publication: 1, rootGeneration: 2};
  const proof = {compiled, sourceRevision: source.sourceRevision, stamp, isCurrent: () => true};
  const ticket = { uri: document.uri.toString(), version: 2, caret: 20, anchor: 20, sourceRevision: source.sourceRevision, editorStamp: 1, stamp };
  const spelling = vi.fn(() => [{ direction: "expand" as const, ticket }]);
  const provider = createNuiRefactorCodeActionProvider({
    activeModuleSourceEditor: () => mocks.activeTextEditor as unknown as vscode.TextEditor,
    currentSourceFor: () => ({rawSource, source, compiled: null, spellingAuthority: proof}),
    referenceSpellingFor: spelling
  });
  const lists = [
    await actionsFor(provider, document, "refactor", vscode.CodeActionTriggerKind.Automatic),
    await actionsFor(provider, document, "refactor.rewrite", vscode.CodeActionTriggerKind.Automatic),
    await actionsFor(provider, document, "quickfix"),
    await actionsFor(provider, document, "source"),
    await actionsFor(provider, document, "refactor.extract")
  ];
  expect(spelling).not.toHaveBeenCalled();
  for (const actions of lists) {
    expect(actions.some(action => /nuinuiCAD\.(shorten|expand)Reference/.test(action.command?.command ?? ""))).toBe(false);
  }
  const native = await actionsFor(provider, document, "refactor");
  expect(spelling).toHaveBeenCalledExactlyOnceWith(mocks.activeTextEditor, rawSource, proof);
  expect(native.at(-1)?.command).toEqual({ title: "nuinuiCAD: Expand Reference", command: "nuinuiCAD.expandReference", arguments: [ticket] });
  expect(native.some(action => action.command?.command === "nuinuiCAD.shortenReference")).toBe(false);
  await actionsFor(provider, document, "refactor.rewrite");
  await actionsFor(provider, document);
  expect(spelling).toHaveBeenCalledTimes(3);
});
