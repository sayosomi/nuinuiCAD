import * as vscode from "vscode";
import { planCoordinateOffsetConversion, type CompiledDslDocument, type CoordinateOffsetDirection } from "@nuinuicad/nui-language";
import { proveCoordinateOffsetConversion, type ApproximatePolarProof } from "../../src/geometry/coordinateOffsetConversionProof";
import type { RustEvaluationTransport } from "../../src/geometry/rustEvaluationRunner";
import { conversionTicketFor, type GeometryConstConversionTicket } from "./geometryConstConversionCommandFeature";
import { createSourceRefactorInteractionEpoch } from "./sourceRefactorInteractionEpoch";
import { createVscodeRangeForNormalized, normalizedOffsetFromRaw, normalizedSourceFor } from "./sourceOffsetAdapter";

export const VSCODE_CONVERT_POINT_TO_COORDINATE_COMMAND_ID = "nuinuiCAD.convertPointToCoordinate";
export const coordinateOffsetConversionTitle = (language: string) =>
  language.toLowerCase().startsWith("ja") ? "座標点に変換" : "Convert Point to Coordinate";

const polarTicketKind = "nuinuiCAD.xyOffsetToPolar";
export type PolarConversionTicket = GeometryConstConversionTicket & { kind: typeof polarTicketKind; anchor: number };
export const polarConversionTicketFor = (editor: vscode.TextEditor): PolarConversionTicket => ({
  ...conversionTicketFor(editor), kind: polarTicketKind, anchor: editor.document.offsetAt(editor.selection.anchor)
});

export const polarConversionTicketFrom = (value: unknown): PolarConversionTicket | "malformed" | undefined => {
  if (!value || typeof value !== "object" || !("kind" in value) || value.kind !== polarTicketKind) return undefined;
  const ticket = value as Partial<PolarConversionTicket>;
  return typeof ticket.uri === "string" && [ticket.version, ticket.caret, ticket.anchor].every(n =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0) ? ticket as PolarConversionTicket : "malformed";
};

export const confirmApproximatePolar = async (proof: ApproximatePolarProof, ja: boolean, target?: string): Promise<boolean> => {
  const number = (value: number) => Object.is(value, -0) ? "-0" : String(value);
  const pair = ({ x, y }: { x: number; y: number }) => `(${number(x)}, ${number(y)})`;
  const engineDelta=pair(proof.reference)===pair(proof.rust)&&!proof.referenceOriginal?"":ja
    ?`\n参照評価: ${pair(proof.referenceOriginal??proof.original)} → ${pair(proof.reference)}`
    :`\nReference evaluator: ${pair(proof.referenceOriginal??proof.original)} → ${pair(proof.reference)}`;
  const basis=proof.baseIntroduced?(ja?"選択した基準点への依存を新たに追加します。":"The selected base point becomes a new dependency."):
    ja?"基準点は変えません。":"The same base point is kept.";
  const detail=ja
    ?`移動量 (dx, dy): ${pair(proof.original)} → ${pair(proof.rust)}（実評価）${engineDelta}\n\n${basis}後で基準点を動かすと、丸めによる座標差や条件分岐に影響することがあります。`
    :`Displacement (dx, dy): ${pair(proof.original)} → ${pair(proof.rust)} (runtime)${engineDelta}\n\n${basis} Moving it later can change coordinates or conditional results because of rounding.`;
  const proceed = ja ? "近似で変換" : "Convert Approximately";
  return await vscode.window.showWarningMessage(
    ja ? "移動量が完全には一致しません。近似で変換しますか？" : "The displacements are not identical. Convert approximately?",
    { modal: true, detail: target ? `${target}\n${detail}` : detail }, proceed
  ) === proceed;
};

/** Confirmation is exclusive to the exact still-focused Source action.
 * A temporary tab departure invalidates it even if focus later returns. */
export const confirmApproximatePointSource=async(proof:ApproximatePolarProof,ja:boolean,editor:vscode.TextEditor,current:()=>boolean,canvasOrigin=false,target?:string)=>{
  const tabs=vscode.window.tabGroups,group=tabs?.activeTabGroup,tab=group?.activeTab;
  let leftSourceTab=false;
  const observe=()=>{leftSourceTab||=(!canvasOrigin&&vscode.window.activeTextEditor!==editor)||tabs?.activeTabGroup!==group||tabs?.activeTabGroup.activeTab!==tab;};
  const tabChanges=tabs?.onDidChangeTabs(observe),groupChanges=tabs?.onDidChangeTabGroups(observe);
  try{
    if(!await confirmApproximatePolar(proof,ja,target))return "cancelled" as const;
    return !leftSourceTab&&current()?"confirmed" as const:"stale" as const;
  }finally{groupChanges?.dispose();tabChanges?.dispose();}
};

