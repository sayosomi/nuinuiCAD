import * as vscode from "vscode";
import { planCoordinateOffsetConversion, planXyOffsetToPolar, type CompiledDslDocument, type CoordinateOffsetDirection } from "@nuinuicad/nui-language";
import { proveCoordinateOffsetConversion } from "../../src/geometry/coordinateOffsetConversionProof";
import type { RustEvaluationTransport } from "../../src/geometry/rustEvaluationRunner";
import { conversionTicketFor, type GeometryConstConversionTicket } from "./geometryConstConversionCommandFeature";
import { createVscodeRangeForNormalized, normalizedOffsetFromRaw, normalizedSourceFor } from "./sourceOffsetAdapter";

export const VSCODE_CONVERT_POINT_TO_COORDINATE_COMMAND_ID = "nuinuiCAD.convertPointToCoordinate";
export const coordinateOffsetConversionTitle = (language: string) =>
  language.toLowerCase().startsWith("ja") ? "座標点に変換" : "Convert Point to Coordinate";

type Host = {
  activeSourceEditor: () => vscode.TextEditor | undefined;
  readAuthority: (document: vscode.TextDocument) => {
    compiled: CompiledDslDocument;
    sourceRevision: number;
    isCurrent: () => boolean;
    savedDependenciesAreCurrent: () => Promise<boolean>;
  } | null;
  transport: RustEvaluationTransport;
  displayLanguageFor: () => string;
};
type Disposition = "applied" | "not-relative-coordinate" | "rejected";

const writable = (editor: vscode.TextEditor | undefined): editor is vscode.TextEditor =>
  !!editor && !editor.document.isClosed && editor.document.languageId === "nui" &&
  editor.document.uri.scheme === "file" && editor.document.fileName.endsWith(".nui") &&
  vscode.workspace.fs?.isWritableFileSystem(editor.document.uri.scheme) !== false;

