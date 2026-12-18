import { expect, it } from "vitest";
import type { ComputedGeometry } from "../types/geometry";
import { evaluateNumericValue } from "./numericExpressionsRuntime";

it("#2152 requests an exact selected arithmetic reduction from the existing expression runtime", () => {
  const computedGeometry = new Map<string, ComputedGeometry>([
    ["A", { kind: "point", elementId: "A", name: "A", x: 0, y: 0 }],
    ["B", { kind: "point", elementId: "B", name: "B", x: 0, y: 3 }]
  ]);
  const expression = "distance(A, B) + -12 + 1";
  const options = { value: { kind: "expression" as const, expression }, computedGeometry, elementsById: new Map() };
  expect(evaluateNumericValue(options)).toEqual({ value: -8 });
  expect(evaluateNumericValue({ ...options, selectedArithmeticOperator: { start: 15, end: 16 } }))
    .toEqual({ value: -8, arithmeticReduction: { span: { start: 0, end: 20 }, value: -9 } });
  expect(evaluateNumericValue({ ...options, selectedArithmeticOperator: { start: 21, end: 22 } }))
    .toEqual({ value: -8, arithmeticReduction: { span: { start: 0, end: 24 }, value: -8 } });
  const failed = evaluateNumericValue({
    ...options,
    value: { kind: "expression", expression: expression + " + 1 / 0" },
    selectedArithmeticOperator: { start: 15, end: 16 }
  });
  expect(failed.error).toBeDefined();
  expect(failed.arithmeticReduction).toBeUndefined();
});
