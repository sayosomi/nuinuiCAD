import { beforeEach, describe, expect, it } from "vitest";
import { dispatchCommand } from "../commands/commands";
import { clearCanvasSelection, replaceCanvasSelection, selectElement } from "../commands/selectionCommands";
import { dslTextForElements } from "@nuinuicad/nui-language";
import { initialCadUiState, useCadUiStore } from "./cadUiStore";
import { publishTestCanvasSelectionEligibility } from "../test/canvasSelectionTestUtils";
import {
  initialCadDocumentState,
  useCadDocumentStore
} from "./cadDocumentStore";

const sourceFor = (x: number) => dslTextForElements([
  { id: "a", name: "A", type: "freePoint", activity: "visible", x, y: 0 },
  { id: "b", name: "B", type: "freePoint", activity: "visible", x: 10, y: 0 },
  { id: "c", name: "C", type: "freePoint", activity: "visible", x: 20, y: 0 }
]);

const stableSourceFor = (x: number) => [
  "nui 1",
  `point A = coordinate(x: ${x}, y: 0, id: a)`,
  `point B = coordinate(x: ${x + 10}, y: 0, id: b)`
].join("\n");

const sourceWithLine = [
  "nui 1",
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 10, y: 0)",
  "point C = coordinate(x: 20, y: 0)",
  "line AB = segment(start: A, end: B)"
].join("\n");

const reset = () => {
  useCadDocumentStore.setState(initialCadDocumentState());
  useCadUiStore.setState(initialCadUiState());
  useCadDocumentStore.getState().replaceTextDocument(sourceFor(0), {
    currentFilePath: "/tmp/history.nui",
    dirtySinceSave: false
  });
  publishTestCanvasSelectionEligibility();
  useCadDocumentStore.setState({ past: [], future: [] });
};

const ids = () => useCadDocumentStore.getState().elements.map((element) => element.id);

