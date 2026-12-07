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
