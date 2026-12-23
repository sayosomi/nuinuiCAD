import { beforeEach, describe, expect, it } from "vitest";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import { initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { createElementPresentationStatusIndex } from "./elementPresentationStatus";

beforeEach(() => {
  useCadDocumentStore.setState(initialCadDocumentState());
});

describe("createElementPresentationStatusIndex", () => {
  it("rejects retired authored activity and leaves current drawable state intact", () => {
    useCadDocumentStore.getState().commitText("nui 1\npoint P = coordinate(x:0,y:0)","test");
    const before=useCadDocumentStore.getState().elements;
    useCadDocumentStore.getState().commitText("nui 1\npoint P = coordinate(x:0,y:0,visible:false)","test");
    const current=useCadDocumentStore.getState();
    expect(current.elements).toEqual(before);
    expect(current.diagnostics.map(item=>item.code)).toContain("retired-activity-element-visible");
  });

  it("does not project occurrence-owned geometry value errors onto drawable elements or groups", () => {
    const elements = [
      { id: "group", name: "G", type: "group" as const, activity: "visible" as const },
      { id: "point", name: "P", type: "freePoint" as const, activity: "visible" as const, parentGroupId: "group", x: 0, y: 0 }
    ];
    const status = createElementPresentationStatusIndex({
      elements,
      evaluation: {
        ...emptyEvaluationResult(elements),
        geometryValueErrors: [{
          occurrence: { sourceStatementId: "statement:value", instancePath: ["instance:one"] },
          message: "Geometry value construction is incompatible with its declared interface type."
        }]
      },
      groupFoldById: new Map(),


    });

    expect(status.get(elements[1]!.id)?.hasError).toBe(false);
    expect(status.get(elements[0]!.id)?.hasError).toBe(false);
  });
});
