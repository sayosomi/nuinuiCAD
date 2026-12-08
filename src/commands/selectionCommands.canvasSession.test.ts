import { movePointElementByDelta } from "./geometryEditCommands";
import { commands } from "./commands";
import { startNumericReferencePick } from "./pickCommands";
import { commitCanvasRectangleSelection } from "./canvasRectangleSelectionCommands";
import { fixtureFromSource, optionsFor } from "../../test/evaluationParitySupport";
import { canvasPresentationEligibleElementIds } from "../geometry/canvasDrawingBounds";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { indexGeneratedCanvasSelection } from "../model/generatedCanvasSelection";
import { beforeEach, describe, expect, it } from "vitest";
import { initialCadDocumentState, useCadDocumentStore, type SelectionSnapshot } from "../state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import {
  cancelCanvasSelectionSession,
  canvasSelectionForElement,
  canvasSelectionSnapshot,
  finalizeCanvasSelectionSession,
  previewCanvasSelection,
  replaceCanvasSelection,
  selectAllElements,
  selectElement,
  selectElementByOffset
} from "./selectionCommands";
import { publishTestCanvasSelectionEligibility } from "../test/canvasSelectionTestUtils";

const elements = [
  { id: "a", name: "A", type: "freePoint" as const, activity: "visible" as const, x: 0, y: 0 },
  { id: "b", name: "B", type: "freePoint" as const, activity: "visible" as const, x: 10, y: 0 },
  { id: "c", name: "C", type: "freePoint" as const, activity: "visible" as const, x: 20, y: 0 }
];

