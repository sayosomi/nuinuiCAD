import * as vscode from "vscode";
import type { CompiledDslDocument, SourceSnapshot } from "@nuinuicad/nui-language";
import type { ReferenceSpellingExecutionAuthority } from "./referenceSpellingCommandFeature";
import { nativeShowQuickPick } from "./nativeQuickInput";
import { normalizedOffsetFromRaw, normalizedSourceFor } from "./sourceOffsetAdapter";

export const sourceGeometryReferenceCopyCommandId = "nuinuiCAD.copySourceGeometryReference";

export const registerVscodeSourceGeometryReferenceCopyFeature = ({
  activeSourceEditor, readAuthority, query, language
}: {
  activeSourceEditor: () => vscode.TextEditor | undefined;
  readAuthority: (document: vscode.TextDocument, raw: string) => ReferenceSpellingExecutionAuthority | null;
  query: (source: SourceSnapshot, compiled: CompiledDslDocument, caret: number) => readonly {
    text: string;
    kind: "full" | "equivalent" | "whole";
  }[];
  language: () => string;
}) => vscode.commands.registerCommand(sourceGeometryReferenceCopyCommandId, async () => {
  const editor = activeSourceEditor();
  if (!editor || editor.selections.length !== 1) return;
  const document = editor.document;
  if (document.isClosed || document.uri.scheme !== "file" || document.languageId !== "nui" ||
      !document.fileName.endsWith(".nui")) return;
  const { version } = document;
  const raw = document.getText();
  const caret = document.offsetAt(editor.selection.active);
  const anchor = document.offsetAt(editor.selection.anchor);
  const authority = readAuthority(document, raw);
  if (!authority?.isCurrent()) return;

  const tabs = vscode.window.tabGroups;
  const group = tabs.activeTabGroup;
  const tab = group.activeTab;
  let departed = false;
  const selectionMatches = (selections: readonly vscode.Selection[]) =>
    selections.length === 1 && document.offsetAt(selections[0]!.active) === caret &&
    document.offsetAt(selections[0]!.anchor) === anchor;
  const checkTab = () => {
    if (tabs.activeTabGroup !== group || group.activeTab !== tab || activeSourceEditor() !== editor) departed = true;
  };
  const isCurrent = () => {
    checkTab();
    return !departed && editor.document === document && !document.isClosed && document.version === version &&
      document.getText() === raw && selectionMatches(editor.selections) && authority.isCurrent();
  };
  const listeners = [
    tabs.onDidChangeTabs(checkTab),
    tabs.onDidChangeTabGroups(checkTab),
    vscode.window.onDidChangeActiveTextEditor(active => { if (active !== editor) departed = true; }),
    vscode.window.onDidChangeTextEditorSelection(event => {
      if (event.textEditor === editor && !selectionMatches(event.selections)) departed = true;
    })
  ];
  try {
    const verifyGraph = async () => {
      if (!authority.verifySavedGraph) return isCurrent();
      try {
        const stillCurrent = await authority.verifySavedGraph();
        return isCurrent() && stillCurrent?.() === true ? stillCurrent : false;
      } catch {
        return false;
      }
    };
    const initialGraphProof = await verifyGraph();
    if (!initialGraphProof || !isCurrent() || typeof initialGraphProof === "function" && !initialGraphProof()) return;
    const candidates = query({ normalizedSource: normalizedSourceFor(raw), sourceRevision: authority.sourceRevision },
      authority.compiled, normalizedOffsetFromRaw(raw, caret));
    if (!candidates.length || !isCurrent() ||
        typeof initialGraphProof === "function" && !initialGraphProof()) return;
    const ja = language().toLowerCase().startsWith("ja");
    const title = ja ? "図形参照をコピー" : "Copy Geometry Reference from Source";
    const sameTarget = ja ? "同じ図形・端点" : "Same geometry or endpoint";
    const whole = ja ? "別対象：線全体" : "Different target: whole line or path";
    const items: (vscode.QuickPickItem & { text?: string })[] = [
      { label: sameTarget, kind: vscode.QuickPickItemKind.Separator }
    ];
    for (const candidate of candidates) {
      if (candidate.kind === "whole" && !items.some(item => item.label === whole && !item.text)) {
        items.push({ label: whole, kind: vscode.QuickPickItemKind.Separator });
      }
      items.push({ label: candidate.text, text: candidate.text,
        description: candidate.kind === "full"
          ? ja ? "完全参照" : "Full reference"
          : candidate.kind === "equivalent" ? ja ? "現在の文脈で有効" : "Valid in the current context" : undefined });
    }
    const choice = await nativeShowQuickPick(items, { title });
    if (!choice?.text || !items.includes(choice) || !isCurrent()) return;
    const graphProof = await verifyGraph();
    if (!graphProof || !isCurrent() || (typeof graphProof === "function" && !graphProof())) return;
    await vscode.env.clipboard.writeText(choice.text);
  } finally {
    for (const listener of listeners) listener.dispose();
  }
});
