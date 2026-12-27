import { movePointElementByDelta } from "./geometryEditCommands";
import { commands, dispatchCommand } from "./commands";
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
  canvasSelectionForTarget,
  canvasSelectionSnapshot,
  extendSelectionByOffset,
  finalizeCanvasSelectionSession,
  previewCanvasSelection,
  replaceCanvasSelection, replaceCanvasSelectionMembers,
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

it("#2951 plans ordinary and generated pointer membership from an explicit presentation without changing selection", () => {
  const fixture = fixtureFromSource([
    "nui 1", "point A=coordinate(x:0,y:0)", "point C=coordinate(x:20,y:0)",
    "for i in range(min:0,max:1,step:1) {", "point Mark=coordinate(x:i*6,y:5)", "}"
  ].join("\n"));
  const evaluated=evaluateElementsReference(fixture.elements,optionsFor(fixture));
  expect(evaluated.errors).toEqual([]);
  const rawIndex=indexGeneratedCanvasSelection({elements:fixture.elements,evaluation:evaluated,frame:{}});
  useCadDocumentStore.setState({...initialCadDocumentState(),elements:fixture.elements});
  useCadUiStore.setState(initialCadUiState());
  publishTestCanvasSelectionEligibility(fixture.elements,canvasPresentationEligibleElementIds({
    elements:fixture.elements,evaluation:evaluated,showCanvasPoints:true
  }));
  useCadUiStore.getState().setGeneratedCanvasSelectionEligibility(rawIndex);
  const index=useCadUiStore.getState().generatedCanvasSelectionEligibility!;
  const a=fixture.elements.find(element=>element.name==="A")!.id, c=fixture.elements.find(element=>element.name==="C")!.id;
  const [g1,g2]=[...index.values()];
  expect(g1?.visibilityToken).toBeDefined();expect(g2?.visibilityToken).toBeDefined();
  const member1={...g1!,kind:"generated" as const}, member2={...g2!,kind:"generated" as const};
  const ordinaryC={kind:"ordinary" as const,elementId:c}, ordinaryA={kind:"ordinary" as const,elementId:a};
  const baseline:SelectionSnapshot={selectedElementId:c,selectedElementIds:[c],selectionAnchorElementId:c,
    canvasMembers:[ordinaryC,member1],canvasPrimaryId:g1!.generatedElementId,canvasAnchorId:g1!.generatedElementId};
  const eligibility=new Set([a,c]);
  const before=canvasSelectionSnapshot(),docBefore=useCadDocumentStore.getState();
  const plan=(id:string,mode:"replace"|"add"|"toggle"|"range")=>canvasSelectionForTarget(
    fixture.elements,baseline,id,mode,eligibility,index);
  expect(plan(a,"add")).toMatchObject({canvasMembers:[ordinaryC,member1,ordinaryA],canvasPrimaryId:a,canvasAnchorId:a});
  expect(plan(g1!.generatedElementId,"toggle")).toMatchObject({canvasMembers:[ordinaryC],canvasPrimaryId:c,canvasAnchorId:c});
  expect(plan(g2!.generatedElementId,"replace")).toMatchObject({canvasMembers:[member2],canvasPrimaryId:g2!.generatedElementId});
  expect(plan(g2!.generatedElementId,"range")).toBeNull();
  expect(plan("retired","replace")).toBeNull();
  expect(canvasSelectionForTarget(fixture.elements,baseline,a,"replace",new Set([c]),index)).toBeNull();
  expect(canvasSelectionSnapshot()).toEqual(before);
  expect(useCadDocumentStore.getState().selectionPast).toBe(docBefore.selectionPast);
  expect(useCadDocumentStore.getState().sourceText).toBe(docBefore.sourceText);
});

