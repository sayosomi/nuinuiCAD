import { describe, expect, it, vi } from "vitest";
import { geometryValueOccurrenceKey } from "@nuinuicad/nui-language";
import { immutablePointEvaluationResultRows, pointEvaluationResultRows } from "./geometryEvaluationResultPresentation";
import type { ComputedPoint, EvaluationResult } from "./evaluationTypes";

const point: ComputedPoint = { kind: "point", elementId: "id", name: "Same", x: -0, y: -2.125 };
const errorFor = (elementId: string) => ({ elementId, elementName: "Same", missingDependencyId: "dep", message: "missing" });
const published = (): EvaluationResult => ({
  computedGeometry: new Map([["id", point], ["other", { ...point, elementId: "other" }]]),
  errors: [errorFor("other")],
  warnings: [{ elementId: "id", elementName: "Same", message: "warning" }],
  evaluatedElementIds: new Set(["id", "other"]),
  effectiveEnabledElementIds: new Set(["id", "other"]),
  effectiveVisibleElementIds: new Set(),
  conditionInactiveElementIds: new Set(),
  preMutationGeometry: new Map([["id", { ...point, x: 100, y: 100 }]]),
  transformationStageGeometry: new Map([["id", { ...point, x: 200, y: 200 }]]),
  instanceBaseGeometry: new Map([["id", [{ ...point, x: 300, y: 300 }]]])
});

describe("#2187 current canonical point publication", () => {
  it("reads one exact ID and chooses the final hidden point over prior stages, retaining signed precision", () => {
    const evaluation = published();
    const get = vi.spyOn(evaluation.computedGeometry, "get");
    expect(pointEvaluationResultRows(evaluation, "id")).toEqual([
      { field: "coordinates", value: [-0, -2.125] }, { field: "x", value: -0 }, { field: "y", value: -2.125 }
    ]);
    expect(get).toHaveBeenCalledExactlyOnceWith("id");
    expect(pointEvaluationResultRows(evaluation, "other")).toBeNull();
  });

  it.each([
    ["no final publication", (r: EvaluationResult) => { r.computedGeometry.delete("id"); }],
    ["wrong geometry kind", (r: EvaluationResult) => {
      r.computedGeometry.set("id", { kind: "line", elementId: "id", name: "Same", start: point, end: point,
        startPointId: null, endPointId: null, length: 0, startAngleDeg: null, endAngleDeg: null,
        startTangentAngleDeg: null, endTangentAngleDeg: null });
    }],
    ["wrong identity", (r: EvaluationResult) => { r.computedGeometry.set("id", { ...point, elementId: "other" }); }],
    ["nonfinite", (r: EvaluationResult) => { r.computedGeometry.set("id", { ...point, y: Infinity }); }],
    ["unknown status", (r: EvaluationResult) => { delete r.conditionInactiveElementIds; }],
    ["outside evaluation limit", (r: EvaluationResult) => { r.evaluatedElementIds!.delete("id"); }],
    ["disabled", (r: EvaluationResult) => { r.effectiveEnabledElementIds!.delete("id"); }],
    ["inactive", (r: EvaluationResult) => { r.conditionInactiveElementIds!.add("id"); }],
    ["own error", (r: EvaluationResult) => { r.errors.push(errorFor("id")); }],
    ["error scan bound", (r: EvaluationResult) => { r.errors = Array.from({length: 20_001}, () => errorFor("other")); }]
  ] as const)("fails closed with %s", (_scenario, corrupt) => {
    const evaluation = published();
    corrupt(evaluation);
    expect(pointEvaluationResultRows(evaluation, "id")).toBeNull();
  });
});

describe("#2197 exact immutable root publication", () => {
  const occurrence = { sourceStatementId: "saved-source", instancePath: [] };
  const other = { sourceStatementId: "same-value-different-source", instancePath: [] };
  const value = { kind: "point", x: -0, y: -2.125 } as const;
  const key = geometryValueOccurrenceKey(occurrence);
  it("reads the exact entry without consulting drawable state; other errors are not its errors", () => {
    const result = { ...published(), evaluationLimitIndex: 0, evaluatedElementIds: new Set<string>(),
      computedGeometryValues: new Map([[key, { occurrence, value }], [geometryValueOccurrenceKey(other), { occurrence: other, value }]]),
      geometryValueErrors: [{ occurrence: other, message: "different occurrence" }] };
    const get = vi.spyOn(result.computedGeometryValues, "get");
    expect(immutablePointEvaluationResultRows(result, occurrence)).toEqual([
      { field: "coordinates", value: [-0, -2.125] }, { field: "x", value: -0 }, { field: "y", value: -2.125 }
    ]);
    expect(get).toHaveBeenCalledExactlyOnceWith(key);
    expect(immutablePointEvaluationResultRows({ ...result, geometryValueErrors: [] }, occurrence)).not.toBeNull();
    expect(immutablePointEvaluationResultRows({ ...result, geometryValueErrors: undefined }, occurrence)).not.toBeNull();
    expect(immutablePointEvaluationResultRows({ ...result, geometryValueErrors: [{ occurrence, message: "own" }] }, occurrence)).toBeNull();
    expect(immutablePointEvaluationResultRows({ ...result, geometryValueErrors: Array(20_001).fill({ occurrence: other, message: "overflow" }) }, occurrence)).toBeNull();
    expect(immutablePointEvaluationResultRows({ ...result, computedGeometryValues: new Map([[geometryValueOccurrenceKey(other), { occurrence: other, value }]]) }, occurrence)).toBeNull();
    expect(immutablePointEvaluationResultRows(published(), occurrence)).toBeNull();
  });

  it("rejects an entry that contradicts its key and invalid point payloads", () => {
    for (const stored of [other, { ...occurrence, instancePath: ["instance"] },
      { ...occurrence, mappedMemberIndex: 0 }, { ...occurrence, runtimeGeneration: 1 }]) {
      expect(immutablePointEvaluationResultRows({ ...published(), computedGeometryValues: new Map([[key, { occurrence: stored, value }]]) }, occurrence)).toBeNull();
    }
    for (const invalid of [{ ...value, x: NaN }, { ...value, y: Infinity }]) {
      expect(immutablePointEvaluationResultRows({ ...published(), computedGeometryValues: new Map([[key, { occurrence, value: invalid }]]) }, occurrence)).toBeNull();
    }
    expect(immutablePointEvaluationResultRows({ ...published(),
      computedGeometryValues: new Map([[key, { occurrence, value: { kind: "line", start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, length: 1,
        startAngleDeg: 0, endAngleDeg: 0, startTangentAngleDeg: 0, endTangentAngleDeg: 0 } }]]) }, occurrence)).toBeNull();
  });
});
