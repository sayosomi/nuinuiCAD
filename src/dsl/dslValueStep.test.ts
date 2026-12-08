// 数値ステップ入力の文字位置解決そのものが検証対象(v2の単一行呼び出し構文上で)。
import { describe, expect, it } from "vitest";
import { compileDslToElements } from "@nuinuicad/nui-language";
import { resolveDslValueStep, stepDslNumericLiteral } from "@nuinuicad/nui-language";
import type { CadElement } from "../types/geometry";

const compileElement = (source: string) => compileDslToElements(source, { elements: [] }).elements.at(-1)!;

const stepAt = (
  source: string,
  element: CadElement,
  token: string,
  direction: 1 | -1,
  committedLineText = source
) => {
  const start = source.indexOf(token);
  expect(start).toBeGreaterThanOrEqual(0);
  return resolveDslValueStep(source, element, { start, end: start }, direction, { committedLineText });
};

describe("stepDslNumericLiteral", () => {
  it("uses fixed decimal arithmetic and normalizes signs and zero", () => {
    expect(stepDslNumericLiteral("0.1", 0.2, 1)).toBe("0.3");
    expect(stepDslNumericLiteral(".2", 0.1, 1)).toBe("0.3");
    expect(stepDslNumericLiteral("-0.1", 0.1, 1)).toBe("0");
    expect(stepDslNumericLiteral("+1.50", 0.25, -1)).toBe("1.25");
    expect(stepDslNumericLiteral("-1", 10, 1)).toBe("9");
    expect(stepDslNumericLiteral("9", 1, 1)).toBe("10");
    expect(stepDslNumericLiteral("0", 10, -1)).toBe("-10");
    expect(stepDslNumericLiteral("0", 100, 1)).toBe("100");
    expect(stepDslNumericLiteral("9007199254740993", 1, 1)).toBe("9007199254740994");
    expect(stepDslNumericLiteral("-9007199254740993", 1, -1)).toBe("-9007199254740994");
  });

  it("rejects expressions, units, and exponent syntax", () => {
    for (const value of ["a + 1", "10mm", "1e3", '"1"']) {
      expect(stepDslNumericLiteral(value, 1, 1)).toBeNull();
    }
  });
});

