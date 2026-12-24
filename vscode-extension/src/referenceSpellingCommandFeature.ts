import * as vscode from "vscode";
import { queryDslReferenceSpellingEdits, type CompiledDslDocument, type DslReferenceSpellingDirection } from "@nuinuicad/nui-language";
import { normalizedOffsetFromRaw, normalizedSourceFor, vscodeRangeForNormalized } from "./sourceOffsetAdapter";

export const referenceSpellingCommandId = {
  shorten: "nuinuiCAD.shortenReference",
  expand: "nuinuiCAD.expandReference"
} as const;

export const referenceSpellingTitle = (direction: DslReferenceSpellingDirection, language: string) =>
  "nuinuiCAD: " + (language.toLowerCase().startsWith("ja")
    ? direction === "shorten" ? "参照を短縮形に変換" : "参照を正規参照に変換"
    : direction === "shorten" ? "Shorten Reference" : "Expand Reference");

type ReferenceSpellingStamp = {
  owner: "local" | "multi-document"; host: number; publication: number; rootGeneration: number;
  graphRevision?: number; rootId?: string;
};
type ReferenceSpellingTicket = {
  uri: string; version: number; caret: number; anchor: number;
  sourceRevision: number; editorStamp: number; stamp: ReferenceSpellingStamp;
};
const sameStamp = (a: ReferenceSpellingStamp | undefined, b: ReferenceSpellingStamp) =>
  !!a && a.owner === b.owner && a.host === b.host && a.publication === b.publication && a.rootGeneration === b.rootGeneration &&
  a.graphRevision === b.graphRevision && a.rootId === b.rootId;
export type ReferenceSpellingExecutionAuthority = {
  compiled: CompiledDslDocument;
  sourceRevision: number;
  stamp: ReferenceSpellingStamp;
  isCurrent: () => boolean;
  verifySavedGraph?: () => Promise<(() => boolean) | null>;
};
const isWritableSource = (editor: vscode.TextEditor | undefined): editor is vscode.TextEditor =>
  !!editor && !editor.document.isClosed && editor.document.languageId === "nui" &&
  editor.document.uri.scheme === "file" && editor.document.fileName.endsWith(".nui") &&
  vscode.workspace.fs?.isWritableFileSystem(editor.document.uri.scheme) !== false;

