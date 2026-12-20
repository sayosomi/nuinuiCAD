import * as vscode from "vscode";
import {
  planMoveElementReferenceProof,
  prepareStaticSegmentOrderChange,
  queryMoveElementDestinations,
  queryMoveElementSource,
  type MoveElementRefusal,
  type MoveElementRefusalDetail,
  type CompiledDslDocument
} from "@nuinuicad/nui-language";
import { applyLineSplices } from "@nuinuicad/nui-language/document";
import { projectEffectiveDrawableLayers } from "../../src/model/effectiveDrawableLayer";
import {
  currentCompiledSemanticSnapshotFor,
  type NuiLanguageAnalysisSession
} from "./languageAnalysisSession";
import { nativeShowQuickPick } from "./nativeQuickInput";
import { isWritableNuiSourceEditor } from "./sourceEditorAvailability";
import { normalizedOffsetFromRaw, normalizedSourceFor, rawOffsetFromNormalized } from "./sourceOffsetAdapter";
import { verifyStaticSegmentMove, type StaticSegmentFormalAuthority } from "./staticSegmentMoveCommandProof";
import type { RustEvaluationTransport } from "../../src/geometry/rustEvaluationRunner";
import { applySourceLineSplices } from "./textDocumentLineSplices";

export const VSCODE_MOVE_ELEMENT_TO_GROUP_COMMAND_ID = "nuinuiCAD.moveElementToGroup";
export const moveElementToGroupTitle = (language: string) =>
  language.toLowerCase().startsWith("ja") ? "別グループへ移動…" : "Move to Another Group…";

type MoveElementToGroupHost = {
  activeSourceEditor: () => vscode.TextEditor | undefined;
  languageAnalysisSessionFor: (document: vscode.TextDocument) => NuiLanguageAnalysisSession;
  displayLanguageFor: () => string;
  apply?: typeof applySourceLineSplices;
  transport?: RustEvaluationTransport;
  canProveCanvasOrder?: (document: vscode.TextDocument) => boolean;
  readModuleAuthority?: (document: vscode.TextDocument) => Promise<{
    compiled: CompiledDslDocument; sourceRevision: number; isCurrent: () => boolean; verify: () => Promise<boolean>;
    formal?: (candidate: CompiledDslDocument) => StaticSegmentFormalAuthority;
  } | null>;
};

const layerFor = (compiled: CompiledDslDocument, elementId: string) => {
  const data = compiled.document;
  return data && projectEffectiveDrawableLayers({
    elements: data.elements,
    assignmentByElementId: data.sourceLayerMembershipsByElementId ?? new Map()
  }).get(elementId);
};