type Host = {
  convertTypeScriptSource?: () => boolean;
  activeSourceEditor: () => vscode.TextEditor | undefined;
  readAuthority: (document: vscode.TextDocument) => {
    compiled: CompiledDslDocument;
    sourceRevision: number;
    isCurrent: () => boolean;
    savedDependenciesAreCurrent: () => Promise<boolean>;
  } | null;
  transport: RustEvaluationTransport;
  verifyNativeSchedule?: import("../../src/geometry/nativeEditSchedule").NativeEditSchedule;
  displayLanguageFor: () => string;
};
type Disposition = "applied" | "not-relative-coordinate" | "rejected";

const writable = (editor: vscode.TextEditor | undefined): editor is vscode.TextEditor =>
  !!editor && !editor.document.isClosed && editor.document.languageId === "nui" &&
  editor.document.uri.scheme === "file" && editor.document.fileName.endsWith(".nui") &&
  vscode.workspace.fs?.isWritableFileSystem(editor.document.uri.scheme) !== false;

export const registerVscodeCoordinateOffsetConversionFeature = (host: Host) => {
  let epoch = 0;
  const interactions=createSourceRefactorInteractionEpoch(host.activeSourceEditor);
  let disposed = false;
  const execute = async (
    direction: CoordinateOffsetDirection | "to-polar", editor: vscode.TextEditor | undefined, outerCurrent: () => boolean,
    ticket?: GeometryConstConversionTicket | PolarConversionTicket
  ): Promise<Disposition> => {
    const request = ++epoch;
    const interaction=interactions.capture();
    if (disposed || !writable(editor) || !outerCurrent()) return "rejected";
    const language = host.displayLanguageFor();
    const ja = language.toLowerCase().startsWith("ja");
    const { document } = editor;
    const raw = document.getText();
    const captured = conversionTicketFor(editor);
    const anchor = document.offsetAt(editor.selection.anchor);
    const inform = (reason: "stale" | "no-point" | "selection" | "wrong-construction" | "base" | "cannot-prove" | "runtime-mismatch" | "rust" | "polar-input" | "polar-proof" | "polar-runtime") => {
      if (epoch !== request || disposed || !interactions.isCurrent(interaction)) return;
      const message = ja ? {
        stale: "現在のソースまたは依存ファイルを確認できません。もう一度お試しください。",
        "no-point": "カーソル位置で変換する点を特定できません。点の名前か引数にカーソルを置いてください。",
        selection: "選択が点の宣言をまたいでいます。変換する点の宣言内にカーソルを置いてください。",
        "wrong-construction": direction === "to-coordinate"
          ? "座標点に変換できる offset(...) または polar(...) の点を選択してください。"
          : "変換元の coordinate(...)、offset(...)、polar(...) の異なる形式の点を選択してください。",
        base: "現在のスコープで基準点と式の参照関係を確認できません。基準点の参照と点の引数を確認してください。ソースは変更していません。",
        "cannot-prove": "変換前後で依存や形状を保てることを確認できません。基準点や、その点を使う式を確認してください。ソースは変更していません。",
        "polar-input": "角度・距離に直接変換するには、dx と dy を有限な数値リテラルにしてください。",
        "polar-proof": "基準点と変換後の形状の一致を確認できません。基準点と dx・dy の値を確認してください。ソースは変更していません。",
        "runtime-mismatch": "変換前後の実評価で図形の一致を確認できません。基準点と、その点を使う図形を確認してください。ソースは変更していません。",
        "polar-runtime": "変換前後の実評価で基準点と形状の一致を確認できません。基準点と、その点を使う図形を確認してください。ソースは変更していません。",
        rust: "実評価で変換前後を検証できません。もう一度試し、続く場合は評価の診断を確認してください。ソースは変更していません。"
      } : {
        stale: "Cannot verify the current Source or dependencies. Please try again.",
        "no-point": "Cannot identify a point at the cursor. Place it on the name or an argument of the point to convert.",
        selection: "The selection crosses a point declaration boundary. Place the cursor inside the point to convert.",
        "wrong-construction": direction === "to-coordinate"
          ? "Use Convert Point to Coordinate on a point declared with offset(...) or polar(...)."
          : "Select a point declared with coordinate(...), offset(...) or polar(...) in a different form.",
        base: "Cannot resolve the base point and expression references in this scope. Check the base reference and the point arguments. Source was not changed.",
        "cannot-prove": "Cannot verify that conversion preserves dependencies and geometry. Check the base point and expressions that use this point. Source was not changed.",
        "polar-input": "Direct angle/distance conversion requires finite numeric literals for dx and dy.",
        "polar-proof": "Cannot verify the same base point and geometry after conversion. Check the base and the dx/dy values. Source was not changed.",
        "runtime-mismatch": "Cannot verify matching geometry in the before and after evaluations. Check the base point and geometry that depends on this point. Source was not changed.",
        "polar-runtime": "Cannot verify the same base point and geometry in the before and after evaluations. Check the base and its dependent geometry. Source was not changed.",
        rust: "Runtime verification is unavailable. Try again, and check the evaluation diagnostics if the problem persists. Source was not changed."
      };
      void vscode.window.showInformationMessage(message[reason]);
    };
    if (editor.selections.length !== 1 || (ticket &&
      (ticket.uri !== captured.uri || ticket.version !== captured.version || ticket.caret !== captured.caret ||
        ("anchor" in ticket && ticket.anchor !== anchor)))) {
      inform("stale");
      return "rejected";
    }
    const authority = host.readAuthority(document);
    if (!authority) { inform("stale"); return "rejected"; }
    const current = () => !disposed && request === epoch && interactions.isCurrent(interaction) && outerCurrent() &&
      host.activeSourceEditor() === editor && writable(editor) && editor.document === document &&
      document.uri.toString() === captured.uri && document.version === captured.version && document.getText() === raw &&
      editor.selections.length === 1 && document.offsetAt(editor.selection.active) === captured.caret &&
      document.offsetAt(editor.selection.anchor) === anchor && authority.isCurrent();
    if (!current()) { inform("stale"); return "rejected"; }
    const source = { normalizedSource: normalizedSourceFor(raw), sourceRevision: authority.sourceRevision };
    const caret = normalizedOffsetFromRaw(raw, captured.caret);
    const selectionAnchor = normalizedOffsetFromRaw(raw, anchor);
    const proposal=planCoordinateOffsetConversion(source,authority.compiled,caret,selectionAnchor,direction);
    const proofFailure = direction === "to-polar" ? "polar-proof" : "cannot-prove";
    if (proposal.status === "not-relative-coordinate") return current() ? proposal.status : "rejected";
    if (proposal.status !== "planned") {
      const reason = proposal.reason;
      inform(reason === "proof" ? proofFailure : reason === "unsupported"
        ? direction === "to-polar" ? "polar-input" : "wrong-construction"
        : reason);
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
      const proof = await proveCoordinateOffsetConversion(proposal.plan, host.transport, active, host.verifyNativeSchedule);
      // A failed proof is only a diagnosis while it still describes the
      // saved dependency graph from the start of this operation.
      if (!await saved()) return fail("stale");
      if (typeof proof === "string" && proof !== "proven") {
        return fail(proof === "stale" ? "stale" : proof === "rust-unavailable" ? "rust"
          : direction === "to-polar" ? "polar-runtime" : "runtime-mismatch");
      }
      if (typeof proof !== "string") {
        const confirmation=await confirmApproximatePointSource(proof,ja,editor,active);
        if(confirmation==="cancelled")return "rejected";
        if(confirmation==="stale"||!await saved())return fail("stale");
      }
      const rangeFor = createVscodeRangeForNormalized(document, raw);
      const edits = proposal.plan.edits;
      const start = edits[0]!.from, end = edits[edits.length - 1]!.to;
      const normalized = source.normalizedSource;
      const replacements = direction === "to-polar" ? [{
        edit: {
          newText: proposal.plan.candidate.spans.sourceMap.source.slice(start, end + edits.reduce(
            (delta, edit) => delta + edit.newText.length - edit.expectedText.length, 0)),
          expectedText: normalized.slice(start, end)
        },
        range: rangeFor({ from: start, to: end })
      }] : edits.map(edit => ({ edit, range: rangeFor(edit) }));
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
    (ticket?: GeometryConstConversionTicket) => {
      if (!ticket && host.convertTypeScriptSource?.()) return;
      return execute("to-coordinate", host.activeSourceEditor(), () => true, ticket);
    });
  return {
    sourceToOffset: (editor: vscode.TextEditor, stillCurrent: () => boolean) =>
      execute("to-offset", editor, stillCurrent),
    sourceToPolar: (editor: vscode.TextEditor, stillCurrent: () => boolean, ticket?: PolarConversionTicket) =>
      execute("to-polar", editor, stillCurrent, ticket),
    dispose: () => { disposed = true; epoch += 1; reverse.dispose(); interactions.dispose(); }
  };
};
