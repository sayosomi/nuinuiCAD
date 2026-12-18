import { expect, it, vi } from "vitest";
import { Parser } from "@nuinuicad/nui-language";
import type { ComputedGeometry, DependencyError } from "../types/geometry";
import { evaluateNumericValue, evaluateSelectedNumericValue } from "./numericExpressionsRuntime";
import { getPointAnchorOrError, pointAnchorOrErrorWithObservation } from "./evaluationContext";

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

it("#2152 binds only the selected anchor axis without changing ordinary error order", () => {
  const element = { id: "owner", name: "Owner", type: "freePoint" as const, x: 0, y: 0, activity: "visible" as const };
  const value = (expression: string) => ({ kind: "expression" as const, expression });
  const parse = vi.spyOn(Parser.prototype, "parse");
  const parseSelected = vi.spyOn(Parser.prototype, "parseWithSelectedArithmeticReduction");
  const receipt = vi.fn();
  const observed = pointAnchorOrErrorWithObservation({
    axis: "y", operator: { start: 0, end: 7 }, consumedOperand: true, record: receipt
  });
  const run = (evaluate: typeof getPointAnchorOrError, x: string, y: string) => {
    const errors: DependencyError[] = [];
    const point = evaluate(element, { mode: "coordinate", x: value(x), y: value(y) },
      "start", new Map(), new Map(), errors);
    return { point, errors };
  };
  try {
    const ordinary = run(getPointAnchorOrError, "(2 + 3) * 4", "(2 + 3) * 4");
    expect(ordinary).toMatchObject({ point: { x: 20, y: 20 }, errors: [] });
    expect(parse).toHaveBeenCalledTimes(2);
    expect(parseSelected).not.toHaveBeenCalled();
    expect(run(observed, "(2 + 3) * 4", "(2 + 3) * 4")).toEqual(ordinary);
    expect(parse).toHaveBeenCalledTimes(4);
    expect(parseSelected).toHaveBeenCalledTimes(1);
    expect(receipt).toHaveBeenCalledExactlyOnceWith({ span: { start: 0, end: 7 }, value: 5 });

    receipt.mockClear();
    const failed = run(getPointAnchorOrError, "1 / 0", "2 / 0");
    expect(failed.point).toBeUndefined();
    expect(failed.errors.map(error => error.missingDependencyId)).toEqual(["1 / 0", "2 / 0"]);
    expect(run(observed, "1 / 0", "2 / 0")).toEqual(failed);
    expect(receipt).not.toHaveBeenCalled();
  } finally {
    parseSelected.mockRestore();
    parse.mockRestore();
  }
});
