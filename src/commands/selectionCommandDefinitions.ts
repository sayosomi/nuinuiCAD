import { useCadDocumentStore } from "../state/cadDocumentStore";
import { useCadUiStore } from "../state/cadUiStore";
import { moveBezierHandleByDelta, movePointElementByDelta } from "./geometryEditCommands";
import { getSelectedElement, getSelectedElementIds, refuseCanvasSelectionMutation } from "./commandRuntime";
import {
  addConditionalGroup,
  addElseBranchToSelectedConditionalGroup,
  deleteElseBranchFromSelectedConditionalGroup,
  wrapSelectedElementsInConditionalGroup
} from "./conditionalGroupCommands";
import {
  addForGroup,
  toggleSelectedForGroupGenerated,
  wrapSelectedElementsInForGroup
} from "./forGroupCommands";
import {
  extendSelectionByOffset,
  clearCanvasSelection,
  groupSelectedElements,
  indentSelectedElements,
  moveElementToInsertionIndex,
  moveSelectedElementsByOffset,
  moveEvaluationDividerByOffset,
  moveEvaluationDividerToEnd,
  moveEvaluationDividerToSelectedElement,
  outdentSelectedElements,
  selectAllElements,
  selectElement,
  selectElementByOffset,
  selectInstance,
  selectParentGroup,
  setEvaluationLimitIndex,
  cycleElementActivity,
  setElementActivity,
  setElementsActivity,
  toggleGroupExpanded,
  ungroupSelectedGroup
} from "./selectionCommands";
import { addContainer } from "./containerCreation";
import type { Command, CommandContext, CommandId } from "./commandTypes";
import { applyCreationPlacement, creationPlacementForTarget } from "../model/elementCreationPlacement";
import { createCadElement } from "@nuinuicad/nui-language";
import { setParameterValue } from "@nuinuicad/nui-language";
import { commitSourceCreationInsertion } from "./sourceCreationCommit";
import { resolveSourceCreationInsertion } from "./sourceCreationInsertion";
import { NEW_DOCUMENT_DSL_MAJOR_VERSION } from "@nuinuicad/nui-language";

const reverseEligible = () => {
  const selected = getSelectedElement();
  if (!selected || getSelectedElementIds().length !== 1) return null;
  if (![
    "line", "angleLengthLine", "arcLine", "threePointArcLine", "cornerRadiusArcLine",
    "bezierCurve", "offsetLine", "joinedPath", "polyline", "splitLine", "copyLine", "symmetricCopyLine"
  ].includes(selected.type)) return null;
  return selected;
};

/** Inserts a `reverse(target: …)` element immediately after the selected
 * line, through the same source-backed creation path every other element
 * creation command uses (see containerCreation.ts's addContainer) - no
 * hand-written statement text. A reversal inside a forGroup is a normal
 * element there like any other; pathReverseEvaluator.ts (TS) &&
 * path_reverse_evaluator.rs (Rust) reject it at evaluation time when the
 * target is outside any forGroup that contains the reverse statement.
 * A target inside all of the reverse statement's enclosing forGroups remains
 * valid, including a target declared in the same nested loop. */
