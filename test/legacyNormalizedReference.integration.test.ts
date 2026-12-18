import { propertyBindingOccurrenceKey } from "@nuinuicad/nui-language";
import { isAbsolute } from "node:path";
import { expect, inject, it, vi } from "vitest";
import { fixtureFromSource, optionsFor, createRustStdioParityClient } from "./evaluationParitySupport";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { legacyNumericMeasurementProjection } from "../packages/nui-language/src/geometry/numericExpressions";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";

it.each([
  ["mxsikdth", "A", "B"],
  ["mxsikdti", "A", "B"],
  ["mxsikdti", "A", "長い測定対象点の名前で正規化して短くなる位置として選ぶ終点"]
])("#2587 preserves the legacy binder for ID clock %s and measurement %s/%s", async (clock, left, right) => {
  const source = [
    "nui 1", "// 縫い代🧵", `point ${left} = coordinate(x: 0, y: 0)`, `point ${right} = coordinate(x: 0, y: 3)`,
    "const offset: number = -12", "for i in range(min: 0, max: 1, step: 1) {",
    `  point P = coordinate(x: distance(${left}, ${right}) + offset + i, y: i - offset)`, "}"
  ].join("\r\n");
  const clockSpy = vi.spyOn(Date, "now").mockReturnValue(parseInt(clock, 36));
  let f: ReturnType<typeof fixtureFromSource>;
  try { f = fixtureFromSource(source, true); } finally { clockSpy.mockRestore(); }
  const o = optionsFor(f);
  const input = buildRustEvaluationInput(f.elements, o);
  expect(input).not.toHaveProperty("inspectionSelector");
  expect(o).not.toHaveProperty("generatedLegacyRangeInspection");
  const p = f.elements.find(element => element.name === "P")!;
  const entry = input.scalarExpressionPayload!.numericBindings!.find(entry => entry.elementId === p.id && entry.parameterKey === "x")!;
  const authoredBinder = entry.expression.length - 1;
  expect(entry.expression.slice(authoredBinder)).toBe("i");
  expect(entry.references.map(ref => ref.name)).toEqual(["offset", "i"]);
  const geometryIds = [left, right].map(name => f.elements.find(element => element.name === name)!.id);
  expect(entry.expression).toBe(`distance(${geometryIds.join(", ")}) + offset + i`);
  expect(geometryIds[0]!.length).toBeGreaterThan(left.length);
  if (right !== "B") expect(geometryIds[1]!.length).toBeLessThan(right.length);
  const doc = f.compiled!.doc;
  const sourceIndex = doc.statementMap.byElementId.get(p.id)!.statementIndex;
  const sourceBinding = doc.numericBindings?.get(propertyBindingOccurrenceKey(sourceIndex, "x"));
  expect(sourceBinding?.typedExpression).toBeUndefined();
  const authored = doc.spans.sourceMap.source;
  const sourceBinder = authored.indexOf("i, y: i - offset");
  expect(sourceBinding?.references[1]).toMatchObject({
    bindingId: entry.references[1]!.bindingId,
    expressionStart: authoredBinder, expressionEnd: authoredBinder + 1,
    physicalNameSpan: { segments: [{ from: sourceBinder, to: sourceBinder + 1 }] }
  });
  expect(entry.references[1]!.expressionStart).toBe(authoredBinder);
  expect(entry.references[1]!.expressionStart).toBeGreaterThan(entry.references[0]!.expressionEnd);
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing native binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    for (const payload of [evaluateElementsReferencePayload(f.elements, o), await rust.evaluateInput(input)]) {
      expect(payload.errors).toEqual([]);
      const result = evaluationPayloadToResult(payload);
      const rows = result.forGroupGeneratedRows?.filter(row => row.templateElementId === p.id) ?? [];
      expect(rows.map(row => result.computedGeometry.get(row.generatedElementId))).toEqual([
        expect.objectContaining({ kind: "point", x: -9, y: 12 }),
        expect.objectContaining({ kind: "point", x: -8, y: 13 })
      ]);
    }
  } finally { await rust.dispose(); }
});

it("#2587 projects repeated actual replacement events and refuses unproven intervals", () => {
  const name = "長い測定対象点の名前で正規化して短くなる位置として選ぶ終点";
  const source = `distance(A, ${name}) + offset + distance(A, ${name}) + i`;
  const normalized = "distance(freePoint-mxsikdti-1, point-2) + offset + distance(freePoint-mxsikdti-1, point-2) + i";
  const occurrences = [...source.matchAll(new RegExp(`A|${name}`, "g"))].map(match => ({
    start: match.index, end: match.index + match[0].length, token: match[0],
    elementId: match[0] === "A" ? "freePoint-mxsikdti-1" : "point-2"
  }));
  const project = legacyNumericMeasurementProjection(source, normalized, occurrences);
  expect(project?.({ start: source.length - 1, end: source.length })).toEqual({
    start: normalized.length - 1, end: normalized.length
  });
  expect(project?.({ start: occurrences[1]!.start + 1, end: occurrences[1]!.end })).toBeNull();
  expect(legacyNumericMeasurementProjection(source, normalized, occurrences.slice(0, -1))).toBeNull();
  expect(legacyNumericMeasurementProjection(source, normalized.replace("point-2", "foreign"), occurrences)).toBeNull();
});
