import { staticSegmentMoveConfirmation } from "./staticSegmentMoveConfirmation";
import * as vscode from "vscode";
import {
  authoredFromDrawable,
  authoredStatementIdentityAt,
  planMoveElementReferenceProof,
  prepareStaticSegmentOrderChange,
  queryMoveElementDestinations,
  queryMoveElementSource,
  type MoveElementDestination,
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
import { createSourceRefactorInteractionEpoch } from "./sourceRefactorInteractionEpoch";

export const VSCODE_MOVE_ELEMENT_TO_GROUP_COMMAND_ID = "nuinuiCAD.moveElementToGroup";
export const moveElementToGroupTitle = (language: string) =>
  language.toLowerCase().startsWith("ja") ? "別の名前空間へ移動…" : "Move to Another Namespace…";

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

const layersFor = (compiled: CompiledDslDocument) => {
  const data = compiled.document;
  return data && projectEffectiveDrawableLayers({
    elements: data.elements,
    assignmentByElementId: data.sourceLayerMembershipsByElementId ?? new Map()
  });
};

const movedDeclarationNameOffset = (compiled: CompiledDslDocument, statementId: string,
  normalizedSource: string): number | undefined => {
  const map = compiled.statementMap;
  const index = map?.statementIndexByStatementId?.get(statementId);
  if (!map || index === undefined || map.statementIdByStatementIndex?.get(index) !== statementId ||
      compiled.spans.sourceMap.source !== normalizedSource) return undefined;
  const identity = authoredStatementIdentityAt(compiled, index);
  const statement = compiled.statements[index];
  const span = statement?.namePhysicalSpan;
  if (identity.status !== "ready" || identity.statementId !== statementId || !statement.name ||
      !span || span.sourceRevision !== map.sourceRevision || span.segments.length !== 1) return undefined;
  const { from, to } = span.segments[0]!;
  return Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 0 && to > from && to <= normalizedSource.length &&
    normalizedSource.slice(from, to) === statement.name ? from : undefined;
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
    const document = editor.document;
    const version = document.version;
    const uri = document.uri.toString();
    const raw = document.getText();
    const caret = normalizedOffsetFromRaw(raw, document.offsetAt(editor.selection.active));
    const tabs = vscode.window.tabGroups;
    const initialGroup = tabs?.activeTabGroup;
    const initialTab = initialGroup?.activeTab;
    let departed = false;
    const { line, character } = editor.selection.active;
    const originalSelection = (selections: readonly vscode.Selection[]) => selections.length === 1 &&
      selections[0]?.isEmpty && selections[0].active.line === line && selections[0].active.character === character;
    let applying: { expected: string; version: number } | undefined;
    const observe = () => {
      if (activeSourceEditor() !== editor || tabs?.activeTabGroup !== initialGroup ||
          initialGroup?.activeTab !== initialTab) departed = true;
    };
    const interactions = createSourceRefactorInteractionEpoch(activeSourceEditor, event => {
      if (!applying) return !originalSelection(event.selections);
      // Native edit-driven selection updates have no explicit selection
      // change kind. Only accept one at the exact committed source/version;
      // keyboard, mouse or command selection is a new interaction.
      return event.kind !== undefined || event.selections.length !== 1 || !event.selections[0]?.isEmpty ||
        document.version !== applying.version || document.getText() !== applying.expected;
    });
    const interaction = interactions.capture();
    const focusObservers = tabs && initialGroup ? [tabs.onDidChangeTabs(observe), tabs.onDidChangeTabGroups(observe)] : [];
    const sameEditor = () => {
      observe();
      return !departed && interactions.isCurrent(interaction) && activeSourceEditor() === editor && isWritableNuiSourceEditor(editor) &&
        editor.document === document && document.uri.toString() === uri && !document.isClosed;
    };
    try {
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
      const current = () => sameEditor() && originalSelection(editor.selections) &&
        editor.selection.isEmpty && editor.selection.active.line === line && editor.selection.active.character === character &&
        document.version === version && document.getText() === raw && session.getSourceRevision() === localRevision &&
        session.getSource() === raw && (moduleAuthority ? moduleAuthority.isCurrent()
          : currentCompiledSemanticSnapshotFor(session, source)?.compiled === compiled);
      if (!current()) return stale();
      if (!compiled || !target) {
        warn("No editable ordinary drawable declaration was proven at the caret.", "カーソル位置で移動できる通常の図形宣言を確認できませんでした。");
        return;
      }
      const warnRefusal = (refusal?: MoveElementRefusal, detail?: MoveElementRefusalDetail, destination?: MoveElementDestination) => {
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
              "execution-order": ["The instance execution order would change beyond the moved drawable.", "移動対象以外の実体の実行順を維持できません。"],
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
        const parent = destination?.id === null ? destination.afterParent : undefined;
        const path = destination?.path.join(" › ");
        warn(
          `${parent ? `Module body after “${parent}”: ` : path ? `Namespace “${path}”: ` : ""}${en} Nothing was changed.`,
          `${parent ? `「${parent}」の直後のModule本体: ` : path ? `名前空間「${path}」: ` : ""}${jp} 変更はありません。`
        );
      };
      type DestinationRefusal = { destination: MoveElementDestination; reason: MoveElementRefusal; detail?: MoveElementRefusalDetail };
      type MoveChoice = { destination: MoveElementDestination; label: string; description?: string; refusal?: DestinationRefusal };
      const unavailable: DestinationRefusal[] = [];
      const fromMove = authoredFromDrawable(compiled.statements[target.statementIndex]!);
      const destinationLabel = (destination: MoveElementDestination) =>
        destination.path.length ? destination.path.join(" › ")
          : destination.afterParent ? (ja ? `Module本体（「${destination.afterParent}」の直後）` : `Module body (after “${destination.afterParent}”)`)
          : destination.moduleBody ? (ja ? "Module本体（名前空間外）" : "Module body (outside namespaces)")
          : ja ? "ルート（名前空間外）" : "Root (outside namespaces)";
      let destinationRefusal: { destination: MoveElementDestination; reason: MoveElementRefusal; detail?: MoveElementRefusalDetail } | undefined;
      const refusalPriority = (destination: MoveElementDestination, reason: MoveElementRefusal) =>
        destination.id === null && destination.afterParent ? 3
          : reason === "source-boundary" ? 0 : destination.id !== null ? 2 : 1;
      const choices: MoveChoice[] = queryMoveElementDestinations(compiled, target, (destination, reason, detail) => {
        // A concrete named destination reason is more actionable than a
        // speculative non-adjacent insertion boundary. Preserve the explicit
        // Module-body lift refusal before other candidates.
        const priority = refusalPriority(destination, reason);
        if (fromMove && destination.id !== null && reason !== "source-boundary" && reason !== "stale") {
          unavailable.push({ destination, reason, detail });
        }
        if (priority > 0 && (!destinationRefusal || priority > refusalPriority(destinationRefusal.destination, destinationRefusal.reason))) {
          destinationRefusal = { destination, reason, detail };
        }
      }).map(destination => ({ destination, label: destinationLabel(destination) }));
      if (!choices.length) {
        if (destinationRefusal) return warnRefusal(destinationRefusal.reason, destinationRefusal.detail, destinationRefusal.destination);
        if (target.subtreeStatementIndices) {
          warn("No namespace destination preserves the execution order and reference meaning. Nothing was moved.",
            "実行順と参照先を維持できる名前空間の移動先がありません。変更はありません。");
        } else {
          warn("There is no other namespace in this file.", "このファイルに別の移動先名前空間はありません。");
        }
        return;
      }
      // Keep a rejected authored-from destination explainable without ever
      // letting it enter the write transaction.
      choices.push(...unavailable.map(refusal => ({
        destination: refusal.destination, label: destinationLabel(refusal.destination),
        description: ja ? "移動不可" : "Unavailable", refusal
      })));
      const picked = await nativeShowQuickPick(choices, {
        placeHolder: ja ? "移動先の名前空間を選ぶ" : "Choose the destination namespace"
      });
      if (!picked) return;
      if (!choices.includes(picked) || !current() || (moduleAuthority && !await moduleAuthority.verify()) || !current()) return stale();
      if (picked.refusal) return warnRefusal(picked.refusal.reason, picked.refusal.detail, picked.destination);
      let refusal: MoveElementRefusal | undefined;
      let detail: MoveElementRefusalDetail | undefined;
      const ordinary = planMoveElementReferenceProof(source, compiled, target, picked.destination.id, (reason, site) => {
        refusal = reason;
        detail = site;
      });
      const orderChange = tabs && initialGroup && !ordinary && picked.destination.id !== null &&
        moduleAuthority?.formal && transport && canProveCanvasOrder?.(document)
        ? prepareStaticSegmentOrderChange(source, compiled, target, picked.destination.id, (reason, site) => {
          refusal = reason;
          detail = site;
        }) : null;
      const plan = ordinary ?? orderChange;
      if (!plan) return warnRefusal(refusal, detail);
      const orderCurrent = () => current() && canProveCanvasOrder?.(document) === true;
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
        // Authored from() moves have already proved that only drawing
        // order changes. Do not interrupt the explicit destination choice.
        if (!fromMove && (proof.canvas.length || proof.formal.length)) {
          const proceed = ja ? "順序の変更を確認して移動" : "Move with these order changes";
          const confirmation = staticSegmentMoveConfirmation(proof.canvas, proof.formal, ja);
          const answer = await vscode.window.showWarningMessage(
            confirmation.message, { modal: true, detail: confirmation.detail }, proceed
          );
          if (answer !== proceed) return;
        }
        if (!orderCurrent() || !await moduleAuthority!.verify() || !orderCurrent()) return stale();
      }
      const runtimeIds = target.runtimeElementIds ?? [target.elementId];
      const layersBefore = layersFor(compiled);
      const layersAfter = layersFor(plan.candidate);
      if (!runtimeIds.length || runtimeIds.some(id => {
        const before = layersBefore?.get(id), after = layersAfter?.get(id);
        return !before || !after || before.layerIdentity !== after.layerIdentity ||
          before.layerDocumentId !== after.layerDocumentId ||
          JSON.stringify(before.ownerInstancePath) !== JSON.stringify(after.ownerInstancePath);
      })) return warnRefusal("drawing-gate");
      if (!current() || (moduleAuthority && !await moduleAuthority.verify()) || !current()) return stale();
      if (orderChange && !orderCurrent()) return stale();
      const expected = applyLineSplices(raw, plan.splices);
      if (normalizedSourceFor(expected) !== plan.candidateSource.normalizedSource) return stale();
      const offset = movedDeclarationNameOffset(plan.candidate, target.statementId, plan.candidateSource.normalizedSource);
      if (offset === undefined) return warnRefusal("source-boundary");
      applying = { expected, version: version + 1 };
      if (!(await apply(editor, version, raw, plan.splices, expected))) return stale();
      // The native edit has succeeded. A stale navigation must never roll it
      // back or overwrite a newer editor/selection/Source interaction.
      if (!sameEditor() || document.version !== applying.version || document.getText() !== expected ||
          editor.selections.length !== 1 || !editor.selection.isEmpty) return;
      const position = document.positionAt(rawOffsetFromNormalized(expected, offset));
      editor.selection = new vscode.Selection(position, position);
      editor.revealRange(new vscode.Range(position, position));
    } finally {
      interactions.dispose();
      for (const observer of focusObservers) observer?.dispose();
      running = false;
    }
  });
};
