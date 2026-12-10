import * as vscode from "vscode";
import { verifyGeometryConstConversionSemantics, type GeometryConstConversionDirection, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { proveGeometryConstConversion } from "../../src/geometry/geometryConstConversionProof";
import type { RustEvaluationTransport } from "../../src/geometry/rustEvaluationRunner";
import { normalizedOffsetFromRaw, normalizedSourceFor, vscodeRangeForNormalized } from "./sourceOffsetAdapter";

export const geometryConstConversionCommands = {
  "to-const": "nuinuiCAD.convertGeometryToConst",
  "to-drawable": "nuinuiCAD.convertConstToDrawableGeometry"
} as const;
export const geometryConstConversionTitle = (direction: GeometryConstConversionDirection, language: string) =>
  language.toLowerCase().startsWith("ja")
    ? direction === "to-const" ? "constに変換" : "描画ジオメトリに変換"
    : direction === "to-const" ? "Convert Geometry to Const" : "Convert Const to Drawable Geometry";

export type GeometryConstConversionTicket = { uri: string; version: number; caret: number };
export const conversionTicketFor = (editor: vscode.TextEditor): GeometryConstConversionTicket => ({
  uri: editor.document.uri.toString(), version: editor.document.version, caret: editor.document.offsetAt(editor.selection.active)
});

type Authority = {
  compiled: CompiledDslDocument;
  sourceRevision: number;
  isCurrent: () => boolean;
  savedDependenciesAreCurrent: () => Promise<boolean>;
};

type Host = {
  activeSourceEditor: () => vscode.TextEditor | undefined;
  readAuthority: (document: vscode.TextDocument) => Authority | null;
  transport: RustEvaluationTransport;
  displayLanguageFor?: () => string;
};

const writable = (editor: vscode.TextEditor | undefined): editor is vscode.TextEditor =>
  !!editor && !editor.document.isClosed && editor.document.languageId === "nui" &&
  editor.document.uri.scheme === "file" && editor.document.fileName.endsWith(".nui") &&
  vscode.workspace.fs?.isWritableFileSystem(editor.document.uri.scheme) !== false;

export const registerVscodeGeometryConstConversionFeature = ({
  activeSourceEditor, readAuthority, transport, displayLanguageFor = () => vscode.env.language
}: Host): vscode.Disposable => {
  let latest = 0;
  const commands = (["to-const", "to-drawable"] as const).map(direction => vscode.commands.registerCommand(
    geometryConstConversionCommands[direction], async (ticket?: GeometryConstConversionTicket) => {
      const editor = activeSourceEditor();
      if (!writable(editor)) return;
      const request = ++latest;
      const { document } = editor;
      const raw = document.getText();
      const captured = conversionTicketFor(editor);
      const anchor = document.offsetAt(editor.selection.anchor);
      const ja = displayLanguageFor().toLowerCase().startsWith("ja");
      const report = (reason: "stale" | "compiler" | "runtime" | "rust" | "outside-authored-statement") => {
        const messages = ja ? {
          stale: "現在のソースまたは依存ファイルを確認できません。確認してから再試行してください。",
          compiler: "参照と診断を保ったまま安全に変換できません。",
          "outside-authored-statement": direction === "to-const"
            ? "変換する図形の宣言にカーソルを置いてください。"
            : "変換する図形型のconst宣言にカーソルを置いてください。",
          runtime: "変換前後の形状・評価結果が一致することを確認できません。",
          rust: "Rustで形状を検証できないため、変換しませんでした。"
        } : {
          stale: "Cannot verify current Source or dependencies. Check the document and try again.",
          compiler: "Cannot safely convert while preserving references and diagnostics.",
          "outside-authored-statement": direction === "to-const"
            ? "Place the cursor on the geometry declaration you want to convert."
            : "Place the cursor on the geometry const declaration you want to convert.",
          runtime: "Cannot verify that the geometry and evaluation results are unchanged.",
          rust: "Rust geometry verification is unavailable; nothing was changed."
        };
        if (latest === request) void vscode.window.showInformationMessage(messages[reason]);
      };
      if (editor.selections.length !== 1 || ticket &&
        (ticket.uri !== captured.uri || ticket.version !== captured.version || ticket.caret !== captured.caret)) {
        report("stale");
        return;
      }
      const authority = readAuthority(document);
      if (!authority) { report("stale"); return; }
      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        cancellable: true,
        title: geometryConstConversionTitle(direction, displayLanguageFor())
      }, async (_progress, token) => {
        const current = () => !token.isCancellationRequested && latest === request &&
          activeSourceEditor() === editor && editor.document === document && writable(editor) &&
          document.uri.toString() === captured.uri && document.version === captured.version && document.getText() === raw &&
          editor.selections.length === 1 && document.offsetAt(editor.selection.active) === captured.caret &&
          document.offsetAt(editor.selection.anchor) === anchor && authority.isCurrent();
        const saved = async () => {
          try { return current() && await authority.savedDependenciesAreCurrent() && current(); }
          catch { return false; }
        };
        const fail = (reason: Parameters<typeof report>[0]) => { if (!token.isCancellationRequested) report(reason); };
        if (!await saved()) { fail("stale"); return; }
        const result = verifyGeometryConstConversionSemantics(
          { normalizedSource: normalizedSourceFor(raw), sourceRevision: authority.sourceRevision },
          authority.compiled, normalizedOffsetFromRaw(raw, captured.caret), direction
        );
        if (result.status !== "candidate") {
          fail(result.reason === "unsupported-or-stale" && result.ownership === "outside-authored-statement"
            ? "outside-authored-statement" : "compiler");
          return;
        }
        const proof = await proveGeometryConstConversion(result.change, transport, current);
        if (proof.status !== "proven") {
          fail(proof.reason === "stale" ? "stale" : proof.reason === "rust-unavailable" ? "rust" : "runtime");
          return;
        }
        if (!await saved()) { fail("stale"); return; }
        const edit = result.change.header;
        const range = vscodeRangeForNormalized(document, raw, edit);
        if (!current() || document.getText(range) !== edit.expectedText) { fail("stale"); return; }
        if (!await editor.edit(builder => builder.replace(range, edit.newText), { undoStopBefore: true, undoStopAfter: true })) {
          fail("stale");
        }
      });
    }
  ));
  return { dispose: () => { latest += 1; commands.forEach(command => command.dispose()); } };
};
