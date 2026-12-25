import * as vscode from "vscode";
import { authoredStatementIdentityAt, materializedRuntimeElementId, sourceOwnerForRuntimeElementId, verifyGeometryConstConversionSemantics, type GeometryConstConversionDirection, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { proveGeometryConstConversion, type GeometryConstNativeCustody, type GeometryConstNativeSchedule } from "../../src/geometry/geometryConstConversionProof";
import type { RustEvaluationTransport } from "../../src/geometry/rustEvaluationRunner";
import { createSourceRefactorInteractionEpoch } from "./sourceRefactorInteractionEpoch";
import { nativeShowQuickPick } from "./nativeQuickInput";
import { normalizedOffsetFromRaw, normalizedSourceFor, rawOffsetFromNormalized, vscodeRangeForNormalized } from "./sourceOffsetAdapter";

export const geometryConstConversionCommands = {
  "to-const": "nuinuiCAD.convertGeometryToConst",
  "to-drawable": "nuinuiCAD.convertConstToDrawableGeometry"
} as const;
export const geometryConstConversionTitle = (direction: GeometryConstConversionDirection, language: string) =>
  language.toLowerCase().startsWith("ja")
    ? direction === "to-const" ? "constに変換" : "描画ジオメトリに変換"
    : direction === "to-const" ? "Convert Geometry to Const" : "Convert Const to Drawable Geometry";

export type GeometryConstConversionTicket = { uri: string; version: number; caret: number; anchor:number };
export const conversionTicketFor = (editor: vscode.TextEditor): GeometryConstConversionTicket => ({
  uri: editor.document.uri.toString(), version: editor.document.version, caret: editor.document.offsetAt(editor.selection.active),
  anchor:editor.document.offsetAt(editor.selection.anchor)
});

import type { VscodeCanvasObservationSnapshot } from "../../src/vscode/canvasObservationProtocol";
import { singleCanvasSourceSelectionFor } from "./canvasSelectionAuthority";

type Authority = {
  compiled: CompiledDslDocument;
  sourceRevision: number;
  graphRevision?:number;
  isCurrent: () => boolean;
  savedDependenciesAreCurrent: () => Promise<boolean>;
  currentNativeEvaluation?: (input: Parameters<RustEvaluationTransport>[0]) => Awaited<ReturnType<RustEvaluationTransport>> | undefined;
  currentNativeSchedule?:GeometryConstNativeSchedule;
};

export type GeometryConstCanvasInvocation = {
  document:vscode.TextDocument;
  authority:Authority;
  normalizedCaret:number;
  isCurrent:()=>boolean;
};
export type GeometryConstCanvasInvocationResult =
  | {status:"unavailable"}
  | ({status:"ready"}&GeometryConstCanvasInvocation);

/** The current Canvas runtime identity must agree with its canonical authored
 * owner. Never derive an edit from a name, coordinate or Source caret. */
export const geometryConstCanvasOwnerCaretFor=(
  snapshot:VscodeCanvasObservationSnapshot|null|undefined,
  authority:Authority,
  rawSource:string,
  graphRevision?:number
):number|null=>{
  const selection=singleCanvasSourceSelectionFor(snapshot);
  const compiled=authority.compiled, map=compiled.statementMap;
  const source=normalizedSourceFor(rawSource);
  if(!selection||!map||(graphRevision!==undefined&&snapshot?.compiledDocumentRevision!==graphRevision)||
    (authority.graphRevision!==undefined&&snapshot?.compiledDocumentRevision!==authority.graphRevision)||compiled.spans.sourceMap.source!==source||
    map.sourceRevision!==authority.sourceRevision||compiled.spans.sourceMap.sourceRevision!==authority.sourceRevision)return null;
  const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:map},selection.runtimeElementId);
  const element=compiled.document?.elements.find(item=>item.id===selection.runtimeElementId);
  if(!element)return null;
  if(!owner||owner.kind==="moduleInstance"||owner.source?.kind==="dependency-saved"||
    (owner.sourceDocumentId!==undefined&&owner.sourceDocumentId!==compiled.moduleRuntimeContext?.rootDocumentId&&
      owner.sourceDocumentId!==compiled.moduleMaterialization?.rootDocumentId))return null;
  const selectedSource=selection.source;
  if(selectedSource){
    if("runtimeKind" in selectedSource){
      const runtimeIdentity=compiled.moduleMaterialization?.runtimeIdentityByElementId.get(selection.runtimeElementId);
      if(!runtimeIdentity||selectedSource.runtimeKind!==owner.kind||runtimeIdentity.kind!==owner.kind||
        materializedRuntimeElementId(runtimeIdentity.kind,runtimeIdentity.path)!==selection.runtimeElementId||
        selectedSource.sourceStatementPath.length!==runtimeIdentity.path.length||
        !runtimeIdentity.path.every((id,index)=>{
          const statementIndex=selectedSource.sourceStatementPath[index];
          return map.statementIdByStatementIndex?.get(statementIndex)===id&&map.statementIndexByStatementId?.get(id)===statementIndex;
        })||selectedSource.sourceStatementPath.at(-1)!==owner.sourceStatementIndex)return null;
    }else if(owner.kind!=="ordinary"||selectedSource.sourceStatementIndex!==owner.sourceStatementIndex||selectedSource.elementType!==element.type)return null;
  }else if(graphRevision===undefined||snapshot?.compiledDocumentRevision!==graphRevision||
    !compiled.moduleRuntimeContext)return null;
  const statement=compiled.statements[owner.sourceStatementIndex],identity=authoredStatementIdentityAt(compiled,owner.sourceStatementIndex);
  const span=statement?.namePhysicalSpan;
  if(statement?.kind!=="element"||identity.status!=="ready"||identity.statementId!==owner.sourceStatementId||
    !span||span.sourceRevision!==authority.sourceRevision||span.segments.length!==1)return null;
  const range=span.segments[0]!;
  if(range.from<0||range.to>source.length||source.slice(range.from,range.to)!==statement.name)return null;
  return range.from;
};