it("#2161 retains ordered mixed selection and never restores a retired visibility token", () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "point A = coordinate(x: 0, y: 0)",
    "point C = coordinate(x: 20, y: 0)",
    "for i in range(min: 0, max: 2, step: 1) {",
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
  for (const retiredId of ["duplicateSelectedElement", "deleteSelectedElement"] as const) {
    expect(dispatchCommand(retiredId as never)).toBe(false);
    expect(useCadDocumentStore.getState().sourceText).toBe(docBefore.sourceText);
    expect(state()).toEqual(selectedSnapshot);
  }
  for (const id of [
    "reverseSelectedPath", "moveSelectedElementUp", "moveSelectedElementDown", "movePointElementByDelta",
    "moveBezierHandleByDelta", "groupSelectedElements", "ungroupSelectedGroup",
    "wrapSelectedElementsInConditionalGroup", "addElseBranchToSelectedConditionalGroup",
    "deleteElseBranchFromSelectedConditionalGroup", "wrapSelectedElementsInForGroup",
    "indentSelectedElements", "outdentSelectedElements",
    "cycleElementActivity", "setElementActivity", "setSelectedElementsVisible",
    "setSelectedElementsHidden", "setSelectedElementsDisabled", "moveElementToInsertionIndex",
    "duplicateAsSnapshot",
    "addBezierIntermediatePoint", "deleteBezierIntermediatePoint"
  ] as const) {
    useCadUiStore.getState().setCommandErrorMessage(null);
    commands[id].run({ elementId: a, activity: "hidden", insertionIndex: 0, dx: 4, dy: 1, bezierHandleRole: "start" });
    expect(useCadUiStore.getState().commandErrorMessage, id).toContain("編集できません");
    const currentDocument = useCadDocumentStore.getState();
    expect(currentDocument.sourceText, id).toBe(docBefore.sourceText);
    expect(currentDocument.sourceRevision, id).toBe(docBefore.sourceRevision);
    expect(currentDocument.previewElements, id).toBe(docBefore.previewElements);
    expect(currentDocument.selectionPast, id).toBe(docBefore.selectionPast);
    expect(state(), id).toEqual(selectedSnapshot);
  }
  const numericTarget = { elementId: a, parameterKey: "x" as const };
  expect(startNumericReferencePick(numericTarget)).toBe(false);
  expect(useCadUiStore.getState().activeNumericReferencePickTarget).toBeNull();
  for (const id of [
    "applyNumericExpressionReference", "insertNumericExpressionSnippet", "setMeasurementInsertMode",
    "startMeasurementFunctionInsert", "startMeasurementPointPick", "startMeasurementLinePick",
    "insertSelectedMeasurement", "startNumericReferencePick", "startNumericReferenceInsertPick",
    "startPointPick", "startLineEndpointPairPick", "startEndpointPairPick", "startEndpointAndPointPick",
    "startLinePick", "startLineAndPointPick"
  ] as const) {
    const ui = useCadUiStore.getState();
    ui.setCommandErrorMessage(null);
    commands[id].run({
      ...numericTarget, numericExpression: "2", numericExpressionSnippet: "2", measurementInsertMode: "distance",
      measurementPointSlot: "point1"
    });
    const current = useCadUiStore.getState();
    expect(current.commandErrorMessage, id).toContain("編集できません");
    expect(current.activePickModeSession, id).toBeNull();
    expect(current.activeMeasurementInsertTarget, id).toBeNull();
    expect(state(), id).toEqual(selectedSnapshot);
  }
  // Deliver the distinct late draft/commit routes with the old editable target.
  const late = useCadUiStore.getState();
  const activePoint = { ...numericTarget, parameterKey: "start" as const };
  for (const [id, arm] of [
    ["setNumericReferencePickProperty", () => late.setActiveNumericReferencePickTarget({ ...numericTarget, mode: "replace", property: "length" })],
    ["applyPickedNumericReference", () => late.setActiveNumericReferencePickTarget({ ...numericTarget, mode: "replace", property: "length" })],
    ["applySelectedPickCandidate", () => late.setActivePointPickTarget(activePoint)],
    ["finishPickMode", () => late.setActivePointPickTarget(activePoint)],
    ["finishPointPick", () => late.setActivePointPickTarget(activePoint)],
    ["finishLinePick", () => late.setActiveLinePickTarget(activePoint)],
    ["applyPickedPoint", () => late.setActivePointPickTarget(activePoint)],
    ["applyPickedLine", () => late.setActiveLinePickTarget(activePoint)]
  ] as const) {
    late.clearPickMode();
    late.setCommandErrorMessage(null);
    arm();
    commands[id].run({ numericReferenceExpression: "2", numericReferenceProperty: "length", pickModeFinish: true,
      pickedPointAnchor: { mode: "reference", pointId: c }, pickedLineId: c });
    expect(useCadUiStore.getState().commandErrorMessage, id).toContain("編集できません");
    expect(useCadDocumentStore.getState().sourceRevision, id).toBe(docBefore.sourceRevision);
    expect(useCadDocumentStore.getState().elements, id).toBe(docBefore.elements);
    expect(state(), id).toEqual(selectedSnapshot);
  }
  late.clearPickMode();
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
  const retained = [c, mark0.generatedElementId, a, mark.generatedElementId];
  const { canvasPrimaryId, canvasAnchorId } = state();
  selectAllElements(true);
  expect(state()).toMatchObject({ canvasPrimaryId, canvasAnchorId });
  expect(ids()).toEqual([...retained, mark2.generatedElementId]);
  useCadDocumentStore.getState().undoCanvasSelection();
  expect(ids()).toEqual(retained);
  useCadDocumentStore.getState().redoCanvasSelection();
  expect(ids()).toEqual([...retained, mark2.generatedElementId]);
});