describe("VS Code Canvas selection history", () => {
  beforeEach(reset);

  it("#2208 preserves the two-point activity patch and both IDs across authoritative Undo/Redo", () => {
    const before = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 1, y: 1)"
    ].join("\n");
    const after = [
      "nui 1",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 0,",
      "  enabled: false,",
      ")",
      "point B = coordinate(x: 1, y: 1)"
    ].join("\n");
    useCadDocumentStore.getState().replaceTextDocument(before, {
      currentFilePath: "/tmp/issue-2208-activity.nui", dirtySinceSave: false
    });
    const originalIds = ids();
    expect(originalIds).toHaveLength(2);
    expect(new Set(originalIds).size).toBe(2);
    const { elements, commitDocumentChange } = useCadDocumentStore.getState();
    expect(commitDocumentChange({ elements: elements.map(element => element.name === "A"
      ? { ...element, activity: "disabled" as const, enabled: false, visible: true }
      : element) })).toEqual({ status: "applied" });
    expect(useCadDocumentStore.getState().sourceText).toBe(after);
    expect(ids()).toEqual(originalIds);
    for (const [direction, expected] of [["undo", before], ["redo", after]] as const) {
      expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory(expected, direction)).toBe("reconciled");
      expect(useCadDocumentStore.getState().sourceText).toBe(expected);
      expect(ids()).toEqual(originalIds);
    }
  });

  it("preserves knot identity through Source and Canvas edits and authoritative Undo/Redo (#1537)", () => {
    const source = `nui 1
point A = coordinate(x: 0, y: 0)
point B = coordinate(x: 10, y: 0)
curve C = bezier(start: A, end: B, intermediates: [knot(point: A, angle: 45, incoming: 2, outgoing: 3)])`;
    useCadDocumentStore.getState().replaceTextDocument(source, { currentFilePath: "/tmp/knots.nui", dirtySinceSave: false });
    const curve = () => {
      const element = useCadDocumentStore.getState().elements.find(element => element.type === "bezierCurve");
      if (!element || element.type !== "bezierCurve") throw new Error("missing curve");
      return element;
    };
    const id = curve().intermediatePoints[0]!.id;
    const changed = source.replace("point: A", "point: B");
    useCadDocumentStore.getState().commitText(changed, "editor");
    expect(curve().intermediatePoints[0]!.id).toBe(id);
    expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory(source, "undo")).toBe("reconciled");
    expect(curve().intermediatePoints[0]!.id).toBe(id);
    expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory(changed, "redo")).toBe("reconciled");
    expect(curve().intermediatePoints[0]!.id).toBe(id);
    useCadDocumentStore.getState().updateElement(curve().id, { intermediatePoints: curve().intermediatePoints.map(knot => ({ ...knot, outgoingHandleLength: 9 })) });
    expect(curve().intermediatePoints[0]!.id).toBe(id);
    expect(useCadDocumentStore.getState().sourceText).toContain("outgoing: 9");
    useCadDocumentStore.getState().undo();
    expect(curve().intermediatePoints[0]!.id).toBe(id);
    expect(useCadDocumentStore.getState().sourceText).toBe(changed);
    useCadDocumentStore.getState().redo();
    expect(curve().intermediatePoints[0]!.id).toBe(id);
    expect(useCadDocumentStore.getState().sourceText).toContain("outgoing: 9");
  });

  it("records replace, toggle, range, and clear with exact primary and anchor fields", () => {
    const [a, b, c] = ids();
    selectElement(a!, "replace", true);
    selectElement(b!, "toggle", true);
    selectElement(c!, "range", true);

    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: c,
      selectedElementIds: [b, c],
      selectionAnchorElementId: b
    });
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(3);

    expect(useCadDocumentStore.getState().undoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: b,
      selectedElementIds: [a, b],
      selectionAnchorElementId: b
    });
    expect(useCadDocumentStore.getState().undoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: a,
      selectedElementIds: [a],
      selectionAnchorElementId: a
    });
    expect(useCadDocumentStore.getState().redoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: b,
      selectedElementIds: [a, b],
      selectionAnchorElementId: b
    });

    selectElement(c!, "range", true);
    expect(useCadDocumentStore.getState().redoCanvasSelection()).toBe(false);
    selectElement(c!, "replace", true);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(4);
    clearCanvasSelection(true);
    expect(useCadDocumentStore.getState().undoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: c,
      selectedElementIds: [c],
      selectionAnchorElementId: c
    });
  });

  it("does not record a selection no-op and keeps outer source redo after a selection edit", () => {
    const [a, b] = ids();
    selectElement(a!, "replace", true);
    const before = useCadDocumentStore.getState().selectionPast.length;
    selectElement(a!, "replace", true);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(before);

    useCadDocumentStore.getState().commitText(sourceFor(1), "editor");
    expect(useCadDocumentStore.getState().past).toHaveLength(1);
    expect(useCadDocumentStore.getState().future).toHaveLength(0);

    expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory(sourceFor(0), "undo")).toBe("reconciled");
    publishTestCanvasSelectionEligibility();
    selectElement(b!, "replace", true);
    expect(useCadDocumentStore.getState().future).toHaveLength(1);
    expect(useCadDocumentStore.getState().selectionFuture).toHaveLength(0);

    expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory(sourceFor(1), "redo")).toBe("reconciled");
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceFor(1));
  });

  it("replaces a multi-selection in document order with one primary and one history transition", () => {
    const [a, b, c] = ids();
    useCadUiStore.getState().setSelectedElementId(a!);

    expect(replaceCanvasSelection([c!, b!], b!, true)).toBe(true);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: b,
      selectedElementIds: [b, c],
      selectionAnchorElementId: b
    });
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);

    replaceCanvasSelection([c!, b!], b!, true);
    expect(useCadDocumentStore.getState().selectionPast).toHaveLength(1);
    expect(useCadDocumentStore.getState().undoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState().selectedElementId).toBe(a);
    expect(useCadDocumentStore.getState().redoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([b, c]);
  });

  it("keeps a new Source Editor edit as the normal source branch after native Undo", () => {
    useCadDocumentStore.getState().commitText(sourceFor(1), "editor");
    expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory(sourceFor(0), "undo")).toBe("reconciled");

    useCadDocumentStore.getState().commitText(sourceFor(2), "editor");

    expect(useCadDocumentStore.getState().future).toEqual([]);
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceFor(2));
  });

  it("reconciles adjacent Canvas history without a selection override", () => {
    const oldSource = stableSourceFor(0);
    const newSource = stableSourceFor(1);
    useCadDocumentStore.getState().replaceTextDocument(oldSource, {
      currentFilePath: "/tmp/history.nui",
      dirtySinceSave: false
    });
    publishTestCanvasSelectionEligibility();
    const [a, b] = ids();
    selectElement(a!, "replace", true);
    useCadDocumentStore.getState().commitText(newSource, "command");
    publishTestCanvasSelectionEligibility();
    replaceCanvasSelection([b!], b!, false);

    expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory(oldSource, "undo")).toBe("reconciled");
    expect(useCadDocumentStore.getState().sourceText).toBe(oldSource);
    expect(useCadDocumentStore.getState().future[0]?.selection).toMatchObject({
      selectedElementId: b,
      selectedElementIds: [b],
      selectionAnchorElementId: b
    });
    expect(useCadDocumentStore.getState().selectionPast).toMatchObject([{
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    }]);
    expect(useCadDocumentStore.getState().selectionFuture).toEqual([]);
  });
});