type Host = {
  activeSourceEditor: () => vscode.TextEditor | undefined;
  activeCanvasInvocation?:(context?:unknown)=>GeometryConstCanvasInvocationResult|null;
  editorForCanvasDocument?:(document:vscode.TextDocument)=>Promise<vscode.TextEditor|undefined>;
  readAuthority: (document: vscode.TextDocument, caret: number, direction: GeometryConstConversionDirection) => Authority | null;
  transport: RustEvaluationTransport;
  verifyNativeEvaluation?: GeometryConstNativeCustody;
  verifyNativeSchedule?:GeometryConstNativeSchedule;
  displayLanguageFor?: () => string;
};

const writable = (editor: vscode.TextEditor | undefined): editor is vscode.TextEditor =>
  !!editor && !editor.document.isClosed && editor.document.languageId === "nui" &&
  editor.document.uri.scheme === "file" && editor.document.fileName.endsWith(".nui") &&
  vscode.workspace.fs?.isWritableFileSystem(editor.document.uri.scheme) !== false;

type CoreRejection = Extract<ReturnType<typeof verifyGeometryConstConversionSemantics>, { status: "rejected" }>;
type CoreDetail = NonNullable<CoreRejection["detail"]>;
type NavigationEvidence = Omit<Extract<CoreDetail, { kind: "transformation" }>["locations"][number], "operation">;
type RefusalAction =
  | { kind: "navigate"; label: string; locations: readonly (NavigationEvidence & { label: string })[] }
  | { kind: "retry"; label: string }
  | { kind: "copy"; label: string };
type NoticeReason = CoreRejection["reason"] | "stale" | "rust-unavailable" | "runtime-proof-failed";
type Notice = { message: string; reason: NoticeReason; detail?: NonNullable<CoreRejection["detail"]>["kind"]; action?: RefusalAction };

