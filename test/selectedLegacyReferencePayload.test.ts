import { expect, it } from "vitest";
import { isCurrentSelectedLegacyNumericInspectionSelector, queryDslSelectedLegacyNumericEvaluationResult, readDslSelectedLegacyNumericInspectionRow } from "@nuinuicad/nui-language";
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

it("#2152 does not admit a compiler-typed root in either mode or a legacy point nested in a group", () => {
  const bodies = [
    { prefix: ["const n: number = 5"], point: "point P = coordinate(x: 2 + n + 4, y: 0)", ordered: false, typed: true },
    { prefix: [
      "for i in range(min: 0, max: 0, step: 1) carry n: number = 0 {",
      "  next n = n + 1", "}"
    ], point: "point P = coordinate(x: 2 + n + 4, y: 0)", ordered: true, typed: true },
    { prefix: ["group G {"], point: "  point P = coordinate(x: 2 + 3 + 4, y: 0)", suffix: ["}"], ordered: false, typed: false }
  ];
  for (const { prefix, point, suffix, ordered, typed } of bodies) {
    const fixture = fixtureFromSource(["nui 1", ...prefix, point, ...suffix ?? []].join("\n"), true);
    const options = optionsFor(fixture);
    const doc = fixture.compiled!.doc;
    const element = fixture.elements.find(element => element.name === "P")!;
    expect(!!options.bindingVersions?.requiresExecutionOrdering).toBe(ordered);
    expect(!!options.numericBindingEntries?.find(entry => entry.elementId === element.id &&
      entry.parameterKey === "x")?.typedExpression).toBe(typed);
    const target = queryDslSelectedLegacyNumericEvaluationResult(doc, { line: prefix.length + 1, character: point.indexOf("+") });
    expect(target).toBeNull();
    const { inspectionResult, ...actual } = evaluateElementsReferencePayload(fixture.elements, {
      ...options,
      inspectionSelector: target?.selector ?? {
        ownerKind: "drawableLegacyNumeric", mode: ordered ? "ordered" : "ordinary",
        elementId: element.id, parameterKey: "x", rootSpan: { start: 0, end: 9 },
        targetSpan: { start: 2, end: 3 }, targetPath: []
      }
    });
    expect(actual).toEqual(evaluateElementsReferencePayload(fixture.elements, options));
    expect(inspectionResult).toMatchObject({ status: "unavailable" });
  }
});

it("#2152 observes the exact ordinary segment anchor axis in the existing evaluation", () => {
  for (const failed of [false, true]) {
    const line = `line P = segment(start: (2 + 3 + 4, 2 + 3 + 4), end: (2 + 3 + 4, ${failed ? "2 / 0" : "15"}))`;
    const fixture = fixtureFromSource("nui 1\n// 縫い代🧵\n" + line, true);
    const doc = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    expect(options.numericBindingEntries ?? []).toEqual([]);
    const plus = Array.from(line.matchAll(/\+/g), match => match.index);
    for (const [column, key, value] of [
      [plus[0]!, "startPoint:x", 5], [plus[3]!, "startPoint:y", 9], [plus[4]!, "endPoint:x", 5]
    ] as const) {
      const target = queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 2, character: column })!;
      expect(target.selector.parameterKey).toBe(key);
      expect(isCurrentSelectedLegacyNumericInspectionSelector(doc, target.selector)).toBe(true);
      const { inspectionResult, ...normal } = evaluateElementsReferencePayload(fixture.elements, {
        ...options, inspectionSelector: target.selector
      });
      expect(normal).toEqual(evaluateElementsReferencePayload(fixture.elements, options));
      if (failed) expect(inspectionResult).toMatchObject({ status: "unavailable" });
      else expect(readDslSelectedLegacyNumericInspectionRow(doc, target, inspectionResult)).toMatchObject({
        expression: value === 5 ? "2 + 3" : "2 + 3 + 4", value: { kind: "number", value }
      });
    }
  }
});

it("#2152 retains the exact ordinary polyline ordinal across equal values and drops a later failing vertex", () => {
  for (const failed of [false, true]) {
    const line = `line P = polyline(points: [(2 + 3 + 4, 2 + 3 + 4), (2 + 3 + 4, 11), (4, ${failed ? "1 / 0" : "15"})], closed: false)`;
    const fixture = fixtureFromSource("nui 1\n" + line, true);
    const doc = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    expect(options.numericBindingEntries ?? []).toEqual([]);
    const plus = Array.from(line.matchAll(/\+/g), match => match.index);
    for (const [column, key, value] of [
      [plus[0]!, "points:0:x", 5], [plus[3]!, "points:0:y", 9], [plus[4]!, "points:1:x", 5]
    ] as const) {
      const target = queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 1, character: column })!;
      expect(target.selector.parameterKey).toBe(key);
      expect(isCurrentSelectedLegacyNumericInspectionSelector(doc, target.selector)).toBe(true);
      const { inspectionResult, ...normal } = evaluateElementsReferencePayload(fixture.elements, {
        ...options, inspectionSelector: target.selector
      });
      expect(normal).toEqual(evaluateElementsReferencePayload(fixture.elements, options));
      if (failed) expect(inspectionResult).toMatchObject({ status: "unavailable" });
      else expect(readDslSelectedLegacyNumericInspectionRow(doc, target, inspectionResult)).toMatchObject({
        expression: value === 5 ? "2 + 3" : "2 + 3 + 4", value: { kind: "number", value }
      });
    }
  }
});