describe("#2161 editable Canvas controls remain available", () => {
  const setup = (lines: string[]) => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    useCadDocumentStore.getState().commitText(["nui 1", ...lines].join("\n"), "test");
    const current = () => useCadDocumentStore.getState();
    const named = (name: string) => {
      const element = current().elements.find(element => element.name === name);
      if (!element) throw Error("Expected authored element " + name);
      return element;
    };
    const select = (...names: string[]) => {
      const ids = names.map(name => named(name).id);
      publishTestCanvasSelectionEligibility(current().elements);
      // The shared commands are also used by the authored Outline.
      useCadUiStore.setState({
        selectedElementId: ids[0]!, selectedElementIds: ids, selectionAnchorElementId: ids[0]!,
        selectionSubject: { kind: "elements" }
      });
    };
    return { current, named, select };
  };
  const a = "point A = coordinate(x: 1, y: 2)";
  const b = "point B = coordinate(x: 3, y: 4)";

  it("#2558 admits an explicitly selected mirror for navigation but neither mutates it nor selects it implicitly", () => {
    const { current, named } = setup([
      "line Right = segment(start: (20, 10), end: (40, 10))",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 30), baseLines: [Right])",
      "line Other = segment(start: (50, 10), end: (60, 10))"
    ]);
    const right = named("Right").id, mirror = named("Preview").id, other = named("Other").id;
    useCadUiStore.getState().setCanvasSelectionEligibility(current().elements, new Set([right, mirror, other]), new Set([mirror]));
    const source = current().sourceText;
    selectElement(mirror, "replace");
    expect(useCadUiStore.getState().selectedElementIds).toEqual([mirror]);
    expect(commands.reverseSelectedPath.run()).toBe(false);
    expect(commands.groupSelectedElements.run()).toBe(false);
    expect("deleteSelectedElement" in commands).toBe(false);
    expect(current().sourceText).toBe(source);
    selectElement(right, "replace");
    selectElement(other, "range");
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementIds: [right, other], selectedElementId: other, selectionAnchorElementId: right
    });
    selectElement(right, "replace");
    selectElement(mirror, "range");
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementIds: [right, mirror], selectedElementId: mirror, selectionAnchorElementId: right
    });
    selectElement(mirror, "replace");
    selectElement(other, "range");
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementIds: [mirror, other], selectedElementId: other, selectionAnchorElementId: mirror
    });
    selectAllElements();
    expect(useCadUiStore.getState().selectedElementIds).toEqual([right, other]);
    selectElement(right, "replace");
    selectElementByOffset(1);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([other]);
    selectElement(right, "replace");
    extendSelectionByOffset(1);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([right, other]);
  });

  it("does not recreate a retired Group block through the legacy selection command", () => {
    const { current, select } = setup([a, b]);
    select("A", "B");
    const before=current();
    commands.groupSelectedElements.run();
    expect(current().sourceText).toBe(before.sourceText);
    expect(current().elements).toEqual(before.elements);
    expect(current().past).toEqual(before.past);
  });

  it("wraps authored points in a conditional and moves a point into and out of else", () => {
    const { current, named, select } = setup([a, b]);
    select("A", "B");
    commands.wrapSelectedElementsInConditionalGroup.run();
    const group = current().elements.find(element => element.type === "conditionalGroup")!;
    expect(group).toBeDefined();
    expect(named("B")).toMatchObject({ parentGroupId: group.id, conditionalBranch: "then" });
    select("B");
    commands.addElseBranchToSelectedConditionalGroup.run();
    expect(named("B")).toMatchObject({ parentGroupId: group.id, conditionalBranch: "else" });
    useCadUiStore.setState({ selectedElementId: group.id, selectedElementIds: [group.id] });
    commands.deleteElseBranchFromSelectedConditionalGroup.run();
    expect(named("B")).toMatchObject({ parentGroupId: group.id, conditionalBranch: "then" });
  });

  it("wraps an authored point in a loop without a separate generated display command", () => {
    const { current, named, select } = setup([a, b]);
    select("A");
    commands.wrapSelectedElementsInForGroup.run();
    const loop = current().elements.find(element => element.type === "forGroup");
    if (loop?.type !== "forGroup") throw Error("expected a new authored loop");
    expect(named("A").parentGroupId).toBe(loop.id);
    expect(commands).not.toHaveProperty("toggleSelectedForGroupGenerated");
    expect(commands.toggleGroupExpanded).toBeDefined();
  });

  it("does not indent into a pure namespace through the retired runtime container command, but still reorders ordinary points", () => {
    const { current, select } = setup(["namespace G {", "  " + a, "}", b]);
    select("B");
    const before=current();
    commands.indentSelectedElements.run();
    expect(current().sourceText).toBe(before.sourceText);
    const plain=setup([a,b]);
    plain.select("A");
    commands.moveSelectedElementDown.run(undefined);
    expect(plain.current().elements.map(element=>element.name)).toEqual(["B","A"]);
  });

  it("rejects retired activity edits through any legacy command entry", () => {
    const { current, named, select }=setup([a,b]);
    select("A","B");
    const before=current();
    commands.cycleElementActivity.run({elementId:named("A").id});
    commands.setElementActivity.run({elementId:named("A").id,activity:"disabled"});
    for(const id of ["setSelectedElementsHidden","setSelectedElementsDisabled","setSelectedElementsVisible"] as const) commands[id].run();
    expect(current().sourceText).toBe(before.sourceText);
    expect(current().elements).toEqual(before.elements);
    expect(current().past).toEqual(before.past);
  });

  it("adds and removes an intermediate point on an ordinary selected Bezier", () => {
    const { named, select } = setup([
      a, b, "point Mid = coordinate(x: 8, y: 6)",
      "curve Curve = bezier(start: A, end: B, startAngle: 0, startLength: 1, endAngle: 180, endLength: 1)"
    ]);
    select("Curve");
    commands.addBezierIntermediatePoint.run();
    expect(named("Curve")).toMatchObject({ intermediatePoints: [expect.anything()] });
    select("Curve");
    commands.deleteBezierIntermediatePoint.run(undefined);
    expect(named("Curve")).toMatchObject({ intermediatePoints: [] });
  });

  it("inserts a path reverse for an ordinary selection", () => {
    const { current, select } = setup(["line AB = segment(start: (1, 2), end: (3, 4))", a, b]);
    select("AB");
    const reversed = commands.reverseSelectedPath.run();
    expect(reversed, useCadUiStore.getState().commandErrorMessage ?? undefined).toBe(true);
    expect(current().sourceText).toContain("reverse AB(");
  });
});


