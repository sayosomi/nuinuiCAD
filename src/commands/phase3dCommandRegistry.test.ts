import { commands } from "./commands";
import { describe, expect, it } from "vitest";
describe("#2161 shared command classification", () => {
  const inventory = {
    "Selection": "selectElement selectInstance clearCanvasSelection selectAllElements selectNextElement selectPreviousElement extendSelectionToNextElement extendSelectionToPreviousElement selectParentGroup",
    "Edit": "reverseSelectedPath moveSelectedElementUp moveSelectedElementDown moveElementToInsertionIndex renameSelectedElement groupSelectedElements wrapSelectedElementsInConditionalGroup addElseBranchToSelectedConditionalGroup deleteElseBranchFromSelectedConditionalGroup wrapSelectedElementsInForGroup toggleSelectedForGroupGenerated ungroupSelectedGroup indentSelectedElements outdentSelectedElements movePointElementByDelta moveBezierHandleByDelta cycleElementActivity setElementActivity setSelectedElementsVisible setSelectedElementsHidden setSelectedElementsDisabled",
    "Evaluation/presentation": "setEvaluationLimitIndex moveEvaluationDividerUp moveEvaluationDividerDown moveEvaluationDividerToSelectedElement moveEvaluationDividerToEnd toggleGroupExpanded",
    "Container creation": "addGroup addConditionalGroup addForGroup",
    "Creation": "addFreePoint addText addOffsetPoint addPolarOffsetPoint addDivisionPoint addLineDivisionPoint addIntersectionPoint addLineTangentOffsetPoint addBezierBulgePoint addBezierExtremePoint addLine addPolyline addJoinedPath addAngleLengthLine addCommonTangentLine addArcLine addThreePointArcLine addCornerRadiusArcLine addEdge addExtendTrim addBezierCurve addOffsetLine addCopyLine addSymmetricCopyLine addMove addSymmetricMove addSplitLine addMaterializedPoint addMaterializedLine addMaterializedPath addBezierIntermediatePoint deleteBezierIntermediatePoint",
    "Pick/measurement": "applyNumericExpressionReference insertNumericExpressionSnippet setMeasurementInsertMode startMeasurementFunctionInsert startMeasurementPointPick startMeasurementLinePick insertSelectedMeasurement startNumericReferencePick startNumericReferenceInsertPick setNumericReferencePickProperty applyPickedNumericReference finishPickMode applySelectedPickCandidate startPointPick startLineEndpointPairPick startEndpointPairPick startEndpointAndPointPick applyPickedPoint startLinePick startLineAndPointPick applyPickedLine finishLinePick finishPointPick cancelNumericReferencePick cancelPickMode selectNextPickCandidate selectPreviousPickCandidate selectNextPickOption selectPreviousPickOption cancelPointPick cancelLinePick",
    "Command line": "cancelCommandLineSession confirmCommandLineSession",
    "View/history": "undo redo zoomInCanvas zoomOutCanvas resetCanvasView fitDrawing toggleCanvasPointNames toggleCanvasGeometryNames toggleCanvasElementNames toggleCanvasPoints toggleCanvasDirectionArrows focusCanvas focusSourceEditor",
    "Snapshot": "duplicateAsSnapshot",
  };
  it("classifies every registered shared command exactly once", () => {
    const classified = Object.values(inventory).flatMap(ids => ids.split(" "));
    expect(classified).toHaveLength(118);
    expect(new Set(classified).size).toBe(118);
    expect(Object.keys(commands).sort()).toEqual(classified.sort());
  });
});