describe("VS Code Canvas point-drag chronology", () => {
  beforeEach(reset);

  it("captures the AB selection history in the real point-drag model checkpoint", () => {
    useCadDocumentStore.getState().replaceTextDocument(sourceWithLine, {
      currentFilePath: "/tmp/history.nui",
      dirtySinceSave: false
    });
    publishTestCanvasSelectionEligibility();
    const elements = useCadDocumentStore.getState().elements;
    const pointC = elements.find((element) => element.name === "C");
    const lineAB = elements.find((element) => element.name === "AB");
    expect(pointC).toBeDefined();
    expect(lineAB).toBeDefined();

    selectElement(lineAB!.id, "replace", true);
    selectElement(pointC!.id, "replace", true);

    const preDragSource = useCadDocumentStore.getState().sourceText;
    const moveResult = dispatchCommand("movePointElementByDelta", {
      elementId: pointC!.id,
      dx: 5,
      dy: 0,
      commitMode: "commit"
    });
    expect(moveResult).toEqual({ status: "applied" });

    const afterModelCommit = useCadDocumentStore.getState();
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: pointC!.id,
      selectedElementIds: [pointC!.id],
      selectionAnchorElementId: pointC!.id
    });
    expect(afterModelCommit.selectionPast).toEqual([]);
    const preDragSnapshot = afterModelCommit.past.at(-1);
    expect(preDragSnapshot).toBeDefined();
    expect(preDragSnapshot).toMatchObject({
      text: preDragSource,
      selection: {
        selectedElementId: pointC!.id,
        selectedElementIds: [pointC!.id],
        selectionAnchorElementId: pointC!.id
      }
    });
    expect(preDragSnapshot!.selectionPast.at(-1)).toMatchObject({
      selectedElementId: lineAB!.id,
      selectedElementIds: [lineAB!.id],
      selectionAnchorElementId: lineAB!.id
    });
    const postDragSource = afterModelCommit.sourceText;

    useCadDocumentStore.getState().commitText(postDragSource, "editor", {
      cursorLineAtBurstStart: null
    });
    expect(useCadDocumentStore.getState().past.at(-1)?.selectionPast.at(-1)).toMatchObject({
      selectedElementId: lineAB!.id,
      selectedElementIds: [lineAB!.id],
      selectionAnchorElementId: lineAB!.id
    });

    expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory(preDragSource, "undo"))
      .toBe("reconciled");
    publishTestCanvasSelectionEligibility();
    expect(useCadDocumentStore.getState().sourceText).toBe(preDragSource);
    expect(useCadUiStore.getState().selectedElementId).toBe(pointC!.id);
    expect(useCadDocumentStore.getState().selectionPast.at(-1)).toMatchObject({
      selectedElementId: lineAB!.id,
      selectedElementIds: [lineAB!.id],
      selectionAnchorElementId: lineAB!.id
    });

    expect(useCadDocumentStore.getState().undoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: lineAB!.id,
      selectedElementIds: [lineAB!.id],
      selectionAnchorElementId: lineAB!.id
    });
  });

  it("restores an unselected point's old selection before native source Redo", () => {
    const [a, b] = ids();
    useCadUiStore.getState().setSelectedElementId(a!);
    selectElement(b!, "replace", true);
    useCadDocumentStore.getState().commitText(sourceFor(40), "editor");

    expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory(sourceFor(0), "undo")).toBe("reconciled");
    publishTestCanvasSelectionEligibility();
    expect(useCadUiStore.getState().selectedElementId).toBe(b);
    expect(useCadDocumentStore.getState().undoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState()).toMatchObject({
      selectedElementId: a,
      selectedElementIds: [a],
      selectionAnchorElementId: a
    });
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceFor(0));

    expect(useCadDocumentStore.getState().redoCanvasSelection()).toBe(true);
    expect(useCadUiStore.getState().selectedElementId).toBe(b);
    expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory(sourceFor(40), "redo")).toBe("reconciled");
    publishTestCanvasSelectionEligibility();
    expect(useCadDocumentStore.getState().sourceText).toBe(sourceFor(40));
    expect(useCadUiStore.getState().selectedElementId).toBe(b);
  });

  it("keeps an already-selected point selected through one source Undo/Redo", () => {
    const [, b] = ids();
    useCadUiStore.getState().setSelectedElementId(b!);
    useCadDocumentStore.getState().commitText(sourceFor(40), "editor");

    expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory(sourceFor(0), "undo")).toBe("reconciled");
    publishTestCanvasSelectionEligibility();
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
    expect(useCadUiStore.getState().selectedElementId).toBe(b);
    expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory(sourceFor(40), "redo")).toBe("reconciled");
    publishTestCanvasSelectionEligibility();
    expect(useCadUiStore.getState().selectedElementId).toBe(b);
  });

  it("fails closed when an authoritative source does not match the adjacent checkpoint", () => {
    useCadDocumentStore.getState().commitText(sourceFor(40), "editor");

    expect(useCadDocumentStore.getState().reconcileAuthoritativeHistory("nui 1\n// host won", "undo")).toBe("reset");
    expect(useCadDocumentStore.getState().sourceText).toBe("nui 1\n// host won");
    expect(useCadDocumentStore.getState().past).toEqual([]);
    expect(useCadDocumentStore.getState().future).toEqual([]);
    expect(useCadDocumentStore.getState().selectionPast).toEqual([]);
  });
});