export const registerVscodeMoveElementToGroupCommandFeature = ({
  activeSourceEditor,
  languageAnalysisSessionFor,
  displayLanguageFor,
  apply = applySourceLineSplices,
  readModuleAuthority,
  transport,
  canProveCanvasOrder
}: MoveElementToGroupHost): vscode.Disposable => {
  let running = false;
  return vscode.commands.registerCommand(VSCODE_MOVE_ELEMENT_TO_GROUP_COMMAND_ID, async () => {
    const editor = activeSourceEditor();
    if (!isWritableNuiSourceEditor(editor) || editor.selections.length !== 1 || running) return;
    const ja = displayLanguageFor().toLowerCase().startsWith("ja");
    const warn = (en: string, jp: string) => { void vscode.window.showWarningMessage(`nuinuiCAD: ${ja ? jp : en}`); };
    const stale = () => warn("Source changed. Nothing was moved.", "Sourceが変更されました。何も移動していません。");
    if (!editor.selection.isEmpty) {
      warn("Place the caret on one drawable declaration.", "図形の宣言1つにカーソルを置いてください。");
      return;
    }
    running = true;
    // Only the new native order-proof path needs this extra observation.
    // Keep the existing Source move path independent of Canvas/tab authority.
    const tabs = transport && canProveCanvasOrder && readModuleAuthority ? vscode.window.tabGroups : undefined;
    const initialGroup = tabs?.activeTabGroup;
    const initialTab = initialGroup?.activeTab;
    let departed = false;
    let selectionChanged = false;
    const selectionAtInvocation = editor.selection;
    const observe = () => {
      if (activeSourceEditor() !== editor || tabs?.activeTabGroup !== initialGroup ||
          initialGroup?.activeTab !== initialTab) departed = true;
    };
    const focusObservers = tabs && initialGroup ? [
      vscode.window.onDidChangeActiveTextEditor(observe),
      vscode.window.onDidChangeTextEditorSelection(event => {
        if (event.textEditor === editor && (event.selections.length !== 1 || !event.selections[0]?.isEmpty ||
            event.selections[0].active.line !== selectionAtInvocation.active.line ||
            event.selections[0].active.character !== selectionAtInvocation.active.character)) selectionChanged = true;
      }),
      tabs.onDidChangeTabs(observe),
      tabs.onDidChangeTabGroups(observe)
    ] : [];
    try {
      const document = editor.document;
      const version = document.version;
      const uri = document.uri.toString();
      const raw = document.getText();
      const caret = normalizedOffsetFromRaw(raw, document.offsetAt(editor.selection.active));
      const session = languageAnalysisSessionFor(document);
      if (session.getSource() !== raw) session.replaceSource(raw);
      const localRevision = session.getSourceRevision();
      let source = { normalizedSource: normalizedSourceFor(raw), sourceRevision: localRevision };
      let compiled = currentCompiledSemanticSnapshotFor(session, source)?.compiled;
      let target = compiled && queryMoveElementSource(source, compiled, caret);
      const moduleAuthority = !target && readModuleAuthority ? await readModuleAuthority(document) : null;
      if (moduleAuthority) {
        source = { ...source, sourceRevision: moduleAuthority.sourceRevision };
        compiled = moduleAuthority.compiled;
        const moduleTarget = queryMoveElementSource(source, compiled, caret);
        target = moduleTarget?.module ? moduleTarget : undefined;
      }
      const current = () => activeSourceEditor() === editor && isWritableNuiSourceEditor(editor) &&
        editor.document === document && document.uri.toString() === uri && !document.isClosed &&
        document.version === version && document.getText() === raw && session.getSourceRevision() === localRevision &&
        session.getSource() === raw && (moduleAuthority ? moduleAuthority.isCurrent()
          : currentCompiledSemanticSnapshotFor(session, source)?.compiled === compiled);
      if (!current()) return stale();
      if (!compiled || !target) {
        warn("No editable ordinary drawable declaration was proven at the caret.", "カーソル位置で移動できる通常の図形宣言を確認できませんでした。");
        return;
      }
      const warnRefusal = (refusal?: MoveElementRefusal, detail?: MoveElementRefusalDetail, parent?: string) => {
        if (refusal === "stale") return stale();
        if (detail) {
          const position = document.positionAt(rawOffsetFromNormalized(raw, detail.from));
          const line = position.line + 1;
          const column = position.character + 1;
          if (detail.kind === "segment-order-proof") {
            const reasons = {
              scope: ["This declaration or destination is not a supported static sibling Group move.", "この宣言または移動先は静的な兄弟グループ間の対応範囲外です。"],
              graph: ["The saved dependencies could not be matched.", "保存済みの依存を照合できません。"],
              occurrence: ["The same instantiated figures could not be located.", "同じ実体の図形を特定できません。"],
              "execution-order": ["The instance execution order would change beyond the moved segment.", "線分以外の実体の実行順を維持できません。"],
              "stage-producer": ["A transformation stage or its producing operation could not be preserved.", "加工段階またはその段階を作る操作を維持できません。"],
              dependency: ["A dependency or the order it reads and writes geometry could not be preserved.", "依存関係、または図形の読み書き順を維持できません。"]
            } as const;
            const [en, jp] = reasons[detail.reason];
            warn(`Cannot move “${detail.label}” (line ${line}, column ${column}). ${en} Nothing was changed.`,
              `「${detail.label}」（${line}行${column}列）を移動できません。${jp}変更はありません。`);
          } else if (detail.kind === "compound-point-argument") {
            warn(
              `The argument “${detail.label}” (line ${line}, column ${column}) uses the moved point in an expression. Only a standalone point reference can be rewritten. Nothing was changed.`,
              `引数「${detail.label}」（${line}行${column}列）は移動する点を含む式です。点の参照を単独で指定した場合にのみ書き換えられます。 変更はありません。`
            );
          } else if (detail.kind === "point-argument") {
            warn(
              `The point argument “${detail.label}” (line ${line}, column ${column}) could not be rewritten safely. Nothing was changed.`,
              `点の引数「${detail.label}」（${line}行${column}列）を安全に書き換えられませんでした。 変更はありません。`
            );
          } else {
            warn(
              `The public point reference at line ${line}, column ${column} could not be rewritten safely. Nothing was changed.`,
              `${line}行${column}列の公開点の参照を安全に書き換えられませんでした。 変更はありません。`
            );
          }
          return;
        }
        const why: Record<Exclude<MoveElementRefusal, "stale">, readonly [string, string]> = {
          collision: ["The destination already has a declaration with this name.", "移動先に同じ名前の宣言があります。"],
          "source-boundary": ["The declaration could not be moved as a single Source block.", "宣言をひとつのSourceブロックとして移動できません。"],
          reference: ["A reference could not be kept bound to its original declaration.", "参照先を元の宣言のまま維持できません。"],
          "drawing-gate": ["The move could not preserve visibility, enabled state, or an explicit Style or Layer.", "表示・有効状態、または明示したStyle・Layerを維持できません。"],
          "module-execution": ["The move could not preserve the Module instances or their execution order.", "Moduleのインスタンス、またはその実行順を維持できませんでした。"],
          "dependent-operation": ["A dependent operation could not be preserved.", "依存する処理を移動後も維持できません。"],
          diagnostic: ["An affected Source site has a diagnostic, or an existing diagnostic would change.", "影響範囲に診断があるか、移動すると既存の診断が変わります。"]
        };
        const [en, jp] = why[refusal ?? "reference"];
        warn(
          `${parent ? `Module body after “${parent}”: ` : ""}${en} Nothing was changed.`,
          `${parent ? `「${parent}」の直後のModule本体: ` : ""}${jp} 変更はありません。`
        );
      };
      let liftRefusal: { parent: string; reason: MoveElementRefusal; detail?: MoveElementRefusalDetail } | undefined;
      const choices = queryMoveElementDestinations(compiled, target, (parent, reason, detail) => {
        liftRefusal = { parent, reason, detail };
      }).map(destination => ({
        destination,
        label: destination.path.length ? destination.path.join(" › ")
          : destination.afterParent ? (ja ? `Module本体（「${destination.afterParent}」の直後）` : `Module body (after “${destination.afterParent}”)`)
          : destination.moduleBody ? (ja ? "Module本体（グループ外）" : "Module body (outside groups)")
          : ja ? "ルート（グループ外）" : "Root (outside groups)"
      }));
      if (!choices.length) {
        if (liftRefusal) return warnRefusal(liftRefusal.reason, liftRefusal.detail, liftRefusal.parent);
        if (target.subtreeStatementIndices) {
          warn("There is no eligible preceding sibling Group or verified Module body position after the parent. Nothing was moved.",
            "直前の兄弟グループか、親の直後のModule本体に、安全な移動先を確認できませんでした。変更はありません。");
        } else {
          warn("There is no other ordinary group in this file.", "このファイルに別の移動先グループはありません。");
        }
        return;
      }
      const picked = await nativeShowQuickPick(choices, {
        placeHolder: ja ? "移動先のグループを選ぶ" : "Choose the destination group"
      });
      if (!picked) return;
      if (!choices.includes(picked) || !current() || (moduleAuthority && !await moduleAuthority.verify()) || !current()) return stale();
      let refusal: MoveElementRefusal | undefined;
      let detail: MoveElementRefusalDetail | undefined;
      const ordinary = planMoveElementReferenceProof(source, compiled, target, picked.destination.id, (reason, site) => {
        refusal = reason;
        detail = site;
      });
      const orderChange = tabs && initialGroup && !ordinary && refusal === "module-execution" && picked.destination.id !== null &&
        moduleAuthority?.formal && transport && canProveCanvasOrder?.(document)
        ? prepareStaticSegmentOrderChange(source, compiled, target, picked.destination.id, (reason, site) => {
          refusal = reason;
          detail = site;
        }) : null;
      const plan = ordinary ?? orderChange;
      if (!plan) return warnRefusal(refusal, detail);
      const orderCurrent = () => {
        observe();
        return !departed && !selectionChanged && current() && editor.selections.length === 1 && editor.selection.isEmpty &&
          normalizedOffsetFromRaw(raw, document.offsetAt(editor.selection.active)) === caret &&
          canProveCanvasOrder?.(document) === true;
      };
      if (orderChange) {
        const proof = await verifyStaticSegmentMove(orderChange, transport!, orderCurrent, moduleAuthority!.formal!(orderChange.candidate));
        if (proof.kind === "rejected") {
          if (proof.stage === "stale") return stale();
          const reasons = {
            runtime: ["a calculation, transformation stage, or presentation could not be preserved", "計算結果・加工段階・表示設定のいずれかを維持できません"],
            canvas: ["the affected Canvas figures or their order could not be verified", "Canvasで影響を受ける図形やその順序を確認できません"],
            output: ["the SVG or print result could not be verified", "SVG・印刷の結果を維持できることを確認できません"]
          } as const;
          const [en, jp] = reasons[proof.stage];
          const name = compiled.statements[target.statementIndex]?.name ?? "";
          warn(`Cannot move “${name}”: ${en}. Nothing was changed.`, `「${name}」を移動できません。${jp}。変更はありません。`);
          return;
        }
        if (!orderCurrent() || !await moduleAuthority!.verify() || !orderCurrent()) return stale();
        if (proof.canvas.length || proof.formal.length) {
          const proceed = ja ? "順序の変更を確認して移動" : "Move with these order changes";
          const lines = [
            ...proof.canvas.map(({ front, back, layers, fillCanAffectOverlap }) => ja
              ? `Canvas：${front} が ${back} より手前（両方が表示され、重なった場合。レイヤー：${layers.join("、")}${fillCanAffectOverlap ? "。塗り表示にも依存" : ""}）`
              : `Canvas: ${front} in front of ${back} if both are visible and overlap. Layers: ${layers.join(", ")}${fillCanAffectOverlap ? "; also depends on fill display" : ""}.`),
            ...proof.formal.map(({ front, back, kind, outputName, placement }) => ja
              ? `${kind === "svg" ? "SVG" : "印刷"} ${outputName} / ${placement}：${front} が ${back} より手前（重なった場合）`
              : `${kind === "svg" ? "SVG" : "Print"} ${outputName} / ${placement}: ${front} in front of ${back} if they overlap.`)
          ];
          if (proof.canvas.length) lines.push(ja
            ? "通常の選択では、同じ種類の当たり方で両方が候補に入る場合に順序が変わります。候補に入るかは縮尺とクリック位置で変わります。"
            : "For normal selection, priority can change when both are candidates in the same hit category. Candidacy depends on zoom and pointer position.");
          lines.push(ja
            ? "確認範囲：このソースの実体とその保存済み依存に基づく Canvas・正式出力。他のファイルからこの Module を読み込む実体は未確認です。"
            : "Checked scope: instances, saved dependencies, Canvas and formal outputs of this Source. Unchecked: other files that import this Module.");
          const answer = await vscode.window.showWarningMessage(
            ja ? "図形が重なった場合の前後が変わります。" : "If these figures overlap, their front-to-back order changes.",
            { modal: true, detail: lines.join("\n") }, proceed
          );
          if (answer !== proceed) return;
        }
        if (!orderCurrent() || !await moduleAuthority!.verify() || !orderCurrent()) return stale();
      }
      const runtimeIds = target.runtimeElementIds ?? [target.elementId];
      const layersBefore = runtimeIds.map(id => layerFor(compiled!, id));
      const layersAfter = runtimeIds.map(id => layerFor(plan.candidate, id));
      const differing = layersBefore.flatMap((before, index) => {
        const after = layersAfter[index];
        return before && after && before.layerIdentity !== after.layerIdentity ? [{ before, after }] : [];
      });
      const first = differing[0];
      if (!layersBefore.every(Boolean) || !layersAfter.every(Boolean) || differing.some(pair =>
          pair.before.layerIdentity !== first?.before.layerIdentity || pair.after.layerIdentity !== first?.after.layerIdentity)) {
        warn("The effective Layer could not be verified. Nothing was changed.", "適用されるレイヤーを確認できませんでした。変更はありません。");
        return;
      }
      if (first && orderChange) return warnRefusal("drawing-gate");
      if (first) {
        const { before: layerBefore, after: layerAfter } = first;
        const proceed = ja ? "移動する" : "Move";
        const answer = await vscode.window.showWarningMessage(
          ja ? `移動するとレイヤーが「${layerBefore.layerName}」から「${layerAfter.layerName}」に変わります。`
            : `The Layer will change from “${layerBefore.layerName}” to “${layerAfter.layerName}”.`,
          { modal: true }, proceed
        );
        if (answer !== proceed) return;
      }
      if (!current() || (moduleAuthority && !await moduleAuthority.verify()) || !current()) return stale();
      if (orderChange && !orderCurrent()) return stale();
      const expected = applyLineSplices(raw, plan.splices);
      if (normalizedSourceFor(expected) !== plan.candidateSource.normalizedSource) return stale();
      if (!(await apply(editor, version, raw, plan.splices, expected))) return stale();
    } finally {
      for (const observer of focusObservers) observer?.dispose();
      running = false;
    }
  });
};
