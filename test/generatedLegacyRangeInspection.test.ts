import { expect, it } from "vitest";
import { queryDslGeneratedLegacyRangeTarget, readSelectedLegacyCoordinateArithmeticExcerpt } from "@nuinuicad/nui-language";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import type { GeneratedLegacyRangeInspection } from "../src/geometry/generatedLegacyRangeInspection";
import { fixtureFromSource, optionsFor } from "./evaluationParitySupport";

it("#2152 retires only the selected generated template's real coordinate reductions", () => {
  for (const lateFailure of [false, true]) {
    const p = "  point P = coordinate(x: offset + i + 4, y: offset + i)";
    const same = "  point Same = coordinate(x: offset + i + 4, y: offset + i)";
    const source = ["nui 1", "const offset: number = -12",
      "for i in range(min: 0, max: 1, step: 1) {", p, same,
      ...(lateFailure ? ["  point Broken = coordinate(x: 1 / 0, y: 0)"] : []), "}"].join("\n");
    const fixture = fixtureFromSource(source, true);
    const doc = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    expect(options.bindingVersions?.requiresExecutionOrdering).toBeUndefined();
    for (const [line, row] of [[3, p], [4, same]] as const) {
      const target = queryDslGeneratedLegacyRangeTarget(doc, { line, character: row.indexOf("+") })!;
      expect(target.source.key).toBe("x");
      expect(options.numericBindingEntries?.find(entry => entry.elementId === target.source.elementId && entry.parameterKey === "x"))
        .toMatchObject({ references: expect.any(Array) });
      expect(options.numericBindingEntries?.find(entry => entry.elementId === target.source.elementId && entry.parameterKey === "x")?.typedExpression).toBeUndefined();
      const results: Parameters<GeneratedLegacyRangeInspection["complete"]>[0][] = [];
      const evaluated = evaluateElementsReferencePayload(fixture.elements, {
        ...options, generatedLegacyRangeInspection: { target, complete: result => results.push(result) }
      });
      expect(evaluated).toEqual(evaluateElementsReferencePayload(fixture.elements, options));
      expect(results).toHaveLength(1);
      expect(results[0]!.target).toEqual(target);
      if (lateFailure) expect(results[0]!.rows).toEqual([]);
      else {
        const map = doc.spans.sourceMap;
        expect(results[0]!.rows.map(({ ordinal, binder, coordinate, value, generatedElementId, span }) => ({
          ordinal, binder, coordinate, value,
          actual: evaluated.forGroupGeneratedRows?.find(row => row.generatedElementId === generatedElementId)?.templateElementId,
          excerpt: readSelectedLegacyCoordinateArithmeticExcerpt(doc, {
            sourceRevision: map.sourceRevision, normalizedSource: map.source
          }, target.source, span)?.expression
        }))).toEqual([
          { ordinal: 0, binder: 0, coordinate: -8, value: -12, actual: target.source.elementId, excerpt: "offset + i" },
          { ordinal: 1, binder: 1, coordinate: -7, value: -11, actual: target.source.elementId, excerpt: "offset + i" }
        ]);
      }
    }
  }
});

it("#2152 refuses wrapped and carry range sites, and a mismatched terminal identity", () => {
  const p = "  point P = coordinate(x: offset + i + 4, y: 0)";
  const header = "for i in range(min: 0, max: 1, step: 1) {";
  const prefix = ["nui 1", "const offset: number = -12"];
  for (const lines of [
    [header, "  group Wrapped {", p.replace(/^ {2}/, "    "), "  }", "}"],
    ["for i in range(min: 0, max: 1, step: 1) carry n: number = 0 {", "  next n = n + 1", p, "}"]
  ]) {
    const sourceLines = [...prefix, ...lines];
    const fixture = fixtureFromSource(sourceLines.join("\n"), true);
    const line = sourceLines.findIndex(row => row.includes("point P"));
    expect(queryDslGeneratedLegacyRangeTarget(fixture.compiled!.doc, {
      line, character: sourceLines[line]!.indexOf("+")
    })).toBeNull();
  }
  const fixture = fixtureFromSource([...prefix, header, p, "}"].join("\n"), true);
  const target = queryDslGeneratedLegacyRangeTarget(fixture.compiled!.doc, { line: 3, character: p.indexOf("+") })!;
  const opts = optionsFor(fixture);
  const baseline = evaluateElementsReferencePayload(fixture.elements, opts);
  for (const altered of [
    { ...target, scopeId: "for:some-other-owner" },
    { ...target, templateStatementId: "different-template" },
    { ...target, source: { ...target.source, sourceRevision: target.source.sourceRevision + 1 } }
  ]) {
    expect(evaluateElementsReferencePayload(fixture.elements, {
      ...opts, generatedLegacyRangeInspection: { target: altered, complete: () => { throw Error("unexpected result"); } }
    })).toEqual(baseline);
  }
});
