import { propertyBindingOccurrenceKey } from "@nuinuicad/nui-language";
import { isAbsolute } from "node:path";
import { expect, inject, it, vi } from "vitest";
import { fixtureFromSource, optionsFor, createRustStdioParityClient } from "./evaluationParitySupport";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";

const longName = "長い測定対象点の名前で正規化して短くなる位置として選ぶ終点";
const bare = "distance(LEFT, RIGHT) + offset + i";
it.each([
  ["mxsikdth", "B", bare, bare, -9],
  ["mxsikdti", "B", bare, bare, -9],
  ["mxsikdti", longName, bare, bare, -9],
  ["mxsikdth", "B", "3(step: 1) + offset + i", "3 + offset + i", -9],
  ["mxsikdti", "B", "offset + 3(step: 1) + i", "offset + 3 + i", -9],
  ["mxsikdti", "B", "(offset + 3(step: 1)) + i", "(offset + 3) + i", -9],
  ["mxsikdth", longName, `3(step: 1) + ${bare}`, `3 + ${bare}`, -6],
  ["mxsikdti", longName, "3(step: 1) + distance(LEFT, RIGHT) + 2(step: 1) + offset + i",
    "3 + distance(LEFT, RIGHT) + 2 + offset + i", -4]
] as const)("#2587 projects legacy ID clock %s and %s in %s", async (clock, right, authoredX, normalizedX, x) => {
  const left = "A";
  const clauseX = authoredX.replace("LEFT", left).replace("RIGHT", right);
  const source = [
    "nui 1", "// 縫い代🧵", `point ${left} = coordinate(x: 0, y: 0)`, `point ${right} = coordinate(x: 0, y: 3)`,
    "const offset: number = -12", "for i in range(min: 0, max: 1, step: 1) {",
    `  point P = coordinate(x: ${clauseX}, y: i - offset)`, "}"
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
  expect(entry.expression).toBe(normalizedX.replace("LEFT", geometryIds[0]!).replace("RIGHT", geometryIds[1]!));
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
        expect.objectContaining({ kind: "point", x, y: 12 }),
        expect.objectContaining({ kind: "point", x: x + 1, y: 13 })
      ]);
    }
  } finally { await rust.dispose(); }
});