describe("ephemeral Canvas overlap selection", () => {
  beforeEach(() => {
    useCadDocumentStore.setState({ ...initialCadDocumentState(), elements });
    useCadUiStore.setState(initialCadUiState());
    publishTestCanvasSelectionEligibility(elements);
  });

  it("calculates replace, additive, toggle, and document-order range selection from a snapshot", () => {
    expect(canvasSelectionForElement(elements, {
      selectedElementId: "a",
      selectedElementIds: ["a"],
      selectionAnchorElementId: "a"
    }, "c", "replace")).toEqual({
      selectedElementId: "c",
      selectedElementIds: ["c"],
      selectionAnchorElementId: "c"
    });

    expect(canvasSelectionForElement(elements, {
      selectedElementId: "a",
      selectedElementIds: ["a"],
      selectionAnchorElementId: "a"
    }, "c", "add")).toEqual({
      selectedElementId: "c",
      selectedElementIds: ["a", "c"],
      selectionAnchorElementId: "c"
    });

    expect(canvasSelectionForElement(elements, {
      selectedElementId: "c",
      selectedElementIds: ["a", "c"],
      selectionAnchorElementId: "c"
    }, "a", "add")).toEqual({
      selectedElementId: "a",
      selectedElementIds: ["a", "c"],
      selectionAnchorElementId: "a"
    });

    expect(canvasSelectionForElement(elements, {
      selectedElementId: "b",
      selectedElementIds: ["a", "b"],
      selectionAnchorElementId: "b"
    }, "b", "toggle")).toEqual({
      selectedElementId: "a",
      selectedElementIds: ["a"],
      selectionAnchorElementId: "a"
    });

    expect(canvasSelectionForElement(elements, {
      selectedElementId: "a",
      selectedElementIds: ["a"],
      selectionAnchorElementId: "a"
    }, "c", "range")).toEqual({
      selectedElementId: "c",
      selectedElementIds: ["a", "b", "c"],
      selectionAnchorElementId: "a"
    });
  });

  it("keeps additive Canvas clicks in click order without introducing document-order members", () => {
    let selection: SelectionSnapshot = {
      selectedElementId: "a",
      selectedElementIds: ["a"],
      selectionAnchorElementId: "a"
    };

    selection = canvasSelectionForElement(elements, selection, "c", "add")!;
    expect(selection).toEqual({
      selectedElementId: "c",
      selectedElementIds: ["a", "c"],
      selectionAnchorElementId: "c"
    });

    selection = canvasSelectionForElement(elements, selection, "b", "add")!;
    expect(selection).toEqual({
      selectedElementId: "b",
      selectedElementIds: ["a", "c", "b"],
      selectionAnchorElementId: "b"
    });
  });

  it("recalculates each preview from the A baseline instead of chaining A to B to C", () => {
    const before = {
      selectedElementId: "a",
      selectedElementIds: ["a"],
      selectionAnchorElementId: "a"
    };
    expect(canvasSelectionForElement(elements, before, "b", "replace")).toEqual({
      selectedElementId: "b",
      selectedElementIds: ["b"],
      selectionAnchorElementId: "b"
    });
    expect(canvasSelectionForElement(elements, before, "c", "replace")).toEqual({
      selectedElementId: "c",
      selectedElementIds: ["c"],
      selectionAnchorElementId: "c"
    });
  });

  it("previews from the session baseline and records exactly one history transition on finalize", () => {
    const before = canvasSelectionSnapshot();

    previewCanvasSelection(before, "a", "replace");
    previewCanvasSelection(before, "b", "replace");

    expect(useCadUiStore.getState().selectedElementId).toBe("b");
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);

    finalizeCanvasSelectionSession(before);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);

    console.log("before undo", useCadUiStore.getState().selectedElementId, useCadUiStore.getState().selectedElementIds);
    expect(useCadDocumentStore.getState().undoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState().selectedElementId).toBeNull();
    expect(useCadDocumentStore.getState().redoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState().selectedElementId).toBe("b");
  });

  it("previews additive overlap candidates from the saved session baseline", () => {
    useCadUiStore.getState().setSelectedElementId("a");
    const before = canvasSelectionSnapshot();

    previewCanvasSelection(before, "c", "add");
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: "c",
      selectedElementIds: ["a", "c"],
      selectionAnchorElementId: "c"
    });

    previewCanvasSelection(before, "b", "add");
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: "b",
      selectedElementIds: ["a", "b"],
      selectionAnchorElementId: "b"
    });
  });

  it("cancels through current eligibility while preserving requested order and redo", () => {
    replaceCanvasSelection(["c", "a", "b"], "c", false, "requested");
    const baseline = canvasSelectionSnapshot();
    previewCanvasSelection(baseline, "b");
    const redo = { selectedElementId: "a", selectedElementIds: ["a"], selectionAnchorElementId: "a" };
    useCadDocumentStore.setState({ selectionFuture: [redo] });
    const before = useCadDocumentStore.getState();
    cancelCanvasSelectionSession(baseline, elements, new Set(["a", "c"]));
    expect(canvasSelectionSnapshot()).toEqual({
      selectedElementId: "c", selectedElementIds: ["c", "a"], selectionAnchorElementId: "c"
    });
    expect(useCadDocumentStore.getState().selectionPast).toBe(before.selectionPast);
    expect(useCadDocumentStore.getState().selectionFuture).toBe(before.selectionFuture);
    expect(useCadDocumentStore.getState().redoCanvasSelection()).toBe(true);
    expect(canvasSelectionSnapshot()).toEqual(redo);
  });

  it("does not record history when the final preview equals the baseline", () => {
    useCadUiStore.getState().setSelectedElementId("a");
    const before = canvasSelectionSnapshot();

    previewCanvasSelection(before, "a", "replace");
    finalizeCanvasSelectionSession(before);

    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
  });

  it("preserves an explicit requested order for semantic Reveal while keeping identical repeats history-neutral", () => {
    expect(replaceCanvasSelection(["c", "a", "b", "c"], "c", true, "requested")).toBe(true);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: "c",
      selectedElementIds: ["c", "a", "b"],
      selectionAnchorElementId: "c"
    });
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);

    expect(replaceCanvasSelection(["c", "a", "b"], "c", true, "requested")).toBe(true);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);

    useCadUiStore.setState(initialCadUiState());
    publishTestCanvasSelectionEligibility(elements);
    expect(replaceCanvasSelection(["c", "a", "b"], "c")).toBe(true);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: "c",
      selectedElementIds: ["a", "b", "c"],
      selectionAnchorElementId: "c"
    });
  });

  it("filters hidden and disabled targets across replace, range, toggle, and navigation", () => {
    const mixedElements = elements.map((element) =>
      element.id === "b"
        ? { ...element, activity: "hidden" as const }
        : element.id === "c"
          ? { ...element, activity: "disabled" as const }
          : element
    );
    useCadDocumentStore.setState({ elements: mixedElements });
    publishTestCanvasSelectionEligibility(mixedElements);
    useCadUiStore.getState().setSelectedElementId("a");

    expect(canvasSelectionForElement(mixedElements, canvasSelectionSnapshot(), "b", "replace"))
      .toBeNull();
    expect(canvasSelectionForElement(mixedElements, {
      selectedElementId: "a",
      selectedElementIds: ["a", "b", "c"],
      selectionAnchorElementId: "a"
    }, "a", "add")).toEqual({
      selectedElementId: "a",
      selectedElementIds: ["a"],
      selectionAnchorElementId: "a"
    });
    expect(canvasSelectionForElement(mixedElements, canvasSelectionSnapshot(), "b", "add"))
      .toBeNull();
    expect(canvasSelectionForElement(mixedElements, canvasSelectionSnapshot(), "c", "toggle"))
      .toBeNull();
    expect(canvasSelectionForElement(mixedElements, canvasSelectionSnapshot(), "c", "range"))
      .toBeNull();
    expect(replaceCanvasSelection(["b", "a", "c"], "c", true)).toBe(true);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: "a",
      selectedElementIds: ["a"],
      selectionAnchorElementId: "a"
    });

    selectAllElements();
    expect(useCadUiStore.getState().selectedElementIds).toEqual(["a"]);
    selectElementByOffset(1);
    expect(useCadUiStore.getState().selectedElementIds).toEqual(["a"]);
    selectElement("b", "replace", true);
    expect(useCadUiStore.getState().selectedElementIds).toEqual(["a"]);
  });

  it("does not resurrect a hidden target through Canvas selection Undo/Redo", () => {
    selectElement("b", "replace");
    selectElement("a", "replace", true);
    useCadDocumentStore.setState({
      elements: elements.map((element) =>
        element.id === "b" ? { ...element, activity: "hidden" as const } : element
      )
    });
    publishTestCanvasSelectionEligibility(useCadDocumentStore.getState().elements);

    expect(useCadDocumentStore.getState().undoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    });
    expect(useCadDocumentStore.getState().redoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState().selectedElementId).toBe("a");
  });
});