export const registerVscodeCoordinateOffsetConversionFeature = (host: Host) => {
  let epoch = 0;
  let disposed = false;
  const execute = async (
    direction: CoordinateOffsetDirection | "to-polar", editor: vscode.TextEditor | undefined, outerCurrent: () => boolean,
    ticket?: GeometryConstConversionTicket
  ): Promise<Disposition> => {
    const request = ++epoch;
    if (disposed || !writable(editor) || !outerCurrent()) return "rejected";
    const language = host.displayLanguageFor();
    const ja = language.toLowerCase().startsWith("ja");
    const { document } = editor;
    const raw = document.getText();
    const captured = conversionTicketFor(editor);
    const anchor = document.offsetAt(editor.selection.anchor);
    const inform = (reason: "stale" | "cannot-prove" | "rust" | "polar-input" | "polar-proof") => {
      if (epoch !== request || disposed) return;
      const message = ja ? {
        stale: "現在のソースまたは依存ファイルを確認できません。もう一度お試しください。",
        "cannot-prove": "基準点と数式への依存を保ったまま変換できません。ソースは変更していません。",
        "polar-input": "角度・距離に直接変換するには、dx と dy を有限な数値リテラルにしてください。",
        "polar-proof": "基準点と変換後の形状の一致を確認できません。ソースは変更していません。",
        rust: "Rustで変換前後を検証できません。ソースは変更していません。"
      } : {
        stale: "Cannot verify the current Source or dependencies. Please try again.",
        "cannot-prove": "Cannot safely convert while preserving the base point and expression dependencies. Source was not changed.",
        "polar-input": "Direct angle/distance conversion requires finite numeric literals for dx and dy.",
        "polar-proof": "Cannot verify the same base point and geometry after conversion. Source was not changed.",
        rust: "Rust verification is unavailable. Source was not changed."
      };
      void vscode.window.showInformationMessage(message[reason]);
    };
    if (editor.selections.length !== 1 || (ticket &&
      (ticket.uri !== captured.uri || ticket.version !== captured.version || ticket.caret !== captured.caret))) {
      inform("stale");
      return "rejected";
    }
    const authority = host.readAuthority(document);
    if (!authority) { inform("stale"); return "rejected"; }
    const current = () => !disposed && request === epoch && outerCurrent() &&
      host.activeSourceEditor() === editor && writable(editor) && editor.document === document &&
      document.uri.toString() === captured.uri && document.version === captured.version && document.getText() === raw &&
      editor.selections.length === 1 && document.offsetAt(editor.selection.active) === captured.caret &&
      document.offsetAt(editor.selection.anchor) === anchor && authority.isCurrent();
    if (!current()) { inform("stale"); return "rejected"; }
    const source = { normalizedSource: normalizedSourceFor(raw), sourceRevision: authority.sourceRevision };
    const caret = normalizedOffsetFromRaw(raw, captured.caret);
    const selectionAnchor = normalizedOffsetFromRaw(raw, anchor);
    const proposal = direction === "to-polar"
      ? planXyOffsetToPolar(source, authority.compiled, caret, selectionAnchor)
      : planCoordinateOffsetConversion(source, authority.compiled, caret, selectionAnchor, direction);
    const proofFailure = direction === "to-polar" ? "polar-proof" : "cannot-prove";
    if (proposal.status === "not-relative-coordinate") return current() ? proposal.status : "rejected";
    if (proposal.status !== "planned") {
      inform(proposal.reason === "stale" ? "stale" : direction === "to-polar" && proposal.reason === "unsupported" ? "polar-input" : proofFailure);
      return "rejected";
    }
    return vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification, cancellable: true,
      title: direction === "to-coordinate" ? coordinateOffsetConversionTitle(language) : direction === "to-polar" ? ja ? "角度・距離に変換…" : "Converting to angle and distance…" : ja ? "XYオフセット…" : "XY Offset…"
    }, async (_progress, token) => {
      const active = () => !token.isCancellationRequested && current();
      const saved = async () => {
        try { return active() && await authority.savedDependenciesAreCurrent() && active(); }
        catch { return false; }
      };
      const fail = (reason: Parameters<typeof inform>[0]): Disposition => {
        if (!token.isCancellationRequested) inform(reason);
        return "rejected";
      };
      if (!await saved()) return fail("stale");
      const proof = await proveCoordinateOffsetConversion(proposal.plan, host.transport, active);
      if (proof !== "proven") return fail(proof === "stale" ? "stale" : proof === "rust-unavailable" ? "rust" : proofFailure);
      if (!await saved()) return fail("stale");
      const rangeFor = createVscodeRangeForNormalized(document, raw);
      const replacements = proposal.plan.edits.map(edit => ({ edit, range: rangeFor(edit) }));
      if (!active() || replacements.some(({ edit, range }) => normalizedSourceFor(document.getText(range)) !== edit.expectedText)) {
        return fail("stale");
      }
      const accepted = await editor.edit(builder => {
        for (const { edit, range } of replacements)
          builder.replace(range, document.eol === vscode.EndOfLine.CRLF ? edit.newText.replaceAll("\n", "\r\n") : edit.newText);
      }, { undoStopBefore: true, undoStopAfter: true });
      return accepted ? "applied" : fail("stale");
    });
  };

  const reverse = vscode.commands.registerCommand(VSCODE_CONVERT_POINT_TO_COORDINATE_COMMAND_ID,
    (ticket?: GeometryConstConversionTicket) => execute("to-coordinate", host.activeSourceEditor(), () => true, ticket));
  // Invalidate on real editor interactions even if the user returns to the
  // same URI and caret before a pending evaluator request finishes.
  const activeEditor = vscode.window.onDidChangeActiveTextEditor(() => { epoch += 1; });
  const selection = vscode.window.onDidChangeTextEditorSelection(event => {
    if (event.textEditor === host.activeSourceEditor()) epoch += 1;
  });
  return {
    sourceToOffset: (editor: vscode.TextEditor, stillCurrent: () => boolean) =>
      execute("to-offset", editor, stillCurrent),
    sourceToPolar: (editor: vscode.TextEditor, stillCurrent: () => boolean, ticket?: GeometryConstConversionTicket) =>
      execute("to-polar", editor, stillCurrent, ticket),
    dispose: () => { disposed = true; epoch += 1; reverse.dispose(); activeEditor.dispose(); selection.dispose(); }
  };
};