const insertReverseAfterSelectedPath = () => {
  if (refuseCanvasSelectionMutation()) return false;
  const selected = reverseEligible();
  const document = useCadDocumentStore.getState();
  if (!selected || document.doc.majorVersion !== NEW_DOCUMENT_DSL_MAJOR_VERSION || document.docText !== document.sourceText) {
    useCadUiStore.getState().setCommandErrorMessage("nui 1 の線を1件選択してから実行してください。");
    return false;
  }
  const sourceResolution = resolveSourceCreationInsertion({
    cursor: {
      sourceRevision: document.sourceRevision,
      line: 0,
      lineCount: document.sourceText.split("\n").length,
      elementId: selected.id
    },
    sourceRevision: document.sourceRevision,
    elements: document.elements,
    statementMap: document.doc.statementMap
  });
  if (sourceResolution.kind !== "safe") {
    useCadUiStore.getState().setCommandErrorMessage("反転の挿入位置を特定できませんでした。");
    return false;
  }
  const sourceInsertion = sourceResolution.insertion;
  const placement = creationPlacementForTarget(document.elements, sourceInsertion.insertionTarget, document.evaluationLimitIndex);
  const reversal = applyCreationPlacement(
    setParameterValue(
      createCadElement("pathReverse", document.elements, { referenceElements: placement.referenceElements }),
      "targetLineId",
      selected.id
    ),
    placement
  );
  const sourceCommit = commitSourceCreationInsertion({
    elements: document.elements,
    insertionIndex: placement.insertionIndex,
    insertedElements: [reversal],
    sourceInsertionLine: sourceInsertion.sourceInsertionLine
  });
  if (sourceCommit.result.status !== "applied" || !sourceCommit.selectedElementId) {
    useCadUiStore.getState().setCommandErrorMessage("反転の挿入に失敗しました。");
    return false;
  }
  useCadUiStore.getState().applySelection(useCadDocumentStore.getState().elements, {
    selectedElementId: sourceCommit.selectedElementId,
    selectedElementIds: sourceCommit.insertedElementIds,
    selectionAnchorElementId: sourceCommit.selectedElementId
  });
  useCadUiStore.getState().setCommandErrorMessage(null);
  return true;
};

const selectedRenameTargetId = () => {
  const selectedIds = getSelectedElementIds();
  if (selectedIds.length !== 1) return null;
  const targetId = selectedIds[0];
  return useCadDocumentStore.getState().elements.some((element) => element.id === targetId)
    ? targetId
    : null;
};

const openRenameElementPrompt = () => {
  if (refuseCanvasSelectionMutation()) return false;
  const targetId = selectedRenameTargetId();
  if (!targetId) {
    useCadUiStore.getState().setCommandErrorMessage(
      getSelectedElementIds().length === 1
        ? "リネーム対象の要素が見つかりません。もう一度選択してください。"
        : "リネームする要素を1件だけ選択してください。"
    );
    return false;
  }
  useCadUiStore.setState({
    renameElementPromptTargetId: targetId,
    commandErrorMessage: null,
  });
  return true;
};

/**
 * F2 dispatch entry point. A typed binding under the Source Editor cursor
 * (declaration/reference/set target/template hole - see
 * typedRenameTargetAtCursor.ts) takes priority over CAD element selection,
 * since the cursor is the more specific signal of what the user is renaming;
 * a typed target only ever comes from `context.currentCursorTypedRenameTargetBindingId`,
 * which is null whenever the cursor is not on a typed construct at all, so
 * ordinary CAD element rename (via Canvas selection || a Source Editor
 * cursor parked on an element statement) is completely unaffected.
 */
const openRenameSelectedElementPrompt = (context?: CommandContext) => {
  const moduleResolution = context?.currentCursorModuleSemanticResolution?.();
  if (moduleResolution?.kind === "stale") {
    useCadUiStore.getState().setCommandErrorMessage(moduleResolution.message);
    return true;
  }
  const resolvedModuleTarget = moduleResolution?.kind === "target" ? moduleResolution.target : null;
  if (resolvedModuleTarget) {
    if (resolvedModuleTarget.kind === "documentBinding") {
      useCadUiStore.setState({ renameTypedBindingPromptTargetId: resolvedModuleTarget.bindingId, commandErrorMessage: null });
      return true;
    }
    if (resolvedModuleTarget.kind === "moduleElementLocalVariable" || resolvedModuleTarget.kind === "moduleIteration") {
      useCadUiStore.getState().setCommandErrorMessage("このModuleのlocal/iteration symbolは安全なリネーム対象として確定できません。");
      return true;
    }
    useCadUiStore.setState({ renameModuleSemanticPromptTarget: resolvedModuleTarget, commandErrorMessage: null });
    return true;
  }
  const moduleTarget = context?.currentCursorModuleSemanticTarget?.();
  if (moduleTarget) {
    if (moduleTarget.kind === "documentBinding") {
      useCadUiStore.setState({
        renameTypedBindingPromptTargetId: moduleTarget.bindingId,
        commandErrorMessage: null,
      });
      return true;
    }
    if (moduleTarget.kind === "moduleElementLocalVariable" || moduleTarget.kind === "moduleIteration") {
      useCadUiStore.getState().setCommandErrorMessage("このModuleのlocal/iteration symbolは安全なリネーム対象として確定できません。");
      return true;
    }
    useCadUiStore.setState({
      renameModuleSemanticPromptTarget: moduleTarget,
      commandErrorMessage: null,
    });
    return true;
  }
  const typedBindingId = context?.currentCursorTypedRenameTargetBindingId?.();
  if (typedBindingId) {
    useCadUiStore.setState({
      renameTypedBindingPromptTargetId: typedBindingId,
      commandErrorMessage: null,
    });
    return true;
  }
  return openRenameElementPrompt();
};

