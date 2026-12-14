import { describe, expect, it, vi } from "vitest";
import { geometryValueOccurrenceKey } from "@nuinuicad/nui-language";
import { drawableEvaluationResultRows, immutablePointEvaluationResultRows, materializedPointOperandEvaluationResultRows, pointEvaluationResultRows } from "./geometryEvaluationResultPresentation";
import type { ComputedGeometry, ComputedPoint, EvaluationResult } from "./evaluationTypes";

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

describe("#2188 bounded final drawable projection", () => {
  const at = (x: number, y: number): ComputedPoint => ({ ...point, x, y });
  const a = at(0, 0), b = at(4, 0);
  const flat = { kind: "line", start: a, end: a, length: 0 } as const;
  const straight = { kind: "line", start: a, end: b, length: 4 } as const;
  const identity = { elementId: "id", name: "Drawable" } as const;
  const finalLine = { ...identity, ...straight, startAngleDeg: 9, endAngleDeg: 9,
    startTangentAngleDeg: 9, endTangentAngleDeg: 9, startPointId: null, endPointId: null } as const;
  const text = { ...identity, kind: "text", text: "", anchor: null, fontSize: -0, angleDeg: 0 } as const;
  const result = (shape: ComputedGeometry) => ({ ...published(), computedGeometry: new Map([["id", shape]]) });
  const read = (shape: ComputedGeometry) => drawableEvaluationResultRows(result(shape), "id", [shape.kind]);

  it("uses kind, final identity, currentness and known status without reading stages or hidden visibility", () => {
    const value = result(finalLine);
    const get = vi.spyOn(value.computedGeometry, "get");
    expect(drawableEvaluationResultRows(value, "id", ["line"])).toEqual([
      { field: "length", value: 4, lengthKind: "line" }, { field: "start", value: [0, 0] }, { field: "end", value: [4, 0] },
      { field: "startAngleDeg", value: 0 }, { field: "endAngleDeg", value: 180 }
    ]);
    expect(get).toHaveBeenCalledExactlyOnceWith("id");
    expect(drawableEvaluationResultRows(value, "id", ["arcLine"])).toBeNull();
    for (const candidate of [
      { ...value, computedGeometry: new Map([["id", { ...finalLine, elementId: "other" }]]) },
      { ...value, computedGeometry: new Map(), preMutationGeometry: value.computedGeometry },
      { ...value, evaluatedElementIds: new Set<string>() },
      { ...value, effectiveEnabledElementIds: new Set<string>() },
      { ...value, conditionInactiveElementIds: new Set(["id"]) },
      { ...value, conditionInactiveElementIds: undefined },
      { ...value, errors: [errorFor("id")] }
    ]) expect(drawableEvaluationResultRows(candidate, "id", ["line"])).toBeNull();
    expect(drawableEvaluationResultRows({ ...value, errors: Array(20_000).fill(errorFor("other")) }, "id", ["line"])).not.toBeNull();
    expect(drawableEvaluationResultRows({ ...value, errors: Array(20_001).fill(errorFor("other")) }, "id", ["line"])).toBeNull();
    expect(read({ ...finalLine, length: Infinity })).toBeNull();
    expect(read({ ...finalLine, start: at(0, NaN) })).toBeNull();
  });

  it("keeps zero, false, empty text and signed precision, but not absent or oversized values", () => {
    expect(read(text)).toEqual([
      { field: "text", value: "" }, { field: "fontSize", value: -0 }, { field: "angleDeg", value: 0 }
    ]);
    expect(read({ ...text, angleDeg: undefined })?.map(row => row.field)).toEqual(["text", "fontSize"]);
    expect(read({ ...text, angleDeg: NaN })).toBeNull();
    expect(read({ ...text, text: "🧵".repeat(524_288) })).toHaveLength(3);
    expect(read({ ...text, text: "🧵".repeat(524_288) + "a" })).toBeNull();
    const clockwise = { ...identity, kind: "arcLine", centerPointId: null, center: a, start: b, end: at(0, -4),
      radius: 4, length: 2 * Math.PI, startAngleDeg: 0, endAngleDeg: -90,
      sweepAngleDeg: -90, startTangentAngleDeg: 270, endTangentAngleDeg: 0 } as const;
    expect(read(clockwise)?.map(row => row.value)).toEqual([
      2 * Math.PI, 4, [0, 0], [4, 0], [0, -4], 270, 0, -90, 0, 270
    ]);
    for (const sweepAngleDeg of [360, -360]) expect(read({ ...clockwise, end: b, sweepAngleDeg })?.[7]?.value)
      .toBe(sweepAngleDeg);
  });

  it.each(["bezierCurve", "offsetLine", "polyline"] as const)(
    "bounds %s canonical segment work including degenerate endpoints", kind => {
      let reads = 0;
      const array = <T,>(entries: T[]) => new Proxy(entries, { get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key, receiver);
      } });
      const segmentBezier = { start: a, end: a, control1: a, control2: a, startPointId: null, endPointId: null };
      const shape = (count: number, active: boolean): ComputedGeometry => {
        if (kind === "bezierCurve") {
          const entries = Array<typeof segmentBezier>(count).fill(segmentBezier);
          if (active) entries[count / 2] = { ...segmentBezier, end: b, control2: b };
          return { ...identity, kind, segments: array(entries), length: active ? 4 : 0, startPointId: null, endPointId: null,
            intermediatePointIds: [], intermediateSlotIds: [], startTangentAngleDeg: null, endTangentAngleDeg: null,
            startHandleAngleDeg: 0, startHandleLength: 0, endHandleAngleDeg: 0, endHandleLength: 0 };
        }
        const entries = Array<typeof flat | typeof straight>(count).fill(flat);
        if (active) entries[count / 2] = straight;
        const common = { ...identity, start: a, end: a, segments: array(entries), closed: false, length: active ? 4 : 0,
          startTangentAngleDeg: null, endTangentAngleDeg: null };
        return kind === "offsetLine"
          ? { ...common, kind, baseLineIds: [] }
          : { ...common, kind };
      };
      expect(read(shape(20_001, false))).toBeNull();
      expect(reads).toBe(0);
      expect(read(shape(20_000, true))?.slice(-2)).toEqual([
        { field: "startAngleDeg", value: 0 }, { field: "endAngleDeg", value: 180 }
      ]);
      expect(reads).toBeGreaterThan(20_000);
      expect(reads).toBeLessThanOrEqual(80_010);
      reads = 0;
      const allDegenerate = read(shape(20_000, false));
      expect(allDegenerate?.map(row => row.field)).toEqual(
        kind === "bezierCurve" ? ["length", "start", "end"] : ["length", "start", "end", "closed"]
      );
      expect(reads).toBeGreaterThanOrEqual(80_000);
      expect(reads).toBeLessThanOrEqual(80_010);
    }
  );

  it("leaves large joined paths O(1) and omits only genuinely nullable endpoints", () => {
    const segments = new Proxy(Array<typeof straight>(20_001).fill(straight), { get(target, key, receiver) {
      if (typeof key === "string" && /^\d+$/.test(key)) throw new Error("joined path segments must not be scanned");
      return Reflect.get(target, key, receiver);
    } });
    expect(read({ ...identity, kind: "joinedPath", pathIds: [], start: null, end: null, segments,
      length: 0, closed: true, startTangentAngleDeg: null, endTangentAngleDeg: null })).toEqual([
      { field: "length", value: 0, lengthKind: "path" }, { field: "closed", value: true }
    ]);
  });
});

