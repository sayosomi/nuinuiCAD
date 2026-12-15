import { isAbsolute } from "node:path";
import { expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { createRustStdioParityClient, fixtureFromSource, isRustEligibleFixture, optionsFor } from "./evaluationParitySupport";

const orderControl = ["for j in range(min: 0, max: 1, step: 1) carry ignored: number = 0 {",
  "  next ignored = ignored + 1", "}"];
const immutableRust = () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable canonical Rust stdio");
  return createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
};

it.each([
  { condition: true, ordered: false }, { condition: false, ordered: false },
  { condition: true, ordered: true }, { condition: false, ordered: true }
])("#2432 standalone if($condition) preserves real conditional state (ordered=$ordered)", async ({ condition, ordered }) => {
  const fixture = fixtureFromSource(["nui 1", ...(ordered ? orderControl : []), `if (${condition}) {`,
    "  const value: number = 12", "  point P = coordinate(x: value, y: 0)", "}"].join("\r\n"), true);
  expect(fixture.compiled?.diagnostics).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const options = optionsFor(fixture);
  const input = buildRustEvaluationInput(fixture.elements, options);
  expect(Boolean(options.bindingVersions?.requiresExecutionOrdering)).toBe(ordered);
  expect(Boolean(input.bindingVersions)).toBe(ordered);
  expect(Boolean(input.scalarProgram)).toBe(!ordered);
  const owner = fixture.elements.find(element => element.type === "conditionalGroup");
  const point = fixture.elements.find(element => element.name === "P");
  if (!owner || !point) throw new Error("missing actual branch or point");
  const rust = immutableRust();
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.conditionEvaluationTraces?.get(owner.id)?.finalEvaluation).toMatchObject({
        status: "ok", value: { kind: "boolean", value: condition }
      });
      if (condition) {
        expect(evaluated.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 12, y: 0 });
      } else {
        expect(evaluated.computedGeometry.has(point.id)).toBe(false);
      }
      expect(evaluated.conditionInactiveElementIds?.has(point.id)).toBe(!condition);
      expect(evaluated.effectiveEnabledElementIds?.has(point.id)).toBe(condition);
    }
  } finally { await rust.dispose(); }
});