describe("resolveDslValueStep", () => {
  it("uses the 3a target resolver for normal, dirty coordinate, and configured numeric values", () => {
    const pointSource = "point A = coordinate(x: 0.1(step: 0.2),y: 2)";
    const point = compileElement(pointSource);
    expect(stepAt(pointSource, point, "0.1", 1)).toMatchObject({ parameterKey: "x", insert: "0.3" });

    const committed = "line L = segment(start: A,end: B)";
    const line = compileElement(committed);
    const dirty = "line L = segment(start: (1, 2),end: B)";
    expect(stepAt(dirty, line, "1", 1, committed)).toMatchObject({ parameterKey: "startPoint:x", insert: "2" });
  });

  it("uses the current configured ratio and angle step without adding level switching", () => {
    const divisionSource = "point M = between(start: A,end: B,ratio: 0.25(step: 0.01))";
    const division = compileElement(divisionSource);
    expect(stepAt(divisionSource, division, "0.25", 1)).toMatchObject({ parameterKey: "ratio", insert: "0.26" });

    const arcSource = "arc Arc = arc(center: A,radius: 10,start: 15(step: 15),end: 90)";
    const arc = compileElement(arcSource);
    expect(stepAt(arcSource, arc, "15", 1)).toMatchObject({ parameterKey: "startAngleDeg", insert: "30" });
  });

  it("steps only the selected numeric literal inside expressions, including quoted expressions", () => {
    const pointSource = "point B = offset(from: A, dx: 13 + 1, dy: 0)";
    const point = compileElement(pointSource);
    expect(stepAt(pointSource, point, "13", 1)).toMatchObject({
      parameterKey: "dx", from: pointSource.indexOf("13"), to: pointSource.indexOf("13") + 2, insert: "14"
    });
    const trailingOne = pointSource.lastIndexOf("1");
    expect(resolveDslValueStep(pointSource, point, { start: trailingOne, end: trailingOne }, 1)).toMatchObject({
      parameterKey: "dx", from: trailingOne, to: trailingOne + 1, insert: "2"
    });

    const offsetSource = 'point B = offset(from: A, dx: "@幅 * 2(step: 0.25)", dy: 0)';
    const offset = compileElement(offsetSource);
    expect(stepAt(offsetSource, offset, "2", 1)).toMatchObject({
      parameterKey: "dx", from: offsetSource.indexOf("2(step:"), to: offsetSource.indexOf("2(step:") + 1, insert: "2.25"
    });
  });

  it("uses the default step for synthetic coordinates and preserves signed literal selection", () => {
    const committed = "line L = segment(start: A,end: B)";
    const line = compileElement(committed);
    const dirty = "line L = segment(start: (-0.5 + 1, 2),end: B)";
    const start = dirty.indexOf("-0.5");
    expect(resolveDslValueStep(dirty, line, { start, end: start }, 1, { committedLineText: committed })).toMatchObject({
      parameterKey: "startPoint:x", from: start, to: start + 4, insert: "0.5",
      selection: { start, end: start + 3 }
    });
  });

  it("#2141 steps the literal at its exact end before an ineligible operator", () => {
    const source = "point B = offset(from: A, dx: 12+3, dy: 0)";
    const element = compileElement(source);
    const expressionStart = source.indexOf("12+3");
    const plus = expressionStart + 2;
    const right = plus + 1;
    expect(resolveDslValueStep(source, element, { start: plus, end: plus }, 1)).toEqual({
      parameterKey: "dx", from: expressionStart, to: plus, insert: "13",
      selection: { start: expressionStart, end: plus }
    });
    expect(resolveDslValueStep(source, element, { start: right, end: right }, 1)).toEqual({
      parameterKey: "dx", from: right, to: right + 1, insert: "4",
      selection: { start: right, end: right + 1 }
    });

    const spaced = "point B = offset(from: A, dx: 12 + 3, dy: 0)";
    const operator = spaced.indexOf("+");
    expect(resolveDslValueStep(spaced, compileElement(spaced), { start: operator, end: operator }, 1)).toBeNull();
  });

  it("rejects expression-wide and partial selections and non-literals", () => {
    const source = "point B = offset(from: A, dx: 12+3, dy: 0)";
    const element = compileElement(source);
    const expressionStart = source.indexOf("12+3");
    expect(resolveDslValueStep(source, element, { start: expressionStart, end: expressionStart + 4 }, 1)).toBeNull();
    expect(resolveDslValueStep(source, element, { start: expressionStart, end: expressionStart + 1 }, 1)).toBeNull();

    for (const expression of ["1e3", "10mm", "version 2", "@value1"]) {
      const live = `point B = offset(from: A dx: ${expression} dy: 0)`;
      const start = live.indexOf(expression);
      expect(resolveDslValueStep(live, element, { start, end: start }, 1)).toBeNull();
    }

    const textSource = 'text Label = label(text: "version 2",anchor: A,size: 4)';
    const text = compileElement(textSource);
    const textStart = textSource.indexOf("2");
    expect(resolveDslValueStep(textSource, text, { start: textStart, end: textStart }, 1)).toBeNull();
  });

  it("toggles booleans and cycles choices, but leaves other parameter kinds untouched", () => {
    const booleanSource = "line L = offset(sources: [AB],distance: 10,side: @right,closed: false)";
    const booleanLine = compileElement(booleanSource);
    expect(stepAt(booleanSource, booleanLine, "false", 1)).toMatchObject({ parameterKey: "closed", insert: "true" });
    expect(stepAt(booleanSource, booleanLine, "false", -1)).toMatchObject({ parameterKey: "closed", insert: "true" });

    const choiceSource = "line L = offset(sources: [AB],distance: 10,side: @right)";
    const choiceLine = compileElement(choiceSource);
    expect(stepAt(choiceSource, choiceLine, "@right", 1)).toMatchObject({ parameterKey: "side", insert: "@left" });
    expect(stepAt(choiceSource, choiceLine, "@right", -1)).toMatchObject({ parameterKey: "side", insert: "@left" });
    const wrappedChoiceSource = "line L = offset(sources: [AB],distance: 10,side: @left)";
    const wrappedLine = compileElement(wrappedChoiceSource);
    expect(stepAt(wrappedChoiceSource, wrappedLine, "@left", 1)).toMatchObject({ parameterKey: "side", insert: "@right" });
    expect(stepAt(wrappedChoiceSource, wrappedLine, "@left", -1)).toMatchObject({ parameterKey: "side", insert: "@right" });

    const curveSideSource = "point P = tangentOffset(line: C, base: A, curveSide: @convex, distance: 3)";
    const curveSideElement = compileElement(curveSideSource);
    expect(stepAt(curveSideSource, curveSideElement, "@convex", 1)).toMatchObject({ parameterKey: "curveSide", insert: "@concave" });
    expect(stepAt(curveSideSource, curveSideElement, "@convex", -1)).toMatchObject({ parameterKey: "curveSide", insert: "@concave" });
    const wrappedCurveSideSource = "point P = tangentOffset(line: C, base: A, curveSide: @concave, distance: 3)";
    const wrappedCurveSideElement = compileElement(wrappedCurveSideSource);
    expect(stepAt(wrappedCurveSideSource, wrappedCurveSideElement, "@concave", 1)).toMatchObject({ parameterKey: "curveSide", insert: "@convex" });

    const textSource = 'text Label = label(text: "true",anchor: A,size: 4)';
    const text = compileElement(textSource);
    expect(stepAt(textSource, text, "true", 1)).toBeNull();

    const lineSource = "line L = segment(start: A,end: B)";
    const line = compileElement(lineSource);
    expect(stepAt(lineSource, line, "A", 1)).toBeNull();
    expect(stepAt(lineSource, line, "line", 1)).toBeNull();

  });

  it("accepts a caret at a target start or end, and exact target selection, never a partial selection", () => {
    const source = "point A = coordinate(x: 12,y: 0)";
    const point = compileElement(source);
    const start = source.indexOf("12");
    expect(resolveDslValueStep(source, point, { start, end: start + 2 }, 1)).toMatchObject({ insert: "13" });
    expect(resolveDslValueStep(source, point, { start, end: start + 1 }, 1)).toBeNull();
    expect(resolveDslValueStep(source, point, { start: start + 2, end: start + 2 }, 1)).toMatchObject({ insert: "13" });
  });

  it("keeps the updated literal selected across digit, sign, and decimal changes", () => {
    const cases: Array<{ source: string; direction: 1 | -1; expected: string }> = [
      { source: "point B = offset(from: A, dx: 130, dy: 9)", direction: 1, expected: "10" },
      { source: "point B = offset(from: A, dx: 130, dy: 99)", direction: 1, expected: "100" },
      { source: "point B = offset(from: A, dx: 130, dy: 10)", direction: -1, expected: "9" },
      { source: "point B = offset(from: A, dx: 130, dy: -1)", direction: -1, expected: "-2" },
      { source: "point B = offset(from: A, dx: 130, dy: -0.5)", direction: 1, expected: "0.5" }
    ];
    for (const { source, direction, expected } of cases) {
      const element = compileElement(source);
      const start = source.lastIndexOf("dy:") + 4;
      const caret = source.lastIndexOf(")");
      const result = resolveDslValueStep(source, element, { start: caret, end: caret }, direction);
      expect(result).toMatchObject({ parameterKey: "dy", insert: expected });
      expect(result?.selection).toEqual({ start, end: start + expected.length });
    }
  });
});
