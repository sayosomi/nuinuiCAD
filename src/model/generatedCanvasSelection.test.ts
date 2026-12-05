import { compileDslDocument } from "@nuinuicad/nui-language";
import { describe, expect, it } from "vitest";
import { canvasGeneratedSelectionEligibility, canvasPresentationEligibleElementIds } from "../geometry/canvasDrawingBounds";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { indexGeneratedCanvasSelection } from "./generatedCanvasSelection";
import type { EvaluationResult } from "../types/geometry";

const fixture = () => {
  const compiled = compileDslDocument([
    "nui 1", "for i in range(min: 0, max: 1, step: 1, showGenerated: true) {",
    "  for j in range(min: 0, max: 1, step: 1, showGenerated: true) {",
    "    point P = coordinate(x: i * 10 + j, y: 5)", "  }", "}",
    "line First = segment(start: P[0], end: (0, 0))",
    "line Last = segment(start: P[3], end: (0, 0))"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const { document, statementMap, majorVersion } = compiled;
  if (!document || !statementMap || !majorVersion) throw Error("nested fixture failed to compile");
  const { elements } = document;
  const evaluation = evaluateElementsReference(elements, buildEvaluationOptions({
    compiledDocument: { ...compiled, document, statementMap, majorVersion }, evaluationLimitIndex: undefined
  }));
  expect(evaluation.errors).toEqual([]);
  const rows = evaluation.forGroupGeneratedRows!;
  expect(rows).toHaveLength(4);
  return { elements, evaluation, rows };
};

describe("indexGeneratedCanvasSelection", () => {
  it("keeps nested path and physical geometry order even when the first point is hidden", () => {
    const { elements, evaluation, rows } = fixture();
    const frame = {};
    const index = indexGeneratedCanvasSelection({ elements, evaluation, frame });
    expect([...index.values()].map(({ ordinal, occurrencePath, generatedElementId }) => [
      ordinal,
      occurrencePath.map(step => step.iterationIndex),
      evaluation.computedGeometry.get(generatedElementId)
    ])).toEqual([0, 1, 10, 11].map((x, ordinal) => [
      ordinal, [Math.floor(ordinal / 2), ordinal % 2], expect.objectContaining({ kind: "point", x, y: 5 })
    ]));
    expect([...index.values()].every(proof => proof.frame === frame)).toBe(true);
    const first = rows[0]!.generatedElementId;
    const visible = new Set(evaluation.effectiveVisibleElementIds ?? evaluation.computedGeometry.keys());
    visible.delete(first);
    const input = { elements, evaluation: { ...evaluation, effectiveVisibleElementIds: visible },
      showCanvasPoints: true, visibilityProfiles: [], activeVisibilityProfileId: null };
    expect([...canvasGeneratedSelectionEligibility(input, index).values()].map(proof => proof.ordinal)).toEqual([1, 2, 3]);
    expect(canvasGeneratedSelectionEligibility({ ...input, showCanvasPoints: false }, index).size).toBe(0);
    expect(rows.every(row => !canvasPresentationEligibleElementIds(input).has(row.generatedElementId))).toBe(true);
  });

  it("fails closed on ambiguous rows and mismatched nested, authored or geometry authority", () => {
    const { elements, evaluation, rows } = fixture();
    const first = rows[0]!, last = rows[3]!;
    const has = (override: Partial<EvaluationResult>, authored = elements) =>
      indexGeneratedCanvasSelection({ elements: authored, evaluation: { ...evaluation, ...override }, frame: {} })
        .has(first.generatedElementId);
    const modified = (row: typeof first) => ({ forGroupGeneratedRows: [row, ...rows.slice(1)] });
    expect(has({})).toBe(true);
    expect(has({ forGroupGeneratedRows: [...rows, { ...last, generatedElementId: first.generatedElementId }] })).toBe(false);
    expect(has({ forGroupGeneratedRows: [...rows, { ...first, generatedElementId: "fabricated" }] })).toBe(false);
    expect(has(modified({ ...first, forGroupId: last.forGroupId }))).toBe(false);
    expect(has(modified({ ...first, elementType: "line" }))).toBe(false);
    expect(has(modified({ ...first, occurrencePath: [...first.occurrencePath].reverse() }))).toBe(false);
    expect(has({ errors: [{ elementId: first.generatedElementId, elementName: "P", missingDependencyId: "absent", message: "failed" }] })).toBe(false);
    const withoutGeometry = new Map(evaluation.computedGeometry);
    withoutGeometry.delete(first.generatedElementId);
    expect(has({ computedGeometry: withoutGeometry })).toBe(false);
    const template = elements.find(element => element.id === first.templateElementId)!;
    expect(has({}, [...elements, { ...template, id: first.generatedElementId }])).toBe(false);
    expect(has({}, [...elements, template])).toBe(false);
    expect(has({}, elements.map(element => element === template ? { ...template, parentGroupId: template.id } : element))).toBe(false);
  });
});
