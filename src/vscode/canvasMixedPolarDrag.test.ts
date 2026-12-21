import { describe, expect, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { projectMixedPolarDrag } from "../model/mixedPolarDrag";
import { mixedPolarDragConstraintFor } from "./canvasMixedPolarDrag";

describe("Canvas mixed polar drag angle authority", () => {
  it("uses the evaluator's normalized downward direction, not its negative equivalent", () => {
    const source = [
      "nui 1",
      "point O = coordinate(x: 0, y: 0)",
      "point Heading = coordinate(x: 0, y: -40)",
      "point P = polar(from: O, angle: angle(O, Heading), distance: 10)"
    ].join("\n");
    const compiled = compileFreshCanonicalText(source, true).currentCompiled;
    if (!isLastGoodDslDocument(compiled)) throw new Error("Expected the ordinary polar fixture to compile");
    const elements = compiled.document.elements;
    const point = elements.find(element => element.name === "P");
    if (point?.type !== "polarOffsetPoint") throw new Error("Expected the ordinary authored polar point");
    const evaluation = evaluateElementsReference(elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(evaluation.errors).toEqual([]);
    const constraint = mixedPolarDragConstraintFor(compiled, evaluation, point, 0);
    expect(constraint).toMatchObject({ fixed: "angle", angleDeg: 270 });
    if (!constraint) throw new Error("Expected the current point to be draggable");
    // The SVG coordinates can't distinguish opposite signs at this scale.
    // Check the geometry before projection to screen so -90 cannot pass.
    expect(projectMixedPolarDrag(constraint, 0, -6)?.point.x).toBeLessThan(0);
  });
});
