import { beforeEach, describe, expect, it } from "vitest";
import { initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { publishTestCanvasSelectionEligibility } from "../test/canvasSelectionTestUtils";
import { cycleElementActivity, setElementActivity, setElementsActivity } from "./selectionCommands";
import { projectCanvasLayerPresentation, canvasLayerVisibleElementIds } from "../model/canvasLayerPresentation";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

const source = "nui 1\nlayer Guide\npoint A in Guide = coordinate(x: 0, y: 0)\npoint B = coordinate(x: 1, y: 1)\nline AB = segment(start: A, end: B)";
const named = (name:string) => useCadDocumentStore.getState().elements.find(e=>e.name===name)!;
describe("retired authored activity commands and view-only selection", () => {
  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
    useCadUiStore.setState(initialCadUiState());
    useCadDocumentStore.getState().commitText(source,"test");
    publishTestCanvasSelectionEligibility();
  });
  it.each(["visible","hidden","disabled"] as const)("refuses retired single or multiple activity edit (%s) without history", activity => {
    const before=useCadDocumentStore.getState();
    useCadUiStore.getState().setSelectedElementIds([named("A").id,named("B").id]);
    cycleElementActivity(named("A").id);
    setElementActivity(named("A").id,activity);
    setElementsActivity(activity);
    const after=useCadDocumentStore.getState();
    expect(after.sourceText).toBe(before.sourceText);
    expect(after.sourceRevision).toBe(before.sourceRevision);
    expect(after.past).toEqual(before.past);
    expect(after.elements).toEqual(before.elements);
  });
  it("prunes only the hidden-layer selection after a fresh Canvas frame, without source or undo changes", () => {
    const before=useCadDocumentStore.getState();
    const a=named("A"), b=named("B");
    useCadUiStore.getState().setSelectedElementIds([a.id,b.id],a.id);
    const compiled=before.doc;
    const evaluation=evaluateElements(before.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    const projection=projectCanvasLayerPresentation({compiledDocument:compiled,elements:before.elements,evaluation});
    const layer=projection.layers.find(row=>row.name==="Guide")!;
    expect(layer).toBeDefined();
    expect(evaluation.computedGeometry.has(a.id)).toBe(true);
    expect(evaluation.computedGeometry.has(named("AB").id)).toBe(true);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([a.id,b.id]);
    const visible=canvasLayerVisibleElementIds(evaluation.effectiveVisibleElementIds??new Set(),{...projection,hiddenLayerIds:new Set([layer.id])});
    publishTestCanvasSelectionEligibility(before.elements,visible);
    expect(useCadUiStore.getState().selectedElementIds).toEqual([b.id]);
    expect(useCadDocumentStore.getState().sourceText).toBe(source);
    expect(useCadDocumentStore.getState().past).toEqual(before.past);
  });
});
