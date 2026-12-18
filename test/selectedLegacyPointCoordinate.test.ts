import { expect, it, vi } from "vitest";
import { evaluatePointElement } from "../src/geometry/pointEvaluators";
import type { ElementEvaluationContext } from "../src/geometry/elementEvaluatorTypes";
import { fixtureFromSource } from "./evaluationParitySupport";

const setup = (x: string, y: string, key: "x" | "y", operator: { start: number; end: number }) => {
  const fixture = fixtureFromSource(`nui 1\npoint P = coordinate(x: ${x}, y: ${y})`);
  expect(fixture.compiled?.status).toBe("valid");
  const point = fixture.elements.find(element => element.name === "P")!;
  const applied = vi.fn();
  const context: ElementEvaluationContext = {
    computedGeometry: new Map(),
    elementsById: new Map(fixture.elements.map(element => [element.id, element])),
    errors: [],
    warnings: [],
    disabledByGroupId: new Map(),
    localVariables: { localVariableValues: new Map(), localVariableNames: new Map() },
    observeLegacyPointCoordinate: { key, operator, applied }
  };
  evaluatePointElement(point, context);
  return { point, context, applied };
};

it.each([["x", 5, 7], ["y", 3, 7]] as const)(
  "reports only the %s operand's actual reduction after the point is committed",
  (key, selected, coordinate) => {
    const { point, context, applied } = setup("8 - 3 + 2", "6 - 3 + 4", key, { start: 2, end: 3 });
    expect(context.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 7, y: 7 });
    expect(applied).toHaveBeenCalledExactlyOnceWith({ span: { start: 0, end: 5 }, value: selected }, coordinate);
    expect(context.errors).toEqual([]);
  }
);

it("withholds a provisional reduction when the other coordinate fails", () => {
  const { point, context, applied } = setup("8 - 3 + 2", "1 / 0", "x", { start: 2, end: 3 });
  expect(context.errors).not.toHaveLength(0);
  expect(context.computedGeometry.has(point.id)).toBe(false);
  expect(applied).not.toHaveBeenCalled();
});

it("withholds an unmatched interval without changing a valid point", () => {
  const { point, context, applied } = setup("8 - 3 + 2", "6 - 3 + 4", "x", { start: 3, end: 4 });
  expect(context.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 7, y: 7 });
  expect(applied).not.toHaveBeenCalled();
});