const coreNotice = (direction: GeometryConstConversionDirection, ja: boolean, failure: CoreRejection): Notice => {
  const reason = failure.reason;
  if (reason === "unsupported-or-stale" && failure.ownership === "outside-authored-statement") {
    const toConst = direction === "to-const";
    return { reason, message: ja
      ? toConst ? "変換する図形の宣言にカーソルを置いてください。" : "変換する図形型のconst宣言にカーソルを置いてください。"
      : toConst ? "Place the cursor on the geometry declaration you want to convert." : "Place the cursor on the geometry const declaration you want to convert." };
  }
  const detail = failure.detail;
  if (!detail) return unprovedNotice(ja, reason);
  const single = (label: string, location: NavigationEvidence | undefined): RefusalAction | undefined =>
    location ? { kind: "navigate", label, locations: [{ ...location, label }] } : undefined;
  switch (detail.kind) {
    case "transformation": {
      const operation = detail.locations[0]?.operation;
      if (!operation) return unprovedNotice(ja, reason);
      const operationJa: Record<typeof operation, string> = {
        move: "移動操作", mirrorMove: "反転移動操作", edge: "エッジ操作", extend: "延長操作", reverse: "反転操作"
      };
      return { reason, detail: detail.kind,
        message: ja ? `図形『${detail.name}』には${operationJa[operation]}（${operation}）が適用されているため、constに変換できません。`
          : `Geometry ‘${detail.name}’ has a ${operation} transformation and cannot be converted to const.`,
        action: { kind: "navigate",
          label: detail.locations.length > 1
            ? ja ? "関連する変形操作を選択" : "Select a related transformation"
            : ja ? `${operationJa[operation]}へ移動` : `Go to ${operation} transformation`,
          locations: detail.locations.map(location => ({ ...location, label: location.operation }))
        } };
    }
    case "unsupported-construction":
      return { reason, detail: detail.kind, message: ja
        ? direction === "to-const" ? `${detail.construction}による図形構築は、現在constへの変換に対応していません。`
          : `${detail.construction}から描画ジオメトリへの変換には現在対応していません。`
        : `Conversion from ${detail.construction} to ${direction === "to-const" ? "const" : "drawable geometry"} is not supported.` };
    case "alias":
      return { reason, detail: detail.kind, message: ja
        ? "別の図形を参照しているconstは、現在描画ジオメトリへの変換に対応していません。"
        : "A const that references another geometry cannot currently be converted to drawable geometry." };
    case "exported-target":
      return { reason, detail: detail.kind, message: ja
        ? direction === "to-const" ? "Moduleの公開図形は、外部からの参照に影響する可能性があるため変換できません。"
          : "Moduleの公開図形constは、外部からの参照に影響する可能性があるため変換できません。"
        : `Cannot convert exported Module geometry${direction === "to-drawable" ? " const" : ""} because external references may be affected.` };
    case "layout-origin":
      return { reason, detail: detail.kind, message: ja
        ? `図形『${detail.name}』は出力レイアウトの基準として使用されているため、constに変換できません。`
        : `Geometry ‘${detail.name}’ is used as an output layout origin and cannot be converted to const.`,
        action: single(ja ? "出力設定へ移動" : "Go to output setting", detail.location) };
    case "drawable-dependency":
      return { reason, detail: detail.kind, message: ja
        ? `図形『${detail.consumer}』が図形『${detail.name}』の描画ジオメトリ固有の情報を参照しています。この参照を保持したままconstに変換できません。`
        : `Geometry ‘${detail.consumer}’ references information specific to drawable geometry ‘${detail.name}’. Cannot convert to const while preserving this reference.`,
        action: single(ja ? "参照箇所へ移動" : "Go to reference", detail.location) };
    case "unresolved-reference":
      return { reason, detail: detail.kind, message: ja
        ? `図形『${detail.name}』が参照している『${detail.reference}』を解決できません。参照エラーを修正してから再試行してください。`
        : `Cannot resolve ‘${detail.reference}’, referenced by geometry ‘${detail.name}’. Fix the reference error and try again.`,
        action: single(ja ? "参照エラーへ移動" : "Go to reference error", detail.location) };
  }
};

const unprovedNotice = (ja: boolean, reason: NoticeReason): Notice => ({ reason,
  message: ja
    ? "変換前後で参照や計算結果が維持されることを確認できませんでした。ソースは変更されていません。"
    : "Cannot verify that references and evaluation results are preserved. Source was not changed.",
  action: { kind: "copy", label: ja ? "診断情報をコピー" : "Copy diagnostic information" }
});

const staleNotice = (ja: boolean, changed: boolean): Notice => ({ reason: "stale",
  message: changed
    ? ja ? "ソースまたは依存ファイルが更新されたため、変換を中止しました。もう一度実行してください。"
      : "Source or dependencies changed. Conversion was stopped. Run the command again."
    : ja ? "現在のソースまたは依存ファイルを確認できません。確認してから再試行してください。"
      : "Cannot verify current Source or dependencies. Check the document and try again."
});

