import { beforeEach, describe, expect, it } from "vitest";
import { dslFlatTextForElements } from "@nuinuicad/nui-language";
import type { CadElement } from "../types/geometry";
import { initialCadDocumentState, useCadDocumentStore } from "./cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "./cadUiStore";
import { publishTestCanvasSelectionEligibility } from "../test/canvasSelectionTestUtils";

const pointA: CadElement = {
  id: "selection-a",
  name: "A",
  type: "freePoint",
  activity: "visible",
  x: 0,
  y: 0
};
const pointB: CadElement = {
  id: "selection-b",
  name: "B",
  type: "freePoint",
  activity: "visible",
  x: 60,
  y: 0
};

const validSource = dslFlatTextForElements([pointA, pointB]);
const bOnlySource = dslFlatTextForElements([pointB]);
const errorfulWithoutA = [
  bOnlySource,
  "line Temp = segment(",
  "  start: B,",
  "  end: ",
  ")"
].join("\n");
const errorfulWithBoth = [
  validSource,
  "line Temp = segment(",
  "  start: B,",
  "  end: ",
  ")"
].join("\n");

const vscodeE2eBaseline = [
  "nui 1",
  "",
  "point A = coordinate(",
  "  x: 0,",
  "  y: 0,",
  ")",
  "",
  "point B = coordinate(",
  "  x: 60,",
  "  y: 0,",
  ")",
  "",
  "line AB = segment(",
  "  start: A,",
  "  end: B,",
  ")"
].join("\n");

const vscodeE2eErrorfulWithoutA = [
  "nui 1",
  "",
  "point B = coordinate(",
  "  x: 60,",
  "  y: 0,",
  ")",
  "",
  "line Temp = segment(",
  "  start: B,",
  "  end:",
  ")"
].join("\n");

const selection = () => {
  const ui = useCadUiStore.getState();
  return {
    selectedElementId: ui.selectedElementId,
    selectedElementIds: ui.selectedElementIds,
    selectionAnchorElementId: ui.selectionAnchorElementId
  };
};

const selectA = () => {
  publishTestCanvasSelectionEligibility();
  useCadUiStore.getState().applySelection(
    useCadDocumentStore.getState().elements,
    {
      selectedElementId: "selection-a",
      selectedElementIds: ["selection-a"],
      selectionAnchorElementId: "selection-a"
    }
  );
};

describe("editor selection stability across transient invalid source", () => {
  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    useCadDocumentStore.getState().commitText(validSource, "test");
    publishTestCanvasSelectionEligibility();
    selectA();
    expect(selection().selectedElementId).toBe("selection-a");
  });

  it("preserves the last stable selection when an errorful editor snapshot temporarily drops its element", () => {
    useCadDocumentStore.getState().commitText(errorfulWithoutA, "editor");

    const documentState = useCadDocumentStore.getState();
    expect(documentState.sourceText).toBe(errorfulWithoutA);
    expect(documentState.sourceUpdate.kind).toBe("editor");
    expect(documentState.diagnostics).toContainEqual(
      expect.objectContaining({ code: "missing-attribute-value", severity: "error" })
    );
    expect(documentState.elements.some((element) => element.id === "selection-a")).toBe(false);
    expect(selection()).toEqual({
      selectedElementId: "selection-a",
      selectedElementIds: ["selection-a"],
      selectionAnchorElementId: "selection-a"
    });

    useCadDocumentStore.getState().commitText(validSource, "editor");
    expect(useCadDocumentStore.getState().diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(selection().selectedElementId).toBe("selection-a");
  });

  it("preserves the exact VS Code E2E selection without explicit DSL ids", () => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    useCadDocumentStore.getState().commitText(vscodeE2eBaseline, "test");
    publishTestCanvasSelectionEligibility();

    const initialA = useCadDocumentStore.getState().elements.find((element) => element.name === "A");
    expect(initialA).toBeDefined();
    useCadUiStore.getState().applySelection(useCadDocumentStore.getState().elements, {
      selectedElementId: initialA!.id,
      selectedElementIds: [initialA!.id],
      selectionAnchorElementId: initialA!.id
    });

    useCadDocumentStore.getState().commitText(vscodeE2eErrorfulWithoutA, "editor");

    const errorfulState = useCadDocumentStore.getState();
    expect(errorfulState.sourceText).toBe(vscodeE2eErrorfulWithoutA);
    expect(errorfulState.sourceUpdate.kind).toBe("editor");
    expect(errorfulState.diagnostics).toContainEqual(
      expect.objectContaining({ code: "missing-attribute-value", severity: "error" })
    );
    expect(errorfulState.elements.some((element) => element.name === "A")).toBe(false);
    expect(selection()).toEqual({
      selectedElementId: initialA!.id,
      selectedElementIds: [initialA!.id],
      selectionAnchorElementId: initialA!.id
    });

    useCadDocumentStore.getState().commitText(vscodeE2eBaseline, "editor");

    const restoredA = useCadDocumentStore.getState().elements.find((element) => element.name === "A");
    expect(restoredA?.id).toBe(initialA!.id);
    expect(useCadDocumentStore.getState().diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(selection()).toEqual({
      selectedElementId: initialA!.id,
      selectedElementIds: [initialA!.id],
      selectionAnchorElementId: initialA!.id
    });
  });

  it("clears the preserved selection when the next error-free editor revision intentionally deletes it", () => {
    useCadDocumentStore.getState().commitText(errorfulWithoutA, "editor");
    expect(selection().selectedElementId).toBe("selection-a");

    useCadDocumentStore.getState().commitText(bOnlySource, "editor");
    publishTestCanvasSelectionEligibility();
    expect(selection()).toEqual({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    });
  });

  it.each(["hidden", "disabled"] as const)(
    "prunes the preserved selection when the final valid revision makes it %s",
    (activity) => {
      useCadDocumentStore.getState().commitText(errorfulWithoutA, "editor");
      expect(selection().selectedElementId).toBe("selection-a");

      useCadDocumentStore.getState().commitText(
        activity === "hidden" ? validSource : dslFlatTextForElements([pointB]) + "\nif (false) {\npoint A = coordinate(x:0,y:0,id:selection-a)\n}",
        "editor"
      );
      publishTestCanvasSelectionEligibility(useCadDocumentStore.getState().elements,new Set(["selection-b"]));
      expect(selection()).toEqual({
        selectedElementId: null,
        selectedElementIds: [],
        selectionAnchorElementId: null
      });
    }
  );

  it("keeps unrelated selected members while an error exists elsewhere", () => {
    useCadUiStore.getState().setSelectedElementIds(["selection-a", "selection-b"], "selection-a");
    useCadDocumentStore.getState().commitText(errorfulWithBoth, "editor");

    expect(selection()).toEqual({
      selectedElementId: "selection-a",
      selectedElementIds: ["selection-a", "selection-b"],
      selectionAnchorElementId: "selection-a"
    });
  });

  it("keeps replaceTextDocument as an authoritative reset path", () => {
    useCadDocumentStore.getState().commitText(errorfulWithoutA, "editor");
    expect(selection().selectedElementId).toBe("selection-a");

    useCadDocumentStore.getState().replaceTextDocument(bOnlySource, {
      currentFilePath: "/tmp/replaced.nui",
      dirtySinceSave: false
    });
    expect(selection()).toEqual({
      selectedElementId: null,
      selectedElementIds: [],
      selectionAnchorElementId: null
    });
  });
});