it("#2367 separates the construction snapshot, operand occurrence and final point", () => {
  const occurrence = { sourceStatementId: "P", instancePath: [] };
  const request = { elementId: "id", destinationStatementId: "dest", statementIndex: 2, sourceRevision: 1,
    token: { from: 60, to: 64 }, offset: 61 };
  const call = { ...request, role: "construction" as const };
  const operand = { ...request, role: "reference" as const, occurrence };
  const original = published();
  const evaluation = { ...original, computedGeometryValues: new Map([[geometryValueOccurrenceKey(occurrence),
    { occurrence, value: { kind: "point" as const, x: 3, y: 4 } }]]) };
  const rows = (x: number, y: number) => [{ field: "coordinates", value: [x, y] },
    { field: "x", value: x }, { field: "y", value: y }];
  expect(pointEvaluationResultRows(evaluation, "id")).toEqual(rows(-0, -2.125));
  expect(materializedPointOperandEvaluationResultRows(evaluation, call)).toEqual(rows(100, 100));
  expect(materializedPointOperandEvaluationResultRows(evaluation, operand)).toEqual(rows(3, 4));
  expect(materializedPointOperandEvaluationResultRows({ ...evaluation, preMutationGeometry: new Map() }, call)).toBeNull();
  expect(materializedPointOperandEvaluationResultRows({ ...evaluation,
    preMutationGeometry: new Map([["id", { ...point, elementId: "other" }]]) }, call)).toBeNull();
  expect(materializedPointOperandEvaluationResultRows({ ...evaluation,
    preMutationGeometry: new Map([["id", { ...point, x: Infinity }]]) }, call)).toBeNull();
  expect(materializedPointOperandEvaluationResultRows(evaluation, { ...operand,
    occurrence: { sourceStatementId: "Different", instancePath: [] } })).toBeNull();
  expect(materializedPointOperandEvaluationResultRows({ ...evaluation, evaluatedElementIds: new Set(["other"]) }, operand)).toBeNull();
  expect(materializedPointOperandEvaluationResultRows({ ...evaluation, errors: [errorFor("id")] }, call)).toBeNull();
});
