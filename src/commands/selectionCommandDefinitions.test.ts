import { beforeEach, describe, expect, it } from "vitest";
import { initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { publishTestCanvasSelectionEligibility } from "../test/canvasSelectionTestUtils";
import { moveElementsToInsertionIndexWithParent } from "./selectionCommands";
import { selectionCommandDefinitions } from "./selectionCommandDefinitions";

describe("selection move commands", () => {
  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
  });

  it("moves only the cursor-owned group and its complete subtree", () => {
    useCadDocumentStore.getState().commitText([
      "nui 1",
      "point Before = coordinate(x: 0, y: 0)",
      "group G {",
      "  point Child = coordinate(x: 1, y: 1)",
      "}",
      "point After = coordinate(x: 2, y: 2)"
    ].join("\n"), "test");
    const elements = useCadDocumentStore.getState().elements;
    publishTestCanvasSelectionEligibility(elements);
    const group = elements.find((element) => element.name === "G")!;
    useCadUiStore.getState().setSelectedElementIds(elements.map((element) => element.id), elements[0]!.id);

    const current = useCadDocumentStore.getState();
    selectionCommandDefinitions.moveSelectedElementUp.run({
      foldedSourceMove: {
        elementId: group.id, sourceRevision: current.sourceRevision, sourceText: current.sourceText,
        isCurrent: () => true
      }
    });

    expect(useCadDocumentStore.getState().elements.map((element) => element.name)).toEqual([
      "G", "Child", "Before", "After"
    ]);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([
      elements.find((element) => element.name === "Before")!.id,
      elements.find((element) => element.name === "Child")!.id,
      elements.find((element) => element.name === "After")!.id
    ]);
    expect(useCadUiStore.getState().selectedElementId).toBe(elements.find((element) => element.name === "Before")!.id);
    expect(useCadDocumentStore.getState().sourceText).toMatch(
      /group G \{\n {2}point Child = coordinate\(x: 1, y: 1\)\n\}\npoint Before/
    );
  });
  it("#2161 refuses an imported read-only member without dropping it from moves, even with a bare Source flag", () => {
    useCadDocumentStore.getState().commitText([
      "nui 1",
      "point Before = coordinate(x: 0, y: 0)",
      "group G {",
      "  point Child = coordinate(x: 1, y: 1)",
      "}",
      "point After = coordinate(x: 2, y: 2)"
    ].join("\n"), "test");
    const current = useCadDocumentStore.getState();
    const group = current.elements.find(element => element.name === "G")!;
    const after = current.elements.find(element => element.name === "After")!;
    const available = [...current.elements.map(element => element.id), "read-only-runtime"];
    const imported = { ...after, id: "read-only-runtime" };
    const presentation = [...current.elements, imported];
    const ui = useCadUiStore.getState();
    ui.setCanvasSelectionEligibility(presentation, new Set(available), new Set([imported.id]));
    ui.applySelection(presentation, {
      selectedElementId: after.id, selectedElementIds: [after.id, imported.id], selectionAnchorElementId: after.id
    });
    const bareFlag = { moveCursorElementOnly: true, elementId: after.id };
    expect(selectionCommandDefinitions.moveSelectedElementUp.run(bareFlag)).toBe(false);
    expect(selectionCommandDefinitions.moveSelectedElementDown.run(bareFlag)).toBe(false);
    expect(moveElementsToInsertionIndexWithParent([after.id], 0)).toBe(false);
    expect(selectionCommandDefinitions.deleteSelectedElement.run()).toBe(false);
    const proof = {
      elementId: group.id, sourceRevision: current.sourceRevision, sourceText: current.sourceText, isCurrent: () => false
    };
    expect(selectionCommandDefinitions.moveSelectedElementUp.run({ foldedSourceMove: proof })).toBe(false);
    expect(useCadDocumentStore.getState().sourceText).toBe(current.sourceText);
    expect(useCadDocumentStore.getState().sourceRevision).toBe(current.sourceRevision);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([after.id, imported.id]);

    selectionCommandDefinitions.moveSelectedElementUp.run({ foldedSourceMove: { ...proof, isCurrent: () => true } });
    expect(useCadDocumentStore.getState().elements.map(element => element.name)).toEqual(["G", "Child", "Before", "After"]);
  });

});

describe("Canvas selection commands", () => {
  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
  });

  it("clears single and multi-selection through the shared selection owner", () => {
    const elements = useCadDocumentStore.getState().elements;
    useCadUiStore.getState().setSelectedElementIds(elements.slice(0, 2).map((element) => element.id));

    selectionCommandDefinitions.clearCanvasSelection.run();

    expect(useCadUiStore.getState().selectedElementId).toBeNull();
    expect(useCadUiStore.getState().selectedElementIds).toEqual([]);
    expect(useCadUiStore.getState().selectionAnchorElementId).toBeNull();
  });

  it("does not declare a default ArrowLeft shortcut for parent-group selection", () => {
    expect("shortcuts" in selectionCommandDefinitions.selectParentGroup).toBe(false);
  });
});