export const registerVscodeGeometryConstConversionFeature = ({
  activeSourceEditor, activeCanvasInvocation, editorForCanvasDocument, readAuthority, transport, verifyNativeEvaluation, verifyNativeSchedule, displayLanguageFor = () => vscode.env.language
}: Host): vscode.Disposable => {
  let latest = 0;
  const interactions = createSourceRefactorInteractionEpoch(activeSourceEditor);
  const commands = (["to-const", "to-drawable"] as const).map(direction => vscode.commands.registerCommand(
    geometryConstConversionCommands[direction], async (context?: unknown) => {
      const invocationContext=typeof context==="object"&&context!==null?{...context}:context;
      const ticket=invocationContext as GeometryConstConversionTicket|undefined;
      const request=++latest;
      const ja=displayLanguageFor().toLowerCase().startsWith("ja");
      const showPlain=(notice:Notice)=>{
        if(latest!==request)return;
        try{void Promise.resolve(vscode.window.showInformationMessage(notice.message)).catch(()=>{});}
        catch{/* A disposed notification must not restart the operation. */}
      };
      const canvas=direction==="to-const"?activeCanvasInvocation?.(invocationContext):null;
      if(canvas?.status==="unavailable"){
        showPlain({reason:"stale",message:ja?"Canvasで変換する図形を1つ選択してください。":"Select one geometry in Canvas to convert."});
        return;
      }
      // A Source code action is not a Canvas command, even if its editor lost
      // focus before invocation. Never retarget a deferred Source ticket.
      if(canvas&&ticket&&typeof ticket==="object"&&"uri" in ticket){showPlain(staleNotice(ja,false));return;}
      const canvasDocument=canvas?.document;
      const rawBefore=canvasDocument?.getText(),versionBefore=canvasDocument?.version;
      const interaction=interactions.capture();
      let editor:vscode.TextEditor|undefined;
      try{editor=canvas&&editorForCanvasDocument?await editorForCanvasDocument(canvas.document):activeSourceEditor();}
      catch{if(canvas)showPlain(staleNotice(ja,false));return;}
      if(!writable(editor)||latest!==request||
        (canvas&&(!canvas.isCurrent()||editor.document!==canvasDocument||
        canvasDocument.version!==versionBefore||canvasDocument.getText()!==rawBefore))){
        if(canvas)showPlain(staleNotice(ja,true));
        return;
      }
      const {document}=editor;
      const raw=document.getText();
      let normalized:string|undefined;
      const source=()=>normalized??=normalizedSourceFor(raw);
      const captured=canvas?{uri:document.uri.toString(),version:document.version,
        caret:rawOffsetFromNormalized(raw,canvas.normalizedCaret),anchor:rawOffsetFromNormalized(raw,canvas.normalizedCaret)}
        :conversionTicketFor(editor);
      const anchor=captured.anchor;
      const sameEditor=()=>latest===request&&editor.document===document&&writable(editor)&&
        document.uri.toString()===captured.uri&&(canvas?canvas.isCurrent():activeSourceEditor()===editor);
      const changed=()=>document.version!==captured.version||document.getText()!==raw;
      const sameSelection=()=>sameEditor()&&!changed()&&(canvas?true:
        interactions.isCurrent(interaction)&&editor.selections.length===1&&
        document.offsetAt(editor.selection.active)===captured.caret&&document.offsetAt(editor.selection.anchor)===anchor);
      if(!canvas&&(editor.selections.length!==1||ticket&&
        (ticket.uri!==captured.uri||ticket.version!==captured.version||ticket.caret!==captured.caret||ticket.anchor!==captured.anchor))){
        showPlain(staleNotice(ja,ticket?.uri===captured.uri&&ticket.version!==captured.version));
        return;
      }
      const normalizedCaret=normalizedOffsetFromRaw(raw,captured.caret);
      const authority=canvas?.authority??readAuthority(document,normalizedCaret,direction);
      if(!authority){showPlain(staleNotice(ja,false));return;}
      const lifecycle = { cancelled: () => false };
      const current = () => !lifecycle.cancelled() && sameSelection() && authority.isCurrent();
      const saved = async () => {
        try { return current() && await authority.savedDependenciesAreCurrent() && current(); }
        catch { return false; }
      };
      const notice = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        cancellable: true,
        title: geometryConstConversionTitle(direction, displayLanguageFor())
      }, async (_progress, token): Promise<Notice | undefined> => {
        lifecycle.cancelled = () => token.isCancellationRequested;
        if (!await saved()) return staleNotice(ja, changed());
        const result = verifyGeometryConstConversionSemantics(
          { normalizedSource: source(), sourceRevision: authority.sourceRevision },
          authority.compiled, normalizedCaret, direction,normalizedOffsetFromRaw(raw,anchor)
        );
        if (result.status !== "candidate") return await saved() ? coreNotice(direction, ja, result) : staleNotice(ja, changed());
        const exactTransport: RustEvaluationTransport = authority.currentNativeEvaluation
          ? async input => {
              if(!current())throw Error("Source conversion expired");
              const payload=authority.currentNativeEvaluation?.(input);
              if(!current())throw Error("Source conversion expired");
              return payload??transport(input);
            }
          : transport;
        const proof = verifyNativeEvaluation
          ? await proveGeometryConstConversion(result.change,exactTransport,current,(input,payload)=>current()&&
              (authority.currentNativeEvaluation?.(input)===payload||verifyNativeEvaluation(input,payload)),
              (verifyNativeSchedule||authority.currentNativeSchedule)?(input,payload)=>current()?(authority.currentNativeSchedule?.(input,payload)??verifyNativeSchedule?.(input,payload)):undefined:undefined)
          : await proveGeometryConstConversion(result.change,exactTransport,current);
        if (proof.status !== "proven") {
          if (proof.reason === "stale" || !await saved()) return staleNotice(ja, changed());
          if (proof.reason === "rust-unavailable") return { reason: proof.reason,
            message: ja ? "計算エンジンで変換結果を検証できませんでした。ソースは変更されていません。"
              : "The calculation engine could not verify the conversion. Source was not changed.",
            action: { kind: "retry", label: ja ? "再試行" : "Retry" } };
          if (proof.changed === true) return { reason: proof.reason, message: ja
            ? "変換によって図形の形状または計算結果が変化するため、変換を中止しました。"
            : "Conversion would change geometry or evaluation results. Conversion was stopped." };
          return unprovedNotice(ja, proof.reason);
        }
        if (!await saved()) return staleNotice(ja, changed());
        const edit = result.change.header;
        const range = vscodeRangeForNormalized(document, raw, edit);
        if (!current() || document.getText(range) !== edit.expectedText) return staleNotice(ja, changed());
        if (!await editor.edit(builder => builder.replace(range, edit.newText), { undoStopBefore: true, undoStopAfter: true })) {
          return staleNotice(ja, changed());
        }
      });
      if (!notice || lifecycle.cancelled() || latest !== request) return;
      const active = current();
      if (!active && notice.reason !== "stale") return;
      const validLocation = (location: NavigationEvidence) => {
        const index = location.statementIndex;
        const map = authority.compiled.statementMap;
        const normalized = source();
        const { from, to } = location.range;
        const statement = authority.compiled.statements[index];
        return location.sourceRevision === authority.sourceRevision && map?.sourceRevision === authority.sourceRevision &&
          map.statementIdByStatementIndex?.get(index) === location.statementId &&
          map.statementIndexByStatementId?.get(location.statementId) === index &&
          authority.compiled.spans.sourceMap.source === normalized &&
          statement?.physicalSpan.sourceRevision === authority.sourceRevision &&
          Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 0 && from < to && to <= normalized.length &&
          statement.physicalSpan.segments.some(segment => segment.from <= from && to <= segment.to) &&
          normalized.slice(from, to) === location.expectedText;
      };
      const action = active ? notice.action : undefined;
      if (!action || action.kind === "navigate" && !action.locations.every(validLocation)) { showPlain(notice); return; }
      // Do not hold the cancellable progress open for notification dismissal.
      void (async () => {
        if (await vscode.window.showInformationMessage(notice.message, action.label) !== action.label ||
            !await saved() || !current()) return;
        if (action.kind === "copy") {
          await vscode.env.clipboard.writeText(JSON.stringify({
            direction, reason: notice.reason, ...(notice.detail ? { category: notice.detail } : {})
          }));
          return;
        }
        if (action.kind === "retry") {
          await vscode.commands.executeCommand(geometryConstConversionCommands[direction], canvas?invocationContext:captured);
          return;
        }
        let target: (typeof action.locations)[number] | undefined = action.locations[0];
        if (action.locations.length > 1) {
          target = await nativeShowQuickPick(action.locations.map(item => ({
            ...item,
            description: `L${vscodeRangeForNormalized(document, raw, item.range).start.line + 1}`
          })), { placeHolder: ja ? "関連する変形操作を選択" : "Select a related transformation" });
          if (!target || !await saved()) return;
        }
        if (!target || !current() || !validLocation(target) || !action.locations.some(location =>
          location.statementId === target.statementId && location.range.from === target.range.from &&
          location.range.to === target.range.to && location.expectedText === target.expectedText)) return;
        const range = vscodeRangeForNormalized(document, raw, target.range);
        editor.selection = new vscode.Selection(range.start, range.end);
        editor.revealRange(range);
      })().catch(() => {});
    }
  ));
  return { dispose: () => { latest += 1; interactions.dispose(); commands.forEach(command => command.dispose()); } };
};