it("#2161 retains ordered mixed selection and never restores a retired visibility token", () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "point A = coordinate(x: 0, y: 0)",
    "point C = coordinate(x: 20, y: 0)",
    "for i in range(min: 0, max: 2, step: 1, showGenerated: true) {",
    "  point Mark = coordinate(x: i * 6, y: 5)", "}"
  ].join("\n"));
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const evaluation = evaluateElementsReference(fixture.elements, optionsFor(fixture));
  expect(evaluation.errors).toEqual([]);
  const index = indexGeneratedCanvasSelection({ elements: fixture.elements, evaluation, frame: {} });
  expect([...index.values()].map(proof => proof.ordinal)).toEqual([0, 1, 2]);
  const a = fixture.elements.find(element => element.name === "A")!.id;
  const c = fixture.elements.find(element => element.name === "C")!.id;
  const mark = [...index.values()].find(proof => proof.ordinal === 1)!;
  const mark2 = [...index.values()].find(proof => proof.ordinal === 2)!;
  expect(mark.occurrencePath.map(step => step.iterationIndex)).toEqual([1]);
  expect(evaluation.computedGeometry.get(mark.generatedElementId)).toMatchObject({ kind: "point", x: 6, y: 5 });
  useCadDocumentStore.setState({ ...initialCadDocumentState(), elements: fixture.elements });
  useCadUiStore.setState(initialCadUiState());
  publishTestCanvasSelectionEligibility(fixture.elements, canvasPresentationEligibleElementIds({
    elements: fixture.elements, evaluation, showCanvasPoints: true
  }));
  useCadUiStore.getState().setGeneratedCanvasSelectionEligibility(index);
  const state = () => canvasSelectionSnapshot();
  const ids = () => state().canvasMembers?.map(member =>
    member.kind === "generated" ? member.generatedElementId : member.elementId) ?? state().selectedElementIds;
  previewCanvasSelection(state(), c, "replace", fixture.elements);
  previewCanvasSelection(state(), mark.generatedElementId, "add", fixture.elements);
  previewCanvasSelection(state(), a, "add", fixture.elements);
  expect(ids()).toEqual([c, mark.generatedElementId, a]);
  expect(state().selectedElementIds).toEqual([c, a]);
  const docBefore = useCadDocumentStore.getState();
  movePointElementByDelta({ elementId: a, dx: 5, commitMode: "preview" });
  movePointElementByDelta({ elementId: a, dx: 5, commitMode: "commit" });
  const docAfter = useCadDocumentStore.getState();
  expect(docAfter.previewElements).toBe(docBefore.previewElements);
  expect(docAfter.sourceText).toBe(docBefore.sourceText);
  expect(docAfter.sourceRevision).toBe(docBefore.sourceRevision);
  expect(useCadUiStore.getState().commandErrorMessage).toContain("編集できません");
  expect(ids()).toEqual([c, mark.generatedElementId, a]);
  const selectedSnapshot = state();
  for (const id of [
    "reverseSelectedPath", "renameSelectedElement", "groupSelectedElements", "ungroupSelectedGroup",
    "wrapSelectedElementsInConditionalGroup", "addElseBranchToSelectedConditionalGroup",
    "deleteElseBranchFromSelectedConditionalGroup", "wrapSelectedElementsInForGroup",
    "toggleSelectedForGroupGenerated", "indentSelectedElements", "outdentSelectedElements",
    "cycleElementActivity", "setElementActivity", "setSelectedElementsVisible",
    "setSelectedElementsHidden", "setSelectedElementsDisabled", "moveElementToInsertionIndex",
    "duplicateSelectedElement", "deleteSelectedElement", "duplicateAsSnapshot",
    "addBezierIntermediatePoint", "deleteBezierIntermediatePoint"
  ] as const) {
    useCadUiStore.getState().setCommandErrorMessage(null);
    commands[id].run({ elementId: a, activity: "hidden", insertionIndex: 0 });
    expect(useCadUiStore.getState().commandErrorMessage, id).toContain("編集できません");
    expect(state(), id).toEqual(selectedSnapshot);
  }
  const numericTarget = { elementId: a, parameterKey: "x" as const };
  expect(startNumericReferencePick(numericTarget)).toBe(false);
  expect(useCadUiStore.getState().activeNumericReferencePickTarget).toBeNull();
  // A late response handed the old edit target must also be refused.
  useCadUiStore.getState().setActiveNumericReferencePickTarget({ ...numericTarget, mode: "replace", property: "length" });
  commands.applyPickedNumericReference.run({ numericReferenceExpression: "2", pickModeFinish: true });
  expect(useCadDocumentStore.getState().elements).toBe(docBefore.elements);
  expect(useCadDocumentStore.getState().sourceRevision).toBe(docBefore.sourceRevision);
  useCadUiStore.getState().clearPickMode();
  previewCanvasSelection(state(), mark.generatedElementId, "toggle", fixture.elements);
  expect(ids()).toEqual([c, a]);
  previewCanvasSelection(state(), mark.generatedElementId, "add", fixture.elements);
  expect(ids()).toEqual([c, a, mark.generatedElementId]);
  const before = state();
  previewCanvasSelection(before, mark2.generatedElementId, "add", fixture.elements);
  finalizeCanvasSelectionSession(before);
  expect(ids()).toEqual([c, a, mark.generatedElementId, mark2.generatedElementId]);
  useCadDocumentStore.getState().undoCanvasSelection();
  expect(ids()).toEqual([c, a, mark.generatedElementId]);
  useCadDocumentStore.getState().redoCanvasSelection();
  expect(ids()).toEqual([c, a, mark.generatedElementId, mark2.generatedElementId]);
  const n = useCadDocumentStore.getState().selectionPast.length;
  useCadUiStore.getState().setGeneratedCanvasSelectionEligibility(
    new Map([...index].filter(([id]) => id !== mark.generatedElementId))
  );
  expect(ids()).toEqual([c, a, mark2.generatedElementId]);
  expect(useCadDocumentStore.getState().selectionPast).toHaveLength(n);
  useCadUiStore.getState().setGeneratedCanvasSelectionEligibility(index);
  useCadDocumentStore.getState().undoCanvasSelection();
  expect(ids()).toEqual([c, a]);
  useCadDocumentStore.getState().redoCanvasSelection();
  expect(ids()).toEqual([c, a, mark2.generatedElementId]);
  const mark0 = [...index.values()].find(proof => proof.ordinal === 0)!;
  expect(commitCanvasRectangleSelection([mark2.generatedElementId, c, mark0.generatedElementId], "replace", true)).toBe(true);
  expect(ids()).toEqual([c, mark0.generatedElementId, mark2.generatedElementId]);
  expect(commitCanvasRectangleSelection([mark2.generatedElementId, a, mark.generatedElementId], "toggle", true)).toBe(true);
  expect(ids()).toEqual([c, mark0.generatedElementId, a, mark.generatedElementId]);
  selectAllElements(true);
  expect(ids()).toEqual([a, c, mark0.generatedElementId, mark.generatedElementId, mark2.generatedElementId]);
});
