import * as vscode from "vscode";
import { queryDslReferenceSpellingEdits, type CompiledDslDocument, type DslReferenceSpellingDirection } from "@nuinuicad/nui-language";
import { currentCompiledSemanticSnapshotFor, type NuiLanguageAnalysisSession } from "./languageAnalysisSession";
import { normalizedOffsetFromRaw, normalizedSourceFor, vscodeRangeForNormalized } from "./sourceOffsetAdapter";

export const referenceSpellingCommandId = {
  shorten: "nuinuiCAD.shortenReference",
  expand: "nuinuiCAD.expandReference"
} as const;

export const referenceSpellingTitle = (direction: DslReferenceSpellingDirection, language: string) =>
  "nuinuiCAD: " + (language.toLowerCase().startsWith("ja")
    ? direction === "shorten" ? "参照を短縮形に変換" : "参照を正規参照に変換"
    : direction === "shorten" ? "Shorten Reference" : "Expand Reference");

type ReferenceSpellingTicket = { uri: string; version: number; caret: number };
export type ReferenceSpellingExecutionAuthority = {
  compiled: CompiledDslDocument;
  sourceRevision: number;
  isCurrent: () => boolean;
  verifySavedGraph?: () => Promise<(() => boolean) | null>;
};
const isWritableSource = (editor: vscode.TextEditor | undefined): editor is vscode.TextEditor =>
  !!editor && !editor.document.isClosed && editor.document.languageId === "nui" &&
  editor.document.uri.scheme === "file" && editor.document.fileName.endsWith(".nui") &&
  vscode.workspace.fs?.isWritableFileSystem(editor.document.uri.scheme) !== false;

export const registerVscodeReferenceSpellingFeature = ({
  activeSourceEditor,
  peekAnalysis,
  readExecutionAuthority,
  displayLanguageFor = () => vscode.env?.language ?? "en"
}: {
  activeSourceEditor: () => vscode.TextEditor | undefined;
  peekAnalysis: (document: vscode.TextDocument) => NuiLanguageAnalysisSession | undefined;
  readExecutionAuthority: (document: vscode.TextDocument, raw: string) => ReferenceSpellingExecutionAuthority | null;
  displayLanguageFor?: () => string;
}) => {
  const directions = ["shorten", "expand"] as const;
  const query = (editor: vscode.TextEditor | undefined) => {
    if (!isWritableSource(editor) || activeSourceEditor() !== editor || editor.selections.length !== 1) return undefined;
    const document = editor.document;
    const version = document.version;
    const uri = document.uri.toString();
    const caret = document.offsetAt(editor.selection.active);
    const raw = document.getText();
    const session = peekAnalysis(document);
    if (!session || session.getSource() !== raw) return undefined;
    const source = { normalizedSource: normalizedSourceFor(raw), sourceRevision: session.getSourceRevision() };
    const semantic = currentCompiledSemanticSnapshotFor(session, source);
    if (!semantic) return undefined;
    return {
      raw, source, session,
      edits: queryDslReferenceSpellingEdits(source, semantic.compiled, normalizedOffsetFromRaw(raw, caret)),
      ticket: { uri, version, caret }
    };
  };

  const notify = (reason: "stale" | "no-alternative") => {
    const ja = displayLanguageFor().toLowerCase().startsWith("ja");
    void vscode.window.showInformationMessage(reason === "stale"
      ? ja ? "現在のSourceで参照を確認できません。カーソル位置と解析結果を確認してください。"
        : "Cannot verify the reference in the current Source. Check the caret and try again after analysis."
      : ja ? "参照先を変えずに指定の表記へ変換できません（変換済み、または未対応）。"
        : "No equivalent reference spelling is available in that direction (already converted or unsupported).");
  };

  const execute = async (direction: DslReferenceSpellingDirection, ticket?: ReferenceSpellingTicket) => {
    const editor = activeSourceEditor();
    if (!isWritableSource(editor)) return;
    if (editor.selections.length !== 1) {
      notify("stale");
      return;
    }
    const document = editor.document;
    const version = document.version;
    const uri = document.uri.toString();
    const caret = document.offsetAt(editor.selection.active);
    const anchor = document.offsetAt(editor.selection.anchor);
    const raw = document.getText();
    const editorIsCurrent = () =>
      activeSourceEditor() === editor && editor.document === document && isWritableSource(editor) &&
      editor.selections.length === 1 && document.version === version && document.uri.toString() === uri &&
      document.offsetAt(editor.selection.active) === caret &&
      document.offsetAt(editor.selection.anchor) === anchor && document.getText() === raw;
    if (ticket && (ticket.uri !== uri || ticket.version !== version || ticket.caret !== caret)) {
      notify("stale");
      return;
    }

    const authority = readExecutionAuthority(document, raw);
    if (!authority || (ticket && authority.verifySavedGraph)) {
      notify("stale");
      return;
    }
    let savedGraphIsCurrent: (() => boolean) | null | undefined;
    if (authority.verifySavedGraph) {
      if (!editorIsCurrent() || !authority.isCurrent()) {
        notify("stale");
        return;
      }
      try {
        savedGraphIsCurrent = await authority.verifySavedGraph();
      } catch {
        notify("stale");
        return;
      }
      if (!savedGraphIsCurrent || !editorIsCurrent() || !authority.isCurrent() || !savedGraphIsCurrent()) {
        notify("stale");
        return;
      }
    }
    const source = { normalizedSource: normalizedSourceFor(raw), sourceRevision: authority.sourceRevision };
    const edit = queryDslReferenceSpellingEdits(source, authority.compiled, normalizedOffsetFromRaw(raw, caret))[direction];
    if (!edit) {
      notify("no-alternative");
      return;
    }
    const range = vscodeRangeForNormalized(document, raw, edit);
    if (!editorIsCurrent() || !authority.isCurrent() || savedGraphIsCurrent?.() === false ||
        document.getText(range) !== edit.expectedText) {
      notify("stale");
      return;
    }
    if (!await editor.edit(builder => builder.replace(range, edit.newText), { undoStopBefore: true, undoStopAfter: true })) {
      notify("stale");
    }
  };

  const subscriptions = directions.map(direction =>
    vscode.commands.registerCommand(referenceSpellingCommandId[direction], (ticket?: ReferenceSpellingTicket) => execute(direction, ticket)));
  return {
    availableFor: (editor: vscode.TextEditor) => {
      const state = query(editor);
      return state ? directions.flatMap(direction => state.edits[direction] ? [{ direction, ticket: state.ticket }] : []) : [];
    },
    dispose: () => subscriptions.forEach(subscription => subscription.dispose())
  };
};