export const selectionCommandDefinitions = {
  reverseSelectedPath: {
    id: "reverseSelectedPath",
    label: "選択中の線を反転",
    run: insertReverseAfterSelectedPath
  },
  selectElement: {
    id: "selectElement",
    label: "要素を選択",
    run: (context?) => {
      if (!context?.elementId) return;
      selectElement(context.elementId, context.selectionMode, context.recordSelectionHistory);
    }
  },
  selectInstance: {
    id: "selectInstance",
    label: "Select Instance",
    run: (context?) => context?.selectInstance?.() ?? selectInstance(context?.recordSelectionHistory)
  },
  clearCanvasSelection: {
    id: "clearCanvasSelection",
    label: "キャンバス選択を解除",
    run: (context?) => clearCanvasSelection(context?.recordSelectionHistory)
  },
  selectAllElements: {
    id: "selectAllElements",
    label: "すべての要素を選択",
    run: (context?) => selectAllElements(context?.recordSelectionHistory)
  },
  selectNextElement: {
    id: "selectNextElement",
    label: "次の要素を選択",
    run: (context?) => selectElementByOffset(1, context?.recordSelectionHistory)
  },
  selectPreviousElement: {
    id: "selectPreviousElement",
    label: "前の要素を選択",
    run: (context?) => selectElementByOffset(-1, context?.recordSelectionHistory)
  },
  extendSelectionToNextElement: {
    id: "extendSelectionToNextElement",
    label: "次の要素まで選択",
    run: (context?) => extendSelectionByOffset(1, context?.recordSelectionHistory)
  },
  extendSelectionToPreviousElement: {
    id: "extendSelectionToPreviousElement",
    label: "前の要素まで選択",
    run: (context?) => extendSelectionByOffset(-1, context?.recordSelectionHistory)
  },
  moveSelectedElementUp: {
    id: "moveSelectedElementUp",
    label: "選択要素を上へ",
    run: (context) => moveSelectedElementsByOffset(-1, context)
  },
  moveSelectedElementDown: {
    id: "moveSelectedElementDown",
    label: "選択要素を下へ",
    run: (context) => moveSelectedElementsByOffset(1, context)
  },
  moveElementToInsertionIndex: {
    id: "moveElementToInsertionIndex",
    label: "要素を指定位置へ移動",
    run: (context) => {
      if (!context?.elementId || context.insertionIndex === undefined) return;
      moveElementToInsertionIndex(
        context.elementId,
        context.insertionIndex,
        context.targetParentGroupId
      );
    }
  },
  setEvaluationLimitIndex: {
    id: "setEvaluationLimitIndex",
    label: "評価区切り線を移動",
    run: (context) => {
      if (context?.evaluationLimitIndex === undefined) return;
      setEvaluationLimitIndex(context.evaluationLimitIndex);
    }
  },
  renameSelectedElement: {
    id: "renameSelectedElement",
    label: "選択要素の名前を変更",
    flushPolicy: "editor-owned",
    run: (context) => openRenameSelectedElementPrompt(context)
  },
  moveEvaluationDividerUp: {
    id: "moveEvaluationDividerUp",
    label: "評価区切り線を上へ",
    run: () => moveEvaluationDividerByOffset(-1)
  },
  moveEvaluationDividerDown: {
    id: "moveEvaluationDividerDown",
    label: "評価区切り線を下へ",
    run: () => moveEvaluationDividerByOffset(1)
  },
  moveEvaluationDividerToSelectedElement: {
    id: "moveEvaluationDividerToSelectedElement",
    label: "評価区切り線を選択要素の下へ",
    run: () => moveEvaluationDividerToSelectedElement()
  },
  moveEvaluationDividerToEnd: {
    id: "moveEvaluationDividerToEnd",
    label: "評価区切り線を末尾へ",
    run: () => moveEvaluationDividerToEnd()
  },
  groupSelectedElements: {
    id: "groupSelectedElements",
    label: "選択要素をグループ化",
    run: (context) => groupSelectedElements(context)
  },
  addGroup: {
    id: "addGroup",
    label: "グループを追加",
    run: (context) => addContainer("group", context)
  },
  addConditionalGroup: {
    id: "addConditionalGroup",
    label: "ifブロックを追加",
    run: (context) => addConditionalGroup(context)
  },
  wrapSelectedElementsInConditionalGroup: {
    id: "wrapSelectedElementsInConditionalGroup",
    label: "選択範囲をifで囲む",
    run: (context) => wrapSelectedElementsInConditionalGroup(context)
  },
  addElseBranchToSelectedConditionalGroup: {
    id: "addElseBranchToSelectedConditionalGroup",
    label: "else枝を追加",
    run: () => addElseBranchToSelectedConditionalGroup()
  },
  deleteElseBranchFromSelectedConditionalGroup: {
    id: "deleteElseBranchFromSelectedConditionalGroup",
    label: "else枝を削除",
    run: () => deleteElseBranchFromSelectedConditionalGroup()
  },
  addForGroup: {
    id: "addForGroup",
    label: "forブロックを追加",
    run: (context) => addForGroup(context)
  },
  wrapSelectedElementsInForGroup: {
    id: "wrapSelectedElementsInForGroup",
    label: "選択範囲をforで囲む",
    run: (context) => wrapSelectedElementsInForGroup(context)
  },
  toggleSelectedForGroupGenerated: {
    id: "toggleSelectedForGroupGenerated",
    label: "for生成結果を表示/非表示",
    run: () => toggleSelectedForGroupGenerated()
  },
  ungroupSelectedGroup: {
    id: "ungroupSelectedGroup",
    label: "選択グループを解除",
    run: () => ungroupSelectedGroup()
  },
  toggleGroupExpanded: {
    id: "toggleGroupExpanded",
    label: "グループを開閉",
    run: (context) => toggleGroupExpanded(context?.elementId)
  },
  indentSelectedElements: {
    id: "indentSelectedElements",
    label: "選択要素をインデント",
    run: () => indentSelectedElements()
  },
  outdentSelectedElements: {
    id: "outdentSelectedElements",
    label: "選択要素をアウトデント",
    run: () => outdentSelectedElements()
  },
  selectParentGroup: {
    id: "selectParentGroup",
    label: "親グループを選択",
    run: () => selectParentGroup()
  },
  movePointElementByDelta: {
    id: "movePointElementByDelta",
    label: "点を移動",
    run: (context) => {
      if (!context) return;
      return movePointElementByDelta(context);
    }
  },
  moveBezierHandleByDelta: {
    id: "moveBezierHandleByDelta",
    label: "曲線ハンドルを移動",
    run: (context) => {
      if (!context) return;
      return moveBezierHandleByDelta(context);
    }
  },
  cycleElementActivity: {
    id: "cycleElementActivity",
    label: "要素のactivityを切替",
    run: (context) => cycleElementActivity(context?.elementId)
  },
  setElementActivity: {
    id: "setElementActivity",
    label: "要素のactivityを設定",
    run: (context) => {
      if (!context?.activity) return;
      setElementActivity(context.elementId, context.activity);
    }
  },
  setSelectedElementsVisible: {
    id: "setSelectedElementsVisible",
    label: "選択要素を表示にする",
    run: () => setElementsActivity("visible")
  },
  setSelectedElementsHidden: {
    id: "setSelectedElementsHidden",
    label: "選択要素を非表示にする",
    run: () => setElementsActivity("hidden")
  },
  setSelectedElementsDisabled: {
    id: "setSelectedElementsDisabled",
    label: "選択要素を評価しないにする",
    run: () => setElementsActivity("disabled")
  }
} satisfies Partial<Record<CommandId, Command>>;
