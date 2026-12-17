import { describe, expect, it, vi } from "vitest";
import { geometryValueOccurrenceKey, transformationStageKey } from "@nuinuicad/nui-language";
import { directConstructionEvaluationResultRows, drawableEvaluationResultRows, immutablePointEvaluationResultRows, materializedLinearOperandEvaluationResultRows, materializedPointOperandEvaluationResultRows, pointEvaluationResultRows, segmentPointOperandEvaluationResultRows } from "./geometryEvaluationResultPresentation";
import type { ComputedGeometry, ComputedGeometryValuePolyline, ComputedLine, ComputedPoint, ComputedPolyline, EvaluationResult } from "./evaluationTypes";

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

describe("#2367 S2 bounded exact linear construction projection", () => {
  const target = { elementId: "id", destinationStatementId: "dest", sourceRevision: 1, statementIndex: 2,
    token: {from: 4, to: 8}, offset: 4, role: "reference" as const };
  const p = (x: number, y: number): ComputedPoint => ({ ...point, x, y });
  const staged: ComputedLine = { kind: "line", elementId: "id", name: "Read", start: p(4, 5), end: p(14, 5),
    startPointId: null, endPointId: null, length: 10, startAngleDeg: null, endAngleDeg: null,
    startTangentAngleDeg: null, endTangentAngleDeg: null };
  const source = { kind: "drawable" as const, elementId: "seed", stagePath: ["$prefix:1"] };
  const key = transformationStageKey(source.elementId, undefined, source.stagePath);
  const read = materializedLinearOperandEvaluationResultRows;

  it("projects exact stage/consumer fields and refuses wrong, missing or nonfinite evidence", () => {
    const final = { ...staged, start: p(24, 35), end: p(34, 35) };
    const evaluation: EvaluationResult = { ...published(), computedGeometry: new Map([["id", final]]),
      preMutationGeometry: new Map([["id", staged]]),
      transformationStageGeometry: new Map([[key, { ...staged, elementId: source.elementId }]]) };
    for (const role of ["construction", "argument", "reference"] as const) {
      expect(read(evaluation, { ...target, role, source })).toEqual([
        { field: "length", value: 10, lengthKind: "line" }, { field: "start", value: [4, 5] }, { field: "end", value: [14, 5] },
        { field: "startAngleDeg", value: 0 }, { field: "endAngleDeg", value: 180 }
      ]);
    }
    for (const state of [
      { ...evaluation, preMutationGeometry: new Map() },
      { ...evaluation, preMutationGeometry: new Map([["id", { ...staged, elementId: "same-shape-other" }]]) },
      { ...evaluation, preMutationGeometry: new Map([["id", { ...staged, length: Infinity }]]) },
      { ...evaluation, transformationStageGeometry: new Map([[key, { ...staged, elementId: "same-shape-other" }]]) },
      { ...evaluation, transformationStageGeometry: new Map([[key, { ...final, elementId: source.elementId }]]) },
      { ...evaluation, evaluatedElementIds: new Set<string>() },
      { ...evaluation, effectiveEnabledElementIds: new Set<string>() },
      { ...evaluation, conditionInactiveElementIds: new Set(["id"]) },
      { ...evaluation, errors: [errorFor("id")] }
    ]) expect(read(state, { ...target, source })).toBeNull();
    expect(read(evaluation, { ...target, source: { ...source, stagePath: ["$prefix:2"] } })).toBeNull();
  });

  it("uses the identity-free polyline occurrence and retains field order, units, and exact ownership", () => {
    const a = p(0, 0), b = p(4, 0), c = p(4, 3);
    const segments = [
      { kind: "line" as const, start: a, end: b, length: 4 },
      { kind: "line" as const, start: b, end: c, length: 3 }
    ];
    const geometry: ComputedPolyline = { kind: "polyline", elementId: "id", name: "Route", start: a, end: c,
      segments, closed: false, length: 7, startTangentAngleDeg: 0, endTangentAngleDeg: 270 };
    const occurrence = { sourceStatementId: "root-value", instancePath: [] };
    const other = { sourceStatementId: "same-value-distinct", instancePath: [] };
    const key = geometryValueOccurrenceKey(occurrence);
    const value: ComputedGeometryValuePolyline = { kind: "polyline", start: {x: 0, y: 0}, end: {x: 4, y: 3},
      segments: [{start: {x:0,y:0}, end: {x:4,y:0}, length:4}, {start:{x:4,y:0},end:{x:4,y:3},length:3}],
      closed: false, length: 7, startTangentAngleDeg: 0, endTangentAngleDeg: 270 };
    const evaluation: EvaluationResult = { ...published(), computedGeometry: new Map([["id", geometry]]),
      preMutationGeometry: new Map([["id", geometry]]),
      computedGeometryValues: new Map([[key, {occurrence, value}], [geometryValueOccurrenceKey(other), {occurrence: other, value}]]) };
    const subject = { ...target, source: { kind: "geometryValue" as const, occurrence } };
    const rows = [
      {field: "length", value: 7, lengthKind: "path"}, {field: "start", value: [0, 0]}, {field: "end", value: [4, 3]},
      {field: "closed", value: false}, {field: "startAngleDeg", value: 0}, {field: "endAngleDeg", value: 270}
    ];
    expect(read(evaluation, subject)).toEqual(rows);
    expect(read(evaluation, { ...subject, role: "construction" })).toEqual(rows);
    for (const entry of [
      { occurrence: other, value },
      { occurrence, value: { ...value, length: 8 } },
      { occurrence, value: { ...value, segments: Array(20_001).fill(value.segments[0]) } }
    ]) expect(read({ ...evaluation, computedGeometryValues: new Map([[key, entry]]) }, subject)).toBeNull();
    expect(read({ ...evaluation, geometryValueErrors: [{ occurrence: other, message: "unrelated occurrence" }] }, subject)).toEqual(rows);
    expect(read({ ...evaluation, geometryValueErrors: [{ occurrence, message: "exact failure" }] }, subject)).toBeNull();
  });
});

