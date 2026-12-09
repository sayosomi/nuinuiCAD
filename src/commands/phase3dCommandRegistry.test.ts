import { commands } from "./commands";
import { describe, expect, it } from "vitest";
import { shortcutBindings } from "../keyboard/shortcutDefaultBindings";
import { commandIdForKeyboardEvent, sourceEditorShortcutBindings } from "../keyboard/shortcuts";

describe("Source and Pick keyboard contracts", () => {
  it("retires Inspector bindings without assigning normal i, e, j, P, Enter, or Escape", () => {
    expect(shortcutBindings.map((binding) => binding.scope)).not.toContain("inspector");
    for (const key of ["i", "e", "j", "p", "Enter", "Escape"]) {
      expect(commandIdForKeyboardEvent(new KeyboardEvent("keydown", { key }))).toBeNull();
    }
    expect(commandIdForKeyboardEvent(new KeyboardEvent("keydown", { key: "ArrowUp" }))).toBe("selectPreviousElement");
    expect(commandIdForKeyboardEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }))).toBe("selectNextElement");
  });

  it("keeps the keyboard-first edit path in Source Editor scope", () => {
    const bindings = sourceEditorShortcutBindings();
    expect(bindings.find((binding) => binding.commandId === "stepSourceValueForward")?.chords)
      .toContainEqual({ key: "ArrowRight", mod: false, alt: true, shift: false });
    expect(bindings.find((binding) => binding.commandId === "stepSourceValueBackward")?.chords)
      .toContainEqual({ key: "ArrowLeft", mod: false, alt: true, shift: false });
    expect(bindings.find((binding) => binding.commandId === "startCanvasPickFromSourceSelection")?.chords)
      .toContainEqual({ key: "p", mod: true, alt: false, shift: true });
    expect(bindings.find((binding) => binding.commandId === "renameSelectedElement")?.chords)
      .toContainEqual({ key: "F2", mod: false, alt: false, shift: false });
  });

  it("keeps Enter for applying the selected pick candidate without a Mod+Enter finish chord", () => {
    expect(commandIdForKeyboardEvent(
      new KeyboardEvent("keydown", { key: "Enter", metaKey: true }),
      { isPickMode: true }
    )).toBeNull();
    expect(commandIdForKeyboardEvent(
      new KeyboardEvent("keydown", { key: "Enter" }),
      { isPickMode: true }
    )).toBe("applySelectedPickCandidate");
  });
});


describe("#2161 shared command classification", () => {
  const inventory = {
    "Selection": "selectElement selectInstance clearCanvasSelection selectAllElements selectNextElement selectPreviousElement extendSelectionToNextElement extendSelectionToPreviousElement selectParentGroup",
    "Edit": "reverseSelectedPath moveSelectedElementUp moveSelectedElementDown moveElementToInsertionIndex renameSelectedElement groupSelectedElements wrapSelectedElementsInConditionalGroup addElseBranchToSelectedConditionalGroup deleteElseBranchFromSelectedConditionalGroup wrapSelectedElementsInForGroup toggleSelectedForGroupGenerated ungroupSelectedGroup indentSelectedElements outdentSelectedElements movePointElementByDelta moveBezierHandleByDelta cycleElementActivity setElementActivity setSelectedElementsVisible setSelectedElementsHidden setSelectedElementsDisabled duplicateSelectedElement deleteSelectedElement",
    "Evaluation/presentation": "setEvaluationLimitIndex moveEvaluationDividerUp moveEvaluationDividerDown moveEvaluationDividerToSelectedElement moveEvaluationDividerToEnd toggleGroupExpanded",
    "Container creation": "addGroup addConditionalGroup addForGroup",
    "Creation": "addFreePoint addText addOffsetPoint addPolarOffsetPoint addDivisionPoint addLineDivisionPoint addIntersectionPoint addLineTangentOffsetPoint addBezierBulgePoint addBezierExtremePoint addLine addPolyline addJoinedPath addAngleLengthLine addCommonTangentLine addArcLine addThreePointArcLine addCornerRadiusArcLine addEdge addExtendTrim addBezierCurve addOffsetLine addCopyLine addSymmetricCopyLine addMove addSymmetricMove addImage addSplitLine addMaterializedPoint addMaterializedLine addMaterializedPath addBezierIntermediatePoint deleteBezierIntermediatePoint",
    "Pick/measurement": "applyNumericExpressionReference insertNumericExpressionSnippet setMeasurementInsertMode startMeasurementFunctionInsert startMeasurementPointPick startMeasurementLinePick insertSelectedMeasurement startNumericReferencePick startNumericReferenceInsertPick setNumericReferencePickProperty applyPickedNumericReference finishPickMode applySelectedPickCandidate startPointPick startLineEndpointPairPick startEndpointPairPick startEndpointAndPointPick applyPickedPoint startLinePick startLineAndPointPick applyPickedLine finishLinePick finishPointPick cancelNumericReferencePick cancelPickMode selectNextPickCandidate selectPreviousPickCandidate selectNextPickOption selectPreviousPickOption cancelPointPick cancelLinePick",
    "Command line": "cancelCommandLineSession confirmCommandLineSession",
    "Source": "stepSourceValueForward stepSourceValueBackward startCanvasPickFromSourceSelection goToSourceDefinition",
    "View/history": "undo redo zoomInCanvas zoomOutCanvas resetCanvasView fitDrawing toggleCanvasPointNames toggleCanvasGeometryNames toggleCanvasElementNames toggleCanvasPoints toggleCanvasDirectionArrows openCommandPalette closeCommandPalette openShortcutSettings closeShortcutSettings openCommandRibbonSettings closeCommandRibbonSettings focusCanvas focusSourceEditor focusElementSearch toggleShortcutHelp",
    "Snapshot": "duplicateAsSnapshot",
  };
  it("classifies every registered shared command exactly once", () => {
    const classified = Object.values(inventory).flatMap(ids => ids.split(" "));
    expect(classified).toHaveLength(133);
    expect(new Set(classified).size).toBe(133);
    expect(Object.keys(commands).sort()).toEqual(classified.sort());
  });
});
