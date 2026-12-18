import { expect, it, vi } from "vitest";
import { Parser } from "@nuinuicad/nui-language";
import type { ComputedGeometry } from "../types/geometry";
import { evaluateNumericValue, evaluateSelectedNumericValue } from "./numericExpressionsRuntime";

it("#2152 requests an exact selected arithmetic reduction from the existing expression runtime", () => {
  const computedGeometry = new Map<string, ComputedGeometry>([
    ["A", { kind: "point", elementId: "A", name: "A", x: 0, y: 0 }],
    ["B", { kind: "point", elementId: "B", name: "B", x: 0, y: 3 }]
  ]);
  const expression = "distance(A, B) + -12 + 1";
  const options = { value: { kind: "expression" as const, expression }, computedGeometry, elementsById: new Map() };
  expect(evaluateNumericValue(options)).toEqual({ value: -8 });
  expect(evaluateSelectedNumericValue(options, { start: 15, end: 16 }))
    .toEqual({ value: -8, arithmeticReduction: { span: { start: 0, end: 20 }, value: -9 } });
  expect(evaluateSelectedNumericValue(options, { start: 21, end: 22 }))
    .toEqual({ value: -8, arithmeticReduction: { span: { start: 0, end: 24 }, value: -8 } });
  const failed = evaluateSelectedNumericValue({
    ...options,
    value: { kind: "expression", expression: expression + " + 1 / 0" }
  }, { start: 15, end: 16 });
  expect(failed.error).toBeDefined();
  expect(failed.arithmeticReduction).toBeUndefined();
});

it("#2152 ordinary numeric ingress does not read observation arguments and selected ingress parses once", () => {
  const expression = "(2 + 3) * 4";
  const args = { value: { kind: "expression" as const, expression }, computedGeometry: new Map(), elementsById: new Map() };
  const observedRead = vi.fn();
  const unselected = new Proxy(args, {
    get(target, property, receiver) {
      if (property === "selectedArithmeticOperator" || property === "selectedConsumedValue") observedRead(property);
      return Reflect.get(target, property, receiver);
    }
  });
  const parse = vi.spyOn(Parser.prototype, "parse");
  const parseSelected = vi.spyOn(Parser.prototype, "parseWithSelectedArithmeticReduction");
  try {
    expect(evaluateNumericValue(unselected)).toEqual({ value: 20 });
    expect(observedRead).not.toHaveBeenCalled();
    expect(parse).toHaveBeenCalledTimes(1);
    expect(parseSelected).not.toHaveBeenCalled();
    expect(evaluateSelectedNumericValue(args, { start: 0, end: 7 }, true)).toEqual({
      value: 20, arithmeticReduction: { span: { start: 0, end: 7 }, value: 5 }
    });
    expect(parse).toHaveBeenCalledTimes(2);
    expect(parseSelected).toHaveBeenCalledTimes(1);
  } finally {
    parseSelected.mockRestore();
    parse.mockRestore();
  }
});