it("#2367 S4 requires the exact construction snapshot and a successfully evaluated owner", () => {
  const target = { elementId: "id", destinationStatementId: "stmt", statementIndex: 1, sourceRevision: 1,
    token: { from: 5, to: 15 }, offset: 6, allowedKinds: ["point"] as const };
  const read = (result: EvaluationResult) => directConstructionEvaluationResultRows(result, target);
  expect(read(published())).toEqual([
    { field: "coordinates", value: [100, 100] }, { field: "x", value: 100 }, { field: "y", value: 100 }
  ]);
  expect(drawableEvaluationResultRows(published(), "id", ["point"])?.[0]?.value).toEqual([-0, -2.125]);
  for (const result of [
    { ...published(), preMutationGeometry: undefined },
    { ...published(), preMutationGeometry: new Map([["id", { ...point, elementId: "other" }]]) },
    { ...published(), preMutationGeometry: new Map([["id", { ...point, y: NaN }]]) },
    { ...published(), evaluatedElementIds: new Set(["other"]) },
    { ...published(), effectiveEnabledElementIds: new Set(["other"]) },
    { ...published(), conditionInactiveElementIds: new Set(["id"]) },
    { ...published(), errors: [errorFor("id")] }
  ]) expect(read(result)).toBeNull();
  expect(directConstructionEvaluationResultRows(published(), { ...target, allowedKinds: ["line"] })).toBeNull();
});

