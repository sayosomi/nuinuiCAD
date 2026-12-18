import { expect, it } from "vitest";
import { queryDslSelectedLegacyNumericEvaluationResult, readDslSelectedLegacyNumericInspectionRow } from "@nuinuicad/nui-language";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { fixtureFromSource, optionsFor } from "./evaluationParitySupport";

it("#2152 publishes the exact ordinary child only after its point succeeds", () => {
  for (const y of ["2 + 3 + 4", "2 / 0"]) {
    const line = `point P = coordinate(x: 2 + 3 + 4, y: ${y})`;
    const fixture = fixtureFromSource("nui 1\n" + line, true);
    const doc = fixture.compiled!.doc;
    for (const [index, value, expression] of [
      [line.indexOf("+"), 5, "2 + 3"],
      [line.indexOf("+", line.indexOf("+") + 1), 9, "2 + 3 + 4"]
    ] as const) {
      const target = queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 1, character: index })!;
      const normal = evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture));
      const { inspectionResult, ...rest } = evaluateElementsReferencePayload(fixture.elements, {
        ...optionsFor(fixture), inspectionSelector: target.selector
      });
      expect(rest).toEqual(normal);
      if (y === "2 / 0") expect(inspectionResult).toMatchObject({ status: "unavailable" });
      else {
        expect(inspectionResult).toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: 9 } });
        expect(readDslSelectedLegacyNumericInspectionRow(doc, target, inspectionResult))
          .toMatchObject({ expression, value: { kind: "number", value } });
      }
    }
  }
});
