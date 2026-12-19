import * as vscode from "vscode";
import {
  planMoveElementReferenceProof,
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
import { applySourceLineSplices } from "./textDocumentLineSplices";

export const VSCODE_MOVE_ELEMENT_TO_GROUP_COMMAND_ID = "nuinuiCAD.moveElementToGroup";
export const moveElementToGroupTitle = (language: string) =>
  language.toLowerCase().startsWith("ja") ? "別グループへ移動…" : "Move to Another Group…";

type MoveElementToGroupHost = {
  activeSourceEditor: () => vscode.TextEditor | undefined;
  languageAnalysisSessionFor: (document: vscode.TextDocument) => NuiLanguageAnalysisSession;
  displayLanguageFor: () => string;
  apply?: typeof applySourceLineSplices;
  readModuleAuthority?: (document: vscode.TextDocument) => Promise<{
    compiled: CompiledDslDocument; sourceRevision: number; isCurrent: () => boolean; verify: () => Promise<boolean>;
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
  readModuleAuthority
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
          if (detail.kind === "compound-point-argument") {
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
      const plan = planMoveElementReferenceProof(source, compiled, target, picked.destination.id, (reason, site) => {
        refusal = reason;
        detail = site;
      });
      if (!plan) return warnRefusal(refusal, detail);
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
      const expected = applyLineSplices(raw, plan.splices);
      if (normalizedSourceFor(expected) !== plan.candidateSource.normalizedSource) return stale();
      if (!(await apply(editor, version, raw, plan.splices, expected))) return stale();
    } finally {
      running = false;
    }
  });
};