describe("#2200 operand projection", () => {
  const target = { elementId: "line", pointId: "id", endpoint: "start" as const,
    statementIndex: 2, sourceRevision: 1, token: { from: 50, to: 51 }, offset: 50 };
  const segmentEvaluation = () => {
    const evaluation = published();
    const other = evaluation.computedGeometry.get("other")! as ComputedPoint;
    const line: ComputedLine = {
      kind: "line", elementId: "line", name: "L", start: point, end: other,
      startPointId: "id", endPointId: "other", length: 0, startAngleDeg: null, endAngleDeg: null,
      startTangentAngleDeg: null, endTangentAngleDeg: null
    };
    evaluation.preMutationGeometry!.set("line", line);
    evaluation.computedGeometry.set("line", { ...line, start: { ...point, x: 100 } });
    evaluation.effectiveEnabledElementIds!.add("line");
    evaluation.evaluatedElementIds!.add("line");
    return { evaluation, line, other };
  };

  it("copies the exact hidden source publication despite a later different consumer geometry", () => {
    const { evaluation } = segmentEvaluation();
    expect(segmentPointOperandEvaluationResultRows(evaluation, target)).toEqual([
      { field: "coordinates", value: [-0, -2.125] }, { field: "x", value: -0 }, { field: "y", value: -2.125 }
    ]);
  });

  it.each([
    ["consumer unavailable", ({ evaluation }) => { evaluation.computedGeometry.delete("line"); }],
    ["consumer inactive", ({ evaluation }) => { evaluation.conditionInactiveElementIds!.add("line"); }],
    ["consumer failed", ({ evaluation }) => { evaluation.errors.push(errorFor("line")); }],
    ["no consumer construction", ({ evaluation }) => { evaluation.preMutationGeometry!.delete("line"); }],
    ["different point ID in slot with same coordinates", ({ evaluation, line }) => {
      evaluation.preMutationGeometry!.set("line", { ...line, startPointId: line.endPointId });
    }],
    ["different nested point ID with same coordinates", ({ evaluation, line, other }) => {
      evaluation.preMutationGeometry!.set("line", { ...line, start: other });
    }],
    ["source unavailable", ({ evaluation }) => { evaluation.computedGeometry.delete("id"); }],
    ["source is not reached", ({ evaluation }) => { evaluation.evaluatedElementIds!.delete("id"); }],
    ["wrong source publication ID", ({ evaluation, other }) => { evaluation.computedGeometry.set("id", other); }],
    ["wrong source publication kind", ({ evaluation, line }) => {
      evaluation.computedGeometry.set("id", { ...line, elementId: "id" });
    }],
    ["source is nonfinite", ({ evaluation }) => { evaluation.computedGeometry.set("id", { ...point, x: Infinity }); }],
    ["source differs from the exact consumer publication", ({ evaluation }) => {
      evaluation.computedGeometry.set("id", { ...point, x: 1 });
    }]
  ] satisfies ReadonlyArray<readonly [string, (fixture: ReturnType<typeof segmentEvaluation>) => void]>)(
    "does not return rows for %s", (_scenario, change) => {
      const fixture = segmentEvaluation();
      change(fixture);
      expect(segmentPointOperandEvaluationResultRows(fixture.evaluation, target)).toBeNull();
    });
});

it("#2200 S3 requires both the synthetic reached slot and exact immutable publication", () => {
  const occurrence = { sourceStatementId: "alias", instancePath: [] };
  const other = { sourceStatementId: "same coordinates but distinct declaration", instancePath: [] };
  const key = geometryValueOccurrenceKey(occurrence);
  const value = { kind: "point", x: 4, y: 6 } as const;
  const target = { elementId: "L", occurrence, endpoint: "end" as const,
    statementIndex: 2, sourceRevision: 1, token: { from: 40, to: 45 }, offset: 42 };
  const terminal: ComputedLine = { kind: "line", elementId: "L", name: "L",
    start: { ...point, elementId: "L:start", x: 0, y: 0 }, end: { ...point, ...value, elementId: "L:end" },
    startPointId: null, endPointId: null, length: 7.21, startAngleDeg: null, endAngleDeg: null,
    startTangentAngleDeg: null, endTangentAngleDeg: null };
  const evaluation: EvaluationResult = {
    ...published(), evaluatedElementIds: new Set(["L"]), effectiveEnabledElementIds: new Set(["L"]),
    computedGeometry: new Map([["L", { ...terminal, end: { ...terminal.end, x: 300 } }]]),
    preMutationGeometry: new Map([["L", terminal]]),
    computedGeometryValues: new Map([[key, { occurrence, value }]]),
    geometryValueErrors: [{ occurrence: other, message: "unrelated" }]
  };
  const read = segmentPointOperandEvaluationResultRows;
  expect(read(evaluation, target)).toEqual([
    { field: "coordinates", value: [4, 6] }, { field: "x", value: 4 }, { field: "y", value: 6 }
  ]);
  expect(read({ ...evaluation, evaluatedElementIds: new Set() }, target)).toBeNull();
  expect(read({ ...evaluation, conditionInactiveElementIds: new Set(["L"]) }, target)).toBeNull();
  expect(read({ ...evaluation, preMutationGeometry: new Map([["L", {
    ...terminal, end: { ...terminal.end, elementId: "L:start" }
  }]]) }, target)).toBeNull();
  expect(read({ ...evaluation, geometryValueErrors: [{ occurrence, message: "selected" }] }, target)).toBeNull();
  for (const corrupt of [
    { occurrence: other, value },
    { occurrence: { ...occurrence, instancePath: ["stale instance"] }, value },
    { occurrence, value: { ...value, x: Infinity } },
    { occurrence, value: { ...value, x: 8 } }
  ]) {
    expect(read({ ...evaluation, computedGeometryValues: new Map([[key, corrupt]]) }, target)).toBeNull();
  }
});

