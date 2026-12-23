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

it("#2152 does not admit a compiler-typed root in either mode but admits a legacy point inside a pure namespace", () => {
  const bodies = [
    { prefix: ["const n: number = 5"], point: "point P = coordinate(x: 2 + n + 4, y: 0)", ordered: false, typed: true },
    { prefix: [
      "for i in range(min: 0, max: 0, step: 1) carry n: number = 0 {",
      "  next n = n + 1", "}"
    ], point: "point P = coordinate(x: 2 + n + 4, y: 0)", ordered: true, typed: true },
    { prefix: ["namespace G {"], point: "  point P = coordinate(x: 2 + 3 + 4, y: 0)", suffix: ["}"], ordered: false, typed: false }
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
    if(typed) expect(target).toBeNull(); else expect(target).not.toBeNull();
    const { inspectionResult, ...actual } = evaluateElementsReferencePayload(fixture.elements, {
      ...options,
      inspectionSelector: target?.selector ?? {
        ownerKind: "drawableLegacyNumeric", mode: ordered ? "ordered" : "ordinary",
        elementId: element.id, parameterKey: "x", rootSpan: { start: 0, end: 9 },
        targetSpan: { start: 2, end: 3 }, targetPath: []
      }
    });
    expect(actual).toEqual(evaluateElementsReferencePayload(fixture.elements, options));
    expect(inspectionResult).toMatchObject({status:typed?"unavailable":"ok"});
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

it("#2152 observes one authored Bézier knot field and rejects indistinguishable knots", () => {
  const prefix = "curve P = bezier(start: (0, 0), end: (20, 5), startAngle: 25, startLength: 12, endAngle: 145, endLength: 8, intermediates: [";
  const one = "knot(point: (2 + 3 + 4, 1 + 1), angle: 10 + 17 + 3, incoming: 2 + 2, outgoing: 1 + 4)";
  for (const [two, duplicate, failed] of [
    ["knot(point: (1 + 6 + 2, 1 + 1), angle: 10 + 17 + 3, incoming: 2 + 2, outgoing: 1 + 4)", false, false],
    [one, true, false], [one.replace("outgoing: 1 + 4", "outgoing: 1 / 0"), false, true]
  ] as const) {
    const clause = prefix + one + ", " + two + "])";
    const fixture = fixtureFromSource("nui 1\n" + clause, true);
    const doc = fixture.compiled!.doc;
    const curve = fixture.elements.find(element => element.type === "bezierCurve")!;
    const normal = evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture));
    expect(normal.errors).toHaveLength(failed ? 1 : 0);
    const fields = [
      [0, "2 + 3 + 4", "point:x", "2 + 3", 5, 9],
      [0, "1 + 1", "point:y", "1 + 1", 2, 2],
      [0, "10 + 17 + 3", "handleAngleDeg", "10 + 17", 27, 30],
      [0, "2 + 2", "incomingHandleLength", "2 + 2", 4, 4],
      [0, "1 + 4", "outgoingHandleLength", "1 + 4", 5, 5],
      [1, duplicate || failed ? "2 + 3 + 4" : "1 + 6 + 2", "point:x", "1 + 6", 7, 9]
    ] as const;
    for (const [ordinal, token, field, expression, value, ownerRoot] of fields) {
      const character = clause.indexOf(token, ordinal === 0 ? prefix.length : prefix.length + one.length) + token.indexOf("+");
      const target = queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 1, character });
      if (duplicate) { expect(target).toBeNull(); continue; }
      if (!target) throw new Error(`missing canonical knot field ${ordinal} ${field}`);
      expect(target.selector.parameterKey).toBe(`intermediate:${curve.intermediatePoints[ordinal]!.id}:${field}`);
      const { inspectionResult, ...payload } = evaluateElementsReferencePayload(fixture.elements, {
        ...optionsFor(fixture), inspectionSelector: target.selector
      });
      expect(payload).toEqual(normal);
      if (failed) expect(inspectionResult).toMatchObject({ status: "unavailable" });
      else {
        expect(inspectionResult).toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: ownerRoot } });
        expect(readDslSelectedLegacyNumericInspectionRow(doc, target, inspectionResult)).toMatchObject({
          expression, value: { kind: "number", value }
        });
      }
    }
  }
});