it("#2056 commits ordered generated Reveal once and rejects retired proofs atomically",()=>{
  const fixture=fixtureFromSource(["nui 1","point A=coordinate(x:0,y:0)","for i in range(min:0,max:2,step:1) {","point P=coordinate(x:i*5,y:10)","}"].join("\n"));
  const evaluation=evaluateElementsReference(fixture.elements,optionsFor(fixture));
  expect(evaluation.errors).toEqual([]);
  useCadDocumentStore.setState({...initialCadDocumentState(),elements:fixture.elements});
  useCadUiStore.setState(initialCadUiState());
  publishTestCanvasSelectionEligibility(fixture.elements,canvasPresentationEligibleElementIds({elements:fixture.elements,evaluation,showCanvasPoints:true}));
  const index=indexGeneratedCanvasSelection({elements:fixture.elements,evaluation,frame:{}});
  useCadUiStore.getState().setGeneratedCanvasSelectionEligibility(index);
  const current=useCadUiStore.getState().generatedCanvasSelectionEligibility!;
  const members=[...current.values()].map(proof=>({...proof,kind:"generated" as const}));
  expect(members).toHaveLength(3);
  const requested=[members[2]!,members[0]!];
  expect(replaceCanvasSelectionMembers(requested,fixture.elements,true)).toBe(true);
  expect(canvasSelectionSnapshot()).toMatchObject({canvasMembers:requested,canvasPrimaryId:requested[0]!.generatedElementId});
  expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);
  expect(replaceCanvasSelectionMembers(requested,fixture.elements,true)).toBe(true);
  expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);
  useCadUiStore.getState().setGeneratedCanvasSelectionEligibility(new Map([...index].filter(([id])=>id!==members[0]!.generatedElementId)));
  const before=canvasSelectionSnapshot(),past=useCadDocumentStore.getState().selectionPast;
  expect(replaceCanvasSelectionMembers(requested,fixture.elements,true)).toBe(false);
  expect(canvasSelectionSnapshot()).toEqual(before);
  expect(useCadDocumentStore.getState().selectionPast).toBe(past);
});
