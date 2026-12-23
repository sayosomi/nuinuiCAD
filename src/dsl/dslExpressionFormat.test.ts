import { describe, expect, it } from "vitest";
import { normalizeNumericExpressionInput } from "../geometry/numericExpressions";
import { createElementNameContext } from "@nuinuicad/nui-language";
import { compileDslToElements } from "@nuinuicad/nui-language";
import { formatNumericValueForDsl } from "@nuinuicad/nui-language";

const buildElements = () => {
  const result = compileDslToElements(
    ["point A = coordinate(x: 0, y: 0, id: p1)","point 前上 = coordinate(x: 0, y: 1, id: p10)",
      "point X = coordinate(x: 3, y: 3, id: p2)","point Other = coordinate(x: 4, y: 4, id: p3)",
      "line AB = segment(start: A, end: 前上, id: l1)"].join("\n"),{ elements: [] }
  );
  expect(result.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  // This formatter operates on the runtime model, including structural
  // containers still used internally. Do not parse retired Source syntax.
  return [{id:"g1",name:"G",type:"group",activity:"visible"} as const,
    ...result.elements.map(e=>e.id==="p3"?{...e,name:"X",parentGroupId:"g1"}:e)];
};

const elements = buildElements();

const roundTrip = (expression: string) =>
  normalizeNumericExpressionInput(
    formatNumericValueForDsl({ kind: "expression", expression }, elements),
    elements
  );

describe("formatNumericValueForDsl", () => {
  it("formats plain numbers like the serializer", () => {
    expect(formatNumericValueForDsl(42, elements)).toBe("42");
    expect(formatNumericValueForDsl(-1.5, elements)).toBe("-1.5");
  });

  it("round-trips measurement property references with English keys", () => {
    expect(formatNumericValueForDsl({ kind: "expression", expression: "l1.length + 20" }, elements)).toBe("AB.length + 20");
    expect(roundTrip("l1.length + 20")).toBe("l1.length + 20");
  });

  it("round-trips bare ids in function arguments", () => {
    expect(formatNumericValueForDsl({ kind: "expression", expression: "distance(p1, l1)" }, elements)).toBe("distance(A, AB)");
    expect(roundTrip("distance(p1, l1)")).toBe("distance(p1, l1)");
  });

  it("round-trips derived point references in function arguments", () => {
    expect(formatNumericValueForDsl({ kind: "expression", expression: "distance(l1:start, p1)" }, elements)).toBe("distance(AB:start, A)");
    expect(roundTrip("distance(l1:start, p1)")).toBe("distance(l1:start, p1)");
  });

  it("uses qualified tokens for shadowed names in other scopes", () => {
    const formatted = formatNumericValueForDsl({ kind: "expression", expression: "distance(p2, p3)" }, elements);
    expect(formatted).toBe("distance(X, G::X)");
    expect(roundTrip("distance(p2, p3)")).toBe("distance(p2, p3)");
  });

  it("round-trips non-ASCII names", () => {
    expect(roundTrip("distance(p10, p1)")).toBe("distance(p10, p1)");
    expect(roundTrip("p10.x + 1")).toBe("p10.x + 1");
  });

  it("emits a bare measurement property reference", () => {
    expect(
      formatNumericValueForDsl({ kind: "expression", expression: "l1.length + 20" }, elements)
    ).toBe("AB.length + 20");
  });

  it("correctly locates the element head for a multi-segment property path (fixes a pre-Task-51 greedy-match bug)", () => {
    expect(
      formatNumericValueForDsl({ kind: "expression", expression: "l1.startPoint.x" }, elements)
    ).toBe("AB.startPoint.x");
  });

  it("round-trips the bare property form through normalize", () => {
    const formatted = formatNumericValueForDsl({ kind: "expression", expression: "l1.length + 20" }, elements);
    expect(normalizeNumericExpressionInput(formatted, elements)).toBe("l1.length + 20");
  });

  it("keeps unresolvable ids as raw tokens without throwing", () => {
    expect(formatNumericValueForDsl({ kind: "expression", expression: "@variable-missing + 5" }, elements)).toBe("@variable-missing + 5");
    expect(formatNumericValueForDsl({ kind: "expression", expression: "missing-id.length" }, elements)).toBe("missing-id.length");
  });

  it.each([
    ["l1.length + l1.endPoint.x", "AB#length + AB#end#x"],
    ["distance(l1:start, p1)", "distance(AB#start, A)"],
    ["distance(p1:start, p1)", "distance(p1:start, A)"],
    ["p1.length + missing-id.x + l1.unknown", "p1.length + missing-id.x + l1.unknown"],
    ['text("l1.length") + l1.length', 'text("l1.length") + AB#length'],
    ["AB#length", "AB#length"]
  ])("formats only proven authored geometry in %s", (expression, expected) => {
    expect(formatNumericValueForDsl({ kind: "expression", expression }, elements, undefined, undefined, true)).toBe(expected);
  });

  it("keeps formatting equivalent with and without a prebuilt name context", () => {
    const context = createElementNameContext(elements);

    for (const value of [
      { kind: "expression" as const, expression: "distance(p1, l1) + l1.length" },
      { kind: "expression" as const, expression: "distance(p2, p3)" },
      42
    ]) {
      expect(formatNumericValueForDsl(value, elements, undefined, context)).toBe(
        formatNumericValueForDsl(value, elements)
      );
    }
  });
});