export const registerVscodeReferenceSpellingFeature = ({
  activeSourceEditor,
  readExecutionAuthority,
  displayLanguageFor = () => vscode.env?.language ?? "en"
}: {
  activeSourceEditor: () => vscode.TextEditor | undefined;
  readExecutionAuthority: (document: vscode.TextDocument, raw: string) => ReferenceSpellingExecutionAuthority | null;
  displayLanguageFor?: () => string;
}) => {
  const directions = ["shorten", "expand"] as const;
  const editorStamps = new WeakMap<vscode.TextEditor, number>();
  let nextEditorStamp = 0;
  const editorStampFor = (editor: vscode.TextEditor) => {
    const existing = editorStamps.get(editor);
    if (existing !== undefined) return existing;
    const stamp = ++nextEditorStamp;
    editorStamps.set(editor, stamp);
    return stamp;
  };
  /** Availability and execution share the same editor, bytes and
   * selection receipt; a matching version alone is not current authority. */
  const captureEditor=(editor:vscode.TextEditor,raw:string)=>{
    if(!isWritableSource(editor)||activeSourceEditor()!==editor||editor.selections.length!==1)return undefined;
    const document=editor.document,version=document.version,uri=document.uri.toString();
    const caret=document.offsetAt(editor.selection.active),anchor=document.offsetAt(editor.selection.anchor);
    const selectionIsCurrent=()=>editor.selections.length===1&&
      document.offsetAt(editor.selection.active)===caret&&document.offsetAt(editor.selection.anchor)===anchor;
    const editorStateIsCurrent=()=>activeSourceEditor()===editor&&editor.document===document&&isWritableSource(editor)&&
      document.version===version&&document.uri.toString()===uri&&selectionIsCurrent();
    // Listing borrows the single synchronous Source read held by its
    // caller; explicit execution rechecks bytes at asynchronous fences.
    const isCurrent=()=>editorStateIsCurrent()&&document.getText()===raw;
    return {document,version,uri,caret,anchor,raw,editorStateIsCurrent,isCurrent};
  };
  const query = (editor: vscode.TextEditor, raw: string, authority: ReferenceSpellingExecutionAuthority) => {
    const receipt=captureEditor(editor,raw);
    if(!receipt?.editorStateIsCurrent()||!authority.isCurrent())return undefined;
    const {uri,version,caret,anchor}=receipt;
    const source={normalizedSource:normalizedSourceFor(raw),sourceRevision:authority.sourceRevision};
    const edits=queryDslReferenceSpellingEdits(source,authority.compiled,normalizedOffsetFromRaw(raw,caret));
    if(!authority.isCurrent()||!receipt.editorStateIsCurrent())return undefined;
    return {edits,ticket:{uri,version,caret,anchor,sourceRevision:authority.sourceRevision,editorStamp:editorStampFor(editor),stamp:authority.stamp}};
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
    const raw=editor.document.getText();
    const receipt=captureEditor(editor,raw);
    if(!receipt?.isCurrent()){
      notify("stale");
      return;
    }
    const {document,version,uri,caret,anchor,isCurrent:editorIsCurrent}=receipt;
    if (ticket && (ticket.uri !== uri || ticket.version !== version || ticket.caret !== caret || ticket.anchor !== anchor ||
        ticket.editorStamp !== editorStamps.get(editor))) {
      notify("stale");
      return;
    }

    const authority = readExecutionAuthority(document, raw);
    if (!authority || (ticket && (ticket.sourceRevision !== authority.sourceRevision || !sameStamp(ticket.stamp, authority.stamp)))) {
      notify("stale");
      return;
    }
    let savedGraphIsCurrent: (() => boolean) | null | undefined;
    if (authority.verifySavedGraph) {
      if (!editorIsCurrent() || !authority.isCurrent()) {
        notify("stale");
        return;
      }
      // A departure and return may leave identical snapshots. Listen only
      // during this explicit asynchronous proof, never during listing or idle.
      let departed = false;
      const tabs = vscode.window.tabGroups;
      const sourceGroup = tabs.activeTabGroup;
      const sourceTab = sourceGroup.activeTab;
      // VS Code can retain the text editor while a Canvas webview has focus.
      const checkSourceTab = () => {
        const currentGroup = tabs.activeTabGroup;
        if (currentGroup !== sourceGroup || currentGroup.activeTab !== sourceTab ||
            activeSourceEditor() !== editor) departed = true;
      };
      const tabsChanged = tabs.onDidChangeTabs(checkSourceTab);
      const groupsChanged = tabs.onDidChangeTabGroups(checkSourceTab);
      const focus = vscode.window.onDidChangeActiveTextEditor(active => {
        if (active !== editor) departed = true;
      });
      const selection = vscode.window.onDidChangeTextEditorSelection(event => {
        if (event.textEditor !== editor) return;
        const [observed] = event.selections;
        if (event.selections.length !== 1 || !observed || document.offsetAt(observed.active) !== caret ||
            document.offsetAt(observed.anchor) !== anchor) departed = true;
      });
      try {
        savedGraphIsCurrent = await authority.verifySavedGraph();
        checkSourceTab();
      } catch {
        notify("stale");
        return;
      } finally {
        focus.dispose();
        selection.dispose();
        tabsChanged.dispose();
        groupsChanged.dispose();
      }
      if (departed || !savedGraphIsCurrent || !editorIsCurrent() || !authority.isCurrent() || !savedGraphIsCurrent()) {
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
    availableFor: (editor: vscode.TextEditor, raw: string, authority: ReferenceSpellingExecutionAuthority) => {
      const state = query(editor, raw, authority);
      return state ? directions.flatMap(direction => state.edits[direction] ? [{ direction, ticket: state.ticket }] : []) : [];
    },
    dispose: () => subscriptions.forEach(subscription => subscription.dispose())
  };
};