it("#2200 S4 rejects equal-coordinate stage publications or consumer slots with the wrong identity", () => {
  const endpoint = { ...point, elementId: "use:start", x: 4, y: 6 };
  const use: ComputedLine = { kind: "line", name: "Use", elementId: "use", start: endpoint, end: point,
    startPointId: null, endPointId: null, length: 7.21, startAngleDeg: null, endAngleDeg: null,
    startTangentAngleDeg: null, endTangentAngleDeg: null };
  const source: ComputedLine = { ...use, elementId: "owner", name: "Base" };
  const stagePath = ["$prefix:2"] as const;
  const target = { elementId: "use", derived: { sourceId: "owner", pointKey: "start" as const, stagePath },
    endpoint: "start" as const, sourceRevision: 1, statementIndex: 3, token: { from: 50, to: 60 }, offset: 54 };
  const key = transformationStageKey("owner", undefined, stagePath);
  const result: EvaluationResult = { ...published(),
    computedGeometry: new Map([["use", use], ["owner", { ...source, start: { ...source.start, x: 99 } }]]),
    preMutationGeometry: new Map([["use", use]]),
    transformationStageGeometry: new Map([[key, source]]),
    evaluatedElementIds: new Set(["use", "owner"]), effectiveEnabledElementIds: new Set(["use", "owner"])
  };
  const read = segmentPointOperandEvaluationResultRows;
  expect(read(result, target)).toEqual([
    { field: "coordinates", value: [4, 6] }, { field: "x", value: 4 }, { field: "y", value: 6 }
  ]);
  expect(read({ ...result, transformationStageGeometry: new Map([[key, { ...source, elementId: "twin" }]]) }, target)).toBeNull();
  expect(read({ ...result, transformationStageGeometry: new Map([[key, { ...point, elementId: "owner" }]]) }, target)).toBeNull();
  expect(read({ ...result, preMutationGeometry: new Map([["use", {
    ...use, start: { ...endpoint, elementId: "parallel:start" }
  }]]) }, target)).toBeNull();
});

it("#2200 S7 refuses a missing, disabled or wrong-identity consumer or source point", () => {
  const input = { ...point, elementId: "source", x: 4, y: 6 };
  const consumer = { ...point, elementId: "half", x: 7, y: 13 };
  const target = { elementId: consumer.elementId, pointId: input.elementId, consumerForm: "between-point" as const,
    endpoint: "start" as const, sourceRevision: 1, statementIndex: 3, token: { from: 50, to: 56 }, offset: 54 };
  const result: EvaluationResult = { ...published(),
    computedGeometry: new Map([["source", input], ["half", consumer]]),
    preMutationGeometry: new Map([["half", consumer]]),
    evaluatedElementIds: new Set(["source", "half"]), effectiveEnabledElementIds: new Set(["source", "half"])
  };
  const read = segmentPointOperandEvaluationResultRows;
  expect(read(result, target)).toEqual([
    { field: "coordinates", value: [4, 6] }, { field: "x", value: 4 }, { field: "y", value: 6 }
  ]);
  expect(read({ ...result, preMutationGeometry: new Map() }, target)).toBeNull();
  expect(read({ ...result, preMutationGeometry: new Map([["half", { ...consumer, elementId: "twin" }]]) }, target)).toBeNull();
  expect(read({ ...result, computedGeometry: new Map([["half", consumer], ["source", {
    ...input, elementId: "different source with the same coordinates"
  }]]) }, target)).toBeNull();
  expect(read({ ...result, evaluatedElementIds: new Set(["source"]) }, target)).toBeNull();
  expect(read({ ...result, effectiveEnabledElementIds: new Set(["half"]) }, target)).toBeNull();
  expect(read({ ...result, conditionInactiveElementIds: new Set(["half"]) }, target)).toBeNull();
});
