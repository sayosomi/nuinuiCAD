import { expect, it } from "vitest";
import { queryDslGeneratedLegacyRangeTarget, prepareSelectedGeneratedLegacyCoordinateExcerpt } from "@nuinuicad/nui-language";
import {
  generatedLegacyRangeSelectorFor, parseGeneratedLegacyRangeResult, parseGeneratedLegacyRangeSelector,
  sameGeneratedLegacyRangeSelector
} from "../src/geometry/generatedLegacyRangeInspection";
import { fixtureFromSource } from "./evaluationParitySupport";

it("#2152 resolves each exact raw occurrence and its exact isolated wire variant", () => {
  const row = "  point P = coordinate(x: offset + i + offset, y: 0)";
  const fixture = fixtureFromSource(["nui 1", "const offset: number = -12",
    "for i in range(min: 0, max: 1, step: 1) {", row, "}"].join("\r\n"), true);
  const doc = fixture.compiled!.doc;
  const map = doc.spans.sourceMap;
  const snapshot = { sourceRevision: map.sourceRevision, normalizedSource: map.source };
  const mode = "generic";
  const hit = (character: number) => queryDslGeneratedLegacyRangeTarget(doc, { line: 3, character })!;
  const first = hit(row.indexOf("offset"));
  const last = hit(row.lastIndexOf("offset"));
  const iteration = hit(row.indexOf("+ i") + 2);
  const operator = hit(row.indexOf("+"));
  for (const [target, name, span] of [
    [first, "offset", { start: 0, end: 6 }],
    [iteration, "i", { start: 9, end: 10 }],
    [last, "offset", { start: 13, end: 19 }]
  ] as const) {
    expect(target.executionMode).toBe(mode);
    expect(target.source).toMatchObject({ referenceSpan: span, referenceBindingId: expect.any(String) });
    const wire = generatedLegacyRangeSelectorFor(doc, target)!;
    expect(wire).not.toHaveProperty("operatorSpan");
    expect(parseGeneratedLegacyRangeSelector({ ...wire, operatorSpan: { start: 7, end: 8 } })).toBeUndefined();
    const result = { selector: wire, status: "complete", rows: [{
      generatedElementId: "runtime-point", ordinal: 0, binder: 0, coordinate: -24, value: name === "i" ? 0 : -12, span
    }] };
    expect(parseGeneratedLegacyRangeResult(result)).toEqual(result);
    expect(parseGeneratedLegacyRangeResult({ ...result, rows: [{ ...result.rows[0], span: { start: span.start, end: span.end + 1 } }] }))
      .toBeUndefined();
    const excerpt = prepareSelectedGeneratedLegacyCoordinateExcerpt(doc, snapshot, target.source)!;
    const authored = excerpt(span)!;
    expect(authored.expression).toBe(name);
    expect(snapshot.normalizedSource.slice(authored.sourceSpan.from, authored.sourceSpan.to)).toBe(name);
    expect(excerpt({ start: span.start, end: span.end + 1 })).toBeNull();
    expect(prepareSelectedGeneratedLegacyCoordinateExcerpt(doc, { ...snapshot, sourceRevision: snapshot.sourceRevision + 1 }, target.source))
      .toBeNull();
  }
  const a = generatedLegacyRangeSelectorFor(doc, first)!;
  const b = generatedLegacyRangeSelectorFor(doc, last)!;
  expect(sameGeneratedLegacyRangeSelector(a, b)).toBe(false);
  expect(sameGeneratedLegacyRangeSelector(a, generatedLegacyRangeSelectorFor(doc, operator))).toBe(false);
  if (!("referenceSpan" in first.source)) throw Error("expected a raw reference");
  expect(prepareSelectedGeneratedLegacyCoordinateExcerpt(doc, snapshot, {
    ...first.source, referenceBindingId: iteration.iterationBindingId
  })).toBeNull();

  const bindings = new Map(doc.numericBindings);
  const [k, binding] = [...bindings].find(([, entry]) => entry.parameterKey === "x")!;
  const duplicate = binding.references[0]!;
  bindings.set(k, { ...binding, references: [...binding.references, duplicate] });
  expect(queryDslGeneratedLegacyRangeTarget({ ...doc, numericBindings: bindings }, {
    line: 3, character: row.indexOf("offset")
  })).toBeNull();
});

it("#2152 proves a raw name after nonidentity measurement normalization rather than searching by text", () => {
  const row = "  point P = coordinate(x: distance(A, B) + offset + i, y: 0)";
  const fixture = fixtureFromSource(["nui 1", "// 縫い代🧵",
    "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 0, y: 3)", "const offset: number = -12",
    "for i in range(min: 0, max: 1, step: 1) {", row, "}"].join("\r\n"), true);
  const doc = fixture.compiled!.doc;
  const target = queryDslGeneratedLegacyRangeTarget(doc, { line: 6, character: row.indexOf("offset") })!;
  if (!("referenceSpan" in target.source)) throw Error("expected exact legacy reference");
  const { referenceSpan, expression } = target.source;
  expect(referenceSpan.start).toBeGreaterThan("distance(A, B) + ".length);
  expect(expression.slice(referenceSpan.start, referenceSpan.end)).toBe("offset");
  expect(prepareSelectedGeneratedLegacyCoordinateExcerpt(doc, {
    sourceRevision: doc.spans.sourceMap.sourceRevision, normalizedSource: doc.spans.sourceMap.source
  }, target.source)?.(referenceSpan)?.expression).toBe("offset");
});
